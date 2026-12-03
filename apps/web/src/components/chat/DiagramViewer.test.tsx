import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DiagramViewer } from './DiagramViewer';

const SVG =
  '<svg data-testid="big" viewBox="0 0 400 200" style="max-width: 400px"><text>図</text></svg>';

/** jsdom には dialog の showModal・close がないので、open 属性と close イベントだけまねる */
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const dialog = () => screen.getByRole('dialog', { name: '図の拡大表示' });
const stage = () => screen.getByTestId('diagram-stage');
const content = () => screen.getByTestId('diagram-content');
const scaleOf = () => Number(/scale\(([\d.]+)\)/.exec(content().style.transform)?.[1]);

describe('DiagramViewer（図の拡大表示。オーナーの確認 11）', () => {
  it('全画面の dialog を開き、同じ SVG を画面に収まる最大の大きさで出す（背景は暗く・ぼかす）', () => {
    render(<DiagramViewer svg={SVG} onClose={vi.fn()} />);
    expect(dialog()).toHaveAttribute('open');
    expect(dialog()).toHaveClass('backdrop:bg-black/70', 'backdrop:backdrop-blur-md');
    expect(screen.getByTestId('big')).toBeInTheDocument();
    // mermaid が付けた max-width を外し、枠いっぱいに広げる（縦横比は SVG の viewBox が保つ）
    expect(content()).toHaveClass('[&>svg]:size-full', '[&>svg]:max-w-none!');
    expect(content().style.transform).toBe('translate(0px, 0px) scale(1)');
    expect(screen.getByText('100%')).toBeInTheDocument();
  });

  it('＋・− で拡大縮小し、「元の大きさ」で画面に収まる大きさに戻す', async () => {
    render(<DiagramViewer svg={SVG} onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: '拡大' }));
    expect(scaleOf()).toBeCloseTo(1.25);
    expect(screen.getByText('125%')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '縮小' }));
    await userEvent.click(screen.getByRole('button', { name: '縮小' }));
    expect(scaleOf()).toBeCloseTo(0.8);
    await userEvent.click(screen.getByRole('button', { name: '元の大きさ' }));
    expect(content().style.transform).toBe('translate(0px, 0px) scale(1)');
  });

  it('ホイールで拡大縮小する', () => {
    render(<DiagramViewer svg={SVG} onClose={vi.fn()} />);
    fireEvent.wheel(stage(), { deltaY: -200 });
    expect(scaleOf()).toBeGreaterThan(1);
    fireEvent.wheel(stage(), { deltaY: 600 });
    expect(scaleOf()).toBeLessThan(1);
  });

  it('ドラッグで動かせる（指 1 本・マウス）', () => {
    render(<DiagramViewer svg={SVG} onClose={vi.fn()} />);
    fireEvent.pointerDown(stage(), { pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(stage(), { pointerId: 1, clientX: 40, clientY: 25 });
    fireEvent.pointerUp(stage(), { pointerId: 1 });
    expect(content().style.transform).toBe('translate(30px, 15px) scale(1)');
    // 指を離したあとの動きでは動かない
    fireEvent.pointerMove(stage(), { pointerId: 1, clientX: 90, clientY: 90 });
    expect(content().style.transform).toBe('translate(30px, 15px) scale(1)');
    expect(stage()).toHaveClass('touch-none', 'cursor-grab');
  });

  it('2 本の指を広げると拡大する（ピンチ）', () => {
    render(<DiagramViewer svg={SVG} onClose={vi.fn()} />);
    fireEvent.pointerDown(stage(), { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerDown(stage(), { pointerId: 2, clientX: 200, clientY: 100 });
    fireEvent.pointerMove(stage(), { pointerId: 2, clientX: 300, clientY: 100 });
    expect(scaleOf()).toBeCloseTo(2);
  });

  it('キーボードでも ＋・−・0 で拡大縮小・元に戻せる', async () => {
    render(<DiagramViewer svg={SVG} onClose={vi.fn()} />);
    expect(dialog()).toHaveFocus();
    await userEvent.keyboard('+');
    expect(scaleOf()).toBeCloseTo(1.25);
    await userEvent.keyboard('0');
    expect(scaleOf()).toBe(1);
  });

  it('Esc・✕ で閉じる', async () => {
    const onClose = vi.fn();
    render(<DiagramViewer svg={SVG} onClose={onClose} />);
    expect(dialog()).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: '閉じる' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
