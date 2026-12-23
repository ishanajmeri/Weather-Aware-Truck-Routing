import json
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import urlopen

import flexpolyline
from django.conf import settings

from .geometry import Route, Section


class PlanningError(Exception):
    def __init__(self, message, status=502):
        super().__init__(message)
        self.status = status


def get_json(url, params, service):
    try:
        with urlopen(f"{url}?{urlencode(params)}", timeout=12) as response:
            return json.load(response)
    except HTTPError as error:
        # Provider URLs can contain keys. Return service-level errors only.
        if error.code in (401, 403):
            raise PlanningError(f"{service} rejected access. Check the server API key and plan.") from error
        if error.code == 429:
            raise PlanningError(f"{service} reached its request limit. Try again later.", 503) from error
        raise PlanningError(f"{service} is temporarily unavailable. Try again in a moment.") from error
    except (URLError, TimeoutError, ValueError) as error:
        raise PlanningError(f"{service} is temporarily unavailable. Try again in a moment.") from error


def search_locations(query):
    payload = get_json(
        "https://autocomplete.search.hereapi.com/v1/autocomplete",
        {"q": query, "limit": 6, "apiKey": settings.HERE_API_KEY},
        "Location suggestions",
    )
    try:
        suggestions = {}
        for item in payload["items"]:
            identifier = item.get("id")
            label = (item.get("address") or {}).get("label") or item.get("title")
            if isinstance(identifier, str) and identifier and isinstance(label, str) and label:
                suggestions[identifier] = {"id": identifier, "label": label}
        return list(suggestions.values())
    except (AttributeError, KeyError, TypeError) as error:
        raise PlanningError("Location suggestions returned an incomplete response.") from error


def geocode(query, place_id=None):
    service = "Location lookup" if place_id else "Location search"
    if place_id:
        url = "https://lookup.search.hereapi.com/v1/lookup"
        params = {"id": place_id, "apiKey": settings.HERE_API_KEY}
    else:
        url = "https://geocode.search.hereapi.com/v1/geocode"
        params = {"q": query, "limit": 1, "apiKey": settings.HERE_API_KEY}

    try:
        payload = get_json(url, params, service)
    except PlanningError as error:
        upstream = error.__cause__
        if place_id and isinstance(upstream, HTTPError) and upstream.code in (400, 404):
            raise PlanningError(f'“{query}” is unavailable. Search for it again or enter its address.', 422) from error
        raise

    try:
        item = payload if place_id else next(iter(payload["items"]), None)
        if item is not None:
            return item["title"], (item["position"]["lat"], item["position"]["lng"])
    except (KeyError, ValueError, TypeError) as error:
        raise PlanningError(f"{service} returned an incomplete response.") from error
    raise PlanningError(f'No location matched “{query}”. Try adding a state or postal code.', 422)


def fetch_routes(origin, destination, departure, *, origin_id=None, destination_id=None):
    with ThreadPoolExecutor(max_workers=2) as executor:
        start = executor.submit(geocode, origin, origin_id)
        end = executor.submit(geocode, destination, destination_id)
        (start_label, start_point), (end_label, end_point) = start.result(), end.result()
    if start_point == end_point:
        raise PlanningError("Origin and destination resolve to the same location.", 422)

    payload = get_json(
        "https://router.hereapi.com/v8/routes",
        {
            "apiKey": settings.HERE_API_KEY,
            "origin": ",".join(map(str, start_point)),
            "destination": ",".join(map(str, end_point)),
            "departureTime": departure.isoformat(),
            "transportMode": "truck",
            "routingMode": "fast",
            "alternatives": 2,
            "return": "polyline,summary,routeLabels",
        },
        "Truck routing",
    )
    routes = []
    try:
        for index, entry in enumerate(payload["routes"][:3], start=1):
            sections = []
            notices = []
            for section in entry["sections"]:
                geometry = [point[:2] for point in flexpolyline.decode(section["polyline"])]
                summary = section["summary"]
                sections.append(Section(geometry, summary["length"], summary["duration"]))
                for notice in section.get("notices", []):
                    if notice.get("severity") == "critical":
                        title = notice.get("title") or notice.get("code") or "Routing restriction"
                        notices.append(title)
            if sections:
                labels = [label["name"]["value"] for label in entry.get("routeLabels", []) if label.get("name", {}).get("value")]
                name = " / ".join(dict.fromkeys(labels)) or f"Route {index}"
                routes.append(Route(f"route-{index}", name, sections, list(dict.fromkeys(notices))))
    except (KeyError, TypeError, ValueError, IndexError) as error:
        raise PlanningError("The routing provider returned an incomplete route.") from error
    if not routes:
        raise PlanningError("The routing provider found no truck routes for this trip.", 422)
    return start_label, end_label, routes
