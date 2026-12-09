/**
 * 会話の題名を AI に要約させる（オーナーの確認 11）。
 * 最初の発言を送ったとき、返事と並行して /api/title を 1 回だけ呼ぶ。届くまでは最初の発言が仮の題名。
 * 失敗・時間切れ・モックのときは仮の題名のまま。
 * 2026-12-09: 会話ごとに AI を 1 回余分に呼び、Gemini の無料枠を減らすため、画面の既定では呼ばない（noTitle）。
 * B の判断（PR #33 の H）。route と requestTitle は WEB-7-1 での再検討のために残す
 */
import { TITLE_MAX } from './chat';
import type { ChatMessage } from './openclaw';

export const TITLE_PROMPT = '次の依頼の内容を、日本語 15 文字以内の題名にして。題名だけを返す';
/**
 * 題名を待つ時間（ミリ秒。route が OpenClaw を待つ時間）。過ぎたら仮の題名のまま。
 * 長い返事と並ぶと題名に約 10 秒かかることがあった（Firefox での確認）ので、オーナーの判断で 20 秒にした
 */
export const TITLE_TIMEOUT_MS = 20_000;
/** 画面が /api/title を待つ時間。route の時間切れより 2 秒長くし、route がぎりぎりで受け取った題名を画面が先に捨てないようにする */
export const TITLE_CLIENT_TIMEOUT_MS = TITLE_TIMEOUT_MS + 2_000;
/** 題名のために送る発言の長さの上限（文字） */
const SOURCE_MAX = 1000;

/** 題名用のセッションキー。会話のキー（web:<会話ID>）と分け、会話の履歴に混ぜない */
export function titleSessionKey(conversationId: string): string {
  return `title-${conversationId}`;
}

/**
 * OpenClaw に送る依頼（指示と最初の発言を 1 つに）。発言は「」で囲み、指示と区別する
 * （囲まないと、発言をそのまま返すことがあった。Firefox での確認）
 */
export function titleMessages(text: string): ChatMessage[] {
  const source = Array.from(text.trim()).slice(0, SOURCE_MAX).join('');
  return [{ role: 'user', content: `${TITLE_PROMPT}\n\n依頼:「${source}」` }];
}

/** 題名から除く記号（引用符・かっこ・Markdown の記号・句点） */
const SYMBOLS = /[「」『』【】〈〉《》"'`“”‘’*_#~|>。．]/g;
/** 「題名:」「タイトル：」などの前置き */
const PREFIX = /^(題名|タイトル|title)\s*[:：]\s*/i;

/** AI が返した題名を整える: 1 行目だけ・記号や引用符を除き・20 文字で切る。何も残らなければ null */
export function cleanTitle(raw: string): string | null {
  const line = raw
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l !== '');
  if (line === undefined) return null;
  const text = line
    .replace(/^[-・•]\s*/, '')
    .replace(SYMBOLS, '')
    .trim()
    .replace(PREFIX, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text === '') return null;
  return Array.from(text).slice(0, TITLE_MAX).join('');
}

/**
 * 画面から /api/title を呼び、整えた題名を返す。失敗・時間切れのときは null（投げない。仮の題名のまま）
 */
export async function requestTitle(
  conversationId: string,
  text: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs: number = TITLE_CLIENT_TIMEOUT_MS,
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn('/api/title', {
      signal: controller.signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId, text }),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { title?: unknown };
    return typeof data.title === 'string' ? cleanTitle(data.title) : null;
  } catch {
    // 題名は飾り。つながらない・止めたときは仮の題名のままにする
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * AI に題名を頼まない既定（画面の titleFor の既定値）。いつも null を返し、最初の発言が題名のまま。
 * 無料枠の様子を見て、WEB-7-1 で requestTitle に戻すかを決める
 */
export async function noTitle(_conversationId: string, _text: string): Promise<string | null> {
  return null;
}
