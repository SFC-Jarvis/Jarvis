import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { ChatHeader } from './ChatHeader';

describe('ChatHeader', () => {
  it('ロゴだけを出し、説明の文は置かない。幅 640px 未満では小さくする', () => {
    render(<ChatHeader mode="idle" historyOpen={false} onToggleHistory={vi.fn()} />);
    const logo = screen.getByRole('heading', { level: 1, name: 'JARVIS' });
    expect(logo).toHaveClass('text-meta', 'sm:text-body', 'tracking-logo');
    expect(screen.queryByText(/相棒/)).not.toBeInTheDocument();
  });

  it('左のアイコンで記録を開閉し、開いているかを aria-expanded で伝える', async () => {
    const onToggle = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(<ChatHeader mode="idle" historyOpen onToggleHistory={onToggle} menuRef={ref} />);
    const menu = screen.getByRole('button', { name: '会話の記録' });
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(menu).toHaveAccessibleDescription('会話の記録を閉じる');
    expect(ref.current).toBe(menu);
    await userEvent.click(menu);
    expect(onToggle).toHaveBeenCalled();
  });

  it('閉じているときの説明は「会話の記録を開く」', () => {
    render(<ChatHeader mode="idle" historyOpen={false} onToggleHistory={vi.fn()} />);
    expect(screen.getByRole('button', { name: '会話の記録' })).toHaveAccessibleDescription(
      '会話の記録を開く',
    );
  });

  it('奥行きと透明感: 一番手前（ヘッダーの深さ）の半透明の面', () => {
    render(<ChatHeader mode="idle" historyOpen={false} onToggleHistory={vi.fn()} />);
    expect(screen.getByRole('banner')).toHaveClass('jv-glass', 'jv-depth-header');
  });

  it('色を強制する設定（forced-colors）でも輪郭が残るよう、透明な線で囲んだ角の丸い面', () => {
    render(<ChatHeader mode="idle" historyOpen={false} onToggleHistory={vi.fn()} />);
    expect(screen.getByRole('banner')).toHaveClass('border', 'border-transparent', 'rounded-2xl');
  });

  it('記録の開閉ボタンは背景のないボタン用の立体（jv-raise-ghost。ふだんは影なし）', () => {
    render(<ChatHeader mode="idle" historyOpen={false} onToggleHistory={vi.fn()} />);
    const menu = screen.getByRole('button', { name: '会話の記録' });
    expect(menu.querySelector('.jv-raise-ghost')).not.toBeNull();
    expect(menu.querySelector('.jv-raise')).toBeNull();
  });

  it('ロゴの最後の字の後ろの字間の空きを、同じ字間のぶんだけ打ち消す', () => {
    render(<ChatHeader mode="idle" historyOpen={false} onToggleHistory={vi.fn()} />);
    expect(screen.getByRole('heading', { level: 1, name: 'JARVIS' })).toHaveClass(
      'mr-[calc(var(--tracking-logo)*-1)]',
    );
  });

  it('状態の札を出す（見えるのは球体が小さいときだけ）', () => {
    render(<ChatHeader mode="thinking" historyOpen={false} onToggleHistory={vi.fn()} />);
    expect(screen.getByTestId('state-badge')).toHaveTextContent('⋯考えています');
  });
});
