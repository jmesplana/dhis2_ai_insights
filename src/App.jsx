import React, { useState, useEffect } from 'react'
import { useDataEngine, useDataQuery } from '@dhis2/app-runtime'
import { CenteredContent, CircularLoader, NoticeBox } from '@dhis2/ui'
import './App.css'
import './Workspace.css'
import { AIQuerySelection } from './components/AIQuerySelection.jsx'
import { SettingsPanel } from './components/SettingsPanel.jsx'
import { DataDashboard } from './components/DataDashboard.jsx'
import { DatasetSelector } from './components/DatasetSelector.jsx'
import { clearLegacyKey } from './utils/storage'

import { canInitializeConfiguration, loadConfiguration } from './services/ai/configuration.js'

const userQuery = { me: { resource: 'me', params: { fields: 'id,authorities' } } }
const views = {
  data: ['Select data', 'Choose your data', 'Set the scope of your analysis, then select the measures you want to explore.'],
  chat: ['Chat', 'Data chat', ''],
  dashboard: ['Dashboard', 'Data dashboard', 'Explore the selected measures in charts and tables.']
}

const App = () => {
  const engine = useDataEngine()
  const { loading, error, data } = useDataQuery(userQuery)
  const [view, setView] = useState('data')
  const [showSettings, setShowSettings] = useState(false)
  const [selectedDataElements, setElements] = useState([])
  const [selectedPeriod, setPeriod] = useState('THIS_MONTH')
  const [selectedOrgUnit, setOrgUnit] = useState(null)
  const [selectedDataType, setType] = useState('aggregate')
  const [config, setConfig] = useState(null)
  const [consent, setConsent] = useState(false)
  const [connected, setConnected] = useState(null)
  const me = data?.me
  useEffect(() => {
    if (!me) return
    let active = true
    loadConfiguration(engine, me).then(value => {
      if (active) setConfig(value)
    }).catch(() => {
      if (active) setConfig({ unavailable: true, canEdit: canInitializeConfiguration(me) })
    })
    return () => { active = false }
  }, [engine, me])
  const [storageWarning, setStorageWarning] = useState(false)
  const [query, setQuery] = useState('')
  const [conversation, setConversation] = useState([])
  const [dataSnapshot, setDataSnapshot] = useState(null)

  useEffect(() => { setStorageWarning(!clearLegacyKey()) }, [])
  useEffect(() => {
    setConversation([])
    setDataSnapshot(null)
    setQuery('')
  }, [selectedDataElements, selectedPeriod, selectedOrgUnit])

  if (loading) return <CenteredContent><CircularLoader /></CenteredContent>
  if (error) return <NoticeBox error title="Unable to load AI Insights">{error.message}</NoticeBox>

  const selection = { engine, selectedDataElements, selectedPeriod, selectedOrgUnit, selectedDataType }
  const ready = Boolean(selectedDataElements.length && selectedOrgUnit)
  const settings = config?.settings
  const configure = showSettings && config?.canEdit
  const status = !config ? 'Checking AI…' : config.unavailable || connected === false ? 'AI unavailable' :
    !settings ? 'AI not configured' : connected ? 'AI connected' : 'AI configured'
  const navigate = next => {
    setShowSettings(false)
    setView(next)
  }
  const openSettings = () => setShowSettings(true)

  return (
    <div className="workspace">
      <header className="workspace-bar">
        <div className="brand">
          <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
            <rect width="34" height="34" rx="5" fill="#011e41" />
            <g strokeWidth="4" strokeLinecap="round">
              <path d="M10 24v-6m7 6V13" stroke="white" />
              <path d="M24 24V8" stroke="#ee2435" />
            </g>
          </svg>
          AI Insights <small>2.4</small>
        </div>
        <nav aria-label="Analysis">
          {Object.entries(views).map(([id, [label]]) => (
            <button key={id} disabled={id !== 'data' && !ready}
              aria-current={!showSettings && view === id ? 'page' : undefined}
              onClick={() => navigate(id)}>{label}</button>
          ))}
        </nav>
        {config?.canEdit ? <button className="model-control" onClick={openSettings}
          aria-current={configure ? 'page' : undefined}>
          <span aria-hidden="true">⚙</span>AI Configuration
        </button> : <span role="status" className={'ai-status' + (settings && connected !== false ? ' ready' : '')}>{status}</span>}
      </header>
      <main>
        {storageWarning && <NoticeBox warning title="Storage unavailable">
          Clear site data to remove any saved v1 credential and rotate your previous key.
        </NoticeBox>}
        {config && !settings && <NoticeBox warning title={status}>
          {config.canEdit ? config.unavailable ?
            'Check DataStore sharing for aiInsights/configuration. Public write access must be disabled.' :
            'Choose a provider and model in AI Configuration to enable written answers.' :
            'Please contact your DHIS2 administrator to enable AI-powered analysis.'}
          {' '}Charts and tables are still available.
        </NoticeBox>}
        <div className="page-title">
          <div>
            <h1>{configure ? 'AI Configuration' : views[view][1]}</h1>
            <p>{configure ? 'Choose the provider and model everyone will use for AI chat.' : views[view][2]}</p>
          </div>
          {!configure && view !== 'data' && <button className="secondary" onClick={() => navigate('data')}>Edit selection</button>}
        </div>
        <div hidden={configure || view !== 'data'}>
          <DatasetSelector engine={engine}
            onDataElementsSelected={(ids, type, metadata) => {
              setElements(metadata?.length ? metadata : ids)
              if (type) setType(type)
            }}
            onPeriodSelected={setPeriod} onOrgUnitSelected={setOrgUnit}
            onDashboard={() => navigate('dashboard')} onAnalyze={() => navigate('chat')} />
        </div>
        {configure ? (
          <SettingsPanel current={settings} me={me} engine={engine}
            onClose={() => navigate(view)}
            onSave={next => {
              if (settings) {
                setConversation([])
                setQuery('')
                setDataSnapshot(null)
              }
              setConfig(next)
              setConsent(false)
              setConnected(null)
              setShowSettings(false)
            }} />
        ) : view === 'chat' && ready ? (
          <AIQuerySelection {...selection} settings={settings} consent={consent}
            onConsent={setConsent} onConnection={setConnected} query={query} setQuery={setQuery}
            conversation={conversation} setConversation={setConversation}
            dataSnapshot={dataSnapshot} setDataSnapshot={setDataSnapshot} />
        ) : view === 'dashboard' && ready ? <DataDashboard {...selection} onAsk={settings ? question => {
          setQuery(question)
          navigate('chat')
        } : undefined} /> : null}
      </main>
    </div>
  )
}

export default App
