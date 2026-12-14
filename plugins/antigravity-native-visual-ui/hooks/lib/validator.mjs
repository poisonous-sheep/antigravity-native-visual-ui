// Zero-dependency deterministic visual HTML/SVG quality guard shared across
// Antigravity hooks, Codex local checker, DeepSeek Harness backend, and tests.
import * as fs from 'node:fs'
import { resolve } from 'node:path'

export const RULES = {
  E1_META_MISSING: { level: 'error', summary: 'Missing VISUAL_META JSON comment within first 25 lines' },
  E2_META_SCHEMA: { level: 'error', summary: 'Invalid VISUAL_META JSON or missing id/title/summary/elements(id,visual,meaning)/initialState' },
  E3_JS_SYNTAX: { level: 'error', summary: 'Inline JavaScript syntax error' },
  E4_FORBIDDEN_ASSET: { level: 'error', summary: 'Disallowed external CDN/request/tag or unsafe sandbox directive' },
  E5_VIEWPORT_COLLAPSE: { level: 'error', summary: 'Viewport-relative height (h-screen/min-h-screen/100vh/height:100%) collapses inline embeds' },
  E6_ROOT_TOKEN_OVERRIDE: { level: 'error', summary: 'Redefining host semantic tokens on :root or referencing host-internal tokens' },
  E7_BROKEN_EMBED: { level: 'error', summary: '<agent-embed> points to a missing or empty local file' },
  W1_FONT_LT_12: { level: 'warn', summary: 'Text label font size smaller than 12px' },
  W2_CONTRAST_WHITE_WARN: { level: 'warn', summary: 'Hardcoded white text paired with --warning fill risks low contrast' },
  W3_EMOJI_CONTROL: { level: 'warn', summary: 'Raw emoji used inside playback control button instead of SVG icon' },
  W4_MOTION_LIFECYCLE: { level: 'warn', summary: 'Animated timer/RAF missing IntersectionObserver or prefers-reduced-motion' },
  W5_SIZE_BUDGET: { level: 'warn', summary: 'File exceeds size or inline height budget' }
}

const ALLOWED_AG_TAILWIND = 'https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js'
const META_RE = /<!--\s*VISUAL_META\s+([\s\S]*?)-->/
const SCRIPT_TAG_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi

function normalizePath(p) {
  if (typeof p !== 'string') return ''
  return p.replaceAll('\\', '/').replace(/^([A-Z]):/, (_, d) => d.toLowerCase() + ':').replace(/\/+$/, '')
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0
}

// Keep opening <script>/<style> tag attributes (e.g. <script src=...>) while removing inner code/CSS bodies
// so JS variable assignments like `const src = "R1"` or `let action = "retry"` never false-positive as HTML attrs.
export function stripScriptAndStyleBodies(html) {
  if (typeof html !== 'string') return ''
  return html
    .replace(/<script\b([^>]*)>[\s\S]*?<\/script\s*>/gi, '<script$1></script>')
    .replace(/<style\b([^>]*)>[\s\S]*?<\/style\s*>/gi, '<style$1></style>')
}

const REGEX_PREV_KEYWORDS = new Set([
  'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete',
  'new', 'else', 'do', 'await', 'yield', 'instanceof'
])

// Strip JS string literals, template text (preserving ${...} expressions), regex literals, and comments
// so prose descriptions mentioning "window.parent" or "fetch()" do not trigger E4_FORBIDDEN_ASSET.
export function stripJsStringsAndComments(code) {
  if (typeof code !== 'string' || !code) return ''
  let out = ''
  let i = 0
  const len = code.length
  let canRegex = true
  const tplBraceStack = []

  while (i < len) {
    const ch = code[i]
    const next = code[i + 1]

    // Line comment
    if (ch === '/' && next === '/') {
      i += 2
      while (i < len && code[i] !== '\n') i++
      out += ' '
      continue
    }
    // Block comment
    if (ch === '/' && next === '*') {
      i += 2
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) i++
      i = Math.min(len, i + 2)
      out += ' '
      continue
    }
    // Single or double quoted string
    if (ch === '"' || ch === "'") {
      const q = ch
      i++
      while (i < len) {
        if (code[i] === '\\') { i += 2; continue }
        if (code[i] === q) { i++; break }
        i++
      }
      out += '""'
      canRegex = false
      continue
    }
    // Template literal
    if (ch === '`') {
      i++
      out += '""'
      while (i < len) {
        if (code[i] === '\\') { i += 2; continue }
        if (code[i] === '`') { i++; break }
        if (code[i] === '$' && code[i + 1] === '{') {
          i += 2
          out += ' ('
          tplBraceStack.push(0)
          canRegex = true
          break
        }
        i++
      }
      if (!tplBraceStack.length) canRegex = false
      continue
    }
    // Resume template literal after matching `}` of `${...}`
    if (ch === '}' && tplBraceStack.length > 0) {
      if (tplBraceStack[tplBraceStack.length - 1] === 0) {
        tplBraceStack.pop()
        out += ') '
        i++
        while (i < len) {
          if (code[i] === '\\') { i += 2; continue }
          if (code[i] === '`') { i++; break }
          if (code[i] === '$' && code[i + 1] === '{') {
            i += 2
            out += ' ('
            tplBraceStack.push(0)
            canRegex = true
            break
          }
          i++
        }
        if (!tplBraceStack.length) canRegex = false
        continue
      }
      tplBraceStack[tplBraceStack.length - 1]--
      out += ch
      canRegex = false
      i++
      continue
    }
    if (ch === '{' && tplBraceStack.length > 0) {
      tplBraceStack[tplBraceStack.length - 1]++
      out += ch
      canRegex = true
      i++
      continue
    }
    // Regex literal
    if (ch === '/' && canRegex) {
      i++
      let inClass = false
      while (i < len) {
        if (code[i] === '\\') { i += 2; continue }
        if (code[i] === '[') { inClass = true; i++; continue }
        if (code[i] === ']') { inClass = false; i++; continue }
        if (code[i] === '/' && !inClass) { i++; break }
        if (code[i] === '\n') break
        i++
      }
      while (i < len && /[a-z]/i.test(code[i])) i++
      out += ' /r/ '
      canRegex = false
      continue
    }
    // Identifier / keyword
    if (/[A-Za-z_$]/.test(ch)) {
      let start = i
      i++
      while (i < len && /[A-Za-z0-9_$]/.test(code[i])) i++
      const word = code.slice(start, i)
      out += word
      canRegex = REGEX_PREV_KEYWORDS.has(word)
      continue
    }
    // Whitespace preserves canRegex
    if (/\s/.test(ch)) {
      out += ch
      i++
      continue
    }
    // Punctuation / operators
    out += ch
    if ('([{,;:?!=+*%&|^~<>'.includes(ch) || (ch === '-' && next !== '-')) {
      canRegex = true
    } else if (')]}.'.includes(ch) || /[0-9]/.test(ch)) {
      canRegex = false
    }
    i++
  }
  return out
}

export function isVisualHtmlCandidate(filePath, html = '', context = {}) {
  if (typeof filePath !== 'string' || !/\.html?$/i.test(filePath)) return false
  const normFile = normalizePath(filePath)
  if (normFile.includes('/.native-visual-ui/previews/')) return true
  if (context.artifactDirectoryPath) {
    const normArt = normalizePath(context.artifactDirectoryPath)
    if (normArt && (normFile === normArt || normFile.startsWith(normArt + '/'))) return true
  }
  if (typeof html === 'string' && META_RE.test(html.slice(0, 4096))) return true
  return false
}

export function parseVisualMeta(html, { fragment = false } = {}) {
  const headerRe = fragment
    ? /^\s*<!--\s*VISUAL_META\s+([\s\S]*?)-->/i
    : /^\s*<!doctype\s+html>\s*<!--\s*VISUAL_META\s+([\s\S]*?)-->/i
  const match = headerRe.exec(html)
  if (!match) {
    const anywhere = META_RE.exec(html)
    if (!anywhere) return { ok: false, code: 'E1_META_MISSING', message: 'Missing <!-- VISUAL_META {...} --> header immediately after doctype (or at fragment start).' }
    const lineNum = html.slice(0, anywhere.index).split('\n').length
    if (lineNum > 25) return { ok: false, code: 'E1_META_MISSING', message: 'VISUAL_META comment must appear within the first 25 lines (found at line ' + lineNum + ').' }
    return { ok: false, code: 'E1_META_MISSING', message: 'VISUAL_META must appear immediately after <!doctype html> (or at start of fragment).' }
  }
  if (match[0].split('\n').length > 25) {
    return { ok: false, code: 'E1_META_MISSING', message: 'VISUAL_META header exceeds the first 25 lines.' }
  }
  let meta
  try {
    meta = JSON.parse(match[1])
  } catch (err) {
    return { ok: false, code: 'E2_META_SCHEMA', message: 'Invalid VISUAL_META JSON: ' + err.message }
  }
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    return { ok: false, code: 'E2_META_SCHEMA', message: 'VISUAL_META must be a JSON object.' }
  }
  for (const field of ['id', 'title', 'summary']) {
    if (!isNonEmptyString(meta[field])) {
      return { ok: false, code: 'E2_META_SCHEMA', message: 'VISUAL_META missing non-empty string field: ' + field }
    }
  }
  if (!Array.isArray(meta.elements) || meta.elements.length === 0) {
    return { ok: false, code: 'E2_META_SCHEMA', message: 'VISUAL_META.elements must be a non-empty array.' }
  }
  for (let i = 0; i < meta.elements.length; i++) {
    const el = meta.elements[i]
    if (!el || typeof el !== 'object' || !isNonEmptyString(el.id) || !isNonEmptyString(el.visual) || !isNonEmptyString(el.meaning)) {
      return { ok: false, code: 'E2_META_SCHEMA', message: 'VISUAL_META.elements[' + i + '] must have non-empty id, visual, and meaning strings.' }
    }
  }
  if (!meta.initialState || typeof meta.initialState !== 'object' || Array.isArray(meta.initialState)) {
    return { ok: false, code: 'E2_META_SCHEMA', message: 'VISUAL_META.initialState must be a JSON object.' }
  }
  return { ok: true, meta, headerLength: match[0].length }
}

export function validateVisualHtml(html, options = {}) {
  const start = performance.now()
  const host = options.host || 'antigravity'
  const fragment = Boolean(options.fragment)
  const maxBytes = options.maxBytes ?? (host === 'dsh' ? 512 * 1024 : 2 * 1024 * 1024)
  const maxHeight = options.maxHeight ?? 450
  const allowTailwind = host === 'antigravity'

  const errors = []
  const warnings = []
  const pushError = (code, message) => errors.push({ code, level: 'error', message })
  const pushWarn = (code, message) => warnings.push({ code, level: 'warn', message })

  const text = typeof html === 'string' ? html : ''
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes > maxBytes) {
    pushWarn('W5_SIZE_BUDGET', 'File size ' + bytes + ' bytes exceeds budget (' + maxBytes + ' bytes).')
  }

  // E1 / E2: VISUAL_META
  const metaRes = parseVisualMeta(text, { fragment })
  let meta = null
  let body = text
  if (!metaRes.ok) {
    pushError(metaRes.code, metaRes.message)
  } else {
    meta = metaRes.meta
    body = text.slice(metaRes.headerLength)
  }

  // E3: Inline JavaScript syntax check & collect scripts
  const scripts = []
  SCRIPT_TAG_RE.lastIndex = 0
  let m
  while ((m = SCRIPT_TAG_RE.exec(text)) !== null) {
    const attrs = m[1] || ''
    const srcMatch = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs)
    if (srcMatch) {
      const src = srcMatch[1].trim()
      if (!(allowTailwind && src === ALLOWED_AG_TAILWIND)) {
        pushError('E4_FORBIDDEN_ASSET', 'Disallowed external script src: ' + src)
      }
      continue
    }
    const code = m[2] || ''
    scripts.push(code)
    try {
      new Function(code)
    } catch (err) {
      pushError('E3_JS_SYNTAX', 'Inline script syntax error: ' + err.message)
    }
  }
  const allScript = scripts.join('\n')
  const codeOnly = stripJsStringsAndComments(allScript)
  const markup = stripScriptAndStyleBodies(body)

  // E4: External assets, network APIs, unsafe tags/sandbox (scanned on HTML tag markup, never JS vars/strings)
  for (const [tag] of markup.matchAll(/<[a-z][a-z0-9:-]*\b[^>]*>/gi)) {
    for (const attr of tag.matchAll(/\b(?:src|href|action|poster|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      const u = (attr[1] ?? attr[2] ?? attr[3] ?? '').trim()
      if (!u || u.startsWith('#') || u.startsWith('data:')) continue
      if (allowTailwind && u === ALLOWED_AG_TAILWIND) continue
      pushError('E4_FORBIDDEN_ASSET', 'Disallowed external or attribute URL: ' + u)
    }
  }
  const cssUrls = [...body.matchAll(/url\(\s*["']?(https?:[^)"']+)["']?\s*\)/gi)]
  for (const [, u] of cssUrls) {
    pushError('E4_FORBIDDEN_ASSET', 'Disallowed remote CSS url(): ' + u)
  }
  if (/<link\b[^>]*rel\s*=\s*["']stylesheet["']/i.test(markup) || /@import\s+url\(/i.test(body)) {
    pushError('E4_FORBIDDEN_ASSET', 'External stylesheets and @import are not allowed.')
  }
  if (/\b(?:fetch\s*\(|new\s+XMLHttpRequest\b|new\s+WebSocket\b|new\s+EventSource\b|navigator\.sendBeacon\b|window\.parent\b|window\.top\b)/.test(codeOnly)) {
    pushError('E4_FORBIDDEN_ASSET', 'Network requests or parent/top window access are disallowed.')
  }
  if (host === 'dsh' || host === 'offline') {
    if (/<(?:iframe|base|embed|object|form|frame|link)\b/i.test(markup)) {
      pushError('E4_FORBIDDEN_ASSET', 'Disallowed embedded/external HTML tag in dsh/offline preview.')
    }
    if (/<meta\b[^>]*http-equiv/i.test(markup)) {
      pushError('E4_FORBIDDEN_ASSET', 'Disallowed <meta http-equiv> in dsh/offline preview (CSP is injected by host).')
    }
  }
  if (/\b(?:allow-same-origin|allow-popups)\b/i.test(markup)) {
    pushError('E4_FORBIDDEN_ASSET', 'Unsafe iframe sandbox directive detected.')
  }

  // E5: Viewport collapse traps
  if (/\b(?:h-screen|min-h-screen)\b/.test(body) || /\bheight\s*:\s*100(?:vh|dvh|svh)\b/i.test(body) || /min-height\s*:\s*100(?:vh|dvh|svh)\b/i.test(body)) {
    pushError('E5_VIEWPORT_COLLAPSE', 'Avoid h-screen / min-h-screen / 100vh in inline visuals; it collapses the iframe.')
  }
  if (/(?:html|body)\s*\{[^}]*\bheight\s*:\s*100%/i.test(body)) {
    pushError('E5_VIEWPORT_COLLAPSE', 'Avoid height: 100% on html/body in inline visuals.')
  }

  // E6: Antigravity :root token overrides & host-internal tokens
  if (host === 'antigravity') {
    if (/:root\s*\{[^}]*--(?:foreground|background|card|card-border|border|primary|accent|success|warning|error|muted-foreground|chart-[1-6])\b/i.test(body)) {
      pushError('E6_ROOT_TOKEN_OVERRIDE', 'Never redefine host semantic CSS variables inside :root.')
    }
    if (/var\(\s*--(?:vscode|app)-/i.test(body)) {
      pushError('E6_ROOT_TOKEN_OVERRIDE', 'Do not reference host-internal --vscode-* or --app-* variables.')
    }
  }

  // W1: Font sizes < 12px in SVG attributes
  const smallSvgFonts = []
  for (const [, rawSize] of body.matchAll(/font-size\s*=\s*["']\s*([0-9]+(?:\.[0-9]+)?)(?:px)?\s*["']/gi)) {
    const n = Number(rawSize)
    if (Number.isFinite(n) && n > 0 && n < 12) smallSvgFonts.push(n)
  }
  if (smallSvgFonts.length > 0) {
    pushWarn('W1_FONT_LT_12', 'Found SVG font-size smaller than 12px: ' + [...new Set(smallSvgFonts)].join(', '))
  }

  // W2: Hardcoded white text paired with --warning
  const hasWarningFill = /--warning/.test(body)
  const hasHardcodedWhiteOnWarn = hasWarningFill && (
    /<text\b[^>]*fill\s*=\s*["'](?:#fff|#ffffff|white)["']/i.test(body) &&
    /pkt(?:Color|Tone)[\s\S]{0,160}--warning/.test(allScript)
  )
  if (hasHardcodedWhiteOnWarn) {
    pushWarn('W2_CONTRAST_WHITE_WARN', 'Avoid hardcoded white SVG text over var(--warning); use color-mix soft fills with var(--foreground).')
  }

  // W3: Raw emoji playback buttons
  if (/<button\b[^>]*>[^<]*[▶⏸⏮⏭⏹🔁]/.test(body)) {
    pushWarn('W3_EMOJI_CONTROL', 'Replace raw emoji playback characters in buttons with crisp inline SVG icons.')
  }

  // W4: Motion lifecycle (IntersectionObserver & prefers-reduced-motion)
  if (/\b(?:setInterval|requestAnimationFrame)\s*\(/.test(allScript)) {
    if (!/\bIntersectionObserver\b/.test(allScript)) {
      pushWarn('W4_MOTION_LIFECYCLE', 'Animation loop found without IntersectionObserver offscreen pause.')
    }
    if (!/prefers-reduced-motion/.test(text)) {
      pushWarn('W4_MOTION_LIFECYCLE', 'Animation loop found without prefers-reduced-motion handling.')
    }
  }

  // W5: Approximate inline height budget warning (only when explicit pixel heights clearly exceed budget)
  if (!options.standalone) {
    const svgHeights = [...body.matchAll(/<svg\b[^>]*\bh-\[(\d+)px\]/gi)].map(r => Number(r[1]))
    const totalSvgH = svgHeights.reduce((a, b) => a + b, 0)
    if (totalSvgH > maxHeight + 40) {
      pushWarn('W5_SIZE_BUDGET', 'Explicit SVG height sum (' + totalSvgH + 'px) likely exceeds inline cap (' + maxHeight + 'px).')
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    meta,
    stats: {
      bytes,
      scriptCount: scripts.length,
      elapsedMs: Number((performance.now() - start).toFixed(2))
    }
  }
}

export function decodeFileUriToPath(uri) {
  if (typeof uri !== 'string' || !uri.toLowerCase().startsWith('file://')) return null
  let rest = uri.slice(7)
  if (rest.startsWith('/')) rest = rest.slice(1)
  try { rest = decodeURIComponent(rest) } catch {}
  if (/^[A-Za-z]:\//.test(rest)) return resolve(rest)
  return resolve('/' + rest)
}

export function findBrokenEmbeds(text, existsFn = null) {
  if (typeof text !== 'string' || !text.includes('<agent-embed')) return []
  const broken = []
  const re = /<agent-embed\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi
  let m
  while ((m = re.exec(text)) !== null) {
    const src = m[1].trim()
    const filePath = decodeFileUriToPath(src)
    if (!filePath) {
      broken.push({ src, filePath: null, reason: 'Embed src is not a valid file:/// URI.' })
      continue
    }
    let ok = false
    if (typeof existsFn === 'function') {
      ok = Boolean(existsFn(filePath))
    } else {
      try {
        const st = fs.statSync(filePath)
        ok = st.isFile() && st.size > 0
      } catch {
        ok = false
      }
    }
    if (!ok) {
      broken.push({ src, filePath, reason: 'Embedded HTML file does not exist or is empty: ' + filePath })
    }
  }
  return broken
}

export function formatValidationSummary(res, filePath = '') {
  const lines = []
  if (res.errors.length) {
    lines.push('Errors (' + res.errors.length + ')' + (filePath ? ' in ' + filePath : '') + ':')
    for (const e of res.errors) lines.push('- [' + e.code + '] ' + e.message)
  }
  if (res.warnings.length) {
    lines.push('Warnings (' + res.warnings.length + '):')
    for (const w of res.warnings) lines.push('- [' + w.code + '] ' + w.message)
  }
  return lines.join('\n')
}
