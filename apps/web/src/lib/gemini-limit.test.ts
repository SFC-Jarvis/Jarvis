import type { SetupDeps } from './ai-setup';
import {
  createLimitChecker,
  isRateLimitText,
  nextPacificMidnight,
  toRateLimitInfo,
} from './gemini-limit';

describe('isRateLimitText', () => {
  it('上限・休みの文を見分ける', () => {
    expect(isRateLimitText('Google Generative AI API error (429): You exceeded')).toBe(true);
    expect(isRateLimitText('[code=RESOURCE_EXHAUSTED]')).toBe(true);
    expect(isRateLimitText('Provider google is in cooldown (rate_limit)')).toBe(true);
    expect(isRateLimitText('connection refused')).toBe(false);
  });
});

describe('nextPacificMidnight', () => {
  it('冬は UTC 8 時が太平洋時間の 0 時', () => {
    expect(nextPacificMidnight(new Date('2026-12-08T12:00:00Z')).toISOString()).toBe(
      '2026-12-09T08:00:00.000Z',
    );
  });
  it('太平洋時間でまだ前の日なら、その日の 0 時（日付の境目をまたがない）', () => {
    expect(nextPacificMidnight(new Date('2026-12-09T03:00:00Z')).toISOString()).toBe(
      '2026-12-09T08:00:00.000Z',
    );
  });
  it('夏時間は UTC 7 時', () => {
    expect(nextPacificMidnight(new Date('2026-07-01T12:00:00Z')).toISOString()).toBe(
      '2026-07-02T07:00:00.000Z',
    );
  });
});

describe('toRateLimitInfo', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  it('RPM・TPM は Google が返した待ち時間のあと', () => {
    expect(
      toRateLimitInfo({ limited: true, limit: 'rpm', quotaValue: 15, retryDelaySec: 37 }, now),
    ).toEqual({ limit: 'rpm', quotaValue: 15, retryAt: '2026-12-08T12:00:37.000Z' });
  });
  it('RPD は次の太平洋時間の 0 時', () => {
    expect(toRateLimitInfo({ limited: true, limit: 'rpd', quotaValue: 1000 }, now).retryAt).toBe(
      '2026-12-09T08:00:00.000Z',
    );
  });
  it('Google はもう答えられるなら、OpenClaw の休み（1 分ほど）', () => {
    expect(toRateLimitInfo({ limited: false }, now)).toEqual({
      limit: 'cooldown',
      quotaValue: null,
      retryAt: '2026-12-08T12:01:00.000Z',
    });
  });
  it('調べられなければ、種類は分からないとして 1 分ほど', () => {
    expect(toRateLimitInfo({ unreachable: true }, now).limit).toBe('unknown');
  });
});

describe('createLimitChecker', () => {
  function deps(out: string, now = new Date('2026-12-08T12:00:00Z')) {
    const run = vi.fn().mockResolvedValue(out);
    const d = {
      run,
      nodePath: 'node',
      config: { keyScript: '/repo/scripts/gemini-key.mjs' },
      now: () => now,
    } as unknown as SetupDeps;
    return { d, run };
  }

  it('キーのスクリプトの quota で調べ、戻る時刻までは使い回す', async () => {
    const checker = createLimitChecker();
    const { d, run } = deps(
      JSON.stringify({ limited: true, limit: 'tpm', quotaValue: 250000, retryDelaySec: 20 }),
    );
    const first = await checker.check(d);
    expect(first.limit).toBe('tpm');
    expect(run).toHaveBeenCalledWith('node', ['/repo/scripts/gemini-key.mjs', 'quota', '--json']);
    await checker.check(d);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('戻る時刻を過ぎたら、もう一度調べる', async () => {
    const checker = createLimitChecker();
    const a = deps(JSON.stringify({ limited: true, limit: 'rpm', retryDelaySec: 10 }));
    await checker.check(a.d);
    const b = deps(JSON.stringify({ limited: false }), new Date('2026-12-08T12:00:30Z'));
    expect((await checker.check(b.d)).limit).toBe('cooldown');
    expect(b.run).toHaveBeenCalledTimes(1);
  });

  it('スクリプトが失敗しても、上限に当たったことは返す', async () => {
    const checker = createLimitChecker();
    const run = vi.fn().mockRejectedValue(new Error('x'));
    const d = { run, nodePath: 'node', config: { keyScript: 'k' }, now: () => new Date() };
    expect((await checker.check(d as unknown as SetupDeps)).limit).toBe('unknown');
  });
});
