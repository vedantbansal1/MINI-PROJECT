import os
from contextlib import asynccontextmanager
from datetime import datetime

import pandas as pd
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, FiniteFloat

from energy.data import HORIZON, hourly_frame
from energy.live import DEFAULT_LOCATION, LOCATIONS, get_live_snapshot
from energy.model import forecast, records
from energy.store import prepare_building_snapshot


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.building = prepare_building_snapshot()
    yield


app = FastAPI(title="SmartForecast API", version="1.0.0", lifespan=lifespan)
origins = os.getenv("FRONTEND_ORIGINS", "http://localhost:5173,http://localhost:4173")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip().rstrip("/") for origin in origins.split(",") if origin.strip()],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


class FutureHour(BaseModel):
    timestamp: datetime
    temperature_c: FiniteFloat | None
    occupancy: FiniteFloat | None = Field(default=None, ge=0)


class Scenario(BaseModel):
    hours: list[FutureHour] = Field(min_length=HORIZON, max_length=HORIZON)


@app.get("/api/health")
def health():
    return {"status": "ready"}


@app.get("/api/dashboard")
def dashboard(location: str | None = None):
    location, (model, history, metadata), refresh_failed = get_snapshot(location)
    meter_through = history.index[-1] + pd.Timedelta(hours=1)
    delayed = refresh_failed or (
        metadata["source"] == "live" and pd.Timestamp.now(tz="UTC") - meter_through > pd.Timedelta(hours=2)
    )
    return {
        **metadata,
        "location": location,
        "as_of": history.index[-1].isoformat(),
        "meter_through": meter_through.isoformat(),
        "delayed": delayed,
        "history": records(history.tail(168)),
        "forecast": records(forecast(model, history, metadata["timezone"])),
    }


@app.get("/api/locations")
def locations():
    sites = [{"id": key, "country": item["country"], "city": item["city"]} for key, item in LOCATIONS.items()]
    if app.state.building is not None:
        country = os.getenv("BUILDING_COUNTRY", "My building")
        city = os.getenv("BUILDING_CITY", app.state.building[2]["building"])
        sites.append({"id": "building", "country": country, "city": city})
    return {"locations": sites, "default": "building" if app.state.building else DEFAULT_LOCATION}


def get_snapshot(location):
    location = location or ("building" if app.state.building else DEFAULT_LOCATION)
    if location == "building" and app.state.building is not None:
        return location, app.state.building, False
    if location not in LOCATIONS:
        raise HTTPException(status_code=404, detail="This location has no configured meter.")
    snapshot, delayed = get_live_snapshot(location)
    if snapshot is None:
        raise HTTPException(status_code=503, detail="This meter is temporarily unavailable. Try again shortly.")
    return location, snapshot, delayed


@app.post("/api/forecast")
def predict_scenario(scenario: Scenario, location: str | None = None):
    _, (model, history, metadata), _ = get_snapshot(location)
    try:
        columns = [column for column in history if column != "energy_kwh"]
        future = hourly_frame(
            pd.DataFrame([hour.model_dump() for hour in scenario.hours]), columns, metadata["timezone"],
            allow_missing_weather=metadata["source"] == "live",
        )
        return {"forecast": records(forecast(model, history, metadata["timezone"], future))}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
