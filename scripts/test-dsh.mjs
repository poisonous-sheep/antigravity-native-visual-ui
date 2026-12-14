// Exercise the packaged browser entry and its public slot, without a running Harness.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate as flush } from 'node:timers/promises'
import { runInNewContext } from 'node:vm'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const client = read('adapters/dsh/client/client.js')
const html = read('examples/migration.html')
const cwd = '/work/project'
const preview = cwd + '/.native-visual-ui/previews/visual-demo.html'
const sessionId = 'example-session'
const slot = 'conversation.chat.turnTail'

// A single mount, deterministic rerenders, and effect cleanup on unmount.
function mount({ enabled = true, workspace = cwd, presented = [{ path: preview, seq: 7 }], source = html,
                 absolutePath = preview, seq = 8, eof = true, ok = true } = {}) {
  let module, entry, Tail, cursor
  const state = [], cleanup = [], reads = [], blobs = new Map()
  const React = {
    createElement(type, props, ...children) { return { type, props: { ...props, children } } },
    useState(initial) {
      const i = cursor++
      if (!(i in state)) state[i] = initial
      return [state[i], value => { state[i] = value }]
    },
    useEffect(effect) {
      const i = cursor++
      if (!(i in cleanup)) cleanup[i] = effect()
    }
  }
  class PreviewURL extends URL {
    static createObjectURL(blob) {
      const url = 'blob:example-' + blobs.size
      blobs.set(url, blob)
      return url
    }
    static revokeObjectURL(url) { assert.ok(blobs.delete(url)) }
  }
  const loader = { load({ id, factory }) {
    assert.equal(id, 'dsh-native-visual-ui')
    module = factory(name => {
      assert.equal(name, 'react')
      return React
    })
  } }
  runInNewContext(client, {
    window: { __ModuleLoader__: loader }, URL: PreviewURL, Blob, AbortController,
    TextDecoder, Uint8Array, Map
  }, { filename: 'client.js' })
  const enabledHook = {}
  module.apply({
    slots: {
      inject(name, bind) { assert.equal(name, slot); return bind() },
      register(descriptor, component) { entry = descriptor; Tail = component }
    },
    effect: fn => fn(),
    configForms: { developerTools: { enabled: enabledHook } },
    remote: { workspaceFiles: { async readBytes(id, path, options, signal) {
      reads.push({ id, path, options, signal })
      const data = new TextEncoder().encode(await source)
      return { ok, value: { absolutePath, version: '1', offset: 0, eof, data, bytes: data.length } }
    } } }
  })
  assert.equal(entry.name, slot)
  assert.equal(entry.id, 'dsh-native-visual-ui')
  const injected = entry.inject(sessionId)
  assert.equal(injected.hooks.interactivePreview, enabledHook)
  const props = {
    ...injected, seq, sessionId,
    turn: { data: new Map([['deliverables', { presented }]]) },
    useSessions: select => select({ byId: { [sessionId]: { cwd: workspace } } }),
    useInteractivePreview: select => select(enabled)
  }
  function frames(node) {
    if (Array.isArray(node)) return node.flatMap(frames)
    if (!node?.props) return []
    if (typeof node.type === 'function') return frames(node.type(node.props))
    return node.type === 'iframe' ? [node.props] : frames(node.props.children)
  }
  function render() {
    cursor = 0
    return frames(Tail(props))
  }
  assert.equal(render().length, 0, 'No iframe before the file check')
  return { reads, blobs, render, unmount: () => cleanup.forEach(fn => fn?.()) }
}

for (const input of [
  { enabled: false }, { workspace: null }, { presented: [] }, { seq: 6 }, { seq: 7 },
  { presented: [preview.replace(cwd, cwd + '-other'), preview + '.txt',
    'visual-demo.html'].map(path => ({ path, seq: 7 })) }
]) {
  const view = mount(input)
  await flush()
  assert.equal(view.reads.length, 0, JSON.stringify(input))
  assert.equal(view.render().length, 0)
  view.unmount()
}

for (const input of [
  { source: html.replace('VISUAL_META', 'MISSING') },
  { source: html.replace('"id":', 'broken:') },
  { source: html.replace('"meaning":', '"unknown":') },
  { source: html + '<iframe></iframe>' },
  { absolutePath: '/outside' + preview }, { eof: false }, { ok: false }
]) {
  const view = mount(input)
  await flush()
  assert.equal(view.reads.length, 1)
  assert.equal(view.render().length, 0)
  assert.equal(view.blobs.size, 0)
  view.unmount()
}

const item = { path: preview, seq: 7 }
const view = mount({ presented: [item, item] })
await flush()
assert.equal(view.reads.length, 1, 'Deduplicate deliverables')
const [request] = view.reads
assert.equal(request.id, sessionId)
assert.equal(request.path, preview)
assert.equal(request.options.range.offset, 0)
assert.equal(request.options.range.length, 512 * 1024)
assert.equal(request.signal.aborted, false)
const frames = view.render()
assert.equal(frames.length, 1)
const [frame] = frames
assert.equal(frame.sandbox, 'allow-scripts')
assert.equal(frame.title, '订单通知解耦')
assert.equal(frame.referrerPolicy, 'no-referrer')
assert.ok(frame.style.height <= 450)
const content = await view.blobs.get(frame.src).text()
assert.match(content, /Content-Security-Policy/i)
assert.match(content, /default-src 'none'/)
assert.match(content, /connect-src 'none'/)
assert.match(content, /script-src 'unsafe-inline'/)
assert.match(content, /<script>/)
assert.ok(content.indexOf('Content-Security-Policy') < content.indexOf('<script>'))
view.unmount()
assert.equal(request.signal.aborted, true)
assert.equal(view.blobs.size, 0)

const workspace = 'D:\\Example Project'
const path = preview.replace(cwd, workspace).replaceAll('/', '\\')
const windows = mount({ workspace, presented: [{ path, seq: 7 }], absolutePath: path })
await flush()
assert.equal(windows.render().length, 1)
windows.unmount()

let resolve
const pending = mount({ source: new Promise(done => { resolve = done }) })
pending.unmount()
assert.equal(pending.reads[0].signal.aborted, true)
resolve(html)
await flush()
assert.equal(pending.blobs.size, 0, 'An unmounted preview cannot retain a Blob URL')

// P3 regression: Windows drive-letter casing mismatch (d:\ vs D:\) must be accepted cleanly.
const winLowerCwd = 'd:\\Example Project'
const winUpperPath = 'D:\\Example Project\\.native-visual-ui\\previews\\visual-demo.html'
const winCase = mount({ workspace: winLowerCwd, presented: [{ path: winUpperPath, seq: 7 }], absolutePath: winUpperPath })
await flush()
assert.equal(winCase.render().length, 1, 'Drive-letter case difference must normalize cleanly')
winCase.unmount()

// P3 regression: index.js must not assign unregistered properties to strict Cordis Proxy ctx!
const modIdx = await import('../adapters/dsh/client/index.js')
assert.equal(modIdx.name, 'dsh-native-visual-ui')
const strictCordisCtx = new Proxy({}, {
  set() { return false },
  defineProperty() { return false }
})
assert.doesNotThrow(() => modIdx.apply(strictCordisCtx), 'apply() must succeed on strict Cordis Proxy ctx')
assert.equal(modIdx.checkPreviewPayload(html).ok, true)
assert.equal(modIdx.checkPreviewPayload('<html>bad</html>').ok, false)

// P3 regression: host theme bridging + postMessage resize clamping (120..720) with strict source/token checks.
{
  const listeners = new Map()
  let mod, entry, Tail, cursor
  const state = [], cleanup = [], blobs = new Map()
  const React = {
    createElement(type, props, ...children) { return { type, props: { ...props, children } } },
    useState(initial) {
      const i = cursor++
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial
      return [state[i], value => { state[i] = value }]
    },
    useEffect(effect) {
      const i = cursor++
      if (!(i in cleanup)) cleanup[i] = effect()
    }
  }
  class PreviewURL extends URL {
    static createObjectURL(blob) { const u = 'blob:theme-' + blobs.size; blobs.set(u, blob); return u }
    static revokeObjectURL(u) { blobs.delete(u) }
  }
  const winObj = {
    __ModuleLoader__: { load({ factory }) { mod = factory(() => React) } },
    addEventListener(ev, fn) { listeners.set(ev, fn) },
    removeEventListener(ev) { listeners.delete(ev) }
  }
  runInNewContext(client, {
    window: winObj,
    document: { documentElement: {} },
    getComputedStyle: () => ({ getPropertyValue: k => k === '--foreground' ? '#f1f4ff' : k === '--primary' ? '#6c66ff' : '' }),
    URL: PreviewURL, Blob, AbortController, TextDecoder, Uint8Array, Map
  }, { filename: 'client.js' })
  mod.apply({
    slots: { inject: (_, b) => b(), register: (d, c) => { entry = d; Tail = c } },
    configForms: { developerTools: { enabled: {} } },
    remote: { workspaceFiles: { async readBytes() {
      const data = new TextEncoder().encode(html)
      return { ok: true, value: { absolutePath: preview, version: '1', offset: 0, eof: true, data, bytes: data.length } }
    } } }
  })
  const props = {
    ...entry.inject(sessionId), seq: 8, sessionId,
    turn: { data: new Map([['deliverables', { presented: [{ path: preview, seq: 7 }] }]]) },
    useSessions: s => s({ byId: { [sessionId]: { cwd } } }),
    useInteractivePreview: s => s(true)
  }
  const collectFrames = n => Array.isArray(n) ? n.flatMap(collectFrames) : !n?.props ? [] :
    typeof n.type === 'function' ? collectFrames(n.type(n.props)) : n.type === 'iframe' ? [n.props] : collectFrames(n.props.children)
  const renderNow = () => { cursor = 0; return collectFrames(Tail(props)) }
  renderNow()
  await flush()
  const [f1] = renderNow()
  const blobText = await blobs.get(f1.src).text()
  assert.match(blobText, /--foreground:#f1f4ff/)
  assert.match(blobText, /--primary:#6c66ff/)
  assert.ok(blobText.indexOf('Content-Security-Policy') < blobText.indexOf('<script>'))
  // Attach mock iframe contentWindow & fire postMessage
  const fakeChildWin = {}
  f1.ref({ contentWindow: fakeChildWin })
  const tokenMatch = /var t="([^"]+)"/.exec(blobText)
  assert.ok(tokenMatch)
  const onMsg = listeners.get('message')
  // Spoofed source must be ignored
  onMsg({ source: {}, data: { type: 'nvu:resize', token: tokenMatch[1], height: 300 } })
  assert.equal(renderNow()[0].style.height, 450)
  // Valid source + valid token updates height both up and back down (clamped 120..720)
  onMsg({ source: fakeChildWin, data: { type: 'nvu:resize', token: tokenMatch[1], height: 600 } })
  assert.equal(renderNow()[0].style.height, 600)
  onMsg({ source: fakeChildWin, data: { type: 'nvu:resize', token: tokenMatch[1], height: 240 } })
  assert.equal(renderNow()[0].style.height, 240, 'Height must shrink back down smoothly')
  onMsg({ source: fakeChildWin, data: { type: 'nvu:resize', token: tokenMatch[1], height: 9999 } })
  assert.equal(renderNow()[0].style.height, 720)
  onMsg({ source: fakeChildWin, data: { type: 'nvu:resize', token: tokenMatch[1], height: 20 } })
  assert.equal(renderNow()[0].style.height, 120)
  assert.match(blobText, /getBoundingClientRect/, 'Resize bridge should measure body/child bounds for bidirectional resize')
  cleanup.forEach(fn => fn?.())
  assert.equal(listeners.size, 0)
  assert.equal(blobs.size, 0)
}

// v1.3.2 regression: JS variables named src/action/href must NOT be falsely blocked, while HTML attrs MUST be blocked.
{
  const jsVarHtml = `<!doctype html>
<!-- VISUAL_META {"id":"net-1","title":"Router Flow","summary":"Uses src and action vars","elements":[{"id":"r","visual":"box","meaning":"node"}],"initialState":{"step":0}} -->
<html><body><div><p>action="retry" in text</p><a href="#top">Top</a></div>
<script>const src = "R1"; let action = "retry"; const href = "nodeA";</script></body></html>`
  assert.equal(modIdx.checkPreviewPayload(jsVarHtml).ok, true, 'index.js must allow JS src/action variables')
  const okView = mount({ source: jsVarHtml })
  await flush()
  assert.equal(okView.render().length, 1, 'client.js must allow JS src/action variables')
  okView.unmount()

  for (const badHtml of [
    jsVarHtml.replace('</div>', '<img src="https://evil.example/a.png"></div>'),
    jsVarHtml.replace('</div>', '<img alt=">" src="https://evil.example/a.png"></div>'),
    jsVarHtml.replace('href="#top"', 'title=">" href="https://evil.example"'),
    jsVarHtml.replace('</div>', '<div onclick="alert(1)"></div></div>'),
    jsVarHtml.replace('<script>', '<script src="vendor.js">'),
    jsVarHtml.replace('</div>', '<form action="/submit"></form></div>'),
    jsVarHtml.replace('href="#top"', 'href="https://evil.example"')
  ]) {
    assert.equal(modIdx.checkPreviewPayload(badHtml).ok, false, 'index.js must still block ' + badHtml)
    const badView = mount({ source: badHtml })
    await flush()
    assert.equal(badView.render().length, 0, 'client.js must still block external HTML attrs / quoted > bypass')
    badView.unmount()
  }

  // P2-5: root viewport height (50vh / 100%) must be blocked in client.js to prevent resize feedback loops.
  const vhHtml = jsVarHtml.replace('<body>', '<head><style>body { min-height: 50vh; }</style></head><body>')
  const vhView = mount({ source: vhHtml })
  await flush()
  assert.equal(vhView.render().length, 0, 'P2-5 client.js must block body min-height: 50vh')
  vhView.unmount()
}

// P2-6 regression: Windows full-path case mismatch (C:\Proj vs c:\proj) must match cleanly.
{
  const winFullCase = mount({
    workspace: 'C:\\Proj\\SubDir',
    presented: [{ path: 'c:\\proj\\subdir\\.native-visual-ui\\previews\\visual-a.html', seq: 7 }],
    absolutePath: 'c:\\proj\\subdir\\.native-visual-ui\\previews\\visual-a.html'
  })
  await flush()
  assert.equal(winFullCase.render().length, 1, 'P2-6 full Windows path case difference must normalize cleanly')
  winFullCase.unmount()
}

// P2-4 & P2-5 regression: map real DeepSeek Harness --dsw-alias-* tokens + no double-counted paddingBottom!
{
  let mod, entry, Tail, cursor
  const state = [], cleanup = [], blobs = new Map()
  const React = {
    createElement(type, props, ...children) { return { type, props: { ...props, children } } },
    useState(initial) {
      const i = cursor++
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial
      return [state[i], value => { state[i] = value }]
    },
    useEffect(effect) {
      const i = cursor++
      if (!(i in cleanup)) cleanup[i] = effect()
    }
  }
  class PreviewURL extends URL {
    static createObjectURL(blob) { const u = 'blob:dsw-' + blobs.size; blobs.set(u, blob); return u }
    static revokeObjectURL(u) { blobs.delete(u) }
  }
  const dswTokens = {
    '--dsw-alias-bg-base': '#12131a',
    '--dsw-alias-bg-layer-1': '#1c1f2b',
    '--dsw-alias-label-primary': '#edf0ff',
    '--dsw-alias-brand-primary': '#5b6cff',
    '--dsw-alias-border-l1': '#2d3345',
    '--dsw-alias-state-success-primary': '#22c55e',
    '--dsw-alias-state-warn-primary': '#f59e0b',
    '--dsw-alias-state-error-primary': '#ef4444'
  }
  const bodyEl = { tagName: 'BODY' }
  runInNewContext(client, {
    window: { __ModuleLoader__: { load({ factory }) { mod = factory(() => React) } } },
    document: { documentElement: { style: { colorScheme: 'dark' } }, body: bodyEl },
    getComputedStyle: () => ({
      backgroundColor: 'rgba(0, 0, 0, 0)',
      color: '',
      colorScheme: 'dark',
      getPropertyValue: k => dswTokens[k] || ''
    }),
    URL: PreviewURL, Blob, AbortController, TextDecoder, Uint8Array, Map
  }, { filename: 'client.js' })
  mod.apply({
    slots: { inject: (_, b) => b(), register: (d, c) => { entry = d; Tail = c } },
    configForms: { developerTools: { enabled: {} } },
    remote: { workspaceFiles: { async readBytes() {
      const data = new TextEncoder().encode(html)
      return { ok: true, value: { absolutePath: preview, version: '1', offset: 0, eof: true, data, bytes: data.length } }
    } } }
  })
  const props = {
    ...entry.inject(sessionId), seq: 8, sessionId,
    turn: { data: new Map([['deliverables', { presented: [{ path: preview, seq: 7 }] }]]) },
    useSessions: s => s({ byId: { [sessionId]: { cwd } } }),
    useInteractivePreview: s => s(true)
  }
  const collectFrames = n => Array.isArray(n) ? n.flatMap(collectFrames) : !n?.props ? [] :
    typeof n.type === 'function' ? collectFrames(n.type(n.props)) : n.type === 'iframe' ? [n.props] : collectFrames(n.props.children)
  const renderNow = () => { cursor = 0; return collectFrames(Tail(props)) }
  renderNow()
  await flush()
  const blobText = await blobs.get(renderNow()[0].src).text()
  assert.ok(blobText.includes('--background:#12131a'), 'P2-4 must map --dsw-alias-bg-base')
  assert.ok(blobText.includes('--card:#1c1f2b'), 'P2-4 must map --dsw-alias-bg-layer-1')
  assert.ok(blobText.includes('--foreground:#edf0ff'), 'P2-4 must map --dsw-alias-label-primary')
  assert.ok(blobText.includes('--primary:#5b6cff'), 'P2-4 must map --dsw-alias-brand-primary')
  assert.ok(blobText.includes('--border:#2d3345'), 'v1.3.4 must map --dsw-alias-border-l1')
  assert.ok(blobText.includes('--success:#22c55e'), 'v1.3.4 must map --dsw-alias-state-success-primary')
  assert.ok(blobText.includes('--warning:#f59e0b'), 'v1.3.4 must map --dsw-alias-state-warn-primary')
  assert.ok(blobText.includes('--error:#ef4444'), 'v1.3.4 must map --dsw-alias-state-error-primary')
  assert.ok(!blobText.includes('paddingBottom'), 'P2-5 must not double-count paddingBottom in measure()')
  cleanup.forEach(fn => fn?.())
}

// v1.3.2 regression: dark/light luminance theme synthesis when host exposes no --foreground tokens.
for (const [bg, expectedScheme, expectedFg] of [
  ['rgb(24, 24, 27)', 'color-scheme:dark', '--foreground:#f1f4ff'],
  ['rgb(248, 250, 252)', 'color-scheme:light', '--foreground:#111827']
]) {
  let mod, entry, Tail, cursor
  const state = [], cleanup = [], blobs = new Map()
  const React = {
    createElement(type, props, ...children) { return { type, props: { ...props, children } } },
    useState(initial) {
      const i = cursor++
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial
      return [state[i], value => { state[i] = value }]
    },
    useEffect(effect) {
      const i = cursor++
      if (!(i in cleanup)) cleanup[i] = effect()
    }
  }
  class PreviewURL extends URL {
    static createObjectURL(blob) { const u = 'blob:lum-' + blobs.size; blobs.set(u, blob); return u }
    static revokeObjectURL(u) { blobs.delete(u) }
  }
  const bodyEl = { tagName: 'BODY' }
  runInNewContext(client, {
    window: { __ModuleLoader__: { load({ factory }) { mod = factory(() => React) } } },
    document: { documentElement: {}, body: bodyEl },
    getComputedStyle: el => ({
      backgroundColor: el === bodyEl ? bg : 'rgba(0, 0, 0, 0)',
      color: '',
      colorScheme: '',
      getPropertyValue: () => ''
    }),
    URL: PreviewURL, Blob, AbortController, TextDecoder, Uint8Array, Map
  }, { filename: 'client.js' })
  mod.apply({
    slots: { inject: (_, b) => b(), register: (d, c) => { entry = d; Tail = c } },
    configForms: { developerTools: { enabled: {} } },
    remote: { workspaceFiles: { async readBytes() {
      const data = new TextEncoder().encode(html)
      return { ok: true, value: { absolutePath: preview, version: '1', offset: 0, eof: true, data, bytes: data.length } }
    } } }
  })
  const props = {
    ...entry.inject(sessionId), seq: 8, sessionId,
    turn: { data: new Map([['deliverables', { presented: [{ path: preview, seq: 7 }] }]]) },
    useSessions: s => s({ byId: { [sessionId]: { cwd } } }),
    useInteractivePreview: s => s(true)
  }
  const collectFrames = n => Array.isArray(n) ? n.flatMap(collectFrames) : !n?.props ? [] :
    typeof n.type === 'function' ? collectFrames(n.type(n.props)) : n.type === 'iframe' ? [n.props] : collectFrames(n.props.children)
  const renderNow = () => { cursor = 0; return collectFrames(Tail(props)) }
  renderNow()
  await flush()
  const blobText = await blobs.get(renderNow()[0].src).text()
  assert.ok(blobText.includes(expectedScheme), 'Expected ' + expectedScheme + ' for bg ' + bg)
  assert.ok(blobText.includes(expectedFg), 'Expected ' + expectedFg + ' for bg ' + bg)
  assert.ok(blobText.includes(':where(html,body){height:auto'), 'Expected height:auto reset for bidirectional resize')
  cleanup.forEach(fn => fn?.())
}

console.log('PASS dsh slot registration, selection, file checks, drive-case, JS var safety, luminance theme bridge, bidirectional height, iframe isolation and cleanup')
