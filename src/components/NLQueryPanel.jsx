import React, { useEffect, useMemo, useState } from 'react'
import {
  Card,
  Button,
  InputField,
  CircularLoader,
  NoticeBox,
  Tag,
  Divider,
} from '@dhis2/ui'
import ReactMarkdown from 'react-markdown'

import { fetchMetadataCatalog, fetchOrgUnits } from '../utils/metadataIndex'
import { resolveQuery } from '../utils/queryResolver'
import { fetchDataForElements } from '../utils/dhis2Data'
import { sendToAI } from '../utils/aiService'
import { describePeriod } from '../utils/periods'

/**
 * NLQueryPanel — the natural-language front door.
 *
 * Flow (each stage is visible to the user so nothing is a black box):
 *   1. ASK        user types a plain question
 *   2. RESOLVE    question -> {dataElements, period, orgUnit} (queryResolver)
 *   3. CONFIRM    "Reading X for period Y in Z. Correct?"  <-- key trust step
 *   4. FETCH      fetchDataForElements() against DHIS2
 *   5. ANSWER     LLM narrates the returned numbers (sendToAI)
 *
 * The confirmation step converts silent wrongness into a correctable choice.
 */
export const NLQueryPanel = ({ engine, user }) => {
  const [question, setQuestion] = useState('')
  const [stage, setStage] = useState('idle') // idle | loadingMeta | resolving | confirm | fetching | answering | done | error
  const [metaReady, setMetaReady] = useState(false)
  const [catalog, setCatalog] = useState([])
  const [orgUnits, setOrgUnits] = useState([])
  const [resolution, setResolution] = useState(null)
  const [answer, setAnswer] = useState(null)
  const [error, setError] = useState(null)

  // The user's own top org unit as the default scope.
  const defaultOrgUnit = useMemo(() => {
    const ou = user?.organisationUnits?.[0]
    return ou ? { id: ou.id, displayName: ou.displayName || ou.name, name: ou.displayName || ou.name } : null
  }, [user])

  // Load the metadata catalog once, up front. This is what makes NL querying
  // possible; without it there is nothing to match questions against.
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setStage('loadingMeta')
      try {
        const [cat, ous] = await Promise.all([fetchMetadataCatalog(engine), fetchOrgUnits(engine)])
        if (cancelled) return
        setCatalog(cat)
        setOrgUnits(ous)
        setMetaReady(true)
        setStage('idle')
      } catch (err) {
        if (cancelled) return
        setError(`Could not load instance metadata: ${err.message}`)
        setStage('error')
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [engine])

  const handleAsk = async () => {
    if (!question.trim() || !metaReady) return
    setError(null)
    setAnswer(null)
    setResolution(null)
    setStage('resolving')
    try {
      const res = await resolveQuery(question, {
        catalog,
        orgUnits,
        defaultOrgUnit,
        defaultPeriod: 'THIS_MONTH',
      })
      setResolution(res)
      setStage(res.needsClarification ? 'idle' : 'confirm')
    } catch (err) {
      setError(err.message)
      setStage('error')
    }
  }

  const handleConfirm = async () => {
    if (!resolution) return
    setStage('fetching')
    setError(null)
    try {
      const data = await fetchDataForElements(
        engine,
        resolution.dataElements,
        resolution.period,
        resolution.orgUnit || defaultOrgUnit,
        'aggregate'
      )

      setStage('answering')
      const context = {
        user: {
          name: user?.name || 'User',
          username: user?.username || '',
          orgUnits: (user?.organisationUnits || []).map((o) => o.displayName || o.name).join(', '),
        },
        dataElements: resolution.dataElements.map((d) => d.name),
        period: resolution.period,
        orgUnit: resolution.orgUnit || defaultOrgUnit,
      }
      const aiResponse = await sendToAI(question, data, context, [])
      setAnswer({ text: aiResponse.message, data })
      setStage('done')
    } catch (err) {
      // Translate the most common first-run error (analytics tables not yet
      // generated) into an actionable message instead of a raw SQL state.
      const raw = err.message || ''
      if (raw.includes('42P01') || /analytics job was run|does not exist/i.test(raw)) {
        setError(
          'The analytics tables have not been generated on this DHIS2 instance yet. ' +
            'Run the analytics job first — Data Administration app → Analytics Tables → Start export, ' +
            'or: curl -u admin:district -X POST "<server>/api/resourceTables/analytics" — then try again.'
        )
      } else {
        setError(`Failed to answer: ${raw}`)
      }
      setStage('error')
    }
  }

  const handleReset = () => {
    setStage('idle')
    setResolution(null)
    setAnswer(null)
    setError(null)
  }

  const busy = ['loadingMeta', 'resolving', 'fetching', 'answering'].includes(stage)
  const busyLabel = {
    loadingMeta: 'Loading instance metadata…',
    resolving: 'Understanding your question…',
    fetching: 'Fetching data from DHIS2…',
    answering: 'Analyzing…',
  }[stage]

  return (
    <div style={{ maxWidth: 760, margin: '0 auto' }}>
      <Card>
        <div style={{ padding: 16 }}>
          <h2 style={{ marginTop: 0 }}>Ask about your data</h2>
          <p style={{ color: '#4a5768', marginTop: 4 }}>
            Ask a plain-language question, e.g.{' '}
            <em>“how many children were vaccinated last week?”</em> — no need to pick data elements first.
          </p>

          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}>
              <InputField
                label="Your question"
                value={question}
                onChange={({ value }) => setQuestion(value)}
                placeholder="e.g. confirmed malaria cases this quarter in Bo"
                disabled={busy || !metaReady}
              />
            </div>
            <Button primary onClick={handleAsk} disabled={busy || !metaReady || !question.trim()}>
              Ask
            </Button>
          </div>

          {!metaReady && stage === 'loadingMeta' && (
            <p style={{ color: '#6c7787', fontSize: 13 }}>Preparing… loading data items from this instance.</p>
          )}
        </div>
      </Card>

      {busy && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 16 }}>
          <CircularLoader small />
          <span>{busyLabel}</span>
        </div>
      )}

      {error && (
        <div style={{ marginTop: 12 }}>
          <NoticeBox error title="Something went wrong">
            {error}
          </NoticeBox>
        </div>
      )}

      {/* Clarification needed — model/lexical layer couldn't match anything. */}
      {resolution?.needsClarification && stage === 'idle' && (
        <div style={{ marginTop: 12 }}>
          <NoticeBox warning title="I need a bit more detail">
            {resolution.message}
          </NoticeBox>
        </div>
      )}

      {/* Confirmation card — the trust step. */}
      {stage === 'confirm' && resolution && (
        <Card>
          <div style={{ padding: 16, marginTop: 12 }}>
            <h3 style={{ marginTop: 0 }}>Before I fetch — is this right?</h3>

            {resolution.fallback && (
              <div style={{ marginBottom: 12 }}>
                <NoticeBox warning title="Best-guess match">
                  {resolution.message}
                </NoticeBox>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', rowGap: 8, columnGap: 12 }}>
              <strong>Data</strong>
              <span>
                {resolution.dataElements.map((d) => (
                  <Tag key={d.id} neutral>{d.name}</Tag>
                ))}
              </span>
              <strong>Period</strong>
              <span>{describePeriod(resolution.period)}</span>
              <strong>Location</strong>
              <span>{resolution.orgUnit?.displayName || defaultOrgUnit?.displayName || 'default org unit'}</span>
              <strong>Confidence</strong>
              <span>{Math.round((resolution.confidence || 0) * 100)}%</span>
            </div>

            <Divider />
            <div style={{ display: 'flex', gap: 8 }}>
              <Button primary onClick={handleConfirm}>Yes, fetch this</Button>
              <Button secondary onClick={handleReset}>No, ask again</Button>
            </div>
          </div>
        </Card>
      )}

      {/* Answer. */}
      {stage === 'done' && answer && (
        <Card>
          <div style={{ padding: 16, marginTop: 12 }}>
            <div style={{ color: '#6c7787', fontSize: 13, marginBottom: 8 }}>
              {resolution?.interpretation}
              {answer.data && !answer.data.hasData && ' — no records found for this selection.'}
            </div>
            <ReactMarkdown>{answer.text}</ReactMarkdown>
            <Divider />
            <Button secondary small onClick={handleReset}>Ask another question</Button>
          </div>
        </Card>
      )}
    </div>
  )
}

export default NLQueryPanel
