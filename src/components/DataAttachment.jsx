import React, { useEffect, useMemo, useRef, useState } from 'react'
import { saveAs } from 'file-saver'
import { IconVisualizationLine16, IconVisualizationColumn16 } from '@dhis2/ui-icons'
import { drawPage } from '../utils/observations.js'
import { SeriesLegend } from './SeriesLegend.jsx'
import { comparisonData } from '../utils/chartData.js'
import { drawComparison, withLegend } from '../utils/comparisonChart.js'

const DataMap = React.lazy(() => import('./DataMap.jsx'))
const pageSize = 10

export function DataAttachment({ observations, initial, data, engine, onAsk }) {
  const [mapView, setMapView] = useState({})
  const [mode, setMode] = useState(initial)
  const [style, setStyle] = useState('line')
  const [hidden, setHidden] = useState([])
  const [labels, setLabels] = useState(false)
  const requestedPeriods = data.requestedPeriods
  const [unit, setUnit] = useState(observations[0].unitId)
  const [page, setPage] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [notice, setNotice] = useState('')
  const canvas = useRef(null)
  const dialog = useRef(null)
  const chart = mode === 'chart'
  const measures = new Map(observations.map(row => [row.id, row.measure]))
  const units = new Map(observations.map(row => [row.unitId, row.unit]))
  const multiplePeriods = (requestedPeriods?.length || new Set(observations.map(row => row.periodId)).size) > 1
  const compare = chart && (measures.size > 1 || (multiplePeriods && units.size === 1))
  const rows = useMemo(() => compare ? observations.filter(row => row.unitId === unit) : observations,
    [observations, unit, compare])
  const series = useMemo(() => compare ? comparisonData(rows, requestedPeriods, data) : null, [compare, rows, requestedPeriods, data])
  const start = page * pageSize
  const visible = compare ? rows : rows.slice(start, start + pageSize)
  const caption = 'DHIS2 analytics · ' + (compare ? (series.datasets.length - hidden.length) + ' of ' +
    series.datasets.length + ' measures visible' : 'Rows ' + (start + 1) + '–' + (start + visible.length) + ' of ' + rows.length)

  useEffect(() => {
    if (mode === 'map') return
    if (compare) {
      const media = window.matchMedia('(max-width: 700px)')
      const target = canvas.current
      let destroy = drawComparison(target, series, rows[0].unit, expanded, style, hidden, labels)
      const resize = () => {
        destroy()
        destroy = drawComparison(target, series, rows[0].unit, expanded, style, hidden, labels)
      }
      media.addEventListener('change', resize)
      return () => {
        media.removeEventListener('change', resize)
        destroy()
      }
    }
    const extent = rows.reduce(([low, high], row) =>
      [Math.min(low, row.number ?? 0), Math.max(high, row.number ?? 0)], [0, 0])
    drawPage(canvas.current, visible, chart, caption, extent)
  }, [series, mode, page, expanded, rows, style, hidden, labels])

  useEffect(() => {
    if (expanded) dialog.current.showModal()
  }, [expanded])

  const png = () => new Promise((resolve, reject) => {
    const image = compare ? withLegend(canvas.current, series.datasets, hidden) : canvas.current
    image.toBlob(blob => blob ? resolve(blob) : reject(new Error('Image unavailable')), 'image/png')
  })

  async function exportImage(copy) {
    try {
      if (copy) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })])
        setNotice('Image copied')
      } else {
        saveAs(await png(), 'DHIS2-' + mode + '-' + (page + 1) + '.png')
        setNotice('PNG prepared')
      }
    } catch {
      setNotice(copy ? 'Copy unavailable. Download the PNG instead.' : 'Unable to create this image.')
    }
  }

  const controls = (
    <div className="attachment">
      <div className="attachment-bar">
        {['chart', 'table', 'map'].map(type => (
          <button key={type} aria-pressed={mode === type} onClick={() => {
            setMode(type)
            setPage(0)
            setNotice('')
          }}>{type[0].toUpperCase() + type.slice(1)}</button>
        ))}
        {compare && multiplePeriods && <div className="chart-styles" role="group" aria-label="Chart type">
          {['line', 'bar'].map(type => (
            <button key={type} aria-label={type === 'line' ? 'Line chart' : 'Column chart'}
              title={type === 'line' ? 'Line chart' : 'Column chart'} aria-pressed={style === type}
              onClick={() => { setStyle(type); setNotice('') }}>
              {type === 'line' ? <IconVisualizationLine16 /> : <IconVisualizationColumn16 />}
            </button>
          ))}
        </div>}
        {compare && units.size > 1 && (
          <select aria-label="Comparison location" value={unit} onChange={event => {
            setUnit(event.target.value)
            setHidden([])
            setPage(0)
            setNotice('')
          }}>
            {Array.from(units, ([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        )}
        <button className="expand" onClick={() => expanded ? dialog.current.close() : setExpanded(true)}>
          {expanded ? 'Close' : 'Expand'}
        </button>
      </div>
      {mode === 'map' ? <React.Suspense fallback={<p>Loading map…</p>}>
        <DataMap onAsk={onAsk && (question => {
          if (expanded) dialog.current.close()
          onAsk(question)
        })} view={mapView} setView={setMapView} data={data} observations={observations} engine={engine} />
      </React.Suspense> : <>
      {compare && <SeriesLegend datasets={series.datasets} hidden={hidden} setHidden={setHidden}
        labels={labels} setLabels={setLabels} />}
      <div hidden={!chart} className={compare ? 'canvas-frame comparison' : 'canvas-frame'}>
        <canvas key={compare ? 'comparison' : 'rows'} ref={canvas} role={expanded ? 'img' : 'button'} tabIndex={expanded ? -1 : 0}
          aria-label={expanded ? caption : 'Expand ' + mode}
          onClick={() => setExpanded(true)} onKeyDown={event => {
            if (['Enter', ' '].includes(event.key)) {
              event.preventDefault()
              setExpanded(true)
            }
          }} />
      </div>
      <div className={chart ? 'accessible-data' : 'source-table'}>
      <table>
        <caption>{caption}</caption>
        <thead><tr><th>Period</th><th>Organization unit</th><th>Measure</th><th>Value</th></tr></thead>
        <tbody>{visible.map((row, i) => <tr key={i}><td>{row.period}</td><td>{row.unit}</td>
          <td>{row.measure}</td><td>{row.text}</td></tr>)}</tbody>
      </table>
      </div>
      <div className="attachment-bar">
        {compare && <small>{caption} · Gaps indicate unavailable values.</small>}
        <button onClick={() => exportImage(true)}>Copy image</button>
        <button onClick={() => exportImage(false)}>Download PNG</button>
        {!compare && rows.length > pageSize && <>
          <button disabled={!page} onClick={() => { setPage(page - 1); setNotice('') }}>Previous</button>
          <button disabled={start + pageSize >= rows.length} onClick={() => { setPage(page + 1); setNotice('') }}>Next</button>
          <small>Exports include this page only.</small>
        </>}
        <span role="status">{notice}</span>
      </div>
      </>}
    </div>
  )
  return expanded ? (
    <dialog className="image-dialog" ref={dialog} aria-label="DHIS2 data" onClose={() => setExpanded(false)}>
      {controls}
    </dialog>
  ) : controls
}
