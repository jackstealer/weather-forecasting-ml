"""
Score temperature forecasts and estimates on days no classic model was trained on.

forecast: 48 hours ahead, knowing only the past.
predict:  one hour up to a day ahead, also told that hour's humidity, pressure and wind.

Chronos-3 settings are chosen on an earlier month and reported on the latest
month, so the reported score is not the one the settings were picked with.

Run from the repository root, after ml.train:  python -m ml.backtest
"""
import json
from datetime import datetime

import numpy as np
import pandas as pd

from ml.chronos_forecaster import CONDITIONS, PAST_COVARIATES, ChronosForecaster, ramp
from ml.config.config import ENSEMBLE_WEIGHTS, MODELS_DIR
from ml.features import build_features_from_df
from ml.model_manager import model_manager
from ml.train import add_calendar, load_history

HOURS = 48
CITY_STEP = 3
PREDICT_HOURS = (3, 12, 24)
CANDIDATES = ("amazon/chronos-3-small", "amazon/chronos-3-base")


def make_windows(data: pd.DataFrame, origins, context_days: int):
    """Split each city at each origin into known history and the 48 hours to forecast."""
    past, future = [], []
    for origin in origins:
        for city, df in data.groupby("city"):
            key = f"{city}|{origin:%Y-%m-%d %H}"
            seen = df[(df["time"] < origin) & (df["time"] >= origin - pd.Timedelta(days=context_days))]
            ahead = df[(df["time"] >= origin) & (df["time"] < origin + pd.Timedelta(hours=HOURS))]
            if len(ahead) == HOURS and len(seen) == context_days * 24:
                past.append(seen.assign(id=key))
                future.append(ahead.assign(id=key, step=range(HOURS)))
    return pd.concat(past), pd.concat(future)


def chronos(forecaster, past, future, covariates):
    out = forecaster.forecast_many(past, HOURS, covariates)
    return future[["id", "time"]].merge(out, on=["id", "time"], how="left", validate="1:1")


def same_as_yesterday(past, future):
    last_day = past.groupby("id").tail(24).assign(step=lambda d: d.groupby("id").cumcount())
    lookup = last_day.set_index(["id", "step"])["temperature"]
    return lookup.loc[list(zip(future["id"], future["step"] % 24))].to_numpy()


def classic_models(rows):
    """Each classic model and the weighted ensemble, given these conditions."""
    X = model_manager.scaler.transform(build_features_from_df(add_calendar(rows)))
    out = {name: model_manager.models[name].predict(X) for name in ENSEMBLE_WEIGHTS}
    return {**out, "Classic ensemble": sum(out[name] * w for name, w in ENSEMBLE_WEIGHTS.items())}


def frozen_conditions(past, future):
    """The app's previous forecast: freeze the latest conditions and move only the clock."""
    columns = [*CONDITIONS, "wind_direction"]
    latest = past.groupby("id").tail(1).set_index("id")[columns]
    return classic_models(future.drop(columns=columns).join(latest, on="id"))["Classic ensemble"]


def predict_scores(forecaster, past, future):
    """Every method is told the true conditions at the target hour."""
    actual, found = [], {}
    for hours in PREDICT_HOURS:
        target = future[future["step"] == hours - 1].sort_values("id")
        out = forecaster.forecast_many(past, hours, CONDITIONS, ramp(past, hours, target))
        ours = out.groupby("id").tail(1).set_index("id")["temperature"].loc[target["id"]].to_numpy()
        actual.append(target["temperature"])
        for name, values in {"Chronos-3": ours, **classic_models(target)}.items():
            found.setdefault(name, []).append(values)
    return {name: score(np.concatenate(actual), np.concatenate(v)) for name, v in found.items()}


def score(actual, predicted):
    error = np.asarray(predicted) - np.asarray(actual)
    assert not np.isnan(error).any(), "a forecast is missing values"
    return {
        "MAE": float(np.abs(error).mean()),
        "RMSE": float(np.sqrt((error ** 2).mean())),
        "within_2c": float((np.abs(error) <= 2).mean()),
    }


def main() -> None:
    if not model_manager.load_models():
        raise SystemExit("Train the classic models first: python -m ml.train")
    data = load_history()
    data = data[data["city"].isin(data["city"].unique()[::CITY_STEP])]
    end = data["time"].max().floor("D") - pd.Timedelta(hours=HOURS)
    # A 77-hour step moves the start hour around the clock.
    report = pd.date_range(end=end, periods=9, freq="77h")
    select = pd.date_range(end=report[0] - pd.Timedelta(hours=HOURS), periods=4, freq="77h")

    trained_until = pd.Timestamp(model_manager.metadata["trained_until"])
    assert select[0] > trained_until, "backtest overlaps the training data"

    trials = {}
    windows = {days: make_windows(data, select, days) for days in (30, 90)}
    for model_id in CANDIDATES:
        forecaster = ChronosForecaster(model_id)
        for days, (past, future) in windows.items():
            for covariates in ((), tuple(PAST_COVARIATES)):
                pred = chronos(forecaster, past, future, list(covariates))
                trials[(model_id, days, covariates)] = score(future["temperature"], pred["temperature"])["MAE"]
                print(f"select {model_id} {days} days {covariates}: MAE {trials[(model_id, days, covariates)]:.3f}", flush=True)
        forecaster.unload()
    model_id, days, covariates = min(trials, key=trials.get)

    forecaster = ChronosForecaster(model_id)
    past, future = make_windows(data, report, days)
    pred = chronos(forecaster, past, future, list(covariates))
    actual = future["temperature"].to_numpy()
    methods = {
        "Chronos-3": pred["temperature"].to_numpy(),
        "Same as yesterday": same_as_yesterday(past, future),
        "Classic ensemble": frozen_conditions(past, future),
    }
    result = {
        "run_at": datetime.now().isoformat(),
        "model": forecaster.model_id,
        "context_days": days,
        "covariates": list(covariates),
        "horizon_hours": HOURS,
        "cities": int(data["city"].nunique()),
        "windows": int(future["id"].nunique()),
        "from": f"{report[0]:%Y-%m-%d}",
        "to": f"{data['time'].max():%Y-%m-%d}",
        "results": {name: score(actual, p) for name, p in methods.items()},
        "predict_hours": PREDICT_HOURS,
        "predict": predict_scores(forecaster, past, future),
        "selection": [{"model": m, "context_days": d, "covariates": c, "MAE": v} for (m, d, c), v in trials.items()],
        "band_coverage": float(((actual >= pred["low"]) & (actual <= pred["high"])).mean()),
    }
    (MODELS_DIR / "backtest.json").write_text(json.dumps(result, indent=2))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
