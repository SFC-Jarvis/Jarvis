import { type ChatMessage, chat, loadOpenClawConfig, OpenClawError } from '@/lib/openclaw';

// POST /api/chat  { messages: ChatMessage[], sessionKey: string } -> { reply: string }
export async function POST(req: Request) {
  const body = (await req.json()) as { messages?: ChatMessage[]; sessionKey?: string };
  if (!Array.isArray(body.messages) || typeof body.sessionKey !== 'string') {
    return Response.json({ error: 'messages と sessionKey が必要です' }, { status: 400 });
  }
  try {
    // 画面が止めたら（通信を切ったら）、OpenClaw への通信も止める（オーナーの確認 9）
    const reply = await chat(
      body.messages,
      body.sessionKey,
      loadOpenClawConfig(),
      fetch,
      undefined,
      req.signal,
    );
    return Response.json({ reply });
  } catch (e) {
    // 止めたときは失敗ではない。返す先はもういないので、本文のない 499（クライアントが切った）にする
    if (req.signal.aborted) return new Response(null, { status: 499 });
    const status = e instanceof OpenClawError ? 502 : 500;
    return Response.json({ error: e instanceof Error ? e.message : '不明なエラー' }, { status });
  }
}
