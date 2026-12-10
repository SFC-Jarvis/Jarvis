// 進捗ページを、手元で開いているブランチに左右されず、いつも最新の origin/main のコードで作る（依存なし）。
// サーバーは起動したときのコードを使い続けるので、main が新しくなるたびに main の scripts/*.mjs を
// リポジトリの中の無視される場所（node_modules/.cache/jarvis-progress/<コミット>/scripts/）に取り出して読み込み直す。
// 取り出した場所もリポジトリの中なので、そこから実行する git と gh は同じリポジトリを相手にする。
import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { ROOT } from './jarvis.mjs';

const execFileAsync = promisify(execFile);
const SHA_RE = /^[0-9a-f]{40}$/;
/** 取り出すファイル名（scripts の直下の .mjs だけ。テストは除く） */
const FILE_RE = /^scripts\/([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.mjs)$/;
export const DEFAULT_CACHE_ROOT = join(ROOT, 'node_modules', '.cache', 'jarvis-progress');
const FALLBACK_WARNING =
  'main のコードを取り出せなかったので、今のブランチのコードで表示しています（原因は進捗サーバーのログにあります）';

async function runGit(cmd, args) {
  const { stdout } = await execFileAsync(cmd, args, {
    cwd: ROOT,
    timeout: 30_000,
    maxBuffer: 20 * 1024 * 1024,
  });
  return stdout;
}

const errorText = (e) => (e instanceof Error ? e.message.split('\n')[0] : String(e));

/** origin/main の scripts/*.mjs を dir/scripts/ に書き出す */
async function extract(run, sha, dir) {
  const names = (await run('git', ['ls-tree', '--name-only', sha, 'scripts/']))
    .split('\n')
    .map((line) => FILE_RE.exec(line.trim())?.[1])
    .filter((name) => name && !name.endsWith('.test.mjs'));
  const scripts = join(dir, 'scripts');
  mkdirSync(scripts, { recursive: true });
  for (const name of names) {
    writeFileSync(join(scripts, name), await run('git', ['show', `${sha}:scripts/${name}`]));
  }
  return scripts;
}

/** 今のコミット以外の取り出し済みのものを消す */
function removeOthers(cacheRoot, keep) {
  for (const name of readdirSync(cacheRoot)) {
    if (name !== keep) rmSync(join(cacheRoot, name), { recursive: true, force: true });
  }
}

/**
 * 読み込むたびに { progress, renderPage, sha } を返す関数を作る。
 * run・cacheRoot・local（手元のコード）はテストで差し替える
 */
export function createMainCodeLoader({
  run = runGit,
  cacheRoot = DEFAULT_CACHE_ROOT,
  local,
  importModule = (path) => import(pathToFileURL(path).href),
} = {}) {
  let loaded = null; // { sha, data, page }

  async function useMain() {
    try {
      await run('git', ['fetch', '--quiet', 'origin', 'main']);
    } catch (e) {
      // ネットにつながらなくても、手元にある origin/main で続ける（データ側の警告で知らせる）
      console.error('git fetch に失敗:', errorText(e));
    }
    const sha = (await run('git', ['rev-parse', 'origin/main'])).trim();
    if (!SHA_RE.test(sha)) throw new Error(`origin/main のコミットを読めません: ${sha}`);
    if (loaded?.sha === sha) return loaded;
    const scripts = await extract(run, sha, join(cacheRoot, sha));
    // コミットごとに場所が違うので、Node の読み込みの記憶に古いコードが残っていても使われない
    const data = await importModule(join(scripts, 'progress-data.mjs'));
    const page = await importModule(join(scripts, 'progress-page.mjs'));
    loaded = { sha, data, page };
    removeOthers(cacheRoot, sha);
    console.log(`進捗ページ: main（${sha.slice(0, 7)}）のコードを使います`);
    return loaded;
  }

  return async () => {
    let code;
    try {
      code = await useMain();
    } catch (e) {
      console.error('main のコードを取り出せません:', errorText(e));
      const fallback = local ?? (await loadLocal());
      const progress = await fallback.collectProgress();
      progress.warnings = [...(progress.warnings ?? []), FALLBACK_WARNING];
      return { progress, renderPage: fallback.renderPage, sha: null };
    }
    const progress = await code.data.collectProgress();
    return { progress, renderPage: code.page.renderPage, sha: code.sha };
  };
}

async function loadLocal() {
  const [data, page] = await Promise.all([
    import('./progress-data.mjs'),
    import('./progress-page.mjs'),
  ]);
  return { collectProgress: data.collectProgress, renderPage: page.renderPage };
}
