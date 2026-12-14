// Zero-dependency native 6-state host inspector aligned 1:1 with scripts/install.mjs inspectHost.
// Allows the installed Antigravity Sidecar panel to inspect real host states in ~1ms without
// spawning external subprocesses or requiring scripts/install.mjs in the installed plugin dir.
import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const PLUGIN_NAME = 'native-visual-ui'
const SKILL_REL = 'skills/native-visual-ui/SKILL.md'
const RULE_REL = 'AGENTS.md'
const BUNDLE_NAME = 'dsh-native-visual-ui'
const WEB_APP = '@deepseek-ai/dsh-web-app'
const BEGIN_MARKER = '<!-- native-visual-ui:begin -->'
const END_MARKER = '<!-- native-visual-ui:end -->'
const MAX_SCHEMA_VERSION = 2
const DSH_CLIENT_FILES = ['client.js', 'index.js', 'cordis.patch.yml', 'package.json']
const AG_RUNTIME_FILES = [
  'hooks.json',
  'hooks/bootstrap.mjs',
  'hooks/pre-invocation.mjs',
  'hooks/post-tool-use.mjs',
  'hooks/stop.mjs',
  'hooks/lib/common.mjs',
  'hooks/lib/hosts.mjs',
  'hooks/lib/validator.mjs',
  'sidecars/panel/sidecar.json',
  'sidecars/panel/server.mjs',
  'sidecars/panel/index.html'
]

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v)
}

function isValidUtf8Buffer(buf) {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf)
    return true
  } catch {
    return false
  }
}

function readBufSafe(filePath) {
  try {
    const st = fs.lstatSync(filePath, { throwIfNoEntry: false })
    if (!st) return { ok: true, exists: false, buf: null }
    if (st.isSymbolicLink() || !st.isFile()) return { ok: false, exists: true, error: 'Non-regular file: ' + filePath }
    return { ok: true, exists: true, buf: fs.readFileSync(filePath) }
  } catch (err) {
    return { ok: false, exists: true, error: err?.message || String(err) }
  }
}

function readJsonSafe(filePath) {
  const res = readBufSafe(filePath)
  if (!res.ok) return { ok: false, exists: true, error: res.error }
  if (!res.exists) return { ok: true, exists: false, data: null }
  if (!isValidUtf8Buffer(res.buf)) return { ok: false, exists: true, error: 'File is not valid UTF-8: ' + filePath }
  try {
    return { ok: true, exists: true, data: JSON.parse(res.buf.toString('utf8').replace(/^\uFEFF/, '')) }
  } catch (err) {
    return { ok: false, exists: true, error: 'Invalid JSON: ' + (err?.message || err) }
  }
}

// Strict exclusive-line marker inspection (identical to scripts/install.mjs inspectMarkers).
export function inspectMarkers(original) {
  const text = String(original || '')
  const count = marker => text.split(marker).length - 1
  const a = text.indexOf(BEGIN_MARKER)
  const b = text.indexOf(END_MARKER)
  if (a < 0 && b < 0) return { state: 'absent', a: -1, b: -1, emptyBody: false }
  const beginStartOk = a === 0 || text[a - 1] === '\n' || (a === 1 && text[0] === '\uFEFF')
  const beginEndOk = a >= 0 && /^\r?\n/.test(text.slice(a + BEGIN_MARKER.length))
  const endStartOk = b > 0 && text[b - 1] === '\n'
  const endEndOk = b >= 0 && /^(?:\r?\n|$)/.test(text.slice(b + END_MARKER.length))
  if (count(BEGIN_MARKER) !== 1 || count(END_MARKER) !== 1 || b <= a || !beginStartOk || !beginEndOk || !endStartOk || !endEndOk) {
    return { state: 'damaged', a, b, emptyBody: false }
  }
  const bodyStart = a + BEGIN_MARKER.length + (text[a + BEGIN_MARKER.length] === '\r' ? 2 : 1)
  const inner = text.slice(bodyStart, b)
  return { state: 'valid', a, b, emptyBody: inner.trim().length === 0 }
}

function readReceipt(dir, host) {
  const receiptPath = join(dir, '.native-visual-ui.json')
  const res = readJsonSafe(receiptPath)
  if (!res.ok) return { path: receiptPath, record: null, error: res.error }
  if (!res.exists) return { path: receiptPath, record: null, error: null }
  const parsed = res.data
  if (!isPlainObject(parsed) || parsed.host !== host || !isPlainObject(parsed.files)) {
    return { path: receiptPath, record: null, error: 'Invalid install record at ' + receiptPath }
  }
  if (parsed.schemaVersion !== undefined && (
    !Number.isInteger(parsed.schemaVersion) || parsed.schemaVersion < 1 || parsed.schemaVersion > MAX_SCHEMA_VERSION
  )) {
    return { path: receiptPath, record: null, error: 'Unsupported install record schema version ' + parsed.schemaVersion }
  }
  return { path: receiptPath, record: parsed, error: null }
}

function resolveDshProfile(dir, record, env) {
  if (record?.profile) {
    if (!['web', 'desktop'].includes(record.profile)) throw Error('Unsupported Harness profile in record: ' + record.profile)
    return record.profile
  }
  const explicit = env?.NVU_DSH_PROFILE
  if (explicit) {
    if (!['web', 'desktop'].includes(explicit)) throw Error('Unsupported Harness profile: ' + explicit)
    return explicit
  }
  const stateRes = readJsonSafe(join(dir, 'state.json'))
  if (stateRes.ok && stateRes.exists && typeof stateRes.data?.activeProfile === 'string') {
    const ap = stateRes.data.activeProfile.trim()
    if (['desktop', 'web'].includes(ap) && fs.lstatSync(join(dir, 'profiles', ap, 'package.json'), { throwIfNoEntry: false })) {
      return ap
    }
  }
  if (fs.lstatSync(join(dir, 'profiles', 'desktop', 'package.json'), { throwIfNoEntry: false })) return 'desktop'
  if (fs.lstatSync(join(dir, 'profiles', 'web', 'package.json'), { throwIfNoEntry: false })) return 'web'
  return 'desktop'
}

function inspectDshProfile(dir, profile) {
  const baseRel = 'profiles/' + profile + '/'
  const file = join(dir, baseRel, 'package.json')
  const prefix = baseRel + 'node_modules/' + BUNDLE_NAME + '/'
  const res = readJsonSafe(file)
  if (!res.ok) return { exists: true, parseError: res.error, file, prefix, profile }
  if (!res.exists) return { exists: false, parseError: null, file, prefix, profile }
  if (!isPlainObject(res.data)) return { exists: true, parseError: 'Root JSON value must be an object', file, prefix, profile }
  const bundles = res.data.dsh?.profile?.bundles
  const hasBundlesArray = Array.isArray(bundles)
  const hasWebApp = hasBundlesArray && bundles.includes(WEB_APP)
  const bundleCount = hasBundlesArray ? bundles.filter(v => v === BUNDLE_NAME).length : 0
  return {
    exists: true,
    parseError: null,
    file,
    prefix,
    profile,
    hasBundlesArray,
    hasWebApp,
    bundleCount,
    bundleRegistered: bundleCount > 0
  }
}

function inspectAntigravity(home) {
  const dir = join(home, '.gemini', 'config', 'plugins', PLUGIN_NAME)
  const detected = fs.existsSync(join(home, '.gemini', 'config', 'plugins')) || fs.existsSync(dir)
  const reasons = []
  const addReason = (code, message, file) => reasons.push(file ? { code, message, file } : { code, message })

  const receipt = readReceipt(dir, 'antigravity')
  if (receipt.error) {
    addReason('invalid_receipt', receipt.error, receipt.path)
    return { host: 'antigravity', directory: dir, detected, state: 'read_error', canRepair: false, version: null, profile: null, reasons }
  }
  const record = receipt.record

  if (!record) {
    const manifestPath = join(dir, 'plugin.json')
    if (!fs.lstatSync(manifestPath, { throwIfNoEntry: false })) {
      return { host: 'antigravity', directory: dir, detected, state: 'not_installed', canRepair: false, version: null, profile: null, reasons }
    }
    const manRes = readJsonSafe(manifestPath)
    if (!manRes.ok || !isPlainObject(manRes.data)) {
      addReason('invalid_manifest', manRes.error || 'Unreadable plugin.json without install record.', manifestPath)
      return { host: 'antigravity', directory: dir, detected: true, state: 'read_error', canRepair: false, version: null, profile: null, reasons }
    }
    const ver = typeof manRes.data.version === 'string' ? manRes.data.version : null
    const legacyOk = manRes.data.name === PLUGIN_NAME && typeof ver === 'string' && /^1\.(?:0|1)\.\d+$/.test(ver)
    addReason(legacyOk ? 'legacy_untracked' : 'unmanaged_conflict',
      legacyOk ? ('Legacy v' + ver + ' Antigravity install without receipt.') : ('Unmanaged Antigravity plugin (version ' + (ver || 'unknown') + ') without receipt.'),
      manifestPath)
    return { host: 'antigravity', directory: dir, detected: true, state: 'needs_repair', canRepair: legacyOk, version: ver, profile: null, reasons }
  }

  const disabled = record.disabled === true
  const version = typeof record.version === 'string' ? record.version : null
  let canRepair = false
  const manifestPath = join(dir, 'plugin.json')
  const manRes = readJsonSafe(manifestPath)
  let manifest = null
  if (!manRes.ok) {
    addReason('invalid_manifest', manRes.error, manifestPath)
    return { host: 'antigravity', directory: dir, detected: true, state: 'read_error', canRepair: false, version, profile: null, reasons }
  }
  if (!manRes.exists) {
    addReason('missing_manifest', 'Missing plugin.json.', manifestPath)
    canRepair = true
  } else if (!isPlainObject(manRes.data) || manRes.data.name !== PLUGIN_NAME) {
    addReason('invalid_manifest', 'Unexpected plugin.json identity.', manifestPath)
    return { host: 'antigravity', directory: dir, detected: true, state: 'read_error', canRepair: false, version, profile: null, reasons }
  } else {
    manifest = manRes.data
    if ((manifest.disabled === true) !== disabled) {
      addReason('manifest_state_mismatch', 'plugin.json disabled flag does not match install record.', manifestPath)
      canRepair = true
    }
  }

  const expectedPresent = disabled
    ? ['README.md', 'assets/logo.svg', 'rules/AGENTS.md.disabled', SKILL_REL + '.disabled', ...AG_RUNTIME_FILES]
    : ['README.md', 'assets/logo.svg', 'rules/AGENTS.md', SKILL_REL, ...AG_RUNTIME_FILES]
  const expectedAbsent = disabled
    ? ['rules/AGENTS.md', SKILL_REL]
    : ['rules/AGENTS.md.disabled', SKILL_REL + '.disabled']

  for (const rel of expectedPresent) {
    const p = join(dir, rel)
    const st = fs.lstatSync(p, { throwIfNoEntry: false })
    if (!st || !st.isFile() || st.size === 0) {
      addReason('missing_file', 'Missing required file: ' + rel, p)
      canRepair = true
    }
  }

  const hooksPath = join(dir, 'hooks.json')
  if (fs.lstatSync(hooksPath, { throwIfNoEntry: false })?.isFile()) {
    const hooksRes = readJsonSafe(hooksPath)
    if (!hooksRes.ok || !isPlainObject(hooksRes.data)) {
      addReason('invalid_hooks_json', hooksRes.error || 'Invalid hooks.json.', hooksPath)
      return { host: 'antigravity', directory: dir, detected: true, state: 'read_error', canRepair: false, version, profile: null, reasons }
    }
    const guardEnabled = hooksRes.data?.['native-visual-ui-guard']?.enabled !== false
    if (guardEnabled === disabled) {
      addReason('hooks_state_mismatch', 'hooks.json enabled flag does not match install record.', hooksPath)
      canRepair = true
    }
  }

  const sidecarPath = join(dir, 'sidecars', 'panel', 'sidecar.json')
  if (fs.lstatSync(sidecarPath, { throwIfNoEntry: false })?.isFile()) {
    const sidecarRes = readJsonSafe(sidecarPath)
    if (!sidecarRes.ok || !isPlainObject(sidecarRes.data)) {
      addReason('invalid_sidecar_json', sidecarRes.error || 'Invalid sidecar.json.', sidecarPath)
      return { host: 'antigravity', directory: dir, detected: true, state: 'read_error', canRepair: false, version, profile: null, reasons }
    }
  }

  for (const rel of expectedAbsent) {
    const p = join(dir, rel)
    if (fs.lstatSync(p, { throwIfNoEntry: false })) {
      addReason('stale_file', 'Unexpected file present for current state: ' + rel, p)
      if (Object.prototype.hasOwnProperty.call(record.files, rel)) canRepair = true
    }
  }

  const resolvedVersion = manifest?.version || version
  if (reasons.length) {
    return { host: 'antigravity', directory: dir, detected: true, state: 'needs_repair', canRepair, version: resolvedVersion, profile: null, reasons }
  }
  return { host: 'antigravity', directory: dir, detected: true, state: disabled ? 'disabled' : 'enabled', canRepair: false, version: resolvedVersion, profile: null, reasons }
}

function inspectCodexOrDsh(host, home, env) {
  const dir = host === 'codex'
    ? resolve(env?.CODEX_HOME || join(home, '.codex'))
    : resolve(env?.DSH_HOME || join(home, '.dsh'))
  const detected = fs.existsSync(dir)
  const reasons = []
  const addReason = (code, message, file) => reasons.push(file ? { code, message, file } : { code, message })

  const receipt = readReceipt(dir, host)
  if (receipt.error) {
    addReason('invalid_receipt', receipt.error, receipt.path)
    return { host, directory: dir, detected, state: 'read_error', canRepair: false, version: null, profile: null, reasons }
  }
  const record = receipt.record
  const rulePath = join(dir, RULE_REL)
  const ruleRes = readBufSafe(rulePath)
  if (!ruleRes.ok) {
    addReason('read_error', ruleRes.error, rulePath)
    return { host, directory: dir, detected, state: 'read_error', canRepair: false, version: null, profile: null, reasons }
  }
  if (ruleRes.exists && !isValidUtf8Buffer(ruleRes.buf)) {
    addReason('invalid_utf8_rules', 'AGENTS.md is not valid UTF-8.', rulePath)
    return { host, directory: dir, detected, state: 'read_error', canRepair: false, version: null, profile: null, reasons }
  }
  const markerInfo = inspectMarkers(ruleRes.exists ? ruleRes.buf.toString('utf8') : '')

  if (!record) {
    if (markerInfo.state === 'damaged') {
      addReason('damaged_markers', 'Damaged native-visual-ui markers found in AGENTS.md without install record.', rulePath)
      return { host, directory: dir, detected, state: 'needs_repair', canRepair: false, version: null, profile: null, reasons }
    }
    if (markerInfo.state === 'valid') {
      addReason('untracked_markers', 'Managed rule block found in AGENTS.md without install record.', rulePath)
      return { host, directory: dir, detected, state: 'needs_repair', canRepair: false, version: null, profile: null, reasons }
    }
    return { host, directory: dir, detected, state: 'not_installed', canRepair: false, version: null, profile: null, reasons }
  }

  const disabled = record.disabled === true
  const version = typeof record.version === 'string' ? record.version : null
  const profile = typeof record.profile === 'string' ? record.profile : null
  let canRepair = false
  let markersDamaged = false

  if (markerInfo.state === 'damaged') {
    addReason('damaged_markers', 'AGENTS.md markers are damaged or not on exclusive lines.', rulePath)
    markersDamaged = true
  } else if (!disabled && (markerInfo.state !== 'valid' || markerInfo.emptyBody)) {
    addReason('missing_rules', 'Managed rule block is missing or empty in AGENTS.md.', rulePath)
    canRepair = true
  } else if (disabled && markerInfo.state === 'valid') {
    addReason('stale_rules', 'Active rule block still present in AGENTS.md while disabled.', rulePath)
    canRepair = true
  }

  const activeSkillPath = join(dir, SKILL_REL)
  const parkedSkillPath = join(dir, SKILL_REL + '.disabled')
  const activeSkillStat = fs.lstatSync(activeSkillPath, { throwIfNoEntry: false })
  const parkedSkillStat = fs.lstatSync(parkedSkillPath, { throwIfNoEntry: false })
  if (!disabled) {
    if (!activeSkillStat || !activeSkillStat.isFile() || activeSkillStat.size === 0) {
      addReason('missing_skill', 'Missing required skill file: ' + SKILL_REL, activeSkillPath)
      canRepair = true
    }
    if (parkedSkillStat) {
      addReason('stale_disabled_skill', 'Unexpected .disabled skill file present while enabled.', parkedSkillPath)
      if (Object.prototype.hasOwnProperty.call(record.files, SKILL_REL + '.disabled')) canRepair = true
    }
  } else {
    if (activeSkillStat) {
      addReason('stale_active_skill', 'Active skill file still present while disabled.', activeSkillPath)
      if (Object.prototype.hasOwnProperty.call(record.files, SKILL_REL)) canRepair = true
    }
    if (!parkedSkillStat || !parkedSkillStat.isFile() || parkedSkillStat.size === 0) {
      addReason('missing_disabled_skill', 'Missing parked .disabled skill file.', parkedSkillPath)
      canRepair = true
    }
  }

  if (host === 'codex') {
    if (reasons.length) {
      return { host, directory: dir, detected, state: 'needs_repair', canRepair: !markersDamaged && canRepair, version, profile: null, reasons }
    }
    return { host, directory: dir, detected, state: disabled ? 'disabled' : 'enabled', canRepair: false, version, profile: null, reasons }
  }

  // DeepSeek Harness (dsh) profile & chat extension verification.
  let resolvedProfile = profile
  let profileInfo
  try {
    resolvedProfile = resolveDshProfile(dir, record, env)
    profileInfo = inspectDshProfile(dir, resolvedProfile)
  } catch (err) {
    addReason('read_error', err?.message || String(err))
    return { host, directory: dir, detected, state: 'read_error', canRepair: false, version, profile: resolvedProfile, reasons }
  }

  if (profileInfo.exists && profileInfo.parseError) {
    addReason('invalid_profile_json', 'Cannot parse Harness profile JSON: ' + profileInfo.parseError, profileInfo.file)
    return { host, directory: dir, detected, state: 'read_error', canRepair: false, version, profile: resolvedProfile, reasons }
  }

  const clientStatuses = DSH_CLIENT_FILES.map(f => {
    const p = join(dir, profileInfo.prefix, f)
    const st = fs.lstatSync(p, { throwIfNoEntry: false })
    return { name: f, path: p, ok: Boolean(st && st.isFile() && st.size > 0) }
  })
  const allClientFilesOk = clientStatuses.every(c => c.ok)
  const anyClientFilePresent = clientStatuses.some(c => c.ok)

  if (disabled) {
    if (profileInfo.exists && profileInfo.bundleRegistered) {
      addReason('stale_bundle_registration', 'dsh bundle is still registered in profile while disabled.', profileInfo.file)
      canRepair = true
    }
    if (!profileInfo.exists && anyClientFilePresent) {
      addReason('orphan_client_files', 'Orphan dsh client files exist without profile package.json.', join(dir, profileInfo.prefix))
      canRepair = true
    }
    if (reasons.length) {
      return { host, directory: dir, detected, state: 'needs_repair', canRepair: !markersDamaged && canRepair, version, profile: resolvedProfile, reasons }
    }
    return { host, directory: dir, detected, state: 'disabled', canRepair: false, version, profile: resolvedProfile, reasons }
  }

  if (reasons.length) {
    return { host, directory: dir, detected, state: 'needs_repair', canRepair: !markersDamaged && canRepair, version, profile: resolvedProfile, reasons }
  }

  if (!profileInfo.exists) {
    if (anyClientFilePresent) {
      addReason('orphan_client_files', 'Orphan dsh client files exist without profile package.json.', join(dir, profileInfo.prefix))
      return { host, directory: dir, detected, state: 'needs_repair', canRepair: true, version, profile: resolvedProfile, reasons }
    }
    if (record.profile) {
      addReason('missing_profile', 'Previously configured Harness profile "' + record.profile + '" is missing; rules remain active.', profileInfo.file)
      return { host, directory: dir, detected, state: 'needs_repair', canRepair: false, version, profile: record.profile, reasons }
    }
    addReason('rules_only', 'Rules and skill installed; no Harness profile detected for inline chat extension.', profileInfo.file)
    return { host, directory: dir, detected, state: 'rules_only', canRepair: false, version, profile: null, reasons }
  }

  if (!profileInfo.hasBundlesArray || !profileInfo.hasWebApp) {
    if (record.profile) {
      addReason('incompatible_profile', 'Harness profile "' + record.profile + '" does not include ' + WEB_APP + '.', profileInfo.file)
      return { host, directory: dir, detected, state: 'needs_repair', canRepair: false, version, profile: record.profile, reasons }
    }
    addReason('rules_only', 'Rules and skill installed; Harness profile lacks ' + WEB_APP + '.', profileInfo.file)
    return { host, directory: dir, detected, state: 'rules_only', canRepair: false, version, profile: null, reasons }
  }

  if (!record.profile && !profileInfo.bundleRegistered && !anyClientFilePresent) {
    addReason('rules_only_profile_ready', 'Rules installed; compatible Harness profile "' + resolvedProfile + '" is ready to complete extension install.', profileInfo.file)
    return { host, directory: dir, detected, state: 'rules_only', canRepair: true, version, profile: resolvedProfile, reasons }
  }

  if (!profileInfo.bundleRegistered) {
    addReason('missing_bundle_registration', 'dsh-native-visual-ui is not registered in dsh.profile.bundles.', profileInfo.file)
    canRepair = true
  } else if (profileInfo.bundleCount > 1) {
    addReason('duplicate_bundle_registration', 'dsh-native-visual-ui appears ' + profileInfo.bundleCount + ' times in dsh.profile.bundles.', profileInfo.file)
    canRepair = true
  }
  if (!allClientFilesOk) {
    const missing = clientStatuses.filter(c => !c.ok).map(c => c.name).join(', ')
    addReason('missing_client_files', 'Missing dsh chat extension files: ' + missing, join(dir, profileInfo.prefix))
    canRepair = true
  }

  if (reasons.length) {
    return { host, directory: dir, detected, state: 'needs_repair', canRepair, version, profile: resolvedProfile, reasons }
  }
  return { host, directory: dir, detected, state: 'enabled', canRepair: false, version, profile: resolvedProfile, reasons }
}

export function inspectAllHosts(env = process.env) {
  const home = resolve(env?.USERPROFILE || env?.HOME || homedir())
  return [
    inspectAntigravity(home),
    inspectCodexOrDsh('codex', home, env),
    inspectCodexOrDsh('dsh', home, env)
  ]
}
