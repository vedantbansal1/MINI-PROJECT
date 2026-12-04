import numpy as np
import pandas as pd
from xgboost import XGBRegressor

from .data import HISTORY_WINDOW, HORIZON, MIN_HISTORY


def feature_rows(history, origins, timezone, future=None):
    """Build 24 direct predictions per origin using only meter data at or before it."""
    leads = np.tile(np.arange(1, HORIZON + 1), len(origins))
    origins = np.repeat(origins, HORIZON)
    targets = origins + leads
    times = (history.index[0] + pd.to_timedelta(targets, unit="h")).tz_convert(timezone)
    energy = history["energy_kwh"].to_numpy()
    temperature = history["temperature_c"].to_numpy()[targets - HORIZON]
    if future is not None:
        temperature = future["temperature_c"].to_numpy()

    recent = history["energy_kwh"].rolling(HORIZON).mean().to_numpy()
    features = pd.DataFrame({
        "lead": leads,
        "hour_sin": np.sin(2 * np.pi * times.hour / 24),
        "hour_cos": np.cos(2 * np.pi * times.hour / 24),
        "weekday": times.dayofweek,
        "temperature_c": temperature,
        "last_energy": energy[origins],
        "previous_day_kwh": energy[targets - HORIZON],
        "previous_week_kwh": energy[targets - HISTORY_WINDOW],
        "recent_average_kwh": recent[origins],
    })
    if "occupancy" in history:
        occupancy = (
            history["occupancy"].to_numpy()[targets - HISTORY_WINDOW]
            if future is None else future["occupancy"].to_numpy()
        )
        features.insert(5, "occupancy", occupancy)
    return features


def new_model():
    return XGBRegressor(
        objective="reg:squarederror",
        n_estimators=220,
        max_depth=4,
        learning_rate=0.07,
        subsample=0.9,
        colsample_bytree=0.9,
        tree_method="hist",
        n_jobs=1,
        random_state=33,
    )


def targets_at(origins):
    return (origins[:, None] + np.arange(1, HORIZON + 1)).ravel()


def fit_model(history, stop, timezone):
    origins = np.arange(HISTORY_WINDOW - 1, stop - HORIZON, 6)
    features = feature_rows(history, origins, timezone)
    return new_model().fit(features, history["energy_kwh"].to_numpy()[targets_at(origins)])


def records(frame):
    rounded = frame.round(3).astype(object)
    values = rounded.where(pd.notna(rounded), None).to_dict("records")
    return [
        {"timestamp": timestamp.isoformat(), **row}
        for timestamp, row in zip(frame.index, values, strict=True)
    ]


def train(history, timezone):
    if len(history) < MIN_HISTORY:
        raise ValueError("Provide at least 35 days of hourly building history.")
    split = int(len(history) * 0.8)
    evaluation_model = fit_model(history, split, timezone)
    origins = np.arange(split - 1, len(history) - HORIZON, HORIZON)
    targets = targets_at(origins)
    features = feature_rows(history, origins, timezone)
    actual = history["energy_kwh"].to_numpy()[targets]
    predicted = np.maximum(0, evaluation_model.predict(features))
    baseline = features["previous_day_kwh"].to_numpy()
    error = actual - predicted
    comparison = pd.DataFrame({
        "actual_kwh": actual[-HORIZON:],
        "forecast_kwh": predicted[-HORIZON:],
        "baseline_kwh": baseline[-HORIZON:],
    }, index=history.index[targets[-HORIZON:]])
    metrics = {
        "mae_kwh": round(float(np.mean(np.abs(error))), 3),
        "rmse_kwh": round(float(np.sqrt(np.mean(error ** 2))), 3),
        "baseline_mae_kwh": round(float(np.mean(np.abs(actual - baseline))), 3),
        "holdout_hours": len(targets),
        "holdout_start": history.index[targets[0]].isoformat(),
        "holdout_end": history.index[targets[-1]].isoformat(),
        "example": records(comparison),
    }
    return fit_model(history, len(history), timezone), metrics


def forecast(model, history, timezone, future=None):
    hours = pd.date_range(history.index[-1] + pd.Timedelta(hours=1), periods=HORIZON, freq="h")
    if future is not None and not future.index.equals(hours):
        raise ValueError("Supply exactly the 24 hours immediately after the latest meter reading.")
    features = feature_rows(history, np.array([len(history) - 1]), timezone, future)
    result = pd.DataFrame({
        "energy_kwh": np.maximum(0, model.predict(features)),
        "temperature_c": features["temperature_c"],
    })
    if "occupancy" in features:
        result["occupancy"] = features["occupancy"]
    return result.set_axis(hours)
