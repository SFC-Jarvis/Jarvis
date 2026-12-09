import { render, renderHook, screen } from '@testing-library/react';
import { usePauseBehindModal } from '../ui/modal-pause';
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
    expect(screen.getByText('待機中')).toBeInTheDocument();
    rerender(<JarvisCore mode="speaking" />);
    expect(screen.getByText('SPEAKING')).toBeInTheDocument();
    expect(screen.getByText('▮▮▮')).toBeInTheDocument();
  });

  it('狭い列では、記号と日本語は 1 行のまま、英語の添え字を次の行に回す', () => {
    render(<JarvisCore mode="speaking" />);
    const ja = screen.getByText('話しています');
    expect(ja.parentElement).toHaveClass('whitespace-nowrap');
    expect(ja.parentElement?.parentElement).toHaveClass('flex-wrap', 'justify-center');
  });

  it('聞いている間だけ、外へ広がる波紋を出す', () => {
    const { container, rerender } = render(<JarvisCore mode="idle" />);
    expect(container.querySelector('.motion-safe\\:animate-ripple')).toBeNull();
    rerender(<JarvisCore mode="listening" />);
    expect(container.querySelector('.motion-safe\\:animate-ripple')).not.toBeNull();
  });

  it('小さく表示するときは印が付く', () => {
    const { rerender } = render(<JarvisCore mode="idle" />);
    const frame = () => screen.getByRole('img').parentElement;
    expect(frame()).not.toHaveAttribute('data-compact');
    rerender(<JarvisCore mode="idle" compact />);
    expect(frame()).toHaveAttribute('data-compact');
  });

  it('接地の影と反射のハイライトは canvas に描くので、CSS の要素は置かない（球体からはみ出さない）', () => {
    const { container } = render(<JarvisCore mode="idle" />);
    expect(container.querySelector('.jv-core-sheen')).toBeNull();
    expect(container.querySelector('.jv-core-ground')).toBeNull();
  });

  it('状態の英語の添え字は、大文字の字間の広いラベル', () => {
    render(<JarvisCore mode="idle" />);
    expect(screen.getByText('STANDBY')).toHaveClass('font-mono', 'uppercase', 'tracking-caps');
    // 日本語の状態名と同じ内容なので、スクリーンリーダーには読ませない
    expect(screen.getByText('STANDBY')).toHaveAttribute('aria-hidden', 'true');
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
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    clip: vi.fn(),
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

  it('ぼかしの幕のポップアップが開いている間は描くのを止め、閉じたら続きから動かす', () => {
    setMotionPref(false);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => frames.push(cb)),
    );
    const cancel = vi.fn(() => frames.splice(0));
    vi.stubGlobal('cancelAnimationFrame', cancel);

    render(<JarvisCore mode="idle" />);
    frames.shift()?.(0);
    frames.shift()?.(16);
    const modal = renderHook(() => usePauseBehindModal());
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(frames).toHaveLength(0);
    const painted = ctx.clearRect.mock.calls.length;

    modal.unmount();
    expect(frames).toHaveLength(1);
    frames.shift()?.(5000);
    expect(ctx.clearRect).toHaveBeenCalledTimes(painted + 1);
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
    // 聞いている間は緑（#34d399）
    expect(String(ctx.fillStyle)).toMatch(/^rgba\(52,211,153,/);
  });

  describe('大きさが変わったとき', () => {
    let width: number;
    let notify: () => void;
    beforeEach(() => {
      vi.stubGlobal('devicePixelRatio', 2);
      width = 300;
      vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(
        () => ({ width, height: width }) as DOMRect,
      );
      notify = () => {};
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
    });

    it('画面の細かさ（devicePixelRatio）も考えて、次のコマを待たずにすぐ描き直す', () => {
      setMotionPref(false);
      vi.stubGlobal('requestAnimationFrame', vi.fn());
      render(<JarvisCore mode="idle" />);
      const canvas = screen.getByRole('img') as HTMLCanvasElement;
      expect(canvas.width).toBe(600);

      // 全文を開いて縮んでいる途中
      width = 180;
      notify();
      expect(canvas.width).toBe(360);
      expect(ctx.clearRect).toHaveBeenLastCalledWith(0, 0, 180, 180);

      // 大きさが変わらなければ描き直さない
      const calls = ctx.clearRect.mock.calls.length;
      notify();
      expect(ctx.clearRect).toHaveBeenCalledTimes(calls);
    });

    it('点の数は目標の大きさで決め、縮んでいる途中では変えない', () => {
      setMotionPref(true);
      const { rerender } = render(<JarvisCore mode="idle" />);
      const big = ctx.arc.mock.calls.length;

      // 縮んでいる途中（compact はまだ false）でも点の数は同じ
      ctx.arc.mockClear();
      width = 150;
      notify();
      expect(ctx.arc.mock.calls.length).toBe(big);

      // 小さく（compact）すると、点を減らして描き直す
      ctx.arc.mockClear();
      rerender(<JarvisCore mode="idle" compact />);
      expect(ctx.arc.mock.calls.length).toBeLessThan(big);
    });

    it('本体に合わせた目標の大きさ（size）を渡すと、点の数をその大きさで決める', () => {
      setMotionPref(true);
      const { rerender } = render(<JarvisCore mode="idle" size={400} />);
      const big = ctx.arc.mock.calls.length;

      // サイドバーを開いて本体が狭くなり、目標の大きさが小さくなった
      ctx.arc.mockClear();
      rerender(<JarvisCore mode="idle" size={144} />);
      expect(ctx.arc.mock.calls.length).toBeLessThan(big);
    });

    it('点の数が変わっても、揺れの種を作り直さない', () => {
      setMotionPref(true);
      const random = vi.spyOn(Math, 'random');
      const { rerender } = render(<JarvisCore mode="idle" />);
      const used = random.mock.calls.length;
      rerender(<JarvisCore mode="idle" compact />);
      rerender(<JarvisCore mode="idle" />);
      expect(random.mock.calls.length).toBe(used);
    });
  });
});
