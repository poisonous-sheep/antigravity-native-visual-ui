<p align="center"><img src="assets/logo.svg" width="72" height="72" alt="Native Visual UI"></p>

# Native Visual UI

[中文](README.md) · [Installation](#installation) · [Examples](#interactive-examples) · [Development](#development-and-verification)

Ask how to move order notifications to a queue and see the call path change. Select the consumer phase to inspect the deduplication check. Ask for the capital of France and get a short answer.

An always-on rule and an on-demand skill help agents choose when a diagram, comparison, animation or interactive experiment improves an answer. No `/visualize` command is required. The agent chooses a layout and palette for the subject and can draw custom SVG, HTML or Canvas with real client-side calculations. Results depend on the model, workspace instructions, host tools and permissions.

## Host capabilities & standalone plugins

Use the unified installer / Windows desktop manager for offline multi-host management, or drop in any of the three standalone built-in agent plugins under `plugins/`:

| Host | In the reply & runtime loop | Standalone plugin | Installation |
| --- | --- | --- | --- |
| Antigravity | Inline `<agent-embed>` via `generative_ui`, plus zero-quota 12-rule `Hooks` quality guard, dangling-embed blocker, and right-hand Sidecar panel (`sidecar://native-visual-ui/panel/`) | [antigravity-native-visual-ui](plugins/antigravity-native-visual-ui/README.md) | `~/.gemini/config/plugins/native-visual-ui/` |
| Codex | Interactive visuals directly in conversations with built-in `visualize`, plus `.codex-plugin` manifest and local static checker | [codex-native-visual-ui](plugins/codex-native-visual-ui/README.md) | `$CODEX_HOME` (default `~/.codex`) |
| DeepSeek Harness (dsh) | Interactive turn-tail cards via `present` with automatic host dark/light theme bridging and bidirectional height resizing (`120px`–`720px`) | [dsh-native-visual-ui](plugins/dsh-native-visual-ui/README.md) | `$DSH_HOME` (default `~/.dsh`) and profile extension |

- Antigravity supplies the runtime. Keep inline views within 450px. Only the allowlisted gstatic Tailwind script is permitted externally. Canvas responds to `themechange` and pauses offscreen via `IntersectionObserver`. Fall back to text diagrams when embedding is unavailable.
- Codex needs native visualization support in the active conversation. This project does not supply the official runtime. If unavailable, the agent keeps a text diagram and writes interactive files to `.native-visual-ui/previews/` in the workspace.
- Start DeepSeek Harness Desktop once before installing. The installer places a local extension in `$DSH_HOME/profiles/desktop/node_modules/dsh-native-visual-ui/` and adds or removes only its name in the profile's `package.json` bundle list. **Restart Harness with code tools enabled**. With that setting off the extension does not read previews. The normal delivery card stays available. If a package manager prunes the local extension, run the installer again.
- The extension targets Desktop 0.2.1-rc.3 and was tested with its Web client. It accepts only files explicitly delivered with `present` in the same turn under `.native-visual-ui/previews/visual-<id>.html` using lowercase ASCII, digits and single hyphens. Each file needs metadata and must fit in 512 KiB. The iframe grants only scripts. For a compatible Web-only setup set `NVU_DSH_PROFILE=web` before first install. Older terminal clients may lack inline rendering.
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

### Windows installer

Run `pwsh -File windows/build.ps1 -SmokeTest` at the repository root to build and test `windows/dist/NativeVisualUI.exe`. Building needs the Windows .NET Framework 4.8 compiler and Node.js 18+. The single executable embeds all installation files. It runs offline with local Node.js and needs no administrator access.

Use an independent switch for each host. On installs and activates the integration. Off removes the managed rule block, parks the skill and deactivates the extension while retaining its files. Batch upgrades preserve off states. Uninstall requires separate confirmation. Start a new session after changes and restart dsh. The switches control this package only.

### Command-line installation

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
| 6-state inspect / diagnose / repair | `node scripts/install.mjs --diagnose` / `--repair` | `node scripts/install.mjs --diagnose` / `--repair` |
| Enable | `.\install.ps1 -Target codex -Enable` | `bash install.sh --target codex --enable` |
| Disable | `.\install.ps1 -Target dsh -Disable` | `bash install.sh --target dsh --disable` |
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
node scripts/test-dsh.mjs
node scripts/test-plugin-hooks.mjs
bash -n install.sh
```

Validation checks manifest fields, rule size, generated output drift, installer references, metadata, offline resource restrictions and inline JS syntax. Static checks cannot prove sandbox safety. The optional [browser tests](scripts/browser_test.py) require Python 3.9+, Playwright and Chromium. Run `python scripts/browser_test.py` or set `NVU_BROWSER=chrome` to use an installed Chrome.

[MIT](LICENSE) · [poisonous-sheep](https://github.com/poisonous-sheep)
