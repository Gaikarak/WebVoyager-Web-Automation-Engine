const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { PassThrough } = require('node:stream')
const { createRunManager, STOP_GRACE_MS, EXIT_GRACE_MS } = require('../electron/runManager.cjs')

function fakeChild() {
  const child = new EventEmitter()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.stdin = new PassThrough()
  child.exitCode = null
  child.written = []
  child.stdin.on('data', (b) => child.written.push(...b.toString().trim().split('\n').map((l) => JSON.parse(l))))
  child.emitLine = (obj) => child.stdout.write((typeof obj === 'string' ? obj : JSON.stringify(obj)) + '\n')
  child.die = (code) => { child.exitCode = code; child.emit('exit', code) }
  return child
}

function setup(extra = {}) {
  const spawned = []
  const sent = []
  const timers = []
  const killed = []
  const mgr = createRunManager({
    spawn: (py, args, opts) => { const c = fakeChild(); spawned.push({ py, args, opts, child: c }); return c },
    python: 'py', sidecarPath: '/app/engine/sidecar.py', cwd: '/app', defaultEngine: 'mock',
    send: (ev) => sent.push(ev), toDataUrl: (p) => 'data:' + p,
    killTree: (c) => killed.push(c), setTimer: (fn, ms) => timers.push({ fn, ms }),
    ...extra,
  })
  return { mgr, spawned, sent, timers, killed }
}
const tick = () => new Promise((r) => setImmediate(r))

test('starts the sidecar with the chosen engine and sends the start command', async () => {
  const { mgr, spawned } = setup()
  assert.deepEqual(mgr.start({ goal: 'g', url: 'https://a.b', engine: 'browsercheck' }), { ok: true })
  assert.deepEqual(spawned[0].args, ['-u', '/app/engine/sidecar.py', '--engine', 'browsercheck'])
  assert.equal(spawned[0].opts.env.PYTHONIOENCODING, 'utf-8')
  await tick()
  assert.deepEqual(spawned[0].child.written[0], { cmd: 'start', goal: 'g', url: 'https://a.b', engine: 'browsercheck' })
})

test('rejects missing settings and unknown engines without spawning anything', () => {
  const { mgr, spawned } = setup()
  assert.equal(mgr.start(null).ok, false)
  const r = mgr.start({ goal: 'g', url: 'u', engine: 'rm -rf' })
  assert.equal(r.ok, false)
  assert.match(r.error, /Unknown engine/)
  assert.equal(spawned.length, 0)
})

test('forwards events, turns screenshot paths into data URLs and ignores non-JSON lines', async () => {
  const { mgr, spawned, sent } = setup()
  mgr.start({ goal: 'g', url: 'u' })
  const c = spawned[0].child
  c.emitLine('plain text from a library')
  c.emitLine('42')
  c.emitLine({ type: 'step', index: 1, screenshot: '/runs/x/step_01.png' })
  await tick()
  assert.deepEqual(sent.map((e) => e.type), ['step'])
  assert.equal(sent[0].screenshotDataUrl, 'data:/runs/x/step_01.png')
})

test('refuses a second start while a run is active', () => {
  const { mgr } = setup()
  mgr.start({ goal: 'g', url: 'u' })
  assert.deepEqual(mgr.start({ goal: 'g2', url: 'u' }), { ok: false, error: 'A run is already active' })
})

test('a new run can start as soon as the previous one reports it finished, even if its process is still exiting', async () => {
  const { mgr, spawned, sent } = setup()
  mgr.start({ goal: 'one', url: 'u' })
  const first = spawned[0].child
  first.emitLine({ type: 'run_finished', status: 'success', verdict: 'success', evidence: 'ok' })
  await tick()
  assert.equal(mgr.isBusy(), false)
  assert.deepEqual(mgr.start({ goal: 'two', url: 'u' }), { ok: true })
  assert.equal(spawned.length, 2)
  sent.length = 0
  // the first process only now exits: this must not look like a failure of the second run
  first.die(0)
  first.stderr.write('late noise\n')
  await tick()
  assert.deepEqual(sent, [])
  assert.equal(mgr.isBusy(), true)
})

test('an unexpected exit before run_finished is reported as an error with the last stderr line', async () => {
  const { mgr, spawned, sent } = setup()
  mgr.start({ goal: 'g', url: 'u' })
  const c = spawned[0].child
  c.stderr.write('Traceback...\nModuleNotFoundError: No module named playwright\n')
  await tick()
  c.die(1)
  const fin = sent.find((e) => e.type === 'run_finished')
  assert.equal(fin.status, 'error')
  assert.match(fin.evidence, /code 1/)
  assert.match(fin.evidence, /No module named playwright/)
  assert.equal(mgr.isBusy(), false)
})

test('a normal exit after run_finished sends nothing extra', async () => {
  const { mgr, spawned, sent } = setup()
  mgr.start({ goal: 'g', url: 'u' })
  const c = spawned[0].child
  c.emitLine({ type: 'run_finished', status: 'success', verdict: 'success', evidence: 'ok' })
  await tick()
  c.die(0)
  assert.equal(sent.filter((e) => e.type === 'run_finished').length, 1)
})

test('a spawn failure is reported once', () => {
  const { mgr, spawned, sent } = setup()
  mgr.start({ goal: 'g', url: 'u' })
  spawned[0].child.emit('error', new Error('ENOENT'))
  spawned[0].child.die(null)
  const fins = sent.filter((e) => e.type === 'run_finished')
  assert.equal(fins.length, 1)
  assert.match(fins[0].evidence, /Could not start Python \(py\): ENOENT/)
})

test('stop asks the engine to stop, then kills the whole tree only if it does not exit in time', async () => {
  const { mgr, spawned, timers, killed } = setup()
  mgr.start({ goal: 'g', url: 'u' })
  const c = spawned[0].child
  mgr.stop()
  await tick()
  assert.deepEqual(c.written.at(-1), { cmd: 'stop' })
  assert.equal(timers[0].ms, STOP_GRACE_MS)
  timers[0].fn()
  assert.deepEqual(killed, [c])
})

test('no kill when the engine exited on its own after stop', () => {
  const { mgr, spawned, timers, killed } = setup()
  mgr.start({ goal: 'g', url: 'u' })
  mgr.stop()
  spawned[0].child.die(0)
  timers[0].fn()
  assert.deepEqual(killed, [])
})

test('stop with no active run does nothing', () => {
  const { mgr, timers } = setup()
  mgr.stop()
  assert.equal(timers.length, 0)
})

test('answering a confirmation after the engine died never throws', async () => {
  const { mgr, spawned } = setup()
  mgr.start({ goal: 'g', url: 'u' })
  const c = spawned[0].child
  c.die(1)
  c.stdin.destroy(new Error('EPIPE'))
  assert.doesNotThrow(() => mgr.confirm('abc', 'allow'))
  await tick()
})

test('confirm decisions are written to the running engine', async () => {
  const { mgr, spawned } = setup()
  mgr.start({ goal: 'g', url: 'u' })
  mgr.confirm('abc', 'allow')
  await tick()
  assert.deepEqual(spawned[0].child.written.at(-1), { cmd: 'confirm', id: 'abc', decision: 'allow' })
})

test('shutdown kills a live engine and ignores an exited one', () => {
  const { mgr, spawned, killed } = setup()
  mgr.start({ goal: 'g', url: 'u' })
  mgr.shutdown()
  assert.deepEqual(killed, [spawned[0].child])
  spawned[0].child.die(0)
  mgr.shutdown()
  assert.equal(killed.length, 1)
})

const { hasApiKey } = require('../electron/apiKey.cjs')

test('the key check agrees with the engine parser: environment, BOM, CRLF, export, empty values', () => {
  const none = () => { throw new Error('no file') }
  assert.equal(hasApiKey({ OPENROUTER_API_KEY: 'x' }, none), true)
  assert.equal(hasApiKey({}, none), false)
  assert.equal(hasApiKey({}, () => '\uFEFFOPENROUTER_API_KEY=abc\r\n'), true)
  assert.equal(hasApiKey({}, () => 'export WV_LLM_API_KEY="abc"\n'), true)
  assert.equal(hasApiKey({}, () => '# OPENROUTER_API_KEY=abc\n'), false)
  assert.equal(hasApiKey({}, () => 'OPENROUTER_API_KEY=\n'), false)
  assert.equal(hasApiKey({}, () => 'OTHER=abc\n'), false)
})

test('an engine that lingers after run_finished is killed; one that exited is left alone', async () => {
  const { mgr, spawned, timers, killed } = setup()
  mgr.start({ goal: 'a', url: 'u' })
  spawned[0].child.emitLine({ type: 'run_finished', status: 'success', verdict: 'success', evidence: 'ok' })
  await tick()
  assert.equal(timers.at(-1).ms, EXIT_GRACE_MS)
  timers.at(-1).fn()
  assert.deepEqual(killed, [spawned[0].child])

  mgr.start({ goal: 'b', url: 'u' })
  spawned[1].child.emitLine({ type: 'run_finished', status: 'success', verdict: 'success', evidence: 'ok' })
  await tick()
  spawned[1].child.die(0)
  timers.at(-1).fn()
  assert.deepEqual(killed, [spawned[0].child])
})
