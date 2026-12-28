import React from 'react'

export function SeriesLegend({ datasets, hidden, setHidden, labels, setLabels }) {
  return <div className="series-controls">
    <div className="series-legend" role="group" aria-label="Visible series">
      {datasets.map(({ label, borderColor }, index) => (
        <button key={index} type="button" aria-pressed={!hidden.includes(index)}
          title={label} onClick={() => setHidden(hidden.includes(index)
            ? hidden.filter(i => i !== index) : [...hidden, index])}>
          <span style={{ backgroundColor: borderColor }} />{label}
        </button>
      ))}
    </div>
    <div className="legend-options">
      {hidden.length > 0 && <button type="button" onClick={() => setHidden([])}>Show all</button>}
      <label><input type="checkbox" checked={labels} onChange={e => setLabels(e.target.checked)} />Value labels</label>
    </div>
  </div>
}
