from datetime import timedelta

from django.conf import settings

from .providers import PlanningError, fetch_routes
from .risk import Risk, assess, rank_routes, summarize
from .weather import VisualCrossingWeather

FORECAST_HOURS = 48
MAX_DISTANCE_MILES = 2200


def _recommendation(routes):
    selected_id = rank_routes(routes)
    if selected_id is None:
        return {"route_id": None, "reason": "Every route has a No Travel checkpoint or a routing restriction."}
    selected = next(route for route in routes if route["id"] == selected_id)
    rivals = [route for route in routes if route["id"] != selected_id and
              route["summary"]["peak_risk"] < Risk.NO_TRAVEL and not route["notices"]]
    if not rivals:
        reason = "Only option without No Travel checkpoints or critical routing notices."
    else:
        comparisons = (
            ("Fewest Severe miles", lambda route: route["summary"]["risk_miles"]["severe"]),
            ("Fewest High miles", lambda route: route["summary"]["risk_miles"]["high"]),
            ("Lowest average risk", lambda route: route["summary"]["average_risk"]),
            ("Shortest travel time", lambda route: route["duration_seconds"]),
        )
        for label, metric in comparisons:
            score = metric(selected)
            tied = [route for route in rivals if metric(route) == score]
            if not tied:
                reason = label
                break
            rivals = tied
        else:
            reason = "Tied on weather exposure and travel time."
    return {"route_id": selected_id, "reason": reason}


def plan_trip(origin, destination, departure, load_lb, interval_miles, *, origin_id=None, destination_id=None):
    missing_keys = [
        label for label, key in (("HERE", settings.HERE_API_KEY), ("Visual Crossing", settings.VISUAL_CROSSING_API_KEY))
        if not key
    ]
    if missing_keys:
        services = " and ".join(missing_keys)
        raise PlanningError(f"Configure API credentials for {services} on the server to use the planner.", 503)

    origin, destination, routes = fetch_routes(
        origin, destination, departure, origin_id=origin_id, destination_id=destination_id,
    )
    warnings = []
    if len(routes) < 3:
        warnings.append(f"The routing provider returned {len(routes)} of the 3 requested options.")

    if max(route.distance_miles for route in routes) > MAX_DISTANCE_MILES:
        raise PlanningError(f"Split this trip into legs of {MAX_DISTANCE_MILES:,} miles or less.", 422)

    samples = {route.id: list(route.checkpoints(interval_miles)) for route in routes}
    latest = max(FORECAST_HOURS * 3600, *(route.duration_seconds for route in routes))
    end = departure + timedelta(seconds=latest)
    points = (point for checkpoints in samples.values() for _, point, _ in checkpoints)
    weather = VisualCrossingWeather(points, departure, end)

    hours = [departure + timedelta(hours=hour) for hour in range(FORECAST_HOURS + 1)]
    evaluated = []
    for route in routes:
        checkpoints = []
        for mile, point, seconds in samples[route.id]:
            eta = departure + timedelta(seconds=seconds)
            wind, rain, snow = weather.at(point, eta)
            risk, factors, condition_risks = assess(wind, rain, snow, load_lb)
            hourly_risk = [int(assess(*weather.at(point, hour), load_lb)[0]) for hour in hours]
            checkpoints.append({
                "mile": mile,
                "point": point,
                "eta": eta.isoformat(),
                "risk": risk,
                "factors": factors,
                "condition_risks": condition_risks,
                "hourly_risk": hourly_risk,
            })
        mileage, average = summarize(checkpoints)
        evaluated.append({
            "id": route.id,
            "name": route.name,
            "distance_miles": route.distance_miles,
            "duration_seconds": route.duration_seconds,
            "arrival": (departure + timedelta(seconds=route.duration_seconds)).isoformat(),
            "geometry": route.geometry,
            "checkpoints": checkpoints,
            "notices": route.notices,
            "summary": {
                "risk_miles": {risk.name.lower(): value for risk, value in mileage.items()},
                "average_risk": average,
                "peak_risk": max(checkpoint["risk"] for checkpoint in checkpoints),
            },
        })

    return {
        "origin": origin,
        "destination": destination,
        "departure": departure.isoformat(),
        "load_lb": load_lb,
        "interval_miles": interval_miles,
        "forecast_hours": FORECAST_HOURS,
        "routes": evaluated,
        "warnings": warnings,
        "recommendation": _recommendation(evaluated),
    }
