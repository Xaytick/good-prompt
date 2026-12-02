# GoodPrompt — Antigravity 提示词优化插件

在 Antigravity 聊天输入框中添加「优化提示词」星芒按钮，一键调用内置 **Gemini 4 Hydrogen** 模型（消耗你的 Antigravity 额度）就地改写草稿，让提示词更清晰、可执行。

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
- 仅使用 Node.js 22+ 原生 API，无第三方 npm 依赖。

## 前置条件

Antigravity 需要开启本地调试端口（`DevToolsActivePort`）：

- 如果你已安装 **Agy Powertools**，它会自动以带调试端口的方式启动 Antigravity，无需额外操作。
- 否则可在 macOS 终端手动启动：
  ```bash
  open -a Antigravity --args --remote-debugging-port=0
  ```

## 安装与卸载

```bash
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

配置文件路径：`~/.gemini/antigravity/plugin_data/goodprompt/settings.json`（可选，不存在时使用默认值）：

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

## 故障排查

- 运行状态：`~/.gemini/antigravity/plugin_data/goodprompt/status.json`
- 运行日志：`~/.gemini/antigravity/plugin_data/goodprompt/host.log`
- 手动探测 LS 与模型：`npm run probe`
- 只读检测 UI 注入状态：`node scripts/check-ui.mjs`

## 局限说明

- 依赖 Antigravity 本地 Language Server 内部 RPC（`GetModelResponse`）与 CDP DOM 注入，客户端大版本升级后可能需要适配。
- 输入框中包含 `@` 文件/上下文引用时，改写前会弹出确认提示，确认后 `@` 引用将转为纯文本。
