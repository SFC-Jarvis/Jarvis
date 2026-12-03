'use client';

import type { Ref } from 'react';
import type { CoreMode } from '@/lib/core';
import { StateBadge } from '../core/StateBadge';
import { Tooltip } from '../ui/Tooltip';

type Props = {
  mode: CoreMode;
  /** 会話の記録を開いているか */
  historyOpen: boolean;
  onToggleHistory: () => void;
  /** 記録の開閉ボタン（記録を取りやめで閉じたらここにフォーカスを戻す） */
  menuRef?: Ref<HTMLButtonElement>;
};

/**
 * 画面の上の帯。左に記録の開閉ボタン（どの幅でも）とロゴ、右に状態の札（球体が小さいときだけ見える）。
 * 説明の文は置かず、名前は aria-label とツールチップに任せる（オーナーの確認 2）。
 * 画面の一番上に固定し、記録を開いても押しのけられない。重なりは一番手前で、影も一番強い（オーナーの確認 3）
 */
export function ChatHeader({ mode, historyOpen, onToggleHistory, menuRef }: Props) {
  return (
    // 画面の端から離した角の丸い浮いた面（オーナーの確認 6）。
    // 透明な線は、色を強制する設定（forced-colors）で輪郭として見える
    <header className="jv-glass jv-depth-header rounded-2xl border border-transparent flex h-14 shrink-0 items-center justify-between gap-2 px-2 md:px-4">
      <div className="flex min-w-0 items-center gap-2">
        <Tooltip
          label={historyOpen ? '会話の記録を閉じる' : '会話の記録を開く'}
          side="bottom"
          align="start"
        >
          {(tip) => (
            <button
              {...tip}
              ref={menuRef}
              type="button"
              aria-label="会話の記録"
              aria-expanded={historyOpen}
              aria-controls="history-panel"
              onClick={onToggleHistory}
              className="group/menu flex size-11 items-center justify-center rounded-full"
            >
              <span className="flex size-9 items-center justify-center rounded-full jv-raise-ghost text-sky-300 group-hover/menu:bg-sky-400/10">
                {/* サイドバーのアイコン（左に細い列のある四角） */}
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
                  <rect x="3" y="4" width="18" height="16" rx="3" />
                  <path d="M9 4v16" />
                </svg>
              </span>
            </button>
          )}
        </Tooltip>
        <h1 className="font-mono text-meta font-medium tracking-logo text-slate-100 sm:text-body mr-[calc(var(--tracking-logo)*-1)]">
          {/* 一文字目だけ sky→violet のグラデーション */}
          <span className="bg-linear-to-r from-sky-400 to-violet-400 bg-clip-text text-transparent">
            J
          </span>
          ARVIS
        </h1>
      </div>
      <StateBadge mode={mode} />
    </header>
  );
}
