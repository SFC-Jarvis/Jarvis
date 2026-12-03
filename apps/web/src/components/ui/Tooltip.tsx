'use client';

import { type ReactNode, useEffect, useId, useState } from 'react';

type TriggerProps = { 'aria-describedby': string };

type Props = {
  /** 説明の文（日本語） */
  label: string;
  /** 説明を付けるボタン。受け取った props（aria-describedby）をボタンに渡す */
  children: (props: TriggerProps) => ReactNode;
  /** 出す向き。下に置くボタンは上（top）、上に置くボタンは下（bottom） */
  side?: 'top' | 'bottom';
  /** ボタンに対する横の位置。画面の左端のボタンは start、右端のボタンは end（画面の外にはみ出さないように） */
  align?: 'start' | 'center' | 'end';
};

const ALIGN_CLASS = {
  start: 'left-0',
  center: 'left-1/2 -translate-x-1/2',
  end: 'right-0',
} as const;

const SIDE_CLASS = {
  top: 'bottom-full pb-2',
  bottom: 'top-full pt-2',
} as const;

/**
 * ボタンの説明（U-4）。表示は CSS だけで行う:
 * マウスを乗せて 400ms 後、キーボードのフォーカスではすぐ出す。Esc で閉じる。
 * タッチの端末（pointer: coarse）では出さない（主なボタンは文字のラベルを常に出す）
 */
export function Tooltip({ label, children, side = 'top', align = 'center' }: Props) {
  const id = useId();
  const [dismissed, setDismissed] = useState(false);
  const [hovered, setHovered] = useState(false);

  // マウスを乗せているだけ（フォーカスは別の場所）のときも、Esc で閉じられるようにする（R-E6）
  useEffect(() => {
    if (!hovered) return;
    const onKey = (e: KeyboardEvent) => {
      // ほかの部品（録音の取り消し・記録を閉じる）が処理した Esc では閉じない（1 回の Esc で 1 つだけ）
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') setDismissed(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [hovered]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc で説明を閉じるためだけに、中のボタンのキー操作を受け取る
    <span
      className="group/tip relative inline-flex"
      onKeyDown={(e) => {
        if (e.defaultPrevented) return;
        if (e.key === 'Escape') setDismissed(true);
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        setDismissed(false);
      }}
      onBlur={() => setDismissed(false)}
    >
      {children({ 'aria-describedby': id })}
      <span
        role="tooltip"
        id={id}
        data-dismissed={dismissed ? '' : undefined}
        className={`pointer-events-none invisible absolute z-40 opacity-0 transition-opacity duration-(--motion-fast) ease-standard group-hover/tip:pointer-events-auto group-hover/tip:visible group-hover/tip:opacity-100 group-hover/tip:delay-(--motion-slow) group-has-focus-visible/tip:visible group-has-focus-visible/tip:opacity-100 group-has-focus-visible/tip:delay-0 data-dismissed:invisible! data-dismissed:opacity-0! pointer-coarse:hidden ${SIDE_CLASS[side]} ${ALIGN_CLASS[align]}`}
      >
        <span className="block rounded-chip bg-slate-800 px-2 py-1 text-caption whitespace-nowrap text-slate-100 shadow-lg ring-1 ring-white/10">
          {label}
        </span>
      </span>
    </span>
  );
}
