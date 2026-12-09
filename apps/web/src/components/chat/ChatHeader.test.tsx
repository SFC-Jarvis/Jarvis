import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { ChatHeader } from './ChatHeader';

describe('ChatHeader', () => {
  it('記録の列がある広い画面（menu なし）では、ロゴも開閉のボタンも出さず、状態の札だけ（オーナーの確認 8）', () => {
    render(<ChatHeader mode="thinking" />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByTestId('state-badge')).toHaveTextContent('⋯考えています');
  });

  it('右端に、状態の札の後ろに渡された操作（手順書のボタン）を置く', () => {
    render(<ChatHeader mode="idle" actions={<button type="button">設定</button>} />);
    const settings = screen.getByRole('button', { name: '設定' });
    expect(screen.getByTestId('state-badge').compareDocumentPosition(settings)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('狭い画面（menu あり）では、ロゴの横に記録を開く小さなボタンを出す', () => {
    render(<ChatHeader mode="idle" menu={{ open: false, onToggle: vi.fn() }} />);
    expect(screen.getByRole('heading', { level: 1, name: 'JARVIS' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '会話の記録' })).toBeInTheDocument();
  });

  it('記録を開くボタンの見た目は 40px の丸（btn-md。＋・送信と同じ。オーナーの確認 9）', () => {
    render(<ChatHeader mode="idle" menu={{ open: false, onToggle: vi.fn() }} />);
    expect(screen.getByRole('button', { name: '会話の記録' }).firstElementChild).toHaveClass(
      'size-btn-md',
      'rounded-full',
    );
  });

  it('ロゴだけを出し、説明の文は置かない。右上のアイコンとつり合う大きさで、幅 640px 未満では小さくする', () => {
    render(<ChatHeader mode="idle" menu={{ open: false, onToggle: vi.fn() }} />);
    const logo = screen.getByRole('heading', { level: 1, name: 'JARVIS' });
    expect(logo).toHaveClass('text-body', 'sm:text-display', 'tracking-logo');
    expect(screen.queryByText(/相棒/)).not.toBeInTheDocument();
  });

  it('左のアイコンで記録を開閉し、開いているかを aria-expanded で伝える', async () => {
    const onToggle = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(<ChatHeader mode="idle" menu={{ open: true, onToggle, ref }} />);
    const menu = screen.getByRole('button', { name: '会話の記録' });
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(menu).toHaveAccessibleDescription('会話の記録を閉じる');
    expect(ref.current).toBe(menu);
    await userEvent.click(menu);
    expect(onToggle).toHaveBeenCalled();
  });

  it('閉じているときの説明は「会話の記録を開く」', () => {
    render(<ChatHeader mode="idle" menu={{ open: false, onToggle: vi.fn() }} />);
    expect(screen.getByRole('button', { name: '会話の記録' })).toHaveAccessibleDescription(
      '会話の記録を開く',
    );
  });

  it('帯にしない: ガラスの面・影・角丸・枠をやめ、背景の上に直接置く。重なりの順は一番手前のまま（オーナーの確認 7）', () => {
    render(<ChatHeader mode="idle" menu={{ open: false, onToggle: vi.fn() }} />);
    const banner = screen.getByRole('banner');
    expect(banner).toHaveClass('jv-header', 'jv-depth-header');
    expect(banner).not.toHaveClass('jv-glass');
    expect(banner.className).not.toMatch(/\brounded-|\bborder\b|\bshadow-/);
  });

  it('記録の開閉ボタンは背景のないボタン用の立体（jv-raise-ghost。ふだんは影なし）', () => {
    render(<ChatHeader mode="idle" menu={{ open: false, onToggle: vi.fn() }} />);
    const menu = screen.getByRole('button', { name: '会話の記録' });
    expect(menu.querySelector('.jv-raise-ghost')).not.toBeNull();
    expect(menu.querySelector('.jv-raise')).toBeNull();
  });

  it('ロゴの最後の字の後ろの字間の空きを、同じ字間のぶんだけ打ち消す', () => {
    render(<ChatHeader mode="idle" menu={{ open: false, onToggle: vi.fn() }} />);
    expect(screen.getByRole('heading', { level: 1, name: 'JARVIS' })).toHaveClass(
      'mr-[calc(var(--tracking-logo)*-1)]',
    );
  });

  it('状態の札を出す（見えるのは球体が小さいときだけ）', () => {
    render(<ChatHeader mode="thinking" menu={{ open: false, onToggle: vi.fn() }} />);
    expect(screen.getByTestId('state-badge')).toHaveTextContent('⋯考えています');
  });
});
