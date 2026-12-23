import { GET } from './route';

describe('GET /api/approvals', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('tools の承認待ちの一覧をそのまま返す', async () => {
    const fetchFn = vi.fn().mockResolvedValue(Response.json({ items: [{ id: 1 }] }));
    vi.stubGlobal('fetch', fetchFn);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [{ id: 1 }] });
    expect(fetchFn).toHaveBeenCalledWith('http://127.0.0.1:8700/approvals', { cache: 'no-store' });
  });

  it('モックでは tools を呼ばずに空の一覧を返す', async () => {
    vi.stubEnv('JARVIS_MOCK', '1');
    const fetchFn = vi.fn();
    vi.stubGlobal('fetch', fetchFn);
    expect(await (await GET()).json()).toEqual({ items: [] });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('tools につながらなければ 503 と日本語の文', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: 'unavailable' });
  });
});
