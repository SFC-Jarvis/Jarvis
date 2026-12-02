'use client';

import type { Ref } from 'react';
import type { CoreMode } from '@/lib/core';
import { StateBadge } from '../core/StateBadge';
import { Tooltip } from '../ui/Tooltip';

type Props = {
  mode: CoreMode;
  /** 縦長の画面で、会話の記録を重ねて開いているか */
  historyOpen: boolean;
  onToggleHistory: () => void;
  /** ☰ ボタン（記録を閉じたらここにフォーカスを戻す） */
  menuRef?: Ref<HTMLButtonElement>;
};

/**
 * 画面の上の帯。左にロゴ、右に状態の札（球体が小さいときだけ見える）と、縦長の画面の ☰。
 * ロゴは状態の文字・返答より控えめにし（R-D9）、幅 640px 未満ではさらに小さくする（R-D5）
 */
export function ChatHeader({ mode, historyOpen, onToggleHistory, menuRef }: Props) {
  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-2 px-4 md:px-8">
      <div className="flex min-w-0 items-baseline gap-4">
        <h1 className="font-mono text-meta font-medium tracking-logo sm:text-body">JARVIS</h1>
        <span className="hidden text-caption text-slate-400 sm:inline">自分の PC で動く相棒</span>
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <StateBadge mode={mode} />
        <div className="md:hidden">
          <Tooltip label="会話の記録を開く（Esc で閉じる）" side="bottom">
            {(tip) => (
              <button
                {...tip}
                ref={menuRef}
                type="button"
                aria-label="会話の履歴を開く"
                aria-expanded={historyOpen}
                aria-controls="history-panel"
                onClick={onToggleHistory}
                className="flex min-h-11 items-center gap-2 rounded-xl border border-sky-300/20 px-3 text-meta text-sky-50"
              >
                <span aria-hidden="true">☰</span>
                <span aria-hidden="true">履歴</span>
              </button>
            )}
          </Tooltip>
        </div>
      </div>
    </header>
  );
}
