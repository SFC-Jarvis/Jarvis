import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ApprovalsClient } from '@/lib/approvals-client';
import type { PendingAction } from '@/lib/tools-api';
import { ApprovalCards } from './ApprovalCards';

const item = (id: number, summary: string): PendingAction => ({
  id,
  action: 'add_task',
  payload: {},
  summary,
  status: 'pending',
  created_at: '2026-12-24T09:00:00',
  expires_at: '2026-12-24T09:10:00',
  resolved_at: null,
  result: null,
});

const client = (over: Partial<ApprovalsClient> = {}): ApprovalsClient => ({
  list: vi.fn(async () => []),
  approve: vi.fn(async () => ({ ok: true as const, text: '「レポート」を追加しました。' })),
  reject: vi.fn(async () => ({ ok: true as const, text: '取りやめました。' })),
  ...over,
});

describe('ApprovalCards（承認カード）', () => {
  it('承認待ちがなければ何も出さない', () => {
    const { container } = render(<ApprovalCards items={[]} client={client()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('承認待ちごとに、要約と［承認］［却下］を出す', () => {
    render(
      <ApprovalCards
        items={[item(1, '「レポート」を追加します。'), item(2, '「買い物」を完了にします。')]}
        client={client()}
      />,
    );
    const cards = screen.getAllByRole('group', { name: /確認/ });
    expect(cards).toHaveLength(2);
    expect(screen.getByText('「レポート」を追加します。')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '承認: 「レポート」を追加します。' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '却下: 「買い物」を完了にします。' }),
    ).toBeInTheDocument();
  });

  it('［承認］を押すと承認を呼び、実行した後の文を出してボタンを消す', async () => {
    const c = client();
    render(<ApprovalCards items={[item(7, '「レポート」を追加します。')]} client={c} />);
    await userEvent.click(screen.getByRole('button', { name: /^承認/ }));
    expect(c.approve).toHaveBeenCalledWith(7);
    expect(await screen.findByRole('status')).toHaveTextContent('「レポート」を追加しました。');
    expect(screen.queryByRole('button', { name: /^承認/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^却下/ })).not.toBeInTheDocument();
  });

  it('［却下］を押すと却下を呼び、「取りやめました」を出す', async () => {
    const c = client();
    render(<ApprovalCards items={[item(7, '「レポート」を追加します。')]} client={c} />);
    await userEvent.click(screen.getByRole('button', { name: /^却下/ }));
    expect(c.reject).toHaveBeenCalledWith(7);
    expect(await screen.findByRole('status')).toHaveTextContent('取りやめました。');
  });

  it('失敗（期限切れなど）は、tools の文を警告として出す', async () => {
    const c = client({
      approve: vi.fn(async () => ({ ok: false as const, text: '期限が切れました。' })),
    });
    render(<ApprovalCards items={[item(7, '「レポート」を追加します。')]} client={c} />);
    await userEvent.click(screen.getByRole('button', { name: /^承認/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('期限が切れました。');
  });

  it('処理を待つ間はボタンを押せない（二重に送らない）', async () => {
    let finish: () => void = () => {};
    const c = client({
      approve: vi.fn(
        () =>
          new Promise<{ ok: true; text: string }>((res) => {
            finish = () => res({ ok: true, text: '済み' });
          }),
      ),
    });
    render(<ApprovalCards items={[item(7, '「レポート」を追加します。')]} client={c} />);
    await userEvent.click(screen.getByRole('button', { name: /^承認/ }));
    expect(screen.getByRole('button', { name: /^承認/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^却下/ })).toBeDisabled();
    finish();
    expect(await screen.findByRole('status')).toHaveTextContent('済み');
  });
});
