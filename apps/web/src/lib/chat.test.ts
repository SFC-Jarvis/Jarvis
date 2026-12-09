import {
  ChatRequestError,
  type Conversation,
  createConversation,
  createMessage,
  formatElapsed,
  formatUpdatedAt,
  groupByDay,
  isLongText,
  LINE_CHARS,
  makeTitle,
  RateLimitError,
  sendChat,
  sessionKeyOf,
} from './chat';

const NOW = new Date('2026-11-10T08:41:00+09:00');

const conversationWith = (text: string): Conversation => ({
  ...createConversation('c1', NOW),
  messages: [createMessage('m1', 'user', text, NOW)],
});

describe('makeTitle', () => {
  it('最初の発言の先頭 20 文字をタイトルにする', () => {
    expect(makeTitle('あいうえおかきくけこさしすせそたちつてとなにぬねの')).toBe(
      'あいうえおかきくけこさしすせそたちつてと',
    );
  });

  it('改行や連続した空白は 1 つの空白にまとめる', () => {
    expect(makeTitle('  今日の\n\n予定   は？ ')).toBe('今日の 予定 は？');
  });

  it('空なら「新しい会話」', () => {
    expect(makeTitle('   ')).toBe('新しい会話');
  });
});

describe('会話とメッセージ', () => {
  it('会話ごとのセッションキーは web:<会話ID>', () => {
    expect(sessionKeyOf('abc')).toBe('web:abc');
  });

  it('新しい会話はメッセージが空でタイトルは「新しい会話」', () => {
    const c = createConversation('c1', NOW);
    expect(c).toEqual({
      id: 'c1',
      title: '新しい会話',
      messages: [],
      updatedAt: NOW.toISOString(),
    });
  });
});

describe('sendChat', () => {
  it('/api/chat に会話のメッセージとセッションキーを送り、返答を返す', async () => {
    const fetchFn = vi.fn().mockResolvedValue(Response.json({ reply: '予定は 2 件です' }));
    const reply = await sendChat(conversationWith('今日の予定は？'), fetchFn);

    expect(reply).toBe('予定は 2 件です');
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/chat');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      messages: [{ role: 'user', content: '今日の予定は？' }],
      sessionKey: 'web:c1',
    });
  });

  it('エラーの返事なら ChatRequestError を投げる', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(Response.json({ error: 'OpenClaw が 500 を返しました' }, { status: 502 }));
    await expect(sendChat(conversationWith('こんにちは'), fetchFn)).rejects.toThrow(
      ChatRequestError,
    );
  });

  it('上限で止まったら、どの上限か・戻る時刻を持った RateLimitError を投げる', async () => {
    const rateLimit = { limit: 'rpm', quotaValue: 15, retryAt: '2026-12-08T12:00:37.000Z' };
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        Response.json({ error: 'x', code: 'rate_limited', rateLimit }, { status: 429 }),
      );
    const err = await sendChat(conversationWith('こんにちは'), fetchFn).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err).toBeInstanceOf(ChatRequestError);
    expect((err as RateLimitError).info).toEqual(rateLimit);
  });

  it('返答の形が違えば ChatRequestError を投げる', async () => {
    const fetchFn = vi.fn().mockResolvedValue(Response.json({ foo: 1 }));
    await expect(sendChat(conversationWith('こんにちは'), fetchFn)).rejects.toThrow(
      ChatRequestError,
    );
  });

  it('止めるための signal を fetch に渡す（オーナーの確認 9）', async () => {
    const fetchFn = vi.fn().mockResolvedValue(Response.json({ reply: 'はい' }));
    const controller = new AbortController();
    await sendChat(conversationWith('こんにちは'), fetchFn, controller.signal);
    const [, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(init.signal).toBe(controller.signal);
  });

  it('止めたときは AbortError をそのまま投げる（失敗にしない）', async () => {
    const abort = new DOMException('止めました', 'AbortError');
    const fetchFn = vi.fn().mockRejectedValue(abort);
    await expect(sendChat(conversationWith('こんにちは'), fetchFn)).rejects.toBe(abort);
  });

  it('通信そのものに失敗しても ChatRequestError を投げる', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(sendChat(conversationWith('こんにちは'), fetchFn)).rejects.toThrow(
      ChatRequestError,
    );
  });
});

describe('formatUpdatedAt', () => {
  const now = new Date('2026-11-10T20:00:00');
  it('今日の会話は時刻だけ', () => {
    expect(formatUpdatedAt(new Date('2026-11-10T08:41:00').toISOString(), now)).toBe('08:41');
  });
  it('今日以外の会話は日付も出す', () => {
    expect(formatUpdatedAt(new Date('2026-11-09T23:05:00').toISOString(), now)).toBe('11/9 23:05');
  });
  it('去年の会話は年も出す', () => {
    expect(formatUpdatedAt(new Date('2025-11-10T08:41:00').toISOString(), now)).toBe(
      '2025/11/10 08:41',
    );
  });
});

describe('groupByDay', () => {
  const now = new Date('2026-11-10T20:00:00');
  const conv = (id: string, local: string): Conversation => ({
    ...createConversation(id, new Date(local)),
    title: id,
  });

  it('今日・昨日・それより前に分け、どの組も新しい順に並べる', () => {
    const groups = groupByDay(
      [
        conv('朝', '2026-11-10T08:00:00'),
        conv('おととい', '2026-11-08T12:00:00'),
        conv('夜', '2026-11-10T19:00:00'),
        conv('昨日の深夜', '2026-11-09T23:59:00'),
        conv('昨日の朝', '2026-11-09T00:00:00'),
      ],
      now,
    );
    expect(groups.map((g) => [g.label, g.conversations.map((c) => c.title)])).toEqual([
      ['今日', ['夜', '朝']],
      ['昨日', ['昨日の深夜', '昨日の朝']],
      ['それより前', ['おととい']],
    ]);
  });

  it('会話のない組は出さない', () => {
    const groups = groupByDay([conv('おととい', '2026-11-08T12:00:00')], now);
    expect(groups.map((g) => g.label)).toEqual(['それより前']);
  });

  it('月をまたいでも「昨日」を正しく決める', () => {
    const groups = groupByDay(
      [conv('月末', '2026-11-30T21:00:00')],
      new Date('2026-12-01T09:00:00'),
    );
    expect(groups.map((g) => g.label)).toEqual(['昨日']);
  });
});

describe('isLongText', () => {
  it('38 字までの 1 行は短い', () => {
    expect(isLongText('あ'.repeat(LINE_CHARS))).toBe(false);
  });

  it('38 字を超えるか、改行を含むと長い', () => {
    expect(isLongText('あ'.repeat(LINE_CHARS + 1))).toBe(true);
    expect(isLongText('1 行目\n2 行目')).toBe(true);
  });
});

describe('formatElapsed', () => {
  it('経過時間を「分:秒」にする', () => {
    expect(formatElapsed(0)).toBe('0:00');
    expect(formatElapsed(5_400)).toBe('0:05');
    expect(formatElapsed(65_000)).toBe('1:05');
  });

  it('負の時間は 0:00 にする', () => {
    expect(formatElapsed(-1000)).toBe('0:00');
  });
});
