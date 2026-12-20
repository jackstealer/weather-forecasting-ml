"""API checks that need no network, GPU or trained models."""
import numpy as np
import pandas as pd
import pytest

import backend.app as api
from ml.chronos_forecaster import ramp
from ml.open_meteo import WeatherDataError

PLACE = {"latitude": 40.7, "longitude": -74.0}
CONDITIONS = {
    **PLACE, "humidity": 60, "pressure": 1013, "wind_speed": 5, "wind_direction": 180,
    "hours_from_now": 6,
}


def recent_frame(hours=96, offset=-5):
    time = pd.date_range("2026-01-01", periods=hours, freq="h")
    return pd.DataFrame({
        "time": time, "local_time": time + pd.Timedelta(hours=offset),
        "temperature": 10 + 5 * np.sin(np.arange(hours) * 2 * np.pi / 24),
        "humidity": 60.0, "pressure": 1013.0, "wind_speed": 4.0, "wind_direction": 90.0,
    })


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(api.model_manager, "is_loaded", lambda: True)
    monkeypatch.setattr(api.model_manager, "predict_all", lambda X: {"XGBoost": 20.0, "Ensemble": 20.0})
    monkeypatch.setattr(api, "fetch_recent", lambda *a: recent_frame())

    def fake_forecast(recent, hours):
        time = recent["time"].iloc[-1] + pd.to_timedelta(np.arange(1, hours + 1), unit="h")
        return pd.DataFrame({"time": time, "low": 8.0, "temperature": 10.0, "high": 12.0})

    monkeypatch.setattr(api.forecaster, "forecast", fake_forecast)
    monkeypatch.setattr(api.forecaster, "predict_under", lambda *a: {"low": 15.0, "temperature": 17.0, "high": 19.0})
    return api.app.test_client()


def test_health(client):
    assert client.get("/api/health").json["status"] == "healthy"


def test_predict(client):
    r = client.post("/api/predict", json=CONDITIONS)
    assert r.status_code == 200
    assert r.json["prediction"] == 17.0 and r.json["low"] == 15.0
    assert r.json["predictions"]["Ensemble"] == 20.0
    assert r.json["time"] == "2026-01-05T00:00:00"  # 18:00 local plus six hours


def test_predict_falls_back_when_chronos_fails(client, monkeypatch):
    def broken(*a):
        raise RuntimeError("still downloading")

    monkeypatch.setattr(api.forecaster, "predict_under", broken)
    r = client.post("/api/predict", json=CONDITIONS)
    assert r.status_code == 200
    assert r.json["prediction"] == 20.0 and "low" not in r.json


def test_ramp_ends_on_the_requested_conditions():
    past = recent_frame().assign(id="a")
    known = ramp(past, 4, pd.DataFrame([{"id": "a", "humidity": 80, "pressure": 1000, "wind_speed": 8}]))
    assert known["humidity"].tolist() == [65, 70, 75, 80]
    assert known["time"].iloc[0] == past["time"].iloc[-1] + pd.Timedelta(hours=1)


@pytest.mark.parametrize("field,value", [
    ("humidity", None), ("humidity", "wet"), ("humidity", 140), ("pressure", "nan"),
    ("latitude", 99), ("hours_from_now", 25), ("hours_from_now", 0),
])
def test_predict_rejects_bad_values(client, field, value):
    r = client.post("/api/predict", json={**CONDITIONS, field: value})
    assert r.status_code == 400
    assert field.split("_")[0] in r.json["error"].lower()


def test_body_must_be_an_object(client):
    assert client.post("/api/predict", data="hello").status_code == 400
    assert client.post("/api/forecast", json=[1]).status_code == 400


def test_forecast_is_in_local_time_and_starts_after_now(client):
    r = client.post("/api/forecast", json={**PLACE, "hours_ahead": 48})
    assert r.status_code == 200
    body = r.json
    assert len(body["forecast"]) == 48 and len(body["history"]) == 24
    last_seen = pd.Timestamp(body["history"][-1]["time"])
    assert pd.Timestamp(body["forecast"][0]["time"]) == last_seen + pd.Timedelta(hours=1)
    assert last_seen == pd.Timestamp("2026-01-04T18:00")  # 23:00 UTC at UTC-5


@pytest.mark.parametrize("hours", [0, -4, 100000, "soon"])
def test_forecast_rejects_bad_horizon(client, hours):
    assert client.post("/api/forecast", json={**PLACE, "hours_ahead": hours}).status_code == 400


def test_open_meteo_outage_is_a_readable_502(client, monkeypatch):
    def down(*a):
        raise WeatherDataError("Open-Meteo is unavailable. Try again in a minute.")

    monkeypatch.setattr(api, "fetch_recent", down)
    r = client.post("/api/forecast", json=PLACE)
    assert r.status_code == 502
    assert "Open-Meteo" in r.json["error"]


def test_current_conditions_feed_predict(client):
    w = client.post("/api/weather/coordinates", json=PLACE).json["weather"]
    assert w["datetime"] == "2026-01-04T18:00:00"
    assert client.post("/api/predict", json=w).status_code == 200
