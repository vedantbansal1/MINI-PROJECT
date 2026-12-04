import {
  Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceDot, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts'
import { number, shortDate, time } from './forecast'

const COLORS = {
  energy_kwh: '#684ff0', temperature_c: '#c27124', occupancy: '#108d75',
  actual_kwh: '#1c2540', forecast_kwh: '#684ff0', baseline_kwh: '#8290a9', scenario_kwh: '#108d75',
}

function ChartTooltip({ active, payload, timezone }) {
  if (!active || !payload?.length) return null
  const { timestamp } = payload[0].payload
  return (
    <div className="chart-tooltip">
      <strong>{shortDate(timestamp, timezone)} · {time(timestamp, timezone)}</strong>
      {payload.map(({ dataKey, name, value, color, unit }) => (
        <div key={dataKey}><span style={{ color }}>{name}</span><b>{number(value, 1)} {unit}</b></div>
      ))}
    </div>
  )
}

export function SeriesChart({ rows, timezone, series, peak, id }) {
  const single = series.length === 1
  const Chart = single ? AreaChart : LineChart
  const [{ key: firstKey, unit }] = series
  const ticks = rows.filter((_, index) => index % 4 === 0).map(row => row.timestamp)
  const hasNegative = rows.some(row => row[firstKey] < 0)
  return (
    <div className="chart-frame" role="group" aria-label={series.map(item => item.name).join(', ')}>
      <ResponsiveContainer width="100%" height="100%">
        <Chart data={rows} margin={{ top: 14, right: 14, left: 1, bottom: 4 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={COLORS[firstKey]} stopOpacity={0.30} />
              <stop offset="100%" stopColor={COLORS[firstKey]} stopOpacity={0.025} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#e9eaf2" strokeDasharray="4 4" />
          <XAxis dataKey="timestamp" ticks={ticks} tickMargin={12} axisLine={false} tickLine={false}
            tickFormatter={value => time(value, timezone)}
            minTickGap={13} tick={{ fill: '#656d84', fontSize: 12 }} />
          <YAxis axisLine={false} tickLine={false} tickMargin={10} width={42}
            domain={[hasNegative ? 'auto' : 0, 'auto']} tickCount={5}
            tick={{ fill: '#656d84', fontSize: 12 }} />
          <Tooltip content={<ChartTooltip timezone={timezone} />} cursor={{ stroke: '#a99af6' }} />
          {series.map(({ key, name, unit: itemUnit }) => {
            const Component = single ? Area : Line
            return <Component key={key} type={single ? 'monotone' : 'linear'} dataKey={key}
              name={name} unit={itemUnit} stroke={COLORS[key]} strokeWidth={key === 'baseline_kwh' ? 2 : 3}
              fill={single ? `url(#${id})` : undefined} strokeDasharray={key === 'baseline_kwh' ? '5 5' : undefined}
              dot={false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />
          })}
          {peak && <ReferenceDot x={peak.timestamp} y={peak[firstKey]} r={6} fill={COLORS[firstKey]} stroke="#fff" strokeWidth={3} />}
        </Chart>
      </ResponsiveContainer>
      <span className="sr-only">Vertical axis in {unit}.</span>
    </div>
  )
}
