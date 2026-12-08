import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SetupStatus } from '@/lib/ai-setup';
import { ModelChip } from './ModelChip';

const both: SetupStatus = {
  ready: true,
  gemini: { linked: true, via: 'keychain' },
  ollama: { linked: true, reason: null },
  active: 'google',
  model: 'google/gemini-3.5-flash-lite',
  switchedTo: null,
};
const geminiOnly: SetupStatus = { ...both, ollama: { linked: false, reason: 'unreachable' } };

function setup(status: SetupStatus, switchTo = vi.fn()) {
  const onStatus = vi.fn();
  const onOpenGuide = vi.fn();
  render(
    <div>
      <ModelChip
        status={status}
        onStatus={onStatus}
        onOpenGuide={onOpenGuide}
        switchTo={switchTo}
      />
      <p>外側</p>
    </div>,
  );
  return { onStatus, onOpenGuide, switchTo };
}

describe('ModelChip', () => {
  it('いま使っているモデルを読みやすい名前で出す', () => {
    setup(both);
    expect(
      screen.getByRole('button', { name: '使っている AI: Gemini 3.5 Flash Lite' }),
    ).toBeInTheDocument();
  });

  it('Ollama のときは「Ollama · モデル名」', () => {
    setup({ ...both, active: 'ollama', model: 'ollama/qwen3.5:9b' });
    expect(
      screen.getByRole('button', { name: '使っている AI: Ollama · qwen3.5:9b' }),
    ).toBeInTheDocument();
  });

  it('使っている AI が分からなければ出さない', () => {
    setup({ ...both, active: null, model: null });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('もう一方もつながっていれば、押すと切り替えのポップアップを開き、切り替えた状態を渡す', async () => {
    const next = { ...both, active: 'ollama' as const, model: 'ollama/qwen3.5:9b' };
    const { onStatus, switchTo } = setup(
      both,
      vi.fn().mockResolvedValue({ ok: true, status: next }),
    );
    const chip = screen.getByRole('button', { name: /使っている AI/ });
    expect(chip).toHaveAttribute('aria-haspopup', 'dialog');
    await userEvent.click(chip);
    expect(screen.getByRole('dialog', { name: '使う AI を選ぶ' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Ollama' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ollama に切り替える' }));
    expect(switchTo).toHaveBeenCalledWith('ollama');
    expect(onStatus).toHaveBeenCalledWith(next);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('もう一方がつながっていなければ、押すと札の下に手順書でつなぐよう知らせる（ポップアップは開かない）', async () => {
    const { onOpenGuide, switchTo } = setup(geminiOnly);
    await userEvent.click(screen.getByRole('button', { name: /使っている AI/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Ollama はまだつながっていません。切り替えるには、先に AI 接続手順書の手順でつないでください。',
    );
    await userEvent.click(screen.getByRole('button', { name: '手順書を開く' }));
    expect(onOpenGuide).toHaveBeenCalledTimes(1);
    expect(switchTo).not.toHaveBeenCalled();
  });

  it('知らせは外側を押すか Esc で閉じる', async () => {
    setup(geminiOnly);
    const chip = screen.getByRole('button', { name: /使っている AI/ });
    await userEvent.click(chip);
    await userEvent.click(screen.getByText('外側'));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await userEvent.click(chip);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
