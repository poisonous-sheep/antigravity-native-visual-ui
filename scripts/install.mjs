// Native Visual UI installer. This file also runs standalone on stdin (ASCII for PS 5.1).
import * as fs from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'

const base = 'https://raw.githubusercontent.com/poisonous-sheep/antigravity-native-visual-ui/main'
const name = 'native-visual-ui'
const skill = 'skills/native-visual-ui/SKILL.md'
const rule = 'AGENTS.md'
const hosts = ['antigravity', 'codex', 'dsh']
const begin = '<!-- native-visual-ui:begin -->'
const end = '<!-- native-visual-ui:end -->'
const remote = process.argv[1] === '-'
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

export function filesFor(host) {
  if (host === 'antigravity') {
    return ['plugin.json', 'README.md', 'assets/logo.svg', 'rules/AGENTS.md', skill]
  }
  return ['adapters/' + host + '/AGENTS.md', 'adapters/' + host + '/' + skill]
}

function options(args) {
  let target = 'auto', uninstall = false
  const usage = 'Usage: --target auto|all|antigravity|codex|dsh [--uninstall]'
  while (args.length) {
    const arg = args.shift().toLowerCase()
    if (['-uninstall', '--uninstall', '-u'].includes(arg)) uninstall = true
    else if (['-target', '--target'].includes(arg)) target = args.shift()?.toLowerCase()
    else if (arg.startsWith('--target=')) target = arg.slice(9)
    else throw Error(usage)
  }
  if (!['auto', 'all', ...hosts].includes(target)) throw Error(usage)
  return { target, uninstall }
}

function onPath(command) {
  const ext = process.platform === 'win32' ? ['.exe', '.cmd', '.ps1'] : ['']
  return (process.env.PATH || '').split(delimiter).filter(Boolean).some(dir =>
    ext.some(suffix => fs.statSync(join(dir, command + suffix), { throwIfNoEntry: false })?.isFile()))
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

// Treat the surrounding text as user-owned, including BOM and trailing whitespace.
// Include the one separator inserted by this installer in the removable range.
export function merge(original, body) {
  const eol = original.includes('\r\n') ? '\r\n' : '\n'
  const count = marker => original.split(marker).length - 1
  const a = original.indexOf(begin), b = original.indexOf(end)
  const block = body == null ? '' : [begin, body.trim().replace(/\r?\n/g, eol), end, ''].join(eol)
  if (a < 0 && b < 0) return original + (block ? eol + block : '')
  if (count(begin) !== 1 || count(end) !== 1 || b < a ||
      (a && original[a - 1] !== '\n') || original[b - 1] !== '\n' ||
      !/^(?:\r?\n|$)/.test(original.slice(b + end.length))) {
    throw Error('Ambiguous native-visual-ui markers in AGENTS.md. No changes made.')
  }
  const before = original.slice(0, a)
  const after = original.slice(b + end.length).replace(/^\r?\n/, '')
  if (block) return before + block + after
  const prefix = before.replace(/\r?\n$/, '')
  return prefix + (prefix && after && !prefix.endsWith('\n') ? eol : '') + after
}

async function readSource(file) {
  if (!remote) return fs.readFileSync(new URL('../' + file, import.meta.url))
  const res = await fetch(base + '/' + file, { signal: AbortSignal.timeout(30000) })
  if (!res.ok) throw Error(file + ' returned HTTP ' + res.status)
  return Buffer.from(await res.arrayBuffer())
}

function readCurrent(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile()) throw Error('Expected regular file: ' + file)
  return fs.readFileSync(file)
}

function guardParents(file, dir) {
  for (let p = dirname(file); ; p = dirname(p)) {
    const stat = fs.lstatSync(p, { throwIfNoEntry: false })
    if (stat && !stat.isDirectory()) throw Error('Unsafe directory or symlink: ' + p)
    if (p === dir || p === dirname(p)) return
  }
}

function planHost(host, dir, sources, uninstall) {
  const native = host === 'antigravity'
  const receipt = join(dir, '.native-visual-ui.json')
  guardParents(receipt, dir)
  const previous = readCurrent(receipt)
  const record = previous ? JSON.parse(previous) : { host, files: {} }
  if (record.host !== host || !record.files) throw Error('Invalid install record at ' + receipt)
  const changes = []
  function schedule(file, old, data) {
    if (old === null ? data === null : data !== null && old.equals(data)) return
    changes.push({ file, old, data })
  }
  for (const source of filesFor(host)) {
    const rel = native ? source : source.slice(('adapters/' + host + '/').length)
    const file = join(dir, rel)
    guardParents(file, dir)
    const old = readCurrent(file)
    let data = sources.get(source) ?? null
    if (!native && rel === rule) {
      const original = old?.toString('utf8') ?? ''
      if (old && (!Buffer.from(original).equals(old) || original.includes('\0'))) {
        throw Error('Expected UTF-8 rules, left untouched: ' + file)
      }
      record.createdRule ??= old === null
      if (!uninstall && old && !original.includes(begin)) record.createdRule = false
      const merged = merge(original, data?.toString('utf8'))
      data = uninstall && !merged && (record.createdRule || !old) ? null : Buffer.from(merged)
    } else if (uninstall) {
      if (!old) continue
      if (record.files[rel] !== hash(old)) {
        console.warn('Keeping untracked or edited file: ' + file)
        continue
      }
    } else {
      if (old && !old.equals(data) && record.files[rel] !== hash(old)) {
        // v1.0/v1.1 had no installation record. Only migrate the named legacy plugin.
        const legacy = native && !previous && JSON.parse(readCurrent(join(dir, 'plugin.json')))?.name === name
        if (!legacy) throw Error('Existing or modified file left intact: ' + file)
      }
      record.files[rel] = hash(data)
    }
    schedule(file, old, data)
  }
  schedule(receipt, previous, uninstall ? null : Buffer.from(JSON.stringify(record, null, 2) + '\n'))
  return changes
}

function apply({ file, old, data }) {
  const current = readCurrent(file)
  if (old === null ? current !== null : !current || !old.equals(current)) {
    throw Error('Concurrent change detected: ' + file)
  }
  if (data === null) return fs.unlinkSync(file)
  fs.mkdirSync(dirname(file), { recursive: true })
  const temp = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(temp, data, { flag: 'wx', mode: old ? fs.statSync(file).mode : 0o600 })
    fs.renameSync(temp, file)
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp)
  }
}

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 18) throw Error('Node.js 18+ required')
  const { target, uninstall } = options(process.argv.slice(2))
  const home = resolve(homedir())
  const paths = locations(home, process.env)
  const selected = hosts.filter(h => target === h || target === 'all' || (target === 'auto' && paths[h].detected))
  if (!selected.length) return console.log('No initialized host detected. Use --target to install explicitly.')
  const dirs = selected.map(h => paths[h].dir)
  if (new Set(dirs.map(d => process.platform === 'win32' ? d.toLowerCase() : d)).size !== dirs.length) {
    throw Error('Host directories must be distinct.')
  }
  // Preflight the entire batch before writing anything.
  const sources = new Map()
  if (!uninstall) {
    await Promise.all(selected.flatMap(filesFor).map(async file => {
      const data = await readSource(file)
      if (!data.length || /^\s*<(?:html|!doctype)/i.test(data.toString('utf8'))) throw Error('Invalid payload: ' + file)
      sources.set(file, data)
    }))
  }
  const changes = selected.flatMap(h => planHost(h, paths[h].dir, sources, uninstall)
    .map(change => ({ ...change, host: h })))
  const backups = join(home, '.native-visual-ui-backups', Date.now() + '-' + randomUUID())
  for (const { host, file, old } of changes) {
    if (old === null || file.endsWith('.native-visual-ui.json')) continue
    const backup = join(backups, host, file.slice(paths[host].dir.length + 1))
    guardParents(backup, home)
    fs.mkdirSync(dirname(backup), { recursive: true, mode: 0o700 })
    fs.writeFileSync(backup, old, { flag: 'wx', mode: 0o600 })
  }
  if (fs.existsSync(backups)) console.log('Backup: ' + backups)
  const applied = []
  try {
    for (const change of changes) {
      apply(change)
      applied.push(change)
    }
  } catch (error) {
    for (const { file, old, data } of applied.reverse()) {
      try { apply({ file, old: data, data: old }) }
      catch (failure) { console.error('Rollback failed: ' + failure.message) }
    }
    throw error
  }
  for (const h of selected) {
    const dir = paths[h].dir
    if (uninstall) {
      const empty = [join(dir, 'skills', name)]
      if (h === 'antigravity') empty.push(join(dir, 'skills'), join(dir, 'rules'), join(dir, 'assets'), dir)
      for (const p of empty) {
        try { fs.rmdirSync(p) } catch (e) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(e.code)) throw e }
      }
    }
    console.log(h + ': ' + (uninstall ? 'uninstall' : 'install') + ' (' +
      changes.filter(c => c.host === h).length + ' changes) ' + dir)
    if (h === 'codex' && !uninstall && fs.existsSync(join(dir, 'AGENTS.override.md'))) {
      console.warn('Codex AGENTS.override.md may take precedence over AGENTS.md.')
    }
  }
}

if (remote || resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message, error.cause?.message ?? '')
    process.exitCode = 1
  })
}
