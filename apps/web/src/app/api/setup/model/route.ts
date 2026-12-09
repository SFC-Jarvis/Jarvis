import {
  defaultDeps,
  isAllowedOrigin,
  setupConfig,
  statusCache,
  switchModel,
} from '@/lib/ai-setup';

// POST /api/setup/model { provider: 'google' | 'ollama' } -> SetupStatus（contracts/ai-setup.md）
// 利用者が、つながっている AI のうちどれを使うかを選ぶ
export async function POST(req: Request) {
  if (!isAllowedOrigin(req)) {
    return Response.json(
      { code: 'forbidden', message: 'この画面からの操作ではありません' },
      { status: 403 },
    );
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(
      { code: 'invalid_provider', message: '切り替える AI を選んでください' },
      { status: 400 },
    );
  }
  if (setupConfig().mock) {
    // モックではどの AI もつながっていない（OpenClaw に問い合わせない）
    return Response.json(
      { code: 'not_linked', message: 'モックでは AI を切り替えられません' },
      { status: 409 },
    );
  }
  const result = await switchModel(body, defaultDeps(), statusCache);
  return Response.json(result.body, { status: result.status });
}
