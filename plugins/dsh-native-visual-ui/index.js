// Cordis host-side entrypoint for DeepSeek Harness (dsh-native-visual-ui).
// Never mutate Cordis Proxy `ctx` with unregistered properties in apply().
export const name = 'dsh-native-visual-ui'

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
  const markup = body
    .replace(/<script\b([^>]*)>[\s\S]*?<\/script\s*>/gi, '<script$1></script>')
    .replace(/<style\b([^>]*)>[\s\S]*?<\/style\s*>/gi, '<style$1></style>')
  if (/<(?:iframe|base|embed|object|form|frame|link)\b|<meta\b[^>]*http-equiv/i.test(markup)) {
    return { ok: false, reason: 'Disallowed embedded tag or meta http-equiv in preview HTML.' }
  }
  for (const [tag] of markup.matchAll(/<[a-z][a-z0-9:-]*\b[^>]*>/gi)) {
    if (/\b(?:src|srcset|action|poster)\s*=|\bhref\s*=\s*(?!["']#)/i.test(tag)) {
      return { ok: false, reason: 'Disallowed external attribute or URL in preview HTML.' }
    }
  }
  return { ok: true, meta }
}

export function apply() {}
