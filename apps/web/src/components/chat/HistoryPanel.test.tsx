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

  it('＋ の見た目は 40px の丸（btn-md。送信・記録を開くボタンと同じ。オーナーの確認 9）', () => {
    setup({ open: true, overlay: false });
    expect(screen.getByRole('button', { name: '新しい会話' }).firstElementChild).toHaveClass(
      'size-btn-md',
      'rounded-full',
    );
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

  describe('広い画面の列（オーナーの確認 8）', () => {
    it('open に関係なくいつも列として出し、窓（dialog）にせず、外側の幕も出さない', () => {
      setup({ open: false, overlay: false });
      const panel = screen.getByRole('complementary', { name: '会話の記録' });
      expect(panel).not.toHaveClass('hidden');
      expect(panel).not.toHaveAttribute('aria-modal');
      expect(screen.queryByTestId('history-backdrop')).not.toBeInTheDocument();
    });

    it('閉じる手段はない: Esc・空いた場所・外側を押しても onClose を呼ばない', async () => {
      const h = setup({ open: true, overlay: false });
      await userEvent.keyboard('{Escape}');
      screen.getByRole('button', { name: '新しい会話' }).focus();
      await userEvent.keyboard('{Escape}');
      const panel = document.getElementById('history-panel');
      if (!panel) throw new Error('記録が見つからない');
      await userEvent.click(panel);
      await userEvent.click(screen.getByRole('navigation', { name: '会話の一覧' }));
      await userEvent.click(document.body);
      expect(h.onClose).not.toHaveBeenCalled();
    });

    it('列の一番上にロゴ（brand）を置き、その下に「会話の記録」と一覧が続く。上はノッチの分だけ空ける', () => {
      setup({ overlay: false, brand: <h1>JARVIS</h1> });
      const panel = screen.getByRole('complementary', { name: '会話の記録' });
      const logo = within(panel).getByRole('heading', { level: 1, name: 'JARVIS' });
      const title = within(panel).getByRole('heading', { level: 2, name: '会話の記録' });
      expect(logo.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // ロゴの行はヘッダーと同じ高さ 56px・記録の文字と同じ左端
      expect(logo.parentElement).toHaveClass('h-14', 'pl-4', 'md:pl-6');
      expect(panel).toHaveAttribute('data-column');
    });
  });

  describe('閉じ方（オーナーの確認 3）', () => {
    it('✕ の閉じるボタンは置かない', () => {
      setup({ open: true });
      expect(screen.queryByRole('button', { name: /閉じる/ })).not.toBeInTheDocument();
    });

    it('重ねて開いたとき、空いた場所（記録の面や一覧の余白）を押すと閉じる', async () => {
      const h = setup({ open: true });
      const panel = document.getElementById('history-panel');
      if (!panel) throw new Error('記録が見つからない');
      await userEvent.click(panel);
      expect(h.onClose).toHaveBeenCalledTimes(1);
      await userEvent.click(screen.getByRole('navigation', { name: '会話の一覧' }));
      expect(h.onClose).toHaveBeenCalledTimes(2);
    });

    it('見出しや「今日」などの文字を押しても閉じない', async () => {
      const h = setup({ open: true });
      await userEvent.click(screen.getByRole('heading', { level: 2, name: '会話の記録' }));
      await userEvent.click(screen.getByRole('heading', { level: 3, name: '今日' }));
      expect(h.onClose).not.toHaveBeenCalled();
    });

    it('文字を選んでいる最中は、空いた場所を押しても閉じない', async () => {
      const h = setup({ open: true });
      vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: false } as Selection);
      await userEvent.click(screen.getByRole('navigation', { name: '会話の一覧' }));
      expect(h.onClose).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    });

    it('記録の中で Esc を押すと閉じ、ほかの処理に渡さない（preventDefault）', async () => {
      const h = setup({ open: true });
      screen.getByRole('button', { name: '新しい会話' }).focus();
      const seen = vi.fn();
      const listen = (e: KeyboardEvent) => seen(e.defaultPrevented);
      document.addEventListener('keydown', listen);
      try {
        await userEvent.keyboard('{Escape}');
      } finally {
        document.removeEventListener('keydown', listen);
      }
      expect(h.onClose).toHaveBeenCalledTimes(1);
      expect(seen).toHaveBeenCalledWith(true);
    });

    it('ほかの部品が先に Esc を処理していたら（defaultPrevented）、閉じない', async () => {
      const h = setup({ open: true });
      const first = (e: KeyboardEvent) => e.preventDefault();
      window.addEventListener('keydown', first, { capture: true });
      try {
        await userEvent.keyboard('{Escape}');
      } finally {
        window.removeEventListener('keydown', first, { capture: true });
      }
      expect(h.onClose).not.toHaveBeenCalled();
    });

    it('会話の項目や ＋ を押しても、閉じる処理は呼ばない', async () => {
      const h = setup({ open: true });
      await userEvent.click(screen.getByRole('button', { name: /買い物リスト/ }));
      await userEvent.click(screen.getByRole('button', { name: '新しい会話' }));
      expect(h.onClose).not.toHaveBeenCalled();
    });

    it('閉じている間は、空いた場所を押しても何もしない', async () => {
      const h = setup({ open: false });
      await userEvent.click(screen.getByRole('heading', { level: 2, name: '会話の記録' }));
      expect(h.onClose).not.toHaveBeenCalled();
    });

    it('重ねて開いたとき、外側のどこ（ヘッダーなど）を押しても閉じる。開閉のボタンは除く', async () => {
      const h = setup({ open: true });
      const toggle = document.createElement('button');
      toggle.setAttribute('aria-controls', 'history-panel');
      document.body.append(toggle);
      try {
        await userEvent.click(toggle);
        expect(h.onClose).not.toHaveBeenCalled();
        await userEvent.click(document.body);
        expect(h.onClose).toHaveBeenCalledTimes(1);
      } finally {
        toggle.remove();
      }
    });
  });

  it('奥行きと透明感: 重ねて開くときは半透明の面で、ヘッダーの次（サイドバーの深さ）に重ねる', () => {
    setup({ open: true, overlay: true });
    const panel = screen.getByRole('dialog', { name: '会話の記録' });
    expect(panel).toHaveClass('jv-glass', 'jv-depth-sidebar');
    // 浮いた面なので、端の光の線（jv-edge-light）は付けない
    expect(panel).not.toHaveClass('jv-edge-light');
  });

  it('列のときは、上に行くほど背景に溶ける面（jv-sidebar-column）。ロゴの行には面・影を付けない（オーナーの確認 10）', () => {
    setup({ overlay: false, brand: <h1>JARVIS</h1> });
    const panel = screen.getByRole('complementary', { name: '会話の記録' });
    expect(panel).toHaveClass('jv-sidebar-column', 'jv-depth-sidebar');
    // 面は列の後ろの疑似要素（上端が透明）に描くので、列そのものにはガラスも線も付けない
    expect(panel).not.toHaveClass('jv-glass');
    expect(panel).not.toHaveClass('border-r');
    const brandRow = screen.getByRole('heading', { level: 1, name: 'JARVIS' }).parentElement;
    expect(brandRow?.className).not.toMatch(/jv-glass|shadow|bg-|jv-raise/);
  });

  it('会話の項目は浮かせず色だけ変え、＋ は丸で囲わないアイコンだけのボタン。時刻は等幅・字間あり・数字の幅をそろえる', () => {
    setup({ open: true, overlay: false });
    const item = screen.getByRole('button', { name: /今日の予定/ });
    expect(item).not.toHaveClass('jv-raise');
    expect(item).toHaveClass('transition-colors', 'duration-(--motion-fast)', 'ease-standard');
    expect(within(item).getByText('08:41')).toHaveClass(
      'font-mono',
      'tracking-mono',
      'tabular-nums',
    );
    // 会話の題名（日本語）は字間を広げない
    expect(within(item).getByText('今日の予定').className).not.toMatch(/tracking-/);
    // 枠・塗りの丸をやめ、hover・フォーカスのときだけ薄い面（オーナーの確認 10）
    const face = screen.getByRole('button', { name: '新しい会話' }).firstElementChild;
    expect(face).not.toHaveClass('jv-raise');
    expect(face?.className).not.toMatch(/(?:^|\s)border(?:-|\s|$)/);
    expect(face).toHaveClass('group-hover/new:bg-white/8', 'group-focus-visible/new:bg-white/8');
  });

  it('列として開いたときは、カードにせず左端に接した縦長のパネル（角丸なし。オーナーの確認 7）', () => {
    setup({ open: true, overlay: false });
    const panel = screen.getByRole('complementary', { name: '会話の記録' });
    expect(panel.className).not.toMatch(/\brounded-/);
    // ノッチ・ホームバーを避ける中の余白（文字は px-4 で端から離す）
    expect(panel).toHaveClass('jv-sidebar');
    expect(screen.getByRole('heading', { level: 2, name: '会話の記録' }).parentElement).toHaveClass(
      'pl-4',
    );
  });

  it('記録の文字の左端は、本体の左端（縦長 16px・768px 以上 24px）と ☰ にそろえる', () => {
    setup({ open: true, overlay: false });
    expect(screen.getByRole('heading', { level: 2, name: '会話の記録' }).parentElement).toHaveClass(
      'pl-4',
      'md:pl-6',
    );
    expect(screen.getByRole('heading', { level: 3, name: '今日' })).toHaveClass('px-4', 'md:px-6');
    expect(screen.getByRole('button', { name: /今日の予定/ })).toHaveClass('pl-4', 'md:pl-6');
  });

  it('重ねて開くときの本体との境目は右側の薄い線だけ（forced-colors でも線として残る）', () => {
    setup({ open: true, overlay: true });
    const panel = screen.getByRole('dialog', { name: '会話の記録' });
    expect(panel).toHaveClass('border-r', 'border-white/8');
    expect(panel).not.toHaveClass('border');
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
      expect(h.onClose).toHaveBeenCalledTimes(1);
    });

    it('ヘッダーの下から、列のときと同じ左端に接したパネルとして出す（オーナーの確認 7）', () => {
      setup({ open: true });
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveClass('jv-overlay-panel', 'jv-sidebar', 'border-r');
      expect(dialog.className).not.toMatch(/\brounded-/);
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
