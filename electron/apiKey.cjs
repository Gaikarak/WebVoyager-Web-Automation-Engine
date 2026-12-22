// Reports only whether an LLM key is configured, never its value. Mirrors engine/config.py: real environment first,
// then the project's .env, tolerating a UTF-8 BOM, CRLF and an `export ` prefix.
const KEY_LINE = /^\s*(?:export\s+)?(WV_LLM_API_KEY|OPENROUTER_API_KEY)\s*=\s*["']?\S/m

function hasApiKey(env, readEnvFile) {
  if (env.WV_LLM_API_KEY || env.OPENROUTER_API_KEY) return true
  try {
    return KEY_LINE.test(readEnvFile().replace(/^\uFEFF/, ''))
  } catch {
    return false
  }
}

module.exports = { hasApiKey }
