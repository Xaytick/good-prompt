const HUB_TITLE_RE = /(?:(?:^| - |\(\d+\) )Antigravity(?:\s*(?:\([^)]+\)|\[[^\]]+\]))?|(?:\s|^)(?:\((?:SSH|WSL):\s*[^)]+\)|\[(?:SSH|WSL):\s*[^\]]+\]))$/;
const HUB_PATH_RE = /^\/(?:c\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}|powertools|customizations|automations)(?:\/|$)/;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function isHubTarget(target) {
  if (!target || target.type !== 'page' || typeof target.url !== 'string') return false;
  let url;
  try {
    url = new URL(target.url);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || !LOOPBACK_HOSTS.has(url.hostname)) return false;
  return HUB_TITLE_RE.test(String(target.title || '')) || HUB_PATH_RE.test(url.pathname);
}

export function connectCdp(wsUrl, { connectTimeoutMs = 4000 } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    const pending = new Map();
    const listeners = new Set();
    let seq = 0;
    let settled = false;

    const failAll = reason => {
      for (const item of pending.values()) {
        clearTimeout(item.timer);
        item.reject(new Error(reason));
      }
      pending.clear();
    };

    const connectTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { socket.close(); } catch {}
      reject(new Error('CDP connection timed out'));
    }, connectTimeoutMs);

    socket.addEventListener('error', () => {
      if (!settled) {
        settled = true;
        clearTimeout(connectTimer);
        reject(new Error('CDP connection error'));
      }
    });

    socket.addEventListener('close', () => {
      if (!settled) {
        settled = true;
        clearTimeout(connectTimer);
        reject(new Error('CDP socket closed before open'));
      }
      failAll('CDP disconnected');
    });

    socket.addEventListener('message', event => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (typeof msg.id === 'number') {
        const entry = pending.get(msg.id);
        if (!entry) return;
        clearTimeout(entry.timer);
        pending.delete(msg.id);
        if (msg.error) {
          entry.reject(new Error(msg.error.message || 'CDP error'));
        } else {
          entry.resolve(msg.result);
        }
      } else {
        for (const fn of listeners) {
          try { fn(msg); } catch {}
        }
      }
    });

    socket.addEventListener('open', () => {
      if (settled) return;
      settled = true;
      clearTimeout(connectTimer);
      resolve({
        socket,
        onEvent(fn) {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
        send(method, params = {}, timeoutMs) {
          if (socket.readyState !== WebSocket.OPEN) {
            return Promise.reject(new Error('CDP disconnected'));
          }
          const effectiveTimeout = timeoutMs ?? (method === 'Runtime.evaluate' ? 15000 : 5000);
          return new Promise((res, rej) => {
            const id = ++seq;
            const timer = setTimeout(() => {
              pending.delete(id);
              rej(new Error(`CDP ${method} timed out`));
            }, effectiveTimeout);
            pending.set(id, { resolve: res, reject: rej, timer });
            socket.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          failAll('CDP closed');
          try { socket.close(); } catch {}
        }
      });
    });
  });
}
