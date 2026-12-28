import test from 'node:test'
import assert from 'node:assert/strict'
import { chartSeries, toObservations } from '../src/utils/observations.js'

const data = {
  headers: ['ou', 'value', 'dx', 'pe'].map(name => ({ name })),
  rows: [['a', '-7', 'rate', '202602'], ['a', '0', 'count', '202601'],
    ['b', '3', 'count', '202601'], ['b', '', 'count', '202602']],
  metaData: { items: { a: { name: 'District A' }, b: { name: 'District B' } } }
}

test('observations follow headers, format months and preserve missing and negative values', () => {
  const rows = toObservations(data)
  assert.deepEqual(rows.map(row => row.number), [0, 3, -7, null])
  assert.equal(rows[0].period, 'Jan 2026')
  assert.equal(rows[0].unit, 'District A')
  assert.deepEqual(toObservations({ headers: [], rows: data.rows }), [])
})

test('chart series keep units and measures separate without filling missing periods with zero', () => {
  assert.deepEqual(chartSeries(toObservations(data), ['202601', '202602']), [
    { label: 'count · District A', data: [0, null] },
    { label: 'count · District B', data: [3, null] },
    { label: 'rate · District A', data: [null, -7] }
  ])
})
