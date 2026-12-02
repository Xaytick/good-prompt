export const FALLBACK_MODELS = Object.freeze([
  { model: 'MODEL_PLACEHOLDER_M526', label: 'Gemini 4 Hydrogen (Medium)' },
  { model: 'MODEL_PLACEHOLDER_M525', label: 'Gemini 4 Hydrogen (High)' },
  { model: 'MODEL_PLACEHOLDER_M530', label: 'Gemini 4 Hydrogen (High)' },
  { model: 'MODEL_PLACEHOLDER_M528', label: 'Gemini 4 Hydrogen (XHigh)' }
]);

const DEFAULT_VARIANTS = ['Medium', 'Low', 'High', 'XHigh'];
const CACHE_TTL_MS = 10 * 60 * 1000;

function extractModelEnum(cfg) {
  const m = cfg?.modelOrAlias?.model ?? cfg?.model_or_alias?.model ?? cfg?.model;
  return typeof m === 'string' && m.trim() ? m.trim() : '';
}

function variantRank(label, variantPreference) {
  const prefs = Array.isArray(variantPreference) && variantPreference.length
    ? variantPreference
    : DEFAULT_VARIANTS;
  const text = String(label || '');
  for (let i = 0; i < prefs.length; i++) {
    const v = String(prefs[i] || '').trim();
    if (!v) continue;
    const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\(${escaped}\\)`, 'i').test(text)) {
      return i;
    }
  }
  return prefs.length;
}

export function pickModelCandidates(configs = [], settings = {}) {
  const list = Array.isArray(configs) ? configs : [];
  const result = [];
  const seen = new Set();

  const pushUnique = (model, label, source) => {
    const key = String(model || '').trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push({ model: key, label: String(label || key).trim(), source });
  };

  const override = String(settings?.model || '').trim();
  if (override) {
    if (override.startsWith('MODEL_')) {
      const matched = list.find(c => extractModelEnum(c) === override);
      pushUnique(override, matched?.label || override, 'override');
    } else {
      const needle = override.toLowerCase();
      for (const cfg of list) {
        if (cfg?.disabled) continue;
        const model = extractModelEnum(cfg);
        const label = String(cfg?.label || '').trim();
        if (!model || !label) continue;
        if (label.toLowerCase().includes(needle)) {
          pushUnique(model, label, 'override');
        }
      }
    }
  }

  const hydrogenConfigs = list
    .filter(cfg => {
      if (cfg?.disabled) return false;
      const model = extractModelEnum(cfg);
      const label = String(cfg?.label || '');
      return Boolean(model) && /hydrogen/i.test(label);
    })
    .map((cfg, idx) => ({
      model: extractModelEnum(cfg),
      label: String(cfg.label || '').trim(),
      rank: variantRank(cfg.label, settings?.variantPreference),
      idx
    }))
    .sort((a, b) => a.rank - b.rank || a.idx - b.idx);

  for (const item of hydrogenConfigs) {
    pushUnique(item.model, item.label, 'config');
  }

  for (const fb of FALLBACK_MODELS) {
    pushUnique(fb.model, fb.label, 'fallback');
  }

  return result;
}

export function createModelResolver({ callLs, cacheTtlMs = CACHE_TTL_MS, now = () => Date.now() } = {}) {
  let cachedConfigs = null;
  let cachedAt = 0;
  let lastWorking = null;

  async function fetchConfigs({ force = false, signal } = {}) {
    if (!force && cachedConfigs !== null && now() - cachedAt < cacheTtlMs) {
      return cachedConfigs;
    }
    const merged = [];
    const appendFrom = res => {
      const arr = res?.clientModelConfigs ?? res?.client_model_configs;
      if (Array.isArray(arr)) merged.push(...arr);
    };

    try {
      const res = await callLs('GetCascadeModelConfigs', {}, { signal, timeoutMs: 10000 });
      appendFrom(res);
    } catch {
      try {
        const res = await callLs('GetCascadeModelConfigs', { filter: false }, { signal, timeoutMs: 10000 });
        appendFrom(res);
      } catch {
        // Ignore; fallback to GetCommandModelConfigs or FALLBACK_MODELS.
      }
    }

    try {
      const res = await callLs('GetCommandModelConfigs', {}, { signal, timeoutMs: 10000 });
      appendFrom(res);
    } catch {
      // Ignore.
    }

    cachedConfigs = merged;
    cachedAt = now();
    return merged;
  }

  async function candidates(settings = {}, { force = false, signal } = {}) {
    const configs = await fetchConfigs({ force, signal });
    const picked = pickModelCandidates(configs, settings);
    if (!lastWorking) return picked;
    // Only prioritize lastWorking if settings.model didn't explicitly override it.
    if (String(settings?.model || '').trim()) return picked;
    const filtered = picked.filter(c => c.model !== lastWorking.model);
    return [{ ...lastWorking, source: lastWorking.source || 'cached' }, ...filtered];
  }

  function markWorking(candidate) {
    if (candidate?.model) {
      lastWorking = { model: candidate.model, label: candidate.label || candidate.model, source: candidate.source || 'cached' };
    }
  }

  function clearCache() {
    cachedConfigs = null;
    cachedAt = 0;
  }

  return {
    candidates,
    fetchConfigs,
    markWorking,
    clearCache,
    getLastWorking: () => lastWorking
  };
}
