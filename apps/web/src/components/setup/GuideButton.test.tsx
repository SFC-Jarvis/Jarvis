import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GuideButton } from './GuideButton';

describe('GuideButton', () => {
  it('1 回押すだけで AI 接続手順書を開く（メニューを挟まない）', async () => {
    const onOpen = vi.fn();
    render(<GuideButton onOpen={onOpen} />);
    const button = screen.getByRole('button', { name: 'AI 接続手順書' });
    expect(button).not.toHaveAttribute('aria-haspopup');
    await userEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('見た目はヘッダーのほかのアイコンと同じ 40px の丸（btn-md）', () => {
    render(<GuideButton onOpen={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'AI 接続手順書' }).firstElementChild).toHaveClass(
      'size-btn-md',
      'rounded-full',
    );
  });
});
