# Milecast

Milecast helps a dispatcher compare truck routes before a trip. It estimates when the truck will reach each checkpoint, looks up the weather for that time, and ranks routes by how many miles the driver would spend in severe or high-risk conditions.

| At a glance | |
| --- | --- |
| **Live app** | [Open Milecast on Render](https://weather-aware-truck-routing-b7yt.onrender.com/) |
| **Video demo** | https://drive.google.com/file/d/1whZL8-5wm59UMJIUZClIjHIxuXrvNlDe/view?usp=sharing |
| **Start here** | [Run locally](#run-locally) · [Review walkthrough](#review-walkthrough) |
| **Default trip** | Ahmedabad → Surat, Gujarat, with both stops editable |
| **Planning** | Up to 3 truck routes · checkpoints every 10, 25, or 50 miles · 48-hour forecast timeline |
| **Stack** | React, Material UI, Leaflet and MapLibre · Python, Django REST Framework |
| **Data sources** | HERE for location search and truck routing · Visual Crossing for hourly forecasts · OpenFreeMap for the basemap |
| **Verification** | [Backend tests, frontend build, and live Chrome checks](#verification) |

## The problem

A departure forecast can look clear while the truck is due to reach high winds several hours later. A longer route might avoid those winds but expose the driver to more heavy rain. The useful comparison is the weather the truck will encounter **at each checkpoint's ETA**, along with how long each option takes.

## What you can do

| Task | What Milecast shows |
| --- | --- |
| Enter a trip | Type three or more characters to find a city or address through HERE. Select a match or submit the full address as text. Set departure time, cargo weight, and checkpoint spacing. |
| Compare route options | View each route's distance, duration, arrival time, peak risk, and mileage by risk level. The recommendation includes the deciding criterion. |
| Inspect a checkpoint | Select a point on the map or open the route's checkpoint table to see its ETA and the wind, rain, and snow risk levels. |
| Explore changing conditions | Move the forecast slider from departure through +48 hours to see risk across the corridor at the selected time. |

## How risk and ranking work

### Checkpoint weather

Milecast includes the origin, the destination, and each point at the chosen mileage interval. It interpolates along the road geometry and uses HERE's section durations to estimate ETAs. Wind uses the latest hourly reading at or before the ETA. Rain and snowfall use the accumulation period containing the ETA. Each checkpoint receives the highest of the three risk levels.

| Risk | Sustained wind (mph) | Rain (in/hr) | New snowfall (in/hr) |
| --- | ---: | ---: | ---: |
| Low | <25 | <0.10 | <0.5 |
| Moderate | 25 to <35 | 0.10 to <0.25 | 0.5 to <1.0 |
| High | 35 to <45 | 0.25 to <0.50 | 1.0 to <2.0 |
| Severe | 45 to <55 | 0.50 to 1.00 | 2.0 to 3.0 |
| No Travel | ≥55 | >1.00 | >3.0 |

Cargo over **30,000 lb** raises wind at **45 to <55 mph** to No Travel. Cargo over **40,000 lb** raises wind at **35 to <45 mph** to Severe.

### Route recommendation

A checkpoint contributes mileage up to the midpoint between it and the adjacent checkpoints. A No Travel checkpoint or a critical routing notice makes a route ineligible. Eligible routes are compared in this order:

1. Fewest Severe miles
2. Fewest High miles
3. Lowest distance-weighted average risk
4. Shortest travel time

Exact ties keep the provider's order. If every route is ineligible, the comparison shows why there is no recommendation.

## Design decisions

| Decision | Why it matters | Trade-off |
| --- | --- | --- |
| Estimate ETAs using routing sections | A forecast is matched to the time the truck is expected at that point. | Speed is assumed constant within each section. |
| Keep the heatmap time separate from checkpoint ETAs | The slider answers what conditions look like across the corridor at one time. The recommendations use the truck's progress along each route. | Moving the slider leaves the checkpoint scores and recommendation tied to the submitted departure. |
| Batch and cache hourly weather | Coordinates rounded to two decimals share forecast lookups. Requests include up to five locations per batch, and forecasts are cached for 15 minutes. | Each server process has its own cache, and nearby checkpoints can share the same weather sample. |
| Score mixed precipitation conservatively | Visual Crossing reports a liquid-equivalent total and separate new snowfall. For mixed or unclassified precipitation, Milecast uses that total as an upper bound for rain. | Rain risk can be higher in a mixed hour than if the rainfall were measured separately. Live responses expose the calculated risk levels. [Weather field definitions](https://www.visualcrossing.com/resources/documentation/weather-data/weather-data-documentation/) |

## Code structure

| File | Responsibility |
| --- | --- |
| [TripForm.jsx](frontend/src/TripForm.jsx) and [LocationInput.jsx](frontend/src/LocationInput.jsx) | Trip input and debounced, searchable location fields |
| [CorridorMap.jsx](frontend/src/CorridorMap.jsx) and [RouteResults.jsx](frontend/src/RouteResults.jsx) | Interactive routes, checkpoints, forecast heatmap, and comparison |
| [views.py](backend/routing/views.py) and [planner.py](backend/routing/planner.py) | Validate requests and coordinate the route-planning pipeline |
| [providers.py](backend/routing/providers.py) and [weather.py](backend/routing/weather.py) | Resolve selected places, request truck routes, and retrieve hourly forecasts |
| [geometry.py](backend/routing/geometry.py) and [risk.py](backend/routing/risk.py) | Checkpoint placement, ETA interpolation, weather scoring, and ranking |
| [tests.py](backend/routing/tests.py) | Backend verification with mocked provider responses |

### API

| Endpoint | Request | Response |
| --- | --- | --- |
| `GET /api/locations/?q=Vadodara` | Search text of 3–200 characters | Up to six suggestions with a label and HERE ID |
| `POST /api/plan/` | Origin, destination, offset-aware departure, cargo weight, and checkpoint spacing | Route geometries, checkpoint ETAs and risks, 49 hourly risk values per checkpoint, route summaries, and a recommendation |

Pass optional `origin_id` and `destination_id` from the suggestion response to use the exact selected locations. The default spacing is 25 miles.

```sh
departure=$(python3 - <<'PYTHON'
from datetime import UTC, datetime, timedelta
print((datetime.now(UTC) + timedelta(hours=1)).isoformat(timespec="seconds"))
PYTHON
)
curl -fsS http://localhost:8000/api/plan/ \
  -H 'Content-Type: application/json' --data @- <<JSON
{
  "origin": "Ahmedabad, Gujarat, India",
  "destination": "Surat, Gujarat, India",
  "departure": "$departure",
  "load_lb": 36000,
  "interval_miles": 25
}
JSON
```

## Run locally

Use Python **3.12+** and Node **22.12+**. Copy [`.env.example`](.env.example) to `.env` on first setup, then fill in `HERE_API_KEY` and `VISUAL_CROSSING_API_KEY`. Use a registered Visual Crossing account for the full forecast horizon. [HERE credentials](https://docs.here.com/identity-and-access-management/docs/plat-using-apikeys) · [Visual Crossing free plan](https://www.visualcrossing.com/resources/documentation/visual-crossing-weather-free-plan-free-weather-data-for-analysts-and-api-developers/)

Run the backend from the repository root:

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
set -a
source .env
set +a
python backend/manage.py runserver
```

Run the frontend in a second terminal and open [localhost:5173](http://localhost:5173).

```sh
cd frontend
npm ci
npm run dev
```

### Review walkthrough

1. Keep the prefilled Ahmedabad–Surat trip and select **Calculate routes**.
2. Compare the route cards, then select a route and open its checkpoints to inspect ETA and risk.
3. Move the forecast slider to **+24h** or **+48h** and compare the corridor with the departure view.
4. Type **Vadodara** into either stop field and select a suggestion. Recalculate to compare the new trip.

## Verification

| Check | What it covers |
| --- | --- |
| Django checks and 13 backend tests | Input validation, place suggestions and ID lookup, checkpoint spacing and ETA, forecast batching and caching, risk thresholds, and route ranking |
| Vite production build | Compiles the application, basemap renderer, and map worker |
| Live Chrome walkthrough | Place suggestions and selection, plus a verified trip on Render with three HERE routes, checkpoint details, and the 48-hour forecast slider |

```sh
python backend/manage.py check
python backend/manage.py test routing
npm --prefix frontend run build
```

## Deployment

The [Dockerfile](Dockerfile) builds the frontend and runs Gunicorn. Django serves the built app and API from the same origin through WhiteNoise.

```sh
docker build -t milecast .
docker run --rm --env-file .env -p 8000:8000 milecast
```

The local container opens at [localhost:8000](http://localhost:8000). For a hosted deployment, set both provider keys, a strong `DJANGO_SECRET_KEY`, and `DJANGO_ALLOWED_HOSTS` for the public hostname. Terminate HTTPS at the hosting platform. If the app is behind trusted proxies, set `DJANGO_NUM_PROXIES` to the proxy count.

## Operating limits

- HERE may return fewer than three truck routes. Milecast shows the returned options and reports the shortfall. The route request uses HERE's generic truck profile. Cargo weight affects weather scoring, and vehicle dimensions and gross vehicle weight are outside the trip form. [HERE alternatives](https://docs.here.com/routing/docs/routing-v8-get-alternative-routes) · [HERE truck routing](https://docs.here.com/routing/docs/routing-v8-truck-routing)
- Live departures are accepted up to seven days ahead. Candidate routes are limited to 2,200 miles, and the weather provider must cover every checkpoint and selected forecast hour.
- The planner estimates weather exposure. Check official weather alerts, road closures, and vehicle restrictions before dispatch.

The basemap uses OpenFreeMap vector tiles built from OpenStreetMap data. The forecast view credits Visual Crossing. [OpenFreeMap](https://openfreemap.org/) · [OpenStreetMap data](https://www.openstreetmap.org/copyright) · [Visual Crossing Timeline API](https://www.visualcrossing.com/resources/documentation/weather-api/timeline-weather-api/)
