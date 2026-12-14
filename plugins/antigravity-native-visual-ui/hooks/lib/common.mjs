// Shared zero-dependency helpers for Native Visual UI hooks and Sidecar panel.
import * as fs from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'

export const PLUGIN_NAME = 'native-visual-ui'

export const DEFAULT_SETTINGS = {
  mode: 'smart',              // 'smart' | 'proactive' | 'off'
  qualityGuard: true,         // PostToolUse 12-rule zero-quota HTML guard
  brokenEmbedGuard: true,     // Stop dangling <agent-embed> guard
  missingVisualGuard: false,  // Stop missing-visual reminder (also active when mode === 'proactive')
  strictGuard: false,         // Stop continuation on unfixed HTML errors
  heightMode: '450',          // '360' | '450' | 'standalone'
  reducedMotion: 'auto',      // 'auto' | 'reduce'
  configRev: 1
}

export function resolveStateDir(env = process.env) {
  const explicit = env?.NVU_STATE_DIR?.trim()
  if (explicit) return resolve(explicit)
  const pluginData = env?.PLUGIN_DATA?.trim()
  if (pluginData) return resolve(pluginData)
  const home = env?.USERPROFILE || env?.HOME || homedir() || tmpdir()
  return resolve(join(home, '.gemini', 'antigravity', 'plugin_data', PLUGIN_NAME))
}

function writeAtomicJson(filePath, data) {
  fs.mkdirSync(dirname(filePath), { recursive: true })
  const tmp = filePath + '.' + process.pid + '.' + randomBytes(4).toString('hex') + '.tmp'
  const text = JSON.stringify(data, null, 2) + '\n'
  try {
    fs.writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 })
    for (let attempt = 0; attempt < 5; attempt++) {
      try { fs.renameSync(tmp, filePath); return }
      catch (err) {
        if (process.platform !== 'win32' || !['EPERM', 'EBUSY', 'EACCES'].includes(err?.code) || attempt === 4) throw err
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15 * (attempt + 1))
      }
    }
  } finally {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp) } catch {}
  }
}

export function sanitizeSettings(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {}
  return {
    mode: ['smart', 'proactive', 'off'].includes(src.mode) ? src.mode : DEFAULT_SETTINGS.mode,
    qualityGuard: typeof src.qualityGuard === 'boolean' ? src.qualityGuard : DEFAULT_SETTINGS.qualityGuard,
    brokenEmbedGuard: typeof src.brokenEmbedGuard === 'boolean' ? src.brokenEmbedGuard : DEFAULT_SETTINGS.brokenEmbedGuard,
    missingVisualGuard: typeof src.missingVisualGuard === 'boolean' ? src.missingVisualGuard : DEFAULT_SETTINGS.missingVisualGuard,
    strictGuard: typeof src.strictGuard === 'boolean' ? src.strictGuard : DEFAULT_SETTINGS.strictGuard,
    heightMode: ['360', '450', 'standalone'].includes(String(src.heightMode)) ? String(src.heightMode) : DEFAULT_SETTINGS.heightMode,
    reducedMotion: ['auto', 'reduce'].includes(src.reducedMotion) ? src.reducedMotion : DEFAULT_SETTINGS.reducedMotion,
    configRev: Number.isInteger(src.configRev) && src.configRev > 0 ? src.configRev : 1
  }
}

export function readSettings(stateDir) {
  const file = join(stateDir, 'settings.json')
  try {
    return sanitizeSettings(JSON.parse(fs.readFileSync(file, 'utf8')))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function writeSettings(stateDir, patch) {
  const current = readSettings(stateDir)
  const merged = sanitizeSettings({ ...current, ...(patch || {}), configRev: current.configRev + 1 })
  writeAtomicJson(join(stateDir, 'settings.json'), merged)
  return merged
}

export function readHistory(stateDir) {
  const file = join(stateDir, 'history.json')
  const empty = { stats: { checked: 0, passed: 0, blocked: 0, brokenEmbedsCaught: 0 }, items: [] }
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!data || typeof data !== 'object') return empty
    return {
      stats: { ...empty.stats, ...(data.stats || {}) },
      items: Array.isArray(data.items) ? data.items.slice(0, 40) : []
    }
  } catch {
    return empty
  }
}

export function recordHistory(stateDir, entry, statDelta = {}) {
  const cur = readHistory(stateDir)
  for (const [k, v] of Object.entries(statDelta)) {
    if (typeof v === 'number' && Number.isFinite(v)) cur.stats[k] = (cur.stats[k] || 0) + v
  }
  if (entry) {
    cur.items.unshift(entry)
    if (cur.items.length > 40) cur.items.length = 40
  }
  writeAtomicJson(join(stateDir, 'history.json'), cur)
  return cur
}

export function resetHistory(stateDir) {
  const empty = { stats: { checked: 0, passed: 0, blocked: 0, brokenEmbedsCaught: 0 }, items: [] }
  writeAtomicJson(join(stateDir, 'history.json'), empty)
  return empty
}

function safeConvKey(convId) {
  return String(convId || 'default').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 96)
}

export function readTurnState(stateDir, convId) {
  const file = join(stateDir, 'turns', safeConvKey(convId) + '.json')
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (data && typeof data === 'object') return data
  } catch {}
  return { htmlWritten: 0, writtenFiles: [], unfixedErrors: {}, stopContinued: false }
}

export function pruneTurnStates(stateDir, {
  maxFiles = 60,
  keepCount = 50,
  maxAgeMs = 7 * 24 * 60 * 60 * 1000,
  nowMs = Date.now()
} = {}) {
  const turnsDir = join(stateDir, 'turns')
  let names
  try { names = fs.readdirSync(turnsDir).filter(f => f.endsWith('.json')) }
  catch { return 0 }
  if (names.length <= maxFiles) return 0
  const entries = []
  for (const f of names) {
    const full = join(turnsDir, f)
    try {
      const st = fs.statSync(full)
      entries.push({ full, mtimeMs: st.mtimeMs })
    } catch {}
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs)
  let removed = 0
  for (let i = 0; i < entries.length; i++) {
    const expired = (nowMs - entries[i].mtimeMs) > maxAgeMs
    const overflow = i >= keepCount
    if (expired || overflow) {
      try { fs.unlinkSync(entries[i].full); removed++ } catch {}
    }
  }
  return removed
}

export function writeTurnState(stateDir, convId, state) {
  const file = join(stateDir, 'turns', safeConvKey(convId) + '.json')
  writeAtomicJson(file, state)
  try { pruneTurnStates(stateDir) } catch {}
}

export function parseHookPayload(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

export function isSubagentPayload(payload, env = process.env) {
  if (!payload) return false
  if (payload.isSubagent || payload.parentConversationId || env?.AGY_SWARM_ROLE || env?.AGY_SUBAGENT) return true
  return false
}

export function readStdin(timeoutMs = 1500) {
  return new Promise(resolveInput => {
    if (process.stdin.isTTY) return resolveInput('')
    let buf = ''
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveInput(buf)
    }
    const timer = setTimeout(finish, timeoutMs)
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', chunk => { buf += chunk })
    process.stdin.on('end', finish)
    process.stdin.on('error', finish)
  })
}

export function readLastAssistantReply(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return ''
  try {
    const stat = fs.statSync(transcriptPath)
    const sliceBytes = Math.min(stat.size, 65536)
    const fd = fs.openSync(transcriptPath, 'r')
    try {
      const buf = Buffer.alloc(sliceBytes)
      fs.readSync(fd, buf, 0, sliceBytes, stat.size - sliceBytes)
      const lines = buf.toString('utf8').split(/\r?\n/).filter(Boolean)
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          const item = JSON.parse(lines[i])
          if (item && typeof item.content === 'string' && item.content.trim() && item.source === 'MODEL') {
            return item.content
          }
        } catch {}
      }
    } finally {
      fs.closeSync(fd)
    }
  } catch {}
  return ''
}
