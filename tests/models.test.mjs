import assert from 'node:assert/strict';
import test from 'node:test';
import { FALLBACK_MODELS, pickModelCandidates } from '../lib/models.mjs';

test('pickModelCandidates prioritizes Medium Hydrogen and skips disabled configs', () => {
  const configs = [
    { label: 'Gemini 4 Carbon (High)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M427' }, disabled: false },
    { label: 'Gemini 4 Hydrogen (High)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M525' }, disabled: false },
    { label: 'Gemini 4 Hydrogen (Medium)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M526' }, disabled: false },
    { label: 'Gemini 4 Hydrogen (Low)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M527' }, disabled: true },
    { label: 'Gemini 4 Hydrogen (XHigh)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M528' }, disabled: false }
  ];

  const list = pickModelCandidates(configs, { variantPreference: ['Medium', 'Low', 'High', 'XHigh'] });
  assert.equal(list[0].model, 'MODEL_PLACEHOLDER_M526');
  assert.equal(list[0].source, 'config');
  assert.equal(list[1].model, 'MODEL_PLACEHOLDER_M525');
  assert.equal(list[2].model, 'MODEL_PLACEHOLDER_M528');
  assert.ok(!list.some(item => item.model === 'MODEL_PLACEHOLDER_M527'));
});

test('pickModelCandidates respects MODEL_ enum override first', () => {
  const list = pickModelCandidates([], { model: 'MODEL_PLACEHOLDER_M999' });
  assert.equal(list[0].model, 'MODEL_PLACEHOLDER_M999');
  assert.equal(list[0].source, 'override');
});

test('pickModelCandidates respects label substring override', () => {
  const configs = [
    { label: 'Gemini 4 Hydrogen (High)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M525' }, disabled: false },
    { label: 'Gemini 4 Neon (Medium)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M533' }, disabled: false }
  ];
  const list = pickModelCandidates(configs, { model: 'neon' });
  assert.equal(list[0].model, 'MODEL_PLACEHOLDER_M533');
  assert.equal(list[0].source, 'override');
});

test('pickModelCandidates returns FALLBACK_MODELS when configs is empty', () => {
  const list = pickModelCandidates([], {});
  assert.deepEqual(
    list.map(x => x.model),
    FALLBACK_MODELS.map(x => x.model)
  );
  assert.ok(list.every(x => x.source === 'fallback'));
});
