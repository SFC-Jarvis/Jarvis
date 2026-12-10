import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createMainCodeLoader } from './progress-main-code.mjs';

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

/** main の scripts/ の中身（コミットごと）。データと表示のコードが、どのコミットのものかを返す */
const mainFiles = (mark) => ({
  'progress-data.mjs': `import { tag } from './helper.mjs';\nexport async function collectProgress() { return { mark: tag('${mark}'), warnings: [] }; }\n`,
  'progress-page.mjs': `export function renderPage(p) { return 'page:' + p.mark + ':' + p.warnings.length; }\n`,
  'helper.mjs': `export const tag = (m) => 'main-' + m;\n`,
  'progress-data.test.mjs': `throw new Error('テストのファイルは取り出さない');\n`,
});

/** git の代わり。origin/main のコミットと中身を差し替えられる */
function fakeGit(state) {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push(args.join(' '));
    if (args[0] === 'fetch') {
      if (state.fetchFails) throw new Error('Could not resolve host: github.com');
      return '';
    }
    if (args[0] === 'rev-parse') return `${state.sha}\n`;
    if (args[0] === 'ls-tree') {
      if (state.lsTreeFails) throw new Error('fatal: not a tree object');
      return `${Object.keys(state.files)
        .map((f) => `scripts/${f}`)
        .join('\n')}\n`;
    }
    if (args[0] === 'show') {
      const name = args[1].replace(/^[0-9a-f]{40}:scripts\//, '');
      return state.files[name];
    }
    throw new Error(`知らないコマンド: ${args.join(' ')}`);
  };
  return { run, calls };
}

/** 手元（今のブランチ）のコードの代わり */
const local = {
  collectProgress: async () => ({ mark: 'local', warnings: [] }),
  renderPage: (p) => `page:${p.mark}:${p.warnings.join('|')}`,
};

function withCache(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'jarvis-progress-test-'));
  return fn(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

test('origin/main の scripts を取り出し、そのデータと表示のコードでページを作る', () =>
  withCache(async (cacheRoot) => {
    const { run } = fakeGit({ sha: SHA_A, files: mainFiles('a') });
    const load = createMainCodeLoader({ run, cacheRoot, local });
    const { progress, renderPage, sha } = await load();
    assert.equal(sha, SHA_A);
    assert.equal(progress.mark, 'main-a');
    assert.equal(renderPage(progress), 'page:main-a:0');
  }));

test('テストのファイルは取り出さない', () =>
  withCache(async (cacheRoot) => {
    const { run, calls } = fakeGit({ sha: SHA_A, files: mainFiles('a') });
    await createMainCodeLoader({ run, cacheRoot, local })();
    assert.equal(
      calls.some((c) => c.includes('.test.mjs')),
      false,
    );
    assert.equal(existsSync(join(cacheRoot, SHA_A, 'scripts', 'progress-data.test.mjs')), false);
  }));

test('main が同じコミットのままなら、取り出し直さない', () =>
  withCache(async (cacheRoot) => {
    const { run, calls } = fakeGit({ sha: SHA_A, files: mainFiles('a') });
    const load = createMainCodeLoader({ run, cacheRoot, local });
    await load();
    const shows = calls.filter((c) => c.startsWith('show')).length;
    await load();
    assert.equal(calls.filter((c) => c.startsWith('show')).length, shows);
  }));

test('main が新しくなったら、サーバーを起動し直さなくても新しいコードに入れ替え、古いものは消す', () =>
  withCache(async (cacheRoot) => {
    const state = { sha: SHA_A, files: mainFiles('a') };
    const { run } = fakeGit(state);
    const load = createMainCodeLoader({ run, cacheRoot, local });
    await load();
    state.sha = SHA_B;
    state.files = mainFiles('b');
    const { progress, renderPage } = await load();
    assert.equal(renderPage(progress), 'page:main-b:0');
    assert.equal(existsSync(join(cacheRoot, SHA_A)), false);
  }));

test('main のコードを取り出せなければ、手元のコードで表示し、警告を出す', () =>
  withCache(async (cacheRoot) => {
    const { run } = fakeGit({ sha: SHA_A, files: mainFiles('a'), lsTreeFails: true });
    const { progress, renderPage } = await createMainCodeLoader({ run, cacheRoot, local })();
    assert.equal(progress.mark, 'local');
    assert.match(renderPage(progress), /今のブランチのコードで表示/);
  }));

test('fetch に失敗しても、手元にある origin/main のコードで表示する', () =>
  withCache(async (cacheRoot) => {
    const { run } = fakeGit({ sha: SHA_A, files: mainFiles('a'), fetchFails: true });
    const { progress } = await createMainCodeLoader({ run, cacheRoot, local })();
    assert.equal(progress.mark, 'main-a');
  }));

test('scripts の外を指す名前や、.mjs 以外のファイルは取り出さない', () =>
  withCache(async (cacheRoot) => {
    const files = { ...mainFiles('a'), '../evil.mjs': 'x', 'notes.md': 'x' };
    const { run, calls } = fakeGit({ sha: SHA_A, files });
    await createMainCodeLoader({ run, cacheRoot, local })();
    assert.equal(
      calls.some((c) => c.includes('evil') || c.includes('notes.md')),
      false,
    );
  }));
