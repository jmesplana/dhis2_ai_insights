import { chartSeries, periodLabel } from './observations.js'
import { periodAxis } from './analysis.js'

export const colors = ['#1565c0', '#00796b', '#bb460d', '#6941a5', '#b71c1c', '#404b5a']
export const seriesColor = index => colors[index] || 'hsl(' + Math.round(index * 137.508 % 360) + ', 62%, 36%)'

export function comparisonData(rows, requested, data) {
  const periods = periodAxis(rows, requested)
  const names = new Map(rows.map(row => [row.periodId, row.period]))
  return {
    labels: periods.map(id => names.get(id) || periodLabel(data, id)),
    datasets: chartSeries(rows, periods).map((series, index) => ({
      ...series, borderColor: seriesColor(index), backgroundColor: seriesColor(index),
      pointStyle: ['circle', 'rectRot', 'triangle', 'rect', 'crossRot', 'star'][index % 6],
      borderWidth: 2, spanGaps: false
    }))
  }
}
