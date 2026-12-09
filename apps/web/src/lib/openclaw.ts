/**
 * OpenClaw Gateway（OpenAI 互換 /v1/chat/completions）のクライアント。
 * サーバー側（Route Handler）からのみ使う。トークンをブラウザに渡さないこと。
 * 仕様: contracts/openclaw.md
 */

import { isRateLimitText } from './gemini-limit';

export type ChatRole = 'system' | 'user' | 'assistant';
export type ChatMessage = { role: ChatRole; content: string };

export type OpenClawConfig = {
  baseUrl: string;
  token: string;
  mock: boolean;
  /** モックの返答を返すまで待つ時間（ミリ秒）。画面で「考えています」を確かめるため */
  mockDelayMs: number;
};

const DEFAULT_MOCK_DELAY_MS = 1500;

function parseDelay(raw: string | undefined): number {
  const n = Number(raw);
  return raw !== undefined && raw.trim() !== '' && Number.isFinite(n) && n >= 0
    ? n
    : DEFAULT_MOCK_DELAY_MS;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function loadOpenClawConfig(
  env: Record<string, string | undefined> = process.env,
): OpenClawConfig {
  return {
    baseUrl: env.OPENCLAW_BASE_URL ?? 'http://127.0.0.1:18789',
    token: env.OPENCLAW_GATEWAY_TOKEN ?? '',
    mock: env.JARVIS_MOCK === '1',
    mockDelayMs: parseDelay(env.JARVIS_MOCK_DELAY_MS),
  };
}

export class OpenClawError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** rate_limited: AI の回数・量の上限か、OpenClaw の休みで止まった */
    readonly kind?: 'rate_limited',
  ) {
    super(message);
    this.name = 'OpenClawError';
  }
}

type CompletionResponse = { choices?: { message?: { content?: string } }[] };

/**
 * 1 回分の返答を取得する（ストリーミングは担当者が追加する）。
 * signal で止められる（画面の「止める」。オーナーの確認 9）。止めたら AbortError を投げる
 */
export async function chat(
  messages: ChatMessage[],
  sessionKey: string,
  config: OpenClawConfig,
  fetchFn: typeof fetch = fetch,
  sleep: (ms: number) => Promise<void> = wait,
  signal?: AbortSignal,
): Promise<string> {
  if (config.mock) {
    signal?.throwIfAborted();
    if (config.mockDelayMs > 0) await sleep(config.mockDelayMs);
    signal?.throwIfAborted();
    const last = messages.at(-1)?.content ?? '';
    return `（モック）「${last}」を受け取りました`;
  }
  if (!config.token) throw new OpenClawError('OPENCLAW_GATEWAY_TOKEN が未設定です');

  const res = await fetchFn(`${config.baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
      'x-openclaw-session-key': sessionKey,
    },
    body: JSON.stringify({ model: 'openclaw/default', messages }),
    signal,
  });
  if (!res.ok) {
    // 本文は上限かどうかの判定だけに使う（ログに出さない）
    const detail = await res.text().catch(() => '');
    const limited = res.status === 429 || isRateLimitText(detail);
    throw new OpenClawError(
      `OpenClaw が ${res.status} を返しました`,
      res.status,
      limited ? 'rate_limited' : undefined,
    );
  }

  const data = (await res.json()) as CompletionResponse;
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new OpenClawError('返答の形式が想定と違います');
  return content;
}
