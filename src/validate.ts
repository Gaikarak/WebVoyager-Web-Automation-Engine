// Input checks for the launch form. Pure functions, covered by test/validate.test.ts.

export type UrlCheck = { ok: true; url: string } | { ok: false; error: string }

/** Accepts http(s) URLs including localhost, IPs and ports; adds https:// when the scheme is missing. */
export function checkStartUrl(input: string): UrlCheck {
  const raw = input.trim()
  if (!raw) return { ok: false, error: 'Enter a start URL, like https://www.amazon.in' }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[^/]*:\d+(\/|$)/.test(raw) ? raw : `https://${raw}`
  let u: URL
  try {
    u = new URL(withScheme)
  } catch {
    return { ok: false, error: 'That is not a valid URL. Try something like https://www.amazon.in' }
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'Only http:// and https:// addresses can be opened.' }
  if (!u.hostname) return { ok: false, error: 'The URL needs a host name, like www.amazon.in' }
  return { ok: true, url: u.toString() }
}

export const MIN_ROUNDS = 1
export const MAX_ROUNDS = 50
export const DEFAULT_ROUNDS = 15

/** Whole number between MIN_ROUNDS and MAX_ROUNDS; anything unusable falls back to the default. */
export function clampRounds(value: string | number): number {
  const n = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isFinite(n) || String(value).trim() === '') return DEFAULT_ROUNDS
  return Math.min(MAX_ROUNDS, Math.max(MIN_ROUNDS, Math.round(n)))
}
