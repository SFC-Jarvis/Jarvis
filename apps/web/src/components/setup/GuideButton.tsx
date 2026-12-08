'use client';

import { Tooltip } from '../ui/Tooltip';

type Props = {
  /** AI の設定の案内（AI 接続手順書）を開く */
  onOpen: () => void;
};

/** ヘッダーの右端の、AI 接続手順書を開くボタン（本のアイコン。押すとすぐ案内が開く） */
export function GuideButton({ onOpen }: Props) {
  return (
    <Tooltip label="AI 接続手順書" side="bottom" align="end">
      {(tip) => (
        <button
          {...tip}
          type="button"
          aria-label="AI 接続手順書"
          onClick={onOpen}
          className="group/guide flex size-11 items-center justify-center rounded-full"
        >
          <span className="jv-raise-ghost flex size-btn-md items-center justify-center rounded-full text-sky-300 group-hover/guide:bg-sky-400/10">
            {/* 開いた本のアイコン（手順書） */}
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
              <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3H9a3 3 0 0 1 3 3v14a2.5 2.5 0 0 0-2.5-2.5H3.5A1.5 1.5 0 0 1 2 16Z" />
              <path d="M22 4.5A1.5 1.5 0 0 0 20.5 3H15a3 3 0 0 0-3 3v14a2.5 2.5 0 0 1 2.5-2.5h6A1.5 1.5 0 0 0 22 16Z" />
            </svg>
          </span>
        </button>
      )}
    </Tooltip>
  );
}
