import { getProvider } from './providers.js'

const resource = 'dataStore/aiInsights/configuration'
const sharing = id => ({ resource: 'sharing', params: { type: 'dataStore', id } })

function values({ id, model, maxTokens }) {
  getProvider(id)
  if (typeof model !== 'string' || !model.trim() || !Number.isSafeInteger(maxTokens) || maxTokens < 1) {
    throw new Error('Choose a model and a positive whole number of tokens.')
  }
  return { id, model: model.trim(), maxTokens }
}

export function canInitializeConfiguration(me) {
  return Array.isArray(me?.authorities) &&
    (me.authorities.includes('ALL') || me.authorities.includes('AI_INSIGHTS_CONFIGURE'))
}

async function permissions(engine, me) {
  let meta
  try {
    meta = (await engine.query({ meta: { resource: resource + '/metaData' } })).meta
  } catch (error) {
    if (error.details?.httpStatusCode === 404 || error.message?.endsWith('(404)')) {
      return { missing: true, canEdit: canInitializeConfiguration(me) }
    }
    throw error
  }
  if (!meta.id) throw new Error('Missing DataStore metadata.')
  const object = (await engine.query({ rights: sharing(meta.id) })).rights.object
  if (!['r-------', '--------'].includes(object.publicAccess) || object.externalAccess) {
    throw new Error('Restrict public access to read-only or private before using this configuration.')
  }
  // Once created, DataStore sharing controls writes independently of app authorities.
  const update = object.access?.update ?? meta.access?.update
  return { canEdit: me.authorities?.includes('ALL') === true || update === true }
}

export async function loadConfiguration(engine, me) {
  const access = await permissions(engine, me)
  if (access.missing) return access
  const { config } = await engine.query({ config: { resource } })
  if (config && (!Object.keys(config).length || config.model === '')) return access
  try {
    const settings = values(config)
    return { ...access, settings: { ...settings, label: getProvider(settings.id).label } }
  } catch {
    return { ...access, unavailable: true }
  }
}

export async function saveConfiguration(engine, me, settings) {
  const data = values(settings)
  let access = await permissions(engine, me)
  if (access.missing && access.canEdit) {
    // DHIS2 can create publicly writable keys. Publish no settings until sharing is verified.
    await engine.mutate({ resource, type: 'create', data: {} })
    const { meta } = await engine.query({ meta: { resource: resource + '/metaData' } })
    if (!meta.id) throw new Error('Missing DataStore metadata.')
    await engine.mutate({ ...sharing(meta.id), type: 'create', data: { object: {
      publicAccess: 'r-------', externalAccess: false, user: { id: me.id },
      userAccesses: [], userGroupAccesses: []
    } } })
    access = await permissions(engine, me)
  }
  if (!access.canEdit || access.missing) throw new Error('Configuration write access required.')
  await engine.mutate({ resource, type: 'update', data })
  return loadConfiguration(engine, me)
}
