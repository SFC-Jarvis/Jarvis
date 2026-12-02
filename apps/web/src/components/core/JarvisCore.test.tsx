import { render, screen } from '@testing-library/react';
import { JarvisCore } from './JarvisCore';

describe('JarvisCore', () => {
  beforeEach(() => {
    // jsdom には canvas の描画がないので、使えない環境として扱う
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => vi.restoreAllMocks());

  it('状態を記号・日本語・英語の添え字で出す', () => {
    render(<JarvisCore mode="thinking" />);
    expect(screen.getByText('⋯')).toBeInTheDocument();
    expect(screen.getByText('考えています')).toBeInTheDocument();
    expect(screen.getByText('THINKING')).toBeInTheDocument();
  });

  it('球体は状態を含む名前の画像として読める', () => {
    render(<JarvisCore mode="speaking" />);
    expect(screen.getByRole('img', { name: 'JARVIS のコア（話しています）' })).toBeInTheDocument();
  });

  it('状態が変わると表示も変わる', () => {
    const { rerender } = render(<JarvisCore mode="idle" />);
    expect(screen.getByText('STANDBY')).toBeInTheDocument();
    rerender(<JarvisCore mode="speaking" />);
    expect(screen.getByText('SPEAKING')).toBeInTheDocument();
    expect(screen.getByText('▮▮▮')).toBeInTheDocument();
  });

  it('聞いている間だけ、外へ広がる波紋を出す', () => {
    const { container, rerender } = render(<JarvisCore mode="idle" />);
    expect(container.querySelector('.motion-safe\\:animate-ripple')).toBeNull();
    rerender(<JarvisCore mode="listening" />);
    expect(container.querySelector('.motion-safe\\:animate-ripple')).not.toBeNull();
  });

  it('全文を開いている間は小さく表示する印が付く', () => {
    const { rerender } = render(<JarvisCore mode="idle" />);
    const frame = () => screen.getByRole('img').parentElement;
    expect(frame()).not.toHaveAttribute('data-compact');
    rerender(<JarvisCore mode="idle" compact />);
    expect(frame()).toHaveAttribute('data-compact');
  });

  it('canvas が使えない環境でも落ちない', () => {
    expect(() => render(<JarvisCore mode="idle" />)).not.toThrow();
  });
});

describe('JarvisCore の描画ループ', () => {
  const fakeCtx = () => ({
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillStyle: '' as unknown,
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  });
  const setMotionPref = (reduce: boolean) =>
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: reduce })),
    );

  let ctx: ReturnType<typeof fakeCtx>;
  beforeEach(() => {
    ctx = fakeCtx();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('状態が変わってもループを作り直さず、動き続けたまま切り替える', () => {
    setMotionPref(false);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => frames.push(cb)),
    );
    const cancel = vi.fn();
    vi.stubGlobal('cancelAnimationFrame', cancel);

    const { rerender } = render(<JarvisCore mode="idle" />);
    frames.shift()?.(0);
    frames.shift()?.(16);
    rerender(<JarvisCore mode="thinking" />);
    frames.shift()?.(32);

    expect(cancel).not.toHaveBeenCalled();
    expect(ctx.clearRect).toHaveBeenCalledTimes(3);
  });

  it('動きを減らす設定では、ループを回さず 1 枚だけ描く', () => {
    setMotionPref(true);
    const raf = vi.fn();
    vi.stubGlobal('requestAnimationFrame', raf);

    const { rerender } = render(<JarvisCore mode="idle" />);
    rerender(<JarvisCore mode="speaking" />);

    expect(raf).not.toHaveBeenCalled();
    expect(ctx.clearRect).toHaveBeenCalledTimes(2);
  });

  it('動きを減らす設定でも、点は状態の色で塗る', () => {
    setMotionPref(true);
    render(<JarvisCore mode="listening" />);
    // 聞いている間はローズ色（#fb7185）
    expect(String(ctx.fillStyle)).toMatch(/^rgba\(251,113,133,/);
  });

  it('表示の大きさに合わせて、画面の細かさ（devicePixelRatio）も考えて描き直す', () => {
    setMotionPref(true);
    vi.stubGlobal('devicePixelRatio', 2);
    let width = 300;
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ width, height: width }) as DOMRect,
    );
    let notify: () => void = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          notify = cb;
        }
        observe() {}
        disconnect() {}
      },
    );

    render(<JarvisCore mode="idle" />);
    const canvas = screen.getByRole('img') as HTMLCanvasElement;
    expect(canvas.width).toBe(600);
    expect(ctx.clearRect).toHaveBeenLastCalledWith(0, 0, 300, 300);
    const bigArcs = ctx.arc.mock.calls.length;

    // 全文を開いて 96px に縮んだ
    width = 96;
    ctx.arc.mockClear();
    notify();
    expect(canvas.width).toBe(192);
    expect(ctx.clearRect).toHaveBeenLastCalledWith(0, 0, 96, 96);
    // 小さいときは点を減らす
    expect(ctx.arc.mock.calls.length).toBeLessThan(bigArcs);

    // 大きさが変わらなければ描き直さない
    const calls = ctx.clearRect.mock.calls.length;
    notify();
    expect(ctx.clearRect).toHaveBeenCalledTimes(calls);
  });
});
