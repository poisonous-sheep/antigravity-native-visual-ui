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
console.log('PASS dsh slot registration, selection, file checks, iframe isolation and cleanup')
