# Codex Native Visual UI Plugin

Standalone built-in plugin for OpenAI Codex (`.codex-plugin/plugin.json` + `hooks.json` + `skills/` + local validator).

- Check capability: `node scripts/check-visual.mjs --detect`
- Validate preview HTML/fragment: `node scripts/check-visual.mjs <file.html>`
- Fallback: merge `AGENTS.md` and copy `skills/native-visual-ui/` into `$CODEX_HOME` (automated via `NativeVisualUI.exe` or `scripts/install.mjs --target codex`).
