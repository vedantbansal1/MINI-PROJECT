# SmartForecast

SmartForecast predicts the 24 hours following the latest electricity meter reading for one building. The website shows hourly demand, peak and low-demand times, weather inputs, and model accuracy on a chronological holdout. It also supports CSV export and scenarios.

- [`frontend/`](frontend) uses React, Vite, and Recharts and deploys to Vercel.
- [`backend/`](backend) uses FastAPI, Pandas, NumPy, XGBoost, and SQLite and deploys to Render.
- [`render.yaml`](render.yaml) configures the Render service from the repository root.

## Live locations

The country and city menus offer Bristol and London in the United Kingdom and Saint-Quentin in France. Each location links to an opt-in public [HeatpumpMonitor.org](https://heatpumpmonitor.org/api-helper) meter for a single property. These meters measure heat-pump electricity. A whole-building meter can be added using the CSV format below.

The web app checks for updates once a minute, and the backend checks the selected upstream feed at most once every five minutes. It derives kWh from the cumulative meter readings at the start and end of each completed hour. The forecast starts at the end of the last complete interval. Missing meter intervals are excluded, and forecasts with delayed readings are labeled. The public feed supplies outdoor temperature but has no hourly occupancy.

## Run locally

Use Python 3.12 and Node.js 22. Open two terminals at the repository root.

Backend on Windows PowerShell

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m uvicorn main:app --reload --port 8000
```

On macOS or Linux, use `./.venv/bin/python` for the last two commands.

Frontend

```sh
cd frontend
npm ci
npm run dev
```

Open [the dashboard](http://localhost:5173) or [the API docs](http://127.0.0.1:8000/docs). Vite proxies local API requests to port 8000. The first visit to a live location fetches the public meter history, trains a model for that location, and caches it in SQLite.

## Deploy to Render and Vercel

1. Push the repository to GitHub. On Render, create a **Blueprint** from that repository. It reads `render.yaml`, uses `backend` as the service root, and checks `/api/health`. Enter the planned Vercel origin for `FRONTEND_ORIGINS`. You can update it when the Vercel URL is assigned. [Render Blueprint reference](https://render.com/docs/blueprint-spec)
2. Import the same repository into Vercel. Set the root directory to `frontend` and use the **Vite** framework preset. In the project environment, set `VITE_API_URL` to the HTTPS origin of the Render service, with no `/api` suffix. Deploy the Vercel project. [Vercel's Vite guide](https://vercel.com/docs/frameworks/frontend/vite)
3. In Render, set `FRONTEND_ORIGINS` to the exact Vercel origin, for example `https://your-project.vercel.app`. Use comma-separated origins if you also want to enable specific preview deployments. Redeploy after changing either platform’s environment variables.
4. Visit the Render service’s `/api/health` route and open the Vercel dashboard. For a local production build, run `npm ci && npm run build` in `frontend`.

The free Render filesystem can be replaced on restart or redeploy. The service rebuilds a live location’s snapshot when its cache is missing. For durable building data, use a Render persistent disk and set `ENERGY_DB` to an absolute SQLite path on that disk, or provision the history CSV at each deploy. Use public records for an openly accessible deployment. [Render persistent disks](https://render.com/docs/disks)

## Use building meter data

Supply a CSV with at least 35 days of continuous hourly readings. `energy_kwh` is the electricity used in the one-hour interval beginning at `timestamp`. `temperature_c` is outdoor temperature in °C. Add the optional `occupancy` column if you have hourly headcounts.

```csv
timestamp,energy_kwh,temperature_c,occupancy
2025-01-01T00:00:00+00:00,42.8,15.4,2
2025-01-01T01:00:00+00:00,41.9,15.1,1
```

Use offset-aware timestamps or local timestamps interpreted in the building's IANA timezone. Across daylight-saving changes, use explicit offsets to distinguish repeated hours. The service keeps timestamps in UTC and formats them in the building timezone on the website.

From `backend`, train a replacement snapshot and restart the API. Use the Python executable from your virtual environment.

```sh
python -m energy.store path/to/history.csv --building "Main Office" --timezone Asia/Kolkata
```

For training at startup, set `ENERGY_HISTORY_CSV` to a CSV path available to the Render service. Set `BUILDING_NAME` and `BUILDING_TIMEZONE` to label and interpret the readings. Set `BUILDING_COUNTRY` and `BUILDING_CITY` to list your building under its location. Refresh the input file and restart when new meter readings are available. The forecast always begins one hour after the latest reading.

## Forecast inputs and evaluation

The model predicts each of the 24 hours directly from the latest energy reading, rolling average, daily and weekly lags, and local calendar features. By default, each target uses temperature from 24 hours earlier. If the history contains occupancy, it uses occupancy from 168 hours earlier. The training and evaluation use those same inputs. The first 80% of history trains the evaluation model, and non-overlapping day-ahead forecasts on the remaining hours measure MAE and RMSE. The previous day's demand is the baseline. The deployed model is refit on all readings.

`GET /api/locations` lists available city IDs. `GET /api/dashboard?location=bristol` returns the forecast, recent history, and evaluation for a location. `POST /api/forecast?location=bristol` accepts an `hours` array with exactly the next 24 timestamps and a `temperature_c` value for each. Include `occupancy` when the active model uses it. Scenario forecasts use these inputs as substitutions. The holdout metrics measure the default inputs. Visit `/docs` for the request schema.
