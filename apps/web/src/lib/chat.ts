/**
 * 画面側の会話のデータと、/api/chat の呼び出し。
 * ブラウザから使う。OpenClaw のトークンは扱わない（サーバー側の /api/chat が持つ）。
 */
import { isRateLimitInfo, type RateLimitInfo } from './rate-limit';

export type Role = 'user' | 'assistant';

export type Message = { id: string; role: Role; content: string; createdAt: string };

export type Conversation = {
  id: string;
  title: string;
  messages: Message[];
  updatedAt: string;
};

export const TITLE_MAX = 20;
const UNTITLED = '新しい会話';

/** 最初の発言から会話のタイトルを作る（空白をまとめて先頭 20 文字） */
export function makeTitle(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat === '' ? UNTITLED : Array.from(flat).slice(0, TITLE_MAX).join('');
}

/** 会話 1 つにセッションキー 1 つ（contracts/openclaw.md） */
export function sessionKeyOf(conversationId: string): string {
  return `web:${conversationId}`;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 会話の記録に出す時刻。今日なら「08:41」、今年なら「11/9 08:41」、それより前は年も付ける */
export function formatUpdatedAt(iso: string, now: Date): string {
  const d = new Date(iso);
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return time;
  const day = `${d.getMonth() + 1}/${d.getDate()}`;
  return d.getFullYear() === now.getFullYear()
    ? `${day} ${time}`
    : `${d.getFullYear()}/${day} ${time}`;
}

export type DayGroup = { label: '今日' | '昨日' | 'それより前'; conversations: Conversation[] };

/** 会話の記録を「今日・昨日・それより前」に分ける。どの組も新しい順。空の組は出さない */
export function groupByDay(conversations: Conversation[], now: Date): DayGroup[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const groups: DayGroup[] = [
    { label: '今日', conversations: [] },
    { label: '昨日', conversations: [] },
    { label: 'それより前', conversations: [] },
  ];
  const sorted = conversations.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const c of sorted) {
    const d = new Date(c.updatedAt);
    const index = d >= today ? 0 : d >= yesterday ? 1 : 2;
    groups[index]?.conversations.push(c);
  }
  return groups.filter((g) => g.conversations.length > 0);
}

/** 字幕で 1 行に収まる目安の文字数（これより長い返答は左寄せにする） */
export const LINE_CHARS = 38;

/** 長い文か（目安の文字数を超える、または改行を含む） */
export function isLongText(text: string): boolean {
  return Array.from(text).length > LINE_CHARS || text.includes('\n');
}

/** 録音の経過時間を「0:05」の形にする */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${pad2(total % 60)}`;
}

export function createConversation(id: string, now: Date): Conversation {
  return { id, title: UNTITLED, messages: [], updatedAt: now.toISOString() };
}

export function createMessage(id: string, role: Role, content: string, now: Date): Message {
  return { id, role, content, createdAt: now.toISOString() };
}

/** 返答を受け取れなかったとき。message は開発者向けの原因 */
export class ChatRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChatRequestError';
  }
}

/** AI の上限（Gemini の RPM・TPM・RPD など）に当たって返答を受け取れなかったとき */
export class RateLimitError extends ChatRequestError {
  constructor(readonly info: RateLimitInfo) {
    super(`AI の上限に当たりました（${info.limit}）`);
    this.name = 'RateLimitError';
  }
}

type ChatResponse = { reply?: unknown; error?: unknown; code?: unknown; rateLimit?: unknown };

/** 止めたときのエラー（AbortError）か */
export function isAbortError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'name' in e && e.name === 'AbortError';
}

/**
 * 会話のメッセージをすべて /api/chat に送り、返答の文字列を返す。
 * signal で止められる（オーナーの確認 9）。止めたときは AbortError をそのまま投げる（失敗にしない）
 */
export async function sendChat(
  conversation: Conversation,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<string> {
  let res: Response;
  try {
    res = await fetchFn('/api/chat', {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: conversation.messages.map(({ role, content }) => ({ role, content })),
        sessionKey: sessionKeyOf(conversation.id),
      }),
    });
  } catch (e) {
    if (isAbortError(e)) throw e;
    throw new ChatRequestError(`/api/chat に接続できません: ${String(e)}`);
  }

  const data = (await res.json().catch(() => ({}))) as ChatResponse;
  if (res.status === 429 && data.code === 'rate_limited' && isRateLimitInfo(data.rateLimit)) {
    throw new RateLimitError(data.rateLimit);
  }
  if (!res.ok) {
    const detail = typeof data.error === 'string' ? data.error : '';
    throw new ChatRequestError(`/api/chat が ${res.status} を返しました ${detail}`.trim());
  }
  if (typeof data.reply !== 'string') throw new ChatRequestError('返答の形式が想定と違います');
  return data.reply;
}
