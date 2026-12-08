import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GET } from './route';

const get = (name: string) =>
  GET(new Request(`http://127.0.0.1:3000/guides/images/${name}`), {
    params: Promise.resolve({ name }),
  });

describe('GET /guides/images/[name]', () => {
  beforeEach(() => {
    const root = mkdtempSync(join(tmpdir(), 'jarvis-guide-'));
    mkdirSync(join(root, 'docs', 'guides', 'images'), { recursive: true });
    writeFileSync(join(root, 'docs', 'guides', 'images', '01-open.png'), 'PNG');
    vi.stubEnv('JARVIS_ROOT', root);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('docs/guides/images の画像を返す', async () => {
    const res = await get('01-open.png');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(await res.text()).toBe('PNG');
  });

  it('まだない画像は 404（画面は「画像（準備中）」を出す）', async () => {
    expect((await get('02-none.png')).status).toBe(404);
  });

  it('決まった形でない名前は読まない（ほかの場所のファイルを読ませない）', async () => {
    expect((await get('..%2F..%2F.env.local')).status).toBe(404);
    expect((await get('../secret.png')).status).toBe(404);
    expect((await get('a.svg')).status).toBe(404);
  });
});
