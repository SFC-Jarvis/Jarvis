'use client';

import { useEffect, useId, useRef, useState } from 'react';

type Props = {
  /** 「AI 接続手順書」を選んだら、AI の設定の案内を開く */
  onOpenSetup: () => void;
};

/**
 * ヘッダーの右端の設定ボタン。押すと下にメニューを出し、そこから AI の設定の案内を開く
 * （ボタンで直接は開かない）。外側を押す・Esc で閉じる
 */
export function SettingsMenu({ onOpenSetup }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    itemRef.current?.focus();
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label="設定"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        className="group/settings flex size-11 items-center justify-center rounded-full"
      >
        <span className="jv-raise-ghost flex size-btn-md items-center justify-center rounded-full text-sky-300 group-hover/settings:bg-sky-400/10">
          {/* 歯車のアイコン */}
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
          </svg>
        </span>
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="設定"
          className="jv-glass absolute top-full right-0 z-50 mt-2 w-64 rounded-field border border-white/10 p-1.5 [--jv-glass-bg:rgb(13_21_40/0.85)]"
        >
          <button
            ref={itemRef}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onOpenSetup();
            }}
            className="flex w-full flex-col items-start gap-0.5 rounded-chip px-3 py-2 text-left hover:bg-white/5 focus-visible:bg-white/5"
          >
            <span className="text-body text-slate-100">AI 接続手順書</span>
            <span className="text-caption text-slate-400">
              Gemini・Ollama のつなぎ方とキーの置き換え
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
