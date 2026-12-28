import React, { useEffect, useMemo, useRef, useState } from 'react'
import { loadMap, mapValues } from '../utils/mapData.js'
import { periodAxis } from '../utils/analysis.js'
import { periodLabel } from '../utils/observations.js'
import { buildFrames, mapScale, missingColor, parseBreaks, trends } from '../utils/mapAnalysis.js'
import { downloadMap } from '../utils/mapExport.js'
import MapPane from './MapPane.jsx'
import MapDetails from './MapDetails.jsx'

const modes = { timeline: 'Timeline', compare: 'Compare', change: 'Change', grid: 'Monthly grid' }

function Explorer({ result, measure, measureName, periods, periodName, view, update, dashboard, parentData, onAsk }) {
  const { locations, rows } = result
  const frames = useMemo(() => buildFrames(rows, measure, periods, locations), [rows, measure, periods, locations])
  const multi = periods.length > 1
  const { selected = '', period, baseline, labels = 'Names', outlines = true, osm = false,
    method = 'equal', palette = 'blue', direction = 'contrast', absolute = false,
    custom = '', thresholds = '-20, -5, 5, 20', speed = 1 } = view
  const mode = multi && view.mode || 'timeline'
  const [playing, setPlaying] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const root = useRef(null)
  const sync = useRef(new Set())
  const change = mode === 'change'
  const compare = change || mode === 'compare'
  const grid = mode === 'grid'
  const percent = change && !absolute
  const suffix = percent ? '%' : ''
  const latest = frames.findLastIndex(frame => frame.numeric.length)
  const end = Math.max(compare ? 1 : 0, period && periods.includes(period) ? periods.indexOf(period) :
    latest >= 0 ? latest : periods.length - 1)
  const start = baseline && periods.includes(baseline) && periods.indexOf(baseline) < end ? periods.indexOf(baseline) : 0
  const names = periods.map(periodName)
  const patch = React.useCallback(changes => update(old => ({ ...old, ...changes })), [update])
  const select = React.useCallback(id => patch({ selected: id }), [patch])
  const choose = index => {
    setPlaying(false)
    patch({ period: periods[index], ...(compare && index <= start ? { mode: 'timeline' } : {}) })
  }
  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => {
      if (end >= periods.length - 1) setPlaying(false)
      else patch({ period: periods[end + 1] })
    }, 1200 / speed)
    return () => clearTimeout(timer)
  }, [playing, end, speed, periods, patch])

  useEffect(() => {
    const changed = () => setFullscreen(document.fullscreenElement === root.current)
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])

  const list = useMemo(() => trends(locations, frames, start, end), [locations, frames, start, end])
  const differences = useMemo(() => new Map(list.map(u => [u.id, percent ? u.percent : u.delta])), [list, percent])
  const cuts = percent ? parseBreaks(thresholds) : !change && method === 'custom' ? parseBreaks(custom) : null
  const invalid = !cuts && (percent || (!change && method === 'custom'))
  const scaleValues = useMemo(() => frames.flatMap(f => f.numeric), [frames])
  const regularScale = useMemo(() => mapScale(scaleValues, {
    method, breaks: method === 'custom' ? parseBreaks(custom) : null, palette
  }), [scaleValues, method, custom, palette])
  const scale = change ? mapScale([...differences.values()], {
    breaks: percent ? cuts || [-20, -5, 5, 20] : null, change: true, palette: direction
  }) : regularScale
  const bins = [...scale.bins.map(bin => ({ ...bin, label: bin.label + suffix })), { color: missingColor, label: 'No data' }]
  const title = measureName + (change ? (percent ? ' · Relative change' : ' · Absolute change') : '')
  const indices = grid ? periods.map((_, i) => i) : mode === 'compare' ? [start, end] : [end]
  const exportMap = () => {
    setPlaying(false)
    downloadMap(root.current, title + ' · DHIS2', bins, grid ? 3 : indices.length)
  }

  return <div ref={root} className={'map-explorer' + (dashboard ? ' dashboard-map' : '')}>
    <div className="map-toolbar map-modes">
      {Object.entries(modes).map(([id, label]) =>
        <button key={id} disabled={!multi} aria-pressed={id === mode} onClick={() => {
          setPlaying(false)
          patch({ mode: id })
        }}>{label}</button>)}
      <strong>{title}</strong>
      {!grid && <button onClick={() => sync.current.values().next().value?.fit()}>Fit map</button>}
      <button onClick={exportMap}>Download map</button>
      {dashboard && document.fullscreenEnabled && <button onClick={() => fullscreen ?
        document.exitFullscreen() : root.current.requestFullscreen()}>{fullscreen ? 'Exit full screen' : 'Full screen'}</button>}
    </div>
    <div className="map-toolbar">
      {compare && <label>From <select aria-label="Baseline period" value={periods[start]}
        onChange={e => patch({ baseline: e.target.value })}>
        {periods.slice(0, end).map((id, i) => <option key={id} value={id}>{names[i]}</option>)}
      </select></label>}
      {!grid && <label>{compare ? 'To' : 'Period'} <select aria-label="Map period" value={periods[end]}
        onChange={e => choose(periods.indexOf(e.target.value))}>
        {periods.map((id, i) => <option key={id} value={id} disabled={compare && i <= start}>{names[i]}</option>)}
      </select></label>}
      {change && <select aria-label="Change units" value={absolute ? 'absolute' : 'percent'}
        onChange={e => patch({ absolute: e.target.value === 'absolute' })}>
        <option value="percent">Percentage change</option><option value="absolute">Absolute change</option>
      </select>}
      {!grid && <label>Labels <select aria-label="Map labels" value={labels} onChange={e => patch({ labels: e.target.value })}>
        {['Off', 'Names', 'Values'].map(s => <option key={s} value={s}>{s === 'Names' ? 'Admin names' : s}</option>)}
      </select></label>}
      {!grid && <label title="Loads external tiles for the visible area from OpenStreetMap">
        <input type="checkbox" checked={osm} onChange={e => patch({ osm: e.target.checked })} /> OSM Light (shares map area)
      </label>}
      <details className="map-settings">
        <summary>Map settings</summary>
        <div className="map-toolbar">
          <label><input type="checkbox" checked={outlines} onChange={e => patch({ outlines: e.target.checked })} /> Boundaries</label>
          {change ? <select aria-label="Change palette" value={direction} onChange={e => patch({ direction: e.target.value })}>
            <option value="contrast">Orange to blue</option><option value="forward">Higher is better</option>
            <option value="reverse">Lower is better</option>
          </select> : <>
            <select aria-label="Color palette" value={palette} onChange={e => patch({ palette: e.target.value })}>
              <option value="blue">Blues</option><option value="contrast">Orange to blue</option>
            </select>
            <select aria-label="Classification" value={method} onChange={e => patch({ method: e.target.value })}>
              <option value="equal">Equal intervals</option><option value="quantile">Quantiles</option>
              <option value="custom">Custom breaks</option>
            </select>
          </>}
          {(percent || (!change && method === 'custom')) && <label>Four ascending breaks{suffix}
            <input aria-label="Class breaks" value={percent ? thresholds : custom} placeholder="10, 20, 30, 40"
              onChange={e => patch({ [percent ? 'thresholds' : 'custom']: e.target.value })} />
          </label>}
        </div>
      </details>
    </div>
    {!grid && osm && <small>OpenStreetMap receives tile requests for the visible area. PNG exports include only DHIS2 layers.</small>}
    {invalid && <small role="alert">Enter four increasing numbers separated by commas. Using {percent ? 'default breaks' : 'equal intervals'} for now.</small>}
    <div className="map-workspace">
      <div className="map-visual">
        <div className={grid ? 'map-grid' : mode === 'compare' ? 'map-pair' : 'map-single'}>
          {indices.map((index, slot) => <MapPane key={mode + slot} osm={osm && !grid} sync={sync} mini={grid}
            locations={locations} selected={selected} select={select} labels={labels} outlines={outlines}
            values={change ? differences : frames[index].values} scale={scale} suffix={suffix}
            title={change ? names[start] + ' → ' + names[end] : names[index]}
            onOpen={() => patch({ mode: 'timeline', period: periods[index] })} />)}
        </div>
        <div className="map-key">
          {bins.map((bin, i) => <span key={i}><i style={{ background: bin.color }} />{bin.label}</span>)}
        </div>
        <small>{percent ? 'Relative change requires a positive baseline and a nonnegative end value.' :
          change ? 'End value minus baseline. Missing pairs are gray.' : 'One scale across all selected periods. Gray indicates unavailable values.'}</small>
        {multi && mode === 'timeline' && <div className="map-timeline">
          <button aria-label="Previous period" disabled={!end} onClick={() => choose(end - 1)}>‹</button>
          <button aria-label={playing ? 'Pause' : 'Play'} onClick={() => {
            if (!playing && end === periods.length - 1) patch({ period: periods[0] })
            setPlaying(!playing)
          }}>{playing ? 'Pause' : 'Play'}</button>
          <button aria-label="Next period" disabled={end === periods.length - 1} onClick={() => choose(end + 1)}>›</button>
          <div className="time-track">
            <input type="range" aria-label="Timeline" min="0" max={periods.length - 1} value={end}
              aria-valuetext={names[end]} onChange={e => choose(Number(e.target.value))} />
            <div>{frames.map((f, i) => <span key={f.period} className={f.numeric.length ? '' : 'gap'}
              title={names[i] + (f.numeric.length ? '' : ' · No data')} />)}</div>
            <div><span>{names[0]}</span><span>{names.at(-1)}</span></div>
          </div>
          <select aria-label="Playback speed" value={speed} onChange={e => patch({ speed: Number(e.target.value) })}>
            {[0.5, 1, 2, 4].map(n => <option key={n} value={n}>{n}×</option>)}
          </select>
        </div>}
      </div>
      <MapDetails list={list} selected={selected} select={select} names={names} start={start} end={end}
        choose={choose} measure={measureName} parent={parentData} compare={compare} onAsk={onAsk} />
    </div>
  </div>
}

export default function DataMap({ engine, data, observations, view, setView, dashboard = false, onAsk }) {
  const measures = new Map(observations.map(row => [row.id, row.measure]))
  const names = new Map(observations.map(row => [row.periodId, row.period]))
  const periods = useMemo(() => periodAxis(observations, data.requestedPeriods), [observations, data])
  const [localView, setLocalView] = useState({})
  const viewState = view || localView
  const [fallback, setFallback] = useState(null)
  const { measure = observations[0].id } = viewState
  // Without a boundary of its own, a single location opens on its child units.
  const children = viewState.children ?? fallback === data
  const update = setView || setLocalView
  const [result, setResult] = useState(null)
  const [retry, setRetry] = useState(0)
  const single = new Set([...(data.requestedUnits || []), ...observations.map(row => row.unitId)]).size === 1
  const parent = children && single ? observations[0].unitId : null
  useEffect(() => {
    const controller = new AbortController()
    setResult(null)
    loadMap(engine, data, observations, parent, controller.signal).then(next => {
      if (controller.signal.aborted) return
      if (single && !next.locations.length && viewState.children === undefined && fallback !== data) setFallback(data)
      else setResult(next)
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ error: error.message === 'No accessible child units were found.'
        ? error.message : 'Could not load DHIS2 map data. Check your organization unit permissions.' })
    })
    return () => controller.abort()
  }, [engine, data, observations, parent, retry])

  const parentData = useMemo(() => parent ? {
    displayName: observations[0].unit,
    numbers: periods.map(id => mapValues(observations, measure, id).get(parent) ?? null)
  } : null, [parent, observations, periods, measure])
  const periodName = id => names.get(id) || periodLabel(data, id)
  return <section className="data-map" aria-label="DHIS2 map">
    <div className="map-toolbar">
      <select aria-label="Map measure" value={measure} onChange={e => update({ ...viewState, measure: e.target.value })}>
        {Array.from(measures, ([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      {single && <button onClick={() => update({ ...viewState, children: !children, selected: '', period: '', baseline: '' })}>{children ? 'Map selected unit' : 'Map child units'}</button>}
    </div>
    {children && <small>Child units of {observations[0].unit} · Separate DHIS2 query for this map only</small>}
    {!result ? <p role="status">Loading DHIS2 geometry…</p> :
      result.error ? <p role="alert">{result.error} <button onClick={() => setRetry(retry + 1)}>Retry</button></p> :
      !result.locations.length ? <p role="status">No accessible geometry for these units.{single && !children && ' Try Map child units.'}</p> :
      <>
        {periods.length < 2 && <small>This selection has one period. To use the timeline and compare dates, choose a longer period such as Last 12 Months in Select data.</small>}
        <Explorer result={result} measure={measure} measureName={measures.get(measure)}
          periods={periods} periodName={periodName} view={viewState} update={update}
          dashboard={dashboard} parentData={parentData} onAsk={onAsk} />
        {result.missing > 0 && <small>{result.missing} units omitted because geometry is unavailable.</small>}
      </>}
  </section>
}
