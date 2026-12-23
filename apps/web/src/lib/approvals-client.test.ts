import { createApprovalsClient } from './approvals-client';

describe('approvals-client（画面から承認の口を呼ぶ）', () => {
  it('承認待ちの一覧を取る', async () => {
    const fetchFn = vi.fn().mockResolvedValue(Response.json({ items: [{ id: 1 }] }));
    await expect(createApprovalsClient(fetchFn).list()).resolves.toEqual([{ id: 1 }]);
    expect(fetchFn).toHaveBeenCalledWith('/api/approvals', { cache: 'no-store' });
  });

  it('一覧が取れなければエラーを投げる', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('', { status: 503 }));
    await expect(createApprovalsClient(fetchFn).list()).rejects.toThrow('503');
  });

  it('承認すると、実行した後の文を返す', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(Response.json({ status: 'done', summary: '追加しました。' }));
    await expect(createApprovalsClient(fetchFn).approve(7)).resolves.toEqual({
      ok: true,
      text: '追加しました。',
    });
    expect(fetchFn).toHaveBeenCalledWith('/api/approvals/7/approve', { method: 'POST' });
  });

  it('却下すると「取りやめました」を返す', async () => {
    const fetchFn = vi.fn().mockResolvedValue(Response.json({ status: 'rejected' }));
    await expect(createApprovalsClient(fetchFn).reject(7)).resolves.toEqual({
      ok: true,
      text: '取りやめました。',
    });
    expect(fetchFn).toHaveBeenCalledWith('/api/approvals/7/reject', { method: 'POST' });
  });

  it('失敗したら tools の文を返す', async () => {
    const body = { code: 'conflict', message: '期限が切れました。' };
    const fetchFn = vi.fn().mockResolvedValue(Response.json(body, { status: 409 }));
    await expect(createApprovalsClient(fetchFn).approve(7)).resolves.toEqual({
      ok: false,
      text: '期限が切れました。',
    });
  });

  it('画面のサーバーにつながらなければ決まった文を返す', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    await expect(createApprovalsClient(fetchFn).reject(7)).resolves.toEqual({
      ok: false,
      text: '画面のサーバーにつながりませんでした。もう一度お試しください。',
    });
  });
});
