#!/usr/bin/env node
// Native Visual UI Right-Hand Sidecar Panel (dual-mode: Antigravity SidecarApp + standalone loopback HTTP).
import * as crypto from 'node:crypto'
import * as fs from 'node:fs'
import * as http from 'node:http'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  readHistory,
  readSettings,
  resetHistory,
  resolveStateDir,
  writeSettings
} from '../../hooks/lib/common.mjs'
import { inspectAllHosts } from '../../hooks/lib/hosts.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PLUGIN_ROOT = resolve(__dirname, '../..')
const HTML_PATH = join(__dirname, 'index.html')
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'X-Content-Type-Options': 'nosniff'
}
const STANDALONE_SECURITY_HEADERS = {
  ...NO_STORE_HEADERS,
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
}

function readPluginVersion(root = PLUGIN_ROOT) {
  try {
    return JSON.parse(fs.readFileSync(join(root, 'plugin.json'), 'utf8')).version || '1.3.3'
  } catch {
    return '1.3.3'
  }
}

function findInstallerScript(root = PLUGIN_ROOT) {
  const candidates = [
    join(root, 'scripts', 'install.mjs'),
    resolve(root, '../../scripts/install.mjs')
  ]
  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  return null
}

function queryHostsStatus(root, env) {
  const installer = findInstallerScript(root)
  if (installer) {
    try {
      const out = execFileSync(process.execPath, [installer, '--status', '--json'], {
        env,
        encoding: 'utf8',
        timeout: 8000,
        windowsHide: true
      })
      const parsed = JSON.parse(out)
      return { available: true, canRunActions: true, source: 'installer', hosts: Array.isArray(parsed.hosts) ? parsed.hosts : [] }
    } catch {}
  }
  try {
    return { available: true, canRunActions: false, source: 'builtin', hosts: inspectAllHosts(env) }
  } catch (err) {
    return { available: false, canRunActions: false, source: 'error', hosts: [], error: err?.message || String(err) }
  }
}

function runHostAction(root, env, { host, action }) {
  const validHosts = new Set(['antigravity', 'codex', 'dsh', 'auto', 'all'])
  const validActions = new Set(['--enable', '--disable', '--repair', '--diagnose', ''])
  if (!validHosts.has(host) || !validActions.has(action)) {
    return { status: 400, body: { ok: false, error: 'Invalid host or action.' } }
  }
  const installer = findInstallerScript(root)
  if (!installer) {
    return { status: 404, body: { ok: false, error: 'Bundled installer script not available.' } }
  }
  const args = [installer, '--target', host]
  if (action) args.push(action)
  args.push('--json')
  try {
    const out = execFileSync(process.execPath, args, {
      env,
      encoding: 'utf8',
      timeout: 20000,
      windowsHide: true
    })
    return { status: 200, body: JSON.parse(out) }
  } catch (err) {
    const stdout = err?.stdout ? String(err.stdout).trim() : ''
    try {
      const parsed = JSON.parse(stdout)
      return { status: 400, body: parsed }
    } catch {
      return { status: 500, body: { ok: false, error: err?.message || 'Action failed' } }
    }
  }
}

export function renderPanelHtml(csrfToken) {
  const template = fs.readFileSync(HTML_PATH, 'utf8')
  return template.replace('__NVU_CSRF_TOKEN__', JSON.stringify(csrfToken))
}

export function dispatchApi(route, rawData, { stateDir, pluginRoot = PLUGIN_ROOT, env = process.env } = {}) {
  const body = rawData && typeof rawData === 'object' && !Array.isArray(rawData) ? rawData : {}
  if (route === '/api/state') {
    return {
      status: 200,
      body: {
        ok: true,
        version: readPluginVersion(pluginRoot),
        settings: readSettings(stateDir),
        history: readHistory(stateDir),
        hosts: queryHostsStatus(pluginRoot, env)
      }
    }
  }
  if (route === '/api/settings') {
    const settings = writeSettings(stateDir, body)
    return {
      status: 200,
      body: {
        ok: true,
        settings,
        history: readHistory(stateDir)
      }
    }
  }
  if (route === '/api/reset-stats') {
    const history = resetHistory(stateDir)
    return { status: 200, body: { ok: true, history } }
  }
  if (route === '/api/host-action') {
    return runHostAction(pluginRoot, env, { host: body.host, action: body.action ?? '' })
  }
  return { status: 404, body: { ok: false, error: 'Not found' } }
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ba.length !== bb.length) return false
  return crypto.timingSafeEqual(ba, bb)
}

export function isAllowedLocalRequest(req, boundPort = null) {
  const hostRaw = String(req?.headers?.host || '').trim()
  const hostMatch = /^(127\.0\.0\.1|localhost|\[::1\])(?::(\d+))?$/i.exec(hostRaw)
  if (!hostMatch) return false
  const hostPort = hostMatch[2] ? Number(hostMatch[2]) : 80
  if (Number.isInteger(boundPort) && boundPort > 0 && hostPort !== boundPort) return false

  const fetchSite = String(req?.headers?.['sec-fetch-site'] || '').trim().toLowerCase()
  if (fetchSite && !['same-origin', 'none', 'same-site'].includes(fetchSite)) return false

  const originRaw = String(req?.headers?.origin || '').trim()
  if (originRaw) {
    let originUrl
    try { originUrl = new URL(originRaw) } catch { return false }
    if (originUrl.protocol !== 'http:') return false
    const originHost = originUrl.hostname.toLowerCase()
    if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(originHost)) return false
    const originPort = originUrl.port ? Number(originUrl.port) : 80
    if (originPort !== hostPort) return false
  }
  return true
}

export function createStandaloneServer({
  stateDir = resolveStateDir(process.env),
  csrfToken = crypto.randomBytes(24).toString('hex'),
  pluginRoot = PLUGIN_ROOT,
  env = process.env
} = {}) {
  const server = http.createServer((req, res) => {
    const addr = server.address()
    const boundPort = addr && typeof addr === 'object' ? addr.port : null
    if (!isAllowedLocalRequest(req, boundPort)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', ...STANDALONE_SECURITY_HEADERS })
      res.end(JSON.stringify({ ok: false, error: 'Forbidden host or origin' }))
      return
    }
    const url = (req.url || '/').split('?')[0]
    if (req.method === 'GET' && url === '/') {
      const html = renderPanelHtml(csrfToken)
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...STANDALONE_SECURITY_HEADERS })
      res.end(html)
      return
    }
    if (req.method === 'POST' && url.startsWith('/api/')) {
      const token = String(req.headers['x-nvu-csrf'] || '')
      if (!timingSafeEqualStr(token, csrfToken)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', ...STANDALONE_SECURITY_HEADERS })
        res.end(JSON.stringify({ ok: false, error: 'Invalid CSRF token' }))
        return
      }
      let raw = ''
      let tooBig = false
      req.setEncoding('utf8')
      req.on('data', chunk => {
        raw += chunk
        if (raw.length > 32 * 1024) tooBig = true
      })
      req.on('end', () => {
        if (tooBig) {
          res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8', ...STANDALONE_SECURITY_HEADERS })
          res.end(JSON.stringify({ ok: false, error: 'Payload too large' }))
          return
        }
        let parsed = {}
        if (raw.trim()) {
          try { parsed = JSON.parse(raw) }
          catch {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', ...STANDALONE_SECURITY_HEADERS })
            res.end(JSON.stringify({ ok: false, error: 'Invalid JSON' }))
            return
          }
        }
        const out = dispatchApi(url, parsed, { stateDir, pluginRoot, env })
        res.writeHead(out.status, { 'Content-Type': 'application/json; charset=utf-8', ...STANDALONE_SECURITY_HEADERS })
        res.end(JSON.stringify(out.body))
      })
      return
    }
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', ...STANDALONE_SECURITY_HEADERS })
    res.end(JSON.stringify({ ok: false, error: 'Not found' }))
  })
  return { server, csrfToken }
}

async function loadSidecarSdk() {
  const candidates = []
  if (dirname(PLUGIN_ROOT).toLowerCase().endsWith('plugins')) {
    candidates.push(join(dirname(dirname(PLUGIN_ROOT)), 'node_modules', 'sidecar_sdk', 'index.mjs'))
  }
  const home = process.env.USERPROFILE || process.env.HOME
  if (home) {
    candidates.push(join(home, '.gemini', 'config', 'node_modules', 'sidecar_sdk', 'index.mjs'))
  }
  for (const sdkPath of candidates) {
    if (!fs.existsSync(sdkPath)) continue
    try {
      const mod = await import(pathToFileURL(sdkPath).href)
      if (mod?.SidecarApp) return mod
    } catch {}
  }
  try {
    const mod = await import('sidecar_sdk')
    if (mod?.SidecarApp) return mod
  } catch {}
  return null
}

// Chromium / WHATWG Fetch unsafe ephemeral ports (avoid ERR_UNSAFE_PORT when binding port 0).
export const WHATWG_BAD_EPHEMERAL_PORTS = Object.freeze(new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061,
  6000, 6566, 6665, 6666, 6667, 6668, 6669, 6697, 10080
]))

export function shouldUseSidecarSdk(env, hasSidecarApp) {
  if (!hasSidecarApp) return false
  if (env?.NVU_PANEL_STANDALONE === '1' || env?.SIDECAR_FORCE_HTTP === '1') return false
  return Boolean(
    env?.ANTIGRAVITY_LS_ADDRESS?.trim() &&
    env?.ANTIGRAVITY_CSRF_TOKEN?.trim() &&
    env?.ANTIGRAVITY_SIDECAR_WEB_PORT?.trim() &&
    env?.ANTIGRAVITY_SIDECAR_UI_TOKEN?.trim()
  )
}

export async function listenOnSafeLoopbackPort(server, port = 0, { host = '127.0.0.1', maxAttempts = 24 } = {}) {
  const attempts = port === 0 ? Math.max(1, maxAttempts) : 1
  for (let i = 0; i < attempts; i++) {
    await new Promise((resolveListen, rejectListen) => {
      const onErr = err => rejectListen(err)
      server.once('error', onErr)
      server.listen(port, host, () => {
        server.off('error', onErr)
        resolveListen()
      })
    })
    const addr = server.address()
    const bound = typeof addr === 'object' && addr ? addr.port : port
    if (port !== 0 || !WHATWG_BAD_EPHEMERAL_PORTS.has(bound)) return bound
    if (i + 1 < attempts) await new Promise(done => server.close(done))
  }
  const addr = server.address()
  return typeof addr === 'object' && addr ? addr.port : port
}

async function main() {
  const stateDir = resolveStateDir(process.env)
  const csrfToken = crypto.randomBytes(24).toString('hex')
  const forceStandalone = process.env.NVU_PANEL_STANDALONE === '1' || process.env.SIDECAR_FORCE_HTTP === '1'
  const sdk = forceStandalone ? null : await loadSidecarSdk()

  if (shouldUseSidecarSdk(process.env, Boolean(sdk?.SidecarApp))) {
    const app = new sdk.SidecarApp()
    const SidecarResponse = sdk.Response || null
    const wrapJson = out => {
      const serialized = JSON.stringify(out.body)
      if (SidecarResponse) {
        return new SidecarResponse(serialized, {
          status: out.status,
          contentType: 'application/json; charset=utf-8',
          headers: NO_STORE_HEADERS
        })
      }
      return out.body
    }
    if (typeof app.page === 'function') {
      app.page('/', () => {
        const html = renderPanelHtml(csrfToken)
        if (SidecarResponse) {
          return new SidecarResponse(html, {
            status: 200,
            contentType: 'text/html; charset=utf-8',
            headers: NO_STORE_HEADERS
          })
        }
        return html
      })
    }
    for (const route of ['/api/state', '/api/settings', '/api/reset-stats', '/api/host-action']) {
      app.api(route, rawData => wrapJson(dispatchApi(route, rawData, { stateDir, pluginRoot: PLUGIN_ROOT, env: process.env })), 'POST')
    }
    process.once('SIGTERM', () => { Promise.resolve(app.close?.()).finally(() => process.exit(0)) })
    process.once('SIGINT', () => { Promise.resolve(app.close?.()).finally(() => process.exit(0)) })
    await app.run()
    return
  }

  const port = Number.parseInt(process.env.NVU_PANEL_PORT || '0', 10) || 0
  const { server } = createStandaloneServer({ stateDir, csrfToken, pluginRoot: PLUGIN_ROOT, env: process.env })
  const boundPort = await listenOnSafeLoopbackPort(server, port, { host: '127.0.0.1' })
  console.log('[native-visual-ui panel] listening at http://127.0.0.1:' + boundPort)
  process.once('SIGTERM', () => server.close(() => process.exit(0)))
  process.once('SIGINT', () => server.close(() => process.exit(0)))
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error('[native-visual-ui panel] fatal:', err?.message || err)
    process.exitCode = 1
  })
}
