import { loadSetupStatus, saveGeminiKey, switchModel } from './setup-client';

const ready = {
  ready: true,
  gemini: { linked: true, via: 'keychain' },
  ollama: { linked: false, reason: 'unreachable' },
  active: 'google',
  switchedTo: null,
};

describe('loadSetupStatus', () => {
  it('refresh のときは判定し直すよう頼む', async () => {
    const fetchFn = vi.fn().mockResolvedValue(Response.json(ready));
    expect(await loadSetupStatus(true, fetchFn)).toEqual(ready);
    expect(fetchFn.mock.calls[0]?.[0]).toBe('/api/setup/status?refresh=1');
  });
  it('失敗したらエラーにする', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('x', { status: 500 }));
    await expect(loadSetupStatus(false, fetchFn)).rejects.toThrow('500');
  });
});

describe('saveGeminiKey', () => {
  it('キーと同意を送り、成功なら新しい状態を返す', async () => {
    const fetchFn = vi.fn().mockResolvedValue(Response.json(ready));
    expect(await saveGeminiKey('k', true, fetchFn)).toEqual({ ok: true, status: ready });
    expect(JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body))).toEqual({
      key: 'k',
      consentFreeTier: true,
    });
  });
  it('断られたら、サーバーの日本語の文を返す', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        Response.json({ code: 'key_rejected', message: '受け付けませんでした' }, { status: 400 }),
      );
    expect(await saveGeminiKey('k', true, fetchFn)).toEqual({
      ok: false,
      message: '受け付けませんでした',
    });
  });
  it('つながらなければ、そう伝える', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('failed'));
    const r = await saveGeminiKey('k', true, fetchFn);
    expect(r.ok).toBe(false);
  });
});

describe('switchModel', () => {
  it('選んだ AI を送り、成功なら新しい状態を返す', async () => {
    const next = { ...ready, active: 'ollama', model: 'ollama/qwen3.5:9b' };
    const fetchFn = vi.fn().mockResolvedValue(Response.json(next));
    expect(await switchModel('ollama', fetchFn)).toEqual({ ok: true, status: next });
    expect(fetchFn.mock.calls[0]?.[0]).toBe('/api/setup/model');
    expect(JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body))).toEqual({ provider: 'ollama' });
  });
  it('断られたら、サーバーの日本語の文を返す', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        Response.json({ code: 'not_linked', message: 'まだつながっていません' }, { status: 409 }),
      );
    expect(await switchModel('ollama', fetchFn)).toEqual({
      ok: false,
      message: 'まだつながっていません',
    });
  });
  it('サーバーにつながらなければ、その旨を返す', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error('down'));
    expect(await switchModel('google', fetchFn)).toMatchObject({ ok: false });
  });
});
