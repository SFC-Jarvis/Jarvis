'use client';

import { useState } from 'react';
import { Tooltip } from '../ui/Tooltip';

type Props = {
  code: string;
  /** 言語（あれば左上に小さく出す） */
  language?: string;
};

/**
 * コードブロック（オーナーの確認 5）。控えめな平らな面に等幅で出し、長い行は横にスクロール。
 * 右上の「コピー」で中身をクリップボードへ写す
 */
export function CodeBlock({ code, language = '' }: Props) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch (e) {
      // 写せなくても画面は壊さない（原因は開発者向けにコンソールへ）
      console.error('コードを写せませんでした', e);
    }
  };

  return (
    <div className="jv-glass-flat relative max-w-full min-w-0 rounded-field border border-white/10">
      {language !== '' && (
        <span className="absolute top-2 left-4 font-mono text-caption tracking-mono text-slate-400">
          {language}
        </span>
      )}
      <div className="absolute top-0 right-0">
        <Tooltip label={copied ? 'コピーしました' : 'コピー'} side="bottom" align="end">
          {(tip) => (
            <button
              {...tip}
              type="button"
              aria-label="コピー"
              onClick={() => void copy()}
              onBlur={() => setCopied(false)}
              className="group/copy flex size-11 items-center justify-center rounded-full"
            >
              <span className="jv-raise-ghost flex size-btn-sm items-center justify-center rounded-full text-slate-300 group-hover/copy:bg-white/10">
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
                  <rect x="9" y="9" width="12" height="12" rx="2" />
                  <path d="M5 15V5a2 2 0 0 1 2-2h10" />
                </svg>
              </span>
            </button>
          )}
        </Tooltip>
      </div>
      <pre
        className={`overflow-x-auto px-4 pb-3 font-mono text-meta text-slate-200 ${
          language !== '' ? 'pt-8' : 'pt-3 pr-12'
        }`}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}
