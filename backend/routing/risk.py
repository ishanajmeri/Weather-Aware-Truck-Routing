from enum import IntEnum


class Risk(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4


def precipitation_risk(rate, moderate, high, severe, stop):
    if rate > stop:
        return Risk.NO_TRAVEL
    if rate >= severe:
        return Risk.SEVERE
    if rate >= high:
        return Risk.HIGH
    if rate >= moderate:
        return Risk.MODERATE
    return Risk.LOW


def assess(wind, rain, snow, load_lb):
    if wind >= 55 or (wind >= 45 and load_lb > 30_000):
        wind_risk = Risk.NO_TRAVEL
    elif wind >= 45 or (wind >= 35 and load_lb > 40_000):
        wind_risk = Risk.SEVERE
    elif wind >= 35:
        wind_risk = Risk.HIGH
    elif wind >= 25:
        wind_risk = Risk.MODERATE
    else:
        wind_risk = Risk.LOW

    factors = {
        "wind": wind_risk,
        "rain": precipitation_risk(rain, 0.10, 0.25, 0.50, 1.00),
        "snow": precipitation_risk(snow, 0.5, 1.0, 2.0, 3.0),
    }
    risk = max(factors.values())
    return risk, [name for name, value in factors.items() if value == risk and risk > Risk.LOW], factors


def summarize(checkpoints):
    # Split each interval at its midpoint so both endpoint samples contribute.
    mileage = {risk: 0.0 for risk in Risk}
    for first, second in zip(checkpoints, checkpoints[1:]):
        half = (second["mile"] - first["mile"]) / 2
        mileage[first["risk"]] += half
        mileage[second["risk"]] += half
    total = sum(mileage.values())
    average = sum(risk * miles for risk, miles in mileage.items()) / total
    return mileage, average


def rank_routes(routes):
    eligible = [
        route for route in routes
        if route["summary"]["peak_risk"] < Risk.NO_TRAVEL and not route["notices"]
    ]

    def rank(route):
        summary = route["summary"]
        return (
            summary["risk_miles"]["severe"],
            summary["risk_miles"]["high"],
            summary["average_risk"],
            route["duration_seconds"],
        )

    return min(eligible, key=rank)["id"] if eligible else None
