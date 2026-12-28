import React, { useEffect, useState } from 'react'
import { Button, Card, InputField, NoticeBox } from '@dhis2/ui'
import { providers, getProvider } from '../services/ai/providers.js'
import { discoveryRoute, listModels } from '../services/ai/models.js'
import { testConnection } from '../services/ai/client.js'
import { saveConfiguration } from '../services/ai/configuration.js'

export const SettingsPanel = ({ current, engine, me, onClose, onSave }) => {
  const [id, setId] = useState(current?.id || 'ollama')
  const [model, setModel] = useState(current?.model || '')
  const [tokens, setTokens] = useState(String(current?.maxTokens || 2000))
  const [models, setModels] = useState(null)
  const [refresh, setRefresh] = useState(0)
  const [manual, setManual] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const provider = getProvider(id)
  const route = discoveryRoute(provider)
  const awaitingDiscovery = Boolean(route) && refresh === 0
  const loading = !awaitingDiscovery && models === null
  const noun = id.startsWith('azure') ? 'deployment' : 'model'
  const settings = { id, model: model.trim(), maxTokens: Number(tokens) }
  const disabled = busy || !settings.model || !Number.isSafeInteger(settings.maxTokens) || settings.maxTokens < 1

  useEffect(() => {
    if (awaitingDiscovery) return
    let active = true
    setModels(null)
    listModels(engine, id).then(names => {
      if (active) setModels(names)
    }).catch(() => {
      if (active) setModels(false)
    })
    return () => { active = false }
  }, [engine, id, awaitingDiscovery, refresh])

  async function run(test) {
    setBusy(true)
    setResult(null)
    try {
      if (test) {
        await testConnection(engine, { ...settings, consent: true })
        setResult({ message: 'The model responded successfully.' })
      } else {
        onSave(await saveConfiguration(engine, me, settings))
      }
    } catch (error) {
      setResult({ error: true, message: test ? error.message :
        'Could not confirm the save. Check DataStore sharing for aiInsights/configuration and reload.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="settings-container">
      <Card><div className="settings-body">
        <label>AI provider
          <select disabled={busy} value={id} onChange={event => {
            setId(event.target.value)
            setRefresh(0)
            setModels(null)
            setManual(false)
            setModel('')
            setResult(null)
          }}>
            {providers.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
        {route ? <p>Configure DHIS2 Routes <strong>{route}</strong> for listing {noun}s
          {id === 'hosted' && ' (GET /api/tags)'} and <strong>{provider.route}</strong> for chat
          {id === 'hosted' && ' (POST /api/chat)'}. For secret headers, use the Routes API
          with <code>api-headers</code> authentication. Static headers are stored in plain text.
          Listing {noun}s, testing and chatting forward the requesting user’s DHIS2 username to the service.</p> :
          <p>Installed models come from localhost:11434 on this computer. Each user needs the same
            model installed locally. For one shared server, choose Ollama (hosted).</p>}
        {manual ? <InputField label={noun === 'deployment' ? 'Deployment name' : 'Model name'}
          value={model} disabled={busy} onChange={({ value }) => { setModel(value); setResult(null) }} /> :
          <label>{noun === 'deployment' ? 'Azure deployment' : 'Model'}
            <select value={model} disabled={busy || !models?.length} onChange={event => {
              setModel(event.target.value)
              setResult(null)
            }}>
              <option value="">{awaitingDiscovery ? 'Load list or enter a name' : models === null ? 'Loading…' : 'Choose a ' + noun}</option>
              {model && !models?.includes?.(model) && <option value={model}>{model} (current selection)</option>}
              {models && models.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>}
        {models !== null && !models.length && <p role="status">
          {models === false ? 'Could not load ' + noun + 's. ' : 'No ' + noun + 's found. '}
          {route ? 'Check the discovery Route and its permissions, or enter the name manually.' :
            'Check that Ollama is running, allows this origin and has a model installed. Allow local network access in your browser’s site settings, then refresh the list.'}
        </p>}
        <div className="quick-actions">
          <Button small disabled={busy || loading} onClick={() => setRefresh(refresh + 1)}>
            {awaitingDiscovery ? 'Load list' : 'Refresh list'}
          </Button>
          <Button small disabled={busy} onClick={() => setManual(!manual)}>
            {manual ? 'Choose from list' : 'Enter name manually'}
          </Button>
        </div>
        <div style={{ margin: '16px 0' }}>
          <InputField label="Maximum response tokens" type="number" min={1} value={tokens}
            disabled={busy} onChange={({ value }) => { setTokens(value); setResult(null) }} />
        </div>
        <p>Test connection sends a sample prompt without selected analytics and may incur charges.
          Test the selected {noun} for chat support before saving.</p>
        <p>Saving clears your chat. Other users receive the new settings when they reload.</p>
        {result && <NoticeBox error={Boolean(result.error)}>{result.message}</NoticeBox>}
        <div className="quick-actions">
          <Button primary disabled={disabled} onClick={() => run(false)}>Save for organization</Button>
          <Button disabled={disabled} onClick={() => run(true)}>Test connection</Button>
          <Button disabled={busy} onClick={onClose}>Cancel</Button>
        </div>
      </div></Card>
    </div>
  )
}
