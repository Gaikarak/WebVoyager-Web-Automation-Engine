// npm run doctor: checks everything needed to run the app and prints what to fix. Never prints key values.
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const { pythonExe } = require('./pyexe.cjs')
const py = pythonExe()
const rows = []
const add = (name, ok, fix) => rows.push({ name, ok, fix })

const pv = spawnSync(py, ['--version'], { encoding: 'utf8' })
add('Python 3.11+', pv.status === 0 && /3\.(1[1-9]|[2-9]\d)/.test(pv.stdout + pv.stderr), 'Install Python 3.11+, then run: npm run setup')

const mods = spawnSync(py, ['-c', 'import playwright, openai, yaml, tiktoken, requests'], { encoding: 'utf8' })
add('Python packages', mods.status === 0, 'npm run setup')

const pw = spawnSync(py, ['-c', 'from playwright.sync_api import sync_playwright\nwith sync_playwright() as p:\n    import os\n    print(os.path.exists(p.chromium.executable_path))'], { encoding: 'utf8' })
add('Playwright Chromium', /True/.test(pw.stdout), 'npm run setup')

let electronOk = false
try { electronOk = fs.existsSync(path.join(ROOT, 'node_modules', 'electron', 'dist')) } catch {}
add('Electron binary', electronOk, 'npm run setup (or see README Troubleshooting)')

const env = process.env.OPENROUTER_API_KEY || process.env.WV_LLM_API_KEY
let fileKey = false
try { fileKey = /^\s*(OPENROUTER_API_KEY|WV_LLM_API_KEY)\s*=\s*\S+/m.test(fs.readFileSync(path.join(ROOT, '.env'), 'utf8')) } catch {}
add('API key (only needed for the WebTactix agent)', Boolean(env) || fileKey, 'Copy .env.example to .env and set OPENROUTER_API_KEY')

for (const r of rows) console.log(`${r.ok ? '[ok]  ' : '[fix] '} ${r.name}${r.ok ? '' : '  ->  ' + r.fix}`)
