import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type Conversation, RateLimitError } from '@/lib/chat';
import type { HistoryStore } from '@/lib/history';
import { MEDIUM_QUERY, SHORT_QUERY, SIDEBAR_QUERY, WIDE_QUERY } from '@/lib/layout';
import type { VoiceClient, VoiceEvent } from '@/lib/voice';
import { ChatView } from './ChatView';

/** 画面の条件のうち、matching に挙げたものだけに合う画面にする */
const stubScreen = (...matching: string[]) =>
  vi.stubGlobal(
    'matchMedia',
    vi.fn((q: string) => ({
      matches: matching.includes(q),
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );

/** 保存先の代わり（メモリに持つ） */
function memoryHistory(initial: Conversation[] = []) {
  let saved = initial;
  const store: HistoryStore = {
    load: () => saved,
    save: (list) => {
      saved = list.filter((c) => c.messages.length > 0);
    },
  };
  return { store, saved: () => saved };
}

/** 返答を外から決められる送信関数 */
function deferredSender() {
  let resolve: (reply: string) => void = () => {};
  let reject: (e: Error) => void = () => {};
  const send = vi.fn(
    (_c: Conversation) =>
      new Promise<string>((res, rej) => {
        resolve = res;
        reject = rej;
      }),
  );
  return { send, resolve: (r: string) => resolve(r), reject: (e: Error) => reject(e) };
}

/** イベントを外から流せる音声クライアント */
function fakeVoice() {
  let listener: (e: VoiceEvent) => void = () => {};
  const client: VoiceClient = {
    start: vi.fn(() => Promise.resolve()),
    stop: vi.fn(() => Promise.resolve()),
    cancel: vi.fn(() => Promise.resolve()),
    onEvent: (fn) => {
      listener = fn;
      return () => {
        listener = () => {};
      };
    },
  };
  return { client, emit: (e: VoiceEvent) => act(() => listener(e)) };
}

const setup = (
  sendMessage: (c: Conversation) => Promise<string>,
  history: HistoryStore = memoryHistory().store,
  idPrefix = 'id',
  voice: VoiceClient = fakeVoice().client,
  suggest: (reply: string, sentByUser: string[]) => string | null = () => null,
  titleFor: (conversationId: string, text: string) => Promise<string | null> = async () => null,
) => {
  let n = 0;
  return render(
    <ChatView
      titleFor={titleFor}
      suggest={suggest}
      sendMessage={sendMessage}
      history={history}
      voice={voice}
      micGuardMs={0}
      newId={() => `${idPrefix}${++n}`}
      now={() => new Date('2026-11-10T08:41:00')}
    />,
  );
};

const box = () => screen.getByRole('textbox', { name: 'メッセージ' });
const latest = () => screen.getByRole('log', { name: '会話' });
const history = () => screen.getByRole('complementary', { name: '会話の記録' });
const core = () => screen.getByRole('img', { name: /JARVIS のコア/ });

/** 止めるための signal も受け取る、返事を外から返せる送信 */
function abortableSender() {
  let resolve: (reply: string) => void = () => {};
  let signal: AbortSignal | undefined;
  const send = vi.fn(
    (_c: Conversation, s?: AbortSignal) =>
      new Promise<string>((res, rej) => {
        resolve = res;
        signal = s;
        s?.addEventListener('abort', () => rej(new DOMException('止めました', 'AbortError')));
      }),
  );
  return { send, resolve: (r: string) => resolve(r), signal: () => signal };
}

describe('入力の機能（オーナーの確認 9）', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => vi.restoreAllMocks());

  it('↑ で、その会話で自分が送った文を入力欄に戻せる', async () => {
    setup(vi.fn().mockResolvedValueOnce('はい').mockResolvedValueOnce('どうぞ'));
    await userEvent.type(box(), '1 つ目{Enter}');
    await within(latest()).findByText('はい');
    await userEvent.type(box(), '2 つ目{Enter}');
    await within(latest()).findByText('どうぞ');
    await userEvent.keyboard('{ArrowUp}');
    expect(box()).toHaveValue('2 つ目');
    await userEvent.keyboard('{ArrowUp}');
    expect(box()).toHaveValue('1 つ目');
  });

  it('「止める」を押すと通信を止め、「止めました」と小さく出す。自分の発言は残り、あとで返事が来ても足さない', async () => {
    const s = abortableSender();
    setup(s.send);
    await userEvent.type(box(), '長い質問{Enter}');
    await userEvent.click(screen.getByRole('button', { name: '止める' }));
    expect(s.signal()?.aborted).toBe(true);
    expect(await screen.findByText('止めました')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(latest()).getByText('長い質問')).toBeInTheDocument();
    expect(screen.getByText('STANDBY')).toBeInTheDocument();
    await act(async () => s.resolve('遅れて届いた返事'));
    expect(within(latest()).queryByText('遅れて届いた返事')).not.toBeInTheDocument();
    // 次を送ったら「止めました」は消える
    await userEvent.type(box(), '次{Enter}');
    expect(screen.queryByText('止めました')).not.toBeInTheDocument();
  });

  it('返事を待っている間は Esc でも止める', async () => {
    const s = abortableSender();
    setup(s.send);
    await userEvent.type(box(), '長い質問{Enter}');
    await userEvent.keyboard('{Escape}');
    expect(s.signal()?.aborted).toBe(true);
    expect(await screen.findByText('止めました')).toBeInTheDocument();
  });

  it('「編集」を押すと、その文が入力欄に戻り、その発言と返事を会話から外して送り直せる', async () => {
    const send = vi.fn().mockResolvedValueOnce('はい').mockResolvedValueOnce('直した返事');
    setup(send);
    await userEvent.type(box(), '書き間違い{Enter}');
    await within(latest()).findByText('はい');
    await userEvent.click(screen.getByRole('button', { name: '編集' }));
    expect(box()).toHaveValue('書き間違い');
    expect(box()).toHaveFocus();
    expect(within(latest()).queryByText('書き間違い')).not.toBeInTheDocument();
    expect(within(latest()).queryByText('はい')).not.toBeInTheDocument();
    await userEvent.clear(box());
    await userEvent.type(box(), '直した文{Enter}');
    await within(latest()).findByText('直した返事');
    const sent = send.mock.calls[1]?.[0] as Conversation;
    expect(sent.messages.map((m) => m.content)).toEqual(['直した文']);
  });

  it('返事を待っている間に「編集」を押したら、先に止める', async () => {
    const s = abortableSender();
    setup(s.send);
    await userEvent.type(box(), '長い質問{Enter}');
    await userEvent.click(screen.getByRole('button', { name: '編集' }));
    expect(s.signal()?.aborted).toBe(true);
    expect(box()).toHaveValue('長い質問');
    expect(within(latest()).queryByText('長い質問')).not.toBeInTheDocument();
  });

  it('マイクを開けなかったら、斜線の入ったマイクにし、理由を伝える', async () => {
    const v = fakeVoice();
    v.client.start = vi.fn(() => Promise.reject(new Error('NotAllowedError')));
    setup(vi.fn(), undefined, 'id', v.client);
    await userEvent.click(screen.getByRole('button', { name: '話す' }));
    const mic = await screen.findByRole('button', { name: '話す（使えません）' });
    expect(mic.querySelector('svg')).toHaveAttribute('data-icon', 'mic-off');
    expect(mic).toHaveAccessibleDescription(/許可されていません/);
  });
});

describe('ChatView', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => vi.restoreAllMocks());

  it('最初は待機中で、挨拶と例の質問を出す', () => {
    setup(vi.fn());
    expect(screen.getByText('STANDBY')).toBeInTheDocument();
    expect(within(latest()).getByText('何をしましょうか？')).toBeInTheDocument();
  });

  it('例を押すと入力欄に入り、入力欄にフォーカスが移る（すぐには送らない）', async () => {
    const send = vi.fn();
    setup(send);
    await userEvent.click(screen.getByRole('button', { name: 'JARVIS は何ができるの？' }));
    expect(box()).toHaveValue('JARVIS は何ができるの？');
    expect(box()).toHaveFocus();
    expect(send).not.toHaveBeenCalled();
  });

  it('送るとすぐ自分の発言が出て、返答を待つ間は「考えています」になる', async () => {
    const s = deferredSender();
    setup(s.send);
    await userEvent.type(box(), '今日の予定は？{Enter}');

    expect(within(latest()).getByText('今日の予定は？')).toBeInTheDocument();
    expect(screen.getByText('THINKING')).toBeInTheDocument();
    // 待っている間は、送信ボタンが「止める」になる（オーナーの確認 9）
    expect(screen.queryByRole('button', { name: '送信' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '止める' })).toBeEnabled();
  });

  it('文字の返答は字幕に出て、読み上げないので「話しています」にせず待機に戻る', async () => {
    setup(vi.fn().mockResolvedValue('（モック）「こんにちは」を受け取りました'));
    await userEvent.type(box(), 'こんにちは{Enter}');

    expect(
      await within(latest()).findByText('（モック）「こんにちは」を受け取りました'),
    ).toBeInTheDocument();
    expect(screen.queryByText('SPEAKING')).not.toBeInTheDocument();
    expect(screen.getByText('STANDBY')).toBeInTheDocument();
  });

  it('状態は記号と短い日本語で出る（待機は「待機中」）', async () => {
    const s = deferredSender();
    setup(s.send);
    expect(screen.getByText('待機中', { selector: '.jv-core-label *' })).toBeVisible();
    expect(screen.getByTestId('state-badge')).toHaveTextContent('○待機中');
    await userEvent.type(box(), '予定は？{Enter}');
    expect(screen.getByTestId('state-badge')).toHaveTextContent('⋯考えています');
    expect(core()).toHaveAccessibleName('JARVIS のコア（考えています）');
  });

  it('高さが低い画面では、球体を小さくする（状態はヘッダーの札に出る）', () => {
    stubScreen(SHORT_QUERY);
    try {
      const { container } = setup(vi.fn());
      expect(container.firstElementChild).toHaveAttribute('data-compact');
      expect(core().parentElement).toHaveAttribute('data-compact');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('状態は画面全体の data-state に入り、色がそろって切り替わる', async () => {
    const s = deferredSender();
    const { container } = setup(s.send);
    const root = container.firstElementChild;
    expect(root).toHaveAttribute('data-state', 'idle');
    await userEvent.type(box(), '予定は？{Enter}');
    expect(root).toHaveAttribute('data-state', 'thinking');
  });

  it('タブの題名に状態を出す', async () => {
    const s = deferredSender();
    setup(s.send);
    expect(document.title).toBe('JARVIS');
    await userEvent.type(box(), '予定は？{Enter}');
    expect(document.title).toBe('⋯ 考えています — JARVIS');
    await act(async () => s.resolve('はい'));
    expect(document.title).toBe('JARVIS');
  });

  it('送るときは会話のメッセージをすべて渡す', async () => {
    const send = vi.fn().mockResolvedValueOnce('はい').mockResolvedValueOnce('どうぞ');
    setup(send);
    await userEvent.type(box(), '1 つ目{Enter}');
    await within(latest()).findByText('はい');
    await userEvent.type(box(), '2 つ目{Enter}');
    await within(latest()).findByText('どうぞ');

    const conv = send.mock.calls[1]?.[0] as Conversation;
    expect(conv.messages.map((m) => m.content)).toEqual(['1 つ目', 'はい', '2 つ目']);
  });

  it('失敗するとエラーと［もう一度送る］が出て、押すと再送する', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error('502'))
      .mockResolvedValueOnce('届きました');
    setup(send);
    await userEvent.type(box(), 'テスト{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent('返答を受け取れませんでした');
    // 全文を開いても、エラーと［もう一度送る］は入力欄のすぐ上に残る
    await userEvent.click(screen.getByRole('button', { name: '会話の全文を見る' }));
    expect(screen.getByRole('alert')).toHaveTextContent('返答を受け取れませんでした');
    await userEvent.click(screen.getByRole('button', { name: 'もう一度送る' }));

    expect(await within(latest()).findByText('届きました')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(2);
    const retried = send.mock.calls[1]?.[0] as Conversation;
    expect(retried.messages.map((m) => m.content)).toEqual(['テスト']);
  });

  it('AI の上限で止まったら、どの上限か・いつ戻るかを出し、届いたら消す', async () => {
    const retryAt = new Date(Date.now() + 37_000).toISOString();
    const send = vi
      .fn()
      .mockRejectedValueOnce(new RateLimitError({ limit: 'rpm', quotaValue: 15, retryAt }))
      .mockResolvedValueOnce('届きました');
    setup(send);
    await userEvent.type(box(), 'テスト{Enter}');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Gemini の上限に当たりました');
    expect(alert).toHaveTextContent('1 分あたりの回数の上限（RPM・15 回）');
    expect(alert).toHaveTextContent(/あと \d+ 秒/);
    expect(alert).toHaveTextContent('Ollama');
    await userEvent.click(screen.getByRole('button', { name: 'もう一度送る' }));
    expect(await within(latest()).findByText('届きました')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('会話の記録には、今日の会話は時刻だけ、前の日の会話は日付も出す', async () => {
    let day = new Date('2026-11-09T21:30:00');
    let n = 0;
    render(
      <ChatView
        sendMessage={vi.fn().mockResolvedValue('はい')}
        newId={() => `id${++n}`}
        now={() => day}
      />,
    );
    await userEvent.type(box(), '昨日の会話{Enter}');
    await within(latest()).findByText('はい');
    day = new Date('2026-11-10T08:41:00');
    await userEvent.click(screen.getByRole('button', { name: '新しい会話' }));
    await userEvent.type(box(), '今日の会話{Enter}');
    await within(latest()).findAllByText('はい');

    expect(within(history()).getByRole('button', { name: /昨日の会話/ })).toHaveTextContent(
      '11/9 21:30',
    );
    expect(within(history()).getByRole('button', { name: /今日の会話/ })).toHaveTextContent(
      /今日の会話08:41$/,
    );
  });

  it('「新しい会話」で待機中に戻り、前の会話は右の列に残る。押すと戻れる', async () => {
    setup(vi.fn().mockResolvedValue('了解です'));
    await userEvent.type(box(), '買い物リストを作って{Enter}');
    await within(latest()).findByText('了解です');

    await userEvent.click(screen.getByRole('button', { name: '新しい会話' }));
    expect(within(latest()).getByText('何をしましょうか？')).toBeInTheDocument();

    const item = within(history()).getByRole('button', { name: /買い物リストを作って/ });
    await userEvent.click(item);
    expect(within(latest()).getByText('了解です')).toBeInTheDocument();
    expect(item).toHaveAttribute('aria-current', 'true');
  });

  it('会話は 1 つの一覧で、前の発言も上に残っている', async () => {
    const send = vi.fn().mockResolvedValueOnce('はい').mockResolvedValueOnce('どうぞ');
    setup(send);
    await userEvent.type(box(), '1 つ目{Enter}');
    await within(latest()).findByText('はい');
    await userEvent.type(box(), '2 つ目{Enter}');
    await within(latest()).findByText('どうぞ');

    expect(screen.getAllByRole('log')).toHaveLength(1);
    for (const text of ['1 つ目', 'はい', '2 つ目', 'どうぞ']) {
      expect(within(latest()).getByText(text)).toBeInTheDocument();
    }
  });

  it('「会話の全文を見る」で全文の形になり、球体が小さくなる。「字幕に戻る」で戻る', async () => {
    const { container } = setup(vi.fn().mockResolvedValueOnce('はい'));
    await userEvent.type(box(), '1 つ目{Enter}');
    await within(latest()).findByText('はい');
    expect(latest()).not.toHaveAttribute('data-full');
    expect(container.firstElementChild).not.toHaveAttribute('data-compact');

    await userEvent.click(screen.getByRole('button', { name: '会話の全文を見る' }));
    expect(screen.getByRole('button', { name: '字幕に戻る' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(latest()).toHaveAttribute('data-full');
    expect(container.firstElementChild).toHaveAttribute('data-compact');
    expect(core().parentElement).toHaveAttribute('data-compact');

    await userEvent.click(screen.getByRole('button', { name: '字幕に戻る' }));
    expect(core().parentElement).not.toHaveAttribute('data-compact');
  });

  it('広い画面（幅 1024px 以上で 4:3 より横長）では、会話はいつも全文で、球体は小さくしない', async () => {
    stubScreen(WIDE_QUERY);
    try {
      setup(vi.fn().mockResolvedValueOnce('はい'));
      await userEvent.type(box(), '1 つ目{Enter}');
      await within(latest()).findByText('はい');
      expect(latest()).toHaveAttribute('data-full');
      expect(screen.queryByRole('button', { name: '会話の全文を見る' })).not.toBeInTheDocument();
      expect(core().parentElement).not.toHaveAttribute('data-compact');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('縦長の画面では ☰ で会話の記録を窓として開き、Esc で閉じると ☰ にフォーカスが戻る', async () => {
    setup(vi.fn());
    const toggle = screen.getByRole('button', { name: '会話の記録' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('dialog', { name: '会話の記録' })).toHaveAttribute(
      'aria-modal',
      'true',
    );
    await userEvent.keyboard('{Escape}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });

  it('重ねて開いた記録の外側を押して閉じると、☰ にフォーカスが戻る', async () => {
    setup(vi.fn());
    const toggle = screen.getByRole('button', { name: '会話の記録' });
    await userEvent.click(toggle);
    await userEvent.click(screen.getByTestId('history-backdrop'));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });

  it('重ねて開いた記録から会話を選ぶと、記録は閉じて会話の一覧にフォーカスが移る', async () => {
    setup(vi.fn().mockResolvedValue('了解です'));
    await userEvent.type(box(), '買い物リストを作って{Enter}');
    await within(latest()).findByText('了解です');
    await userEvent.click(screen.getByRole('button', { name: '新しい会話' }));

    const toggle = screen.getByRole('button', { name: '会話の記録' });
    await userEvent.click(toggle);
    const dialog = screen.getByRole('dialog', { name: '会話の記録' });
    await userEvent.click(within(dialog).getByRole('button', { name: /買い物リストを作って/ }));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(latest()).getByText('了解です')).toBeInTheDocument();
    // タッチ端末でキーボードが開いて画面が隠れないよう、入力欄ではなく会話の一覧へ
    expect(latest()).toHaveFocus();
  });

  it('重ねて開いた記録で「新しい会話」を押しても、会話の一覧にフォーカスが移る', async () => {
    setup(vi.fn().mockResolvedValue('了解です'));
    await userEvent.type(box(), '予定は？{Enter}');
    await within(latest()).findByText('了解です');
    await userEvent.click(screen.getByRole('button', { name: '会話の記録' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: '新しい会話' }),
    );
    expect(latest()).toHaveFocus();
  });

  it('右の列から会話を選んだときは、入力欄にフォーカスが移る', async () => {
    setup(vi.fn().mockResolvedValue('了解です'));
    await userEvent.type(box(), '買い物リストを作って{Enter}');
    await within(latest()).findByText('了解です');
    await userEvent.click(screen.getByRole('button', { name: '新しい会話' }));
    await userEvent.click(within(history()).getByRole('button', { name: /買い物リストを作って/ }));
    expect(box()).toHaveFocus();
  });

  describe('返事のあとの続きの提案（オーナーの確認 6）', () => {
    it('返事が届くと、最後の返事と自分の発言から作った提案を入力欄に出す。Tab で入る', async () => {
      const suggest = vi.fn(() => '次はこれ？');
      setup(vi.fn().mockResolvedValue('はい'), undefined, 'id', undefined, suggest);
      expect(screen.queryByTestId('suggestion-ghost')).not.toBeInTheDocument();
      await userEvent.type(box(), '予定は？{Enter}');
      expect(await screen.findByTestId('suggestion-ghost')).toHaveTextContent('次はこれ？');
      expect(suggest).toHaveBeenLastCalledWith('はい', ['予定は？']);
      box().focus();
      await userEvent.keyboard('{Tab}');
      expect(box()).toHaveValue('次はこれ？');
    });

    it('その会話で自分が送った文をすべて、送った順に渡す（同じ提案を出さないため）', async () => {
      const suggest = vi.fn(() => null);
      setup(vi.fn().mockResolvedValue('はい'), undefined, 'id', undefined, suggest);
      await userEvent.type(box(), '1 つ目{Enter}');
      await waitFor(() => expect(suggest).toHaveBeenCalledWith('はい', ['1 つ目']));
      await userEvent.type(box(), '2 つ目{Enter}');
      await waitFor(() => expect(suggest).toHaveBeenLastCalledWith('はい', ['1 つ目', '2 つ目']));
      // 提案がないときは何も出さない
      expect(screen.queryByTestId('suggestion-ghost')).not.toBeInTheDocument();
    });

    it('Esc で消した提案は、次の返事まで出さない', async () => {
      setup(vi.fn().mockResolvedValue('はい'), undefined, 'id', undefined, () => '次はこれ？');
      await userEvent.type(box(), '予定は？{Enter}');
      await screen.findByTestId('suggestion-ghost');
      box().focus();
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByTestId('suggestion-ghost')).not.toBeInTheDocument();
    });

    it('返事を待っている間は出さない', async () => {
      const s = deferredSender();
      setup(s.send, undefined, 'id', undefined, () => '次はこれ？');
      await userEvent.type(box(), '1 つ目{Enter}');
      expect(screen.queryByTestId('suggestion-ghost')).not.toBeInTheDocument();
    });
  });

  it('ヘッダーは帯にせず、記録は左端に接したパネル。本体だけに外周の余白をとる（オーナーの確認 7）', () => {
    stubScreen(SIDEBAR_QUERY, MEDIUM_QUERY);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const { container } = setup(vi.fn());
    // 画面全体には余白をとらない（記録を左端に付けるため）。余白は本体（main）が持つ
    expect(container.firstElementChild).not.toHaveClass('jv-frame');
    expect(screen.getByRole('main')).toHaveClass('jv-main-frame');
    expect(screen.getByRole('banner')).not.toHaveClass('jv-glass');
    expect(history().className).not.toMatch(/\brounded-/);
    // 記録の列と本体の間に隙間をあけない（境目は記録の右の薄い線）
    expect(history().parentElement?.className).not.toMatch(/\bgap-/);
  });

  it('記録の列を常に出すのは 1024px 以上。768〜1023px ではロゴの横のボタンで重ねて開く（Web デザイナーのレビュー）', () => {
    expect(SIDEBAR_QUERY).toBe('(min-width: 1024px)');
    stubScreen(MEDIUM_QUERY);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const { container } = setup(vi.fn());
    expect(screen.getByRole('button', { name: '会話の記録' })).toBeInTheDocument();
    expect(history()).toHaveClass('hidden');
    expect(container.firstElementChild).not.toHaveAttribute('data-sidebar');
  });

  it('入力欄はいつも画面の下: 本体は残りの高さをすべて使い、会話の一覧が空いた場所を埋める（オーナーの確認 9）', () => {
    setup(vi.fn());
    // 本体が中身の高さに縮まないので、測る大きさ（球体の大きさ）も中身で変わらない
    expect(screen.getByRole('main')).toHaveClass('grow');
    // 空の会話の挨拶は一覧の中（球体の下・入力欄の上）
    expect(latest()).toContainElement(screen.getByText('何をしましょうか？'));
    expect(latest().compareDocumentPosition(box()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('2 列のときは、球体の列を本体の 40% にして会話の列を広くする（オーナーの確認 9）', () => {
    setup(vi.fn());
    const region = screen.getByRole('region', { name: 'JARVIS の状態' });
    expect(region).toHaveClass('wide:w-2/5');
    expect(region).not.toHaveClass('wide:w-9/20');
  });

  it('2 列のときは、本体の上に残る空いた行（56px）のぶん、球体を 12px 上げる（Web デザイナーのレビュー）', () => {
    setup(vi.fn());
    const region = screen.getByRole('region', { name: 'JARVIS の状態' });
    // 上下の余白を 24px ずつから 12px・36px にして、中央を 12px 上へ
    expect(region).toHaveClass('wide:pt-3', 'wide:pb-9');
    expect(region).not.toHaveClass('wide:py-6');
  });

  it('球体と会話の間を詰め、入力欄の上の余白を広げる（オーナーの確認 7）', () => {
    setup(vi.fn());
    // 球体の下の余白はなくし（状態の表示は球体のすぐ下）、2 列のときだけ上下に余白
    expect(screen.getByRole('region', { name: 'JARVIS の状態' })).toHaveClass('pt-2', 'pb-0');
    // 入力欄と会話の一覧の間は 12px（確認 6 の 4px から +8px）
    expect(box().closest('.pt-3')).not.toBeNull();
    expect(box().closest('.pt-1')).toBeNull();
    // 768px 以上では入力欄の左右の端を会話の列（一覧の px-4 の内側）にそろえ、狭い画面では本体の幅いっぱい（オーナーの確認 9）
    expect(box().closest('.pt-3')).toHaveClass('md:px-4');
    expect(latest()).toHaveClass('px-4');
  });

  it('広い画面では、記録の列は画面の上から下まで続き、本体側のヘッダー（右上のボタン類）は本体の上（オーナーの確認 8）', () => {
    stubScreen(SIDEBAR_QUERY, MEDIUM_QUERY);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const { container } = setup(vi.fn());
    const root = container.firstElementChild;
    const banner = screen.getByRole('banner');
    // 記録の列と本体の列が、画面全体の直下に並ぶ
    expect(history().parentElement).toBe(root);
    expect(banner.parentElement).toBe(screen.getByRole('main').parentElement);
    expect(banner.parentElement?.parentElement).toBe(root);
    expect(screen.getByRole('main').contains(banner)).toBe(false);
    expect(
      banner.compareDocumentPosition(screen.getByRole('main')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('狭い画面では、ヘッダー（ロゴと記録を開く小さなボタン）は本体の上で、記録は重ねて開く', () => {
    const { container } = setup(vi.fn());
    const banner = screen.getByRole('banner');
    expect(within(banner).getByRole('heading', { level: 1, name: 'JARVIS' })).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: '会話の記録' })).toBeInTheDocument();
    expect(banner.parentElement?.parentElement).toBe(container.firstElementChild);
    expect(history()).toHaveClass('hidden');
  });

  it('重ねて開いた記録の空いた場所を押すと閉じ、☰ にフォーカスが戻る', async () => {
    setup(vi.fn());
    const toggle = screen.getByRole('button', { name: '会話の記録' });
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole('dialog', { name: '会話の記録' }));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });

  it('重ねて開いた記録は、ヘッダーのロゴを押しても閉じる', async () => {
    setup(vi.fn());
    const toggle = screen.getByRole('button', { name: '会話の記録' });
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole('heading', { level: 1, name: 'JARVIS' }));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });

  describe('球体の大きさ（使える領域に合わせる）', () => {
    /** 本体（ヘッダーと記録を除いた部分）の大きさを知らせる偽の ResizeObserver */
    let resize: (width: number, height: number) => void;
    beforeEach(() => {
      resize = () => {};
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(cb: (entries: { contentRect: { width: number; height: number } }[]) => void) {
            resize = (width, height) => act(() => cb([{ contentRect: { width, height } }]));
          }
          observe() {}
          disconnect() {}
        },
      );
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      localStorage.clear();
    });
    const coreSize = (root: Element | null) =>
      root instanceof HTMLElement ? root.style.getPropertyValue('--core-size') : '';

    it('測れないうちは CSS の大きさに任せ、測れたら本体の幅と高さから決める', () => {
      stubScreen(SIDEBAR_QUERY, MEDIUM_QUERY);
      const { container } = setup(vi.fn());
      const root = container.firstElementChild;
      expect(coreSize(root)).toBe('');
      resize(1000, 700);
      expect(coreSize(root)).toBe('253px');
      // 記録の列を開いて本体の幅が狭くなると、球体も小さくなる
      resize(680, 700);
      expect(coreSize(root)).toBe('224px');
    });

    it('記録を重ねて開く幅（768〜1023px）では、球体は縦長の計算にせず、本体の幅と高さから決める', () => {
      stubScreen(MEDIUM_QUERY);
      const { container } = setup(vi.fn());
      resize(900, 700);
      // 縦長の計算（214px）ではなく、768px 以上の計算: min(0.4 × (700 − 68), 0.33 × 900)
      expect(coreSize(container.firstElementChild)).toBe('253px');
    });

    it('球体の大きさは、同じ画面なら新しい会話でも会話があっても同じ（オーナーの確認 9）', async () => {
      stubScreen(SIDEBAR_QUERY, MEDIUM_QUERY);
      const { container } = setup(vi.fn().mockResolvedValueOnce('はい'));
      resize(1000, 700);
      const empty = coreSize(container.firstElementChild);
      expect(empty).toBe('253px');
      await userEvent.type(box(), '1 つ目{Enter}');
      await within(latest()).findByText('はい');
      expect(coreSize(container.firstElementChild)).toBe(empty);
    });

    it('全文を開いたときは、今までどおり 96px に小さくする', async () => {
      const { container } = setup(vi.fn().mockResolvedValueOnce('はい'));
      resize(390, 788);
      await userEvent.type(box(), '1 つ目{Enter}');
      await within(latest()).findByText('はい');
      await userEvent.click(screen.getByRole('button', { name: '会話の全文を見る' }));
      expect(coreSize(container.firstElementChild)).toBe('96px');
    });
  });

  describe('会話の記録の列（広い画面。オーナーの確認 8）', () => {
    beforeEach(() => {
      localStorage.clear();
      stubScreen(SIDEBAR_QUERY, MEDIUM_QUERY);
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      localStorage.clear();
    });

    it('記録はいつも列として出し、開閉のボタン（☰）はない。本体を押し出す', () => {
      const { container } = setup(vi.fn());
      expect(screen.queryByRole('button', { name: '会話の記録' })).not.toBeInTheDocument();
      expect(history()).not.toHaveClass('hidden');
      expect(history()).not.toHaveAttribute('aria-modal');
      expect(container.firstElementChild).toHaveAttribute('data-sidebar');
    });

    it('ロゴは記録の列の一番上。ロゴ → 「会話の記録」→ 一覧が 1 本の列として続く', () => {
      setup(vi.fn());
      const logo = within(history()).getByRole('heading', { level: 1, name: 'JARVIS' });
      const title = within(history()).getByRole('heading', { level: 2, name: '会話の記録' });
      const list = within(history()).getByRole('navigation', { name: '会話の一覧' });
      expect(logo.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(title.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // 本体側のヘッダーにはロゴを出さない（1 つだけ）
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(within(screen.getByRole('banner')).queryByRole('heading')).not.toBeInTheDocument();
    });

    it('列の空いた場所を押しても、Esc を押しても閉じない（閉じる必要がない）', async () => {
      setup(vi.fn());
      await userEvent.click(history());
      within(history()).getByRole('button', { name: '新しい会話' }).focus();
      await userEvent.keyboard('{Escape}');
      expect(history()).not.toHaveClass('hidden');
    });

    it('開閉は保存しない（localStorage に書かない）', async () => {
      setup(vi.fn());
      await userEvent.click(history());
      expect(localStorage.length).toBe(0);
    });

    it('録音中は、フォーカスが記録の中でも Esc で録音を取り消す', async () => {
      const v = fakeVoice();
      setup(vi.fn(), undefined, 'id', v.client);
      await userEvent.click(screen.getByRole('button', { name: '話す' }));
      within(history()).getByRole('button', { name: '新しい会話' }).focus();
      await userEvent.keyboard('{Escape}');
      expect(v.client.cancel).toHaveBeenCalledTimes(1);
      expect(history()).not.toHaveClass('hidden');
    });

    it('列から会話を選ぶと、入力欄にフォーカスが移る', async () => {
      setup(vi.fn().mockResolvedValue('了解です'));
      await userEvent.type(box(), '買い物リストを作って{Enter}');
      await within(latest()).findByText('了解です');
      await userEvent.click(within(history()).getByRole('button', { name: '新しい会話' }));
      await userEvent.click(
        within(history()).getByRole('button', { name: /買い物リストを作って/ }),
      );
      expect(history()).not.toHaveClass('hidden');
      expect(box()).toHaveFocus();
    });
  });

  it('狭い画面では、記録は閉じて始まる', () => {
    setup(vi.fn());
    expect(screen.getByRole('button', { name: '会話の記録' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('返答を受け取ると、会話が保存される', async () => {
    const h = memoryHistory();
    setup(vi.fn().mockResolvedValue('了解です'), h.store);
    await userEvent.type(box(), '買い物リストを作って{Enter}');
    await within(latest()).findByText('了解です');

    expect(h.saved()).toHaveLength(1);
    expect(h.saved()[0]?.messages.map((m) => m.content)).toEqual([
      '買い物リストを作って',
      '了解です',
    ]);
  });

  it('開き直すと、保存した会話が右の列に出て、押すと中身が見える', async () => {
    const h = memoryHistory();
    const first = setup(vi.fn().mockResolvedValue('了解です'), h.store);
    await userEvent.type(box(), '買い物リストを作って{Enter}');
    await within(latest()).findByText('了解です');
    first.unmount();

    // 開き直した画面では別の ID が振られる（本番は crypto.randomUUID）
    setup(vi.fn(), h.store, 'next');
    expect(within(latest()).getByText('何をしましょうか？')).toBeInTheDocument();
    const item = await within(history()).findByRole('button', { name: /買い物リストを作って/ });
    await userEvent.click(item);
    expect(within(latest()).getByText('了解です')).toBeInTheDocument();
  });

  it('開いた直後は、保存済みの会話を空で上書きしない', () => {
    const h = memoryHistory();
    h.store.save([
      {
        id: 'old',
        title: '前の会話',
        updatedAt: '2026-12-01T10:00:00.000Z',
        messages: [
          { id: 'm', role: 'user', content: '前の会話', createdAt: '2026-12-01T10:00:00.000Z' },
        ],
      },
    ]);
    setup(vi.fn(), h.store);
    expect(h.saved().map((c) => c.id)).toEqual(['old']);
  });

  it('開いた直後に、保存済みの会話を一度も消さない（途中でタブを閉じても残る）', () => {
    const old: Conversation = {
      id: 'old',
      title: '前の会話',
      updatedAt: '2026-12-01T10:00:00.000Z',
      messages: [
        { id: 'm', role: 'user', content: '前の会話', createdAt: '2026-12-01T10:00:00.000Z' },
      ],
    };
    const h = memoryHistory([old]);
    const save = vi.spyOn(h.store, 'save');
    setup(vi.fn(), h.store);
    for (const [list] of save.mock.calls) {
      expect(list.map((c) => c.id)).toContain('old');
    }
  });

  it('幅の広い図・表・コードでも、会話の列と入力欄を広げない（本体から返事までの flex の子に min-w-0）', async () => {
    setup(vi.fn().mockResolvedValue('| a | b |\n| - | - |\n| 1 | 2 |'));
    await userEvent.type(box(), '図にして{Enter}');
    await within(latest()).findByRole('table');
    const main = screen.getByRole('main');
    // 会話の一覧から本体（main）までの祖先はすべて min-w-0（中身の最小の幅で列が押し広げられない）
    for (let el = latest() as HTMLElement | null; el && el !== main; el = el.parentElement) {
      expect(el).toHaveClass('min-w-0');
    }
    expect(main).toHaveClass('min-w-0');
    // 一覧（ol）と発言（li）も
    for (const el of within(latest()).getAllByRole('listitem')) expect(el).toHaveClass('min-w-0');
    expect(within(latest()).getAllByRole('list')[0]).toHaveClass('min-w-0');
  });

  describe('会話の題名（オーナーの確認 11）', () => {
    const titleIn = (name: RegExp) => within(history()).queryByRole('button', { name });

    it('最初の発言を仮の題名にし、返事と並行して要約の題名を頼み、届いたら置き換える', async () => {
      const chatReply = deferredSender();
      let give: (t: string | null) => void = () => {};
      const titleFor = vi.fn(
        (_id: string, _text: string) => new Promise<string | null>((res) => (give = res)),
      );
      setup(chatReply.send, undefined, 'id', undefined, undefined, titleFor);
      await userEvent.type(box(), '明日のレポートの進め方を相談したい{Enter}');
      // 返事を待たずに頼む（並行）
      expect(titleFor).toHaveBeenCalledWith('id1', '明日のレポートの進め方を相談したい');
      expect(titleIn(/明日のレポートの進め方を相談したい/)).toBeInTheDocument();
      await act(async () => give('レポートの相談'));
      expect(titleIn(/レポートの相談/)).toBeInTheDocument();
      expect(titleIn(/明日のレポート/)).not.toBeInTheDocument();
      // 2 つ目の発言では頼まない（1 つの会話で 1 回だけ）
      await act(async () => chatReply.resolve('はい'));
      await userEvent.type(box(), '2 つ目{Enter}');
      expect(titleFor).toHaveBeenCalledTimes(1);
    });

    it('題名が届かなければ（失敗・時間切れ・モック）、仮の題名のまま', async () => {
      const titleFor = vi.fn(async () => null);
      setup(vi.fn().mockResolvedValue('はい'), undefined, 'id', undefined, undefined, titleFor);
      await userEvent.type(box(), '買い物リストを作って{Enter}');
      await within(latest()).findByText('はい');
      expect(titleIn(/買い物リストを作って/)).toBeInTheDocument();
    });

    it('直して送り直しても、題名を頼むのは 1 回だけ', async () => {
      const titleFor = vi.fn(async () => null);
      setup(vi.fn().mockResolvedValue('はい'), undefined, 'id', undefined, undefined, titleFor);
      await userEvent.type(box(), '1 つ目{Enter}');
      await within(latest()).findByText('はい');
      await userEvent.click(screen.getByRole('button', { name: '編集' }));
      await userEvent.type(box(), 'を直した{Enter}');
      await within(latest()).findByText('はい');
      expect(titleFor).toHaveBeenCalledTimes(1);
    });

    it('保存してあった前の会話の題名は頼まない', async () => {
      const titleFor = vi.fn(async () => null);
      const h = memoryHistory([
        {
          id: 'old',
          title: '前の会話',
          updatedAt: '2026-12-01T10:00:00.000Z',
          messages: [
            { id: 'm', role: 'user', content: '前の会話', createdAt: '2026-12-01T10:00:00.000Z' },
          ],
        },
      ]);
      setup(vi.fn(), h.store, 'id', undefined, undefined, titleFor);
      await within(history()).findByRole('button', { name: /前の会話/ });
      expect(titleFor).not.toHaveBeenCalled();
    });
  });

  describe('声で話す', () => {
    const mic = (name: '話す' | '送る') => screen.getByRole('button', { name });
    beforeEach(() => {
      document.title = 'JARVIS';
    });

    it('マイクを押すと聞いている状態になり、もう一度押すと止まる', async () => {
      const v = fakeVoice();
      setup(vi.fn(), undefined, 'id', v.client);
      await userEvent.click(mic('話す'));

      expect(v.client.start).toHaveBeenCalledWith('voice:id1');
      expect(screen.getByText('LISTENING')).toBeInTheDocument();
      expect(screen.getByText('0:00')).toBeInTheDocument();
      await userEvent.click(mic('送る'));
      expect(v.client.stop).toHaveBeenCalled();
    });

    it('聞き始め・止めたこと・考え始めをスクリーンリーダーに知らせる', async () => {
      setup(vi.fn());
      expect(screen.getByRole('status')).toHaveTextContent('');
      await userEvent.click(mic('話す'));
      expect(screen.getByRole('status')).toHaveTextContent('聞いています');
      expect(document.title).toBe('● 聞いています — JARVIS');
      await userEvent.click(mic('送る'));
      expect(screen.getByRole('status')).toHaveTextContent('止めました。考えています');
    });

    it('録音中に Esc を押すと、送らずに取り消し、取り消したことを知らせる', async () => {
      const v = fakeVoice();
      setup(vi.fn(), undefined, 'id', v.client);
      await userEvent.click(mic('話す'));
      v.emit({ type: 'transcript', text: '今日の', final: false });

      await userEvent.keyboard('{Escape}');
      expect(v.client.cancel).toHaveBeenCalled();
      expect(v.client.stop).not.toHaveBeenCalled();
      expect(screen.getByText('STANDBY')).toBeInTheDocument();
      expect(screen.queryByText('今日の')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('録音を取り消しました');

      // 取り消したあとに確定の文字起こしが届いても、会話に入らず、考え中にもならない
      v.emit({ type: 'transcript', text: '取り消した発言', final: true });
      v.emit({ type: 'reply', text: '取り消した返答' });
      expect(screen.queryByText('取り消した発言')).not.toBeInTheDocument();
      expect(screen.queryByText('取り消した返答')).not.toBeInTheDocument();
      expect(screen.queryByText('THINKING')).not.toBeInTheDocument();
    });

    it('録音中に別の会話を選ぶと、録音を取り消し、どちらの会話にも声を入れない', async () => {
      const v = fakeVoice();
      setup(vi.fn().mockResolvedValue('了解です'), undefined, 'id', v.client);
      await userEvent.type(box(), '買い物リストを作って{Enter}');
      await within(latest()).findByText('了解です');
      await userEvent.click(screen.getByRole('button', { name: '新しい会話' }));
      await userEvent.click(mic('話す'));

      await userEvent.click(
        within(history()).getByRole('button', { name: /買い物リストを作って/ }),
      );
      expect(v.client.cancel).toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent('録音を取り消しました');
      v.emit({ type: 'transcript', text: '取り消した発言', final: true });
      expect(screen.queryByText('取り消した発言')).not.toBeInTheDocument();
      expect(screen.getByText('STANDBY')).toBeInTheDocument();
    });

    it('録音中に「新しい会話」を押しても、録音を取り消す', async () => {
      const v = fakeVoice();
      setup(vi.fn().mockResolvedValue('了解です'), undefined, 'id', v.client);
      await userEvent.type(box(), '予定は？{Enter}');
      await within(latest()).findByText('了解です');
      await userEvent.click(mic('話す'));

      await userEvent.click(screen.getByRole('button', { name: '新しい会話' }));
      expect(v.client.cancel).toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent('録音を取り消しました');
      expect(within(latest()).getByText('何をしましょうか？')).toBeInTheDocument();
    });

    it('録音していないときの Esc では何も取り消さない', async () => {
      const v = fakeVoice();
      setup(vi.fn(), undefined, 'id', v.client);
      await userEvent.keyboard('{Escape}');
      expect(v.client.cancel).not.toHaveBeenCalled();
    });

    it('押した直後の 2 回目の押下は無視する（押しすぎで録音が止まらない）', async () => {
      const v = fakeVoice();
      let n = 0;
      render(
        <ChatView
          sendMessage={vi.fn()}
          history={memoryHistory().store}
          voice={v.client}
          newId={() => `id${++n}`}
        />,
      );
      await userEvent.click(mic('話す'));
      const send = mic('送る');
      expect(send).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(send);
      expect(v.client.stop).not.toHaveBeenCalled();
      expect(screen.getByText('LISTENING')).toBeInTheDocument();
    });

    it('文字起こしの途中経過は、打ちかけの文を上書きしない', async () => {
      const v = fakeVoice();
      setup(vi.fn(), undefined, 'id', v.client);
      await userEvent.type(box(), 'メモ');
      await userEvent.click(mic('話す'));

      v.emit({ type: 'transcript', text: '今日の', final: false });
      expect(box()).toHaveValue('メモ');
      expect(screen.getByText('今日の')).toBeInTheDocument();
      v.emit({ type: 'transcript', text: '今日の予定は？', final: true });
      expect(box()).toHaveValue('メモ');
      expect(screen.queryByText('聞き取り中')).not.toBeInTheDocument();
    });

    it('読み上げ中にマイクを押すと聞き取りに移り、読み上げの終わりで待機に戻らない', async () => {
      const v = fakeVoice();
      setup(vi.fn(), undefined, 'id', v.client);
      await userEvent.click(mic('話す'));
      await userEvent.click(mic('送る'));
      v.emit({ type: 'transcript', text: '予定は？', final: true });
      v.emit({ type: 'reply', text: '10 時から会議です' });
      v.emit({ type: 'speaking', state: 'start' });

      await userEvent.click(screen.getByRole('button', { name: '話す' }));
      expect(v.client.start).toHaveBeenCalledTimes(2);
      expect(screen.getByText('LISTENING')).toBeInTheDocument();
      v.emit({ type: 'speaking', state: 'end' });
      expect(screen.getByText('LISTENING')).toBeInTheDocument();
    });

    it('文字起こしと返答が会話に入り、読み上げ中は話している状態になる', async () => {
      const v = fakeVoice();
      const send = vi.fn();
      const h = memoryHistory();
      setup(send, h.store, 'id', v.client);
      await userEvent.click(mic('話す'));

      v.emit({ type: 'transcript', text: '今日の', final: false });
      expect(screen.getByText('今日の')).toBeInTheDocument();
      v.emit({ type: 'transcript', text: '今日の予定は？', final: true });
      expect(within(latest()).getByText('今日の予定は？')).toBeInTheDocument();
      expect(box()).toHaveValue('');
      expect(screen.getByText('THINKING')).toBeInTheDocument();

      v.emit({ type: 'reply', text: '10 時から会議です' });
      expect(within(latest()).getByText('10 時から会議です')).toBeInTheDocument();
      v.emit({ type: 'speaking', state: 'start' });
      expect(screen.getByText('SPEAKING')).toBeInTheDocument();
      v.emit({ type: 'speaking', state: 'end' });
      expect(screen.getByText('STANDBY')).toBeInTheDocument();

      // 声の会話は音声サービスが OpenClaw に送るので、画面からは送らない
      expect(send).not.toHaveBeenCalled();
      expect(h.saved()[0]?.messages.map((m) => m.content)).toEqual([
        '今日の予定は？',
        '10 時から会議です',
      ]);
    });

    it('音声のエラーは日本語で知らせる', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const v = fakeVoice();
      setup(vi.fn(), undefined, 'id', v.client);
      await userEvent.click(mic('話す'));
      v.emit({ type: 'error', message: 'STT が落ちました' });

      expect(screen.getByRole('alert')).toHaveTextContent('声をうまく聞き取れませんでした');
      // 使えないことは名前にも出す（押せばもう一度試せる。オーナーの確認 9）
      expect(screen.getByRole('button', { name: '話す（使えません）' })).toBeEnabled();
    });

    it('マイクが使えない（許可されない）ときも日本語で知らせる', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const v = fakeVoice();
      v.client.start = vi.fn(() => Promise.reject(new Error('NotAllowedError')));
      setup(vi.fn(), undefined, 'id', v.client);
      await userEvent.click(mic('話す'));

      expect(await screen.findByRole('alert')).toHaveTextContent('マイクを使えませんでした');
      expect(screen.getByRole('button', { name: '話す（使えません）' })).toBeEnabled();
    });
  });
});

describe('会話の題名を AI に頼まない（B の判断・WEB-5-2 の H。WEB-7-1 で再検討）', () => {
  it('titleFor を渡さなければ /api/title を呼ばず、最初の発言が題名のまま', async () => {
    stubScreen();
    const fetchFn = vi.fn(async (_url: RequestInfo | URL) => new Response('{}'));
    vi.stubGlobal('fetch', fetchFn);
    render(
      <ChatView
        sendMessage={vi.fn().mockResolvedValue('はい')}
        history={memoryHistory().store}
        voice={fakeVoice().client}
        micGuardMs={0}
      />,
    );
    await userEvent.type(box(), '買い物リストを作って{Enter}');
    await within(latest()).findByText('はい');
    expect(fetchFn.mock.calls.some(([url]) => String(url).includes('/api/title'))).toBe(false);
    expect(
      within(history()).getByRole('button', { name: /買い物リストを作って/ }),
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

describe('承認カード（WEB-6-1）', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => vi.restoreAllMocks());

  const pendingItem = {
    id: 7,
    action: 'add_task' as const,
    payload: {},
    summary: '「レポート」を明日の締切で追加します。',
    status: 'pending' as const,
    created_at: '2026-12-24T09:00:00',
    expires_at: '2026-12-24T09:10:00',
    resolved_at: null,
    result: null,
  };

  it('返答のあとに承認待ちを取りに行き、入力欄の上にカードを出す。承認すると実行した後の文が出る', async () => {
    const { send, resolve } = deferredSender();
    const list = vi.fn(async () => [] as (typeof pendingItem)[]);
    const approvals = {
      list,
      approve: vi.fn(async () => ({ ok: true as const, text: '「レポート」を追加しました。' })),
      reject: vi.fn(async () => ({ ok: true as const, text: '取りやめました。' })),
    };
    render(
      <ChatView
        sendMessage={send}
        history={memoryHistory().store}
        voice={fakeVoice().client}
        micGuardMs={0}
        suggest={() => null}
        titleFor={async () => null}
        approvals={approvals}
      />,
    );
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1)); // 開いたときにも取る
    expect(screen.queryByRole('group', { name: /確認/ })).not.toBeInTheDocument();

    list.mockResolvedValueOnce([pendingItem]);
    await userEvent.type(box(), '明日までにレポート{Enter}');
    await act(async () => resolve('追加してよいですか？'));
    const card = await screen.findByRole('group', { name: /確認/ });
    expect(card).toHaveTextContent('「レポート」を明日の締切で追加します。');

    await userEvent.click(within(card).getByRole('button', { name: /^承認/ }));
    expect(approvals.approve).toHaveBeenCalledWith(7);
    expect(await within(card).findByRole('status')).toHaveTextContent(
      '「レポート」を追加しました。',
    );
  });

  it('承認待ちを取れなくても、会話はそのまま続けられる', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { send, resolve } = deferredSender();
    const approvals = {
      list: vi.fn(async () => {
        throw new Error('503');
      }),
      approve: vi.fn(),
      reject: vi.fn(),
    };
    render(
      <ChatView
        sendMessage={send}
        history={memoryHistory().store}
        voice={fakeVoice().client}
        micGuardMs={0}
        suggest={() => null}
        titleFor={async () => null}
        approvals={approvals}
      />,
    );
    await userEvent.type(box(), 'こんにちは{Enter}');
    await act(async () => resolve('こんにちは。'));
    expect(await screen.findByText('こんにちは。')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /確認/ })).not.toBeInTheDocument();
  });
});
