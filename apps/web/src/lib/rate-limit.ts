/**
 * Gemini の上限（RPM・TPM・RPD）に当たったときの知らせの形と、画面に出す文。
 * ブラウザでも使う。キーや API の本文は入れない。仕様: contracts/ai-setup.md「上限に当たったとき」
 */
import { useSyncExternalStore } from 'react';

/**
 * どの上限に当たったか。
 * rpm: 1 分あたりの回数 / tpm: 1 分あたりのトークン数 / rpd: 1 日あたりの回数 /
 * cooldown: Google は答えられるが、OpenClaw が少し休ませている / unknown: 種類が分からない
 */
export type LimitKind = 'rpm' | 'tpm' | 'rpd' | 'cooldown' | 'unknown';

export type RateLimitInfo = {
  limit: LimitKind;
  /** 上限の値（Google が返したとき。例: RPM なら 15） */
  quotaValue: number | null;
  /** 使えるようになる見込みの時刻（ISO 8601） */
  retryAt: string;
};

const KINDS: LimitKind[] = ['rpm', 'tpm', 'rpd', 'cooldown', 'unknown'];

/** API から受け取った値が RateLimitInfo の形か（外部入力の確認） */
export function isRateLimitInfo(v: unknown): v is RateLimitInfo {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.limit === 'string' &&
    KINDS.includes(o.limit as LimitKind) &&
    (o.quotaValue === null || typeof o.quotaValue === 'number') &&
    typeof o.retryAt === 'string' &&
    !Number.isNaN(Date.parse(o.retryAt))
  );
}

/** 上限の種類の説明 */
export function limitLabel(info: RateLimitInfo): string {
  const v = info.quotaValue;
  switch (info.limit) {
    case 'rpm':
      return `1 分あたりの回数の上限（RPM${v ? `・${v} 回` : ''}）`;
    case 'tpm':
      return `1 分あたりのトークン数の上限（TPM${v ? `・${v.toLocaleString('ja-JP')}` : ''}）`;
    case 'rpd':
      return `1 日あたりの回数の上限（RPD${v ? `・${v} 回` : ''}）`;
    case 'cooldown':
      return '続けて失敗したための一時的な休み（OpenClaw）';
    default:
      return '回数の上限';
  }
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 残り時間。1 分未満は秒、1 時間未満は分、それ以上は時間と分 */
export function formatRemaining(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec < 60) return `${sec} 秒`;
  const min = Math.ceil(sec / 60);
  if (min < 60) return `${min} 分`;
  return `${Math.floor(min / 60)} 時間 ${min % 60} 分`;
}

/** 札に出す短い残り時間（「0:37」「12:05」「7時間」） */
export function formatShortRemaining(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec >= 3600) return `${Math.floor(sec / 3600)}時間`;
  return `${Math.floor(sec / 60)}:${pad2(sec % 60)}`;
}

/** 使えるようになる時刻の文（「21:43 ごろ（あと 37 秒）」）。過ぎていれば null */
export function formatRecovery(info: RateLimitInfo, now: Date): string | null {
  const at = new Date(info.retryAt);
  const ms = at.getTime() - now.getTime();
  if (ms <= 0) return null;
  const day =
    at.toDateString() === now.toDateString() ? '' : `${at.getMonth() + 1}/${at.getDate()} `;
  return `${day}${pad2(at.getHours())}:${pad2(at.getMinutes())} ごろ（あと ${formatRemaining(ms)}）`;
}

/** まだ上限の中か */
export function isLimited(info: RateLimitInfo | null, now: Date): info is RateLimitInfo {
  return info !== null && new Date(info.retryAt).getTime() > now.getTime();
}

// ── 画面の中で共有する「いま当たっている上限」（チャットの知らせとヘッダーの札が見る） ──

let current: RateLimitInfo | null = null;
const listeners = new Set<() => void>();

export function publishRateLimit(info: RateLimitInfo | null): void {
  if (current === info) return;
  current = info;
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** いま当たっている上限（なければ null） */
export function useRateLimit(): RateLimitInfo | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}
