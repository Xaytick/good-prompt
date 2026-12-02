import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir } from './paths.mjs';

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  model: '',
  variantPreference: ['Medium', 'Low', 'High', 'XHigh'],
  shortcut: 'Mod+Shift+O',
  timeoutMs: 90000,
  extraInstructions: '',
  maxInputChars: 20000
});

export function settingsPath(dir = dataDir()) {
  return join(dir, 'settings.json');
}

export function loadSettings({ dir = dataDir(), onError } = {}) {
  const file = settingsPath(dir);
  if (!existsSync(file)) {
    return { ...DEFAULT_SETTINGS, variantPreference: [...DEFAULT_SETTINGS.variantPreference] };
  }
  try {
    const raw = readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('settings.json must be a JSON object');
    }
    const merged = {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_SETTINGS.enabled,
      model: typeof parsed.model === 'string' ? parsed.model.trim() : DEFAULT_SETTINGS.model,
      variantPreference: Array.isArray(parsed.variantPreference) && parsed.variantPreference.length
        ? parsed.variantPreference.map(v => String(v || '').trim()).filter(Boolean)
        : [...DEFAULT_SETTINGS.variantPreference],
      shortcut: typeof parsed.shortcut === 'string' ? parsed.shortcut.trim() : DEFAULT_SETTINGS.shortcut,
      timeoutMs: Number.isFinite(Number(parsed.timeoutMs)) && Number(parsed.timeoutMs) >= 5000
        ? Math.floor(Number(parsed.timeoutMs))
        : DEFAULT_SETTINGS.timeoutMs,
      extraInstructions: typeof parsed.extraInstructions === 'string'
        ? parsed.extraInstructions.trim()
        : DEFAULT_SETTINGS.extraInstructions,
      maxInputChars: Number.isFinite(Number(parsed.maxInputChars)) && Number(parsed.maxInputChars) >= 100
        ? Math.floor(Number(parsed.maxInputChars))
        : DEFAULT_SETTINGS.maxInputChars
    };
    return merged;
  } catch (err) {
    onError?.(`Failed to load settings.json: ${err?.message || err}`);
    return { ...DEFAULT_SETTINGS, variantPreference: [...DEFAULT_SETTINGS.variantPreference] };
  }
}

export function settingsHash({ dir = dataDir() } = {}) {
  const file = settingsPath(dir);
  let content = '';
  if (existsSync(file)) {
    try {
      content = readFileSync(file, 'utf8');
    } catch {
      content = '';
    }
  }
  return createHash('sha1').update(content).digest('hex');
}
