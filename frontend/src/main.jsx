import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity, ArrowDown, ArrowUp, BarChart3, Building2, CalendarDays, ChevronRight,
  Clock3, Download, Gauge, LayoutGrid, MapPin, Moon, RefreshCw, SlidersHorizontal, Thermometer, Users, Zap,
} from 'lucide-react'
import { SeriesChart } from './charts'
import { downloadForecast, formatDate, hourEnd, number, request, shortDate, summarize, time, total } from './forecast'
import './styles.css'

const pages = [
  { id: 'overview', name: 'Forecast overview', short: 'Overview', icon: LayoutGrid },
  { id: 'drivers', name: 'Demand drivers', short: 'Drivers', icon: SlidersHorizontal },
  { id: 'performance', name: 'Model performance', short: 'Performance', icon: BarChart3 },
]
const chartOptions = [
  { key: 'energy_kwh', label: 'Demand', name: 'Predicted demand', unit: 'kWh' },
  { key: 'temperature_c', label: 'Weather', name: 'Temperature', unit: '°C' },
  { key: 'occupancy', label: 'Occupancy', name: 'Estimated occupancy', unit: 'people' },
]
const getPage = () => pages.find(page => location.hash === `#${page.id}`) ?? pages[0]

function Sidebar({ current, data }) {
  return <aside className="sidebar">
    <a className="brand" href="#overview">
      <span className="brand-mark"><Zap size={23} /></span>
      <span><strong>Smart<span>Forecast</span></strong><small>Building energy</small></span>
    </a>
    <nav aria-label="Main navigation">
      <p className="nav-label">WORKSPACE</p>
      {pages.map(({ id, name, short, icon: Icon }) =>
        <a key={id} href={`#${id}`} aria-current={current.id === id ? 'page' : undefined}>
          <Icon size={19} /><span className="nav-full">{name}</span><span className="nav-short">{short}</span>
        </a>)}
    </nav>
    {data && <div className="building-card">
      <span className="building-icon"><Building2 size={20} /></span>
      <div><strong>{data.building}</strong><span>{data.timezone}</span></div>
    </div>}
  </aside>
}

function Metric({ icon: Icon, tone, title, value, unit, children }) {
  return <article className="metric">
    <div className="metric-title"><span className={`metric-icon ${tone}`}><Icon size={18} /></span>{title}</div>
    <div className="metric-value">{value} <span>{unit}</span></div>
    <div className="metric-note">{children}</div>
  </article>
}

function PageHeading({ tag, title, description, action }) {
  return <div className="page-heading">
    <div>
      <p className="eyebrow"><span />{tag}</p>
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
    {action}
  </div>
}

function LocationPicker({ locations, location, onApply, onRefresh, busy }) {
  const chosen = locations.find(item => item.id === location)
  const [country, setCountry] = useState(chosen.country)
  const [city, setCity] = useState(chosen.id)
  const countries = [...new Set(locations.map(item => item.country))].sort()
  const cities = locations.filter(item => item.country === country).sort((a, b) => a.city.localeCompare(b.city))
  return <form className="panel location-picker" onSubmit={event => { event.preventDefault(); onApply(city) }}>
    <div className="location-label"><span className="metric-icon purple"><MapPin size={19} /></span><strong>Forecast location</strong></div>
    <label>Country
      <select value={country} onChange={event => {
        setCountry(event.target.value)
        setCity(locations.find(item => item.country === event.target.value).id)
      }}>
        {countries.map(item => <option key={item}>{item}</option>)}
      </select>
    </label>
    <label>City
      <select value={city} onChange={event => setCity(event.target.value)}>
        {cities.map(item => <option key={item.id} value={item.id}>{item.city}</option>)}
      </select>
    </label>
    <button className="button primary" disabled={busy || city === location}>Load forecast</button>
    <button type="button" className="button refresh-button" onClick={onRefresh} disabled={busy}>
      <RefreshCw size={16} /> {busy ? 'Loading…' : 'Refresh'}
    </button>
  </form>
}

function HourlyTable({ rows, timezone, title = 'Hourly forecast', peak }) {
  const hasOccupancy = 'occupancy' in rows[0]
  return <section className="panel table-panel">
    <div className="panel-heading"><div><h2>{title}</h2><p>Times shown in {timezone}</p></div></div>
    <div className="table-scroll" tabIndex={0} role="region" aria-label={title}>
      <table>
        <thead><tr><th scope="col">Hour</th><th scope="col">Demand (kWh)</th><th scope="col">Temperature (°C)</th>
          {hasOccupancy && <th scope="col">Occupancy</th>}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.timestamp}>
          <th scope="row">{shortDate(row.timestamp, timezone)} <span className="table-time">{time(row.timestamp, timezone)}</span>
            {peak === row.timestamp && <span className="peak-pill">Peak</span>}</th>
          <td>{number(row.energy_kwh, 1)}</td><td>{number(row.temperature_c, 1)}</td>
          {hasOccupancy && <td>{number(row.occupancy)}</td>}
        </tr>)}</tbody>
      </table>
    </div>
  </section>
}

function Insights({ stats, rows, timezone }) {
  const { peak, quiet } = stats
  const temperatures = rows.map(row => row.temperature_c).filter(value => value !== null)
  const temperature = temperatures.length ? temperatures.reduce((sum, value) => sum + value, 0) / temperatures.length : null
  const quietStart = shortDate(quiet[0].timestamp, timezone)
  const quietEnd = hourEnd(quiet.at(-1).timestamp)
  const quietEndDate = shortDate(quietEnd, timezone)
  return <aside className="panel insights">
    <div className="panel-heading"><div><h2>Energy insights</h2><p>Plan around the next 24 hours</p></div><Activity size={20} className="insight-heading-icon" /></div>
    <div className="insight">
      <span className="insight-icon orange"><Zap size={19} /></span>
      <div><h3>Peak demand</h3><strong>{time(peak.timestamp, timezone)} · {number(peak.energy_kwh, 1)} kWh</strong>
        <p>Review large loads scheduled around this hour.</p></div>
    </div>
    <div className="insight">
      <span className="insight-icon green"><Moon size={19} /></span>
      <div><h3>Lowest-demand window</h3><strong>{time(quiet[0].timestamp, timezone)} – {quietEndDate !== quietStart && `${quietEndDate} `}{time(quietEnd, timezone)}</strong>
        <p>The four consecutive hours with the lowest predicted use.</p></div>
    </div>
    <div className="insight">
      <span className="insight-icon blue"><Thermometer size={19} /></span>
      <div><h3>Mean temperature input</h3><strong>{temperature === null ? 'Unavailable' : `${number(temperature, 1)} °C`}</strong>
        <p>Average across the forecast hours.</p></div>
    </div>
  </aside>
}

function Overview({ data }) {
  const [selected, setSelected] = useState(0)
  const { forecast, history, timezone } = data
  const availableCharts = chartOptions.filter(option => option.key in forecast[0])
  const stats = summarize(forecast)
  const previous = total(history.slice(-24))
  const change = previous ? 100 * (stats.energy / previous - 1) : null
  const peakTime = time(stats.peak.timestamp, timezone)
  const date = formatDate(forecast[0].timestamp, timezone, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const currentSeries = availableCharts[selected]
  return <>
    <PageHeading tag="ENERGY FORECAST" title="Forecast overview"
      description={data.source === 'live' ? `24-hour heat pump electricity forecast for ${data.building.replace(/ heat pump$/, '')}.` : 'See how your building’s electricity demand is expected to change over the next 24 hours.'}
      action={<button className="button primary" onClick={() => downloadForecast(forecast)}><Download size={17} /> Export CSV</button>} />
    <div className="forecast-date"><CalendarDays size={16} /> Starting {date} at {time(forecast[0].timestamp, timezone)}
      <span className="date-zone">{timezone}</span></div>
    <div className="metrics">
      <Metric icon={Zap} tone="purple" title="Forecast energy" value={number(stats.energy, 1)} unit="kWh">
        {change === null ? 'Total over 24 hours' : <><span className="metric-change">
          {change >= 0 ? <ArrowUp size={13} /> : <ArrowDown size={13} />}{number(Math.abs(change), 1)}%</span> vs. previous 24h</>}
      </Metric>
      <Metric icon={Activity} tone="orange" title="Peak hour demand" value={number(stats.peak.energy_kwh, 1)} unit="kWh">
        At {peakTime} · {shortDate(stats.peak.timestamp, timezone)}
      </Metric>
      <Metric icon={Gauge} tone="blue" title="Average hourly use" value={number(stats.average, 1)} unit="kWh">Mean across 24 hours</Metric>
      <Metric icon={Clock3} tone="green" title="Forecast horizon" value="24" unit="hours">Hourly predictions</Metric>
    </div>
    <div className="overview-grid">
      <section className="panel chart-panel">
        <div className="panel-heading chart-heading">
          <div><h2>24-hour outlook</h2><p>Hourly profile · {timezone}</p></div>
          <div className="segmented" role="group" aria-label="Chart series">
            {availableCharts.map((option, index) =>
              <button key={option.key} aria-pressed={selected === index} onClick={() => setSelected(index)}>{option.label}</button>)}
          </div>
        </div>
        <p className="axis-unit">{currentSeries.unit}</p>
        <SeriesChart rows={forecast} timezone={timezone} series={[currentSeries]}
          peak={selected === 0 ? stats.peak : undefined} id="overview-gradient" />
        <div className="chart-legend">
          <span><i className={`legend-line series-${selected}`} />{currentSeries.name}</span>
          {selected === 0 && <span><i className="legend-dot" />Peak hour</span>}
        </div>
      </section>
      <Insights stats={stats} rows={forecast} timezone={timezone} />
    </div>
    <HourlyTable rows={forecast} timezone={timezone} peak={stats.peak.timestamp} />
  </>
}

function Drivers({ data }) {
  const [temperature, setTemperature] = useState(0)
  const [occupancy, setOccupancy] = useState(100)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { timezone } = data
  const hasOccupancy = 'occupancy' in data.forecast[0]

  async function runScenario(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setResult(null)
    const hours = data.forecast.map(row => ({
      timestamp: row.timestamp, temperature_c: row.temperature_c === null ? null : row.temperature_c + temperature,
      ...(hasOccupancy ? { occupancy: Math.round(row.occupancy * occupancy / 100) } : {}),
    }))
    try {
      setResult((await request(`forecast?location=${encodeURIComponent(data.location)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hours }),
      })).forecast)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <PageHeading tag="FORECAST INPUTS" title="Demand drivers"
      description={hasOccupancy ? 'Explore how temperature and occupancy assumptions change the energy forecast.' : 'Explore how changing the temperature input affects predicted demand.'} />
    <div className="overview-grid drivers-grid">
      <section className="panel chart-panel">
        <div className="panel-heading"><div><h2>Scenario comparison</h2><p>Hourly demand · {timezone}</p></div></div>
        <p className="axis-unit">kWh</p>
        <SeriesChart rows={data.forecast.map((row, index) => ({
          timestamp: row.timestamp, energy_kwh: row.energy_kwh, scenario_kwh: result?.[index].energy_kwh,
        }))} timezone={timezone} id="scenario-gradient" series={[
          { key: 'energy_kwh', name: 'Base forecast', unit: 'kWh' },
          ...(result ? [{ key: 'scenario_kwh', name: 'Scenario forecast', unit: 'kWh' }] : []),
        ]} />
        <div className="chart-legend"><span><i className="legend-line" />Base forecast</span>
          {result && <span><i className="legend-line series-2" />Scenario forecast</span>}</div>
        {result && <p className="scenario-total" aria-live="polite">
          Scenario total <strong>{number(total(result), 1)} kWh</strong> · Base total {number(total(data.forecast), 1)} kWh
        </p>}
      </section>
      <section className="panel scenario-panel">
        <div className="panel-heading"><div><h2>Adjust assumptions</h2><p>Changes apply to all 24 hours.</p></div></div>
        <form onSubmit={runScenario}>
          <label htmlFor="temperature"><Thermometer size={18} /> Temperature change <output>{temperature > 0 ? '+' : ''}{temperature} °C</output></label>
          <input id="temperature" type="range" min="-8" max="8" step="0.5" value={temperature} disabled={busy}
            onChange={event => { setTemperature(Number(event.target.value)); setResult(null); setError('') }} />
          {hasOccupancy && <>
            <label htmlFor="occupancy"><Users size={18} /> Occupancy scale <output>{occupancy}%</output></label>
            <input id="occupancy" type="range" min="0" max="150" step="5" value={occupancy} disabled={busy}
              onChange={event => { setOccupancy(Number(event.target.value)); setResult(null); setError('') }} />
          </>}
          <button className="button primary" disabled={busy || (temperature === 0 && occupancy === 100)}>
            {busy ? 'Running scenario…' : 'Run scenario'}
          </button>
          <button className="button quiet-button" type="button" disabled={busy}
            onClick={() => { setTemperature(0); setOccupancy(100); setResult(null); setError('') }}>Reset</button>
        </form>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <p className="scenario-note">
          The base forecast uses temperatures from 24 hours earlier.
          {hasOccupancy ? ' Occupancy is taken from 168 hours earlier.' : ' This dataset has no hourly occupancy readings.'}
        </p>
      </section>
    </div>
    <HourlyTable rows={result ?? data.forecast} timezone={timezone} title={result ? 'Scenario inputs and results' : 'Base forecast inputs'} />
  </>
}

function Performance({ data }) {
  const { metrics, timezone } = data
  return <>
    <PageHeading tag="MODEL EVALUATION" title="Model performance"
      description={`XGBoost evaluated over ${number(metrics.holdout_hours)} held-out hours of meter readings.`} />
    <div className="metrics metrics-three">
      <Metric icon={Gauge} tone="purple" title="Mean absolute error" value={number(metrics.mae_kwh, 2)} unit="kWh">Average absolute hourly error</Metric>
      <Metric icon={Activity} tone="blue" title="Root mean square error" value={number(metrics.rmse_kwh, 2)} unit="kWh">Weights larger errors more heavily</Metric>
      <Metric icon={Clock3} tone="green" title="Previous-day baseline" value={number(metrics.baseline_mae_kwh, 2)} unit="kWh">Mean absolute error using the prior day</Metric>
    </div>
    <section className="panel chart-panel">
      <div className="panel-heading"><div><h2>Forecast vs. measured demand</h2>
        <p>Final 24-hour holdout window · {shortDate(metrics.example[0].timestamp, timezone)} · {timezone}</p></div></div>
      <p className="axis-unit">kWh</p>
      <SeriesChart rows={metrics.example} timezone={timezone} id="evaluation-gradient" series={[
        { key: 'actual_kwh', name: 'Measured', unit: 'kWh' },
        { key: 'forecast_kwh', name: 'XGBoost', unit: 'kWh' },
        { key: 'baseline_kwh', name: 'Previous day', unit: 'kWh' },
      ]} />
      <div className="chart-legend"><span><i className="legend-line measured" />Measured</span>
        <span><i className="legend-line" />XGBoost</span><span><i className="legend-line baseline" />Previous day</span></div>
    </section>
    <section className="panel method">
      <h2>How the model was evaluated</h2>
      <p>The first 80% of the meter history was used for training. The evaluation predicted successive 24-hour windows in the remaining history, with each forecast using only the meter readings available at its start. The service model was then refit on all available history.</p>
    </section>
  </>
}

function App() {
  const [current, setCurrent] = useState(getPage)
  const [locations, setLocations] = useState([])
  const [location, setLocation] = useState('')
  const [snapshot, setSnapshot] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(true)
  const data = snapshot?.location === location ? snapshot : null

  useEffect(() => {
    const update = () => { setCurrent(getPage()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])

  useEffect(() => {
    if (location) return
    let active = true
    request('locations').then(result => {
      if (!active) return
      setLocations(result.locations)
      const saved = localStorage.getItem('forecast-location')
      setLocation(result.locations.some(item => item.id === saved) ? saved : result.default)
    }).catch(err => {
      if (active) { setError(err.message); setBusy(false) }
    })
    return () => { active = false }
  }, [location, attempt])

  useEffect(() => {
    if (!location) return
    const controller = new AbortController()
    let running = false
    async function refresh() {
      if (running) return
      running = true
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(90000)])
        const result = await request(`dashboard?location=${encodeURIComponent(location)}`, { signal, cache: 'no-store' })
        setSnapshot(result)
        setError('')
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message)
      } finally {
        running = false
        if (!controller.signal.aborted) setBusy(false)
      }
    }
    refresh()
    const timer = window.setInterval(refresh, 60_000)
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [location, attempt])

  function retry() {
    setError('')
    setBusy(true)
    setAttempt(value => value + 1)
  }

  function applyLocation(id) {
    localStorage.setItem('forecast-location', id)
    setError('')
    setBusy(true)
    setLocation(id)
  }

  return <div className="app-layout">
    <Sidebar current={current} data={data} />
    <div className="workspace">
      <header className="topbar">
        <div className="breadcrumb"><Building2 size={17} /><span>Building energy</span><ChevronRight size={15} /><strong>{current.name}</strong></div>
        {data?.source === 'building' && <span className="source-badge"><i />Meter history</span>}
        {data?.source === 'live' && <span className={`source-badge${data.delayed || error ? ' delayed' : ''}`}>
          <i />{data.delayed || error ? 'Meter delayed' : 'Live meter'}
        </span>}
      </header>
      <main id="content">
        {location && <LocationPicker locations={locations} location={location} onApply={applyLocation} onRefresh={retry} busy={busy} />}
        {!data && <section className="panel loading" aria-live="polite">
          <span className="brand-mark"><Zap size={23} /></span>
          <h1>{error ? 'Forecast unavailable' : 'Loading the energy forecast'}</h1>
          <p>{error || 'Connecting to the forecast service.'}</p>
          {error && <button className="button primary" onClick={retry}>Try again</button>}
        </section>}
        {data && (data.delayed || error) && <p className="meter-notice" role="status">
          New meter readings are delayed. Showing the forecast from the latest available readings.
        </p>}
        {data && current.id === 'overview' && <Overview data={data} />}
        {data && current.id === 'drivers' && <Drivers key={`${location}:${data.as_of}`} data={data} />}
        {data && current.id === 'performance' && <Performance data={data} />}
        {data && <footer>
          <span>{data.source_url ? <a href={data.source_url} target="_blank" rel="noreferrer">{data.source_name} · {data.scope}</a> : 'SmartForecast'}</span>
          <span>Meter data through {formatDate(data.meter_through, data.timezone, { day: 'numeric', month: 'short', year: 'numeric' })} {time(data.meter_through, data.timezone)} {data.timezone}</span>
        </footer>}
      </main>
    </div>
  </div>
}

createRoot(document.getElementById('root')).render(<App />)
