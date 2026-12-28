import Chart from 'chart.js/auto'
import { valueLabels } from './chartLabels.js'

export function drawComparison(canvas, data, title, expanded, style, hidden, labels) {
  const compact = !expanded && window.matchMedia('(max-width: 700px)').matches
  canvas.width = compact ? 420 : 820
  canvas.height = compact ? 320 : 380
  const chart = new Chart(canvas, {
    type: data.labels.length > 1 ? style : 'bar',
    data: { ...data, datasets: data.datasets.map((series, index) => ({
      ...series, hidden: hidden.includes(index), pointRadius: compact ? 3 : 4
    })) },
    options: {
      animation: false, responsive: false, devicePixelRatio: 2, layout: { padding: 16 },
      interaction: { intersect: false, mode: 'index' },
      scales: {
        x: { grid: { display: false }, ticks: { font: { size: 15 }, maxRotation: 45, maxTicksLimit: compact ? 5 : 12 } },
        y: { grid: { color: '#e8edf2' }, beginAtZero: true, ticks: { font: { size: 15 } } }
      },
      font: { family: 'Roboto, sans-serif' },
      plugins: {
        tooltip: { padding: 12, titleFont: { size: 16 }, bodyFont: { size: 15 }, usePointStyle: true },
        title: { display: true, text: title, font: { size: 16 }, color: '#212934' },
        legend: { display: false },
        valueLabels: { enabled: labels }
      }
    },
    plugins: [valueLabels, {
      id: 'paper',
      beforeDraw({ ctx, width, height }) {
        ctx.fillStyle = 'white'
        ctx.fillRect(0, 0, width, height)
      }
    }]
  })
  return () => chart.destroy()
}

// Include the visible HTML legend in the downloaded canvas.
export function withLegend(canvas, datasets, hidden) {
  const shown = datasets.filter((_, i) => !hidden.includes(i))
  const output = document.createElement('canvas')
  output.width = canvas.width
  output.height = canvas.height + shown.length * 36 + 12
  const ctx = output.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, output.width, output.height)
  ctx.drawImage(canvas, 0, 0)
  ctx.font = '24px Roboto, sans-serif'
  shown.forEach((d, i) => {
    const y = canvas.height + i * 36
    ctx.fillStyle = d.borderColor
    ctx.fillRect(24, y + 6, 18, 18)
    ctx.fillStyle = '#212934'
    ctx.fillText(d.label, 54, y + 24, output.width - 80)
  })
  return output
}
