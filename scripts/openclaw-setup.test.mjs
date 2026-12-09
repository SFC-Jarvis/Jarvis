import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildPatch,
  geminiKeyNotice,
  hasLegacyHeartbeat,
  planProactive,
  planSettings,
  runSetup,
} from './openclaw-setup.mjs';

/** 手順 6・7 をすべて入れ終えた状態の設定 */
const DONE = {
  tools: {
    profile: 'full',
    exec: { mode: 'deny' },
    fs: { workspaceOnly: true },
    elevated: { enabled: false },
    deny: [
      'group:web',
      'browser',
      'group:messaging',
      'group:ui',
      'group:nodes',
      'group:automation',
      'write',
      'edit',
      'apply_patch',
    ],
    toolSearch: false,
  },
  browser: { enabled: false },
  discovery: { mdns: { mode: 'off' } },
  plugins: { entries: { bonjour: { enabled: false } } },
  agents: {
    entries: {
      jarvis: {
        thinkingDefault: 'off',
        reasoningDefault: 'off',
        heartbeat: { every: '0m' },
        tools: { codeMode: false, allow: ['read', 'bundle-mcp'] },
        skills: [],
      },
    },
  },
  mcp: {
    servers: { jarvis: { url: 'http://127.0.0.1:8700/mcp/', transport: 'streamable-http' } },
  },
};

/** onboard した直後（何も入れていない）の設定 */
const FRESH = {
  tools: { profile: 'full' },
  agents: { entries: { jarvis: { name: 'jarvis' } } },
};

test('すべて入れ終えていれば、変更はない', () => {
  const plan = planSettings(DONE);
  assert.deepEqual(plan.changes, []);
  assert.equal(plan.needsRestart, false);
});

test('onboard の直後なら、安全設定と jarvis の設定をすべて入れる', () => {
  const plan = planSettings(FRESH);
  const paths = plan.changes.map((c) => c.path);
  assert.ok(paths.includes('tools.exec.mode'));
  assert.ok(paths.includes('tools.fs.workspaceOnly'));
  assert.ok(paths.includes('discovery.mdns.mode'));
  assert.ok(paths.includes('plugins.entries.bonjour.enabled'));
  assert.ok(paths.includes('agents.entries.jarvis.heartbeat.every'));
  assert.equal(plan.needsRestart, true);
});

test('tools.deny は、もとからある項目を残して足りない分だけ足す', () => {
  const plan = planSettings({ ...DONE, tools: { ...DONE.tools, deny: ['canvas', 'browser'] } });
  const deny = plan.changes.find((c) => c.path === 'tools.deny');
  assert.deepEqual(deny.to, [
    'canvas',
    'browser',
    'group:web',
    'group:messaging',
    'group:ui',
    'group:nodes',
    'group:automation',
    'write',
    'edit',
    'apply_patch',
  ]);
});

test('返事の代わりにメッセージや画面の部品を送る道具・端末の操作・自動実行の道具も止める', () => {
  const plan = planSettings({ ...DONE, tools: { ...DONE.tools, deny: ['group:web', 'browser'] } });
  const deny = plan.changes.find((c) => c.path === 'tools.deny');
  for (const group of ['group:messaging', 'group:ui', 'group:nodes', 'group:automation']) {
    assert.ok(deny.to.includes(group), `${group} が tools.deny にない`);
  }
});

test('ファイルを書く道具（write・edit・apply_patch）も止め、読む道具は残す', () => {
  const plan = planSettings({ ...DONE, tools: { ...DONE.tools, deny: ['group:web', 'browser'] } });
  const deny = plan.changes.find((c) => c.path === 'tools.deny');
  for (const tool of ['write', 'edit', 'apply_patch']) {
    assert.ok(deny.to.includes(tool), `${tool} が tools.deny にない`);
  }
  assert.ok(!deny.to.includes('read'));
  assert.ok(!deny.to.includes('group:fs'));
});

test('ブラウザの設定を変えるときだけ、Gateway の再起動が要る', () => {
  const onlyMdns = planSettings({ ...DONE, discovery: {} });
  assert.equal(onlyMdns.needsRestart, false);
  const browser = planSettings({ ...DONE, browser: {} });
  assert.equal(browser.needsRestart, true);
});

test('jarvis エージェントがなければ、エージェントの設定は飛ばして知らせる', () => {
  const plan = planSettings({ ...DONE, agents: { entries: { main: {} } } });
  assert.equal(plan.agentMissing, true);
  assert.equal(
    plan.changes.some((c) => c.path.startsWith('agents.')),
    false,
  );
});

test('タスク・予定ツール（MCP）が登録されていなければ、127.0.0.1:8700 を登録する', () => {
  const plan = planSettings({ ...DONE, mcp: undefined });
  const mcp = plan.changes.find((c) => c.path === 'mcp.servers.jarvis.url');
  assert.equal(mcp.to, 'http://127.0.0.1:8700/mcp/');
  const transport = plan.changes.find((c) => c.path === 'mcp.servers.jarvis.transport');
  assert.equal(transport.to, 'streamable-http');
  assert.equal(plan.needsMcpReload, true);
  assert.equal(plan.needsRestart, false);
});

test('ほかの MCP サーバーと、jarvis に足した項目はそのまま残す', () => {
  const plan = planSettings({
    ...DONE,
    mcp: {
      servers: {
        docs: { url: 'https://example.com/mcp' },
        jarvis: { ...DONE.mcp.servers.jarvis, timeout: 30 },
      },
    },
  });
  assert.deepEqual(plan.changes, []);
  assert.equal(plan.needsMcpReload, false);
});

test('URL が違っていれば直す', () => {
  const plan = planSettings({
    ...DONE,
    mcp: { servers: { jarvis: { url: 'http://0.0.0.0:9999/mcp/', transport: 'sse' } } },
  });
  assert.deepEqual(
    plan.changes.map((c) => c.path),
    ['mcp.servers.jarvis.url', 'mcp.servers.jarvis.transport'],
  );
});

test('Gemini で遅くならないよう、code mode と Tool Search を止め、道具を jarvis の MCP と read に絞る', () => {
  const plan = planSettings(FRESH);
  const to = Object.fromEntries(plan.changes.map((c) => [c.path, c.to]));
  assert.equal(to['tools.toolSearch'], false);
  assert.equal(to['agents.entries.jarvis.tools.codeMode'], false);
  assert.deepEqual(to['agents.entries.jarvis.tools.allow'], ['read', 'bundle-mcp']);
  assert.deepEqual(to['agents.entries.jarvis.skills'], []);
});

test('道具を絞っても、安全のための tools.deny はそのまま残す', () => {
  const plan = planSettings(FRESH);
  const deny = plan.changes.find((c) => c.path === 'tools.deny');
  assert.ok(deny.to.includes('group:web'));
  assert.ok(deny.to.includes('write'));
});

test('Gemini がつながっていなければ、モデルの設定は入れない', () => {
  const plan = planSettings(DONE);
  assert.equal(
    plan.changes.some((c) => c.path.startsWith('models.')),
    false,
  );
});

test('Gemini がつながっていれば、1 回に送る量を 22 万トークンまでにする（TPM を 1 通で超えない）', () => {
  const plan = planSettings({ ...DONE, models: { providers: { google: { apiKey: 'x' } } } });
  const c = plan.changes.find((x) => x.path === 'models.providers.google.models');
  assert.deepEqual(c.to, [
    { name: 'Gemini 3.5 Flash Lite', id: 'gemini-3.5-flash-lite', contextTokens: 220000 },
  ]);
  // patch は google のほかの項目（キーなど）に触れない
  assert.deepEqual(buildPatch([c]), { models: { providers: { google: { models: c.to } } } });
});

test('ほかのモデルと、足した項目は残して上限だけ直す。入れ終えていれば変えない', () => {
  const other = { id: 'gemini-3.5-pro', name: 'Pro' };
  const plan = planSettings({
    ...DONE,
    models: {
      providers: {
        google: {
          models: [
            other,
            { id: 'gemini-3.5-flash-lite', name: '自分の名前', contextTokens: 1048576 },
          ],
        },
      },
    },
  });
  const c = plan.changes.find((x) => x.path === 'models.providers.google.models');
  assert.deepEqual(c.to, [
    other,
    { name: '自分の名前', id: 'gemini-3.5-flash-lite', contextTokens: 220000 },
  ]);
  const done = planSettings({ ...DONE, models: { providers: { google: { models: c.to } } } });
  assert.deepEqual(done.changes, []);
  // OpenClaw が既定の項目を足したあとでも、入れ終えたとみなす
  const filled = c.to.map((m) => ({ ...m, input: ['text', 'image'], contextWindow: 1048576 }));
  const again = planSettings({ ...DONE, models: { providers: { google: { models: filled } } } });
  assert.deepEqual(again.changes, []);
});

test('変更の一覧から、1 回で書き込む patch を作る', () => {
  const patch = buildPatch([
    { path: 'tools.exec.mode', to: 'deny' },
    { path: 'tools.fs.workspaceOnly', to: true },
    { path: 'agents.entries.jarvis.heartbeat.every', to: '0m' },
  ]);
  assert.deepEqual(patch, {
    tools: { exec: { mode: 'deny' }, fs: { workspaceOnly: true } },
    agents: { entries: { jarvis: { heartbeat: { every: '0m' } } } },
  });
});

/** openclaw コマンドの代わり。呼ばれた内容を記録する */
function fakeOpenclaw(
  config,
  { installed = true, version = '2026.10.10', jobs = undefined, rejectHeartbeat = false } = {},
) {
  const calls = [];
  const run = (cmd, args, input) => {
    calls.push({ cmd, args, input });
    if (!installed) throw new Error('openclaw: command not found');
    if (args[0] === '--version') return `OpenClaw ${version} (abc1234)\n`;
    if (args[0] === 'automations' && args[1] === 'list') {
      if (jobs === undefined) throw new Error('unknown command');
      return JSON.stringify({ jobs });
    }
    // 2026.11 以降の OpenClaw は heartbeat のキーを拒否し、patch 全体が失敗する
    if (args[1] === 'patch' && rejectHeartbeat && input.includes('"heartbeat"')) {
      throw new Error('agents.entries.jarvis: Unrecognized key: "heartbeat"');
    }
    if (args[0] === 'config' && args[1] === 'get') {
      const v = config[args[2]];
      if (v === undefined) throw new Error('unset');
      return JSON.stringify(v);
    }
    return '';
  };
  return { run, calls };
}

const noPersona = () => ({ copied: [], kept: [], removedBootstrap: false, backupDir: null });

test('OpenClaw が入っていなければ、何もせずに飛ばす', () => {
  const { run, calls } = fakeOpenclaw({}, { installed: false });
  const r = runSetup({ run, installPersona: noPersona });
  assert.equal(r.skipped, true);
  assert.equal(calls.length, 1);
});

test('足りない設定は patch 1 回で入れ、ブラウザを変えたら Gateway を再起動する', () => {
  const { run, calls } = fakeOpenclaw(FRESH);
  const r = runSetup({ run, installPersona: noPersona });
  const patchCalls = calls.filter((c) => c.args[1] === 'patch');
  assert.equal(patchCalls.length, 1);
  assert.deepEqual(patchCalls[0].args, ['config', 'patch', '--stdin']);
  assert.equal(JSON.parse(patchCalls[0].input).tools.exec.mode, 'deny');
  assert.ok(calls.some((c) => c.args.join(' ') === 'gateway restart'));
  assert.ok(r.changes.length > 0);
});

test('MCP を登録したら、次の会話から使えるよう mcp reload を呼ぶ', () => {
  const { run, calls } = fakeOpenclaw({ ...DONE, mcp: undefined });
  const r = runSetup({ run, installPersona: noPersona });
  const patch = JSON.parse(calls.find((c) => c.args[1] === 'patch').input);
  assert.deepEqual(patch.mcp.servers.jarvis, {
    url: 'http://127.0.0.1:8700/mcp/',
    transport: 'streamable-http',
  });
  assert.ok(calls.some((c) => c.args.join(' ') === 'mcp reload'));
  assert.equal(r.mcpReloaded, true);
  assert.equal(
    calls.some((c) => c.args[0] === 'gateway'),
    false,
  );
});

test('すべて入れ終えていれば、書き込みも再起動もしない', () => {
  const { run, calls } = fakeOpenclaw(DONE);
  const r = runSetup({ run, installPersona: noPersona });
  assert.equal(
    calls.some((c) => c.args[1] === 'patch' || c.args[0] === 'gateway'),
    false,
  );
  assert.deepEqual(r.changes, []);
});

test('--check のときは、変更の一覧を出すだけで書き込まない', () => {
  const { run, calls } = fakeOpenclaw(FRESH);
  let personaCalled = false;
  const r = runSetup({
    run,
    check: true,
    installPersona: () => {
      personaCalled = true;
      return noPersona();
    },
  });
  assert.equal(
    calls.some((c) => c.args[1] === 'patch'),
    false,
  );
  assert.equal(personaCalled, false);
  assert.ok(r.changes.length > 0);
});

test('Gemini のキーが平文のままなら、OS の保管庫に移すよう知らせる', () => {
  assert.match(geminiKeyNotice(true), /node scripts\/gemini-key\.mjs migrate/);
  assert.equal(geminiKeyNotice(false), null);
});

// OpenClaw 2026.11 以降は Heartbeat の設定がなくなり、「Proactive check」という普通の自動実行になった（B の報告・PR #33）
const proactive = (agent, enabled = true) => ({
  id: `id-${agent}`,
  name: `Proactive check (${agent})`,
  enabled,
});
const NEW_DONE = {
  ...DONE,
  agents: {
    entries: {
      jarvis: { ...DONE.agents.entries.jarvis, heartbeat: undefined },
    },
  },
};

test('版の番号から、Heartbeat の設定がある古い OpenClaw かを決める', () => {
  assert.equal(hasLegacyHeartbeat('OpenClaw 2026.10.10 (7dc3350)'), true);
  assert.equal(hasLegacyHeartbeat('OpenClaw 2026.10.35 (abc)'), true);
  assert.equal(hasLegacyHeartbeat('OpenClaw 2026.11.13 (abc)'), false);
  assert.equal(hasLegacyHeartbeat('OpenClaw 2026.12.6 (abc)'), false);
  assert.equal(hasLegacyHeartbeat('OpenClaw 2027.1.1 (abc)'), false);
});

test('自動実行の一覧に Proactive check があれば、版の番号によらず新しい OpenClaw として扱う', () => {
  assert.equal(hasLegacyHeartbeat('OpenClaw 2026.10.10', [proactive('jarvis')]), false);
  assert.equal(
    hasLegacyHeartbeat('OpenClaw 2026.12.6', [
      { id: 'h', name: 'Heartbeat (jarvis)', enabled: true },
    ]),
    true,
  );
});

test('新しい OpenClaw では、Heartbeat の設定を入れない', () => {
  const plan = planSettings(FRESH, { legacyHeartbeat: false });
  assert.equal(
    plan.changes.some((c) => c.path.includes('heartbeat')),
    false,
  );
  assert.ok(plan.changes.some((c) => c.path === 'agents.entries.jarvis.thinkingDefault'));
});

test('有効な Proactive check は、どのエージェントのものも止める（止めてあるもの・ほかの自動実行はそのまま）', () => {
  const jobs = [
    proactive('jarvis'),
    proactive('main'),
    proactive('old', false),
    { id: 'm', name: 'Memory Dreaming Promotion', enabled: true },
  ];
  assert.deepEqual(
    planProactive(jobs).map((j) => j.id),
    ['id-jarvis', 'id-main'],
  );
});

test('OpenClaw 2026.11.13 では、heartbeat なしで設定を入れ、Proactive check を止める', () => {
  const { run, calls } = fakeOpenclaw(FRESH, {
    version: '2026.11.13',
    jobs: [proactive('jarvis'), proactive('main')],
    rejectHeartbeat: true,
  });
  const r = runSetup({ run, installPersona: noPersona });
  const patch = calls.find((c) => c.args[1] === 'patch');
  assert.equal(patch.input.includes('heartbeat'), false);
  assert.equal(JSON.parse(patch.input).tools.exec.mode, 'deny');
  const disabled = calls.filter((c) => c.args[0] === 'automations' && c.args[1] === 'disable');
  assert.deepEqual(
    disabled.map((c) => c.args[2]),
    ['id-jarvis', 'id-main'],
  );
  assert.deepEqual(r.disabledJobs, ['Proactive check (jarvis)', 'Proactive check (main)']);
});

test('Proactive check を止め終えていれば、何も書き込まない', () => {
  const { run, calls } = fakeOpenclaw(NEW_DONE, {
    version: '2026.11.13',
    jobs: [proactive('jarvis', false)],
  });
  const r = runSetup({ run, installPersona: noPersona });
  assert.equal(
    calls.some((c) => c.args[1] === 'patch' || c.args[1] === 'disable'),
    false,
  );
  assert.deepEqual(r.changes, []);
  assert.deepEqual(r.disabledJobs, []);
});

test('--check のときは、止める Proactive check を一覧に出すだけで止めない', () => {
  const { run, calls } = fakeOpenclaw(NEW_DONE, {
    version: '2026.11.13',
    jobs: [proactive('jarvis')],
  });
  const r = runSetup({ run, check: true, installPersona: noPersona });
  assert.equal(
    calls.some((c) => c.args[1] === 'disable'),
    false,
  );
  assert.deepEqual(r.disabledJobs, ['Proactive check (jarvis)']);
});
