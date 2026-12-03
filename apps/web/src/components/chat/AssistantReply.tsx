'use client';

import { useMemo } from 'react';
import { cleanReply, EMPTY_REPLY_NOTICE, OMITTED_NOTICE } from '@/lib/reply';
import { MessageMarkdown } from './MessageMarkdown';

/**
 * JARVIS の返事 1 件。道具の呼び出しの文字（MESSAGE: の行・[embed] など）を表示前に外し（lib/reply.ts）、
 * Markdown として整えて出す（オーナーの確認 5・8）。省いたものがあれば下に小さく知らせる
 */
export function AssistantReply({ content, className }: { content: string; className: string }) {
  const reply = useMemo(() => cleanReply(content), [content]);
  if (reply.text === '') {
    return (
      <p className={`${className} text-slate-300`}>
        <span className="sr-only">JARVIS: </span>
        {EMPTY_REPLY_NOTICE}
      </p>
    );
  }
  return (
    <>
      <MessageMarkdown content={reply.text} className={className} label="JARVIS: " />
      {reply.omitted && <p className="text-caption text-slate-400">{OMITTED_NOTICE}</p>}
    </>
  );
}
