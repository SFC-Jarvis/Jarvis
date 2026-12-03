import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMessage, type Message } from '@/lib/chat';
import { ConversationLog, SUGGESTIONS } from './ConversationLog';

const NOW = new Date('2026-11-10T08:41:00');
let n = 0;
const user = (text: string): Message => createMessage(`m${++n}`, 'user', text, NOW);
const jarvis = (text: string): Message => createMessage(`m${++n}`, 'assistant', text, NOW);

const twoRounds = () => [user('1 つ目'), jarvis('はい'), user('2 つ目'), jarvis('どうぞ')];
/** 自分の発言のない一覧（上端に固定する発言がない） */
const replies = () => [jarvis('はい'), jarvis('どうぞ'), jarvis('ほかには？')];
const log = () => screen.getByRole('log', { name: '会話' });
/** 発言の本文の段落（見た目の class はここに付く） */
const bubble = (text: string) => screen.getByText(text).parentElement;
/** 返答の上の「JARVIS」の札 */
const labels = () => within(log()).getAllByText('JARVIS');

describe('ConversationLog', () => {
  it('空の会話では挨拶と例を 3 つ出し、押すと onPick に渡す', async () => {
    const onPick = vi.fn();
    render(<ConversationLog messages={[]} full={false} onPick={onPick} />);
    expect(within(log()).getByText('何をしましょうか？')).toBeInTheDocument();
    expect(SUGGESTIONS).toEqual([
      'JARVIS は何ができるの？',
      'レポートの進め方を相談したい',
      '忙しい週の乗り切り方は？',
    ]);
    for (const s of SUGGESTIONS) {
      expect(screen.getByRole('button', { name: s })).toBeInTheDocument();
    }
    await userEvent.click(screen.getByRole('button', { name: 'レポートの進め方を相談したい' }));
    expect(onPick).toHaveBeenCalledWith('レポートの進め方を相談したい');
  });

  it('字幕の形でも、前の発言は同じ一覧の上に薄く残っている（上へスクロールすれば読める）', () => {
    render(<ConversationLog messages={twoRounds()} full={false} onPick={vi.fn()} />);
    expect(within(log()).getAllByRole('listitem')).toHaveLength(4);
    expect(bubble('1 つ目')?.parentElement).toHaveClass('opacity-60');
    // 最新の返答だけ少し大きい。配置と形はほかの返答と同じ
    expect(bubble('どうぞ')).toHaveClass('text-lead');
    expect(bubble('どうぞ')?.parentElement).toHaveClass('items-start');
    expect(labels()).toHaveLength(2);
  });

  it('自分の発言はすべて同じ形（右寄せ・同じ大きさ・色付きの面）で、最後の発言も小さくしない', () => {
    render(<ConversationLog messages={twoRounds()} full={false} onPick={vi.fn()} />);
    for (const text of ['1 つ目', '2 つ目']) {
      expect(bubble(text)).toHaveClass('text-body', 'bg-sky-500/15', 'border-sky-400/30');
      expect(bubble(text)?.parentElement).toHaveClass('items-end');
    }
  });

  it('同じ話し手が続くときは 20px、話し手が替わるときは 28px あける（最初の発言は 0）', () => {
    const list = [user('1 つ目'), user('続き'), jarvis('はい'), jarvis('補足'), user('2 つ目')];
    render(<ConversationLog messages={list} full onPick={vi.fn()} />);
    const items = within(log()).getAllByRole('listitem');
    expect(items[0]).not.toHaveClass('mt-5');
    expect(items[0]).not.toHaveClass('mt-7');
    expect(items[1]).toHaveClass('mt-5');
    expect(items[2]).toHaveClass('mt-7');
    expect(items[3]).toHaveClass('mt-5');
    // 固定する発言の間隔は、すぐ前の目印（高さ 0）が持つ（目印の位置 = 発言のもとの位置）
    expect(items[4]).not.toHaveClass('mt-7');
    expect(items[4]?.previousElementSibling).toHaveClass('mt-7');
    // 間隔は発言ごとに決めるので、一覧の gap は使わない
    expect(within(log()).getByRole('list')).not.toHaveClass('gap-4');
  });

  it('自分の発言の吹き出しは、ぼかしのない平らなガラスの面で描く（発言が多くても重くならない）', () => {
    render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
    expect(bubble('1 つ目')).toHaveClass('jv-glass-flat');
    expect(bubble('1 つ目')).not.toHaveClass('jv-glass');
  });

  it('丸すぎない: 吹き出しと例のボタン（高さ 44px）は 8〜12px の角（rounded-field）', () => {
    const { unmount } = render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
    expect(bubble('1 つ目')).toHaveClass('rounded-field');
    unmount();
    render(<ConversationLog messages={[]} full={false} onPick={vi.fn()} />);
    for (const s of SUGGESTIONS) {
      expect(screen.getByRole('button', { name: s })).toHaveClass('rounded-field', 'min-h-11');
      expect(screen.getByRole('button', { name: s })).not.toHaveClass('rounded-full');
    }
  });

  it('インラインコードの角は 4px（rounded-code）', () => {
    render(<ConversationLog messages={[jarvis('`npm test` を実行')]} full onPick={vi.fn()} />);
    expect(screen.getByText('npm test')).toHaveClass('rounded-code');
  });

  describe('上下のぼかし（オーナーの確認 7）', () => {
    /** スクロールの位置を決めて、scroll を起こす */
    const scrollTo = (el: HTMLElement, top: number, height = 1000, client = 300) => {
      Object.defineProperty(el, 'scrollHeight', { configurable: true, value: height });
      Object.defineProperty(el, 'clientHeight', { configurable: true, value: client });
      el.scrollTop = top;
      fireEvent.scroll(el);
    };

    it('一番上にいるときは下端だけ、途中では上下とも、一番下にいるときは上端だけぼかす', () => {
      render(<ConversationLog messages={replies()} full onPick={vi.fn()} />);
      const el = log();
      expect(el).toHaveClass('jv-fade');
      scrollTo(el, 0);
      expect(el).not.toHaveAttribute('data-fade-top');
      expect(el).toHaveAttribute('data-fade-bottom');
      scrollTo(el, 300);
      expect(el).toHaveAttribute('data-fade-top');
      expect(el).toHaveAttribute('data-fade-bottom');
      scrollTo(el, 700);
      expect(el).toHaveAttribute('data-fade-top');
      expect(el).not.toHaveAttribute('data-fade-bottom');
    });

    it('スクロールするほど内容がなければ、どちらもぼかさない', () => {
      render(<ConversationLog messages={replies()} full onPick={vi.fn()} />);
      const el = log();
      scrollTo(el, 0, 300, 300);
      expect(el).not.toHaveAttribute('data-fade-top');
      expect(el).not.toHaveAttribute('data-fade-bottom');
    });

    it('中身の高さが変わったら（図が描けたなど）、一番下を見ていれば下へ動かし、ぼかしも決め直す', () => {
      const observed: Element[] = [];
      let notify: () => void = () => {};
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(cb: () => void) {
            notify = cb;
          }
          observe(el: Element) {
            observed.push(el);
          }
          disconnect() {}
        },
      );
      onTestFinished(() => {
        vi.unstubAllGlobals();
      });
      render(<ConversationLog messages={replies()} full onPick={vi.fn()} />);
      const el = log();
      // スクロールの領域と、中の一覧の両方を見る
      expect(observed).toContain(el);
      expect(observed).toContain(within(el).getByRole('list'));
      // 図が描けて中身が高くなった（スクロールの位置は変わらない）
      Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 1000 });
      Object.defineProperty(el, 'clientHeight', { configurable: true, value: 300 });
      act(() => notify());
      expect(el.scrollTop).toBe(1000);
      expect(el).toHaveAttribute('data-fade-top');
      expect(el).not.toHaveAttribute('data-fade-bottom');
    });

    it('上を読んでいるときは、中身の高さが変わっても動かさない（ぼかしは決め直す）', () => {
      let notify: () => void = () => {};
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(cb: () => void) {
            notify = cb;
          }
          observe() {}
          disconnect() {}
        },
      );
      onTestFinished(() => {
        vi.unstubAllGlobals();
      });
      render(<ConversationLog messages={replies()} full onPick={vi.fn()} />);
      const el = log();
      scrollTo(el, 100);
      Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 2000 });
      act(() => notify());
      expect(el.scrollTop).toBe(100);
      expect(el).toHaveAttribute('data-fade-top');
      expect(el).toHaveAttribute('data-fade-bottom');
    });

    it('球体との間を詰める: 一覧の上の余白は 8px（上端のぼかしは続きがあるときだけ出す）', () => {
      render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
      expect(log()).toHaveClass('pt-2');
      expect(log()).not.toHaveClass('pt-10');
    });
  });

  it('話し手の「JARVIS」は大文字の字間の広いラベルで、日本語の本文は字間を広げない', () => {
    render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
    for (const l of labels()) expect(l).toHaveClass('font-mono', 'uppercase', 'tracking-caps');
    for (const text of ['1 つ目', 'はい']) expect(bubble(text)?.className).not.toMatch(/tracking-/);
  });

  it('JARVIS の返事は Markdown として整えて出し、自分の発言は書いたままの文字で出す', () => {
    render(
      <ConversationLog
        messages={[user('**太字** と # 見出し'), jarvis('**大事**なこと\n\n- 1 つ目')]}
        full
        onPick={vi.fn()}
      />,
    );
    expect(screen.getByText('**太字** と # 見出し').tagName).toBe('SPAN');
    expect(within(log()).queryByText('太字')).not.toBeInTheDocument();
    expect(screen.getByText('大事').tagName).toBe('STRONG');
    // 会話の一覧（ol）と、返事の中のリスト（ul）
    expect(within(log()).getAllByRole('list')).toHaveLength(2);
  });

  it('空の会話の例のほかに、説明の文は置かない', () => {
    render(<ConversationLog messages={[]} full={false} onPick={vi.fn()} />);
    expect(screen.queryByText('押すと入力欄に入ります')).not.toBeInTheDocument();
  });

  it('全文の形では、すべての発言が同じ大きさで、返答に JARVIS の名前が付く', () => {
    render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
    expect(log()).toHaveAttribute('data-full');
    for (const text of ['1 つ目', '2 つ目', 'はい', 'どうぞ']) {
      expect(bubble(text)).toHaveClass('text-body');
    }
    for (const l of labels()) expect(l).not.toHaveClass('hidden');
  });

  it('新しい発言が来ても、前の発言の要素は作り直さない（読み直させない）', () => {
    const first = [user('1 つ目'), jarvis('はい')];
    const { rerender } = render(<ConversationLog messages={first} full={false} onPick={vi.fn()} />);
    const before = screen.getByText('はい');
    rerender(
      <ConversationLog messages={[...first, user('2 つ目')]} full={false} onPick={vi.fn()} />,
    );
    expect(screen.getByText('はい')).toBe(before);
    // 字幕の形から、上に並ぶ前の発言の形に class だけが変わる
    expect(bubble('はい')).toHaveClass('text-body');
  });

  it('全文の開閉でも、発言の要素は作り直さない', () => {
    const msgs = twoRounds();
    const { rerender } = render(<ConversationLog messages={msgs} full={false} onPick={vi.fn()} />);
    const before = screen.getByText('どうぞ');
    rerender(<ConversationLog messages={msgs} full onPick={vi.fn()} />);
    expect(screen.getByText('どうぞ')).toBe(before);
  });

  it('発言には「あなた」「JARVIS」を見えない文字でも付ける（色だけで区別しない）', () => {
    render(<ConversationLog messages={twoRounds()} full={false} onPick={vi.fn()} />);
    expect(within(log()).getAllByText('あなた:')).toHaveLength(2);
    expect(within(log()).getAllByText('JARVIS:')).toHaveLength(2);
  });

  it('キーボードでスクロールできるよう、一覧にフォーカスを置ける', () => {
    render(<ConversationLog messages={twoRounds()} full={false} onPick={vi.fn()} />);
    expect(log()).toHaveAttribute('tabindex', '0');
  });

  it('返答は長さにかかわらず左寄せで、会話の列の幅いっぱいまで使う（オーナーの確認 9）', () => {
    const long = 'あ'.repeat(60);
    render(
      <ConversationLog
        messages={[user('質問'), jarvis(long), user('次'), jarvis('短い')]}
        full={false}
        onPick={vi.fn()}
      />,
    );
    for (const text of [long, '短い']) {
      expect(bubble(text)?.parentElement).toHaveClass('items-start');
      expect(bubble(text)).toHaveClass('max-w-full');
      expect(bubble(text)).not.toHaveClass('max-w-measure');
      expect(bubble(text)).not.toHaveClass('text-center');
    }
  });

  it('会話の列は入力欄と同じ幅（max-w-chat）で、左右の端がそろう（オーナーの確認 9）', () => {
    render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
    expect(within(log()).getByRole('list')).toHaveClass('mx-auto', 'w-full', 'max-w-chat');
  });

  it('空の会話の挨拶と例は、一覧の空いた場所の下（入力欄のすぐ上）にまとめる（オーナーの確認 9）', () => {
    render(<ConversationLog messages={[]} full={false} onPick={vi.fn()} />);
    const greeting = screen.getByText('何をしましょうか？').parentElement;
    expect(greeting).toHaveClass('mt-auto');
    expect(greeting).not.toHaveClass('my-auto');
    expect(greeting?.parentElement).toBe(log());
  });

  it('2 列のときは、挨拶と例を一覧の上下中央（球体と同じ高さ）に置く。入力欄は下のまま（オーナーの確認 10）', () => {
    render(<ConversationLog messages={[]} full onPick={vi.fn()} />);
    const greeting = screen.getByText('何をしましょうか？').parentElement;
    expect(greeting).toHaveClass('wide:my-auto', 'wide:pb-0');
  });

  it('開いたときは一番下を見せる。上を読んでいるときは、返事が来ても動かさない', () => {
    const first = [jarvis('はい')];
    const { rerender } = render(<ConversationLog messages={first} full={false} onPick={vi.fn()} />);
    const el = log();
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: 300 });

    rerender(
      <ConversationLog messages={[...first, jarvis('補足')]} full={false} onPick={vi.fn()} />,
    );
    expect(el.scrollTop).toBe(1000);

    // 上へスクロールして前の発言を読んでいる
    el.scrollTop = 100;
    fireEvent.scroll(el);
    rerender(
      <ConversationLog
        messages={[...first, jarvis('補足'), jarvis('どうぞ')]}
        full={false}
        onPick={vi.fn()}
      />,
    );
    expect(el.scrollTop).toBe(100);
  });

  describe('最新の自分の発言を上端に固定する（オーナーの確認 8）', () => {
    /** IntersectionObserver の代わり。stuck(true) で目印が上端を過ぎたことにする */
    let io: {
      options?: IntersectionObserverInit;
      observed: Element[];
      stuck: (v: boolean) => void;
    };
    beforeEach(() => {
      io = { observed: [], stuck: () => {} };
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          constructor(cb: (entries: unknown[]) => void, options?: IntersectionObserverInit) {
            io.options = options;
            io.stuck = (v) =>
              act(() =>
                cb([
                  {
                    isIntersecting: !v,
                    boundingClientRect: { top: v ? -40 : 100 },
                    rootBounds: { top: 8 },
                  },
                ]),
              );
          }
          observe(el: Element) {
            io.observed.push(el);
          }
          disconnect() {}
        },
      );
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });
    /**
     * 目印（data-sticky-anchor）は一覧の上から 600px、一番下の空きは 700px の位置にあることにする。
     * 固定中の発言（sticky の li）はブラウザがずれた値を返すので、わざと違う値（50）にする
     */
    const place = () =>
      vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        if (this.hasAttribute('data-sticky-anchor')) return 600;
        if (this.hasAttribute('data-sticky')) return 50;
        if (this.hasAttribute('data-spacer')) return 700;
        return 0;
      });
    const li = (text: string) => screen.getByText(text).closest('li');
    const sized = () => {
      const el = log();
      Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 2000 });
      Object.defineProperty(el, 'clientHeight', { configurable: true, value: 300 });
      return el;
    };
    const spacer = () => log().querySelector<HTMLElement>('[data-spacer]');

    it('最後の自分の発言だけが固定の印（data-sticky・sticky top-0）を持ち、新しく送ると移る', () => {
      const { rerender } = render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
      expect(li('2 つ目')).toHaveAttribute('data-sticky');
      expect(li('2 つ目')).toHaveClass('sticky', 'top-0');
      expect(li('1 つ目')).not.toHaveAttribute('data-sticky');
      expect(li('どうぞ')).not.toHaveAttribute('data-sticky');
      rerender(
        <ConversationLog messages={[...twoRounds(), user('3 つ目')]} full onPick={vi.fn()} />,
      );
      expect(li('3 つ目')).toHaveAttribute('data-sticky');
      expect(li('2 つ目')).not.toHaveAttribute('data-sticky');
      expect(
        within(log())
          .getAllByRole('listitem')
          .filter((x) => x.hasAttribute('data-sticky')),
      ).toHaveLength(1);
    });

    it('固定が次の発言に移っても、前に固定していた発言の要素は作り直さない（読み直させない）', () => {
      const base = twoRounds();
      const { rerender } = render(<ConversationLog messages={base} full onPick={vi.fn()} />);
      const before = li('2 つ目');
      rerender(<ConversationLog messages={[...base, user('3 つ目')]} full onPick={vi.fn()} />);
      expect(li('2 つ目')).toBe(before);
    });

    it('固定する発言のすぐ前に、高さ 0 の読み上げない目印を 1 つだけ置き、新しく送ると移る', () => {
      const { rerender } = render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
      const anchors = () => log().querySelectorAll('[data-sticky-anchor]');
      expect(anchors()).toHaveLength(1);
      const anchor = li('2 つ目')?.previousElementSibling;
      expect(anchor).toHaveAttribute('data-sticky-anchor');
      expect(anchor).toHaveAttribute('aria-hidden', 'true');
      expect(anchor).toHaveClass('h-0');
      rerender(
        <ConversationLog messages={[...twoRounds(), user('3 つ目')]} full onPick={vi.fn()} />,
      );
      expect(anchors()).toHaveLength(1);
      expect(li('3 つ目')?.previousElementSibling).toHaveAttribute('data-sticky-anchor');
    });

    it('止まっている間は、下端もぼかさない（mask の内側では、固定の発言のガラスのぼかしが透けない。オーナーの確認 9）', () => {
      render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
      const el = sized();
      el.scrollTop = 800;
      fireEvent.scroll(el);
      expect(el).toHaveAttribute('data-fade-bottom');
      io.stuck(true);
      expect(el).not.toHaveAttribute('data-fade-bottom');
      expect(el).not.toHaveAttribute('data-fade-top');
      io.stuck(false);
      expect(el).toHaveAttribute('data-fade-bottom');
    });

    it('上端に止まったかは、目印をスクロールの領域の中で IntersectionObserver で見て決める（上 8px 内側）', () => {
      render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
      const el = sized();
      expect(io.options?.root).toBe(el);
      expect(io.options?.rootMargin).toBe('-8px 0px 0px 0px');
      expect(io.observed).toEqual([li('2 つ目')?.previousElementSibling]);
      // スクロールしただけでは決めない（位置を測り直さない）
      el.scrollTop = 800;
      fireEvent.scroll(el);
      expect(li('2 つ目')).not.toHaveAttribute('data-stuck');
      io.stuck(true);
      expect(li('2 つ目')).toHaveAttribute('data-stuck');
      io.stuck(false);
      expect(li('2 つ目')).not.toHaveAttribute('data-stuck');
    });

    it('全文の形で新しく送ると、目印の位置（発言のもとの位置）が一番上に来るまでスクロールし、返事が来てもそのまま', () => {
      place();
      const first = [user('1 つ目'), jarvis('はい')];
      const { rerender } = render(<ConversationLog messages={first} full onPick={vi.fn()} />);
      const el = sized();
      rerender(<ConversationLog messages={[...first, user('2 つ目')]} full onPick={vi.fn()} />);
      // 上の余白 8px を残して、目印を一覧の上端に（固定中の li のずれた位置は使わない）
      expect(el.scrollTop).toBe(592);
      // 一番下の空きは「目印から下」が画面に足りない分: 300 - 16 - (700 - 600)
      expect(spacer()?.style.height).toBe('184px');
      rerender(
        <ConversationLog
          messages={[...first, user('2 つ目'), jarvis('長い返事')]}
          full
          onPick={vi.fn()}
        />,
      );
      expect(el.scrollTop).toBe(592);
    });

    it('字幕の形では、一番下の空きを作らず、一番上へも動かさない（一番下を見せる）', () => {
      place();
      const first = [user('1 つ目'), jarvis('はい')];
      const { rerender } = render(
        <ConversationLog messages={first} full={false} onPick={vi.fn()} />,
      );
      const el = sized();
      rerender(
        <ConversationLog messages={[...first, user('2 つ目')]} full={false} onPick={vi.fn()} />,
      );
      expect(el.scrollTop).toBe(2000);
      expect(spacer()?.style.height).toBe('0px');
    });

    it('止まっている間はガラスの面・2 行で省略し、横幅いっぱいの下地で後ろの返事を上端でぼかす。押すと元の位置へ戻る', async () => {
      place();
      render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
      const el = sized();
      el.scrollTop = 800;
      fireEvent.scroll(el);
      io.stuck(true);
      const item = li('2 つ目');
      expect(item).toHaveAttribute('data-stuck');
      expect(item).toHaveClass(
        '-mx-4',
        'px-4',
        'pb-4',
        'bg-linear-to-b',
        'from-ink',
        'via-ink/85',
        'to-transparent',
      );
      const bubble = screen.getByText('2 つ目').closest('p');
      expect(bubble).toHaveClass('jv-glass', 'hover:border-sky-300/60');
      expect(bubble).not.toHaveClass('jv-glass-flat');
      expect(screen.getByText('2 つ目')).toHaveClass('line-clamp-2');
      // 固定の発言を消さないよう、上端はぼかさない
      expect(el).not.toHaveAttribute('data-fade-top');
      const back = screen.getByRole('button', { name: 'この発言の位置へ戻る' });
      // 省略していても全文が分かるよう、title に全文
      expect(back).toHaveAttribute('title', '2 つ目');
      await userEvent.click(back);
      expect(el.scrollTop).toBe(592);
      expect(li('2 つ目')).not.toHaveAttribute('data-stuck');
      expect(li('2 つ目')).not.toHaveClass('-mx-4');
      expect(
        screen.queryByRole('button', { name: 'この発言の位置へ戻る' }),
      ).not.toBeInTheDocument();
    });
  });

  describe('送った文の編集（オーナーの確認 9）', () => {
    it('最後の自分の発言だけに「編集」を出し、押すとその発言の ID を渡す', async () => {
      const onEdit = vi.fn();
      const list = twoRounds();
      render(<ConversationLog messages={list} full onPick={vi.fn()} onEdit={onEdit} />);
      const buttons = screen.getAllByRole('button', { name: '編集' });
      expect(buttons).toHaveLength(1);
      expect(screen.getByText('2 つ目').closest('li')).toContainElement(buttons[0] ?? null);
      await userEvent.click(buttons[0] as HTMLElement);
      expect(onEdit).toHaveBeenCalledWith(list[2]?.id);
    });

    it('マウスを乗せたときとフォーカスしたときに出し、タッチの端末（hover できない）ではいつも出す', () => {
      render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} onEdit={vi.fn()} />);
      expect(screen.getByRole('button', { name: '編集' })).toHaveClass(
        'opacity-0',
        'group-hover/msg:opacity-100',
        'focus-visible:opacity-100',
        '[@media(hover:none)]:opacity-100',
      );
      expect(screen.getByText('2 つ目').closest('li')).toHaveClass('group/msg');
    });

    it('onEdit を渡さなければ出さない', () => {
      render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
      expect(screen.queryByRole('button', { name: '編集' })).not.toBeInTheDocument();
    });
  });

  describe('返事に混じる道具の呼び出しの文字（オーナーの確認 8）', () => {
    it('表示前に整え、省いたものがあれば返事の下に小さく知らせる', () => {
      const raw = [
        'JARVIS:',
        '',
        '図示しました！[embed] で表示します。',
        '',
        'MESSAGE:webchat,action=send,message=[embed url="/home/a/x.svg" height=600/]',
      ].join('\n');
      render(<ConversationLog messages={[user('図にして'), jarvis(raw)]} full onPick={vi.fn()} />);
      expect(within(log()).getByText('図示しました！ で表示します。')).toBeInTheDocument();
      expect(log()).not.toHaveTextContent(/MESSAGE:|\[embed|\/home\//);
      expect(within(log()).getByText('表示できない形式の内容を省きました')).toHaveClass(
        'text-caption',
      );
    });

    it('整えた結果が空なら、もう一度頼むよう案内する', () => {
      render(
        <ConversationLog
          messages={[user('図にして'), jarvis('MESSAGE:webchat,action=send')]}
          full
          onPick={vi.fn()}
        />,
      );
      expect(
        within(log()).getByText(
          '表示できない形式で返事が届きました。もう一度送るか、言い方を変えて頼んでください',
        ),
      ).toBeInTheDocument();
    });

    it('普通の返事には知らせを出さない', () => {
      render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
      expect(
        within(log()).queryByText('表示できない形式の内容を省きました'),
      ).not.toBeInTheDocument();
    });
  });
});
