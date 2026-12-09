import { GET } from './route';

const get = (query = '') => GET(new Request(`http://127.0.0.1:3000/api/setup/status${query}`));

describe('GET /api/setup/status', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('モックでは判定せずにチャットを出す', async () => {
    vi.stubEnv('JARVIS_MOCK', '1');
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ready: true, switchedTo: null });
  });

  it('モックで JARVIS_MOCK_SETUP=1 なら案内の画面を出す', async () => {
    vi.stubEnv('JARVIS_MOCK', '1');
    vi.stubEnv('JARVIS_MOCK_SETUP', '1');
    expect(await (await get('?refresh=1')).json()).toMatchObject({ ready: false });
  });
});
