'use client';

/**
 * ぼかしの幕のポップアップが開いている間、後ろの球体のアニメーションを止めるための合図。
 * 幕（.jv-scrim）は後ろを backdrop-filter でぼかすので、後ろが毎コマ描き変わると、
 * ブラウザが画面全体のぼかしを毎コマ計算し直し、GPU を使い続ける。
 * 止めるもの: 球体の描画のループ（JarvisCore が subscribeModal で受け取る）と、
 * 回り続ける輪・波紋の CSS アニメーション（<html data-jv-modal> の間、globals.css で止める）
 */
import { useEffect } from 'react';

let openCount = 0;
const listeners = new Set<() => void>();
const emit = () => {
  if (typeof document !== 'undefined')
    document.documentElement.toggleAttribute('data-jv-modal', openCount > 0);
  for (const l of listeners) l();
};

/** ポップアップが 1 つでも開いているか */
export function isModalOpen(): boolean {
  return openCount > 0;
}

/** 開閉の変化を受け取る。戻り値で受け取りをやめる */
export function subscribeModal(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** このポップアップが開いている間（open が true の間）、後ろのアニメーションを止める */
export function usePauseBehindModal(open = true): void {
  useEffect(() => {
    if (!open) return;
    openCount += 1;
    emit();
    return () => {
      openCount -= 1;
      emit();
    };
  }, [open]);
}
