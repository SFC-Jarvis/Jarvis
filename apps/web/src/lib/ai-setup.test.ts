import {
  chooseSwitch,
  createStatusCache,
  dataDir,
  isAllowedOrigin,
  providerOf,
  readStatus,
  type SetupDeps,
  saveGeminiKey,
  setupConfig,
  switchModel,
  validateKeyShape,
} from './ai-setup';

const KEY = 'AQ.test_key-0123456789abcdefghijklmnopqrstuvwxyzABCD';

type Fake = {
  gemini?: { linked: boolean; via: 'keychain' | 'plaintext' | null } | 'error';
  model?: string;
  ollamaConfigured?: boolean;
  tags?: string[] | 'down';
  google?: number | 'down';
};

/** OpenClaw・保管庫・Ollama・Google の代わり。呼ばれたコマンドを記録する（キーの値は記録しない） */
function fake(f: Fake = {}) {
  const calls: string[] = [];
  const state = { model: f.model ?? 'google/gemini-3.5-flash-lite', gemini: f.gemini };
  const run: SetupDeps['run'] = async (cmd, args, input) => {
    const line = [cmd.endsWith('node') ? 'node' : cmd, ...args].join(' ');
    calls.push(input?.includes(KEY) ? `${line} <キーを標準入力で>` : line);
    if (args.includes('status') && args.includes('--json')) {
      if (state.gemini === 'error') throw new Error('powershell failed');
      return JSON.stringify(state.gemini ?? { linked: false, via: null });
    }
    if (args.join(' ') === 'config get agents.defaults.model.primary --json')
      return JSON.stringify(state.model);
    if (args.join(' ') === 'config get models.providers.ollama --json') {
      if (f.ollamaConfigured === false) throw new Error('unset');
      return '{"baseUrl":"http://127.0.0.1:11434"}';
    }
    if (args[0] === 'models' && args[1] === 'set') state.model = String(args[2]);
    if (args.includes('set') && input) state.gemini = { linked: true, via: 'keychain' };
    return '';
  };
  const fetchFn = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes('11434')) {
      if (f.tags === 'down' || f.tags === undefined) throw new Error('ECONNREFUSED');
      return Response.json({ models: f.tags.map((name) => ({ name })) });
    }
    if (u.includes('generativelanguage.googleapis.com')) {
      if (f.google === 'down') throw new Error('ENOTFOUND');
      return new Response('{}', { status: f.google ?? 200 });
    }
    throw new Error(`想定外の通信: ${u}`);
  }) as typeof fetch;
  const consents: string[] = [];
  const deps: SetupDeps = {
    run,
    fetchFn,
    config: setupConfig({ JARVIS_ROOT: '/repo' }),
    nodePath: '/usr/bin/node',
    writeConsent: async (at) => {
      consents.push(at);
    },
    now: () => new Date('2026-12-08T10:00:00+09:00'),
  };
  return { deps, calls, state, consents };
}

describe('setupConfig', () => {
  it('既定のモデルと、リポジトリの場所を決める', () => {
    const c = setupConfig({ JARVIS_ROOT: '/repo' });
    expect(c.geminiModel).toBe('google/gemini-3.5-flash-lite');
    expect(c.ollamaModel).toBe('qwen3.5:9b');
    expect(c.ollamaUrl).toBe('http://127.0.0.1:11434');
    expect(c.keyScript).toMatch(/scripts[\\/]gemini-key\.mjs$/);
  });
  it('JARVIS_MOCK=1 なら判定しない。JARVIS_MOCK_SETUP=1 で案内の画面を出せる', () => {
    expect(setupConfig({ JARVIS_MOCK: '1' }).mock).toBe(true);
    expect(setupConfig({ JARVIS_MOCK: '1', JARVIS_MOCK_SETUP: '1' }).mockSetup).toBe(true);
  });
});

describe('providerOf と chooseSwitch', () => {
  it('モデルの名前から AI の種類を出す', () => {
    expect(providerOf('google/gemini-3.5-flash-lite')).toBe('google');
    expect(providerOf('ollama/qwen3.5:9b')).toBe('ollama');
    expect(providerOf('openai/gpt')).toBeNull();
    expect(providerOf(null)).toBeNull();
  });
  it('選ばれている AI が使えず、もう一方が使えるときだけ切り替える', () => {
    expect(chooseSwitch('google', false, true)).toBe('ollama');
    expect(chooseSwitch('ollama', true, false)).toBe('google');
    expect(chooseSwitch('google', true, true)).toBeNull();
    expect(chooseSwitch('google', false, false)).toBeNull();
    // どちらでもないモデルなら、使える方に（両方なら Gemini に）
    expect(chooseSwitch(null, true, true)).toBe('google');
    expect(chooseSwitch(null, false, true)).toBe('ollama');
  });
});

describe('readStatus', () => {
  it('Gemini のキーがあればチャットを出す', async () => {
    const { deps } = fake({ gemini: { linked: true, via: 'keychain' } });
    const s = await readStatus(deps);
    expect(s.ready).toBe(true);
    expect(s.gemini).toEqual({ linked: true, via: 'keychain' });
    expect(s.ollama).toEqual({ linked: false, reason: 'unreachable' });
    expect(s.active).toBe('google');
    expect(s.model).toBe('google/gemini-3.5-flash-lite');
    expect(s.switchedTo).toBeNull();
    expect(s).not.toHaveProperty('previewGuide');
  });

  it('Gemini も Ollama もなければ案内を出す', async () => {
    const { deps } = fake();
    const s = await readStatus(deps);
    expect(s.ready).toBe(false);
  });

  it('Ollama だけ動くのに Gemini が選ばれていれば、Ollama に切り替える', async () => {
    const { deps, calls, state } = fake({ tags: ['qwen3.5:9b'] });
    const s = await readStatus(deps);
    expect(s.ready).toBe(true);
    expect(s.switchedTo).toBe('ollama');
    expect(s.active).toBe('ollama');
    expect(s.model).toBe('ollama/qwen3.5:9b');
    expect(state.model).toBe('ollama/qwen3.5:9b');
    expect(calls).toContain('openclaw models set ollama/qwen3.5:9b');
  });

  it('Ollama が動いていてもモデルがなければ、つながっていない', async () => {
    const { deps } = fake({ tags: ['llama3:8b'] });
    expect((await readStatus(deps)).ollama).toEqual({ linked: false, reason: 'model_missing' });
  });

  it('OpenClaw に ollama の設定がなければ、つながっていない', async () => {
    const { deps } = fake({ tags: ['qwen3.5:9b:latest', 'qwen3.5:9b'], ollamaConfigured: false });
    expect((await readStatus(deps)).ollama).toEqual({ linked: false, reason: 'not_configured' });
  });

  it('保管庫を読めないときは、Gemini はつながっていないと扱う', async () => {
    const { deps } = fake({ gemini: 'error' });
    expect((await readStatus(deps)).gemini).toEqual({ linked: false, via: null });
  });
});

describe('isAllowedOrigin', () => {
  const req = (headers: Record<string, string>) =>
    new Request('http://127.0.0.1:3000/api/setup/gemini-key', { method: 'POST', headers });
  it('JARVIS の画面（127.0.0.1・localhost の同じポート）からだけ受け付ける', () => {
    expect(isAllowedOrigin(req({ host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' }))).toBe(
      true,
    );
    expect(isAllowedOrigin(req({ host: 'localhost:3000', origin: 'http://localhost:3000' }))).toBe(
      true,
    );
  });
  it('ほかのサイトから・Origin がない・Host が書き換えられた呼び出しは断る', () => {
    expect(isAllowedOrigin(req({ host: '127.0.0.1:3000', origin: 'https://evil.example' }))).toBe(
      false,
    );
    expect(isAllowedOrigin(req({ host: '127.0.0.1:3000' }))).toBe(false);
    expect(
      isAllowedOrigin(req({ host: 'evil.example:3000', origin: 'http://evil.example:3000' })),
    ).toBe(false);
    expect(isAllowedOrigin(req({ host: '127.0.0.1:3000', origin: 'http://127.0.0.1:4000' }))).toBe(
      false,
    );
  });
});

describe('validateKeyShape', () => {
  it('前後の空白を除き、形が違えば null', () => {
    expect(validateKeyShape(` ${KEY}\n`)).toBe(KEY);
    expect(validateKeyShape('short')).toBeNull();
    expect(validateKeyShape('abc def ghi jkl mno pqr stu')).toBeNull();
    expect(validateKeyShape(123)).toBeNull();
  });
});

describe('saveGeminiKey', () => {
  it('同意がなければ保存しない', async () => {
    const { deps, calls } = fake();
    const r = await saveGeminiKey({ key: KEY, consentFreeTier: false }, deps);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: 'consent_required' });
    expect(calls).toEqual([]);
  });

  it('形の違うキーは、Google に送らずに断る', async () => {
    const { deps, calls } = fake();
    const r = await saveGeminiKey({ key: 'short', consentFreeTier: true }, deps);
    expect(r.body).toMatchObject({ code: 'invalid_key' });
    expect(calls).toEqual([]);
  });

  it('Google が断ったキーは保存しない', async () => {
    const { deps, calls } = fake({ google: 400 });
    const r = await saveGeminiKey({ key: KEY, consentFreeTier: true }, deps);
    expect(r.body).toMatchObject({ code: 'key_rejected' });
    expect(calls.some((c) => c.includes('set'))).toBe(false);
  });

  it('Google につながらなければ 502 で、保存しない', async () => {
    const { deps } = fake({ google: 'down' });
    const r = await saveGeminiKey({ key: KEY, consentFreeTier: true }, deps);
    expect(r.status).toBe(502);
    expect(r.body).toMatchObject({ code: 'google_unreachable' });
  });

  it('正しいキーは保管庫に入れ、Gemini に切り替え、同意の日時を残す', async () => {
    const { deps, calls, state, consents } = fake({ model: 'ollama/qwen3.5:9b' });
    const r = await saveGeminiKey({ key: KEY, consentFreeTier: true }, deps);
    expect(r.status).toBe(200);
    expect(calls).toContain('node /repo/scripts/gemini-key.mjs set <キーを標準入力で>');
    expect(calls).toContain('openclaw models set google/gemini-3.5-flash-lite');
    expect(state.model).toBe('google/gemini-3.5-flash-lite');
    expect(consents).toEqual(['2026-12-08T01:00:00.000Z']);
    expect(r.body).toMatchObject({ ready: true, gemini: { linked: true }, active: 'google' });
    // 返す内容にキーを入れない
    expect(JSON.stringify(r.body)).not.toContain(KEY);
  });

  it('上限（429）はキー自体は正しいので保存する', async () => {
    const { deps } = fake({ google: 429 });
    expect((await saveGeminiKey({ key: KEY, consentFreeTier: true }, deps)).status).toBe(200);
  });

  it('保存に失敗したら 500 で、エラーの文にキーを入れない', async () => {
    const { deps } = fake();
    const failing: SetupDeps = {
      ...deps,
      run: async (cmd, args, input) => {
        if (input) throw new Error(`failed with ${input}`);
        return deps.run(cmd, args, input);
      },
    };
    const r = await saveGeminiKey({ key: KEY, consentFreeTier: true }, failing);
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.body)).not.toContain(KEY);
  });
});

describe('switchModel', () => {
  const both = { gemini: { linked: true, via: 'keychain' as const }, tags: ['qwen3.5:9b'] };

  it('つながっているもう一方の AI に切り替え、切り替えた状態を返して覚える', async () => {
    const { deps, calls, state } = fake(both);
    const cache = createStatusCache();
    const r = await switchModel({ provider: 'ollama' }, deps, cache);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ active: 'ollama', model: 'ollama/qwen3.5:9b' });
    expect(state.model).toBe('ollama/qwen3.5:9b');
    expect(calls.filter((c) => c.startsWith('openclaw models set'))).toEqual([
      'openclaw models set ollama/qwen3.5:9b',
    ]);
    // 覚えた状態は切り替えたあとのもの（判定し直さない）
    const before = calls.length;
    expect(await cache.get(deps)).toMatchObject({ active: 'ollama' });
    expect(calls.length).toBe(before);
  });

  it('つながっていない AI には切り替えない（409）', async () => {
    const { deps, calls } = fake({ gemini: { linked: true, via: 'keychain' } });
    const r = await switchModel({ provider: 'ollama' }, deps, createStatusCache());
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'not_linked' });
    expect(calls).not.toContain('openclaw models set ollama/qwen3.5:9b');
  });

  it('AI の種類が違えば 400', async () => {
    const { deps } = fake(both);
    const r = await switchModel({ provider: 'openai' }, deps, createStatusCache());
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: 'invalid_provider' });
  });

  it('OpenClaw の切り替えに失敗したら 500 で、覚えた状態は変えない', async () => {
    const { deps } = fake(both);
    const failing: SetupDeps = {
      ...deps,
      run: async (cmd, args, input) => {
        if (args[0] === 'models' && args[1] === 'set') throw new Error('gateway down');
        return deps.run(cmd, args, input);
      },
    };
    const cache = createStatusCache();
    const r = await switchModel({ provider: 'ollama' }, failing, cache);
    expect(r.status).toBe(500);
    expect(await cache.get(failing)).toMatchObject({ active: 'google' });
  });
});

describe('dataDir', () => {
  it('tools と同じ保存先（JARVIS_DATA_DIR があればそこ）', () => {
    expect(dataDir({ JARVIS_DATA_DIR: '/d' }, 'linux', '/h')).toBe('/d');
    expect(dataDir({}, 'darwin', '/Users/u')).toMatch(
      /Library[\\/]Application Support[\\/]JARVIS$/,
    );
    expect(dataDir({}, 'linux', '/home/u')).toMatch(/\.local[\\/]share[\\/]JARVIS$/);
    expect(dataDir({ XDG_DATA_HOME: '/x' }, 'linux', '/home/u')).toMatch(/^[\\/]x[\\/]JARVIS$/);
  });
});
