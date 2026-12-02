import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Composer } from './Composer';
import type { VoiceState } from './useVoiceChat';

type HarnessProps = {
  onSend: (text: string) => void;
  busy?: boolean;
  voiceState?: VoiceState;
  partial?: string;
  onMic?: () => void;
  clock?: () => number;
};

function Harness({
  onSend,
  busy = false,
  voiceState = 'off',
  partial,
  onMic = () => {},
  clock,
}: HarnessProps) {
  const [value, setValue] = useState('');
  return (
    <Composer
      value={value}
      onChange={setValue}
      onSend={onSend}
      busy={busy}
      voiceState={voiceState}
      partial={partial}
      onMic={onMic}
      clock={clock}
    />
  );
}

const box = () => screen.getByRole('textbox', { name: 'メッセージ' });

describe('Composer', () => {
  it('Enter で送り、入力欄が空になる', async () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    await userEvent.type(box(), 'こんにちは{Enter}');
    expect(onSend).toHaveBeenCalledWith('こんにちは');
    expect(box()).toHaveValue('');
  });

  it('送信ボタンでも送れる。前後の空白は取る', async () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    await userEvent.type(box(), '  予定は？ ');
    await userEvent.click(screen.getByRole('button', { name: '送信' }));
    expect(onSend).toHaveBeenCalledWith('予定は？');
  });

  it('送信ボタンには「送信（Enter）」の説明が付く', () => {
    render(<Harness onSend={vi.fn()} />);
    expect(screen.getByRole('button', { name: '送信' })).toHaveAccessibleDescription(
      '送信（Enter）',
    );
  });

  it('Shift+Enter では送らずに改行する', async () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    await userEvent.type(box(), '1 行目{Shift>}{Enter}{/Shift}2 行目');
    expect(onSend).not.toHaveBeenCalled();
    expect(box()).toHaveValue('1 行目\n2 行目');
  });

  it('日本語の変換中の Enter では送らない', async () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    await userEvent.type(box(), 'よてい');
    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(box(), { key: 'Enter', keyCode: 229 });
    expect(onSend).not.toHaveBeenCalled();
  });

  it('空白だけのときは送信ボタンを押せない', async () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    await userEvent.type(box(), '   {Enter}');
    expect(screen.getByRole('button', { name: '送信' })).toBeDisabled();
    expect(onSend).not.toHaveBeenCalled();
  });

  it('送信中は送れない', async () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} busy />);
    await userEvent.type(box(), 'もう一回{Enter}');
    expect(screen.getByRole('button', { name: '送信' })).toBeDisabled();
    expect(onSend).not.toHaveBeenCalled();
  });

  describe('マイクボタン', () => {
    it('待機中はマイクの形で「話す」と出し、押すと onMic が呼ばれる', async () => {
      const onMic = vi.fn();
      render(<Harness onSend={vi.fn()} onMic={onMic} />);
      const mic = screen.getByRole('button', { name: '録音を開始' });
      expect(mic).toHaveAttribute('aria-pressed', 'false');
      expect(mic).toHaveAccessibleDescription('押して話しかける');
      expect(screen.getByText('話す')).toBeInTheDocument();
      await userEvent.click(mic);
      expect(onMic).toHaveBeenCalledTimes(1);
    });

    it('録音中は「録音を停止」になり、押された状態で ■ と「止める 0:00」を出す', () => {
      render(<Harness onSend={vi.fn()} voiceState="listening" />);
      const mic = screen.getByRole('button', { name: '録音を停止' });
      expect(mic).toHaveAttribute('aria-pressed', 'true');
      expect(mic.querySelector('rect[fill="currentColor"]')).not.toBeNull();
      expect(screen.getByText('止める 0:00')).toBeInTheDocument();
    });

    it('録音中の経過時間は、録音を始めた時刻から 1 秒ごとに進む', () => {
      vi.useFakeTimers();
      try {
        let t = 10_000;
        render(<Harness onSend={vi.fn()} voiceState="listening" clock={() => t} />);
        act(() => {
          t += 5_000;
          vi.advanceTimersByTime(5_000);
        });
        expect(screen.getByText('止める 0:05')).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it('マイクのアイコンが点滅しない（animate-pulse を使わない）', () => {
      render(<Harness onSend={vi.fn()} voiceState="listening" />);
      expect(screen.getByRole('button', { name: '録音を停止' })).not.toHaveClass('animate-pulse');
    });

    it('返答を待つ間はマイクも押せず、「考え中」と出す', () => {
      render(<Harness onSend={vi.fn()} busy />);
      expect(screen.getByRole('button', { name: '録音を開始' })).toBeDisabled();
      expect(screen.getByText('考え中')).toBeInTheDocument();
    });

    it('声の返答を待つ間もマイクを押せない', () => {
      render(<Harness onSend={vi.fn()} voiceState="waiting" />);
      expect(screen.getByRole('button', { name: '録音を開始' })).toBeDisabled();
    });

    it('読み上げ中は ■ で止めて聞き取りに切り替えられる', async () => {
      const onMic = vi.fn();
      render(<Harness onSend={vi.fn()} voiceState="speaking" busy onMic={onMic} />);
      const mic = screen.getByRole('button', { name: '読み上げを止めて話す' });
      expect(mic).toBeEnabled();
      expect(screen.getByText('止めて話す')).toBeInTheDocument();
      await userEvent.click(mic);
      expect(onMic).toHaveBeenCalledTimes(1);
    });
  });

  it('文字起こしの途中経過は入力欄の上に出し、打ちかけの文は上書きしない', async () => {
    const { rerender } = render(<Harness onSend={vi.fn()} />);
    await userEvent.type(box(), 'メモ');
    rerender(<Harness onSend={vi.fn()} voiceState="listening" partial="今日の" />);
    expect(box()).toHaveValue('メモ');
    expect(screen.getByText('今日の')).toBeInTheDocument();
    expect(screen.getByText('聞き取り中')).toBeInTheDocument();
  });
});
