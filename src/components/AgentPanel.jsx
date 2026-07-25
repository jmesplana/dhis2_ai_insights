import React, { useEffect, useMemo, useState } from 'react'
import { Card, Button, InputField, CircularLoader, NoticeBox, Tag, Divider } from '@dhis2/ui'
import ReactMarkdown from 'react-markdown'

import { fetchMetadataCatalog, fetchOrgUnits } from '../utils/metadataIndex'
import { runAgent } from '../agent/orchestrator'

/**
 * AgentPanel — the tool-calling agent (beta).
 *
 * Unlike the "Ask" panel (one-shot resolve -> fetch), this runs the full
 * orchestrator loop: the model plans and calls DHIS2 tools until it can answer.
 * We surface the reasoning trace and, for trend questions, an inline per-period
 * series — so you can see the difference from keyword matching.
 */
export const AgentPanel = ({ engine, user }) => {
  const [question, setQuestion] = useState('')
  const [stage, setStage] = useState('loadingMeta') // loadingMeta | idle | running | done | error
  const [catalog, setCatalog] = useState([])
  const [orgUnits, setOrgUnits] = useState([])
  const [steps, setSteps] = useState([])
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)

  const defaultOrgUnit = useMemo(() => {
    const ou = user?.organisationUnits?.[0]
    return ou ? { id: ou.id, displayName: ou.displayName || ou.name, name: ou.displayName || ou.name } : null
  }, [user])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [cat, ous] = await Promise.all([fetchMetadataCatalog(engine), fetchOrgUnits(engine)])
        if (cancelled) return
        setCatalog(cat)
        setOrgUnits(ous)
        setStage('idle')
      } catch (err) {
        if (cancelled) return
        setError(`Could not load instance metadata: ${err.message}`)
        setStage('error')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [engine])

  const handleRun = async () => {
    if (!question.trim()) return
    setError(null)
    setResult(null)
    setSteps([])
    setStage('running')
    try {
      const res = await runAgent(
        question,
        { engine, catalog, orgUnits, defaultOrgUnit },
        (step) => setSteps((prev) => [...prev, step]) // live trace
      )
      setResult(res)
      setStage('done')
    } catch (err) {
      setError(err.message)
      setStage('error')
    }
  }

  const series = result?.lastAnalytics?.series || []
  const maxVal = series.reduce((m, p) => Math.max(m, p.value), 0) || 1

  return (
    <div style={{ maxWidth: 820, margin: '0 auto' }}>
      <Card>
        <div style={{ padding: 16 }}>
          <h2 style={{ marginTop: 0 }}>
            Agent <Tag positive>beta</Tag>
          </h2>
          <p style={{ color: '#4a5768', marginTop: 4 }}>
            Ask a real question — including trends. Try{' '}
            <em>“what were the confirmed malaria cases this year, and how did the trend move across the months?”</em>
          </p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}>
              <InputField
                label="Your question"
                value={question}
                onChange={({ value }) => setQuestion(value)}
                disabled={stage === 'loadingMeta' || stage === 'running'}
              />
            </div>
            <Button
              primary
              onClick={handleRun}
              disabled={stage === 'loadingMeta' || stage === 'running' || !question.trim()}
            >
              Run
            </Button>
          </div>
          {stage === 'loadingMeta' && (
            <p style={{ color: '#6c7787', fontSize: 13 }}>Loading instance metadata…</p>
          )}
        </div>
      </Card>

      {stage === 'running' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 16 }}>
          <CircularLoader small />
          <span>Agent is working… {steps.length > 0 && `(${steps.length} tool call${steps.length > 1 ? 's' : ''})`}</span>
        </div>
      )}

      {error && (
        <div style={{ marginTop: 12 }}>
          <NoticeBox error title="Something went wrong">{error}</NoticeBox>
        </div>
      )}

      {/* Reasoning trace — makes the planning visible. */}
      {steps.length > 0 && (
        <Card>
          <div style={{ padding: 16, marginTop: 12 }}>
            <h3 style={{ marginTop: 0 }}>Reasoning trace</h3>
            {steps.map((s, i) => (
              <div key={i} style={{ marginBottom: 8, fontSize: 13 }}>
                <Tag neutral>{s.tool}</Tag>{' '}
                <code style={{ color: '#4a5768' }}>{JSON.stringify(s.args)}</code>
                {s.tool === 'run_analytics' && s.result && !s.result.error && (
                  <span style={{ color: '#0a7d33' }}>
                    {' '}→ {s.result.points} period{s.result.points === 1 ? '' : 's'}, total {s.result.total}
                  </span>
                )}
                {s.result?.error && <span style={{ color: '#b00' }}> → {s.result.error}</span>}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Trend visual — inline per-period bars. */}
      {stage === 'done' && series.length > 1 && (
        <Card>
          <div style={{ padding: 16, marginTop: 12 }}>
            <h3 style={{ marginTop: 0 }}>
              {result.lastAnalytics.dataItems?.join(', ')} — {result.lastAnalytics.granularity} trend
            </h3>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 160, marginTop: 8 }}>
              {series.map((p) => (
                <div key={p.period} style={{ flex: 1, textAlign: 'center' }}>
                  <div
                    title={`${p.label}: ${p.value}`}
                    style={{
                      height: `${Math.round((p.value / maxVal) * 130)}px`,
                      background: '#1976d2',
                      borderRadius: '3px 3px 0 0',
                      minHeight: 2,
                    }}
                  />
                  <div style={{ fontSize: 10, color: '#6c7787', marginTop: 4, whiteSpace: 'nowrap' }}>
                    {String(p.period).slice(-2)}
                  </div>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 12, color: '#6c7787', marginTop: 8 }}>
              Total {result.lastAnalytics.total} across {series.length} periods.
            </div>
          </div>
        </Card>
      )}

      {/* Final answer. */}
      {stage === 'done' && result && (
        <Card>
          <div style={{ padding: 16, marginTop: 12 }}>
            {result.truncated && (
              <div style={{ marginBottom: 8 }}>
                <NoticeBox warning title="Step limit reached">Partial result.</NoticeBox>
              </div>
            )}
            <ReactMarkdown>{result.answer}</ReactMarkdown>
            <Divider />
            <Button secondary small onClick={() => { setResult(null); setSteps([]); setStage('idle') }}>
              Ask another
            </Button>
          </div>
        </Card>
      )}
    </div>
  )
}

export default AgentPanel
