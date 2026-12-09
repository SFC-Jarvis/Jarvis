import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SetupStatus } from '@/lib/ai-setup';
import { NO_GUIDES } from './SetupDialog';
import { SetupGate } from './SetupGate';

const notReady: SetupStatus = {
  ready: false,
  gemini: { linked: false, via: null },
  ollama: { linked: false, reason: 'unreachable' },
  active: 'google',
  model: 'google/gemini-3.5-flash-lite',
  switchedTo: null,
};
const ready: SetupStatus = { ...notReady, ready: true, gemini: { linked: true, via: 'keychain' } };

const chat = <button type="button">チャットのボタン</button>;
const chatButton = () => screen.queryByRole('button', { name: 'チャットのボタン' });

describe('SetupGate', () => {
  it('最初に確かめている間は、チャットを出さず、背景と輪の上に確かめ中の文だけを出す（カードにしない）', () => {
    render(
      <SetupGate guides={NO_GUIDES} loadStatus={() => new Promise(() => {})}>
        {chat}
      </SetupGate>,
    );
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('AI の接続を確かめています…');
    expect(status).not.toHaveClass('jv-glass');
    expect(status.closest('.jv-backdrop')).not.toBeNull();
    expect(screen.queryByText('チャットのボタン')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Gemini か Ollama がつながっていれば、チャットをそのまま出す', async () => {
    render(
      <SetupGate guides={NO_GUIDES} loadStatus={async () => ready}>
        {chat}
      </SetupGate>,
    );
    expect(await screen.findByRole('button', { name: 'チャットのボタン' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('どちらもつながっていなければ、ぼかしたチャットの上に閉じられない案内を出す', async () => {
    render(
      <SetupGate guides={NO_GUIDES} loadStatus={async () => notReady}>
        {chat}
      </SetupGate>,
    );
    expect(await screen.findByRole('dialog', { name: 'JARVIS を使う準備' })).toBeInTheDocument();
    expect(chatButton()).not.toBeInTheDocument();
    expect(screen.getByText('チャットのボタン')).toBeInTheDocument(); // 後ろに見えている
    expect(screen.queryByRole('button', { name: '案内を閉じる' })).not.toBeInTheDocument();
  });

  it('Ollama だけでもつながっていれば、起動したときに案内を出さない（開発者の PC でも同じ）', async () => {
    render(
      <SetupGate
        guides={NO_GUIDES}
        loadStatus={async () => ({
          ...notReady,
          ready: true,
          ollama: { linked: true, reason: null },
          active: 'ollama',
        })}
      >
        {chat}
      </SetupGate>,
    );
    expect(await screen.findByRole('button', { name: 'チャットのボタン' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('使える方に切り替えたときは、1 行で知らせてチャットを出す', async () => {
    render(
      <SetupGate
        guides={NO_GUIDES}
        loadStatus={async () => ({
          ...ready,
          gemini: { linked: false, via: null },
          ollama: { linked: true, reason: null },
          active: 'ollama',
          switchedTo: 'ollama',
        })}
      >
        {chat}
      </SetupGate>,
    );
    expect(await screen.findByText(/Ollama（PC の中の AI）で話します/)).toHaveAttribute(
      'role',
      'status',
    );
    expect(chatButton()).toBeInTheDocument();
  });

  it('「接続を確かめ直す」で判定し直し、つながればチャットになる', async () => {
    const loadStatus = vi.fn().mockResolvedValueOnce(notReady).mockResolvedValueOnce(ready);
    render(
      <SetupGate guides={NO_GUIDES} loadStatus={loadStatus}>
        {chat}
      </SetupGate>,
    );
    await userEvent.click(await screen.findByRole('tab', { name: 'Ollama（PC の中）' }));
    await userEvent.click(screen.getByRole('button', { name: '接続を確かめ直す' }));
    expect(await screen.findByRole('button', { name: 'チャットのボタン' })).toBeInTheDocument();
    expect(loadStatus).toHaveBeenLastCalledWith(true);
  });

  it('手順書のボタンから開くと確かめ直し、つながっていれば閉じられる', async () => {
    const loadStatus = vi.fn().mockResolvedValue(ready);
    render(
      <SetupGate guides={NO_GUIDES} loadStatus={loadStatus}>
        {({ openSetup: open }) => (
          <button type="button" onClick={open}>
            AI の設定
          </button>
        )}
      </SetupGate>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'AI の設定' }));
    expect(await screen.findByRole('dialog', { name: 'JARVIS を使う準備' })).toBeInTheDocument();
    expect(loadStatus).toHaveBeenLastCalledWith(true);
    await userEvent.click(screen.getByRole('button', { name: 'チャットへ進む' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('手順書から開いたときの確かめ直しは、回る印と「確かめています…」を出さない（GPU を使い続けない）', async () => {
    let resolve: (s: SetupStatus) => void = () => {};
    const loadStatus = vi
      .fn()
      .mockResolvedValueOnce(ready)
      .mockImplementationOnce(() => new Promise<SetupStatus>((r) => (resolve = r)));
    render(
      <SetupGate guides={NO_GUIDES} loadStatus={loadStatus}>
        {({ openSetup: open }) => (
          <button type="button" onClick={open}>
            AI の設定
          </button>
        )}
      </SetupGate>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'AI の設定' }));
    await screen.findByRole('dialog', { name: 'JARVIS を使う準備' });
    expect(screen.queryByText('確かめています…')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '接続を確かめ直す' })).toBeEnabled();
    resolve(ready);
    await userEvent.click(screen.getByRole('button', { name: 'チャットへ進む' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('手順書のボタンから開いたとき、どの AI もつながらなくなっていれば閉じられない', async () => {
    const loadStatus = vi.fn().mockResolvedValueOnce(ready).mockResolvedValueOnce(notReady);
    render(
      <SetupGate guides={NO_GUIDES} loadStatus={loadStatus}>
        {({ openSetup: open }) => (
          <button type="button" onClick={open}>
            AI の設定
          </button>
        )}
      </SetupGate>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'AI の設定' }));
    expect(await screen.findByText(/1 つつなぐと、会話を始められます/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '案内を閉じる' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'チャットへ進む' })).not.toBeInTheDocument();
  });

  it('確かめられなかったら、理由と「もう一度確かめる」を出す', async () => {
    render(
      <SetupGate
        guides={NO_GUIDES}
        loadStatus={async () => {
          throw new Error('状態を確かめられませんでした（500）');
        }}
      >
        {chat}
      </SetupGate>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('500');
    expect(screen.getByRole('button', { name: 'もう一度確かめる' })).toBeInTheDocument();
    expect(screen.queryByText('チャットのボタン')).not.toBeInTheDocument();
  });

  it('確かめられなかったあと「もう一度確かめる」で、つながればチャットになる', async () => {
    const loadStatus = vi
      .fn()
      .mockRejectedValueOnce(new Error('状態を確かめられませんでした（500）'))
      .mockResolvedValueOnce(ready);
    render(
      <SetupGate guides={NO_GUIDES} loadStatus={loadStatus}>
        {chat}
      </SetupGate>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'もう一度確かめる' }));
    expect(await screen.findByRole('button', { name: 'チャットのボタン' })).toBeInTheDocument();
    expect(loadStatus).toHaveBeenLastCalledWith(true);
  });
});
