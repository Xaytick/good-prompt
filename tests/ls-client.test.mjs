import assert from 'node:assert/strict';
import test from 'node:test';
import { callLs, resolveLsConfig } from '../lib/ls-client.mjs';

test('resolveLsConfig validates loopback addresses and tokens', () => {
  assert.deepEqual(
    resolveLsConfig({ ANTIGRAVITY_LS_ADDRESS: 'localhost:63267', ANTIGRAVITY_CSRF_TOKEN: 'tok123' }),
    { baseUrl: 'http://localhost:63267', csrfToken: 'tok123' }
  );
  assert.deepEqual(
    resolveLsConfig({ ANTIGRAVITY_LS_ADDRESS: 'http://127.0.0.1:1234/', ANTIGRAVITY_CSRF_TOKEN: 'tok123' }),
    { baseUrl: 'http://127.0.0.1:1234', csrfToken: 'tok123' }
  );
  assert.equal(resolveLsConfig({ ANTIGRAVITY_LS_ADDRESS: 'example.com:80', ANTIGRAVITY_CSRF_TOKEN: 'tok' }), null);
  assert.equal(resolveLsConfig({ ANTIGRAVITY_LS_ADDRESS: 'https://localhost:63267', ANTIGRAVITY_CSRF_TOKEN: 'tok' }), null);
  assert.equal(resolveLsConfig({ ANTIGRAVITY_LS_ADDRESS: 'localhost:63267', ANTIGRAVITY_CSRF_TOKEN: '' }), null);
});

test('callLs sends expected URL, CSRF headers and JSON body', async () => {
  let captured = null;
  const fetcher = async (url, init) => {
    captured = { url, init };
    return {
      ok: true,
      status: 200,
      async json() {
        return { response: 'hello' };
      }
    };
  };

  const res = await callLs(
    'GetModelResponse',
    { prompt: 'hi', model: 'MODEL_PLACEHOLDER_M526', systemPrompt: 'sys' },
    {
      env: { ANTIGRAVITY_LS_ADDRESS: 'localhost:63267', ANTIGRAVITY_CSRF_TOKEN: 'secret-token' },
      fetcher
    }
  );

  assert.deepEqual(res, { response: 'hello' });
  assert.equal(captured.url, 'http://localhost:63267/exa.language_server_pb.LanguageServerService/GetModelResponse');
  assert.equal(captured.init.headers['x-codeium-csrf-token'], 'secret-token');
  assert.equal(captured.init.headers['x-antigravity-csrf-token'], 'secret-token');
  assert.equal(captured.init.headers['Connect-Protocol-Version'], '1');
  assert.deepEqual(JSON.parse(captured.init.body), {
    prompt: 'hi',
    model: 'MODEL_PLACEHOLDER_M526',
    systemPrompt: 'sys'
  });
});

test('callLs surfaces JSON error message on HTTP 500', async () => {
  const fetcher = async () => ({
    ok: false,
    status: 500,
    async text() {
      return JSON.stringify({ code: 'internal', message: 'model backend overloaded' });
    }
  });

  await assert.rejects(
    callLs('GetModelResponse', {}, {
      env: { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:63267', ANTIGRAVITY_CSRF_TOKEN: 'tok' },
      fetcher
    }),
    err => {
      assert.equal(err.status, 500);
      assert.equal(err.code, 'internal');
      assert.match(err.message, /model backend overloaded/);
      return true;
    }
  );
});
