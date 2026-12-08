import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ownWorkLeft,
  partialReviewLines,
  prioritize,
  priorityLines,
  waitingOn,
} from './task-priority.mjs';

const schedule = {
  periods: [{ id: 'p3' }, { id: 'p4' }, { id: 'p5' }, { id: 'p6' }],
};
const task = (id, over = {}) => ({
  area: 'integration',
  period: 'p5',
  done: false,
  partial: false,
  id,
  size: 'S',
  title: `${id} の作業`,
  owner: 'C',
  condition: '',
  remaining: '',
  needs: [],
  waitsFor: [],
  ...over,
});
const ids = (list) => list.map((x) => x.task.id);

test('ほかの人の終わっていないタスクが前提なら、その人の作業待ちになる', () => {
  const all = [task('INT-4-3', { needs: ['QA-4-2'] }), task('QA-4-2', { owner: 'A' })];
  assert.deepEqual(waitingOn(all[0], all, 'C'), ['QA-4-2（A）']);
  // 前提が終われば待ちではない
  const done = [all[0], task('QA-4-2', { owner: 'A', done: true })];
  assert.deepEqual(waitingOn(done[0], done, 'C'), []);
});

test('タスクのない確認待ち（@A）は、その人以外にとって待ちになる', () => {
  const t = task('QA-4-1', { owner: 'all', partial: true, waitsFor: ['A'] });
  assert.deepEqual(waitingOn(t, [t], 'C'), ['A の確認']);
  assert.deepEqual(waitingOn(t, [t], 'A'), []);
});

test('自分のタスクや全員のタスクが前提なら待ちにしない（自分で先に片づける）', () => {
  const all = [
    task('DT-6-4', { needs: ['DT-5-3', 'QA-5-1'] }),
    task('DT-5-3'),
    task('QA-5-1', { owner: 'all' }),
  ];
  assert.deepEqual(waitingOn(all[0], all, 'C'), []);
});

test('完了の判定を差し替えられる（進捗ページの未マージの完了を数えるため）', () => {
  const all = [task('INT-4-3', { needs: ['QA-4-2'] }), task('QA-4-2', { owner: 'A' })];
  assert.deepEqual(
    waitingOn(all[0], all, 'C', (t) => t.id === 'QA-4-2'),
    [],
  );
});

test('前提のないほかの人待ちのもの → 自分の次の作業の前提 → 古い順 → 待ち の順に並べる', () => {
  const all = [
    task('INT-5-1', { period: 'p5' }),
    task('DT-3-9', { period: 'p3' }),
    // 自分の DT-6-4 の前提
    task('DT-5-3', { period: 'p5' }),
    task('DT-6-4', { period: 'p5', needs: ['DT-5-3'] }),
    // B が待っている（前提なし）
    task('DT-5-2', { period: 'p5' }),
    task('WEB-5-1', { owner: 'B', needs: ['DT-5-2'] }),
    // A の作業待ち
    task('INT-4-3', { period: 'p4', needs: ['QA-4-2'] }),
    task('QA-4-2', { owner: 'A', period: 'p4' }),
  ];
  const list = prioritize(all, schedule, 'p5', 'C');
  assert.deepEqual(ids(list), ['DT-5-2', 'DT-5-3', 'DT-3-9', 'INT-5-1', 'DT-6-4', 'INT-4-3']);
  assert.deepEqual(list[0].waitedBy, ['WEB-5-1（B）']);
  assert.equal(list.at(-1).waiting.length, 1);
});

test('ほかの人が待っていても、自分の前提が残っていれば、その前提を先に置く', () => {
  const all = [
    task('DT-5-1', { period: 'p5' }),
    task('DT-5-2', { period: 'p5', needs: ['DT-5-1'] }),
    task('WEB-5-1', { owner: 'B', needs: ['DT-5-2'] }),
  ];
  assert.deepEqual(ids(prioritize(all, schedule, 'p5', 'C')), ['DT-5-1', 'DT-5-2']);
});

test('完了したもの・先の期間のもの・ほかの人のものは並べない。持ち越しには印を付ける', () => {
  const all = [
    task('DT-5-1', { done: true }),
    task('DT-6-1', { period: 'p6' }),
    task('VO-5-1', { owner: 'A' }),
    task('DT-4-1', { period: 'p4' }),
  ];
  const list = prioritize(all, schedule, 'p5', 'C');
  assert.deepEqual(ids(list), ['DT-4-1']);
  assert.equal(list[0].carried, true);
});

test('一覧では、進められるものと待ちのものを見出しで分け、理由を添える', () => {
  const all = [
    task('DT-4-1', { period: 'p4' }),
    task('INT-4-3', { period: 'p4', needs: ['QA-4-2'] }),
    task('QA-4-2', { owner: 'A', period: 'p4', needs: ['DT-4-1'] }),
  ];
  const sched = {
    periods: [
      { id: 'p4', label: '第4回' },
      { id: 'p5', label: '第5回' },
    ],
  };
  const lines = priorityLines(all, sched, 'p5', 'C', (t) => `- ${t.id}`, '# ');
  assert.deepEqual(lines, [
    '# 取り組む順（上から）:',
    '- DT-4-1（第4回から持ち越し／待っている人: QA-4-2（A））',
    '# ほかの人の作業待ち（今は進められない）:',
    '- INT-4-3（第4回から持ち越し／待ち: QA-4-2（A））',
  ]);
});

test('@自分 の確認や、自分・全員の前提が残っていれば、自分の作業が残っていると判定する', () => {
  const all = [
    task('QA-3-1', { owner: 'all', waitsFor: ['B'], needs: ['QA-5-3'] }),
    task('QA-5-3', { owner: 'A' }),
  ];
  assert.equal(ownWorkLeft(all[0], all, 'B'), true);
  assert.equal(ownWorkLeft(all[0], all, 'A'), true);
  assert.equal(ownWorkLeft(all[0], all, 'C'), false);
});

test('部分的に完了のタスクを、進んだかを確かめる一覧にする（待ち・前提が終わった・自分の残り）', () => {
  const all = [
    task('INT-4-3', { period: 'p4', partial: true, needs: ['QA-4-2'] }),
    task('QA-4-2', { owner: 'A', period: 'p4' }),
    task('INT-4-4', { period: 'p4', partial: true, needs: ['QA-4-5'] }),
    task('QA-4-5', { owner: 'A', period: 'p4', done: true }),
    task('QA-4-1', { owner: 'all', period: 'p4', partial: true, waitsFor: ['A'] }),
    task('INT-5-2', { partial: true, remaining: '画像を撮る' }),
    // 先の期間・ほかの人のものは出さない
    task('INT-6-1', { period: 'p6', partial: true }),
    task('VO-5-1', { owner: 'A', partial: true }),
  ];
  const lines = partialReviewLines(all, schedule, 'p5', 'C', '# ');
  assert.equal(lines.length, 5);
  assert.match(lines[0], /^# 部分的に完了のタスク 4 件/);
  assert.match(lines[0], /ユーザーに確認/);
  assert.match(lines[1], /INT-4-3.*待ち: QA-4-2（A）/);
  assert.match(lines[2], /INT-4-4.*前提は終わった/);
  assert.match(lines[3], /QA-4-1.*待ち: A の確認/);
  assert.match(lines[4], /INT-5-2.*残り: 画像を撮る/);
  assert.deepEqual(partialReviewLines([], schedule, 'p5', 'C'), []);
});
