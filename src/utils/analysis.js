import { periodLabel, toObservations } from './observations.js'

export function periodAxis(rows, requested = []) {
  return [...new Set([...requested, ...rows.map(row => row.periodId)])].sort()
}

function change(from, to) {
  if (!from || !to || from === to) return null
  const difference = to.value - from.value
  return {
    from, to, difference: Number(difference.toPrecision(12)),
    percent: from.value > 0 && to.value >= 0 ? Number((100 * difference / from.value).toFixed(1)) : null
  }
}

// Linear interpolation between order statistics. Flags are checks, not diagnoses.
function unusual(points) {
  if (points.length < 8) return []
  const values = points.map(p => p.value).sort((a, b) => a - b)
  const quantile = fraction => {
    const index = (values.length - 1) * fraction
    const low = Math.floor(index)
    return values[low] + (index - low) * (values[low + 1] - values[low])
  }
  const q1 = quantile(0.25)
  const q3 = quantile(0.75)
  const margin = 1.5 * (q3 - q1)
  return points.filter(p => p.value < q1 - margin || p.value > q3 + margin)
}

export function analyze(data, rows = toObservations(data)) {
  if (!rows.length) return []
  const periods = periodAxis(rows, data.requestedPeriods)
  const measureNames = new Map(rows.map(r => [r.id, r.measure]))
  const unitNames = new Map(rows.map(r => [r.unitId, r.unit]))
  const measures = new Set([...(data.requestedMeasures || []), ...measureNames.keys()])
  const units = new Set([...(data.requestedUnits || []), ...unitNames.keys()])
  const cells = new Map()
  const key = (id, unit, period) => JSON.stringify([id, unit, period])
  for (const r of rows) {
    const k = key(r.id, r.unitId, r.periodId)
    cells.set(k, cells.has(k) ? 'duplicate' : r.number)
  }
  const label = (names, id, fallback) => {
    const name = data.metaData?.items?.[id]?.name || names.get(id)
    return name && name !== id ? name : fallback
  }
  const results = []
  let unitIndex = 0
  for (const unit of units) {
    const location = label(unitNames, unit, 'Unit ' + (++unitIndex))
    let index = 0
    for (const id of measures) {
      const measure = label(measureNames, id, 'Measure ' + (++index))
      const missing = [], invalid = [], points = []
      for (const period of periods) {
        const value = cells.get(key(id, unit, period))
        const name = periodLabel(data, period)
        if (value === undefined) missing.push(name)
        else if (!Number.isFinite(value)) invalid.push(name)
        else points.push({ period: name, value })
      }
      const first = points[0], last = points.at(-1)
      const peak = points.reduce((a, b) => b.value > a.value ? b : a, first)
      const low = points.reduce((a, b) => b.value < a.value ? b : a, first)
      results.push({ measure, location, points, expected: periods.length, missing, invalid, peak, low,
        net: change(first, last), latest: change(points.at(-2), last),
        toPeak: change(first, peak), outliers: unusual(points) })
    }
  }
  return results
}

const point = p => p.period + ' (' + p.value + ')'
function describe(label, delta) {
  const signed = n => (n > 0 ? '+' : '') + n
  return label + ' from ' + point(delta.from) + ' to ' + point(delta.to) +
    ', ' + signed(delta.difference) + (delta.percent === null ? '' : ' (' + signed(delta.percent) + '%)')
}

export function findings(series) {
  const { points, expected, missing, invalid, peak, low, net, latest, toPeak, outliers } = series
  const lines = [points.length + ' of ' + expected + ' periods with numeric values']
  if (missing.length) lines.push('No observation for ' + missing.join(', '))
  if (invalid.length) lines.push('Non-numeric or duplicate values excluded for ' + invalid.join(', '))
  if (net) {
    lines.push(describe('Overall change', net))
    if (points.length > 2) lines.push(describe('Latest observed change', latest))
    lines.push('Highest ' + point(peak) + ', lowest ' + point(low))
    if (toPeak && peak !== net.to) lines.push(describe('Change to peak', toPeak))
  } else if (points.length) lines.push(point(points[0]))
  if (outliers.length) lines.push('Check unusual values (1.5 × IQR) ' + outliers.map(point).join(', '))
  return lines
}
