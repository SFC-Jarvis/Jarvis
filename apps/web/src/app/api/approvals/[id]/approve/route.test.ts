import { POST } from './route';

const post = (id: string) =>
  POST(new Request('http://127.0.0.1:3000/api/approvals/' + id + '/approve', { method: 'POST' }), {
    params: Promise.resolve({ id }),
  });

describe('POST /api/approvals/[id]/approve', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('tools の approve を呼び、返事をそのまま返す', async () => {
    const fetchFn = vi.fn().mockResolvedValue(Response.json({ summary: 'ok' }));
    vi.stubGlobal('fetch', fetchFn);
    const res = await post('7');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ summary: 'ok' });
    expect(fetchFn).toHaveBeenCalledWith('http://127.0.0.1:8700/approvals/7/approve', {
      method: 'POST',
    });
  });

  it('tools のエラー（409）は状態と文をそのまま返す', async () => {
    const body = { code: 'conflict', message: '期限が切れました。' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body, { status: 409 })));
    const res = await post('7');
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual(body);
  });

  it('数でない ID は tools を呼ばずに 404', async () => {
    const fetchFn = vi.fn();
    vi.stubGlobal('fetch', fetchFn);
    expect((await post('abc')).status).toBe(404);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('モックでは tools を呼ばずに 404', async () => {
    vi.stubEnv('JARVIS_MOCK', '1');
    const fetchFn = vi.fn();
    vi.stubGlobal('fetch', fetchFn);
    expect((await post('7')).status).toBe(404);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
