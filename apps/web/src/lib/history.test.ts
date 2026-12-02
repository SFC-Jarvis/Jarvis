import { type Conversation, createConversation, createMessage } from './chat';
import { createHistoryStore, HISTORY_KEY, type KeyValueStorage } from './history';

const NOW = new Date('2026-12-02T10:00:00+09:00');

/** localStorage の代わり（メモリに持つ） */
function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => data[k] ?? null,
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

const talk = (id: string, text: string): Conversation => ({
  ...createConversation(id, NOW),
  title: text,
  messages: [
    createMessage(`${id}-1`, 'user', text, NOW),
    createMessage(`${id}-2`, 'assistant', 'はい', NOW),
  ],
});

describe('createHistoryStore', () => {
  it('保存した会話を読み込むと同じものが戻る', () => {
    const storage = memoryStorage();
    const list = [talk('a', '今日の予定は？'), talk('b', '天気は？')];
    createHistoryStore(storage).save(list);
    expect(createHistoryStore(storage).load()).toEqual(list);
  });

  it('発言のない会話は保存しない', () => {
    const storage = memoryStorage();
    const store = createHistoryStore(storage);
    store.save([createConversation('empty', NOW), talk('a', 'こんにちは')]);
    expect(store.load().map((c) => c.id)).toEqual(['a']);
  });

  it('何も保存されていなければ空', () => {
    expect(createHistoryStore(memoryStorage()).load()).toEqual([]);
  });

  it('壊れたデータは無視して空を返す', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(createHistoryStore(memoryStorage({ [HISTORY_KEY]: '{壊れた' })).load()).toEqual([]);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('形の違う会話だけを取り除く', () => {
    const good = talk('a', 'こんにちは');
    const raw = JSON.stringify({
      version: 1,
      conversations: [good, { id: 1 }, { ...good, id: 'b', messages: [{ role: 'x' }] }],
    });
    expect(createHistoryStore(memoryStorage({ [HISTORY_KEY]: raw })).load()).toEqual([good]);
  });

  it('保存先が使えないとき（ブラウザの設定など）は落ちずにエラーを記録する', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken: KeyValueStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const store = createHistoryStore(broken);
    expect(store.load()).toEqual([]);
    expect(() => store.save([talk('a', 'こんにちは')])).not.toThrow();
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });

  it('保存先がない（サーバー側で描画するとき）は何もしない', () => {
    const store = createHistoryStore(undefined);
    expect(store.load()).toEqual([]);
    expect(() => store.save([talk('a', 'こんにちは')])).not.toThrow();
  });
});
