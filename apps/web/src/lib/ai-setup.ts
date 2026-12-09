/**
 * AI（Gemini・Ollama）がつながっているかの判定と、Gemini のキーの保存。
 * サーバー側（Route Handler）からのみ使う。キーはブラウザに返さない・ログに書かない。
 * 仕様: contracts/ai-setup.md
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export type Provider = 'google' | 'ollama';
export type GeminiState = { linked: boolean; via: 'keychain' | 'plaintext' | null };
export type OllamaReason = 'unreachable' | 'model_missing' | 'not_configured';
export type OllamaState = { linked: boolean; reason: OllamaReason | null };
export type SetupStatus = {
  ready: boolean;
  gemini: GeminiState;
  ollama: OllamaState;
  active: Provider | null;
  /** OpenClaw で今選ばれているモデル（例: google/gemini-3.5-flash-lite・ollama/qwen3.5:9b） */
  model: string | null;
  switchedTo: Provider | null;
};
export type SetupError = {
  code:
    | 'consent_required'
    | 'invalid_key'
    | 'key_rejected'
    | 'google_unreachable'
    | 'forbidden'
    | 'save_failed'
    | 'invalid_provider'
    | 'not_linked'
    | 'switch_failed';
  message: string;
};

export type SetupConfig = {
  root: string;
  keyScript: string;
  geminiModel: string;
  ollamaModel: string;
  ollamaUrl: string;
  mock: boolean;
  mockSetup: boolean;
};

export type SetupDeps = {
  /** コマンドを実行して標準出力を返す。input は標準入力（キーはここでだけ渡す） */
  run: (cmd: string, args: string[], input?: string) => Promise<string>;
  fetchFn: typeof fetch;
  config: SetupConfig;
  nodePath: string;
  writeConsent: (at: string) => Promise<void>;
  now: () => Date;
};

export function setupConfig(env: Record<string, string | undefined> = process.env): SetupConfig {
  // 画面のサーバーは apps/web で動くので、リポジトリはその 2 つ上
  const root = env.JARVIS_ROOT ?? resolve(process.cwd(), '..', '..');
  return {
    root,
    keyScript: join(root, 'scripts', 'gemini-key.mjs'),
    geminiModel: `google/${env.JARVIS_GEMINI_MODEL ?? 'gemini-3.5-flash-lite'}`,
    ollamaModel: env.JARVIS_OLLAMA_MODEL ?? 'qwen3.5:9b',
    ollamaUrl: (env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434').replace(/\/+$/, ''),
    mock: env.JARVIS_MOCK === '1',
    mockSetup: env.JARVIS_MOCK_SETUP === '1',
  };
}

/** モックのときの状態。JARVIS_MOCK_SETUP=1 なら案内の画面を出す */
export function mockStatus(config: SetupConfig): SetupStatus {
  return {
    ready: !config.mockSetup,
    gemini: { linked: false, via: null },
    ollama: { linked: false, reason: null },
    active: null,
    model: null,
    switchedTo: null,
  };
}

export function providerOf(model: string | null): Provider | null {
  if (model?.startsWith('google/')) return 'google';
  if (model?.startsWith('ollama/')) return 'ollama';
  return null;
}

/** 選ばれている AI が使えず、もう一方が使えるときだけ、切り替える先を返す */
export function chooseSwitch(
  active: Provider | null,
  geminiLinked: boolean,
  ollamaLinked: boolean,
): Provider | null {
  if (active === 'google') return !geminiLinked && ollamaLinked ? 'ollama' : null;
  if (active === 'ollama') return !ollamaLinked && geminiLinked ? 'google' : null;
  if (geminiLinked) return 'google';
  return ollamaLinked ? 'ollama' : null;
}

async function readGemini(deps: SetupDeps): Promise<GeminiState> {
  try {
    const out = await deps.run(deps.nodePath, [deps.config.keyScript, 'status', '--json']);
    const s = JSON.parse(out) as Partial<GeminiState>;
    return { linked: s.linked === true, via: s.via ?? null };
  } catch (e) {
    console.error(`Gemini のキーの状態を読めませんでした（${(e as Error).name}）`);
    return { linked: false, via: null };
  }
}

async function readOllama(deps: SetupDeps): Promise<OllamaState> {
  const { ollamaUrl, ollamaModel } = deps.config;
  let names: string[];
  try {
    const res = await deps.fetchFn(`${ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(2000) });
    const body = (await res.json()) as { models?: { name?: string }[] };
    names = (body.models ?? []).map((m) => m.name ?? '');
  } catch {
    return { linked: false, reason: 'unreachable' };
  }
  if (!names.some((n) => n === ollamaModel || n === `${ollamaModel}:latest`))
    return { linked: false, reason: 'model_missing' };
  try {
    await deps.run('openclaw', ['config', 'get', 'models.providers.ollama', '--json']);
  } catch {
    return { linked: false, reason: 'not_configured' };
  }
  return { linked: true, reason: null };
}

async function readActiveModel(deps: SetupDeps): Promise<string | null> {
  try {
    const out = await deps.run('openclaw', [
      'config',
      'get',
      'agents.defaults.model.primary',
      '--json',
    ]);
    const v: unknown = JSON.parse(out);
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
}

/** 判定する。選ばれている AI が使えず、もう一方が使えるなら切り替える */
export async function readStatus(deps: SetupDeps): Promise<SetupStatus> {
  const [gemini, ollama, model] = await Promise.all([
    readGemini(deps),
    readOllama(deps),
    readActiveModel(deps),
  ]);
  let active = providerOf(model);
  let current = model;
  const switchedTo = chooseSwitch(active, gemini.linked, ollama.linked);
  if (switchedTo) {
    current = modelFor(switchedTo, deps.config);
    await deps.run('openclaw', ['models', 'set', current]);
    active = switchedTo;
  }
  return {
    ready: gemini.linked || ollama.linked,
    gemini,
    ollama,
    active,
    model: current,
    switchedTo,
  };
}

/** AI の種類ごとに、JARVIS が使うモデル */
export function modelFor(provider: Provider, config: SetupConfig): string {
  return provider === 'google' ? config.geminiModel : `ollama/${config.ollamaModel}`;
}

/** 判定の結果を少しの間だけ覚える（判定には数秒かかるため） */
export function createStatusCache(ttlMs = 30_000, now: () => number = Date.now) {
  let saved: { at: number; value: SetupStatus } | null = null;
  return {
    async get(deps: SetupDeps, refresh = false): Promise<SetupStatus> {
      if (!refresh && saved && now() - saved.at < ttlMs) return saved.value;
      const value = await readStatus(deps);
      saved = { at: now(), value };
      return value;
    },
    /** 切り替えたときなど、判定し直さずに分かっている状態を覚える */
    set(value: SetupStatus) {
      saved = { at: now(), value };
    },
    clear() {
      saved = null;
    },
  };
}

/**
 * JARVIS の画面からの呼び出しかを確かめる。ほかのサイトからの呼び出し（Origin が違う）と、
 * DNS の書き換えで 127.0.0.1 に向けられた呼び出し（Host が違う）を断る
 */
export function isAllowedOrigin(req: Request): boolean {
  const host = req.headers.get('host') ?? '';
  const origin = req.headers.get('origin');
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) return false;
  return origin === `http://${host}`;
}

/** scripts/gemini-key.mjs の validateKey と同じ決まり */
export function validateKeyShape(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim();
  return /^[A-Za-z0-9._-]{20,}$/.test(key) ? key : null;
}

type Result = { status: number; body: SetupStatus | SetupError };
const fail = (status: number, code: SetupError['code'], message: string): Result => ({
  status,
  body: { code, message },
});

async function verifyWithGoogle(
  key: string,
  fetchFn: typeof fetch,
): Promise<'ok' | 'rejected' | 'unreachable'> {
  try {
    const res = await fetchFn('https://generativelanguage.googleapis.com/v1beta/models', {
      headers: { 'x-goog-api-key': key },
      signal: AbortSignal.timeout(10_000),
    });
    // 429 は上限に当たっただけで、キー自体は正しい
    if (res.ok || res.status === 429) return 'ok';
    return res.status >= 500 ? 'unreachable' : 'rejected';
  } catch {
    return 'unreachable';
  }
}

/** Gemini のキーを確かめて OS の保管庫に保存し、使う AI を Gemini にする */
export async function saveGeminiKey(body: unknown, deps: SetupDeps): Promise<Result> {
  const b = (body ?? {}) as { key?: unknown; consentFreeTier?: unknown };
  if (b.consentFreeTier !== true)
    return fail(400, 'consent_required', '無料枠の扱いへの同意が必要です');
  const key = validateKeyShape(b.key);
  if (!key)
    return fail(400, 'invalid_key', 'キーの形が違います。全体を貼り付けたか確かめてください');

  const verified = await verifyWithGoogle(key, deps.fetchFn);
  if (verified === 'rejected')
    return fail(
      400,
      'key_rejected',
      'Google がこのキーを受け付けませんでした。作り直したキーを貼ってください',
    );
  if (verified === 'unreachable')
    return fail(
      502,
      'google_unreachable',
      'Google につながりませんでした。インターネットの接続を確かめてください',
    );

  try {
    await deps.run(deps.nodePath, [deps.config.keyScript, 'set'], `${key}\n`);
    await deps.run('openclaw', ['models', 'set', deps.config.geminiModel]);
    await deps.writeConsent(deps.now().toISOString());
  } catch (e) {
    // 失敗の文にキーが入ることがあるので、種類だけを書く
    console.error(`Gemini のキーを保存できませんでした（${(e as Error).name}）`);
    return fail(500, 'save_failed', 'キーを保存できませんでした');
  }
  return { status: 200, body: await readStatus(deps) };
}

/**
 * 使う AI を利用者が切り替える（ヘッダーのモデルの札から）。つながっている AI にだけ切り替えられる。
 * 判定には数秒かかるので、覚えている状態（なければ判定）を使い、切り替えた結果を覚え直す
 */
export async function switchModel(
  body: unknown,
  deps: SetupDeps,
  cache: ReturnType<typeof createStatusCache>,
): Promise<Result> {
  const provider = (body as { provider?: unknown } | null)?.provider;
  if (provider !== 'google' && provider !== 'ollama')
    return fail(400, 'invalid_provider', '切り替える AI を選んでください');
  const status = await cache.get(deps);
  const linked = provider === 'google' ? status.gemini.linked : status.ollama.linked;
  if (!linked)
    return fail(
      409,
      'not_linked',
      `${provider === 'google' ? 'Gemini' : 'Ollama'} はまだつながっていません。AI 接続手順書の手順でつないでください`,
    );
  const target = modelFor(provider, deps.config);
  try {
    await deps.run('openclaw', ['models', 'set', target]);
  } catch (e) {
    console.error(`使う AI を切り替えられませんでした（${(e as Error).name}）`);
    return fail(500, 'switch_failed', '使う AI を切り替えられませんでした');
  }
  const next: SetupStatus = { ...status, active: provider, model: target, switchedTo: null };
  cache.set(next);
  return { status: 200, body: next };
}

/** データの保存先（services/tools の config.py と同じ決まり） */
export function dataDir(
  env: Record<string, string | undefined>,
  platform: string = process.platform,
  home: string = homedir(),
): string {
  if (env.JARVIS_DATA_DIR) return env.JARVIS_DATA_DIR;
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'JARVIS');
  return join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'JARVIS');
}

async function writeConsentFile(at: string): Promise<void> {
  const dir = dataDir(process.env);
  const file = join(dir, 'settings.json');
  let current: Record<string, unknown> = {};
  try {
    current = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  } catch {
    // まだない
  }
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(file, JSON.stringify({ ...current, geminiFreeTierConsentAt: at }, null, 2), {
    mode: 0o600,
  });
}

function runCommand(cmd: string, args: string[], input?: string): Promise<string> {
  return new Promise((ok, ng) => {
    const child = execFile(cmd, args, { encoding: 'utf8', timeout: 60_000 }, (err, stdout) =>
      err ? ng(err) : ok(stdout),
    );
    child.stdin?.end(input ?? '');
  });
}

export function defaultDeps(): SetupDeps {
  return {
    run: runCommand,
    fetchFn: fetch,
    config: setupConfig(),
    nodePath: process.execPath,
    writeConsent: writeConsentFile,
    now: () => new Date(),
  };
}

/** 画面のサーバー全体で共有する判定の結果（キーを保存したら捨てる） */
export const statusCache = createStatusCache();
