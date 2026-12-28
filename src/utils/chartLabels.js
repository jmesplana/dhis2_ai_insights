// Reserve marker and label rectangles. Try above, below and on either side.
export function placeLabel({ x, y }, width, height, bounds, occupied) {
  for (const [left, top] of [
    [x - width / 2, y - height - 7], [x - width / 2, y + 7],
    [x + 7, y - height / 2], [x - width - 7, y - height / 2]
  ]) {
    const right = left + width, bottom = top + height
    if (left < bounds.left || right > bounds.right || top < bounds.top || bottom > bounds.bottom) continue
    if (occupied.some(b => left < b.right + 1 && right + 1 > b.left && top < b.bottom + 1 && bottom + 1 > b.top)) continue
    return { left, top, right, bottom }
  }
}

export const valueLabels = {
  id: 'valueLabels',
  afterDatasetsDraw(chart, _, options) {
    if (!options.enabled) return
    const { ctx, chartArea } = chart
    const points = []
    const occupied = []
    for (const meta of chart.getSortedVisibleDatasetMetas()) {
      const dataset = chart.data.datasets[meta.index]
      meta.data.forEach((element, index) => {
        const value = dataset.data[index]
        if (element.skip || !Number.isFinite(value)) return
        const { x, y } = element
        occupied.push({ left: x - 5, top: y - 5, right: x + 5, bottom: y + 5 })
        points.push({ x, y, value, index, color: dataset.borderColor })
      })
    }
    ctx.save()
    ctx.font = '500 12px Roboto, sans-serif'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    const number = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 10 })
    for (const point of points.sort((a, b) => b.index - a.index)) {
      const text = number.format(point.value)
      const width = Math.ceil(ctx.measureText(text).width) + 8
      const box = placeLabel(point, width, 18, chartArea, occupied)
      if (!box) continue
      occupied.push(box)
      ctx.fillStyle = 'rgba(255,255,255,0.95)'
      ctx.fillRect(box.left, box.top, width, 18)
      ctx.fillStyle = point.color
      ctx.fillText(text, box.left + 4, box.top + 9)
    }
    ctx.restore()
  }
}
