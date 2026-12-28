import React, { useState } from 'react'

export function Measures({ options, selected, onChange, step, onDashboard, onAnalyze }) {
  const [search, setSearch] = useState('')
  const [onlySelected, setOnlySelected] = useState(false)
  const chosen = new Set(selected)
  const filtered = options.filter(option =>
    (!onlySelected || chosen.has(option.value)) &&
    option.label.toLowerCase().includes(search.trim().toLowerCase()))
  const ready = step === 4 && chosen.size > 0

  return (
    <section className="measures surface" aria-label="Measures">
      <div className="panel-heading">
        <h2>Measures</h2>
        <span aria-live="polite">{chosen.size} selected</span>
      </div>
      {step < 4 ? (
        <div className="empty-measures">
          <svg viewBox="0 0 196 124" width="196" aria-hidden="true">
            <ellipse cx="98" cy="64" rx="92" ry="56" fill="#e8f6f3" />
            <g stroke="#94bcb7" fill="white">
              <rect x="32" y="16" width="132" height="92" rx="9" />
              <path d="M32 35h132M49 92h98" />
            </g>
            <path d="M49 26h22" stroke="#80afa8" strokeWidth="4" strokeLinecap="round" />
            {[17,30,24,46,39].map((h,i) => (
              <rect key={i} x={54+i*19} y={92-h} width="12" height={h} rx="2" fill={i === 3 ? '#04766d' : '#8ed2c5'} />
            ))}
            <circle cx="149" cy="86" r="20" fill="#12445a" />
            <path d="M140 86h18m-9-9v18" stroke="white" strokeWidth="3" strokeLinecap="round"/>
          </svg>
          <h3>{['', 'Choose an organization unit', 'Choose a data type', 'Choose a data source'][step]}</h3>
          <p>Available indicators and data elements will appear here for you to search and select.</p>
        </div>
      ) : (
        <>
          <div className="measure-tools">
            <input aria-label="Search measures" type="search" placeholder="Search measures" value={search}
              onChange={event => setSearch(event.target.value)} />
            <button className="secondary" aria-pressed={onlySelected} onClick={() => setOnlySelected(!onlySelected)}>
              {onlySelected ? 'Show all' : 'Selected only'}
            </button>
          </div>
          <div className="measure-list">
            {filtered.map(({ value, label }) => (
              <label key={value}>
                <input type="checkbox" checked={chosen.has(value)} onChange={() => onChange({
                  selected: chosen.has(value) ? selected.filter(id => id !== value) : [...selected, value]
                })} />
                {label}
              </label>
            ))}
            {!filtered.length && <p>{onlySelected && !chosen.size ? 'No measures selected. Choose Show all to browse.' : 'No matching measures.'}</p>}
          </div>
        </>
      )}
      <footer>
        {ready && <button className="clear-selection" onClick={() => {
          setOnlySelected(false)
          onChange({ selected: [] })
        }}>Clear selection</button>}
        <button className="secondary" onClick={onDashboard} disabled={!ready}>View dashboard</button>
        <button className="action" onClick={onAnalyze} disabled={!ready}>Open chat →</button>
      </footer>
    </section>
  )
}
