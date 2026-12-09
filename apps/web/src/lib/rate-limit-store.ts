'use client';

/**
 * 画面の中で共有する「いま当たっている上限」（チャットの知らせとヘッダーの札が見る）。
 * React のフックを使うのでブラウザ専用。サーバーからも読まれる rate-limit.ts とは分ける
 */
import { useSyncExternalStore } from 'react';
import type { RateLimitInfo } from './rate-limit';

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
