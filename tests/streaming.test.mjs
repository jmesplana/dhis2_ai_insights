import test from 'node:test'
import assert from 'node:assert/strict'
import { readEventStream, readOllamaStream } from '../src/services/ai/stream.js'
import { sendToAI } from '../src/services/ai/client.js'

const settings = { id: 'ollama', model: 'test', maxTokens: 128 }
const line = (content, done = false) => JSON.stringify({ message: { content }, done })
const listen = []
const tags = () => Response.json({ models: [{ name: 'test' }] })
test('NDJSON preserves UTF-8, handles split records, blank lines and unterminated final lines', async () => {
  const bytes = new TextEncoder().encode([line('Café'), '', '{"message":{"thinking":"private"}}', line(' ✓', true)].join('\r\n'))
  const body = new ReadableStream({ start(controller) {
    for (const b of bytes) controller.enqueue(Uint8Array.of(b))
    controller.close()
  } })
  const result = await readOllamaStream(body, text => listen.push(text))
  assert.deepEqual(listen, ['Café', 'Café ✓'])
  assert.equal(result.message.content, 'Café ✓')
})

test('truncation, malformed records and mid-stream errors never finalize an answer', async () => {
  for (const extra of ['', 'bad json', '{"error":"model failed"}']) {
    const body = new Response(line('partial') + '\n' + extra).body
    await assert.rejects(readOllamaStream(body, () => {}))
  }
})

test('local chat streams before completion and propagates cancellation to fetch', async t => {
  const abort = new AbortController()
  let stopped = false
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/tags')) return tags()
    assert.equal(JSON.parse(options.body).stream, true)
    assert.equal(options.credentials, 'omit')
    return new Response(new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode(line('First') + '\n'))
      options.signal.addEventListener('abort', () => {
        stopped = true
        controller.error(options.signal.reason)
      })
    } }))
  })
  const task = sendToAI(null, settings, 'question', null, {}, [], {
    signal: abort.signal, onText(text) { assert.equal(text, 'First'); abort.abort() }
  })
  await assert.rejects(task, { name: 'AbortError' })
  assert.ok(stopped)
})

const sse = parts => parts.map(part => 'data: ' + (typeof part === 'string' ? part : JSON.stringify(part)) + '\n\n').join('')
const delta = content => ({ choices: [{ delta: { content } }] })
const claude = text => ({ type: 'content_block_delta', delta: { type: 'text_delta', text } })
const hosted = [
  ['openai', 'AI_OPENAI', sse([delta('Hel'), delta('lo'), { choices: [{ delta: {}, finish_reason: 'stop' }] }, '[DONE]'])],
  ['anthropic', 'AI_ANTHROPIC', 'event: message_start\n' + sse([{ type: 'message_start' },
    { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'private' } },
    claude('Hel'), claude('lo'), { type: 'message_stop' }])],
  ['hosted', 'AI_OLLAMA', [line('Hel'), line('lo', true)].join('\n')]
]
const noEngine = { mutate: assert.fail }
for (const [id, route, body] of hosted) {
  test(id + ' streams through its DHIS2 Route using only the session', async t => {
    const seen = []
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(url, 'https://dhis2.example/ctx/api/routes/' + route + '/run')
      assert.equal(options.credentials, 'include')
      assert.equal(options.redirect, 'error')
      assert.deepEqual(Object.keys(options.headers), ['Content-Type', 'X-Requested-With'])
      assert.equal(JSON.parse(options.body).stream, true)
      return new Response(body)
    })
    const result = await sendToAI(noEngine, { ...settings, id, consent: true }, 'question', null, {}, [],
      { baseUrl: 'https://dhis2.example/ctx', onText: text => seen.push(text) })
    assert.deepEqual(seen, ['Hel', 'Hello'])
    assert.equal(result.message, 'Hello')
  })
}

test('hosted streams never finalize truncated or failed answers', async () => {
  for (const end of [[], [{ type: 'error', error: { type: 'overloaded_error' } }], ['bad json']]) {
    await assert.rejects(readEventStream(new Response(sse([claude('partial'), ...end])).body, () => {}))
  }
})

test('a denied Route stops, needs consent and never retries', async t => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json({}, { status: 403 }) })
  const options = { baseUrl: '..', onText: assert.fail }
  const openai = { ...settings, id: 'openai' }
  await assert.rejects(sendToAI(noEngine, openai, 'q', null, {}, [], options), /Confirm/)
  assert.equal(calls, 0)
  await assert.rejects(sendToAI(noEngine, { ...openai, consent: true }, 'q', null, {}, [], options), /AI_OPENAI/)
  assert.equal(calls, 1)
})

test('models that refuse streaming fall back to one complete response on the same Route', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { param: 'stream' } }, { status: 400 }))
  const engine = { mutate: async ({ resource, data }) => {
    assert.equal(resource, 'routes/AI_OPENAI/run')
    assert.equal(data.stream, undefined)
    return { choices: [{ message: { content: 'Complete' } }] }
  } }
  const result = await sendToAI(engine, { ...settings, id: 'openai', consent: true }, 'q', null, {}, [],
    { baseUrl: '..', onText: assert.fail })
  assert.equal(result.message, 'Complete')
})
