// Owns the engine sidecar process for one run at a time. Kept free of Electron APIs so it can be tested with fakes.
//
// Each run gets its own record, so a late event or the late exit of a finished run's process can never touch the
// next run. A run counts as over when `run_finished` arrives, not when its process happens to exit.

const readline = require('readline')

const ENGINES = new Set(['browsercheck', 'webtactix', 'mock'])
const STOP_GRACE_MS = 8000
const EXIT_GRACE_MS = 3000

function createRunManager({ spawn, python, sidecarPath, cwd, defaultEngine = 'mock', send, toDataUrl = () => null, killTree, setTimer = setTimeout, onEvent = () => {} }) {
  let current = null // { child, finished, stderrTail }

  const isBusy = () => current !== null && !current.finished

  function write(run, obj) {
    const stdin = run.child.stdin
    if (stdin && stdin.writable) stdin.write(JSON.stringify(obj) + '\n')
  }

  function finishWithError(run, evidence) {
    if (run.finished) return
    run.finished = true
    if (current === run) send({ type: 'run_finished', status: 'error', verdict: 'error', evidence })
  }

  function reapLater(run) {
    setTimer(() => {
      if (run.child.exitCode === null) killTree(run.child)
    }, EXIT_GRACE_MS)
  }

  function start(cfg) {
    if (!cfg || typeof cfg !== 'object') return { ok: false, error: 'Missing run settings' }
    if (isBusy()) return { ok: false, error: 'A run is already active' }
    const engine = cfg.engine || defaultEngine
    if (!ENGINES.has(engine)) return { ok: false, error: `Unknown engine "${engine}"` }

    const child = spawn(python, ['-u', sidecarPath, '--engine', engine], { cwd, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
    const run = { child, finished: false, stderrTail: '' }
    current = run
    // A dead sidecar closes its stdin; writing to it must never throw in the main process.
    if (child.stdin && child.stdin.on) child.stdin.on('error', () => {})

    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      let ev
      try {
        ev = JSON.parse(line)
      } catch {
        return
      }
      if (!ev || typeof ev !== 'object' || current !== run) return
      if (ev.screenshot) ev.screenshotDataUrl = toDataUrl(ev.screenshot)
      if (ev.type === 'run_finished') {
        run.finished = true
        reapLater(run) // the engine exits by itself; make sure a stuck one does not linger
      }
      onEvent(ev, (cmd) => write(run, cmd))
      send(ev)
    })
    child.stderr.on('data', (d) => {
      const text = d.toString()
      run.stderrTail = (run.stderrTail + text).slice(-600)
      if (current === run) send({ type: 'log', level: 'debug', msg: text.slice(0, 2000) })
    })
    child.on('error', (e) => finishWithError(run, `Could not start Python (${python}): ${e.message}`))
    child.on('exit', (code) => {
      const tail = run.stderrTail.trim().split(/\r?\n/).pop()
      finishWithError(run, `Engine exited unexpectedly (code ${code}).${tail ? ' Last message: ' + tail : ''} Check the log.`)
      if (current === run) current = null
    })

    write(run, { cmd: 'start', ...cfg, engine })
    return { ok: true }
  }

  function confirm(id, decision) {
    if (current) write(current, { cmd: 'confirm', id, decision })
  }

  function stop() {
    const run = current
    if (!run || run.finished) return
    write(run, { cmd: 'stop' })
    // The engine normally ends the run itself; if it does not exit in time, take the whole process tree down.
    setTimer(() => {
      if (current === run && run.child.exitCode === null) killTree(run.child)
    }, STOP_GRACE_MS)
  }

  function shutdown() {
    if (current && current.child.exitCode === null) killTree(current.child)
  }

  return { start, confirm, stop, shutdown, isBusy }
}

module.exports = { createRunManager, ENGINES, STOP_GRACE_MS, EXIT_GRACE_MS }
