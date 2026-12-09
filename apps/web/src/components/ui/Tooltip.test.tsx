import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Tooltip } from './Tooltip';

const setup = () =>
  render(
    <Tooltip label="押して話しかける">
      {(props) => (
        <button type="button" aria-label="録音を開始" {...props}>
          マイク
        </button>
      )}
    </Tooltip>,
  );

describe('Tooltip', () => {
  it('説明はボタンの説明（aria-describedby）としてつながる', () => {
    setup();
    expect(screen.getByRole('button', { name: '録音を開始' })).toHaveAccessibleDescription(
      '押して話しかける',
    );
    expect(screen.getByRole('tooltip', { hidden: true })).toHaveTextContent('押して話しかける');
  });

  it('Esc を押すと閉じ、フォーカスが外れると次はまた出せる', async () => {
    setup();
    const button = screen.getByRole('button', { name: '録音を開始' });
    await userEvent.tab();
    expect(button).toHaveFocus();
    const tip = screen.getByRole('tooltip', { hidden: true });
    expect(tip).not.toHaveAttribute('data-dismissed');

    await userEvent.keyboard('{Escape}');
    expect(tip).toHaveAttribute('data-dismissed');

    await userEvent.tab();
    expect(tip).not.toHaveAttribute('data-dismissed');
  });

  it('マウスが離れると、閉じた状態を戻す', async () => {
    setup();
    const button = screen.getByRole('button', { name: '録音を開始' });
    button.focus();
    await userEvent.keyboard('{Escape}');
    const tip = screen.getByRole('tooltip', { hidden: true });
    expect(tip).toHaveAttribute('data-dismissed');

    fireEvent.mouseLeave(button);
    expect(tip).not.toHaveAttribute('data-dismissed');
  });

  it('マウスを乗せているだけ（フォーカスは別）のときも、Esc で閉じる', () => {
    setup();
    const button = screen.getByRole('button', { name: '録音を開始' });
    const tip = screen.getByRole('tooltip', { hidden: true });
    fireEvent.mouseEnter(button);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(tip).toHaveAttribute('data-dismissed');

    // 離れたあとは、Esc を押しても何もしない
    fireEvent.mouseLeave(button);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(tip).not.toHaveAttribute('data-dismissed');
  });

  it('横の位置は既定で中央。画面の端のボタンは start（左そろえ）・end（右そろえ）にできる', () => {
    const { rerender } = render(
      <Tooltip label="説明">
        {(p) => (
          <button type="button" {...p}>
            a
          </button>
        )}
      </Tooltip>,
    );
    const tip = () => screen.getByRole('tooltip', { hidden: true });
    expect(tip()).toHaveClass('left-1/2', '-translate-x-1/2');
    rerender(
      <Tooltip label="説明" align="start">
        {(p) => (
          <button type="button" {...p}>
            a
          </button>
        )}
      </Tooltip>,
    );
    expect(tip()).toHaveClass('left-0');
    expect(tip()).not.toHaveClass('left-1/2');
    rerender(
      <Tooltip label="説明" align="end">
        {(p) => (
          <button type="button" {...p}>
            a
          </button>
        )}
      </Tooltip>,
    );
    expect(tip()).toHaveClass('right-0');
  });

  it('Esc 以外のキーでは閉じない', async () => {
    setup();
    screen.getByRole('button', { name: '録音を開始' }).focus();
    await userEvent.keyboard('a');
    expect(screen.getByRole('tooltip', { hidden: true })).not.toHaveAttribute('data-dismissed');
  });
});
