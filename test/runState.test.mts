import test from 'node:test'
import assert from 'node:assert/strict'
import { initial, reducer, MAX_LOG_LINES } from '../src/runState.ts'

const step = (i: number) => ({ type: 'step', index: i, title: `s${i}`, pageSummary: '', reasoning: '', actions: [], alternatives: [], url: '', durationS: 1 }) as const
const confirmEv = (id: string) => ({ type: 'confirm_needed', id, timeoutS: 60, action: 'click "Place order"', page: 'https://x', reason: 'r', goal: 'g', reasoning: '' }) as const
const ev = (e: object) => ({ kind: 'event', ev: e }) as never

test('a run builds up from its events', () => {
  let s = reducer(initial, { kind: 'launching' })
  assert.equal(s.status, 'running')
  s = reducer(s, ev({ type: 'run_started', runId: 'r1', goal: 'g', url: 'https://x', browser: 'chrome', engine: 'mock' }))
  s = reducer(s, ev({ type: 'constraints', items: ['a', 'b'] }))
  s = reducer(s, ev(step(1)))
  s = reducer(s, ev(step(2)))
  assert.deepEqual([s.runId, s.constraints, s.steps.map((x) => x.index)], ['r1', ['a', 'b'], [1, 2]])
  s = reducer(s, ev({ type: 'run_finished', status: 'success', verdict: 'success', evidence: 'ok' }))
  assert.equal(s.status, 'finished')
  assert.equal(s.result?.verdict, 'success')
})

test('launching starts from a clean slate', () => {
  let s = reducer(initial, ev(step(1)))
  s = reducer(s, { kind: 'launching' })
  assert.deepEqual(s.steps, [])
  assert.equal(s.status, 'running')
})

test('a confirmation the engine resolved (timeout or answer) closes the dialog', () => {
  let s = reducer(initial, ev(confirmEv('c1')))
  assert.equal(s.confirm?.id, 'c1')
  s = reducer(s, ev({ type: 'confirm_resolved', id: 'c1', decision: 'skip', timedOut: true }))
  assert.equal(s.confirm, null)
})

test('a resolved event for a different confirmation does not close the open one', () => {
  let s = reducer(initial, ev(confirmEv('c2')))
  s = reducer(s, ev({ type: 'confirm_resolved', id: 'c1', decision: 'skip', timedOut: true }))
  assert.equal(s.confirm?.id, 'c2')
})

test('finishing the run always closes any open confirmation', () => {
  let s = reducer(initial, ev(confirmEv('c1')))
  s = reducer(s, ev({ type: 'run_finished', status: 'stopped', verdict: 'stopped', evidence: 'x' }))
  assert.equal(s.confirm, null)
})

test('the user answering clears the dialog immediately', () => {
  const s = reducer(reducer(initial, ev(confirmEv('c1'))), { kind: 'clear-confirm' })
  assert.equal(s.confirm, null)
})

test('the engine log keeps only the most recent lines', () => {
  let s = initial
  for (let i = 0; i < MAX_LOG_LINES + 50; i++) s = reducer(s, ev({ type: 'log', level: 'info', msg: `m${i}` }))
  assert.equal(s.logs.length, MAX_LOG_LINES)
  assert.equal(s.logs.at(-1), `m${MAX_LOG_LINES + 49}`)
  assert.equal(s.logs[0], `m50`)
})

test('unknown events are ignored', () => {
  assert.equal(reducer(initial, ev({ type: 'something_new' })), initial)
})
