import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildProgress,
  collectProgress,
  describeFetchFailure,
  describeGhFailure,
  mergeTaskStatus,
} from './progress-data.mjs';

const task = (id, over = {}) => ({
  id,
  area: 'integration',
  period: 'p3',
  size: 'M',
  title: `${id} の作業`,
  owner: 'C',
  done: false,
  condition: '',
  ...over,
});

const pr = (number, tasks, body = '') => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/o/r/pull/${number}`,
  isDraft: true,
  branch: `c/p3-${number}`,
  author: 'someone',
  additions: 1,
  deletions: 0,
  body,
  tasks,
});

const schedule = {
  timezone: 'Asia/Tokyo',
  members: { C: { name: 'Sota' }, A: { name: 'メンバーA' } },
  areas: { integration: { name: '統合', owner: 'C', file: 'docs/tasks/integration.md' } },
  periods: [
    { id: 'p2', label: '第2回', start: '2026-10-16', end: '2026-10-29', goal: '準備' },
    { id: 'p3', label: '第3回', start: '2026-10-30', end: '2026-11-12', goal: '単体で動く' },
  ],
};

test('main で完了したタスクは完了と判定する', () => {
  const [t] = mergeTaskStatus([task('X-1', { done: true })], []);
  assert.equal(t.status, 'merged');
});

test('未マージの PR で完了したタスクは未マージの完了と判定する', () => {
  const [t] = mergeTaskStatus([task('X-1')], [pr(11, [task('X-1', { done: true })])]);
  assert.equal(t.status, 'pr');
  assert.deepEqual(t.doneInPrs, [11]);
});

test('PR の本文に ID があるだけなら作業中と判定する', () => {
  const [t] = mergeTaskStatus([task('X-1')], [pr(12, [task('X-1')], '- [ ] X-1 確認待ち')]);
  assert.equal(t.status, 'working');
  assert.deepEqual(t.mentionedInPrs, [12]);
});

test('ID の一部だけが一致しても作業中にしない', () => {
  const [t] = mergeTaskStatus([task('X-1')], [pr(12, [], '- [ ] X-10 の話\n- [ ] AX-1 の話')]);
  assert.equal(t.status, 'open');
});

test('本文で今後の予定として触れただけなら作業中にしない', () => {
  const [t] = mergeTaskStatus([task('X-1')], [pr(12, [], '- メモ: X-1 で減らす予定')]);
  assert.equal(t.status, 'open');
});

test('PR 本文の完了チェックだけでは完了にせず、作業中と判定する', () => {
  const [t] = mergeTaskStatus([task('X-1')], [pr(12, [], '  - [x] X-1 終わった')]);
  assert.equal(t.status, 'working');
});

test('main で完了済みなら PR の状態より優先する', () => {
  const [t] = mergeTaskStatus(
    [task('X-1', { done: true })],
    [pr(11, [task('X-1', { done: true })], 'X-1')],
  );
  assert.equal(t.status, 'merged');
});

test('今の期間と残り日数、メンバーごとの今期のタスクをまとめる', () => {
  const tasks = [
    task('C-1', { done: true }),
    task('C-2', { period: 'p2' }),
    task('A-1', { owner: 'A' }),
    task('ALL-1', { owner: 'all' }),
  ];
  const p = buildProgress({ schedule, mainTasks: tasks, prs: [], date: '2026-11-05' });
  assert.equal(p.current.id, 'p3');
  assert.equal(p.current.daysLeft, 7);
  assert.deepEqual(p.overall, {
    total: 4,
    merged: 1,
    pr: 0,
    partial: 0,
    waiting: 0,
    working: 0,
    open: 3,
    prNumbers: [],
  });
  const c = p.members.find((m) => m.id === 'C');
  // 前の期間の終わっていない C-2 は、持ち越しとして先に出す
  assert.deepEqual(
    c.tasks.map((t) => t.id),
    ['C-2', 'C-1', 'ALL-1'],
  );
  assert.deepEqual(
    p.members.map((m) => m.id),
    ['A', 'C'],
  );
  assert.equal(p.periods.find((x) => x.id === 'p3').isCurrent, true);
  assert.equal(p.periods.find((x) => x.id === 'p3').summary.total, 3);
});

test('全員担当のタスクは PR の作者のカードにだけ PR の状況を出す', () => {
  const withGithub = {
    ...schedule,
    members: { C: { name: 'Sota', github: 'sota' }, A: { name: 'メンバーA', github: '' } },
  };
  const shared = task('ALL-1', { owner: 'all' });
  const mine = { ...pr(11, [], '- [ ] ALL-1 確認待ち'), author: 'sota' };
  const p = buildProgress({
    schedule: withGithub,
    mainTasks: [shared],
    prs: [mine],
    date: '2026-11-05',
  });
  const status = (id) => p.members.find((m) => m.id === id).tasks[0].status;
  assert.equal(status('C'), 'working');
  assert.equal(status('A'), 'open');
  assert.deepEqual(p.members.find((m) => m.id === 'A').tasks[0].mentionedInPrs, []);
  assert.equal(p.overall.working, 1);
});

// git と gh の代わりに、呼び出しに応じた結果を返す
function fakeRun(files, prs, fail = {}) {
  return async (cmd, args) => {
    if (cmd === 'git' && args[0] === 'fetch') {
      if (fail.fetch) throw new Error(fail.fetch === true ? 'fetch できない' : fail.fetch);
      return '';
    }
    if (cmd === 'git' && args[0] === 'show') {
      if (!(args[1] in files)) throw new Error('ファイルがない');
      return files[args[1]];
    }
    if (cmd === 'gh') {
      if (fail.gh) throw new Error(fail.gh === true ? 'gh できない' : fail.gh);
      return JSON.stringify(prs);
    }
    throw new Error(`想定外の呼び出し: ${cmd}`);
  };
}

const OID = 'a'.repeat(40);
const ghPr = {
  number: 11,
  title: 'PR',
  url: 'https://github.com/o/r/pull/11',
  isDraft: true,
  headRefName: 'c/p3-x',
  headRefOid: OID,
  author: { login: 'someone' },
  additions: 3,
  deletions: 1,
  body: '',
};
const md = (mark) => `## p3 第3回\n- [${mark}] X-1 [M] 作る\n`;
const baseFiles = {
  'origin/main:docs/schedule.json': JSON.stringify(schedule),
  'origin/main:docs/tasks/integration.md': md(' '),
  [`${OID}:docs/tasks/integration.md`]: md('x'),
};
const clock = { date: () => '2026-11-05', now: () => new Date('2026-11-05T03:00:00Z') };

test('main と PR の先頭コミットのタスクを読み、未マージの完了を反映する', async () => {
  const p = await collectProgress({ run: fakeRun(baseFiles, [ghPr]), ...clock });
  assert.equal(p.overall.pr, 1);
  assert.deepEqual(p.warnings, []);
  assert.equal(p.prs[0].branch, 'c/p3-x');
  assert.equal(p.prs[0].author, 'someone');
  assert.equal(p.fetchedAt, '2026-11-05 12:00:00');
});

test('フォークから出た PR も読めるように、PR の先頭（refs/pull）も取ってくる', async () => {
  const calls = [];
  const base = fakeRun(baseFiles, [ghPr]);
  const run = async (cmd, args) => {
    calls.push([cmd, ...args]);
    return base(cmd, args);
  };
  await collectProgress({ run, ...clock });
  const fetch = calls.find((c) => c[0] === 'git' && c[1] === 'fetch');
  assert.ok(fetch.includes('+refs/heads/*:refs/remotes/origin/*'));
  assert.ok(fetch.includes('+refs/pull/*/head:refs/remotes/origin/pr/*'));
});

test('fetch に失敗しても手元の情報で表示し、警告を出す', async () => {
  const p = await collectProgress({
    run: fakeRun(baseFiles, [ghPr], { fetch: true }),
    ...clock,
  });
  assert.equal(p.overall.pr, 1);
  assert.equal(p.warnings.length, 1);
  assert.match(p.warnings[0], /最新/);
});

test('gh が使えなければ main の情報だけで表示し、警告を出す', async () => {
  const p = await collectProgress({ run: fakeRun(baseFiles, [], { gh: true }), ...clock });
  assert.equal(p.overall.open, 1);
  assert.deepEqual(p.prs, []);
  assert.match(p.warnings[0], /未マージの PR を読めませんでした/);
});

test('ネットにつながらず gh が失敗したら、接続を確かめるよう案内する', async () => {
  const gh =
    'Command failed: gh pr list\nerror connecting to api.github.com\ncheck your internet connection';
  const p = await collectProgress({ run: fakeRun(baseFiles, [], { gh }), ...clock });
  assert.match(p.warnings[0], /GitHub につながらなかった/);
  assert.doesNotMatch(p.warnings[0], /gh auth login/);
});

test('gh の失敗の原因ごとに警告の文を変える', () => {
  assert.match(describeGhFailure('Could not resolve host: github.com'), /ネットの接続/);
  assert.match(describeGhFailure('getaddrinfo ENOTFOUND api.github.com'), /ネットの接続/);
  assert.match(
    describeGhFailure('To get started with GitHub CLI, please run:  gh auth login'),
    /gh auth login/,
  );
  assert.match(describeGhFailure('HTTP 401: Bad credentials'), /gh auth login/);
  assert.match(describeGhFailure('spawn gh ENOENT'), /gh（GitHub CLI）が見つからない/);
  assert.match(describeGhFailure('よく分からない失敗'), /ログ/);
});

test('fetch がネットの問題で失敗したら、そう伝える', async () => {
  const fetch =
    "fatal: unable to access 'https://github.com/o/r.git/': Could not resolve host: github.com";
  const p = await collectProgress({ run: fakeRun(baseFiles, [ghPr], { fetch }), ...clock });
  assert.match(p.warnings[0], /GitHub につながらなかった/);
  assert.match(p.warnings[0], /前回取得した内容/);
  assert.match(describeFetchFailure('何かの失敗'), /前回取得した内容/);
});

test('先頭コミットの形がおかしい PR は読まずに警告を出す', async () => {
  const run = fakeRun(baseFiles, [{ ...ghPr, headRefOid: '--output=/tmp/x' }]);
  const p = await collectProgress({ run, ...clock });
  assert.equal(p.overall.pr, 0);
  assert.match(p.warnings[0], /#11/);
});

test('PR のタスクファイルを読めなければ警告を出す', async () => {
  const run = fakeRun({ ...baseFiles, [`${OID}:docs/tasks/integration.md`]: undefined }, [ghPr]);
  const onlyMain = async (cmd, args) => {
    if (cmd === 'git' && args[0] === 'show' && args[1].startsWith(OID)) throw new Error('ない');
    return run(cmd, args);
  };
  const p = await collectProgress({ run: onlyMain, ...clock });
  assert.equal(p.overall.pr, 0);
  assert.match(p.warnings[0], /#11/);
});

test('schedule を読めなければエラーにする', async () => {
  await assert.rejects(collectProgress({ run: fakeRun({}, []), ...clock }));
});

test('main で [~] のタスクは部分的に完了と判定する', () => {
  const [t] = mergeTaskStatus([task('X-1', { partial: true })], []);
  assert.equal(t.status, 'partial');
});

test('未マージの PR で [~] のタスクは部分的に完了と判定する', () => {
  const [t] = mergeTaskStatus([task('X-1')], [pr(7, [task('X-1', { partial: true })])]);
  assert.equal(t.status, 'partial');
  assert.deepEqual(t.partialInPrs, [7]);
});

test('main で [~] でも、未マージの PR で [x] なら未マージの完了を優先する', () => {
  const [t] = mergeTaskStatus(
    [task('X-1', { partial: true })],
    [pr(8, [task('X-1', { done: true })])],
  );
  assert.equal(t.status, 'pr');
});

test('集計に部分的に完了の件数を含める', () => {
  const p = buildProgress({
    schedule,
    mainTasks: [task('X-1', { partial: true }), task('X-2', { done: true })],
    prs: [],
    date: '2026-11-05',
    fetchedAt: 'now',
  });
  assert.equal(p.overall.partial, 1);
  assert.equal(p.overall.merged, 1);
});

test('main のタスクファイルに読めない行があれば警告を出す', async () => {
  const files = {
    ...baseFiles,
    'origin/main:docs/tasks/integration.md': '## p3 第3回\n- [?] X-1 [M] 作る\n',
  };
  const p = await collectProgress({ run: fakeRun(files, []), ...clock });
  assert.equal(p.warnings.length, 1);
  assert.match(p.warnings[0], /^main: docs\/tasks\/integration\.md の 2 行目/);
});

test('PR のタスクファイルに読めない行があれば、PR 番号つきで警告を出す', async () => {
  const files = {
    ...baseFiles,
    [`${OID}:docs/tasks/integration.md`]: '## p3 第3回\n- [x] X-1 作る\n',
  };
  const p = await collectProgress({ run: fakeRun(files, [ghPr]), ...clock });
  assert.match(p.warnings[0], /^#11: docs\/tasks\/integration\.md の 2 行目/);
});

test('[~] で残りがほかの人のタスク待ちなら、担当者にとっては完了（待ち）と判定する', () => {
  const tasks = [
    task('INT-4-3', { partial: true, needs: ['QA-4-2'] }),
    task('QA-4-2', { owner: 'A' }),
    // 前提が自分のタスクなら、まだ部分的に完了のまま
    task('INT-4-4', { partial: true, needs: ['INT-4-5'] }),
    task('INT-4-5'),
  ];
  const byId = Object.fromEntries(mergeTaskStatus(tasks, []).map((t) => [t.id, t]));
  assert.equal(byId['INT-4-3'].status, 'waiting');
  assert.deepEqual(byId['INT-4-3'].waitingFor, ['QA-4-2（A）']);
  assert.equal(byId['INT-4-4'].status, 'partial');
});

test('前提が未マージの PR で完了していれば、待ちではなく部分的に完了に戻す', () => {
  const tasks = [
    task('INT-4-3', { partial: true, needs: ['QA-4-2'] }),
    task('QA-4-2', { owner: 'A' }),
  ];
  const [t] = mergeTaskStatus(tasks, [pr(9, [task('QA-4-2', { owner: 'A', done: true })])]);
  assert.equal(t.status, 'partial');
});

test('全員担当の [~] は、待たれている人のカードでは部分的に完了、待っている人のカードでは完了（待ち）', () => {
  const shared = task('QA-4-1', { owner: 'all', partial: true, waitsFor: ['A'] });
  const p = buildProgress({ schedule, mainTasks: [shared], prs: [], date: '2026-11-05' });
  const card = (id) => p.members.find((m) => m.id === id);
  assert.equal(card('C').tasks[0].status, 'waiting');
  assert.deepEqual(card('C').tasks[0].waitingFor, ['A の確認']);
  assert.equal(card('C').summary.waiting, 1);
  assert.equal(card('A').tasks[0].status, 'partial');
  // 全体の集計では、誰かの作業が残っているので部分的に完了のまま
  assert.equal(p.overall.partial, 1);
});

test('ほかの人を待っていても、自分の作業が残っているメンバーのカードでは部分的に完了のまま', () => {
  const shared = task('QA-3-1', {
    owner: 'all',
    partial: true,
    needs: ['QA-5-3'],
    waitsFor: ['C'],
  });
  const p = buildProgress({
    schedule,
    mainTasks: [shared, task('QA-5-3', { owner: 'A' })],
    prs: [],
    date: '2026-11-05',
  });
  const status = (id) =>
    p.members.find((m) => m.id === id).tasks.find((t) => t.id === 'QA-3-1').status;
  assert.equal(status('C'), 'partial');
  assert.equal(status('A'), 'partial');
});

test('メンバーのカードには、前の期間の main に入っていない自分のタスクを持ち越しとして先に出す', () => {
  const tasks = [
    task('C-1'),
    task('C-2', { period: 'p2' }),
    task('C-3', { period: 'p2', done: true }),
    task('C-4', { period: 'p2', partial: true, needs: ['A-1'] }),
    task('A-1', { owner: 'A', period: 'p2' }),
  ];
  const p = buildProgress({ schedule, mainTasks: tasks, prs: [], date: '2026-11-05' });
  const c = p.members.find((m) => m.id === 'C');
  assert.deepEqual(
    c.tasks.map((t) => [t.id, t.carried]),
    [
      ['C-2', true],
      ['C-4', true],
      ['C-1', false],
    ],
  );
  assert.equal(c.summary.total, 3);
  assert.equal(c.summary.waiting, 1);
});

test('まとめに、未マージの PR で完了したタスクの PR 番号を入れる', () => {
  const p = buildProgress({
    schedule,
    mainTasks: [task('X-1'), task('X-2')],
    prs: [
      pr(8, [task('X-1', { done: true }), task('X-2', { done: true })]),
      pr(5, [task('X-2', { done: true })]),
    ],
    date: '2026-11-05',
  });
  assert.deepEqual(p.overall.prNumbers, [5, 8]);
});

test('「前提:」が未マージの PR にしかなくても、その PR の前提で待ちを判定する', () => {
  const main = [task('INT-4-3', { partial: true }), task('QA-4-2', { owner: 'A' })];
  const head = [
    task('INT-4-3', { partial: true, needs: ['QA-4-2'] }),
    task('QA-4-2', { owner: 'A' }),
  ];
  const [t] = mergeTaskStatus(main, [pr(43, head)]);
  assert.equal(t.status, 'waiting');
  assert.deepEqual(t.waitingFor, ['QA-4-2（A）']);
});

test('main [ ] で、未マージの PR で [~] かつ前提がほかの人のタスクなら、待ちと判定する', () => {
  const main = [task('DT-5-1'), task('VO-4-1', { owner: 'A' })];
  const [t] = mergeTaskStatus(main, [
    pr(9, [task('DT-5-1', { partial: true, needs: ['VO-4-1'] })]),
  ]);
  assert.equal(t.status, 'waiting');
});

test('未マージの PR で書き換えた「残り:」を、main の文より優先して出す', () => {
  const main = [task('QA-5-1', { partial: true, remaining: '直してからやり直す' })];
  const [t] = mergeTaskStatus(main, [
    pr(47, [task('QA-5-1', { partial: true, remaining: 'B が確認表をやり直す' })]),
  ]);
  assert.equal(t.remaining, 'B が確認表をやり直す');
});

test('main [ ] で、未マージの PR で [~] にしたときも、その PR の「残り:」を出す', () => {
  const [t] = mergeTaskStatus(
    [task('DT-6-1')],
    [pr(9, [task('DT-6-1', { partial: true, remaining: '画面との結合の確認' })])],
  );
  assert.equal(t.status, 'partial');
  assert.equal(t.remaining, '画面との結合の確認');
});

test('PR に「残り:」がなければ main の「残り:」のまま', () => {
  const main = [task('QA-5-2', { partial: true, remaining: 'A の確認' })];
  const [t] = mergeTaskStatus(main, [pr(3, [task('QA-5-2', { partial: true, remaining: '' })])]);
  assert.equal(t.remaining, 'A の確認');
});

test('main で完了したタスクには、PR の「残り:」を出さない', () => {
  const main = [task('X-1', { done: true, remaining: '' })];
  const [t] = mergeTaskStatus(main, [
    pr(3, [task('X-1', { partial: true, remaining: '古い残り' })]),
  ]);
  assert.equal(t.remaining, '');
});
