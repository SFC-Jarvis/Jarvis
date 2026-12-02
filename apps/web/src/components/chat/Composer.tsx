'use client';

import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { formatElapsed } from '@/lib/chat';
import { Tooltip } from '../ui/Tooltip';
import type { VoiceState } from './useVoiceChat';

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string) => void;
  /** 返答を待っている間などは文字を送れない */
  busy: boolean;
  /** 声の状態（マイクボタンの見た目を決める） */
  voiceState: VoiceState;
  /** 文字起こしの途中経過。入力欄の文は上書きせず、入力欄の上に出す */
  partial?: string;
  /** マイクボタンを押したとき（録音の開始・停止の切り替え） */
  onMic: () => void;
  /** 今の時刻（ミリ秒）。録音の経過時間に使う。テストで差し替える */
  clock?: () => number;
};

type MicKind = 'idle' | 'listening' | 'busy' | 'speaking';

/** マイクボタンの状態ごとの名前・下の文字・説明（U-3） */
const MIC: Record<MicKind, { name: string; text: string; tip: string }> = {
  idle: { name: '録音を開始', text: '話す', tip: '押して話しかける' },
  listening: { name: '録音を停止', text: '止める', tip: '押すと話し終わります' },
  busy: { name: '録音を開始', text: '考え中', tip: '返答を待っています' },
  speaking: {
    name: '読み上げを止めて話す',
    text: '止めて話す',
    tip: '押すと読み上げを止めて、聞き取りに切り替えます',
  },
};

const MIC_CLASS: Record<MicKind, string> = {
  idle: 'border-sky-400/60 bg-sky-400/10 text-sky-50 hover:bg-sky-400/20',
  listening: 'border-rose-300 bg-rose-400/25 text-rose-50 ring-4 ring-rose-400/50',
  busy: 'border-slate-500/60 bg-slate-800/60 text-slate-300',
  speaking: 'border-sky-300 bg-sky-400/25 text-sky-50 hover:bg-sky-400/35',
};

function micKindOf(voiceState: VoiceState, busy: boolean): MicKind {
  if (voiceState === 'listening') return 'listening';
  if (voiceState === 'speaking') return 'speaking';
  return voiceState === 'waiting' || busy ? 'busy' : 'idle';
}

/** 録音を始めてからの時間（1 秒ごとに更新）。録音していないときは 0 */
function useElapsed(active: boolean, clock: () => number): number {
  const [elapsed, setElapsed] = useState(0);
  // 時刻の関数が描画ごとに作り直されても、数え直さない
  const clockRef = useRef(clock);
  clockRef.current = clock;
  useEffect(() => {
    if (!active) return;
    const now = () => clockRef.current();
    const started = now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(now() - started), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return elapsed;
}

const Icon = ({ kind }: { kind: 'mic' | 'stop' | 'send' }) => (
  <svg
    aria-hidden="true"
    width={kind === 'send' ? 18 : 24}
    height={kind === 'send' ? 18 : 24}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {kind === 'mic' && (
      <>
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </>
    )}
    {kind === 'stop' && <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />}
    {kind === 'send' && <path d="M12 19V5M5 12l7-7 7 7" />}
  </svg>
);

/** 下の入力欄。Enter で送信、Shift+Enter で改行。右のマイクボタンで声で話す */
export function Composer({
  value,
  onChange,
  onSend,
  busy,
  voiceState,
  partial = '',
  onMic,
  clock = Date.now,
}: Props) {
  const text = value.trim();
  const canSend = text !== '' && !busy;
  const kind = micKindOf(voiceState, busy);
  const mic = MIC[kind];
  const elapsed = useElapsed(kind === 'listening', clock);

  const send = () => {
    if (!canSend) return;
    onSend(text);
    onChange('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // 日本語の変換を確定する Enter では送らない
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    send();
  };

  return (
    <div className="flex w-full flex-col gap-2">
      {partial !== '' && (
        <p className="px-4 text-meta text-slate-300">
          <span className="mr-2 text-rose-300">聞き取り中</span>
          {partial}
        </p>
      )}
      <div className="flex items-start gap-4">
        <div className="flex min-h-16 grow items-center gap-2 rounded-3xl border border-sky-300/20 bg-slate-900/70 py-2 pr-2 pl-5 shadow-lg shadow-black/40 focus-within:border-sky-300/50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus">
          <textarea
            aria-label="メッセージ"
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="JARVIS に話しかける（Enter で送信・Shift+Enter で改行）"
            className="field-sizing-content max-h-48 min-w-0 grow resize-none bg-transparent py-2 text-body text-slate-100 placeholder:text-slate-400 focus-visible:outline-none"
          />
          <Tooltip label="送信（Enter）">
            {(tip) => (
              <button
                {...tip}
                type="button"
                aria-label="送信"
                onClick={send}
                disabled={!canSend}
                className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full bg-sky-300/15 px-3 text-meta text-sky-50 transition-colors duration-(--motion-fast) ease-standard hover:bg-sky-300/25 disabled:cursor-not-allowed disabled:opacity-40 pointer-coarse:px-4"
              >
                <Icon kind="send" />
                <span className="hidden pointer-coarse:inline">送信</span>
              </button>
            )}
          </Tooltip>
        </div>
        <div className="flex w-20 shrink-0 flex-col items-center gap-1">
          <Tooltip label={mic.tip}>
            {(tip) => (
              <button
                {...tip}
                type="button"
                aria-label={mic.name}
                aria-pressed={kind === 'listening'}
                onClick={onMic}
                disabled={kind === 'busy'}
                className={`relative flex size-16 shrink-0 items-center justify-center rounded-full border transition-colors duration-(--motion-base) ease-standard disabled:cursor-not-allowed disabled:opacity-60 ${MIC_CLASS[kind]}`}
              >
                {kind === 'listening' && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 hidden rounded-full border-2 border-rose-300 motion-safe:block motion-safe:animate-ripple"
                  />
                )}
                <Icon kind={kind === 'listening' || kind === 'speaking' ? 'stop' : 'mic'} />
              </button>
            )}
          </Tooltip>
          <span
            className={`text-caption ${kind === 'listening' ? 'text-rose-200' : 'text-slate-300'}`}
          >
            {kind === 'listening' ? `${mic.text} ${formatElapsed(elapsed)}` : mic.text}
          </span>
        </div>
      </div>
    </div>
  );
}
