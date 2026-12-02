import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type Conversation, createConversation, createMessage } from '@/lib/chat';
import { HistoryPanel } from './HistoryPanel';

const NOW = new Date('2026-11-10T20:00:00');

const conv = (id: string, title: string, local: string): Conversation => {
  const at = new Date(local);
  return {
    ...createConversation(id, at),
    title,
    messages: [createMessage(`${id}-m`, 'user', title, at)],
  };
};

const LIST = [
  conv('a', '今日の予定', '2026-11-10T08:41:00'),
  conv('b', 'レポートの相談', '2026-11-09T21:30:00'),
  conv('c', '買い物リスト', '2026-11-01T12:00:00'),
  createConversation('empty', NOW),
];

const setup = (props: Partial<Parameters<typeof HistoryPanel>[0]> = {}) => {
  const handlers = { onSelect: vi.fn(), onNew: vi.fn(), onClose: vi.fn() };
  render(
    <HistoryPanel
      conversations={LIST}
      activeId="a"
      now={NOW}
      open={false}
      overlay
      {...handlers}
      {...props}
    />,
  );
  return handlers;
};

describe('HistoryPanel', () => {
  it('会話を「今日・昨日・それより前」に分けて並べる（発言のない会話は出さない）', () => {
    setup();
    const nav = screen.getByRole('navigation', { name: '会話の一覧' });
    expect(
      within(nav)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['今日', '昨日', 'それより前']);
    expect(
      within(screen.getByRole('region', { name: '昨日' })).getByRole('button', {
        name: /レポートの相談/,
      }),
    ).toHaveTextContent('11/9 21:30');
    expect(within(nav).getAllByRole('button')).toHaveLength(3);
  });

  it('「新しい会話」は ＋ のアイコンだけで、名前と説明は aria-label とツールチップ', () => {
    setup();
    const button = screen.getByRole('button', { name: '新しい会話' });
    expect(button).toHaveTextContent('');
    expect(button).toHaveAccessibleDescription('新しい会話');
  });

  it('選んでいる会話は、JARVIS の色（sky）の左の線と薄い面で示す', () => {
    setup();
    expect(screen.getByRole('button', { name: /今日の予定/ })).toHaveClass(
      'border-l-sky-400',
      'bg-sky-400/10',
    );
    expect(screen.getByRole('button', { name: /買い物リスト/ })).toHaveClass(
      'border-l-transparent',
    );
  });

  it('閉じている間は見えない印（hidden）が付く', () => {
    setup({ open: false });
    expect(screen.getByRole('complementary', { name: '会話の記録' })).toHaveClass('hidden');
  });

  describe('広い画面で開いたとき（本体を押し出す）', () => {
    it('窓（dialog）にせず列として出し、Esc でも閉じず、外側の幕も出さない', async () => {
      const h = setup({ open: true, overlay: false });
      const panel = screen.getByRole('complementary', { name: '会話の記録' });
      expect(panel).not.toHaveClass('hidden');
      expect(panel).not.toHaveAttribute('aria-modal');
      await userEvent.keyboard('{Escape}');
      expect(h.onClose).not.toHaveBeenCalled();
      expect(screen.queryByTestId('history-backdrop')).not.toBeInTheDocument();
    });
  });

  it('見出しは日本語で、「＋ 新しい会話」を押すと onNew が呼ばれる', async () => {
    const h = setup();
    expect(screen.getByRole('heading', { level: 2, name: '会話の記録' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '新しい会話' }));
    expect(h.onNew).toHaveBeenCalled();
  });

  it('会話がなければ「まだ会話はありません」と出す', () => {
    setup({ conversations: [] });
    expect(screen.getByText('まだ会話はありません')).toBeInTheDocument();
  });

  it('会話を押すと onSelect に ID を渡し、選んでいる会話には印が付く', async () => {
    const h = setup();
    expect(screen.getByRole('button', { name: /今日の予定/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await userEvent.click(screen.getByRole('button', { name: /買い物リスト/ }));
    expect(h.onSelect).toHaveBeenCalledWith('c');
  });

  describe('縦長の画面で重ねて開いたとき', () => {
    it('開くと記録の中にフォーカスが移る', () => {
      setup({ open: true });
      expect(screen.getByRole('button', { name: '新しい会話' })).toHaveFocus();
    });

    it('Esc で閉じる', async () => {
      const h = setup({ open: true });
      await userEvent.keyboard('{Escape}');
      expect(h.onClose).toHaveBeenCalled();
    });

    it('外側（暗くした部分）を押すと閉じる', async () => {
      const h = setup({ open: true });
      await userEvent.click(screen.getByTestId('history-backdrop'));
      expect(h.onClose).toHaveBeenCalled();
    });

    it('閉じている間は Esc に反応せず、外側の幕も出さない', async () => {
      const h = setup({ open: false });
      await userEvent.keyboard('{Escape}');
      expect(h.onClose).not.toHaveBeenCalled();
      expect(screen.queryByTestId('history-backdrop')).not.toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('開いている間は、ほかを操作できない窓（dialog）になる', () => {
      setup({ open: true });
      const dialog = screen.getByRole('dialog', { name: '会話の記録' });
      expect(dialog).toHaveAttribute('aria-modal', 'true');
    });

    it('Tab は記録の中で回り、外へ出ない', async () => {
      setup({ open: true });
      const buttons = within(screen.getByRole('dialog')).getAllByRole('button');
      const first = buttons[0];
      const last = buttons.at(-1);
      expect(first).toHaveFocus();
      await userEvent.tab({ shift: true });
      expect(last).toHaveFocus();
      await userEvent.tab();
      expect(first).toHaveFocus();
    });
  });
});
