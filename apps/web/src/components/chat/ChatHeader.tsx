'use client';

import type { ReactNode, Ref } from 'react';
import type { CoreMode } from '@/lib/core';
import { StateBadge } from '../core/StateBadge';
import { Tooltip } from '../ui/Tooltip';
import { Logo } from './Logo';

type Props = {
  mode: CoreMode;
  /**
   * 記録を重ねて開くボタン（狭い画面だけ）。渡したときはロゴも出す。
   * 広い画面ではロゴは記録の列の一番上にあり、記録はいつも出ているので渡さない（オーナーの確認 8）
   */
  menu?: {
    /** 記録を開いているか */
    open: boolean;
    onToggle: () => void;
    /** 記録を取りやめで閉じたらここにフォーカスを戻す */
    ref?: Ref<HTMLButtonElement>;
  };
  /** 右端に置く操作（AI 接続手順書のボタン） */
  actions?: ReactNode;
};

/**
 * 本体の上の行。狭い画面では左に記録を開く小さなボタンとロゴ、どの幅でも右に状態の札（球体が小さいときだけ見える）。
 * 説明の文は置かず、名前は aria-label とツールチップに任せる（オーナーの確認 2）。重なりは一番手前（オーナーの確認 3）
 */
export function ChatHeader({ mode, menu, actions }: Props) {
  return (
    // 帯（ガラスの面・影・角丸）にせず、背景の上に直接置く（オーナーの確認 7）。
    // 高さ・ノッチの余白は globals.css の .jv-header。帯がないので forced-colors 用の枠もいらない
    <header className="jv-header jv-depth-header flex shrink-0 items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        {menu && (
          <>
            <Tooltip
              label={menu.open ? '会話の記録を閉じる' : '会話の記録を開く'}
              side="bottom"
              align="start"
            >
              {(tip) => (
                <button
                  {...tip}
                  ref={menu.ref}
                  type="button"
                  aria-label="会話の記録"
                  aria-expanded={menu.open}
                  aria-controls="history-panel"
                  onClick={menu.onToggle}
                  className="group/menu flex size-11 items-center justify-center rounded-full"
                >
                  <span className="flex size-btn-md items-center justify-center rounded-full jv-raise-ghost text-sky-300 group-hover/menu:bg-sky-400/10">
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
            <Logo />
          </>
        )}
      </div>
      <div className="flex items-center gap-2">
        <StateBadge mode={mode} />
        {actions}
      </div>
    </header>
  );
}
