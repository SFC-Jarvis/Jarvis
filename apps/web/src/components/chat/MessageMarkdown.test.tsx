import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MessageMarkdown } from './MessageMarkdown';

/** mermaid の偽物。読み込まれた回数と、描いた図を外から見られるようにする */
const fake = vi.hoisted(() => ({
  imported: 0,
  initialize: vi.fn(),
  render: vi.fn(async (_id: string, _code: string) => ({
    svg: '<svg data-testid="diagram"><text>図</text></svg>',
  })),
}));
vi.mock('mermaid', () => {
  fake.imported += 1;
  return { default: { initialize: fake.initialize, render: fake.render } };
});

const md = (content: string) => render(<MessageMarkdown content={content} label="JARVIS: " />);

describe('MessageMarkdown', () => {
  it('見出しは会話の中の見出し（h3〜h5）にし、大きさは本文より 1〜2 段だけ大きい', () => {
    md('# 大見出し\n\n## 中見出し\n\n### 小見出し');
    expect(screen.getByRole('heading', { level: 3, name: '大見出し' })).toHaveClass('text-display');
    expect(screen.getByRole('heading', { level: 4, name: '中見出し' })).toHaveClass('text-lead');
    expect(screen.getByRole('heading', { level: 5, name: '小見出し' })).toHaveClass(
      'text-body',
      'font-semibold',
    );
  });

  it('段落・入れ子のリスト・番号付きリスト・太字・斜体・取り消し線を正しい要素にする', () => {
    md('段落 1\n\n- りんご\n  - 赤い\n- **太字**\n\n1. *斜体*\n2. ~~取り消し~~');
    expect(screen.getByText('段落 1').tagName).toBe('P');
    const lists = screen.getAllByRole('list');
    expect(lists.map((l) => l.tagName)).toEqual(['UL', 'UL', 'OL']);
    expect(within(lists[0] as HTMLElement).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('太字').tagName).toBe('STRONG');
    expect(screen.getByText('斜体').tagName).toBe('EM');
    expect(screen.getByText('取り消し').tagName).toBe('DEL');
  });

  it('引用は左に細い線、区切り線は hr', () => {
    const { container } = md('> 引用です\n\n---\n\nあと');
    expect(screen.getByText('引用です').closest('blockquote')).toHaveClass('border-l-2');
    expect(container.querySelector('hr')).not.toBeNull();
  });

  it('チェックリストは読むだけのチェック（押しても変わらない）', () => {
    md('- [x] 済み\n- [ ] まだ');
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).toBeChecked();
    expect(boxes[1]).not.toBeChecked();
    for (const b of boxes) expect(b).toBeDisabled();
  });

  it('コードブロックの箱も列の幅を超えず、中で横にスクロールする', () => {
    const { container } = md(`\`\`\`js\nconst a = '${'x'.repeat(200)}';\n\`\`\``);
    const pre = container.querySelector('pre');
    expect(pre).toHaveClass('overflow-x-auto');
    expect(pre?.parentElement).toHaveClass('min-w-0', 'max-w-full');
  });

  it('表は横にスクロールする箱に入れ、数字の列だけ右寄せで数字の幅をそろえる', () => {
    md('| 予定 | 時間 |\n| --- | --- |\n| 授業 | 90分 |\n| バイト | 4時間 |');
    const table = screen.getByRole('table');
    expect(table.parentElement).toHaveClass('overflow-x-auto', 'max-w-full', 'min-w-0');
    expect(screen.getByRole('columnheader', { name: '時間' })).toHaveClass(
      'text-right',
      'tabular-nums',
    );
    expect(screen.getByRole('columnheader', { name: '予定' })).not.toHaveClass('text-right');
    expect(screen.getByRole('cell', { name: '90分' })).toHaveClass('text-right', 'tabular-nums');
    expect(screen.getByRole('cell', { name: '授業' })).not.toHaveClass('text-right');
  });

  it('インラインのコードとコードブロックは等幅。コードブロックは横にスクロールし、コピーできる', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const { container } = md('`pnpm check` を実行\n\n```bash\npnpm test\n```');
    expect(screen.getByText('pnpm check').tagName).toBe('CODE');
    expect(screen.getByText('pnpm check')).toHaveClass('font-mono');
    const pre = container.querySelector('pre');
    expect(pre).toHaveClass('font-mono', 'overflow-x-auto');
    expect(pre).toHaveTextContent('pnpm test');
    const copy = screen.getByRole('button', { name: 'コピー' });
    expect(copy).toHaveAccessibleDescription('コピー');
    await userEvent.click(copy);
    expect(writeText).toHaveBeenCalledWith('pnpm test');
    expect(copy).toHaveAccessibleDescription('コピーしました');
  });

  it('リンクは http・https・mailto だけ、新しいタブで開き、開いたページから戻れないようにする', () => {
    md('[公式](https://example.com) と [悪い](javascript:alert(1))');
    const link = screen.getByRole('link', { name: '公式' });
    expect(link).toHaveAttribute('href', 'https://example.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('link', { name: '悪い' })).not.toBeInTheDocument();
    expect(screen.getByText('悪い')).toBeInTheDocument();
  });

  it('生の HTML は要素にしない（script も onerror 付きの img も出ない）', () => {
    const { container } = md(
      'まえ\n\n<script>window.hacked = true</script>\n\n<img src="x" onerror="alert(1)">\n\nあと <b>太</b>',
    );
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getByText(/まえ/)).toBeInTheDocument();
  });

  it('画像は読み込まず（外へ通信しない）、説明の文字だけ出す', () => {
    const { container } = md('![猫の写真](https://example.com/cat.png)');
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('猫の写真')).toBeInTheDocument();
  });

  it('スクリーンリーダー向けの「JARVIS: 」を先頭に付ける', () => {
    md('はい');
    expect(screen.getByText('JARVIS:')).toHaveClass('sr-only');
  });

  it('日本語の本文の字間は広げない', () => {
    const { container } = md('こんにちは');
    expect(container.innerHTML).not.toMatch(/tracking-/);
  });

  it('図（mermaid）のない返事では、mermaid を読み込まない', () => {
    md('# 見出し\n\n```js\nconst a = 1;\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |');
    expect(fake.imported).toBe(0);
  });

  describe('図（```mermaid）', () => {
    beforeEach(() => {
      fake.render.mockClear();
      fake.initialize.mockClear();
    });

    it('描いている間は最低の高さを取って控えめに知らせ、描けたら SVG を出す', async () => {
      md('```mermaid\npie title 1 日\n  "授業" : 6\n  "バイト" : 4\n```');
      const box = screen.getByRole('figure', { name: '図' });
      // 円グラフは凡例があるので高め（図の種類ごとの最低の高さ）
      expect(box).toHaveClass('min-h-70');
      expect(within(box).getByText('図を描いています')).toBeInTheDocument();
      expect(await screen.findByTestId('diagram')).toBeInTheDocument();
      expect(fake.imported).toBe(1);
      expect(fake.render).toHaveBeenCalledWith(
        expect.stringMatching(/^jv-mermaid-[\w-]+$/),
        'pie title 1 日\n  "授業" : 6\n  "バイト" : 4',
      );
      expect(screen.queryByText('図を描いています')).not.toBeInTheDocument();
      expect(box).toHaveClass('overflow-x-auto');
    });

    it('図にできなかったら、コードとして出し、小さく知らせる', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      fake.render.mockRejectedValueOnce(new Error('Parse error'));
      const { container } = md('```mermaid\nflowchart LR\n  A -->\n```');
      expect(await screen.findByText('図にできませんでした')).toBeInTheDocument();
      expect(container.querySelector('pre')).toHaveTextContent('flowchart LR');
      expect(screen.queryByTestId('diagram')).not.toBeInTheDocument();
    });

    it('描いた SVG に外への通信（url(https…)・@import）があれば、図にせずコードとして出す', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      fake.render.mockResolvedValueOnce({
        svg: '<svg data-testid="diagram"><style>.a{background:url(https://x.example/a.png)}</style></svg>',
      });
      const { container } = md('```mermaid\nflowchart LR\n  A --> B\n```');
      expect(await screen.findByText('図にできませんでした')).toBeInTheDocument();
      expect(container.querySelector('pre')).toHaveTextContent('flowchart LR');
      expect(screen.queryByTestId('diagram')).not.toBeInTheDocument();
    });

    it('モデルが書いた色の指定（style・classDef・class・linkStyle・:::）は取り除いて描く（オーナーの確認 10）', async () => {
      md(
        '```mermaid\nflowchart LR\n  A:::hot --> B\n  style A fill:#f00\n  classDef hot fill:#ff0\n```',
      );
      expect(await screen.findByTestId('diagram')).toBeInTheDocument();
      expect(fake.render).toHaveBeenCalledWith(expect.any(String), 'flowchart LR\n  A --> B');
    });

    it('図にできなかったときのコードは、色の指定を取り除く前の元のコードを出す', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      fake.render.mockRejectedValueOnce(new Error('Parse error'));
      const { container } = md('```mermaid\nflowchart LR\n  A -->\n  style A fill:#f00\n```');
      expect(await screen.findByText('図にできませんでした')).toBeInTheDocument();
      expect(container.querySelector('pre')).toHaveTextContent('style A fill:#f00');
    });

    it('図は自然な大きさの 0.75 倍より小さくせず、それ以上は図の箱だけ横にスクロールする', async () => {
      fake.render.mockResolvedValueOnce({
        svg: '<svg data-testid="diagram" viewBox="0 0 800 400"><text>図</text></svg>',
      });
      md('```mermaid\nflowchart LR\n  A --> B\n```');
      const svg = await screen.findByTestId('diagram');
      const holder = svg.parentElement as HTMLElement;
      expect(holder.style.minWidth).toBe('600px');
      expect(screen.getByRole('figure', { name: '図' })).toHaveClass('overflow-x-auto');
      // 図の箱と外側は列の幅を超えない（はみ出しは箱の中の横スクロールに閉じ込める）
      const fig = screen.getByRole('figure', { name: '図' });
      expect(fig).toHaveClass('max-w-full');
      expect(fig.parentElement).toHaveClass('min-w-0', 'max-w-full');
      // 図の箱はいつも会話の列の幅いっぱい、図はその中で中央（小さい図が左に寄らない。オーナーの確認 12）
      expect(fig.parentElement).toHaveClass('w-full');
      expect(svg.parentElement).toHaveClass('[&>svg]:mx-auto', '[&>svg]:block');
      // 中央寄せ（flex の justify-center）だと、はみ出した左側へスクロールできないので使わない
      expect(screen.getByRole('figure', { name: '図' })).not.toHaveClass('justify-center');
    });

    describe('拡大表示（オーナーの確認 11）', () => {
      beforeEach(() => {
        HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
          this.setAttribute('open', '');
        };
        HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
          this.removeAttribute('open');
        };
      });

      it('図の右上の「拡大」ボタンで全画面に開き、描き直さず同じ SVG を出す。Esc で閉じるとフォーカスはボタンへ戻る', async () => {
        md('```mermaid\nflowchart LR\n  A --> B\n```');
        await screen.findByTestId('diagram');
        const zoom = screen.getByRole('button', { name: '図を拡大' });
        expect(zoom).toHaveAccessibleDescription('拡大して見る');
        // 横にスクロールする箱の外（右上に重ねる）
        expect(screen.getByRole('figure', { name: '図' }).contains(zoom)).toBe(false);
        await userEvent.click(zoom);
        const dialog = screen.getByRole('dialog', { name: '図の拡大表示' });
        expect(within(dialog).getByTestId('diagram')).toBeInTheDocument();
        expect(fake.render).toHaveBeenCalledTimes(1);
        await userEvent.keyboard('{Escape}');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(zoom).toHaveFocus();
      });

      it('図を押しても開き、✕ で閉じる', async () => {
        md('```mermaid\nflowchart LR\n  A --> B\n```');
        await userEvent.click(await screen.findByTestId('diagram'));
        const dialog = screen.getByRole('dialog', { name: '図の拡大表示' });
        await userEvent.click(within(dialog).getByRole('button', { name: '閉じる' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: '図を拡大' })).toHaveFocus();
      });
    });

    describe('書き方の誤りを直して描き直す（第5回）', () => {
      const broken = 'graph TD\n    B[JARVIS](大学生の相棒) --> E[list_tasks: 一覧]';
      const fixed = 'graph TD\n    B["JARVIS（大学生の相棒）"] --> E["list_tasks: 一覧"]';

      it('描けなかったら、よくある誤りを直したコードで 1 回だけ描き直す。開発時のエラーにはしない', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const error = vi.spyOn(console, 'error');
        fake.render.mockRejectedValueOnce(new Error('Parse error'));
        md(`\`\`\`mermaid\n${broken}\n\`\`\``);
        expect(await screen.findByTestId('diagram')).toBeInTheDocument();
        expect(fake.render).toHaveBeenCalledTimes(2);
        expect(fake.render).toHaveBeenLastCalledWith(expect.stringMatching(/-r$/), fixed);
        expect(warn).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
      });

      it('直しても描けなければ、元のコードを出し、console.warn で知らせる（console.error は使わない）', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const error = vi.spyOn(console, 'error');
        fake.render
          .mockRejectedValueOnce(new Error('Parse error'))
          .mockRejectedValueOnce(new Error('Parse error'));
        const { container } = md(`\`\`\`mermaid\n${broken}\n\`\`\``);
        expect(await screen.findByText('図にできませんでした')).toBeInTheDocument();
        expect(fake.render).toHaveBeenCalledTimes(2);
        expect(container.querySelector('pre')).toHaveTextContent('B[JARVIS](大学生の相棒)');
        expect(warn).toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
      });

      it('直すところがなければ描き直さない', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        fake.render.mockRejectedValueOnce(new Error('Parse error'));
        md('```mermaid\nflowchart LR\n  A -->\n```');
        expect(await screen.findByText('図にできませんでした')).toBeInTheDocument();
        expect(fake.render).toHaveBeenCalledTimes(1);
      });
    });

    it('シーケンス図は、描いている間の最低の高さを図の種類に合わせる', () => {
      md('```mermaid\nsequenceDiagram\n  A->>B: やあ\n```');
      expect(screen.getByRole('figure', { name: '図' })).toHaveClass('min-h-60');
    });

    it('描き終わる前に消えたら、あとから結果を出そうとしない', async () => {
      let finish: (v: { svg: string }) => void = () => {};
      fake.render.mockImplementationOnce(() => new Promise((res) => (finish = res)));
      const { unmount } = md('```mermaid\nflowchart LR\n  A --> B\n```');
      await waitFor(() => expect(fake.render).toHaveBeenCalled());
      unmount();
      await act(async () => finish({ svg: '<svg></svg>' }));
    });
  });
});
