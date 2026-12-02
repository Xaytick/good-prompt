<div align="center">
  <img src="assets/logo.svg" width="72" height="72" alt="GoodPrompt Logo" />
  <h1>GoodPrompt</h1>
  <p><strong>Prompt Optimizer Plugin for the Antigravity Chat Input</strong></p>
  <p>One-click in-place prompt rewriting powered by built-in Gemini 4 Hydrogen (using your Antigravity quota)</p>
  <p><a href="README.md">简体中文</a> | <strong>English</strong></p>
</div>

---

GoodPrompt adds a sparkle **Optimize Prompt** button directly inside the Antigravity chat composer. With a single click or keyboard shortcut, it rewrites your draft in place using the built-in **Gemini 4 Hydrogen** model—consuming your existing Antigravity quota with no extra API keys required.

## Features

- **In-Place Rewriting**: Mounted natively inside the Antigravity composer card so you never leave your chat workflow.
- **Uses Antigravity Quota**: Calls the local Language Server's built-in `Gemini 4 Hydrogen` model directly—no third-party provider setup needed.
- **Preserves Important Details**: Automatically keeps leading slash commands (e.g. `/goal`, `/plan`), inline/fenced code blocks, file paths, and technical identifiers intact.
- **Safe & Reversible**: Supports click-to-cancel while loading, guards against overwriting if you edit the draft mid-request, prompts before converting `@` mentions to plain text, and offers both an 8-second **Restore** toast action and native `⌘Z` / `Ctrl+Z` undo.
- **Zero Dependencies**: Built exclusively with Node.js 22+ standard APIs (`fetch`, `WebSocket`) without modifying Antigravity installation files.

## How It Works

```text
Antigravity Chat Composer (.surface-composer-card)
    │ Click Sparkle Button / Shortcut (⌘⇧O)
    ▼
ui/inject.js ──(CDP Runtime.addBinding)──▶ sidecars/host/main.mjs
                                                    │
                                   LanguageServerService/GetModelResponse
                                                    ▼
                                      Local Antigravity Language Server
                                                    │
                                                    ▼
                                  Gemini 4 Hydrogen (Antigravity Quota)
                                                    │
    ◀────────────── Replace Composer Text In Place ──────────────┘
```

- Each click triggers one `GetModelResponse` request counted against your Antigravity quota.
- Uses only Node.js 22+ built-in APIs—no `npm install` required.

## Prerequisites

1. **Antigravity** installed and launched at least once, plus **Node.js ≥ 22**.
2. Antigravity running with a local Chrome DevTools debugging port (`DevToolsActivePort`):
   - If you already use **Agy Powertools**, it automatically launches Antigravity with the debugging port enabled.
   - Otherwise, launch Antigravity from Terminal on macOS with:
     ```bash
     open -a Antigravity --args --remote-debugging-port=0
     ```

## Installation & Uninstallation

```bash
# Clone the repository
git clone https://github.com/Xaytick/good-prompt.git
cd good-prompt

# Install to ~/.gemini/config/plugins/goodprompt
npm run install:local

# Uninstall (preserves your settings/data directory)
npm run uninstall:local
```

Antigravity automatically discovers and starts the `GoodPrompt` sidecar after installation. If it does not appear immediately, enable `goodprompt` in **Customizations** or restart Antigravity.

## Usage & Undo

- **Trigger**: Click the sparkle button in the composer toolbar, or press the shortcut while the editor is focused (`⌘⇧O` on macOS, `Ctrl+Shift+O` on Windows/Linux).
- **Cancel**: Click the button again while it is spinning to abort the in-flight request.
- **Undo**: Click **Restore** in the confirmation toast (visible for 8 seconds), or press native **`⌘Z` / `Ctrl+Z`**.

## Configuration

Optional settings file: `~/.gemini/antigravity/plugin_data/goodprompt/settings.json` (defaults apply if omitted; edits take effect automatically):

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

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Enable or disable prompt optimization |
| `model` | `""` | Override target model: values starting with `MODEL_` are used as raw enum names; otherwise matched as a case-insensitive substring of model labels |
| `variantPreference` | `["Medium","Low","High","XHigh"]` | Preferred Hydrogen variant order when auto-selecting |
| `shortcut` | `"Mod+Shift+O"` | Keyboard shortcut (set to `""` to disable) |
| `timeoutMs` | `90000` | Per-request timeout in milliseconds |
| `extraInstructions` | `""` | Extra personal instructions appended to the rewriting system prompt |
| `maxInputChars` | `20000` | Maximum allowed draft length in characters |

## Development & Troubleshooting

```bash
# Run unit tests
npm test

# Syntax check
npm run check

# Probe local Language Server and Hydrogen availability
npm run probe

# Read-only check of injected composer UI state
node scripts/check-ui.mjs
```

- Runtime status: `~/.gemini/antigravity/plugin_data/goodprompt/status.json`
- Runtime log: `~/.gemini/antigravity/plugin_data/goodprompt/host.log`

## Limitations

- Relies on Antigravity's internal local Language Server RPC (`GetModelResponse`) and CDP DOM injection, which may require updates after major Antigravity releases.
- If the composer contains `@` file/context mentions, a confirmation toast is shown first because mentions become plain text after rewriting.

## License

[MIT](LICENSE)
