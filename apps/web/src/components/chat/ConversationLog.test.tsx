import { fireEvent, render, screen, within } from '@testing-library/react';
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
    // 最新の 1 往復は字幕の形（自分は小さく、返答は大きく）
    expect(bubble('2 つ目')).toHaveClass('text-meta');
    expect(bubble('どうぞ')).toHaveClass('text-lead');
    // 名前の札（JARVIS）が見えるのは前の返答だけ。広い画面ではいつも見える
    expect(labels().map((l) => l.className.includes('hidden wide:block'))).toEqual([false, true]);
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

  it('字幕の長い返答は左寄せ、短い返答は中央', () => {
    const long = 'あ'.repeat(60);
    const { rerender } = render(
      <ConversationLog messages={[user('質問'), jarvis(long)]} full={false} onPick={vi.fn()} />,
    );
    expect(bubble(long)).toHaveClass('text-left');
    rerender(
      <ConversationLog messages={[user('質問'), jarvis('短い')]} full={false} onPick={vi.fn()} />,
    );
    expect(bubble('短い')).toHaveClass('text-center');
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
