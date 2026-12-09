'use client';

import { type ReactNode, useEffect, useRef } from 'react';
import { type Conversation, formatUpdatedAt, groupByDay } from '@/lib/chat';
import { Tooltip } from '../ui/Tooltip';

type Props = {
  conversations: Conversation[];
  activeId: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  /** 今の時刻（今日・昨日の分け方を決める） */
  now: Date;
  /** 重ねて開いているか（狭い画面だけ。広い画面では関係なくいつも出す） */
  open: boolean;
  /** 狭い画面（幅 1024px 未満）か。狭い画面では上に重ねて開き（dialog）、広い画面ではいつも左の列として出す */
  overlay: boolean;
  /**
   * 重ねて開いた記録を取りやめで閉じる（Esc・記録の空いた場所・外側のクリック）。
   * 閉じたあとのフォーカスの移し先は呼ぶ側が決める（取りやめは ☰、会話を選んだら会話の一覧）
   */
  onClose: () => void;
  /** 広い画面で列の一番上に置くもの（ロゴ。オーナーの確認 8） */
  brand?: ReactNode;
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
 * 会話の記録。広い画面ではいつも左の列として出し、一番上にロゴを置く（開閉のボタンはない。オーナーの確認 8）。
 * 狭い画面ではロゴの横の小さなボタンで、重ねて開く窓（dialog）にする（R-E4）。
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
  brand,
}: Props) {
  const groups = groupByDay(
    conversations.filter((c) => c.messages.length > 0),
    now,
  );
  const panelRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const modal = open && overlay;

  // 重ねて開いている間は、Esc か、記録の空いた場所（記録の面・一覧の余白）を押すと閉じる
  // （✕ のボタンは置かない。オーナーの確認 3）。
  // Esc は 1 回で 1 つだけ: フォーカスが記録の中ならキャプチャ段階で先に閉じる。外なら録音の取り消し
  // （ChatView）などを優先し、だれも処理していない（defaultPrevented でない）ときだけ閉じる
  useEffect(() => {
    if (!modal) return;
    const panel = panelRef.current;
    const nav = navRef.current;
    const close = (e: KeyboardEvent) => {
      e.preventDefault();
      onCloseRef.current();
    };
    const onKeyCapture = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (panel?.contains(document.activeElement)) close(e);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) close(e);
    };
    const onEmptyClick = (e: MouseEvent) => {
      if (e.target !== panel && e.target !== nav) return;
      // 文字を選んでいる最中（ドラッグで選んで離した）なら閉じない
      if (window.getSelection()?.isCollapsed === false) return;
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyCapture, true);
    document.addEventListener('keydown', onKey);
    panel?.addEventListener('click', onEmptyClick);
    return () => {
      document.removeEventListener('keydown', onKeyCapture, true);
      document.removeEventListener('keydown', onKey);
      panel?.removeEventListener('click', onEmptyClick);
    };
  }, [modal]);

  // 重ねて開いている間は、Tab を中で回し、外側（暗くした部分・ヘッダー）のどこを押しても閉じる。
  // 開閉のボタン（aria-controls）は自分で開閉するので除く。開いたら中へフォーカスを移す
  useEffect(() => {
    if (!modal) return;
    const panel = panelRef.current;
    panel?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && panel) trapTab(panel, e);
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target;
      if (!(target instanceof Node) || panel?.contains(target)) return;
      if (target instanceof Element && target.closest('[aria-controls="history-panel"]')) return;
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
    };
  }, [modal]);

  // どちらもカードにせず、左端に接した縦長のパネル（オーナーの確認 7）。広い画面では画面の上から下まで続く列
  // （オーナーの確認 8）、重ねて開くときはヘッダーの下から（位置は .jv-overlay-panel）
  const place = !overlay ? 'flex min-h-0' : open ? 'jv-overlay-panel flex' : 'hidden';

  return (
    <>
      {modal && (
        // 外側を少し暗くしてぼかす幕（どのモーダルも同じ .jv-scrim）（押すと閉じる処理は document の click で受ける）
        <div
          aria-hidden="true"
          data-testid="history-backdrop"
          className="jv-depth-sidebar jv-scrim fixed inset-0"
        />
      )}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: 重ねて開いている間だけ role="dialog" になり、aria-modal もそのときだけ付ける */}
      <aside
        ref={panelRef}
        id="history-panel"
        aria-label="会話の記録"
        role={modal ? 'dialog' : undefined}
        aria-modal={modal ? 'true' : undefined}
        data-column={overlay ? undefined : ''}
        // 本体との境目は右側の薄い線だけ（forced-colors でも線として残る）。中の余白は .jv-sidebar
        // 列のときは上に行くほど背景に溶ける面（jv-sidebar-column。オーナーの確認 10）
        className={`jv-depth-sidebar jv-sidebar flex-col gap-2 overflow-hidden ${
          overlay ? 'jv-glass border-r border-white/8' : 'jv-sidebar-column'
        } ${place}`}
      >
        {!overlay && brand && (
          // ロゴの行（本体側のヘッダーと同じ高さ 56px・記録の文字と同じ左端。オーナーの確認 8）
          <div className="flex h-14 shrink-0 items-center pl-4 md:pl-6">{brand}</div>
        )}
        <div className="flex items-center justify-between gap-2 pr-2 pl-4 md:pl-6">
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
                <span className="flex size-btn-md items-center justify-center rounded-full text-sky-300 transition-colors duration-(--motion-fast) ease-standard group-hover/new:bg-white/8 group-focus-visible/new:bg-white/8">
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
        <nav
          ref={navRef}
          aria-label="会話の一覧"
          className="flex grow flex-col gap-4 overflow-y-auto"
        >
          {groups.length === 0 && (
            <p className="px-4 text-meta text-slate-400 md:px-6">まだ会話はありません</p>
          )}
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label} className="flex flex-col">
              <h3 className="px-4 pb-1 text-caption text-slate-400 md:px-6">{g.label}</h3>
              <div className="flex flex-col divide-y divide-white/10 border-y border-white/10">
                {g.conversations.map((c) => {
                  const active = c.id === activeId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => onSelect(c.id)}
                      className={`flex min-h-11 flex-col border-l-2 py-2 pr-4 pl-4 text-left md:pl-6 transition-colors duration-(--motion-fast) ease-standard ${
                        active
                          ? 'border-l-sky-400 bg-sky-400/10 text-slate-100'
                          : 'border-l-transparent text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      <span className="truncate text-meta">{c.title}</span>
                      <span className="font-mono text-caption tracking-mono text-slate-400 tabular-nums">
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
