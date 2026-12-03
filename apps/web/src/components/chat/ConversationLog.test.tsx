import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMessage, type Message } from '@/lib/chat';
import { ConversationLog, SUGGESTIONS } from './ConversationLog';

const NOW = new Date('2026-11-10T08:41:00');
let n = 0;
const user = (text: string): Message => createMessage(`m${++n}`, 'user', text, NOW);
const jarvis = (text: string): Message => createMessage(`m${++n}`, 'assistant', text, NOW);

const twoRounds = () => [user('1 つ目'), jarvis('はい'), user('2 つ目'), jarvis('どうぞ')];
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
    expect(items[4]).toHaveClass('mt-7');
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
      render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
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
      render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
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
      render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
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
      render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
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

  it('返答は長さにかかわらず左寄せで、1 行は 38 字くらいまで', () => {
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
      expect(bubble(text)).toHaveClass('max-w-measure');
      expect(bubble(text)).not.toHaveClass('text-center');
    }
  });

  it('新しい発言が来ると一番下へ動く。上を読んでいるときは動かさない', () => {
    const first = [user('1 つ目'), jarvis('はい')];
    const { rerender } = render(<ConversationLog messages={first} full={false} onPick={vi.fn()} />);
    const el = log();
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: 300 });

    rerender(
      <ConversationLog messages={[...first, user('2 つ目')]} full={false} onPick={vi.fn()} />,
    );
    expect(el.scrollTop).toBe(1000);

    // 上へスクロールして前の発言を読んでいる
    el.scrollTop = 100;
    fireEvent.scroll(el);
    rerender(
      <ConversationLog
        messages={[...first, user('2 つ目'), jarvis('どうぞ')]}
        full={false}
        onPick={vi.fn()}
      />,
    );
    expect(el.scrollTop).toBe(100);
  });
});
