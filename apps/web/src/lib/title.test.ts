import {
  cleanTitle,
  noTitle,
  requestTitle,
  TITLE_CLIENT_TIMEOUT_MS,
  TITLE_PROMPT,
  TITLE_TIMEOUT_MS,
  titleMessages,
  titleSessionKey,
} from './title';

describe('cleanTitle（AI が返した題名を整える）', () => {
  it('1 行目だけを使い、前後の空白を除く', () => {
    expect(cleanTitle('  レポートの進め方\n理由: 依頼の内容から')).toBe('レポートの進め方');
    expect(cleanTitle('\n\n忙しい週の計画\n')).toBe('忙しい週の計画');
  });

  it('引用符・かっこ・記号と、「題名:」などの前置きを除く', () => {
    expect(cleanTitle('「レポートの相談」')).toBe('レポートの相談');
    expect(cleanTitle('"**週末の予定**"')).toBe('週末の予定');
    expect(cleanTitle('題名：『バイトの調整』。')).toBe('バイトの調整');
    expect(cleanTitle('# タイトル: 締切の整理')).toBe('締切の整理');
    expect(cleanTitle('- 試験勉強の計画')).toBe('試験勉強の計画');
  });

  it('20 文字で切る（絵文字などの合成文字を壊さない）', () => {
    const long = 'あ'.repeat(25);
    expect(cleanTitle(long)).toBe('あ'.repeat(20));
    expect(Array.from(cleanTitle(`${'い'.repeat(19)}😀😀`) ?? '')).toHaveLength(20);
  });

  it('何も残らなければ null（仮の題名のままにする）', () => {
    expect(cleanTitle('')).toBeNull();
    expect(cleanTitle(' 「」 \n')).toBeNull();
  });
});

describe('題名を作る依頼', () => {
  it('題名用のセッションキーは会話のキー（web:）とは別', () => {
    expect(titleSessionKey('c1')).toBe('title-c1');
  });

  it('指示と最初の発言を 1 つの依頼にする（長い発言は先頭だけ）', () => {
    const [msg, ...rest] = titleMessages('明日のレポートの進め方を相談したい');
    expect(rest).toHaveLength(0);
    expect(msg?.role).toBe('user');
    expect(TITLE_PROMPT).toBe('次の依頼の内容を、日本語 15 文字以内の題名にして。題名だけを返す');
    // 発言は「」で囲み、指示と区別する
    expect(msg?.content).toBe(`${TITLE_PROMPT}\n\n依頼:「明日のレポートの進め方を相談したい」`);
    expect(titleMessages('あ'.repeat(3000))[0]?.content.length).toBeLessThan(1100);
  });
});

describe('requestTitle（画面から /api/title を呼ぶ）', () => {
  const ok = (body: unknown, status = 200) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it('会話の ID と最初の発言を送り、整えた題名を返す', async () => {
    const fetchFn = ok({ title: '「レポートの相談」' });
    expect(await requestTitle('c1', 'レポートを相談したい', fetchFn)).toBe('レポートの相談');
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/title');
    expect(JSON.parse(String(init.body))).toEqual({
      conversationId: 'c1',
      text: 'レポートを相談したい',
    });
  });

  it('失敗・形の違う返事・つながらないときは null（投げない）', async () => {
    expect(await requestTitle('c1', 'a', ok({ error: 'x' }, 502))).toBeNull();
    expect(await requestTitle('c1', 'a', ok({ title: 3 }))).toBeNull();
    const broken = vi.fn(async () => {
      throw new TypeError('failed to fetch');
    });
    expect(await requestTitle('c1', 'a', broken)).toBeNull();
  });

  it('画面は route の時間切れ（20 秒）より 2 秒長く待ち、route が 20 秒ぎりぎりで返した題名を捨てない', async () => {
    expect(TITLE_TIMEOUT_MS).toBe(20_000);
    expect(TITLE_CLIENT_TIMEOUT_MS).toBe(22_000);
    vi.useFakeTimers();
    try {
      const late = vi.fn(
        () =>
          new Promise<Response>((res) =>
            setTimeout(() => res(new Response(JSON.stringify({ title: '機能の図' }))), 20_500),
          ),
      );
      const result = requestTitle('c1', 'a', late as unknown as typeof fetch);
      await vi.advanceTimersByTimeAsync(20_500);
      expect(await result).toBe('機能の図');
    } finally {
      vi.useRealTimers();
    }
  });

  it('時間切れ（既定 22 秒）になったら通信を止めて null', async () => {
    vi.useFakeTimers();
    try {
      let seen: AbortSignal | undefined;
      const slow = vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_res, rej) => {
            seen = init?.signal ?? undefined;
            seen?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
          }),
      );
      const result = requestTitle('c1', 'a', slow as unknown as typeof fetch);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(seen?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await result).toBeNull();
      expect(seen?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('noTitle（AI に題名を頼まない既定）', () => {
  it('何も呼ばずに null を返す', async () => {
    const fetchFn = vi.fn();
    vi.stubGlobal('fetch', fetchFn);
    expect(await noTitle('c1', 'レポートを相談したい')).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
