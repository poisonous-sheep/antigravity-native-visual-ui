<p align="center"><img src="assets/logo.svg" width="72" height="72" alt="Native Visual UI"></p>

# Native Visual UI

[English](README.en.md) · [安装](#安装) · [示例](#两个可以直接打开的示例) · [开发](#开发与验证)

问「订单通知改成异步，如何保证不漏发？」时，先看调用路径怎么变，再点开消费阶段核对去重条件。问「法国的首都在哪里？」时，直接回答巴黎。

这套常驻规则和按需技能让 Agent 自主判断何时需要图解、对比表、动画或交互实验。无需输入 `/visualize`。形式、布局和配色由内容决定。支持自绘 SVG、HTML、Canvas 和真实的客户端计算。效果受模型、项目指令、宿主工具和写入权限影响。

## 三端能力与独立内置插件

仓库既支持通过统一安装器 / Windows 图形管理器离线部署三端，也提供 3 套可直接内置到各自 Agent 的独立插件包（位于 `plugins/` 目录）：

| 宿主 | 默认展示与运行时闭环 | 独立插件包 | 规则与安装位置 |
| --- | --- | --- | --- |
| Antigravity | 有 `generative_ui` 时在正文用 `<agent-embed>`；内置零额度 12 规则 `Hooks` 质检门禁、断链拦截与右侧 Sidecar 面板（`sidecar://native-visual-ui/panel/`） | [antigravity-native-visual-ui](plugins/antigravity-native-visual-ui/README.md) | `~/.gemini/config/plugins/native-visual-ui/` |
| Codex | 桌面会话提供内置 `visualize` 时，直接在消息中交互；自带 `.codex-plugin` 清单与本地静态校验器 | [codex-native-visual-ui](plugins/codex-native-visual-ui/README.md) | `$CODEX_HOME`（默认 `~/.codex`） |
| DeepSeek Harness（dsh） | 桌面端通过 `present` 在回复末尾展示自动适配明暗主题与双向高度（120–720px）的交互卡片，保留侧栏交付入口 | [dsh-native-visual-ui](plugins/dsh-native-visual-ui/README.md) | `$DSH_HOME`（默认 `~/.dsh`）与对应 profile 扩展 |

- Antigravity 插件使用内置运行时，内嵌高度上限 450px。外部资源仅允许宿主白名单中的 gstatic Tailwind。Canvas 跟随 `themechange` 更新并通过 `IntersectionObserver` 离屏暂停。无运行时时退回正文图表。
- Codex 的原生渲染依赖当前会话提供的能力。本项目不会替客户端安装官方可视化运行时。缺少该能力时，正文保留文本图，交互文件默认保存到工作区 `.native-visual-ui/previews/`。
- dsh 指 DeepSeek Harness。桌面版首次使用先启动一次，再运行安装器。安装器将本地扩展写入 `$DSH_HOME/profiles/desktop/node_modules/dsh-native-visual-ui/`，只在该配置的 `package.json` 中增减对应的 bundle 名称。**重启客户端并开启「代码工作工具」** 后生效。关闭该宿主设置时扩展不读取预览，保留标准交付入口。若包管理器清理了本地扩展，重新运行安装器即可。
- 扩展针对 Desktop 0.2.1-rc.3 的聊天接口，使用同版本 Web 客户端验证。它只处理当轮明确 `present` 的 `.native-visual-ui/previews/visual-<id>.html` 文件。ID 用小写英文、数字及单连字符。每个文件不超过 512 KiB，需有元数据，交互在仅允许脚本的独立 iframe 内运行。默认安装到 desktop 配置。若只使用兼容的 Web 配置，可在首次安装前设 `NVU_DSH_PROFILE=web`。旧版命令行不承诺内嵌渲染。
- 每个 HTML 的前 25 行含 `VISUAL_META` JSON 注释，记录 ID、标题、摘要、元素含义和初始值。追问「第二张图虚线代表什么」可先读头部。浏览器里的实时选择不会回传给模型，按当前参数继续计算时请提供数值。

## 两个可以直接打开的示例

克隆仓库后双击以下 HTML 即可离线使用。GitHub 文件页展示源码。下图为浏览器实测截图。

### [订单通知解耦](examples/migration.html)

切换改造前、改造后和差异视图。点击并行的「消费去重」阶段，可查看关联的路径、文件与验收条件。

![订单服务到消息队列的架构差异与实施依赖](assets/migration-860-light.png)

### [令牌桶限流](examples/token-bucket.html)

默认第 3 次请求需要 3 枚令牌，只有 2 枚，因而拒绝且不扣款。把每秒补充量从 1 改为 2，观察同一请求变为放行，余额降到 0。

![七次请求在不同到达时间的令牌变化](assets/token-bucket-860-dark.png)

## 安装

### Windows 图形安装器

在仓库根目录运行 `pwsh -File windows/build.ps1 -SmokeTest` 即可生成并测试 `windows/dist/NativeVisualUI.exe`。构建需 Windows、.NET Framework 4.8 编译器及 Node.js 18+。单个 EXE 内含全部安装素材，运行需本机 Node.js，无需联网或管理员权限。

每个宿主有独立开关。开启会安装并启用，关闭会移除常驻规则块、暂停技能发现并停用对应扩展，保留可恢复的安装文件。批量更新保留关闭状态。卸载需单独确认。更改在新会话中生效，dsh 需重启。开关仅控制本项目，宿主自带的其他功能不受影响。

### 命令行安装

安装器需要 **Node.js 18+**，无需 npm install。支持 Windows PowerShell 5.1、PowerShell 7 和 macOS/Linux Bash。离线 HTML 无运行时依赖。以下远程命令执行 GitHub main 分支代码，建议先审阅，或使用本地克隆安装。

**Windows**

```powershell
irm https://raw.githubusercontent.com/poisonous-sheep/antigravity-native-visual-ui/main/install.ps1 | iex
```

**macOS / Linux**

```bash
curl -fsSL https://raw.githubusercontent.com/poisonous-sheep/antigravity-native-visual-ui/main/install.sh | bash
```

**本地克隆**（安装时无需联网）

```bash
git clone https://github.com/poisonous-sheep/antigravity-native-visual-ui.git
cd antigravity-native-visual-ui
```

| 操作 | PowerShell | Bash |
| --- | --- | --- |
| 自动检测、安装或更新 | `.\install.ps1` | `bash install.sh` |
| 指定一端 | `.\install.ps1 -Target codex` | `bash install.sh --target dsh` |
| 为三端创建目录并安装 | `.\install.ps1 -Target all` | `bash install.sh --target all` |
| 查看三端真实六态 / 自动诊断 / 一键修复 | `node scripts/install.mjs --diagnose` / `--repair` | `node scripts/install.mjs --diagnose` / `--repair` |
| 开启 | `.\install.ps1 -Target codex -Enable` | `bash install.sh --target codex --enable` |
| 关闭 | `.\install.ps1 -Target dsh -Disable` | `bash install.sh --target dsh --disable` |
| 仅卸载指定端 | `.\install.ps1 -Target antigravity -Uninstall` | `bash install.sh --target antigravity --uninstall` |
| 卸载全部 | `.\install.ps1 -Target all -Uninstall` | `bash install.sh --target all --uninstall` |

两种入口均接受 `--target auto|all|antigravity|codex|dsh` 和 `--uninstall`。默认 auto 检查 Antigravity 插件目录或 agy、Codex 主目录或 codex 命令、dsh 的 profiles、skills、AGENTS.md 或运行时目录。仅有同名 dsh 命令不会触发安装。首次使用可显式选择目标。

- 安装器不修改 `~/.gemini/config/config.json` 或项目级规则。Codex 和 dsh 仅更新 `native-visual-ui:begin` 与 `native-visual-ui:end` 标记块。UTF-8 原文、BOM、换行和块外内容保留。标记损坏、非 UTF-8 或技能冲突会停止安装。
- 改写或删除已有内容前，在 `~/.native-visual-ui-backups/` 下按批次备份。重复安装相同内容不产生备份。卸载保留用户修改过的技能和其他无关文件，备份可手动恢复。旧版 Antigravity 同名插件升级前也会备份。
- 新开会话验证。Antigravity 可在 Plugins 或 `agy plugin list` 查看。Codex 可在技能列表查找 `native-visual-ui`，注意 `AGENTS.override.md` 的优先级。dsh 请在支持技能的配置中查看技能列表。若未刷新，请重启相应客户端。

## 开发与验证

```text
core/rule.md + core/playbook.md
    ├─ adapters/antigravity/delivery.md → 根目录 rules/ + skills/
    └─ core/offline.md
        ├─ adapters/codex/delivery.md  → adapters/codex/{AGENTS.md,skills/}
        └─ adapters/dsh/delivery.md    → adapters/dsh/{AGENTS.md,skills/}
```

维护左侧源文件，运行生成脚本并提交生成物。根目录保持 Antigravity 可直接加载。两个安装入口共用 `scripts/install.mjs`。

```bash
node scripts/build.mjs
node scripts/validate.mjs
node scripts/test-install.mjs
node scripts/test-dsh.mjs
node scripts/test-plugin-hooks.mjs
bash -n install.sh
```

校验覆盖清单、规则尺寸、生成物一致性、安装引用、元数据、离线资源限制和内联 JS 语法。静态检查不能替代安全沙箱。可选的 [浏览器测试](scripts/browser_test.py) 需要 Python 3.9+、Playwright 和 Chromium，运行 `python scripts/browser_test.py`，也可设置 `NVU_BROWSER=chrome` 使用已安装的 Chrome。

[MIT](LICENSE) · [poisonous-sheep](https://github.com/poisonous-sheep)
