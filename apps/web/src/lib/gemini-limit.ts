/**
 * 会話が上限で止まったとき、Gemini のどの上限（RPM・TPM・RPD）に当たったかと、戻る時刻を調べる。
 * サーバー側からのみ使う。キーは scripts/gemini-key.mjs の中だけで読み、ここには来ない。
 * 仕様: contracts/ai-setup.md「上限に当たったとき」
 */
import type { SetupDeps } from './ai-setup';
import type { LimitKind, RateLimitInfo } from './rate-limit';

/** OpenClaw の失敗の文が、上限・休みによるものか */
export function isRateLimitText(text: string): boolean {
  return /\b429\b|RESOURCE_EXHAUSTED|rate[_ ]limit|cooldown|quota/i.test(text);
}

/** OpenClaw が休ませる・種類が分からないときに待つ目安 */
export const FALLBACK_WAIT_MS = 60_000;

/** 次の太平洋時間の 0 時（RPD が戻る時刻）。夏時間も考える */
export function nextPacificMidnight(now: Date): Date {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  // 冬（PST・UTC-8）として翌日 0 時を作り、夏時間（PDT・UTC-7）なら 1 時間戻す
  const guess = new Date(Date.UTC(get('year'), get('month') - 1, get('day') + 1, 8));
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(guess),
  );
  return hour === 0 ? guess : new Date(guess.getTime() - hour * 3_600_000);
}

type QuotaResult = {
  noKey?: boolean;
  unreachable?: boolean;
  limited?: boolean;
  limit?: 'rpm' | 'tpm' | 'rpd' | 'unknown' | null;
  quotaValue?: number | null;
  retryDelaySec?: number | null;
};

/** gemini-key.mjs quota の結果から、画面に返す知らせを作る */
export function toRateLimitInfo(q: QuotaResult, now: Date): RateLimitInfo {
  const after = (ms: number) => new Date(now.getTime() + ms).toISOString();
  if (q.limited) {
    const limit: LimitKind = q.limit ?? 'unknown';
    const retryAt =
      limit === 'rpd'
        ? nextPacificMidnight(now).toISOString()
        : after(q.retryDelaySec ? q.retryDelaySec * 1000 : FALLBACK_WAIT_MS);
    return { limit, quotaValue: q.quotaValue ?? null, retryAt };
  }
  // Google は答えられる（上限は戻った）のに OpenClaw が止めた → OpenClaw の休み
  if (q.limited === false)
    return { limit: 'cooldown', quotaValue: null, retryAt: after(FALLBACK_WAIT_MS) };
  return { limit: 'unknown', quotaValue: null, retryAt: after(FALLBACK_WAIT_MS) };
}

/**
 * Gemini に小さな問い合わせを 1 回して上限を調べる。戻る時刻までは結果を使い回し、何度も問い合わせない
 */
export function createLimitChecker() {
  let cached: RateLimitInfo | null = null;
  return {
    async check(deps: SetupDeps): Promise<RateLimitInfo> {
      const now = deps.now();
      if (cached && Date.parse(cached.retryAt) > now.getTime()) return cached;
      let q: QuotaResult = {};
      try {
        q = JSON.parse(
          await deps.run(deps.nodePath, [deps.config.keyScript, 'quota', '--json']),
        ) as QuotaResult;
      } catch {
        // 調べられなくても、上限に当たったことは伝える（種類は「分からない」）
      }
      cached = toRateLimitInfo(q, now);
      return cached;
    },
    clear() {
      cached = null;
    },
  };
}

/** 画面のサーバー全体で共有する */
export const limitChecker = createLimitChecker();
