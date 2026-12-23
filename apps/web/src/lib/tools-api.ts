/**
 * services/tools の HTTP API クライアント。
 * 型は contracts/tools-api.json から自動生成（pnpm gen:contracts）。手で型を書かないこと。
 */
import type { components } from './generated/tools-api';

export type Health = components['schemas']['Health'];

export function toolsBaseUrl(env: Record<string, string | undefined> = process.env): string {
  return `http://127.0.0.1:${env.JARVIS_TOOLS_PORT ?? '8700'}`;
}

export async function getHealth(baseUrl: string, fetchFn: typeof fetch = fetch): Promise<Health> {
  const res = await fetchFn(`${baseUrl}/health`);
  if (!res.ok) throw new Error(`tools API が ${res.status} を返しました`);
  return (await res.json()) as Health;
}

// ---- 承認（DT-6-1。contracts/tools-api.json の /approvals） ----

export type PendingAction = components['schemas']['PendingAction'];
export type ApprovalList = components['schemas']['ApprovalList'];
export type ApprovalResult = components['schemas']['ApprovalResult'];
export type ErrorBody = components['schemas']['ErrorBody'];

/** tools が失敗を返したとき。body.message は利用者に見せてよい日本語 */
export class ToolsApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: ErrorBody,
  ) {
    super(`tools API が ${status} を返しました（${body.code}）`);
  }
}

const isErrorBody = (v: unknown): v is ErrorBody =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as Record<string, unknown>).code === 'string' &&
  typeof (v as Record<string, unknown>).message === 'string';

async function callTools<T>(url: string, init: RequestInit, fetchFn: typeof fetch): Promise<T> {
  let res: Response;
  try {
    res = await fetchFn(url, init);
  } catch {
    throw new ToolsApiError(503, {
      code: 'unavailable',
      message:
        'タスクの道具（tools）につながりませんでした。少し待ってから、もう一度お試しください。',
    });
  }
  if (res.ok) return (await res.json()) as T;
  const body: unknown = await res.json().catch(() => null);
  throw new ToolsApiError(
    res.status,
    isErrorBody(body)
      ? body
      : { code: 'error', message: `確認の処理に失敗しました（${res.status}）` },
  );
}

export function listApprovals(baseUrl: string, fetchFn: typeof fetch = fetch) {
  return callTools<ApprovalList>(`${baseUrl}/approvals`, { cache: 'no-store' }, fetchFn);
}

export function approveAction(baseUrl: string, id: number, fetchFn: typeof fetch = fetch) {
  return callTools<ApprovalResult>(
    `${baseUrl}/approvals/${id}/approve`,
    { method: 'POST' },
    fetchFn,
  );
}

export function rejectAction(baseUrl: string, id: number, fetchFn: typeof fetch = fetch) {
  return callTools<PendingAction>(`${baseUrl}/approvals/${id}/reject`, { method: 'POST' }, fetchFn);
}

/** Route Handler 用。成功は 200 の JSON、ToolsApiError はその状態と本文にする（ほかの例外は投げ直す） */
export async function toolsResponse(result: Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await result);
  } catch (e) {
    if (e instanceof ToolsApiError) return Response.json(e.body, { status: e.status });
    throw e;
  }
}
