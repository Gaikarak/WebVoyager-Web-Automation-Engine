// Runs the real Python sidecar (mock engine: no browser, no API key) through the run manager, twice in a row.
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { createRunManager } = require('../electron/runManager.cjs')
const { pythonExe, ROOT } = require('../scripts/pyexe.cjs')

function realManager(sent) {
  return createRunManager({
    spawn, python: pythonExe(), sidecarPath: path.join(ROOT, 'engine', 'sidecar.py'), cwd: ROOT, defaultEngine: 'mock',
    send: (ev) => sent.push(ev), killTree: (c) => c.kill(),
  })
}
const until = async (pred, ms = 30000) => {
  const end = Date.now() + ms
  while (Date.now() < end) { if (pred()) return; await new Promise((r) => setTimeout(r, 50)) }
  throw new Error('timed out')
}

test('two consecutive runs both complete (the second launch is not refused)', { timeout: 90000 }, async () => {
  const sent = []
  const mgr = realManager(sent)
  for (const goal of ['first run', 'second run']) {
    sent.length = 0
    assert.deepEqual(mgr.start({ goal, url: 'https://shop.example', engine: 'mock' }), { ok: true }, goal)
    await until(() => sent.some((e) => e.type === 'run_finished'))
    const types = sent.map((e) => e.type)
    assert.equal(types[0], 'run_started')
    assert.equal(types.filter((t) => t === 'step').length, 3)
    assert.equal(sent.find((e) => e.type === 'run_finished').status, 'success')
    assert.equal(mgr.isBusy(), false)
  }
})

test('a stopped run reports stopped and frees the manager', { timeout: 60000 }, async () => {
  const sent = []
  const mgr = realManager(sent)
  mgr.start({ goal: 'stop me', url: 'https://shop.example', engine: 'mock' })
  await until(() => sent.some((e) => e.type === 'step'))
  mgr.stop()
  await until(() => sent.some((e) => e.type === 'run_finished'))
  assert.equal(sent.find((e) => e.type === 'run_finished').status, 'stopped')
  assert.equal(mgr.isBusy(), false)
})
