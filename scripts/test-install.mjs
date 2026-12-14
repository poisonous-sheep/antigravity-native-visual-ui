// Integration and regression tests use isolated temp homes with no host binaries on PATH.
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { root } from './build.mjs'
import { merge, inspectMarkers, patchDshBundles } from './install.mjs'

const parent = resolve(tmpdir())
const read = file => fs.readFileSync(file, 'utf8')
const save = (file, data) => {
  fs.mkdirSync(dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
}

function withSandbox(fn) {
  const home = fs.mkdtempSync(join(parent, 'nvu test-'))
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CODEX_HOME: join(home, 'custom codex'),
    DSH_HOME: join(home, 'custom dsh'),
    APPDATA: join(home, 'appdata'),
    LOCALAPPDATA: join(home, 'local'),
    NVU_DSH_PROFILE: 'desktop',
    PATH: ''
  }
  delete env.NODE_OPTIONS
  const run = (args, success = true, input, extraEnv) => {
    const entry = input ? ['--input-type=module', '-'] : ['scripts/install.mjs']
    const mergedEnv = extraEnv ? { ...env, ...extraEnv } : env
    for (const [k, v] of Object.entries(mergedEnv)) if (v === undefined) delete mergedEnv[k]
    const result = spawnSync(process.execPath, [...entry, ...args], {
      cwd: root, env: mergedEnv, encoding: 'utf8', input, timeout: 20000
    })
    assert.equal(result.status, success ? 0 : 1, result.stderr || result.error?.message || result.stdout)
    return result.stdout
  }
  const runJson = (args, success = true, input, extraEnv) => {
    const out = run([...args, '--json'], success, input, extraEnv)
    return JSON.parse(out)
  }
  try {
    const who = spawnSync(process.execPath, ['-p', 'require("node:os").homedir()'], { cwd: root, env, encoding: 'utf8' })
    assert.equal(who.status, 0)
    assert.equal(resolve(who.stdout.trim()), home)
    return fn({ home, env, run, runJson })
  } finally {
    if (dirname(home) === parent && home.startsWith(join(parent, 'nvu test-')) && !fs.lstatSync(home).isSymbolicLink()) {
      fs.rmSync(home, { recursive: true, force: true })
    }
  }
}

// 1. Original baseline tests (preserved in full).
withSandbox(({ home, env, run }) => {
  const codex = join(env.CODEX_HOME, 'AGENTS.md')
  const dsh = join(env.DSH_HOME, 'AGENTS.md')
  const plugin = join(home, '.gemini/config/plugins/native-visual-ui')

  const original = '\uFEFF# 学习计划\r\n\r\n请保留空白  '
  for (const text of [original, '', '\n', '\r\n', 'user', 'end\n\n']) {
    const added = merge(text, 'old')
    const updated = merge(added, 'new')
    assert.equal(merge(updated, 'new'), updated)
    assert.equal(merge(updated, null), text)
    assert.equal(merge(added + 'user suffix\n', null).endsWith('user suffix\n'), true)
    assert.throws(() => merge(added + added, 'new'), /Ambiguous/)
  }
  assert.match(run([]), /No initialized host/)
  run(['--target', 'typo'], false)
  run(['--enable', '--disable'], false)
  run(['--disable', '--uninstall'], false)
  run(['--target'], false)
  save(codex, original)
  save(dsh, '')
  const summary = run([])
  assert.match(summary, /codex: install/)
  assert.match(summary, /dsh: install/)
  assert.ok(!fs.existsSync(plugin))
  assert.ok(read(codex).startsWith(original))
  assert.equal(read(codex).split('native-visual-ui:begin').length, 2)
  const backups = join(home, '.native-visual-ui-backups')
  const [first] = fs.readdirSync(backups)
  assert.equal(read(join(backups, first, 'codex/AGENTS.md')), original)
  assert.ok(fs.existsSync(join(backups, first, 'manifest.json')))
  assert.equal(run(['-Target', 'auto']).match(/0 changes/g).length, 2)
  assert.equal(fs.readdirSync(backups).length, 1)
  run(['--uninstall'])
  assert.equal(read(codex), original)
  assert.equal(read(dsh), '')

  save(dsh, 'unbalanced\n<!-- native-visual-ui:begin -->\n')
  run(['--target', 'all'], false)
  assert.equal(read(codex), original)
  assert.ok(!fs.existsSync(plugin))
  fs.unlinkSync(dsh)
  const profile = join(env.DSH_HOME, 'profiles/desktop/package.json')
  const metadata = JSON.stringify({
    private: true,
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'existing-user-bundle'] } }
  }, null, 2) + '\n'
  save(profile, metadata)
  save(join(plugin, 'plugin.json'), '{"name":"native-visual-ui","version":"1.0.0"}')
  save(join(plugin, 'notes.txt'), 'mine')
  save(join(plugin, 'rules/AGENTS.md'), 'legacy')
  run(['--target=all'])
  assert.equal(read(join(plugin, 'rules/AGENTS.md')), read(join(root, 'rules/AGENTS.md')))
  assert.equal(read(join(env.DSH_HOME, 'skills/native-visual-ui/SKILL.md')),
    read(join(root, 'adapters/dsh/skills/native-visual-ui/SKILL.md')))
  const own = join(env.CODEX_HOME, 'skills/native-visual-ui/SKILL.md')
  const client = join(dirname(profile), 'node_modules/dsh-native-visual-ui/client.js')
  assert.ok(read(profile).includes('dsh-native-visual-ui'))
  assert.equal(read(client), read(join(root, 'adapters/dsh/client/client.js')))
  for (const host of ['codex', 'antigravity', 'dsh']) {
    run(['--target', host, '--disable'])
    assert.match(run(['--target', host, '--disable']), /0 changes/)
    assert.match(run(['--target', host]), /0 changes/)
  }
  assert.equal(read(profile), metadata)
  assert.equal(read(codex), original)
  assert.ok(!fs.existsSync(dsh) && !fs.existsSync(own) && fs.existsSync(own + '.disabled'))
  assert.ok(!fs.existsSync(join(plugin, 'rules/AGENTS.md')))
  assert.equal(JSON.parse(read(join(plugin, 'plugin.json'))).disabled, true)
  run(['--target', 'codex', '--enable'])
  assert.ok(read(codex).includes('native-visual-ui:begin'))
  assert.equal(read(profile), metadata)
  run(['--target', 'all', '--enable'])
  assert.equal(read(profile).split('dsh-native-visual-ui').length, 2)
  assert.equal(read(join(plugin, 'plugin.json')), read(join(root, 'plugin.json')))
  save(own, 'private edits')
  run(['--target', 'codex'], false)
  run(['-Uninstall', '-Target', 'all'])
  assert.equal(read(own), 'private edits')
  assert.equal(read(codex), original)
  assert.equal(read(join(plugin, 'notes.txt')), 'mine')
  assert.ok(!fs.existsSync(dsh))
  assert.equal(read(profile), metadata)
  assert.ok(!fs.existsSync(client))
  assert.equal(run(['--uninstall', '--target', 'all']).match(/0 changes/g).length, 3)

  // Simulate a piped installer with local HTTP fixtures, including a failed download.
  const mock = "globalThis.fetch = async url => new Response(fs.readFileSync(url.slice(base.length+1)))\n"
  const source = read(join(root, 'scripts/install.mjs'))
  const unavailable = "globalThis.fetch = async () => new Response(null, {status:404})\n"
  run(['--target', 'dsh'], false, unavailable + source)
  assert.ok(!fs.existsSync(dsh))
  run(['--target', 'dsh'], true, mock + source)
  assert.ok(read(dsh).includes('DeepSeek Harness'))
  run(['--target', 'dsh', '--uninstall'], true, source)
  assert.ok(!fs.existsSync(dsh))
})

// 2. Regression A1: same-bytes untracked files for codex, dsh, and .disabled files.
withSandbox(({ env, run }) => {
  const codexSkillBytes = fs.readFileSync(join(root, 'adapters/codex/skills/native-visual-ui/SKILL.md'))
  const dshSkillBytes = fs.readFileSync(join(root, 'adapters/dsh/skills/native-visual-ui/SKILL.md'))
  const codexSkill = join(env.CODEX_HOME, 'skills/native-visual-ui/SKILL.md')
  const dshSkill = join(env.DSH_HOME, 'skills/native-visual-ui/SKILL.md')
  save(codexSkill, codexSkillBytes)
  save(dshSkill, dshSkillBytes)
  run(['--target', 'codex'], false)
  run(['--target', 'dsh'], false)
  assert.ok(fs.readFileSync(codexSkill).equals(codexSkillBytes))
  assert.ok(fs.readFileSync(dshSkill).equals(dshSkillBytes))
  assert.ok(!fs.existsSync(join(env.CODEX_HOME, '.native-visual-ui.json')))
  assert.ok(!fs.existsSync(join(env.DSH_HOME, '.native-visual-ui.json')))

  // Same-bytes pre-existing .disabled file must NOT be taken over or deleted on --disable / --enable.
  fs.unlinkSync(codexSkill)
  fs.unlinkSync(dshSkill)
  run(['--target', 'codex'])
  run(['--target', 'dsh'])
  save(codexSkill + '.disabled', codexSkillBytes)
  save(dshSkill + '.disabled', dshSkillBytes)
  run(['--target', 'codex', '--disable'], false)
  run(['--target', 'dsh', '--disable'], false)
  assert.ok(fs.readFileSync(codexSkill + '.disabled').equals(codexSkillBytes))
  assert.ok(fs.readFileSync(dshSkill + '.disabled').equals(dshSkillBytes))
  assert.ok(fs.existsSync(codexSkill))
  assert.ok(fs.existsSync(dshSkill))
})

// 3. Regression A2: Antigravity legacy migration boundaries & batch zero-write preflight.
withSandbox(({ home, env, run }) => {
  const plugin = join(home, '.gemini/config/plugins/native-visual-ui')
  for (const manifest of [
    { name: 'native-visual-ui', version: '9.9.9' },
    { name: 'native-visual-ui', version: '1.3.0' },
    { name: 'native-visual-ui', version: '2.0.0' },
    { name: 'native-visual-ui', version: '1.0.0', author: { name: 'someone-else' } },
    { name: 'native-visual-ui', version: '1.1.0', repository: 'https://github.com/other/fork' },
    { name: 'native-visual-ui' }
  ]) {
    const raw = JSON.stringify(manifest)
    save(join(plugin, 'plugin.json'), raw)
    save(join(plugin, 'rules/AGENTS.md'), 'custom rule')
    run(['--target', 'all'], false)
    assert.equal(read(join(plugin, 'plugin.json')), raw)
    assert.equal(read(join(plugin, 'rules/AGENTS.md')), 'custom rule')
    assert.ok(!fs.existsSync(join(env.CODEX_HOME, 'AGENTS.md')), 'Batch failure must leave codex untouched')
    assert.ok(!fs.existsSync(join(env.DSH_HOME, 'AGENTS.md')), 'Batch failure must leave dsh untouched')
  }
  // Valid v1.1.x legacy migration succeeds and records migratedFrom + origins.
  save(join(plugin, 'plugin.json'), JSON.stringify({ name: 'native-visual-ui', version: '1.1.2' }))
  save(join(plugin, 'rules/AGENTS.md'), 'old v1.1 rule')
  run(['--target', 'antigravity'])
  const receipt = JSON.parse(read(join(plugin, '.native-visual-ui.json')))
  assert.equal(receipt.migratedFrom, '1.1.2')
  assert.equal(receipt.origins['rules/AGENTS.md'], 'migrated')
  assert.equal(receipt.origins['README.md'], 'created')
})

// 4. Regression A3: strict exclusive-line markers (LF, CRLF, BOM, trailing whitespace, inline notes).
withSandbox(({ env, run }) => {
  const b = '<!-- native-visual-ui:begin -->'
  const e = '<!-- native-visual-ui:end -->'
  for (const bad of [
    b + 'MY NOTE\nbody\n' + e + '\n',
    b + ' \nbody\n' + e + '\n',
    'prefix' + b + '\nbody\n' + e + '\n',
    b + '\nbody\nprefix' + e + '\n',
    b + '\nbody\n' + e + 'MY NOTE\n',
    b + '\nbody\n' + e + ' \n',
    b + e + '\n',
    e + '\nbody\n' + b + '\n',
    b + '\nbody\n' + b + '\n' + e + '\n'
  ]) {
    assert.equal(inspectMarkers(bad).state, 'damaged', bad)
    assert.throws(() => merge(bad, 'new'), /Ambiguous/)
  }
  // Valid LF, CRLF, BOM, BOM before begin, trailing spaces in surrounding user text.
  for (const text of [
    '\uFEFF# Title  \r\nBody  ',
    '\uFEFF# LF Title\nTrailing   ',
    'plain\nline2  \n',
    'crlf\r\nline2\t\r\n'
  ]) {
    const installed = merge(text, 'v1')
    const updated = merge(installed, 'v2')
    assert.equal(merge(updated, null), text)
  }
  assert.equal(merge('\uFEFF' + b + '\r\nv1\r\n' + e + '\r\nuser\r\n', null), '\uFEFFuser\r\n')

  // Full CLI check: damaged marker leaves entire file byte-for-byte unchanged.
  run(['--target', 'codex'])
  const agents = join(env.CODEX_HOME, 'AGENTS.md')
  const tampered = read(agents).replace(b, b + 'MY NOTE')
  save(agents, tampered)
  run(['--target', 'codex'], false)
  assert.equal(read(agents), tampered)
})

// 5. Regression B1 & B3: dsh cleanup without web-app, single-item array, unknown/corrupt config, multi-bundles, exact round-trip.
withSandbox(({ env, run, runJson }) => {
  const profile = join(env.DSH_HOME, 'profiles/desktop/package.json')
  const client = join(env.DSH_HOME, 'profiles/desktop/node_modules/dsh-native-visual-ui/client.js')
  const prettyMulti = '\uFEFF{\r\n' +
    '  "other": {\r\n' +
    '    "bundles": [\r\n' +
    '      "leave-me"\r\n' +
    '    ]\r\n' +
    '  },\r\n' +
    '  "dsh": {\r\n' +
    '    "profile": {\r\n' +
    '      "bundles": [\r\n' +
    '        "@deepseek-ai/dsh-base",\r\n' +
    '        "@deepseek-ai/dsh-web-app",\r\n' +
    '        "custom"\r\n' +
    '      ]\r\n' +
    '    }\r\n' +
    '  }\r\n' +
    '}\r\n'
  save(profile, prettyMulti)
  run(['--target', 'dsh'])
  const installedCfg = JSON.parse(read(profile).replace(/^\uFEFF/, ''))
  assert.deepEqual(installedCfg.other.bundles, ['leave-me'])
  assert.deepEqual(installedCfg.dsh.profile.bundles, ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'custom', 'dsh-native-visual-ui'])
  assert.ok(fs.existsSync(client))
  // Uninstall restores EXACT original bytes including BOM, CRLF, and indentation!
  run(['--target', 'dsh', '--uninstall'])
  assert.equal(read(profile), prettyMulti)
  assert.ok(!fs.existsSync(client))

  // Single-element bundles array (only dsh-native-visual-ui remaining) -> disable & uninstall cleanly yield [].
  run(['--target', 'dsh'])
  save(profile, JSON.stringify({ dsh: { profile: { bundles: ['dsh-native-visual-ui'] } } }))
  run(['--target', 'dsh', '--disable'])
  assert.deepEqual(JSON.parse(read(profile)).dsh.profile.bundles, [])
  assert.match(run(['--target', 'dsh', '--disable']), /0 changes/)
  run(['--target', 'dsh', '--uninstall'])
  assert.deepEqual(JSON.parse(read(profile)).dsh.profile.bundles, [])

  // Unknown profile structure without dsh.profile.bundles -> left intact on uninstall.
  save(profile, prettyMulti)
  run(['--target', 'dsh'])
  const unknownCfg = '{"name":"custom-unknown-profile"}\n'
  save(profile, unknownCfg)
  run(['--target', 'dsh', '--uninstall'])
  assert.equal(read(profile), unknownCfg)
  assert.ok(!fs.existsSync(client))

  // Unparseable corrupted package.json -> left intact, exits 1 with guidance.
  save(profile, prettyMulti)
  run(['--target', 'dsh'])
  const corrupt = '{ "dsh": broken'
  save(profile, corrupt)
  run(['--target', 'dsh', '--uninstall'], false)
  assert.equal(read(profile), corrupt)
  // Fix profile JSON -> uninstall now succeeds in batch mode with other hosts!
  save(profile, JSON.stringify({ dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'dsh-native-visual-ui'] } } }))
  run(['--target', 'codex'])
  run(['--target', 'all', '--uninstall'])
  assert.deepEqual(JSON.parse(read(profile)).dsh.profile.bundles, ['@deepseek-ai/dsh-base'])
  assert.equal(runJson(['--status', '--target', 'dsh']).hosts[0].state, 'not_installed')

  // Deduplicate duplicate entries via patchDshBundles and --repair.
  const dup = JSON.stringify({ dsh: { profile: { bundles: ['@deepseek-ai/dsh-web-app', 'dsh-native-visual-ui', 'dsh-native-visual-ui'] } } })
  assert.deepEqual(JSON.parse(patchDshBundles(dup, 'dsh-native-visual-ui', true)).dsh.profile.bundles,
    ['@deepseek-ai/dsh-web-app', 'dsh-native-visual-ui'])
  assert.deepEqual(JSON.parse(patchDshBundles(dup, 'dsh-native-visual-ui', false)).dsh.profile.bundles,
    ['@deepseek-ai/dsh-web-app'])
})

// 6. Regression B2: missing profile never creates orphan files, preserves recovery info, registers once on restore.
withSandbox(({ env, run, runJson }) => {
  const profileDir = join(env.DSH_HOME, 'profiles/desktop')
  const profile = join(profileDir, 'package.json')
  const client = join(profileDir, 'node_modules/dsh-native-visual-ui/client.js')
  save(profile, JSON.stringify({ dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } } }))
  run(['--target', 'dsh'])
  assert.equal(runJson(['--status', '--target', 'dsh']).hosts[0].state, 'enabled')

  // Move profile away -> update must NOT recreate client files or print Chat extension.
  fs.renameSync(profileDir, profileDir + '-saved')
  const out = run(['--target', 'dsh'])
  assert.ok(!fs.existsSync(client))
  assert.ok(!out.includes('Chat extension:'))
  assert.equal(runJson(['--status', '--target', 'dsh']).hosts[0].state, 'needs_repair')

  // Restore profile -> update re-enables cleanly and registers ONCE!
  fs.renameSync(profileDir + '-saved', profileDir)
  const restored = run(['--target', 'dsh'])
  assert.match(restored, /Chat extension: desktop/)
  const bundles = JSON.parse(read(profile)).dsh.profile.bundles
  assert.equal(bundles.filter(x => x === 'dsh-native-visual-ui').length, 1)
  assert.equal(runJson(['--status', '--target', 'dsh']).hosts[0].state, 'enabled')

  // Web profile auto-detection when NVU_DSH_PROFILE is unset.
  run(['--target', 'dsh', '--uninstall'])
  fs.rmSync(profileDir, { recursive: true, force: true })
  const webProfile = join(env.DSH_HOME, 'profiles/web/package.json')
  save(webProfile, JSON.stringify({ dsh: { profile: { bundles: ['@deepseek-ai/dsh-web-app'] } } }))
  const webRes = runJson(['--target', 'dsh'], true, undefined, { NVU_DSH_PROFILE: undefined })
  assert.equal(webRes.results[0].state, 'enabled')
  assert.equal(webRes.results[0].profile, 'web')
})

// 7. Regression D1: online payload integrity & version compatibility (zero writes across batch).
withSandbox(({ home, env, run }) => {
  const source = read(join(root, 'scripts/install.mjs'))
  const ag = join(home, '.gemini/config/plugins/native-visual-ui')
  const makeMock = overrideJs =>
    `globalThis.fetch = async url => { const rel = url.slice(base.length + 1); ${overrideJs} return new Response(fs.readFileSync(rel)) }\n`

  for (const badOverride of [
    "if (rel === 'plugin.json') return new Response('truncated')",
    "if (rel === 'hooks.json') return new Response('truncated')",
    "if (rel === 'sidecars/panel/sidecar.json') return new Response('{}')",
    "if (rel === 'plugin.json') return new Response(JSON.stringify({ name: 'wrong', version: '1.3.0' }))",
    "if (rel === 'plugin.json') return new Response(JSON.stringify({ ...JSON.parse(fs.readFileSync(rel,'utf8')), version: '2.0.0' }))",
    "if (rel === 'adapters/dsh/client/package.json') return new Response('truncated')",
    "if (rel === 'adapters/dsh/client/package.json') return new Response(JSON.stringify({ name: 'dsh-native-visual-ui', version: '9.0.0' }))",
    "if (rel === 'adapters/codex/AGENTS.md') return new Response('corrupted rule without required markers')",
    "if (rel === 'adapters/dsh/AGENTS.md') return new Response('Native Visual UI VISUAL_META initialState DeepSeek Harness <!-- native-visual-ui:begin -->')"
  ]) {
    run(['--target', 'all'], false, makeMock(badOverride) + source)
    assert.ok(!fs.existsSync(ag), 'Zero writes to antigravity on D1 failure: ' + badOverride)
    assert.ok(!fs.existsSync(join(env.CODEX_HOME, 'AGENTS.md')), 'Zero writes to codex on D1 failure: ' + badOverride)
    assert.ok(!fs.existsSync(join(env.DSH_HOME, 'AGENTS.md')), 'Zero writes to dsh on D1 failure: ' + badOverride)
  }
})

// 8. Regression: 6 states, --diagnose, --repair (preserving disabled!), backup --restore, and stale lock recovery.
withSandbox(({ home, env, run, runJson }) => {
  const codexSkill = join(env.CODEX_HOME, 'skills/native-visual-ui/SKILL.md')
  const codexAgents = join(env.CODEX_HOME, 'AGENTS.md')
  const dshProfile = join(env.DSH_HOME, 'profiles/desktop/package.json')

  // Initial: not_installed.
  assert.deepEqual(runJson(['--status']).hosts.map(h => h.state), ['not_installed', 'not_installed', 'not_installed'])

  // Install codex + dsh (without profile -> dsh is rules_only!).
  save(codexAgents, '# user header\n')
  run(['--target', 'codex'])
  run(['--target', 'dsh'])
  assert.equal(runJson(['--status', '--target', 'codex']).hosts[0].state, 'enabled')
  assert.equal(runJson(['--status', '--target', 'dsh']).hosts[0].state, 'rules_only')

  // Delete codex SKILL.md -> needs_repair -> --repair restores enabled!
  fs.unlinkSync(codexSkill)
  const broken = runJson(['--diagnose', '--target', 'codex']).hosts[0]
  assert.equal(broken.state, 'needs_repair')
  assert.equal(broken.canRepair, true)
  run(['--target', 'codex', '--repair'])
  assert.equal(runJson(['--status', '--target', 'codex']).hosts[0].state, 'enabled')

  // Repair on a DISABLED host must keep it disabled!
  run(['--target', 'codex', '--disable'])
  fs.unlinkSync(codexSkill + '.disabled')
  assert.equal(runJson(['--status', '--target', 'codex']).hosts[0].state, 'needs_repair')
  run(['--target', 'codex', '--repair'])
  assert.equal(runJson(['--status', '--target', 'codex']).hosts[0].state, 'disabled')
  assert.ok(!fs.existsSync(codexSkill) && fs.existsSync(codexSkill + '.disabled'))

  // Corrupt receipt -> read_error.
  const receiptPath = join(env.CODEX_HOME, '.native-visual-ui.json')
  const savedReceipt = read(receiptPath)
  save(receiptPath, '{broken')
  assert.equal(runJson(['--status', '--target', 'codex']).hosts[0].state, 'read_error')
  save(receiptPath, savedReceipt)

  // Now initialize dsh profile -> dsh rules_only becomes canRepair: true -> --repair upgrades to enabled!
  save(dshProfile, JSON.stringify({ dsh: { profile: { bundles: ['@deepseek-ai/dsh-web-app'] } } }))
  const ready = runJson(['--status', '--target', 'dsh']).hosts[0]
  assert.equal(ready.state, 'rules_only')
  assert.equal(ready.canRepair, true)
  run(['--target', 'dsh', '--repair'])
  assert.equal(runJson(['--status', '--target', 'dsh']).hosts[0].state, 'enabled')

  // Stale lock recovery (dead PID) succeeds automatically.
  const lockPath = join(home, '.native-visual-ui.lock')
  save(lockPath, JSON.stringify({ pid: 99999999, token: 'stale', action: 'install', createdAt: new Date().toISOString() }))
  run(['--target', 'dsh'])
  assert.ok(!fs.existsSync(lockPath))

  // P2-7: Corrupt / empty lockfile recovers once past stale TTL (never deadlocks permanently).
  save(lockPath, '')
  const past = new Date(Date.now() - 60000)
  fs.utimesSync(lockPath, past, past)
  run(['--target', 'dsh'])
  assert.ok(!fs.existsSync(lockPath))

  // Live lockfile blocks concurrent modification cleanly.
  save(lockPath, JSON.stringify({ pid: process.pid, token: 'active', action: 'install', createdAt: new Date().toISOString() }))
  run(['--target', 'dsh'], false)
  fs.unlinkSync(lockPath)

  // P2-8: Backup manifest & --restore recovers original AGENTS.md AND removes newly created SKILL.md & receipt!
  const backupsDir = join(home, '.native-visual-ui-backups')
  const firstBackup = fs.readdirSync(backupsDir).sort()[0]
  run(['--target', 'codex', '--enable'])
  assert.ok(read(codexAgents).includes('native-visual-ui:begin'))
  assert.ok(fs.existsSync(codexSkill))
  run(['--restore', join(backupsDir, firstBackup)])
  assert.equal(read(codexAgents), '# user header\n')
  assert.ok(!fs.existsSync(codexSkill), 'P2-8 --restore must remove newly created SKILL.md')
  assert.ok(!fs.existsSync(join(env.CODEX_HOME, '.native-visual-ui.json')), 'P2-8 --restore must remove newly created receipt')

  // P2-9: schemaVersion <= 0 rejected as read_error; plugin.json disabled:"false" string treated as false (parity with EXE).
  const agPlugin = join(home, '.gemini/config/plugins/native-visual-ui/plugin.json')
  const agReceipt = join(home, '.gemini/config/plugins/native-visual-ui/.native-visual-ui.json')
  const agHooks = join(home, '.gemini/config/plugins/native-visual-ui/hooks.json')
  const agSidecar = join(home, '.gemini/config/plugins/native-visual-ui/sidecars/panel/sidecar.json')
  run(['--target', 'antigravity'])
  const origReceiptText = read(agReceipt)
  const parsedRec = JSON.parse(origReceiptText)
  save(agReceipt, JSON.stringify({ ...parsedRec, schemaVersion: 0 }, null, 2) + '\n')
  assert.equal(runJson(['--status', '--target', 'antigravity']).hosts[0].state, 'read_error', 'P2-9 schemaVersion 0 must be read_error')
  save(agReceipt, origReceiptText)
  const parsedAg0 = JSON.parse(read(agPlugin))
  save(agPlugin, JSON.stringify({ ...parsedAg0, disabled: 'false' }, null, 2) + '\n')
  assert.equal(runJson(['--status', '--target', 'antigravity']).hosts[0].state, 'enabled', 'P2-9 string disabled:"false" must match EXE GetBool (false)')
  save(agPlugin, JSON.stringify(parsedAg0, null, 2) + '\n')

  // Antigravity disabled-flag drift can be repaired cleanly; custom edits stay protected.
  assert.equal(JSON.parse(read(agHooks))['native-visual-ui-guard'].enabled, true)
  assert.ok(fs.existsSync(agSidecar))
  // Disabling Antigravity synchronously disables hooks.json!
  run(['--target', 'antigravity', '--disable'])
  assert.equal(JSON.parse(read(agHooks))['native-visual-ui-guard'].enabled, false)
  assert.equal(runJson(['--status', '--target', 'antigravity']).hosts[0].state, 'disabled')
  run(['--target', 'antigravity', '--enable'])
  assert.equal(JSON.parse(read(agHooks))['native-visual-ui-guard'].enabled, true)
  const parsedAg = JSON.parse(read(agPlugin))
  save(agPlugin, JSON.stringify({ ...parsedAg, disabled: true }, null, 2) + '\n')
  assert.equal(runJson(['--status', '--target', 'antigravity']).hosts[0].state, 'needs_repair')
  run(['--target', 'antigravity', '--repair'])
  assert.equal(runJson(['--status', '--target', 'antigravity']).hosts[0].state, 'enabled')
  save(agPlugin, JSON.stringify({ ...parsedAg, disabled: true, description: 'custom user edit' }, null, 2) + '\n')
  run(['--target', 'antigravity', '--repair'], false)
  assert.equal(JSON.parse(read(agPlugin)).description, 'custom user edit')
  save(agPlugin, JSON.stringify(parsedAg, null, 2) + '\n')
})

// 9. v1.3.4 regressions: P1-1 (--restore must refuse to delete user-edited created files & manifests missing createdSha256)
// and P2-1 (`node --input-type=module -e "import './scripts/install.mjs'"` without argv[1] succeeds).
withSandbox(({ home, env, run, runJson }) => {
  const agDir = join(home, '.gemini/config/plugins/native-visual-ui')
  const parkedRule = join(agDir, 'rules/AGENTS.md.disabled')
  const activeRule = join(agDir, 'rules/AGENTS.md')
  run(['--target', 'antigravity'])
  const beforeBackups = new Set(fs.existsSync(join(home, '.native-visual-ui-backups')) ? fs.readdirSync(join(home, '.native-visual-ui-backups')) : [])
  run(['--target', 'antigravity', '--disable'])
  const disableBackup = fs.readdirSync(join(home, '.native-visual-ui-backups')).find(d => !beforeBackups.has(d))
  assert.ok(disableBackup, 'Expected backup directory created by --disable')
  assert.ok(fs.existsSync(parkedRule))

  // User appends custom text to the newly created parked rule file -> --restore MUST fail cleanly & preserve edits!
  const editedContent = read(parkedRule) + '\nlocal test edit\n'
  save(parkedRule, editedContent)
  const conflictRes = runJson(['--restore', join(home, '.native-visual-ui-backups', disableBackup)], false)
  assert.equal(conflictRes.ok, false)
  assert.match(conflictRes.error, /Refusing to delete user-modified file during restore/i)
  assert.equal(read(parkedRule), editedContent, 'P1-1 user-edited parked file must remain intact')
  assert.ok(!fs.existsSync(activeRule), 'P1-1 failed preflight must not partially restore other files')

  // Legacy manifest missing createdSha256 on created:true entry MUST also refuse to delete blindly!
  const manPath = join(home, '.native-visual-ui-backups', disableBackup, 'manifest.json')
  const origMan = read(manPath)
  const stripped = JSON.parse(origMan)
  for (const e of stripped.files) delete e.createdSha256
  save(manPath, JSON.stringify(stripped, null, 2) + '\n')
  const legacyRes = runJson(['--restore', join(home, '.native-visual-ui-backups', disableBackup)], false)
  assert.equal(legacyRes.ok, false)
  assert.match(legacyRes.error, /missing createdSha256/i)
  assert.equal(read(parkedRule), editedContent)
  save(manPath, origMan)

  // Revert user edit -> --restore succeeds cleanly and removes the untouched parked file!
  const cleanParked = editedContent.slice(0, editedContent.length - '\nlocal test edit\n'.length)
  save(parkedRule, cleanParked)
  run(['--restore', join(home, '.native-visual-ui-backups', disableBackup)])
  assert.ok(!fs.existsSync(parkedRule))
  assert.ok(fs.existsSync(activeRule))

  // P2-1: programmatic import via `node --input-type=module -e` with undefined process.argv[1] succeeds!
  const imp = spawnSync(process.execPath, ['--input-type=module', '-e', "import './scripts/install.mjs'"], {
    cwd: root, env, encoding: 'utf8'
  })
  assert.equal(imp.status, 0, 'P2-1 import failed: ' + imp.stderr)
})

console.log('PASS installation, ownership guards, legacy migration, strict markers, dsh B1/B2/B3, payload D1, 6-state diagnostics, repair, locking, backup/restore and uninstall')
