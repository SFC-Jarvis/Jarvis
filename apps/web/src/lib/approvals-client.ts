/**
 * 画面（ブラウザ）から、承認待ちの一覧・承認・却下を呼ぶ（/api/approvals を通して tools へ）。
 * 失敗の文は tools の日本語をそのまま使う
 */
import type { ApprovalResult, ErrorBody, PendingAction } from './tools-api';

/** 承認・却下の結果。text は画面に出す 1 文 */
export type ApprovalOutcome = { ok: true; text: string } | { ok: false; text: string };

export type ApprovalsClient = {
  list: () => Promise<PendingAction[]>;
  approve: (id: number) => Promise<ApprovalOutcome>;
  reject: (id: number) => Promise<ApprovalOutcome>;
};

const OFFLINE = '画面のサーバーにつながりませんでした。もう一度お試しください。';

async function resolve(
  url: string,
  fetchFn: typeof fetch,
  okText: (body: unknown) => string,
): Promise<ApprovalOutcome> {
  try {
    const res = await fetchFn(url, { method: 'POST' });
    const body: unknown = await res.json().catch(() => null);
    if (res.ok) return { ok: true, text: okText(body) };
    const message = (body as Partial<ErrorBody> | null)?.message;
    return { ok: false, text: message ?? `確認の処理に失敗しました（${res.status}）` };
  } catch {
    return { ok: false, text: OFFLINE };
  }
}

export function createApprovalsClient(fetchFn: typeof fetch = fetch): ApprovalsClient {
  return {
    list: async () => {
      const res = await fetchFn('/api/approvals', { cache: 'no-store' });
      if (!res.ok) throw new Error(`承認待ちを取れませんでした（${res.status}）`);
      return ((await res.json()) as { items: PendingAction[] }).items;
    },
    approve: (id) =>
      resolve(`/api/approvals/${id}/approve`, fetchFn, (b) => (b as ApprovalResult).summary),
    reject: (id) => resolve(`/api/approvals/${id}/reject`, fetchFn, () => '取りやめました。'),
  };
}
