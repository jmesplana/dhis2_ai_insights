import { createRequire } from 'node:module'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadConfiguration, saveConfiguration } from '../src/services/ai/configuration.js'
import { listModels } from '../src/services/ai/models.js'

const me = { id: 'user', authorities: [] }
const admin = { ...me, authorities: ['ALL'] }
const settings = { id: 'hosted', model: 'custom:latest', maxTokens: 2048 }
function store(update, config = settings) {
  return {
    writes: [],
    object: { publicAccess: 'r-------', access: { update } },
    async query(q) {
      if (q.meta) {
        if (!config) throw { details: { httpStatusCode: 404 } }
        return { meta: { id: 'key' } }
      }
      if (q.rights) return { rights: { object: this.object } }
      return { config }
    },
    async mutate(m) {
      this.writes.push(m)
      if (m.resource === 'sharing') this.object = m.data.object
      else config = m.data
      if (m.resource === 'sharing') this.object.access = { update: true }
    }
  }
}

test('first save with ALL restricts sharing before writing approved fields', async () => {
  const engine = store(false, null)
  await assert.rejects(saveConfiguration(engine, me, settings))
  assert.equal(engine.writes.length, 0)
  const saved = await saveConfiguration(engine, admin, { ...settings, consent: true, extra: 'omit' })
  assert.equal(saved.settings.model, settings.model)
  assert.deepEqual(engine.writes.map(m => m.type), ['create', 'create', 'update'])
  assert.deepEqual(engine.writes[0].data, {})
  assert.equal(engine.writes[1].data.object.publicAccess, 'r-------')
  assert.deepEqual(engine.writes[2].data, settings)
})
test('readers load settings, delegated writers can save, revoked permissions stop writes', async () => {
  const engine = store(true)
  assert.equal((await saveConfiguration(engine, me, settings)).canEdit, true)
  engine.object.access.update = false
  const loaded = await loadConfiguration(engine, me)
  assert.equal(loaded.canEdit, false)
  assert.equal(loaded.settings.label, 'Ollama (hosted)')
  await assert.rejects(saveConfiguration(engine, me, settings))
  assert.equal(engine.writes.length, 1)
})
test('public write access and ambiguous permission failures fail closed', async () => {
  const engine = store(true)
  engine.object.publicAccess = 'rw------'
  await assert.rejects(loadConfiguration(engine, me))
  await assert.rejects(saveConfiguration(engine, admin, settings))
  engine.query = async () => { throw new Error('Forbidden') }
  await assert.rejects(saveConfiguration(engine, admin, settings))
  assert.equal(engine.writes.length, 0)
})
const azure = { value: ['Claude', 'OpenAI'].map(format => ({
  name: format + '-deployment', properties: { model: { format } }
})) }
for (const [id, code, list, expected] of [
  ['azure', 'AI_AZURE_DEPLOYMENTS', azure, 'OpenAI-deployment'],
  ['azureClaude', 'AI_AZURE_CLAUDE_DEPLOYMENTS', azure, 'Claude-deployment'],
  ['openai', 'AI_OPENAI_MODELS', { data: [{ id: 'gpt' }] }, 'gpt'],
  ['anthropic', 'AI_ANTHROPIC_MODELS', { data: [{ id: 'claude' }] }, 'claude'],
  ['hosted', 'AI_OLLAMA_MODELS', { models: [{ name: 'custom:latest' }] }, 'custom:latest']
]) {
  test(id + ' lists models through its discovery Route', async () => {
    const engine = { query: async q => {
      assert.deepEqual(q, { list: { resource: 'routes/' + code + '/run' } })
      return { list }
    } }
    assert.deepEqual(await listModels(engine, id), [expected])
  })
}

test('the registered configuration authority enables setup without ALL or role-name checks', async () => {
  const manifest = createRequire(import.meta.url)('../d2.config.js')
  assert.deepEqual(manifest.customAuthorities, ['AI_INSIGHTS_CONFIGURE'])
  const engine = store(false, null)
  const demo = { id: 'admin', userRoles: [{ name: 'Superuser' }], authorities: ['F_SYSTEM_SETTING', 'M_dhis-web-datastore'] }
  assert.equal((await loadConfiguration(engine, demo)).canEdit, false)
  const assigned = { ...demo, authorities: [...demo.authorities, ...manifest.customAuthorities] }
  assert.equal((await loadConfiguration(engine, assigned)).canEdit, true)
  const saved = await saveConfiguration(engine, assigned, settings)
  assert.equal(saved.settings.model, settings.model)
  assert.equal(saved.canEdit, true)
  engine.object.access.update = false
  assert.equal((await loadConfiguration(engine, assigned)).canEdit, false)
  await assert.rejects(saveConfiguration(engine, assigned, settings), /write access/)
  assert.equal(engine.writes.length, 3)
})

test('a blank demo model awaits setup without reporting a sharing error', async () => {
  const template = { id: 'ollama', model: '', maxTokens: 2000 }
  for (const canEdit of [true, false]) {
    const engine = store(canEdit, template)
    assert.deepEqual(await loadConfiguration(engine, me), { canEdit })
    await assert.rejects(saveConfiguration(engine, me, template), /Choose a model/)
    assert.equal(engine.writes.length, 0)
  }
})

test('the app reserves the namespace used for shared settings', async () => {
  const config = createRequire(import.meta.url)('../d2.config.js')
  const engine = store(true)
  await saveConfiguration(engine, admin, settings)
  assert.equal(config.dataStoreNamespace, 'aiInsights')
  assert.equal(engine.writes[0].resource, 'dataStore/' + config.dataStoreNamespace + '/configuration')
})
