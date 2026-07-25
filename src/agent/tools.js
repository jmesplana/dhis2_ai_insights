/**
 * DHIS2 agent tool layer.
 *
 * Each tool is a typed function the LLM can call during the orchestrator loop
 * (see orchestrator.js). Tools are the ONLY way the model touches DHIS2 — it
 * never sees the database or invents UIDs. The flow that makes trend questions
 * work:
 *
 *   search_metadata("malaria cases")  -> real UIDs + names
 *   resolve_org_unit("Bo")            -> real org unit UID
 *   run_analytics(ids, ou, period,    -> per-month series when timeBreakdown
 *                 timeBreakdown)          is set, single total when it isn't
 *
 * The pure helpers (buildAnalyticsParams, shapeAnalyticsResult) are exported
 * separately so they can be unit-tested without a live server.
 */

import { retrieveCandidates, retrieveOrgUnits } from '../utils/metadataIndex'
import { expandForBreakdown, describePeriod } from '../utils/periods'

/* ------------------------------------------------------------------ *
 * Tool JSON schemas (Ollama / OpenAI function-calling format).
 * These are what the model sees; descriptions are load-bearing — they
 * are how the model learns WHEN to break down by time.
 * ------------------------------------------------------------------ */
export const toolSchemas = [
  {
    type: 'function',
    function: {
      name: 'search_metadata',
      description:
        'Find the DHIS2 data elements / indicators that match a concept in the ' +
        "user's question (e.g. \"confirmed malaria cases\", \"BCG doses\"). " +
        'Returns real items with their ids and names. Always call this first to ' +
        'get ids — never guess an id.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'The concept to search for, in plain words.' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'resolve_org_unit',
      description:
        'Find the DHIS2 organisation unit (district, facility, region) named or ' +
        'implied in the question. Returns real org units with ids. If the question ' +
        'names no location, do not call this — the default org unit is used.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'The place name to resolve, e.g. "Bo".' },
        },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_analytics',
      description:
        'Fetch aggregate data from DHIS2 for chosen data items, an org unit, and a ' +
        'period. CRITICAL: choose timeBreakdown based on intent. If the user asks ' +
        'about a TREND, change over time, "across months", "by month", pattern, or ' +
        'trajectory, set timeBreakdown to "monthly" (or "quarterly") so you get one ' +
        'value PER period. If they ask for a single total ("how many in total this ' +
        'year"), use "total". Using "total" for a trend question is wrong — it ' +
        'collapses everything into one number.',
      parameters: {
        type: 'object',
        properties: {
          dataItemIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Ids returned by search_metadata.',
          },
          orgUnitId: {
            type: 'string',
            description: 'Id from resolve_org_unit, or omit for the default org unit.',
          },
          period: {
            type: 'string',
            description:
              'A DHIS2 period: relative keyword (THIS_YEAR, LAST_12_MONTHS, LAST_MONTH, ' +
              'THIS_QUARTER) or absolute (2026, 2026Q2, 202607).',
          },
          timeBreakdown: {
            type: 'string',
            enum: ['total', 'monthly', 'quarterly', 'yearly'],
            description: 'How to break the period down. "total" = one aggregate number.',
          },
        },
        required: ['dataItemIds', 'period', 'timeBreakdown'],
      },
    },
  },
]

/* ------------------------------------------------------------------ *
 * Pure helpers (unit-testable, no engine needed).
 * ------------------------------------------------------------------ */

/**
 * Build the DHIS2 analytics `dimension` params from resolved ids + period.
 * @param {Object} a
 * @param {string[]} a.dataItemIds
 * @param {string[]} a.orgUnitIds
 * @param {string[]} a.periods - already expanded (see expandForBreakdown)
 * @returns {Object} { dimension: string[], skipMeta:false, includeNumDen:true }
 */
export const buildAnalyticsParams = ({ dataItemIds, orgUnitIds, periods }) => ({
  dimension: [
    `dx:${dataItemIds.join(';')}`,
    `pe:${periods.join(';')}`,
    `ou:${orgUnitIds.join(';')}`,
  ],
  skipMeta: false,
  includeNumDen: true,
})

/**
 * Shape a raw analytics response into a compact series the model can narrate.
 * Sums values per period across all data items and org units, so the result is
 * a clean time-series for trend questions and a single total otherwise.
 *
 * @param {Object} response - { headers, rows, metaData } from /api/analytics
 * @param {'total'|'monthly'|'quarterly'|'yearly'} granularity
 * @returns {Object} { granularity, total, series:[{period,label,value}], points }
 */
export const shapeAnalyticsResult = (response, granularity) => {
  const headers = response?.headers || []
  const rows = response?.rows || []
  const items = response?.metaData?.items || {}

  const peIdx = headers.findIndex((h) => h.name === 'pe')
  const valIdx = headers.findIndex((h) => h.name === 'value')

  if (valIdx === -1 || rows.length === 0) {
    return { granularity, total: 0, series: [], points: 0, hasData: false }
  }

  // Sum value per period.
  const byPeriod = {}
  let total = 0
  rows.forEach((row) => {
    const v = parseFloat(row[valIdx])
    if (Number.isNaN(v)) return
    total += v
    const pe = peIdx >= 0 ? row[peIdx] : 'ALL'
    byPeriod[pe] = (byPeriod[pe] || 0) + v
  })

  const series = Object.entries(byPeriod)
    .sort(([a], [b]) => String(a).localeCompare(String(b)))
    .map(([pe, value]) => ({
      period: pe,
      label: items[pe]?.name || describePeriod(pe),
      value: Math.round(value * 100) / 100,
    }))

  return {
    granularity,
    total: Math.round(total * 100) / 100,
    series,
    points: series.length,
    hasData: true,
  }
}

/* ------------------------------------------------------------------ *
 * Tool factory — binds tools to a request context (engine + grounding).
 * ------------------------------------------------------------------ */

/**
 * Create bound tool implementations for one request.
 * @param {Object} ctx
 * @param {Object} ctx.engine - DHIS2 data engine
 * @param {Array}  ctx.catalog - metadata catalog (fetchMetadataCatalog)
 * @param {Array}  ctx.orgUnits - org unit list (fetchOrgUnits)
 * @param {Object} ctx.defaultOrgUnit - {id, displayName}
 * @returns {Object} map of toolName -> async (args) => result
 */
export const createToolImpls = ({ engine, catalog, orgUnits, defaultOrgUnit }) => {
  // Fast id -> entry lookup for grounding/validation.
  const byId = new Map(catalog.map((c) => [c.id, c]))

  return {
    async search_metadata({ query }) {
      const hits = retrieveCandidates(query, catalog, 12)
      return {
        results: hits.map((h) => ({ id: h.id, name: h.name, type: h.type })),
        note: hits.length ? 'Use these ids with run_analytics.' : 'No matching data items found.',
      }
    },

    async resolve_org_unit({ name }) {
      const hits = retrieveOrgUnits(name, orgUnits, 6)
      return {
        results: hits.map((h) => ({ id: h.id, name: h.name, level: h.level, parent: h.parentName })),
        note: hits.length ? 'Use one id as orgUnitId.' : 'No org unit matched; default will be used.',
      }
    },

    async run_analytics({ dataItemIds = [], orgUnitId, period, timeBreakdown = 'total' }) {
      // Grounding: drop any id the model invented that isn't in the catalog.
      const validIds = dataItemIds.filter((id) => byId.has(id))
      if (validIds.length === 0) {
        return { error: 'No valid data item ids. Call search_metadata first and use the ids it returns.' }
      }

      const orgUnitIds = [orgUnitId || defaultOrgUnit?.id].filter(Boolean)
      if (orgUnitIds.length === 0) {
        return { error: 'No org unit available. Call resolve_org_unit or ensure a default org unit is set.' }
      }

      const periods = expandForBreakdown(period, timeBreakdown)
      const params = buildAnalyticsParams({ dataItemIds: validIds, orgUnitIds, periods })

      let response
      try {
        const res = await engine.query({ results: { resource: 'analytics', params } })
        response = res.results
      } catch (err) {
        const msg = err?.message || String(err)
        if (/42P01|analytics job was run|does not exist/i.test(msg)) {
          return { error: 'Analytics tables not generated yet. Run the analytics job in DHIS2, then retry.' }
        }
        return { error: `Analytics query failed: ${msg}` }
      }

      const shaped = shapeAnalyticsResult(response, timeBreakdown)
      return {
        dataItems: validIds.map((id) => byId.get(id)?.name).filter(Boolean),
        orgUnit: (orgUnits.find((o) => o.id === orgUnitIds[0]) || defaultOrgUnit)?.name ||
          (orgUnits.find((o) => o.id === orgUnitIds[0]) || defaultOrgUnit)?.displayName,
        period,
        ...shaped,
      }
    },
  }
}
