import { act, renderHook } from '@testing-library/react';
import {
  formatRecovery,
  formatRemaining,
  formatShortRemaining,
  isLimited,
  isRateLimitInfo,
  limitLabel,
  publishRateLimit,
  type RateLimitInfo,
  useRateLimit,
} from './rate-limit';

const info = (over: Partial<RateLimitInfo> = {}): RateLimitInfo => ({
  limit: 'rpm',
  quotaValue: 15,
  retryAt: '2026-12-08T12:43:37.000Z',
  ...over,
});

describe('isRateLimitInfo', () => {
  it('正しい形だけを受け取る', () => {
    expect(isRateLimitInfo(info())).toBe(true);
    expect(isRateLimitInfo(info({ quotaValue: null }))).toBe(true);
    expect(isRateLimitInfo({ ...info(), limit: 'xyz' })).toBe(false);
    expect(isRateLimitInfo({ ...info(), retryAt: 'あとで' })).toBe(false);
    expect(isRateLimitInfo(null)).toBe(false);
  });
});

describe('limitLabel', () => {
  it('どの上限か（RPM・TPM・RPD）を値つきで説明する', () => {
    expect(limitLabel(info())).toBe('1 分あたりの回数の上限（RPM・15 回）');
    expect(limitLabel(info({ limit: 'tpm', quotaValue: 250000 }))).toBe(
      '1 分あたりのトークン数の上限（TPM・250,000）',
    );
    expect(limitLabel(info({ limit: 'rpd', quotaValue: null }))).toBe(
      '1 日あたりの回数の上限（RPD）',
    );
    expect(limitLabel(info({ limit: 'cooldown' }))).toContain('OpenClaw');
  });
});

describe('残り時間の文', () => {
  it('1 分未満は秒、1 時間未満は分、それ以上は時間と分', () => {
    expect(formatRemaining(36_200)).toBe('37 秒');
    expect(formatRemaining(5 * 60_000)).toBe('5 分');
    expect(formatRemaining((7 * 60 + 12) * 60_000)).toBe('7 時間 12 分');
  });
  it('札には短い形で出す', () => {
    expect(formatShortRemaining(37_000)).toBe('0:37');
    expect(formatShortRemaining(725_000)).toBe('12:05');
    expect(formatShortRemaining(7.5 * 3_600_000)).toBe('7時間');
  });
  it('戻る時刻と残りを出す。過ぎていれば null', () => {
    const now = new Date(Date.parse('2026-12-08T12:43:00.000Z'));
    const text = formatRecovery(info(), now);
    const at = new Date('2026-12-08T12:43:37.000Z');
    const hm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
    expect(text).toContain(hm);
    expect(text).toContain('（あと 37 秒）');
    expect(formatRecovery(info(), new Date('2026-12-08T13:00:00.000Z'))).toBeNull();
  });
  it('戻る時刻を過ぎたら、上限の中ではない', () => {
    expect(isLimited(info(), new Date('2026-12-08T12:00:00.000Z'))).toBe(true);
    expect(isLimited(info(), new Date('2026-12-08T13:00:00.000Z'))).toBe(false);
    expect(isLimited(null, new Date())).toBe(false);
  });
});

describe('useRateLimit', () => {
  it('知らせを出すと、見ている部品に届く。null で消える', () => {
    const { result } = renderHook(() => useRateLimit());
    expect(result.current).toBeNull();
    const i = info();
    act(() => publishRateLimit(i));
    expect(result.current).toBe(i);
    act(() => publishRateLimit(null));
    expect(result.current).toBeNull();
  });
});
