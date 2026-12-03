'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Message } from '@/lib/chat';
import { MessageMarkdown } from './MessageMarkdown';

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

type Props = {
  messages: Message[];
  /** 全文の形にする（「全文を見る」を開いたとき・広い画面） */
  full: boolean;
  /** 空の会話で、例の質問を押したとき（入力欄に入れる） */
  onPick: (text: string) => void;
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
      item: `flex flex-col items-end ${fade}`,
      // 平らなガラスの面（ぼかしなし。発言が多くても重くならない）に水色を薄く重ねる（オーナーの確認 3）
      text: 'jv-glass-flat max-w-4/5 rounded-field border border-sky-400/30 bg-sky-500/15 px-4 py-2 text-body text-slate-100',
    };
  }
  return {
    item: `flex flex-col items-start gap-1 ${fade}`,
    text: `max-w-measure text-slate-100 ${lead ? 'text-lead wide:text-body' : 'text-body'}`,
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
export function ConversationLog({ messages, full, onPick }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  /** 一番下を見ているか（見ていれば、新しい発言が来たら一番下へ動かす） */
  const stick = useRef(true);

  /** 上・下に続きがあるか（その側の端だけぼかす。オーナーの確認 7） */
  const [fade, setFade] = useState({ top: false, bottom: false });
  const updateFade = useCallback((el: HTMLElement) => {
    const top = el.scrollTop > 1;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight > 1;
    setFade((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
  }, []);
  // 描画のたびに、一番下を見ていたら一番下へ（上を読んでいるときは動かさない）。そのあとの位置でぼかしを決める
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (stick.current) el.scrollTop = el.scrollHeight;
    updateFade(el);
  });
  // 描画しなくても高さは変わる（図が描けた・画面の大きさが変わった）。スクロールの領域と中の一覧を見て、
  // 一番下を見ていたら一番下へ動かし、ぼかしを決め直す（Web デザイナーのレビュー）
  const hasList = messages.length > 0;
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
      updateFade(el);
    });
    observer.observe(el);
    const list = hasList ? el.querySelector('ol') : null;
    if (list) observer.observe(list);
    return () => observer.disconnect();
  }, [hasList, updateFade]);

  // 最新の 1 往復（最後の自分の発言から後ろ）は字幕の形、それより前は上に薄く並べる
  const latestFrom = Math.max(
    messages.findLastIndex((m) => m.role === 'user'),
    0,
  );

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
      data-fade-top={fade.top ? '' : undefined}
      data-fade-bottom={fade.bottom ? '' : undefined}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
        updateFade(el);
      }}
      // 上の余白は 8px（球体との間を詰める。上端のぼかしは続きがあるときだけ。オーナーの確認 7）
      className="jv-fade flex min-h-0 grow flex-col overflow-y-auto px-4 pt-2 pb-2"
    >
      {messages.length === 0 ? (
        <div className="my-auto flex flex-col items-center gap-4 text-center">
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
        <ol className="mx-auto mt-auto flex w-full max-w-160 flex-col">
          {messages.map((m, i) => {
            const caption = !full && i >= latestFrom;
            const c = itemClass(m, caption && m.role === 'assistant', !full && i < latestFrom);
            return (
              // 届いたときに下から少し上がって出る（R-D7。動きを減らす設定では出さない）
              <li
                key={m.id}
                className={`${c.item} ${gapBefore(messages[i - 1], m)} motion-safe:animate-rise`}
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
                  // 自分の発言は書いたままの文字で出す（Markdown にしない）
                  <p className={c.text}>
                    <span className="sr-only">あなた: </span>
                    <span className="jv-phrase whitespace-pre-wrap">{m.content}</span>
                  </p>
                ) : (
                  // JARVIS の返事は Markdown として整えて出す（オーナーの確認 5）
                  <MessageMarkdown content={m.content} className={c.text} label="JARVIS: " />
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
