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
  micLocked?: boolean;
  suggestion?: string;
  onDismissSuggestion?: () => void;
  history?: string[];
  stoppable?: boolean;
  onStop?: () => void;
  micProblem?: 'mic' | 'voice' | null;
};

function Harness({
  onSend,
  busy = false,
  voiceState = 'off',
  partial,
  onMic = () => {},
  clock,
  micLocked,
  suggestion,
  onDismissSuggestion,
  history,
  stoppable,
  onStop,
  micProblem,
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
      micLocked={micLocked}
      suggestion={suggestion}
      onDismissSuggestion={onDismissSuggestion}
      history={history}
      stoppable={stoppable}
      onStop={onStop}
      micProblem={micProblem}
    />
  );
}

const box = () => screen.getByRole('textbox', { name: 'メッセージ' });

describe('入力の履歴（↑↓。オーナーの確認 9）', () => {
  it('↑ で自分が送った文を新しい順にさかのぼり、↓ で戻る。一番新しいところまで戻ると打ちかけの文に戻す', async () => {
    render(<Harness onSend={vi.fn()} history={['1 つ目', '2 つ目']} />);
    await userEvent.type(box(), '打ちかけ');
    // 1 行目にカーソルがあれば ↑ を横取りする
    await userEvent.keyboard('{ArrowUp}');
    expect(box()).toHaveValue('2 つ目');
    await userEvent.keyboard('{ArrowUp}');
    expect(box()).toHaveValue('1 つ目');
    // いちばん古い文より前はない
    await userEvent.keyboard('{ArrowUp}');
    expect(box()).toHaveValue('1 つ目');
    await userEvent.keyboard('{ArrowDown}');
    expect(box()).toHaveValue('2 つ目');
    await userEvent.keyboard('{ArrowDown}');
    expect(box()).toHaveValue('打ちかけ');
  });

  it('入力欄が空なら ↑ ですぐ一番新しい文になる。履歴をたどっていないときの ↓ は何もしない', async () => {
    render(<Harness onSend={vi.fn()} history={['前の文']} />);
    box().focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(box()).toHaveValue('');
    await userEvent.keyboard('{ArrowUp}');
    expect(box()).toHaveValue('前の文');
  });

  it('2 行目以降にカーソルがあるときの ↑ は、ふつうのカーソル移動のまま（横取りしない）', async () => {
    render(<Harness onSend={vi.fn()} history={['前の文']} />);
    await userEvent.type(box(), '1 行目{Shift>}{Enter}{/Shift}2 行目');
    await userEvent.keyboard('{ArrowUp}');
    expect(box()).toHaveValue('1 行目\n2 行目');
  });

  it('日本語の変換中は ↑↓ に何もしない', () => {
    render(<Harness onSend={vi.fn()} history={['前の文']} />);
    fireEvent.keyDown(box(), { key: 'ArrowUp', isComposing: true });
    expect(box()).toHaveValue('');
  });
});

describe('送信の途中で止める（オーナーの確認 9）', () => {
  it('返事を待っている間は、送信ボタンが同じ大きさの「止める」（■）になり、押すと onStop', async () => {
    const onStop = vi.fn();
    render(<Harness onSend={vi.fn()} busy stoppable onStop={onStop} />);
    expect(screen.queryByRole('button', { name: '送信' })).not.toBeInTheDocument();
    const stop = screen.getByRole('button', { name: '止める' });
    expect(stop).toBeEnabled();
    // 送信と同じ形: 丸で囲わないアイコンだけ（オーナーの確認 10）
    expect(stop.firstElementChild).toHaveClass('size-btn-md', 'rounded-full', 'text-sky-300');
    expect(stop.firstElementChild).not.toHaveClass('jv-raise');
    expect(stop.firstElementChild?.className).not.toMatch(/\bbg-sky-400\b/);
    expect(stop).toHaveAccessibleDescription('返事を止める（Esc）');
    await userEvent.click(stop);
    expect(onStop).toHaveBeenCalledTimes(1);
  });
});

describe('マイクが使えないとき（オーナーの確認 9）', () => {
  it.each([
    ['mic', 'マイクの使用が許可されていません。ブラウザで許可してから押してください'],
    ['voice', '音声サービスにつながりません。少し待ってから押してください'],
  ] as const)(
    '%s: 色だけでなく、斜線の入ったマイクのアイコンにし、理由を名前と説明で伝える',
    (problem, tip) => {
      render(<Harness onSend={vi.fn()} micProblem={problem} />);
      const mic = screen.getByRole('button', { name: '話す（使えません）' });
      expect(mic.querySelector('svg')).toHaveAttribute('data-icon', 'mic-off');
      expect(mic).toHaveAccessibleDescription(tip);
    },
  );

  it('問題がなければ、ふつうのマイクのアイコン', () => {
    render(<Harness onSend={vi.fn()} />);
    expect(screen.getByRole('button', { name: '話す' }).querySelector('svg')).toHaveAttribute(
      'data-icon',
      'mic',
    );
  });
});

describe('入力欄の高さ（Firefox。オーナーの確認 9）', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** 入力欄の中身の高さを決める */
  const contentHeight = (px: number) =>
    Object.defineProperty(box(), 'scrollHeight', { configurable: true, value: px });

  it('field-sizing が使えないブラウザでは、文の高さに合わせて JS で伸ばす（160px まで）', async () => {
    vi.stubGlobal('CSS', { supports: vi.fn(() => false) });
    render(<Harness onSend={vi.fn()} />);
    contentHeight(72);
    await userEvent.type(box(), 'あ');
    expect(box().style.height).toBe('72px');
    contentHeight(400);
    await userEvent.type(box(), 'い');
    expect(box().style.height).toBe('160px');
  });

  it('field-sizing が使えるブラウザでは、CSS に任せて高さを触らない', async () => {
    const supports = vi.fn(() => true);
    vi.stubGlobal('CSS', { supports });
    render(<Harness onSend={vi.fn()} />);
    contentHeight(72);
    await userEvent.type(box(), 'あ');
    expect(supports).toHaveBeenCalledWith('field-sizing', 'content');
    expect(box().style.height).toBe('');
  });
});

describe('Composer', () => {
  it('ボタンの大きさはトークン: 送信は 40px の丸（btn-md）、マイクは少し大きい 48px の丸（btn-lg）（オーナーの確認 9）', () => {
    render(<Harness onSend={vi.fn()} />);
    const send = screen.getByRole('button', { name: '送信' }).firstElementChild;
    expect(send).toHaveClass('size-btn-md', 'rounded-full');
    const mic = screen.getByRole('button', { name: '話す' }).firstElementChild;
    expect(mic).toHaveClass('size-btn-lg', 'rounded-full');
  });

  it('送信は入力欄の面の中、マイクは面の外の右隣で、縦の中心をそろえる（オーナーの確認 10）', () => {
    render(<Harness onSend={vi.fn()} />);
    const face = box().closest('.jv-glass-input');
    const mic = screen.getByRole('button', { name: '話す' });
    expect(face).toContainElement(screen.getByRole('button', { name: '送信' }));
    expect(face).not.toContainElement(mic);
    expect(face).toHaveClass('grow', 'min-w-0');
    // 入力欄の面とマイクを 1 つの行に並べ、行の幅が会話の列の幅
    const row = face?.parentElement;
    expect(row).toContainElement(mic);
    expect(row).toHaveClass('flex', 'w-full', 'items-center');
    // マイクは 48px のまま（狭い画面でも縮めない）
    expect(mic.firstElementChild).toHaveClass('size-btn-lg');
    expect(mic).toHaveClass('shrink-0');
  });

  it('送信は丸で囲わないアイコンだけ。入力があるときだけ sky、空なら薄い色。hover・フォーカスで薄い面（オーナーの確認 10）', async () => {
    render(<Harness onSend={vi.fn()} />);
    const face = () => screen.getByRole('button', { name: '送信' }).firstElementChild;
    expect(face()).not.toHaveClass('jv-raise');
    expect(face()?.className).not.toMatch(/\bbg-sky-400\b|(?:^|\s)border(?:-|\s|$)/);
    expect(face()).toHaveClass(
      'size-btn-md',
      'text-slate-500',
      'group-hover/send:bg-white/8',
      'group-focus-visible/send:bg-white/8',
    );
    await userEvent.type(box(), 'あ');
    expect(face()).toHaveClass('text-sky-300');
    expect(face()).not.toHaveClass('text-slate-500');
  });

  it('入力欄は会話の列と同じ幅（max-w-chat）（オーナーの確認 9）', () => {
    const { container } = render(<Harness onSend={vi.fn()} />);
    expect(container.firstElementChild).toHaveClass('mx-auto', 'w-full', 'max-w-chat');
  });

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

  it('送信ボタンはアイコンだけで、タッチの端末でも文字を出さない', () => {
    render(<Harness onSend={vi.fn()} />);
    expect(screen.getByRole('button', { name: '送信' })).toHaveTextContent('');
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
    it('待機中はマイクの形で、名前は「話す」（見える文字は置かない）。押すと onMic が呼ばれる', async () => {
      const onMic = vi.fn();
      render(<Harness onSend={vi.fn()} onMic={onMic} />);
      const mic = screen.getByRole('button', { name: '話す' });
      expect(mic).not.toHaveAttribute('aria-pressed');
      expect(mic).toHaveAccessibleDescription('押して話しかける');
      expect(mic).toHaveTextContent('');
      await userEvent.click(mic);
      expect(onMic).toHaveBeenCalledTimes(1);
    });

    it('録音中は ■ と経過時間「0:00」だけを出し、名前は「送る」。説明で押すと送ることを伝える', () => {
      render(<Harness onSend={vi.fn()} voiceState="listening" />);
      const mic = screen.getByRole('button', { name: '送る' });
      expect(mic.querySelector('rect[fill="currentColor"]')).not.toBeNull();
      expect(screen.getByText('0:00')).toHaveClass('font-mono', 'text-caption');
      // 時間はマイクの外（左）に横並び。ボタンの下にはみ出さない
      expect(mic).not.toContainElement(screen.getByText('0:00'));
      expect(mic).toHaveAccessibleDescription(/話し終えたら押すと送ります/);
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
        expect(screen.getByText('0:05')).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it('経過時間はマイクの上に重ねて出し、出し入れで入力欄の幅が変わらない', () => {
      const { rerender } = render(<Harness onSend={vi.fn()} />);
      const slot = screen.getByTestId('mic-elapsed');
      expect(slot).toHaveTextContent('');
      // 並びの外（absolute）に置くので、入力欄の幅を取らない
      expect(slot).toHaveClass('absolute', 'bottom-full');
      rerender(<Harness onSend={vi.fn()} voiceState="listening" />);
      expect(screen.getByTestId('mic-elapsed')).toHaveTextContent('0:00');
    });

    it('マイクのアイコンが点滅しない（animate-pulse を使わない）', () => {
      const { container } = render(<Harness onSend={vi.fn()} voiceState="listening" />);
      expect(container.querySelector('.animate-pulse')).toBeNull();
    });

    it('返答を待つ間はマイクも押せず、「考え中」と出す', () => {
      render(<Harness onSend={vi.fn()} busy />);
      expect(screen.getByRole('button', { name: '考え中' })).toBeDisabled();
    });

    it('声の返答を待つ間もマイクを押せない', () => {
      render(<Harness onSend={vi.fn()} voiceState="waiting" />);
      expect(screen.getByRole('button', { name: '考え中' })).toBeDisabled();
    });

    it('読み上げ中は ■「話す」で聞き取りに切り替えられる（止める約束が決まるまで「止めて」と言わない）', async () => {
      const onMic = vi.fn();
      render(<Harness onSend={vi.fn()} voiceState="speaking" busy onMic={onMic} />);
      const mic = screen.getByRole('button', { name: '話す' });
      expect(mic).toHaveAccessibleDescription('押すと聞き取りに切り替えます');
      expect(mic.querySelector('rect[fill="currentColor"]')).not.toBeNull();
      expect(mic).toBeEnabled();
      await userEvent.click(mic);
      expect(onMic).toHaveBeenCalledTimes(1);
    });

    it('押した直後で受け付けない間は aria-disabled にし、押しても onMic を呼ばない', async () => {
      const onMic = vi.fn();
      render(<Harness onSend={vi.fn()} voiceState="listening" micLocked onMic={onMic} />);
      const mic = screen.getByRole('button', { name: '送る' });
      expect(mic).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(mic);
      expect(onMic).not.toHaveBeenCalled();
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
  it('マイクは立体のボタン（jv-raise）で、入力欄の文字の字間は広げない', () => {
    render(<Harness onSend={vi.fn()} />);
    expect(screen.getByRole('button', { name: '話す' }).querySelector('.jv-raise')).not.toBeNull();
    expect(box().className).not.toMatch(/tracking-/);
  });

  it('録音中のマイクは押し込んだ見た目（内側の影・浮かせない）', () => {
    render(<Harness onSend={vi.fn()} voiceState="listening" />);
    const face = screen.getByRole('button', { name: '送る' }).querySelector('.jv-raise');
    expect(face).toHaveClass('shadow-[inset_0_1px_3px_rgb(0_0_0/0.3)]', 'transform-none');
  });

  it('録音の経過時間は等幅・字間あり・数字の幅をそろえる', () => {
    render(<Harness onSend={vi.fn()} />);
    expect(screen.getByTestId('mic-elapsed')).toHaveClass(
      'font-mono',
      'tracking-mono',
      'tabular-nums',
    );
  });

  it('入力欄は半透明の面（ガラス）で、送信ボタンに強いグラデーションを使わない', () => {
    render(<Harness onSend={vi.fn()} />);
    // 角は 8〜12px（丸すぎない。オーナーの確認 7）
    expect(box().closest('.jv-glass-input')).toHaveClass(
      'jv-glass',
      'border-sky-400/35',
      'rounded-field',
    );
    const send = screen.getByRole('button', { name: '送信' });
    expect(send.innerHTML).not.toMatch(/bg-linear|from-sky/);
  });
  describe('続きの提案（ゴーストテキスト。オーナーの確認 6）', () => {
    const SUGGESTION = '明日の予定を全部見せて';
    const ghost = () => screen.queryByTestId('suggestion-ghost');

    it('入力欄が空なら、提案を薄い文字で出し、スクリーンリーダーには説明で伝える', () => {
      render(<Harness onSend={vi.fn()} suggestion={SUGGESTION} />);
      expect(ghost()).toHaveTextContent(SUGGESTION);
      expect(ghost()).toHaveClass('text-slate-400');
      // 「どれか 1 つ」で入ると分かる文（オーナーの確認 7）
      expect(box()).toHaveAccessibleDescription(
        `続きの提案: ${SUGGESTION}（右矢印・Tab・Enter のどれかで入力）`,
      );
      // 提案と重ならないよう、案内の文（placeholder）は消す
      expect(box()).toHaveAttribute('placeholder', '');
    });

    it.each([
      ['右矢印', '{ArrowRight}'],
      ['Tab', '{Tab}'],
      ['Enter', '{Enter}'],
    ])('%s で提案を入力欄に入れる（送信はせず、カーソルは最後）', async (_, key) => {
      const onSend = vi.fn();
      render(<Harness onSend={onSend} suggestion={SUGGESTION} />);
      box().focus();
      await userEvent.keyboard(key);
      expect(box()).toHaveValue(SUGGESTION);
      expect(box()).toHaveFocus();
      expect((box() as HTMLTextAreaElement).selectionStart).toBe(SUGGESTION.length);
      expect(onSend).not.toHaveBeenCalled();
      expect(ghost()).not.toBeInTheDocument();
    });

    it('右端の案内は「→・Tab・Enter のどれかで入力」（キーは小さな囲み・角は小さな部品の角）。広い画面だけ。押しても入る', async () => {
      render(<Harness onSend={vi.fn()} suggestion={SUGGESTION} />);
      const hint = screen.getByRole('button', { name: '提案を入力' });
      expect(hint).toHaveTextContent('→・Tab・Enter のどれかで入力');
      const keys = Array.from(hint.querySelectorAll('kbd')).map((k) => k.textContent);
      expect(keys).toEqual(['→', 'Tab', 'Enter']);
      expect(hint).toHaveClass('rounded-chip');
      // 案内は入力欄の面の外。面の中は提案の薄い文字だけ（オーナーの確認 11）
      expect(hint.closest('.jv-glass-input')).toBeNull();
      expect(hint).toHaveClass('text-caption');
      // 入力欄と同じ帯の中の、ふつうに並ぶ 1 行（重ねない。会話の最後の行に重ならない）。狭い画面では出さない（オーナーの確認 12）
      const row = screen.getByTestId('suggestion-hint-row');
      expect(row).toContainElement(hint);
      expect(row).toHaveClass('hidden', 'md:flex', 'h-5', 'justify-end');
      expect(hint).not.toHaveClass('absolute');
      expect(hint).not.toHaveTextContent('タップで入力');
      await userEvent.click(hint);
      expect(box()).toHaveValue(SUGGESTION);
    });

    it('提案の薄い文字は、プレースホルダーと同じ高さ・同じ字の大きさ・同じ左端（オーナーの確認 11）', () => {
      render(<Harness onSend={vi.fn()} suggestion={SUGGESTION} />);
      const g = ghost() as HTMLElement;
      // 入力欄と同じ箱に重ね、縦の中心をそろえる（入力欄も行の中で縦の中心）
      expect(g).toHaveClass('absolute', 'inset-0', 'flex', 'items-center');
      expect(g.parentElement).toBe(box().parentElement);
      expect(box().parentElement).toHaveClass('items-center');
      // 字の大きさ・左の余白は入力欄と同じ（どちらも左の余白なし）
      expect(g).toHaveClass('text-body');
      expect(box()).toHaveClass('text-body');
      expect(g.className).not.toMatch(/(?:^|\s)p[lx]-/);
      expect(g.querySelector('.truncate')).toHaveTextContent(SUGGESTION);
    });

    it('提案がないときも案内の行は同じ高さを取る（出し入れで入力欄の位置が動かない。オーナーの確認 12）', () => {
      const { rerender } = render(<Harness onSend={vi.fn()} />);
      const row = screen.getByTestId('suggestion-hint-row');
      expect(row).toHaveClass('h-5');
      expect(row).toBeEmptyDOMElement();
      rerender(<Harness onSend={vi.fn()} suggestion={SUGGESTION} />);
      expect(screen.getByTestId('suggestion-hint-row')).toBe(row);
      expect(row).toHaveClass('h-5');
    });

    it('入力欄をタップしただけでは提案は入らない（薄い文字はタップを受けない）', async () => {
      render(<Harness onSend={vi.fn()} suggestion={SUGGESTION} />);
      expect(ghost()).toHaveClass('pointer-events-none');
      expect(ghost()).toHaveAttribute('aria-hidden', 'true');
      await userEvent.click(box());
      expect(box()).toHaveValue('');
      expect(box()).toHaveFocus();
    });

    it('狭い画面では入力欄の上に「↳ 提案」のチップを出し、タップで入る（広い画面では出さない）', async () => {
      render(<Harness onSend={vi.fn()} suggestion={SUGGESTION} />);
      const name = `${SUGGESTION}（タップで入力）`;
      const chip = screen.getByRole('button', { name });
      expect(chip).toHaveTextContent(`↳ ${SUGGESTION}`);
      expect(chip).toHaveClass('md:hidden', 'min-h-11');
      // 見える囲み（高さ 32px）は小さな部品の角。押せる範囲は 44px
      expect(chip.querySelector('.rounded-chip')).not.toBeNull();
      await userEvent.click(chip);
      expect(box()).toHaveValue(SUGGESTION);
      expect(box()).toHaveFocus();
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    });

    it('打ち始めたら提案は消え、文字があるときの Enter はこれまでどおり送信', async () => {
      const onSend = vi.fn();
      render(<Harness onSend={onSend} suggestion={SUGGESTION} />);
      await userEvent.type(box(), 'や');
      expect(ghost()).not.toBeInTheDocument();
      await userEvent.keyboard('{Enter}');
      expect(onSend).toHaveBeenCalledWith('や');
    });

    it('Esc で提案を消す（ほかの Esc の処理には渡さない）', async () => {
      const onDismiss = vi.fn();
      render(<Harness onSend={vi.fn()} suggestion={SUGGESTION} onDismissSuggestion={onDismiss} />);
      box().focus();
      const seen = vi.fn();
      const listen = (e: KeyboardEvent) => seen(e.defaultPrevented);
      document.addEventListener('keydown', listen);
      try {
        await userEvent.keyboard('{Escape}');
      } finally {
        document.removeEventListener('keydown', listen);
      }
      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(seen).toHaveBeenCalledWith(true);
    });

    it('提案がないとき、Tab は横取りせずフォーカスを次へ移す', async () => {
      render(<Harness onSend={vi.fn()} />);
      box().focus();
      await userEvent.tab();
      expect(box()).not.toHaveFocus();
      expect(box()).toHaveValue('');
    });

    it('提案が出ていても、Shift+Tab はふつうにフォーカスを前へ移す', async () => {
      render(<Harness onSend={vi.fn()} suggestion={SUGGESTION} />);
      box().focus();
      await userEvent.tab({ shift: true });
      expect(box()).not.toHaveFocus();
      expect(box()).toHaveValue('');
    });

    it('録音中・考え中は出さない', () => {
      const { rerender } = render(
        <Harness onSend={vi.fn()} suggestion={SUGGESTION} voiceState="listening" />,
      );
      expect(ghost()).not.toBeInTheDocument();
      rerender(<Harness onSend={vi.fn()} suggestion={SUGGESTION} busy />);
      expect(ghost()).not.toBeInTheDocument();
    });
  });
});
