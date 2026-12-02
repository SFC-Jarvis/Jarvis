import type { KeyValueStorage } from './history';
import { browserStorage, loadSidebarOpen, SIDEBAR_KEY, saveSidebarOpen } from './prefs';

const memory = (): KeyValueStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
};

describe('記録の列の開閉の保存', () => {
  it('何も保存していなければ閉じる（初期は閉じる）', () => {
    expect(loadSidebarOpen(memory())).toBe(false);
    expect(loadSidebarOpen(undefined)).toBe(false);
  });

  it('開いたことを保存すると、次は開く。閉じたら閉じる', () => {
    const s = memory();
    saveSidebarOpen(s, true);
    expect(s.data.get(SIDEBAR_KEY)).toBe('open');
    expect(loadSidebarOpen(s)).toBe(true);
    saveSidebarOpen(s, false);
    expect(loadSidebarOpen(s)).toBe(false);
  });

  it('保存先が壊れていても落ちない', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken: KeyValueStorage = {
      getItem: () => {
        throw new Error('読めない');
      },
      setItem: () => {
        throw new Error('書けない');
      },
    };
    expect(loadSidebarOpen(broken)).toBe(false);
    expect(() => saveSidebarOpen(broken, true)).not.toThrow();
    vi.restoreAllMocks();
  });

  it('ブラウザでは localStorage を使う', () => {
    expect(browserStorage()).toBe(window.localStorage);
  });
});
