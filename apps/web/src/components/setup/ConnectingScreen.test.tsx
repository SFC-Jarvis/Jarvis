import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConnectingScreen } from './ConnectingScreen';

const css = readFileSync(join(process.cwd(), 'src', 'app', 'globals.css'), 'utf8');

describe('ConnectingScreen', () => {
  it('画面に固定するのは外側の枠で、背景はその中で画面いっぱいに広げる（.jv-backdrop の relative が fixed を打ち消すため）', () => {
    render(<ConnectingScreen />);
    expect(css).toMatch(/\.jv-backdrop \{[^}]*position: relative;/);
    const frame = screen.getByTestId('connecting-screen');
    expect(frame).toHaveClass('fixed', 'inset-0');
    expect(frame).not.toHaveClass('jv-backdrop');
    const backdrop = frame.firstElementChild;
    expect(backdrop).toHaveClass('jv-backdrop', 'size-full', 'items-center', 'justify-center');
  });

  it('確かめている間は、カードにせず中央に文だけを出す', () => {
    render(<ConnectingScreen />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('AI の接続を確かめています…');
    expect(status.closest('.jv-glass')).toBeNull();
  });

  it('確かめられなかったら、理由と「もう一度確かめる」を出す', async () => {
    const onRetry = vi.fn();
    render(<ConnectingScreen error="状態を確かめられませんでした（500）" onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('500');
    await userEvent.click(screen.getByRole('button', { name: 'もう一度確かめる' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
