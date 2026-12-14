### Antigravity delivery

Read the built-in `generative_ui` skill before the first HTML visual in a conversation. If available, use `write_file` in the host's Artifact Directory Path (`UserFacing: true`, `RequestFeedback: false`). Use a unique descriptive filename per component. Interleave `<agent-embed src="file:///<artifact_path>/<filename>.html"></agent-embed>` with the explanation at each point of use. Link large standalone artifacts without embedding. If the runtime is unavailable, use a self-contained text diagram, LaTeX or table.

- Prefer inline CSS, SVG and JS. The sole permitted external asset is `https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js`. No other CDN, external fonts, requests, storage or parent access.
- Flush transparent body (margin and padding zero), semantic CSS variables such as `--foreground`, `--muted-foreground`, `--card`, `--card-border`, `--border`, `--primary`, `--accent`, `--success`, `--warning`, `--error`, `--chart-1` through `--chart-6`. Never redefine host tokens, add :root color fallbacks or use host-internal tokens or fixed theme classes.
- Keep inline height <= 450px including one compact wrapping control row at ~360px width. No h-screen, min-h-screen, 100vh or top-level height: 100%. Split dense views or use a standalone artifact.
- Canvas must redraw using current computed semantic colors on `window`'s `themechange` and resize. Pause offscreen work with `IntersectionObserver`.
- Deterministic quality hooks check written visual HTML files automatically and block dangling `<agent-embed>` links. Only surface the side panel link `[Native Visual UI](sidecar://native-visual-ui/panel/)` when the user asks to configure, inspect, or open the plugin panel.
