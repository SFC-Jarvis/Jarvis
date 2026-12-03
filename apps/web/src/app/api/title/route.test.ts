import { TITLE_PROMPT } from '@/lib/title';
import { POST } from './route';

const post = (body: unknown) =>
  POST(new Request('http://localhost/api/title', { method: 'POST', body: JSON.stringify(body) }));

const completion = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

describe('POST /api/title（会話の題名。オーナーの確認 11）', () => {
  beforeEach(() => {
    vi.stubEnv('JARVIS_MOCK', '1');
    vi.stubEnv('JARVIS_MOCK_DELAY_MS', '0');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('会話の ID と発言がなければ 400', async () => {
    expect((await post({})).status).toBe(400);
    expect((await post({ conversationId: 'c1', text: '  ' })).status).toBe(400);
  });

  it('モックのときは AI を呼ばず、決まりで作った題名（最初の発言の先頭 20 文字）を返す', async () => {
    const fetchFn = vi.fn();
    vi.stubGlobal('fetch', fetchFn);
    const res = await post({
      conversationId: 'c1',
      text: '明日の  レポートの進め方を相談したいです、どうすれば',
    });
    expect(res.status).toBe(200);
    expect((await res.json()).title).toBe('明日の レポートの進め方を相談したいです');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('OpenClaw に題名用のセッションキーで依頼し、整えた題名を返す', async () => {
    vi.stubEnv('JARVIS_MOCK', '0');
    vi.stubEnv('OPENCLAW_GATEWAY_TOKEN', 'test-token');
    const fetchFn = vi.fn(async () => completion('「レポートの相談」\n（15 文字以内）'));
    vi.stubGlobal('fetch', fetchFn);
    const res = await post({ conversationId: 'c1', text: 'レポートを相談したい' });
    expect(res.status).toBe(200);
    expect((await res.json()).title).toBe('レポートの相談');
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    // 会話（web:c1）の履歴に混ぜない
    expect(headers['x-openclaw-session-key']).toBe('title-c1');
    const sent = JSON.parse(String(init.body)) as { messages: { content: string }[] };
    expect(sent.messages[0]?.content).toBe(`${TITLE_PROMPT}\n\n依頼:「レポートを相談したい」`);
  });

  it('題名が空・OpenClaw のエラーなら 502（画面は仮の題名のまま）', async () => {
    vi.stubEnv('JARVIS_MOCK', '0');
    vi.stubEnv('OPENCLAW_GATEWAY_TOKEN', 'test-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => completion('「」')),
    );
    expect((await post({ conversationId: 'c1', text: 'a' })).status).toBe(502);
    vi.stubEnv('OPENCLAW_GATEWAY_TOKEN', '');
    expect((await post({ conversationId: 'c1', text: 'a' })).status).toBe(502);
  });

  it('ブラウザが止めたら 499', async () => {
    vi.stubEnv('JARVIS_MOCK', '0');
    vi.stubEnv('OPENCLAW_GATEWAY_TOKEN', 'test-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: string, init?: RequestInit) => {
        init?.signal?.throwIfAborted();
        return completion('題名');
      }),
    );
    const controller = new AbortController();
    controller.abort();
    const res = await POST(
      new Request('http://localhost/api/title', {
        method: 'POST',
        body: JSON.stringify({ conversationId: 'c1', text: 'a' }),
        signal: controller.signal,
      }),
    );
    expect(res.status).toBe(499);
  });
});
