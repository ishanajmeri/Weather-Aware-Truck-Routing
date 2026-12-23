from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import flexpolyline
from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from .geometry import METERS_PER_MILE, Route, Section
from .providers import PlanningError
from .weather import VisualCrossingWeather
from .risk import Risk, assess, rank_routes, summarize


class RiskTests(SimpleTestCase):
    def test_wind_and_load_boundaries(self):
        cases = [
            (24.99, 45_000, Risk.LOW),
            (25, 0, Risk.MODERATE),
            (35, 40_000, Risk.HIGH),
            (35, 40_001, Risk.SEVERE),
            (45, 30_000, Risk.SEVERE),
            (45, 30_001, Risk.NO_TRAVEL),
            (55, 0, Risk.NO_TRAVEL),
        ]
        for wind, load, expected in cases:
            with self.subTest(wind=wind, load=load):
                self.assertEqual(assess(wind, 0, 0, load)[0], expected)

    def test_precipitation_boundaries_and_dominant_factor(self):
        for rain, snow, expected, factor in [
            (0.10, 0, Risk.MODERATE, "rain"),
            (0.25, 0.5, Risk.HIGH, "rain"),
            (0.50, 1.0, Risk.SEVERE, "rain"),
            (1.0, 0, Risk.SEVERE, "rain"),
            (1.01, 0, Risk.NO_TRAVEL, "rain"),
            (0, 1.0, Risk.HIGH, "snow"),
            (0, 2.0, Risk.SEVERE, "snow"),
            (0, 3.0, Risk.SEVERE, "snow"),
            (0, 3.01, Risk.NO_TRAVEL, "snow"),
        ]:
            with self.subTest(rain=rain, snow=snow):
                self.assertEqual(assess(0, rain, snow, 0)[:2], (expected, [factor]))

    def test_partial_interval_contributes_by_distance(self):
        miles, average = summarize([
            {"mile": 0, "risk": Risk.LOW},
            {"mile": 10, "risk": Risk.HIGH},
            {"mile": 12, "risk": Risk.SEVERE},
        ])
        self.assertEqual([miles[Risk.LOW], miles[Risk.HIGH], miles[Risk.SEVERE]], [5, 6, 1])
        self.assertAlmostEqual(average, 15 / 12)

    def test_ranking_priority_and_exclusions(self):
        def option(id_, severe, high, average, seconds, peak=Risk.SEVERE, notices=None):
            return {
                "id": id_,
                "duration_seconds": seconds,
                "notices": notices or [],
                "summary": {"risk_miles": {"severe": severe, "high": high},
                            "average_risk": average, "peak_risk": peak},
            }

        routes = [
            option("blocked-weather", 0, 0, 0, 1, peak=Risk.NO_TRAVEL),
            option("blocked-routing", 0, 0, 0, 1, notices=["Road restriction"]),
            option("more-severe", 2, 0, 0.1, 1),
            option("more-high", 1, 3, 0.2, 1),
            option("higher-average", 1, 2, 0.7, 1),
            option("slower", 1, 2, 0.6, 2000),
            option("winner", 1, 2, 0.6, 1000),
        ]
        self.assertEqual(rank_routes(routes), "winner")
        self.assertIsNone(rank_routes(routes[:2]))


class GeometryTests(SimpleTestCase):
    def test_spacing_and_eta_use_each_section_and_include_destination(self):
        route = Route("example", "Example", [
            Section([(23, 72), (22.8, 72)], 10 * METERS_PER_MILE, 600),
            Section([(22.8, 72), (22.6, 72)], 15 * METERS_PER_MILE, 1800),
        ])
        checkpoints = list(route.checkpoints(10))
        self.assertEqual([mile for mile, _, _ in checkpoints], [0, 10, 20, 25])
        for (_, _, seconds), expected in zip(checkpoints, [0, 600, 1800, 2400], strict=True):
            self.assertAlmostEqual(seconds, expected)
        self.assertEqual(checkpoints[-1][1], (22.6, 72))
        self.assertEqual([mile for mile, _, _ in route.checkpoints(25)], [0, 25])


class PlanApiTests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient()
        self.departure = (timezone.now() + timedelta(hours=2)).replace(minute=0, second=0, microsecond=0)
        self.form = {
            "origin": "Ahmedabad, Gujarat, India",
            "destination": "Surat, Gujarat, India",
            "departure": self.departure.isoformat(),
            "load_lb": 36_000,
            "interval_miles": 25,
        }

    def test_rejects_malformed_input(self):
        response = self.client.post("/api/plan/", {
            **self.form, "departure": "2026-12-23T10:00", "interval_miles": 15, "load_lb": -1,
        }, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.data), {"departure", "interval_miles", "load_lb"})

    @override_settings(HERE_API_KEY="here-test-key", VISUAL_CROSSING_API_KEY=None)
    def test_live_data_requires_a_visual_crossing_key(self):
        with patch("routing.providers.get_json") as network:
            response = self.client.post("/api/plan/", self.form, format="json")
        self.assertEqual(response.status_code, 503)
        self.assertIn("Visual Crossing", response.data["detail"])
        network.assert_not_called()

    @override_settings(HERE_API_KEY="here-test-key", VISUAL_CROSSING_API_KEY="weather-test-key")
    def test_live_provider_pipeline_and_partial_alternatives(self):
        cache.clear()
        departure = self.departure.astimezone(UTC)

        def provider(url, params, _service):
            if url.endswith("/lookup"):
                self.assertEqual(params["id"], "here:place:origin")
                return {"title": self.form["origin"], "position": {"lat": 23.02, "lng": 72.57}}
            if url.endswith("/geocode"):
                self.assertEqual(params["q"], self.form["destination"])
                return {"items": [{"title": params["q"], "position": {"lat": 21.17, "lng": 72.83}}]}
            if url.endswith("/routes"):
                self.assertEqual(params["origin"], "23.02,72.57")
                self.assertEqual(params["destination"], "21.17,72.83")
                self.assertEqual(params["alternatives"], 2)
                self.assertEqual(params["transportMode"], "truck")
                return {"routes": [{
                    "routeLabels": [{"name": {"value": "NH 48"}}],
                    "sections": [{
                        "polyline": flexpolyline.encode([(23.02, 72.57), (21.17, 72.83)]),
                        "summary": {"length": 250_000, "duration": 14_400},
                    }],
                }]}
            self.assertTrue(url.endswith("/timelinemulti"))
            self.assertEqual(params["key"], "weather-test-key")
            self.assertEqual(params["timezone"], "Z")
            self.assertEqual(params["unitGroup"], "us")
            self.assertEqual(params["include"], "hours")
            self.assertEqual(params["datestart"], departure.date().isoformat())
            self.assertEqual(params["dateend"], (departure + timedelta(hours=49)).date().isoformat())
            requested = [tuple(map(float, coordinate.split(","))) for coordinate in params["locations"].split("|")]
            self.assertLessEqual(len(requested), 5)
            hours = [
                {"datetimeEpoch": int(departure.timestamp()) + 3600 * hour,
                 "windspeed": 18, "precip": 0.10, "preciptype": ["rain"], "snow": 0, "source": "fcst"}
                for hour in range(51)
            ]
            locations = [
                {"latitude": lat, "longitude": lon, "days": [{"hours": hours}]}
                for lat, lon in reversed(requested)
            ]
            return locations[0] if len(locations) == 1 else {"locations": locations}

        with patch("routing.providers.get_json", side_effect=provider) as mock:
            response = self.client.post("/api/plan/", {**self.form, "origin_id": "here:place:origin"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(mock.call_count, 5)
        self.assertEqual(response.data["routes"][0]["name"], "NH 48")
        checkpoint = response.data["routes"][0]["checkpoints"][0]
        self.assertEqual(checkpoint["risk"], Risk.MODERATE)
        self.assertEqual(checkpoint["condition_risks"], {"wind": Risk.LOW, "rain": Risk.MODERATE, "snow": Risk.LOW})
        self.assertEqual(checkpoint["hourly_risk"], [Risk.MODERATE] * 49)
        checkpoints = response.data["routes"][0]["checkpoints"]
        self.assertEqual(checkpoints[1]["mile"], 25)
        self.assertEqual(checkpoints[-1]["eta"], response.data["routes"][0]["arrival"])
        self.assertFalse({"wind_mph", "rain_in_hr", "snow_in_hr"} & checkpoint.keys())
        self.assertEqual(response.data["recommendation"]["route_id"], "route-1")
        self.assertIn("1 of the 3", response.data["warnings"][0])


class LocationSearchApiTests(SimpleTestCase):
    def test_requires_three_non_whitespace_characters(self):
        with patch("routing.providers.get_json") as network:
            response = self.client.get("/api/locations/", {"q": "  Va  "})
        self.assertEqual(response.status_code, 400)
        self.assertIn("q", response.data)
        network.assert_not_called()

    @override_settings(HERE_API_KEY=None)
    def test_requires_a_configured_here_key(self):
        with patch("routing.providers.get_json") as network:
            response = self.client.get("/api/locations/", {"q": "Vado"})
        self.assertEqual(response.status_code, 503)
        network.assert_not_called()

    @override_settings(HERE_API_KEY="here-test-key")
    def test_returns_only_identifiers_and_display_labels(self):
        payload = {"items": [
            {"id": "here:place:one", "title": "India, Vadodara", "address": {"label": "Vadodara, Gujarat, India"}},
            {"title": "Incomplete result"},
            {"id": "here:place:two", "title": "Vadodara Sub-District"},
        ]}
        with patch("routing.providers.get_json", return_value=payload) as network:
            response = self.client.get("/api/locations/", {"q": "  Vado  "})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "private, no-store")
        self.assertEqual(response.data["suggestions"], [
            {"id": "here:place:one", "label": "Vadodara, Gujarat, India"},
            {"id": "here:place:two", "label": "Vadodara Sub-District"},
        ])
        network.assert_called_once_with(
            "https://autocomplete.search.hereapi.com/v1/autocomplete",
            {"q": "Vado", "limit": 6, "apiKey": "here-test-key"},
            "Location suggestions",
        )


class VisualCrossingTests(SimpleTestCase):
    def test_uses_the_precipitation_at_the_end_of_the_hour_and_reuses_cache(self):
        start = datetime(2026, 12, 23, 9, tzinfo=UTC)
        point = (23.02, 72.57)
        cache.clear()
        hour = int(start.timestamp())
        series = {
            hour: {"windspeed": 25, "precip": 0, "snow": 0},
            hour + 3600: {"windspeed": 40, "precip": 0.5, "preciptype": ["rain", "snow"], "snow": 1.0},
            hour + 7200: {"windspeed": 22, "precip": 0.4, "preciptype": ["snow"], "snow": 2.0},
        }
        with patch.object(VisualCrossingWeather, "fetch_batch", return_value={point: series}) as fetch:
            weather = VisualCrossingWeather([point, point], start, start + timedelta(hours=2))
            self.assertEqual(weather.at(point, start + timedelta(minutes=20)), (25, 0.5, 1.0))
            self.assertEqual(weather.at(point, start + timedelta(hours=1)), (40, 0.0, 2.0))
            with self.assertRaises(PlanningError):
                weather.at(point, start + timedelta(hours=2))
            VisualCrossingWeather([point], start, start + timedelta(hours=2))
        fetch.assert_called_once_with([point], "2026-12-23", "2026-12-23")

    def test_rejects_mismatched_coordinates_in_a_batch(self):
        with patch("routing.providers.get_json", return_value={
            "locations": [{"latitude": 21.17, "longitude": 72.83, "days": []}],
        }):
            with self.assertRaises(PlanningError):
                VisualCrossingWeather.fetch_batch([(23.02, 72.57)], "2026-12-23", "2026-12-25")
