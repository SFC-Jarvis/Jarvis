'use client';

import { useEffect, useRef } from 'react';
import {
  blendStateColor,
  type CoreMode,
  type CorePoint,
  drawCore,
  hexToRgb,
  initialMotion,
  MODE_LABELS,
  pointCountFor,
  STATE_COLORS,
  spherePoints,
  stepMotion,
} from '@/lib/core';

/** 大きさを測れないとき（テストの環境など）に使う大きさ */
const FALLBACK_SIZE = 320;

type Props = {
  mode: CoreMode;
  /** 全文を開いている間は小さく（96px）する */
  compact?: boolean;
};

const prefersReducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** canvas の描く大きさと、その大きさに合った点 */
type View = { size: number; points: CorePoint[] };

/**
 * canvas を表示の大きさ（CSS の px × devicePixelRatio）に合わせる。
 * 大きさが変わったときだけ true。点の数が変わるときだけ点を作り直す
 */
function fitCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, view: View): boolean {
  const size = Math.round(canvas.getBoundingClientRect().width) || FALLBACK_SIZE;
  if (size === view.size) return false;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const count = pointCountFor(size);
  if (view.points.length !== count) view.points = spherePoints(count);
  view.size = size;
  return true;
}

/** 真ん中の粒子の球体。状態（mode）で動きと色が変わり、切り替わりは滑らかにつなぐ */
export function JarvisCore({ mode, compact = false }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef(mode);
  /** 動きを減らす設定のときだけ入る、今の状態で 1 枚描く関数 */
  const drawStillRef = useRef<((m: CoreMode) => void) | null>(null);
  const label = MODE_LABELS[mode];
  modeRef.current = mode;

  // 描画は 1 つだけ動かし続ける。状態が変わっても作り直さず、動きと色を少しずつ寄せる。
  // 表示の大きさが変わったら（画面の大きさ・全文の開閉）、その大きさで描き直す
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const view: View = { size: 0, points: [] };
    const reduced = prefersReducedMotion();
    fitCanvas(canvas, ctx, view);

    const drawStill = (m: CoreMode) => {
      drawCore(ctx, view.points, initialMotion(m), 4, hexToRgb(STATE_COLORS[m]), view.size);
    };
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            if (fitCanvas(canvas, ctx, view) && reduced) drawStill(modeRef.current);
          });
    observer?.observe(canvas);

    // 動きを減らす設定の PC では、ループを回さず状態ごとに 1 枚だけ描く（下の effect が描く）
    if (reduced) {
      drawStillRef.current = drawStill;
      return () => {
        drawStillRef.current = null;
        observer?.disconnect();
      };
    }

    let motion = initialMotion(modeRef.current);
    let start: number | null = null;
    let last: number | null = null;
    let raf = 0;
    const frame = (now: number) => {
      start ??= now;
      const dt = last === null ? 0 : (now - last) / 1000;
      last = now;
      motion = stepMotion(motion, modeRef.current, dt);
      const rgb = blendStateColor(motion.weights);
      drawCore(ctx, view.points, motion, (now - start) / 1000, rgb, view.size);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    // mode が変わるたびに 1 枚描く（動きを減らす設定のときだけ）
    drawStillRef.current?.(mode);
  }, [mode]);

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
      <p className="flex items-baseline gap-2 text-lead text-state">
        <span aria-hidden="true">{label.symbol}</span>
        <span>{label.ja}</span>
        <span className="font-mono text-caption tracking-caps text-slate-400">{label.en}</span>
      </p>
    </div>
  );
}
