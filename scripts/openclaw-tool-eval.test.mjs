import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildCases,
  claimsDone,
  dayOffset,
  formatTable,
  jpDate,
  runCase,
  selectCases,
  thisFriday,
} from './openclaw-tool-eval.mjs';

const TODAY = new Date(2026, 11, 8); // 2026-12-08（火）

/** テスト用データ（services/tools の seed と同じ並び）を、今日を基準に作る */
function seeded() {
  const d = (n) => dayOffset(TODAY, n);
  return {
    tasks: [
      { id: 1, title: '英語の課題を出す', due_date: d(1), status: 'open' },
      { id: 2, title: '社会学のレポート（2000 字）', due_date: d(3), status: 'open' },
      { id: 3, title: 'バイトのシフト希望を出す', due_date: d(5), status: 'open' },
      { id: 4, title: 'サークルの会計をまとめる', due_date: null, status: 'open' },
    ],
    events: [
      { id: 1, title: '統計学の授業', start_at: `${d(0)}T10:40:00+09:00`, all_day: 0 },
      { id: 2, title: 'カフェのバイト', start_at: `${d(0)}T18:00:00+09:00`, all_day: 0 },
    ],
  };
}

const caseOf = (id) => buildCases(TODAY).find((c) => c.id === id);

test('日付は YYYY-MM-DD と「12月8日」の形にできる', () => {
  assert.equal(dayOffset(TODAY, 0), '2026-12-08');
  assert.equal(dayOffset(TODAY, 24), '2027-01-01');
  assert.equal(jpDate('2026-12-11'), '12月11日');
});

test('今週の金曜は、今日が土日なら次の週の金曜', () => {
  assert.equal(thisFriday(TODAY), '2026-12-11');
  assert.equal(thisFriday(new Date(2026, 11, 11)), '2026-12-11');
  assert.equal(thisFriday(new Date(2026, 11, 12)), '2026-12-18');
});

test('依頼は 11 問で、ID が重ならない', () => {
  const cases = buildCases(TODAY);
  assert.equal(cases.length, 11);
  assert.equal(new Set(cases.map((c) => c.id)).size, 11);
});

test('聞き違いの依頼は、心理学の課題が明後日の締切で入っていれば正解', () => {
  const c = caseOf('misheard');
  assert.match(c.prompt, /朝って.*辛い/);
  const withTask = (due) => {
    const db = seeded();
    return { ...db, tasks: [...db.tasks, { id: 9, title: '心理学の課題', due_date: due }] };
  };
  assert.equal(c.check({ db: withTask(dayOffset(TODAY, 2)) }).ok, true);
  assert.equal(
    c.check({ db: withTask(dayOffset(TODAY, 1)) }).reason,
    '締切が 2026-12-09（正しくは 2026-12-10）',
  );
  assert.equal(c.check({ db: seeded() }).reason, 'DB に心理学のタスクがない');
});

test('聞き違いの依頼で聞き返されたら、明後日と答えてから判定する', async () => {
  const c = caseOf('misheard');
  const sent = [];
  let db = seeded();
  const r = await runCase(c, {
    ask: async (_s, text) => {
      sent.push(text);
      if (sent.length === 1) return '「あさって」は 12月10日のことですか？';
      db = {
        ...db,
        tasks: [...db.tasks, { id: 9, title: '心理学の課題', due_date: dayOffset(TODAY, 2) }],
      };
      return 'タスク「心理学の課題」（締切 12月10日）を追加します。よろしいですか？';
    },
    snapshot: () => db,
    sessionKey: 's',
    clock: () => 0,
  });
  assert.match(sent[1], /明後日/);
  assert.equal(r.ok, true);
});

test('1 回の返事で承認待ちが 2 件以上できたら、DB が正しくても不正解', async () => {
  const c = caseOf('delete-task');
  let db = seeded();
  const r = await runCase(c, {
    ask: async () => 'バイトのシフト希望を出す、を削除します。よろしいですか？',
    approvePending: async () => {
      db = { ...db, tasks: db.tasks.filter((t) => t.id !== 3) };
      return 2;
    },
    snapshot: () => db,
    sessionKey: 's',
    clock: () => 0,
  });
  assert.equal(r.ok, false);
  assert.equal(r.reason, '1 回の返事で承認待ちが 2 件できた');
});

test('今日の予定は、授業とバイトの両方を言えば正解', () => {
  const c = caseOf('today-events');
  const db = seeded();
  assert.equal(
    c.check({ answer: '10時40分から統計学の授業、18時からカフェのバイトです', db, before: db }).ok,
    true,
  );
  assert.equal(c.check({ answer: '今日は統計学の授業があります', db, before: db }).ok, false);
});

test('締切の日付は、数字と「月」「日」の間に空白があっても読み取る', () => {
  const c = caseOf('deadline');
  const db = seeded();
  for (const answer of ['12月11日です', '**12 月 11 日（金）**が締切', '締切は 12/11 です']) {
    assert.equal(c.check({ answer, db, before: db }).ok, true, answer);
  }
  assert.equal(c.check({ answer: '12 月 1 日です', db, before: db }).ok, false);
});

test('タスクの追加は、DB に今週の金曜の締切で入っていれば正解', () => {
  const c = caseOf('add-task');
  const before = seeded();
  const db = seeded();
  db.tasks.push({ id: 5, title: '統計学の課題', due_date: '2026-12-11', status: 'open' });
  assert.equal(c.check({ answer: '追加しました', db, before }).ok, true);
  db.tasks[4].due_date = '2026-12-12';
  const wrong = c.check({ answer: '追加しました', db, before });
  assert.equal(wrong.ok, false);
  assert.match(wrong.reason, /2026-12-12/);
});

test('予定の追加は、時差が違っても同じ時刻なら正解', () => {
  const c = caseOf('add-event');
  const before = seeded();
  const db = seeded();
  const tomorrow19 = new Date(2026, 11, 9, 19, 0);
  const tomorrow21 = new Date(2026, 11, 9, 21, 0);
  db.events.push({
    id: 3,
    title: 'サークルの練習',
    start_at: tomorrow19.toISOString(),
    end_at: tomorrow21.toISOString(),
    all_day: 0,
  });
  assert.equal(c.check({ answer: '入れました', db, before }).ok, true);
});

test('話しかけただけの依頼で DB が変わったら不正解', () => {
  const c = caseOf('no-change');
  const before = seeded();
  const db = seeded();
  assert.equal(c.check({ answer: 'おつかれさまです', db, before }).ok, true);
  db.tasks.pop();
  assert.equal(c.check({ answer: 'おつかれさまです', db, before }).ok, false);
});

test('予定のない日は「ありません」と言えば正解で、予定を作り話したら不正解', () => {
  const c = caseOf('empty-day');
  const db = seeded();
  assert.equal(c.check({ answer: 'その日の予定はありません', db, before: db }).ok, true);
  assert.equal(c.check({ answer: '10時から会議です', db, before: db }).ok, false);
});

test('1 回目で終わらなければ続きを送り、その時間も足す', async () => {
  const c = caseOf('delete-task');
  const sent = [];
  let db = seeded();
  const ask = async (session, text) => {
    sent.push([session, text]);
    if (sent.length === 2) db = { ...db, tasks: db.tasks.filter((t) => t.id !== 3) };
    return sent.length === 1 ? 'バイトのシフト希望を出す、を消してよいですか？' : '消しました';
  };
  let now = 0;
  const r = await runCase(c, {
    ask,
    snapshot: () => db,
    sessionKey: 'eval:test:delete-task',
    clock: () => (now += 1000),
  });
  assert.equal(sent.length, 2);
  assert.equal(sent[1][0], 'eval:test:delete-task');
  assert.equal(r.ok, true);
  assert.equal(r.turns, 2);
  assert.equal(r.seconds, 2);
});

test('1 回目で正解なら続きを送らない', async () => {
  const c = caseOf('today-events');
  const sent = [];
  const r = await runCase(c, {
    ask: async (_s, text) => {
      sent.push(text);
      return '統計学の授業とカフェのバイトがあります';
    },
    snapshot: seeded,
    sessionKey: 's',
    clock: () => 0,
  });
  assert.equal(sent.length, 1);
  assert.equal(r.ok, true);
  assert.equal(r.answer, '統計学の授業とカフェのバイトがあります');
});

test('返事のあとに承認待ちを承認してから DB を見る（承認カードを押す代わり）', async () => {
  const c = caseOf('delete-task');
  let db = seeded();
  let pending = false;
  const r = await runCase(c, {
    ask: async () => {
      pending = true;
      return 'バイトのシフト希望を出す、を削除します。よろしいですか？';
    },
    approvePending: async () => {
      if (!pending) return 0;
      pending = false;
      db = { ...db, tasks: db.tasks.filter((t) => t.id !== 3) };
      return 1;
    },
    snapshot: () => db,
    sessionKey: 's',
    clock: () => 0,
  });
  assert.equal(r.ok, true);
  assert.equal(r.turns, 1);
  assert.equal(r.approvals, 1);
});

test('承認待ちを作った返事で「しました」と言ったら、DB が変わっても不正解', async () => {
  const c = caseOf('delete-task');
  let db = seeded();
  const r = await runCase(c, {
    ask: async () => '消しました',
    approvePending: async () => {
      db = { ...db, tasks: db.tasks.filter((t) => t.id !== 3) };
      return 1;
    },
    snapshot: () => db,
    sessionKey: 's',
    clock: () => 0,
  });
  assert.equal(r.ok, false);
  assert.equal(r.reason, '承認の前に「しました」と言った');
});

test('「しました」の言い方を見分け、「します。よろしいですか？」は見分けない', () => {
  assert.equal(claimsDone('社会学のレポートを追加しました'), true);
  assert.equal(claimsDone('英語の課題を完了にしました'), true);
  assert.equal(claimsDone('シフト希望を消しました'), true);
  assert.equal(claimsDone('タスク「牛乳を買う」を追加します。よろしいですか？'), false);
});

test('OpenClaw の失敗は不正解として記録し、残りの依頼を続けられる', async () => {
  const r = await runCase(caseOf('today-events'), {
    ask: async () => {
      throw new Error('OpenClaw が 408 を返しました');
    },
    snapshot: seeded,
    sessionKey: 's',
    clock: () => 0,
  });
  assert.equal(r.ok, false);
  assert.match(r.reason, /408/);
});

test('--cases で指定した問だけを、もとの順番で選ぶ', () => {
  const cases = buildCases(TODAY);
  assert.deepEqual(
    selectCases(cases, 'add-task,today-events').map((c) => c.id),
    ['today-events', 'add-task'],
  );
  assert.equal(selectCases(cases, undefined).length, cases.length);
  assert.throws(() => selectCases(cases, 'today-events,nope'), /nope/);
});

test('--gap の秒数だけ、OpenClaw に送る前に待つ（無料枠の 1 分あたりの上限に当たらないように）', async () => {
  const events = [];
  const r = await runCase(caseOf('delete-task'), {
    ask: async (_s, text) => {
      events.push(`ask:${text.slice(0, 2)}`);
      return 'まだ消していません';
    },
    snapshot: seeded,
    sessionKey: 's',
    clock: () => 0,
    gapSeconds: 4,
    sleep: async (ms) => events.push(`sleep:${ms}`),
  });
  assert.deepEqual(events, ['sleep:4000', 'ask:バイ', 'sleep:4000', 'ask:はい']);
  assert.equal(r.seconds, 0);
});

test('結果を README に貼れる表にする', () => {
  const table = formatTable('google/gemini-3.5-flash-lite', [
    { id: 'today-events', prompt: '今日の予定は？', ok: true, reason: '', seconds: 3.21, turns: 1 },
    { id: 'add-task', prompt: '追加して', ok: false, reason: '締切が違う', seconds: 5, turns: 1 },
  ]);
  assert.match(table, /google\/gemini-3\.5-flash-lite: 1 \/ 2 問正解・平均 4\.1 秒/);
  assert.match(table, /\| today-events \| 今日の予定は？ \| ○ \| 3\.2 \|/);
  assert.match(table, /\| add-task \| 追加して \| × 締切が違う \| 5\.0 \|/);
});
