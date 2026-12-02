import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { startInjector } from '../../lib/injector.mjs';
import { log, writeStatus } from '../../lib/log.mjs';
import { callLs, resolveLsConfig } from '../../lib/ls-client.mjs';
import { createModelResolver } from '../../lib/models.mjs';
import { optimize } from '../../lib/optimizer.mjs';
import { pluginRoot } from '../../lib/paths.mjs';
import { loadSettings } from '../../lib/settings.mjs';

const root = pluginRoot();
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const version = pkg.version || '0.1.0';
const uiCode = readFileSync(join(root, 'ui', 'inject.js'), 'utf8');
const stampFile = join(root, '.install-stamp');

function readInstallStamp() {
  if (!existsSync(stampFile)) return '';
  try {
    const st = statSync(stampFile);
    const body = readFileSync(stampFile, 'utf8').trim();
    return `${st.mtimeMs}:${body}`;
  } catch {
    return '';
  }
}

const initialStamp = readInstallStamp();
const lsConfig = resolveLsConfig(process.env);
log(`GoodPrompt sidecar v${version} starting (pid=${process.pid}, lsConfigured=${Boolean(lsConfig)})`);

const boundCallLs = (method, body, opts = {}) => callLs(method, body, { ...opts, env: process.env });
const resolver = createModelResolver({ callLs: boundCallLs });
let lastModel = null;

const getConfig = () => {
  const s = loadSettings({ onError: msg => log(msg) });
  return { ...s, version };
};

const injector = startInjector({
  uiCode,
  version,
  getConfig,
  getLsConfigured: () => Boolean(resolveLsConfig(process.env)),
  getLastModel: () => lastModel,
  log,
  writeStatus,
  async onRequest(method, params, signal) {
    if (method === 'ping') {
      return { ok: true, version };
    }
    if (method === 'optimize') {
      const settings = loadSettings({ onError: msg => log(msg) });
      if (settings.enabled === false) {
        return { ok: false, error: 'GoodPrompt 已在设置中禁用' };
      }
      const res = await optimize({
        text: params.text,
        settings,
        resolver,
        callLs: boundCallLs,
        signal
      });
      lastModel = res.model;
      log(`Optimized (${res.model}, ${res.ms}ms, ${String(params.text || '').length} -> ${res.text.length} chars)`);
      return { ok: true, ...res };
    }
    return { ok: false, error: `Unsupported method: ${method}` };
  }
});

let exiting = false;
async function shutdown(reason) {
  if (exiting) return;
  exiting = true;
  log(`Shutting down (${reason})...`);
  try {
    await injector.disposeAll();
  } catch {}
  process.exit(0);
}

const reloadTimer = setInterval(() => {
  const currentStamp = readInstallStamp();
  if (currentStamp && currentStamp !== initialStamp) {
    void shutdown('install-stamp changed');
  }
}, 5000);
reloadTimer.unref?.();

process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
process.on('SIGINT', () => { void shutdown('SIGINT'); });
