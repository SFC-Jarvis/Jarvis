/**
 * 画面の設定（会話の記録の列を開いているか）の保存と読み込み（ブラウザ側）。
 * 会話の中身ではないので、localStorage にそのまま置く。
 */
import type { KeyValueStorage } from './history';

export const SIDEBAR_KEY = 'jarvis.sidebar.v1';

/** 前に記録の列を開いていたか。読めなければ閉じる（初期は閉じる） */
export function loadSidebarOpen(storage: KeyValueStorage | undefined): boolean {
  try {
    return storage?.getItem(SIDEBAR_KEY) === 'open';
  } catch (e) {
    console.error('画面の設定を読み込めませんでした', e);
    return false;
  }
}

/** 記録の列の開閉を保存する。保存できなくても画面は動かす */
export function saveSidebarOpen(storage: KeyValueStorage | undefined, open: boolean): void {
  try {
    storage?.setItem(SIDEBAR_KEY, open ? 'open' : 'closed');
  } catch (e) {
    console.error('画面の設定を保存できませんでした', e);
  }
}

/** ブラウザの localStorage。サーバー側で描画するときは undefined */
export function browserStorage(): KeyValueStorage | undefined {
  return typeof window === 'undefined' ? undefined : window.localStorage;
}
