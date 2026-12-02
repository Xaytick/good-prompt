function goodpromptMain(CONFIG, HASH) {
  const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
  if (typeof location === 'undefined' || !LOOPBACK.has(location.hostname)) return;

  if (globalThis.__goodprompt && typeof globalThis.__goodprompt.dispose === 'function') {
    try { globalThis.__goodprompt.dispose(); } catch {}
  }

  const isMac = /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '');
  const isZh = /^zh/i.test(navigator.language || '');
  const t = (zh, en) => (isZh ? zh : en);
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const CSS_TEXT = `
@keyframes goodprompt-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
.goodprompt-btn {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  cursor: pointer;
  color: inherit;
  opacity: .72;
  flex: none;
  transition: opacity .15s, background-color .15s;
}
.goodprompt-btn:hover {
  opacity: 1;
  background: color-mix(in srgb, currentColor 10%, transparent);
}
.goodprompt-btn:focus-visible {
  outline: 2px solid color-mix(in srgb, currentColor 45%, transparent);
  outline-offset: 1px;
  opacity: 1;
}
.goodprompt-btn[data-state="loading"] {
  opacity: 1;
}
.goodprompt-btn[data-state="loading"] svg {
  animation: goodprompt-spin 1s linear infinite;
}
.goodprompt-btn[data-floating] {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 5;
}
.goodprompt-toast {
  position: fixed;
  z-index: 2147483000;
  max-width: 420px;
  padding: 8px 10px;
  border-radius: 10px;
  font: 12px/1.45 system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
  box-shadow: 0 6px 24px rgba(0, 0, 0, .18);
  border: 1px solid color-mix(in srgb, currentColor 15%, transparent);
}
.goodprompt-toast-msg {
  flex: 1 1 auto;
  min-width: 0;
  word-break: break-word;
}
.goodprompt-toast-actions {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  flex: none;
}
.goodprompt-toast button {
  all: unset;
  cursor: pointer;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 6px;
  background: color-mix(in srgb, currentColor 10%, transparent);
}
.goodprompt-toast button:hover {
  background: color-mix(in srgb, currentColor 18%, transparent);
}
`;

  let disposed = false;
  let styleSheet = null;
  let styleEl = null;
  let observer = null;
  let scanDebounceTimer = null;
  let scanInterval = null;
  let domReadyListener = null;

  const pendingRpc = new Map();
  const cardState = new WeakMap();
  const activeToasts = new Set();

  function installStyles() {
    try {
      if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in document) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(CSS_TEXT);
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        styleSheet = sheet;
        return;
      }
    } catch {}
    const el = document.createElement('style');
    el.setAttribute('data-agy-ext-root', 'goodprompt');
    el.textContent = CSS_TEXT;
    (document.head || document.documentElement).appendChild(el);
    styleEl = el;
  }

  function removeStyles() {
    if (styleSheet) {
      try {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== styleSheet);
      } catch {}
      styleSheet = null;
    }
    if (styleEl) {
      try { styleEl.remove(); } catch {}
      styleEl = null;
    }
  }

  function formatShortcut(shortcut) {
    const raw = String(shortcut || '').trim();
    if (!raw) return '';
    const parts = raw.split('+').map(p => p.trim()).filter(Boolean);
    if (!parts.length) return '';
    if (isMac) {
      return parts.map(p => {
        const low = p.toLowerCase();
        if (low === 'mod' || low === 'meta' || low === 'cmd' || low === 'command') return '⌘';
        if (low === 'shift') return '⇧';
        if (low === 'alt' || low === 'option') return '⌥';
        if (low === 'ctrl' || low === 'control') return '⌃';
        return p.toUpperCase();
      }).join('');
    }
    return parts.map(p => {
      const low = p.toLowerCase();
      if (low === 'mod' || low === 'ctrl' || low === 'control') return 'Ctrl';
      if (low === 'shift') return 'Shift';
      if (low === 'alt' || low === 'option') return 'Alt';
      if (low === 'meta') return 'Meta';
      return p.toUpperCase();
    }).join('+');
  }

  function parseShortcut(shortcut) {
    const raw = String(shortcut || '').trim();
    if (!raw) return null;
    const spec = { mod: false, ctrl: false, alt: false, shift: false, meta: false, key: '' };
    for (const token of raw.split('+').map(s => s.trim()).filter(Boolean)) {
      const low = token.toLowerCase();
      if (low === 'mod') spec.mod = true;
      else if (low === 'ctrl' || low === 'control') spec.ctrl = true;
      else if (low === 'alt' || low === 'option') spec.alt = true;
      else if (low === 'shift') spec.shift = true;
      else if (low === 'meta' || low === 'cmd' || low === 'command') spec.meta = true;
      else spec.key = token;
    }
    if (!spec.key) return null;
    return spec;
  }

  const parsedShortcut = parseShortcut(CONFIG?.shortcut);
  const formattedShortcut = formatShortcut(CONFIG?.shortcut);
  const idleTitle = formattedShortcut
    ? t(`优化提示词（Hydrogen）· ${formattedShortcut}`, `Optimize prompt (Hydrogen) · ${formattedShortcut}`)
    : t('优化提示词（Hydrogen）', 'Optimize prompt (Hydrogen)');
  const loadingTitle = t('正在用 Hydrogen 优化…再次点击取消', 'Optimizing with Hydrogen... click again to cancel');

  function matchShortcut(event) {
    if (!parsedShortcut || !event) return false;
    const expectMeta = parsedShortcut.meta || (parsedShortcut.mod && isMac);
    const expectCtrl = parsedShortcut.ctrl || (parsedShortcut.mod && !isMac);
    if (Boolean(event.metaKey) !== expectMeta) return false;
    if (Boolean(event.ctrlKey) !== expectCtrl) return false;
    if (Boolean(event.altKey) !== parsedShortcut.alt) return false;
    if (Boolean(event.shiftKey) !== parsedShortcut.shift) return false;

    const k = parsedShortcut.key;
    if (/^[a-z]$/i.test(k)) {
      return event.code === `Key${k.toUpperCase()}`;
    }
    return String(event.key || '').toLowerCase() === k.toLowerCase();
  }

  function createSparkleIcon() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const p1 = document.createElementNS(SVG_NS, 'path');
    p1.setAttribute('d', 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z');
    svg.appendChild(p1);

    const p2 = document.createElementNS(SVG_NS, 'path');
    p2.setAttribute('d', 'M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z');
    svg.appendChild(p2);
    return svg;
  }

  function createSpinnerIcon() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const c = document.createElementNS(SVG_NS, 'path');
    c.setAttribute('d', 'M21 12a9 9 0 1 1-6.219-8.56');
    svg.appendChild(c);
    return svg;
  }

  function setButtonIcon(btn, loading) {
    while (btn.firstChild) btn.removeChild(btn.firstChild);
    btn.appendChild(loading ? createSpinnerIcon() : createSparkleIcon());
  }

  function request(method, params = {}, timeoutMs = (Number(CONFIG?.timeoutMs) || 90000) + 5000) {
    if (typeof globalThis.__goodpromptHost !== 'function') {
      return Promise.reject(new Error(t(
        'GoodPrompt 后台未连接（请重启 Antigravity）',
        'GoodPrompt background service is not connected (please restart Antigravity)'
      )));
    }
    const id = `gp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingRpc.delete(id);
        reject(new Error(t('请求超时', 'Request timed out')));
      }, timeoutMs);
      pendingRpc.set(id, { resolve, reject, timer });
      try {
        globalThis.__goodpromptHost(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        pendingRpc.delete(id);
        reject(err);
      }
    });
  }

  globalThis.__goodpromptReceive = (id, reply) => {
    const entry = pendingRpc.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pendingRpc.delete(id);
    entry.resolve(reply);
  };

  function getCardState(card) {
    let st = cardState.get(card);
    if (!st) {
      st = {
        loading: false,
        reqId: null,
        lastOriginal: '',
        mentionConfirmed: false,
        toastEl: null,
        toastTimer: null,
        btn: null
      };
      cardState.set(card, st);
    }
    return st;
  }

  function isTransparentColor(color) {
    if (!color) return true;
    const s = String(color).trim().toLowerCase();
    if (s === 'transparent') return true;
    const m = /^rgba?\(([^)]+)\)$/.exec(s);
    if (!m) return false;
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length >= 4 && Number(parts[3]) === 0) return true;
    return false;
  }

  function resolveSurfaceColors(card) {
    let bg = '';
    let fg = '';
    for (let el = card; el && el.nodeType === 1; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (!fg && cs.color && !isTransparentColor(cs.color)) {
        fg = cs.color;
      }
      if (!bg && cs.backgroundColor && !isTransparentColor(cs.backgroundColor)) {
        bg = cs.backgroundColor;
      }
      if (bg && fg) break;
    }
    return {
      bg: bg || '#222222',
      fg: fg || '#ffffff'
    };
  }

  function clearToast(card) {
    const st = getCardState(card);
    if (st.toastTimer) {
      clearTimeout(st.toastTimer);
      st.toastTimer = null;
    }
    if (st.toastEl) {
      activeToasts.delete(st.toastEl);
      try { st.toastEl.remove(); } catch {}
      st.toastEl = null;
    }
  }

  function showToast(card, message, actions = [], ms = 6000) {
    if (disposed) return;
    clearToast(card);
    const st = getCardState(card);

    const toast = document.createElement('div');
    toast.className = 'goodprompt-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('data-agy-ext-root', 'goodprompt');

    const { bg, fg } = resolveSurfaceColors(card);
    toast.style.backgroundColor = bg;
    toast.style.color = fg;

    const msgEl = document.createElement('span');
    msgEl.className = 'goodprompt-toast-msg';
    msgEl.textContent = String(message || '');
    toast.appendChild(msgEl);

    if (Array.isArray(actions) && actions.length) {
      const wrap = document.createElement('span');
      wrap.className = 'goodprompt-toast-actions';
      for (const act of actions) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = String(act.label || '');
        b.addEventListener('click', ev => {
          ev.preventDefault();
          ev.stopPropagation();
          clearToast(card);
          try { act.onClick?.(); } catch {}
        });
        wrap.appendChild(b);
      }
      toast.appendChild(wrap);
    }

    toast.style.visibility = 'hidden';
    document.body.appendChild(toast);

    const rect = card.getBoundingClientRect();
    const toastRect = toast.getBoundingClientRect();
    const rightPx = Math.max(8, window.innerWidth - rect.right);
    const topPx = Math.max(8, rect.top - 8 - toastRect.height);
    toast.style.top = `${Math.round(topPx)}px`;
    toast.style.right = `${Math.round(rightPx)}px`;
    toast.style.visibility = 'visible';

    st.toastEl = toast;
    activeToasts.add(toast);
    if (ms > 0) {
      st.toastTimer = setTimeout(() => clearToast(card), ms);
    }
  }

  function findEditor(card) {
    return card?.querySelector?.('[data-lexical-editor="true"], [contenteditable="true"]') || null;
  }

  function normalizeText(text) {
    return String(text ?? '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function readComposerText(editorEl) {
    if (!editorEl) return '';
    try {
      const le = editorEl.__lexicalEditor;
      if (le && typeof le.getEditorState === 'function') {
        const state = le.getEditorState();
        const txt = state.read(() => {
          const root = state._nodeMap?.get?.('root');
          return root && typeof root.getTextContent === 'function' ? root.getTextContent() : '';
        });
        if (typeof txt === 'string') return normalizeText(txt);
      }
    } catch {}
    return normalizeText(editorEl.innerText || editorEl.textContent || '');
  }

  function sameText(a, b) {
    const norm = s => String(s ?? '').replace(/\s+/g, ' ').trim();
    return norm(a) === norm(b);
  }

  function frame() {
    return new Promise(resolve => {
      requestAnimationFrame(() => setTimeout(resolve, 0));
    });
  }

  function selectAllIn(editorEl) {
    try { editorEl.focus(); } catch {}
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(editorEl);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  async function replaceComposerText(editorEl, text) {
    // Strategy 1: beforeinput with DataTransfer (Lexical insertRawText path, preserves newlines & undo stack)
    try {
      selectAllIn(editorEl);
      await frame();
      if (typeof InputEvent === 'function' && typeof DataTransfer === 'function') {
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        const evt = new InputEvent('beforeinput', {
          inputType: 'insertText',
          data: null,
          dataTransfer: dt,
          bubbles: true,
          cancelable: true
        });
        editorEl.dispatchEvent(evt);
        await frame();
        if (sameText(readComposerText(editorEl), text)) return 'beforeinput';
      }
    } catch {}

    // Strategy 2: document.execCommand('insertText')
    try {
      selectAllIn(editorEl);
      await frame();
      if (typeof document.execCommand === 'function') {
        document.execCommand('insertText', false, text);
        await frame();
        if (sameText(readComposerText(editorEl), text)) return 'execCommand';
      }
    } catch {}

    // Strategy 3: Lexical API
    try {
      const le = editorEl.__lexicalEditor;
      if (le && typeof le.update === 'function') {
        le.update(() => {
          const st = le._pendingEditorState || le.getEditorState();
          const root = st?._nodeMap?.get?.('root');
          if (root && typeof root.select === 'function') {
            const sel = root.select(0, root.getChildrenSize());
            if (sel && typeof sel.insertRawText === 'function') {
              sel.insertRawText(text);
            } else if (sel && typeof sel.insertText === 'function') {
              sel.insertText(text);
            }
          }
        }, { discrete: true });
        await frame();
        if (sameText(readComposerText(editorEl), text)) return 'lexical';
      }
    } catch {}

    // Strategy 4: Clipboard fallback
    try {
      await navigator.clipboard.writeText(text);
    } catch {}
    return 'clipboard';
  }

  function setLoadingState(card, loading) {
    const st = getCardState(card);
    st.loading = loading;
    const btn = st.btn;
    if (!btn) return;
    btn.setAttribute('data-state', loading ? 'loading' : 'idle');
    btn.setAttribute('aria-busy', loading ? 'true' : 'false');
    btn.setAttribute('title', loading ? loadingTitle : idleTitle);
    btn.setAttribute('aria-label', loading ? loadingTitle : idleTitle);
    setButtonIcon(btn, loading);
  }

  async function applyReplacement(card, editor, newText, originalText, meta) {
    const strategy = await replaceComposerText(editor, newText);
    if (strategy === 'clipboard') {
      showToast(
        card,
        t('无法写入输入框，已复制到剪贴板，请 ⌘A 后粘贴', 'Could not write to input box; copied to clipboard (press Ctrl/Cmd+A then Paste)'),
        [],
        8000
      );
      return;
    }
    const st = getCardState(card);
    st.lastOriginal = originalText;
    const sec = ((Number(meta?.ms) || 0) / 1000).toFixed(1);
    const modelName = meta?.model || 'Hydrogen';
    showToast(
      card,
      t(`已优化 · ${modelName} · ${sec}s`, `Optimized · ${modelName} · ${sec}s`),
      [
        {
          label: t('恢复原文', 'Restore'),
          onClick: () => { void replaceComposerText(editor, originalText); }
        }
      ],
      8000
    );
  }

  async function runOptimize(card) {
    if (disposed || !card?.isConnected) return;
    const editor = findEditor(card);
    if (!editor) return;
    const st = getCardState(card);

    if (st.loading) {
      const targetId = st.reqId;
      st.reqId = null;
      setLoadingState(card, false);
      if (targetId) {
        void request('cancel', { targetId }, 5000).catch(() => {});
      }
      showToast(card, t('已取消', 'Cancelled'), [], 3000);
      return;
    }

    const original = readComposerText(editor);
    if (!original) {
      showToast(card, t('请先输入要优化的内容', 'Please enter a prompt to optimize first'), [], 3500);
      return;
    }

    const maxChars = Number(CONFIG?.maxInputChars) || 20000;
    if (original.length > maxChars) {
      showToast(
        card,
        t(`输入内容过长（${original.length}/${maxChars} 字符）`, `Prompt is too long (${original.length}/${maxChars} chars)`),
        [],
        5000
      );
      return;
    }

    if (!st.mentionConfirmed && editor.querySelector('[data-lexical-decorator="true"]')) {
      showToast(
        card,
        t('输入框中的 @ 引用改写后会变成纯文本', '@ mentions in the input will become plain text after rewriting'),
        [
          {
            label: t('继续', 'Continue'),
            onClick: () => {
              st.mentionConfirmed = true;
              void runOptimize(card);
            }
          },
          {
            label: t('取消', 'Cancel'),
            onClick: () => {}
          }
        ],
        10000
      );
      return;
    }
    st.mentionConfirmed = false;

    const reqId = `gp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    st.reqId = reqId;
    setLoadingState(card, true);

    try {
      if (typeof globalThis.__goodpromptHost !== 'function') {
        throw new Error(t(
          'GoodPrompt 后台未连接（请重启 Antigravity）',
          'GoodPrompt background service is not connected (please restart Antigravity)'
        ));
      }
      const timeoutMs = (Number(CONFIG?.timeoutMs) || 90000) + 5000;
      const reply = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingRpc.delete(reqId);
          reject(new Error(t('优化请求超时', 'Optimization timed out')));
        }, timeoutMs);
        pendingRpc.set(reqId, { resolve, reject, timer });
        try {
          globalThis.__goodpromptHost(JSON.stringify({ id: reqId, method: 'optimize', params: { text: original } }));
        } catch (err) {
          clearTimeout(timer);
          pendingRpc.delete(reqId);
          reject(err);
        }
      });

      if (disposed || st.reqId !== reqId) return;

      if (!reply || reply.ok === false) {
        throw new Error(reply?.error || t('未知错误', 'Unknown error'));
      }

      const rewritten = String(reply.text || '').trim();
      if (!rewritten) {
        throw new Error(t('模型返回了空内容', 'Model returned an empty response'));
      }

      const currentNow = readComposerText(editor);
      if (!sameText(currentNow, original)) {
        showToast(
          card,
          t('输入框内容已变化，未自动替换', 'Input changed while optimizing; skipped auto-replace'),
          [
            {
              label: t('仍然替换', 'Replace anyway'),
              onClick: () => { void applyReplacement(card, editor, rewritten, currentNow, reply); }
            }
          ],
          10000
        );
      } else {
        await applyReplacement(card, editor, rewritten, original, reply);
      }
    } catch (err) {
      if (disposed || st.reqId !== reqId) return;
      showToast(
        card,
        t(`优化失败：${err?.message || err}`, `Optimization failed: ${err?.message || err}`),
        [],
        7000
      );
    } finally {
      if (st.reqId === reqId) {
        st.reqId = null;
        setLoadingState(card, false);
      }
    }
  }

  function mountButton(card) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'goodprompt-btn';
    btn.setAttribute('data-goodprompt-btn', 'true');
    btn.setAttribute('data-agy-ext-root', 'goodprompt');
    btn.setAttribute('data-state', 'idle');
    btn.setAttribute('aria-label', idleTitle);
    btn.setAttribute('title', idleTitle);
    setButtonIcon(btn, false);

    btn.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      void runOptimize(card);
    });

    const st = getCardState(card);
    st.btn = btn;

    const footerLeft = card.querySelector('.agy-composer-footer > div:first-child');
    if (footerLeft) {
      footerLeft.appendChild(btn);
      return;
    }

    const modelTrigger = card.querySelector('[data-testid="model-selector-trigger"]');
    if (modelTrigger) {
      let anchor = modelTrigger;
      while (anchor.parentElement && anchor.parentElement !== card) {
        const disp = getComputedStyle(anchor.parentElement).display || '';
        if (disp.includes('flex')) {
          anchor.parentElement.insertBefore(btn, anchor);
          return;
        }
        anchor = anchor.parentElement;
      }
    }

    btn.setAttribute('data-floating', 'true');
    if (getComputedStyle(card).position === 'static') {
      card.style.position = 'relative';
    }
    card.appendChild(btn);
  }

  function scanCards() {
    if (disposed) return;
    const cards = document.querySelectorAll('.surface-composer-card');
    for (const card of cards) {
      if (card.closest('[data-agy-powertools-root]')) continue;
      if (!findEditor(card)) continue;
      if (card.querySelector('[data-goodprompt-btn]')) continue;
      mountButton(card);
    }
  }

  function scheduleScan() {
    if (disposed) return;
    if (scanDebounceTimer !== null) clearTimeout(scanDebounceTimer);
    scanDebounceTimer = setTimeout(() => {
      scanDebounceTimer = null;
      scanCards();
    }, 150);
  }

  function onKeyDown(event) {
    if (disposed || !parsedShortcut) return;
    if (!matchShortcut(event)) return;
    const active = document.activeElement;
    if (!active) return;
    const card = active.closest?.('.surface-composer-card');
    if (!card || card.closest('[data-agy-powertools-root]')) return;
    const editor = findEditor(card);
    if (!editor || (active !== editor && !editor.contains(active))) return;

    event.preventDefault();
    event.stopPropagation();
    void runOptimize(card);
  }

  function start() {
    if (disposed) return;
    installStyles();
    scanCards();
    if (document.body) {
      observer = new MutationObserver(() => scheduleScan());
      observer.observe(document.body, { childList: true, subtree: true });
    }
    scanInterval = setInterval(() => scanCards(), 2000);
    document.addEventListener('keydown', onKeyDown, true);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (domReadyListener) {
      document.removeEventListener('DOMContentLoaded', domReadyListener);
      domReadyListener = null;
    }
    if (observer) {
      try { observer.disconnect(); } catch {}
      observer = null;
    }
    if (scanDebounceTimer !== null) {
      clearTimeout(scanDebounceTimer);
      scanDebounceTimer = null;
    }
    if (scanInterval !== null) {
      clearInterval(scanInterval);
      scanInterval = null;
    }
    document.removeEventListener('keydown', onKeyDown, true);
    for (const btn of document.querySelectorAll('[data-goodprompt-btn]')) {
      try { btn.remove(); } catch {}
    }
    for (const toast of activeToasts) {
      try { toast.remove(); } catch {}
    }
    activeToasts.clear();
    for (const entry of pendingRpc.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('disposed'));
    }
    pendingRpc.clear();
    removeStyles();
    try { delete globalThis.__goodpromptReceive; } catch {}
    try {
      if (globalThis.__goodprompt?.hash === HASH) {
        delete globalThis.__goodprompt;
      }
    } catch {}
  }

  globalThis.__goodprompt = {
    version: CONFIG?.version || '0.1.0',
    hash: HASH,
    dispose
  };

  if (document.readyState === 'loading') {
    domReadyListener = () => {
      domReadyListener = null;
      start();
    };
    document.addEventListener('DOMContentLoaded', domReadyListener, { once: true });
  } else {
    start();
  }
}
