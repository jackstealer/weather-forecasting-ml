"""
Hourly weather from Open-Meteo (free, no API key).

Every frame has a regular UTC `time` column plus `local_time` for the location.
"""
import time

import pandas as pd
import requests

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"

VARIABLES = {
    "temperature_2m": "temperature",
    "relative_humidity_2m": "humidity",
    "pressure_msl": "pressure",
    "wind_speed_10m": "wind_speed",
    "wind_direction_10m": "wind_direction",
}


class WeatherDataError(RuntimeError):
    """Open-Meteo could not supply usable data."""


def _get(url: str, params: dict, retries: int = 1) -> dict:
    params = {
        "wind_speed_unit": "ms",
        "timeformat": "unixtime",
        "timezone": "auto",
        **params,
    }
    for attempt in range(retries):
        try:
            response = requests.get(url, params=params, timeout=20)
            if response.status_code == 429 and attempt < retries - 1:
                time.sleep(20)  # the free tier limits calls per minute
                continue
            response.raise_for_status()
            return response.json()
        except (requests.RequestException, ValueError) as e:
            if attempt == retries - 1:
                raise WeatherDataError("Open-Meteo is unavailable. Try again in a minute.") from e
    raise WeatherDataError("Open-Meteo is busy. Try again in a minute.")


def _to_frame(data: dict) -> pd.DataFrame:
    df = pd.DataFrame(data["hourly"]).rename(columns=VARIABLES)
    df["time"] = pd.to_datetime(df["time"], unit="s")
    # shortcut: today's UTC offset is used for the whole range, so local_time is
    # one hour off across a daylight-saving change. Use zoneinfo if that matters.
    df["local_time"] = df["time"] + pd.Timedelta(seconds=data["utc_offset_seconds"])
    return df


def fetch_history(lat: float, lon: float, start: str, end: str) -> pd.DataFrame:
    """Hourly observations between two ISO dates, inclusive."""
    data = _get(
        ARCHIVE_URL,
        {"latitude": lat, "longitude": lon, "start_date": start, "end_date": end,
         "hourly": ",".join(VARIABLES)},
        retries=6,
    )
    return _to_frame(data).dropna().reset_index(drop=True)


_recent = {}


def fetch_recent(lat: float, lon: float, past_days: int) -> pd.DataFrame:
    """`_download_recent`, remembered for ten minutes. Treat the result as read-only."""
    key = (round(lat, 3), round(lon, 3), past_days)
    stored = _recent.get(key)
    if stored is None or time.monotonic() - stored[0] > 600:
        if len(_recent) > 300:
            _recent.clear()
        stored = _recent[key] = (time.monotonic(), _download_recent(lat, lon, past_days))
    return stored[1]


def _download_recent(lat: float, lon: float, past_days: int) -> pd.DataFrame:
    """Hourly observations for the last `past_days` days, up to the current hour."""
    data = _get(
        FORECAST_URL,
        {"latitude": lat, "longitude": lon, "past_days": past_days, "forecast_days": 1,
         "hourly": ",".join(VARIABLES)},
    )
    df = _to_frame(data)
    now = pd.Timestamp.now(tz="UTC").tz_localize(None)
    df = df[df["time"] <= now].reset_index(drop=True)
    if df["temperature"].notna().sum() < 48:
        raise WeatherDataError("Not enough recent weather history for this location.")
    return df
