#!/usr/bin/env node
// Codex Native Visual UI checker, capability detector, and PostToolUse hook entrypoint.
import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { formatValidationSummary, isVisualHtmlCandidate, validateVisualHtml } from './validator.mjs'

export function detectCodexCapabilities(env = process.env) {
  const codexHome = resolve(env.CODEX_HOME || join(homedir(), '.codex'))
  const pluginsDir = join(codexHome, 'plugins')
  const configToml = join(codexHome, 'config.toml')
  const hasPluginsDir = fs.existsSync(pluginsDir)
  let configMentionsPlugins = false
  if (fs.existsSync(configToml)) {
    try {
      const toml = fs.readFileSync(configToml, 'utf8')
      configMentionsPlugins = /\[\s*plugins\b|plugins_dir|plugin/i.test(toml)
    } catch {}
  }
  const nativePluginSupported = hasPluginsDir || configMentionsPlugins
  return {
    codexHome,
    nativePluginSupported,
    recommendedMode: nativePluginSupported ? 'codex_plugin' : 'codex_home_merge',
    paths: {
      pluginDir: join(pluginsDir, 'native-visual-ui'),
      agentsMd: join(codexHome, 'AGENTS.md'),
      skillMd: join(codexHome, 'skills', 'native-visual-ui', 'SKILL.md')
    }
  }
}

function readStdin(timeoutMs = 1200) {
  return new Promise(done => {
    if (process.stdin.isTTY) return done('')
    let buf = ''
    let finished = false
    const end = () => { if (!finished) { finished = true; clearTimeout(t); done(buf) } }
    const t = setTimeout(end, timeoutMs)
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', c => { buf += c })
    process.stdin.on('end', end)
    process.stdin.on('error', end)
  })
}

export function runCodexHook(rawInput) {
  let payload
  try { payload = JSON.parse(rawInput) } catch { return {} }
  const args = payload?.toolCall?.args || payload?.tool_input || {}
  const filePath = args.Path || args.path || args.file_path || args.TargetFile
  if (typeof filePath !== 'string' || !/\.html?$/i.test(filePath) || !fs.existsSync(filePath)) return {}
  let html
  try { html = fs.readFileSync(filePath, 'utf8') } catch { return {} }
  if (!isVisualHtmlCandidate(filePath, html, { artifactDirectoryPath: payload?.artifactDirectoryPath })) return {}
  const fragment = !/^\s*<!doctype\s+html>/i.test(html)
  const res = validateVisualHtml(html, { host: 'codex', fragment })
  if (res.ok) return {}
  return {
    overwriteResult: 'File written (' + filePath + ').\n[native-visual-ui codex guard]\n' + formatValidationSummary(res, filePath)
  }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.includes('--detect')) {
    const info = detectCodexCapabilities(process.env)
    console.log(JSON.stringify(info, null, 2))
    return
  }
  if (args.includes('--hook')) {
    const raw = await readStdin()
    console.log(JSON.stringify(runCodexHook(raw)))
    return
  }
  const file = args.find(a => !a.startsWith('-'))
  if (!file) {
    console.error('Usage: check-visual.mjs <file.html> [--fragment] [--json] | --detect | --hook')
    process.exitCode = 2
    return
  }
  const html = fs.readFileSync(file, 'utf8')
  const fragment = args.includes('--fragment') || !/^\s*<!doctype\s+html>/i.test(html)
  const res = validateVisualHtml(html, { host: 'codex', fragment })
  if (args.includes('--json')) {
    console.log(JSON.stringify(res, null, 2))
  } else if (res.ok) {
    console.log('PASS ' + file + ' (' + res.stats.elapsedMs + 'ms)')
  } else {
    console.error(formatValidationSummary(res, file))
  }
  if (!res.ok) process.exitCode = 1
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    if (process.argv.includes('--hook')) console.log('{}')
    else { console.error(err?.message || err); process.exitCode = 1 }
  })
}
