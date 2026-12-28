import { readEventStream, readOllamaStream } from './stream.js'
import { listModels } from './models.js'
import { getProvider } from './providers.js'
import { createSystemPrompt } from './promptBuilder.js'

function buildRequest(format, model, maxTokens, system, messages) {
  if (format === 'messages') {
    return { model, system, messages, max_tokens: maxTokens }
  }
  const chat = [{ role: 'system', content: system }, ...messages]
  if (format === 'ollama') {
    return { model, messages: chat, stream: false, options: { num_predict: maxTokens } }
  }
  return { model, messages: chat, max_completion_tokens: maxTokens }
}

// App Runtime waits for complete responses, so streaming calls the same Route with the user's DHIS2 session.
// Returns null when the provider refuses to stream this model and a complete response is needed.
async function streamRoute({ baseUrl, route, format, data, signal, onText }) {
  const result = await fetch(baseUrl + '/api/routes/' + route + '/run', {
    method: 'POST', credentials: 'include', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ ...data, stream: true })
  })
  if (!result.ok) {
    const { error } = result.status === 400 ? await result.json().catch(() => ({})) : {}
    if (error?.param === 'stream') return null
    throw new RouteError()
  }
  if (format === 'ollama') return (await readOllamaStream(result.body, onText)).message.content
  return readEventStream(result.body, onText)
}
class RouteError extends Error {}

async function request(engine, settings, system, messages, { signal, onText, baseUrl } = {}) {
  const { format, route, label } = getProvider(settings.id)
  const { model, maxTokens } = settings
  if (!model?.trim() || !Number.isInteger(maxTokens) || maxTokens < 1) {
    throw new Error('Enter a model and a positive whole number of tokens.')
  }
  const data = buildRequest(format, model.trim(), maxTokens, system, messages)
  let response
  if (route) {
    if (!settings.consent) throw new Error('Confirm data sharing before sending.')
    const failed = label + ' request failed. Check Route ' + route + ', access and model with your administrator.'
    if (onText) {
      try {
        const message = await streamRoute({ baseUrl, route, format, data, signal, onText })
        if (message?.trim()) return { message }
        if (message !== null) throw new Error(label + ' returned no text.')
      } catch (error) {
        if (signal?.aborted) throw signal.reason
        if (error instanceof RouteError || error instanceof TypeError) throw new Error(failed)
        if (error instanceof SyntaxError) throw new Error(label + ' returned an unreadable response.')
        throw error
      }
    }
    try {
      response = await engine.mutate({ resource: 'routes/' + route + '/run', type: 'create', data }, { signal })
    } catch {
      if (signal?.aborted) throw signal.reason
      throw new Error(failed)
    }
  } else {
    try {
      const models = await listModels(engine, 'ollama', signal)
      if (!models.includes(data.model) && !models.includes(data.model + ':latest')) {
        throw new Error('The selected model is unavailable on this computer. Check your installed Ollama models.')
      }
      data.stream = Boolean(onText)
      const timeout = AbortSignal.timeout(180000)
      const result = await fetch('http://localhost:11434/api/chat', {
        method: 'POST', credentials: 'omit', redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data), signal: signal ? AbortSignal.any([signal, timeout]) : timeout
      })
      if (!result.ok) throw new Error('Ollama rejected the request (HTTP ' + result.status + '). Check the selected model.')
      response = data.stream ? await readOllamaStream(result.body, onText) : await result.json()
    } catch (error) {
      if (signal?.aborted) throw signal.reason
      if (error.name === 'TimeoutError') throw new Error('Ollama timed out. Try a shorter question or a smaller model.')
      if (error instanceof TypeError) {
        throw new Error('Cannot reach localhost:11434. Check Ollama, its allowed origins and your browser’s local network permission.')
      }
      if (error instanceof SyntaxError) throw new Error('Ollama returned an unreadable response.')
      throw error
    }
  }
  const message = format === 'messages'
    ? response?.content?.filter(block => block.type === 'text').map(block => block.text).join('\n')
    : format === 'ollama' ? response?.message?.content : response?.choices?.[0]?.message?.content
  if (typeof message !== 'string' || !message.trim()) throw new Error(label + ' returned no text.')
  return { message }
}

export function testConnection(engine, settings) {
  return request(engine, { ...settings, maxTokens: 128 }, 'Connection test.', [
    { role: 'user', content: 'Reply with OK.' }
  ])
}

export function sendToAI(engine, settings, query, data, context, conversation = [], options) {
  const messages = conversation
    .filter(({ role, content }) => ['user', 'assistant'].includes(role) && typeof content === 'string')
    .slice(-3)
    .map(({ role, content }) => ({ role, content }))
  messages.push({ role: 'user', content: query })
  return request(engine, settings, createSystemPrompt(data, context), messages, options)
}
