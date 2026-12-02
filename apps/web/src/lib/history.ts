/**
 * 会話の履歴の保存と読み込み（ブラウザ側）。
 * いまは localStorage（ブラウザが PC 内に持つ保存場所）に平文で置く仮の保存先。
 * 暗号化した端末内の保存（docs/PROJECT.md「データとプライバシーの方針」）に替えるときは、
 * HistoryStore を満たす別の実装を作って差し替える。
 */
import type { Conversation, Message } from './chat';

export const HISTORY_KEY = 'jarvis.history.v1';
const VERSION = 1;

/** localStorage のうち使う部分だけ。テストではメモリの実装を渡す */
export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

export type HistoryStore = {
  load: () => Conversation[];
  save: (conversations: Conversation[]) => void;
};

const isString = (v: unknown): v is string => typeof v === 'string';

function isMessage(v: unknown): v is Message {
  if (typeof v !== 'object' || v === null) return false;
  const m = v as Record<string, unknown>;
  return (
    isString(m.id) &&
    (m.role === 'user' || m.role === 'assistant') &&
    isString(m.content) &&
    isString(m.createdAt)
  );
}

function isConversation(v: unknown): v is Conversation {
  if (typeof v !== 'object' || v === null) return false;
  const c = v as Record<string, unknown>;
  return (
    isString(c.id) &&
    isString(c.title) &&
    isString(c.updatedAt) &&
    Array.isArray(c.messages) &&
    c.messages.every(isMessage)
  );
}

function parse(raw: string): Conversation[] {
  const data = JSON.parse(raw) as { version?: unknown; conversations?: unknown };
  if (data.version !== VERSION || !Array.isArray(data.conversations)) return [];
  return data.conversations.filter(isConversation);
}

/** storage が undefined（サーバー側で描画するとき）なら、何も読まず何も書かない */
export function createHistoryStore(storage: KeyValueStorage | undefined): HistoryStore {
  return {
    load() {
      if (!storage) return [];
      try {
        const raw = storage.getItem(HISTORY_KEY);
        return raw === null ? [] : parse(raw);
      } catch (e) {
        // 壊れていても画面は開けるようにする。原因は開発者向けにコンソールへ
        console.error('会話の履歴を読み込めませんでした', e);
        return [];
      }
    },
    save(conversations) {
      if (!storage) return;
      const kept = conversations.filter((c) => c.messages.length > 0);
      try {
        storage.setItem(HISTORY_KEY, JSON.stringify({ version: VERSION, conversations: kept }));
      } catch (e) {
        console.error('会話の履歴を保存できませんでした', e);
      }
    },
  };
}

/** ブラウザの localStorage を使う保存先 */
export function browserHistoryStore(): HistoryStore {
  return createHistoryStore(typeof window === 'undefined' ? undefined : window.localStorage);
}
