# Showtime

Showtime is a beginner-friendly full-stack movie booking portfolio demo built with FastAPI and a responsive vanilla JavaScript frontend. It combines real TMDB movie metadata, real cinema locations from OpenStreetMap, and simulated screening and capacity data.

## Features

- Popular movies, search, movie details, ratings, posters and backdrops
- Real nearby cinema lookup with Overpass API and Leaflet/OpenStreetMap
- Browser geolocation with Chennai fallback
- Six-step demo booking flow
- 100-seat simulated capacity per movie, theatre, date and showtime
- Interactive 3D-style seat map; chosen seats set the ticket count and are held for that screening
- Capacity locking for in-process booking operations
- Booking confirmation, cancellation and availability refresh
- Responsive premium 3D-inspired interface
- Swagger API documentation at `/docs`

## Real versus simulated data

**Real:** movie metadata and images, cinema names and coordinates, addresses returned by OpenStreetMap, and map tiles.

**Simulated:** dates, showtimes, movie screening relationships, seats and reservations. This application does not contact cinemas, process payments or create real reservations.

## Stack

- Python 3.11+
- FastAPI and Pydantic
- HTTPX and python-dotenv
- TMDB API
- OpenStreetMap and Overpass API
- Leaflet.js
- HTML, CSS and vanilla JavaScript

## Project structure

```text
main.py
.env
.env.example
.gitignore
requirements.txt
README.md
test_main.py
static/
  index.html
  css/style.css
  js/app.js
```

## Setup

1. Create and activate a virtual environment.

```powershell
python -m venv venv
& .\venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

2. Create `.env` from the example:

```powershell
Copy-Item .env.example .env
```

3. Add a TMDB API bearer token to `.env`:

```text
TMDB_TOKEN=your_token_here
```

Create a free TMDB account and API credentials. Never put the token in frontend JavaScript or commit `.env`.

## Run

```powershell
uvicorn main:app --reload
```

Open:

- App: http://127.0.0.1:8000/app
- API docs: http://127.0.0.1:8000/docs
- Root API: http://127.0.0.1:8000/

## API endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/` | API welcome |
| GET | `/movies?page=1` | Popular movies |
| GET | `/movies/search?query=...` | Search movies |
| GET | `/movies/{movie_id}` | Movie details |
| GET | `/theatres/nearby?lat=13.0827&lon=80.2707&radius=10000` | Real nearby cinemas |
| GET | `/availability?movie_id=...&theatre_id=...&show_date=YYYY-MM-DD&show_time=HH:MM` | Simulated seat and capacity availability |
| POST | `/bookings` | Create a demo booking |
| GET | `/bookings` | List demo bookings |
| DELETE | `/bookings/{booking_id}` | Cancel a demo booking |

## Theatre lookup

The backend sends an Overpass `nwr[amenity=cinema]` query and normalizes node, way and relation elements. Ways and relations use the `center` returned by Overpass when available. Results are cached for 15 minutes and the radius is limited to 250-50,000 metres.

## Architecture and storage

The frontend uses relative same-origin fetch calls to FastAPI. Static HTML, CSS and JavaScript are mounted at `/static`, and `/app` serves the page.

Bookings and theatre records are stored in process memory only. They reset whenever the server restarts. A lock protects availability checks and booking writes within this demo server, but in-memory storage is not suitable for multi-worker or production deployment.

## Tests

Run mocked backend tests:

```powershell
pytest -q
```

Tests use mocked TMDB and Overpass-facing application inputs where appropriate. Live third-party availability is not guaranteed and should not be treated as test coverage of the external services.

## Known limitations

- Single-process memory storage only
- No authentication or real account system
- No payment integration
- Seat reservations and availability are simulated in process memory
- Theatre API limits and TMDB availability vary
- Overpass public service usage can be delayed or rate limited
- The default location is Chennai

## Future improvements

- PostgreSQL or Redis persistence
- Redis/distributed locking
- Real screening schedule provider
- Authentication and per-user tickets
- Pagination and theatre search refinements
- Automated Playwright browser tests

## Attribution

- This product uses the TMDB API but is not endorsed or certified by TMDB.
- Map data and map markers use OpenStreetMap and Leaflet. Map data is copyrighted by OpenStreetMap contributors and available under the Open Database License.
- Cinema search uses the public Overpass API. Respect its public usage policies.
