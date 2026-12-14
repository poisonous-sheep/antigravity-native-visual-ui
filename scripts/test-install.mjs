// Integration tests use a fresh home with no host binaries on PATH.
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { root } from './build.mjs'
import { merge } from './install.mjs'

const parent = resolve(tmpdir())
const home = fs.mkdtempSync(join(parent, 'nvu test-'))
const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, 'custom codex'),
  DSH_HOME: join(home, 'custom dsh'), NVU_DSH_PROFILE: 'desktop', PATH: '' }
const codex = join(env.CODEX_HOME, 'AGENTS.md')
const dsh = join(env.DSH_HOME, 'AGENTS.md')
const plugin = join(home, '.gemini/config/plugins/native-visual-ui')
const read = file => fs.readFileSync(file, 'utf8')
const save = (file, data) => {
  fs.mkdirSync(dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
}
function run(args, success = true, input) {
  const entry = input ? ['--input-type=module', '-'] : ['scripts/install.mjs']
  const result = spawnSync(process.execPath, [...entry, ...args], { cwd: root, env, encoding: 'utf8', input })
  assert.equal(result.status, success ? 0 : 1, result.stderr || result.error?.message || result.stdout)
  return result.stdout
}

try {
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
  const metadata = JSON.stringify({ private: true, dsh: { profile: { bundles: [
    '@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'existing-user-bundle'
  ] } } }, null, 2) + '\n'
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
  console.log('PASS installation, upgrade, rollback guards, backups, markers, remote fixtures and uninstall')
} finally {
  if (dirname(home) === parent && home.startsWith(join(parent, 'nvu test-'))) {
    fs.rmSync(home, { recursive: true, force: true })
  }
}
