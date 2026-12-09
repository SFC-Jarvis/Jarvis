'use client';

type Props = {
  /** 確かめられなかったときの理由。あれば「もう一度確かめる」を出す */
  error?: string | null;
  onRetry?: () => void;
};

/**
 * 画面を開いて最初に AI の接続を確かめている間の画面（カードにしない）。
 * チャットの背景（方眼と光）だけを出し、球体の周りのリングに似た輪を回す。球体と会話はまだ出さない
 */
export function ConnectingScreen({ error = null, onRetry }: Props) {
  return (
    // .jv-backdrop は position: relative を持ち fixed を打ち消すので、画面に固定するのは外側の枠で行う
    <div data-testid="connecting-screen" className="fixed inset-0 z-50">
      <div
        data-state="idle"
        // 背景の光（.jv-backdrop::before）は、チャットでは球体の位置。ここでは輪の中心（画面の中央）に合わせる
        className="jv-backdrop flex size-full flex-col items-center justify-center gap-8 px-6 [--glow-y:calc(50%-2.5rem)]"
      >
        <div aria-hidden="true" className="relative z-10 size-48 text-state">
          {/* 中心の光。待機中の球体のように、ゆっくり明るさを変える */}
          <span className="absolute inset-[30%] rounded-full bg-state/25 blur-2xl motion-safe:animate-pulse" />
          <svg aria-hidden="true" viewBox="0 0 500 500" className="absolute inset-0 size-full">
            <g className="jv-spin-slow">
              <circle
                cx="250"
                cy="250"
                r="236"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.35"
                strokeWidth="10"
                strokeDasharray="1 11"
              />
            </g>
            <circle
              cx="250"
              cy="250"
              r="200"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.12"
            />
            <g className="jv-spin-reverse">
              <circle
                cx="250"
                cy="250"
                r="208"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.55"
                strokeWidth="1.5"
                strokeDasharray="120 540 40 606"
              />
            </g>
            {/* 確かめている間だけ、速く回る弧（考えている間のリングと同じ動き） */}
            {!error && (
              <g className="jv-spin-fast">
                <circle
                  cx="250"
                  cy="250"
                  r="222"
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.7"
                  strokeWidth="2"
                  strokeDasharray="60 300"
                />
              </g>
            )}
            <path
              d="M250 6v14M250 480v14M6 250h14M480 250h14"
              stroke="currentColor"
              strokeOpacity="0.5"
              strokeWidth="1.5"
            />
          </svg>
        </div>

        <div className="relative z-10 flex flex-col items-center gap-2 text-center">
          <p aria-hidden="true" className="font-mono text-caption tracking-caps text-state">
            {error ? 'OFFLINE' : 'CONNECTING'}
          </p>
          {error ? (
            <>
              <p role="alert" className="text-body text-slate-200">
                {error}
              </p>
              <button
                type="button"
                onClick={onRetry}
                className="mt-2 text-meta text-sky-300 underline underline-offset-4 hover:text-sky-200"
              >
                もう一度確かめる
              </button>
            </>
          ) : (
            <p role="status" className="text-body text-slate-200">
              AI の接続を確かめています…
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
