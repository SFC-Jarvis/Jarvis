'use client';

import { type RefObject, useEffect, useRef } from 'react';
import { type Conversation, formatUpdatedAt, groupByDay } from '@/lib/chat';

type Props = {
  conversations: Conversation[];
  activeId: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  /** 今の時刻（今日・昨日の分け方を決める） */
  now: Date;
  /** 縦長の画面（幅 768px 未満）で、上に重ねて開いているか */
  open: boolean;
  /** 重ねて開いた記録を閉じる（Esc・外側のクリック） */
  onClose: () => void;
  /** 閉じたときにフォーカスを戻す場所（☰ ボタン） */
  returnFocusRef?: RefObject<HTMLElement | null>;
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
 * 会話の記録。幅 768px 以上は右の列、それ未満は ☰ で上に重ねて開く（U-7）。
 * 重ねて開いている間は、ほかを操作できない窓（dialog）にする（R-E4）。
 * 発言のある会話を「今日・昨日・それより前」に分けて新しい順に並べる（U-15）
 */
export function HistoryPanel({
  conversations,
  activeId,
  onSelect,
  onNew,
  now,
  open,
  onClose,
  returnFocusRef,
}: Props) {
  const groups = groupByDay(
    conversations.filter((c) => c.messages.length > 0),
    now,
  );
  const panelRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // 重ねて開いている間は、Esc で閉じ、Tab を中で回す。開いたら中へ、閉じたら ☰ へフォーカスを移す
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    panel?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
      else if (e.key === 'Tab' && panel) trapTab(panel, e);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      returnFocusRef?.current?.focus();
    };
  }, [open, returnFocusRef]);

  return (
    <>
      {open && (
        // 外側（暗くした部分）のクリックで閉じる。キーボードでは Esc で閉じる
        <div
          aria-hidden="true"
          data-testid="history-backdrop"
          onClick={onClose}
          className="fixed inset-0 z-20 bg-black/60 md:hidden"
        />
      )}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: 重ねて開いている間だけ role="dialog" になり、aria-modal もそのときだけ付ける */}
      <aside
        ref={panelRef}
        id="history-panel"
        aria-label="会話の記録"
        role={open ? 'dialog' : undefined}
        aria-modal={open ? 'true' : undefined}
        className={`flex-col gap-4 bg-slate-950/95 px-4 py-4 md:static md:z-auto md:flex md:h-dvh md:max-h-none md:rounded-none md:border-0 md:border-l md:border-sky-300/10 md:bg-slate-950/80 md:shadow-none ${
          open
            ? 'fixed inset-x-0 top-0 z-30 flex max-h-[80dvh] rounded-b-2xl border-b border-sky-300/20 shadow-2xl'
            : 'hidden'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-meta font-medium text-slate-300">会話の記録</h2>
          <button
            type="button"
            onClick={onNew}
            className="flex min-h-11 items-center gap-2 rounded-xl border border-sky-300/20 px-3 text-meta text-sky-50 transition-colors duration-(--motion-fast) ease-standard hover:border-sky-300/50"
          >
            <span aria-hidden="true">＋</span>
            <span>新しい会話</span>
          </button>
        </div>
        <nav aria-label="会話の一覧" className="flex grow flex-col gap-4 overflow-y-auto">
          {groups.length === 0 && (
            <p className="px-3 text-meta text-slate-400">まだ会話はありません</p>
          )}
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label} className="flex flex-col gap-1">
              <h3 className="px-3 text-caption text-slate-400">{g.label}</h3>
              {g.conversations.map((c) => {
                const active = c.id === activeId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => onSelect(c.id)}
                    className={`flex min-h-11 flex-col rounded-lg px-3 py-2 text-left transition-colors duration-(--motion-fast) ease-standard ${
                      active
                        ? 'bg-sky-300/10 text-slate-100 ring-1 ring-sky-300/25 ring-inset'
                        : 'text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    <span className="truncate text-meta">{c.title}</span>
                    <span className="text-caption text-slate-400">
                      {formatUpdatedAt(c.updatedAt, now)}
                    </span>
                  </button>
                );
              })}
            </section>
          ))}
        </nav>
      </aside>
    </>
  );
}
