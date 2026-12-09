// タスクに取り組む順を決める（依存なし）。jarvis.mjs の tasks・context と進捗ページから使う。
// 前提は docs/tasks/*.md のタスクの下の「  - 前提: ID・ID・@A」の行で書く（@A はタスクのない A の確認待ち）。
import { isMine } from './jarvis.mjs';

const byId = (tasks) => new Map(tasks.map((t) => [t.id, t]));

/**
 * そのメンバーから見て、ほかの人の作業待ちになっているもの（例: 「QA-4-2（A）」「A の確認」）。
 * 全員のタスクと自分のタスクが前提のときは、自分で先に片づけられるので待ちにしない
 */
export function waitingOn(task, allTasks, member, isDone = (t) => t.done) {
  const map = byId(allTasks);
  const out = [];
  for (const id of task.needs ?? []) {
    const pre = map.get(id);
    if (!pre || isDone(pre)) continue;
    if (pre.owner !== member && pre.owner !== 'all') out.push(`${id}（${pre.owner}）`);
  }
  for (const m of task.waitsFor ?? []) if (m !== member) out.push(`${m} の確認`);
  return out;
}

/**
 * そのメンバー自身の作業が残っているか（@自分 の確認、または自分・全員のタスクの前提が終わっていない）。
 * 残っていれば、ほかの人を待っていても、そのメンバーの分は完了ではない
 */
export function ownWorkLeft(task, allTasks, member, isDone = (t) => t.done) {
  if ((task.waitsFor ?? []).includes(member)) return true;
  const map = byId(allTasks);
  return (task.needs ?? []).some((id) => {
    const pre = map.get(id);
    return pre && !isDone(pre) && (pre.owner === member || pre.owner === 'all');
  });
}

/**
 * 今の期間までの、自分の終わっていないタスクを、取り組む順に並べる。
 *   1. ほかの人が待っていて、前提が残っていないもの
 *   2. 自分のほかのタスクの前提になるもの
 *   3. ほかの人が待っているもの（前提が残っている）
 *   4. 残りを古い期間から
 *   最後に、ほかの人の作業待ちで今は進められないもの
 * どの順でも、自分の前提のタスクはそれを必要とするタスクより前に置く。
 * 返す形: [{ task, carried, waitedBy: ['WEB-5-1（B）'], waiting: ['QA-4-2（A）'] }]
 */
export function prioritize(allTasks, schedule, periodId, member) {
  const order = schedule.periods.map((p) => p.id);
  const now = order.indexOf(periodId);
  const rank = (t) => order.indexOf(t.period);
  const open = allTasks.filter((t) => !t.done);
  const mine = open.filter((t) => isMine(t, member) && rank(t) >= 0 && rank(t) <= now);
  const mineIds = new Set(mine.map((t) => t.id));

  const items = mine.map((task, index) => {
    const waiting = waitingOn(task, allTasks, member);
    const waitedBy = open
      .filter((o) => o.owner !== member && o.id !== task.id && (o.needs ?? []).includes(task.id))
      .map((o) => `${o.id}（${o.owner === 'all' ? '全員' : o.owner}）`);
    const neededByMine = mine.some((o) => o.id !== task.id && (o.needs ?? []).includes(task.id));
    const unmetMine = (task.needs ?? []).filter((id) => mineIds.has(id));
    let group = 3;
    if (waiting.length) group = 4;
    else if (waitedBy.length && !unmetMine.length) group = 0;
    else if (neededByMine) group = 1;
    else if (waitedBy.length) group = 2;
    return { task, index, group, waiting, waitedBy, unmetMine, carried: rank(task) < now };
  });
  items.sort((a, b) => a.group - b.group || rank(a.task) - rank(b.task) || a.index - b.index);

  // 自分の前提を先に出す（待ちのものは引き上げない）
  const map = new Map(items.map((x) => [x.task.id, x]));
  const out = [];
  const seen = new Set();
  const visit = (item) => {
    if (seen.has(item.task.id)) return;
    seen.add(item.task.id);
    if (item.group !== 4)
      for (const id of item.unmetMine) {
        const pre = map.get(id);
        if (pre && pre.group !== 4) visit(pre);
      }
    out.push(item);
  };
  items.forEach(visit);
  return out.map(({ task, carried, waitedBy, waiting }) => ({ task, carried, waitedBy, waiting }));
}

/** 取り組む順の 1 件を表示用の行にする（fmt はタスクの表示。持ち越し・待っている人・待ちを添える） */
export function fmtPrioritized(item, schedule, fmt) {
  const { task, carried, waitedBy, waiting } = item;
  const label = schedule.periods.find((p) => p.id === task.period)?.label ?? task.period;
  const notes = [
    carried ? `${label}から持ち越し` : '',
    waitedBy.length ? `待っている人: ${waitedBy.join('・')}` : '',
    waiting.length ? `待ち: ${waiting.join('・')}` : '',
  ].filter(Boolean);
  const [head, ...rest] = fmt(task).split('\n');
  return [notes.length ? `${head}（${notes.join('／')}）` : head, ...rest].join('\n');
}

const short = (text, n = 30) => (text.length > n ? `${text.slice(0, n)}…` : text);

/**
 * セッションの始めに、部分的に完了（[~]）の自分のタスクが進んだかを確かめるための行。
 * 学期の終わりに全部を完了にできるよう、待ちが解けたもの・前提が終わったものを毎回拾う
 */
export function partialReviewLines(allTasks, schedule, periodId, member, prefix = '[JARVIS] ') {
  const order = schedule.periods.map((p) => p.id);
  const now = order.indexOf(periodId);
  const list = allTasks
    .filter((t) => t.partial && !t.done && isMine(t, member))
    .filter((t) => order.indexOf(t.period) >= 0 && order.indexOf(t.period) <= now)
    .sort((a, b) => order.indexOf(a.period) - order.indexOf(b.period));
  if (!list.length) return [];
  const note = (t) => {
    const waiting = waitingOn(t, allTasks, member);
    if (waiting.length) return `待ち: ${waiting.join('・')}`;
    const deps = (t.needs ?? []).length + (t.waitsFor ?? []).filter((m) => m !== member).length;
    if (deps) return '前提は終わった → 完了にできるか確かめる';
    return `残り: ${t.remaining || '（書かれていない）'}`;
  };
  return [
    `${prefix}部分的に完了のタスク ${list.length} 件。作業の前に、進んだか（ほかの人の確認・PR のマージ）をユーザーに確認し、終わったものは [x] にする:`,
    ...list.map((t) => `  - [~] ${t.id} ${short(t.title)}（${note(t)}）`),
  ];
}

/** 取り組む順の一覧の行。待ちのものは見出しを分ける（prefix は見出しの頭） */
export function priorityLines(allTasks, schedule, periodId, member, fmt, prefix = '## ') {
  const list = prioritize(allTasks, schedule, periodId, member);
  const show = (x) => fmtPrioritized(x, schedule, fmt);
  const ready = list.filter((x) => !x.waiting.length);
  const waiting = list.filter((x) => x.waiting.length);
  const lines = [];
  if (ready.length) lines.push(`${prefix}取り組む順（上から）:`, ...ready.map(show));
  if (waiting.length)
    lines.push(`${prefix}ほかの人の作業待ち（今は進められない）:`, ...waiting.map(show));
  return lines;
}
