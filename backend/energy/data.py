from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

HORIZON = 24
HISTORY_WINDOW = 168
MIN_HISTORY = 24 * 35
HISTORY_COLUMNS = ["energy_kwh", "temperature_c"]


def hourly_frame(frame, columns, timezone, *, allow_missing_weather=False):
    """Validate the input and use a UTC index for elapsed-hour calculations."""
    ZoneInfo(timezone)
    missing = set(["timestamp", *columns]) - set(frame.columns)
    if missing:
        raise ValueError(f"Missing columns: {', '.join(sorted(missing))}.")
    if frame.empty:
        raise ValueError("The input has no readings.")

    stamps = [pd.Timestamp(value) for value in frame["timestamp"]]
    if any(pd.isna(value) for value in stamps):
        raise ValueError("Every reading needs a timestamp.")
    aware = [value.tzinfo is not None for value in stamps]
    if any(aware) and not all(aware):
        raise ValueError("Use either offset-aware timestamps or local timestamps throughout.")
    if all(aware):
        index = pd.DatetimeIndex(pd.to_datetime(stamps, utc=True))
    else:
        try:
            index = pd.DatetimeIndex(stamps).tz_localize(timezone).tz_convert("UTC")
        except Exception as error:
            raise ValueError("Ambiguous or nonexistent local times require explicit UTC offsets.") from error

    values = frame[columns].apply(pd.to_numeric, errors="raise").astype(float)
    required = values.drop(columns="temperature_c") if allow_missing_weather else values
    if not np.isfinite(required.to_numpy()).all() or np.isinf(values.to_numpy()).any():
        raise ValueError("All required readings must be finite numbers.")
    for column in ("energy_kwh", "occupancy"):
        if column in columns and (values[column] < 0).any():
            raise ValueError(f"{column} must be nonnegative.")
    values.index = index.rename("timestamp")
    values = values.sort_index()
    expected = pd.date_range(values.index[0], periods=len(values), freq="h")
    if not values.index.equals(expected):
        raise ValueError("Timestamps must be hourly and have no gaps or duplicates.")
    return values


def history_frame(frame, timezone, *, allow_missing_weather=False):
    columns = [*HISTORY_COLUMNS, "occupancy"] if "occupancy" in frame else HISTORY_COLUMNS
    return hourly_frame(frame, columns, timezone, allow_missing_weather=allow_missing_weather)
