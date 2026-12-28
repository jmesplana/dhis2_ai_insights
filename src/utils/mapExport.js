import { saveAs } from 'file-saver'

// Paint Leaflet's local vector paths directly, including pan/zoom transforms.
// No screen capture, off-site tiles or remote image requests are required.
export function downloadMap(root, title, bins, columns) {
  const panes = Array.from(root.querySelectorAll('.map-pane'))
  const width = 1200
  const cell = width / columns
  const height = columns === 1 ? 620 : columns === 2 ? 500 : 340
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = 140 + height * Math.ceil(panes.length / columns)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, canvas.height)
  ctx.fillStyle = '#212934'
  ctx.font = 'bold 25px sans-serif'
  ctx.fillText(title, 24, 40, width - 48)
  panes.forEach((pane, index) => {
    const x = (index % columns) * cell
    const y = 54 + Math.floor(index / columns) * height
    ctx.save()
    ctx.translate(x + 12, y)
    ctx.fillStyle = '#212934'
    ctx.font = 'bold 18px sans-serif'
    ctx.fillText(pane.querySelector('.map-heading').innerText.replace(/\s+/g, ' '), 10, 28, cell - 48)
    const area = pane.querySelector('.map-plot').getBoundingClientRect()
    const scale = Math.min((cell - 24) / area.width, (height - 48) / area.height)
    ctx.translate((cell - 24 - area.width * scale) / 2, 38 + (height - 48 - area.height * scale) / 2)
    ctx.scale(scale, scale)
    ctx.fillStyle = '#f5fbff'
    ctx.fillRect(0, 0, area.width, area.height)
    ctx.beginPath()
    ctx.rect(0, 0, area.width, area.height)
    ctx.clip()
    for (const element of pane.querySelectorAll('.leaflet-overlay-pane path')) {
      const matrix = element.getScreenCTM()
      if (!matrix) continue
      ctx.save()
      ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e - area.left, matrix.f - area.top)
      const path = new Path2D(element.getAttribute('d'))
      ctx.fillStyle = element.getAttribute('fill')
      ctx.fill(path, 'evenodd')
      const weight = Number(element.getAttribute('stroke-width'))
      if (weight) {
        ctx.strokeStyle = element.getAttribute('stroke')
        ctx.lineWidth = weight
        ctx.stroke(path)
      }
      ctx.restore()
    }
    for (const label of pane.querySelectorAll('.map-labels span')) {
      const rect = label.getBoundingClientRect()
      const left = rect.left - area.left, top = rect.top - area.top
      ctx.fillStyle = '#ffffffed'
      ctx.fillRect(left, top, rect.width, 20)
      ctx.fillStyle = '#212934'
      ctx.font = '12px sans-serif'
      ctx.fillText(label.textContent, left + 5, top + 14, rect.width - 10)
    }
    ctx.restore()
  })
  bins.forEach(({ color, label }, index) => {
    const x = 24 + index * (width - 48) / bins.length
    const y = canvas.height - 54
    ctx.fillStyle = color
    ctx.fillRect(x, y, 25, 20)
    ctx.font = '16px sans-serif'
    ctx.fillStyle = '#212934'
    ctx.fillText(label, x + 32, y + 16, (width - 48) / bins.length - 36)
  })
  canvas.toBlob(blob => { if (blob) saveAs(blob, 'DHIS2-map.png') }, 'image/png')
}
