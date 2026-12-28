// Keep each observation intact. Never sum percentages, combine measures or impute zeros.
export function toObservations(data) {
  if (!data?.rows?.length) return []
  const indexes = ['dx', 'ou', 'pe', 'value'].map(key => data.headers.findIndex(h => h.name === key))
  if (indexes.includes(-1)) return []
  const name = key => data.metaData?.items?.[key]?.name || key
  return data.rows.map(row => {
    const [id, unit, period, raw] = indexes.map(index => row[index])
    const value = String(raw ?? '').trim()
    return {
      id, measure: name(id), unit: name(unit), unitId: unit, periodId: period,
      period: periodLabel(data, period),
      text: value || '—', number: value && Number.isFinite(Number(value)) ? Number(value) : null
    }
  }).sort((a, b) => String(a.periodId).localeCompare(String(b.periodId), 'en', { numeric: true }))
}

export function drawPage(canvas, rows, chart, caption, extent) {
  const height = 128 + 44 * rows.length
  canvas.width = 1600
  canvas.height = height * 2
  const ctx = canvas.getContext('2d')
  ctx.scale(2, 2)
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 800, height)
  const text = (value, x, y, width, bold = false, right = false) => {
    ctx.font = (bold ? 'bold ' : '') + '17px Arial'
    ctx.textAlign = right ? 'right' : 'left'
    ctx.fillStyle = bold ? '#212934' : '#404b5a'
    ctx.fillText(value, x, y, width)
  }
  text(chart ? rows[0].measure : 'Selected measures', 20, 29, 755, true)
  ctx.fillStyle = '#e3f2fd'
  ctx.fillRect(0, 44, 800, 36)
  const headers = chart ? ['Period', 'Organization unit', '', 'Value'] : ['Period', 'Organization unit', 'Measure', 'Value']
  const line = (cells, y, bold) => {
    text(cells[0], 20, y, 142, bold)
    text(cells[1], 177, y, 211, bold)
    text(cells[2], 402, y, 255, bold)
    text(cells[3], 780, y, 104, true, true)
  }
  line(headers, 68, true)
  const [min, max] = extent
  const scale = value => 404 + 250 * (value - min) / (max - min || 1)
  rows.forEach((row, index) => {
    const y = 80 + 44 * index
    if (index % 2) {
      ctx.fillStyle = '#f3f5f7'
      ctx.fillRect(0, y, 800, 44)
    }
    line([row.period, row.unit, chart ? '' : row.measure, row.text], y + 28, false)
    if (chart && row.number !== null) {
      ctx.fillStyle = '#9db0ba'
      ctx.fillRect(scale(0), y + 6, 1, 32)
      ctx.fillStyle = row.number < 0 ? '#bb460d' : '#1565c0'
      ctx.fillRect(scale(0), y + 12, scale(row.number) - scale(0), 20)
    }
  })
  text(caption, 20, height - 14, 755)
}

export function formatMonth(id) {
  if (!/^\d{4}(0[1-9]|1[0-2])$/.test(id)) return id
  return new Date(+id.slice(0, 4), +id.slice(4) - 1, 1)
    .toLocaleDateString('en', { month: 'short', year: 'numeric' })
}

// Keep DHIS2's own name for other calendars and languages. Only shorten plain English months.
export function periodLabel(data, id) {
  const name = data?.metaData?.items?.[id]?.name
  const short = formatMonth(id)
  if (!name) return short
  const full = new Date(+id.slice(0, 4), +id.slice(4) - 1, 1)
    .toLocaleDateString('en', { month: 'long', year: 'numeric' })
  return name === full ? short : name
}

export function chartSeries(observations, periods) {
  const groups = new Map()
  const multipleUnits = new Set(observations.map(row => row.unitId)).size > 1
  for (const row of observations) {
    const key = JSON.stringify([row.id, row.unitId])
    if (!groups.has(key)) groups.set(key, {
      label: multipleUnits ? row.measure + ' · ' + row.unit : row.measure,
      values: new Map()
    })
    const values = groups.get(key).values
    values.set(row.periodId, values.has(row.periodId) ? null : row.number)
  }
  return Array.from(groups.values(), group => ({
    label: group.label, data: periods.map(id => group.values.get(id) ?? null)
  }))
}
