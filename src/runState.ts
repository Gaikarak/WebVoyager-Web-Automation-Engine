// State of one automation run, built from the engine's events. Pure, covered by test/runState.test.ts.
import type { ConfirmEvent, EngineEvent, StepEvent, Verdict } from './types'

export type Status = 'idle' | 'running' | 'finished'

export interface RunState {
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

export const initial: RunState = { status: 'idle', runId: '', goal: '', url: '', constraints: [], steps: [], logs: [], confirm: null, result: null }

export const MAX_LOG_LINES = 200

export type Action = { kind: 'event'; ev: EngineEvent } | { kind: 'reset' } | { kind: 'launching' } | { kind: 'clear-confirm' }

export function reducer(s: RunState, a: Action): RunState {
  if (a.kind === 'reset') return initial
  if (a.kind === 'launching') return { ...initial, status: 'running' }
  if (a.kind === 'clear-confirm') return { ...s, confirm: null }
  const ev = a.ev
  switch (ev.type) {
    case 'run_started': return { ...s, status: 'running', runId: ev.runId, goal: ev.goal, url: ev.url }
    case 'constraints': return { ...s, constraints: ev.items }
    case 'step': return { ...s, steps: [...s.steps, ev] }
    case 'confirm_needed': return { ...s, confirm: ev }
    // The engine closed the question (answered, timed out or cancelled): never leave a dialog nobody can act on.
    case 'confirm_resolved': return s.confirm && s.confirm.id === ev.id ? { ...s, confirm: null } : s
    case 'log': return { ...s, logs: [...s.logs.slice(-(MAX_LOG_LINES - 1)), ev.msg] }
    case 'run_finished': return { ...s, status: 'finished', confirm: null, result: ev }
    default: return s
  }
}
