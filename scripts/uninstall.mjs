import { existsSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { dataDir } from '../lib/paths.mjs';

const dest = join(homedir(), '.gemini', 'config', 'plugins', 'goodprompt');

if (!existsSync(dest)) {
  console.log(`GoodPrompt is not installed at ${dest}`);
  console.log(`Data directory preserved at: ${dataDir()}`);
  process.exit(0);
}

let existingName = '';
try {
  const manifest = JSON.parse(readFileSync(join(dest, 'plugin.json'), 'utf8'));
  existingName = String(manifest?.name || '');
} catch {
  existingName = '';
}

if (existingName !== 'goodprompt') {
  console.error(`Aborting: ${dest}/plugin.json name is "${existingName}" (expected "goodprompt").`);
  process.exit(1);
}

rmSync(dest, { recursive: true, force: true });
console.log(`Uninstalled GoodPrompt from ${dest}`);
console.log(`Data directory preserved at: ${dataDir()}`);
