'use client';

import { GuideMarkdown } from './GuideMarkdown';

type Props = {
  /** 題名（「画像つきの手順」など） */
  title: string;
  /** 手順書（docs/guides/ の Markdown） */
  markdown: string;
  onClose: () => void;
};

/** 案内の上に重ねる、詳しい手順（ページは移らない。✕・「案内に戻る」・Esc で閉じる） */
export function GuideModal({ title, markdown, onClose }: Props) {
  return (
    <div className="jv-scrim fixed inset-0 z-[60] flex items-center justify-center p-4 sm:p-8">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
        className="jv-glass flex max-h-[calc(100dvh-2rem)] w-full max-w-chat flex-col rounded-field border border-white/10 text-slate-100 [--jv-glass-bg:rgb(13_21_40/0.9)] [--jv-shadow:var(--depth-header-shadow)]"
      >
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-white/8 py-3 pr-4 pl-8">
          <div className="space-y-0.5">
            <p className="font-mono text-caption tracking-caps text-sky-300/80">GUIDE</p>
            <h2 id="guide-title" className="text-lead font-medium">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="手順を閉じる"
            className="group/close flex size-11 shrink-0 items-center justify-center rounded-full"
          >
            <span className="jv-raise-ghost flex size-btn-md items-center justify-center rounded-full text-slate-400 group-hover/close:bg-white/5 group-hover/close:text-slate-100">
              ✕
            </span>
          </button>
        </header>
        <div className="overflow-y-auto px-8 py-6">
          <GuideMarkdown markdown={markdown} />
        </div>
        <footer className="flex shrink-0 justify-end border-t border-white/8 px-8 py-4">
          <button
            type="button"
            onClick={onClose}
            className="jv-raise h-10 rounded-field bg-sky-400/15 px-5 text-meta text-sky-50 hover:bg-sky-400/25"
          >
            案内に戻る
          </button>
        </footer>
      </section>
    </div>
  );
}
