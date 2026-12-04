import json
import os
import sqlite3
from argparse import ArgumentParser
from contextlib import closing
from io import StringIO
from pathlib import Path

import pandas as pd

from .data import history_frame
from .model import new_model, train

DB_PATH = Path(os.getenv("ENERGY_DB", Path(__file__).resolve().parents[1] / "runtime" / "energy.sqlite3"))


def save_snapshot(history, metadata, path=DB_PATH):
    model, metrics = train(history, metadata["timezone"])
    metadata = {**metadata, "metrics": metrics}
    path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("""
            CREATE TABLE IF NOT EXISTS snapshot (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                model BLOB NOT NULL,
                history TEXT NOT NULL,
                metadata TEXT NOT NULL
            )
        """)
        db.execute(
            """INSERT INTO snapshot VALUES (1, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET model=excluded.model,
               history=excluded.history, metadata=excluded.metadata""",
            (bytes(model.get_booster().save_raw(raw_format="ubj")), history.to_csv(), json.dumps(metadata)),
        )
    return model, history, metadata


def load_snapshot(path=DB_PATH):
    if not path.exists():
        return None
    with closing(sqlite3.connect(path)) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='snapshot'").fetchone():
            return None
        row = db.execute("SELECT model, history, metadata FROM snapshot WHERE id = 1").fetchone()
    if row is None:
        return None
    model_bytes, history_csv, metadata_json = row
    metadata = json.loads(metadata_json)
    if metadata["source"] not in {"live", "building"}:
        return None
    history = history_frame(
        pd.read_csv(StringIO(history_csv), float_precision="round_trip"), metadata["timezone"],
        allow_missing_weather=metadata["source"] == "live",
    )
    model = new_model()
    model.load_model(bytearray(model_bytes))
    return model, history, metadata


def prepare_building_snapshot():
    source_csv = os.getenv("ENERGY_HISTORY_CSV")
    if source_csv:
        timezone = os.getenv("BUILDING_TIMEZONE", "UTC")
        building = os.getenv("BUILDING_NAME", "Building 01")
        history = history_frame(pd.read_csv(source_csv), timezone)
        return save_snapshot(history, {"building": building, "timezone": timezone, "source": "building"})
    return load_snapshot()


if __name__ == "__main__":
    parser = ArgumentParser(description="Train and store the building forecast model.")
    parser.add_argument("csv", type=Path, help="Building history CSV")
    parser.add_argument("--building", default="Building 01")
    parser.add_argument("--timezone", default="UTC")
    args = parser.parse_args()
    history = history_frame(pd.read_csv(args.csv), args.timezone)
    save_snapshot(history, {"building": args.building, "timezone": args.timezone, "source": "building"})
    print(f"Saved {len(history)} readings and the trained model to {DB_PATH}")
