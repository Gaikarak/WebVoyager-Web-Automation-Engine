// npm run setup: one-shot installer for a fresh clone. Safe to re-run.
//   1. finds Python 3.11+  2. creates .venv  3. installs engine packages  4. installs Playwright Chromium
//   5. makes sure the Electron binary exists (retrying through a mirror)  6. creates .env  7. runs the doctor
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const { ROOT, venvPython } = require('./pyexe.cjs')

const say = (m) => console.log(`\n==> ${m}`)
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', ...opts })

function findPython() {
  const candidates = process.platform === 'win32' ? [['python'], ['py', '-3'], ['python3']] : [['python3'], ['python']]
  for (const [cmd, ...pre] of candidates) {
    const r = spawnSync(cmd, [...pre, '-c', 'import sys; print("%d.%d" % sys.version_info[:2])'], { encoding: 'utf8' })
    if (r.status === 0) {
      const [maj, min] = r.stdout.trim().split('.').map(Number)
      if (maj === 3 && min >= 11) return [cmd, ...pre]
    }
  }
  return null
}

say('Looking for Python 3.11 or newer')
const sys = findPython()
if (!sys) {
  console.error('Python 3.11+ was not found. Install it from https://www.python.org/downloads/ (tick "Add python.exe to PATH"), then run: npm run setup')
  process.exit(1)
}
console.log('Using', sys.join(' '))

say('Creating the Python virtual environment (.venv)')
if (!venvPython()) {
  if (run(sys[0], [...sys.slice(1), '-m', 'venv', '.venv']).status !== 0) process.exit(1)
}
const py = venvPython()
if (!py) { console.error('Could not create .venv'); process.exit(1) }

say('Installing Python packages (engine/requirements.txt)')
if (run(py, ['-m', 'pip', 'install', '--upgrade', 'pip']).status !== 0) process.exit(1)
if (run(py, ['-m', 'pip', 'install', '-r', 'engine/requirements.txt']).status !== 0) process.exit(1)

say('Installing the Playwright Chromium browser')
if (run(py, ['-m', 'playwright', 'install', 'chromium']).status !== 0) process.exit(1)

say('Checking the Electron desktop runtime')
const electronOk = () => fs.existsSync(path.join(ROOT, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron')) || fs.existsSync(path.join(ROOT, 'node_modules', 'electron', 'dist'))
if (!electronOk()) {
  console.log('Downloading Electron (about 160 MB). This can take a few minutes...')
  run('node', ['node_modules/electron/install.js'], { timeout: 10 * 60 * 1000 })
}
if (!electronOk()) {
  console.log('Default download failed. Retrying through a mirror (the file is checked against Electron\'s published hash)...')
  run('node', ['node_modules/electron/install.js'], { timeout: 10 * 60 * 1000, env: { ...process.env, ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/' } })
}
if (!electronOk()) console.error('Electron is still missing. See "Troubleshooting" in the README for the manual install.')

say('Preparing .env')
const env = path.join(ROOT, '.env')
if (!fs.existsSync(env)) {
  fs.copyFileSync(path.join(ROOT, '.env.example'), env)
  console.log('Created .env. Add OPENROUTER_API_KEY there to use the AI agent (not needed for the Browser check).')
} else {
  console.log('.env already exists, left untouched.')
}

say('Running the doctor')
run('node', ['scripts/doctor.cjs'])
console.log('\nDone. Start the app with:  npm start')
