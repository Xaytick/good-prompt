<div align="center">
  <img src="assets/logo.svg" width="72" height="72" alt="GoodPrompt Logo" />
  <h1>GoodPrompt</h1>
  <p><strong>Antigravity 聊天输入框提示词优化插件</strong></p>
  <p>一键调用内置 Gemini 4 Hydrogen（消耗 Antigravity 额度）就地改写草稿</p>
  <p><strong>简体中文</strong> | <a href="README_EN.md">English</a></p>
</div>

---

在 Antigravity 聊天输入框中添加「优化提示词」星芒按钮，点击按钮或按下快捷键即可调用内置 **Gemini 4 Hydrogen** 模型（直接使用你的 Antigravity 额度，无需额外 API Key）在输入框中原地改写草稿，让提示词更清晰、具体、可执行。

## 核心特性

- **原生原地改写**：直接嵌入 Antigravity 聊天输入框，不跳转外部页面，保持原有工作流。
- **使用 Antigravity 额度**：通过本地 Language Server 调用内置 `Gemini 4 Hydrogen`，无需配置第三方 Key。
- **保留关键结构**：自动保留开头斜杠命令（如 `/goal`、`/plan`）、正文代码块、文件路径与技术标识符。
- **安全可撤销**：支持中途点击取消、请求期间草稿变动提醒、`@` 引用转纯文本前二次确认，以及「恢复原文」浮窗与原生 `⌘Z` / `Ctrl+Z` 撤销。
- **零外部依赖**：仅使用 Node.js 22+ 原生 API，轻量无侵入，不修改客户端安装文件。

## 工作原理

```text
Antigravity 聊天输入框 (.surface-composer-card)
    │ 点击星芒按钮 / 按快捷键 (⌘⇧O)
    ▼
ui/inject.js ──(CDP Runtime.addBinding)──▶ sidecars/host/main.mjs
                                                    │
                                   LanguageServerService/GetModelResponse
                                                    ▼
                                      本地 Antigravity Language Server
                                                    │
                                                    ▼
                                    Gemini 4 Hydrogen (消耗 Antigravity 额度)
                                                    │
    ◀────────────── 就地替换输入框文本 ──────────────┘
```

- 每次点击都会发起一次 `GetModelResponse` 模型请求，计入你的 Antigravity 额度消耗。
- 仅使用 Node.js 22+ 原生 `fetch` / `WebSocket`，无需 `npm install`。

## 前置条件

1. 已安装并启动过 **Antigravity**，且本机具备 **Node.js ≥ 22**。
2. Antigravity 已开启本地调试端口（`DevToolsActivePort`）：
   - 如果你已安装 **Agy Powertools**，它会自动以带调试端口的方式启动 Antigravity，无需额外操作。
   - 否则可在 macOS 终端手动启动：
     ```bash
     open -a Antigravity --args --remote-debugging-port=0
     ```

## 安装与卸载

```bash
# 克隆仓库
git clone https://github.com/Xaytick/good-prompt.git
cd good-prompt

# 安装到 ~/.gemini/config/plugins/goodprompt
npm run install:local

# 卸载（保留个人配置目录）
npm run uninstall:local
```

安装后 Antigravity 会自动发现并启动 `GoodPrompt` sidecar；若未立即生效，可在 **Customizations** 页面启用 `goodprompt` 或重启 Antigravity。

## 使用与撤销

- **触发**：点击输入框底栏的星芒按钮，或在编辑器聚焦时按下快捷键（macOS 默认 `⌘⇧O`，Windows/Linux 默认 `Ctrl+Shift+O`）。
- **取消**：请求进行中再次点击按钮即可取消。
- **撤销**：改写后 8 秒内可点击浮窗中的 **「恢复原文」**，或直接使用原生撤销快捷键 **`⌘Z` / `Ctrl+Z`**。

## 配置说明

配置文件路径：`~/.gemini/antigravity/plugin_data/goodprompt/settings.json`（可选，不存在时使用默认值，修改后自动热生效）：

```json
{
  "enabled": true,
  "model": "",
  "variantPreference": ["Medium", "Low", "High", "XHigh"],
  "shortcut": "Mod+Shift+O",
  "timeoutMs": 90000,
  "extraInstructions": "",
  "maxInputChars": 20000
}
```

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 是否启用提示词优化 |
| `model` | `""` | 指定模型：以 `MODEL_` 开头时直接作为枚举名，否则按模型名称子串匹配（不区分大小写） |
| `variantPreference` | `["Medium","Low","High","XHigh"]` | 自动选择 Hydrogen 变体时的优先级 |
| `shortcut` | `"Mod+Shift+O"` | 快捷键（设为 `""` 可关闭快捷键） |
| `timeoutMs` | `90000` | 单次模型请求超时时间（毫秒） |
| `extraInstructions` | `""` | 追加到系统提示词末尾的个人偏好指令 |
| `maxInputChars` | `20000` | 允许改写的最大字符数 |

## 开发与故障排查

```bash
# 运行单元测试
npm test

# 语法检查
npm run check

# 探测本地 Language Server 与 Hydrogen 模型可用性
npm run probe

# 只读检测聊天输入框 UI 注入状态
node scripts/check-ui.mjs
```

- 运行状态：`~/.gemini/antigravity/plugin_data/goodprompt/status.json`
- 运行日志：`~/.gemini/antigravity/plugin_data/goodprompt/host.log`

## 局限说明

- 依赖 Antigravity 本地 Language Server 内部 RPC（`GetModelResponse`）与 CDP DOM 注入，客户端大版本升级后可能需要适配。
- 输入框中包含 `@` 文件/上下文引用时，改写前会弹出确认提示，确认后 `@` 引用将转为纯文本。

## License

[MIT](LICENSE)
