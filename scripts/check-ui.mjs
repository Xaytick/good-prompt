import { existsSync, readFileSync } from 'node:fs';
import { connectCdp, isHubTarget } from '../lib/cdp.mjs';
import { devToolsPortFile } from '../lib/paths.mjs';

const PROBE_EXPR = `({
  v: globalThis.__goodprompt?.version ?? null,
  hash: globalThis.__goodprompt?.hash ?? null,
  cards: document.querySelectorAll('.surface-composer-card').length,
  editors: document.querySelectorAll('.surface-composer-card [data-lexical-editor="true"]').length,
  buttons: document.querySelectorAll('[data-goodprompt-btn]').length,
  host: typeof globalThis.__goodpromptHost
})`;

async function main() {
  const portFile = devToolsPortFile(process.env);
  if (!existsSync(portFile)) {
    console.error(`DevToolsActivePort not found at: ${portFile}`);
    process.exit(1);
  }
  const port = Number(readFileSync(portFile, 'utf8').split(/\r?\n/)[0]?.trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`Invalid CDP port in ${portFile}`);
    process.exit(1);
  }

  const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) {
    console.error(`CDP /json/list HTTP ${res.status}`);
    process.exit(1);
  }
  const targets = await res.json();
  const hubs = targets.filter(isHubTarget);
  console.log(`CDP port: ${port}, hub targets: ${hubs.length}`);

  if (!hubs.length) {
    process.exit(1);
  }

  for (const target of hubs) {
    const cdp = await connectCdp(target.webSocketDebuggerUrl);
    try {
      const evalRes = await cdp.send('Runtime.evaluate', {
        expression: PROBE_EXPR,
        returnByValue: true
      });
      console.log(`Target "${target.title}" (${target.id}):`, JSON.stringify(evalRes?.result?.value));
    } finally {
      cdp.close();
    }
  }
}

main().catch(err => {
  console.error('check-ui failed:', err?.message || err);
  process.exit(1);
});
