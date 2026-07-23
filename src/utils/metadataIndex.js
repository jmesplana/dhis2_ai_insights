/**
 * Metadata index for natural-language querying.
 *
 * The core problem this app was missing: turning a plain-language question
 * ("how many children were vaccinated last week?") into the right analytics
 * dimension UIDs. A DHIS2 instance can have thousands of data elements /
 * indicators, so we cannot put them all in an LLM prompt. Instead we:
 *
 *   1. Fetch the queryable metadata catalog once (data elements, indicators,
 *      program indicators) and the org-unit tree, and cache it.
 *   2. Do cheap lexical retrieval locally to shortlist ~15 candidates.
 *   3. Hand only that shortlist to the LLM for final disambiguation
 *      (see queryResolver.js).
 *
 * This keeps prompts small, cheap, and grounded in real UIDs — the model can
 * only pick from metadata that actually exists on the instance, which
 * eliminates a whole class of hallucinated-UID failures.
 */

// Common health-domain synonyms so lay phrasing matches official names.
// "shot"/"jab" -> "vaccination", "kids" -> "children", etc.
const SYNONYMS = {
  shot: ['vaccination', 'immunization', 'immunisation', 'dose', 'vaccine'],
  shots: ['vaccination', 'immunization', 'immunisation', 'dose', 'vaccine'],
  jab: ['vaccination', 'immunization', 'immunisation', 'dose'],
  jabs: ['vaccination', 'immunization', 'immunisation', 'dose'],
  vaccinated: ['vaccination', 'immunization', 'immunisation', 'dose'],
  kid: ['child', 'children', 'infant', 'under 1', 'under 5'],
  kids: ['child', 'children', 'infant', 'under 1', 'under 5'],
  child: ['children', 'infant', 'under 1', 'under 5'],
  children: ['child', 'infant', 'under 1', 'under 5'],
  case: ['cases', 'confirmed', 'suspected'],
  cases: ['case', 'confirmed', 'suspected'],
  deaths: ['death', 'mortality', 'died'],
  visits: ['visit', 'attendance', 'consultation'],
  malaria: ['malaria', 'fever'],
  measles: ['measles', 'mcv', 'rubella'],
  polio: ['polio', 'opv', 'ipv'],
  bcg: ['bcg', 'tuberculosis'],
  penta: ['penta', 'dpt', 'dtp', 'diphtheria', 'pertussis', 'tetanus'],
}

const STOPWORDS = new Set([
  'how', 'many', 'much', 'the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'for',
  'and', 'or', 'is', 'are', 'was', 'were', 'have', 'has', 'had', 'did', 'do',
  'this', 'that', 'these', 'those', 'my', 'our', 'we', 'i', 'what', 'which',
  'who', 'whom', 'been', 'received', 'get', 'got', 'show', 'me', 'give', 'been',
  'number', 'total', 'count', 'per', 'by', 'with', 'from', 'over', 'during',
  'week', 'month', 'year', 'quarter', 'last', 'this', 'past', 'previous',
])

/**
 * Tokenise a string into lowercase word tokens, dropping stopwords.
 * @param {string} text
 * @returns {string[]}
 */
export const tokenize = (text) => {
  if (!text) return []
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
}

/**
 * Expand query tokens with domain synonyms.
 * @param {string[]} tokens
 * @returns {string[]} unique expanded tokens
 */
export const expandSynonyms = (tokens) => {
  const out = new Set(tokens)
  tokens.forEach((t) => {
    if (SYNONYMS[t]) SYNONYMS[t].forEach((s) => tokenize(s).forEach((x) => out.add(x)))
  })
  return [...out]
}

/**
 * Fetch the queryable metadata catalog from DHIS2.
 * Uses the app-runtime data engine, so requests run as the logged-in user and
 * inherit that user's sharing / access scope automatically.
 *
 * @param {Object} engine - DHIS2 data engine (useDataEngine()).
 * @returns {Promise<Array>} Catalog entries: {id, name, type, dimensionItemType}
 */
export const fetchMetadataCatalog = async (engine) => {
  const query = {
    dataElements: {
      resource: 'dataElements',
      params: {
        fields: 'id,displayName,valueType,domainType',
        // Only aggregate, numeric-ish data elements are analytics-queryable via dx.
        filter: 'domainType:eq:AGGREGATE',
        paging: false,
      },
    },
    indicators: {
      resource: 'indicators',
      params: { fields: 'id,displayName', paging: false },
    },
    programIndicators: {
      resource: 'programIndicators',
      params: { fields: 'id,displayName', paging: false },
    },
  }

  const res = await engine.query(query)

  const catalog = []
  ;(res.dataElements?.dataElements || []).forEach((d) =>
    catalog.push({
      id: d.id,
      name: d.displayName,
      type: 'dataElement',
      dimensionItemType: 'DATA_ELEMENT',
      valueType: d.valueType,
    })
  )
  ;(res.indicators?.indicators || []).forEach((d) =>
    catalog.push({ id: d.id, name: d.displayName, type: 'indicator', dimensionItemType: 'INDICATOR' })
  )
  ;(res.programIndicators?.programIndicators || []).forEach((d) =>
    catalog.push({
      id: d.id,
      name: d.displayName,
      type: 'programIndicator',
      dimensionItemType: 'PROGRAM_INDICATOR',
    })
  )

  // Pre-tokenise names once for fast repeated scoring.
  return catalog.map((entry) => ({ ...entry, _tokens: tokenize(entry.name) }))
}

/**
 * Fetch a flat list of org units the user can see, with hierarchy path.
 * @param {Object} engine
 * @returns {Promise<Array>} {id, name, level, parentName, path}
 */
export const fetchOrgUnits = async (engine) => {
  const query = {
    organisationUnits: {
      resource: 'organisationUnits',
      params: {
        fields: 'id,displayName,level,path,parent[displayName]',
        paging: false,
      },
    },
  }
  const res = await engine.query(query)
  return (res.organisationUnits?.organisationUnits || []).map((ou) => ({
    id: ou.id,
    name: ou.displayName,
    level: ou.level,
    parentName: ou.parent?.displayName || null,
    path: ou.path,
    _tokens: tokenize(ou.displayName),
  }))
}

/**
 * Score how well a catalog entry matches the query tokens.
 * Token-overlap with a bonus for exact phrase containment. Cheap and
 * deterministic — good enough to shortlist before the LLM does final ranking.
 *
 * @param {string[]} queryTokens - expanded query tokens
 * @param {Object} entry - catalog entry with _tokens
 * @param {string} rawQuery - original lowercased query, for phrase bonus
 * @returns {number}
 */
export const scoreEntry = (queryTokens, entry, rawQuery = '') => {
  if (!entry._tokens || entry._tokens.length === 0) return 0
  const entryTokenSet = new Set(entry._tokens)
  let overlap = 0
  queryTokens.forEach((qt) => {
    if (entryTokenSet.has(qt)) overlap += 1
    else if ([...entryTokenSet].some((et) => et.startsWith(qt) || qt.startsWith(et))) overlap += 0.5
  })
  if (overlap === 0) return 0

  // Normalise by entry length so short precise names aren't drowned by long ones.
  let score = overlap / Math.sqrt(entry._tokens.length)

  // Phrase bonus: the whole entry name appearing in the query is a strong signal.
  const nameLower = entry.name.toLowerCase()
  if (rawQuery && rawQuery.includes(nameLower)) score += 2

  return score
}

/**
 * Retrieve the top-N candidate metadata items for a question.
 *
 * @param {string} question - user's natural-language question
 * @param {Array} catalog - output of fetchMetadataCatalog
 * @param {number} [limit=15]
 * @returns {Array} top candidates with a `score` field, highest first
 */
export const retrieveCandidates = (question, catalog, limit = 15) => {
  const raw = String(question || '').toLowerCase()
  const queryTokens = expandSynonyms(tokenize(question))
  if (queryTokens.length === 0 || !catalog?.length) return []

  return catalog
    .map((entry) => ({ ...entry, score: scoreEntry(queryTokens, entry, raw) }))
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ _tokens, ...rest }) => rest) // drop internal tokens from output
}

/**
 * Retrieve the best-matching org units for a question.
 * @param {string} question
 * @param {Array} orgUnits - output of fetchOrgUnits
 * @param {number} [limit=8]
 * @returns {Array}
 */
export const retrieveOrgUnits = (question, orgUnits, limit = 8) => {
  const raw = String(question || '').toLowerCase()
  const queryTokens = tokenize(question)
  if (!orgUnits?.length) return []

  const scored = orgUnits
    .map((ou) => ({ ...ou, score: scoreEntry(queryTokens, ou, raw) }))
    .filter((ou) => ou.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ _tokens, ...rest }) => rest)

  return scored
}
