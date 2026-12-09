#!/usr/bin/env node
// OpenClaw に JARVIS の安全設定・人格・タスクと予定のツール（MCP）を入れる（openclaw/README.md の手順 6〜8）。
// /start と /sync が自動で実行する。何度実行しても、足りない分だけを入れる。
// 使い方: node scripts/openclaw-setup.mjs [--check]
//   --check  変更の一覧を出すだけで、書き込まない
//   OpenClaw が入っていない PC では、何もせずに終わる
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasPlaintextKey } from './gemini-key.mjs';
import { installPersona as defaultInstallPersona, resolveWorkspace } from './openclaw-persona.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** どの PC でもそろえる設定（手順 6）。値が違えば入れる */
const GLOBAL = [
  ['tools.exec.mode', 'deny'], // コマンドを実行しない
  ['tools.fs.workspaceOnly', true], // ファイルの読み書きは workspace の中だけ
  ['tools.elevated.enabled', false], // 強い権限での実行を止める
  ['browser.enabled', false], // ブラウザの操作を止める（反映には再起動が要る）
  ['discovery.mdns.mode', 'off'], // 同じネットワークに知らせない
  ['plugins.entries.bonjour.enabled', false],
  // 道具を検索して呼ぶ仕組みを止め、jarvis のツールを直接見せる（INT-5-1。全体にしか置けない設定）
  ['tools.toolSearch', false],
];
/** tools.deny に必ず入れる項目（もとからある項目は残す） */
// group:messaging（message）・group:ui（canvas・show_widget など）: 返事の本文の代わりに、
//   画面が扱えない形（[embed]・MESSAGE:）で送ろうとする。表と図は返事の Markdown で返す
// group:nodes（端末の操作）・group:automation（cron・gateway の設定変更）: JARVIS では使わない
// write・edit・apply_patch: 図を返事に書かずにファイルへ保存してしまうため（小さいモデルは指示を守りきれない）。
//   読む道具（read）は残す。会話をまたぐ記憶の書き方は INT-6-2 で決める
const REQUIRED_DENY = [
  'group:web',
  'browser',
  'group:messaging',
  'group:ui',
  'group:nodes',
  'group:automation',
  'write',
  'edit',
  'apply_patch',
];
/** jarvis エージェントの設定（手順 6・7） */
const AGENT = [
  ['agents.entries.jarvis.thinkingDefault', 'off'], // 考える途中の文を返事に出さない
  ['agents.entries.jarvis.reasoningDefault', 'off'],
  // Gemini で遅くならないように（INT-5-1 の評価: 1 問 42〜49 秒 → 9〜17 秒）
  // - codeMode: Gemini では既定で「道具を呼ぶプログラムを書く」方式になり、1 問で AI を 8 回ほど呼んでいた
  // - allow: 道具を jarvis の MCP と read に絞り、毎回送る量を減らす（tools.deny が優先されるので安全設定は緩まない）
  // - skills: スキルの一覧（約 7,500 字）を送らない
  ['agents.entries.jarvis.tools.codeMode', false],
  ['agents.entries.jarvis.tools.allow', ['read', 'bundle-mcp']],
  ['agents.entries.jarvis.skills', []],
];
/**
 * AI が 30 分ごとに自分で動く Heartbeat を止める（先回りは JARVIS のコードで行う。INT-4-3）。
 * 2026.10 までの OpenClaw だけにある設定。2026.11 以降は heartbeat のキーが拒否され、patch 全体が失敗する（B の報告）。
 * 新しい OpenClaw では、代わりに「Proactive check」の自動実行を止める（planProactive）
 */
const LEGACY_HEARTBEAT = ['agents.entries.jarvis.heartbeat.every', '0m'];
/** 新しい OpenClaw で、エージェントごとに作られる自動実行（Heartbeat の後継）の名前 */
const PROACTIVE_PREFIX = 'Proactive check (';
/** タスク・予定ツール（MCP。services/tools）の登録（INT-5-1）。jarvis に足した項目（timeout など）は残す */
const MCP = [
  ['mcp.servers.jarvis.url', 'http://127.0.0.1:8700/mcp/'],
  ['mcp.servers.jarvis.transport', 'streamable-http'],
];
/**
 * Gemini のモデルの設定（Gemini がつながっているときだけ）。
 * contextTokens: 1 回に送る量の上限。無料枠の 1 分あたりのトークン数（TPM）を、1 通で超えないようにする
 */
const GEMINI_MODEL = {
  id: 'gemini-3.5-flash-lite',
  name: 'Gemini 3.5 Flash Lite',
  contextTokens: 220000,
};
/** 変えたら Gateway の再起動が要る設定 */
const NEEDS_RESTART = new Set(['browser.enabled']);
/** config get で読む設定のまとまり */
const SECTIONS = ['tools', 'browser', 'discovery', 'plugins', 'agents', 'mcp', 'models'];

const getPath = (obj, path) =>
  path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** 今の設定と、そろえたい設定を比べて、変える項目を決める */
export function planSettings(current, { legacyHeartbeat = true } = {}) {
  const changes = [];
  for (const [path, to] of [...GLOBAL, ...MCP]) {
    const from = getPath(current, path);
    if (!same(from, to)) changes.push({ path, from, to });
  }
  const deny = getPath(current, 'tools.deny') ?? [];
  const missing = REQUIRED_DENY.filter((d) => !deny.includes(d));
  if (missing.length) changes.push({ path: 'tools.deny', from: deny, to: [...deny, ...missing] });

  const agentMissing = getPath(current, 'agents.entries.jarvis') === undefined;
  if (!agentMissing) {
    const agent = legacyHeartbeat ? [...AGENT, LEGACY_HEARTBEAT] : AGENT;
    for (const [path, to] of agent) {
      const from = getPath(current, path);
      if (!same(from, to)) changes.push({ path, from, to });
    }
  }
  const gemini = planGeminiModel(getPath(current, 'models.providers.google'));
  if (gemini) changes.push(gemini);
  return {
    changes,
    agentMissing,
    needsRestart: changes.some((c) => NEEDS_RESTART.has(c.path)),
    needsMcpReload: changes.some((c) => c.path.startsWith('mcp.')),
  };
}

/**
 * Gemini のモデルに送る量の上限を入れる。ほかのモデルと、このモデルに足した項目は残す
 * （config patch は配列を丸ごと置き換えるので、一覧ごと渡す）
 */
function planGeminiModel(google) {
  if (!google) return null;
  const models = Array.isArray(google.models) ? google.models : [];
  const i = models.findIndex((m) => m?.id === GEMINI_MODEL.id);
  const entry = {
    name: GEMINI_MODEL.name,
    ...(i >= 0 ? models[i] : {}),
    id: GEMINI_MODEL.id,
    contextTokens: GEMINI_MODEL.contextTokens,
  };
  // OpenClaw は書き込むときに既定の項目（input・cost など）を足すので、入れた項目だけを比べる
  const prev = i >= 0 ? models[i] : null;
  if (prev && prev.name !== undefined && prev.contextTokens === GEMINI_MODEL.contextTokens)
    return null;
  const to = i >= 0 ? models.map((m, j) => (j === i ? entry : m)) : [...models, entry];
  return { path: 'models.providers.google.models', from: models, to };
}

/**
 * Heartbeat の設定がある古い OpenClaw（2026.10 まで）か。
 * 自動実行の一覧に手がかり（Proactive check / Heartbeat の名前）があればそれを優先し、なければ版の番号で決める
 */
export function hasLegacyHeartbeat(versionText, jobs = []) {
  if (jobs.some((j) => j.name?.startsWith(PROACTIVE_PREFIX))) return false;
  if (jobs.some((j) => j.name?.startsWith('Heartbeat ('))) return true;
  const m = /(\d{4})\.(\d+)\.\d+/.exec(versionText);
  if (!m) return false;
  const [year, month] = [Number(m[1]), Number(m[2])];
  return year < 2026 || (year === 2026 && month < 11);
}

/** 止める自動実行（有効な Proactive check。jarvis のほか、onboard の名残の main なども） */
export function planProactive(jobs) {
  return jobs.filter((j) => j.enabled && j.name?.startsWith(PROACTIVE_PREFIX));
}

/** 変更の一覧を、config patch に渡す 1 つのオブジェクトにする */
export function buildPatch(changes) {
  const patch = {};
  for (const { path, to } of changes) {
    const keys = path.split('.');
    let o = patch;
    for (const k of keys.slice(0, -1)) {
      o[k] ??= {};
      o = o[k];
    }
    o[keys.at(-1)] = to;
  }
  return patch;
}

const defaultRun = (cmd, args, input) =>
  execFileSync(cmd, args, {
    encoding: 'utf8',
    input,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  });

/** 自動実行の一覧。読めない（古い OpenClaw など）ときは空 */
function readJobs(run) {
  try {
    return JSON.parse(run('openclaw', ['automations', 'list', '--all', '--json'])).jobs ?? [];
  } catch {
    return [];
  }
}

function readSections(run) {
  const current = {};
  for (const s of SECTIONS) {
    try {
      current[s] = JSON.parse(run('openclaw', ['config', 'get', s, '--json']));
    } catch {
      // 未設定のまとまりは空として扱う
    }
  }
  return current;
}

export function runSetup({
  run = defaultRun,
  check = false,
  installPersona = defaultInstallPersona,
} = {}) {
  let version;
  try {
    version = run('openclaw', ['--version']);
  } catch {
    return { skipped: true, changes: [] };
  }
  const jobs = readJobs(run);
  const plan = planSettings(readSections(run), {
    legacyHeartbeat: hasLegacyHeartbeat(version, jobs),
  });
  const toDisable = planProactive(jobs);
  const disabledJobs = toDisable.map((j) => j.name);
  if (check)
    return {
      skipped: false,
      ...plan,
      disabledJobs,
      persona: null,
      restarted: false,
      mcpReloaded: false,
    };

  if (plan.changes.length) {
    run('openclaw', ['config', 'patch', '--stdin'], JSON.stringify(buildPatch(plan.changes)));
  }
  for (const job of toDisable) run('openclaw', ['automations', 'disable', job.id]);
  let restarted = false;
  if (plan.needsRestart) {
    run('openclaw', ['gateway', 'restart']);
    restarted = true;
  }
  // 再起動しないときは、MCP の接続を作り直して次の会話から新しい設定を使う
  let mcpReloaded = false;
  if (plan.needsMcpReload && !restarted) {
    run('openclaw', ['mcp', 'reload']);
    mcpReloaded = true;
  }
  const persona = installPersona({
    sourceDir: join(root, 'openclaw', 'agents', 'jarvis'),
    workspaceDir: resolveWorkspace({ run }),
  });
  return { skipped: false, ...plan, disabledJobs, persona, restarted, mcpReloaded };
}

/** Gemini のキーが平文のまま（paste-api-key・onboard で入れた）なら、移すよう知らせる文 */
export function geminiKeyNotice(plaintext) {
  return plaintext
    ? '  注意: Gemini のキーが平文のまま保存されています。node scripts/gemini-key.mjs migrate で OS の保管庫に移してください（Gateway が 1 回だけ再起動します）'
    : null;
}

async function main() {
  const check = process.argv.includes('--check');
  let r;
  try {
    r = runSetup({ check });
  } catch (e) {
    console.log(
      `OpenClaw の設定の確認に失敗しました（作業は続けられます）: ${e.message.split('\n')[0]}`,
    );
    console.log('手で入れるときは openclaw/README.md の手順 6・7');
    return;
  }
  if (r.skipped) {
    console.log('OpenClaw の設定: OpenClaw が入っていないので飛ばしました');
    return;
  }
  const head = check ? 'OpenClaw の設定（確認だけ）' : 'OpenClaw の設定';
  if (r.changes.length === 0) console.log(`${head}: 安全設定はそろっています`);
  else
    console.log(
      `${head}: ${check ? '入れる必要がある' : '入れた'}設定 ${r.changes.map((c) => c.path).join('、')}`,
    );
  if (r.agentMissing)
    console.log(
      '  注意: jarvis エージェントがありません（onboard で --agent-name jarvis を付け忘れた可能性。openclaw/README.md）',
    );
  if (r.disabledJobs.length)
    console.log(
      `  AI が自分で動く自動実行を${check ? '止める必要があります' : '止めました'}: ${r.disabledJobs.join('、')}`,
    );
  if (r.restarted) console.log('  Gateway を再起動しました');
  if (r.mcpReloaded)
    console.log('  タスク・予定ツール（MCP）を登録しました（次の会話から使えます）');
  if (r.persona?.copied.length)
    console.log(`  人格のファイルを入れました: ${r.persona.copied.join('、')}`);
  const notice = geminiKeyNotice(await hasPlaintextKey());
  if (notice) console.log(notice);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
