import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Conversation } from '@/lib/chat';
import type { HistoryStore } from '@/lib/history';
import type { VoiceClient, VoiceEvent } from '@/lib/voice';
import { ChatView } from './ChatView';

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
) => {
  let n = 0;
  return render(
    <ChatView
      sendMessage={sendMessage}
      history={history}
      voice={voice}
      newId={() => `${idPrefix}${++n}`}
      now={() => new Date('2026-11-10T08:41:00')}
    />,
  );
};

const box = () => screen.getByRole('textbox', { name: 'メッセージ' });
const latest = () => screen.getByRole('log', { name: '最新の会話' });
const history = () => screen.getByRole('complementary', { name: '会話の記録' });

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

  it('例の質問を押すと入力欄に入る（すぐには送らない）', async () => {
    const send = vi.fn();
    setup(send);
    await userEvent.click(screen.getByRole('button', { name: '今日の予定は？' }));
    expect(box()).toHaveValue('今日の予定は？');
    expect(send).not.toHaveBeenCalled();
  });

  it('送るとすぐ自分の発言が出て、返答を待つ間は「考えています」になる', async () => {
    const s = deferredSender();
    setup(s.send);
    await userEvent.type(box(), '今日の予定は？{Enter}');

    expect(within(latest()).getByText('今日の予定は？')).toBeInTheDocument();
    expect(screen.getByText('THINKING')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '送信' })).toBeDisabled();
  });

  it('モックの返答が字幕に出て、話している状態になる', async () => {
    setup(vi.fn().mockResolvedValue('（モック）「こんにちは」を受け取りました'));
    await userEvent.type(box(), 'こんにちは{Enter}');

    expect(
      await within(latest()).findByText('（モック）「こんにちは」を受け取りました'),
    ).toBeInTheDocument();
    expect(screen.getByText('SPEAKING')).toBeInTheDocument();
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
    await userEvent.click(screen.getByRole('button', { name: 'もう一度送る' }));

    expect(await within(latest()).findByText('届きました')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(2);
    const retried = send.mock.calls[1]?.[0] as Conversation;
    expect(retried.messages.map((m) => m.content)).toEqual(['テスト']);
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

  it('「会話の全文を見る」で、すべての発言が見える', async () => {
    const send = vi.fn().mockResolvedValueOnce('はい').mockResolvedValueOnce('どうぞ');
    setup(send);
    await userEvent.type(box(), '1 つ目{Enter}');
    await within(latest()).findByText('はい');
    await userEvent.type(box(), '2 つ目{Enter}');
    await within(latest()).findByText('どうぞ');

    await userEvent.click(screen.getByRole('button', { name: '会話の全文を見る' }));
    const log = screen.getByRole('log', { name: '会話の全文' });
    for (const text of ['1 つ目', 'はい', '2 つ目', 'どうぞ']) {
      expect(within(log).getByText(text)).toBeInTheDocument();
    }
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

  describe('声で話す', () => {
    const mic = (name: '録音を開始' | '録音を停止') => screen.getByRole('button', { name });

    it('マイクを押すと聞いている状態になり、もう一度押すと止まる', async () => {
      const v = fakeVoice();
      setup(vi.fn(), undefined, 'id', v.client);
      await userEvent.click(mic('録音を開始'));

      expect(v.client.start).toHaveBeenCalledWith('voice:id1');
      expect(screen.getByText('LISTENING')).toBeInTheDocument();
      await userEvent.click(mic('録音を停止'));
      expect(v.client.stop).toHaveBeenCalled();
    });

    it('文字起こしと返答が会話に入り、読み上げ中は話している状態になる', async () => {
      const v = fakeVoice();
      const send = vi.fn();
      const h = memoryHistory();
      setup(send, h.store, 'id', v.client);
      await userEvent.click(mic('録音を開始'));

      v.emit({ type: 'transcript', text: '今日の', final: false });
      expect(box()).toHaveValue('今日の');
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
      await userEvent.click(mic('録音を開始'));
      v.emit({ type: 'error', message: 'STT が落ちました' });

      expect(screen.getByRole('alert')).toHaveTextContent('声をうまく聞き取れませんでした');
      expect(mic('録音を開始')).toBeInTheDocument();
    });

    it('マイクが使えない（許可されない）ときも日本語で知らせる', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const v = fakeVoice();
      v.client.start = vi.fn(() => Promise.reject(new Error('NotAllowedError')));
      setup(vi.fn(), undefined, 'id', v.client);
      await userEvent.click(mic('録音を開始'));

      expect(await screen.findByRole('alert')).toHaveTextContent('マイクを使えませんでした');
      expect(mic('録音を開始')).toBeInTheDocument();
    });
  });
});
