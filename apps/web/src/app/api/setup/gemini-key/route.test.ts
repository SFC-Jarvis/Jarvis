import { POST } from './route';

const KEY = 'AQ.test_key-0123456789abcdefghijklmnopqrstuvwxyzABCD';
const post = (headers: Record<string, string>, body: unknown) =>
  POST(
    new Request('http://127.0.0.1:3000/api/setup/gemini-key', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
  );
const same = { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' };

describe('POST /api/setup/gemini-key', () => {
  beforeEach(() => vi.stubEnv('JARVIS_MOCK', '1'));
  afterEach(() => vi.unstubAllEnvs());

  it('ほかのサイトからの呼び出しは 403 で、中身を見ない', async () => {
    const res = await post(
      { host: '127.0.0.1:3000', origin: 'https://evil.example' },
      { key: KEY },
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'forbidden' });
  });

  it('同意がなければ 400', async () => {
    const res = await post(same, { key: KEY, consentFreeTier: false });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'consent_required' });
  });

  it('JSON でなければ 400', async () => {
    const res = await POST(
      new Request('http://127.0.0.1:3000/api/setup/gemini-key', {
        method: 'POST',
        headers: same,
        body: 'not json',
      }),
    );
    expect(res.status).toBe(400);
  });

  it('モックでは保存せずに、つながった状態を返す（返す内容にキーはない）', async () => {
    const res = await post(same, { key: KEY, consentFreeTier: true });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ready: true });
    expect(JSON.stringify(body)).not.toContain(KEY);
  });
});
