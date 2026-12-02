import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { connectCdp, isHubTarget } from './cdp.mjs';
import { devToolsPortFile } from './paths.mjs';

const BINDING_NAME = '__goodpromptHost';
const ALLOWED_METHODS = new Set(['optimize', 'cancel', 'ping']);

export function computeBundleHash(uiCode, config) {
  return createHash('sha1')
    .update(String(uiCode || ''))
    .update('\n')
    .update(JSON.stringify(config || {}))
    .update('\n')
    .update(String(config?.version || ''))
    .digest('hex');
}

export function buildInjectedSource({ uiCode, config, hash }) {
  const effectiveHash = hash || computeBundleHash(uiCode, config);
  return `${uiCode}\n;try{goodpromptMain(${JSON.stringify(config)},${JSON.stringify(effectiveHash)})}catch(e){console.error('[goodprompt]',e)}`;
}

export function startInjector({
  uiCode,
  version,
  onRequest,
  getConfig,
  getLsConfigured = () => false,
  getLastModel = () => null,
  log = console.log,
  writeStatus = () => {},
  portFile = devToolsPortFile(),
  pollIntervalMs = 3000,
  fetcher = globalThis.fetch,
  connect = connectCdp
} = {}) {
  const clients = new Map();
  let stopped = false;
  let polling = false;
  let timer = null;
  let lastError = null;
  let lastPort = null;

  function buildCurrentBundle() {
    const cfg = getConfig();
    const pageConfig = {
      version: cfg.version || version,
      shortcut: cfg.shortcut,
      maxInputChars: cfg.maxInputChars,
      timeoutMs: cfg.timeoutMs
    };
    const hash = computeBundleHash(uiCode, pageConfig);
    const source = buildInjectedSource({ uiCode, config: pageConfig, hash });
    return { pageConfig, hash, source };
  }

  function snapshotStatus() {
    const targets = [];
    for (const [id, entry] of clients.entries()) {
      targets.push({ id, title: entry.title, injected: entry.injected });
    }
    writeStatus({
      version,
      pid: process.pid,
      ls: { configured: Boolean(getLsConfigured()) },
      cdp: { portFile, port: lastPort, targets },
      model: getLastModel() || null,
      lastError
    });
  }

  function cleanupClient(targetId) {
    const entry = clients.get(targetId);
    if (!entry) return;
    clients.delete(targetId);
    for (const ctrl of entry.inFlight.values()) {
      try { ctrl.abort(new Error('target closed')); } catch {}
    }
    entry.inFlight.clear();
    try { entry.cdp.close(); } catch {}
  }

  async function handleBinding(entry, event) {
    if (event?.method !== 'Runtime.bindingCalled') return;
    if (event?.params?.name !== BINDING_NAME) return;

    let payload;
    try {
      payload = JSON.parse(String(event.params.payload || ''));
    } catch {
      return;
    }

    const id = typeof payload?.id === 'string' && payload.id.length > 0 && payload.id.length <= 64
      ? payload.id
      : '';
    const method = typeof payload?.method === 'string' ? payload.method : '';
    const params = payload?.params && typeof payload.params === 'object' ? payload.params : {};
    if (!id || !ALLOWED_METHODS.has(method)) return;

    const sendReply = async reply => {
      try {
        await entry.cdp.send('Runtime.evaluate', {
          expression: `globalThis.__goodpromptReceive?.(${JSON.stringify(id)},${JSON.stringify(reply)})`,
          contextId: event.params.executionContextId
        });
      } catch {
        // Navigation may invalidate the old execution context.
      }
    };

    if (method === 'cancel') {
      const targetId = typeof params.targetId === 'string' ? params.targetId : '';
      const ctrl = targetId ? entry.inFlight.get(targetId) : null;
      let aborted = false;
      if (ctrl) {
        entry.inFlight.delete(targetId);
        try { ctrl.abort(Object.assign(new Error('已取消'), { name: 'AbortError' })); } catch {}
        aborted = true;
      }
      await sendReply({ ok: true, aborted });
      return;
    }

    const cfg = getConfig();
    if (method === 'optimize') {
      if (typeof params.text !== 'string' || params.text.length > (cfg.maxInputChars || 20000)) {
        await sendReply({ ok: false, error: `输入内容无效或超过上限（${cfg.maxInputChars || 20000} 字符）` });
        return;
      }
    }

    const controller = new AbortController();
    entry.inFlight.set(id, controller);
    let reply;
    try {
      reply = await onRequest(method, params, controller.signal);
    } catch (err) {
      reply = { ok: false, error: err?.message || String(err) };
    } finally {
      entry.inFlight.delete(id);
    }
    await sendReply(reply);
  }

  async function attachTarget(target) {
    const cdp = await connect(target.webSocketDebuggerUrl);
    const bundle = buildCurrentBundle();
    const entry = {
      id: target.id,
      title: String(target.title || ''),
      url: target.url,
      wsUrl: target.webSocketDebuggerUrl,
      cdp,
      scriptId: null,
      hash: bundle.hash,
      injected: false,
      inFlight: new Map()
    };
    clients.set(target.id, entry);

    cdp.socket.addEventListener('close', () => {
      if (clients.get(target.id) === entry) {
        cleanupClient(target.id);
      }
    });

    cdp.onEvent(event => {
      void handleBinding(entry, event);
    });

    try {
      await cdp.send('Runtime.enable');
      await cdp.send('Runtime.addBinding', { name: BINDING_NAME });
      await cdp.send('Page.enable');
      const added = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: bundle.source });
      entry.scriptId = added?.identifier || null;
      await cdp.send('Runtime.evaluate', { expression: 'try{globalThis.__goodprompt?.dispose?.()}catch{}' }).catch(() => {});
      const res = await cdp.send('Runtime.evaluate', { expression: bundle.source });
      if (res?.exceptionDetails) {
        throw new Error(res.exceptionDetails.text || 'UI inject exception');
      }
      entry.injected = true;
      log(`Attached GoodPrompt UI to target "${entry.title}" (${entry.id})`);
    } catch (err) {
      cleanupClient(target.id);
      throw err;
    }
  }

  async function ensureFresh(entry, target) {
    entry.title = String(target.title || '');
    const bundle = buildCurrentBundle();
    if (entry.hash !== bundle.hash) {
      if (entry.scriptId) {
        await entry.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId }).catch(() => {});
      }
      const added = await entry.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: bundle.source });
      entry.scriptId = added?.identifier || null;
      entry.hash = bundle.hash;
    }

    const check = await entry.cdp.send('Runtime.evaluate', {
      expression: '({hash: globalThis.__goodprompt?.hash || null, ready: document.readyState})',
      returnByValue: true
    });
    const val = check?.result?.value;
    if (val && val.ready !== 'loading' && val.hash !== bundle.hash) {
      await entry.cdp.send('Runtime.evaluate', { expression: 'try{globalThis.__goodprompt?.dispose?.()}catch{}' }).catch(() => {});
      const res = await entry.cdp.send('Runtime.evaluate', { expression: bundle.source });
      if (res?.exceptionDetails) {
        throw new Error(res.exceptionDetails.text || 'UI reinject exception');
      }
      entry.injected = true;
      log(`Re-injected GoodPrompt UI into "${entry.title}"`);
    }
  }

  async function pollOnce() {
    if (stopped || polling) return;
    polling = true;
    try {
      if (!existsSync(portFile)) {
        lastPort = null;
        lastError = 'debug-port-unavailable: 需要 Antigravity 带调试端口运行（Agy Powertools 会自动处理，或用 --remote-debugging-port=0 启动）';
        snapshotStatus();
        return;
      }

      const rawPort = readFileSync(portFile, 'utf8').split(/\r?\n/)[0]?.trim();
      const port = Number(rawPort);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        lastPort = null;
        lastError = 'debug-port-unavailable: DevToolsActivePort 端口号无效';
        snapshotStatus();
        return;
      }
      lastPort = port;

      const res = await fetcher(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(3000)
      });
      if (!res?.ok) {
        throw new Error(`CDP /json/list HTTP ${res?.status}`);
      }
      const targets = await res.json();
      if (!Array.isArray(targets)) {
        throw new Error('CDP /json/list returned non-array');
      }

      const hubs = targets.filter(isHubTarget);
      const liveIds = new Set(hubs.map(t => t.id));

      for (const existingId of [...clients.keys()]) {
        if (!liveIds.has(existingId)) {
          cleanupClient(existingId);
        }
      }

      for (const target of hubs) {
        if (stopped) break;
        let entry = clients.get(target.id);
        if (entry && entry.wsUrl !== target.webSocketDebuggerUrl) {
          cleanupClient(target.id);
          entry = null;
        }
        try {
          if (!entry) {
            await attachTarget(target);
          } else {
            await ensureFresh(entry, target);
          }
        } catch (err) {
          log(`Target "${target.title}" error:`, err?.message || err);
          cleanupClient(target.id);
        }
      }

      lastError = null;
    } catch (err) {
      lastError = err?.message || String(err);
    } finally {
      snapshotStatus();
      polling = false;
    }
  }

  async function disposeAll() {
    stopped = true;
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    const jobs = [];
    for (const [id, entry] of [...clients.entries()]) {
      jobs.push(
        entry.cdp
          .send('Runtime.evaluate', { expression: 'try{globalThis.__goodprompt?.dispose?.()}catch{}' }, 1000)
          .catch(() => {})
          .finally(() => cleanupClient(id))
      );
    }
    await Promise.allSettled(jobs);
    snapshotStatus();
  }

  void pollOnce();
  timer = setInterval(() => { void pollOnce(); }, pollIntervalMs);
  timer.unref?.();

  return {
    pollOnce,
    disposeAll
  };
}
