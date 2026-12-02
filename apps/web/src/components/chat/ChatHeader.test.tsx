import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { ChatHeader } from './ChatHeader';

describe('ChatHeader', () => {
  it('ロゴは見出しで、幅 640px 未満では小さくする', () => {
    render(<ChatHeader mode="idle" historyOpen={false} onToggleHistory={vi.fn()} />);
    const logo = screen.getByRole('heading', { level: 1, name: 'JARVIS' });
    expect(logo).toHaveClass('text-meta', 'sm:text-body', 'tracking-logo');
  });

  it('☰ を押すと記録の開閉を知らせ、開いているかを aria-expanded で伝える', async () => {
    const onToggle = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(<ChatHeader mode="idle" historyOpen onToggleHistory={onToggle} menuRef={ref} />);
    const menu = screen.getByRole('button', { name: '会話の履歴を開く' });
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(ref.current).toBe(menu);
    await userEvent.click(menu);
    expect(onToggle).toHaveBeenCalled();
  });

  it('状態の札を出す（見えるのは球体が小さいときだけ）', () => {
    render(<ChatHeader mode="thinking" historyOpen={false} onToggleHistory={vi.fn()} />);
    expect(screen.getByTestId('state-badge')).toHaveTextContent('⋯考えています');
  });
});
