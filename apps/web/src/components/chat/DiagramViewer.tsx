'use client';

import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import {
  type Point,
  panBy,
  wheelFactor,
  ZOOM_RESET,
  ZOOM_STEP,
  type ZoomView,
  zoomAt,
} from '@/lib/diagram';
import { usePauseBehindModal } from '../ui/modal-pause';
import { Tooltip } from '../ui/Tooltip';

type Props = {
  /** チャット欄で描いた SVG（描き直さず同じものを使う） */
  svg: string;
  onClose: () => void;
};

const BUTTON =
  'flex size-btn-md items-center justify-center rounded-full text-slate-300 transition-colors duration-(--motion-fast) ease-standard hover:bg-white/8 hover:text-slate-100 focus-visible:bg-white/8';

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * 図の拡大表示（オーナーの確認 11）。全画面の dialog（背景は暗く・ぼかす）に、図を画面に収まる最大の大きさで出す。
 * ホイール・ピンチ・＋／− で拡大縮小、ドラッグで移動、「元の大きさ」で戻す。Esc・✕ で閉じる。
 * 拡大縮小は transform（translate・scale）だけで行い、新しい依存は使わない
 */
export function DiagramViewer({ svg, onClose }: Props) {
  usePauseBehindModal();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ZoomView>(ZOOM_RESET);
  /** 押している指・マウス（ピンチは 2 本） */
  const pointers = useRef(new Map<number, Point>());

  // 開いたら modal にする（背景の操作を止め、Esc で閉じられる）。消えるときは閉じる
  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', '');
    // フォーカスを dialog の中へ（showModal が移さない環境でも、キーの操作が届くように）
    if (!d.contains(document.activeElement)) d.focus();
    return () => {
      if (d.open && typeof d.close === 'function') d.close();
    };
  }, []);

  // ホイールで拡大縮小する。ページのスクロールを止めるため、passive にしない
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = stage.getBoundingClientRect();
      const at = { x: e.clientX - r.left, y: e.clientY - r.top };
      setView((v) => zoomAt(v, wheelFactor(e.deltaY), at));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, []);

  /** 枠の中の座標 */
  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = stageRef.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };
  const center = (): Point => {
    const r = stageRef.current?.getBoundingClientRect();
    return { x: (r?.width ?? 0) / 2, y: (r?.height ?? 0) / 2 };
  };
  const zoomIn = () => setView((v) => zoomAt(v, ZOOM_STEP, center()));
  const zoomOut = () => setView((v) => zoomAt(v, 1 / ZOOM_STEP, center()));
  const reset = () => setView(ZOOM_RESET);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = local(e);
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      // 2 本の指: 指の間の長さの変わった分だけ、指の真ん中を中心に拡大縮小する
      const before = distance(prev, other);
      if (before > 0)
        setView((v) => zoomAt(v, distance(next, other) / before, midpoint(next, other)));
    } else {
      setView((v) => panBy(v, next.x - prev.x, next.y - prev.y));
    }
    pointers.current.set(e.pointerId, next);
  };
  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDialogElement>) => {
    if (e.key === 'Escape') {
      // 閉じるのは画面の state で行う（dialog の標準の閉じ方と二重にしない）
      e.preventDefault();
      onClose();
    } else if (e.key === '+' || e.key === '=') zoomIn();
    else if (e.key === '-') zoomOut();
    else if (e.key === '0') reset();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label="図の拡大表示"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto h-[92dvh] max-h-none w-[96vw] max-w-none flex-col overflow-hidden rounded-field border border-white/10 bg-ink/95 p-0 text-slate-100 jv-scrim-dialog open:flex"
    >
      <div className="flex shrink-0 items-center justify-end gap-1 border-b border-white/8 px-2 py-1">
        <span className="mr-auto min-w-0 truncate pl-2 text-caption text-slate-400">
          <span className="md:hidden">ピンチ・ドラッグで操作</span>
          <span className="hidden md:inline">ドラッグで移動・ホイールやピンチで拡大縮小</span>
        </span>
        <Tooltip label="縮小（−）" side="bottom">
          {(tip) => (
            <button {...tip} type="button" aria-label="縮小" onClick={zoomOut} className={BUTTON}>
              <ToolIcon kind="minus" />
            </button>
          )}
        </Tooltip>
        <span className="w-12 text-center font-mono text-caption text-slate-300 tabular-nums">
          {`${Math.round(view.scale * 100)}%`}
        </span>
        <Tooltip label="拡大（＋）" side="bottom">
          {(tip) => (
            <button {...tip} type="button" aria-label="拡大" onClick={zoomIn} className={BUTTON}>
              <ToolIcon kind="plus" />
            </button>
          )}
        </Tooltip>
        <button
          type="button"
          onClick={reset}
          className="flex h-btn-md shrink-0 items-center rounded-chip px-3 text-caption whitespace-nowrap text-slate-300 transition-colors duration-(--motion-fast) ease-standard hover:bg-white/8 hover:text-slate-100 focus-visible:bg-white/8"
        >
          元の大きさ
        </button>
        <Tooltip label="閉じる（Esc）" side="bottom" align="end">
          {(tip) => (
            <button {...tip} type="button" aria-label="閉じる" onClick={onClose} className={BUTTON}>
              <ToolIcon kind="close" />
            </button>
          )}
        </Tooltip>
      </div>
      <div
        ref={stageRef}
        data-testid="diagram-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        className="relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden select-none active:cursor-grabbing"
      >
        <div
          data-testid="diagram-content"
          className="absolute inset-0 origin-top-left p-6 [&>svg]:size-full [&>svg]:max-w-none!"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: チャット欄で isSafeSvg を通した mermaid の出力（strict・DOMPurify で消毒済み）をそのまま使う
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </div>
    </dialog>
  );
}

function ToolIcon({ kind }: { kind: 'plus' | 'minus' | 'close' }) {
  const d = {
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    close: 'M6 6l12 12M18 6 6 18',
  }[kind];
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    >
      <path d={d} />
    </svg>
  );
}
