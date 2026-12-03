'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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

/**
 * 一番下に付いていくのを再開する距離（px）。自分で一番下から 4px 以内に戻ったときだけ再開する（オーナーの確認 13）。
 * 前は 48px で「一番下にいる」と見なしていたため、上への小さなスクロールが一番下へ戻されていた
 */
export const BOTTOM_PX = 4;
/** 一覧の上の余白（pt-2） */
const PAD_TOP = 8;
/** 上へのスクロールに当たるキー */
const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home']);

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

/** turn の位置（スクロールの領域の上端からの px。上が負） */
export type TurnBox = { key: string; userBottom: number; turnBottom: number };

/**
 * 上に出す発言の turn を決める（オーナーの確認 13）。自分の発言が上端より上へ消え、その turn の返事はまだ見えている
 * turn のうち、いちばん下のもの。なければ null
 */
export function headTurn(boxes: TurnBox[], viewTop = 0): string | null {
  return boxes.findLast((b) => b.userBottom <= viewTop && b.turnBottom > viewTop)?.key ?? null;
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
      text: USER_BUBBLE,
    };
  }
  return {
    item: `flex min-w-0 flex-col items-start gap-1 ${fade}`,
    // w-full: 図・表・コードの箱をいつも会話の列の幅いっぱいにする（小さい図が左に寄らない。オーナーの確認 12）
    text: `w-full max-w-full text-slate-100 ${lead ? 'text-lead wide:text-body' : 'text-body'}`,
  };
}
const USER_BUBBLE =
  'jv-glass-flat max-w-4/5 rounded-field border border-sky-400/30 bg-sky-500/15 px-4 py-2 text-body text-slate-100';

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
 * 発言は「自分の発言＋返事」の turn ごとにまとめる。返事を読んでいる間に自分の発言が上へ消えたら、
 * スクロールの領域の上に重ねた帯（ヘッダー）にその発言を出す（オーナーの確認 12・13）。
 * 流れの中の発言の見た目・高さは一切変えない（変えると配置がずれ、スクロールがつっかえる。確認 13）。
 * 発言の要素は key を保ち、字幕の形かどうかは class だけで切り替える（前の発言を読み直させない。R-E3）
 */
export function ConversationLog({ messages, full, onPick, onEdit }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  /** 一番下に付いていくか（上へ動かしたらすぐ外し、一番下から 4px 以内に戻ったら再開。確認 13） */
  const stick = useRef(true);
  /** 位置の計算を 1 フレームに 1 回に間引く（次のフレームを待っているか） */
  const pending = useRef(false);

  const lastUserIndex = messages.findLastIndex((m) => m.role === 'user');
  const lastUserId = messages[lastUserIndex]?.id;
  /** 最後に見た自分の発言（新しく送ったら一番下を見せる） */
  const seenUser = useRef(lastUserId);

  /** 上・下に続きがあるか（その側の端だけぼかす。確認 7）と、上の帯に出している turn（確認 13） */
  const [view, setView] = useState<{ top: boolean; bottom: boolean; head: string | null }>({
    top: false,
    bottom: false,
    head: null,
  });
  /** スクロールの位置から、上下のぼかしと上の帯に出す turn を決める（読むだけ。レイアウトは変えない） */
  const measure = useCallback((el: HTMLElement) => {
    const viewTop = el.getBoundingClientRect().top;
    const boxes: TurnBox[] = [];
    for (const turn of el.querySelectorAll<HTMLElement>('[data-turn]')) {
      const key = turn.dataset.turn ?? '';
      const user = turn.querySelector<HTMLElement>('[data-turn-user]');
      if (!user) continue;
      boxes.push({
        key,
        userBottom: user.getBoundingClientRect().bottom - viewTop,
        turnBottom: turn.getBoundingClientRect().bottom - viewTop,
      });
    }
    const head = headTurn(boxes);
    // 上の帯を出している間は、一覧の上端のぼかしの代わりに帯の下を溶かす（CSS の data-head）
    const top = el.scrollTop > 1 && head === null;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight > 1;
    setView((prev) =>
      prev.top === top && prev.bottom === bottom && prev.head === head
        ? prev
        : { top, bottom, head },
    );
  }, []);
  /** 次のフレームで測る（スクロールのたびに測らない） */
  const schedule = useCallback(
    (el: HTMLElement) => {
      if (pending.current) return;
      pending.current = true;
      requestAnimationFrame(() => {
        pending.current = false;
        // 消えたあとは測らない
        if (el.isConnected) measure(el);
      });
    },
    [measure],
  );
  /** 位置を合わせる: 一番下に付いていくなら一番下へ。最後に測る */
  const settle = useCallback(
    (el: HTMLElement) => {
      if (stick.current) el.scrollTop = el.scrollHeight;
      measure(el);
    },
    [measure],
  );
  // 発言が増えた・変わったときだけ位置を合わせる。自分の発言を新しく送ったら、一番下（新しい返事）を見せる
  // biome-ignore lint/correctness/useExhaustiveDependencies: messages・full は描画後の高さが変わる合図として使う
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (lastUserId !== seenUser.current) {
      seenUser.current = lastUserId;
      if (lastUserId !== undefined) stick.current = true;
    }
    settle(el);
  }, [messages, full, lastUserId, settle]);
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
  // 上の帯の高さを、一覧の上端を溶かす位置（--jv-head）にする。帯は流れの外なので、一覧の配置は変わらない
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const height = view.head ? (headRef.current?.offsetHeight ?? 0) : 0;
    el.style.setProperty('--jv-head', `${height}px`);
  }, [view.head]);

  /** 上へ動かす操作（ホイール・タッチ・キー）があったら、一番下に付いていくのをすぐやめる */
  const release = () => {
    stick.current = false;
  };
  /** 上の帯の発言を押したら、その発言のもとの位置へ戻る */
  const backTo = (key: string) => {
    const el = ref.current;
    const user = el?.querySelector<HTMLElement>(`[data-turn-user="${key}"]`);
    const turn = user?.closest<HTMLElement>('[data-turn]');
    if (!el || !user || !turn) return;
    release();
    el.scrollTop = Math.max(0, turn.offsetTop + user.offsetTop - PAD_TOP);
    measure(el);
  };

  // 最新の 1 往復（最後の自分の発言から後ろ）は字幕の形、それより前は上に薄く並べる
  const latestFrom = Math.max(lastUserIndex, 0);
  const indexOf = new Map(messages.map((m, i) => [m.id, i]));
  const headMessage = view.head ? messages.find((m) => m.id === view.head) : undefined;

  /** 発言 1 件（見た目は貼り付きに関係なくいつも同じ） */
  const renderItem = (m: Message, gap: string, turnKey: string) => {
    const i = indexOf.get(m.id) ?? 0;
    const caption = !full && i >= latestFrom;
    const c = itemClass(m, caption && m.role === 'assistant', !full && i < latestFrom);
    const isUser = m.role === 'user';
    const editable = isUser && i === lastUserIndex && onEdit !== undefined;
    return (
      // 届いたときに下から少し上がって出る（R-D7。動きを減らす設定では出さない）
      // biome-ignore lint/a11y/useSemanticElements: turn のまとまり（role="none"）を挟むため、ol・li ではなく role で一覧にする
      <div
        key={m.id}
        role="listitem"
        data-turn-user={isUser ? turnKey : undefined}
        className={`${c.item} ${gap} motion-safe:animate-rise ${isUser ? 'group/msg' : ''}`}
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
          // 自分の発言は書いたままの文字で出す（Markdown にしない）
          <p className={`${c.text} relative`}>
            <span className="sr-only">あなた: </span>
            <span className="jv-phrase whitespace-pre-wrap">{m.content}</span>
            {editable && (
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
    <div className="relative flex min-h-0 min-w-0 grow flex-col">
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
        data-head={view.head ? '' : undefined}
        onWheel={(e) => {
          if (e.deltaY < 0) release();
        }}
        onTouchMove={release}
        onKeyDown={(e) => {
          if (UP_KEYS.has(e.key) || (e.key === ' ' && e.shiftKey)) release();
        }}
        onScroll={(e) => {
          const el = e.currentTarget;
          const fromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          // 一番下から 4px 以内のときだけ付いていく（スクロールバーを引いて上へ動かしたときも外れる）。
          // 中身が伸びてもスクロールは起きないので、付いていく間は ResizeObserver が一番下へ動かす
          stick.current = fromBottom <= BOTTOM_PX;
          schedule(el);
        }}
        // 上の余白は 8px（球体との間を詰める。上端のぼかしは続きがあるときだけ。オーナーの確認 7）。
        // relative: 発言の位置（offsetTop）をこの領域の中で測る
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
                // turn のまとまり（読み上げでは一覧の中の区切りにしない）。間隔は turn が持つ
                <div
                  key={t.key}
                  role="none"
                  data-turn={t.user ? t.key : undefined}
                  className={`relative flex min-w-0 flex-col ${first ? gapBefore(prev, first) : ''}`}
                >
                  {t.user && renderItem(t.user, '', t.key)}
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
              );
            })}
          </div>
        )}
      </div>
      {headMessage && view.head && (
        // 上に消えた自分の発言を出す帯（オーナーの確認 12・13）。スクロールの領域の外に重ねるので、流れの配置は変わらない。
        // 帯は会話の列の幅いっぱいのガラスの面で、下端に左右が溶ける 1px の線。押せるのは発言の部分だけ
        <div
          ref={headRef}
          data-testid="log-head"
          className="pointer-events-none absolute inset-x-0 top-0 z-10 px-4"
        >
          <div className="jv-glass relative mx-auto flex w-full max-w-chat justify-end px-2 py-2 shadow-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-linear-to-r after:from-transparent after:via-sky-400/20 after:to-transparent after:content-['']">
            <button
              type="button"
              aria-label="この発言の位置へ戻る"
              // 2 行で省略していても、指を乗せれば全文が読める
              title={headMessage.content}
              onClick={() => backTo(view.head ?? '')}
              className={`${USER_BUBBLE} pointer-events-auto cursor-pointer text-left hover:border-sky-300/60`}
            >
              <span className="jv-phrase line-clamp-2 whitespace-pre-wrap">
                {headMessage.content}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
