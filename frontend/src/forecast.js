const base = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '')

export async function request(path, options) {
  const response = await fetch(`${base}/api/${path}`, {
    ...options,
    signal: options?.signal ?? AbortSignal.timeout(90000),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const detail = typeof body?.detail === 'string' ? body.detail : null
    throw new Error(detail || `The forecast service returned HTTP ${response.status}.`)
  }
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('The forecast API URL is missing or incorrect.')
  }
  return response.json()
}

export function formatDate(value, timezone, options) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: timezone, ...options }).format(new Date(value))
}

export const time = (value, timezone) =>
  formatDate(value, timezone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export const shortDate = (value, timezone) =>
  formatDate(value, timezone, { weekday: 'short', day: 'numeric', month: 'short' })

export const hourEnd = (timestamp) => new Date(Date.parse(timestamp) + 3600000)

export function number(value, precision = 0) {
  if (value === null || value === undefined) return 'Unavailable'
  return new Intl.NumberFormat('en-GB', { maximumFractionDigits: precision }).format(value)
}

export const total = (rows) => rows.reduce((sum, row) => sum + row.energy_kwh, 0)

export function summarize(rows) {
  const peak = rows.reduce((highest, row) => row.energy_kwh > highest.energy_kwh ? row : highest)
  const windows = rows.slice(0, -3).map((_, index) => rows.slice(index, index + 4))
  const quiet = windows.reduce((lowest, group) => total(group) < total(lowest) ? group : lowest)
  return { peak, quiet, energy: total(rows), average: total(rows) / rows.length }
}

export function downloadForecast(rows) {
  const fields = Object.keys(rows[0])
  const csv = [fields.join(','), ...rows.map(row => fields.map(field => row[field]).join(','))].join('\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  link.download = `energy-forecast-${rows[0].timestamp.slice(0, 10)}.csv`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
