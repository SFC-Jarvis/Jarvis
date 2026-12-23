import { resolveApproval } from '@/lib/approvals-route';
import { rejectAction } from '@/lib/tools-api';

// POST /api/approvals/[id]/reject -> 承認待ちを却下する（tools の返事をそのまま返す）
export const dynamic = 'force-dynamic';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return resolveApproval(id, (baseUrl, n) => rejectAction(baseUrl, n));
}
