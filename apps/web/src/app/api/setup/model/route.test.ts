import { POST } from './route';

const post = (headers: Record<string, string>, body: string) =>
  POST(
    new Request('http://127.0.0.1:3000/api/setup/model', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body,
    }),
  );
const same = { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' };

describe('POST /api/setup/model', () => {
  beforeEach(() => vi.stubEnv('JARVIS_MOCK', '1'));
  afterEach(() => vi.unstubAllEnvs());

  it('ほかのサイトからの呼び出しは 403', async () => {
    const res = await post(
      { host: '127.0.0.1:3000', origin: 'https://evil.example' },
      JSON.stringify({ provider: 'ollama' }),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'forbidden' });
  });

  it('JSON でなければ 400', async () => {
    const res = await post(same, 'not json');
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'invalid_provider' });
  });

  it('モックでは切り替えず 409（OpenClaw に問い合わせない）', async () => {
    const res = await post(same, JSON.stringify({ provider: 'ollama' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'not_linked' });
  });
});
