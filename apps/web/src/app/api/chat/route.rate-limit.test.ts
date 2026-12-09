import { OpenClawError } from '@/lib/openclaw';

const mocks = vi.hoisted(() => ({
  chat: vi.fn(),
  status: vi.fn(),
  check: vi.fn(),
}));

vi.mock('@/lib/openclaw', async (orig) => ({
  ...(await orig<typeof import('@/lib/openclaw')>()),
  chat: mocks.chat,
}));
vi.mock('@/lib/ai-setup', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai-setup')>()),
  defaultDeps: () => ({}),
  statusCache: { get: mocks.status },
}));
vi.mock('@/lib/gemini-limit', async (orig) => ({
  ...(await orig<typeof import('@/lib/gemini-limit')>()),
  limitChecker: { check: mocks.check },
}));

const { POST } = await import('./route');

const post = () =>
  POST(
    new Request('http://localhost/api/chat', {
      method: 'POST',
      body: JSON.stringify({ messages: [{ role: 'user', content: 'x' }], sessionKey: 's' }),
    }),
  );

describe('POST /api/chat（上限に当たったとき）', () => {
  const info = { limit: 'tpm', quotaValue: 250000, retryAt: '2026-12-08T12:00:20.000Z' };
  beforeEach(() => {
    mocks.chat.mockRejectedValue(new OpenClawError('x', 500, 'rate_limited'));
  });

  it('Gemini を使っていれば、どの上限か・戻る時刻を調べて 429 で返す', async () => {
    mocks.status.mockResolvedValue({ active: 'google' });
    mocks.check.mockResolvedValue(info);
    const res = await post();
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: 'AI の上限に当たりました',
      code: 'rate_limited',
      rateLimit: info,
    });
  });

  it('Gemini 以外なら、Gemini に問い合わせず「種類は分からない」で返す', async () => {
    mocks.status.mockResolvedValue({ active: 'ollama' });
    mocks.check.mockClear();
    const res = await post();
    expect(res.status).toBe(429);
    expect((await res.json()).rateLimit.limit).toBe('unknown');
    expect(mocks.check).not.toHaveBeenCalled();
  });

  it('上限でない OpenClaw のエラーは、これまでどおり 502', async () => {
    mocks.chat.mockRejectedValue(new OpenClawError('x', 500));
    expect((await post()).status).toBe(502);
  });
});
