import { chat, loadOpenClawConfig, OpenClawError } from './openclaw';

const real = { baseUrl: 'http://gw.test', token: 't0k', mock: false, mockDelayMs: 0 };

describe('loadOpenClawConfig', () => {
  it('環境変数がなければ既定値を使う', () => {
    expect(loadOpenClawConfig({})).toEqual({
      baseUrl: 'http://127.0.0.1:18789',
      token: '',
      mock: false,
      mockDelayMs: 1500,
    });
  });
  it('JARVIS_MOCK_DELAY_MS でモックの返答を待つ時間を変えられる', () => {
    expect(loadOpenClawConfig({ JARVIS_MOCK_DELAY_MS: '300' }).mockDelayMs).toBe(300);
  });
  it('JARVIS_MOCK_DELAY_MS が数でなければ既定の 1500 ミリ秒', () => {
    expect(loadOpenClawConfig({ JARVIS_MOCK_DELAY_MS: 'abc' }).mockDelayMs).toBe(1500);
    expect(loadOpenClawConfig({ JARVIS_MOCK_DELAY_MS: '-5' }).mockDelayMs).toBe(1500);
  });
  it('JARVIS_MOCK=1 でモックになる', () => {
    expect(loadOpenClawConfig({ JARVIS_MOCK: '1' }).mock).toBe(true);
  });
});

describe('chat', () => {
  it('モックでは通信せずに返す', async () => {
    const fetchFn = vi.fn();
    const out = await chat(
      [{ role: 'user', content: 'こんにちは' }],
      's1',
      { ...real, mock: true },
      fetchFn,
    );
    expect(out).toContain('こんにちは');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('モックは設定した時間だけ待ってから返す（「考えています」を画面で確かめるため）', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    await chat(
      [{ role: 'user', content: 'こんにちは' }],
      's1',
      { ...real, mock: true, mockDelayMs: 1500 },
      vi.fn(),
      sleep,
    );
    expect(sleep).toHaveBeenCalledWith(1500);
  });

  it('待つ時間が 0 なら待たない', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    await chat([], 's1', { ...real, mock: true, mockDelayMs: 0 }, vi.fn(), sleep);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('トークンとセッションキーを付けて送る', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'はい' } }] }), {
        status: 200,
      }),
    );
    const out = await chat([{ role: 'user', content: 'hi' }], 'session-1', real, fetchFn);
    expect(out).toBe('はい');
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://gw.test/v1/chat/completions');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer t0k',
      'x-openclaw-session-key': 'session-1',
    });
  });

  it('止めるための signal を OpenClaw への通信に渡す（オーナーの確認 9）', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'はい' } }] }), {
        status: 200,
      }),
    );
    const controller = new AbortController();
    await chat([], 's', real, fetchFn, undefined, controller.signal);
    const [, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(init.signal).toBe(controller.signal);
  });

  it('モックでも、止めたあとは返答を返さず AbortError を投げる', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      chat([], 's', { ...real, mock: true }, vi.fn(), undefined, controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('トークンがなければエラー', async () => {
    await expect(chat([], 's', { ...real, token: '' }, vi.fn())).rejects.toBeInstanceOf(
      OpenClawError,
    );
  });

  it('HTTP エラーをステータス付きで投げる', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('', { status: 401 }));
    await expect(chat([], 's', real, fetchFn)).rejects.toMatchObject({ status: 401 });
  });

  it('上限・休みで止まったら、rate_limited の印を付けて投げる', async () => {
    const body =
      'All models failed (1): google/gemini-3.5-flash-lite: Provider google is in cooldown (rate_limit)';
    const fetchFn = vi.fn().mockResolvedValue(new Response(body, { status: 500 }));
    await expect(chat([], 's', real, fetchFn)).rejects.toMatchObject({
      status: 500,
      kind: 'rate_limited',
    });
    const other = vi.fn().mockResolvedValue(new Response('boom', { status: 500 }));
    await expect(chat([], 's', real, other)).rejects.toMatchObject({ kind: undefined });
  });

  it('形式が違う返答はエラー', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    await expect(chat([], 's', real, fetchFn)).rejects.toThrow('形式');
  });
});
