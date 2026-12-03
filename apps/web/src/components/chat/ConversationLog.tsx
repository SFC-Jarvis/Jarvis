'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Message } from '@/lib/chat';
import { AssistantReply } from './AssistantReply';

/**
 * 空の会話で押すと入力欄に入る例（R-S3）。今ちゃんと答えられるものだけにする。
 * 予定・タスクの例は、タスクと予定の画面（WEB-5-1）とツールの登録（INT-5-1）ができたら戻す
 */
export const SUGGESTIONS = [
  'JARVIS は何ができるの？',
  'レポートの進め方を相談したい',
  '忙しい週の乗り切り方は？',
];

/** 一番下からこの距離（px）より上を読んでいるときは、新しい発言が来ても動かさない */
const STICK_PX = 48;
/** 一覧の上の余白（pt-2） */
const PAD_TOP = 8;
/** 上端に貼り付いている自分の発言の下の薄い影 */
const STUCK_SHADOW = 'shadow-[0_8px_16px_-8px_rgb(0_0_0/0.6)]';

type Props = {
  messages: Message[];
  /** 全文の形にする（「全文を見る」を開いたとき・広い画面） */
  full: boolean;
  /** 空の会話で、例の質問を押したとき（入力欄に入れる） */
  onPick: (text: string) => void;
  /** 最後の自分の発言の「編集」を押したとき（発言の ID を渡す。オーナーの確認 9）。渡さなければ出さない */
  onEdit?: (id: string) => void;
};

/** 「自分の発言＋それへの返事」のまとまり（オーナーの確認 12）。最初の返事が自分の発言より前なら user はない */
type Turn = { key: string; user?: Message; replies: Message[] };

/** 発言を turn に分ける。自分の発言が来るたびに新しい turn を始める */
export function toTurns(messages: Message[]): Turn[] {
  const turns: Turn[] = [];
  for (const m of messages) {
    const last = turns.at(-1);
    if (m.role === 'user' || !last) {
      turns.push(
        m.role === 'user' ? { key: m.id, user: m, replies: [] } : { key: m.id, replies: [m] },
      );
    } else {
      last.replies.push(m);
    }
  }
  return turns;
}

/**
 * 発言 1 件の見た目（普通のチャットに近い形。オーナーの確認 2）。
 * 自分の発言はいつも右寄せの色付きの面、JARVIS の返答はいつも左寄せ。字幕の形では、最新の返答だけ少し大きく
 * （広い画面 wide: ではいつも全文の形）。前の発言は上に薄く並べる。形は class だけで切り替える
 */
function itemClass(message: Message, lead: boolean, dim: boolean) {
  const fade = dim ? 'opacity-60 wide:opacity-100' : '';
  if (message.role === 'user') {
    return {
      item: `flex min-w-0 flex-col items-end ${fade}`,
      // 平らなガラスの面（ぼかしなし。発言が多くても重くならない）に水色を薄く重ねる（オーナーの確認 3）
      text: 'jv-glass-flat max-w-4/5 rounded-field border border-sky-400/30 bg-sky-500/15 px-4 py-2 text-body text-slate-100',
    };
  }
  return {
    item: `flex min-w-0 flex-col items-start gap-1 ${fade}`,
    // w-full: 図・表・コードの箱をいつも会話の列の幅いっぱいにする（小さい図が左に寄らない。オーナーの確認 12）
    text: `w-full max-w-full text-slate-100 ${lead ? 'text-lead wide:text-body' : 'text-body'}`,
  };
}

/**
 * 発言の上の間隔（オーナーの確認 3）。同じ話し手が続くときは 20px、話し手が替わるときは 28px。
 * 最初の発言には付けない
 */
function gapBefore(prev: Message | undefined, message: Message): string {
  if (!prev) return '';
  return prev.role === message.role ? 'mt-5' : 'mt-7';
}

/**
 * 会話の一覧（U-5）。字幕と全文を 1 つにまとめ、スクロールする場所はここだけ。
 * 発言は「自分の発言＋返事」の turn ごとにまとめ、各 turn の自分の発言を sticky（上端 0）にする（オーナーの確認 12）。
 * sticky は自分の turn の中でだけ効くので、返事が見えている間だけ上に残り、次の turn が来たら押し出される。
 * 発言の要素は key を保ち、字幕の形かどうかは class だけで切り替える（前の発言を読み直させない。R-E3）
 */
export function ConversationLog({ messages, full, onPick, onEdit }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  /** 一番下を見ているか（見ていれば、新しい発言が来たら一番下へ動かす） */
  const stick = useRef(true);
  /** 上端に貼り付いている自分の発言の turn（IntersectionObserver が決める） */
  const stuckRef = useRef<string | null>(null);

  const lastUserIndex = messages.findLastIndex((m) => m.role === 'user');
  const lastUserId = messages[lastUserIndex]?.id;
  /** 最後に見た自分の発言（新しく送ったら一番下を見せる） */
  const seenUser = useRef(lastUserId);

  /** 上・下に続きがあるか（その側の端だけぼかす。確認 7）と、貼り付いている turn（確認 12） */
  const [view, setView] = useState<{ top: boolean; bottom: boolean; stuck: string | null }>({
    top: false,
    bottom: false,
    stuck: null,
  });
  /**
   * 貼り付いた発言の下に見えている返事の上端をぼかす（オーナーの確認 12）。返事のまとまりに mask を付け、
   * 発言の下端から 28px で背景へ溶かす。発言そのもの（mask の外の兄弟）はぼかさず、ガラスのぼかしも効く
   */
  const placeCut = useCallback((el: HTMLElement) => {
    for (const rest of el.querySelectorAll<HTMLElement>('[data-turn-rest][data-cut]')) {
      if (rest.dataset.turnRest !== stuckRef.current) {
        rest.removeAttribute('data-cut');
        rest.style.removeProperty('--jv-cut');
      }
    }
    const id = stuckRef.current;
    if (!id) return;
    const rest = el.querySelector<HTMLElement>(`[data-turn-rest="${id}"]`);
    const msg = el.querySelector<HTMLElement>(`[data-turn-user="${id}"]`);
    if (!rest || !msg) return;
    const cut = Math.max(0, msg.getBoundingClientRect().bottom - rest.getBoundingClientRect().top);
    rest.dataset.cut = '';
    rest.style.setProperty('--jv-cut', `${Math.round(cut)}px`);
  }, []);
  const updateView = useCallback(
    (el: HTMLElement) => {
      const stuck = stuckRef.current;
      // 発言が貼り付いている間は、一覧の上端のぼかし（mask）を付けない（貼り付いた発言を消さないため）。
      // 下端のぼかしは残す: 発言の後ろの返事は返事のまとまりの mask で消えているので、ガラスのぼかしが
      // 透けなくても読みにくくならない（オーナーの確認 12。確認 9 では下端も外していた）
      const top = el.scrollTop > 1 && !stuck;
      const bottom = el.scrollHeight - el.scrollTop - el.clientHeight > 1;
      setView((prev) =>
        prev.top === top && prev.bottom === bottom && prev.stuck === stuck
          ? prev
          : { top, bottom, stuck },
      );
      placeCut(el);
    },
    [placeCut],
  );
  /** 位置を合わせる: 一番下を見ていたら一番下へ。最後にぼかしを決める */
  const settle = useCallback(
    (el: HTMLElement) => {
      if (stick.current) el.scrollTop = el.scrollHeight;
      updateView(el);
    },
    [updateView],
  );
  // 描画のたびに位置を合わせる。自分の発言を新しく送ったら、一番下（新しい返事）を見せる
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (lastUserId !== seenUser.current) {
      seenUser.current = lastUserId;
      if (lastUserId !== undefined) stick.current = true;
    }
    settle(el);
  });
  // 描画しなくても高さは変わる（図が描けた・画面の大きさが変わった）。スクロールの領域と中の一覧を見て、
  // 位置とぼかしを合わせ直す（Web デザイナーのレビュー）
  const hasList = messages.length > 0;
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => settle(el));
    observer.observe(el);
    const list = hasList ? el.querySelector('[role="list"]') : null;
    if (list) observer.observe(list);
    return () => observer.disconnect();
  }, [hasList, settle]);
  // 貼り付いているかは turn ごとに決める: turn の先頭の目印（高さ 0 = 発言のもとの位置）が上端（上の余白 8px の内側）を
  // 過ぎ、turn そのものはまだ見えているとき。スクロールのたびに位置を測らない
  const turnKeys = toTurns(messages)
    .filter((t) => t.user)
    .map((t) => t.key)
    .join(' ');
  useEffect(() => {
    const el = ref.current;
    stuckRef.current = null;
    if (el) updateView(el);
    if (!el || turnKeys === '' || typeof IntersectionObserver === 'undefined') return;
    const above = new Map<string, boolean>();
    const visible = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const target = entry.target as HTMLElement;
          const anchor = target.dataset.turnAnchor;
          const turn = target.dataset.turn;
          if (anchor !== undefined) {
            const rootTop = entry.rootBounds?.top ?? el.getBoundingClientRect().top + PAD_TOP;
            above.set(anchor, !entry.isIntersecting && entry.boundingClientRect.top < rootTop);
          } else if (turn !== undefined) {
            visible.set(turn, entry.isIntersecting);
          }
        }
        // 下にある turn ほど後ろに並ぶので、条件に合う最後の turn
        const keys = turnKeys.split(' ');
        stuckRef.current = keys.findLast((k) => above.get(k) && visible.get(k)) ?? null;
        updateView(el);
      },
      { root: el, rootMargin: `-${PAD_TOP}px 0px 0px 0px` },
    );
    for (const node of el.querySelectorAll('[data-turn-anchor], [data-turn]')) {
      const key = (node as HTMLElement).dataset.turnAnchor ?? (node as HTMLElement).dataset.turn;
      if (key && turnKeys.split(' ').includes(key)) observer.observe(node);
    }
    return () => observer.disconnect();
  }, [turnKeys, updateView]);
  /** 貼り付いた発言を押したら、その発言のもとの位置（目印）へ戻る */
  const backTo = (key: string) => {
    const el = ref.current;
    const anchor = el?.querySelector<HTMLElement>(`[data-turn-anchor="${key}"]`);
    if (!el || !anchor) return;
    el.scrollTop = Math.max(0, anchor.offsetTop - PAD_TOP);
    stick.current = false;
    // もとの位置に戻れば目印は上端の内側にある（IntersectionObserver の知らせを待たずに外す）
    stuckRef.current = null;
    updateView(el);
  };

  // 最新の 1 往復（最後の自分の発言から後ろ）は字幕の形、それより前は上に薄く並べる
  const latestFrom = Math.max(lastUserIndex, 0);
  const indexOf = new Map(messages.map((m, i) => [m.id, i]));

  /** 発言 1 件 */
  const renderItem = (m: Message, gap: string, turnKey: string) => {
    const i = indexOf.get(m.id) ?? 0;
    const caption = !full && i >= latestFrom;
    const c = itemClass(m, caption && m.role === 'assistant', !full && i < latestFrom);
    const isUser = m.role === 'user';
    const stuck = isUser && view.stuck === turnKey;
    const editable = isUser && i === lastUserIndex && onEdit !== undefined;
    return (
      // 届いたときに下から少し上がって出る（R-D7。動きを減らす設定では出さない）。
      // 自分の発言は turn の中で上端に貼り付く（sticky。オーナーの確認 12）
      // biome-ignore lint/a11y/useSemanticElements: turn のまとまり（role="none"）を挟むため、ol・li ではなく role で一覧にする
      <div
        key={m.id}
        role="listitem"
        data-turn-user={isUser ? turnKey : undefined}
        data-stuck={stuck ? '' : undefined}
        className={`${c.item} ${gap} motion-safe:animate-rise ${
          isUser ? 'group/msg sticky top-0 z-10' : ''
        }`}
      >
        {m.role === 'assistant' && (
          <span
            aria-hidden="true"
            className="font-mono text-caption tracking-caps text-sky-300 uppercase"
          >
            JARVIS
          </span>
        )}
        {isUser ? (
          // 自分の発言は書いたままの文字で出す（Markdown にしない）。
          // 貼り付いている間だけ、ぼかしのあるガラスの面と影にし、2 行で省略。元の位置に見えている間はふつうの見た目
          <p
            className={
              stuck
                ? `${c.text.replace('jv-glass-flat', 'jv-glass')} ${STUCK_SHADOW} relative hover:border-sky-300/60`
                : `${c.text} relative`
            }
          >
            <span className="sr-only">あなた: </span>
            <span className={`jv-phrase whitespace-pre-wrap ${stuck ? 'line-clamp-2' : ''}`}>
              {m.content}
            </span>
            {stuck && (
              <button
                type="button"
                aria-label="この発言の位置へ戻る"
                // 2 行で省略していても、指を乗せれば全文が読める
                title={m.content}
                onClick={() => backTo(turnKey)}
                className="absolute inset-0 cursor-pointer rounded-field"
              />
            )}
            {editable && !stuck && (
              // 最後の自分の発言の「編集」（オーナーの確認 9）。吹き出しの左に置き、並びの高さは変えない。
              // マウスを乗せたとき・フォーカスしたときに出し、タッチの端末（hover できない）ではいつも出す
              <button
                type="button"
                onClick={() => onEdit?.(m.id)}
                className="absolute top-1/2 right-full mr-2 flex h-8 -translate-y-1/2 items-center rounded-chip px-2 text-caption whitespace-nowrap text-slate-400 opacity-0 transition-opacity duration-(--motion-fast) ease-standard hover:text-slate-200 group-hover/msg:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
              >
                編集
              </button>
            )}
          </p>
        ) : (
          // JARVIS の返事は表示前に整え、Markdown として出す（オーナーの確認 5・8）
          <AssistantReply content={m.content} className={c.text} />
        )}
      </div>
    );
  };

  return (
    <div
      ref={ref}
      role="log"
      aria-live="polite"
      aria-label="会話"
      // キーボードでもスクロールできるように、一覧にフォーカスを置けるようにする（R-E10）
      // biome-ignore lint/a11y/noNoninteractiveTabindex: スクロールする領域はキーボードで動かせる必要がある
      tabIndex={0}
      data-full={full ? '' : undefined}
      data-fade-top={view.top ? '' : undefined}
      data-fade-bottom={view.bottom ? '' : undefined}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
        updateView(el);
      }}
      // 上の余白は 8px（球体との間を詰める。上端のぼかしは続きがあるときだけ。オーナーの確認 7）。
      // relative: 目印の位置（offsetTop）をこの領域の中で測る
      className="jv-fade relative flex min-h-0 min-w-0 grow flex-col overflow-y-auto px-4 pt-2 pb-2"
    >
      {messages.length === 0 ? (
        // 挨拶と例は、空いた場所の下（入力欄のすぐ上）にまとめる（オーナーの確認 9）。
        // 2 列では一覧の上下中央（入力欄の分だけ上にずれた中心が、球体の中心とそろう。オーナーの確認 10）
        <div className="mt-auto flex flex-col items-center gap-4 pb-4 text-center wide:my-auto wide:pb-0">
          <p className="text-display font-light text-slate-100">何をしましょうか？</p>
          <div className="flex flex-wrap justify-center gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onPick(s)}
                className="min-h-11 rounded-field border border-sky-400/30 bg-surface/80 px-4 text-meta text-slate-200 transition-colors duration-(--motion-fast) ease-standard hover:border-sky-300/60 hover:text-slate-100"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        // biome-ignore lint/a11y/useSemanticElements: turn のまとまり（role="none"）を挟むため、ol ではなく role で一覧にする
        <div role="list" className="mx-auto mt-auto flex w-full max-w-chat min-w-0 flex-col">
          {toTurns(messages).map((t) => {
            const first = t.user ?? t.replies[0];
            const prev = first ? messages[(indexOf.get(first.id) ?? 0) - 1] : undefined;
            return (
              // turn のまとまり（読み上げでは一覧の中の区切りにしない）。間隔は turn が持つ（目印の位置 = 発言のもとの位置）
              <div
                key={t.key}
                role="none"
                data-turn={t.user ? t.key : undefined}
                className={`flex min-w-0 flex-col ${first ? gapBefore(prev, first) : ''}`}
              >
                {t.user && <div aria-hidden="true" data-turn-anchor={t.key} className="h-0" />}
                {t.user && renderItem(t.user, '', t.key)}
                {t.replies.length > 0 && (
                  // 返事のまとまり。自分の発言が貼り付いている間は、上端（発言の下）を mask で背景へ溶かす
                  <div
                    role="none"
                    data-turn-rest={t.key}
                    className="jv-turn-rest flex min-w-0 flex-col"
                  >
                    {t.replies.map((m, j) =>
                      renderItem(
                        m,
                        j === 0
                          ? t.user
                            ? gapBefore(t.user, m)
                            : ''
                          : gapBefore(t.replies[j - 1], m),
                        t.key,
                      ),
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
