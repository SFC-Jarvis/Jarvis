import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SetupStatus } from '@/lib/ai-setup';
import { ModelSwitchDialog } from './ModelSwitchDialog';

const both: SetupStatus = {
  ready: true,
  gemini: { linked: true, via: 'keychain' },
  ollama: { linked: true, reason: null },
  active: 'ollama',
  model: 'ollama/qwen3.5:9b',
  switchedTo: null,
};

function setup(switchTo = vi.fn()) {
  const onSwitched = vi.fn();
  const onClose = vi.fn();
  render(
    <ModelSwitchDialog
      status={both}
      switchTo={switchTo}
      onSwitched={onSwitched}
      onClose={onClose}
    />,
  );
  return { onSwitched, onClose, switchTo };
}

describe('ModelSwitchDialog', () => {
  it('それぞれの AI の良いところと気をつけることを出し、使っている方に印を付ける', () => {
    setup();
    const ollama = screen.getByRole('radio', { name: 'Ollama' });
    expect(ollama).toHaveAttribute('aria-checked', 'true');
    expect(ollama).toHaveTextContent('使用中');
    expect(ollama).toHaveTextContent('会話が PC の外に出ない');
    const gemini = screen.getByRole('radio', { name: 'Gemini' });
    expect(gemini).toHaveTextContent('答えの質が高く、速い');
    expect(gemini).toHaveTextContent('会話の内容が Google に送られる');
  });

  it('いま使っている AI のままでは、切り替えるボタンを押せない', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Ollama に切り替える' })).toBeDisabled();
  });

  it('切り替えに失敗したら理由を出し、閉じない', async () => {
    const { onSwitched } = setup(
      vi.fn().mockResolvedValue({ ok: false, message: '切り替えられませんでした' }),
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Gemini' }));
    await userEvent.click(screen.getByRole('button', { name: 'Gemini に切り替える' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('切り替えられませんでした');
    expect(onSwitched).not.toHaveBeenCalled();
  });

  it('✕・Esc で閉じる。「やめる」のボタンは置かない（✕ と同じなので）', async () => {
    const { onClose } = setup();
    expect(screen.queryByRole('button', { name: 'やめる' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '閉じる' }));
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
