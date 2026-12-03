import { act, renderHook } from '@testing-library/react';
import type { VoiceClient, VoiceEvent } from '@/lib/voice';
import { MIC_GUARD_MS, useVoiceChat } from './useVoiceChat';

/** start の完了を外から決められる音声クライアント */
function fakeVoice() {
  let listener: (e: VoiceEvent) => void = () => {};
  let finishStart: () => void = () => {};
  const client: VoiceClient = {
    start: vi.fn(
      () =>
        new Promise<void>((r) => {
          finishStart = r;
        }),
    ),
    stop: vi.fn(() => Promise.resolve()),
    cancel: vi.fn(() => Promise.resolve()),
    onEvent: (fn) => {
      listener = fn;
      return () => {};
    },
  };
  return {
    client,
    finishStart: () => finishStart(),
    emit: (e: VoiceEvent) => act(() => listener(e)),
  };
}

const handlers = () => ({ onPartial: vi.fn(), onMessage: vi.fn() });

describe('useVoiceChat', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('マイクが開くまでは、もう一度押しても無視し、押せない状態にする', async () => {
    const v = fakeVoice();
    const { result } = renderHook(() => useVoiceChat(v.client, handlers()));

    act(() => void result.current.toggle('c1'));
    expect(result.current.state).toBe('listening');
    expect(result.current.locked).toBe(true);
    act(() => void result.current.toggle('c1'));
    expect(v.client.stop).not.toHaveBeenCalled();

    // マイクが開いても、押してから 400ms たつまでは無視する
    await act(async () => {
      v.finishStart();
      await vi.advanceTimersByTimeAsync(MIC_GUARD_MS - 100);
    });
    expect(result.current.locked).toBe(true);
    act(() => void result.current.toggle('c1'));
    expect(v.client.stop).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(result.current.locked).toBe(false);
    await act(async () => {
      await result.current.toggle('c1');
    });
    expect(v.client.stop).toHaveBeenCalledTimes(1);
    expect(result.current.state).toBe('waiting');
  });

  it('止めたあとは、返答や読み上げを待たずに 400ms で押せるようになる', async () => {
    const v = fakeVoice();
    // 返答と読み上げが終わるまで stop が終わらない
    v.client.stop = vi.fn(() => new Promise<void>(() => {}));
    const { result } = renderHook(() => useVoiceChat(v.client, handlers()));
    await act(async () => {
      const started = result.current.toggle('c1');
      v.finishStart();
      await vi.advanceTimersByTimeAsync(MIC_GUARD_MS);
      await started;
    });

    act(() => void result.current.toggle('c1'));
    expect(result.current.state).toBe('waiting');
    expect(result.current.locked).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MIC_GUARD_MS);
    });
    expect(result.current.locked).toBe(false);
  });

  it('録音中に取り消すと、送らずに待機に戻り、途中の文字起こしも消す', async () => {
    const v = fakeVoice();
    const h = handlers();
    const { result } = renderHook(() => useVoiceChat(v.client, h, 0));
    await act(async () => {
      const started = result.current.toggle('c1');
      v.finishStart();
      await started;
    });

    let canceled = false;
    act(() => {
      canceled = result.current.cancel();
    });
    expect(canceled).toBe(true);
    expect(result.current.state).toBe('off');
    expect(v.client.cancel).toHaveBeenCalled();
    expect(v.client.stop).not.toHaveBeenCalled();
    expect(h.onPartial).toHaveBeenLastCalledWith('');
  });

  it('取り消したあとに確定の文字起こし・返答・読み上げが届いても、会話に入れず考え中にもしない', async () => {
    const v = fakeVoice();
    const h = handlers();
    const { result } = renderHook(() => useVoiceChat(v.client, h, 0));
    await act(async () => {
      const started = result.current.toggle('c1');
      v.finishStart();
      await started;
    });
    act(() => void result.current.cancel());
    h.onPartial.mockClear();

    v.emit({ type: 'transcript', text: '途中', final: false });
    v.emit({ type: 'transcript', text: '取り消した発言', final: true });
    v.emit({ type: 'reply', text: '返答' });
    v.emit({ type: 'speaking', state: 'start' });
    expect(h.onMessage).not.toHaveBeenCalled();
    expect(h.onPartial).not.toHaveBeenCalled();
    expect(result.current.state).toBe('off');
  });

  it('マイクが開く途中で取り消しても、そのあとの文字起こしは会話に入れない', async () => {
    const v = fakeVoice();
    const h = handlers();
    const { result } = renderHook(() => useVoiceChat(v.client, h, 0));
    let started: Promise<void> = Promise.resolve();
    act(() => {
      started = result.current.toggle('c1');
    });
    act(() => void result.current.cancel());
    await act(async () => {
      v.finishStart();
      await started;
    });

    v.emit({ type: 'transcript', text: '取り消した発言', final: true });
    expect(h.onMessage).not.toHaveBeenCalled();
    expect(result.current.state).toBe('off');
  });

  it('録音していないときの取り消しは何もしない', () => {
    const v = fakeVoice();
    const { result } = renderHook(() => useVoiceChat(v.client, handlers()));
    let canceled = true;
    act(() => {
      canceled = result.current.cancel();
    });
    expect(canceled).toBe(false);
    expect(v.client.cancel).not.toHaveBeenCalled();
  });

  it('取り消しに失敗したら、日本語で知らせる', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const v = fakeVoice();
    v.client.cancel = vi.fn(() => Promise.reject(new Error('切断')));
    const { result } = renderHook(() => useVoiceChat(v.client, handlers(), 0));
    await act(async () => {
      const started = result.current.toggle('c1');
      v.finishStart();
      await started;
    });
    await act(async () => {
      result.current.cancel();
    });
    expect(result.current.problemText).toContain('声をうまく聞き取れませんでした');
    vi.restoreAllMocks();
  });
});
