import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildUserPrompt,
  cleanModelOutput,
  optimize,
  splitSlashCommand
} from '../lib/optimizer.mjs';

test('splitSlashCommand handles slash prefixes and regular text', () => {
  assert.deepEqual(splitSlashCommand('/goal 修复bug'), { prefix: '/goal ', body: '修复bug' });
  assert.deepEqual(splitSlashCommand('修复 /tmp 路径'), { prefix: '', body: '修复 /tmp 路径' });
  assert.deepEqual(splitSlashCommand('/goal'), { prefix: '/goal ', body: '' });
  assert.deepEqual(splitSlashCommand('   /plan   重构模块'), { prefix: '/plan ', body: '重构模块' });
});

test('cleanModelOutput unwraps outer wrappers while preserving mid-text fences', () => {
  assert.equal(cleanModelOutput('```markdown\n排查登录接口 500 错误\n```'), '排查登录接口 500 错误');
  assert.equal(cleanModelOutput('优化后的提示词：排查登录接口 500 错误'), '排查登录接口 500 错误');
  assert.equal(cleanModelOutput('Rewritten prompt: Fix login 500 error'), 'Fix login 500 error');
  assert.equal(cleanModelOutput('“排查登录接口 500 错误”'), '排查登录接口 500 错误');
  assert.equal(cleanModelOutput('「排查登录接口 500 错误」'), '排查登录接口 500 错误');
  assert.equal(cleanModelOutput('"Fix login 500 error"'), 'Fix login 500 error');
  assert.equal(cleanModelOutput('<draft>\n排查登录接口 500 错误\n</draft>'), '排查登录接口 500 错误');
  assert.equal(cleanModelOutput('<prompt>Fix login 500</prompt>'), 'Fix login 500');

  const withMidFence = '请检查以下代码：\n```js\nconsole.log(1);\n```\n并修复报错。';
  assert.equal(cleanModelOutput(withMidFence), withMidFence);

  const plain = '直接返回普通文本';
  assert.equal(cleanModelOutput(plain), plain);
});

test('buildUserPrompt wraps draft in <draft> tags', () => {
  const p = buildUserPrompt('帮我修复单测');
  assert.match(p, /<draft>\n帮我修复单测\n<\/draft>/);
});

test('optimize falls back to second candidate and preserves slash command prefix', async () => {
  const calls = [];
  let marked = null;
  const resolver = {
    async candidates() {
      return [
        { model: 'MODEL_PLACEHOLDER_M526', label: 'Gemini 4 Hydrogen (Medium)' },
        { model: 'MODEL_PLACEHOLDER_M525', label: 'Gemini 4 Hydrogen (High)' }
      ];
    },
    markWorking(c) {
      marked = c;
    }
  };
  const callLs = async (method, body) => {
    calls.push({ method, body });
    if (body.model === 'MODEL_PLACEHOLDER_M526') {
      throw new Error('temporary unavailable');
    }
    return { response: '优化后的提示词：定位并修复登录 500 错误，并补充单测验证。' };
  };

  const res = await optimize({
    text: '/goal 修复登录 500',
    settings: { maxInputChars: 20000, timeoutMs: 10000 },
    resolver,
    callLs
  });

  assert.equal(calls.length, 2);
  assert.equal(res.text, '/goal 定位并修复登录 500 错误，并补充单测验证。');
  assert.equal(res.model, 'Gemini 4 Hydrogen (High)');
  assert.equal(res.modelEnum, 'MODEL_PLACEHOLDER_M525');
  assert.equal(marked.model, 'MODEL_PLACEHOLDER_M525');
});

test('optimize stops immediately when aborted', async () => {
  let attempts = 0;
  const controller = new AbortController();
  const resolver = {
    async candidates() {
      return [
        { model: 'MODEL_PLACEHOLDER_M526', label: 'Gemini 4 Hydrogen (Medium)' },
        { model: 'MODEL_PLACEHOLDER_M525', label: 'Gemini 4 Hydrogen (High)' }
      ];
    }
  };
  const callLs = async () => {
    attempts += 1;
    controller.abort(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    throw controller.signal.reason;
  };

  await assert.rejects(
    optimize({
      text: '优化这段代码',
      settings: { maxInputChars: 20000, timeoutMs: 10000 },
      resolver,
      callLs,
      signal: controller.signal
    }),
    err => err?.name === 'AbortError'
  );
  assert.equal(attempts, 1);
});
