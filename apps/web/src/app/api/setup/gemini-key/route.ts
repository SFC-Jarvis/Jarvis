import {
  defaultDeps,
  isAllowedOrigin,
  mockStatus,
  saveGeminiKey,
  setupConfig,
  statusCache,
} from '@/lib/ai-setup';

// POST /api/setup/gemini-key { key, consentFreeTier } -> SetupStatus（contracts/ai-setup.md）
// キーは受け取るだけで、返事にもログにも出さない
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
      { code: 'invalid_key', message: 'キーの形が違います。全体を貼り付けたか確かめてください' },
      { status: 400 },
    );
  }
  const config = setupConfig();
  const deps = config.mock
    ? // モックでは保存せず、確かめと保存が成功したことにする
      {
        ...defaultDeps(),
        config,
        fetchFn: (async () => new Response('{}')) as typeof fetch,
        run: async () => '',
        writeConsent: async () => {},
      }
    : defaultDeps();
  const result = await saveGeminiKey(body, deps);
  if (config.mock && result.status === 200) {
    return Response.json({ ...mockStatus({ ...config, mockSetup: false }) });
  }
  statusCache.clear();
  return Response.json(result.body, { status: result.status });
}
