import { useEffect, useReducer, useState } from 'react'
import Compass from './Compass'
import type { BrowserInfo, ConfirmEvent, EngineEvent, EngineName, LaunchConfig, StepEvent, Verdict } from './types'

type Status = 'idle' | 'running' | 'finished'

interface RunState {
  status: Status
  runId: string
  goal: string
  url: string
  constraints: string[]
  steps: StepEvent[]
  logs: string[]
  confirm: ConfirmEvent | null
  result: { status: string; verdict: Verdict; evidence: string; durationS?: number; tokens?: number; model?: string } | null
}

const initial: RunState = { status: 'idle', runId: '', goal: '', url: '', constraints: [], steps: [], logs: [], confirm: null, result: null }

type Action = { kind: 'event'; ev: EngineEvent } | { kind: 'reset' } | { kind: 'launching' } | { kind: 'clear-confirm' }

function reducer(s: RunState, a: Action): RunState {
  if (a.kind === 'reset') return initial
  if (a.kind === 'launching') return { ...initial, status: 'running' }
  if (a.kind === 'clear-confirm') return { ...s, confirm: null }
  const ev = a.ev
  switch (ev.type) {
    case 'run_started': return { ...s, status: 'running', runId: ev.runId, goal: ev.goal, url: ev.url }
    case 'constraints': return { ...s, constraints: ev.items }
    case 'step': return { ...s, steps: [...s.steps, ev] }
    case 'confirm_needed': return { ...s, confirm: ev }
    case 'log': return { ...s, logs: [...s.logs.slice(-200), ev.msg] }
    case 'run_finished': return { ...s, status: 'finished', confirm: null, result: ev }
    default: return s
  }
}

const VERDICT_LABEL: Record<string, string> = {
  success: 'Success', failed: 'Failed', unverified: 'Unverified', stopped: 'Stopped', error: 'Error',
}
const EXAMPLES = ['Add the Sony Bravia TV to the cart', 'Find the cheapest iPhone 15 and open its page', 'Search for running shoes under ₹3000']
const ENGINES: { id: EngineName; label: string }[] = [
  { id: 'browsercheck', label: 'Browser check (no API key)' },
  { id: 'webtactix', label: 'WebTactix agent (needs API key)' },
  { id: 'mock', label: 'Demo (scripted, no browser)' },
]

function BrowserGlyph({ id, active }: { id: string; active: boolean }) {
  const c = active ? 'glyph active' : 'glyph'
  const p = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, 'aria-hidden': true } as const
  return (
    <span className="glyph-wrap">
      {id === 'chrome' && <svg className={c} {...p}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3.5" /><path d="M12 8.5H20.2M8.9 13.8L4.8 6.7M15.1 13.8L11 20.9" /></svg>}
      {id === 'msedge' && <svg className={c} {...p}><path d="M20 12A8 8 0 1 1 12 4c3.2 0 5.5 1.8 6.5 4.2H11a3.5 3.5 0 0 0 0 7h6.5" /></svg>}
      {id === 'chromium' && <svg className={c} {...p}><rect x="4" y="5" width="16" height="14" rx="3" /><path d="M4 9.5H20M9 13.5L11 15.5L15 11.5" /></svg>}
      {id === 'firefox' && <svg className={c} {...p}><circle cx="12" cy="12" r="8.5" /><path d="M8.5 8.5C10.5 7 14 7.5 15.5 10C17 12.5 15.5 16 12.5 16.5C9.5 17 7.5 14.5 8 12" /></svg>}
      {id === 'brave' && <svg className={c} {...p}><path d="M12 3l7 2.5-1 9L12 21l-6-6.5-1-9z" /><path d="M9.5 10l2.5 1.5 2.5-1.5" /></svg>}
    </span>
  )
}

export default function App() {
  const [dark, setDark] = useState(true)
  const [run, dispatch] = useReducer(reducer, initial)
  const [browsers, setBrowsers] = useState<BrowserInfo[]>([])
  const [goal, setGoal] = useState('')
  const [url, setUrl] = useState('https://www.amazon.in')
  const [browser, setBrowser] = useState('chrome')
  const [engine, setEngine] = useState<EngineName>('browsercheck')
  const [hasKey, setHasKey] = useState(false)
  const [maxRounds, setMaxRounds] = useState(15)
  const [ask, setAsk] = useState(true)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light' }, [dark])
  useEffect(() => {
    window.wv.detectBrowsers().then((b) => {
      setBrowsers(b)
      const first = b.find((x) => x.ready)
      if (first) setBrowser(first.id)
    })
    window.wv.envStatus().then((s) => { setHasKey(s.hasKey); if (s.hasKey) setEngine('webtactix') })
    return window.wv.onEvent((ev) => dispatch({ kind: 'event', ev }))
  }, [])

  const running = run.status === 'running'
  const last = run.steps[run.steps.length - 1]
  const shownUrl = last?.url || run.url || url || 'about:blank'

  async function launch() {
    if (engine !== 'browsercheck' && !goal.trim()) return setError('Enter a goal first')
    if (!/^https?:\/\/.+\..+/.test(url.trim())) return setError('Enter a full URL, like https://www.amazon.in')
    if (engine === 'webtactix' && !hasKey) return setError('Add OPENROUTER_API_KEY to the .env file in the project folder, then restart the app')
    setError('')
    dispatch({ kind: 'launching' })
    const cfg: LaunchConfig = { goal: goal.trim() || 'Browser check', url: url.trim(), browser, engine, max_rounds: maxRounds, ask_before_purchase: ask, rules: [] }
    const r = await window.wv.start(cfg)
    if (!r.ok) { setError(r.error || 'Could not start'); dispatch({ kind: 'reset' }) }
  }

  function answer(d: 'allow' | 'skip' | 'stop') {
    if (!run.confirm) return
    window.wv.confirm(run.confirm.id, d)
    dispatch({ kind: 'clear-confirm' })
  }

  function copyReview() {
    const lines = [
      `Goal: ${run.goal}`, `Start URL: ${run.url}`, `Result: ${VERDICT_LABEL[run.result?.verdict || ''] || run.status}`,
      run.result?.evidence ? `Evidence: ${run.result.evidence}` : '', '', 'Steps:',
      ...run.steps.map((s) => `${s.index}. ${s.title} - ${s.reasoning || s.pageSummary}`),
    ].filter((x) => x !== '')
    navigator.clipboard.writeText(lines.join('\n'))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const verdict = run.result?.verdict || ''
  const tone = running ? 'run' : run.status === 'finished' ? (verdict === 'success' ? 'ok' : verdict === 'failed' || verdict === 'error' ? 'bad' : 'warn') : 'idle'
  const chipText = running ? 'Running' : run.status === 'finished' ? VERDICT_LABEL[verdict] || 'Done' : 'Ready'

  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <div className="logo-ring"><Compass variant="brand" size={36} /></div>
          <div className="brand-text">
            <h1>WebVoyager</h1>
            <p>Say the goal. Watch the voyage.</p>
          </div>
        </div>
        <div className="top-right">
          <button className="pill-btn" onClick={() => setDark(!dark)} aria-label="Toggle theme">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
              {dark ? <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" /></> : <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />}
            </svg>
            <span>{dark ? 'Day' : 'Night'}</span>
          </button>
          <span className={`status ${tone}`}><i className="dot" /><span>{chipText}</span></span>
        </div>
      </header>

      <main className="bench">
        {/* 1 Set course */}
        <section className="panel" aria-labelledby="t1">
          <header className="panel-head"><span className="num">1</span><h2 id="t1">Set course</h2></header>

          <div className="field">
            <label className="lbl" htmlFor="goal">Goal</label>
            <textarea id="goal" rows={3} value={goal} onChange={(e) => { setGoal(e.target.value); setError('') }} placeholder="Describe what you want done, in plain language" disabled={running} />
            <div className="presets" role="group" aria-label="Example goals">
              {EXAMPLES.map((x) => <button key={x} type="button" className="preset" onClick={() => setGoal(x)} disabled={running}>{x}</button>)}
            </div>
          </div>

          <div className="field">
            <label className="lbl" htmlFor="url">Start URL</label>
            <div className="urlbox">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></svg>
              <input id="url" type="url" value={url} onChange={(e) => { setUrl(e.target.value); setError('') }} disabled={running} />
            </div>
          </div>

          <div className="field">
            <span className="lbl">Browser</span>
            <div className="browser-list" role="radiogroup" aria-label="Target browser">
              {browsers.map((b) => {
                const sel = browser === b.id
                return (
                  <div key={b.id} role="radio" aria-checked={sel} aria-disabled={!b.ready || running} tabIndex={b.ready ? 0 : -1}
                    className={`browser${sel ? ' sel' : ''}${!b.ready ? ' off' : ''}`}
                    onClick={() => b.ready && !running && setBrowser(b.id)}
                    onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && b.ready && !running) { e.preventDefault(); setBrowser(b.id) } }}>
                    <div className="browser-main">
                      <BrowserGlyph id={b.id} active={sel} />
                      <div className="browser-text"><span className="b-name">{b.name}</span><span className="b-note">{b.note}</span></div>
                    </div>
                    <span className={`ready-tag${b.ready ? '' : ' missing'}`}>{b.ready ? 'Ready' : 'Missing'}</span>
                  </div>
                )
              })}
            </div>
          </div>

          <details className="opts">
            <summary>Run options</summary>
            <div className="opt"><span>Engine</span>
              <select value={engine} onChange={(e) => setEngine(e.target.value as EngineName)} disabled={running}>
                {ENGINES.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
              </select>
            </div>
            <p className="hint">{engine === 'browsercheck' ? 'Opens the selected browser, loads the URL, reads the page and scrolls. Confirms browsers work without any key.' : engine === 'webtactix' ? (hasKey ? 'API key found. The agent plans and acts toward your goal.' : 'No API key found yet. Add it to .env and restart.') : 'A scripted demo of the full UI. No browser is opened.'}</p>
            <div className="opt"><span>Max steps</span><input type="number" min={1} max={50} value={maxRounds} onChange={(e) => setMaxRounds(Number(e.target.value) || 15)} disabled={running} style={{ width: 72 }} /></div>
            <div className="opt"><span>Ask before purchase or send</span><input type="checkbox" checked={ask} onChange={(e) => setAsk(e.target.checked)} disabled={running} /></div>
          </details>

          {error && <p className="err" role="alert">{error}</p>}

          <div className="actions">
            <button className="btn-primary" onClick={launch} disabled={running}>{running ? 'Sailing…' : 'Launch automation'}</button>
            <button className="btn-danger" onClick={() => window.wv.stop()} disabled={!running}>Stop</button>
          </div>
        </section>

        {/* 2 Live view */}
        <section className="panel" aria-labelledby="t2">
          <header className="panel-head"><span className="num">2</span><h2 id="t2">Live view</h2></header>
          <div className="viewport">
            <div className="chrome">
              <div className="lights" aria-hidden="true"><i /><i /><i /></div>
              <div className="addr"><span>{shownUrl}</span></div>
            </div>
            <div className="screen">
              {last?.screenshotDataUrl ? (
                <img src={last.screenshotDataUrl} alt={`Step ${last.index}`} onClick={() => setZoom(last.screenshotDataUrl!)} />
              ) : (
                <div className="empty">
                  <Compass variant="hero" size={144} spinning={running} />
                  <div className="empty-text">
                    <h3>{running ? 'Finding a heading…' : 'No voyage yet'}</h3>
                    <p>{running ? 'Waiting for the first step.' : 'Set a goal, hit Launch, and watch the voyage begin.'}</p>
                  </div>
                </div>
              )}
            </div>
          </div>
          {run.status === 'finished' && run.result && (
            <div className={`report ${tone}`} role="status">
              <b>{VERDICT_LABEL[verdict] || run.result.status}</b>
              <p>{run.result.evidence}</p>
              <small>{[run.result.durationS ? `${run.result.durationS}s` : '', run.steps.length ? `${run.steps.length} steps` : '', run.result.tokens ? `${run.result.tokens} tokens` : '', run.result.model || ''].filter(Boolean).join(' · ')}</small>
            </div>
          )}
        </section>

        {/* 3 Voyage log */}
        <section className="panel" aria-labelledby="t3">
          <header className="panel-head split">
            <div className="head-l"><span className="num">3</span><h2 id="t3">Voyage log</h2></div>
            <button className="pill-btn quiet" onClick={copyReview} disabled={run.steps.length === 0}>{copied ? 'Copied' : 'Copy review'}</button>
          </header>
          {run.constraints.length > 0 && <div className="cons">{run.constraints.map((c, i) => <span key={i} className="chip">{c}</span>)}</div>}
          {run.steps.length === 0 && (
            <div className="log-empty">
              <Compass variant="mark" size={56} />
              <p>Every step lands here: what the page looked like, what was decided, and what was done.</p>
            </div>
          )}
          <ol className="timeline">
            {run.steps.map((s, i) => {
              const live = running && i === run.steps.length - 1
              return (
                <li key={s.index} className={live ? 'live' : ''}>
                  <span className="node">{s.index}</span>
                  <article className="step">
                    <div className="step-head"><b>{s.title}</b><small>{s.durationS}s</small></div>
                    {s.pageSummary && <p><span className="k">Saw</span>{s.pageSummary}</p>}
                    {s.reasoning && <p><span className="k">Decided</span>{s.reasoning}</p>}
                    {s.actions.length > 0 && <p><span className="k">Did</span>{s.actions.map((a) => `${a.type} ${a.name}${a.text ? ` "${a.text}"` : ''}`).join('; ')} <em className={`st ${s.actions.every((a) => a.status === 'done') ? 'ok' : 'bad'}`}>{s.actions.every((a) => a.status === 'done') ? 'done' : 'issue'}</em></p>}
                    {s.alternatives.length > 0 && <details><summary>{s.alternatives.length} alternative{s.alternatives.length > 1 ? 's' : ''} considered</summary><ul>{s.alternatives.map((a, j) => <li key={j}>{a.name}: {a.goal}</li>)}</ul></details>}
                    {s.screenshotDataUrl && <img className="thumb" src={s.screenshotDataUrl} alt={`Step ${s.index} screenshot`} onClick={() => setZoom(s.screenshotDataUrl!)} />}
                  </article>
                </li>
              )
            })}
          </ol>
          {run.logs.length > 0 && <details className="logs"><summary>Engine log</summary><pre>{run.logs.join('\n')}</pre></details>}
        </section>
      </main>

      {run.confirm && (
        <div className="overlay"><div className="dialog" role="dialog" aria-modal="true" aria-label="Confirm before continuing">
          <h3>Confirm before continuing</h3>
          <p className="d-sub">The agent paused and needs your decision.</p>
          <p>The agent wants to <b>{run.confirm.action}</b>. This looks consequential, so it needs your approval.</p>
          {run.confirm.screenshotDataUrl && <img className="thumb" src={run.confirm.screenshotDataUrl} alt="Page before the action" />}
          <dl>
            <dt>Page</dt><dd>{run.confirm.page}</dd>
            <dt>Flagged because</dt><dd>{run.confirm.reason}</dd>
            <dt>Your goal</dt><dd>{run.confirm.goal}</dd>
            {run.confirm.reasoning && <><dt>Agent's reasoning</dt><dd>{run.confirm.reasoning}</dd></>}
          </dl>
          <small className="muted">Skips automatically in {run.confirm.timeoutS} s if there's no answer.</small>
          <div className="actions">
            <button className="btn-quiet" onClick={() => answer('skip')}>Skip this action</button>
            <button className="btn-quiet" onClick={() => answer('allow')}>Allow once</button>
            <button className="btn-danger" onClick={() => answer('stop')}>Stop run</button>
          </div>
        </div></div>
      )}
      {zoom && <div className="overlay" onClick={() => setZoom(null)}><img className="zoom" src={zoom} alt="Screenshot" /></div>}
    </div>
  )
}
