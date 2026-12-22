export type EngineName = 'browsercheck' | 'webtactix' | 'mock'

export type Verdict = 'success' | 'failed' | 'unverified' | 'stopped' | 'error' | ''

export interface BrowserInfo { id: string; name: string; note: string; ready: boolean }

export interface StepAction { type: string; name: string; text: string; status: string }
export interface Alternative { name: string; goal: string }

export interface StepEvent {
  type: 'step'
  index: number
  title: string
  pageSummary: string
  reasoning: string
  actions: StepAction[]
  alternatives: Alternative[]
  url: string
  durationS: number
  screenshotDataUrl?: string | null
}

export interface ConfirmEvent {
  type: 'confirm_needed'
  id: string
  timeoutS: number
  action: string
  page: string
  reason: string
  goal: string
  reasoning: string
  screenshotDataUrl?: string | null
}

export type EngineEvent =
  | { type: 'run_started'; runId: string; goal: string; url: string; browser: string; engine: string }
  | { type: 'constraints'; items: string[] }
  | StepEvent
  | ConfirmEvent
  | { type: 'confirm_resolved'; id: string; decision: 'allow' | 'skip' | 'stop'; timedOut: boolean }
  | { type: 'log'; level: string; msg: string }
  | { type: 'run_finished'; status: string; verdict: Verdict; evidence: string; durationS?: number; tokens?: number; model?: string }

export interface LaunchConfig {
  goal: string
  url: string
  browser: string
  engine: EngineName
  max_rounds: number
  ask_before_purchase: boolean
  rules: string[]
}

declare global {
  interface Window {
    wv: {
      detectBrowsers(): Promise<BrowserInfo[]>
      envStatus(): Promise<{ hasKey: boolean }>
      start(cfg: LaunchConfig): Promise<{ ok: boolean; error?: string }>
      stop(): Promise<void>
      confirm(id: string, decision: 'allow' | 'skip' | 'stop'): Promise<void>
      onEvent(cb: (e: EngineEvent) => void): () => void
    }
  }
}
