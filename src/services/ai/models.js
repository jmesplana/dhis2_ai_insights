import { getProvider } from './providers.js'

export function discoveryRoute(provider) {
  return provider.route && provider.route + (provider.id.startsWith('azure') ? '_DEPLOYMENTS' : '_MODELS')
}

export async function listModels(engine, id, signal) {
  const provider = getProvider(id)
  const route = discoveryRoute(provider)
  let result
  if (route) {
    result = (await engine.query({ list: { resource: 'routes/' + route + '/run' } })).list
  } else {
    const timeout = AbortSignal.timeout(10000)
    const response = await fetch('http://localhost:11434/api/tags', {
      credentials: 'omit', redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    })
    if (!response.ok) throw new Error('Local model discovery failed.')
    result = await response.json()
  }
  let names
  if (provider.format === 'ollama') {
    names = result.models.filter(item => route ||
      (!item.remote_model && !item.remote_host && !/cloud/i.test(item.name))).map(item => item.name)
  } else if (id.startsWith('azure')) {
    names = result.value.filter(({ properties }) => {
      if (properties?.provisioningState && properties.provisioningState !== 'Succeeded') return false
      const model = properties?.model
      if (!model?.format && !model?.name) return true
      return /anthropic|claude/i.test(model.format + ' ' + model.name) === (id === 'azureClaude')
    }).map(item => item.name)
  } else {
    names = result.data.filter(item => item.lifecycle !== 'retired').map(item => item.id)
  }
  return [...new Set(names.filter(name => typeof name === 'string' && name.trim()))].sort()
}
