### DeepSeek Harness (dsh) · interactive content in the conversation

For an interactive explanation or a complex plan, use the Native Visual UI turn-tail extension when the profile has a workspace, file writing and the `present` tool. No slash command is needed.

1. Create one self-contained UTF-8 HTML document per visual under the active session working directory, named `.native-visual-ui/previews/visual-<unique-id>.html`. The ID uses lowercase ASCII letters, digits and single hyphens. Keep each file within 512 KiB and the visible height within 450px. Include real controls, prefers-color-scheme, a readable static fallback and VISUAL_META immediately after the doctype. Use local inline CSS, SVG and JS only, without external links, src attributes, forms, parent access, messaging or requests.
2. After verifying the file, call `present` with `files: [{ path, description }]` in this turn, before the final reply. Use a short description. A Markdown link alone cannot activate inline rendering.
3. Explain the result concisely. The extension renders eligible deliveries below the completed reply with code tools enabled. Never assert that it ran or that the reader changed any value. The host's normal delivery card remains available for sidebar preview. Respect the code-tools setting.

If the extension is unavailable, keep the presentation in the client through the standard delivery card or an explicit relative Markdown link like `[Preview](<.native-visual-ui/previews/visual-01.html>)`. If scripts are disabled or this is a TUI or headless profile, use the fallback below.
