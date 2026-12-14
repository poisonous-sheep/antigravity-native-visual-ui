// DeepSeek Harness Desktop 0.2.1-rc.3. The host owns the turn and the file card.
window.__ModuleLoader__.load({
  id: 'dsh-native-visual-ui',
  factory: require => {
    const React = require('react')
    const h = React.createElement
    const limit = 512 * 1024
    const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
      "img-src data:; media-src 'none'; worker-src 'none'; connect-src 'none'; " +
      "form-action 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'"
    const normalize = path => path.replaceAll('\\', '/').replace(/\/+$/, '')

    // present records absolute paths. Avoid matching a similar suffix outside this workspace.
    function eligible(cwd, path) {
      if (!cwd || typeof path !== 'string' || path.includes('\0')) return false
      const dir = normalize(cwd) + '/.native-visual-ui/previews/'
      const file = normalize(path)
      return file.startsWith(dir) && /^visual-[a-z0-9]+(?:-[a-z0-9]+)*\.html$/.test(file.slice(dir.length))
    }

    function prepare(file, path) {
      if (!file.eof || file.offset !== 0 || !(file.data instanceof Uint8Array) ||
          file.data.byteLength > limit || normalize(file.absolutePath) !== normalize(path)) return null
      const html = new TextDecoder('utf-8', { fatal: true }).decode(file.data)
      const header = /^\s*<!doctype\s+html>\s*<!--\s*VISUAL_META\s+([\s\S]*?)-->/i.exec(html)
      if (!header || header[0].split('\n').length > 25) return null
      const meta = JSON.parse(header[1])
      const text = s => typeof s === 'string' && s.trim().length > 0
      if (![meta.id, meta.title, meta.summary].every(text) ||
          !Array.isArray(meta.elements) || !meta.elements.length ||
          !meta.elements.every(item => [item.id, item.visual, item.meaning].every(text)) ||
          !meta.initialState || typeof meta.initialState !== 'object' || Array.isArray(meta.initialState)) return null
      const body = html.slice(header[0].length)
      if (/<(?:iframe|base|embed|object|form|frame|link)\b|<meta\b[^>]*http-equiv|\b(?:src|srcset|action|poster)\s*=|\bhref\s*=\s*(?!["']#)/i.test(body)) return null
      // Put restrictions before any input, without interpreting the source in the client.
      const head = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + policy + '">'
      const blob = new Blob([head, body], { type: 'text/html;charset=utf-8' })
      return { title: meta.title.slice(0, 120), url: URL.createObjectURL(blob) }
    }

    function Preview({ sessionId, path, readVisual }) {
      const [frame, setFrame] = React.useState(null)
      React.useEffect(() => {
        const controller = new AbortController()
        let url
        async function load() {
          const result = await readVisual(sessionId, path, controller.signal)
          if (controller.signal.aborted || !result.ok) return
          const value = prepare(result.value, path)
          if (!value) return
          url = value.url
          setFrame(value)
        }
        // Missing, invalid or unauthorized files retain the original delivery card.
        load().catch(() => {})
        return () => {
          controller.abort()
          if (url) URL.revokeObjectURL(url)
        }
      }, [sessionId, path, readVisual])
      return frame && h('iframe', {
        src: frame.url, title: frame.title, sandbox: 'allow-scripts',
        loading: 'lazy', referrerPolicy: 'no-referrer',
        style: { display: 'block', width: '100%', height: 450, border: 0 }
      })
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
