import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsMenu } from './SettingsMenu';

function setup() {
  const onOpenSetup = vi.fn();
  render(
    <div>
      <SettingsMenu onOpenSetup={onOpenSetup} />
      <p>外側</p>
    </div>,
  );
  return { onOpenSetup, button: screen.getByRole('button', { name: '設定' }) };
}

describe('SettingsMenu', () => {
  it('設定ボタンを押すと、案内を直接は開かず、下にメニューを出す', async () => {
    const { onOpenSetup, button } = setup();
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: '設定' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /AI 接続手順書/ })).toHaveFocus();
    expect(onOpenSetup).not.toHaveBeenCalled();
  });

  it('「AI 接続手順書」を選ぶと案内を開き、メニューを閉じる', async () => {
    const { onOpenSetup, button } = setup();
    await userEvent.click(button);
    await userEvent.click(screen.getByRole('menuitem', { name: /AI 接続手順書/ }));
    expect(onOpenSetup).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('Esc でメニューを閉じてボタンにフォーカスを戻し、外側を押しても閉じる', async () => {
    const { onOpenSetup, button } = setup();
    await userEvent.click(button);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    await userEvent.click(button);
    await userEvent.click(screen.getByText('外側'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(onOpenSetup).not.toHaveBeenCalled();
  });
});
