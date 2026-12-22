// Browser-only stand-in for the Electron preload bridge, so the UI can be developed and previewed
// in a plain browser (npm run dev:web). Replays a scripted run, including the confirm dialog.
import type { EngineEvent, LaunchConfig } from './types'

let listener: ((e: EngineEvent) => void) | null = null
let timers: number[] = []
let pending: string | null = null

const shot = (c: string) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="${c}"/><rect width="480" height="28" fill="#e6e6e6"/></svg>`
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg)
}
const emit = (e: EngineEvent) => listener?.(e)
const later = (ms: number, fn: () => void) => { timers.push(window.setTimeout(fn, ms)) }

window.wv = {
  envStatus: async () => ({ hasKey: false }),
  detectBrowsers: async () => [
    { id: 'chrome', name: 'Google Chrome', note: 'Installed on this device', ready: true },
    { id: 'msedge', name: 'Microsoft Edge', note: 'Installed on this device', ready: true },
    { id: 'chromium', name: 'Playwright Chromium', note: 'Bundled, clean profile', ready: true },
    { id: 'firefox', name: 'Firefox', note: 'Not supported yet', ready: false },
  ],
  start: async (cfg: LaunchConfig) => {
    const wantsOrder = /buy|order|checkout|purchase/i.test(cfg.goal)
    emit({ type: 'run_started', runId: 'dev', goal: cfg.goal, url: cfg.url, browser: cfg.browser, engine: 'dev' })
    emit({ type: 'constraints', items: [`Goal: ${cfg.goal}`, 'Stay on the given site'] })
    const steps = [['Search', 'Home page loaded.', 'Type the product name in the search box.', '#c8dcf5'], ['Open result', 'Results are listed.', 'Open the best match.', '#d2ebd7'], ['Add to cart', 'Product page open.', 'Click Add to cart.', '#f5e6c8']]
    steps.forEach(([title, saw, why, color], i) => later(1000 * (i + 1), () => emit({
      type: 'step', index: i + 1, title, pageSummary: saw, reasoning: why, url: cfg.url, durationS: 1,
      actions: [{ type: 'click', name: title, text: '', status: 'done' }],
      alternatives: i === 0 ? [{ name: 'Browse categories', goal: 'Find TVs via menus' }] : [], screenshotDataUrl: shot(color),
    })))
    if (wantsOrder) {
      later(4000, () => { pending = 'c1'; emit({ type: 'confirm_needed', id: 'c1', timeoutS: 60, action: 'click "Place your order"', page: cfg.url.replace(/\/$/, '') + '/checkout', reason: 'Matches the purchase / send / delete rule.', goal: cfg.goal, reasoning: 'Checkout is next.', screenshotDataUrl: shot('#f0d2d2') }) })
    } else {
      later(4000, () => emit({ type: 'run_finished', status: 'success', verdict: 'success', evidence: 'Cart count went from 0 to 1 (simulated).', durationS: 4 }))
    }
    return { ok: true }
  },
  stop: async () => { timers.forEach(clearTimeout); emit({ type: 'run_finished', status: 'stopped', verdict: 'stopped', evidence: 'Stopped by user', durationS: 0 }) },
  confirm: async (id, decision) => {
    if (id !== pending) return
    pending = null
    emit({ type: 'confirm_resolved', id, decision, timedOut: false })
    emit({ type: 'run_finished', status: decision === 'stop' ? 'stopped' : 'success', verdict: decision === 'allow' ? 'success' : decision === 'stop' ? 'stopped' : 'unverified', evidence: decision === 'allow' ? 'Order action allowed (simulated).' : 'Stopped before the consequential action.', durationS: 5 })
  },
  onEvent: (cb) => { listener = cb; return () => { listener = null } },
}
