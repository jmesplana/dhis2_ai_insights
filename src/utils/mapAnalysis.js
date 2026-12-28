import { mapValues } from './mapData.js'

export const missingColor = '#dce2e9'
export const formatValue = n => Number.isFinite(n)
  ? n.toLocaleString('en', { maximumSignificantDigits: 8 }) : 'No data'

export function relativeChange(start, end) {
  if (!(start > 0) || !Number.isFinite(end) || end < 0) return null
  return 100 * (end - start) / start
}

export function difference(start, end, percent) {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  return percent ? relativeChange(start, end) : end - start
}

export function parseBreaks(input) {
  const parts = input.split(',').map(s => s.trim())
  const numbers = parts.map(Number)
  return parts.length === 4 && parts.every(Boolean) &&
    numbers.every((n, i) => Number.isFinite(n) && (!i || n > numbers[i - 1])) ? numbers : null
}

const blues = ['#dbeeff', '#97c9f6', '#509fe7', '#1565c0', '#093371']
const diverging = ['#a63603', '#f09a56', '#fff7e8', '#78b8e5', '#0d47a1']
const performance = ['#ac2626', '#ef9746', '#fff7e8', '#77bc82', '#176434']

export function mapScale(values, { method = 'equal', breaks, palette = 'blue', change = false } = {}) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  const min = sorted[0], max = sorted.at(-1)
  let colors = palette === 'blue' ? blues : palette === 'contrast' ? diverging :
    palette === 'reverse' ? [...performance].reverse() : performance
  if (!sorted.length) return { bins: [], color: () => missingColor }
  let cuts
  if (breaks) cuts = breaks
  else if (change) {
    const limit = Math.max(Math.abs(min), Math.abs(max))
    cuts = limit ? [-limit * .6, -limit * .1, limit * .1, limit * .6] : []
  } else if (method === 'quantile') {
    cuts = [...new Set([1, 2, 3, 4].map(i => sorted[Math.floor(sorted.length * i / 5)]))].filter(n => n > min)
  } else cuts = min === max ? [] : [1, 2, 3, 4].map(i => min + (max - min) * i / 5)
  if (!cuts.length) colors = [colors[change ? 2 : 3]]
  const bins = Array.from({ length: cuts.length + 1 }, (_, i) => ({
    color: cuts.length ? colors[Math.round(i * 4 / cuts.length)] : colors[0],
    label: !cuts.length ? formatValue(min) : i ? '≥ ' + formatValue(cuts[i - 1]) : '< ' + formatValue(cuts[0])
  }))
  return { bins, color(value) {
    if (!Number.isFinite(value)) return missingColor
    const index = cuts.findIndex(c => value < c)
    return bins[index === -1 ? cuts.length : index].color
  } }
}

export function buildFrames(rows, measure, periods, locations) {
  return periods.map(period => {
    const values = mapValues(rows, measure, period)
    const numeric = locations.map(u => values.get(u.id)).filter(Number.isFinite)
    return { period, values, numeric }
  })
}

export function trends(locations, frames, start, end) {
  const list = locations.map(location => {
    const numbers = frames.map(frame => frame.values.get(location.id) ?? null)
    const value = numbers[end]
    const count = numbers.filter(Number.isFinite).length
    return { ...location, numbers, value, count, baseline: numbers[start],
      previous: numbers[end - 1], percent: relativeChange(numbers[start], value),
      delta: difference(numbers[start], value, false) }
  })
  const ordered = list.filter(u => Number.isFinite(u.value)).sort((a, b) => b.value - a.value)
  const ranks = new Map()
  ordered.forEach((u, i) => {
    if (!ranks.has(u.value)) ranks.set(u.value, i + 1)
    u.rank = ranks.get(u.value)
  })
  return list
}

// Compare the shape of two series using only jointly observed periods.
export function correlation(a, b) {
  const pairs = a.map((v, i) => [v, b[i]]).filter(pair => pair.every(Number.isFinite))
  if (pairs.length < 4) return null
  const mean = k => pairs.reduce((sum, pair) => sum + pair[k], 0) / pairs.length
  const x = mean(0), y = mean(1)
  let xy = 0, xx = 0, yy = 0
  for (const [u, v] of pairs) {
    xy += (u - x) * (v - y)
    xx += (u - x) ** 2
    yy += (v - y) ** 2
  }
  return xx && yy ? { r: xy / Math.sqrt(xx * yy), count: pairs.length } : null
}

export function mapQuestion(kind, { list, selected, names, start, end, measure, parent }) {
  const name = u => u.displayName
  const range = names[start] + ' to ' + names[end]
  const series = u => name(u) + ' — ' + u.numbers.map((n, i) => names[i] + ' ' + formatValue(n)).join(', ')
  let question, facts
  if (kind === 'decline') {
    question = 'Which locations had the largest relative declines from ' + range + '?'
    const valid = list.filter(u => Number.isFinite(u.percent))
    const top = valid.filter(u => u.percent < 0).sort((a,b) => a.percent - b.percent).slice(0, 5)
    facts = valid.length + ' eligible for comparison. ' + (top.map(u =>
      name(u) + ' ' + formatValue(u.baseline) + ' to ' + formatValue(u.value) + ' (' + u.percent.toFixed(1) + '%)'
    ).join('; ') || 'No declines observed among eligible locations.')
  } else if (kind === 'gaps') {
    question = 'Where should I check for data gaps?'
    const gaps = list.filter(u => u.count < names.length).sort((a,b) => a.count - b.count)
    facts = gaps.length + ' locations with gaps. ' + gaps.slice(0, 5).map(u =>
      name(u) + ' missing ' + names.filter((_, i) => !Number.isFinite(u.numbers[i])).join(', ')).join('; ')
  } else if (kind === 'low') {
    question = 'Which locations consistently had low reported values?'
    const limits = names.map((_, i) => {
      const sorted = list.map(u => u.numbers[i]).filter(Number.isFinite).sort((a,b) => a-b)
      return sorted.length >= 4 ? sorted[Math.ceil(sorted.length / 4) - 1] : null
    })
    const eligible = limits.filter(Number.isFinite).length
    const low = list.filter(u => limits.every((limit, i) => limit === null ||
      (Number.isFinite(u.numbers[i]) && u.numbers[i] <= limit)))
    facts = 'Bottom quartile including ties in every period with at least four values (' + eligible + ' periods). ' +
      (eligible < 2 ? 'Not enough periods.' : low.length + ' matches. ' + low.slice(0, 5).map(name).join(', '))
  } else if (kind === 'similar') {
    question = 'Which locations have similar trends to ' + name(selected) + '?'
    const matches = list.filter(u => u !== selected).map(u => ({ ...u, match: correlation(selected.numbers, u.numbers) }))
      .filter(u => u.match && u.match.r > 0).sort((a,b) => b.match.r - a.match.r)
    facts = 'Highest positive Pearson correlations with at least four paired values. ' +
      (matches.slice(0, 3).map(u => name(u) + ' r=' + u.match.r.toFixed(2) + ' over ' + u.match.count + ' periods').join('; ') || 'No eligible positive matches.')
  } else {
    question = 'Explain the trend in ' + name(selected) + (parent ? ' and compare it with ' + name(parent) : '') + '.'
    facts = series(selected) + (parent ? '\n' + series(parent) : '')
  }
  return question + '\nMapped ' + measure + ' · ' + list.length + ' locations · ' + names[0] + ' through ' + names.at(-1) + '\n' + facts
}
