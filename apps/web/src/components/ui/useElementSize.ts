'use client';

import { type RefObject, useEffect, useState } from 'react';

export type ElementSize = { width: number; height: number };

/**
 * 要素の大きさ（整数の px）。大きさが変わるたびに描き直す。
 * ResizeObserver がない環境（テスト・サーバー側の描画）では null のまま（呼ぶ側が既定の大きさを使う）
 */
export function useElementSize(ref: RefObject<HTMLElement | null>): ElementSize | null {
  const [size, setSize] = useState<ElementSize | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const next = { width: Math.round(rect.width), height: Math.round(rect.height) };
      // 同じ大きさなら描き直さない
      setSize((prev) =>
        prev && prev.width === next.width && prev.height === next.height ? prev : next,
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}
