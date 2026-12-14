// Zero-dependency native 6-state host inspector for Antigravity, Codex, and DeepSeek Harness.
// Allows the installed Antigravity Sidecar panel to inspect real host states in ~1ms without
// spawning external subprocesses or requiring scripts/install.mjs in the installed plugin dir.
import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const PLUGIN_NAME = 'native-visual-ui'
const BUNDLE_NAME = 'dsh-native-visual-ui'
const WEB_APP = '@deepseek-ai/dsh-web-app'
const BEGIN_MARKER = '<!-- native-visual-ui:begin -->'
const END_MARKER = '<!-- native-visual-ui:end -->'
const DSH_CLIENT_FILES = ['client.js', 'index.js', 'cordis.patch.yml', 'package.json']
const AG_REQUIRED_FILES = [
  'plugin.json', 'rules/AGENTS.md', 'skills/native-visual-ui/SKILL.md',
  'hooks.json', 'sidecars/panel/sidecar.json'
]

function readTextSafe(filePath) {
  try {
    return { ok: true, exists: true, text: fs.readFileSync(filePath, 'utf8') }
  } catch (err) {
    if (err?.code === 'ENOENT') return { ok: true, exists: false, text: '' }
    return { ok: false, exists: true, error: err?.message || String(err) }
  }
}

function readJsonSafe(filePath) {
  const res = readTextSafe(filePath)
  if (!res.ok) return { ok: false, exists: true, error: res.error }
  if (!res.exists) return { ok: true, exists: false, data: null }
  try {
    return { ok: true, exists: true, data: JSON.parse(res.text) }
  } catch (err) {
    return { ok: false, exists: true, error: 'Invalid JSON: ' + (err?.message || err) }
  }
}

function inspectMarkers(text) {
  const lines = String(text || '').replaceAll('\r\n', '\n').split('\n')
  const begins = []
  const ends = []
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (trimmed === BEGIN_MARKER) begins.push(i)
    if (trimmed === END_MARKER) ends.push(i)
  }
  if (!begins.length && !ends.length) return { status: 'absent' }
  if (begins.length === 1 && ends.length === 1 && begins[0] < ends[0]) return { status: 'present' }
  return { status: 'malformed' }
}

function resolveDshProfile(dshDir) {
  const profilesDir = join(dshDir, 'profiles')
  const stateFile = join(dshDir, 'state.json')
  let active = 'default'
  const st = readJsonSafe(stateFile)
  if (!st.ok) return { ok: false, error: st.error, profile: null, configPath: null }
  if (st.exists && typeof st.data?.activeProfile === 'string' && st.data.activeProfile.trim()) {
    active = st.data.activeProfile.trim()
  }
  const direct = join(profilesDir, active, 'config.json')
  if (fs.existsSync(direct)) return { ok: true, profile: active, configPath: direct }
  if (fs.existsSync(profilesDir)) {
    try {
      const dirs = fs.readdirSync(profilesDir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort()
      for (const name of dirs) {
        const cfg = join(profilesDir, name, 'config.json')
        if (fs.existsSync(cfg)) return { ok: true, profile: name, configPath: cfg }
      }
    } catch (err) {
      return { ok: false, error: err?.message || String(err), profile: null, configPath: null }
    }
  }
  return { ok: true, profile: null, configPath: null }
}

function inspectAntigravity(home) {
  const dir = join(home, '.gemini', 'config', 'plugins', PLUGIN_NAME)
  const detected = fs.existsSync(join(home, '.gemini', 'config', 'plugins')) || fs.existsSync(dir)
  if (!fs.existsSync(dir)) {
    return { host: 'antigravity', directory: dir, detected, state: 'not_installed', canRepair: false, version: null, profile: null, reasons: [] }
  }
  const manifestRes = readJsonSafe(join(dir, 'plugin.json'))
  if (!manifestRes.ok) {
    return {
      host: 'antigravity', directory: dir, detected: true, state: 'read_error', canRepair: true,
      version: null, profile: null, reasons: [{ code: 'MANIFEST_READ_ERROR', message: manifestRes.error }]
    }
  }
  const version = typeof manifestRes.data?.version === 'string' ? manifestRes.data.version : null
  const disabled = manifestRes.data?.disabled === true
  const missing = AG_REQUIRED_FILES.filter(rel => !fs.existsSync(join(dir, rel)))
  if (!manifestRes.exists || missing.length > 0) {
    return {
      host: 'antigravity', directory: dir, detected: true, state: 'needs_repair', canRepair: true,
      version, profile: null, reasons: [{ code: 'MISSING_FILES', message: 'Missing: ' + missing.join(', ') }]
    }
  }
  const hooksRes = readJsonSafe(join(dir, 'hooks.json'))
  const sidecarRes = readJsonSafe(join(dir, 'sidecars', 'panel', 'sidecar.json'))
  if (!hooksRes.ok || !sidecarRes.ok) {
    return {
      host: 'antigravity', directory: dir, detected: true, state: 'read_error', canRepair: true,
      version, profile: null, reasons: [{ code: 'CONFIG_READ_ERROR', message: hooksRes.error || sidecarRes.error }]
    }
  }
  return {
    host: 'antigravity', directory: dir, detected: true, state: disabled ? 'disabled' : 'enabled',
    canRepair: false, version, profile: null, reasons: []
  }
}

function inspectCodex(home, env) {
  const dir = resolve(env?.CODEX_HOME || join(home, '.codex'))
  const detected = fs.existsSync(dir)
  const stateRes = readJsonSafe(join(dir, '.native-visual-ui.json'))
  const agentsRes = readTextSafe(join(dir, 'AGENTS.md'))
  if (!stateRes.ok || !agentsRes.ok) {
    return {
      host: 'codex', directory: dir, detected, state: 'read_error', canRepair: true,
      version: null, profile: null, reasons: [{ code: 'READ_ERROR', message: stateRes.error || agentsRes.error }]
    }
  }
  const version = typeof stateRes.data?.version === 'string' ? stateRes.data.version : null
  const disabled = stateRes.data?.disabled === true
  const markers = inspectMarkers(agentsRes.text)
  const hasSkill = fs.existsSync(join(dir, 'skills', PLUGIN_NAME, 'SKILL.md'))
  if (markers.status === 'malformed') {
    return {
      host: 'codex', directory: dir, detected, state: 'needs_repair', canRepair: true,
      version, profile: null, reasons: [{ code: 'MALFORMED_MARKERS', message: 'AGENTS.md markers are malformed.' }]
    }
  }
  if (!stateRes.exists && markers.status === 'absent' && !hasSkill) {
    return { host: 'codex', directory: dir, detected, state: 'not_installed', canRepair: false, version: null, profile: null, reasons: [] }
  }
  if (disabled) {
    if (markers.status === 'present') {
      return {
        host: 'codex', directory: dir, detected, state: 'needs_repair', canRepair: true,
        version, profile: null, reasons: [{ code: 'DISABLED_WITH_MARKERS', message: 'Disabled state still has active AGENTS.md markers.' }]
      }
    }
    return { host: 'codex', directory: dir, detected, state: 'disabled', canRepair: false, version, profile: null, reasons: [] }
  }
  if (markers.status === 'present' && hasSkill) {
    return { host: 'codex', directory: dir, detected, state: 'enabled', canRepair: false, version, profile: null, reasons: [] }
  }
  return {
    host: 'codex', directory: dir, detected, state: 'needs_repair', canRepair: true,
    version, profile: null, reasons: [{ code: 'INCOMPLETE_INSTALL', message: hasSkill ? 'Missing AGENTS.md block.' : 'Missing SKILL.md.' }]
  }
}

function inspectDsh(home, env) {
  const dir = resolve(env?.DSH_HOME || join(home, '.dsh'))
  const detected = fs.existsSync(dir)
  const stateRes = readJsonSafe(join(dir, '.native-visual-ui.json'))
  const agentsRes = readTextSafe(join(dir, 'AGENTS.md'))
  const prof = resolveDshProfile(dir)
  if (!stateRes.ok || !agentsRes.ok || !prof.ok) {
    return {
      host: 'dsh', directory: dir, detected, state: 'read_error', canRepair: true,
      version: null, profile: prof.profile, reasons: [{ code: 'READ_ERROR', message: stateRes.error || agentsRes.error || prof.error }]
    }
  }
  const version = typeof stateRes.data?.version === 'string' ? stateRes.data.version : null
  const disabled = stateRes.data?.disabled === true
  const markers = inspectMarkers(agentsRes.text)
  const hasSkill = fs.existsSync(join(dir, 'skills', PLUGIN_NAME, 'SKILL.md'))
  const pluginDir = join(dir, 'plugins', BUNDLE_NAME)
  const missingClient = DSH_CLIENT_FILES.filter(f => !fs.existsSync(join(pluginDir, f)))
  const hasAnyClient = missingClient.length < DSH_CLIENT_FILES.length

  if (markers.status === 'malformed') {
    return {
      host: 'dsh', directory: dir, detected, state: 'needs_repair', canRepair: true,
      version, profile: prof.profile, reasons: [{ code: 'MALFORMED_MARKERS', message: 'AGENTS.md markers are malformed.' }]
    }
  }
  let bundleRegistered = false
  let hasWebApp = false
  if (prof.configPath) {
    const cfgRes = readJsonSafe(prof.configPath)
    if (!cfgRes.ok) {
      return {
        host: 'dsh', directory: dir, detected, state: 'read_error', canRepair: true,
        version, profile: prof.profile, reasons: [{ code: 'PROFILE_CONFIG_READ_ERROR', message: cfgRes.error }]
      }
    }
    const bundles = Array.isArray(cfgRes.data?.bundles) ? cfgRes.data.bundles : []
    bundleRegistered = bundles.includes(BUNDLE_NAME)
    hasWebApp = bundles.includes(WEB_APP)
  }

  if (!stateRes.exists && markers.status === 'absent' && !hasSkill && !hasAnyClient && !bundleRegistered) {
    return { host: 'dsh', directory: dir, detected, state: 'not_installed', canRepair: false, version: null, profile: prof.profile, reasons: [] }
  }
  if (disabled) {
    if (markers.status === 'present' || bundleRegistered) {
      return {
        host: 'dsh', directory: dir, detected, state: 'needs_repair', canRepair: true,
        version, profile: prof.profile, reasons: [{ code: 'DISABLED_DRIFT', message: 'Disabled state still has active dsh rules or bundle registration.' }]
      }
    }
    return { host: 'dsh', directory: dir, detected, state: 'disabled', canRepair: false, version, profile: prof.profile, reasons: [] }
  }
  if (markers.status === 'present' && hasSkill) {
    if (missingClient.length === 0 && bundleRegistered) {
      return { host: 'dsh', directory: dir, detected, state: 'enabled', canRepair: false, version, profile: prof.profile, reasons: [] }
    }
    if (!hasWebApp && !bundleRegistered && !hasAnyClient) {
      return {
        host: 'dsh', directory: dir, detected, state: 'rules_only', canRepair: false,
        version, profile: prof.profile, reasons: [{ code: 'RULES_ONLY', message: 'Rules and skill installed (no desktop web-app profile detected).' }]
      }
    }
    return {
      host: 'dsh', directory: dir, detected, state: 'needs_repair', canRepair: true,
      version, profile: prof.profile,
      reasons: [{ code: 'BUNDLE_DRIFT', message: missingClient.length ? ('Missing plugin files: ' + missingClient.join(', ')) : 'Bundle not registered in profile config.json.' }]
    }
  }
  return {
    host: 'dsh', directory: dir, detected, state: 'needs_repair', canRepair: true,
    version, profile: prof.profile, reasons: [{ code: 'INCOMPLETE_INSTALL', message: 'Rules or skill file is missing.' }]
  }
}

export function inspectAllHosts(env = process.env) {
  const home = resolve(env?.USERPROFILE || env?.HOME || homedir())
  return [
    inspectAntigravity(home),
    inspectCodex(home, env),
    inspectDsh(home, env)
  ]
}
