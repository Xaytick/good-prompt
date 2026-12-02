import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pluginRoot } from '../lib/paths.mjs';

const src = pluginRoot();
const dest = join(homedir(), '.gemini', 'config', 'plugins', 'goodprompt');

const pkg = JSON.parse(readFileSync(join(src, 'package.json'), 'utf8'));
const version = pkg.version || '0.1.0';

if (existsSync(dest)) {
  const manifestPath = join(dest, 'plugin.json');
  let existingName = '';
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    existingName = String(manifest?.name || '');
  } catch {
    existingName = '';
  }
  if (existingName !== 'goodprompt') {
    console.error(`Aborting: ${dest} already exists and plugin.json name is "${existingName}" (expected "goodprompt").`);
    process.exit(1);
  }
  for (const dir of ['lib', 'ui', 'sidecars', 'assets', 'scripts']) {
    const target = join(dest, dir);
    if (existsSync(target)) {
      rmSync(target, { recursive: true, force: true });
    }
  }
} else {
  mkdirSync(dest, { recursive: true });
}

const ITEMS = ['plugin.json', 'README.md', 'package.json', 'assets', 'lib', 'sidecars', 'ui', 'scripts'];
for (const item of ITEMS) {
  const from = join(src, item);
  const to = join(dest, item);
  if (existsSync(from)) {
    cpSync(from, to, { recursive: true, force: true });
  }
}

writeFileSync(join(dest, '.install-stamp'), `${version} ${Date.now()}\n`, 'utf8');
console.log(`Installed GoodPrompt v${version} to ${dest}`);
