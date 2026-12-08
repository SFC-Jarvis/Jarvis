import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SetupStatus } from '@/lib/ai-setup';
import { AppShell } from './AppShell';

const base: SetupStatus = {
  ready: true,
  gemini: { linked: true, via: 'keychain' },
  ollama: { linked: false, reason: 'unreachable' },
  active: 'google',
  switchedTo: null,
  previewGuide: false,
};

describe('AppShell', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => vi.restoreAllMocks());

  it('AI がつながっていれば、タイトル・コア・会話の記録・入力欄を表示する', async () => {
    render(<AppShell loadStatus={async () => base} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'JARVIS' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /JARVIS のコア/ })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: '会話の記録' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'メッセージ' })).toBeInTheDocument();
  });

  it('ヘッダーの設定ボタンはメニューを出し、「AI 接続手順書」で同じ案内を閉じられる形で開く', async () => {
    render(<AppShell loadStatus={async () => base} />);
    await userEvent.click(await screen.findByRole('button', { name: '設定' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: /AI 接続手順書/ }));
    expect(await screen.findByRole('button', { name: '案内を閉じる' })).toBeInTheDocument();
  });

  it('AI がつながっていなければ、入力欄の代わりに設定の案内を出す', async () => {
    render(
      <AppShell
        guides={{ gemini: '# キーを作る', ollama: '' }}
        loadStatus={async () => ({ ...base, ready: false, gemini: { linked: false, via: null } })}
      />,
    );
    expect(await screen.findByRole('dialog', { name: 'JARVIS を使う準備' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'メッセージ' })).not.toBeInTheDocument();
  });
});
