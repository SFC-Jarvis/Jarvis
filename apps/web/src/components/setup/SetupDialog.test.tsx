import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SetupStatus } from '@/lib/ai-setup';
import { SetupDialog } from './SetupDialog';

const status: SetupStatus = {
  ready: false,
  gemini: { linked: false, via: null },
  ollama: { linked: false, reason: 'model_missing' },
  active: null,
  switchedTo: null,
  previewGuide: false,
};
const KEY = 'AQ.test_key-0123456789abcdefghijklmnopqrstuvwxyzABCD';
const guide = `# キーを作って貼る

## 1. AI Studio を開く
ログインする

![画像](images/01.png)

## 2. キーを作る
**Create API key** を押す

> キーは人に見せない

## うまくいかないとき
- 作り直す`;
const ollamaGuide = `# Ollama をつなぐ

PC の外に出ません。

## 1. Ollama を入れる
アプリを起動する

## 2. モデルを取る
\`ollama pull qwen3.5:9b\` を実行する

> モデルを取り終えてから設定する

## うまくいかないとき
- アプリを起動し直す`;

function setup(props: Partial<Parameters<typeof SetupDialog>[0]> = {}) {
  const onReady = vi.fn();
  const saveKey = vi.fn();
  render(
    <SetupDialog
      status={status}
      guides={{ gemini: guide, ollama: ollamaGuide }}
      onReady={onReady}
      onRecheck={vi.fn()}
      checking={false}
      saveKey={saveKey}
      {...props}
    />,
  );
  return { onReady, saveKey };
}

describe('SetupDialog', () => {
  it('ポップアップとして、手順を短いカードで出す（画像と「うまくいかないとき」は出さない）', () => {
    setup();
    expect(screen.getByRole('dialog', { name: 'JARVIS を使う準備' })).toBeInTheDocument();
    expect(screen.getByText('AI Studio を開く')).toBeInTheDocument();
    expect(screen.getByText('キーを作る')).toBeInTheDocument();
    expect(screen.getByText('キーは人に見せない')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByText('作り直す')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '画像つきの手順' })).not.toBeInTheDocument();
  });

  it('「画像つきの手順」は同じ画面のモーダルで開き、Esc で手順だけを閉じる', async () => {
    const onClose = vi.fn();
    setup({ status: { ...status, ready: true }, onClose });
    await userEvent.click(screen.getByRole('button', { name: '画像つきの手順' }));
    const modal = screen.getByRole('dialog', { name: '画像つきの手順' });
    expect(modal).toHaveTextContent('作り直す');
    expect(screen.getByRole('img', { name: '画像' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: '画像つきの手順' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: '画像つきの手順' }));
    await userEvent.click(screen.getByRole('button', { name: '案内に戻る' }));
    expect(screen.getByRole('dialog', { name: 'JARVIS を使う準備' })).toBeInTheDocument();
  });

  it('キーが保存済みなら「置き換える」だけを出し、消すボタンは出さない', () => {
    setup({
      status: {
        ...status,
        ready: true,
        gemini: { linked: true, via: 'keychain' },
        active: 'google',
      },
      onClose: vi.fn(),
    });
    expect(screen.getByText(/保存済みのキーがあります（OS の保管庫）/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '置き換える' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /消す|削除|外す/ })).not.toBeInTheDocument();
    expect(screen.getByText('Gemini: 使用中')).toBeInTheDocument();
    expect(screen.getByText('Ollama: 未設定')).toBeInTheDocument();
  });

  it('Ollama だけつながっていれば、Ollama のタブから開く', () => {
    setup({
      status: { ...status, ready: true, ollama: { linked: true, reason: null }, active: 'ollama' },
    });
    expect(screen.getByRole('tab', { name: 'Ollama（PC の中）' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('つながっています')).toBeInTheDocument();
  });

  it('つながっていないときは閉じられない', () => {
    setup();
    expect(screen.queryByRole('button', { name: '案内を閉じる' })).not.toBeInTheDocument();
  });

  it('つながっているとき（開発者の PC）は、閉じてチャットへ進める', async () => {
    const onClose = vi.fn();
    setup({ status: { ...status, ready: true, previewGuide: true }, onClose });
    await userEvent.click(screen.getByRole('button', { name: 'チャットへ進む' }));
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('Ollama のタブは Gemini と同じ形の手順のカードで、つながらない理由と詳しい手順を出す', async () => {
    setup();
    await userEvent.click(screen.getByRole('tab', { name: 'Ollama（PC の中）' }));
    expect(screen.getByText('Ollama を入れる')).toBeInTheDocument();
    expect(screen.getByText('モデルを取る')).toBeInTheDocument();
    expect(screen.getByText('PC の外に出ません。')).toBeInTheDocument();
    expect(screen.getByText('モデルを取り終えてから設定する')).toBeInTheDocument();
    expect(screen.queryByText('アプリを起動し直す')).not.toBeInTheDocument();
    expect(screen.queryByText(/README/)).not.toBeInTheDocument();
    expect(screen.getByText('Ollama は動いていますが、モデルがありません')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '詳しい手順' }));
    expect(screen.getByRole('dialog', { name: '詳しい手順' })).toHaveTextContent(
      'アプリを起動し直す',
    );
  });

  it('接続を確かめ直すボタンは、状態の印の横にあり、どちらのタブでも押せる', async () => {
    const onRecheck = vi.fn();
    setup({ onRecheck });
    await userEvent.click(screen.getByRole('button', { name: '接続を確かめ直す' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Ollama（PC の中）' }));
    await userEvent.click(screen.getByRole('button', { name: '接続を確かめ直す' }));
    expect(onRecheck).toHaveBeenCalledTimes(2);
  });

  it('確かめている間は、確かめ直すボタンを押せない', () => {
    setup({ checking: true });
    expect(screen.getByRole('button', { name: '接続を確かめ直す' })).toBeDisabled();
  });

  it('キーは伏せ字で、同意するまで保存できない', async () => {
    setup();
    const input = screen.getByLabelText('Gemini の API キー');
    expect(input).toHaveAttribute('type', 'password');
    await userEvent.type(input, KEY);
    expect(screen.getByRole('button', { name: '保存してはじめる' })).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByRole('button', { name: '保存してはじめる' })).toBeEnabled();
  });

  it('保存できたら新しい状態を渡し、断られたら理由を出す', async () => {
    const saved = { ...status, ready: true };
    const saveKey = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, message: 'Google がこのキーを受け付けませんでした' })
      .mockResolvedValueOnce({ ok: true, status: saved });
    const { onReady } = setup({ saveKey });
    await userEvent.type(screen.getByLabelText('Gemini の API キー'), KEY);
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: '保存してはじめる' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('受け付けませんでした');
    await userEvent.click(screen.getByRole('button', { name: '保存してはじめる' }));
    expect(saveKey).toHaveBeenLastCalledWith(KEY, true);
    expect(onReady).toHaveBeenCalledWith(saved);
  });
});
