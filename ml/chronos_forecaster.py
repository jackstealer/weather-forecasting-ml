"""
Temperature forecasts from Amazon's pretrained Chronos-3 model (Hugging Face, Apache-2.0).

The settings below won the selection step of ml.backtest. Set CHRONOS_MODEL to override the model.
"""
import gc
import os
import threading

import pandas as pd

from ml.utils.logger import setup_logger

logger = setup_logger(__name__)

GPU_MODEL = "amazon/chronos-3-small"
CPU_MODEL = "amazon/chronos-3-mini"
QUANTILES = [0.1, 0.5, 0.9]
CONTEXT_DAYS = 90
MAX_HOURS = 168
CONDITIONS = ["humidity", "pressure", "wind_speed"]
PAST_COVARIATES = CONDITIONS


class ChronosForecaster:
    def __init__(self, model_id: str | None = None):
        self._pipeline = None
        self._lock = threading.Lock()
        self.model_id = model_id or os.getenv("CHRONOS_MODEL")

    def is_loaded(self) -> bool:
        return self._pipeline is not None

    def load(self):
        with self._lock:
            if self._pipeline is None:
                import torch
                from chronos import Chronos3Pipeline

                gpu = torch.cuda.is_available()
                self.model_id = self.model_id or (GPU_MODEL if gpu else CPU_MODEL)
                logger.info(f"Loading {self.model_id} on {'GPU' if gpu else 'CPU'}")
                self._pipeline = Chronos3Pipeline.from_pretrained(self.model_id, device_map="cuda" if gpu else "cpu")
        return self._pipeline

    def unload(self):
        """Free the GPU before loading another model."""
        import torch

        self._pipeline = None
        gc.collect()
        torch.cuda.empty_cache()

    def forecast_many(self, frame: pd.DataFrame, hours: int, covariates=PAST_COVARIATES,
                      known: pd.DataFrame | None = None) -> pd.DataFrame:
        """
        Forecast every series in `frame` (columns: id, time, temperature, covariates).

        `known` (id, time, covariates) gives the covariates over the hours to forecast.
        Returns id, time, low, temperature, high; low to high is the 80% band.
        """
        pipeline = self.load()
        columns = ["id", "time", *covariates]
        with self._lock:  # one inference at a time: a 6 GB GPU has no room for two
            out = pipeline.predict_df(
                frame[[*columns, "temperature"]],
                future_df=None if known is None else known[columns],
                prediction_length=hours,
                quantile_levels=QUANTILES,
                id_column="id",
                timestamp_column="time",
                target="temperature",
            )
        out = out.rename(columns={"0.1": "low", "0.5": "temperature", "0.9": "high"})
        return out[["id", "time", "low", "temperature", "high"]]

    def forecast(self, recent: pd.DataFrame, hours: int) -> pd.DataFrame:
        """Forecast one location from `open_meteo.fetch_recent` output."""
        return self.forecast_many(recent.assign(id="location"), hours)

    def predict_under(self, recent: pd.DataFrame, hours: int, conditions: dict):
        """Temperature `hours` from now if the weather moves steadily to `conditions`."""
        past = recent.tail(CONTEXT_DAYS * 24).assign(id="location")
        known = ramp(past, hours, pd.DataFrame([{"id": "location", **conditions}]))
        return self.forecast_many(past, hours, CONDITIONS, known).iloc[-1]


def ramp(past: pd.DataFrame, hours: int, goals: pd.DataFrame) -> pd.DataFrame:
    """Covariates moving in a straight line from each series' latest values to its goal."""
    latest = past.groupby("id").tail(1).set_index("id")
    goals = goals.set_index("id")
    steps = []
    for h in range(1, hours + 1):
        row = latest[CONDITIONS] + (goals[CONDITIONS].loc[latest.index] - latest[CONDITIONS]) * h / hours
        steps.append(row.assign(time=latest["time"] + pd.Timedelta(hours=h)))
    return pd.concat(steps).reset_index().sort_values(["id", "time"])


forecaster = ChronosForecaster()
