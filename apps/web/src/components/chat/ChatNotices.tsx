import { formatRecovery, limitLabel, type RateLimitInfo } from '@/lib/rate-limit';
import { useNow } from '../ui/useNow';

type Props = {
  /** 返答を受け取れなかったか */
  sendFailed: boolean;
  /** 失敗が AI の上限によるものなら、その知らせ */
  rateLimit?: RateLimitInfo | null;
  /** ［もう一度送る］を押したとき */
  onRetry: () => void;
  /** 声の問題の文（日本語）。なければ null */
  voiceProblem: string | null;
  /** 返事を待つのを止めたか（小さく「止めました」と出す。オーナーの確認 9） */
  stopped?: boolean;
};

/**
 * 入力欄のすぐ上に出す知らせ（U-11）。字幕と全文のどちらの形でも同じ場所に出す。
 * 声の問題は rose（琥珀は「話しています」の色なので使わない）
 */
export function ChatNotices({
  sendFailed,
  rateLimit = null,
  onRetry,
  voiceProblem,
  stopped = false,
}: Props) {
  const limited = sendFailed && rateLimit !== null;
  return (
    <>
      {stopped && (
        <p role="status" className="text-caption text-slate-400">
          止めました
        </p>
      )}
      {limited && <RateLimitNotice info={rateLimit} onRetry={onRetry} />}
      {sendFailed && !limited && (
        <div
          role="alert"
          className="flex w-full max-w-chat flex-col items-center gap-4 rounded-field border border-red-400/70 bg-red-950/40 px-4 py-4 text-center sm:flex-row sm:text-left"
        >
          <div className="flex grow flex-col gap-1">
            <p className="text-body font-bold text-red-200">返答を受け取れませんでした。</p>
            <p className="text-meta text-slate-300">
              JARVIS
              の頭脳（OpenClaw）につながりませんでした。少し待ってから、もう一度送ってください。
            </p>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="min-h-11 shrink-0 rounded-field bg-slate-100 px-4 text-meta font-medium text-slate-950 hover:bg-white"
          >
            もう一度送る
          </button>
        </div>
      )}
      {voiceProblem && (
        <p
          role="alert"
          className="w-full max-w-chat rounded-field border border-rose-400/60 bg-rose-950/40 px-4 py-2 text-center text-meta text-rose-100"
        >
          {voiceProblem}
        </p>
      )}
    </>
  );
}

const TITLES: Record<RateLimitInfo['limit'], string> = {
  rpm: 'Gemini の上限に当たりました',
  tpm: 'Gemini の上限に当たりました',
  rpd: 'Gemini の今日の上限に当たりました',
  cooldown: 'AI が少し休んでいます',
  unknown: 'AI の上限に当たりました',
};

/** 上限に当たったときの知らせ。どの上限か・いつ戻るかを出し、残り時間は 1 秒ごとに減らす */
function RateLimitNotice({ info, onRetry }: { info: RateLimitInfo; onRetry: () => void }) {
  const now = useNow(true);
  const recovery = formatRecovery(info, now);
  return (
    <div
      role="alert"
      className="flex w-full max-w-chat flex-col items-center gap-4 rounded-field border border-amber-300/60 bg-amber-950/40 px-4 py-4 text-center sm:flex-row sm:text-left"
    >
      <div className="flex grow flex-col gap-1">
        <p className="text-body font-bold text-amber-100">{TITLES[info.limit]}</p>
        <p className="text-meta text-slate-200">{`${limitLabel(info)}に達したため、返答を受け取れませんでした。`}</p>
        <p className="text-meta text-slate-300">
          {recovery
            ? `使えるようになるのは ${recovery} の見込みです。`
            : 'もう使えるはずです。もう一度送ってください。'}
        </p>
        {info.limit !== 'cooldown' && (
          <p className="text-caption text-slate-400">
            急ぐときは、右上の AI の札から Ollama（この PC の中の AI）に切り替えられます。
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 shrink-0 rounded-field bg-slate-100 px-4 text-meta font-medium text-slate-950 hover:bg-white"
      >
        もう一度送る
      </button>
    </div>
  );
}
