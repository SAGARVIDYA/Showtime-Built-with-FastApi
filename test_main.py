from unittest.mock import patch

from fastapi.testclient import TestClient

import main


client = TestClient(main.app)


def setup_function():
    main.bookings.clear()
    main.theatre_cache.clear()
    main.overpass_cache.clear()


def test_root():
    response = client.get("/")
    assert response.status_code == 200
    assert response.json()["app"] == "/app"


def test_popular_movies_mocked():
    payload = {"results": [{"id": 1, "title": "Test Movie"}]}
    with patch("main.fetch_tmdb", return_value=payload):
        response = client.get("/movies")
    assert response.status_code == 200
    assert response.json() == payload


def test_movie_detail_invalid_id_mocked():
    with patch("main.fetch_tmdb", side_effect=main.HTTPException(status_code=404, detail="TMDB resource not found.")):
        response = client.get("/movies/999999999")
    assert response.status_code == 404


def test_nearby_theatres_mocked():
    theatres = [{
        "theatre_id": "osm-node-123",
        "name": "Test Cinema",
        "latitude": 13.08,
        "longitude": 80.27,
        "address": "Chennai",
        "distance_km": 1.0,
        "osm_link": "https://www.openstreetmap.org/node/123",
    }]
    with patch("main.fetch_theatres", return_value=theatres):
        response = client.get("/theatres/nearby")
    assert response.status_code == 200
    assert response.json()["count"] == 1
    main.theatre_cache.update({theatre["theatre_id"]: theatre for theatre in theatres})


def test_availability_initial():
    response = client.get("/availability", params={
        "movie_id": 10,
        "theatre_id": "osm-node-123",
        "show_date": "2027-01-10",
        "show_time": "18:30:00",
    })
    assert response.status_code == 200
    assert response.json() == {
        "capacity": 100,
        "booked": 0,
        "available": 100,
        "booked_seats": [],
        "available_seats": [f"{row}{number}" for row in "ABCDEFGHIJ" for number in range(1, 11)],
    }


def test_booking_create_and_cancel():
    theatre = {
        "theatre_id": "osm-node-123",
        "name": "Test Cinema",
        "latitude": 13.08,
        "longitude": 80.27,
        "address": "Chennai",
        "distance_km": 1.0,
        "osm_link": "https://www.openstreetmap.org/node/123",
    }
    main.theatre_cache[theatre["theatre_id"]] = theatre
    movie = {"title": "Test Movie", "poster_path": "/test.jpg"}
    payload = {
        "movie_id": 10,
        "theatre_id": "osm-node-123",
        "customer_name": "Test User",
        "tickets": 4,
        "show_date": "2027-01-10",
        "show_time": "18:30:00",
    }
    with patch("main.fetch_tmdb", return_value=movie):
        response = client.post("/bookings", json=payload)
    assert response.status_code == 201
    booking = response.json()
    assert booking["status"] == "confirmed"
    assert booking["seats"] == ["A1", "A2", "A3", "A4"]

    availability = client.get("/availability", params={
        "movie_id": 10,
        "theatre_id": "osm-node-123",
        "show_date": "2027-01-10",
        "show_time": "18:30:00",
    })
    assert availability.json()["booked"] == 4
    assert availability.json()["available"] == 96
    assert availability.json()["booked_seats"] == ["A1", "A2", "A3", "A4"]

    cancelled = client.delete(f"/bookings/{booking['booking_id']}")
    assert cancelled.status_code == 200
    availability = client.get("/availability", params={
        "movie_id": 10,
        "theatre_id": "osm-node-123",
        "show_date": "2027-01-10",
        "show_time": "18:30:00",
    })
    assert availability.json()["available"] == 100


def test_booking_reserves_selected_seats_for_screening():
    theatre = {"theatre_id": "osm-node-123", "name": "Test Cinema"}
    main.theatre_cache[theatre["theatre_id"]] = theatre
    payload = {
        "movie_id": 10,
        "theatre_id": "osm-node-123",
        "customer_name": "Test User",
        "tickets": 2,
        "seats": ["C3", "C4"],
        "show_date": "2027-01-10",
        "show_time": "18:30:00",
    }
    with patch("main.fetch_tmdb", return_value={"title": "Test Movie"}):
        response = client.post("/bookings", json=payload)
        duplicate = client.post("/bookings", json={**payload, "customer_name": "Second User"})

    assert response.status_code == 201
    assert response.json()["seats"] == ["C3", "C4"]
    assert duplicate.status_code == 409


def test_booking_rejects_seat_count_mismatch():
    theatre = {"theatre_id": "osm-node-123", "name": "Test Cinema"}
    main.theatre_cache[theatre["theatre_id"]] = theatre
    with patch("main.fetch_tmdb", return_value={"title": "Test Movie"}):
        response = client.post("/bookings", json={
            "movie_id": 10,
            "theatre_id": "osm-node-123",
            "customer_name": "Test User",
            "tickets": 2,
            "seats": ["D1"],
            "show_date": "2027-01-10",
            "show_time": "18:30:00",
        })

    assert response.status_code == 422


def test_invalid_tickets():
    response = client.post("/bookings", json={
        "movie_id": 10,
        "theatre_id": "osm-node-123",
        "customer_name": "Test User",
        "tickets": 11,
        "show_date": "2027-01-10",
        "show_time": "18:30:00",
    })
    assert response.status_code == 422


def test_invalid_theatre():
    with patch("main.fetch_tmdb", return_value={"title": "Test Movie", "poster_path": "/test.jpg"}):
        response = client.post("/bookings", json={
            "movie_id": 10,
            "theatre_id": "osm-node-missing",
            "customer_name": "Test User",
            "tickets": 2,
            "show_date": "2027-01-10",
            "show_time": "18:30:00",
        })
    assert response.status_code == 404


def test_insufficient_seats():
    theatre = {"theatre_id": "osm-node-123", "name": "Test Cinema"}
    main.theatre_cache[theatre["theatre_id"]] = theatre
    movie = {"title": "Test Movie", "poster_path": "/test.jpg"}
    payload = {
        "movie_id": 10,
        "theatre_id": "osm-node-123",
        "customer_name": "Test User",
        "tickets": 10,
        "show_date": "2027-01-10",
        "show_time": "18:30:00",
    }
    with patch("main.fetch_tmdb", return_value=movie):
        for _ in range(10):
            first = client.post("/bookings", json=payload)
            assert first.status_code == 201

    payload["customer_name"] = "Second User"
    with patch("main.fetch_tmdb", return_value=movie):
        second = client.post("/bookings", json=payload)
    assert second.status_code == 409
