import { appendFileSync, mkdirSync, renameSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir } from './paths.mjs';

const MAX_LOG_BYTES = 512 * 1024;

function formatArg(arg) {
  if (arg instanceof Error) return arg.stack || arg.message;
  if (typeof arg === 'string') return arg;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

export function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.map(formatArg).join(' ')}`;
  console.log(line);
  try {
    const dir = dataDir();
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'host.log');
    try {
      const st = statSync(file);
      if (st.size > MAX_LOG_BYTES) {
        truncateSync(file, 0);
      }
    } catch {
      // File may not exist yet.
    }
    appendFileSync(file, line + '\n', 'utf8');
  } catch {
    // Ignore file logging errors.
  }
}

export function writeStatus(obj, dir = dataDir()) {
  try {
    mkdirSync(dir, { recursive: true });
    const payload = JSON.stringify({ ...obj, updatedAt: new Date().toISOString() }, null, 2) + '\n';
    const target = join(dir, 'status.json');
    const tmp = join(dir, `status.${process.pid}.${Date.now()}.tmp`);
    writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, target);
  } catch {
    // Ignore status write errors.
  }
}
