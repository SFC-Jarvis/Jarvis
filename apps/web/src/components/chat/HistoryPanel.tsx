'use client';

import { useEffect, useRef } from 'react';
import { type Conversation, formatUpdatedAt, groupByDay } from '@/lib/chat';
import { Tooltip } from '../ui/Tooltip';

type Props = {
  conversations: Conversation[];
  activeId: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  /** 今の時刻（今日・昨日の分け方を決める） */
  now: Date;
  /** 記録を開いているか（どの幅でも、ヘッダーの左のアイコンで開閉する） */
  open: boolean;
  /** 狭い画面（幅 768px 未満）か。狭い画面では上に重ねて開き（dialog）、広い画面では本体を押し出す */
  overlay: boolean;
  /**
   * 重ねて開いた記録を取りやめで閉じる（Esc・外側のクリック）。
   * 閉じたあとのフォーカスの移し先は呼ぶ側が決める（取りやめは ☰、会話を選んだら会話の一覧）
   */
  onClose: () => void;
};

/** Tab をパネルの中で回す（最後から先頭へ、先頭から最後へ） */
function trapTab(panel: HTMLElement, e: KeyboardEvent): void {
  const items = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled])'));
  const first = items[0];
  const last = items.at(-1);
  if (!first || !last) return;
  const active = document.activeElement;
  if (!panel.contains(active)) {
    e.preventDefault();
    first.focus();
  } else if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * 会話の記録。どの幅でもヘッダーの左のアイコンで開閉する（初期は閉じる。オーナーの確認 2）。
 * 広い画面では左の列として本体を押し出し、狭い画面では重ねて開く窓（dialog）にする（R-E4）。
 * 発言のある会話を「今日・昨日・それより前」に分けて新しい順に並べる（U-15）
 */
export function HistoryPanel({
  conversations,
  activeId,
  onSelect,
  onNew,
  now,
  open,
  overlay,
  onClose,
}: Props) {
  const groups = groupByDay(
    conversations.filter((c) => c.messages.length > 0),
    now,
  );
  const panelRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const modal = open && overlay;

  // 重ねて開いている間は、Esc で閉じ、Tab を中で回す。開いたら中へフォーカスを移す
  useEffect(() => {
    if (!modal) return;
    const panel = panelRef.current;
    panel?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
      else if (e.key === 'Tab' && panel) trapTab(panel, e);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [modal]);

  const place = !open
    ? 'hidden'
    : overlay
      ? 'fixed inset-y-0 left-0 z-30 flex w-80 max-w-[85vw] shadow-2xl shadow-black/60'
      : 'flex h-dvh';

  return (
    <>
      {modal && (
        // 外側（暗くした部分）のクリックで閉じる。キーボードでは Esc で閉じる
        <div
          aria-hidden="true"
          data-testid="history-backdrop"
          onClick={onClose}
          className="fixed inset-0 z-20 bg-black/60"
        />
      )}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: 重ねて開いている間だけ role="dialog" になり、aria-modal もそのときだけ付ける */}
      <aside
        ref={panelRef}
        id="history-panel"
        aria-label="会話の記録"
        role={modal ? 'dialog' : undefined}
        aria-modal={modal ? 'true' : undefined}
        className={`flex-col gap-2 border-r border-sky-400/15 bg-panel py-2 ${place}`}
      >
        <div className="flex items-center justify-between gap-2 pr-2 pl-4">
          <h2 className="text-meta font-medium text-slate-300">会話の記録</h2>
          <Tooltip label="新しい会話" side="bottom" align="end">
            {(tip) => (
              <button
                {...tip}
                type="button"
                aria-label="新しい会話"
                onClick={onNew}
                className="group/new flex size-11 items-center justify-center rounded-full"
              >
                <span className="flex size-9 items-center justify-center rounded-full text-sky-300 ring-1 ring-sky-400/30 transition-colors duration-(--motion-fast) ease-standard group-hover/new:bg-sky-400/10">
                  <svg
                    aria-hidden="true"
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </span>
              </button>
            )}
          </Tooltip>
        </div>
        <nav aria-label="会話の一覧" className="flex grow flex-col gap-4 overflow-y-auto">
          {groups.length === 0 && (
            <p className="px-4 text-meta text-slate-400">まだ会話はありません</p>
          )}
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label} className="flex flex-col">
              <h3 className="px-4 pb-1 text-caption text-slate-400">{g.label}</h3>
              <div className="flex flex-col divide-y divide-white/10 border-y border-white/10">
                {g.conversations.map((c) => {
                  const active = c.id === activeId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => onSelect(c.id)}
                      className={`flex min-h-11 flex-col border-l-2 py-2 pr-4 pl-4 text-left transition-colors duration-(--motion-fast) ease-standard ${
                        active
                          ? 'border-l-sky-400 bg-sky-400/10 text-slate-100'
                          : 'border-l-transparent text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      <span className="truncate text-meta">{c.title}</span>
                      <span className="text-caption text-slate-400">
                        {formatUpdatedAt(c.updatedAt, now)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </nav>
      </aside>
    </>
  );
}
