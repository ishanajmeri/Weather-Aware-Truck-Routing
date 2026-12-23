from datetime import UTC, timedelta
from itertools import batched
from math import isfinite
from threading import Lock

from django.conf import settings
from django.core.cache import cache

from . import providers
from .providers import PlanningError

TIMELINE_MULTI = "https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services/timelinemulti"
BATCH_SIZE = 5
BATCH_REQUEST_LOCK = Lock()


class VisualCrossingWeather:
    def __init__(self, locations, start, end):
        self.series = {}
        start_date = start.astimezone(UTC).date().isoformat()
        end_date = (end.astimezone(UTC) + timedelta(hours=1)).date().isoformat()
        points = list(dict.fromkeys(self.point_key(point) for point in locations))
        keys = {point: f"visual-crossing:v1:{start_date}:{end_date}:{point[0]}:{point[1]}" for point in points}

        # Timeline Multiple supports one batch at a time. Recheck the shared cache
        # inside the lock in case another trip just fetched the same corridor.
        for batch in batched(points, BATCH_SIZE):
            with BATCH_REQUEST_LOCK:
                cached = cache.get_many([keys[point] for point in batch])
                self.series.update({point: cached[keys[point]] for point in batch if keys[point] in cached})
                missing = [point for point in batch if point not in self.series]
                if missing:
                    fetched = self.fetch_batch(missing, start_date, end_date)
                    self.series.update(fetched)
                    cache.set_many({keys[point]: series for point, series in fetched.items()}, timeout=900)

    @staticmethod
    def point_key(point):
        return round(point[0], 2), round(point[1], 2)

    @classmethod
    def fetch_batch(cls, points, start_date, end_date):
        params = {
            "key": settings.VISUAL_CROSSING_API_KEY,
            "locations": "|".join(f"{lat:.2f},{lon:.2f}" for lat, lon in points),
            "datestart": start_date,
            "dateend": end_date,
            "timezone": "Z",
            "unitGroup": "us",
            "include": "hours",
            "elements": "datetimeEpoch,windspeed,precip,preciptype,snow,source",
        }
        payload = providers.get_json(TIMELINE_MULTI, params, "Visual Crossing forecasts")
        try:
            locations = {}
            # Timeline Multiple unwraps the response when a batch has one location.
            results = payload.get("locations", [payload]) if len(points) == 1 else payload["locations"]
            for item in results:
                point = cls.point_key((item["latitude"], item["longitude"]))
                locations[point] = {
                    hour["datetimeEpoch"]: hour
                    for day in item["days"]
                    for hour in day["hours"]
                    if hour.get("source") in ("obs", "remote", "fcst")
                }
            if locations.keys() != set(points):
                raise ValueError("Forecast response does not match the requested coordinates")
            return locations
        except (AttributeError, KeyError, TypeError, ValueError) as error:
            raise PlanningError("Visual Crossing returned incomplete forecasts for this corridor.") from error

    def at(self, location, instant):
        hour = int(instant.timestamp() // 3600) * 3600
        series = self.series[self.point_key(location)]
        try:
            # The precipitation reading at the next clock hour covers the
            # accumulation during this hour. Wind is an instantaneous reading.
            wind = series[hour]["windspeed"]
            precipitation = series[hour + 3600]
            liquid = precipitation["precip"]
            snow = precipitation["snow"]
            if any(value is None or not isfinite(value) or value < 0 for value in (wind, liquid, snow)):
                raise ValueError("Missing or invalid forecast measurement")

            # The provider reports a separate snowfall depth, but only one
            # liquid-equivalent total. Use that total as the rain upper bound
            # in mixed or unspecified precipitation.
            types = set(precipitation.get("preciptype") or ())
            rain = 0.0 if types and types <= {"snow", "ice"} else liquid
            return wind, rain, snow
        except (KeyError, TypeError, ValueError) as error:
            raise PlanningError("The Visual Crossing forecast does not cover every checkpoint and hour.", 422) from error
