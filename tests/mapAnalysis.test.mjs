import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFrames, correlation, difference, mapQuestion, mapScale, missingColor,
  parseBreaks, relativeChange, trends } from '../src/utils/mapAnalysis.js'

const locations = ['A', 'B', 'C'].map(id => ({ id, displayName: 'District ' + id }))
const rows = [[20, 30, 40], [20, 60, 60], [null, null, null]].flatMap((values, i) =>
  values.map((number, j) => ({ number, periodId: String(i), id: 'count', unitId: locations[j].id })))
const frames = buildFrames(rows, 'count', ['0','1','2'], locations)

test('one classification across frames retains missing months, zeros and ties', () => {
  const scale = mapScale(frames.flatMap(f => f.numeric))
  assert.equal(scale.color(frames[0].values.get('A')), scale.color(frames[1].values.get('A')))
  assert.equal(frames[2].numeric.length, 0)
  assert.equal(scale.color(null), missingColor)
  assert.notEqual(scale.color(0), missingColor)
  assert.equal(mapScale([0,0,0]).bins.length, 1)
  assert.equal(mapScale([]).bins.length, 0)
  const units = trends(locations, frames, 0, 1)
  assert.deepEqual(units.map(u => u.rank), [3,1,1])
  assert.deepEqual(units.map(u => u.count), [2,2,2])
  assert.equal(units[1].percent, 100)
  assert.equal(units[1].delta, 30)
  assert.equal(trends(locations, frames, 1, 2)[0].percent, null)
})

test('relative and absolute changes distinguish missing endpoints and zero baselines', () => {
  assert.equal(relativeChange(0, 5), null)
  assert.equal(relativeChange(50, 0), -100)
  assert.equal(relativeChange(50, null), null)
  assert.equal(difference(0, 5, false), 5)
  assert.equal(difference(null, 5, false), null)
  assert.equal(difference(100, 75, true), -25)
})

test('quantile ties, custom breaks and reversing the palette', () => {
  const breaks = parseBreaks('-20,-5, 5,20')
  assert.deepEqual(breaks, [-20,-5,5,20])
  for (const invalid of ['1,,3,4','1,1,2,4','1,2,3,x','1,2,3']) assert.equal(parseBreaks(invalid), null)
  const forward = mapScale([-45,30], { breaks, palette: 'forward' })
  const reverse = mapScale([-45,30], { breaks, palette: 'reverse' })
  assert.equal(forward.color(-45), reverse.color(30))
  assert.equal(forward.color(0), reverse.color(0))
  const quantile = mapScale([1,1,1,2,9], { method: 'quantile' })
  assert.equal(quantile.bins.length, 3)
  assert.notEqual(quantile.color(1), quantile.color(9))
})

test('trend comparison requires enough aligned observations and nonconstant values', () => {
  assert.equal(correlation([0,1,2,3], [0,null,2,3]), null)
  assert.equal(correlation([1,1,1,1], [1,2,3,4]), null)
  assert.deepEqual(correlation([1,2,null,3,4], [2,4,20,6,8]), { r: 1, count: 4 })
})

test('map questions include named statistics without geometry or invented parent totals', () => {
  const list = trends(locations, frames, 0, 1)
  const context = { list, selected: list[0], measure:'Doses', names:['Jan','Feb','Mar'], start:0,end:1 }
  assert.match(mapQuestion('gaps', context), /District A missing Mar/)
  assert.match(mapQuestion('decline', context), /No declines/)
  const question = mapQuestion('trend', { ...context, parent:{ displayName:'Country', numbers:[120,150,null] } })
  assert.match(question, /Country — Jan 120, Feb 150, Mar No data/)
  assert.doesNotMatch(question, /geometry|coordinates/)
})
