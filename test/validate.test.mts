import test from 'node:test'
import assert from 'node:assert/strict'
import { checkStartUrl, clampRounds, DEFAULT_ROUNDS, MAX_ROUNDS } from '../src/validate.ts'

test('accepts ordinary, local and IP addresses with ports and paths', () => {
  for (const u of ['https://www.amazon.in', 'http://localhost:3000', 'http://127.0.0.1:8080/index.html', 'https://shop.example/a?b=1#c', 'http://intranet/']) {
    const r = checkStartUrl(u)
    assert.equal(r.ok, true, u)
  }
})

test('adds https:// when the scheme is missing, including host:port', () => {
  assert.deepEqual(checkStartUrl('www.amazon.in'), { ok: true, url: 'https://www.amazon.in/' })
  assert.deepEqual(checkStartUrl('  localhost:3000  '), { ok: true, url: 'https://localhost:3000/' })
})

test('rejects other schemes, empty input and garbage with a helpful message', () => {
  for (const u of ['', '   ', 'javascript:alert(1)', 'file:///etc/passwd', 'ftp://example.com', 'data:text/html,hi', 'http://', 'https://']) {
    const r = checkStartUrl(u)
    assert.equal(r.ok, false, u)
    if (!r.ok) assert.ok(r.error.length > 10)
  }
})

test('the rounds limit is a whole number in range, with a default for unusable input', () => {
  assert.equal(clampRounds('20'), 20)
  assert.equal(clampRounds(7.6), 8)
  assert.equal(clampRounds('0'), 1)
  assert.equal(clampRounds(-5), 1)
  assert.equal(clampRounds('999'), MAX_ROUNDS)
  for (const bad of ['', '  ', 'abc', NaN, Infinity]) assert.equal(clampRounds(bad as string | number), DEFAULT_ROUNDS)
})
