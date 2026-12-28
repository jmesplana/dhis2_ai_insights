import test from 'node:test'
import assert from 'node:assert/strict'
import { hasGeometry, loadMap, mapValues } from '../src/utils/mapData.js'
import { placeLabel } from '../src/utils/chartLabels.js'
import { comparisonData } from '../src/utils/chartData.js'

const point = { type: 'Point', coordinates: [-10, 8] }
const polygon = [[[-10, 8], [-11, 7], [-12, 9], [-10, 8]]]
const row = { id: 'dose', unitId: 'parent', periodId: '202608', number: 42 }

test('validates DHIS2 points and multipart areas before displaying them', () => {
  assert.ok(hasGeometry(point))
  assert.ok(hasGeometry({ type: 'Polygon', coordinates: polygon }))
  assert.ok(hasGeometry({ type: 'MultiPolygon', coordinates: [polygon] }))
  assert.equal(hasGeometry({ type: 'Point', coordinates: [91, 181] }), false)
  assert.equal(hasGeometry({ type: 'Polygon', coordinates: [[]] }), false)
  assert.equal(hasGeometry(undefined), false)
})

test('map values preserve zeros and exclude duplicates and other periods and measures', () => {
  const rows = [row, row, { ...row, unitId: 'zero', number: 0 },
    { ...row, id: 'x', unitId: 'other' }, { ...row, periodId: '202607', unitId: 'prior' }]
  assert.deepEqual([...mapValues(rows, 'dose', '202608')], [['parent', null], ['zero', 0]])
})

test('child map fetches child analytics and never assigns the parent value to children', async () => {
  const engine = { query: async query => {
    if (query.unit) {
      assert.equal(query.unit.resource, 'organisationUnits/parent')
      return { unit: { children: [{ id: 'a' }, { id: 'b' }] } }
    }
    assert.deepEqual(query.analytics.params.dimension, ['dx:dose', 'pe:202607;202608', 'ou:a;b'])
    assert.equal(query.units.params.filter, 'id:in:[a,b]')
    return { units: { organisationUnits: [{ id: 'a', geometry: point }, { id: 'b' }] },
      analytics: { headers: ['dx', 'ou', 'pe', 'value'].map(name => ({ name })),
        rows: [['dose', 'a', '202608', 0]] } }
  } }
  const result = await loadMap(engine, { requestedPeriods: ['202607', '202608'] }, [row], 'parent')
  assert.equal(result.missing, 1)
  assert.deepEqual([...mapValues(result.rows, 'dose', '202608')], [['a', 0]])
})

test('large comparisons include every series without paging', () => {
  const data = comparisonData(Array.from({ length: 10 }, (_, n) => ({ ...row, id: String(n), measure: 'Measure ' + n })), ['202607','202608'])
  assert.equal(data.datasets.length, 10)
  assert.ok(data.datasets.every(series => !series.hidden && series.borderColor && series.data[0] === null))
})

test('value labels use free space without overlapping labels, markers or plot edges', () => {
  const bounds = { left: 0, right: 150, top: 0, bottom: 100 }
  const point = { x: 75, y: 50 }
  const occupied = [{ left: 70, right: 80, top: 45, bottom: 55 }]
  // Above and below fit. Side labels would overlap their corners.
  for (let i = 0; i < 2; i++) {
    const label = placeLabel(point, 30, 16, bounds, occupied)
    assert.ok(label)
    assert.ok(occupied.every(b => label.right < b.left || b.right < label.left ||
      label.bottom < b.top || b.bottom < label.top))
    occupied.push(label)
  }
  assert.equal(placeLabel(point, 30, 16, bounds, occupied), undefined)
  assert.equal(placeLabel({ x: 0, y: 0 }, 30, 16, bounds, []), undefined)
})
