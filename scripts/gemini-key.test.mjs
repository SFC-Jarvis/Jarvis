import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildOpenClawPatch,
  detectPlatform,
  installResolver,
  KEY_ID,
  migrate,
  parseQuotaError,
  plaintextKeyFrom,
  probeQuota,
  resolveRequest,
  resolverDir,
  setKey,
  storeCommands,
  summarizeStatus,
  validateKey,
} from './gemini-key.mjs';

const KEY = 'AQ.test_key-0123456789abcdefghijklmnopqrstuvwxyzABCD';

test('OS を見分ける（WSL は /proc/version の microsoft で判断）', () => {
  assert.equal(detectPlatform({ platform: 'darwin' }), 'macos');
  assert.equal(
    detectPlatform({ platform: 'linux', procVersion: 'Linux 6.6 microsoft-standard-WSL2' }),
    'wsl',
  );
  assert.equal(detectPlatform({ platform: 'linux', procVersion: 'Linux 6.8 generic' }), 'linux');
  assert.equal(detectPlatform({ platform: 'win32' }), 'unsupported');
});

test('キーの形を確かめ、空白は前後だけ除く', () => {
  assert.equal(validateKey(`  ${KEY}\n`), KEY);
  assert.throws(() => validateKey(''), /空/);
  assert.throws(() => validateKey('abc def ghi jkl mno pqr'), /使えない文字/);
  assert.throws(() => validateKey('short'), /短すぎ/);
});

test('キーはコマンドの引数に入れず、標準入力で渡す（ps で見えないように）', () => {
  for (const kind of ['macos', 'wsl', 'linux']) {
    const set = storeCommands(kind).set(KEY);
    assert.ok(!set.args.some((a) => a.includes(KEY)), `${kind} の引数にキーがある`);
    assert.ok(set.input.includes(KEY), `${kind} は標準入力でキーを渡す`);
  }
});

test('WSL は Windows の資格情報マネージャー（PasswordVault）を絶対パスの PowerShell で使う', () => {
  const get = storeCommands('wsl').get();
  assert.match(get.cmd, /^\/mnt\/c\/Windows\/System32\/WindowsPowerShell\/v1\.0\/powershell\.exe$/);
  assert.match(get.args.join(' '), /PasswordVault/);
  assert.match(get.args.join(' '), /JARVIS/);
});

test('macOS はキーチェーン、Linux は libsecret（secret-tool）を使う', () => {
  assert.equal(storeCommands('macos').get().cmd, '/usr/bin/security');
  assert.equal(storeCommands('linux').get().cmd, 'secret-tool');
  assert.throws(() => storeCommands('unsupported'), /対応していない/);
});

test('OpenClaw からの問い合わせに、保管庫のキーを返す', () => {
  const res = resolveRequest(
    { protocolVersion: 1, provider: 'jarvis_keychain', ids: [KEY_ID] },
    () => KEY,
  );
  assert.deepEqual(res, { protocolVersion: 1, values: { [KEY_ID]: KEY } });
});

test('知らない ID と、保管庫にキーがないときは NOT_FOUND を返し、値は返さない', () => {
  const res = resolveRequest({ protocolVersion: 1, ids: ['other', KEY_ID] }, () => {
    throw new Error('not found');
  });
  assert.deepEqual(res.values, {});
  assert.deepEqual(res.errors, { other: { code: 'NOT_FOUND' }, [KEY_ID]: { code: 'NOT_FOUND' } });
});

test('OpenClaw の設定は、取ってくるコマンドと google のキーの参照だけで、キーの値は入らない', () => {
  const patch = buildOpenClawPatch({
    nodePath: '/n/bin/node',
    scriptPath: '/r/scripts/gemini-key.mjs',
  });
  assert.deepEqual(patch.secrets.providers.jarvis_keychain, {
    source: 'exec',
    command: '/n/bin/node',
    args: ['/r/scripts/gemini-key.mjs', 'resolve'],
    jsonOnly: true,
    timeoutMs: 20000,
    passEnv: ['HOME', 'PATH', 'DBUS_SESSION_BUS_ADDRESS'],
  });
  assert.deepEqual(patch.models.providers.google.apiKey, {
    source: 'exec',
    provider: 'jarvis_keychain',
    id: KEY_ID,
  });
});

/** 保管庫と openclaw コマンドの代わり。呼ばれた内容を記録する（キーの値は記録に残さない） */
function fake({ stored = null, plaintext = false } = {}) {
  const calls = [];
  const state = { stored, plaintext };
  const run = (cmd, args, input) => {
    const line = [cmd, ...args].join(' ');
    calls.push(input?.includes(KEY) ? `${line} <キーを標準入力で>` : line);
    if (cmd === 'store-set') state.stored = input.trim();
    if (args.join(' ').startsWith('models auth logout')) state.plaintext = false;
    return '';
  };
  const store = {
    get: () => {
      if (!state.stored) throw new Error('not found');
      return state.stored;
    },
    set: (key) => run('store-set', [], `${key}\n`),
  };
  return { run, store, calls, state };
}

const paths = { nodePath: '/n/node', scriptPath: '/r/gemini-key.mjs' };

test('set はキーを保管庫に入れ、設定を書き、Gateway を止めずに secrets reload する', () => {
  const f = fake();
  const r = setKey(KEY, { ...f, ...paths, hasPlaintext: () => false });
  assert.equal(f.state.stored, KEY);
  assert.ok(f.calls.some((c) => c === 'openclaw config patch --stdin'));
  assert.ok(f.calls.includes('openclaw secrets reload'));
  assert.ok(!f.calls.some((c) => c.includes('gateway stop') || c.includes('gateway restart')));
  assert.equal(r.reloaded, true);
});

test('set のとき平文のキーが残っていたら、参照より優先されるので migrate を案内する', () => {
  const f = fake({ plaintext: true });
  const r = setKey(KEY, { ...f, ...paths, hasPlaintext: () => true });
  assert.equal(r.plaintextRemains, true);
});

test('migrate は平文のキーを保管庫に移し、1 回だけ Gateway を止めて平文を消してから起動する', () => {
  const f = fake({ plaintext: true });
  const r = migrate({
    ...f,
    ...paths,
    hasPlaintext: () => f.state.plaintext,
    readPlaintext: () => KEY,
  });
  assert.equal(f.state.stored, KEY);
  assert.equal(f.state.plaintext, false);
  const order = f.calls.filter((c) => c.startsWith('openclaw') || c.startsWith('store-set'));
  assert.deepEqual(order, [
    'store-set <キーを標準入力で>',
    'openclaw config patch --stdin',
    'openclaw gateway stop --force',
    'openclaw models auth logout google:manual --agent jarvis --yes',
    'openclaw gateway start',
  ]);
  assert.equal(r.migrated, true);
});

test('migrate の途中で失敗しても、止めた Gateway は必ず起動し直す', () => {
  const f = fake({ plaintext: true });
  const run = (cmd, args, input) => {
    if (args.join(' ').startsWith('models auth logout')) throw new Error('logout に失敗');
    return f.run(cmd, args, input);
  };
  assert.throws(
    () => migrate({ ...f, run, ...paths, hasPlaintext: () => true, readPlaintext: () => KEY }),
    /logout に失敗/,
  );
  assert.ok(f.calls.includes('openclaw gateway start'));
});

test('平文のキーがなければ、migrate は何もしない', () => {
  const f = fake();
  const r = migrate({ ...f, ...paths, hasPlaintext: () => false, readPlaintext: () => null });
  assert.equal(r.migrated, false);
  assert.deepEqual(f.calls, []);
});

test('paste-api-key の保存（store_json）から、平文の google のキーを取り出す', () => {
  const json = JSON.stringify({
    version: 1,
    profiles: { 'google:manual': { type: 'api_key', provider: 'google', key: KEY } },
  });
  assert.equal(plaintextKeyFrom(json), KEY);
  assert.equal(plaintextKeyFrom(JSON.stringify({ version: 1, profiles: {} })), null);
  assert.equal(
    plaintextKeyFrom(
      JSON.stringify({ profiles: { 'google:manual': { type: 'api_key', keyRef: { id: 'x' } } } }),
    ),
    null,
  );
});

test('読み出し用スクリプトはリポジトリの外に置く（ブランチを替えても読める）', () => {
  assert.equal(
    resolverDir({ platform: 'linux', env: {}, home: '/home/u' }),
    join('/home/u', '.local', 'share', 'jarvis'),
  );
  assert.equal(
    resolverDir({ platform: 'linux', env: { XDG_DATA_HOME: '/x' }, home: '/home/u' }),
    join('/x', 'jarvis'),
  );
  assert.equal(
    resolverDir({ platform: 'darwin', env: {}, home: '/Users/u' }),
    join('/Users/u', 'Library', 'Application Support', 'JARVIS'),
  );
});

test('写したスクリプトは本人だけが読み書きでき、中身は元と同じ', {
  skip: process.platform === 'win32',
}, () => {
  const base = mkdtempSync(join(tmpdir(), 'jarvis-key-'));
  const source = join(base, 'src.mjs');
  writeFileSync(source, '// resolver\n');
  const target = installResolver({ source, dir: join(base, 'data', 'jarvis') });
  assert.equal(readFileSync(target, 'utf8'), '// resolver\n');
  assert.equal(statSync(target).mode & 0o777, 0o600);
  assert.equal(statSync(join(base, 'data', 'jarvis')).mode & 0o777, 0o700);
});

test('status --json: 保管庫にキーがあり参照も設定済み、または平文が残っていれば「つながっている」', () => {
  assert.deepEqual(summarizeStatus({ stored: true, plaintext: false, refConfigured: true }), {
    linked: true,
    via: 'keychain',
    stored: true,
    plaintext: false,
    refConfigured: true,
  });
  // 平文は保管庫より優先されるので、平文があれば平文で動く
  assert.equal(
    summarizeStatus({ stored: true, plaintext: true, refConfigured: true }).via,
    'plaintext',
  );
  assert.equal(
    summarizeStatus({ stored: false, plaintext: true, refConfigured: false }).linked,
    true,
  );
  // 保管庫にあっても参照がなければ OpenClaw は使えない
  assert.deepEqual(
    summarizeStatus({ stored: true, plaintext: false, refConfigured: false }).linked,
    false,
  );
  assert.equal(summarizeStatus({ stored: false, plaintext: false, refConfigured: true }).via, null);
});

/** Google の 429 の本文（無料枠の形） */
function quotaBody(violations, retryDelay) {
  const details = [
    { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations },
    { '@type': 'type.googleapis.com/google.rpc.Help', links: [] },
  ];
  if (retryDelay) details.push({ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay });
  return JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', details } });
}

test('parseQuotaError: 1 分あたりの回数（RPM）と、戻るまでの秒数を読む', () => {
  const body = quotaBody(
    [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier', quotaValue: '15' }],
    '37.2s',
  );
  assert.deepEqual(parseQuotaError(429, body), {
    limited: true,
    limit: 'rpm',
    quotaValue: 15,
    retryDelaySec: 38,
  });
});

test('parseQuotaError: 1 分あたりのトークン数（TPM）', () => {
  const body = quotaBody(
    [{ quotaId: 'GenerateContentInputTokensPerModelPerMinute-FreeTier', quotaValue: '250000' }],
    '12s',
  );
  assert.equal(parseQuotaError(429, body).limit, 'tpm');
  assert.equal(parseQuotaError(429, body).quotaValue, 250000);
});

test('parseQuotaError: 複数に当たったら、戻るのが遅い 1 日の上限（RPD）を選ぶ', () => {
  const body = quotaBody([
    { quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier', quotaValue: '15' },
    { quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', quotaValue: '1000' },
  ]);
  assert.deepEqual(parseQuotaError(429, body), {
    limited: true,
    limit: 'rpd',
    quotaValue: 1000,
    retryDelaySec: null,
  });
});

test('parseQuotaError: 429 でなければ上限ではない。本文が読めなくても 429 なら上限', () => {
  assert.equal(parseQuotaError(200, '{}').limited, false);
  assert.deepEqual(parseQuotaError(429, 'not json'), {
    limited: true,
    limit: 'unknown',
    quotaValue: null,
    retryDelaySec: null,
  });
});

test('probeQuota: 出力 1 トークンの依頼を、キーをヘッダーに入れて 1 回だけ送る', async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, init });
    return new Response(
      quotaBody([{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }], '5s'),
      { status: 429 },
    );
  };
  const r = await probeQuota({ key: 'k'.repeat(30), model: 'gemini-3.5-flash-lite', fetchFn });
  assert.equal(r.limit, 'rpm');
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.doesNotMatch(calls[0].url, /key=/);
  assert.equal(calls[0].init.headers['x-goog-api-key'], 'k'.repeat(30));
  assert.equal(JSON.parse(calls[0].init.body).generationConfig.maxOutputTokens, 1);
});

test('probeQuota: つながらなければ unreachable', async () => {
  const r = await probeQuota({
    key: 'k'.repeat(30),
    model: 'm',
    fetchFn: async () => {
      throw new Error('ENOTFOUND');
    },
  });
  assert.equal(r.unreachable, true);
  assert.equal(r.limited, false);
});
