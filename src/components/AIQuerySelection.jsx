import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useConfig } from '@dhis2/app-runtime'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { IconArrowDown16, IconArrowUp16, IconCopy16, IconDownload16, IconTable16, IconVisualizationLine16 } from '@dhis2/ui-icons'
import { fetchDataForElements } from '../utils/dhis2Data'
import { analyze, findings } from '../utils/analysis.js'
import { toObservations } from '../utils/observations.js'
import { getProvider } from '../services/ai/providers.js'
import { sendToAI } from '../services/ai/client.js'
import { generateWordReport } from '../utils/reportGenerator'
import { DataAttachment } from './DataAttachment.jsx'

const plugins = [remarkGfm]
const Answer = React.memo(function Answer({ text }) {
  return <div className="answer-body">
    <ReactMarkdown remarkPlugins={plugins} skipHtml disallowedElements={['img']}>{text}</ReactMarkdown>
  </div>
})

const Sources = React.memo(function Sources({ observations, data, engine, visual, statistics, onAsk }) {
  return <>
    <strong className="source-label">Source data · DHIS2</strong>
    <DataAttachment onAsk={onAsk} observations={observations} initial={visual} engine={engine} data={data} />
    <details className="analysis-facts">
      <summary>Calculated changes and data gaps</summary>
      {statistics.map((series, index) => (
        <div key={index}>
          <strong>{series.measure} · {series.location}</strong>
          <ul>{findings(series).map(line => <li key={line}>{line}</li>)}</ul>
        </div>
      ))}
    </details>
  </>
})

export function AIQuerySelection({
  settings, engine, selectedDataElements, selectedPeriod, selectedOrgUnit, selectedDataType,
  conversation, setConversation, dataSnapshot, setDataSnapshot, consent, onConsent, onConnection, query, setQuery
}) {
  const [pendingQuestion, setPendingQuestion] = useState(null)
  const [draft, setDraft] = useState('')
  const [paused, setPaused] = useState(false)
  const follow = useRef(true)
  const streamed = useRef(false)
  const request = useRef(null)
  const [loading, setLoading] = useState('')
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const external = settings && getProvider(settings.id).route
  const { baseUrl } = useConfig()
  const canSend = settings && (!external || consent)
  const input = useRef(null)
  const askFromMap = React.useCallback(question => {
    setQuery(question)
    requestAnimationFrame(() => input.current?.focus())
  }, [setQuery])
  const thread = useRef(null)
  const active = useRef(true)
  const observations = useMemo(() => toObservations(dataSnapshot), [dataSnapshot])
  const statistics = useMemo(() => analyze(dataSnapshot, observations), [dataSnapshot, observations])
  const unit = selectedOrgUnit.displayName || selectedOrgUnit.name || selectedOrgUnit.id
  const names = selectedDataElements.map(item => item.displayName || item.name || item.id || item)
  const period = selectedPeriod.replaceAll('_', ' ').toLowerCase()
  const suggestions = [
    'What stands out in these numbers?',
    selectedOrgUnit.includeChildOrgUnits ? 'How do the facilities compare?' :
      selectedPeriod === 'LAST_12_MONTHS' ? 'Which months had the biggest changes?' : 'Are there any gaps in the data?',
    'Write a short summary for my team.'
  ]

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      request.current?.abort()
    }
  }, [])
  function jumpToLatest() {
    follow.current = true
    setPaused(false)
    thread.current.scrollTop = thread.current.scrollHeight
  }

  useEffect(() => {
    if (!follow.current) return
    const box = thread.current
    if (loading || error) box.scrollTop = box.scrollHeight
    else if (conversation.length && !conversation.at(-1).incomplete) {
      const start = box.lastElementChild.offsetTop - 16
      // Adding the chart should not move a reader back to the top of a long reply.
      box.scrollTop = Math.max(streamed.current ? box.scrollTop : 0, start)
      setPaused(box.scrollHeight - box.clientHeight - box.scrollTop >= 32)
    }
  }, [conversation, loading, draft, error])

  async function submit(mode) {
    if (request.current) return
    const question = mode ? 'Show ' + mode : query.trim()
    if (!question) return
    if (!mode && !canSend) return
    const controller = new AbortController()
    const { signal } = controller
    request.current = controller
    streamed.current = false
    follow.current = true
    setPaused(false)
    setDraft('')
    setError('')
    setFeedback('')
    const pending = { role: 'user', content: question, local: Boolean(mode), time: Date.now() }
    setPendingQuestion(pending)
    setLoading('Reading DHIS2 data…')
    let requesting = false
    let partial = ''
    let frame
    const onText = text => {
      partial = text
      if (!frame) frame = requestAnimationFrame(() => {
        frame = null
        if (active.current && !signal.aborted) {
          streamed.current = true
          setDraft(partial)
        }
      })
    }
    try {
      const data = dataSnapshot || await fetchDataForElements(
        engine, selectedDataElements, selectedPeriod, selectedOrgUnit, selectedDataType, signal)
      if (!active.current) return
      signal.throwIfAborted()
      if (!data.rows?.length) throw new Error('No values were reported. Try another period or organization unit.')
      if (!dataSnapshot && !toObservations(data).length) throw new Error('DHIS2 did not return the expected analytics columns.')
      setDataSnapshot(data)
      let content = 'Here are the reported values for ' + unit + '.'
      if (!mode) {
        setLoading('Waiting for ' + settings.label + '…')
        const context = {
          dataElements: names, period: selectedPeriod, orgUnit: selectedOrgUnit,
          multiOrgUnitMode: data.multiOrgUnitMode, childOrgUnits: data.childOrgUnits || []
        }
        requesting = true
        const result = await sendToAI(engine, { ...settings, consent }, question, data, context,
          conversation.filter(message => !message.local && !message.incomplete),
          { signal, onText, baseUrl })
        if (!active.current) return
        signal.throwIfAborted()
        onConnection(true)
        content = result.message
      }
      if (!mode) setQuery('')
      setConversation([...conversation, pending, {
        role: 'assistant', content, local: Boolean(mode), time: Date.now(),
        visual: mode || (/\bmap\b/i.test(question) ? 'map' : /\btable\b/i.test(question) ? 'table' : 'chart')
      }])
    } catch (err) {
      if (!active.current) return
      if (partial) {
        setConversation([...conversation, { ...pending, incomplete: true }, {
          role: 'assistant', content: partial, time: Date.now(), incomplete: true,
          stopped: signal.aborted
        }])
      }
      if (!signal.aborted) {
        if (requesting) onConnection(false)
        setError(err.message || 'Unable to load this answer. Please try again.')
      }
    } finally {
      cancelAnimationFrame(frame)
      request.current = null
      if (active.current) {
        setDraft('')
        setLoading('')
      }
    }
  }

  async function answerAction(item, index, copy) {
    try {
      if (copy) await navigator.clipboard.writeText(item.content)
      else await generateWordReport(item, {
        dataElements: selectedDataElements, period: selectedPeriod, orgUnit: selectedOrgUnit
      })
      setFeedback({ index, text: copy ? 'Answer copied' : 'Report prepared' })
    } catch {
      setFeedback({ index, text: copy ? 'Select the answer to copy it manually.' : 'Could not download the report.' })
    }
  }

  return (
    <section className="conversation surface" aria-label="Analysis chat">
      <div className="conversation-head">
        <div><strong>{unit}{selectedOrgUnit.includeChildOrgUnits && ' and child units'} · {period}</strong>
          <div title={names.join(', ')}>{names[0]}{names.length > 1 && ' + ' + (names.length - 1) + ' more'}</div>
        </div>
        {paused && <button className="jump-latest secondary" onClick={jumpToLatest}>
          <IconArrowDown16 /> Latest
        </button>}
        {conversation.length > 0 && <button className="secondary" disabled={Boolean(loading)}
          onClick={() => {
            setPaused(false)
            follow.current = true
            setConversation([])
            setDataSnapshot(null)
            setQuery('')
            setError('')
            setFeedback('')
          }}>Clear chat</button>}
      </div>
      <div className="thread" role="log" aria-label="Messages" ref={thread}
        onScroll={({ currentTarget: box }) => {
          const atEnd = box.scrollHeight - box.clientHeight - box.scrollTop < 32
          follow.current = atEnd
          setPaused(!atEnd)
        }}>
        {!conversation.length && !loading && !error && (settings ? (
          <div className="chat-intro">
            <h3>What would you like to know?</h3>
            <p>Choose a question to edit it, or type your own.</p>
            {suggestions.map(prompt =>
              <button className="secondary" key={prompt} onClick={() => {
                setQuery(prompt)
                input.current.focus()
              }}>{prompt}</button>
            )}
          </div>
        ) : <div className="chat-intro"><h3>Explore your data</h3>
          <p>Choose Show chart, Show table or Show map below.</p></div>)}
        {conversation.map((item, i) => (
          <article key={i} className={'bubble ' + item.role}>
            <small>{item.role === 'user' ? 'You' : item.local ? 'DHIS2' : settings?.label} · {new Date(item.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
            {item.role === 'user' || item.local ? <p>{item.content}</p> :
              <Answer text={item.content} />}
            {item.incomplete && item.role === 'assistant' && <small>
              {item.stopped ? 'Stopped' : 'Interrupted'} · Partial answer excluded from future questions.
            </small>}
            {item.visual && observations.length > 0 && <>
              <Sources observations={observations} data={dataSnapshot} engine={engine}
                visual={item.visual} statistics={statistics} onAsk={settings && !loading ? askFromMap : undefined} />
            </>}
            {item.role === 'assistant' && !item.local && !item.incomplete && <div className="answer-actions">
              <button onClick={() => answerAction(item, i, true)}><IconCopy16 /> Copy answer</button>
              <button onClick={() => answerAction(item, i, false)}><IconDownload16 /> Download report</button>
              <span role="status">{feedback.index === i && feedback.text}</span>
            </div>}
          </article>
        ))}
        {loading && <div>
          <article className="bubble user"><small>You</small><p>{pendingQuestion.content}</p></article>
          <article className="bubble assistant pending" aria-busy="true">
            <small role="status">{draft ? settings.label + ' · Generating…' : loading}</small>
            {draft && <Answer text={draft} />}
          </article>
        </div>}
        {error && <div role="alert">{error}</div>}
      </div>
      <div className="composer">
        <div className="quick-actions">
          {['chart', 'table', 'map'].map(type => <button key={type} disabled={Boolean(loading)}
            onClick={() => submit(type)}>{type === 'chart' ? <IconVisualizationLine16 /> : type === 'table' ? <IconTable16 /> : null} Show {type}</button>)}
          <small>Uses DHIS2 only</small>
        </div>
        {settings && <>
        {external && !consent && <label className="disclosure">
          <input type="checkbox" checked={consent} onChange={event => onConsent(event.target.checked)} />
          I am authorized to share my question, up to three previous messages, data samples, summaries,
          identifiers, periods, organization unit details and my DHIS2 username with {settings.label} for this session.
        </label>}
        <form onSubmit={event => { event.preventDefault(); submit() }}>
          <textarea rows="2" aria-label="Question" placeholder="Ask about your data…" ref={input}
            disabled={Boolean(loading)} value={loading && !pendingQuestion.local ? '' : query} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                submit()
              }
            }} />
          {loading && !pendingQuestion.local ?
            <button key="stop" type="button" className="secondary stop" onClick={event => {
              event.preventDefault()
              request.current?.abort()
            }}>
              <span aria-hidden="true" /> Stop generating
            </button> :
            <button key="send" className="action" disabled={Boolean(loading) || !canSend || !query.trim()}
              type="submit"><IconArrowUp16 /> Send</button>}
        </form>
        <small>Questions and selected data go to {settings.label}. Check answers against the source data.</small>
        </>}
      </div>
    </section>
  )
}
