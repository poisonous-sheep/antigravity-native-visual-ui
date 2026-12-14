<p align="center"><img src="assets/logo.svg" width="72" height="72" alt="Native Visual UI"></p>

# Native Visual UI

[中文](README.md) · [Installation](#installation) · [Examples](#interactive-examples) · [Development](#development-and-verification)

Ask how to move order notifications to a queue and see the call path change. Select the consumer phase to inspect the deduplication check. Ask for the capital of France and get a short answer.

An always-on rule and an on-demand skill help agents choose when a diagram, comparison, animation or interactive experiment improves an answer. No `/visualize` command is required. The agent chooses a layout and palette for the subject and can draw custom SVG, HTML or Canvas with real client-side calculations. Results depend on the model, workspace instructions, host tools and permissions.

## Host capabilities

| Host | In the reply | Installation |
| --- | --- | --- |
| Antigravity | Inline `<agent-embed>` when `generative_ui` is available, linked standalone artifacts for larger views | `plugin.json`, `rules/AGENTS.md` and `skills/native-visual-ui/SKILL.md` in `~/.gemini/config/plugins/native-visual-ui/` |
| Codex | ASCII, traces, tables or Mermaid when supported. Interactive work adds a link and path to a single offline HTML file | `AGENTS.md` and `skills/native-visual-ui/SKILL.md` under `$CODEX_HOME` (default `~/.codex`) |
| DeepSeek Harness (dsh) | Markdown path, optionally a `present` deliverable. Desktop/Web sidebar capabilities vary by profile. Terminal users get text and a path | `AGENTS.md` and `skills/native-visual-ui/SKILL.md` under `$DSH_HOME` (default `~/.dsh`) |

- Antigravity supplies the runtime. Keep inline views within 450px. Only the allowlisted gstatic Tailwind script is permitted externally. Canvas responds to `themechange` and pauses offscreen via `IntersectionObserver`. Fall back to text diagrams when embedding is unavailable.
- Codex and dsh default to `.native-visual-ui/previews/` in a writable workspace. Read-only plans use in-message diagrams and state traces. The dsh integration targets DeepSeek Harness (checked against CLI 0.1.1-rc.2 and Desktop 0.2.1-rc.3). With code tools disabled the sidebar may display a static preview. Open the HTML in a browser for interaction. Custom profiles need workspace instructions and filesystem skills enabled.
- Each HTML file starts with a `VISUAL_META` JSON comment in the first 25 lines. It records ID, title, summary, element meanings and initial values. The agent can answer follow-ups about a dashed line by reading the header. Live viewer state stays in the browser. Share the current values to continue a calculation.

## Interactive examples

After cloning, double-click either HTML file to run offline. GitHub displays source on the file page. The screenshots below show the Chinese demos running in a browser.

### [Order notification migration](examples/migration.html)

Switch between Before, After and Diff. Select the consumer branch to highlight dependencies and inspect the relevant file and acceptance test.

![Migration topology and parallel rollout stages](assets/migration-860-light.png)

### [Token bucket rate limiter](examples/token-bucket.html)

Request 3 costs three tokens. With two available, it is denied without spending any. Increase the refill rate from one to two per second to admit the same request and leave a balance of zero.

![Token balances for seven arrivals](assets/token-bucket-860-dark.png)

## Installation

The installer requires **Node.js 18+** with no npm dependencies. Use Windows PowerShell 5.1, PowerShell 7 or Bash on macOS/Linux. The HTML files run independently. The remote commands execute code from GitHub main. Review it first or install from a local checkout.

**Windows**

```powershell
irm https://raw.githubusercontent.com/poisonous-sheep/antigravity-native-visual-ui/main/install.ps1 | iex
```

**macOS / Linux**

```bash
curl -fsSL https://raw.githubusercontent.com/poisonous-sheep/antigravity-native-visual-ui/main/install.sh | bash
```

**Local checkout** (works offline after cloning)

```bash
git clone https://github.com/poisonous-sheep/antigravity-native-visual-ui.git
cd antigravity-native-visual-ui
```

| Action | PowerShell | Bash |
| --- | --- | --- |
| Detect, install or upgrade | `.\install.ps1` | `bash install.sh` |
| Select a host | `.\install.ps1 -Target codex` | `bash install.sh --target dsh` |
| Create directories for all hosts | `.\install.ps1 -Target all` | `bash install.sh --target all` |
| Remove one | `.\install.ps1 -Target antigravity -Uninstall` | `bash install.sh --target antigravity --uninstall` |
| Remove all | `.\install.ps1 -Target all -Uninstall` | `bash install.sh --target all --uninstall` |

Both launchers accept `--target auto|all|antigravity|codex|dsh` and `--uninstall`. The default auto mode checks the Antigravity plugins directory or agy, the Codex home or codex command, and dsh profiles, skills, AGENTS.md or runtime directories. An unrelated command named dsh is insufficient. Select a host explicitly if it has never been initialized.

- The installer leaves `~/.gemini/config/config.json` and project rules alone. For Codex and dsh it manages the block delimited by `native-visual-ui:begin` and `native-visual-ui:end`. UTF-8 text outside the block, BOM and line endings are preserved. Broken markers, non-UTF-8 rules and skill conflicts stop installation.
- Existing content is backed up under `~/.native-visual-ui-backups/` before changes, including upgrades from the legacy Antigravity plugin. An unchanged reinstall creates no backup. Uninstall preserves modified skills and unrelated files. Backups remain available for manual restoration.
- Start a new session. Check Antigravity Plugins or `agy plugin list`, or look for `native-visual-ui` in the Codex or dsh skill list. Codex `AGENTS.override.md` can take priority. Restart the client if its catalog is stale.

## Development and verification

```text
core/rule.md + core/playbook.md
    ├─ adapters/antigravity/delivery.md → root rules/ + skills/
    └─ core/offline.md
        ├─ adapters/codex/delivery.md  → adapters/codex/{AGENTS.md,skills/}
        └─ adapters/dsh/delivery.md    → adapters/dsh/{AGENTS.md,skills/}
```

Edit the sources on the left, regenerate and commit the outputs. The repository root loads directly in Antigravity. The two launchers share `scripts/install.mjs`.

```bash
node scripts/build.mjs
node scripts/validate.mjs
node scripts/test-install.mjs
bash -n install.sh
```

Validation checks manifest fields, rule size, generated output drift, installer references, metadata, offline resource restrictions and inline JS syntax. Static checks cannot prove sandbox safety. The optional [browser tests](scripts/browser_test.py) require Python 3.9+, Playwright and Chromium. Run `python scripts/browser_test.py` or set `NVU_BROWSER=chrome` to use an installed Chrome.

[MIT](LICENSE) · [poisonous-sheep](https://github.com/poisonous-sheep)
