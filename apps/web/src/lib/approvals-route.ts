/** /api/approvals/[id]/approve・reject の共通の処理（Route Handler から呼ぶ。サーバー専用） */
import { toolsBaseUrl, toolsResponse } from './tools-api';

const notFound = () =>
  Response.json(
    { code: 'not_found', message: 'この確認は見つかりませんでした。' },
    { status: 404 },
  );

export async function resolveApproval(
  rawId: string,
  call: (baseUrl: string, id: number) => Promise<unknown>,
): Promise<Response> {
  if (!/^\d+$/.test(rawId)) return notFound();
  if (process.env.JARVIS_MOCK === '1') return notFound();
  return toolsResponse(call(toolsBaseUrl(), Number(rawId)));
}
