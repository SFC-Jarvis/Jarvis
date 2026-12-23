import { resolveApproval } from '@/lib/approvals-route';
import { approveAction } from '@/lib/tools-api';

// POST /api/approvals/[id]/approve -> 承認待ちを承認して実行する（tools の返事をそのまま返す）
export const dynamic = 'force-dynamic';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return resolveApproval(id, (baseUrl, n) => approveAction(baseUrl, n));
}
