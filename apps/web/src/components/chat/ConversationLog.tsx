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
/** 一覧の上下の余白（pt-2・pb-2） */
const PAD_TOP = 8;
const PAD_BOTTOM = 8;
/** 上端に止まっている自分の発言の下の薄い影 */
const STUCK_SHADOW = 'shadow-[0_8px_16px_-8px_rgb(0_0_0/0.6)]';
/**
 * 上端に止まっている発言の下地。一覧の横幅いっぱい（左右の余白ぶん外へ）に背景の色から透明へのグラデーションを敷き、
 * 後ろを流れる返事が上端でぶつ切りに見えないようにする。下の 16px は重ねるだけで、下の発言を押し下げない
 */
const STUCK_BACKDROP = '-mx-4 px-4 pb-4 -mb-4 bg-linear-to-b from-ink via-ink/85 to-transparent';

type Props = {
  messages: Message[];
  /** 全文の形にする（「全文を見る」を開いたとき・広い画面） */
  full: boolean;
  /** 空の会話で、例の質問を押したとき（入力欄に入れる） */
  onPick: (text: string) => void;
  /** 最後の自分の発言の「編集」を押したとき（発言の ID を渡す。オーナーの確認 9）。渡さなければ出さない */
  onEdit?: (id: string) => void;
};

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
    text: `max-w-full text-slate-100 ${lead ? 'text-lead wide:text-body' : 'text-body'}`,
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
 * 発言は 1 つの一覧に並べて key を保ち、字幕の形かどうかは class だけで切り替える
 * （新しい発言が来ても、前の発言をスクリーンリーダーに読み直させない。R-E3）
 */
export function ConversationLog({ messages, full, onPick, onEdit }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  /** 一覧の最後の空き（最新の自分の発言を一番上まで動かせるように。返事が伸びると縮む。全文の形だけ） */
  const spacerRef = useRef<HTMLDivElement>(null);
  /**
   * 固定する発言のすぐ前の、高さ 0 の目印。sticky の要素の offsetTop は止まっている間ずれた値になる
   * （Chrome・Safari）ので、位置はいつも目印で測る（Web デザイナーのレビュー）
   */
  const anchorRef = useRef<HTMLLIElement | null>(null);
  /** 目印の要素（入れ替わったら IntersectionObserver を付け直す） */
  const [anchorEl, setAnchorEl] = useState<HTMLLIElement | null>(null);
  const setAnchor = useCallback((node: HTMLLIElement | null) => {
    anchorRef.current = node;
    setAnchorEl(node);
  }, []);
  /** 一番下を見ているか（見ていれば、新しい発言が来たら一番下へ動かす） */
  const stick = useRef(true);
  /** 最新の自分の発言を一番上に置いたままにするか（全文の形で新しく送ったとき。自分でスクロールしたら外す） */
  const hold = useRef(false);
  /** 固定の発言が上端に止まっているか（目印が上端を過ぎたか。IntersectionObserver が決める） */
  const stuckRef = useRef(false);
  /** 全文の形か（字幕の形では、一番下の空きも一番上への移動もしない） */
  const fullRef = useRef(full);
  fullRef.current = full;

  // 最新の自分の発言は、どれだけスクロールしても上端に固定する（オーナーの確認 8）
  const stickyIndex = messages.findLastIndex((m) => m.role === 'user');
  const lastUserId = messages[stickyIndex]?.id;
  /** 最後に一番上へ動かした自分の発言（開いたときの発言は動かさず、一番下を見せる） */
  const anchored = useRef(lastUserId);

  /** 上・下に続きがあるか（その側の端だけぼかす。確認 7）と、固定の発言が上端に止まっているか（確認 8） */
  const [view, setView] = useState({ top: false, bottom: false, stuck: false });
  const updateView = useCallback((el: HTMLElement) => {
    const stuck = stuckRef.current;
    // 固定の発言が上端にあるときは上下ともぼかさない。上端は固定の発言を消さないため。
    // 下端も: ぼかし（mask）の内側にあると、固定の発言のガラスのぼかしが何も透けない（オーナーの確認 9）
    const top = el.scrollTop > 1 && !stuck;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight > 1 && !stuck;
    setView((prev) =>
      prev.top === top && prev.bottom === bottom && prev.stuck === stuck
        ? prev
        : { top, bottom, stuck },
    );
  }, []);
  /** 固定の発言を一番上に置く位置（目印の位置から上の余白を残す） */
  const anchorTop = useCallback(() => {
    const anchor = anchorRef.current;
    return anchor ? Math.max(0, anchor.offsetTop - PAD_TOP) : null;
  }, []);
  /** 位置を合わせる: 一番上に置いたままにする発言があればそこへ、一番下を見ていたら一番下へ。最後にぼかしを決める */
  const settle = useCallback(
    (el: HTMLElement) => {
      // 最後の空きは「目印から下」が画面の高さに足りない分だけ（全文の形だけ）
      const anchor = anchorRef.current;
      const spacer = spacerRef.current;
      if (spacer) {
        const below = spacer.offsetTop - (anchor?.offsetTop ?? 0);
        const height =
          fullRef.current && anchor
            ? Math.max(0, el.clientHeight - PAD_TOP - PAD_BOTTOM - below)
            : 0;
        spacer.style.height = `${height}px`;
      }
      const top = hold.current ? anchorTop() : null;
      if (top !== null) el.scrollTop = top;
      else if (stick.current) el.scrollTop = el.scrollHeight;
      updateView(el);
    },
    [anchorTop, updateView],
  );
  // 描画のたびに位置を合わせる。全文の形で新しく送ったら、その発言が一番上に来る位置まで動かし、返事はその下に伸ばす。
  // 字幕の形では一番下を見せる
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (lastUserId !== anchored.current) {
      anchored.current = lastUserId;
      hold.current = lastUserId !== undefined && full;
      if (!full) stick.current = true;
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
    const list = hasList ? el.querySelector('ol') : null;
    if (list) observer.observe(list);
    return () => observer.disconnect();
  }, [hasList, settle]);
  // 上端に止まったかは、目印がスクロールの領域の上端（上の余白 8px の内側）を過ぎたかで決める。
  // スクロールのたびに位置を測らない
  useEffect(() => {
    const el = ref.current;
    stuckRef.current = false;
    if (el) updateView(el);
    if (!el || !anchorEl || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        const rootTop = entry.rootBounds?.top ?? el.getBoundingClientRect().top + PAD_TOP;
        stuckRef.current = !entry.isIntersecting && entry.boundingClientRect.top < rootTop;
        updateView(el);
      },
      { root: el, rootMargin: `-${PAD_TOP}px 0px 0px 0px` },
    );
    observer.observe(anchorEl);
    return () => observer.disconnect();
  }, [anchorEl, updateView]);
  /** 固定中の発言を押したら、その発言のもとの位置へ戻る */
  const backToSticky = () => {
    const el = ref.current;
    const top = anchorTop();
    if (!el || top === null) return;
    hold.current = true;
    el.scrollTop = top;
    // もとの位置に戻れば目印は上端の内側にある（IntersectionObserver の知らせを待たずに外す）
    stuckRef.current = false;
    updateView(el);
  };

  // 最新の 1 往復（最後の自分の発言から後ろ）は字幕の形、それより前は上に薄く並べる
  const latestFrom = Math.max(stickyIndex, 0);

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
        // 自分で動かしたら（位置合わせで動いたのでなければ）、一番上に置いたままにするのをやめる
        const top = anchorTop();
        if (!(hold.current && top !== null && Math.abs(el.scrollTop - top) <= 2)) {
          hold.current = false;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
        }
        updateView(el);
      }}
      // 上の余白は 8px（球体との間を詰める。上端のぼかしは続きがあるときだけ。オーナーの確認 7）。
      // relative: 固定の発言の位置（offsetTop）をこの領域の中で測る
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
        <>
          <ol className="mx-auto mt-auto flex w-full max-w-chat min-w-0 flex-col">
            {messages.flatMap((m, i) => {
              const caption = !full && i >= latestFrom;
              const c = itemClass(m, caption && m.role === 'assistant', !full && i < latestFrom);
              const sticky = i === stickyIndex;
              const stuck = sticky && view.stuck;
              const gap = gapBefore(messages[i - 1], m);
              const item = (
                // 届いたときに下から少し上がって出る（R-D7。動きを減らす設定では出さない）
                <li
                  key={m.id}
                  data-sticky={sticky ? '' : undefined}
                  data-stuck={stuck ? '' : undefined}
                  className={`${c.item} ${sticky ? '' : gap} motion-safe:animate-rise ${
                    sticky ? `group/msg sticky top-0 z-10 ${stuck ? STUCK_BACKDROP : ''}` : ''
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
                  {m.role === 'user' ? (
                    // 自分の発言は書いたままの文字で出す（Markdown にしない）。
                    // 上端に止まっている間は、下を流れる返事と重なっても読めるよう、ぼかしのあるガラスの面と影にし、2 行で省略
                    <p
                      className={
                        stuck
                          ? `${c.text.replace('jv-glass-flat', 'jv-glass')} ${STUCK_SHADOW} relative hover:border-sky-300/60`
                          : `${c.text} ${sticky ? 'relative' : ''}`
                      }
                    >
                      <span className="sr-only">あなた: </span>
                      <span
                        className={`jv-phrase whitespace-pre-wrap ${stuck ? 'line-clamp-2' : ''}`}
                      >
                        {m.content}
                      </span>
                      {stuck && (
                        <button
                          type="button"
                          aria-label="この発言の位置へ戻る"
                          // 2 行で省略していても、指を乗せれば全文が読める
                          title={m.content}
                          onClick={backToSticky}
                          className="absolute inset-0 cursor-pointer rounded-field"
                        />
                      )}
                      {sticky && onEdit && !stuck && (
                        // 最後の自分の発言の「編集」（オーナーの確認 9）。吹き出しの左に置き、並びの高さは変えない。
                        // マウスを乗せたとき・フォーカスしたときに出し、タッチの端末（hover できない）ではいつも出す
                        <button
                          type="button"
                          onClick={() => onEdit(m.id)}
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
                </li>
              );
              if (!sticky) return [item];
              // 固定する発言の前に高さ 0 の目印を置き、発言の間隔は目印が持つ（目印の位置 = 発言のもとの位置）。
              // 同じ階層に key 付きで並べ、固定が移っても発言の要素は作り直さない（R-E3）
              return [
                <li
                  key={`anchor-${m.id}`}
                  ref={setAnchor}
                  aria-hidden="true"
                  data-sticky-anchor=""
                  className={`h-0 ${gap}`}
                />,
                item,
              ];
            })}
          </ol>
          {/* 最新の自分の発言を一番上まで動かせるようにする空き（読み上げない） */}
          <div ref={spacerRef} aria-hidden="true" data-spacer="" className="shrink-0" />
        </>
      )}
    </div>
  );
}
