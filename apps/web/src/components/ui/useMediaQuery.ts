'use client';

import { useEffect, useState } from 'react';

/**
 * 画面の条件（例: '(min-width: 1280px)'）に合っているか。変わったら描き直す。
 * サーバー側の描画と食い違わないよう、最初は false にして表示のあとで確かめる
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia?.(query);
    if (!mql) return;
    setMatches(mql.matches);
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches);
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, [query]);
  return matches;
}
