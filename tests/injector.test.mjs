import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isHubTarget } from '../lib/cdp.mjs';
import { buildInjectedSource } from '../lib/injector.mjs';

test('isHubTarget matches Antigravity loopback HTTPS pages and rejects others', () => {
  assert.equal(isHubTarget({
    type: 'page',
    url: 'https://127.0.0.1:54321/c/abc123',
    title: 'My Chat - Antigravity'
  }), true);
  assert.equal(isHubTarget({
    type: 'page',
    url: 'https://localhost:54321/customizations',
    title: 'Settings'
  }), true);

  assert.equal(isHubTarget({
    type: 'page',
    url: 'http://127.0.0.1:54321/c/abc123',
    title: 'Antigravity'
  }), false);
  assert.equal(isHubTarget({
    type: 'page',
    url: 'https://example.com/c/abc123',
    title: 'Antigravity'
  }), false);
  assert.equal(isHubTarget({
    type: 'iframe',
    url: 'https://127.0.0.1:54321/c/abc123',
    title: 'Antigravity'
  }), false);
});

test('buildInjectedSource produces syntactically valid JS containing version', () => {
  const uiCode = readFileSync(new URL('../ui/inject.js', import.meta.url), 'utf8');
  const source = buildInjectedSource({
    uiCode,
    config: { version: '0.1.0', shortcut: 'Mod+Shift+O', maxInputChars: 20000, timeoutMs: 90000 },
    hash: 'deadbeef'
  });

  assert.doesNotThrow(() => new Function(source));
  assert.match(source, /"version":"0\.1\.0"/);
});
