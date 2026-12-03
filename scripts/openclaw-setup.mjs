#!/usr/bin/env node
// OpenClaw に JARVIS の安全設定と人格を入れる（openclaw/README.md の手順 6・7 をまとめて行う）。
// /start と /sync が自動で実行する。何度実行しても、足りない分だけを入れる。
// 使い方: node scripts/openclaw-setup.mjs [--check]
//   --check  変更の一覧を出すだけで、書き込まない
//   OpenClaw が入っていない PC では、何もせずに終わる
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  ['agents.entries.jarvis.heartbeat.every', '0m'], // AI が 30 分ごとに自分で動かない
];
/** 変えたら Gateway の再起動が要る設定 */
const NEEDS_RESTART = new Set(['browser.enabled']);
/** config get で読む設定のまとまり */
const SECTIONS = ['tools', 'browser', 'discovery', 'plugins', 'agents'];

const getPath = (obj, path) =>
  path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** 今の設定と、そろえたい設定を比べて、変える項目を決める */
export function planSettings(current) {
  const changes = [];
  for (const [path, to] of GLOBAL) {
    const from = getPath(current, path);
    if (!same(from, to)) changes.push({ path, from, to });
  }
  const deny = getPath(current, 'tools.deny') ?? [];
  const missing = REQUIRED_DENY.filter((d) => !deny.includes(d));
  if (missing.length) changes.push({ path: 'tools.deny', from: deny, to: [...deny, ...missing] });

  const agentMissing = getPath(current, 'agents.entries.jarvis') === undefined;
  if (!agentMissing) {
    for (const [path, to] of AGENT) {
      const from = getPath(current, path);
      if (!same(from, to)) changes.push({ path, from, to });
    }
  }
  return {
    changes,
    agentMissing,
    needsRestart: changes.some((c) => NEEDS_RESTART.has(c.path)),
  };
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
  try {
    run('openclaw', ['--version']);
  } catch {
    return { skipped: true, changes: [] };
  }
  const plan = planSettings(readSections(run));
  if (check) return { skipped: false, ...plan, persona: null, restarted: false };

  if (plan.changes.length) {
    run('openclaw', ['config', 'patch', '--stdin'], JSON.stringify(buildPatch(plan.changes)));
  }
  let restarted = false;
  if (plan.needsRestart) {
    run('openclaw', ['gateway', 'restart']);
    restarted = true;
  }
  const persona = installPersona({
    sourceDir: join(root, 'openclaw', 'agents', 'jarvis'),
    workspaceDir: resolveWorkspace({ run }),
  });
  return { skipped: false, ...plan, persona, restarted };
}

function main() {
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
  if (r.restarted) console.log('  Gateway を再起動しました');
  if (r.persona?.copied.length)
    console.log(`  人格のファイルを入れました: ${r.persona.copied.join('、')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
