// Resolves the Python interpreter: WV_PYTHON, else the project's .venv (created by `npm run setup`), else system python.
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')

function venvPython() {
  const p = process.platform === 'win32' ? path.join(ROOT, '.venv', 'Scripts', 'python.exe') : path.join(ROOT, '.venv', 'bin', 'python')
  return fs.existsSync(p) ? p : null
}

function pythonExe() {
  if (process.env.WV_PYTHON) return process.env.WV_PYTHON
  return venvPython() || (process.platform === 'win32' ? 'python' : 'python3')
}

module.exports = { pythonExe, venvPython, ROOT }
