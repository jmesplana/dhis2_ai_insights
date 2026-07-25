/**
 * Agent orchestrator — the plan / act / observe loop.
 *
 * This is the heart of the "acts with precision" design and the thing AI
 * Insights fundamentally lacks. Instead of stuffing data into one prompt, we
 * give the model a set of DHIS2 tools and let it decide which to call, in what
 * order, until it can answer. A trend question naturally becomes:
 *
 *   search_metadata -> resolve_org_unit -> run_analytics(timeBreakdown:monthly)
 *                                                     -> narrate the series
 *
 * Uses Ollama's native tool-calling (/api/chat with a `tools` array).
 */

import { getSettings } from '../utils/storage'
import { ollamaPostRequest } from '../utils/ollamaProxy'
import { toolSchemas, createToolImpls } from './tools'

const MAX_STEPS = 6 // hard cap on tool round-trips per question

const SYSTEM_PROMPT = `You are a DHIS2 data analyst agent. You answer health-data questions by calling tools — you never invent data.

How DHIS2 works (rules you must follow):
- Data lives under "data elements" and "indicators", identified by ids you must obtain from search_metadata. Never guess an id.
- Locations are "organisation units" in a hierarchy (country > region > district > facility). Get ids from resolve_org_unit.
- "Analytics" reflects the last analytics run, not live entry. If a tool says analytics tables are missing, tell the user to run the analytics job.
- Periods can be relative (THIS_YEAR, LAST_12_MONTHS, LAST_MONTH, THIS_QUARTER) or absolute (2026, 2026Q2, 202607).

Intent — this is important:
- If the user asks about a TREND, change over time, "across months", "by month", pattern, rise/fall, or trajectory: call run_analytics with timeBreakdown "monthly" (or "quarterly") so you get one value per period, then describe how the values move over time.
- If the user asks for a single total or current value: use timeBreakdown "total".
- Never collapse a trend question into one aggregate number.

Process:
1. Find the data item(s) with search_metadata.
2. If a place is named, resolve it with resolve_org_unit.
3. Call run_analytics with the right timeBreakdown.
4. Give a concise, factual answer grounded ONLY in the returned numbers. For a trend, describe the shape (rising/falling/seasonal, highest/lowest month). Never state numbers the tools did not return.`

/**
 * Normalise Ollama's assorted response shapes into a message object.
 * @param {any} response
 * @returns {Object} { content, tool_calls }
 */
const extractMessage = (response) => {
  if (!response) return { content: '', tool_calls: [] }
  // stream:false returns a parsed object with .message
  const msg = response.message || response.data?.message || null
  if (msg) return { content: msg.content || '', tool_calls: msg.tool_calls || [] }
  // Defensive: some proxies hand back a raw string
  if (typeof response === 'string') {
    try {
      const parsed = JSON.parse(response)
      return { content: parsed.message?.content || '', tool_calls: parsed.message?.tool_calls || [] }
    } catch {
      return { content: response, tool_calls: [] }
    }
  }
  return { content: response.content || '', tool_calls: [] }
}

/**
 * Parse a tool call's arguments — Ollama usually returns an object, but some
 * versions/models return a JSON string.
 * @param {any} args
 * @returns {Object}
 */
const parseArgs = (args) => {
  if (!args) return {}
  if (typeof args === 'object') return args
  try {
    return JSON.parse(args)
  } catch {
    return {}
  }
}

/**
 * Run the agent loop for one question.
 *
 * @param {string} question
 * @param {Object} ctx - { engine, catalog, orgUnits, defaultOrgUnit }
 * @param {Function} [onStep] - optional callback(step) for live UI updates
 * @returns {Promise<Object>} { answer, steps, lastAnalytics }
 *   steps: [{ tool, args, result }] — the reasoning trace for the UI
 *   lastAnalytics: the most recent run_analytics result (for charting)
 */
export const runAgent = async (question, ctx, onStep = null) => {
  const settings = getSettings() || {}
  const serverUrl = settings.ollamaServerUrl || 'http://localhost:11434'
  const model = settings.ollamaModel || 'llama3.1'

  const impls = createToolImpls(ctx)
  const steps = []
  let lastAnalytics = null

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: question },
  ]

  for (let step = 0; step < MAX_STEPS; step++) {
    const response = await ollamaPostRequest(serverUrl, 'api/chat', {
      model,
      stream: false,
      tools: toolSchemas,
      // Thinking-capable models (e.g. Qwen 3.x) emit a reasoning block by
      // default, which adds latency and can interfere with tool-call parsing.
      // Disable it so tool calls are fast and clean. Ignored by models that
      // don't support thinking, so it's safe across llama3.1 / qwen2.5 / etc.
      think: false,
      options: { temperature: 0.1 },
      messages,
    })

    const { content, tool_calls } = extractMessage(response)

    // No tool calls => the model is done and `content` is the final answer.
    if (!tool_calls || tool_calls.length === 0) {
      return { answer: content || '(no answer produced)', steps, lastAnalytics }
    }

    // Record the assistant's tool-call turn so the model keeps context.
    messages.push({ role: 'assistant', content: content || '', tool_calls })

    // Execute each requested tool and feed results back as tool messages.
    for (const call of tool_calls) {
      const name = call.function?.name
      const args = parseArgs(call.function?.arguments)
      let result

      if (impls[name]) {
        try {
          result = await impls[name](args)
        } catch (err) {
          result = { error: err?.message || String(err) }
        }
      } else {
        result = { error: `Unknown tool: ${name}` }
      }

      if (name === 'run_analytics' && result && !result.error) lastAnalytics = result

      const stepRecord = { tool: name, args, result }
      steps.push(stepRecord)
      if (onStep) onStep(stepRecord)

      messages.push({ role: 'tool', name, content: JSON.stringify(result) })
    }
  }

  // Ran out of steps without a final answer — summarise what we have.
  return {
    answer:
      'I gathered data but reached my step limit before finishing. Here is what I found: ' +
      (lastAnalytics ? JSON.stringify(lastAnalytics.series || lastAnalytics.total) : 'no data.'),
    steps,
    lastAnalytics,
    truncated: true,
  }
}
