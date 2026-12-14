import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { root, render } from './build.mjs'
import { filesFor } from './install.mjs'
import { checkExample } from './check-example.mjs'

const read = file => readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n')
const repo = 'poisonous-sheep/antigravity-native-visual-ui'
const raw = 'https://raw.githubusercontent.com/' + repo + '/main'
const hosts = ['antigravity', 'codex', 'dsh']
const manifest = JSON.parse(read('plugin.json'))
const allowed = new Set(['name', 'displayName', 'description', 'version', 'logo',
  'suggestedPrompts', 'author', 'homepage', 'repository', 'disabled'])
for (const key of Object.keys(manifest)) assert.ok(allowed.has(key), 'Unknown manifest field ' + key)
assert.equal(manifest.name, 'native-visual-ui')
assert.match(manifest.version, /^\d+\.\d+\.\d+$/)
assert.ok(manifest.displayName && manifest.description?.length > 20)
assert.equal(manifest.repository, 'https://github.com/' + repo)
assert.ok(Array.isArray(manifest.suggestedPrompts) && manifest.suggestedPrompts.length === 3)
assert.ok(manifest.suggestedPrompts.every(s => typeof s === 'string' && s.trim()))
assert.equal(manifest.logo, 'assets/logo.svg')
assert.match(read(manifest.logo), /<svg\b[^>]*viewBox="0 0 128 128"/)

const includes = (file, tokens) => {
  const content = read(file)
  for (const token of tokens) assert.ok(content.includes(token), file + ' missing ' + token)
}
for (const file of ['install.ps1', 'install.sh']) {
  includes(file, [raw, 'scripts/install.mjs', '--input-type=module', ...hosts])
}
includes('scripts/install.mjs', [raw, 'native-visual-ui:begin', 'native-visual-ui:end',
  'CODEX_HOME', 'DSH_HOME', '--target', '--uninstall', '--enable', '--disable', ...hosts])
includes('windows/Installer.cs', ['--smoke-test', ...hosts])
includes('windows/Manager.cs', ['--enable', '--disable', '--uninstall'])
includes('windows/Manager.xaml', ['CheckBox', 'Clients', 'History', 'Update'])
includes('windows/build.ps1', ['filesFor', 'NativeVisualUI.exe', '--smoke-test'])
const client = JSON.parse(read('adapters/dsh/client/package.json'))
assert.equal(client.version, manifest.version)
assert.equal(client.dsh.client.platform, 'web')
assert.equal(client.exports['./client'], './client.js')
includes('adapters/dsh/client/cordis.patch.yml', ['name: ' + client.name])
includes('adapters/dsh/client/client.js', [client.name, 'conversation.chat.turnTail',
  'developerTools.enabled', 'workspaceFiles.readBytes', 'VISUAL_META', 'allow-scripts', 'revokeObjectURL'])
assert.doesNotMatch(read('adapters/dsh/client/client.js'), /allow-same-origin|allow-popups/)
assert.doesNotMatch(read('scripts/install.mjs'), /[^\x00-\x7F]/, 'PS 5.1 stdin requires ASCII')
assert.doesNotMatch(read('install.sh'), /^\uFEFF/)
assert.ok(!readFileSync(join(root, 'install.sh')).includes(13), 'Use LF for Bash')
includes('LICENSE', ['MIT License'])
includes('.gitignore', ['.native-visual-ui/'])
for (const doc of ['README.md', 'README.en.md']) {
  includes(doc, [raw + '/install.sh', raw + '/install.ps1', 'examples/migration.html',
    'examples/token-bucket.html', 'VISUAL_META', '--target', '--uninstall', ...hosts])
  for (const [, link] of read(doc).matchAll(/\]\(([^)]+)\)/g)) {
    if (!/^(https?:|#)/.test(link)) assert.ok(statSync(join(root, link)).isFile(), doc + ': ' + link)
  }
}

const sizes = {}
for (const host of hosts) {
  const files = filesFor(host)
  const built = render(host)
  const [rules, skill] = Object.keys(built)
  for (const file of files) assert.ok(statSync(join(root, file)).size, 'Missing ' + file)
  for (const [file, content] of Object.entries(built)) {
    assert.ok(files.includes(file), 'Installer omits ' + file)
    assert.equal(read(file), content, 'Generated file drift: ' + file + '. Run node scripts/build.mjs')
    includes(file, ['native-visual-ui', 'VISUAL_META', 'initialState'])
  }
  sizes[host] = statSync(join(root, rules)).size
  assert.ok(sizes[host] < 24000, rules + ' must be smaller than 24 KB')
  assert.doesNotMatch(read(rules), /^\s*---/)
  const header = /^---\nname: native-visual-ui\ndescription: ("[^\n]+")\n---\n/.exec(read(skill))
  assert.ok(header && JSON.parse(header[1]).length > 20, 'Invalid skill header ' + skill)
  includes(skill, ['Before', 'Diff', 'DAG', 'token bucket', 'IntersectionObserver', 'prefers-reduced-motion'])
  if (host === 'antigravity') {
    for (const path of ['plugin.json', 'README.md', manifest.logo]) assert.ok(files.includes(path))
    includes(rules, ['generative_ui', '<agent-embed src="file:///', '<= 450px',
      'themechange', 'IntersectionObserver', 'h-screen', '100vh', '--foreground'])
    assert.deepEqual(read(rules).match(/https:\/\/[^\s'"\x60]+/g),
      ['https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js'])
  } else {
    const priority = host === 'codex' ? 'built-in `visualize`' : '`present`'
    for (const file of [rules, skill]) {
      const doc = read(file)
      assert.ok(doc.includes(priority) && doc.indexOf(priority) < doc.indexOf('### Fallback'))
    }
    includes(rules, ['ASCII', 'Mermaid', 'prefers-color-scheme', '.native-visual-ui/previews/',
      host === 'codex' ? 'Codex' : 'DeepSeek Harness'])
    assert.doesNotMatch(read(skill) + read(rules), /<agent-embed|generative_ui|www\.gstatic\.com/)
  }
}

const ids = new Set()
function checkDirectory(dir) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const file = dir + '/' + entry.name
    if (entry.isDirectory()) checkDirectory(file)
    else if (/\.html?$/i.test(file)) {
      const { id } = checkExample(read(file), file)
      assert.ok(!ids.has(id), 'Duplicate VISUAL_META.id ' + id)
      ids.add(id)
    }
  }
}
checkDirectory('examples')
assert.ok(ids.size >= 2)
const sample = read('examples/migration.html')
for (const bad of ['<script src="vendor.js"></script>', '<script>const = 1</script>',
  '<style>body{height:100vh}</style>', '<img src="https://example.org/">',
  '<script>fetch("/data")</script>', '<canvas></canvas>']) {
  assert.throws(() => checkExample(sample + bad), Error, 'Missed invalid example: ' + bad)
}
assert.throws(() => checkExample(sample.replace('"id"', 'id')), /Invalid VISUAL_META/)

// Validate Antigravity hooks.json, sidecar.json, and all 3 standalone built-in plugin packages.
const hooksCfg = JSON.parse(read('hooks.json'))
assert.ok(hooksCfg['native-visual-ui-guard']?.PreInvocation?.length)
assert.ok(hooksCfg['native-visual-ui-guard']?.PostToolUse?.length)
assert.ok(hooksCfg['native-visual-ui-guard']?.Stop?.length)
const sidecarCfg = JSON.parse(read('sidecars/panel/sidecar.json'))
assert.equal(sidecarCfg.has_web_ui, true)
assert.equal(sidecarCfg.ui_config?.views?.[0]?.entrypoint, 'SIDECAR_UI_ENTRYPOINT_AUX_PANE')
for (const pkgPath of [
  'plugins/antigravity-native-visual-ui/plugin.json',
  'plugins/antigravity-native-visual-ui/hooks.json',
  'plugins/antigravity-native-visual-ui/sidecars/panel/sidecar.json',
  'plugins/codex-native-visual-ui/.codex-plugin/plugin.json',
  'plugins/codex-native-visual-ui/hooks.json',
  'plugins/codex-native-visual-ui/scripts/check-visual.mjs',
  'plugins/dsh-native-visual-ui/package.json',
  'plugins/dsh-native-visual-ui/cordis.patch.yml',
  'plugins/dsh-native-visual-ui/index.js',
  'plugins/dsh-native-visual-ui/client.js'
]) {
  assert.ok(statSync(join(root, pkgPath)).size > 0, 'Missing standalone plugin artifact: ' + pkgPath)
}

console.log(JSON.stringify({ status: 'PASS', version: manifest.version,
  ruleBytes: sizes, examples: [...ids], plugins: ['antigravity-native-visual-ui', 'codex-native-visual-ui', 'dsh-native-visual-ui'] }, null, 2))
