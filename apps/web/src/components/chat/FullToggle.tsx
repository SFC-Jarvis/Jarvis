'use client';

import { Tooltip } from '../ui/Tooltip';

type Props = {
  /** 全文を開いているか */
  open: boolean;
  onToggle: () => void;
};

/**
 * 会話の一覧の右上に置く、全文の開閉ボタン（アイコンだけ。オーナーの確認 2）。
 * 名前と説明は aria-label とツールチップ。広い画面ではいつも全文なので出さない（wide:hidden）
 */
export function FullToggle({ open, onToggle }: Props) {
  const label = open ? '字幕に戻る' : '会話の全文を見る';
  return (
    <div className="absolute top-0 right-1 wide:hidden">
      <Tooltip label={label} side="bottom" align="end">
        {(tip) => (
          <button
            {...tip}
            type="button"
            aria-label={label}
            aria-expanded={open}
            onClick={onToggle}
            className="group/full flex size-11 items-center justify-center rounded-full"
          >
            <span className="flex size-8 items-center justify-center rounded-full bg-panel/80 text-sky-300 ring-1 ring-sky-400/30 transition-colors duration-(--motion-fast) ease-standard group-hover/full:bg-sky-400/10">
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {open ? (
                  // 内向きの斜めの矢印（縮める）
                  <path d="M10 14l-6 6M4 14h6v6M14 10l6-6M20 10h-6V4" />
                ) : (
                  // 外向きの斜めの矢印（広げる）
                  <path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />
                )}
              </svg>
            </span>
          </button>
        )}
      </Tooltip>
    </div>
  );
}
