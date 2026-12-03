import { buildCsp } from './csp';

/** CSP の文字列を「指示 → 値の一覧」にする */
const parse = (csp: string) =>
  new Map(
    csp
      .split(';')
      .map((d) => d.trim().split(/\s+/))
      .filter((parts) => parts[0])
      .map(([name, ...values]) => [name, values] as const),
  );

describe('buildCsp（ブラウザに通信先を制限させる設定）', () => {
  it('本番: 自分のサーバーと音声サービス（127.0.0.1）だけにつなぎ、外の画像・フォント・埋め込みを読まない', () => {
    const csp = parse(buildCsp({ dev: false, voicePort: '8710' }));
    expect(csp.get('default-src')).toEqual(["'self'"]);
    expect(csp.get('script-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(csp.get('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(csp.get('img-src')).toEqual(["'self'", 'data:', 'blob:']);
    expect(csp.get('font-src')).toEqual(["'self'", 'data:']);
    expect(csp.get('media-src')).toEqual(["'self'", 'blob:']);
    expect(csp.get('connect-src')).toEqual([
      "'self'",
      'http://127.0.0.1:8710',
      'ws://127.0.0.1:8710',
    ]);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
    expect(csp.get('form-action')).toEqual(["'self'"]);
    expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
  });

  it('本番では eval と、開発用の WebSocket（HMR）を許さない', () => {
    const csp = buildCsp({ dev: false, voicePort: '8710' });
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain('ws://127.0.0.1:*');
  });

  it('開発時だけ eval（React のデバッグ）と、画面の書き換え（HMR）の WebSocket を許す', () => {
    const csp = parse(buildCsp({ dev: true, voicePort: '8710' }));
    expect(csp.get('script-src')).toEqual(["'self'", "'unsafe-inline'", "'unsafe-eval'"]);
    expect(csp.get('connect-src')).toEqual(
      expect.arrayContaining(['ws://127.0.0.1:*', 'ws://localhost:*']),
    );
  });

  it('http を https に上げる指示は入れない（127.0.0.1 の http で動かすため）', () => {
    expect(buildCsp({ dev: false, voicePort: '8710' })).not.toContain('upgrade-insecure-requests');
  });

  it('音声のポートは設定（JARVIS_VOICE_PORT）に合わせ、数字でなければ既定の 8710', () => {
    expect(buildCsp({ dev: false, voicePort: '9000' })).toContain('ws://127.0.0.1:9000');
    expect(buildCsp({ dev: false, voicePort: '8710; script-src *' })).toContain(
      'ws://127.0.0.1:8710',
    );
    expect(buildCsp({ dev: false, voicePort: '8710; script-src *' })).not.toContain('script-src *');
    expect(buildCsp({ dev: false })).toContain('ws://127.0.0.1:8710');
  });

  it('1 行の文字列（改行を含まない）', () => {
    expect(buildCsp({ dev: true })).not.toMatch(/\n/);
  });
});

describe('next.config の headers', () => {
  it('すべてのページに CSP を付ける', async () => {
    const { default: config } = await import('../../next.config');
    const rules = (await config.headers?.()) ?? [];
    const all = rules.find((r) => r.source === '/:path*');
    const csp = all?.headers.find((h) => h.key === 'Content-Security-Policy')?.value;
    expect(csp).toBe(buildCsp({ dev: false, voicePort: process.env.JARVIS_VOICE_PORT }));
  });
});
