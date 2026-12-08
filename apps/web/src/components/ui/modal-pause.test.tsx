import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderHook } from '@testing-library/react';
import { isModalOpen, subscribeModal, usePauseBehindModal } from './modal-pause';

describe('usePauseBehindModal', () => {
  it('開いている間だけ「開いている」になり、重なっても最後が閉じるまで続く', () => {
    const listener = vi.fn();
    const stop = subscribeModal(listener);
    const a = renderHook(() => usePauseBehindModal());
    const b = renderHook(() => usePauseBehindModal());
    expect(isModalOpen()).toBe(true);
    a.unmount();
    expect(isModalOpen()).toBe(true);
    b.unmount();
    expect(isModalOpen()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(4);
    stop();
  });

  it('open が false なら数えない', () => {
    renderHook(() => usePauseBehindModal(false));
    expect(isModalOpen()).toBe(false);
  });
});

describe('後ろの CSS アニメーションも止める', () => {
  it('開いている間は <html> に data-jv-modal を付け、閉じたら外す', () => {
    const modal = renderHook(() => usePauseBehindModal());
    expect(document.documentElement.hasAttribute('data-jv-modal')).toBe(true);
    modal.unmount();
    expect(document.documentElement.hasAttribute('data-jv-modal')).toBe(false);
  });

  it('globals.css は、その間だけ回り続ける輪（jv-spin-*）と波紋を止める', () => {
    const css = readFileSync(join(__dirname, '..', '..', 'app', 'globals.css'), 'utf8');
    const rule = css.match(/html\[data-jv-modal\][^{]*\{[^}]*\}/)?.[0] ?? '';
    for (const cls of ['.jv-spin-slow', '.jv-spin-reverse', '.jv-spin-fast', 'animate-ripple'])
      expect(rule).toContain(cls);
    expect(rule).toContain('animation-play-state: paused');
  });
});

describe('ぼかしは幕の 1 回だけ', () => {
  const css = readFileSync(join(__dirname, '..', '..', 'app', 'globals.css'), 'utf8');
  /** 「セレクタ {」から最初の「}」まで */
  const ruleOf = (selector: string) => {
    const at = css.indexOf(`${selector} {`);
    return at < 0 ? '' : css.slice(at, css.indexOf('}', at) + 1);
  };
  it('幕の上の面（.jv-glass）は自分ではぼかさない', () => {
    expect(ruleOf('.jv-scrim .jv-glass')).toContain('backdrop-filter: none');
  });
  it('幕の上に重ねた幕はぼかさない', () => {
    expect(ruleOf('.jv-scrim .jv-scrim')).toContain('backdrop-filter: none');
  });
});
