import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  carriedOver,
  daysUntil,
  findMalformedTasks,
  findPeriod,
  fmtCarried,
  fmtTask,
  isMine,
  loadSchedule,
  loadTasks,
  loadTaskWarnings,
  parseTasks,
  progressCell,
} from './jarvis.mjs';

const s = loadSchedule();

test('日付から期間を決める（発表日はその期間に含む）', () => {
  assert.equal(findPeriod(s, '2026-10-29').id, 'p2');
  assert.equal(findPeriod(s, '2026-10-30').id, 'p3');
  assert.equal(findPeriod(s, '2026-11-26').id, 'p4');
  assert.equal(findPeriod(s, '2027-01-21').id, 'final');
  assert.equal(findPeriod(s, '2026-09-01').id, 'p1');
  assert.equal(findPeriod(s, '2027-03-01').id, 'final');
});

test('期間が隙間なく連続している', () => {
  for (let i = 1; i < s.periods.length; i++) {
    assert.equal(daysUntil(s.periods[i - 1].end, s.periods[i].start), 1, s.periods[i].id);
  }
});

test('タスクの書式を読める', () => {
  const md = [
    '## p3 第3回',
    '- [ ] X-1 [M] 作る @A',
    '  - 完了条件: 動く',
    '- [x] X-2 [S] 確認する',
  ].join('\n');
  const ts = parseTasks(md, 'qa', 'all');
  assert.deepEqual(
    ts.map((t) => [t.id, t.size, t.owner, t.done, t.condition]),
    [
      ['X-1', 'M', 'A', false, '動く'],
      ['X-2', 'S', 'all', true, ''],
    ],
  );
  assert.ok(isMine(ts[1], 'B'));
  assert.ok(!isMine(ts[0], 'B'));
});

test('docs/tasks の全タスクが読め、ID が重複しない', () => {
  const ts = loadTasks(s);
  assert.ok(ts.length > 30);
  const ids = ts.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const t of ts)
    assert.ok(
      s.periods.some((p) => p.id === t.period),
      t.id,
    );
});

test('[~] は部分的に完了として読み、残りの作業も読む', () => {
  const md = [
    '## p3 第3回',
    '- [~] X-1 [M] 作る',
    '  - 完了条件: 全員で確認した',
    '  - 残り: A・B の確認',
  ].join('\n');
  const [t] = parseTasks(md, 'qa', 'C');
  assert.equal(t.done, false);
  assert.equal(t.partial, true);
  assert.equal(t.condition, '全員で確認した');
  assert.equal(t.remaining, 'A・B の確認');
});

test('[ ] と [x] は部分的に完了にならない', () => {
  const md = ['## p3 第3回', '- [ ] X-1 [M] 作る', '- [x] X-2 [S] 確認する'].join('\n');
  assert.deepEqual(
    parseTasks(md, 'qa', 'C').map((t) => t.partial),
    [false, false],
  );
});

test('部分的に完了のタスクは [~] と残りの作業を表示する', () => {
  const t = {
    area: 'qa',
    id: 'X-1',
    size: 'M',
    title: '作る',
    owner: 'C',
    done: false,
    partial: true,
    condition: '動く',
    remaining: 'A の確認',
  };
  const out = fmtTask(t, { areas: { qa: { name: '品質保証' } } });
  assert.match(out, /- \[~\] X-1 \[M\]/);
  assert.match(out, /残り: A の確認/);
});

test('進捗表のセルに部分的に完了の件数を添える', () => {
  assert.equal(progressCell([{ done: true }, { partial: true }, {}]), '1/3（部分 1）');
  assert.equal(progressCell([{ done: true }, {}]), '1/2');
  assert.equal(progressCell([]), '—');
});

test('タスクに見えるのに書式が違う行を、行番号つきで見つける', () => {
  const md = [
    '## p3 第3回',
    '- [x] X-1 [M] 正しい行',
    '- [?] X-2 [M] 知らない印',
    '- [ ] X-3 作る（規模がない）',
    '  - [x] X-4 [S] 字下げされている',
    '  - 完了条件: これはタスクではない',
    '- 普通の箇条書き',
  ].join('\n');
  assert.deepEqual(
    findMalformedTasks(md).map((m) => m.line),
    [3, 4, 5],
  );
});

test('期間の見出しより前にあるタスクも、読めない行として見つける', () => {
  const md = ['- [ ] X-1 [M] 見出しの前', '## p3 第3回', '- [ ] X-2 [M] 正しい行'].join('\n');
  assert.deepEqual(
    findMalformedTasks(md).map((m) => m.line),
    [1],
  );
});

test('docs/tasks に、タスクとして読めない行がない', () => {
  assert.deepEqual(loadTaskWarnings(s), []);
});

/** 持ち越しのテスト用の小さな日程とタスク */
const carrySchedule = {
  periods: [
    { id: 'p3', label: '第3回' },
    { id: 'p4', label: '第4回' },
    { id: 'p5', label: '第5回' },
    { id: 'p6', label: '第6回' },
  ],
  areas: { voice: { name: '音声' }, qa: { name: '品質保証' } },
};
const task = (over) => ({
  area: 'voice',
  period: 'p4',
  done: false,
  partial: false,
  id: 'VO-4-1',
  size: 'L',
  title: '声の 1 往復',
  owner: 'A',
  condition: '',
  remaining: '',
  ...over,
});

test('前の期間の終わっていない自分のタスクを、持ち越しとして古い順に返す', () => {
  const tasks = [
    task({ id: 'VO-4-1' }),
    task({ id: 'VO-3-1', period: 'p3' }),
    task({ id: 'VO-3-2', period: 'p3', partial: true, remaining: '実際のマイク' }),
    task({ id: 'QA-3-1', period: 'p3', area: 'qa', owner: 'all' }),
  ];
  assert.deepEqual(
    carriedOver(tasks, carrySchedule, 'p5', 'A').map((t) => t.id),
    ['VO-3-1', 'VO-3-2', 'QA-3-1', 'VO-4-1'],
  );
});

test('完了したもの・今と先の期間のもの・ほかの人のものは持ち越さない', () => {
  const tasks = [
    task({ id: 'VO-4-1', done: true }),
    task({ id: 'VO-5-1', period: 'p5' }),
    task({ id: 'VO-6-1', period: 'p6' }),
    task({ id: 'WEB-4-2', owner: 'B' }),
  ];
  assert.deepEqual(carriedOver(tasks, carrySchedule, 'p5', 'A'), []);
  // メンバーが決まっていなければ全員分
  assert.deepEqual(
    carriedOver(tasks, carrySchedule, 'p5', 'all').map((t) => t.id),
    ['WEB-4-2'],
  );
});

test('持ち越しのタスクは、どの期間からかと残りの作業を添えて表示する', () => {
  const line = fmtCarried(
    task({ id: 'VO-3-2', period: 'p3', partial: true, remaining: '実際のマイク' }),
    carrySchedule,
  );
  assert.match(line, /^ {2}- \[~\] VO-3-2 \[L\] \(音声\)/);
  assert.match(line, /（第3回から持ち越し）/);
  assert.match(line, /残り: 実際のマイク/);
});

test('「前提:」の行から、先に必要なタスクと、タスクのない確認待ちを読む', () => {
  const text = [
    '## p4 第4回',
    '- [~] QA-4-1 [M] 会話のテスト @all',
    '  - 完了条件: 10 問すべて ○',
    '  - 前提: @A（A の PC での確認）',
    '- [ ] INT-4-3 [S] 安全設定',
    '  - 前提: QA-4-2・VO-4-1',
    '- [ ] INT-4-4 [S] 前提なし',
  ].join('\n');
  const [qa, int3, int4] = parseTasks(text, 'qa', 'C');
  assert.deepEqual(qa.waitsFor, ['A']);
  assert.deepEqual(qa.needs, []);
  assert.deepEqual(int3.needs, ['QA-4-2', 'VO-4-1']);
  assert.deepEqual(int4.needs, []);
  assert.deepEqual(int4.waitsFor, []);
});
