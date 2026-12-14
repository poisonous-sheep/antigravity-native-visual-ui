// Cordis host-side entrypoint for DeepSeek Harness (dsh-native-visual-ui).
// Never mutate Cordis Proxy `ctx` with unregistered properties in apply().
export const name = 'dsh-native-visual-ui'

const DISALLOWED_TAGS = new Set(['iframe', 'base', 'embed', 'object', 'form', 'frame', 'link'])
const DISALLOWED_URL_ATTRS = new Set(['src', 'srcset', 'action', 'formaction', 'poster', 'background', 'data', 'srcdoc', 'ping'])

function hasDisallowedMarkup(body) {
  let i = 0
  const len = body.length
  while (i < len) {
    const lt = body.indexOf('<', i)
    if (lt < 0) break
    i = lt
    if (body.startsWith('<!--', i)) {
      const end = body.indexOf('-->', i + 4)
      i = end < 0 ? len : end + 3
      continue
    }
    const ch1 = body[i + 1] || ''
    if (ch1 === '/' || ch1 === '!' || ch1 === '?') {
      let j = i + 2
      let q = ''
      while (j < len) {
        const c = body[j]
        if (q) { if (c === q) q = '' }
        else if (c === '"' || c === "'") q = c
        else if (c === '>') { j++; break }
        j++
      }
      i = j
      continue
    }
    if (!/[A-Za-z]/.test(ch1)) { i++; continue }
    let j = i + 1
    while (j < len && /[A-Za-z0-9:-]/.test(body[j])) j++
    const tag = body.slice(i + 1, j).toLowerCase()
    if (DISALLOWED_TAGS.has(tag)) return true
    let selfClosing = false
    while (j < len) {
      while (j < len && /\s/.test(body[j])) j++
      if (j >= len) break
      if (body[j] === '>') { j++; break }
      if (body[j] === '/' && body[j + 1] === '>') { selfClosing = true; j += 2; break }
      if (body[j] === '/') { j++; continue }
      const ns = j
      while (j < len && !/[\s=/>"']/.test(body[j])) j++
      if (j === ns) { j++; continue }
      const attr = body.slice(ns, j).toLowerCase()
      while (j < len && /\s/.test(body[j])) j++
      let val = ''
      if (body[j] === '=') {
        j++
        while (j < len && /\s/.test(body[j])) j++
        if (body[j] === '"' || body[j] === "'") {
          const q = body[j++]
          const vs = j
          while (j < len && body[j] !== q) j++
          val = body.slice(vs, j)
          if (j < len && body[j] === q) j++
        } else {
          const vs = j
          while (j < len && !/[\s>]/.test(body[j])) j++
          val = body.slice(vs, j)
        }
      }
      if (tag === 'meta' && attr === 'http-equiv') return true
      if (/^on[a-z]+$/.test(attr)) return true
      if (DISALLOWED_URL_ATTRS.has(attr)) return true
      if ((attr === 'href' || attr === 'xlink:href') && !val.trim().startsWith('#')) return true
    }
    i = j
    if (!selfClosing && (tag === 'script' || tag === 'style')) {
      const closeRe = tag === 'script' ? /<\/script\s*>/gi : /<\/style\s*>/gi
      closeRe.lastIndex = i
      const cm = closeRe.exec(body)
      i = cm ? cm.index + cm[0].length : len
    }
  }
  return false
}

export function checkPreviewPayload(html) {
  if (typeof html !== 'string' || !html.trim()) return { ok: false, reason: 'Empty preview payload' }
  const header = /^\s*<!doctype\s+html>\s*<!--\s*VISUAL_META\s+([\s\S]*?)-->/i.exec(html)
  if (!header || header[0].split('\n').length > 25) {
    return { ok: false, reason: 'Missing VISUAL_META comment immediately after <!doctype html> (first 25 lines).' }
  }
  let meta
  try { meta = JSON.parse(header[1]) }
  catch (err) { return { ok: false, reason: 'Invalid VISUAL_META JSON: ' + err.message } }
  const text = s => typeof s === 'string' && s.trim().length > 0
  if (![meta?.id, meta?.title, meta?.summary].every(text) ||
      !Array.isArray(meta?.elements) || !meta.elements.length ||
      !meta.elements.every(item => [item?.id, item?.visual, item?.meaning].every(text)) ||
      !meta?.initialState || typeof meta.initialState !== 'object' || Array.isArray(meta.initialState)) {
    return { ok: false, reason: 'VISUAL_META must include id, title, summary, elements[{id,visual,meaning}], and initialState.' }
  }
  const body = html.slice(header[0].length)
  if (hasDisallowedMarkup(body)) {
    return { ok: false, reason: 'Disallowed embedded tag, meta http-equiv, event handler, or external attribute in preview HTML.' }
  }
  return { ok: true, meta }
}

export function apply() {}
