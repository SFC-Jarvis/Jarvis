import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMessage, type Message } from '@/lib/chat';
import { ConversationLog } from './ConversationLog';

const NOW = new Date('2026-11-10T08:41:00');
let n = 0;
const user = (text: string): Message => createMessage(`m${++n}`, 'user', text, NOW);
const jarvis = (text: string): Message => createMessage(`m${++n}`, 'assistant', text, NOW);

const twoRounds = () => [user('1 つ目'), jarvis('はい'), user('2 つ目'), jarvis('どうぞ')];
const log = () => screen.getByRole('log', { name: '会話' });

describe('ConversationLog', () => {
  it('空の会話では挨拶と例の質問を出し、押すと onPick に渡す', async () => {
    const onPick = vi.fn();
    render(<ConversationLog messages={[]} full={false} onPick={onPick} />);
    expect(within(log()).getByText('何をしましょうか？')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '今週の締め切りは？' }));
    expect(onPick).toHaveBeenCalledWith('今週の締め切りは？');
  });

  it('字幕の形でも、前の発言は同じ一覧の上に残っている（上へスクロールすれば読める）', () => {
    render(<ConversationLog messages={twoRounds()} full={false} onPick={vi.fn()} />);
    for (const text of ['1 つ目', 'はい', '2 つ目', 'どうぞ']) {
      expect(within(log()).getByText(text)).toBeInTheDocument();
    }
    // 名前の札（JARVIS）が付くのは前の発言だけ。最新の 1 往復は字幕の形
    expect(within(log()).getAllByText('JARVIS')).toHaveLength(1);
  });

  it('全文の形では、すべての返答に JARVIS の名前が付く', () => {
    render(<ConversationLog messages={twoRounds()} full onPick={vi.fn()} />);
    expect(within(log()).getAllByText('JARVIS')).toHaveLength(2);
  });

  it('発言には「あなた」「JARVIS」を見えない文字でも付ける（色だけで区別しない）', () => {
    render(<ConversationLog messages={twoRounds()} full={false} onPick={vi.fn()} />);
    expect(within(log()).getAllByText('あなた:')).toHaveLength(2);
    expect(within(log()).getAllByText('JARVIS:')).toHaveLength(2);
  });

  it('字幕の長い返答は左寄せ、短い返答は中央', () => {
    const long = 'あ'.repeat(60);
    const { rerender } = render(
      <ConversationLog messages={[user('質問'), jarvis(long)]} full={false} onPick={vi.fn()} />,
    );
    expect(screen.getByText(long).parentElement).toHaveClass('text-left');
    rerender(
      <ConversationLog messages={[user('質問'), jarvis('短い')]} full={false} onPick={vi.fn()} />,
    );
    expect(screen.getByText('短い').parentElement).toHaveClass('text-center');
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
