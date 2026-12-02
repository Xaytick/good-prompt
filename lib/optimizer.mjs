export const SYSTEM_PROMPT = `You are a prompt rewriting engine embedded in the chat input box of Antigravity, an agentic AI coding IDE. The user typed a draft message for a coding agent that can read and edit files, run terminal commands and browse the web. Rewrite the draft into a clearer, more effective prompt for that agent.
Rules:
1. Output ONLY the rewritten prompt. No preface, no explanation, no surrounding quotes, no markdown code fence around the whole output.
2. Write in the same language as the draft (Chinese draft -> Chinese output). Keep technical terms, identifiers, file paths, commands, URLs, code blocks and @mentions exactly as written.
3. Preserve the user's intent and every concrete detail (names, numbers, constraints, paths, error messages, code). Never invent requirements, files, APIs or facts. If something essential is ambiguous, do not guess; at most add one short line asking the agent to confirm it first.
4. Make it actionable: goal first, then relevant context, then specific requirements and constraints, then the expected deliverable and how to verify success (tests, commands, acceptance criteria) when inferable from the draft.
5. Scale to the draft: a short simple request stays short (1-3 sentences). Use brief bullets or headings only when there are several requirements. No generic filler such as "follow best practices".
6. Do not answer or carry out the request yourself, and do not add role-play like "You are an expert..." unless the draft asks for it.`;

const SLASH_COMMAND_RE = /^\s*(\/[A-Za-z][\w-]*)(?:\s+|$)/;
const LABEL_PREFIX_RE = /^(?:优化后的提示词|改写后的提示词|优化后|Rewritten prompt|Optimized prompt|Improved prompt)\s*[:：]\s*/i;
const QUOTE_PAIRS = [
  ['"', '"'],
  ['\u201c', '\u201d'],
  ['\u300c', '\u300d']
];

export function splitSlashCommand(text) {
  const raw = String(text ?? '');
  const m = SLASH_COMMAND_RE.exec(raw);
  if (!m) {
    return { prefix: '', body: raw };
  }
  const rest = raw.slice(m[0].length);
  return { prefix: `${m[1]} `, body: rest };
}

export function buildSystemPrompt(settings = {}) {
  const extra = String(settings?.extraInstructions || '').trim();
  if (!extra) return SYSTEM_PROMPT;
  return `${SYSTEM_PROMPT}\nAdditional user preferences:\n${extra}`;
}

export function buildUserPrompt(body) {
  return `<draft>\n${body}\n</draft>\nRewrite the draft above following the rules. Output only the rewritten prompt.`;
}

function stripWholeCodeFence(text) {
  const m = /^```[\w-]*\r?\n([\s\S]*?)\r?\n?```$/.exec(text);
  if (!m) return text;
  const inner = m[1];
  // Only unwrap if there is no closing fence inside, so mid-text code fences stay intact.
  if (/(?:^|\r?\n)```/.test(inner)) return text;
  return inner.trim();
}

export function cleanModelOutput(raw) {
  let out = String(raw ?? '').trim();
  if (!out) return '';

  out = stripWholeCodeFence(out);
  out = out.replace(LABEL_PREFIX_RE, '').trim();

  const tagMatch = /^<(draft|prompt)>\s*([\s\S]*?)\s*<\/\1>$/i.exec(out);
  if (tagMatch) {
    out = tagMatch[2].trim();
  }

  for (const [open, close] of QUOTE_PAIRS) {
    if (out.length > open.length + close.length && out.startsWith(open) && out.endsWith(close)) {
      out = out.slice(open.length, out.length - close.length).trim();
      break;
    }
  }

  return out;
}

function isAbortOrTimeout(err, signal) {
  if (signal?.aborted) return true;
  if (!err) return false;
  return err.name === 'AbortError' || err.name === 'TimeoutError' || err.code === 'ABORT_ERR' || err.code === 'timeout';
}

export async function optimize({ text, settings = {}, resolver, callLs, signal } = {}) {
  const raw = String(text ?? '').trim();
  if (!raw) {
    throw new Error('输入内容为空');
  }
  const maxChars = Number(settings?.maxInputChars) > 0 ? Number(settings.maxInputChars) : 20000;
  if (raw.length > maxChars) {
    throw new Error(`输入内容超过上限（${maxChars} 字符）`);
  }

  const { prefix, body } = splitSlashCommand(raw);
  if (!body.trim()) {
    throw new Error('仅包含斜杠命令');
  }

  const systemPrompt = buildSystemPrompt(settings);
  const prompt = buildUserPrompt(body.trim());
  const timeoutMs = Number(settings?.timeoutMs) > 0 ? Number(settings.timeoutMs) : 90000;

  const allCandidates = await resolver.candidates(settings, { signal });
  const candidates = allCandidates.slice(0, 4);
  if (!candidates.length) {
    throw new Error('未找到可用的 Hydrogen 模型');
  }

  const startedAt = Date.now();
  let lastError = null;

  for (const cand of candidates) {
    if (signal?.aborted) {
      throw signal.reason || Object.assign(new Error('已取消'), { name: 'AbortError' });
    }
    try {
      const res = await callLs(
        'GetModelResponse',
        { prompt, model: cand.model, systemPrompt },
        { signal, timeoutMs }
      );
      const cleaned = cleanModelOutput(res?.response);
      if (!cleaned) {
        lastError = new Error(`模型 ${cand.label} 返回了空内容`);
        continue;
      }
      resolver?.markWorking?.(cand);
      return {
        text: prefix + cleaned,
        model: cand.label,
        modelEnum: cand.model,
        ms: Date.now() - startedAt
      };
    } catch (err) {
      if (isAbortOrTimeout(err, signal)) {
        throw err;
      }
      lastError = err;
    }
  }

  throw lastError || new Error('所有 Hydrogen 候选模型均调用失败');
}
