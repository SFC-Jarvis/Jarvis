import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { useElementSize } from './useElementSize';

/** 測った大きさを文字で出すだけの部品 */
function Probe() {
  const ref = useRef<HTMLDivElement>(null);
  const size = useElementSize(ref);
  return (
    <div ref={ref} data-testid="probe">
      {size ? `${size.width}x${size.height}` : '測れない'}
    </div>
  );
}

describe('useElementSize', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('ResizeObserver がない環境（テスト・サーバー側の描画）では null のまま', () => {
    render(<Probe />);
    expect(screen.getByTestId('probe')).toHaveTextContent('測れない');
  });

  it('要素の大きさが変わるたびに、整数の幅と高さを返す。外したら監視をやめる', () => {
    let notify: (width: number, height: number) => void = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: (entries: { contentRect: { width: number; height: number } }[]) => void) {
          notify = (width, height) => act(() => cb([{ contentRect: { width, height } }]));
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    const { unmount } = render(<Probe />);
    notify(800.4, 600.6);
    expect(screen.getByTestId('probe')).toHaveTextContent('800x601');
    notify(480, 600);
    expect(screen.getByTestId('probe')).toHaveTextContent('480x600');
    unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});
