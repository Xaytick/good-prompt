import { callLs, resolveLsConfig } from '../lib/ls-client.mjs';
import { createModelResolver, pickModelCandidates } from '../lib/models.mjs';
import { optimize } from '../lib/optimizer.mjs';
import { loadSettings } from '../lib/settings.mjs';

const SAMPLE_DRAFT = '帮我看看为什么登录接口老是报500，顺便优化下代码';

async function main() {
  const lsCfg = resolveLsConfig(process.env);
  console.log(`LS configured: ${Boolean(lsCfg)}${lsCfg ? ` (${lsCfg.baseUrl})` : ''}`);
  if (!lsCfg) {
    console.error('Missing ANTIGRAVITY_LS_ADDRESS or ANTIGRAVITY_CSRF_TOKEN in environment.');
    process.exit(1);
  }

  const boundCallLs = (method, body, opts = {}) => callLs(method, body, { ...opts, env: process.env });
  const mergedConfigs = [];

  for (const [label, fn] of [
    ['GetCascadeModelConfigs({})', () => boundCallLs('GetCascadeModelConfigs', {}, { timeoutMs: 10000 })],
    ['GetCommandModelConfigs({})', () => boundCallLs('GetCommandModelConfigs', {}, { timeoutMs: 10000 })]
  ]) {
    try {
      const res = await fn();
      const items = res?.clientModelConfigs ?? res?.client_model_configs ?? [];
      console.log(`\n== ${label}: ${items.length} configs ==`);
      for (const item of items) {
        const m = item?.modelOrAlias?.model ?? item?.model_or_alias?.model ?? '';
        console.log(`  ${item?.label || '(no label)'} | ${m} | disabled=${Boolean(item?.disabled)}`);
      }
      mergedConfigs.push(...items);
    } catch (err) {
      console.log(`\n== ${label}: FAILED (${err?.message || err}) ==`);
    }
  }

  const settings = loadSettings();
  const candidates = pickModelCandidates(mergedConfigs, settings);
  console.log('\n== Top 4 Hydrogen candidates ==');
  for (const c of candidates.slice(0, 4)) {
    console.log(`  [${c.source}] ${c.label} (${c.model})`);
  }

  const resolver = createModelResolver({ callLs: boundCallLs });
  console.log(`\n== Running optimize() on sample draft ==\nDraft: ${SAMPLE_DRAFT}`);
  const result = await optimize({
    text: SAMPLE_DRAFT,
    settings,
    resolver,
    callLs: boundCallLs
  });
  console.log(`\nSuccess! Model: ${result.model} (${result.modelEnum}) in ${result.ms}ms`);
  console.log('--- Rewritten prompt ---');
  console.log(result.text);
}

main().catch(err => {
  console.error('\nProbe failed:', err?.message || err);
  process.exit(1);
});
