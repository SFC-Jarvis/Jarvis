#!/usr/bin/env node
// Gemini の API キーを OS の保管庫（macOS のキーチェーン・Windows の資格情報マネージャー・
// Linux の libsecret）に入れ、OpenClaw には「取ってくる方法」だけを設定する。
// OpenClaw は起動時と `openclaw secrets reload` のときに、このスクリプトの resolve を呼んでキーを受け取る。
// キーを入れ替えても Gateway の再起動は要らない。
//
// 使い方:
//   node scripts/gemini-key.mjs set       キーを貼って保管庫に入れる（画面に出さない）→ 設定 → reload
//   node scripts/gemini-key.mjs migrate   paste-api-key で平文で保存したキーを保管庫に移す（1 回だけ）
//   node scripts/gemini-key.mjs status    保管庫・平文・設定の状態を見る（キーは出さない。--json で画面用）
//   node scripts/gemini-key.mjs resolve   OpenClaw が呼ぶ（標準入力で問い合わせ、標準出力で答える）
//   node scripts/gemini-key.mjs quota --json  Gemini の上限に当たっているか・どの上限か・いつ戻るかを調べる
//                                          （画面のサーバーが、上限で返事が来なかったときだけ呼ぶ。キーは出さない）
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KEY_ID = 'gemini-api-key';
const SERVICE = 'JARVIS';
const PROVIDER = 'jarvis_keychain';
const PLAINTEXT_PROFILE = 'google:manual';
const AGENT = 'jarvis';
const POWERSHELL = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';

/** OS を見分ける。WSL は Linux だが、保管庫は Windows 側を使う */
export function detectPlatform({ platform, procVersion = '' }) {
  if (platform === 'darwin') return 'macos';
  if (platform === 'linux') return /microsoft/i.test(procVersion) ? 'wsl' : 'linux';
  return 'unsupported';
}

/** 貼られたキーの形を確かめる（前後の空白・改行だけ除く） */
export function validateKey(raw) {
  const key = String(raw ?? '').trim();
  if (!key) throw new Error('キーが空です');
  if (!/^[A-Za-z0-9._-]+$/.test(key))
    throw new Error('キーに使えない文字が入っています（貼り付けた範囲を確かめてください）');
  if (key.length < 20) throw new Error('キーが短すぎます（全体を貼り付けたか確かめてください）');
  return key;
}

const vaultPrelude =
  '[void][Windows.Security.Credentials.PasswordVault,Windows.Security.Credentials,ContentType=WindowsRuntime];$v=New-Object Windows.Security.Credentials.PasswordVault;';

/**
 * 保管庫を読み書きするコマンド。キーは引数に入れず標準入力で渡す（ps で見えないように）。
 * 返す形: { cmd, args, input? }
 */
export function storeCommands(kind) {
  switch (kind) {
    case 'macos':
      return {
        get: () => ({
          cmd: '/usr/bin/security',
          args: ['find-generic-password', '-s', SERVICE, '-a', KEY_ID, '-w'],
        }),
        // security -i は標準入力からコマンドを読む。キーは validateKey で記号を限っているので引用符は要らない
        set: (key) => ({
          cmd: '/usr/bin/security',
          args: ['-i'],
          input: `add-generic-password -U -s ${SERVICE} -a ${KEY_ID} -w ${key}\n`,
        }),
      };
    case 'wsl':
      return {
        get: () => ({
          cmd: POWERSHELL,
          args: [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            `${vaultPrelude}$c=$v.Retrieve('${SERVICE}','${KEY_ID}');$c.RetrievePassword();[Console]::Out.Write($c.Password)`,
          ],
        }),
        set: (key) => ({
          cmd: POWERSHELL,
          args: [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            `${vaultPrelude}$k=[Console]::In.ReadLine().Trim();try{$v.Remove($v.Retrieve('${SERVICE}','${KEY_ID}'))}catch{};$v.Add((New-Object Windows.Security.Credentials.PasswordCredential('${SERVICE}','${KEY_ID}',$k)))`,
          ],
          input: `${key}\n`,
        }),
      };
    case 'linux':
      return {
        get: () => ({
          cmd: 'secret-tool',
          args: ['lookup', 'service', SERVICE, 'account', KEY_ID],
        }),
        set: (key) => ({
          cmd: 'secret-tool',
          args: [
            'store',
            `--label=${SERVICE} Gemini API key`,
            'service',
            SERVICE,
            'account',
            KEY_ID,
          ],
          input: key,
        }),
      };
    default:
      throw new Error('この OS には対応していない保管庫です（macOS・WSL・Linux に対応）');
  }
}

/** OpenClaw の exec プロトコル（protocolVersion 1）の問い合わせに答える。失敗は NOT_FOUND にする */
export function resolveRequest(request, getKey) {
  const values = {};
  const errors = {};
  for (const id of request?.ids ?? []) {
    if (id !== KEY_ID) {
      errors[id] = { code: 'NOT_FOUND' };
      continue;
    }
    try {
      values[id] = validateKey(getKey());
    } catch {
      // 原因の文には保管庫の情報が入ることがあるので、返さない
      errors[id] = { code: 'NOT_FOUND' };
    }
  }
  return Object.keys(errors).length
    ? { protocolVersion: 1, values, errors }
    : { protocolVersion: 1, values };
}

/**
 * OpenClaw が呼ぶ読み出し用スクリプトの置き場所。リポジトリの中を指すと、
 * ブランチを切り替えてファイルがなくなったときにキーを読めなくなるため、外に置く
 */
export function resolverDir({ platform, env, home }) {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'JARVIS');
  return join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'jarvis');
}

/** 読み出し用スクリプトを置き場所に写す（本人だけが書ける権限）。写した先のパスを返す */
export function installResolver({ source, dir }) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  const target = join(dir, 'gemini-key.mjs');
  copyFileSync(source, target);
  chmodSync(target, 0o600);
  return target;
}

/**
 * 状態をまとめる（画面の判定に使う。キーの値は含めない）。
 * 平文の保存は保管庫より優先されるので、平文があれば平文で動いている
 */
export function summarizeStatus({ stored, plaintext, refConfigured }) {
  const via = plaintext ? 'plaintext' : stored && refConfigured ? 'keychain' : null;
  return { linked: via !== null, via, stored, plaintext, refConfigured };
}

/** OpenClaw に書く設定。キーの値は入れず、取ってくるコマンドと参照だけ */
export function buildOpenClawPatch({ nodePath, scriptPath }) {
  return {
    secrets: {
      providers: {
        [PROVIDER]: {
          source: 'exec',
          command: nodePath,
          args: [scriptPath, 'resolve'],
          jsonOnly: true,
          timeoutMs: 20000,
          // DBUS は Linux の libsecret が使う。WSL・macOS では空のまま
          passEnv: ['HOME', 'PATH', 'DBUS_SESSION_BUS_ADDRESS'],
        },
      },
    },
    models: {
      providers: {
        google: { apiKey: { source: 'exec', provider: PROVIDER, id: KEY_ID } },
      },
    },
  };
}

const writeConfig = ({ run, nodePath, scriptPath }) =>
  run(
    'openclaw',
    ['config', 'patch', '--stdin'],
    JSON.stringify(buildOpenClawPatch({ nodePath, scriptPath })),
  );

/** キーを保管庫に入れ、参照を設定し、Gateway を止めずに読み直させる */
export function setKey(raw, { run, store, nodePath, scriptPath, hasPlaintext }) {
  const key = validateKey(raw);
  store.set(key);
  writeConfig({ run, nodePath, scriptPath });
  run('openclaw', ['secrets', 'reload']);
  return { reloaded: true, plaintextRemains: hasPlaintext() };
}

/**
 * paste-api-key で平文のまま保存したキーを保管庫に移す。
 * 平文の保存は参照より優先されるので消す必要があり、その操作は Gateway を止めないとできない（1 回だけ）
 */
export function migrate({ run, store, nodePath, scriptPath, hasPlaintext, readPlaintext }) {
  if (!hasPlaintext()) return { migrated: false };
  const key = validateKey(readPlaintext());
  store.set(key);
  writeConfig({ run, nodePath, scriptPath });
  run('openclaw', ['gateway', 'stop', '--force']); // スクリプトから止めるには --force が要る
  try {
    run('openclaw', ['models', 'auth', 'logout', PLAINTEXT_PROFILE, '--agent', AGENT, '--yes']);
  } finally {
    run('openclaw', ['gateway', 'start']);
  }
  return { migrated: true };
}

// ---- ここから下は実機で動かす部分（テストでは差し替える） ----

const defaultRun = (cmd, args, input) =>
  execFileSync(cmd, args, {
    encoding: 'utf8',
    input,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    timeout: 60000,
  });

function makeStore(kind, run) {
  const cmds = storeCommands(kind);
  return {
    get: () => {
      const { cmd, args } = cmds.get();
      return run(cmd, args);
    },
    set: (key) => {
      const { cmd, args, input } = cmds.set(key);
      run(cmd, args, input);
    },
  };
}

/** jarvis エージェントの認証情報の保存先（OpenClaw 2026.10 の形） */
const agentDb = () =>
  join(
    process.env.OPENCLAW_STATE_DIR ?? join(homedir(), '.openclaw'),
    'agents',
    AGENT,
    'agent',
    'openclaw-agent.sqlite',
  );

/** auth_profile_store.store_json から、平文で保存された google のキーを取り出す（なければ null） */
export function plaintextKeyFrom(storeJson) {
  const profile = JSON.parse(storeJson).profiles?.[PLAINTEXT_PROFILE];
  return profile?.type === 'api_key' && profile.key ? profile.key : null;
}

/** 平文で保存された google のキーを読む（なければ null）。読むだけで、書き換えない */
async function readPlaintextKey() {
  const file = agentDb();
  if (!existsSync(file)) return null;
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    // 表の形が変わったら（OpenClaw の更新など）黙って「なし」にせず、失敗として知らせる
    const row = db
      .prepare('SELECT store_json FROM auth_profile_store WHERE store_key = ?')
      .get('primary');
    return row ? plaintextKeyFrom(String(row.store_json)) : null;
  } finally {
    db.close();
  }
}

/**
 * Google の上限のエラー（429 RESOURCE_EXHAUSTED）の本文から、どの上限か・いつ戻るかを読む。
 * quotaId の例: GenerateRequestsPerMinutePerProjectPerModel-FreeTier（RPM）、
 * GenerateContentInputTokensPerModelPerMinute-FreeTier（TPM）、GenerateRequestsPerDayPerProjectPerModel-FreeTier（RPD）
 * 返す形: { limited, limit: 'rpm'|'tpm'|'rpd'|'unknown'|null, quotaValue: number|null, retryDelaySec: number|null }
 */
export function parseQuotaError(status, bodyText) {
  if (status !== 429) return { limited: false, limit: null, quotaValue: null, retryDelaySec: null };
  let details = [];
  try {
    details = JSON.parse(bodyText)?.error?.details ?? [];
  } catch {
    // 本文が JSON でなくても、上限に当たったことは分かる
  }
  const typeOf = (d) => String(d?.['@type'] ?? '');
  const violations = details.find((d) => typeOf(d).endsWith('QuotaFailure'))?.violations ?? [];
  // 複数の上限に当たったときは、戻るのが遅いもの（日 → 分のトークン → 分の回数）を先に見る
  const kindOf = (id) => {
    if (/PerDay/i.test(id)) return 'rpd';
    if (/Tokens?.*PerMinute|PerMinute.*Tokens?/i.test(id)) return 'tpm';
    if (/PerMinute/i.test(id)) return 'rpm';
    return 'unknown';
  };
  const order = ['rpd', 'tpm', 'rpm', 'unknown'];
  const found = violations
    .map((v) => ({ limit: kindOf(String(v?.quotaId ?? '')), value: Number(v?.quotaValue) }))
    .sort((a, b) => order.indexOf(a.limit) - order.indexOf(b.limit))[0];
  const delay = String(details.find((d) => typeOf(d).endsWith('RetryInfo'))?.retryDelay ?? '');
  const sec = /^(\d+(?:\.\d+)?)s$/.exec(delay);
  return {
    limited: true,
    limit: found?.limit ?? 'unknown',
    quotaValue: found && Number.isFinite(found.value) ? found.value : null,
    retryDelaySec: sec ? Math.ceil(Number(sec[1])) : null,
  };
}

/**
 * Gemini に最小の依頼（出力 1 トークン）を 1 回送り、上限に当たっているかを調べる。
 * 上限に当たっていなければ、その 1 回は普通に数えられる（だから上限のエラーのあとにだけ呼ぶ）
 */
export async function probeQuota({ key, model, fetchFn = fetch }) {
  try {
    const res = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: '.' }] }],
          generationConfig: { maxOutputTokens: 1 },
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    return parseQuotaError(res.status, await res.text());
  } catch {
    return {
      limited: false,
      limit: null,
      quotaValue: null,
      retryDelaySec: null,
      unreachable: true,
    };
  }
}

/** 平文で保存された google のキーが残っているか（値は返さない。/start の注意に使う） */
export async function hasPlaintextKey() {
  try {
    return (await readPlaintextKey()) !== null;
  } catch {
    return false;
  }
}

/** 画面に出さずにキーを受け取る。パイプで渡されたときは標準入力をそのまま読む */
function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    stdin.setEncoding('utf8');
    if (!stdin.isTTY) {
      let data = '';
      stdin.on('data', (c) => {
        data += c;
      });
      stdin.on('end', () => resolve(data));
      return;
    }
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    let s = '';
    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write(`（${s.trim().length} 文字を受け取りました）\n`);
          resolve(s);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          reject(new Error('中止しました'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') s = s.slice(0, -1);
        else s += ch;
      }
    };
    stdin.on('data', onData);
  });
}

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => {
      data += c;
    });
    process.stdin.on('end', () => resolve(data));
  });
}

function context() {
  const procVersion = existsSync('/proc/version') ? readFileSync('/proc/version', 'utf8') : '';
  const kind = detectPlatform({ platform: process.platform, procVersion });
  return {
    kind,
    run: defaultRun,
    // OpenClaw は exec のコマンドにシンボリックリンクを許さないので、実体のパスを書く
    nodePath: realpathSync(process.execPath),
  };
}

/** set・migrate のとき、読み出し用にこのファイルをリポジトリの外へ写し、そのパスを返す */
function installSelf() {
  return installResolver({
    source: realpathSync(fileURLToPath(import.meta.url)),
    dir: resolverDir({ platform: process.platform, env: process.env, home: homedir() }),
  });
}

function refConfigured(run) {
  try {
    const ref = JSON.parse(
      run('openclaw', ['config', 'get', 'models.providers.google.apiKey', '--json']),
    );
    return ref?.source === 'exec' && ref?.provider === PROVIDER;
  } catch {
    return false;
  }
}

async function main() {
  const command = process.argv[2];
  if (command === 'resolve') {
    // 標準出力は OpenClaw が JSON として読むので、ほかのことは書かない
    let request;
    try {
      request = JSON.parse(await readStdin());
    } catch {
      request = { ids: [] };
    }
    let getKey = () => {
      throw new Error('unsupported');
    };
    try {
      const { kind, run } = context();
      const store = makeStore(kind, run);
      getKey = store.get;
    } catch {
      // 対応していない OS は NOT_FOUND を返す
    }
    process.stdout.write(JSON.stringify(resolveRequest(request, getKey)));
    return;
  }

  const ctx = context();
  const store = makeStore(ctx.kind, ctx.run);
  const plaintext = await readPlaintextKey();
  const hasPlaintext = () => plaintext !== null;

  if (command === 'set') {
    const raw = await promptHidden('Gemini の API キーを貼り付けて Enter（画面には出ません）: ');
    const r = setKey(raw, { ...ctx, scriptPath: installSelf(), store, hasPlaintext });
    console.log('キーを OS の保管庫に入れ、OpenClaw に読み直させました（Gateway は動いたまま）');
    if (r.plaintextRemains)
      console.log(
        '注意: 以前 paste-api-key で入れた平文のキーが残っていて、そちらが優先されます。node scripts/gemini-key.mjs migrate を実行してください',
      );
    return;
  }
  if (command === 'migrate') {
    const r = migrate({
      ...ctx,
      scriptPath: installSelf(),
      store,
      hasPlaintext,
      readPlaintext: () => plaintext,
    });
    console.log(
      r.migrated
        ? '平文のキーを OS の保管庫に移し、平文の保存を消しました（Gateway を 1 回だけ再起動しました）'
        : '平文で保存されたキーはありません。新しく入れるときは node scripts/gemini-key.mjs set',
    );
    return;
  }
  if (command === 'quota') {
    // 画面のサーバーが読む。キーは保管庫から読み、このプロセスの外には出さない
    let key = null;
    try {
      key = validateKey(store.get());
    } catch {
      key = plaintext;
    }
    const model = process.env.JARVIS_GEMINI_MODEL ?? 'gemini-3.5-flash-lite';
    const result = key
      ? await probeQuota({ key, model })
      : { limited: false, limit: null, quotaValue: null, retryDelaySec: null, noKey: true };
    process.stdout.write(JSON.stringify(result));
    return;
  }
  if (command === 'status') {
    let stored = false;
    try {
      validateKey(store.get());
      stored = true;
    } catch {
      // 保管庫にない
    }
    if (process.argv.includes('--json')) {
      // 画面のサーバーが読む（キーの値は出さない）
      process.stdout.write(
        JSON.stringify(
          summarizeStatus({
            stored,
            plaintext: hasPlaintext(),
            refConfigured: refConfigured(ctx.run),
          }),
        ),
      );
      return;
    }
    console.log(`OS の保管庫（${ctx.kind}）: ${stored ? 'キーあり' : 'キーなし'}`);
    console.log(
      `平文の保存（${PLAINTEXT_PROFILE}）: ${hasPlaintext() ? '残っている → migrate を実行' : 'なし'}`,
    );
    console.log(`OpenClaw の参照: ${refConfigured(ctx.run) ? '設定済み' : '未設定 → set を実行'}`);
    return;
  }
  console.log('使い方: node scripts/gemini-key.mjs set | migrate | status | quota --json');
  process.exitCode = 1;
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
)
  main().catch((e) => {
    // 失敗の文にキーは入らない（キーは標準入力でだけ渡している）
    console.error(`失敗しました: ${e.message.split('\n')[0]}`);
    process.exitCode = 1;
  });
