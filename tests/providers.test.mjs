import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sendToAI, testConnection } from '../src/services/ai/client.js'
import { providers } from '../src/services/ai/providers.js'
import { clearLegacyKey } from '../src/utils/storage.js'

const settings = { id: 'openai', model: 'example', consent: true, maxTokens: 400 }
const context = { user: { name: 'PrivateName', username: 'PrivateID' }, orgUnit: { name: 'Clinic' } }

for (const [id, route, format] of [
  ['openai', 'AI_OPENAI', 'chat'],
  ['azure', 'AI_AZURE', 'chat'],
  ['azureClaude', 'AI_AZURE_CLAUDE', 'messages'],
  ['anthropic', 'AI_ANTHROPIC', 'messages'],
  ['hosted', 'AI_OLLAMA', 'ollama']
]) {
  test(id + ' uses only its assigned Route and limits context', async () => {
    let call
    const engine = { mutate: async request => {
      call = request
      if (format === 'messages') return { content: [{ type: 'text', text: 'ok' }] }
      if (format === 'chat') return { choices: [{ message: { content: 'ok' } }] }
      return { message: { content: 'ok' } }
    } }
    const history = ['omit this', 'a', 'b', 'c'].map(content => ({ role: 'user', content, timestamp: 'private' }))
    const result = await sendToAI(engine, { ...settings, id }, 'question', null, context, history)
    assert.equal(call.resource, 'routes/' + route + '/run')
    assert.equal(call.type, 'create')
    assert.equal(call.data.model, settings.model)
    assert.equal(call.data.messages.at(-1).content, 'question')
    assert.equal(call.data.messages.length, format === 'messages' ? 4 : 5)
    assert.match(call.data.system || call.data.messages[0].content, /Clinic/)
    assert.doesNotMatch(JSON.stringify(call), /PrivateName|PrivateID|omit this|timestamp/)
    assert.equal(result.message, 'ok')
  })
}

test('missing consent and unknown providers cannot make requests', async () => {
  let count = 0
  const engine = { mutate: () => count++ }
  await assert.rejects(testConnection(engine, { ...settings, consent: false }), /Confirm/)
  await assert.rejects(testConnection(engine, { ...settings, id: 'unknown' }), /supported/)
  assert.equal(count, 0)
})

test('Route failure stops without fallback', async () => {
  let count = 0
  const engine = { mutate: () => { count++; throw new Error('denied') } }
  await assert.rejects(testConnection(engine, settings), /AI_OPENAI/)
  assert.equal(count, 1)
})

test('local default sends only to loopback and rejects remote models', async t => {
  assert.deepEqual(providers.slice(0, 2).map(p => p.id), ['ollama', 'openai'])
  const urls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    urls.push(url)
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    return Response.json(url.endsWith('/tags')
      ? { models: [{ name: 'example:latest' }, { name: 'other', remote_model: 'remote' }] }
      : { message: { content: 'ok' } })
  })
  const local = { ...settings, id: 'ollama', consent: false }
  assert.equal((await testConnection(null, local)).message, 'ok')
  await assert.rejects(testConnection(null, { ...local, model: 'other' }))
  assert.deepEqual(urls, ['tags', 'chat', 'tags'].map(path => 'http://localhost:11434/api/' + path))
})

test('upgrade deletes the old key without reading it', () => {
  const removed = []
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { removeItem: key => removed.push(key) } })
  try {
    assert.ok(clearLegacyKey())
    assert.deepEqual(removed, ['dhis2-ai-insights-api-key'])
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  }
})
