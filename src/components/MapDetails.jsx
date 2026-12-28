import React, { useState } from 'react'
import { formatValue, mapQuestion, relativeChange } from '../utils/mapAnalysis.js'

function Trend({ unit, names, end, choose }) {
  const values = unit.numbers.filter(Number.isFinite)
  if (!values.length) return <p>No observations for this selection.</p>
  const low = Math.min(...values, 0), high = Math.max(...values, 0)
  const x = i => 12 + i * 236 / Math.max(1, names.length - 1)
  const y = v => 88 - 76 * (v - low) / (high - low || 1)
  return <>
    <svg viewBox="0 0 260 100" role="img" aria-label={'Trend for ' + unit.displayName}>
      <line x1="8" x2="252" y1={y(0)} y2={y(0)} stroke="#a0adba" />
      <line x1={x(end)} x2={x(end)} y1="4" y2="94" stroke="#90caf9" />
      {unit.numbers.map((v, i) => Number.isFinite(v) && <g key={i}>
        {Number.isFinite(unit.numbers[i - 1]) && <line x1={x(i - 1)} y1={y(unit.numbers[i - 1])}
          x2={x(i)} y2={y(v)} stroke="#1565c0" strokeWidth="2" />}
        <circle cx={x(i)} cy={y(v)} r={i === end ? 5 : 3} fill="#1565c0">
          <title>{names[i] + ' · ' + formatValue(v)}</title>
        </circle>
      </g>)}
    </svg>
    <div className="trend-dates"><span>{names[0]}</span><span>{names.at(-1)}</span></div>
    <details>
      <summary>Period values</summary>
      {names.map((name, i) => <button key={i} onClick={() => choose(i)}>
        {name}<strong>{formatValue(unit.numbers[i])}</strong>
      </button>)}
    </details>
  </>
}

const pct = v => Number.isFinite(v) ? (v > 0 ? '+' : '') + v.toFixed(1) + '%' : 'Unavailable'

export default function MapDetails({ list, selected, select, names, start, end, choose, measure, parent, onAsk, compare }) {
  const [kind, setKind] = useState('trend')
  const unit = list.find(u => u.id === selected)
  const multi = names.length > 1
  const questions = [
    ...(unit ? [['trend', parent ? 'Compare with parent' : 'Explain this trend']] : []),
    ...(multi && end > start ? [['decline', 'Largest declines']] : []),
    ['gaps', 'Data gaps'],
    ...(multi && list.length >= 4 ? [['low', 'Consistently low values']] : []),
    ...(unit && names.length >= 4 && list.length > 1 ? [['similar', 'Similar trends']] : [])
  ]
  const topic = questions.some(([key]) => key === kind) ? kind : questions[0][0]
  return <aside className="map-details">
    <label>Inspect location
      <select aria-label="Inspect location" value={selected} onChange={e => select(e.target.value)}>
        <option value="">Choose a location</option>
        {list.map(u => <option key={u.id} value={u.id}>{u.displayName}</option>)}
      </select>
    </label>
    {unit ? <>
      <div className="map-stat"><span>{names[end]}</span><strong>{formatValue(unit.value)}</strong></div>
      <dl>
        {multi && <><dt>{compare ? names[start] : 'Previous period'}</dt><dd>{formatValue(compare ? unit.baseline : unit.previous)}</dd>
          <dt>Relative change</dt><dd>{pct(compare ? unit.percent : relativeChange(unit.previous, unit.value))}</dd>
          {compare && <><dt>Absolute change</dt><dd>{formatValue(unit.delta)}</dd></>}
          <dt>Periods with data</dt><dd>{unit.count} / {names.length}</dd></>}
        <dt>Rank by value</dt><dd>{unit.rank ? unit.rank + ' / ' + list.filter(u => u.rank).length : '—'}</dd>
      </dl>
      {multi && <Trend unit={unit} names={names} end={end} choose={choose} />}
    </> : <p>Select an area on the map to inspect its values and reporting gaps.</p>}
    {onAsk && <div className="map-ask">
      <select aria-label="Map question" value={topic} onChange={e => setKind(e.target.value)}>
        {questions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <button onClick={() => onAsk(mapQuestion(topic, { list, selected: unit, names, start, end, measure, parent }))}>Ask AI</button>
      <small>Review the question and figures in chat before sending.</small>
    </div>}
  </aside>
}
