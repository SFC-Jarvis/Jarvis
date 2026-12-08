import { act, renderHook } from '@testing-library/react';
import type { RateLimitInfo } from './rate-limit';
import { publishRateLimit, useRateLimit } from './rate-limit-store';

const info = (): RateLimitInfo => ({
  limit: 'rpm',
  quotaValue: 15,
  retryAt: '2026-12-08T12:43:37.000Z',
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
