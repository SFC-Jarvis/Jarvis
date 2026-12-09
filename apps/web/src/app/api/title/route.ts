import { makeTitle } from '@/lib/chat';
import { chat, loadOpenClawConfig, OpenClawError } from '@/lib/openclaw';
import { cleanTitle, TITLE_TIMEOUT_MS, titleMessages, titleSessionKey } from '@/lib/title';

// POST /api/title  { conversationId: string, text: string } -> { title: string }
// 最初の発言から会話の題名を作る（オーナーの確認 11）。会話とは別のセッションキーで OpenClaw に頼む
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { conversationId?: unknown; text?: unknown };
  const { conversationId, text } = body;
  if (typeof conversationId !== 'string' || typeof text !== 'string' || text.trim() === '') {
    return Response.json({ error: 'conversationId と text が必要です' }, { status: 400 });
  }
  const config = loadOpenClawConfig();
  // モックのときは AI を呼ばず、決まりで作った題名（仮の題名と同じ）を返す
  if (config.mock) return Response.json({ title: makeTitle(text) });

  // 画面が止めたとき、または時間切れ（TITLE_TIMEOUT_MS）になったら OpenClaw への通信も止める
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(TITLE_TIMEOUT_MS)]);
  try {
    const raw = await chat(
      titleMessages(text),
      titleSessionKey(conversationId),
      config,
      fetch,
      undefined,
      signal,
    );
    const title = cleanTitle(raw);
    if (title === null) return Response.json({ error: '題名が空でした' }, { status: 502 });
    return Response.json({ title });
  } catch (e) {
    if (req.signal.aborted) return new Response(null, { status: 499 });
    if (signal.aborted) return Response.json({ error: '時間切れ' }, { status: 504 });
    const status = e instanceof OpenClawError ? 502 : 500;
    return Response.json({ error: e instanceof Error ? e.message : '不明なエラー' }, { status });
  }
}
