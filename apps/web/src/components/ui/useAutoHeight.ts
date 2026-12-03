'use client';

import { type RefObject, useLayoutEffect } from 'react';

/** 入力欄の高さの上限（max-h-40 と同じ 160px） */
export const AUTO_HEIGHT_MAX = 160;

/** CSS の field-sizing: content（中身に合わせて伸びる）が使えるか。Firefox では使えない */
export function supportsFieldSizing(): boolean {
  return (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('field-sizing', 'content')
  );
}

/**
 * field-sizing が使えないブラウザで、入力欄の高さを中身に合わせる（オーナーの確認 9）。
 * 使えるブラウザでは CSS に任せ、高さを触らない
 */
export function useAutoHeight(
  ref: RefObject<HTMLTextAreaElement | null>,
  value: string,
  max = AUTO_HEIGHT_MAX,
): void {
  useLayoutEffect(() => {
    const el = ref.current;
    // 文が変わるたびに測り直す（描画のあとの入力欄の文で測る）
    if (!el || el.value !== value || supportsFieldSizing()) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
  }, [ref, value, max]);
}
