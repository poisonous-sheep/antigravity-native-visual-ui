// DeepSeek Harness Desktop 0.2.1-rc.3+. The host owns the turn and the file card.
window.__ModuleLoader__.load({
  id: 'dsh-native-visual-ui',
  factory: require => {
    const React = require('react')
    const h = React.createElement
    const limit = 512 * 1024
    const minHeight = 120
    const maxHeight = 720
    const defaultHeight = 450
    const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
      "img-src data:; media-src 'none'; worker-src 'none'; connect-src 'none'; " +
      "form-action 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'"
    const themeTokens = [
      '--foreground', '--muted-foreground', '--background', '--card', '--card-border',
      '--border', '--primary', '--primary-foreground', '--accent', '--success',
      '--warning', '--error', '--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--chart-6'
    ]
    // DeepSeek Harness 0.3.x real theme aliases mapped onto semantic visual tokens.
    const dshAliasMap = {
      '--background': ['--dsw-alias-bg-base', '--dsw-alias-bg-canvas'],
      '--card': ['--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-elevated'],
      '--card-border': ['--dsw-alias-border-l1', '--dsw-alias-border-l2', '--dsw-alias-border-subtle', '--dsw-alias-border-primary', '--dsw-alias-divider'],
      '--border': ['--dsw-alias-border-l1', '--dsw-alias-border-l2', '--dsw-alias-border-primary', '--dsw-alias-divider', '--dsw-alias-border-subtle'],
      '--foreground': ['--dsw-alias-label-primary', '--dsw-alias-text-primary'],
      '--muted-foreground': ['--dsw-alias-label-secondary', '--dsw-alias-label-tertiary', '--dsw-alias-text-secondary'],
      '--primary': ['--dsw-alias-brand-primary', '--dsw-alias-accent-primary'],
      '--accent': ['--dsw-alias-bg-layer-2', '--dsw-alias-bg-hover'],
      '--success': ['--dsw-alias-state-success-primary', '--dsw-alias-status-success', '--dsw-alias-semantic-success'],
      '--warning': ['--dsw-alias-state-warn-primary', '--dsw-alias-status-warning', '--dsw-alias-semantic-warning'],
      '--error': ['--dsw-alias-state-error-primary', '--dsw-alias-status-error', '--dsw-alias-semantic-danger']
    }
    const darkPalette = {
      '--foreground': '#f1f4ff', '--muted-foreground': '#9aa5c2', '--background': '#141722',
      '--card': '#1b2030', '--card-border': '#2a3248', '--border': '#2f3852',
      '--primary': '#6c66ff', '--primary-foreground': '#ffffff', '--accent': '#262d42',
      '--success': '#34d399', '--warning': '#fbbf24', '--error': '#fb7185',
      '--chart-1': '#60a5fa', '--chart-2': '#38bdf8', '--chart-3': '#34d399',
      '--chart-4': '#fbbf24', '--chart-5': '#c084fc', '--chart-6': '#f472b6'
    }
    const lightPalette = {
      '--foreground': '#111827', '--muted-foreground': '#4b5563', '--background': '#ffffff',
      '--card': '#f8fafc', '--card-border': '#e2e8f0', '--border': '#cbd5e1',
      '--primary': '#4f46e5', '--primary-foreground': '#ffffff', '--accent': '#eef2ff',
      '--success': '#059669', '--warning': '#d97706', '--error': '#dc2626',
      '--chart-1': '#2563eb', '--chart-2': '#0284c7', '--chart-3': '#059669',
      '--chart-4': '#d97706', '--chart-5': '#7c3aed', '--chart-6': '#db2777'
    }
    const disallowedTags = new Set(['iframe', 'base', 'embed', 'object', 'form', 'frame', 'link'])
    const disallowedUrlAttrs = new Set(['src', 'srcset', 'action', 'formaction', 'poster', 'background', 'data', 'srcdoc', 'ping'])
    const safeCssVal = /^[#a-zA-Z0-9(),.%\s/-]+$/

    // Normalize slashes and full lowercase on Windows drive-letter paths (case-insensitive FS).
    const normalize = path => {
      const slash = path.replaceAll('\\', '/').replace(/\/+$/, '')
      return /^[A-Za-z]:\//.test(slash) || /^[A-Za-z]:$/.test(slash) ? slash.toLowerCase() : slash
    }

    // present records absolute paths. Avoid matching a similar suffix outside this workspace.
    function eligible(cwd, path) {
      if (!cwd || typeof path !== 'string' || path.includes('\0')) return false
      const dir = normalize(cwd) + '/.native-visual-ui/previews/'
      const file = normalize(path)
      return file.startsWith(dir) && /^visual-[a-z0-9]+(?:-[a-z0-9]+)*\.html$/.test(file.slice(dir.length))
    }

    function parseColorLuminance(raw) {
      if (typeof raw !== 'string') return null
      const s = raw.trim().toLowerCase()
      if (!s || s === 'transparent') return null
      const rgb = /^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/.exec(s)
      if (rgb) {
        const a = rgb[4] === undefined ? 1 : (rgb[4].endsWith('%') ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4]))
        if (!Number.isFinite(a) || a < 0.05) return null
        return 0.2126 * Number(rgb[1]) + 0.7152 * Number(rgb[2]) + 0.0722 * Number(rgb[3])
      }
      const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(s)
      if (hex) {
        const hv = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1]
        const r = parseInt(hv.slice(0, 2), 16), g = parseInt(hv.slice(2, 4), 16), b = parseInt(hv.slice(4, 6), 16)
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      return null
    }

    function detectHostDark(root, rootCs, bodyCs, foundTokens) {
      const cls = typeof root?.className === 'string' ? root.className : ''
      const attrTheme = typeof root?.getAttribute === 'function' ? (root.getAttribute('data-theme') || '') : ''
      if (/\bdark\b/i.test(cls) || /^dark$/i.test(attrTheme)) return true
      if (/\blight\b/i.test(cls) || /^light$/i.test(attrTheme)) return false
      const bgLum = parseColorLuminance(bodyCs?.backgroundColor) ?? parseColorLuminance(rootCs?.backgroundColor)
        ?? parseColorLuminance(foundTokens['--background']) ?? parseColorLuminance(foundTokens['--card'])
      if (bgLum !== null) return bgLum < 128
      const fgLum = parseColorLuminance(foundTokens['--foreground']) ?? parseColorLuminance(bodyCs?.color) ?? parseColorLuminance(rootCs?.color)
      if (fgLum !== null) return fgLum > 140
      const scheme = String(root?.style?.colorScheme || rootCs?.colorScheme || bodyCs?.colorScheme || '').toLowerCase()
      if (scheme.includes('dark') && !scheme.includes('light')) return true
      if (scheme.includes('light') && !scheme.includes('dark')) return false
      return null
    }

    function readToken(rootCs, bodyCs, name) {
      const val = (bodyCs?.getPropertyValue?.(name) || rootCs?.getPropertyValue?.(name) || '').trim()
      return val && safeCssVal.test(val) ? val : ''
    }

    function readHostThemeDecls() {
      if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return ''
      try {
        const root = document.documentElement
        const rootCs = root ? getComputedStyle(root) : null
        const bodyCs = document.body ? getComputedStyle(document.body) : null
        const found = {}
        for (const token of themeTokens) {
          let val = readToken(rootCs, bodyCs, token)
          if (!val && dshAliasMap[token]) {
            for (const alias of dshAliasMap[token]) {
              val = readToken(rootCs, bodyCs, alias)
              if (val) break
            }
          }
          if (val) found[token] = val
        }
        const isDark = detectHostDark(root, rootCs, bodyCs, found)
        if (isDark === null && !Object.keys(found).length) return ''
        const base = isDark === true ? darkPalette : isDark === false ? lightPalette : null
        const decls = []
        if (isDark !== null) decls.push('color-scheme:' + (isDark ? 'dark' : 'light'))
        for (const token of themeTokens) {
          const v = found[token] || (base ? base[token] : '')
          if (v) decls.push(token + ':' + v)
        }
        if (!decls.length) return ''
        return ':root{' + decls.join(';') + '}:where(html,body){height:auto;margin:0;background:transparent;color:var(--foreground)}'
      } catch {
        return ''
      }
    }

    function readHostThemeCss() {
      const css = readHostThemeDecls()
      return css ? '<style id="nvu-host-theme">' + css + '</style>' : ''
    }

    function buildResizeBridge(token) {
      return '<script>(function(){var t=' + JSON.stringify(token) + ',last=0,burst=[];' +
        'function measure(){var b=document.body;if(!b)return 0;' +
        'var h=b.getBoundingClientRect?Math.ceil(b.getBoundingClientRect().height):0;' +
        'var k=b.children||[];for(var i=0;i<k.length;i++){var n=k[i];' +
        'if(n.tagName==="SCRIPT"||n.tagName==="STYLE")continue;' +
        'var r=n.getBoundingClientRect?n.getBoundingClientRect():null;' +
        'if(r&&r.bottom>h)h=Math.ceil(r.bottom);}' +
        'return h||Math.max(b.offsetHeight||0,b.scrollHeight||0);}' +
        'function send(){try{var h=measure();' +
        'if(!(h>0&&Math.abs(h-last)>=2))return;' +
        'var now=Date.now();burst=burst.filter(function(ts){return now-ts<600;});' +
        'if(burst.length>=8)return;burst.push(now);last=h;' +
        'if(window.parent&&window.parent!==window){window.parent.postMessage({type:"nvu:resize",token:t,height:h},"*");}}catch(_){}}' +
        'window.addEventListener("message",function(ev){var d=ev&&ev.data;if(!d||d.type!=="nvu:theme"||d.token!==t||typeof d.css!=="string")return;' +
        'var el=document.getElementById("nvu-host-theme");if(!el){el=document.createElement("style");el.id="nvu-host-theme";(document.head||document.documentElement).appendChild(el);}' +
        'el.textContent=d.css;try{window.dispatchEvent(new Event("themechange"));}catch(_){}setTimeout(send,30);});' +
        'if(typeof ResizeObserver==="function"){try{var ro=new ResizeObserver(send);if(document.body)ro.observe(document.body);else if(document.documentElement)ro.observe(document.documentElement);}catch(_){}}' +
        'window.addEventListener("load",function(){last=0;send();});setTimeout(send,60);})();</script>'
    }

    // Quote-aware HTML tag scanner + root viewport-height CSS check.
    function inspectMarkup(body) {
      let i = 0
      const len = body.length
      let cssText = ''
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
        if (disallowedTags.has(tag)) return { blocked: true, reason: 'Blocked unsafe tag <' + tag + '> in preview HTML.' }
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
          if (tag === 'meta' && attr === 'http-equiv') {
            return { blocked: true, reason: 'Blocked meta http-equiv in preview HTML.' }
          }
          if (/^on[a-z]+$/.test(attr)) {
            return { blocked: true, reason: 'Blocked inline event handler attribute in preview HTML.' }
          }
          if (disallowedUrlAttrs.has(attr)) {
            return { blocked: true, reason: 'Blocked external attribute "' + attr + '" in preview HTML.' }
          }
          if ((attr === 'href' || attr === 'xlink:href') && !val.trim().startsWith('#')) {
            return { blocked: true, reason: 'Blocked external href in preview HTML.' }
          }
          if ((tag === 'html' || tag === 'body') && attr === 'style' && /\b(?:min-)?height\s*:\s*[0-9.]+(?:vh|dvh|svh|%)/i.test(val)) {
            return { blocked: true, reason: 'Blocked viewport-relative root height in preview HTML.' }
          }
        }
        i = j
        if (!selfClosing && (tag === 'script' || tag === 'style')) {
          const closeRe = tag === 'script' ? /<\/script\s*>/gi : /<\/style\s*>/gi
          closeRe.lastIndex = i
          const cm = closeRe.exec(body)
          const bodyEnd = cm ? cm.index : len
          if (tag === 'style') cssText += body.slice(i, bodyEnd) + '\n'
          i = cm ? cm.index + cm[0].length : len
        }
      }
      const cleanCss = cssText.replace(/\/\*[\s\S]*?\*\//g, ' ')
      for (const m of cleanCss.matchAll(/([^{}@]+)\{([^{}]+)\}/g)) {
        const selectors = m[1].split(',').map(s => s.trim())
        if (selectors.some(s => /^(?:html|body)(?:$|\s|[:.#\[])/i.test(s)) &&
            /\b(?:min-)?height\s*:\s*[0-9.]+(?:vh|dvh|svh|%)/i.test(m[2])) {
          return { blocked: true, reason: 'Blocked viewport-relative html/body height that destabilizes auto-resize.' }
        }
      }
      return { blocked: false }
    }

    function prepare(file, path, token) {
      if (!file.eof || file.offset !== 0 || !(file.data instanceof Uint8Array) ||
          file.data.byteLength > limit || normalize(file.absolutePath) !== normalize(path)) {
        return { ok: false, silent: true, reason: 'File out of bounds or incomplete.' }
      }
      let html
      try { html = new TextDecoder('utf-8', { fatal: true }).decode(file.data) }
      catch { return { ok: false, silent: false, reason: 'Preview file is not valid UTF-8.' } }
      const header = /^\s*<!doctype\s+html>\s*<!--\s*VISUAL_META\s+([\s\S]*?)-->/i.exec(html)
      if (!header || header[0].split('\n').length > 25) {
        return { ok: false, silent: false, reason: 'Missing VISUAL_META header within the first 25 lines.' }
      }
      let meta
      try { meta = JSON.parse(header[1]) }
      catch { return { ok: false, silent: false, reason: 'Invalid VISUAL_META JSON syntax.' } }
      const text = s => typeof s === 'string' && s.trim().length > 0
      if (![meta.id, meta.title, meta.summary].every(text) ||
          !Array.isArray(meta.elements) || !meta.elements.length ||
          !meta.elements.every(item => [item.id, item.visual, item.meaning].every(text)) ||
          !meta.initialState || typeof meta.initialState !== 'object' || Array.isArray(meta.initialState)) {
        return { ok: false, silent: false, reason: 'VISUAL_META requires id, title, summary, elements[{id,visual,meaning}], and initialState.' }
      }
      const body = html.slice(header[0].length)
      const check = inspectMarkup(body)
      if (check.blocked) {
        return { ok: false, silent: false, reason: check.reason }
      }
      // Put CSP restrictions before any script or user markup.
      const themeStyle = readHostThemeCss()
      const bridge = buildResizeBridge(token)
      const head = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
        policy + '">' + themeStyle + bridge
      const blob = new Blob([head, body], { type: 'text/html;charset=utf-8' })
      return { ok: true, title: meta.title.slice(0, 120), url: URL.createObjectURL(blob) }
    }

    function Preview({ sessionId, path, readVisual }) {
      const [view, setView] = React.useState(null)
      const [height, setHeight] = React.useState(defaultHeight)
      const [collapsed, setCollapsed] = React.useState(false)
      const [holder] = React.useState(() => ({ iframe: null, token: 'nvu-' + Math.random().toString(36).slice(2) }))
      const box = typeof holder === 'function' ? (holder._s || (holder._s = holder())) : holder

      React.useEffect(() => {
        const controller = new AbortController()
        let url
        let themeObserver = null
        const onMessage = event => {
          if (!box.iframe || event.source !== box.iframe.contentWindow) return
          const data = event.data
          if (!data || data.type !== 'nvu:resize' || data.token !== box.token) return
          const next = Number(data.height)
          if (Number.isFinite(next) && next > 0) {
            setHeight(Math.max(minHeight, Math.min(maxHeight, Math.ceil(next))))
          }
        }
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('message', onMessage)
        }
        if (typeof MutationObserver === 'function' && typeof document !== 'undefined') {
          try {
            const syncTheme = () => {
              const css = readHostThemeDecls()
              if (css && box.iframe?.contentWindow?.postMessage) {
                box.iframe.contentWindow.postMessage({ type: 'nvu:theme', token: box.token, css }, '*')
              }
            }
            themeObserver = new MutationObserver(syncTheme)
            if (document.documentElement && document.documentElement.nodeType === 1) {
              themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
            }
            if (document.body && document.body.nodeType === 1) {
              themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
            }
          } catch {}
        }
        async function load() {
          const result = await readVisual(sessionId, path, controller.signal)
          if (controller.signal.aborted || !result.ok) return
          const value = prepare(result.value, path, box.token)
          if (!value.ok) {
            if (!value.silent) setView({ error: value.reason })
            return
          }
          url = value.url
          setView({ title: value.title, url: value.url })
        }
        // Missing, invalid or unauthorized files retain the original delivery card.
        load().catch(() => {})
        return () => {
          controller.abort()
          if (themeObserver) { try { themeObserver.disconnect() } catch {} }
          if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('message', onMessage)
          }
          if (url) URL.revokeObjectURL(url)
        }
      }, [sessionId, path, readVisual])

      if (!view) return null
      if (view.error) {
        return h('div', {
          style: {
            marginTop: 8, padding: '8px 12px', borderRadius: 8, fontSize: 12,
            border: '1px solid var(--border, #d1d5db)', color: 'var(--muted-foreground, #6b7280)'
          }
        }, 'Native Visual UI 预览未展开：' + view.error + '（仍可通过上方文件卡片查看）')
      }
      return h('div', {
        style: {
          marginTop: 8, borderRadius: 10, overflow: 'hidden',
          border: '1px solid var(--border, #d1d5db)', background: 'var(--card, transparent)'
        }
      },
        h('div', {
          style: {
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '6px 10px', fontSize: 12, borderBottom: collapsed ? 0 : '1px solid var(--border, #e5e7eb)',
            color: 'var(--muted-foreground, #6b7280)'
          }
        },
          h('span', { style: { fontWeight: 600, color: 'var(--foreground, inherit)' } }, view.title),
          h('button', {
            type: 'button',
            onClick: () => setCollapsed(!collapsed),
            style: { border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 12 }
          }, collapsed ? '展开' : '收起')
        ),
        !collapsed && h('iframe', {
          ref: el => { box.iframe = el },
          src: view.url, title: view.title, sandbox: 'allow-scripts',
          loading: 'lazy', referrerPolicy: 'no-referrer',
          style: { display: 'block', width: '100%', height, border: 0 }
        })
      )
    }

    function Tail(props) {
      const enabled = props.useInteractivePreview(value => value)
      const cwd = props.useSessions(state => state.byId[props.sessionId]?.cwd)
      if (!enabled || !cwd) return null
      const paths = new Set()
      for (const item of props.turn.data.get('deliverables')?.presented ?? []) {
        if (item.seq < props.seq && eligible(cwd, item.path)) paths.add(item.path)
      }
      if (!paths.size) return null
      return [...paths].map(path => h(Preview, {
        key: props.sessionId + ':' + path, path, sessionId: props.sessionId, readVisual: props.readVisual
      }))
    }

    function apply(ctx) {
      const readVisual = (sessionId, path, signal) =>
        ctx.remote.workspaceFiles.readBytes(sessionId, path, { range: { offset: 0, length: limit } }, signal)
      ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
        name: 'conversation.chat.turnTail',
        id: 'dsh-native-visual-ui',
        inject: () => ({
          hooks: { interactivePreview: ctx.configForms.developerTools.enabled },
          readVisual
        })
      }, Tail))
    }
    return { inject: ['slots', 'remote', 'remote.workspaceFiles', 'configForms'], apply }
  }
})
