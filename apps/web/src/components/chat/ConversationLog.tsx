'use client';

import { useEffect, useRef } from 'react';
import { isLongText, type Message } from '@/lib/chat';

export const SUGGESTIONS = ['今日の予定は？', 'タスクを追加して', '今週の締め切りは？'];

/** 一番下からこの距離（px）より上を読んでいるときは、新しい発言が来ても動かさない */
const STICK_PX = 48;

type Props = {
  messages: Message[];
  /** 全文の形にする（「全文を見る」を開いたとき・幅 1280px 以上） */
  full: boolean;
  /** 空の会話で、例の質問を押したとき（入力欄に入れる） */
  onPick: (text: string) => void;
};

/** 全文の形の 1 件（自分は右寄せの吹き出し、JARVIS は名前つきで左寄せ） */
function FullItem({ message }: { message: Message }) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <p className="max-w-4/5 rounded-2xl bg-slate-800 px-4 py-2 text-body text-slate-100">
          <span className="sr-only">あなた: </span>
          <span className="jv-phrase whitespace-pre-wrap">{message.content}</span>
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <span className="font-mono text-caption tracking-caps text-sky-300">JARVIS</span>
      <p className="max-w-measure text-body text-slate-100">
        <span className="sr-only">JARVIS: </span>
        <span className="jv-phrase whitespace-pre-wrap">{message.content}</span>
      </p>
    </div>
  );
}

/** 字幕の形の最新の 1 往復（自分は小さく灰色、返答は大きく。長い返答は左寄せ） */
function CaptionExchange({ messages }: { messages: Message[] }) {
  return (
    <div className="flex flex-col items-center gap-2 motion-safe:animate-rise">
      {messages.map((m) =>
        m.role === 'user' ? (
          <p key={m.id} className="max-w-measure text-center text-meta text-slate-400">
            <span className="sr-only">あなた: </span>
            <span className="jv-phrase whitespace-pre-wrap">{m.content}</span>
          </p>
        ) : (
          <p
            key={m.id}
            className={`w-full max-w-measure text-lead text-slate-100 ${
              isLongText(m.content) ? 'text-left' : 'text-center'
            }`}
          >
            <span className="sr-only">JARVIS: </span>
            <span className="jv-phrase whitespace-pre-wrap">{m.content}</span>
          </p>
        ),
      )}
    </div>
  );
}

/**
 * 会話の一覧（U-5）。字幕と全文を 1 つにまとめ、スクロールする場所はここだけ。
 * 字幕の形では、最新の 1 往復を字幕にし、それより前は上に薄く並べる（上へスクロールすると読める）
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

  const lastUserIndex = messages.findLastIndex((m) => m.role === 'user');
  const split = full ? messages.length : Math.max(lastUserIndex, 0);
  const earlier = messages.slice(0, split);
  const latest = messages.slice(split);

  return (
    <div
      ref={ref}
      role="log"
      aria-live="polite"
      aria-label="会話"
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
      }}
      className="jv-fade-top flex min-h-0 grow flex-col overflow-y-auto px-4 pt-8 pb-4"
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
                className="min-h-11 rounded-full border border-sky-300/30 bg-sky-300/5 px-4 text-meta text-slate-300 transition-colors duration-(--motion-fast) ease-standard hover:border-sky-300/60 hover:text-slate-100"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="mx-auto mt-auto flex w-full max-w-3xl flex-col gap-6">
          {earlier.length > 0 && (
            <div className={`flex flex-col gap-6 ${full ? '' : 'opacity-60'}`}>
              {earlier.map((m) => (
                <FullItem key={m.id} message={m} />
              ))}
            </div>
          )}
          {latest.length > 0 && <CaptionExchange key={latest[0]?.id} messages={latest} />}
        </div>
      )}
    </div>
  );
}
