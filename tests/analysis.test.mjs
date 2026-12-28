import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyze, findings, periodAxis } from '../src/utils/analysis.js'
import { chartSeries, periodLabel, toObservations } from '../src/utils/observations.js'
import { createSystemPrompt } from '../src/services/ai/promptBuilder.js'
import { fetchDataForElements, fetchPages, programMeasures, rootUnits } from '../src/utils/dhis2Data.js'

const periods = Array.from({ length: 12 }, (_, i) => '2026' + String(i + 1).padStart(2, '0'))
const values = [5027, 6067, 5723, 5702, 6342, 6007, 6171, 6580, 6239]
const data = {
  headers: ['ou', 'value', 'dx', 'pe'].map(name => ({ name })),
  rows: values.map((v, i) => ['ImspTQPwCqd', v, 'dose2', periods[i]]).reverse(),
  requestedPeriods: periods,
  metaData: { items: { ImspTQPwCqd: { name: 'Sierra Leone' }, dose2: { name: 'Penta2 doses given' } } }
}

test('Penta2 changes are relative to the right baseline, with absent months retained', () => {
  const [s] = analyze(data)
  assert.equal(s.net.percent, 24.1)
  assert.equal(s.latest.percent, -5.2)
  assert.equal(s.toPeak.percent, 30.9)
  assert.equal(s.peak.period, 'Aug 2026')
  assert.deepEqual(s.missing, ['Oct 2026', 'Nov 2026', 'Dec 2026'])
  assert.match(findings(s).join(' '), /9 of 12/)
  const prompt = createSystemPrompt(data, { period: 'LAST_12_MONTHS', orgUnit: { path: '/ImspTQPwCqd' } })
  assert.doesNotMatch(prompt, /ImspTQPwCqd|LAST_12_MONTHS|dose2/)
  assert.match(prompt, /Penta2 doses given/)
  assert.match(prompt, /30.9%/)
  assert.match(prompt, /-5.2%/)
  assert.match(prompt, /dropout/)
})
test('observations stay separate for every requested location and measure, including absent series', () => {
  const rows = [...data.rows, ['other', 0, 'dose2', periods[0]], ['other', 3, 'dose2', periods[1]]]
  const series = analyze({ ...data, rows, requestedMeasures: ['dose2', 'dose3'] })
  assert.deepEqual(series.map(s => s.points.length), [9, 0, 2, 0])
  assert.equal(series[2].net.percent, null)
  assert.equal(series[2].net.difference, 3)
  assert.equal(series[1].missing.length, 12)
})
test('flags an isolated extreme, excludes invalid cells and never interpolates duplicates', () => {
  const rows = periods.map((p, i) => ['unit', i === 5 ? 1000 : i, 'count', p])
  rows[3][1] = ''
  rows.push(rows[0])
  const input = { ...data, rows }
  const [s] = analyze(input)
  assert.deepEqual(s.invalid, ['Jan 2026', 'Apr 2026'])
  assert.deepEqual(s.outliers, [{ period: 'Jun 2026', value: 1000 }])
  const [series] = chartSeries(toObservations(input), periods)
  assert.equal(series.data[0], null)
  assert.equal(series.data[3], null)
})
test('three comparison lines retain internal and trailing gaps and reported zeros', () => {
  const obs = toObservations({ ...data, rows: [...data.rows,
    ['ImspTQPwCqd', 0, 'dose1', periods[0]], ['ImspTQPwCqd', 27, 'dose1', periods[2]],
    ['ImspTQPwCqd', 5, 'dose3', periods[1]]] })
  const lines = chartSeries(obs, periodAxis(obs, [...periods].reverse()))
  assert.equal(lines.length, 3)
  assert.deepEqual(lines[0].data, [...values, null, null, null])
  assert.deepEqual(lines[1].data.slice(0, 3), [0, null, 27])
  assert.equal(lines[2].data[1], 5)
})
test('DHIS2 resolves relative periods and empty months are retained', async () => {
  const engine = { query: async q => {
    assert.equal(q.results.params.dimension[1], 'pe:LAST_12_MONTHS')
    return { results: { headers: data.headers, rows: [['unit', 12, 'a', periods[0]]],
      metaData: { dimensions: { pe: [...periods].reverse() } } } }
  } }
  const result = await fetchDataForElements(engine, ['a', 'b'], 'LAST_12_MONTHS', { id: 'unit' })
  assert.equal(result.requestedPeriods.length, 12)
  assert.deepEqual(analyze(result).map(s => s.missing.length), [11, 12])
})

test('period names from other calendars are never replaced with Gregorian months', () => {
  const named = name => ({ metaData: { items: { 201701: { name } } } })
  assert.equal(periodLabel(named('Meskerem 2017'), '201701'), 'Meskerem 2017')
  assert.equal(periodLabel(named('January 2017'), '201701'), 'Jan 2017')
  assert.equal(periodLabel({}, '201701'), 'Jan 2017')
})
test('program measures carry the program ID, stay numeric and are listed once', () => {
  const dataElement = { id: 'de', displayName: 'Weight', valueType: 'NUMBER' }
  const stage = { displayName: 'Visit', programStageDataElements: [{ dataElement },
    { dataElement: { id: 'note', valueType: 'LONG_TEXT' } }] }
  const measures = programMeasures({ id: 'prog', displayName: 'Child', programStages: [stage, stage],
    programTrackedEntityAttributes: [{ trackedEntityAttribute: { id: 'age', valueType: 'INTEGER' } }] })
  assert.deepEqual(measures.map(m => m.id), ['prog.age', 'prog.de'])
})
test('the hierarchy starts at the user\'s analytics units, then capture units', () => {
  const organisationUnits = [{ id: 'district' }]
  assert.deepEqual(rootUnits({ organisationUnits, dataViewOrganisationUnits: [{ id: 'nation' }] }), ['nation'])
  assert.deepEqual(rootUnits({ organisationUnits, dataViewOrganisationUnits: [] }), ['district'])
  assert.deepEqual(rootUnits({}), [])
})
test('metadata is read page by page', async () => {
  const seen = []
  const engine = { query: async ({ list }) => {
    seen.push(list.params.page)
    assert.equal(list.params.pageSize, 100)
    return { list: { pager: { pageCount: 3 }, programs: [{ id: list.params.page }] } }
  } }
  assert.equal((await fetchPages(engine, 'programs', {})).length, 3)
  assert.deepEqual(seen, [1, 2, 3])
})
