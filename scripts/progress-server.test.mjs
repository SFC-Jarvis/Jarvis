import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderPage } from './progress-page.mjs';
import { createProgressServer, LISTEN_HOST } from './progress-server.mjs';

const task = (over = {}) => ({
  id: 'X-1',
  title: '作業',
  owner: 'C',
  size: 'M',
  status: 'open',
  doneInPrs: [],
  mentionedInPrs: [],
  ...over,
});
const summary = { total: 1, merged: 0, pr: 0, partial: 0, working: 0, open: 1 };
const progress = (over = {}) => ({
  date: '2026-11-05',
  fetchedAt: '2026-11-05 12:00:00',
  current: { id: 'p3', label: '第3回', end: '2026-11-12', goal: '単体で動く', daysLeft: 7 },
  overall: summary,
  periods: [
    {
      id: 'p3',
      label: '第3回',
      end: '2026-11-12',
      goal: '単体で動く',
      isCurrent: true,
      summary,
      tasks: [task()],
    },
  ],
  members: [{ id: 'C', name: 'Sota', summary, tasks: [task()] }],
  prs: [],
  warnings: [],
  ...over,
});

test('タスクの状態を文字で表示する', () => {
  const html = renderPage(
    progress({
      members: [
        {
          id: 'C',
          name: 'Sota',
          summary,
          tasks: [
            task({ id: 'M-1', status: 'merged' }),
            task({ id: 'P-1', status: 'pr', doneInPrs: [11] }),
            task({ id: 'W-1', status: 'working', mentionedInPrs: [12] }),
            task({ id: 'O-1', status: 'open' }),
          ],
        },
      ],
    }),
  );
  for (const label of ['完了（main）', '完了（未マージ）', '作業中（PR あり）', '未完了']) {
    assert.ok(html.includes(label), label);
  }
  assert.ok(html.includes('#11'));
  assert.ok(html.includes('#12'));
  assert.ok(html.includes('残り 7 日'));
});

test('PR のタイトルやタスク名の HTML を無害化する', () => {
  const evil = '<script>alert(1)</script>';
  const html = renderPage(
    progress({
      members: [{ id: 'C', name: evil, summary, tasks: [task({ title: evil })] }],
      prs: [
        {
          number: 1,
          title: evil,
          url: 'https://github.com/o/r/pull/1',
          isDraft: false,
          branch: evil,
          author: evil,
          additions: 0,
          deletions: 0,
        },
      ],
      warnings: [evil],
    }),
  );
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('GitHub 以外の URL はリンクにしない', () => {
  const html = renderPage(
    progress({
      prs: [
        {
          number: 1,
          title: 'PR',
          url: 'javascript:alert(1)',
          isDraft: false,
          branch: 'x',
          author: 'y',
          additions: 0,
          deletions: 0,
        },
      ],
    }),
  );
  assert.ok(!html.includes('javascript:'));
});

test('取得日時と警告を表示する', () => {
  const html = renderPage(progress({ warnings: ['警告の文'] }));
  assert.ok(html.includes('警告の文'));
  assert.ok(html.includes('2026-11-05 12:00:00'));
});

async function withServer(options, fn) {
  const server = createProgressServer(options);
  await new Promise((resolve) => server.listen(0, LISTEN_HOST, resolve));
  const base = `http://${LISTEN_HOST}:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('待ち受けは 127.0.0.1 だけ', () => {
  assert.equal(LISTEN_HOST, '127.0.0.1');
});

test('トップページで進捗の HTML を返す', async () => {
  await withServer({ load: async () => progress() }, async (base) => {
    const res = await fetch(base);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
    assert.ok((await res.text()).includes('第3回'));
  });
});

test('期限内は再取得せず、refresh を付けると再取得する', async () => {
  let calls = 0;
  const load = async () => {
    calls += 1;
    return progress();
  };
  await withServer({ load, ttlMs: 60_000 }, async (base) => {
    await (await fetch(base)).text();
    await (await fetch(base)).text();
    assert.equal(calls, 1);
    await (await fetch(`${base}/?refresh=1`)).text();
    assert.equal(calls, 2);
  });
});

test('取得に失敗したら原因を画面に出さず 500 を返し、次回は取り直す', async () => {
  let calls = 0;
  const load = async () => {
    calls += 1;
    if (calls === 1) throw new Error('秘密の内部情報');
    return progress();
  };
  const originalError = console.error;
  console.error = () => {};
  try {
    await withServer({ load }, async (base) => {
      const res = await fetch(base);
      assert.equal(res.status, 500);
      assert.ok(!(await res.text()).includes('秘密の内部情報'));
      assert.equal((await fetch(base)).status, 200);
    });
  } finally {
    console.error = originalError;
  }
});

test('/health は進捗を取得せずに応答する', async () => {
  let calls = 0;
  const load = async () => {
    calls += 1;
    return progress();
  };
  await withServer({ load }, async (base) => {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal(calls, 0);
  });
});

test('GET 以外は 405、知らないパスは 404 を返す', async () => {
  await withServer({ load: async () => progress() }, async (base) => {
    assert.equal((await fetch(base, { method: 'POST' })).status, 405);
    assert.equal((await fetch(`${base}/nope`)).status, 404);
  });
});

test('Host がローカルでなければ 403 を返す', async () => {
  const { request } = await import('node:http');
  await withServer({ load: async () => progress() }, async (base) => {
    const status = await new Promise((resolve, reject) => {
      const req = request(base, { headers: { Host: 'evil.example' } }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(status, 403);
  });
});

test('部分的に完了のタスクは状態と残りの作業を表示する', () => {
  const s = { total: 1, merged: 0, pr: 0, partial: 1, working: 0, open: 0 };
  const html = renderPage(
    progress({
      overall: s,
      members: [
        {
          id: 'C',
          name: 'Sota',
          summary: s,
          tasks: [task({ status: 'partial', remaining: '<A> の確認' })],
        },
      ],
    }),
  );
  assert.match(html, /部分的に完了/);
  assert.match(html, /残り: &lt;A&gt; の確認/);
  assert.match(html, /部分 1/);
});

test('ほかの人の作業待ちのタスクは、担当者の分は完了として数え、何を待っているかを表示する', () => {
  const s = { total: 2, merged: 1, pr: 0, partial: 0, waiting: 1, working: 0, open: 0 };
  const html = renderPage(
    progress({
      overall: s,
      members: [
        {
          id: 'C',
          name: 'Sota',
          summary: s,
          tasks: [task({ status: 'waiting', waitingFor: ['QA-4-2（A）', '<B> の確認'] })],
        },
      ],
    }),
  );
  assert.match(html, /自分の分は完了/);
  assert.match(html, /待ち: QA-4-2（A）・&lt;B&gt; の確認/);
  assert.match(html, /<b>2 \/ 2<\/b> 件完了/);
  assert.match(html, /待ち 1/);
});

test('未マージや待ちを含む完了の数には * を付け、内訳と PR 番号を添える', () => {
  const s = {
    total: 5,
    merged: 3,
    pr: 1,
    partial: 0,
    waiting: 1,
    working: 0,
    open: 0,
    prNumbers: [40],
  };
  const html = renderPage(progress({ overall: s }));
  assert.match(html, /<b>5 \/ 5<\/b> 件完了<sup>\*<\/sup>/);
  assert.match(html, /未マージの PR 1 件（<a href="#pr-40">#40<\/a>）/);
  assert.match(html, /ほかの人の作業待ち 1 件/);
  const all = { total: 1, merged: 1, pr: 0, partial: 0, waiting: 0, working: 0, open: 0 };
  assert.doesNotMatch(renderPage(progress({ overall: all, members: [] })), /<sup>\*/);
});

test('期間ごとの一覧を担当者ごとに分け、カードの持ち越しには印を付ける', () => {
  const html = renderPage(
    progress({
      periods: [
        {
          id: 'p3',
          label: '第3回',
          end: '2026-11-12',
          goal: '単体で動く',
          isCurrent: true,
          summary,
          tasks: [
            task({ id: 'Q-1', owner: 'all' }),
            task({ id: 'C-1' }),
            task({ id: 'A-1', owner: 'A' }),
          ],
        },
      ],
      members: [
        { id: 'A', name: 'メンバーA', summary, tasks: [] },
        {
          id: 'C',
          name: 'Sota',
          summary,
          tasks: [task({ id: 'C-0', carried: true, carriedFrom: '第2回' })],
        },
      ],
    }),
  );
  const at = (s) => html.indexOf(s);
  assert.ok(at('class="group">担当 A') > 0);
  assert.ok(at('class="group">担当 A') < at('<code>A-1</code>'));
  assert.ok(at('<code>A-1</code>') < at('class="group">担当 C'));
  assert.ok(at('class="group">担当 C') < at('<code>C-1</code>'));
  assert.ok(at('<code>C-1</code>') < at('class="group">全員'));
  assert.match(html, /第2回から持ち越し/);
});

test('完了の数のすぐ後ろの括弧に、未確定の内訳だけを出し、残りは別に出す', () => {
  const s = {
    total: 9,
    merged: 2,
    pr: 1,
    partial: 1,
    waiting: 5,
    working: 0,
    open: 0,
    prNumbers: [43],
  };
  const html = renderPage(progress({ overall: s }));
  assert.match(
    html,
    /<b>8 \/ 9<\/b> 件完了<sup>\*<\/sup> <span class="pending">（うち 未マージの PR 1 件（<a href="#pr-43">#43<\/a>）・ほかの人の作業待ち 5 件）<\/span>/,
  );
  assert.match(html, /残り: 部分 1・作業中 0・未完了 0/);
});

test('読み込みが表示のコードも返したら、そのコードでページを作る（main のコードを使うとき）', async () => {
  const load = async () => ({
    progress: progress(),
    renderPage: () => 'main の表示',
    sha: 'a'.repeat(40),
  });
  await withServer({ load }, async (base) => {
    const res = await fetch(`${base}/`);
    assert.equal(await res.text(), 'main の表示');
  });
});
