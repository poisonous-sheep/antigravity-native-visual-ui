# DeepSeek Harness Native Visual UI Plugin (Cordis Bundle)

Standalone full-stack Cordis bundle (`package.json`, `cordis.patch.yml`, `index.js`, `client.js`) + rules/skills for DeepSeek Harness (`dsh`).

- Direct Cordis install: `dsh plugin --profile desktop add ./plugins/dsh-native-visual-ui`
- Managed install (rules + skills + profile registration): `NativeVisualUI.exe` or `scripts/install.mjs --target dsh`
- Features: Windows drive-letter normalization, host theme variable bridge, adaptive 120-720px height, strict `allow-scripts` CSP sandbox, and readable diagnostic notices.
