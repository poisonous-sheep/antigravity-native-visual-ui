import { Script } from 'node:vm';

const hasText = value => typeof value === 'string' && value.trim().length > 0;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// Review checks for the repository's inline examples. This is not an HTML sanitizer
// or a sandbox for arbitrary input. No example code is executed during validation.
export function checkExample(html, filename = 'example.html') {
  function check(condition, message) {
    if (!condition) throw new Error(filename + ': ' + message);
  }

  const anchor = /^\s*<!doctype\s+html>\s*<!--\s*VISUAL_META\s+([\s\S]*?)-->/i.exec(html);
  check(anchor, 'Place a VISUAL_META JSON comment immediately after <!doctype html>');
  check(anchor[0].split('\n').length <= 25, 'Keep VISUAL_META within the first 25 lines');
  const document = html.slice(anchor[0].length);
  check(!/<!--\s*VISUAL_META\b/i.test(document), 'Duplicate VISUAL_META');
  let meta;
  try {
    meta = JSON.parse(anchor[1]);
  } catch (error) {
    throw new Error(filename + ': Invalid VISUAL_META JSON: ' + error.message);
  }
  check(isRecord(meta), 'VISUAL_META must be an object');
  for (const field of ['id', 'title', 'summary']) {
    check(hasText(meta[field]), 'Missing VISUAL_META.' + field);
  }
  check(isRecord(meta.initialState), 'VISUAL_META.initialState must be an object');
  check(Array.isArray(meta.elements) && meta.elements.length, 'Missing VISUAL_META.elements');
  const ids = new Set();
  for (const [index, element] of meta.elements.entries()) {
    check(isRecord(element) && [element.id, element.visual, element.meaning].every(hasText),
      'VISUAL_META.elements[' + index + '] needs id, visual and meaning');
    check(!ids.has(element.id), 'Duplicate VISUAL_META element id ' + element.id);
    ids.add(element.id);
  }

  // Accept only classic, inline scripts. Compile each separately to catch parse errors.
  const scripts = [];
  const markup = document.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (_, attrs, code) => {
    check(!attrs.trim(), 'Use plain inline <script> without src or other attributes');
    try {
      new Script(code, { filename });
    } catch (error) {
      throw new Error(filename + ': Invalid inline JavaScript: ' + error.message);
    }
    scripts.push(code);
    return '';
  });
  check(!/<\/?script\b/i.test(markup), 'Unmatched script tag');
  const js = scripts.join('\n');
  check(hasText(js), 'Missing inline JavaScript');
  check(!/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|Worker|SharedWorker|importScripts|import)\b/.test(js),
    'Network, imports and workers are forbidden in offline examples');
  check(!/\b(?:eval|Function)\s*\(|\b(?:innerHTML|outerHTML|insertAdjacentHTML|srcdoc)\b|document\s*\.\s*write/i.test(js),
    'Avoid dynamic code execution and HTML injection');
  check(!/\b(?:window\s*\.\s*open|postMessage|localStorage|sessionStorage|indexedDB|document\s*\.\s*cookie)\b/.test(js),
    'Examples must run in an isolated iframe without storage or messaging');
  check(!/<(?:base|link|iframe|frame|embed|object|form|foreignObject|agent-embed)\b|<meta\b[^>]*http-equiv/i.test(markup),
    'Unsafe or external resource tag');
  check(!/[\s/](?:on\w+|src|srcset|poster|action|formaction|ping|background)\s*=/i.test(markup),
    'External resources and inline event handlers are forbidden');
  check(!/\b(?:xlink:)?href\s*=\s*(?!["']#[\w.-]+["'])/i.test(markup),
    'Only internal fragment references are allowed');
  check(!/@import\b|\burl\s*\((?!\s*["']?#[\w.-]+["']?\s*\))/i.test(document),
    'CSS imports and external URLs are forbidden');
  check(!/\b(?:(?:https?|wss?|file):\/|javascript:)/i.test(document.replaceAll('http://www.w3.org/2000/svg', '')),
    'External or executable URL in offline example');

  check(/<meta\b[^>]*\bname\s*=\s*["']viewport["'][^>]*width\s*=\s*device-width/i.test(markup),
    'Set the viewport to width=device-width');
  check(!/\bh-screen\b|\b100[sdv]?vh\b|(?:^|[\s,}>])(?:html|body|main)\s*\{[^}]*\bheight\s*:\s*100%/i.test(markup),
    'Avoid viewport-filling heights in inline widgets');
  check(!/:root\b|--(?:vscode|app)-/i.test(markup), 'Avoid root overrides and private theme tokens');
  check(/var\(\s*--foreground\b/.test(markup), 'Use semantic theme tokens such as var(--foreground)');
  check(/@media[^{]*prefers-color-scheme\s*:\s*dark/i.test(markup), 'Supply a prefers-color-scheme dark theme');
  check(/<(?:button|input|select)\b/i.test(markup), 'Missing interactive control');
  check(/\.addEventListener\s*\(\s*['"](?:change|input|click|pointerdown|keydown)['"]/.test(js),
    'Missing control event listener');
  if (/<canvas\b/i.test(markup)) {
    check(/\.addEventListener\s*\(\s*['"]themechange['"]/.test(js), 'Canvas must redraw on themechange');
    check(/\bIntersectionObserver\b/.test(js), 'Canvas requires IntersectionObserver for offscreen pause');
  }
  return meta;
}
