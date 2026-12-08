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
