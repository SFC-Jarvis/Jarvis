#!/usr/bin/env node
// jarvis エージェントの人格（openclaw/agents/jarvis/）を OpenClaw の workspace に入れる（INT-4-1）。
// 使い方: node scripts/openclaw-persona.mjs [--workspace <フォルダ>]
//   - workspace の場所は `openclaw config get agents.entries.jarvis.workspace` から読む（読めなければ ~/.openclaw/workspace）
//   - 上書きする前の元のファイルは、workspace の隣の jarvis-persona-backup/<日時>/ に退避する
//     （workspace の中に置くと、AI が古いひな形を読んでしまうため）
//   - BOOTSTRAP.md（OpenClaw の初回用のひな形）は退避してから消す
//   - USER.md は AI が会話から書き足すので、ないとき・OpenClaw のひな形のままのときだけ入れる
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const PERSONA_FILES = ['SOUL.md', 'IDENTITY.md', 'AGENTS.md', 'USER.md'];
const BOOTSTRAP = 'BOOTSTRAP.md';
/** AI が書き足すファイル。ひな形のままのときだけ入れ替える */
const KEEP_IF_EDITED = new Set(['USER.md']);
/** OpenClaw の USER.md のひな形にある文（これがあれば、まだ誰も書いていない） */
const OPENCLAW_TEMPLATE_MARK = 'Never leave a placeholder directive';

const readText = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null);

/** 退避用のフォルダ名（例: 2026-12-02T11-15-30-000Z） */
function stamp(now) {
  return now.toISOString().replace(/[:.]/g, '-');
}

export function installPersona({ sourceDir, workspaceDir, now = new Date() }) {
  // 先にすべての元のファイルを確かめ、足りなければ何も変えずに止める
  const sources = PERSONA_FILES.map((name) => {
    const body = readText(join(sourceDir, name));
    if (!body?.trim()) throw new Error(`人格のファイルがないか空です: ${join(sourceDir, name)}`);
    return { name, body };
  });

  const backupRoot = join(dirname(workspaceDir), 'jarvis-persona-backup');
  const movedOldBackup = moveOldBackup(workspaceDir, backupRoot);
  const backupDir = join(backupRoot, stamp(now));
  let backedUp = false;
  const backup = (name) => {
    mkdirSync(backupDir, { recursive: true });
    copyFileSync(join(workspaceDir, name), join(backupDir, name));
    backedUp = true;
  };

  const copied = [];
  const kept = [];
  for (const { name, body } of sources) {
    const target = join(workspaceDir, name);
    const current = readText(target);
    if (current === body) continue;
    if (current !== null && KEEP_IF_EDITED.has(name) && !current.includes(OPENCLAW_TEMPLATE_MARK)) {
      kept.push(name);
      continue;
    }
    if (current !== null) backup(name);
    copyFileSync(join(sourceDir, name), target);
    copied.push(name);
  }

  const removedBootstrap = existsSync(join(workspaceDir, BOOTSTRAP));
  if (removedBootstrap) {
    backup(BOOTSTRAP);
    rmSync(join(workspaceDir, BOOTSTRAP));
  }

  return { copied, kept, removedBootstrap, movedOldBackup, backupDir: backedUp ? backupDir : null };
}

/** 前の版が workspace の中に作った .jarvis-backup/ を、外の退避先へ移す */
function moveOldBackup(workspaceDir, backupRoot) {
  const old = join(workspaceDir, '.jarvis-backup');
  if (!existsSync(old)) return false;
  mkdirSync(backupRoot, { recursive: true });
  for (const name of readdirSync(old)) {
    const to = join(backupRoot, name);
    if (!existsSync(to)) renameSync(join(old, name), to);
  }
  rmSync(old, { recursive: true, force: true });
  return true;
}

const defaultRun = (cmd, args) =>
  execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

/** jarvis エージェントの workspace の場所 */
export function resolveWorkspace({ run = defaultRun, home = homedir() } = {}) {
  try {
    const out = run('openclaw', ['config', 'get', 'agents.entries.jarvis.workspace']).trim();
    if (out.startsWith('/')) return out;
  } catch {
    // OpenClaw が入っていない・設定がないときは既定の場所を使う
  }
  return join(home, '.openclaw', 'workspace');
}

function main() {
  const i = process.argv.indexOf('--workspace');
  const workspaceDir = i > 0 ? process.argv[i + 1] : resolveWorkspace();
  if (!workspaceDir || !existsSync(workspaceDir)) {
    console.error(`workspace が見つかりません: ${workspaceDir}（openclaw onboard を先に行う）`);
    process.exit(1);
  }
  const sourceDir = join(root, 'openclaw', 'agents', 'jarvis');
  const r = installPersona({ sourceDir, workspaceDir });
  console.log(`workspace: ${workspaceDir}`);
  console.log(`入れたファイル: ${r.copied.join('、') || 'なし（すでに最新）'}`);
  if (r.kept.length)
    console.log(`そのままにしたファイル（書き足された内容を残す）: ${r.kept.join('、')}`);
  if (r.removedBootstrap) console.log('BOOTSTRAP.md を消しました');
  if (r.movedOldBackup)
    console.log('workspace の中にあった古い退避フォルダ（.jarvis-backup）を外に移しました');
  if (r.backupDir) console.log(`元のファイルの退避先: ${r.backupDir}`);
  console.log('新しい会話から反映されます（node scripts/openclaw-check.mjs で確かめる）');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
