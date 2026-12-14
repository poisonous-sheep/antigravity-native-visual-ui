// Native Visual UI installer. This file also runs standalone on stdin (ASCII for PS 5.1).
import * as fs from 'node:fs'
import { delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'

const base = 'https://raw.githubusercontent.com/poisonous-sheep/antigravity-native-visual-ui/main'
const repoSlug = 'poisonous-sheep/antigravity-native-visual-ui'
const installerVersion = '1.3.4'
const schemaVersion = 2
const name = 'native-visual-ui'
const skill = 'skills/native-visual-ui/SKILL.md'
const rule = 'AGENTS.md'
const hosts = ['antigravity', 'codex', 'dsh']
const bundle = 'dsh-native-visual-ui'
const webApp = '@deepseek-ai/dsh-web-app'
const client = 'adapters/dsh/client/'
const clientFiles = ['client.js', 'index.js', 'cordis.patch.yml', 'package.json']
const templates = [
  'architecture-diff.html',
  'comparison-matrix.html',
  'execution-dag.html',
  'math-function.html',
  'pipeline-timeline.html',
  'state-machine.html'
]
const agRuntimeFiles = [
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
const begin = '<!-- native-visual-ui:begin -->'
const end = '<!-- native-visual-ui:end -->'
const remote = process.argv[1] === '-'
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const samePath = (a, b) => process.platform === 'win32'
  ? resolve(a).toLowerCase() === resolve(b).toLowerCase()
  : resolve(a) === resolve(b)

export function filesFor(host) {
  if (host === 'antigravity') {
    return [
      'plugin.json', 'README.md', 'assets/logo.svg', 'rules/AGENTS.md', skill,
      ...agRuntimeFiles,
      ...templates.map(t => 'skills/native-visual-ui/templates/' + t)
    ]
  }
  const files = [
    'adapters/' + host + '/AGENTS.md',
    'adapters/' + host + '/' + skill,
    ...templates.map(t => 'adapters/' + host + '/skills/native-visual-ui/templates/' + t)
  ]
  if (host === 'dsh') files.push(...clientFiles.map(f => client + f))
  return files
}

function options(args) {
  let target, action, json = false, restoreDir = null
  const usage = 'Usage: --target auto|all|antigravity|codex|dsh [--enable | --disable | --uninstall | --status | --diagnose | --repair | --restore <dir>] [--json]'
  const list = [...args]
  while (list.length) {
    const raw = list.shift()
    const arg = raw.toLowerCase()
    if (/^--?(uninstall|enable|disable|status|diagnose|repair)$/.test(arg) || arg === '-u') {
      if (action) throw Error(usage)
      action = arg === '-u' ? 'uninstall' : arg.replace(/^-+/, '')
    } else if (arg === '--restore' || arg === '-restore') {
      if (action) throw Error(usage)
      action = 'restore'
      restoreDir = list.shift()
      if (!restoreDir) throw Error(usage)
    } else if (arg.startsWith('--restore=')) {
      if (action) throw Error(usage)
      action = 'restore'
      restoreDir = raw.slice(10)
      if (!restoreDir) throw Error(usage)
    } else if (arg === '--json' || arg === '-json') {
      json = true
    } else if (['-target', '--target'].includes(arg)) {
      if (!list.length) throw Error(usage)
      target = list.shift().toLowerCase()
    } else if (arg.startsWith('--target=')) {
      target = arg.slice(9)
      if (!target) throw Error(usage)
    } else {
      throw Error(usage)
    }
  }
  if (target === undefined) target = (action === 'status' || action === 'diagnose') ? 'all' : 'auto'
  if (!['auto', 'all', ...hosts].includes(target)) throw Error(usage)
  return { target, action, uninstall: action === 'uninstall', json, restoreDir }
}

function onPath(command) {
  const ext = process.platform === 'win32' ? ['.exe', '.cmd', '.ps1'] : ['']
  return (process.env.PATH || '').split(delimiter).filter(Boolean).some(dir =>
    ext.some(suffix => {
      try { return Boolean(fs.statSync(join(dir, command + suffix), { throwIfNoEntry: false })?.isFile()) }
      catch { return false }
    }))
}

function locations(home, env) {
  const gemini = join(home, '.gemini')
  const plugins = join(gemini, 'config', 'plugins')
  const codex = resolve(env.CODEX_HOME || join(home, '.codex'))
  const dsh = resolve(env.DSH_HOME || join(home, '.dsh'))
  return {
    antigravity: {
      dir: join(plugins, name),
      detected: [plugins, join(gemini, 'bin', 'agy'), join(gemini, 'bin', 'agy.exe')].some(fs.existsSync) || onPath('agy')
    },
    codex: { dir: codex, detected: fs.existsSync(codex) || onPath('codex') },
    dsh: {
      dir: dsh,
      detected: ['profiles', 'skills', 'AGENTS.md', 'dsh-runtimes'].some(p => fs.existsSync(join(dsh, p)))
    }
  }
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v)
}

function isValidUtf8Buffer(buf) {
  const text = buf.toString('utf8')
  return !text.includes('\0') && Buffer.from(text, 'utf8').equals(buf)
}

function parseSemver(v) {
  if (typeof v !== 'string') return null
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v)
  if (!m) return null
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) }
}

// Strict exclusive-line marker inspection.
export function inspectMarkers(original) {
  const count = marker => original.split(marker).length - 1
  const a = original.indexOf(begin)
  const b = original.indexOf(end)
  if (a < 0 && b < 0) return { state: 'absent', a: -1, b: -1, emptyBody: false }
  const beginStartOk = a === 0 || original[a - 1] === '\n' || (a === 1 && original[0] === '\uFEFF')
  const beginEndOk = a >= 0 && /^\r?\n/.test(original.slice(a + begin.length))
  const endStartOk = b > 0 && original[b - 1] === '\n'
  const endEndOk = b >= 0 && /^(?:\r?\n|$)/.test(original.slice(b + end.length))
  if (count(begin) !== 1 || count(end) !== 1 || b <= a || !beginStartOk || !beginEndOk || !endStartOk || !endEndOk) {
    return { state: 'damaged', a, b, emptyBody: false }
  }
  const bodyStart = a + begin.length + (original[a + begin.length] === '\r' ? 2 : 1)
  const inner = original.slice(bodyStart, b)
  return { state: 'valid', a, b, emptyBody: inner.trim().length === 0 }
}

// Treat the surrounding text as user-owned, including BOM and trailing whitespace.
// Require both markers to occupy their own exclusive lines.
export function merge(original, body) {
  const eol = original.includes('\r\n') ? '\r\n' : '\n'
  const info = inspectMarkers(original)
  const block = body == null ? '' : [begin, body.trim().replace(/\r?\n/g, eol), end, ''].join(eol)
  if (info.state === 'absent') return original + (block ? eol + block : '')
  if (info.state !== 'valid') {
    throw Error('Ambiguous native-visual-ui markers in AGENTS.md. No changes made.')
  }
  const before = original.slice(0, info.a)
  const after = original.slice(info.b + end.length).replace(/^\r?\n/, '')
  if (block) return before + block + after
  const prefix = before.replace(/\r?\n$/, '')
  const sep = prefix && prefix !== '\uFEFF' && after && !prefix.endsWith('\n') ? eol : ''
  return prefix + sep + after
}

// Minimal RFC-8259 JSON parser recording exact character spans for lossless path patching.
function parseJsonAst(text) {
  let i = text.startsWith('\uFEFF') ? 1 : 0
  const len = text.length
  const ws = () => {
    while (i < len && (text[i] === ' ' || text[i] === '\t' || text[i] === '\r' || text[i] === '\n')) i++
  }
  function readString() {
    const start = i
    if (text[i] !== '"') throw SyntaxError('Expected string at ' + i)
    i++
    while (i < len) {
      const ch = text[i]
      if (ch === '\\') {
        i += 2
        continue
      }
      if (ch === '"') {
        i++
        return { type: 'string', start, end: i, value: JSON.parse(text.slice(start, i)) }
      }
      if (ch.charCodeAt(0) < 0x20) throw SyntaxError('Control character in string at ' + i)
      i++
    }
    throw SyntaxError('Unterminated string at ' + start)
  }
  function readNumber() {
    const start = i
    const m = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(i))
    if (!m) throw SyntaxError('Invalid number at ' + i)
    i += m[0].length
    return { type: 'number', start, end: i, value: Number(m[0]) }
  }
  function readArray() {
    const start = i
    i++
    ws()
    const elements = []
    if (text[i] === ']') {
      i++
      return { type: 'array', start, end: i, elements }
    }
    while (i < len) {
      ws()
      elements.push(readValue())
      ws()
      if (text[i] === ',') { i++; continue }
      if (text[i] === ']') { i++; return { type: 'array', start, end: i, elements } }
      throw SyntaxError('Expected , or ] at ' + i)
    }
    throw SyntaxError('Unterminated array at ' + start)
  }
  function readObject() {
    const start = i
    i++
    ws()
    const entries = []
    const seen = new Set()
    let duplicateKeys = false
    if (text[i] === '}') {
      i++
      return { type: 'object', start, end: i, entries, duplicateKeys }
    }
    while (i < len) {
      ws()
      const key = readString()
      if (seen.has(key.value)) duplicateKeys = true
      seen.add(key.value)
      ws()
      if (text[i] !== ':') throw SyntaxError('Expected : at ' + i)
      i++
      ws()
      const value = readValue()
      entries.push({ key: key.value, keyNode: key, value })
      ws()
      if (text[i] === ',') { i++; continue }
      if (text[i] === '}') { i++; return { type: 'object', start, end: i, entries, duplicateKeys } }
      throw SyntaxError('Expected , or } at ' + i)
    }
    throw SyntaxError('Unterminated object at ' + start)
  }
  function readValue() {
    ws()
    if (i >= len) throw SyntaxError('Unexpected end of JSON')
    const ch = text[i]
    if (ch === '{') return readObject()
    if (ch === '[') return readArray()
    if (ch === '"') return readString()
    if (ch === '-' || (ch >= '0' && ch <= '9')) return readNumber()
    if (text.startsWith('true', i)) { const s = i; i += 4; return { type: 'boolean', start: s, end: i, value: true } }
    if (text.startsWith('false', i)) { const s = i; i += 5; return { type: 'boolean', start: s, end: i, value: false } }
    if (text.startsWith('null', i)) { const s = i; i += 4; return { type: 'null', start: s, end: i, value: null } }
    throw SyntaxError('Unexpected token at ' + i)
  }
  const root = readValue()
  ws()
  if (i !== len) throw SyntaxError('Unexpected trailing content at ' + i)
  return root
}

function findJsonPath(root, pathKeys) {
  let node = root
  for (const key of pathKeys) {
    if (!node || node.type !== 'object') return null
    const matches = node.entries.filter(entry => entry.key === key)
    if (matches.length > 1) throw Error('Ambiguous duplicate JSON key "' + key + '" along path ' + pathKeys.join('.'))
    if (matches.length === 0) return null
    node = matches[0].value
  }
  return node
}

export function patchDshBundles(original, targetBundle, enable) {
  const ast = parseJsonAst(original)
  const arr = findJsonPath(ast, ['dsh', 'profile', 'bundles'])
  if (!arr || arr.type !== 'array') throw Error('Missing dsh.profile.bundles array')
  const stripped = original.replace(/^\uFEFF/, '')
  const config = JSON.parse(stripped)
  const list = config.dsh.profile.bundles
  const matches = []
  for (let idx = 0; idx < arr.elements.length; idx++) {
    if (arr.elements[idx].type === 'string' && arr.elements[idx].value === targetBundle) matches.push(idx)
  }
  let next = original
  let expected
  if (enable) {
    if (matches.length === 1) return original
    if (matches.length > 1) {
      // Deduplicate: keep the first match and remove extra duplicates.
      const removeIndices = matches.slice(1)
      next = removeArrayElements(original, arr, removeIndices)
      let keptFirst = false
      expected = list.filter(v => {
        if (v !== targetBundle) return true
        if (keptFirst) return false
        keptFirst = true
        return true
      })
    } else {
      expected = [...list, targetBundle]
      const elems = arr.elements
      if (elems.length === 0) {
        next = original.slice(0, arr.start) + '[' + JSON.stringify(targetBundle) + ']' + original.slice(arr.end)
      } else {
        const last = elems[elems.length - 1]
        let sep
        if (elems.length >= 2) {
          sep = original.slice(elems[elems.length - 2].end, elems[elems.length - 1].start)
        } else {
          const lead = original.slice(arr.start + 1, elems[0].start)
          sep = lead.length ? ',' + lead : ','
        }
        next = original.slice(0, last.end) + sep + JSON.stringify(targetBundle) + original.slice(last.end)
      }
    }
  } else {
    if (matches.length === 0) return original
    expected = list.filter(v => v !== targetBundle)
    if (matches.length === arr.elements.length) {
      next = original.slice(0, arr.start) + '[]' + original.slice(arr.end)
    } else {
      next = removeArrayElements(original, arr, matches)
    }
  }
  config.dsh.profile.bundles = expected
  const parsedNext = JSON.parse(next.replace(/^\uFEFF/, ''))
  if (JSON.stringify(parsedNext) !== JSON.stringify(config)) {
    throw Error('Ambiguous bundle list left intact')
  }
  return next
}

function removeArrayElements(original, arr, indices) {
  let next = original
  const remaining = arr.elements.map(e => ({ start: e.start, end: e.end }))
  const sorted = [...indices].sort((a, b) => b - a)
  for (const idx of sorted) {
    let cutStart, cutEnd
    if (idx > 0) {
      cutStart = remaining[idx - 1].end
      cutEnd = remaining[idx].end
    } else {
      cutStart = remaining[0].start
      cutEnd = remaining[1].start
    }
    const cutLen = cutEnd - cutStart
    next = next.slice(0, cutStart) + next.slice(cutEnd)
    remaining.splice(idx, 1)
    for (let j = idx; j < remaining.length; j++) {
      remaining[j].start -= cutLen
      remaining[j].end -= cutLen
    }
  }
  return next
}

async function readSource(file) {
  if (!remote) return fs.readFileSync(new URL('../' + file, import.meta.url))
  const res = await fetch(base + '/' + file, { signal: AbortSignal.timeout(30000) })
  if (!res.ok) throw Error(file + ' returned HTTP ' + res.status)
  const contentType = res.headers?.get?.('content-type') || ''
  if (/text\/html/i.test(contentType)) throw Error('Unexpected HTML response for ' + file)
  return Buffer.from(await res.arrayBuffer())
}

// Validate fetched payloads before planning or writing any file.
export function validatePayload(selected, sources) {
  const maxBytes = 2 * 1024 * 1024
  const seenVersions = new Map()
  const installerMajor = parseSemver(installerVersion).major
  for (const host of selected) {
    for (const file of filesFor(host)) {
      const data = sources.get(file)
      if (!Buffer.isBuffer(data) || !data.length || data.length > maxBytes) {
        throw Error('Invalid or empty payload: ' + file)
      }
      if (!isValidUtf8Buffer(data)) throw Error('Invalid UTF-8 payload: ' + file)
      const text = data.toString('utf8')
      const isTemplateHtml = file.endsWith('.html') && (file.includes('/templates/') || file === 'sidecars/panel/index.html')
      if (!isTemplateHtml && /^\s*<(?:html|!doctype|head|body)\b/i.test(text)) {
        throw Error('Invalid HTML payload: ' + file)
      }
      if (file === 'plugin.json') {
        let manifest
        try { manifest = JSON.parse(text.replace(/^\uFEFF/, '')) }
        catch (e) { throw Error('Invalid JSON in plugin.json: ' + e.message) }
        if (!isPlainObject(manifest)) throw Error('Invalid plugin.json: expected JSON object')
        if (manifest.name !== name) throw Error('Invalid plugin.json name: ' + String(manifest.name))
        const ver = parseSemver(manifest.version)
        if (!ver) throw Error('Invalid plugin.json version: ' + String(manifest.version))
        if (ver.major !== installerMajor) {
          throw Error('Incompatible plugin.json major version ' + manifest.version + ' (installer supports ' + installerMajor + '.x)')
        }
        if (typeof manifest.displayName !== 'string' || !manifest.displayName.trim()) {
          throw Error('Missing displayName in plugin.json')
        }
        if (typeof manifest.description !== 'string' || manifest.description.trim().length < 10) {
          throw Error('Invalid description in plugin.json')
        }
        if (manifest.logo !== 'assets/logo.svg') throw Error('Invalid logo in plugin.json')
        if (typeof manifest.repository !== 'string' || !manifest.repository.includes(repoSlug)) {
          throw Error('Invalid repository in plugin.json')
        }
        if (!Array.isArray(manifest.suggestedPrompts) || !manifest.suggestedPrompts.length ||
            !manifest.suggestedPrompts.every(s => typeof s === 'string' && s.trim())) {
          throw Error('Invalid suggestedPrompts in plugin.json')
        }
        if (manifest.disabled === true) throw Error('Source plugin.json cannot default to disabled')
        seenVersions.set(file, manifest.version)
      } else if (file === client + 'package.json') {
        let pkg
        try { pkg = JSON.parse(text.replace(/^\uFEFF/, '')) }
        catch (e) { throw Error('Invalid JSON in ' + file + ': ' + e.message) }
        if (!isPlainObject(pkg)) throw Error('Invalid ' + file + ': expected JSON object')
        if (pkg.name !== bundle) throw Error('Invalid dsh package name: ' + String(pkg.name))
        const ver = parseSemver(pkg.version)
        if (!ver) throw Error('Invalid dsh package version: ' + String(pkg.version))
        if (ver.major !== installerMajor) {
          throw Error('Incompatible dsh package major version ' + pkg.version + ' (installer supports ' + installerMajor + '.x)')
        }
        if (pkg.main !== './index.js') throw Error('Invalid dsh package main entry')
        if (pkg.exports?.['./client'] !== './client.js') throw Error('Invalid dsh package client export')
        if (pkg.dsh?.client?.platform !== 'web') throw Error('Invalid dsh client platform')
        if (pkg.dsh?.bundle?.patch !== './cordis.patch.yml') throw Error('Invalid dsh bundle patch path')
        seenVersions.set(file, pkg.version)
      } else if (file === client + 'cordis.patch.yml') {
        if (!text.includes('id: ' + bundle) || !text.includes('name: ' + bundle)) {
          throw Error('Invalid cordis.patch.yml payload')
        }
      } else if (file === client + 'index.js') {
        if (!text.includes(bundle) || !text.includes('apply')) {
          throw Error('Invalid dsh index.js payload')
        }
      } else if (file === client + 'client.js') {
        for (const token of ['__ModuleLoader__', bundle, 'conversation.chat.turnTail', 'VISUAL_META', 'allow-scripts']) {
          if (!text.includes(token)) throw Error('Invalid dsh client.js payload: missing ' + token)
        }
        if (/allow-same-origin|allow-popups/.test(text)) {
          throw Error('Unsafe sandbox directive in dsh client.js payload')
        }
      } else if (file === 'assets/logo.svg') {
        if (!/<svg\b[^>]*viewBox="0 0 128 128"/.test(text) || !text.includes('</svg>')) {
          throw Error('Invalid logo.svg payload')
        }
      } else if (file === 'hooks.json') {
        let hooksCfg
        try { hooksCfg = JSON.parse(text.replace(/^\uFEFF/, '')) }
        catch (e) { throw Error('Invalid JSON in hooks.json: ' + e.message) }
        if (!isPlainObject(hooksCfg) || !isPlainObject(hooksCfg['native-visual-ui-guard'])) {
          throw Error('Invalid hooks.json: missing native-visual-ui-guard entry')
        }
      } else if (file === 'sidecars/panel/sidecar.json') {
        let sc
        try { sc = JSON.parse(text.replace(/^\uFEFF/, '')) }
        catch (e) { throw Error('Invalid JSON in sidecar.json: ' + e.message) }
        if (!isPlainObject(sc) || sc.has_web_ui !== true || !Array.isArray(sc.ui_config?.views)) {
          throw Error('Invalid sidecar.json payload')
        }
      } else if (file === 'sidecars/panel/index.html') {
        if (!text.includes('__NVU_CSRF_TOKEN__') || !text.includes('Native Visual UI')) {
          throw Error('Invalid sidecars/panel/index.html payload')
        }
      } else if (file.includes('/templates/') && file.endsWith('.html')) {
        if (!text.includes('VISUAL_META') || !text.includes('<svg')) {
          throw Error('Invalid template HTML payload: ' + file)
        }
      } else if (file === 'README.md') {
        if (!text.includes('Native Visual UI')) throw Error('Invalid README.md payload')
      } else if (file.endsWith('AGENTS.md')) {
        if (data.length >= 24000) throw Error('Rule file exceeds 24 KB limit: ' + file)
        if (/^\s*---/.test(text)) throw Error('Rule file cannot have YAML frontmatter: ' + file)
        if (text.includes(begin) || text.includes(end)) {
          throw Error('Rule payload cannot embed installer markers: ' + file)
        }
        for (const token of ['Native Visual UI', 'VISUAL_META', 'initialState']) {
          if (!text.includes(token)) throw Error('Invalid rule payload (' + file + '): missing ' + token)
        }
        if (host === 'antigravity') {
          if (!text.includes('generative_ui') || !text.includes('<agent-embed')) {
            throw Error('Invalid Antigravity rule payload: ' + file)
          }
        } else {
          const expectedHost = host === 'codex' ? 'Codex' : 'DeepSeek Harness'
          if (!text.includes(expectedHost) || /<agent-embed|generative_ui/.test(text)) {
            throw Error('Invalid ' + host + ' rule payload: ' + file)
          }
        }
      } else if (file.endsWith('SKILL.md')) {
        const header = /^---\r?\nname: native-visual-ui\r?\ndescription: ("[^\r\n]+")\r?\n---\r?\n/.exec(text)
        if (!header) throw Error('Invalid SKILL.md frontmatter: ' + file)
        let desc
        try { desc = JSON.parse(header[1]) } catch { throw Error('Invalid SKILL.md description: ' + file) }
        if (typeof desc !== 'string' || desc.trim().length < 10) throw Error('Short SKILL.md description: ' + file)
        for (const token of ['# Native Visual UI', 'VISUAL_META', 'initialState']) {
          if (!text.includes(token)) throw Error('Invalid SKILL.md payload (' + file + '): missing ' + token)
        }
        if (host !== 'antigravity') {
          const expectedHost = host === 'codex' ? 'Codex' : 'DeepSeek Harness'
          if (!text.includes(expectedHost) || /<agent-embed|generative_ui/.test(text)) {
            throw Error('Invalid ' + host + ' SKILL.md payload: ' + file)
          }
        }
      }
    }
  }
  const versions = [...new Set(seenVersions.values())]
  if (versions.length > 1) {
    throw Error('Version mismatch across fetched manifests: ' + [...seenVersions.entries()].map(([k, v]) => k + '=' + v).join(', '))
  }
  return versions[0] || installerVersion
}

function readCurrent(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile()) throw Error('Expected regular file: ' + file)
  return fs.readFileSync(file)
}

function guardParents(file, dir) {
  const rootDir = resolve(dir)
  const targetFile = resolve(file)
  const rel = relative(rootDir, targetFile)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw Error('Path escapes target directory: ' + file)
  }
  for (let p = dirname(targetFile); ; p = dirname(p)) {
    const stat = fs.lstatSync(p, { throwIfNoEntry: false })
    if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) {
      throw Error('Unsafe directory or symlink: ' + p)
    }
    if (samePath(p, rootDir) || samePath(p, dirname(p))) return
  }
}

function checkLegacyAntigravity(dir, previous) {
  if (previous) return { eligible: false, reason: 'has_receipt' }
  const manifestPath = join(dir, 'plugin.json')
  guardParents(manifestPath, dir)
  const raw = readCurrent(manifestPath)
  if (!raw) return { eligible: false, reason: 'no_manifest' }
  if (!isValidUtf8Buffer(raw)) return { eligible: false, reason: 'invalid_utf8' }
  let manifest
  try { manifest = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, '')) }
  catch { return { eligible: false, reason: 'invalid_json' } }
  if (!isPlainObject(manifest) || manifest.name !== name) {
    return { eligible: false, reason: 'different_plugin' }
  }
  if (typeof manifest.version !== 'string' || !/^1\.(?:0|1)\.\d+$/.test(manifest.version)) {
    return { eligible: false, reason: 'unsupported_version', version: manifest.version }
  }
  if (manifest.repository !== undefined) {
    const repoVal = typeof manifest.repository === 'string' ? manifest.repository : manifest.repository?.url
    if (typeof repoVal !== 'string' || !repoVal.includes(repoSlug)) {
      return { eligible: false, reason: 'different_origin', version: manifest.version }
    }
  }
  if (manifest.homepage !== undefined) {
    if (typeof manifest.homepage !== 'string' || !manifest.homepage.includes(repoSlug)) {
      return { eligible: false, reason: 'different_origin', version: manifest.version }
    }
  }
  if (manifest.author !== undefined) {
    const authorName = typeof manifest.author === 'string' ? manifest.author : manifest.author?.name
    if (authorName !== 'poisonous-sheep') {
      return { eligible: false, reason: 'different_origin', version: manifest.version }
    }
  }
  for (const parked of ['rules/AGENTS.md.disabled', skill + '.disabled']) {
    if (fs.lstatSync(join(dir, parked), { throwIfNoEntry: false })) {
      return { eligible: false, reason: 'unmanaged_disabled_file', version: manifest.version }
    }
  }
  return { eligible: true, version: manifest.version }
}

function resolveDshProfile(dir, record, env) {
  if (record?.profile) {
    if (!['web', 'desktop'].includes(record.profile)) throw Error('Unsupported Harness profile in record: ' + record.profile)
    return { profile: record.profile, fromRecord: true }
  }
  const explicit = env.NVU_DSH_PROFILE
  if (explicit) {
    if (!['web', 'desktop'].includes(explicit)) throw Error('Unsupported Harness profile: ' + explicit)
    return { profile: explicit, fromRecord: false }
  }
  if (fs.lstatSync(join(dir, 'profiles', 'desktop', 'package.json'), { throwIfNoEntry: false })) {
    return { profile: 'desktop', fromRecord: false }
  }
  if (fs.lstatSync(join(dir, 'profiles', 'web', 'package.json'), { throwIfNoEntry: false })) {
    return { profile: 'web', fromRecord: false }
  }
  return { profile: 'desktop', fromRecord: false }
}

function inspectDshProfile(dir, profile) {
  const baseRel = 'profiles/' + profile + '/'
  const file = join(dir, baseRel, 'package.json')
  const prefix = baseRel + 'node_modules/' + bundle + '/'
  guardParents(file, dir)
  const old = readCurrent(file)
  if (!old) return { exists: false, file, prefix, profile }
  if (!isValidUtf8Buffer(old)) {
    return { exists: true, parseError: 'File is not valid UTF-8', file, prefix, profile }
  }
  const original = old.toString('utf8')
  let config
  try { config = JSON.parse(original.replace(/^\uFEFF/, '')) }
  catch (e) { return { exists: true, parseError: e.message, file, prefix, profile } }
  if (!isPlainObject(config)) {
    return { exists: true, parseError: 'Root JSON value must be an object', file, prefix, profile }
  }
  const bundles = config.dsh?.profile?.bundles
  const hasBundlesArray = Array.isArray(bundles)
  const hasWebApp = hasBundlesArray && bundles.includes(webApp)
  const bundleCount = hasBundlesArray ? bundles.filter(v => v === bundle).length : 0
  return {
    exists: true,
    parseError: null,
    file,
    prefix,
    profile,
    old,
    original,
    config,
    hasBundlesArray,
    bundles: hasBundlesArray ? bundles : null,
    hasWebApp,
    bundleCount,
    bundleRegistered: bundleCount > 0
  }
}

// Only change the selected profile's bundle list. Never modify the code-tools setting.
function planClient(dir, record, { wantExtension, uninstall, repair }, schedule, warnings, env) {
  const { profile } = resolveDshProfile(dir, record, env)
  const info = inspectDshProfile(dir, profile)
  const prefix = info.prefix

  if (!wantExtension) {
    // Cleanup/disable path: decoupled from enable preconditions (does not require dsh-web-app).
    if (!record.profile) {
      if (!uninstall) record.extensionState = 'rules_only'
      return { prefix: null, writeClientFiles: false, deleteClientFiles: false, cleanTrackedOrphans: false }
    }
    if (!info.exists) {
      if (!uninstall) record.extensionState = 'missing_profile'
      warnings.push({
        code: 'missing_profile',
        file: info.file,
        message: 'Harness profile "' + profile + '" is missing during cleanup: ' + info.file
      })
      return { prefix, writeClientFiles: false, deleteClientFiles: uninstall, cleanTrackedOrphans: false }
    }
    if (info.parseError) {
      throw Error('Cannot safely parse Harness profile JSON (' + info.file + '): ' + info.parseError +
        '. File left intact; fix JSON syntax and remove "' + bundle + '" from dsh.profile.bundles manually if present.')
    }
    if (!info.hasBundlesArray) {
      warnings.push({
        code: 'unknown_profile_config',
        file: info.file,
        message: 'Harness profile has no dsh.profile.bundles array; left intact: ' + info.file
      })
      if (!uninstall) record.extensionState = 'incompatible_profile'
      return { prefix, writeClientFiles: false, deleteClientFiles: uninstall, cleanTrackedOrphans: false }
    }
    if (info.bundleRegistered) {
      const next = patchDshBundles(info.original, bundle, false)
      schedule(info.file, info.old, Buffer.from(next, 'utf8'))
    }
    if (!uninstall) record.extensionState = info.hasWebApp ? 'disabled' : 'incompatible_profile'
    // Keep existing tracked client files parked when disabled (never recreate in missing profile).
    const hasTrackedClient = clientFiles.some(f => Object.prototype.hasOwnProperty.call(record.files, prefix + f))
    return {
      prefix,
      writeClientFiles: !uninstall && info.hasWebApp && hasTrackedClient,
      deleteClientFiles: uninstall,
      cleanTrackedOrphans: false
    }
  }

  // Enable / install / repair-while-enabled path.
  if (!info.exists) {
    if (record.profile) {
      record.extensionState = 'missing_profile'
      warnings.push({
        code: 'missing_profile',
        file: info.file,
        message: 'Harness profile "' + profile + '" is missing (' + info.file + '). Rules remain active (needs repair); no orphan extension files created.'
      })
    } else {
      record.extensionState = 'rules_only'
      warnings.push({
        code: 'rules_only',
        file: info.file,
        message: 'Rules only. Initialize Harness Desktop, then run the installer again for inline previews.'
      })
    }
    return { prefix, writeClientFiles: false, deleteClientFiles: false, cleanTrackedOrphans: Boolean(repair && record.profile) }
  }
  if (info.parseError) {
    throw Error('Cannot safely parse Harness profile JSON (' + info.file + '): ' + info.parseError +
      '. File left intact; fix JSON syntax before installing.')
  }
  if (!info.hasBundlesArray || !info.hasWebApp) {
    if (record.profile) {
      record.extensionState = 'incompatible_profile'
      warnings.push({
        code: 'incompatible_profile',
        file: info.file,
        message: 'Harness profile "' + profile + '" does not include ' + webApp + ' (' + info.file + '). Chat extension cannot be activated; rules remain active.'
      })
    } else {
      record.extensionState = 'rules_only'
      warnings.push({
        code: 'rules_only',
        file: info.file,
        message: 'Rules only. Harness profile "' + profile + '" does not include ' + webApp + '.'
      })
    }
    return { prefix, writeClientFiles: false, deleteClientFiles: false, cleanTrackedOrphans: false }
  }

  // First-time registration conflict check: do not take over existing unmanaged bundle/files.
  if (!record.profile) {
    const existingClientFile = clientFiles.some(f => fs.lstatSync(join(dir, prefix, f), { throwIfNoEntry: false }))
    if (info.bundleRegistered || info.config.dependencies?.[bundle] || existingClientFile) {
      throw Error('Existing dsh bundle left intact: ' + info.file)
    }
  }

  record.profile = profile
  record.extensionState = 'active'
  if (info.bundleCount !== 1) {
    const next = patchDshBundles(info.original, bundle, true)
    schedule(info.file, info.old, Buffer.from(next, 'utf8'))
  }
  return { prefix, writeClientFiles: true, deleteClientFiles: false, cleanTrackedOrphans: false }
}

function readReceipt(dir, host) {
  const receiptPath = join(dir, '.native-visual-ui.json')
  guardParents(receiptPath, dir)
  const raw = readCurrent(receiptPath)
  if (!raw) return { path: receiptPath, raw: null, record: null, error: null }
  if (!isValidUtf8Buffer(raw)) {
    return { path: receiptPath, raw, record: null, error: 'Install record is not valid UTF-8: ' + receiptPath }
  }
  let parsed
  try { parsed = JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, '')) }
  catch (e) { return { path: receiptPath, raw, record: null, error: 'Invalid JSON in install record (' + receiptPath + '): ' + e.message } }
  if (!isPlainObject(parsed) || parsed.host !== host || !isPlainObject(parsed.files)) {
    return { path: receiptPath, raw, record: null, error: 'Invalid install record at ' + receiptPath }
  }
  if (parsed.schemaVersion !== undefined && (
    !Number.isInteger(parsed.schemaVersion) || parsed.schemaVersion < 1 || parsed.schemaVersion > schemaVersion
  )) {
    return { path: receiptPath, raw, record: null, error: 'Unsupported install record schema version ' + parsed.schemaVersion + ' at ' + receiptPath }
  }
  return { path: receiptPath, raw, record: parsed, error: null }
}

// Read-only deep state inspection matching Windows Installer.Inspect semantics.
export function inspectHost(host, dir, env = process.env, detected = false) {
  const native = host === 'antigravity'
  const reasons = []
  const warnings = []
  const addReason = (code, message, file) => reasons.push(file ? { code, message, file } : { code, message })
  const addWarning = (code, message, file) => warnings.push(file ? { code, message, file } : { code, message })

  let receiptInfo
  try {
    receiptInfo = readReceipt(dir, host)
  } catch (e) {
    addReason('read_error', e.message, join(dir, '.native-visual-ui.json'))
    return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: false, version: null, profile: null, reasons, warnings }
  }
  if (receiptInfo.error) {
    addReason('invalid_receipt', receiptInfo.error, receiptInfo.path)
    return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: false, version: null, profile: null, reasons, warnings }
  }

  const record = receiptInfo.record

  // No install record on disk.
  if (!record) {
    if (native) {
      const legacy = checkLegacyAntigravity(dir, null)
      if (legacy.eligible) {
        addReason('legacy_untracked', 'Legacy v' + legacy.version + ' Antigravity install found without receipt; run update or repair to migrate.', join(dir, 'plugin.json'))
        return { host, dir, detected, state: 'needs_repair', canRepair: true, canUninstall: false, version: legacy.version, profile: null, reasons, warnings }
      }
      const manifestPath = join(dir, 'plugin.json')
      if (fs.lstatSync(manifestPath, { throwIfNoEntry: false })) {
        if (legacy.reason === 'invalid_json' || legacy.reason === 'invalid_utf8') {
          addReason('invalid_manifest', 'Unreadable plugin.json found without install record.', manifestPath)
          return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: false, version: null, profile: null, reasons, warnings }
        }
        if (legacy.reason === 'unsupported_version' || legacy.reason === 'different_origin' || legacy.reason === 'unmanaged_disabled_file') {
          addReason('unmanaged_conflict', 'Unmanaged Antigravity plugin (version ' + String(legacy.version || 'unknown') + ') found without install record; not managed.', manifestPath)
          return { host, dir, detected, state: 'needs_repair', canRepair: false, canUninstall: false, version: legacy.version || null, profile: null, reasons, warnings }
        }
      }
      return { host, dir, detected, state: 'not_installed', canRepair: false, canUninstall: false, version: null, profile: null, reasons, warnings }
    }

    // Codex / dsh without receipt: check AGENTS.md markers and unmanaged files.
    const rulePath = join(dir, rule)
    let ruleBuf = null
    try {
      if (fs.lstatSync(rulePath, { throwIfNoEntry: false })) {
        guardParents(rulePath, dir)
        ruleBuf = readCurrent(rulePath)
      }
    } catch (e) {
      addReason('read_error', e.message, rulePath)
      return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: false, version: null, profile: null, reasons, warnings }
    }
    if (ruleBuf) {
      if (!isValidUtf8Buffer(ruleBuf)) {
        addReason('invalid_utf8_rules', 'AGENTS.md is not valid UTF-8.', rulePath)
        return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: false, version: null, profile: null, reasons, warnings }
      }
      const markerInfo = inspectMarkers(ruleBuf.toString('utf8'))
      if (markerInfo.state === 'damaged') {
        addReason('damaged_markers', 'Damaged native-visual-ui markers found in AGENTS.md without install record.', rulePath)
        return { host, dir, detected, state: 'needs_repair', canRepair: false, canUninstall: false, version: null, profile: null, reasons, warnings }
      }
      if (markerInfo.state === 'valid') {
        addReason('untracked_markers', 'Managed rule block found in AGENTS.md without install record.', rulePath)
        return { host, dir, detected, state: 'needs_repair', canRepair: false, canUninstall: true, version: null, profile: null, reasons, warnings }
      }
    }
    for (const rel of [skill, skill + '.disabled']) {
      const p = join(dir, rel)
      if (fs.lstatSync(p, { throwIfNoEntry: false })) {
        addWarning('unmanaged_file', 'Unmanaged existing file present at target path: ' + p, p)
      }
    }
    return { host, dir, detected, state: 'not_installed', canRepair: false, canUninstall: false, version: null, profile: null, reasons, warnings }
  }

  // Valid install record exists. Verify actual disk files and host configs.
  const disabled = record.disabled === true
  const version = typeof record.version === 'string' ? record.version : null
  const profile = typeof record.profile === 'string' ? record.profile : null
  let canRepair = false

  if (native) {
    const manifestPath = join(dir, 'plugin.json')
    let manifestBuf
    try {
      guardParents(manifestPath, dir)
      manifestBuf = readCurrent(manifestPath)
    } catch (e) {
      addReason('read_error', e.message, manifestPath)
      return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: true, version, profile: null, reasons, warnings }
    }
    let manifest = null
    if (!manifestBuf) {
      addReason('missing_manifest', 'Missing plugin.json.', manifestPath)
      canRepair = true
    } else if (!isValidUtf8Buffer(manifestBuf)) {
      addReason('invalid_manifest', 'plugin.json is not valid UTF-8.', manifestPath)
      return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: true, version, profile: null, reasons, warnings }
    } else {
      try { manifest = JSON.parse(manifestBuf.toString('utf8').replace(/^\uFEFF/, '')) }
      catch (e) {
        addReason('invalid_manifest', 'Invalid JSON in plugin.json: ' + e.message, manifestPath)
        return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: true, version, profile: null, reasons, warnings }
      }
      if (!isPlainObject(manifest) || manifest.name !== name) {
        addReason('invalid_manifest', 'Unexpected plugin.json identity.', manifestPath)
        return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: true, version, profile: null, reasons, warnings }
      }
      if ((manifest.disabled === true) !== disabled) {
        addReason('manifest_state_mismatch', 'plugin.json disabled flag does not match install record.', manifestPath)
        canRepair = true
      }
    }
    const expectedPresent = disabled
      ? ['README.md', 'assets/logo.svg', 'rules/AGENTS.md.disabled', skill + '.disabled', ...agRuntimeFiles]
      : ['README.md', 'assets/logo.svg', 'rules/AGENTS.md', skill, ...agRuntimeFiles]
    const expectedAbsent = disabled
      ? ['rules/AGENTS.md', skill]
      : ['rules/AGENTS.md.disabled', skill + '.disabled']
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
      try {
        const hooksCfg = JSON.parse(readCurrent(hooksPath).toString('utf8').replace(/^\uFEFF/, ''))
        const guardEnabled = hooksCfg?.['native-visual-ui-guard']?.enabled !== false
        if (guardEnabled === disabled) {
          addReason('hooks_state_mismatch', 'hooks.json enabled flag does not match install record.', hooksPath)
          canRepair = true
        }
      } catch (e) {
        addReason('invalid_hooks_json', 'Invalid hooks.json: ' + e.message, hooksPath)
        return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: true, version, profile: null, reasons, warnings }
      }
    }
    for (const rel of expectedAbsent) {
      const p = join(dir, rel)
      if (fs.lstatSync(p, { throwIfNoEntry: false })) {
        addReason('stale_file', 'Unexpected file present for current state: ' + rel, p)
        const tracked = Object.prototype.hasOwnProperty.call(record.files, rel)
        if (tracked) canRepair = true
      }
    }
    const resolvedVersion = manifest?.version || version
    if (reasons.length) {
      return { host, dir, detected, state: 'needs_repair', canRepair, canUninstall: true, version: resolvedVersion, profile: null, reasons, warnings }
    }
    return {
      host, dir, detected,
      state: disabled ? 'disabled' : 'enabled',
      canRepair: false, canUninstall: true, version: resolvedVersion, profile: null, reasons, warnings
    }
  }

  // Codex & dsh shared checks: AGENTS.md + SKILL.md / SKILL.md.disabled.
  const rulePath = join(dir, rule)
  let ruleBuf = null
  try {
    if (fs.lstatSync(rulePath, { throwIfNoEntry: false })) {
      guardParents(rulePath, dir)
      ruleBuf = readCurrent(rulePath)
    }
  } catch (e) {
    addReason('read_error', e.message, rulePath)
    return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: true, version, profile, reasons, warnings }
  }
  if (ruleBuf && !isValidUtf8Buffer(ruleBuf)) {
    addReason('invalid_utf8_rules', 'AGENTS.md is not valid UTF-8.', rulePath)
    return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: true, version, profile, reasons, warnings }
  }
  const markerInfo = inspectMarkers(ruleBuf ? ruleBuf.toString('utf8') : '')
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

  const activeSkillPath = join(dir, skill)
  const parkedSkillPath = join(dir, skill + '.disabled')
  const activeSkillStat = fs.lstatSync(activeSkillPath, { throwIfNoEntry: false })
  const parkedSkillStat = fs.lstatSync(parkedSkillPath, { throwIfNoEntry: false })
  if (!disabled) {
    if (!activeSkillStat || !activeSkillStat.isFile() || activeSkillStat.size === 0) {
      addReason('missing_skill', 'Missing required skill file: ' + skill, activeSkillPath)
      canRepair = true
    }
    if (parkedSkillStat) {
      addReason('stale_disabled_skill', 'Unexpected .disabled skill file present while enabled.', parkedSkillPath)
      if (Object.prototype.hasOwnProperty.call(record.files, skill + '.disabled')) canRepair = true
    }
  } else {
    if (activeSkillStat) {
      addReason('stale_active_skill', 'Active skill file still present while disabled.', activeSkillPath)
      if (Object.prototype.hasOwnProperty.call(record.files, skill)) canRepair = true
    }
    if (!parkedSkillStat || !parkedSkillStat.isFile() || parkedSkillStat.size === 0) {
      addReason('missing_disabled_skill', 'Missing parked .disabled skill file.', parkedSkillPath)
      canRepair = true
    }
  }

  if (host === 'codex') {
    if (!disabled && fs.lstatSync(join(dir, 'AGENTS.override.md'), { throwIfNoEntry: false })) {
      addWarning('codex_override', 'Codex AGENTS.override.md may take precedence over AGENTS.md.', join(dir, 'AGENTS.override.md'))
    }
    if (reasons.length) {
      return { host, dir, detected, state: 'needs_repair', canRepair: !markersDamaged && canRepair, canUninstall: true, version, profile: null, reasons, warnings }
    }
    return { host, dir, detected, state: disabled ? 'disabled' : 'enabled', canRepair: false, canUninstall: true, version, profile: null, reasons, warnings }
  }

  // DeepSeek Harness (dsh) profile & chat extension verification.
  let profileInfo
  let resolvedProfile = profile
  try {
    const resolved = resolveDshProfile(dir, record, env)
    resolvedProfile = resolved.profile
    profileInfo = inspectDshProfile(dir, resolvedProfile)
  } catch (e) {
    addReason('read_error', e.message)
    return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: true, version, profile: resolvedProfile, reasons, warnings }
  }

  if (profileInfo.exists && profileInfo.parseError) {
    addReason('invalid_profile_json', 'Cannot parse Harness profile JSON: ' + profileInfo.parseError, profileInfo.file)
    return { host, dir, detected, state: 'read_error', canRepair: false, canUninstall: true, version, profile: resolvedProfile, reasons, warnings }
  }

  const clientStatuses = clientFiles.map(f => {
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
      return { host, dir, detected, state: 'needs_repair', canRepair: !markersDamaged && canRepair, canUninstall: true, version, profile: resolvedProfile, reasons, warnings }
    }
    return { host, dir, detected, state: 'disabled', canRepair: false, canUninstall: true, version, profile: resolvedProfile, reasons, warnings }
  }

  // dsh expected enabled:
  if (reasons.length) {
    // Base rules/skill already broken -> needs_repair.
    return { host, dir, detected, state: 'needs_repair', canRepair: !markersDamaged && canRepair, canUninstall: true, version, profile: resolvedProfile, reasons, warnings }
  }

  if (!profileInfo.exists) {
    if (anyClientFilePresent) {
      addReason('orphan_client_files', 'Orphan dsh client files exist without profile package.json.', join(dir, profileInfo.prefix))
      return { host, dir, detected, state: 'needs_repair', canRepair: true, canUninstall: true, version, profile: resolvedProfile, reasons, warnings }
    }
    if (record.profile) {
      addReason('missing_profile', 'Previously configured Harness profile "' + record.profile + '" is missing; rules remain active.', profileInfo.file)
      return { host, dir, detected, state: 'needs_repair', canRepair: false, canUninstall: true, version, profile: record.profile, reasons, warnings }
    }
    addReason('rules_only', 'Rules and skill installed; no Harness profile detected for inline chat extension.', profileInfo.file)
    return { host, dir, detected, state: 'rules_only', canRepair: false, canUninstall: true, version, profile: null, reasons, warnings }
  }

  if (!profileInfo.hasBundlesArray || !profileInfo.hasWebApp) {
    if (record.profile) {
      addReason('incompatible_profile', 'Harness profile "' + record.profile + '" does not include ' + webApp + '.', profileInfo.file)
      return { host, dir, detected, state: 'needs_repair', canRepair: false, canUninstall: true, version, profile: record.profile, reasons, warnings }
    }
    addReason('rules_only', 'Rules and skill installed; Harness profile lacks ' + webApp + '.', profileInfo.file)
    return { host, dir, detected, state: 'rules_only', canRepair: false, canUninstall: true, version, profile: null, reasons, warnings }
  }

  // Compatible profile exists.
  if (!record.profile && !profileInfo.bundleRegistered && !anyClientFilePresent) {
    addReason('rules_only_profile_ready', 'Rules installed; compatible Harness profile "' + resolvedProfile + '" is now available to complete extension install.', profileInfo.file)
    return { host, dir, detected, state: 'rules_only', canRepair: true, canUninstall: true, version, profile: resolvedProfile, reasons, warnings }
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
  } else {
    const clientPkgPath = join(dir, profileInfo.prefix, 'package.json')
    try {
      const clientPkg = JSON.parse(readCurrent(clientPkgPath).toString('utf8').replace(/^\uFEFF/, ''))
      if (clientPkg?.name !== bundle) {
        addReason('invalid_client_package', 'Unexpected dsh extension package.json identity.', clientPkgPath)
        canRepair = true
      }
    } catch (e) {
      addReason('invalid_client_package', 'Invalid dsh extension package.json: ' + e.message, clientPkgPath)
      canRepair = true
    }
  }
  if (!record.profile) {
    addReason('unrecorded_profile', 'dsh extension files/registration exist without profile entry in receipt.', profileInfo.file)
  }

  if (reasons.length) {
    return { host, dir, detected, state: 'needs_repair', canRepair, canUninstall: true, version, profile: resolvedProfile, reasons, warnings }
  }
  return { host, dir, detected, state: 'enabled', canRepair: false, canUninstall: true, version, profile: resolvedProfile, reasons, warnings }
}

function planHost(host, dir, sources, { uninstall, action }, sourceVersion, env) {
  const native = host === 'antigravity'
  const repair = action === 'repair'
  const receiptInfo = readReceipt(dir, host)
  if (receiptInfo.error) throw Error(receiptInfo.error)
  const receipt = receiptInfo.path
  const previous = receiptInfo.raw
  const record = receiptInfo.record
    ? {
        ...receiptInfo.record,
        files: { ...receiptInfo.record.files },
        origins: isPlainObject(receiptInfo.record.origins) ? { ...receiptInfo.record.origins } : {}
      }
    : { schemaVersion, host, version: sourceVersion, files: {}, origins: {} }

  if (!uninstall && record.version) {
    const curVer = parseSemver(record.version)
    const nextVer = parseSemver(sourceVersion)
    if (curVer && nextVer && curVer.major > nextVer.major) {
      throw Error('Refusing to downgrade ' + host + ' from major version ' + record.version + ' to ' + sourceVersion)
    }
  }

  if (action === 'disable' && !previous) {
    return { changes: [], warnings: [], keptModifiedFiles: [], clientPlan: null, record: null }
  }

  const legacy = native ? checkLegacyAntigravity(dir, previous) : { eligible: false, reason: 'not_antigravity' }
  if (repair && !previous && !legacy.eligible) {
    const inspected = inspectHost(host, dir, env)
    if (inspected.state === 'not_installed') {
      return { changes: [], warnings: [{ code: 'not_installed', message: host + ' is not installed; nothing to repair.' }], keptModifiedFiles: [], clientPlan: null, record: null }
    }
    const detail = inspected.reasons.map(r => r.message).join('; ') || 'Manual intervention required'
    throw Error('Cannot auto-repair ' + host + ': ' + detail)
  }

  const disabled = action === 'disable' || ((!action || repair) && record.disabled === true)
  record.schemaVersion = schemaVersion
  record.disabled = disabled
  if (!uninstall) record.version = sourceVersion
  if (legacy.eligible) record.migratedFrom = legacy.version

  const changes = []
  const warnings = []
  const keptModifiedFiles = []
  function schedule(file, old, data) {
    if (old === null ? data === null : data !== null && old.equals(data)) return
    changes.push({ file, old, data })
  }

  const profileChanges = []
  const clientPlan = host === 'dsh'
    ? planClient(dir, record, { wantExtension: !disabled && !uninstall, uninstall, repair },
        (...args) => profileChanges.push(args), warnings, env)
    : null
  const prefix = clientPlan?.prefix || null

  if (disabled || uninstall) for (const change of profileChanges) schedule(...change)

  const entries = []
  for (const source of filesFor(host)) {
    if (source.startsWith(client)) {
      if (!prefix) continue
      const rel = prefix + source.slice(client.length)
      if (uninstall && clientPlan.deleteClientFiles) {
        entries.push([rel, null])
      } else if (clientPlan.cleanTrackedOrphans) {
        if (Object.prototype.hasOwnProperty.call(record.files, rel)) entries.push([rel, null])
      } else if (clientPlan.writeClientFiles) {
        entries.push([rel, sources.get(source)])
      }
      continue
    }
    const rel = native ? source : source.slice(('adapters/' + host + '/').length)
    const parked = rel === skill || rel === 'rules/AGENTS.md'
    if (parked) entries.push([rel + '.disabled', uninstall ? null : (disabled ? sources.get(source) : null)])
    let content = uninstall ? null : (parked && disabled ? null : sources.get(source))
    if (!uninstall && disabled && rel === 'plugin.json') {
      content = Buffer.from(JSON.stringify({ ...JSON.parse(content.toString('utf8')), disabled: true }, null, 2) + '\n')
    }
    if (!uninstall && disabled && rel === 'hooks.json') {
      const parsedHooks = JSON.parse(content.toString('utf8'))
      if (isPlainObject(parsedHooks['native-visual-ui-guard'])) {
        parsedHooks['native-visual-ui-guard'].enabled = false
      }
      content = Buffer.from(JSON.stringify(parsedHooks, null, 2) + '\n')
    }
    entries.push([rel, content])
  }

  for (const [rel, content] of entries) {
    const file = join(dir, rel)
    guardParents(file, dir)
    const old = readCurrent(file)
    let data = content ?? null
    if (!native && rel === rule) {
      const original = old?.toString('utf8') ?? ''
      if (old && !isValidUtf8Buffer(old)) {
        throw Error('Expected UTF-8 rules, left untouched: ' + file)
      }
      record.createdRule ??= old === null
      if (!uninstall && old && !original.includes(begin)) record.createdRule = false
      const merged = merge(original, (uninstall || disabled) ? null : data?.toString('utf8'))
      data = (uninstall || disabled) && !merged && (record.createdRule || !old) ? null : Buffer.from(merged)
    } else if (!data) {
      if (!old) {
        if (uninstall || !rel.startsWith('profiles/')) {
          delete record.files[rel]
          delete record.origins[rel]
        }
        continue
      }
      const tracked = Object.prototype.hasOwnProperty.call(record.files, rel)
      if (!tracked || record.files[rel] !== hash(old)) {
        if (!uninstall) throw Error('Unmanaged or modified file left intact: ' + file)
        warnings.push({ code: 'kept_modified', file, message: 'Keeping untracked or edited file: ' + file })
        keptModifiedFiles.push(file)
        delete record.files[rel]
        delete record.origins[rel]
        continue
      }
      delete record.files[rel]
      delete record.origins[rel]
    } else {
      const tracked = Object.prototype.hasOwnProperty.call(record.files, rel)
      if (old) {
        if (tracked) {
          if (record.files[rel] !== hash(old)) {
            let onlyDisabledDrift = false
            if (repair && native && (rel === 'plugin.json' || rel === 'hooks.json') && isValidUtf8Buffer(old)) {
              try {
                const parsedOld = JSON.parse(old.toString('utf8').replace(/^\uFEFF/, ''))
                const parsedData = JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''))
                if (isPlainObject(parsedOld) && isPlainObject(parsedData)) {
                  if (rel === 'plugin.json') {
                    const normOld = { ...parsedOld }; delete normOld.disabled
                    const normData = { ...parsedData }; delete normData.disabled
                    onlyDisabledDrift = JSON.stringify(normOld) === JSON.stringify(normData)
                  } else if (isPlainObject(parsedOld['native-visual-ui-guard']) && isPlainObject(parsedData['native-visual-ui-guard'])) {
                    const normOld = { ...parsedOld, 'native-visual-ui-guard': { ...parsedOld['native-visual-ui-guard'], enabled: true } }
                    const normData = { ...parsedData, 'native-visual-ui-guard': { ...parsedData['native-visual-ui-guard'], enabled: true } }
                    onlyDisabledDrift = JSON.stringify(normOld) === JSON.stringify(normData)
                  }
                }
              } catch {}
            }
            if (!onlyDisabledDrift) throw Error('Existing or modified file left intact: ' + file)
          }
          record.origins[rel] ||= 'managed'
        } else if (legacy.eligible && !rel.endsWith('.disabled')) {
          record.origins[rel] = 'migrated'
        } else {
          if (native && !previous && legacy.reason === 'unsupported_version') {
            throw Error('Refusing to overwrite unmanaged Antigravity plugin (version ' +
              String(legacy.version || 'unknown') + ', no install record): ' + file)
          }
          if (native && !previous && legacy.reason === 'different_origin') {
            throw Error('Refusing to overwrite Antigravity plugin from different origin: ' + file)
          }
          throw Error('Existing unmanaged file left intact (no install record): ' + file)
        }
      } else {
        record.origins[rel] = 'created'
      }
      record.files[rel] = hash(data)
    }
    schedule(file, old, data)
  }

  if (!disabled && !uninstall) for (const change of profileChanges) schedule(...change)
  schedule(receipt, previous, uninstall ? null : Buffer.from(JSON.stringify(record, null, 2) + '\n'))
  return { changes, warnings, keptModifiedFiles, clientPlan, record }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function retryWinIo(fn) {
  let attempt = 0
  for (;;) {
    try { return fn() }
    catch (err) {
      const transient = process.platform === 'win32' && ['EPERM', 'EBUSY', 'EACCES'].includes(err?.code)
      if (!transient || attempt >= 5) throw err
      attempt++
      sleepSync(20 * attempt)
    }
  }
}

function mkdirTracking(dir, createdDirs) {
  const missing = []
  let p = resolve(dir)
  while (!fs.existsSync(p)) {
    missing.push(p)
    const parent = dirname(p)
    if (samePath(parent, p)) break
    p = parent
  }
  if (!missing.length) return
  fs.mkdirSync(dir, { recursive: true })
  for (let i = missing.length - 1; i >= 0; i--) createdDirs.push(missing[i])
}

function apply({ file, old, data, mode }, createdDirs) {
  const current = readCurrent(file)
  if (old === null ? current !== null : !current || !old.equals(current)) {
    throw Error('Concurrent change detected: ' + file)
  }
  if (data === null) return retryWinIo(() => fs.unlinkSync(file))
  mkdirTracking(dirname(file), createdDirs)
  const temp = file + '.' + randomUUID() + '.tmp'
  const fileMode = mode ?? (old ? fs.statSync(file).mode : 0o600)
  try {
    fs.writeFileSync(temp, data, { flag: 'wx', mode: fileMode })
    retryWinIo(() => fs.renameSync(temp, file))
  } finally {
    if (fs.existsSync(temp)) {
      try { retryWinIo(() => fs.unlinkSync(temp)) } catch {}
    }
  }
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}

function acquireLock(home, action) {
  const lockPath = join(home, '.native-visual-ui.lock')
  const token = randomUUID()
  const staleTtlMs = Math.max(0, Number.parseInt(process.env.NVU_LOCK_STALE_MS || '30000', 10) || 30000)
  const payload = JSON.stringify({ pid: process.pid, token, action: action || 'install', createdAt: new Date().toISOString() }) + '\n'
  fs.mkdirSync(home, { recursive: true })
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600)
      try { fs.writeFileSync(fd, payload) } finally { fs.closeSync(fd) }
      return () => {
        try {
          const cur = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
          if (cur.token === token) retryWinIo(() => fs.unlinkSync(lockPath))
        } catch {}
      }
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
      let holder = null
      let mtimeMs = Date.now()
      try {
        const st = fs.statSync(lockPath)
        mtimeMs = st.mtimeMs
        const text = fs.readFileSync(lockPath, 'utf8')
        if (text.trim()) holder = JSON.parse(text)
      } catch {}
      const deadHolder = holder && !isProcessAlive(holder.pid)
      const expiredCorrupt = !holder && (Date.now() - mtimeMs >= staleTtlMs)
      if (deadHolder || expiredCorrupt) {
        // Atomically move the suspected stale lock aside before verifying and removing to avoid TOCTOU.
        const stalePath = lockPath + '.stale.' + randomUUID()
        let moved = false
        try {
          fs.renameSync(lockPath, stalePath)
          moved = true
        } catch {}
        if (moved) {
          let movedHolder = null
          try {
            const txt = fs.readFileSync(stalePath, 'utf8')
            if (txt.trim()) movedHolder = JSON.parse(txt)
          } catch {}
          if (movedHolder && isProcessAlive(movedHolder.pid)) {
            try { fs.linkSync(stalePath, lockPath) } catch {}
            try { retryWinIo(() => fs.unlinkSync(stalePath)) } catch {}
          } else {
            try { retryWinIo(() => fs.unlinkSync(stalePath)) } catch {}
            continue
          }
        } else {
          continue
        }
      }
      if (attempt < 9) {
        sleepSync(100)
        continue
      }
      throw Error('Another installer operation is currently in progress (PID ' + (holder?.pid || 'unknown') + '): ' + lockPath)
    }
  }
  throw Error('Could not acquire installer lock: ' + lockPath)
}

function pruneEmptyDirs(startDir, stopAt) {
  let cur = resolve(startDir)
  const limit = resolve(stopAt)
  while (cur && !samePath(cur, limit) && cur.length > limit.length) {
    try { fs.rmdirSync(cur) } catch { break }
    const parent = dirname(cur)
    if (samePath(parent, cur)) break
    cur = parent
  }
}

function runRestore(restoreDir, home, paths, jsonMode) {
  const backupRoot = resolve(restoreDir)
  const manifestPath = join(backupRoot, 'manifest.json')
  const raw = readCurrent(manifestPath)
  if (!raw) throw Error('Backup manifest not found: ' + manifestPath)
  const manifest = JSON.parse(raw.toString('utf8'))
  if (!isPlainObject(manifest) || !Array.isArray(manifest.files)) {
    throw Error('Invalid backup manifest: ' + manifestPath)
  }
  const changes = []
  for (const entry of manifest.files) {
    if (!hosts.includes(entry.host) || typeof entry.rel !== 'string') {
      throw Error('Invalid backup entry in ' + manifestPath)
    }
    const targetFile = join(paths[entry.host].dir, entry.rel)
    guardParents(targetFile, paths[entry.host].dir)
    const old = readCurrent(targetFile)
    if (entry.created === true && entry.backupRel === null) {
      if (old === null) continue
      if (entry.rel === '.native-visual-ui.json') {
        let parsedReceipt = null
        try { parsedReceipt = JSON.parse(old.toString('utf8').replace(/^\uFEFF/, '')) } catch {}
        if (!isPlainObject(parsedReceipt) || parsedReceipt.host !== entry.host || !isPlainObject(parsedReceipt.files)) {
          throw Error('Refusing to delete modified or unexpected receipt during restore: ' + targetFile)
        }
        changes.push({ host: entry.host, file: targetFile, old, data: null })
        continue
      }
      if (typeof entry.createdSha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(entry.createdSha256)) {
        throw Error('Cannot verify untouched created file (backup manifest missing createdSha256): ' + targetFile)
      }
      if (hash(old) !== entry.createdSha256) {
        throw Error('Refusing to delete user-modified file during restore: ' + targetFile + '. Back up or revert your edits first.')
      }
      changes.push({ host: entry.host, file: targetFile, old, data: null })
      continue
    }
    if (typeof entry.backupRel !== 'string') {
      throw Error('Invalid backup entry in ' + manifestPath)
    }
    const backupFile = join(backupRoot, entry.backupRel)
    guardParents(backupFile, backupRoot)
    const data = readCurrent(backupFile)
    if (!data) throw Error('Missing backup file: ' + backupFile)
    if (entry.sha256 && hash(data) !== entry.sha256) {
      throw Error('Backup file checksum mismatch: ' + backupFile)
    }
    if (old !== null && old.equals(data)) continue
    changes.push({ host: entry.host, file: targetFile, old, data })
  }
  const applied = []
  const createdDirs = []
  try {
    for (const change of changes) {
      const mode = change.old ? fs.statSync(change.file).mode : 0o600
      apply({ ...change, mode }, createdDirs)
      applied.push({ ...change, mode })
    }
    for (const change of changes) {
      if (change.data === null) pruneEmptyDirs(dirname(change.file), paths[change.host].dir)
    }
  } catch (error) {
    for (const item of applied.reverse()) {
      try { apply({ file: item.file, old: item.data, data: item.old, mode: item.mode }, []) }
      catch (failure) { console.error('Rollback failed: ' + failure.message) }
    }
    for (const dirPath of createdDirs.reverse()) {
      try { fs.rmdirSync(dirPath) } catch {}
    }
    throw error
  }
  const summary = 'Restored ' + changes.length + ' file(s) from ' + backupRoot
  if (jsonMode) {
    console.log(JSON.stringify({ ok: true, action: 'restore', restored: changes.length, backup: backupRoot, log: summary }, null, 2))
  } else {
    console.log(summary)
  }
}

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 18) throw Error('Node.js 18+ required')
  const opts = options(process.argv.slice(2))
  const { target, action, uninstall, json, restoreDir } = opts
  const home = resolve(homedir())
  const paths = locations(home, process.env)

  if (action === 'status' || action === 'diagnose') {
    const selected = hosts.filter(h => target === h || target === 'all' || (target === 'auto' && paths[h].detected))
    const statuses = selected.map(h => inspectHost(h, paths[h].dir, process.env, paths[h].detected))
    if (json) {
      console.log(JSON.stringify({ ok: true, action, target, hosts: statuses }, null, 2))
      return
    }
    for (const s of statuses) {
      const details = [...s.reasons, ...s.warnings].map(item => item.message).join(' | ')
      console.log(s.host + ': ' + s.state + (details ? ' - ' + details : '') + ' (' + s.dir + ')')
    }
    return
  }

  if (action === 'restore') {
    const release = acquireLock(home, 'restore')
    try { runRestore(restoreDir, home, paths, json) }
    finally { release() }
    return
  }

  const selected = hosts.filter(h => target === h || target === 'all' || (target === 'auto' && paths[h].detected))
  if (!selected.length) {
    const msg = 'No initialized host detected. Use --target to install explicitly.'
    if (json) {
      console.log(JSON.stringify({ ok: true, action: action || 'install', target, selected: [], noInitializedHost: true, results: [], log: msg }, null, 2))
    } else {
      console.log(msg)
    }
    return
  }
  const dirs = selected.map(h => paths[h].dir)
  if (new Set(dirs.map(d => process.platform === 'win32' ? d.toLowerCase() : d)).size !== dirs.length) {
    throw Error('Host directories must be distinct.')
  }

  // Preflight: fetch and validate ALL payloads before acquiring lock or writing anything.
  const sources = new Map()
  let sourceVersion = installerVersion
  if (!uninstall) {
    const needed = [...new Set(selected.flatMap(filesFor))]
    await Promise.all(needed.map(async file => {
      const data = await readSource(file)
      sources.set(file, data)
    }))
    sourceVersion = validatePayload(selected, sources)
  }

  const release = acquireLock(home, action || 'install')
  try {
    const plans = new Map()
    const changes = []
    for (const h of selected) {
      const plan = planHost(h, paths[h].dir, sources, opts, sourceVersion, process.env)
      plans.set(h, plan)
      for (const change of plan.changes) changes.push({ ...change, host: h })
    }

    const backups = join(home, '.native-visual-ui-backups', Date.now() + '-' + randomUUID())
    const hasOverwrittenNonReceipt = changes.some(({ file, old }) => old !== null && !file.endsWith('.native-visual-ui.json'))
    const backupEntries = []
    if (hasOverwrittenNonReceipt) {
      for (const { host, file, old, data } of changes) {
        const rel = relative(paths[host].dir, file).replaceAll('\\', '/')
        if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
          throw Error('Invalid backup relative path: ' + file)
        }
        if (old === null) {
          backupEntries.push({ host, rel, backupRel: null, created: true, createdSha256: data ? hash(data) : null })
          continue
        }
        const backupRel = host + '/' + rel
        const backup = join(backups, host, rel)
        guardParents(backup, home)
        fs.mkdirSync(dirname(backup), { recursive: true, mode: 0o700 })
        fs.writeFileSync(backup, old, { flag: 'wx', mode: 0o600 })
        backupEntries.push({ host, rel, backupRel, created: false, sha256: hash(old) })
      }
    }
    const logLines = []
    const warnLines = []
    let backupDir = null
    if (backupEntries.length > 0) {
      backupDir = backups
      const manifestData = JSON.stringify({
        schemaVersion: 2,
        createdAt: new Date().toISOString(),
        action: action || 'install',
        target,
        hosts: selected,
        files: backupEntries
      }, null, 2) + '\n'
      fs.writeFileSync(join(backups, 'manifest.json'), manifestData, { flag: 'wx', mode: 0o600 })
      logLines.push('Backup: ' + backups)
    }

    const applied = []
    const createdDirs = []
    try {
      for (const change of changes) {
        const mode = change.old ? fs.statSync(change.file).mode : 0o600
        apply({ ...change, mode }, createdDirs)
        applied.push({ ...change, mode })
      }
    } catch (error) {
      for (const item of applied.reverse()) {
        try { apply({ file: item.file, old: item.data, data: item.old, mode: item.mode }, []) }
        catch (failure) { console.error('Rollback failed: ' + failure.message) }
      }
      for (const dirPath of createdDirs.reverse()) {
        try { fs.rmdirSync(dirPath) } catch {}
      }
      throw error
    }

    const results = []
    for (const h of selected) {
      const dir = paths[h].dir
      const plan = plans.get(h)
      if (uninstall) {
        const empty = [join(dir, 'skills', name, 'templates'), join(dir, 'skills', name)]
        if (h === 'dsh') {
          const clientDir = plan.clientPlan?.prefix ? join(dir, plan.clientPlan.prefix) : null
          if (clientDir) empty.push(clientDir)
        }
        if (h === 'antigravity') {
          empty.push(
            join(dir, 'hooks', 'lib'), join(dir, 'hooks'),
            join(dir, 'sidecars', 'panel'), join(dir, 'sidecars'),
            join(dir, 'skills'), join(dir, 'rules'), join(dir, 'assets'), dir
          )
        }
        for (const p of empty) {
          try { fs.rmdirSync(p) } catch (e) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(e.code)) throw e }
        }
      } else if (h === 'dsh' && plan.clientPlan?.cleanTrackedOrphans && plan.clientPlan.prefix) {
        const clientDir = join(dir, plan.clientPlan.prefix)
        const nodeModulesDir = dirname(clientDir)
        const profileDir = dirname(nodeModulesDir)
        for (const p of [clientDir, nodeModulesDir, profileDir]) {
          try { fs.rmdirSync(p) } catch (e) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(e.code)) throw e }
        }
      }
      const hostChanges = changes.filter(c => c.host === h).length
      const line = h + ': ' + (action || 'install') + ' (' + hostChanges + ' changes) ' + dir
      logLines.push(line)

      for (const w of plan.warnings) warnLines.push(w.message)
      if (h === 'codex' && !uninstall && action !== 'disable' && fs.existsSync(join(dir, 'AGENTS.override.md'))) {
        const w = 'Codex AGENTS.override.md may take precedence over AGENTS.md.'
        warnLines.push(w)
        plan.warnings.push({ code: 'codex_override', message: w })
      }

      const finalStatus = inspectHost(h, dir, process.env, paths[h].detected)
      if (h === 'dsh' && !uninstall && action !== 'disable') {
        if (finalStatus.state === 'enabled' && finalStatus.profile) {
          logLines.push('Chat extension: ' + finalStatus.profile + '. Restart Harness with code tools enabled.')
        }
      }
      results.push({
        host: h,
        action: action || 'install',
        changes: hostChanges,
        dir,
        state: finalStatus.state,
        version: finalStatus.version,
        profile: finalStatus.profile,
        canRepair: finalStatus.canRepair,
        reasons: finalStatus.reasons,
        warnings: plan.warnings,
        keptModifiedFiles: plan.keptModifiedFiles
      })
    }

    if (json) {
      const combinedLog = [...logLines, ...warnLines].join('\n')
      console.log(JSON.stringify({
        ok: true,
        action: action || 'install',
        target,
        backup: backupDir,
        selected,
        results,
        log: combinedLog
      }, null, 2))
    } else {
      for (const l of logLines) console.log(l)
      for (const w of warnLines) console.warn(w)
    }
  } finally {
    release()
  }
}

if (remote || (typeof process.argv[1] === 'string' && resolve(process.argv[1]) === fileURLToPath(import.meta.url))) {
  main().catch(error => {
    const jsonMode = process.argv.slice(2).some(a => a.toLowerCase() === '--json' || a.toLowerCase() === '-json')
    const msg = [error.message, error.cause?.message ?? ''].filter(Boolean).join(' ').trim()
    if (jsonMode) {
      console.log(JSON.stringify({ ok: false, error: msg }, null, 2))
    } else {
      console.error(msg)
    }
    process.exitCode = 1
  })
}
