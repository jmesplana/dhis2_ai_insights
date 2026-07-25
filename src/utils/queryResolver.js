/**
 * Natural-language query resolver — the piece the original app was missing.
 *
 * Pipeline:
 *   question
 *     -> lexical shortlist of metadata candidates   (metadataIndex.js)
 *     -> LLM disambiguation returning strict JSON    (this file)
 *     -> { dataElements[], period, orgUnit, ... }    (ready for fetchDataForElements)
 *
 * The LLM is constrained to *choose from a provided shortlist* — it returns the
 * array index of its chosen item(s), never a free-text UID — so it cannot
 * invent metadata that doesn't exist on the instance. If the shortlist is empty
 * or the model declines, we return a `needsClarification` result rather than
 * guessing, which the UI surfaces to the user.
 */

import { getSettings } from './storage'
import { ollamaPostRequest } from './ollamaProxy'
import { retrieveCandidates, retrieveOrgUnits } from './metadataIndex'
import { detectRelativePeriod, resolvePeriod, describePeriod } from './periods'

/**
 * Build the disambiguation prompt.
 * @param {string} question
 * @param {Array} candidates - metadata shortlist (indexed)
 * @param {Array} orgUnitCandidates - org unit shortlist (indexed)
 * @param {string|null} detectedPeriod
 * @returns {string}
 */
const buildResolverPrompt = (question, candidates, orgUnitCandidates, detectedPeriod) => {
  const metaList = candidates
    .map((c, i) => `  ${i}: "${c.name}" (${c.type})`)
    .join('\n')

  const ouList = orgUnitCandidates.length
    ? orgUnitCandidates
        .map((o, i) => `  ${i}: "${o.name}"${o.parentName ? ` (in ${o.parentName})` : ''} [level ${o.level}]`)
        .join('\n')
    : '  (none matched — leave orgUnitIndex null to use the user\'s default org unit)'

  return `You translate a health worker's question into a structured DHIS2 analytics query.

You MUST choose data items ONLY from the numbered shortlist below. Refer to items by their NUMBER. Never invent an item that is not listed. If nothing in the list fits the question, return an empty dataItemIndexes array.

QUESTION: "${question}"

DATA ITEM SHORTLIST:
${metaList || '  (empty)'}

ORG UNIT SHORTLIST:
${ouList}

PERIOD: ${detectedPeriod ? `The phrase in the question maps to "${detectedPeriod}".` : 'No explicit period detected in the question.'}

Respond with ONLY a JSON object, no prose, in exactly this shape:
{
  "dataItemIndexes": [<numbers from the DATA ITEM SHORTLIST>],
  "orgUnitIndex": <number from ORG UNIT SHORTLIST, or null>,
  "period": "<a DHIS2 relative period keyword like THIS_WEEK, LAST_MONTH, LAST_12_MONTHS, or null>",
  "confidence": <0.0 to 1.0>,
  "interpretation": "<one short sentence describing what you will fetch>"
}`
}

/**
 * Best-effort extraction of the first JSON object from an LLM response.
 * Local models often wrap JSON in prose or code fences despite instructions.
 * @param {string} text
 * @returns {Object|null}
 */
export const extractJson = (text) => {
  if (!text || typeof text !== 'string') return null
  // Strip code fences.
  const cleaned = text.replace(/```json/gi, '```').replace(/```/g, '')
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start === -1 || end === -1 || end < start) return null
  try {
    return JSON.parse(cleaned.slice(start, end + 1))
  } catch {
    return null
  }
}

/**
 * Call the configured chat model with a single prompt and return raw text.
 * Currently wired for Ollama (local-first, the project's target). OpenAI can be
 * added here behind the same interface.
 * @param {string} prompt
 * @returns {Promise<string>}
 */
const callModel = async (prompt) => {
  const settings = getSettings() || {}
  const provider = settings.aiProvider || 'ollama'

  if (provider === 'ollama') {
    const serverUrl = settings.ollamaServerUrl || 'http://localhost:11434'
    const model = settings.ollamaModel || 'llama3'
    const response = await ollamaPostRequest(serverUrl, 'api/chat', {
      model,
      stream: false,
      // Force valid-JSON output. Small models won't reliably emit JSON from
      // instructions alone; Ollama's `format: 'json'` constrains decoding so
      // the response is always parseable. This is the fix for the
      // "AI response could not be parsed" fallback.
      format: 'json',
      // Low temperature: this is extraction, not creative writing.
      options: { temperature: 0.1, num_predict: 400 },
      messages: [
        { role: 'system', content: 'You are a precise information-extraction engine. You output only valid JSON.' },
        { role: 'user', content: prompt },
      ],
    })
    // ollamaPostRequest may return an object or a stream string.
    if (typeof response === 'string') {
      // Non-stream requested, but be defensive: concatenate any streamed parts.
      const parts = response
        .split('\n')
        .filter(Boolean)
        .map((l) => {
          try { return JSON.parse(l)?.message?.content || '' } catch { return '' }
        })
      const joined = parts.join('')
      return joined || response
    }
    return response?.message?.content || response?.content || response?.response || ''
  }

  // Provider not yet supported in the resolver path.
  throw new Error(`Query resolver does not yet support provider "${provider}". Use Ollama for now.`)
}

/**
 * Resolve a natural-language question into a structured, confirmable query.
 *
 * @param {string} question
 * @param {Object} context
 * @param {Array}  context.catalog        - metadata catalog (fetchMetadataCatalog)
 * @param {Array}  context.orgUnits       - org unit list (fetchOrgUnits)
 * @param {Object} [context.defaultOrgUnit] - fallback org unit {id, displayName}
 * @param {string} [context.defaultPeriod='THIS_MONTH']
 * @returns {Promise<Object>} resolution result
 *
 * Result shape:
 * {
 *   ok: boolean,
 *   needsClarification: boolean,
 *   message: string,                 // why clarification is needed (if any)
 *   dataElements: [{id, name, ...}], // chosen items (for fetchDataForElements)
 *   period: string,                  // DHIS2 period token
 *   orgUnit: {id, displayName, ...}, // chosen or default
 *   confidence: number,
 *   interpretation: string,          // human summary for the confirmation card
 *   candidatesConsidered: Array      // shortlist, for debugging / "not what I meant"
 * }
 */
export const resolveQuery = async (question, context) => {
  const {
    catalog = [],
    orgUnits = [],
    defaultOrgUnit = null,
    defaultPeriod = 'THIS_MONTH',
  } = context || {}

  const candidates = retrieveCandidates(question, catalog, 15)
  const orgUnitCandidates = retrieveOrgUnits(question, orgUnits, 8)
  const detectedPeriod = detectRelativePeriod(question)

  if (candidates.length === 0) {
    return {
      ok: false,
      needsClarification: true,
      message:
        'I could not match your question to any data item on this instance. Try naming the indicator more directly (e.g. "BCG doses", "confirmed malaria cases").',
      dataElements: [],
      period: resolvePeriod(detectedPeriod, defaultPeriod),
      orgUnit: defaultOrgUnit,
      confidence: 0,
      interpretation: '',
      candidatesConsidered: [],
    }
  }

  let parsed = null
  let modelError = null
  try {
    const prompt = buildResolverPrompt(question, candidates, orgUnitCandidates, detectedPeriod)
    const raw = await callModel(prompt)
    parsed = extractJson(raw)
  } catch (err) {
    modelError = err.message
  }

  // Fallback: if the model failed or returned garbage, use the top lexical hit.
  // Better a transparent best-guess (that the user confirms) than an error.
  if (!parsed || !Array.isArray(parsed.dataItemIndexes)) {
    const top = candidates[0]
    return {
      ok: true,
      needsClarification: false,
      fallback: true,
      message: modelError
        ? `AI disambiguation unavailable (${modelError}); used best keyword match.`
        : 'AI response could not be parsed; used best keyword match.',
      dataElements: [top],
      period: resolvePeriod(detectedPeriod, defaultPeriod),
      orgUnit: orgUnitCandidates[0] || defaultOrgUnit,
      confidence: 0.3,
      interpretation: `Reading "${top.name}" for ${describePeriod(
        resolvePeriod(detectedPeriod, defaultPeriod)
      )}.`,
      candidatesConsidered: candidates,
    }
  }

  // Map chosen indexes back to real catalog entries, ignoring out-of-range.
  const chosen = parsed.dataItemIndexes
    .filter((i) => Number.isInteger(i) && i >= 0 && i < candidates.length)
    .map((i) => candidates[i])

  if (chosen.length === 0) {
    return {
      ok: false,
      needsClarification: true,
      message:
        'None of the available data items matched your question closely enough. Could you rephrase or be more specific?',
      dataElements: [],
      period: resolvePeriod(parsed.period || detectedPeriod, defaultPeriod),
      orgUnit: defaultOrgUnit,
      confidence: parsed.confidence ?? 0,
      interpretation: parsed.interpretation || '',
      candidatesConsidered: candidates,
    }
  }

  const chosenOrgUnit =
    Number.isInteger(parsed.orgUnitIndex) &&
    parsed.orgUnitIndex >= 0 &&
    parsed.orgUnitIndex < orgUnitCandidates.length
      ? orgUnitCandidates[parsed.orgUnitIndex]
      : defaultOrgUnit

  const period = resolvePeriod(parsed.period || detectedPeriod, defaultPeriod)

  // Normalise org unit to the shape fetchDataForElements expects.
  const orgUnit = chosenOrgUnit
    ? {
        id: chosenOrgUnit.id,
        displayName: chosenOrgUnit.name || chosenOrgUnit.displayName,
        name: chosenOrgUnit.name || chosenOrgUnit.displayName,
      }
    : null

  const itemNames = chosen.map((c) => c.name).join(', ')
  const interpretation =
    parsed.interpretation ||
    `Reading ${itemNames} for ${describePeriod(period)}${orgUnit ? ` in ${orgUnit.displayName}` : ''}.`

  return {
    ok: true,
    needsClarification: false,
    fallback: false,
    message: '',
    dataElements: chosen.map((c) => ({ id: c.id, name: c.name, dimensionItemType: c.dimensionItemType })),
    period,
    orgUnit,
    confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.6,
    interpretation,
    candidatesConsidered: candidates,
  }
}
