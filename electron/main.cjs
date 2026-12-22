const { app, BrowserWindow, ipcMain } = require('electron')
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')
const { createRunManager } = require('./runManager.cjs')
const { hasApiKey } = require('./apiKey.cjs')

const ROOT = path.join(__dirname, '..')
let win = null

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

function killTree(child) {
  // child.kill() would leave the browser the engine launched running, so end the whole tree on Windows.
  if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  else child.kill()
}

const runs = createRunManager({
  spawn,
  python: require('../scripts/pyexe.cjs').pythonExe(),
  sidecarPath: path.join(ROOT, 'engine', 'sidecar.py'),
  cwd: ROOT,
  defaultEngine: process.env.WV_ENGINE || 'mock',
  send,
  toDataUrl,
  killTree,
  onEvent: (ev, reply) => {
    if (!process.env.WV_SELFTEST) return
    console.log('SELFTEST event', ev.type, ev.index || '', ev.screenshotDataUrl ? 'img=' + ev.screenshotDataUrl.length : '', ev.status || '', ev.id ? 'confirm ' + ev.id : '')
    if (ev.type === 'confirm_needed') setTimeout(() => reply({ cmd: 'confirm', id: ev.id, decision: 'skip' }), 500)
  },
})

ipcMain.handle('wv:env-status', () => ({ hasKey: hasApiKey(process.env, () => fs.readFileSync(path.join(ROOT, '.env'), 'utf8')) }))
ipcMain.handle('wv:detect-browsers', () => detectBrowsers())
ipcMain.handle('wv:start', (_e, cfg) => runs.start(cfg))
ipcMain.handle('wv:confirm', (_e, p) => runs.confirm(p.id, p.decision))
ipcMain.handle('wv:stop', () => runs.stop())

app.whenReady().then(() => {
  createWindow()
  if (process.env.WV_SELFTEST) {
    // Headless wiring check: start a mock run, print events, exit when it finishes.
    win.webContents.once('did-finish-load', () => {
      const r = runs.start({ goal: process.env.WV_SELFTEST, url: 'https://www.amazon.in', browser: 'chrome', engine: 'mock', ask_before_purchase: true, rules: [] })
      console.log('SELFTEST start', JSON.stringify(r), JSON.stringify(detectBrowsers().map((b) => [b.id, b.ready])))
    })
    const t = setInterval(() => { if (!runs.isBusy()) { clearInterval(t); app.quit() } }, 500)
    setTimeout(() => app.exit(2), 40000)
  }
})
app.on('window-all-closed', () => {
  runs.shutdown()
  app.quit()
})
