'use client';

import { useEffect, useRef } from 'react';
import {
  blendStateColor,
  type CoreMode,
  type CoreMotion,
  type CorePoint,
  coreTargetSize,
  drawCore,
  initialMotion,
  MAX_POINTS,
  MODE_LABELS,
  pointCountFor,
  spherePoints,
  stepMotion,
} from '@/lib/core';
import { isModalOpen, subscribeModal } from '../ui/modal-pause';

/** 大きさを測れないとき（テストの環境など）に使う大きさ */
const FALLBACK_SIZE = 320;
/** 動きを減らす設定で描く 1 枚の時刻（秒） */
const STILL_T = 4;

type Props = {
  mode: CoreMode;
  /** 球体を小さく（96px）する（全文を開いたとき・高さが低い画面） */
  compact?: boolean;
  /**
   * 使える領域に合わせた目標の大きさ（px。lib/core.ts の coreSizeForArea）。点の数をこれで決める。
   * 測れないとき（null・省略）は画面の大きさから計算する（coreTargetSize）
   */
  size?: number | null;
};

const prefersReducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** 描画の状態。最後に描いた動きと時刻を持ち、大きさが変わったらすぐ同じ絵を描き直す */
type View = {
  size: number;
  compact: boolean;
  points: CorePoint[];
  motion: CoreMotion;
  t: number;
};

/** 描画の操作（effect の外から、状態や大きさが変わったときに呼ぶ） */
type CoreApi = {
  setMode: (m: CoreMode) => void;
  setCompact: (c: boolean) => void;
  /** 目標の大きさが変わったとき、点の数を合わせて描き直す */
  retarget: () => void;
};

/** canvas を表示の大きさ（CSS の px × devicePixelRatio）に合わせる。大きさが変わったときだけ true */
function fitCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, view: View): boolean {
  const size = Math.round(canvas.getBoundingClientRect().width) || FALLBACK_SIZE;
  if (size === view.size) return false;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  view.size = size;
  return true;
}

/** 真ん中の粒子の球体。状態（mode）で動きと色が変わり、切り替わりは滑らかにつなぐ */
export function JarvisCore({ mode, compact = false, size = null }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef(mode);
  const compactRef = useRef(compact);
  const sizeRef = useRef(size);
  const apiRef = useRef<CoreApi | null>(null);
  const label = MODE_LABELS[mode];
  modeRef.current = mode;
  compactRef.current = compact;
  sizeRef.current = size;

  // 描画は 1 つだけ動かし続ける。状態が変わっても作り直さず、動きと色を少しずつ寄せる。
  // 表示の大きさが変わったら（画面の大きさ・全文の開閉）、最後の動きのまますぐ描き直す（ちらつかない）
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reduced = prefersReducedMotion();
    // 点ごとの揺れの種は最初に 1 回だけ作り、点の数が変わっても同じ種を使う
    const seeds = Array.from({ length: MAX_POINTS }, () => Math.random());
    const view: View = {
      size: 0,
      compact: compactRef.current,
      points: [],
      motion: initialMotion(modeRef.current),
      t: STILL_T,
    };

    /** 点の数は「目標の大きさ」で決める。大きさが変わっている途中では変えない */
    const updatePoints = () => {
      const target =
        sizeRef.current ?? coreTargetSize(window.innerWidth, window.innerHeight, view.compact);
      const count = pointCountFor(target);
      if (view.points.length === count) return;
      let i = 0;
      view.points = spherePoints(count, () => seeds[i++] ?? 0.5);
    };
    const paint = () =>
      drawCore(
        ctx,
        view.points,
        view.motion,
        view.t,
        blendStateColor(view.motion.weights),
        view.size,
      );

    fitCanvas(canvas, ctx, view);
    updatePoints();
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            if (!fitCanvas(canvas, ctx, view)) return;
            updatePoints();
            paint();
          });
    observer?.observe(canvas);

    apiRef.current = {
      // 動きを減らす設定では、状態が変わるたびに 1 枚だけ描く（ループは回さない）
      setMode: (m) => {
        if (!reduced) return;
        view.motion = initialMotion(m);
        paint();
      },
      setCompact: (c) => {
        if (c === view.compact) return;
        view.compact = c;
        updatePoints();
        paint();
      },
      retarget: () => {
        updatePoints();
        paint();
      },
    };

    let raf = 0;
    let unsubscribe = () => {};
    if (!reduced) {
      let start: number | null = null;
      let last: number | null = null;
      /** 止めていた間の時間は飛ばす（再開したときに動きが跳ねない） */
      let pausedAt: number | null = null;
      const frame = (now: number) => {
        if (pausedAt !== null && start !== null) start += now - pausedAt;
        pausedAt = null;
        start ??= now;
        const dt = last === null ? 0 : (now - last) / 1000;
        last = now;
        view.motion = stepMotion(view.motion, modeRef.current, dt);
        view.t = (now - start) / 1000;
        paint();
        raf = requestAnimationFrame(frame);
      };
      // ぼかしの幕のポップアップが開いている間は止め、最後のコマのまま残す（GPU を使い続けない）
      const sync = () => {
        if (isModalOpen()) {
          if (raf === 0) return;
          cancelAnimationFrame(raf);
          raf = 0;
          pausedAt = last;
          last = null;
        } else if (raf === 0) {
          raf = requestAnimationFrame(frame);
        }
      };
      unsubscribe = subscribeModal(sync);
      if (!isModalOpen()) raf = requestAnimationFrame(frame);
    }
    return () => {
      apiRef.current = null;
      unsubscribe();
      cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    apiRef.current?.setMode(mode);
  }, [mode]);

  useEffect(() => {
    apiRef.current?.setCompact(compact);
  }, [compact]);

  useEffect(() => {
    if (size !== null) apiRef.current?.retarget();
  }, [size]);

  return (
    <div data-mode={mode} className="flex flex-col items-center gap-2">
      <div className="jv-core-size relative shrink-0" data-compact={compact ? '' : undefined}>
        {mode === 'listening' && (
          // 聞いている間は外へ波紋を広げる（動きを減らす設定では出さない）
          <span
            aria-hidden="true"
            className="absolute inset-[14%] hidden rounded-full border-2 border-state motion-safe:block motion-safe:animate-ripple"
          />
        )}
        <svg
          aria-hidden="true"
          viewBox="0 0 500 500"
          className="absolute inset-0 size-full text-state"
        >
          <g className="jv-spin-slow">
            <circle
              cx="250"
              cy="250"
              r="236"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.35"
              strokeWidth="10"
              strokeDasharray="1 11"
            />
          </g>
          <circle
            cx="250"
            cy="250"
            r="222"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.12"
          />
          <g className="jv-spin-reverse">
            <circle
              cx="250"
              cy="250"
              r="208"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.55"
              strokeWidth="1.5"
              strokeDasharray="120 540 40 606"
            />
          </g>
          <g className="jv-ring-fast">
            <g className="jv-spin-fast">
              <circle
                cx="250"
                cy="250"
                r="228"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.7"
                strokeWidth="2"
                strokeDasharray="60 300"
              />
            </g>
          </g>
          <path
            d="M250 6v14M250 480v14M6 250h14M480 250h14"
            stroke="currentColor"
            strokeOpacity="0.5"
            strokeWidth="1.5"
          />
        </svg>
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`JARVIS のコア（${label.ja}）`}
          className="absolute inset-[8%] size-[84%]"
        />
      </div>
      {/* 狭い列（2 列の幅 1024〜1150px など）では、記号と日本語は 1 行のまま、英語の添え字を 2 行目に回す（R-D11） */}
      <p className="jv-core-label flex flex-wrap items-baseline justify-center gap-x-2 text-center text-meta text-state">
        <span className="whitespace-nowrap">
          <span aria-hidden="true">{label.symbol}</span>
          <span className="ml-2">{label.ja}</span>
        </span>
        {/* 日本語の状態名と同じ内容なので、スクリーンリーダーには読ませない */}
        <span
          aria-hidden="true"
          className="font-mono text-caption tracking-caps text-slate-400 uppercase"
        >
          {label.en}
        </span>
      </p>
    </div>
  );
}
