const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const STRICT_LOOPBACK_AUTHORITY_RE = /^(?:127\.0\.0\.1|localhost|\[::1\]):([1-9]\d{0,4})$/i;
const METHOD_RE = /^[A-Z][A-Za-z0-9]*$/;
const CONTROL_CHARS_RE = /[\r\n\x00-\x1f\x7f]/;

export function resolveLsConfig(env = process.env) {
  const rawAddress = String(env?.ANTIGRAVITY_LS_ADDRESS || '').trim();
  const csrfToken = String(env?.ANTIGRAVITY_CSRF_TOKEN || '').trim();
  if (!rawAddress || !csrfToken) return null;
  if (/[\s\x00-\x1f\x7f\\]/.test(rawAddress) || CONTROL_CHARS_RE.test(csrfToken)) return null;

  let authority = rawAddress;
  if (/^http:\/\//i.test(rawAddress)) {
    authority = rawAddress.slice('http://'.length);
    if (authority.endsWith('/')) authority = authority.slice(0, -1);
  } else if (rawAddress.includes('://')) {
    return null;
  }

  const m = STRICT_LOOPBACK_AUTHORITY_RE.exec(authority);
  if (!m) return null;
  const port = Number(m[1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;

  let parsed;
  try {
    parsed = new URL(`http://${authority}`);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.pathname !== '/' || parsed.search || parsed.hash) return null;
  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) return null;

  const host = parsed.hostname.toLowerCase();
  const hostPort = host.includes(':') && !host.startsWith('[') ? `[${host}]:${port}` : `${host}:${port}`;
  return { baseUrl: `http://${hostPort}`, csrfToken };
}

function createTimedSignal(parent, timeoutMs) {
  const controller = new AbortController();
  let timer = null;
  const onParentAbort = () => controller.abort(parent.reason);

  if (parent) {
    if (parent.aborted) {
      controller.abort(parent.reason);
      return { signal: controller.signal, cleanup() {} };
    }
    parent.addEventListener('abort', onParentAbort, { once: true });
  }

  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      const err = new Error(`LS request timed out after ${timeoutMs}ms`);
      err.name = 'TimeoutError';
      err.code = 'timeout';
      controller.abort(err);
    }, timeoutMs);
    timer.unref?.();
  }

  return {
    signal: controller.signal,
    cleanup() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      parent?.removeEventListener('abort', onParentAbort);
    }
  };
}

export async function callLs(method, body = {}, {
  env = process.env,
  fetcher = globalThis.fetch,
  signal,
  timeoutMs = 15000
} = {}) {
  const safeMethod = String(method || '').trim();
  if (!METHOD_RE.test(safeMethod)) {
    const err = new Error(`Invalid LS method: ${safeMethod}`);
    err.code = 'invalid-method';
    throw err;
  }
  const config = resolveLsConfig(env);
  if (!config) {
    const err = new Error('Antigravity Language Server is not configured (missing ANTIGRAVITY_LS_ADDRESS or ANTIGRAVITY_CSRF_TOKEN)');
    err.code = 'ls-unconfigured';
    throw err;
  }
  if (typeof fetcher !== 'function') {
    throw new Error('fetch is unavailable');
  }

  const scoped = createTimedSignal(signal, timeoutMs);
  try {
    const response = await fetcher(
      `${config.baseUrl}/exa.language_server_pb.LanguageServerService/${safeMethod}`,
      {
        method: 'POST',
        redirect: 'error',
        signal: scoped.signal,
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-codeium-csrf-token': config.csrfToken,
          'x-antigravity-csrf-token': config.csrfToken
        },
        body: JSON.stringify(body ?? {})
      }
    );

    const status = Number(response?.status) || 0;
    if (!response?.ok) {
      let rawText = '';
      try {
        rawText = await response.text();
      } catch {
        rawText = '';
      }
      let errCode = '';
      let errMsg = '';
      if (rawText) {
        try {
          const parsed = JSON.parse(rawText);
          errCode = String(parsed?.code || '').trim();
          errMsg = String(parsed?.message || '').trim();
        } catch {
          errMsg = rawText.trim().slice(0, 300);
        }
      }
      const detail = [errCode, errMsg].filter(Boolean).join(' ');
      const err = new Error(`LS ${safeMethod} HTTP ${status}${detail ? `: ${detail}` : ''}`);
      err.status = status;
      if (errCode) err.code = errCode;
      throw err;
    }

    return await response.json();
  } finally {
    scoped.cleanup();
  }
}
