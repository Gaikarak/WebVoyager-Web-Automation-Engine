const { app, BrowserWindow, ipcMain } = require('electron')
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')
const readline = require('readline')

const ROOT = path.join(__dirname, '..')
let win = null
let proc = null
let finished = true

function send(ev) {
  if (win && !win.isDestroyed()) win.webContents.send('wv:event', ev)
}

function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 920,
    title: 'WebVoyager',
    icon: path.join(ROOT, 'build', 'icon.png'),
    backgroundColor: '#06131a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  const dev = process.env.VITE_DEV_SERVER_URL
  if (dev) win.loadURL(dev)
  else win.loadFile(path.join(ROOT, 'dist', 'index.html'))
}

function exists(...parts) {
  const p = path.join(...parts.filter(Boolean))
  return fs.existsSync(p)
}

function detectBrowsers() {
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files'
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const la = process.env['LOCALAPPDATA'] || ''
  const has = (rel) => [pf, pf86, la].some((b) => b && exists(b, rel))
  return [
    { id: 'chrome', name: 'Google Chrome', note: 'Installed on this device', ready: has('Google\\Chrome\\Application\\chrome.exe') },
    { id: 'msedge', name: 'Microsoft Edge', note: 'Installed on this device', ready: has('Microsoft\\Edge\\Application\\msedge.exe') },
    { id: 'chromium', name: 'Playwright Chromium', note: 'Bundled, clean profile', ready: true },
    { id: 'brave', name: 'Brave', note: 'Not supported yet', ready: false },
    { id: 'firefox', name: 'Firefox', note: 'Not supported yet', ready: false },
  ]
}

function toDataUrl(file) {
  try {
    const buf = fs.readFileSync(file)
    return 'data:image/png;base64,' + buf.toString('base64')
  } catch {
    return null
  }
}

function writeCmd(obj) {
  if (proc && proc.stdin.writable) proc.stdin.write(JSON.stringify(obj) + '\n')
}

function startRun(cfg) {
  if (proc) return { ok: false, error: 'A run is already active' }
  finished = false
  const py = require('../scripts/pyexe.cjs').pythonExe()
  const engine = cfg.engine || process.env.WV_ENGINE || 'mock'
  proc = spawn(py, ['-u', path.join(ROOT, 'engine', 'sidecar.py'), '--engine', engine], {
    cwd: ROOT,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  })
  const rl = readline.createInterface({ input: proc.stdout })
  rl.on('line', (line) => {
    let ev
    try {
      ev = JSON.parse(line)
    } catch {
      return
    }
    if (ev.screenshot) ev.screenshotDataUrl = toDataUrl(ev.screenshot)
    if (ev.type === 'run_finished') finished = true
    if (process.env.WV_SELFTEST) console.log('SELFTEST event', ev.type, ev.index || '', ev.screenshotDataUrl ? 'img=' + ev.screenshotDataUrl.length : '', ev.status || '', ev.id ? 'confirm ' + ev.id : '')
    if (process.env.WV_SELFTEST && ev.type === 'confirm_needed') setTimeout(() => writeCmd({ cmd: 'confirm', id: ev.id, decision: 'skip' }), 500)
    send(ev)
  })
  proc.stderr.on('data', (d) => send({ type: 'log', level: 'debug', msg: d.toString().slice(0, 2000) }))
  proc.on('error', (e) => {
    send({ type: 'run_finished', status: 'error', verdict: 'error', evidence: `Could not start Python (${py}): ${e.message}` })
    finished = true
    proc = null
  })
  proc.on('exit', (code) => {
    if (!finished) {
      send({ type: 'run_finished', status: 'error', verdict: 'error', evidence: `Engine exited unexpectedly (code ${code}). Check the log.` })
    }
    proc = null
  })
  writeCmd({ cmd: 'start', ...cfg })
  return { ok: true }
}

// Reports only whether a key exists, never its value.
function hasApiKey() {
  if (process.env.WV_LLM_API_KEY || process.env.OPENROUTER_API_KEY) return true
  try {
    const txt = fs.readFileSync(path.join(ROOT, '.env'), 'utf8')
    return /^\s*(WV_LLM_API_KEY|OPENROUTER_API_KEY)\s*=\s*\S+/m.test(txt)
  } catch {
    return false
  }
}

ipcMain.handle('wv:env-status', () => ({ hasKey: hasApiKey() }))
ipcMain.handle('wv:detect-browsers', () => detectBrowsers())
ipcMain.handle('wv:start', (_e, cfg) => startRun(cfg))
ipcMain.handle('wv:confirm', (_e, p) => writeCmd({ cmd: 'confirm', id: p.id, decision: p.decision }))
ipcMain.handle('wv:stop', () => {
  writeCmd({ cmd: 'stop' })
  const p = proc
  setTimeout(() => { if (p && proc === p) p.kill() }, 8000)
})

app.whenReady().then(() => {
  createWindow()
  if (process.env.WV_SELFTEST) {
    // Headless wiring check: start a mock run, print events, exit when it finishes.
    const orig = send
    global.__sent = []
    win.webContents.once('did-finish-load', () => {
      const r = startRun({ goal: process.env.WV_SELFTEST, url: 'https://www.amazon.in', browser: 'chrome', engine: 'mock', ask_before_purchase: true, rules: [] })
      console.log('SELFTEST start', JSON.stringify(r), JSON.stringify(detectBrowsers().map((b) => [b.id, b.ready])))
    })
    const t = setInterval(() => { if (finished && !proc) { clearInterval(t); app.quit() } }, 500)
    setTimeout(() => app.exit(2), 40000)
  }
})
app.on('window-all-closed', () => {
  if (proc) proc.kill()
  app.quit()
})
