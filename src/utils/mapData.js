import { toObservations } from './observations.js'

export function hasGeometry(geometry) {
  const depth = { Point: 0, Polygon: 2, MultiPolygon: 3 }[geometry?.type]
  if (!Number.isInteger(depth)) return false
  function valid(coords, level) {
    if (!Array.isArray(coords) || !coords.length) return false
    if (level > 0) return (level !== 1 || coords.length >= 4) && coords.every(c => valid(c, level - 1))
    return Number.isFinite(coords[0]) && Number.isFinite(coords[1]) &&
      Math.abs(coords[0]) <= 180 && Math.abs(coords[1]) <= 90
  }
  return valid(geometry.coordinates, depth)
}

export function mapValues(rows, measure, period) {
  const values = new Map()
  for (const r of rows) {
    if (r.id !== measure || r.periodId !== period) continue
    values.set(r.unitId, values.has(r.unitId) ? null : r.number)
  }
  return values
}

export async function loadMap(engine, data, rows, parent, signal) {
  let ids = [...new Set([...(data.requestedUnits || []), ...rows.map(r => r.unitId)])]
  if (parent) {
    const { unit } = await engine.query({ unit: {
      resource: 'organisationUnits/' + parent, params: { fields: 'children[id]' }
    } }, { signal })
    ids = (unit.children || []).map(c => c.id)
    if (!ids.length) throw new Error('No accessible child units were found.')
  }
  const locations = []
  const childRows = []
  const measures = [...new Set(rows.map(r => r.id))]
  const periods = data.requestedPeriods || [...new Set(rows.map(r => r.periodId))]
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50)
    const query = { units: { resource: 'organisationUnits', params: {
      filter: 'id:in:[' + batch.join(',') + ']', fields: 'id,displayName,geometry', pageSize: batch.length
    } } }
    if (parent) {
      query.analytics = { resource: 'analytics', params: {
        dimension: ['dx:' + measures.join(';'), 'pe:' + periods.join(';'), 'ou:' + batch.join(';')],
        skipMeta: false
      } }
    }
    const result = await engine.query(query, { signal })
    locations.push(...result.units.organisationUnits.filter(u => batch.includes(u.id) && hasGeometry(u.geometry)))
    if (parent) childRows.push(...toObservations(result.analytics))
  }
  return { locations, rows: parent ? childRows : rows, missing: ids.length - locations.length }
}
