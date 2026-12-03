import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { installPersona, PERSONA_FILES, resolveWorkspace } from './openclaw-persona.mjs';

const OPENCLAW_USER_TEMPLATE = `# USER.md - User Model

Replace the example below with a real directive and a real observation date before you save this file. Never leave a placeholder directive \`active\`.
`;

/** 人格のファイル（元）と workspace（先）を仮のフォルダに作る */
function setup({ workspace = {} } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'jarvis-persona-'));
  const sourceDir = join(base, 'source');
  const workspaceDir = join(base, 'workspace');
  mkdirSync(sourceDir);
  mkdirSync(workspaceDir);
  for (const name of PERSONA_FILES) writeFileSync(join(sourceDir, name), `JARVIS の ${name}\n`);
  for (const [name, body] of Object.entries(workspace))
    writeFileSync(join(workspaceDir, name), body);
  return { sourceDir, workspaceDir };
}

const read = (dir, name) => readFileSync(join(dir, name), 'utf8');
const now = new Date('2026-12-02T20:15:30+09:00');

test('人格のファイルを workspace にコピーする', () => {
  const { sourceDir, workspaceDir } = setup();
  const result = installPersona({ sourceDir, workspaceDir, now });
  for (const name of PERSONA_FILES) assert.equal(read(workspaceDir, name), `JARVIS の ${name}\n`);
  assert.deepEqual(result.copied.sort(), [...PERSONA_FILES].sort());
});

test('上書きする前の元のファイルを退避する', () => {
  const { sourceDir, workspaceDir } = setup({ workspace: { 'SOUL.md': '英語のひな形\n' } });
  const result = installPersona({ sourceDir, workspaceDir, now });
  assert.ok(result.backupDir);
  assert.equal(read(result.backupDir, 'SOUL.md'), '英語のひな形\n');
  assert.equal(read(workspaceDir, 'SOUL.md'), 'JARVIS の SOUL.md\n');
});

test('退避先は workspace の外に置く（AI が古いひな形を読まないように）', () => {
  const { sourceDir, workspaceDir } = setup({ workspace: { 'SOUL.md': '英語のひな形\n' } });
  const result = installPersona({ sourceDir, workspaceDir, now });
  assert.equal(result.backupDir.startsWith(workspaceDir), false);
  assert.equal(
    result.backupDir.startsWith(join(dirname(workspaceDir), 'jarvis-persona-backup')),
    true,
  );
});

test('前の版で workspace の中に作った退避フォルダは、外に移す', () => {
  const { sourceDir, workspaceDir } = setup();
  mkdirSync(join(workspaceDir, '.jarvis-backup', 'old'), { recursive: true });
  writeFileSync(join(workspaceDir, '.jarvis-backup', 'old', 'SOUL.md'), '古い退避\n');
  const result = installPersona({ sourceDir, workspaceDir, now });
  assert.equal(existsSync(join(workspaceDir, '.jarvis-backup')), false);
  const moved = join(dirname(workspaceDir), 'jarvis-persona-backup', 'old', 'SOUL.md');
  assert.equal(readFileSync(moved, 'utf8'), '古い退避\n');
  assert.equal(result.movedOldBackup, true);
});

test('BOOTSTRAP.md は退避してから消す', () => {
  const { sourceDir, workspaceDir } = setup({ workspace: { 'BOOTSTRAP.md': '初回の儀式\n' } });
  const result = installPersona({ sourceDir, workspaceDir, now });
  assert.equal(existsSync(join(workspaceDir, 'BOOTSTRAP.md')), false);
  assert.equal(read(result.backupDir, 'BOOTSTRAP.md'), '初回の儀式\n');
  assert.equal(result.removedBootstrap, true);
});

test('2 回実行しても壊れず、2 回目は何も退避しない', () => {
  const { sourceDir, workspaceDir } = setup({ workspace: { 'SOUL.md': '英語のひな形\n' } });
  installPersona({ sourceDir, workspaceDir, now });
  const second = installPersona({
    sourceDir,
    workspaceDir,
    now: new Date('2026-12-02T21:00:00+09:00'),
  });
  assert.equal(second.backupDir, null);
  assert.equal(second.removedBootstrap, false);
  assert.equal(read(workspaceDir, 'SOUL.md'), 'JARVIS の SOUL.md\n');
  assert.equal(readdirSync(join(dirname(workspaceDir), 'jarvis-persona-backup')).length, 1);
});

test('USER.md は AI が書き足した内容を消さない（OpenClaw のひな形のときだけ入れ替える）', () => {
  const edited = setup({ workspace: { 'USER.md': '- Always 朝 7 時に起きる\n' } });
  const r1 = installPersona({ ...edited, now });
  assert.equal(read(edited.workspaceDir, 'USER.md'), '- Always 朝 7 時に起きる\n');
  assert.ok(r1.kept.includes('USER.md'));

  const template = setup({ workspace: { 'USER.md': OPENCLAW_USER_TEMPLATE } });
  installPersona({ ...template, now });
  assert.equal(read(template.workspaceDir, 'USER.md'), 'JARVIS の USER.md\n');
});

test('元のファイルが足りなければエラーにする（中途半端に入れない）', () => {
  const { sourceDir, workspaceDir } = setup({ workspace: { 'SOUL.md': '英語のひな形\n' } });
  writeFileSync(join(sourceDir, 'SOUL.md'), '');
  assert.throws(() => installPersona({ sourceDir, workspaceDir, now }), /SOUL\.md/);
  assert.equal(read(workspaceDir, 'SOUL.md'), '英語のひな形\n');
});

test('workspace の場所は OpenClaw の設定から読む', () => {
  const run = (cmd, args) => {
    assert.equal(cmd, 'openclaw');
    assert.deepEqual(args, ['config', 'get', 'agents.entries.jarvis.workspace']);
    return '/home/taro/.openclaw/workspace\n';
  };
  assert.equal(resolveWorkspace({ run, home: '/home/taro' }), '/home/taro/.openclaw/workspace');
});

test('OpenClaw の設定が読めなければ ~/.openclaw/workspace を使う', () => {
  const run = () => {
    throw new Error('openclaw: command not found');
  };
  assert.equal(
    resolveWorkspace({ run, home: '/home/taro' }),
    join('/home/taro', '.openclaw', 'workspace'),
  );
});
