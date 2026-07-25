/**
 * Period parsing for natural-language queries.
 *
 * DHIS2's analytics API accepts *relative period keywords* directly
 * (e.g. `pe:LAST_WEEK`, `pe:THIS_MONTH`, `pe:LAST_12_MONTHS`). The original
 * app converted these to absolute periods by hand, which (a) dropped weeks
 * entirely and (b) had an off-by-one bug for Q1. Wherever possible we now
 * pass DHIS2's own keyword straight through and let the server resolve it.
 *
 * This module exists to map free-text time expressions found in a user's
 * question ("this week", "last quarter", "past 6 months") onto those keywords.
 */

/**
 * Canonical relative periods we support, keyed by the DHIS2 analytics keyword.
 * `labels` are the natural-language phrases we try to detect in a question.
 * Order matters: longer / more specific phrases are matched first.
 */
export const RELATIVE_PERIODS = [
  { keyword: 'THIS_WEEK', labels: ['this week'] },
  { keyword: 'LAST_WEEK', labels: ['last week', 'past week', 'previous week'] },
  { keyword: 'LAST_4_WEEKS', labels: ['last 4 weeks', 'past 4 weeks', 'last four weeks', 'past month of weeks'] },
  { keyword: 'LAST_12_WEEKS', labels: ['last 12 weeks', 'past 12 weeks', 'last twelve weeks'] },
  { keyword: 'THIS_MONTH', labels: ['this month'] },
  { keyword: 'LAST_MONTH', labels: ['last month', 'past month', 'previous month'] },
  { keyword: 'LAST_3_MONTHS', labels: ['last 3 months', 'past 3 months', 'last three months', 'past quarter'] },
  { keyword: 'LAST_6_MONTHS', labels: ['last 6 months', 'past 6 months', 'last six months', 'past half year'] },
  { keyword: 'LAST_12_MONTHS', labels: ['last 12 months', 'past 12 months', 'last twelve months', 'past year', 'trailing year'] },
  { keyword: 'THIS_QUARTER', labels: ['this quarter'] },
  { keyword: 'LAST_QUARTER', labels: ['last quarter', 'previous quarter'] },
  { keyword: 'THIS_YEAR', labels: ['this year', 'year to date', 'ytd'] },
  { keyword: 'LAST_YEAR', labels: ['last year', 'past year', 'previous year'] },
  { keyword: 'LAST_5_YEARS', labels: ['last 5 years', 'past 5 years', 'last five years'] },
]

const KEYWORD_SET = new Set(RELATIVE_PERIODS.map((p) => p.keyword))

/**
 * True if a string is already a DHIS2 relative-period keyword.
 * @param {string} value
 * @returns {boolean}
 */
export const isRelativeKeyword = (value) =>
  typeof value === 'string' && KEYWORD_SET.has(value.trim().toUpperCase())

/**
 * True if a string looks like an absolute DHIS2 period id.
 * Supports: 2026 (year), 202607 (month), 2026Q3 (quarter),
 * 2026W29 (week), 20260723 (day).
 * @param {string} value
 * @returns {boolean}
 */
export const isAbsolutePeriod = (value) => {
  if (typeof value !== 'string') return false
  const v = value.trim()
  return (
    /^\d{4}$/.test(v) ||            // year
    /^\d{6}$/.test(v) ||           // month YYYYMM
    /^\d{4}Q[1-4]$/.test(v) ||     // quarter
    /^\d{4}W\d{1,2}$/.test(v) ||   // week
    /^\d{8}$/.test(v)              // day YYYYMMDD
  )
}

/**
 * Detect a relative period from free text.
 * Returns the DHIS2 keyword, or null if nothing recognised.
 *
 * @param {string} text - A user question or phrase.
 * @returns {string|null}
 */
export const detectRelativePeriod = (text) => {
  if (!text || typeof text !== 'string') return null
  const haystack = ` ${text.toLowerCase()} `

  // Longest labels first so "last 12 months" wins over "last month".
  const candidates = RELATIVE_PERIODS.flatMap((p) =>
    p.labels.map((label) => ({ keyword: p.keyword, label }))
  ).sort((a, b) => b.label.length - a.label.length)

  for (const { keyword, label } of candidates) {
    if (haystack.includes(` ${label} `) || haystack.includes(` ${label}?`) || haystack.includes(` ${label}.`)) {
      return keyword
    }
  }
  return null
}

/**
 * Resolve any supported period input into something the analytics API accepts.
 * - relative keyword  -> returned as-is (server resolves it)
 * - absolute period   -> returned as-is
 * - free text         -> best-effort relative detection
 * - unknown / empty   -> fallback (default THIS_MONTH)
 *
 * @param {string} input
 * @param {string} [fallback='THIS_MONTH']
 * @returns {string} A DHIS2 period token.
 */
export const resolvePeriod = (input, fallback = 'THIS_MONTH') => {
  if (!input) return fallback
  const trimmed = String(input).trim()
  if (isRelativeKeyword(trimmed)) return trimmed.toUpperCase()
  if (isAbsolutePeriod(trimmed)) return trimmed
  const detected = detectRelativePeriod(trimmed)
  return detected || fallback
}

/**
 * The 12 month tokens of a calendar year, e.g. 2026 -> ['202601'..'202612'].
 * @param {number|string} year
 * @returns {string[]}
 */
export const monthsOfYear = (year) =>
  Array.from({ length: 12 }, (_, i) => `${year}${String(i + 1).padStart(2, '0')}`)

/**
 * The 4 quarter tokens of a year, e.g. 2026 -> ['2026Q1'..'2026Q4'].
 * @param {number|string} year
 * @returns {string[]}
 */
export const quartersOfYear = (year) => [1, 2, 3, 4].map((q) => `${year}Q${q}`)

/**
 * Expand a single period into the sub-periods needed for a time-series/trend.
 *
 * This is the core fix for the "asks for a trend, gets one aggregate number"
 * problem: DHIS2 analytics returns ONE row for `pe:2026`, but a row per month
 * for `pe:202601;...;202612`. The agent chooses a granularity, and this turns
 * the base period into the right set of sub-periods to break down by.
 *
 * @param {string} period - a period token or relative keyword (e.g. '2026',
 *   '2026Q2', 'THIS_YEAR', 'LAST_12_MONTHS')
 * @param {'total'|'monthly'|'quarterly'|'yearly'} granularity
 * @returns {string[]} one or more period tokens for the `pe` dimension
 */
export const expandForBreakdown = (period, granularity = 'total') => {
  const now = new Date()
  const currentYear = now.getFullYear()
  const p = String(period || '').trim().toUpperCase()

  // No breakdown requested -> use the period as-is (single aggregate).
  if (granularity === 'total' || !granularity) return [period]

  // Relative keywords that ALREADY carry monthly sub-periods pass straight
  // through — DHIS2 resolves them into their constituent months.
  if (granularity === 'monthly') {
    if (['LAST_12_MONTHS', 'LAST_6_MONTHS', 'LAST_3_MONTHS', 'LAST_4_WEEKS', 'LAST_12_WEEKS'].includes(p)) {
      return [p]
    }
    // Concrete year -> its 12 months.
    if (/^\d{4}$/.test(p)) return monthsOfYear(p)
    // Concrete quarter -> its 3 months.
    if (/^\d{4}Q[1-4]$/.test(p)) {
      const yr = p.slice(0, 4)
      const q = parseInt(p.slice(5), 10)
      const start = (q - 1) * 3 + 1
      return [start, start + 1, start + 2].map((m) => `${yr}${String(m).padStart(2, '0')}`)
    }
    // Relative year keywords -> that year's months.
    if (p === 'THIS_YEAR') return monthsOfYear(currentYear)
    if (p === 'LAST_YEAR') return monthsOfYear(currentYear - 1)
    // Relative quarter keywords -> a safe monthly window.
    if (p === 'THIS_QUARTER' || p === 'LAST_QUARTER') return ['LAST_12_MONTHS']
    // Anything else: fall back to a rolling 12-month trend.
    return ['LAST_12_MONTHS']
  }

  if (granularity === 'quarterly') {
    if (/^\d{4}$/.test(p)) return quartersOfYear(p)
    if (p === 'THIS_YEAR') return quartersOfYear(currentYear)
    if (p === 'LAST_YEAR') return quartersOfYear(currentYear - 1)
    return ['LAST_4_QUARTERS']
  }

  if (granularity === 'yearly') {
    return ['LAST_5_YEARS']
  }

  return [period]
}

/**
 * Human-readable label for a period token, for confirmation UI.
 * @param {string} token
 * @returns {string}
 */
export const describePeriod = (token) => {
  if (!token) return 'the selected period'
  const t = String(token).trim()
  if (isRelativeKeyword(t)) {
    return t.toUpperCase().replace(/_/g, ' ').toLowerCase()
  }
  // Absolute month YYYYMM -> "July 2026"
  if (/^\d{6}$/.test(t)) {
    const months = ['January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December']
    return `${months[parseInt(t.slice(4, 6), 10) - 1]} ${t.slice(0, 4)}`
  }
  if (/^\d{4}Q[1-4]$/.test(t)) return `Q${t.slice(5)} ${t.slice(0, 4)}`
  if (/^\d{4}W\d{1,2}$/.test(t)) return `week ${t.slice(5)}, ${t.slice(0, 4)}`
  if (/^\d{4}$/.test(t)) return `year ${t}`
  return t
}
