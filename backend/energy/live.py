"""Hourly electricity use from public, opt-in heat-pump meters."""

import json
import logging
from threading import Lock
from time import monotonic
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import pandas as pd

from .data import MIN_HISTORY, history_frame
from .store import DB_PATH, load_snapshot, save_snapshot

PROVIDER = "https://heatpumpmonitor.org"
REFRESH_SECONDS = 300
HISTORY_HOURS = 70 * 24
LOCATIONS = {
    "bristol": {"country": "United Kingdom", "city": "Bristol", "timezone": "Europe/London", "system": 754},
    "london": {"country": "United Kingdom", "city": "London", "timezone": "Europe/London", "system": 445},
    "saint-quentin": {"country": "France", "city": "Saint-Quentin", "timezone": "Europe/Paris", "system": 1461},
}
DEFAULT_LOCATION = "bristol"
_locks = {key: Lock() for key in LOCATIONS}
_cached = {}


def _hourly_series(rows, name):
    frame = pd.DataFrame(rows, columns=["timestamp", name])
    frame["timestamp"] = pd.to_datetime(frame["timestamp"], utc=True)
    return pd.to_numeric(frame.set_index("timestamp")[name], errors="coerce").sort_index()


def fetch_history(system, timezone, previous=None):
    now = pd.Timestamp.now(tz="UTC").floor("h")
    start = now - pd.Timedelta(hours=HISTORY_HOURS)
    if previous is not None:
        start = max(start, min(now - pd.Timedelta(hours=24), previous.index[-1] - pd.Timedelta(hours=24)))
    query = urlencode({
        "id": system,
        "feeds": "heatpump_elec_kwh,heatpump_outsideT",
        "start": start.strftime("%d-%m-%YZ%H:%M:%S"),
        "end": now.strftime("%d-%m-%YZ%H:%M:%S"),
        "interval": 3600,
        "average": 0,
        "timeformat": "iso8601",
    })
    request = Request(f"{PROVIDER}/timeseries/data?{query}", headers={
        "Accept": "application/json", "User-Agent": "SmartForecast/1.0",
    })
    with urlopen(request, timeout=18) as response:
        payload = json.load(response)

    boundaries = pd.date_range(start, now, freq="h", name="timestamp")
    meter = _hourly_series(payload["heatpump_elec_kwh"], "meter_kwh").reindex(boundaries)
    temperature = _hourly_series(payload.get("heatpump_outsideT", []), "temperature_c")
    hourly = pd.DataFrame({
        "energy_kwh": meter.diff().shift(-1),
        "temperature_c": temperature.reindex(boundaries).astype(float),
    }).iloc[:-1]
    hourly = hourly.loc[hourly.energy_kwh.ge(0)]
    if previous is not None:
        earlier = previous.loc[~previous.index.isin(hourly.index)]
        hourly = pd.concat([earlier, hourly]).sort_index()
    if hourly.empty:
        raise ValueError("The source returned no complete meter intervals.")

    # Train only on contiguous readings. A missing counter boundary never becomes zero use.
    boundaries = hourly.index.to_series().diff().ne(pd.Timedelta(hours=1)).to_numpy()
    last_break = boundaries.nonzero()[0][-1]
    hourly = hourly.iloc[last_break:].tail(HISTORY_HOURS)
    if len(hourly) < MIN_HISTORY:
        raise ValueError("The meter has less than 35 days of contiguous hourly history.")
    return history_frame(hourly.reset_index(), timezone, allow_missing_weather=True)


def get_live_snapshot(location):
    config = LOCATIONS[location]
    path = DB_PATH.with_name(f"{DB_PATH.stem}-{location}{DB_PATH.suffix}")
    with _locks[location]:
        checked_at, snapshot, delayed = _cached.get(location, (-REFRESH_SECONDS, None, False))
        if monotonic() - checked_at < REFRESH_SECONDS:
            return snapshot, delayed
        if snapshot is None:
            snapshot = load_snapshot(path)
        previous = snapshot[1] if snapshot else None
        try:
            history = fetch_history(config["system"], config["timezone"], previous)
            if previous is None or not history.equals(previous):
                metadata = {
                    "building": f"{config['city']} heat pump",
                    "timezone": config["timezone"],
                    "source": "live",
                    "source_name": "HeatpumpMonitor.org",
                    "source_url": f"{PROVIDER}/system/view?id={config['system']}",
                    "scope": "Heat pump electricity",
                }
                snapshot = save_snapshot(history, metadata, path)
            delayed = False
        except (OSError, ValueError, KeyError, TypeError) as error:
            logging.getLogger(__name__).warning("Live feed %s: %s", location, error)
            delayed = True
        _cached[location] = (monotonic(), snapshot, delayed)
        return snapshot, delayed
