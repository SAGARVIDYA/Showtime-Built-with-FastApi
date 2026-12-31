import math
import os
import threading
import time
from datetime import date, datetime, time as dt_time, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

load_dotenv(Path(__file__).resolve().with_name(".env"))
token = (os.getenv("TMDB_TOKEN") or "").strip()
if token.lower().startswith("bearer "):
    token = token[7:].strip()

app = FastAPI(title="Showtime", version="2.0.0")

STATIC_DIR = Path(__file__).resolve().parent / "static"
TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/w500"
SEAT_CAPACITY = 100
SEAT_IDS = [f"{row}{number}" for row in "ABCDEFGHIJ" for number in range(1, 11)]
CHENNAI = {"lat": 13.0827, "lon": 80.2707}

bookings: list[dict[str, Any]] = []
theatre_cache: dict[str, dict[str, Any]] = {}
overpass_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}
booking_lock = threading.Lock()
OVERPASS_TTL_SECONDS = 15 * 60


def fetch_tmdb(url: str, params: dict[str, str] | None = None) -> Any:
    if not token:
        raise HTTPException(status_code=503, detail="TMDB_TOKEN is not configured.")

    headers = {"Authorization": f"Bearer {token}"}
    try:
        response = httpx.get(url, headers=headers, params=params, timeout=10.0)
    except httpx.TimeoutException as exc:
        raise HTTPException(status_code=504, detail="TMDB request timed out.") from exc
    except httpx.RequestError as exc:
        raise HTTPException(status_code=502, detail="Could not connect to TMDB.") from exc

    if response.status_code == 429:
        raise HTTPException(status_code=429, detail="TMDB rate limit reached. Try again shortly.")
    if response.status_code == 404:
        raise HTTPException(status_code=404, detail="TMDB resource not found.")
    if response.is_error:
        raise HTTPException(status_code=502, detail=f"TMDB returned HTTP {response.status_code}.")

    try:
        data = response.json()
    except ValueError as exc:
        raise HTTPException(status_code=502, detail="TMDB returned invalid JSON.") from exc

    if isinstance(data, dict) and data.get("success") is False:
        message = data.get("status_message")
        raise HTTPException(status_code=502, detail=f"TMDB rejected the request: {message or 'unknown TMDB error.'}")
    return data


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)
    a = math.sin(delta_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2) ** 2
    return radius * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def address_from_tags(tags: dict[str, Any]) -> str | None:
    if tags.get("addr:full"):
        return str(tags["addr:full"])
    parts = [
        tags.get("addr:housenumber"),
        tags.get("addr:street") or tags.get("addr:road"),
        tags.get("addr:suburb"),
        tags.get("addr:city"),
        tags.get("addr:postcode"),
    ]
    address = ", ".join(str(part) for part in parts if part)
    return address or tags.get("address") or None


def normalize_overpass_element(element: dict[str, Any], lat: float, lon: float) -> dict[str, Any] | None:
    element_type = element.get("type")
    element_id = element.get("id")
    if element_type not in {"node", "way", "relation"} or element_id is None:
        return None

    latitude = element.get("lat")
    longitude = element.get("lon")
    center = element.get("center")
    if latitude is None and isinstance(center, dict):
        latitude = center.get("lat")
    if longitude is None and isinstance(center, dict):
        longitude = center.get("lon")

    try:
        latitude = float(latitude)
        longitude = float(longitude)
    except (TypeError, ValueError):
        return None

    tags = element.get("tags") or {}
    name = tags.get("name") or tags.get("official_name") or "Unnamed cinema"
    address = address_from_tags(tags)
    theatre_id = f"osm-{element_type}-{element_id}"
    return {
        "theatre_id": theatre_id,
        "name": str(name),
        "latitude": latitude,
        "longitude": longitude,
        "address": address,
        "distance_km": round(haversine_km(lat, lon, latitude, longitude), 2),
        "osm_link": f"https://www.openstreetmap.org/{element_type}/{element_id}",
    }


def fetch_theatres(lat: float, lon: float, radius: int) -> list[dict[str, Any]]:
    cache_key = f"{lat:.4f},{lon:.4f},{radius}"
    cached = overpass_cache.get(cache_key)
    if cached and cached[0] > time.time():
        theatres = cached[1]
    else:
        query = f'[out:json][timeout:25];(nwr["amenity"="cinema"](around:{radius},{lat},{lon}););out tags center;'
        try:
            response = httpx.post(
                "https://overpass-api.de/api/interpreter",
                data={"data": query},
                timeout=25.0,
                headers={"User-Agent": "Showtime/2.0 portfolio-demo"},
            )
        except httpx.TimeoutException as exc:
            raise HTTPException(status_code=504, detail="Theatre location service timed out.") from exc
        except httpx.RequestError as exc:
            raise HTTPException(status_code=502, detail="Could not connect to the theatre location service.") from exc

        if response.status_code == 429:
            raise HTTPException(status_code=429, detail="Theatre location service rate limit reached. Try again shortly.")
        if response.status_code >= 500:
            raise HTTPException(status_code=502, detail="Theatre location service is temporarily unavailable.")
        if response.is_error:
            raise HTTPException(status_code=502, detail=f"Theatre location service returned HTTP {response.status_code}.")

        try:
            payload = response.json()
        except ValueError as exc:
            raise HTTPException(status_code=502, detail="Theatre location service returned invalid JSON.") from exc

        elements = payload.get("elements") if isinstance(payload, dict) else None
        if not isinstance(elements, list):
            raise HTTPException(status_code=502, detail="Theatre location service returned an unexpected response.")

        theatres = []
        for element in elements:
            theatre = normalize_overpass_element(element, lat, lon)
            if theatre:
                theatres.append(theatre)
        theatres.sort(key=lambda item: item["distance_km"])
        overpass_cache[cache_key] = (time.time() + OVERPASS_TTL_SECONDS, theatres)

    for theatre in theatres:
        theatre_cache[theatre["theatre_id"]] = theatre
    return theatres


class BookingRequest(BaseModel):
    movie_id: int = Field(..., gt=0)
    theatre_id: str = Field(..., min_length=1)
    customer_name: str = Field(..., min_length=1, max_length=100)
    tickets: int = Field(..., gt=0, le=10)
    seats: list[str] | None = None
    show_date: date
    show_time: dt_time


@app.get("/")
def get_token():
    return {"message": "welcome to movie booking", "app": "/app"}


@app.get("/movies")
def get_movies(page: int = Query(default=1, ge=1, le=500)):
    return fetch_tmdb("https://api.themoviedb.org/3/movie/popular", {"page": str(page)})


@app.get("/movies/search")
def search_movies(query: str = Query(..., min_length=1, max_length=100)):
    return fetch_tmdb("https://api.themoviedb.org/3/search/movie", {"query": query})


@app.get("/movies/{movie_id}")
def get_movie(movie_id: int):
    movie = fetch_tmdb(f"https://api.themoviedb.org/3/movie/{movie_id}")
    if not isinstance(movie, dict):
        raise HTTPException(status_code=502, detail="TMDB returned an unexpected movie response.")
    return movie


@app.get("/theatres/nearby")
def get_nearby_theatres(
    lat: float = Query(default=CHENNAI["lat"], ge=-90, le=90),
    lon: float = Query(default=CHENNAI["lon"], ge=-180, le=180),
    radius: int = Query(default=10000, ge=250, le=50000),
):
    theatres = fetch_theatres(lat, lon, radius)
    return {"count": len(theatres), "theatres": theatres}


def combination_key(movie_id: int, theatre_id: str, show_date: date, show_time: dt_time) -> tuple:
    return movie_id, theatre_id, show_date.isoformat(), show_time.strftime("%H:%M")


def active_tickets_for(key: tuple) -> int:
    return sum(record["tickets"] for record in bookings if record["status"] == "confirmed" and combination_key(record["movie_id"], record["theatre_id"], date.fromisoformat(record["show_date"]), dt_time.fromisoformat(record["show_time"])) == key)


def active_seats_for(key: tuple) -> list[str]:
    return [
        seat
        for record in bookings
        if record["status"] == "confirmed"
        and combination_key(
            record["movie_id"],
            record["theatre_id"],
            date.fromisoformat(record["show_date"]),
            dt_time.fromisoformat(record["show_time"]),
        ) == key
        for seat in record.get("seats", [])
    ]


@app.get("/availability")
def get_availability(movie_id: int = Query(..., gt=0), theatre_id: str = Query(..., min_length=1), show_date: date = Query(...), show_time: dt_time = Query(...)):
    with booking_lock:
        key = combination_key(movie_id, theatre_id, show_date, show_time)
        booked = active_tickets_for(key)
        booked_seats = active_seats_for(key)
        return {
            "capacity": SEAT_CAPACITY,
            "booked": booked,
            "available": SEAT_CAPACITY - booked,
            "booked_seats": booked_seats,
            "available_seats": [seat for seat in SEAT_IDS if seat not in booked_seats],
        }


@app.post("/bookings", status_code=201)
def create_booking(booking: BookingRequest):
    movie = fetch_tmdb(f"https://api.themoviedb.org/3/movie/{booking.movie_id}")
    if not isinstance(movie, dict) or not movie.get("title"):
        raise HTTPException(status_code=404, detail="Movie not found.")

    theatre = theatre_cache.get(booking.theatre_id)
    if theatre is None:
        raise HTTPException(status_code=404, detail="Theatre not found. Retrieve nearby theatres first.")

    with booking_lock:
        key = combination_key(booking.movie_id, booking.theatre_id, booking.show_date, booking.show_time)
        booked = active_tickets_for(key)
        available = SEAT_CAPACITY - booked
        if booking.tickets > available:
            raise HTTPException(status_code=409, detail=f"Only {available} seats available for this screening.")

        selected_seats = booking.seats
        if selected_seats is None:
            occupied_seats = set(active_seats_for(key))
            selected_seats = [seat for seat in SEAT_IDS if seat not in occupied_seats][:booking.tickets]
        elif (
            len(selected_seats) != booking.tickets
            or len(set(selected_seats)) != len(selected_seats)
            or any(seat not in SEAT_IDS for seat in selected_seats)
        ):
            raise HTTPException(status_code=422, detail="Choose a unique valid seat for each ticket.")

        occupied_seats = set(active_seats_for(key))
        if any(seat in occupied_seats for seat in selected_seats):
            raise HTTPException(status_code=409, detail="One or more selected seats are no longer available.")

        data: dict[str, Any] = {
            "booking_id": str(uuid4()),
            "movie_id": booking.movie_id,
            "movie_title": movie["title"],
            "poster_path": movie.get("poster_path"),
            "theatre_id": booking.theatre_id,
            "theatre_name": theatre["name"],
            "customer_name": booking.customer_name.strip(),
            "tickets": booking.tickets,
            "seats": selected_seats,
            "show_date": booking.show_date.isoformat(),
            "show_time": booking.show_time.strftime("%H:%M"),
            "booking_timestamp": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "status": "confirmed",
        }
        bookings.append(data)
        return data


@app.get("/bookings")
def get_bookings():
    with booking_lock:
        return list(bookings)


@app.delete("/bookings/{booking_id}")
def cancel_booking(booking_id: str):
    with booking_lock:
        for index, record in enumerate(bookings):
            if record["booking_id"] == booking_id:
                if record["status"] == "cancelled":
                    raise HTTPException(status_code=404, detail="Booking is already cancelled.")
                record["status"] = "cancelled"
                return {"message": "Booking cancelled.", "booking_id": booking_id}
    raise HTTPException(status_code=404, detail="Booking not found.")


@app.get("/app", include_in_schema=False)
def serve_app():
    return FileResponse(STATIC_DIR / "index.html")


if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")