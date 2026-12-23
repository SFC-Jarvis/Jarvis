import { listApprovals, toolsBaseUrl, toolsResponse } from '@/lib/tools-api';

// GET /api/approvals -> 承認待ちの一覧（tools の GET /approvals をそのまま返す）。
// tools は外のサイトの Origin を断るので、ブラウザからは直接呼ばず、ここを通す
export const dynamic = 'force-dynamic';

export async function GET() {
  if (process.env.JARVIS_MOCK === '1') return Response.json({ items: [] });
  return toolsResponse(listApprovals(toolsBaseUrl()));
}
