import {
  approveAction,
  getHealth,
  listApprovals,
  rejectAction,
  ToolsApiError,
  toolsBaseUrl,
  toolsResponse,
} from './tools-api';

describe('tools-api', () => {
  it('ポートを環境変数から決める', () => {
    expect(toolsBaseUrl({})).toBe('http://127.0.0.1:8700');
    expect(toolsBaseUrl({ JARVIS_TOOLS_PORT: '9000' })).toBe('http://127.0.0.1:9000');
  });

  it('health を返す', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(Response.json({ status: 'ok', version: '0.1.0' }, { status: 200 }));
    await expect(getHealth('http://t', fetchFn)).resolves.toEqual({
      status: 'ok',
      version: '0.1.0',
    });
    expect(fetchFn).toHaveBeenCalledWith('http://t/health');
  });

  it('エラーを投げる', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('', { status: 500 }));
    await expect(getHealth('http://t', fetchFn)).rejects.toThrow('500');
  });
});

const pending = {
  id: 7,
  action: 'add_task' as const,
  payload: { title: 'レポート' },
  summary: '「レポート」を明日の締切で追加します。',
  status: 'pending' as const,
  created_at: '2026-12-24T09:00:00',
  expires_at: '2026-12-24T09:10:00',
  resolved_at: null,
  result: null,
};

describe('tools-api の承認', () => {
  it('承認待ちの一覧を取る', async () => {
    const fetchFn = vi.fn().mockResolvedValue(Response.json({ items: [pending] }));
    await expect(listApprovals('http://t', fetchFn)).resolves.toEqual({ items: [pending] });
    expect(fetchFn).toHaveBeenCalledWith('http://t/approvals', { cache: 'no-store' });
  });

  it('承認は POST /approvals/{id}/approve', async () => {
    const done = {
      status: 'done',
      summary: '「レポート」を追加しました。',
      pending_id: 7,
      item: {},
    };
    const fetchFn = vi.fn().mockResolvedValue(Response.json(done));
    await expect(approveAction('http://t', 7, fetchFn)).resolves.toEqual(done);
    expect(fetchFn).toHaveBeenCalledWith('http://t/approvals/7/approve', { method: 'POST' });
  });

  it('却下は POST /approvals/{id}/reject', async () => {
    const fetchFn = vi.fn().mockResolvedValue(Response.json({ ...pending, status: 'rejected' }));
    await expect(rejectAction('http://t', 7, fetchFn)).resolves.toMatchObject({
      status: 'rejected',
    });
    expect(fetchFn).toHaveBeenCalledWith('http://t/approvals/7/reject', { method: 'POST' });
  });

  it('期限切れ（409）は、tools の日本語の文をそのまま持ったエラーになる', async () => {
    const body = {
      code: 'conflict',
      message: 'この確認は期限が切れました。もう一度頼んでください。',
    };
    const fetchFn = vi.fn().mockResolvedValue(Response.json(body, { status: 409 }));
    const err = await approveAction('http://t', 7, fetchFn).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ToolsApiError);
    expect(err).toMatchObject({ status: 409, body });
  });

  it('エラーの形でない返事（422 など）は、決まった文にする', async () => {
    const fetchFn = vi.fn().mockResolvedValue(Response.json({ detail: [] }, { status: 422 }));
    await expect(rejectAction('http://t', 7, fetchFn)).rejects.toMatchObject({
      status: 422,
      body: { code: 'error', message: '確認の処理に失敗しました（422）' },
    });
  });

  it('tools につながらなければ 503 のエラーにする', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    await expect(listApprovals('http://t', fetchFn)).rejects.toMatchObject({
      status: 503,
      body: { code: 'unavailable' },
    });
  });

  it('toolsResponse はエラーをその状態と本文の Response にする', async () => {
    const ok = await toolsResponse(Promise.resolve({ items: [] }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ items: [] });
    const body = { code: 'not_found', message: '見つかりませんでした。' };
    const ng = await toolsResponse(Promise.reject(new ToolsApiError(404, body)));
    expect(ng.status).toBe(404);
    expect(await ng.json()).toEqual(body);
  });
});
