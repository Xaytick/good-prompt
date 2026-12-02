import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIB_DIR = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(LIB_DIR, '..');

export function pluginRoot() {
  return PLUGIN_ROOT;
}

export function dataDir(env = process.env, home = homedir()) {
  const fromEnv = String(env?.PLUGIN_DATA || '').trim();
  const dir = fromEnv && basename(fromEnv) === 'goodprompt'
    ? fromEnv
    : join(home, '.gemini', 'antigravity', 'plugin_data', 'goodprompt');
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    // Callers in restricted sandboxes may only inspect the path.
  }
  return dir;
}

export function antigravityUserDataDir({
  platform = process.platform,
  env = process.env,
  home = homedir()
} = {}) {
  if (env?.ANTIGRAVITY_USER_DATA_DIR) {
    return env.ANTIGRAVITY_USER_DATA_DIR;
  }
  if (platform === 'darwin') {
    return join(home, 'Library', 'Application Support', 'Antigravity');
  }
  if (platform === 'win32') {
    return join(env?.APPDATA || join(home, 'AppData', 'Roaming'), 'Antigravity');
  }
  return join(env?.XDG_CONFIG_HOME || join(home, '.config'), 'Antigravity');
}

export function devToolsPortFile(env = process.env, options = {}) {
  const explicit = String(env?.ANTIGRAVITY_CDP_PORT_FILE || env?.AGY_BROWSER_ACTIVE_PORT_FILE || '').trim();
  if (explicit) return explicit;
  return join(antigravityUserDataDir({ ...options, env }), 'DevToolsActivePort');
}
