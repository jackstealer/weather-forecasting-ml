"""
Train the three classic models on Open-Meteo history.

Run from the repository root:  python -m ml.train
"""
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta

import joblib
import numpy as np
import pandas as pd
import sklearn
import xgboost as xgb
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.preprocessing import StandardScaler

from ml.config.config import (
    DATA_DIR, FEATURE_NAMES_FILE, METADATA_FILE, MODEL_FILES, MODELS_DIR,
    RANDOM_STATE, SCALER_FILE, TRAIN_TEST_SPLIT, WORLD_CITIES,
)
from ml.features import FEATURE_COLS, build_features_from_df
from ml.open_meteo import fetch_history

HISTORY_DAYS = 730
HOLDOUT_DAYS = 75  # newest days are kept out of training for ml.backtest
CITY_STEP = 2      # every second city: stays inside Open-Meteo's hourly free limit
CACHE = DATA_DIR / "history.parquet"


def load_history() -> pd.DataFrame:
    """Two years of hourly weather for cities on every continent, cached on disk."""
    if CACHE.exists():
        return pd.read_parquet(CACHE)

    end = datetime.now() - timedelta(days=2)
    start = end - timedelta(days=HISTORY_DAYS)
    cities = list(WORLD_CITIES.items())[::CITY_STEP]

    def load(item):
        name, pos = item
        df = fetch_history(pos["lat"], pos["lon"], f"{start:%Y-%m-%d}", f"{end:%Y-%m-%d}")
        return df.assign(city=name, latitude=pos["lat"], longitude=pos["lon"])

    print(f"Downloading {HISTORY_DAYS} days for {len(cities)} cities...")
    with ThreadPoolExecutor(4) as pool:
        data = pd.concat(pool.map(load, cities), ignore_index=True)
    data.to_parquet(CACHE)
    return data


def add_calendar(data: pd.DataFrame) -> pd.DataFrame:
    local = data["local_time"].dt
    return data.assign(
        hour=local.hour, month=local.month,
        day_of_year=local.day_of_year, day_of_week=local.day_of_week,
    )


def main() -> None:
    data = load_history()
    data = data[data["time"] < data["time"].max() - pd.Timedelta(days=HOLDOUT_DAYS)]
    # Neighbouring hours are near-duplicates; every third one trains as well and faster.
    data = data[data["time"].dt.hour % 3 == 0].sort_values("time")
    data = add_calendar(data)

    X, y = build_features_from_df(data), data["temperature"]
    cutoff = int(len(X) * TRAIN_TEST_SPLIT)
    X_train, X_test = X.iloc[:cutoff], X.iloc[cutoff:]
    y_train, y_test = y.iloc[:cutoff], y.iloc[cutoff:]
    print(f"{len(X_train):,} training rows, {len(X_test):,} test rows")

    scaler = StandardScaler()
    X_train, X_test = scaler.fit_transform(X_train), scaler.transform(X_test)

    models = {
        "Linear Regression": LinearRegression(),
        "Random Forest": RandomForestRegressor(
            n_estimators=60, max_depth=12, min_samples_leaf=50,
            random_state=RANDOM_STATE, n_jobs=-1,
        ),
        "XGBoost": xgb.XGBRegressor(
            n_estimators=300, max_depth=6, learning_rate=0.1,
            subsample=0.7, colsample_bytree=0.7, min_child_weight=50,
            random_state=RANDOM_STATE, n_jobs=-1,
        ),
    }
    results = {}
    for name, model in models.items():
        pred = model.fit(X_train, y_train).predict(X_test)
        results[name] = {
            "train_MAE": float(mean_absolute_error(y_train, model.predict(X_train))),
            "MAE": float(mean_absolute_error(y_test, pred)),
            "RMSE": float(np.sqrt(mean_squared_error(y_test, pred))),
            "R2": float(r2_score(y_test, pred)),
        }
        joblib.dump(model, MODELS_DIR / MODEL_FILES[name], compress=3)
        print(f"{name:<20} MAE {results[name]['MAE']:.2f} (train {results[name]['train_MAE']:.2f})  R2 {results[name]['R2']:.3f}")

    joblib.dump(scaler, MODELS_DIR / SCALER_FILE)
    joblib.dump(FEATURE_COLS, MODELS_DIR / FEATURE_NAMES_FILE)
    metadata = {
        "trained_at": datetime.now().isoformat(),
        "data_source": "Open-Meteo archive",
        "trained_until": str(data["time"].iloc[cutoff]),
        "sklearn_version": sklearn.__version__,
        "xgboost_version": xgb.__version__,
        "num_features": len(FEATURE_COLS),
        "features": FEATURE_COLS,
        "split_type": "temporal",
        "test_split": TRAIN_TEST_SPLIT,
        "random_state": RANDOM_STATE,
        "cities": data["city"].unique().tolist(),
        "num_cities": int(data["city"].nunique()),
        "results": results,
    }
    (MODELS_DIR / METADATA_FILE).write_text(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
