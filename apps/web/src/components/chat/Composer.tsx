'use client';

import { type KeyboardEvent, type Ref, useEffect, useId, useRef, useState } from 'react';
import { formatElapsed } from '@/lib/chat';
import { Tooltip } from '../ui/Tooltip';
import { useAutoHeight } from '../ui/useAutoHeight';
import type { VoiceProblem, VoiceState } from './useVoiceChat';

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string) => void;
  /** 返答を待っている間などは文字を送れない */
  busy: boolean;
  /** 声の状態（マイクボタンの見た目を決める） */
  voiceState: VoiceState;
  /** 押した直後でマイクを受け付けない間（押しても何も起きないことを伝える。R-E1） */
  micLocked?: boolean;
  /** 文字起こしの途中経過。入力欄の文は上書きせず、入力欄の上に出す */
  partial?: string;
  /** マイクボタンを押したとき（録音の開始・停止の切り替え） */
  onMic: () => void;
  /** 今の時刻（ミリ秒）。録音の経過時間に使う。テストで差し替える */
  clock?: () => number;
  /** 入力欄（例を押したあとにフォーカスを移すため） */
  inputRef?: Ref<HTMLTextAreaElement>;
  /** 返事のあとの続きの提案（入力欄の中に薄い文字で出す。オーナーの確認 6） */
  suggestion?: string;
  /** Esc で提案を消したとき */
  onDismissSuggestion?: () => void;
  /** その会話で自分が送った文（古い順）。↑↓ でさかのぼる（オーナーの確認 9） */
  history?: string[];
  /** 返事を待っていて止められるか。送信ボタンを同じ大きさの「止める」に替える（オーナーの確認 9） */
  stoppable?: boolean;
  /** 「止める」を押したとき */
  onStop?: () => void;
  /** マイクが使えない理由（アイコンを斜線の入ったマイクにし、理由を伝える。オーナーの確認 9） */
  micProblem?: VoiceProblem | null;
};

/** マイクが使えないときのツールチップ（理由） */
const MIC_PROBLEM_TIP: Record<VoiceProblem, string> = {
  mic: 'マイクの使用が許可されていません。ブラウザで許可してから押してください',
  voice: '音声サービスにつながりません。少し待ってから押してください',
};

type MicKind = 'idle' | 'listening' | 'busy' | 'speaking';

/**
 * マイクボタンの状態ごとの名前と説明（U-3）。見える文字は置かず（オーナーの確認 2）、
 * 名前は aria-label、詳しい説明はツールチップ（aria-describedby）に任せる。録音中に押すと話した内容が送られる
 */
const MIC: Record<MicKind, { name: string; tip: string }> = {
  idle: { name: '話す', tip: '押して話しかける' },
  listening: { name: '送る', tip: '話し終えたら押すと送ります（Esc で取り消し）' },
  busy: { name: '考え中', tip: '返答を待っています' },
  // 読み上げを止める約束（contracts/voice-events.md）が A と決まるまでは「止めて」と言わない（R-E8）
  speaking: { name: '話す', tip: '押すと聞き取りに切り替えます' },
};

/** マイクの色は状態の色（待機 sky・聞いている emerald・考え中 violet・話し中 amber） */
const MIC_CLASS: Record<MicKind, string> = {
  // マイクは ＋・送信より少し大きく（btn-lg）、塗りの面で区別する（オーナーの確認 9）
  idle: 'border-sky-400/70 bg-sky-400/20 text-sky-200 group-hover/mic:bg-sky-400/30',
  // 録音中は押し込んだ見た目（内側の影・浮かせない）
  listening:
    'border-emerald-300 bg-emerald-400/20 text-emerald-300 ring-4 ring-emerald-400/30 shadow-[inset_0_1px_3px_rgb(0_0_0/0.3)] transform-none',
  busy: 'border-violet-400/50 bg-violet-400/10 text-violet-300',
  speaking: 'border-amber-300/70 bg-amber-300/10 text-amber-300 group-hover/mic:bg-amber-300/20',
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

const Icon = ({ kind }: { kind: 'mic' | 'mic-off' | 'stop' | 'send' }) => (
  <svg
    aria-hidden="true"
    data-icon={kind}
    width={kind === 'send' ? 16 : 20}
    height={kind === 'send' ? 16 : 20}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {(kind === 'mic' || kind === 'mic-off') && (
      <>
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </>
    )}
    {/* 使えないときは斜線（色だけでなく形で分かるように） */}
    {kind === 'mic-off' && <path d="M4 4l16 16" />}
    {kind === 'stop' && <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />}
    {kind === 'send' && <path d="M12 19V5M5 12l7-7 7 7" />}
  </svg>
);

/** 提案の案内のキー（小さな囲み） */
const KEY_CLASS = 'rounded-chip border border-white/15 px-1 font-mono';

/** 下の入力欄。Enter で送信、Shift+Enter で改行。右のマイクボタンで声で話す */
export function Composer({
  value,
  onChange,
  onSend,
  busy,
  voiceState,
  micLocked = false,
  partial = '',
  onMic,
  clock = Date.now,
  inputRef,
  suggestion,
  onDismissSuggestion,
  history = [],
  stoppable = false,
  onStop,
  micProblem = null,
}: Props) {
  const text = value.trim();
  const canSend = text !== '' && !busy;
  const kind = micKindOf(voiceState, busy);
  // マイクが使えないときは、待機中の見た目に理由を足す（押せばもう一度試せる）
  const micOff = kind === 'idle' && micProblem !== null;
  const mic = micOff
    ? { name: `${MIC.idle.name}（使えません）`, tip: MIC_PROBLEM_TIP[micProblem] }
    : MIC[kind];
  const elapsed = useElapsed(kind === 'listening', clock);
  const suggestionId = useId();
  /** Esc で消した提案（同じ提案は出し直さない） */
  const [dismissed, setDismissed] = useState<string | null>(null);
  // 提案は、入力欄が空で、録音中・考え中でないときだけ出す
  const shownSuggestion =
    suggestion && suggestion !== dismissed && value === '' && kind === 'idle' ? suggestion : null;

  // 入力欄は呼ぶ側の ref と、提案を入れたあとにカーソルを動かすための ref の両方につなぐ
  const boxRef = useRef<HTMLTextAreaElement | null>(null);
  const setBox = (el: HTMLTextAreaElement | null) => {
    boxRef.current = el;
    if (typeof inputRef === 'function') inputRef(el);
    else if (inputRef) inputRef.current = el;
  };
  // Firefox など field-sizing が使えないブラウザでは、入力欄の高さを JS で中身に合わせる（オーナーの確認 9）
  useAutoHeight(boxRef, value);
  /** 提案を入れたあと、文字の最後にカーソルを置く */
  const caretToEnd = useRef(false);
  useEffect(() => {
    if (!caretToEnd.current) return;
    caretToEnd.current = false;
    boxRef.current?.setSelectionRange(value.length, value.length);
  }, [value]);

  /** 提案を入力欄に入れる（送信はしない） */
  const accept = () => {
    if (!shownSuggestion) return;
    caretToEnd.current = true;
    onChange(shownSuggestion);
    boxRef.current?.focus();
  };

  /** 履歴のどこを見ているか（null はたどっていない）と、たどる前の打ちかけの文 */
  const [historyAt, setHistoryAt] = useState<number | null>(null);
  const draft = useRef('');
  /** 履歴の文を入れ、カーソルを最後に置く */
  const recall = (at: number | null) => {
    setHistoryAt(at);
    caretToEnd.current = true;
    onChange(at === null ? draft.current : (history[at] ?? ''));
  };
  /**
   * ↑↓ で入力の履歴をたどる（ターミナルのように）。↑ はカーソルが 1 行目にあるとき、
   * ↓ は履歴をたどっていて、カーソルが最後の行にあるときだけ横取りする。横取りしたら true
   */
  const browseHistory = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (history.length === 0 || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return false;
    const { selectionStart, selectionEnd } = e.currentTarget;
    if (e.key === 'ArrowUp' && !value.slice(0, selectionStart).includes('\n')) {
      if (historyAt === null) draft.current = value;
      recall(historyAt === null ? history.length - 1 : Math.max(0, historyAt - 1));
      return true;
    }
    if (e.key === 'ArrowDown' && historyAt !== null && !value.slice(selectionEnd).includes('\n')) {
      recall(historyAt < history.length - 1 ? historyAt + 1 : null);
      return true;
    }
    return false;
  };

  const send = () => {
    if (!canSend) return;
    setHistoryAt(null);
    onSend(text);
    onChange('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // 日本語の変換中のキーは扱わない（変換を確定する Enter で送らない）
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    // 提案が出ているときだけ、→・Tab・Enter で入れる（Shift+Tab はふつうのフォーカス移動のまま）
    if (shownSuggestion) {
      if (
        e.key === 'ArrowRight' ||
        (e.key === 'Tab' && !e.shiftKey) ||
        (e.key === 'Enter' && !e.shiftKey)
      ) {
        e.preventDefault();
        accept();
        return;
      }
      if (e.key === 'Escape') {
        // 提案を消す。ほかの Esc の処理（記録を閉じるなど）には渡さない
        e.preventDefault();
        setDismissed(shownSuggestion);
        onDismissSuggestion?.();
        return;
      }
    }
    if (browseHistory(e)) {
      e.preventDefault();
      return;
    }
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    send();
  };

  return (
    <div className="mx-auto flex w-full max-w-chat flex-col gap-1">
      {partial !== '' && (
        <p className="px-4 text-meta text-slate-300">
          <span className="mr-2 text-emerald-300">聞き取り中</span>
          {partial}
        </p>
      )}
      {shownSuggestion && (
        // 狭い画面だけ: 入力欄の上に提案を 1 行のチップで出し、タップで入れる（広い画面は右端の案内）。
        // 押せる範囲は 44px、見える囲み（32px）は小さな部品の角
        <button
          type="button"
          aria-label={`${shownSuggestion}（タップで入力）`}
          onClick={accept}
          className="flex min-h-11 max-w-full items-center self-start md:hidden"
        >
          <span className="flex h-8 max-w-full items-center rounded-chip border border-sky-400/30 bg-surface/80 px-3 text-meta text-slate-300">
            <span className="truncate">{`↳ ${shownSuggestion}`}</span>
          </span>
        </button>
      )}
      {/*
       * 入力欄（ガラスの面。オーナーの確認 3）とマイクを 1 つの行に並べ、行の幅を会話の列にそろえる（オーナーの確認 9）。
       * マイクは面の外の右隣で、面と縦の中心をそろえる（オーナーの確認 10）。文が複数行に伸びても、送信は下の行
       */}
      {/*
       * キーの案内の行（768px 以上だけ。オーナーの確認 7・11・12）。会話のスクロールの外（入力欄と同じ帯の中）に置き、
       * 会話の最後の行に重ならないようにする。案内がないときも高さを取り、入力欄の位置を動かさない。
       * 右端は入力欄の面の右端にそろえる（pr-14 = マイク 48px ＋ 間 8px）。狭い画面では出さず、入力欄の上のチップで入れる
       */}
      <div
        data-testid="suggestion-hint-row"
        className="hidden h-5 items-center justify-end pr-14 md:flex"
      >
        {shownSuggestion && (
          <button
            type="button"
            aria-label="提案を入力"
            onClick={accept}
            className="flex items-center rounded-chip px-2 py-0.5 text-caption whitespace-nowrap text-slate-400 transition-colors duration-(--motion-fast) ease-standard hover:text-slate-200"
          >
            <kbd className={KEY_CLASS}>→</kbd>
            {'・'}
            <kbd className={KEY_CLASS}>Tab</kbd>
            {'・'}
            <kbd className={KEY_CLASS}>Enter</kbd>
            {' のどれかで入力'}
          </button>
        )}
      </div>
      <div className="flex w-full items-center gap-2">
        <div className="jv-glass jv-glass-input flex min-w-0 grow items-end gap-1 rounded-field border border-sky-400/35 p-0.5 pl-4 focus-within:border-sky-400/50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus">
          <div className="relative flex min-w-0 grow items-center self-stretch">
            <textarea
              ref={setBox}
              aria-label="メッセージ"
              aria-describedby={shownSuggestion ? suggestionId : undefined}
              rows={1}
              value={value}
              onChange={(e) => {
                // 自分で書き直したら、履歴をたどるのをやめる（次の ↑ でその文を打ちかけとして残す）
                setHistoryAt(null);
                onChange(e.target.value);
              }}
              onKeyDown={onKeyDown}
              // 提案と重ならないよう、提案を出している間は案内の文を消す
              placeholder={shownSuggestion ? '' : 'JARVIS に話しかける'}
              className="field-sizing-content max-h-40 min-w-0 grow resize-none bg-transparent py-1 text-body text-slate-100 placeholder:text-slate-400 focus-visible:outline-none"
            />
            {shownSuggestion && (
              <>
                {/*
                 * 入力欄の中の薄い文字（ゴーストテキスト）。読み上げは下の説明で伝える。
                 * 入力欄と同じ箱に重ね、縦の中心・字の大きさ・左端をプレースホルダーとそろえる（オーナーの確認 11）
                 */}
                <span
                  aria-hidden="true"
                  data-testid="suggestion-ghost"
                  // タップは下の入力欄に通す（入力欄をタップしただけで提案が入らないように）
                  className="pointer-events-none absolute inset-0 flex min-w-0 items-center text-body text-slate-400"
                >
                  <span className="truncate">{shownSuggestion}</span>
                </span>
                <span id={suggestionId} className="sr-only">
                  {`続きの提案: ${shownSuggestion}（右矢印・Tab・Enter のどれかで入力）`}
                </span>
              </>
            )}
          </div>
          {stoppable ? (
            <Tooltip label="返事を止める（Esc）">
              {(tip) => (
                // 送信ボタンと同じ場所・同じ大きさで「止める」（■）にする（オーナーの確認 9）
                <button
                  {...tip}
                  type="button"
                  aria-label="止める"
                  onClick={onStop}
                  className="group/send flex size-11 shrink-0 items-center justify-center rounded-full"
                >
                  {/* 送信と同じ形: 丸で囲わないアイコンだけ（オーナーの確認 10） */}
                  <span
                    className={`flex size-btn-md items-center justify-center rounded-full transition-colors duration-(--motion-fast) ease-standard group-hover/send:bg-white/8 group-focus-visible/send:bg-white/8 text-sky-300`}
                  >
                    <Icon kind="stop" />
                  </span>
                </button>
              )}
            </Tooltip>
          ) : (
            <Tooltip label="送信（Enter）">
              {(tip) => (
                // 見た目は 40px（btn-md）、押せる範囲は余白で 44px
                <button
                  {...tip}
                  type="button"
                  aria-label="送信"
                  onClick={send}
                  disabled={!canSend}
                  className="group/send flex size-11 shrink-0 items-center justify-center rounded-full disabled:cursor-not-allowed"
                >
                  {/*
                   * 丸で囲わないアイコンだけ（オーナーの確認 10）。hover・フォーカスのときだけ薄い面。
                   * 入力があるときだけ JARVIS の水色、空なら薄い色（押せないことを色で伝え、名前は disabled で伝わる）
                   */}
                  <span
                    className={`flex size-btn-md items-center justify-center rounded-full transition-colors duration-(--motion-fast) ease-standard group-hover/send:bg-white/8 group-focus-visible/send:bg-white/8 ${canSend ? 'text-sky-300' : 'text-slate-500'}`}
                  >
                    <Icon kind="send" />
                  </span>
                </button>
              )}
            </Tooltip>
          )}
        </div>
        <div className="relative shrink-0">
          {/* 録音の経過時間はマイクの上に重ねて出す（並びの外に置き、出し入れで入力欄の幅が変わらない） */}
          <span
            data-testid="mic-elapsed"
            className="pointer-events-none absolute right-0 bottom-full mb-1 font-mono text-caption tracking-mono text-emerald-300 tabular-nums"
          >
            {kind === 'listening' ? formatElapsed(elapsed) : ''}
          </span>
          <Tooltip label={mic.tip} align="end">
            {(tip) => (
              <button
                {...tip}
                type="button"
                aria-label={mic.name}
                aria-disabled={micLocked || undefined}
                onClick={() => {
                  if (!micLocked) onMic();
                }}
                disabled={kind === 'busy'}
                className="group/mic relative flex shrink-0 flex-col items-center rounded-full disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-wait"
              >
                <span
                  className={`relative flex size-btn-lg items-center justify-center jv-raise rounded-full border [--jv-raise-color-duration:var(--motion-base)] ${MIC_CLASS[kind]}`}
                >
                  {kind === 'listening' && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 hidden rounded-full border-2 border-emerald-300 motion-safe:block motion-safe:animate-ripple"
                    />
                  )}
                  <Icon
                    kind={
                      kind === 'listening' || kind === 'speaking'
                        ? 'stop'
                        : micOff
                          ? 'mic-off'
                          : 'mic'
                    }
                  />
                </span>
              </button>
            )}
          </Tooltip>
        </div>
      </div>
    </div>
  );
}
