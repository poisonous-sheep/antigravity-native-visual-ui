// Zero-dependency deterministic visual HTML/SVG quality guard shared across
// Antigravity hooks, Codex local checker, DeepSeek Harness backend, and tests.
import * as fs from 'node:fs'
import { resolve } from 'node:path'

export const RULES = {
  E1_META_MISSING: { level: 'error', summary: 'Missing VISUAL_META JSON comment within first 25 lines' },
  E2_META_SCHEMA: { level: 'error', summary: 'Invalid VISUAL_META JSON or missing id/title/summary/elements(id,visual,meaning)/initialState' },
  E3_JS_SYNTAX: { level: 'error', summary: 'Inline JavaScript or JSON script syntax error' },
  E4_FORBIDDEN_ASSET: { level: 'error', summary: 'Disallowed external CDN/request/tag/event handler or unsafe sandbox directive' },
  E5_VIEWPORT_COLLAPSE: { level: 'error', summary: 'Viewport-relative height (h-screen/min-h-screen/100vh/height:100%) collapses inline embeds' },
  E6_ROOT_TOKEN_OVERRIDE: { level: 'error', summary: 'Redefining host semantic tokens on :root/html or referencing host-internal tokens' },
  E7_BROKEN_EMBED: { level: 'error', summary: '<agent-embed> points to a missing or empty local file' },
  W1_FONT_LT_12: { level: 'warn', summary: 'Text label font size smaller than 12px' },
  W2_CONTRAST_WHITE_WARN: { level: 'warn', summary: 'Hardcoded white text paired with --warning fill risks low contrast' },
  W3_EMOJI_CONTROL: { level: 'warn', summary: 'Raw emoji used inside playback control button instead of SVG icon' },
  W4_MOTION_LIFECYCLE: { level: 'warn', summary: 'Animated timer/RAF missing IntersectionObserver or prefers-reduced-motion' },
  W5_SIZE_BUDGET: { level: 'warn', summary: 'File exceeds size or inline height budget' }
}

const ALLOWED_AG_TAILWIND = 'https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js'
const META_RE = /<!--\s*VISUAL_META\s+([\s\S]*?)-->/
const URL_ATTRS = new Set(['src', 'href', 'xlink:href', 'action', 'formaction', 'poster', 'background', 'data', 'ping'])
const DATA_ALLOWED_ATTRS = new Set(['src', 'poster'])
const CLASSIC_JS_TYPES = new Set(['', 'text/javascript', 'application/javascript', 'text/ecmascript', 'application/ecmascript'])
const JSON_SCRIPT_TYPES = new Set(['application/json', 'application/ld+json', 'importmap', 'speculationrules'])
const REGEX_PREV_KEYWORDS = new Set([
  'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete',
  'new', 'else', 'do', 'await', 'yield', 'instanceof'
])
const CTRL_PAREN_KEYWORDS = new Set(['if', 'while', 'for', 'with', 'switch'])
const STMT_BRACE_KEYWORDS = new Set(['else', 'try', 'finally', 'do'])
const HOST_SEMANTIC_TOKEN_RE = /--(?:foreground|background|card|card-border|border|primary|accent|success|warning|error|muted-foreground|chart-[1-6])\s*:/i

function normalizePath(p) {
  if (typeof p !== 'string') return ''
  const slash = p.replaceAll('\\', '/').replace(/\/+$/, '')
  return /^[A-Za-z]:\//.test(slash) || /^[A-Za-z]:$/.test(slash) ? slash.toLowerCase() : slash
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0
}

// Quote-aware HTML scanner: never truncates a tag on `>` inside quoted attribute values
// (e.g. `<img alt=">" src="https://evil.example/x.png">`), and cleanly separates
// `<script>` and `<style>` bodies from HTML markup tags.
export function scanHtmlDocument(html) {
  const text = typeof html === 'string' ? html : ''
  const tags = []
  const scripts = []
  const styles = []
  let markup = ''
  let i = 0
  const len = text.length

  while (i < len) {
    const lt = text.indexOf('<', i)
    if (lt < 0) {
      markup += text.slice(i)
      break
    }
    markup += text.slice(i, lt)
    i = lt

    // HTML comment
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4)
      const nextIdx = end < 0 ? len : end + 3
      markup += text.slice(i, nextIdx)
      i = nextIdx
      continue
    }
    // Closing tag / declaration / processing instruction
    const ch1 = text[i + 1] || ''
    if (ch1 === '/' || ch1 === '!' || ch1 === '?') {
      let j = i + 2
      let quote = ''
      while (j < len) {
        const c = text[j]
        if (quote) {
          if (c === quote) quote = ''
        } else if (c === '"' || c === "'") {
          quote = c
        } else if (c === '>') {
          j++
          break
        }
        j++
      }
      markup += text.slice(i, j)
      i = j
      continue
    }
    if (!/[A-Za-z]/.test(ch1)) {
      markup += '<'
      i++
      continue
    }

    // Opening tag name
    let j = i + 1
    while (j < len && /[A-Za-z0-9:-]/.test(text[j])) j++
    const tagName = text.slice(i + 1, j).toLowerCase()
    const attrs = []
    const attrMap = Object.create(null)
    let selfClosing = false

    // Parse attributes respecting quoted strings (so `>` inside quotes never ends the tag)
    while (j < len) {
      while (j < len && /\s/.test(text[j])) j++
      if (j >= len) break
      if (text[j] === '>') { j++; break }
      if (text[j] === '/' && text[j + 1] === '>') { selfClosing = true; j += 2; break }
      if (text[j] === '/') { j++; continue }

      const nameStart = j
      while (j < len && !/[\s=/>"']/.test(text[j])) j++
      if (j === nameStart) { j++; continue }
      const attrName = text.slice(nameStart, j).toLowerCase()
      while (j < len && /\s/.test(text[j])) j++
      let attrVal = ''
      if (text[j] === '=') {
        j++
        while (j < len && /\s/.test(text[j])) j++
        if (text[j] === '"' || text[j] === "'") {
          const q = text[j++]
          const valStart = j
          while (j < len && text[j] !== q) j++
          attrVal = text.slice(valStart, j)
          if (j < len && text[j] === q) j++
        } else {
          const valStart = j
          while (j < len && !/[\s>]/.test(text[j])) j++
          attrVal = text.slice(valStart, j)
        }
      }
      attrs.push({ name: attrName, value: attrVal })
      if (!(attrName in attrMap)) attrMap[attrName] = attrVal
    }

    const openTagText = text.slice(i, j)
    tags.push({ tag: tagName, attrs, attrMap, raw: openTagText })
    markup += openTagText
    i = j

    if (!selfClosing && (tagName === 'script' || tagName === 'style')) {
      const closeRe = tagName === 'script' ? /<\/script\s*>/gi : /<\/style\s*>/gi
      closeRe.lastIndex = i
      const closeMatch = closeRe.exec(text)
      const bodyEnd = closeMatch ? closeMatch.index : len
      const bodyText = text.slice(i, bodyEnd)
      if (tagName === 'script') {
        scripts.push({ attrs, attrMap, code: bodyText })
      } else {
        styles.push({ attrs, attrMap, css: bodyText })
      }
      if (closeMatch) {
        markup += closeMatch[0]
        i = closeMatch.index + closeMatch[0].length
      } else {
        i = len
      }
    }
  }

  return { tags, scripts, styles, markup }
}

export function stripScriptAndStyleBodies(html) {
  return scanHtmlDocument(html).markup
}

// Parse srcset candidate URLs without breaking on the comma inside `data:...;base64,AAAA`.
export function extractSrcsetUrls(raw) {
  if (typeof raw !== 'string') return []
  const urls = []
  let i = 0
  const len = raw.length
  while (i < len) {
    while (i < len && /[\s,]/.test(raw[i])) i++
    if (i >= len) break
    const start = i
    if (/^data:/i.test(raw.slice(i))) {
      // Consume `data:<mediatype>,` then payload up to whitespace or next comma
      const comma = raw.indexOf(',', i)
      if (comma >= 0) {
        i = comma + 1
        while (i < len && !/[\s,]/.test(raw[i])) i++
      } else {
        while (i < len && !/\s/.test(raw[i])) i++
      }
    } else {
      while (i < len && !/[\s,]/.test(raw[i])) i++
    }
    const url = raw.slice(start, i).trim()
    if (url) urls.push(url)
    // Skip optional descriptor (`1x`, `200w`, etc.) up to next comma
    while (i < len && raw[i] !== ',') i++
    if (i < len && raw[i] === ',') i++
  }
  return urls
}

function stripJsCommentsOnly(code) {
  if (typeof code !== 'string' || !code) return ''
  let out = ''
  let i = 0
  const len = code.length
  while (i < len) {
    const ch = code[i]
    const next = code[i + 1]
    if (ch === '/' && next === '/') {
      i += 2
      while (i < len && code[i] !== '\n') i++
      out += ' '
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) i++
      i = Math.min(len, i + 2)
      out += ' '
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const q = ch
      out += ch
      i++
      while (i < len) {
        if (code[i] === '\\') { out += code.slice(i, i + 2); i += 2; continue }
        out += code[i]
        if (code[i] === q) { i++; break }
        i++
      }
      continue
    }
    out += ch
    i++
  }
  return out
}

// Strip JS string literals, template text (preserving ${...} expressions), regex literals, and comments
// with proper postfix `++`/`--` and statement-block `}` tracking so:
// - `if (true) {} /fetch()/.test("")` treats `/fetch()/` as a regex (no false positive),
// - `let x = 1; x++ / fetch("https://evil") / 2` treats `/` as division (real fetch caught!).
export function stripJsStringsAndComments(code) {
  if (typeof code !== 'string' || !code) return ''
  let out = ''
  let i = 0
  const len = code.length
  let canRegex = true
  let prevWasValue = false
  let prevWord = ''
  let prevTokenKind = 'start' // 'start' | 'stmtEnd' | 'exprOp' | 'value' | 'ctrlParen' | 'stmtKw' | 'fnSig'
  const tplBraceStack = []
  const parenStack = []
  const braceStack = []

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
      prevWasValue = true
      prevWord = ''
      prevTokenKind = 'value'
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
          prevWasValue = false
          prevWord = ''
          prevTokenKind = 'exprOp'
          break
        }
        i++
      }
      if (!tplBraceStack.length) {
        canRegex = false
        prevWasValue = true
        prevWord = ''
        prevTokenKind = 'value'
      }
      continue
    }
    // Template interpolation brace handling
    if (ch === '}' && tplBraceStack.length > 0 && tplBraceStack[tplBraceStack.length - 1] === 0) {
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
          prevWasValue = false
          prevWord = ''
          prevTokenKind = 'exprOp'
          break
        }
        i++
      }
      if (!tplBraceStack.length) {
        canRegex = false
        prevWasValue = true
        prevWord = ''
        prevTokenKind = 'value'
      }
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
      prevWasValue = true
      prevWord = ''
      prevTokenKind = 'value'
      continue
    }
    // Postfix / prefix `++` and `--`
    if ((ch === '+' && next === '+') || (ch === '-' && next === '-')) {
      out += ch + next
      i += 2
      if (prevWasValue) {
        canRegex = false
        prevWasValue = true
        prevTokenKind = 'value'
      } else {
        canRegex = true
        prevWasValue = false
        prevTokenKind = 'exprOp'
      }
      prevWord = ''
      continue
    }
    // Arrow `=>`
    if (ch === '=' && next === '>') {
      out += '=>'
      i += 2
      canRegex = true
      prevWasValue = false
      prevWord = ''
      prevTokenKind = 'fnSig'
      continue
    }
    // Identifier / keyword
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i
      i++
      while (i < len && /[A-Za-z0-9_$]/.test(code[i])) i++
      const word = code.slice(start, i)
      out += word
      prevWord = word
      if (REGEX_PREV_KEYWORDS.has(word)) {
        canRegex = true
        prevWasValue = false
        prevTokenKind = STMT_BRACE_KEYWORDS.has(word) ? 'stmtKw' : 'exprOp'
      } else if (STMT_BRACE_KEYWORDS.has(word)) {
        canRegex = true
        prevWasValue = false
        prevTokenKind = 'stmtKw'
      } else if (word === 'function' || word === 'class') {
        canRegex = false
        prevWasValue = false
        prevTokenKind = 'fnSig'
      } else {
        canRegex = false
        prevWasValue = true
        prevTokenKind = 'value'
      }
      continue
    }
    // Number
    if (/[0-9]/.test(ch)) {
      const start = i
      i++
      while (i < len && /[0-9a-fA-FxXoObB._eEn]/.test(code[i])) i++
      out += code.slice(start, i)
      canRegex = false
      prevWasValue = true
      prevWord = ''
      prevTokenKind = 'value'
      continue
    }
    // Whitespace preserves parser state
    if (/\s/.test(ch)) {
      out += ch
      i++
      continue
    }
    // Parentheses
    if (ch === '(') {
      const isCtrl = CTRL_PAREN_KEYWORDS.has(prevWord)
      parenStack.push(isCtrl ? 'ctrl' : 'expr')
      out += ch
      canRegex = true
      prevWasValue = false
      prevWord = ''
      prevTokenKind = 'exprOp'
      i++
      continue
    }
    if (ch === ')') {
      const kind = parenStack.pop() || 'expr'
      out += ch
      if (kind === 'ctrl') {
        canRegex = true
        prevWasValue = false
        prevTokenKind = 'ctrlParen'
      } else {
        canRegex = false
        prevWasValue = true
        prevTokenKind = 'value'
      }
      prevWord = ''
      i++
      continue
    }
    // Braces
    if (ch === '{') {
      if (tplBraceStack.length > 0) tplBraceStack[tplBraceStack.length - 1]++
      const isStmt = prevTokenKind === 'start' || prevTokenKind === 'stmtEnd' ||
        prevTokenKind === 'ctrlParen' || prevTokenKind === 'stmtKw' || prevTokenKind === 'fnSig'
      braceStack.push(isStmt ? 'stmt' : 'expr')
      out += ch
      canRegex = true
      prevWasValue = false
      prevWord = ''
      prevTokenKind = 'stmtEnd'
      i++
      continue
    }
    if (ch === '}') {
      if (tplBraceStack.length > 0) tplBraceStack[tplBraceStack.length - 1]--
      const kind = braceStack.pop() || 'stmt'
      out += ch
      if (kind === 'stmt') {
        canRegex = true
        prevWasValue = false
        prevTokenKind = 'stmtEnd'
      } else {
        canRegex = false
        prevWasValue = true
        prevTokenKind = 'value'
      }
      prevWord = ''
      i++
      continue
    }
    // Other punctuation / operators
    out += ch
    if (ch === ';') {
      canRegex = true
      prevWasValue = false
      prevTokenKind = 'stmtEnd'
    } else if ('[,:?!=+*%&|^~<>-'.includes(ch)) {
      canRegex = true
      prevWasValue = false
      prevTokenKind = 'exprOp'
    } else if (']'.includes(ch)) {
      canRegex = false
      prevWasValue = true
      prevTokenKind = 'value'
    } else if (ch === '.') {
      canRegex = false
      prevWasValue = false
      prevTokenKind = 'exprOp'
    }
    prevWord = ''
    i++
  }
  return out
}

// Parse CSS rules (flattening @media/@supports blocks) into { selectors: string[], decls: string }.
function extractCssRules(css) {
  const clean = String(css || '').replace(/\/\*[\s\S]*?\*\//g, ' ')
  const rules = []
  let i = 0
  const len = clean.length

  function parseBlock(endAtBrace) {
    while (i < len) {
      while (i < len && /\s/.test(clean[i])) i++
      if (i >= len) break
      if (clean[i] === '}') {
        if (endAtBrace) { i++; return }
        i++
        continue
      }
      const headerStart = i
      let quote = ''
      while (i < len) {
        const c = clean[i]
        if (quote) {
          if (c === '\\') { i += 2; continue }
          if (c === quote) quote = ''
        } else if (c === '"' || c === "'") {
          quote = c
        } else if (c === '{' || c === ';' || c === '}') {
          break
        }
        i++
      }
      const header = clean.slice(headerStart, i).trim()
      if (i >= len) break
      if (clean[i] === ';') { i++; continue }
      if (clean[i] === '}') {
        if (endAtBrace) { i++; return }
        i++
        continue
      }
      i++ // consume '{'
      if (/^@(?:media|supports|layer|container|document)\b/i.test(header)) {
        parseBlock(true)
        continue
      }
      const bodyStart = i
      let depth = 1
      quote = ''
      while (i < len && depth > 0) {
        const c = clean[i]
        if (quote) {
          if (c === '\\') { i += 2; continue }
          if (c === quote) quote = ''
        } else if (c === '"' || c === "'") {
          quote = c
        } else if (c === '{') {
          depth++
        } else if (c === '}') {
          depth--
          if (depth === 0) break
        }
        i++
      }
      const decls = clean.slice(bodyStart, i)
      if (i < len && clean[i] === '}') i++
      if (header && !header.startsWith('@')) {
        const selectors = header.split(',').map(s => s.trim()).filter(Boolean)
        rules.push({ selectors, decls })
      }
    }
  }

  parseBlock(false)
  return rules
}

function isAllowedUrl(raw, { allowTailwind = false, allowData = true } = {}) {
  const u = String(raw || '').trim()
  if (!u || u.startsWith('#')) return true
  if (allowData && /^data:/i.test(u)) return true
  if (allowTailwind && u === ALLOWED_AG_TAILWIND) return true
  return false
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

  // Quote-aware parse of tags, scripts, and styles.
  const doc = scanHtmlDocument(body)
  const executableScripts = []

  // E3: Inline JavaScript / JSON script check by <script type="...">
  for (const s of doc.scripts) {
    if ('src' in s.attrMap) continue // external src handled in tag pass below
    const rawType = (s.attrMap.type || '').trim().toLowerCase().split(';')[0].trim()
    const code = s.code || ''
    if (JSON_SCRIPT_TYPES.has(rawType)) {
      try { JSON.parse(code) }
      catch (err) { pushError('E3_JS_SYNTAX', 'Invalid JSON inside <script type="' + rawType + '">: ' + err.message) }
      continue
    }
    if (rawType === 'module') {
      executableScripts.push(code)
      // Disallow remote ESM imports (`import ... from "https://..."` / `"//..."`).
      if (/\b(?:import|export)\b[^;\n]*\bfrom\s*["'](?:https?:|\/\/)/i.test(stripJsCommentsOnly(code)) ||
          /\bimport\s*\(\s*["'](?:https?:|\/\/)/i.test(stripJsCommentsOnly(code))) {
        pushError('E4_FORBIDDEN_ASSET', 'Remote module import is disallowed.')
      }
      continue
    }
    if (!CLASSIC_JS_TYPES.has(rawType)) {
      // Non-JS template/data script (e.g. text/template, text/html, text/plain)
      continue
    }
    executableScripts.push(code)
    try {
      new Function(code)
    } catch (err) {
      pushError('E3_JS_SYNTAX', 'Inline script syntax error: ' + err.message)
    }
  }

  const allScript = executableScripts.join('\n')
  const commentFreeScript = stripJsCommentsOnly(allScript)
  const codeOnly = stripJsStringsAndComments(allScript)
  const allStyleRaw = doc.styles.map(s => s.css).join('\n')
  const allStyle = allStyleRaw.replace(/\/\*[\s\S]*?\*\//g, ' ')
  const inlineStyles = []

  // E4 + E5 (class/inline-style) + E6 (inline-style): inspect parsed HTML tags & attributes
  for (const item of doc.tags) {
    const tag = item.tag
    if ((host === 'dsh' || host === 'offline') &&
        ['iframe', 'base', 'embed', 'object', 'form', 'frame', 'link'].includes(tag)) {
      pushError('E4_FORBIDDEN_ASSET', 'Disallowed embedded/external HTML tag <' + tag + '> in dsh/offline preview.')
    }
    if (tag === 'link' && /stylesheet/i.test(item.attrMap.rel || '')) {
      pushError('E4_FORBIDDEN_ASSET', 'External stylesheets are not allowed.')
    }
    if (tag === 'meta' && 'http-equiv' in item.attrMap) {
      const eq = String(item.attrMap['http-equiv'] || '').trim().toLowerCase()
      if (host === 'dsh' || host === 'offline' || eq === 'refresh') {
        pushError('E4_FORBIDDEN_ASSET', 'Disallowed <meta http-equiv="' + eq + '"> in preview HTML.')
      }
    }

    for (const { name: attrName, value: attrVal } of item.attrs) {
      if (/^on[a-z]+$/.test(attrName)) {
        pushError('E4_FORBIDDEN_ASSET', 'Inline event handler attribute "' + attrName + '" is disallowed.')
        continue
      }
      if (attrName === 'srcdoc') {
        pushError('E4_FORBIDDEN_ASSET', 'Disallowed srcdoc attribute.')
        continue
      }
      if (attrName === 'sandbox' && /\b(?:allow-same-origin|allow-popups)\b/i.test(attrVal)) {
        pushError('E4_FORBIDDEN_ASSET', 'Unsafe iframe sandbox directive detected.')
        continue
      }
      if (attrName === 'srcset') {
        for (const candidate of extractSrcsetUrls(attrVal)) {
          if (!isAllowedUrl(candidate, { allowTailwind: false, allowData: true })) {
            pushError('E4_FORBIDDEN_ASSET', 'Disallowed external URL in srcset: ' + candidate)
          }
        }
        continue
      }
      if (URL_ATTRS.has(attrName)) {
        const ok = isAllowedUrl(attrVal, {
          allowTailwind: allowTailwind && tag === 'script' && attrName === 'src',
          allowData: DATA_ALLOWED_ATTRS.has(attrName)
        })
        if (!ok) {
          pushError('E4_FORBIDDEN_ASSET', 'Disallowed external or attribute URL (' + attrName + '): ' + attrVal.trim())
        }
        continue
      }
      if (attrName === 'class' && /\b(?:h-screen|min-h-screen)\b/.test(attrVal)) {
        pushError('E5_VIEWPORT_COLLAPSE', 'Avoid h-screen / min-h-screen in inline visuals; it collapses the iframe.')
        continue
      }
      if (attrName === 'style') {
        inlineStyles.push(attrVal)
      }
    }
  }

  // CSS E4: @import (both url(...) and string form) and external url(...) in <style> + inline style=""
  const combinedCss = allStyle + '\n' + inlineStyles.join('\n')
  if (/@import\s+(?:url\s*\(|["'])/i.test(combinedCss)) {
    pushError('E4_FORBIDDEN_ASSET', 'External stylesheets and @import are not allowed.')
  }
  for (const m of combinedCss.matchAll(/url\(\s*([^)]+)\)/gi)) {
    const u = m[1].trim().replace(/^["']|["']$/g, '').trim()
    if (!isAllowedUrl(u, { allowTailwind: false, allowData: true })) {
      pushError('E4_FORBIDDEN_ASSET', 'Disallowed remote CSS url(): ' + u)
    }
  }

  // JS E4: forbidden network, navigation, dynamic bracket access, and parent/top access
  if (/\b(?:fetch\s*\(|new\s+XMLHttpRequest\b|new\s+WebSocket\b|new\s+EventSource\b|navigator\.sendBeacon\b|window\.parent\b|window\.top\b|window\.open\s*\(|new\s+(?:window\.)?Image\s*\()/.test(codeOnly) ||
      /\b(?:window\.)?location\s*(?:\.\s*(?:href|assign|replace)\b|=)/.test(codeOnly) ||
      /\b(?:window|self|globalThis)\s*\[\s*["'`]\s*(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|open|location|parent|top)\s*["'`]\s*\]/.test(commentFreeScript)) {
    pushError('E4_FORBIDDEN_ASSET', 'Network requests, navigation, or parent/top window access are disallowed.')
  }

  // CSS E5 & E6: inspect parsed <style> rules + inline styles only (never <script> strings!)
  const cssRules = extractCssRules(allStyle)
  let e5VhFlagged = false
  let e5PctFlagged = false
  let e6RootFlagged = false
  let e6InternalFlagged = false

  if (/\b(?:min-)?height\s*:\s*100(?:vh|dvh|svh)\b/i.test(combinedCss)) {
    e5VhFlagged = true
    pushError('E5_VIEWPORT_COLLAPSE', 'Avoid 100vh/100dvh/100svh in inline visuals; it collapses the iframe.')
  }
  for (const rule of cssRules) {
    if (!e5PctFlagged && /\bheight\s*:\s*100%/i.test(rule.decls) &&
        rule.selectors.some(sel => /^(?:html|body)(?:$|\s|[:.#\[])/i.test(sel))) {
      e5PctFlagged = true
      pushError('E5_VIEWPORT_COLLAPSE', 'Avoid height: 100% on html/body in inline visuals.')
    }
    if (host === 'antigravity' && !e6RootFlagged && HOST_SEMANTIC_TOKEN_RE.test(rule.decls) &&
        rule.selectors.some(sel => /^(?::root|html)(?:$|\s|[:.#\[])/i.test(sel))) {
      e6RootFlagged = true
      pushError('E6_ROOT_TOKEN_OVERRIDE', 'Never redefine host semantic CSS variables inside :root or html.')
    }
  }
  if (host === 'antigravity' && !e6InternalFlagged && /var\(\s*--(?:vscode|app)-/i.test(combinedCss)) {
    e6InternalFlagged = true
    pushError('E6_ROOT_TOKEN_OVERRIDE', 'Do not reference host-internal --vscode-* or --app-* variables.')
  }

  // W1: Font sizes < 12px in SVG attributes
  const smallSvgFonts = []
  for (const item of doc.tags) {
    const fsVal = item.attrMap['font-size']
    if (!fsVal) continue
    const m = /^\s*([0-9]+(?:\.[0-9]+)?)(?:px)?\s*$/i.exec(fsVal)
    if (m) {
      const n = Number(m[1])
      if (Number.isFinite(n) && n > 0 && n < 12) smallSvgFonts.push(n)
    }
  }
  if (smallSvgFonts.length > 0) {
    pushWarn('W1_FONT_LT_12', 'Found SVG font-size smaller than 12px: ' + [...new Set(smallSvgFonts)].join(', '))
  }

  // W2: Hardcoded white text paired with --warning
  const hasWarningFill = /--warning/.test(body)
  const hasHardcodedWhiteOnWarn = hasWarningFill && (
    doc.tags.some(t => t.tag === 'text' && /^(?:#fff|#ffffff|white)$/i.test((t.attrMap.fill || '').trim())) &&
    /pkt(?:Color|Tone)[\s\S]{0,160}--warning/.test(allScript)
  )
  if (hasHardcodedWhiteOnWarn) {
    pushWarn('W2_CONTRAST_WHITE_WARN', 'Avoid hardcoded white SVG text over var(--warning); use color-mix soft fills with var(--foreground).')
  }

  // W3: Raw emoji playback buttons
  if (/<button\b[^>]*>[^<]*[▶⏸⏮⏭⏹🔁]/.test(doc.markup)) {
    pushWarn('W3_EMOJI_CONTROL', 'Replace raw emoji playback characters in buttons with crisp inline SVG icons.')
  }

  // W4: Motion lifecycle (IntersectionObserver & prefers-reduced-motion)
  if (/\b(?:setInterval|requestAnimationFrame)\s*\(/.test(codeOnly)) {
    if (!/\bIntersectionObserver\b/.test(codeOnly)) {
      pushWarn('W4_MOTION_LIFECYCLE', 'Animation loop found without IntersectionObserver offscreen pause.')
    }
    if (!/prefers-reduced-motion/.test(text)) {
      pushWarn('W4_MOTION_LIFECYCLE', 'Animation loop found without prefers-reduced-motion handling.')
    }
  }

  // W5: Approximate inline height budget warning
  if (!options.standalone) {
    let totalSvgH = 0
    for (const item of doc.tags) {
      if (item.tag !== 'svg') continue
      const cls = item.attrMap.class || ''
      const hm = /\bh-\[(\d+)px\]/.exec(cls)
      if (hm) totalSvgH += Number(hm[1])
    }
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
      scriptCount: executableScripts.length,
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
