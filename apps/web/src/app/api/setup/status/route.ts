import { defaultDeps, mockStatus, setupConfig, statusCache } from '@/lib/ai-setup';

// GET /api/setup/status[?refresh=1] -> SetupStatus（contracts/ai-setup.md）
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const config = setupConfig();
  if (config.mock) return Response.json(mockStatus(config));
  const refresh = new URL(req.url).searchParams.get('refresh') === '1';
  return Response.json(await statusCache.get(defaultDeps(), refresh));
}
