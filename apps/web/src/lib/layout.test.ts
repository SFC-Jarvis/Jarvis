import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHORT_QUERY, SIDEBAR_QUERY, WIDE_QUERY } from './layout';

// テストは apps/web で動く（vitest.config.ts の場所）
const css = readFileSync(join(process.cwd(), 'src', 'app', 'globals.css'), 'utf8');

describe('画面の形の条件', () => {
  it('2 列の条件は、CSS の wide: と同じ値を使う', () => {
    expect(css).toContain(`@custom-variant wide (@media ${WIDE_QUERY});`);
    expect(css).toContain(`@media ${WIDE_QUERY} {`);
  });

  it('会話の一覧にキーボードでフォーカスしたら、ぼかしを外して枠を内側に描く（枠が切れない）', () => {
    expect(css).toMatch(
      /\.jv-fade-top:focus-visible \{\s*mask-image: none;\s*outline-offset: -2px;\s*\}/,
    );
  });

  it('高さが低い画面と、右の列を出す幅も CSS と同じ値', () => {
    expect(css).toContain(`@media ${SHORT_QUERY} {`);
    expect(css).toContain(`@media ${SIDEBAR_QUERY} {`);
  });
});

/** WCAG の相対輝度とコントラスト比 */
type Rgb = [number, number, number];
const luminance = ([r, g, b]: Rgb) => {
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
};
const contrast = (a: Rgb, b: Rgb) => {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};
/** 上の色（alpha）を下の色に重ねた色 */
const over = (top: Rgb, alpha: number, below: Rgb): Rgb =>
  top.map((c, i) => c * alpha + (below[i] ?? 0) * (1 - alpha)) as Rgb;

describe('奥行きと透明感（オーナーの確認 3）', () => {
  it('重なりの順は 4 段階で、ヘッダー → サイドバー → 本体 → 背景の光の順に手前', () => {
    const z = (name: string) =>
      Number(css.match(new RegExp(String.raw`--depth-${name}-z: (-?\d+);`))?.[1]);
    expect(z('header')).toBeGreaterThan(z('sidebar'));
    expect(z('sidebar')).toBeGreaterThan(z('content'));
    expect(z('content')).toBeGreaterThan(z('glow'));
  });

  it('影も 4 段階で定義し、手前ほど強い（影は近い影と遠い影の 2 段）', () => {
    for (const name of ['glow', 'content', 'sidebar', 'header']) {
      expect(css).toMatch(new RegExp(`--depth-${name}-shadow: `));
    }
    const blur = (name: string) =>
      Number(css.match(new RegExp(String.raw`--depth-${name}-shadow:[^;]*, 0 \d+px (\d+)px`))?.[1]);
    expect(blur('header')).toBeGreaterThan(blur('sidebar'));
    expect(blur('sidebar')).toBeGreaterThan(blur('content'));
  });

  it('ガラスの面は、半透明・ぼかし・上端の 1px の光の線を 1 つのクラスにまとめる', () => {
    const glass = css.match(/\.jv-glass \{([^}]*)\}/)?.[1] ?? '';
    expect(glass).toContain('backdrop-filter: blur(');
    expect(glass).toContain('var(--glass-bg)');
    expect(glass).toContain('var(--glass-highlight)');
    expect(css).toMatch(/--glass-highlight: inset 0 1px 0 /);
  });

  /** CSS の rgb(r g b / a) の変数を読む */
  const glassBg = (name: string) => {
    const m = css.match(new RegExp(String.raw`--${name}: rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\);`));
    expect(m, name).not.toBeNull();
    return (m ?? []).slice(1).map(Number) as [number, number, number, number];
  };
  const STATES: Record<string, Rgb> = {
    待機: [0x38, 0xbd, 0xf8],
    聞いている: [0x34, 0xd3, 0x99],
    考え中: [0xa7, 0x8b, 0xfa],
    話し中: [0xfc, 0xd3, 0x4d],
  };

  it.each(Object.keys(STATES))(
    'ガラスの面（ヘッダー・サイドバー・入力欄）の上でも、状態が「%s」の光の上で補足の文字（slate-400）が 4.5:1 以上（WCAG AA）',
    (state) => {
      // 下が一番明るい場所（背景の光: 状態の色 10% を背景に重ねた色）でも足りるか
      const glow = over(STATES[state] ?? [0, 0, 0], 0.1, [0x04, 0x06, 0x0a]);
      for (const name of ['glass-bg', 'glass-bg-header', 'glass-bg-sidebar', 'glass-bg-input']) {
        const [r, g, b, a] = glassBg(name);
        // 上端を少し明るくする白 3.5% の重ねも含める
        const surface = over([255, 255, 255], 0.035, over([r, g, b], a, glow));
        expect(contrast([0x94, 0xa3, 0xb8], surface), name).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it('層ごとに面の明るさを変え、上端に薄い光のグラデーションを重ねる', () => {
    expect(glassBg('glass-bg-header')).toEqual([18, 27, 50, 0.72]);
    expect(glassBg('glass-bg-sidebar')).toEqual([13, 21, 40, 0.66]);
    expect(glassBg('glass-bg-input')).toEqual([15, 26, 51, 0.7]);
    const glass = css.match(/\.jv-glass \{([^}]*)\}/)?.[1] ?? '';
    expect(glass).toContain('linear-gradient(180deg, rgb(255 255 255 / 0.035), transparent 45%)');
  });

  it('吹き出し用の平らなガラス（jv-glass-flat）は、ぼかし（backdrop-filter）を使わない', () => {
    const flat = css.match(/\.jv-glass-flat \{([^}]*)\}/)?.[1] ?? '';
    expect(flat).toContain('var(--glass-highlight)');
    expect(flat).not.toContain('backdrop-filter');
  });

  it('透明を減らす設定（prefers-reduced-transparency）では、面を不透明にしてぼかしを止める', () => {
    const block =
      css.match(/@media \(prefers-reduced-transparency: reduce\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(block).toContain('var(--color-panel)');
    expect(block).toContain('backdrop-filter: none');
  });
});
