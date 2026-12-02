'use client';

import { useEffect, useRef } from 'react';
import { isLongText, type Message } from '@/lib/chat';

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
 * 発言 1 件の見た目。字幕の形（最新の 1 往復）と全文の形を class だけで切り替える。
 * 広い画面（wide:）ではいつも全文の形にする（開いた直後の 1 コマも CSS だけで正しく見えるように）
 */
function itemClass(message: Message, caption: boolean, dim: boolean) {
  const fade = dim ? 'opacity-60 wide:opacity-100' : '';
  if (message.role === 'user') {
    const bubble = caption
      ? 'self-center max-w-measure text-center text-meta text-slate-400 wide:self-end wide:max-w-4/5 wide:rounded-2xl wide:bg-slate-800 wide:px-4 wide:py-2 wide:text-left wide:text-body wide:text-slate-100'
      : 'self-end max-w-4/5 rounded-2xl bg-slate-800 px-4 py-2 text-body text-slate-100';
    return { item: `flex flex-col ${fade}`, label: 'hidden', text: bubble };
  }
  const align = isLongText(message.content) ? 'text-left' : 'text-center';
  return {
    item: `flex flex-col gap-1 ${fade}`,
    label: caption ? 'hidden wide:block' : 'block',
    text: caption
      ? `w-full max-w-measure self-center text-lead text-slate-100 ${align} wide:self-start wide:text-left wide:text-body`
      : 'max-w-measure text-body text-slate-100',
  };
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

  // 描画のたびに、一番下を見ていたら一番下へ（上を読んでいるときは動かさない）
  useEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  });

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
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
      }}
      className="jv-fade-top flex min-h-0 grow flex-col overflow-y-auto px-4 pt-12 pb-4"
    >
      {messages.length === 0 ? (
        <div className="my-auto flex flex-col items-center gap-4 text-center">
          <p className="text-display font-light text-slate-100">何をしましょうか？</p>
          <p className="text-meta text-slate-400">押すと入力欄に入ります</p>
          <div className="flex flex-wrap justify-center gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onPick(s)}
                className="min-h-11 rounded-full border border-sky-300/30 bg-sky-300/5 px-4 text-body text-slate-200 transition-colors duration-(--motion-fast) ease-standard hover:border-sky-300/60 hover:text-slate-100"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <ol className="mx-auto mt-auto flex w-full max-w-3xl flex-col gap-6">
          {messages.map((m, i) => {
            const c = itemClass(m, !full && i >= latestFrom, !full && i < latestFrom);
            return (
              // 届いたときに下から少し上がって出る（R-D7。動きを減らす設定では出さない）
              <li key={m.id} className={`${c.item} motion-safe:animate-rise`}>
                {m.role === 'assistant' && (
                  <span
                    aria-hidden="true"
                    className={`font-mono text-caption tracking-caps text-sky-300 ${c.label}`}
                  >
                    JARVIS
                  </span>
                )}
                <p className={c.text}>
                  <span className="sr-only">{m.role === 'user' ? 'あなた: ' : 'JARVIS: '}</span>
                  <span className="jv-phrase whitespace-pre-wrap">{m.content}</span>
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
