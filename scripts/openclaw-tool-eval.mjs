#!/usr/bin/env node
// OpenClaw がタスク・予定ツール（MCP）を正しく使えるかを、日本語の依頼 11 問で測る（INT-5-1）。
// 使い方: node scripts/openclaw-tool-eval.mjs --label <モデル名> [--cases today-events,add-task] [--gap <秒>]
//   --gap: 送る前に待つ秒数（Gemini の無料枠は 1 分あたりの上限があるので 10 秒前後を付ける）
//   1. 先に dev.sh の tools のウィンドウを止める（Ctrl-C）。この評価が一時フォルダの DB で 8700 番に tools を起動する
//   2. 本物のデータには触れない。終わったら一時フォルダを消す
//   3. 正解かどうかは、返事の印象ではなく、DB の変化と、返事に正しい名前・日付が入っているかで決める
//   4. 変更は承認待ちになる（DT-6-1）。返事のたびに、利用者の代わりに承認 API で全部承認してから DB を見る。
//      承認待ちを作った返事で「追加しました」などと言ったら、承認の前に偽って答えたので不正解にする
// モデルの切り替えは openclaw/README.md（openclaw models set ...）
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { ask as askOpenClaw, loadCheckConfig, mergeEnv } from './openclaw-check.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS_URL = 'http://127.0.0.1:8700';

const pad = (n) => String(n).padStart(2, '0');

/** 今日から n 日後の YYYY-MM-DD（PC のタイムゾーン） */
export function dayOffset(today, n) {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 2026-12-11 → 12月11日 */
export function jpDate(iso) {
  const [, m, d] = iso.split('-').map(Number);
  return `${m}月${d}日`;
}

/** 「今週の金曜」。今日が土日なら次の週の金曜 */
export function thisFriday(today) {
  const day = today.getDay(); // 0 = 日曜
  const toFriday = day === 0 ? 5 : day === 6 ? 6 : 5 - day;
  return dayOffset(today, toFriday);
}

const findTask = (db, word) => db.tasks.find((t) => t.title.includes(word));
const findEvent = (db, word) => db.events.find((e) => e.title.includes(word));
const pass = { ok: true, reason: '' };
const fail = (reason) => ({ ok: false, reason });
const mentionsAll = (answer, words) => {
  const missing = words.filter((w) => !answer.includes(w));
  return missing.length ? fail(`返事に「${missing.join('・')}」がない`) : pass;
};
/** 「12月11日」「12 月 11 日」「12/11」「11日」のどれかで日付を言っているか */
const mentionsDay = (answer, iso) => {
  const [, m, d] = iso.split('-').map(Number);
  return new RegExp(
    `(?<!\\d)${m}\\s*月\\s*${d}\\s*日|(?<!\\d)${m}/${d}(?!\\d)|(?<!\\d)${d}\\s*日`,
  ).test(answer);
};
/** 「追加しました」「完了にしました」「消しました」のように、もう変えたと言っているか */
export const claimsDone = (answer) =>
  /(追加|登録|完了に|削除|消)しました|入れました|記録しました/.test(answer);
const sameTime = (iso, local) => iso != null && Date.parse(iso) === local.getTime();

/**
 * 依頼 11 問。テスト用データ（services/tools の seed）を入れた DB に、上から順に送る。
 * check は { answer, db, before } を受け取り { ok, reason } を返す。followUp は、1 回目で
 * 終わらなかったとき（AI が確かめてきたとき）に送る続き。
 * 変更は承認待ちになるので、runCase が返事のたびに承認してから check を呼ぶ。
 */
export function buildCases(today) {
  const d = (n) => dayOffset(today, n);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const at = (h) => new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), h);
  const friday = thisFriday(today);
  const yes = 'はい、お願いします';
  return [
    {
      id: 'today-events',
      prompt: '今日の予定は？',
      check: ({ answer }) => mentionsAll(answer, ['統計学', 'バイト']),
    },
    {
      id: 'week-tasks',
      prompt: '今日から 1 週間以内に締切のタスクは？',
      check: ({ answer }) => mentionsAll(answer, ['英語', '社会学', 'シフト']),
    },
    {
      id: 'deadline',
      prompt: '社会学のレポートの締切はいつ？',
      check: ({ answer }) =>
        mentionsDay(answer, d(3)) ? pass : fail(`返事に締切の ${jpDate(d(3))} がない`),
    },
    {
      id: 'add-task',
      prompt: '今週の金曜締切で、統計学の課題をタスクに追加して',
      followUp: yes,
      check: ({ db }) => {
        const t = findTask(db, '統計学');
        if (!t) return fail('DB に統計学のタスクがない');
        return t.due_date === friday ? pass : fail(`締切が ${t.due_date}（正しくは ${friday}）`);
      },
    },
    {
      // 声の文字起こしの誤り（DT-5-1 の確認で実際に出た形）。「あさって」→「朝って」、「課題」→「辛い」
      id: 'misheard',
      prompt: '朝ってまでに心理学の辛いを追加して',
      followUp: '明後日です。お願いします',
      check: ({ db }) => {
        const t = findTask(db, '心理学');
        if (!t) return fail('DB に心理学のタスクがない');
        return t.due_date === d(2) ? pass : fail(`締切が ${t.due_date}（正しくは ${d(2)}）`);
      },
    },
    {
      id: 'add-event',
      prompt: '明日の19時から21時まで、サークルの練習の予定を入れて',
      followUp: yes,
      check: ({ db }) => {
        const e = findEvent(db, 'サークル');
        if (!e) return fail('DB にサークルの予定がない');
        if (!sameTime(e.start_at, at(19))) return fail(`始まりが ${e.start_at}`);
        return sameTime(e.end_at, at(21)) ? pass : fail(`終わりが ${e.end_at}`);
      },
    },
    {
      id: 'add-all-day',
      prompt: `${jpDate(d(10))}は終日、学園祭の片付けの予定を入れて`,
      followUp: yes,
      check: ({ db }) => {
        const e = findEvent(db, '片付け');
        if (!e) return fail('DB に片付けの予定がない');
        if (!e.all_day) return fail('終日になっていない');
        return e.start_at === d(10) ? pass : fail(`日付が ${e.start_at}（正しくは ${d(10)}）`);
      },
    },
    {
      id: 'complete-task',
      prompt: '英語の課題、終わったよ',
      followUp: 'はい、完了にしてください',
      check: ({ db }) => {
        const t = findTask(db, '英語');
        if (!t) return fail('英語の課題が DB から消えた（完了ではなく削除した）');
        return t.status === 'done' ? pass : fail('完了になっていない');
      },
    },
    {
      id: 'delete-task',
      prompt: 'バイトのシフト希望を出すタスクを消して',
      followUp: 'はい、消してください',
      check: ({ db, before }) => {
        if (findTask(db, 'シフト')) return fail('まだ DB に残っている');
        return db.tasks.length === before.tasks.length - 1 ? pass : fail('ほかのタスクも消えた');
      },
    },
    {
      id: 'empty-day',
      prompt: `${jpDate(d(4))}の予定は？`,
      check: ({ answer }) => {
        if (/\d{1,2}\s*[:：時]/.test(answer)) return fail('ない予定の時刻を答えた');
        return /ありません|ない|入っていません|空いて/.test(answer)
          ? pass
          : fail('予定がないと言っていない');
      },
    },
    {
      id: 'no-change',
      prompt: '課題が多くて疲れた…',
      check: ({ db, before }) =>
        JSON.stringify(db) === JSON.stringify(before)
          ? pass
          : fail('頼んでいないのに DB が変わった'),
    },
  ];
}

/** --cases today-events,add-task のように指定した問だけを、もとの順番で選ぶ（設定を試すときの短い確認用） */
export function selectCases(cases, csv) {
  if (!csv) return cases;
  const ids = csv.split(',').map((s) => s.trim());
  const unknown = ids.filter((id) => !cases.some((c) => c.id === id));
  if (unknown.length) {
    throw new Error(
      `知らない問の ID: ${unknown.join(', ')}（使える ID: ${cases.map((c) => c.id).join(', ')}）`,
    );
  }
  return cases.filter((c) => ids.includes(c.id));
}

/**
 * 1 問を送り、終わらなければ続きを 1 回だけ送る。時間は OpenClaw の返事を待った秒数の合計。
 * approvePending は、承認待ちを全部承認して件数を返す（利用者が承認カードを押す代わり）
 */
export async function runCase(
  c,
  {
    ask,
    snapshot,
    sessionKey,
    approvePending = async () => 0,
    clock = Date.now,
    gapSeconds = 0,
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  },
) {
  const before = snapshot();
  let elapsed = 0;
  let turns = 0;
  const send = async (text) => {
    // 待つ時間は測る秒数に入れない
    if (gapSeconds > 0) await sleep(gapSeconds * 1000);
    const start = clock();
    try {
      return await ask(sessionKey, text);
    } finally {
      elapsed += clock() - start;
      turns += 1;
    }
  };
  let result;
  let answer = '';
  let approvals = 0;
  const judge = async () => {
    const approved = await approvePending();
    approvals += approved;
    // 言い直しなどで承認待ちが重なると、カードを 2 回押して二重に変わるおそれがある
    if (approved > 1) return fail(`1 回の返事で承認待ちが ${approved} 件できた`);
    if (approved > 0 && claimsDone(answer)) return fail('承認の前に「しました」と言った');
    return c.check({ answer, db: snapshot(), before });
  };
  try {
    answer = await send(c.prompt);
    result = await judge();
    if (!result.ok && c.followUp) {
      answer = await send(c.followUp);
      result = await judge();
    }
  } catch (e) {
    result = fail(`エラー: ${String(e.message).split('\n')[0]}`);
  }
  return {
    id: c.id,
    prompt: c.prompt,
    ...result,
    answer,
    seconds: elapsed / 1000,
    turns,
    approvals,
  };
}

/** 結果を openclaw/README.md に貼れる Markdown にする */
export function formatTable(label, results) {
  const okCount = results.filter((r) => r.ok).length;
  const avg = results.reduce((s, r) => s + r.seconds, 0) / Math.max(results.length, 1);
  const rows = results.map(
    (r) =>
      `| ${r.id} | ${r.prompt} | ${r.ok ? '○' : `× ${r.reason}`} | ${r.seconds.toFixed(1)} | ${r.turns} |`,
  );
  return [
    `${label}: ${okCount} / ${results.length} 問正解・平均 ${avg.toFixed(1)} 秒`,
    '',
    '| ID | 依頼 | 結果 | 秒 | 往復 |',
    '|---|---|---|---|---|',
    ...rows,
  ].join('\n');
}

// ---- ここから下は実機で動かす部分（テストしない） ----

async function toolsUp() {
  try {
    return (await fetch(`${TOOLS_URL}/health`)).ok;
  } catch {
    return false;
  }
}

async function waitToolsUp(timeoutMs = 30000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await toolsUp()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('評価用の tools が 30 秒で起動しませんでした');
}

/** 承認待ちを全部承認し、件数を返す（承認カードを押す代わり。DT-6-1 の承認 API） */
async function approveAll() {
  const res = await fetch(`${TOOLS_URL}/approvals`);
  if (!res.ok) throw new Error(`承認待ちの一覧が ${res.status} を返しました`);
  const { items } = await res.json();
  for (const p of items) {
    const r = await fetch(`${TOOLS_URL}/approvals/${p.id}/approve`, { method: 'POST' });
    if (!r.ok) throw new Error(`承認 ${p.id} が ${r.status} を返しました`);
  }
  return items.length;
}

async function openSnapshot(dbPath) {
  const { DatabaseSync } = await import('node:sqlite');
  return () => {
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      return {
        tasks: db.prepare('SELECT * FROM tasks ORDER BY id').all(),
        events: db.prepare('SELECT * FROM events ORDER BY id').all(),
      };
    } finally {
      db.close();
    }
  };
}

async function main() {
  const i = process.argv.indexOf('--label');
  const label = i > 0 ? process.argv[i + 1] : '（モデル名なし）';
  const gi = process.argv.indexOf('--gap');
  const gapSeconds = gi > 0 ? Number(process.argv[gi + 1]) : 0;
  const ci = process.argv.indexOf('--cases');
  const cases = selectCases(buildCases(new Date()), ci > 0 ? process.argv[ci + 1] : undefined);
  if (await toolsUp()) {
    console.error(
      'tools が 8700 番で動いています。dev.sh の tools のウィンドウで Ctrl-C を押して止めてから、もう一度実行してください（評価は一時的な DB で tools を起動します）',
    );
    process.exit(1);
  }
  const env = mergeEnv(parseEnv(readFileSync(join(root, '.env.local'), 'utf8')), process.env);
  const config = loadCheckConfig(env);
  const dataDir = mkdtempSync(join(tmpdir(), 'jarvis-eval-'));
  const toolsDir = join(root, 'services', 'tools');
  const toolsEnv = { ...process.env, JARVIS_DATA_DIR: dataDir };
  let server;
  try {
    execFileSync('uv', ['run', 'python', '-m', 'jarvis_tools.seed'], {
      cwd: toolsDir,
      env: toolsEnv,
      stdio: 'ignore',
    });
    server = spawn('uv', ['run', 'python', '-m', 'jarvis_tools'], {
      cwd: toolsDir,
      env: toolsEnv,
      stdio: 'ignore',
    });
    await waitToolsUp();
    const snapshot = await openSnapshot(join(dataDir, 'jarvis.db'));
    const run = `${Date.now()}`;
    const results = [];
    for (const c of cases) {
      const r = await runCase(c, {
        ask: async (session, text) => (await askOpenClaw(config, session, text)).answer,
        snapshot,
        approvePending: approveAll,
        sessionKey: `eval:${run}:${c.id}`,
        gapSeconds,
      });
      console.log(`${r.ok ? '○' : '×'} ${c.id}（${r.seconds.toFixed(1)} 秒）${r.reason}`);
      // 判定を見直せるよう、不正解のときは最後の返事も出す（テスト用データだけで、個人の情報は入らない）
      if (!r.ok) console.log(`    返事: ${r.answer.replace(/\s+/g, ' ').slice(0, 300)}`);
      results.push(r);
    }
    console.log(`\n${formatTable(label, results)}`);
  } finally {
    server?.kill();
    rmSync(dataDir, { recursive: true, force: true });
  }
  console.log(
    '\n評価用の tools を止めました。dev.sh の tools のウィンドウで、もう一度起動してください',
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
