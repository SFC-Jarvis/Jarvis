import { act, render, screen } from '@testing-library/react';
import { useMediaQuery } from './useMediaQuery';

function Probe() {
  return <p>{useMediaQuery('(min-width: 1280px)') ? '広い' : '狭い'}</p>;
}

describe('useMediaQuery', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('条件に合っていれば true、変わったら描き直す', () => {
    let listener: (e: { matches: boolean }) => void = () => {};
    const remove = vi.fn();
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: true,
        addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => {
          listener = fn;
        },
        removeEventListener: remove,
      })),
    );
    const { unmount } = render(<Probe />);
    expect(screen.getByText('広い')).toBeInTheDocument();
    act(() => listener({ matches: false }));
    expect(screen.getByText('狭い')).toBeInTheDocument();
    unmount();
    expect(remove).toHaveBeenCalled();
  });

  it('matchMedia がない環境では false', () => {
    vi.stubGlobal('matchMedia', undefined);
    render(<Probe />);
    expect(screen.getByText('狭い')).toBeInTheDocument();
  });
});
