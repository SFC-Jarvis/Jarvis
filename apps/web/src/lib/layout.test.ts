import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MEDIUM_QUERY, SHORT_QUERY, SIDEBAR_QUERY, WIDE_QUERY } from './layout';

// テストは apps/web で動く（vitest.config.ts の場所）
const css = readFileSync(join(process.cwd(), 'src', 'app', 'globals.css'), 'utf8');

describe('画面の形の条件', () => {
  it('2 列の条件は、CSS の wide: と同じ値を使う', () => {
    expect(css).toContain(`@custom-variant wide (@media ${WIDE_QUERY});`);
    expect(css).toContain(`@media ${WIDE_QUERY} {`);
  });

  it('会話の一覧にキーボードでフォーカスしたら、ぼかしを外して枠を内側に描く（枠が切れない）', () => {
    expect(css).toMatch(
      // 上下ともぼかしているとき（詳細度の高いセレクタ）にも効くよう、両方に書く
      /\.jv-fade:focus-visible,\s*\.jv-fade\[data-fade-top\]\[data-fade-bottom\]:focus-visible \{\s*mask-image: none;\s*outline-offset: -2px;\s*\}/,
    );
  });

  it('高さが低い画面と、右の列を出す幅も CSS と同じ値', () => {
    expect(css).toContain(`@media ${SHORT_QUERY} {`);
    expect(css).toContain(`@media ${SIDEBAR_QUERY} {`);
    expect(css).toContain(`@media ${MEDIUM_QUERY} {`);
  });

  it('記録の列を常に出すのは 1024px 以上（それより狭い画面は重ねて開く。Web デザイナーのレビュー）', () => {
    expect(SIDEBAR_QUERY).toBe('(min-width: 1024px)');
    expect(MEDIUM_QUERY).toBe('(min-width: 768px)');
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
/** #rrggbb を数にする */
const hex = (h: string): Rgb => [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as Rgb;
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
      // 背景（ink）に、光の玉（sky・violet 最大 10%）と状態の光（10%）が重なった一番明るい所
      const ink = hex(css.match(/--color-ink: (#[0-9a-f]{6});/)?.[1] ?? '#000000');
      // 光の玉の濃さは色ごとに CSS から読む（オーナーの確認 9 で濃くした）。どちらの玉の上でも足りるか
      const orb = (name: string) =>
        Math.max(
          ...[
            ...css.matchAll(new RegExp(String.raw`var\(--color-state-${name}\) (\d+)%`, 'g')),
          ].map((m) => Number(m[1]) / 100),
        );
      const orbs: [Rgb, number][] = [
        [[0x38, 0xbd, 0xf8], orb('idle')],
        [[0xa7, 0x8b, 0xfa], orb('thinking')],
      ];
      for (const [color, alpha] of orbs) {
        const glow = over(STATES[state] ?? [0, 0, 0], 0.1, over(color, alpha, ink));
        for (const name of ['glass-bg', 'glass-bg-header', 'glass-bg-sidebar', 'glass-bg-input']) {
          const [r, g, b, a] = glassBg(name);
          // 白 5% の重ね（確認 9）と、上端を少し明るくする白 3.5% の重ねも含める
          const surface = over(
            [255, 255, 255],
            0.035,
            over([255, 255, 255], 0.05, over([r, g, b], a, glow)),
          );
          expect(contrast([0x94, 0xa3, 0xb8], surface), `${name}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    },
  );

  it('層ごとに面の明るさを変え、上端に薄い光のグラデーションを重ねる', () => {
    // 後ろが透けて見えるよう、不透明度は 0.5 前後（オーナーの確認 6）
    expect(glassBg('glass-bg')).toEqual([10, 16, 32, 0.5]);
    expect(glassBg('glass-bg-header')).toEqual([18, 27, 50, 0.6]);
    expect(glassBg('glass-bg-sidebar')).toEqual([13, 21, 40, 0.54]);
    expect(glassBg('glass-bg-input')).toEqual([15, 26, 51, 0.58]);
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

/** CSS のブロック（セレクタ { ... }）の中身。最初に見つかったもの */
const block = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) return '';
  return css.slice(at, css.indexOf('}', at));
};
const em = (name: string) =>
  Number(css.match(new RegExp(String.raw`--tracking-${name}: ([\d.]+)em;`))?.[1]);

describe('立体感（オーナーの確認 4）', () => {
  it('ボタン（jv-raise）は上端のハイライトとごく薄い内側の影を持ち、150ms で動く', () => {
    const base = block('.jv-raise');
    expect(base).toMatch(/inset 0 1px 0 rgb\(255 255 255/);
    expect(base).toMatch(/inset 0 -1px \d+px rgb\(0 0 0/);
    expect(base).toContain('var(--motion-fast)');
  });

  it('hover で少し浮き（translateY(-1px)）、押すと沈む（translateY(0)）。動きを減らす設定では動かさない', () => {
    expect(css).toMatch(/:hover[^{]*\.jv-raise[^{]*\{[^}]*translateY\(-1px\)/);
    expect(css).toMatch(/:active[^{]*\.jv-raise[^{]*\{[^}]*translateY\(0\)/);
    const reduced =
      css.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(reduced).toContain('.jv-raise');
    expect(reduced).toContain('transform: none');
  });

  it('球体の接地の影と反射のハイライトは canvas に描く（CSS では置かない）', () => {
    expect(css).not.toContain('.jv-core-ground');
    expect(css).not.toContain('.jv-core-sheen');
  });

  it('背景の一番奥の周辺減光は、端で黒 0.5。中心は球体の光と同じ横位置（2 列では球体の列）', () => {
    expect(block('.jv-backdrop')).toMatch(
      /radial-gradient\(\s*ellipse at var\(--glow-x\)[^;]*rgb\(0 0 0 \/ 0\.5\)/,
    );
  });

  it('色を強制する設定では、背景の飾りの光（光の玉・球体の光）を出さない', () => {
    const forced = css.match(/@media \(forced-colors: active\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(forced).toContain('.jv-backdrop::before');
  });

  it('背景のないボタン（jv-raise-ghost）は、ふだん影がなく、hover と押したときだけ jv-raise と同じ', () => {
    expect(block('.jv-raise-ghost')).toContain('box-shadow: none');
    expect(css).toMatch(/:hover[^{]*\.jv-raise-ghost[^{]*\{[^}]*translateY\(-1px\)/);
    expect(css).toMatch(/:active[^{]*\.jv-raise-ghost[^{]*\{[^}]*translateY\(0\)/);
    const reduced =
      css.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(reduced).toContain('.jv-raise-ghost');
  });

  it('吹き出し・入力欄の遠い影は、ヘッダーより弱く、以前（12px・0.2）より少し強い', () => {
    const m = css.match(/--depth-content-shadow:[^;]*, 0 (\d+)px (\d+)px rgb\(0 0 0 \/ ([\d.]+)\)/);
    expect(Number(m?.[2])).toBeGreaterThan(12);
    expect(Number(m?.[3])).toBeGreaterThan(0.2);
    expect(Number(m?.[2])).toBeLessThan(40);
  });
});

describe('文字の字間（オーナーの確認 4）', () => {
  it('ロゴは 0.42em、英字のラベルは 0.24〜0.28em、短い等幅の文字は 0.08〜0.12em', () => {
    expect(em('logo')).toBe(0.42);
    expect(em('caps')).toBeGreaterThanOrEqual(0.24);
    expect(em('caps')).toBeLessThanOrEqual(0.28);
    expect(em('mono')).toBeGreaterThanOrEqual(0.08);
    expect(em('mono')).toBeLessThanOrEqual(0.12);
  });

  it('日本語の本文の字間は広げない（定義しても 0.02em まで）', () => {
    const body = em('body');
    expect(Number.isNaN(body) || body <= 0.02).toBe(true);
  });
});

describe('画面の外周の余白（オーナーの確認 6・7）', () => {
  it('本体の左右の余白は縦長 16px・768px 以上 24px（4 の倍数）で、ノッチ（safe-area）より狭くしない', () => {
    expect(css).toMatch(/--frame-gap: 16px;/);
    expect(css).toMatch(/@media \(min-width: 768px\) \{[^}]*--frame-gap: 24px;/);
    const main = block('.jv-main-frame');
    for (const side of ['right', 'left']) {
      expect(main).toContain(`max(var(--frame-gap), env(safe-area-inset-${side}))`);
    }
  });

  it('入力欄と画面の下端の間は、画面の高さに応じて 24〜48px（4vh。オーナーの確認 10）。ホームバーがあっても、その上に 8px は空ける', () => {
    expect(block('.jv-main-frame')).toContain(
      'max(clamp(24px, 4vh, 48px), calc(env(safe-area-inset-bottom) + 8px))',
    );
    expect(block('.jv-sidebar')).toContain('calc(env(safe-area-inset-bottom) + 8px)');
  });

  it('ヘッダーは帯にせず背景の上に直接置き、ノッチの分だけ下げる（確認 7）', () => {
    expect(css).toMatch(/--frame-top: env\(safe-area-inset-top, 0px\);/);
    const header = block('.jv-header');
    expect(header).toContain('padding-top: var(--frame-top)');
    expect(header).toContain('env(safe-area-inset-left)');
    expect(header).toContain('env(safe-area-inset-right)');
  });

  it('端の位置をそろえる: ☰ の丸（押せる範囲 44px の中の 36px）の左端と状態の札の右端が、本体の左右の端（外周の余白）にそろう', () => {
    const header = block('.jv-header');
    // ☰ の見える丸は押せる範囲の 4px 内側にあるので、そのぶん外側から始める
    expect(header).toContain('max(calc(var(--frame-gap) - 4px), env(safe-area-inset-left))');
    expect(header).toContain('max(var(--frame-gap), env(safe-area-inset-right))');
    // 幅ごとの値を別に書かない（--frame-gap が 16px→24px に変わるのに合わせて動く）
    expect(css).not.toMatch(/@media \(min-width: 768px\) \{\s*\.jv-header/);
  });

  it('重ねて開く記録は、ヘッダーのすぐ下から画面の下まで、左端に接して出す（確認 7）', () => {
    const panel = block('.jv-overlay-panel');
    expect(panel).toContain('top: calc(var(--frame-top) + 56px)');
    expect(panel).toMatch(/bottom: 0;/);
    expect(panel).toMatch(/left: 0;/);
  });

  it('記録のパネルの中の余白は、ノッチと画面の下端（ホームバー）を避ける（確認 7）', () => {
    const sidebar = block('.jv-sidebar');
    expect(sidebar).toContain('env(safe-area-inset-left)');
    expect(sidebar).toContain('env(safe-area-inset-bottom)');
  });

  it('広い画面の記録の列は画面の一番上から始まり、ロゴの行はノッチの分だけ下げる（確認 8）', () => {
    expect(block('.jv-sidebar[data-column]')).toContain('padding-top: var(--frame-top)');
  });

  it('測れないときの球体の大きさも、記録の列（320px・1024px 以上）を除いた本体の幅で決める（確認 8）', () => {
    expect(css).toMatch(
      /@media \(min-width: 1024px\) \{\s*(\/\*[\s\S]*?\*\/\s*)?\.jv-backdrop\[data-sidebar\] \{\s*--core-size: clamp\(190px, min\(35vh, calc\(\(100vw - 320px\) \* 0\.33\)\), 420px\);/,
    );
  });

  it('2 列のときの光の中心は、球体を 12px 上げたぶん上へ（Web デザイナーのレビュー）', () => {
    expect(css).toContain(
      '--glow-y: calc(50% + 12px + var(--frame-top) / 2 - var(--frame-gap) / 2);',
    );
  });
});

describe('大きさのトークン（オーナーの確認 9）', () => {
  it('ボタンの見える大きさは 3 段階（sm 32px・md 40px・lg 48px）、会話の列の幅は 50rem', () => {
    expect(css).toMatch(/--spacing-btn-sm: 32px;/);
    expect(css).toMatch(/--spacing-btn-md: 40px;/);
    expect(css).toMatch(/--spacing-btn-lg: 48px;/);
    expect(css).toMatch(/--container-chat: 50rem;/);
  });

  const dir = join(process.cwd(), 'src', 'components');
  const sources = () =>
    (readdirSync(dir, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'))
      .map((f) => [f, readFileSync(join(dir, f), 'utf8')] as const);

  it('丸いアイコンのボタンの見た目は、トークン（size-btn-*）だけを使う（size-8・size-9・size-13 などを使わない）', () => {
    for (const [f, source] of sources()) {
      expect(source, f).not.toMatch(/\bsize-(?:7|8|9|10|12|13|14)\b/);
    }
  });

  it('会話の列と入力欄は同じ幅のトークンを使い、古い幅（max-w-160・max-w-measure・max-w-3xl）を残さない', () => {
    for (const [f, source] of sources()) {
      expect(source, f).not.toMatch(/max-w-(?:160|measure|3xl)\b/);
    }
  });

  it('2 列のときの球体の列は本体の 40%（会話の列を広くする）。光の中心もその列の中央', () => {
    expect(css).toContain('(100% - var(--frame-gap) * 2) * 0.2)');
    expect(css).toContain('(100% - 320px - var(--frame-gap) * 2) * 0.2)');
  });
});

describe('角の半径（オーナーの確認 7）', () => {
  const px = (name: string) => Number(css.match(new RegExp(`--radius-${name}: (\\d+)px;`))?.[1]);

  it('入力欄・コードブロック・表・吹き出しは 8〜12px、小さな部品は 6〜8px のトークンにまとめる', () => {
    expect(px('field')).toBeGreaterThanOrEqual(8);
    expect(px('field')).toBeLessThanOrEqual(12);
    expect(px('chip')).toBeGreaterThanOrEqual(6);
    expect(px('chip')).toBeLessThanOrEqual(8);
    // コードの中のインラインコードはさらに小さく 4px
    expect(px('code')).toBe(4);
  });

  const dir = join(process.cwd(), 'src', 'components');
  const sources = () => {
    const files = (readdirSync(dir, { recursive: true }) as string[]).filter(
      (f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'),
    );
    expect(files.length).toBeGreaterThan(0);
    return files.map((f) => [f, readFileSync(join(dir, f), 'utf8')] as const);
  };

  it('部品は大きな角丸（rounded-lg〜3xl）を使わない（トークンの rounded-field・rounded-chip を使う）', () => {
    for (const [f, source] of sources()) {
      expect(source, f).not.toMatch(/rounded-(?:[trbl]{1,2}-)?(?:lg|xl|2xl|3xl)\b/);
    }
  });

  it('高さ 40px 以上の部品は rounded-field、それより小さいものだけ rounded-chip', () => {
    // クラスの文字列ごとに見る（高さ 40px 以上 = h-10 以上・min-h-10 以上・size-10 以上）
    const tall = /(?:^|\s)(?:min-h|h|size)-(?:1[0-9]|[2-9][0-9])(?:\s|$)/;
    for (const [f, source] of sources()) {
      for (const [, cls = ''] of source.matchAll(/className=[{`"']+([^"`']*)/g)) {
        if (cls.includes('rounded-chip')) expect(tall.test(cls), `${f}: ${cls}`).toBe(false);
      }
    }
  });
});

describe('会話の一覧の上下のぼかし（オーナーの確認 7）', () => {
  it('上に続きがあるときは上端、下に続きがあるときは下端を、同じ 48px でぼかす（両方のときは両端）', () => {
    expect(block('.jv-fade[data-fade-top]')).toContain(
      'linear-gradient(to bottom, transparent, #000 48px)',
    );
    expect(block('.jv-fade[data-fade-bottom]')).toContain(
      'linear-gradient(to top, transparent, #000 48px)',
    );
    // 整形で改行が入るので、空白をまとめてから比べる
    const both = block('.jv-fade[data-fade-top][data-fade-bottom]')
      .replace(/\s+/g, ' ')
      .replace(/\( /g, '(')
      .replace(/ \)/g, ')');
    expect(both).toContain(
      'linear-gradient(to bottom, transparent, #000 48px, #000 calc(100% - 48px), transparent)',
    );
  });

  it('発言の出る動きは終わったら残さない（opacity の動きが残ると、中のガラスのぼかしが効かない。オーナーの確認 9）', () => {
    expect(css).toMatch(
      /--animate-rise: jv-rise var\(--motion-base\) var\(--ease-standard\) backwards;/,
    );
  });
});

describe('透明感（オーナーの確認 6）', () => {
  it('背景は真っ黒より少し明るい紺（#04060a より明るく、#0a1020 より暗い）', () => {
    const ink = hex(css.match(/--color-ink: (#[0-9a-f]{6});/)?.[1] ?? '#000000');
    expect(luminance(ink)).toBeGreaterThan(luminance([0x04, 0x06, 0x0a]));
    expect(luminance(ink)).toBeLessThanOrEqual(luminance([0x0a, 0x10, 0x20]));
  });

  it('背景の一番奥に、sky と violet のごく薄い大きな光の玉を置く', () => {
    const glow = block('.jv-backdrop::before');
    expect(glow).toMatch(/color-mix\(in srgb, var\(--color-state-idle\) \d+%, transparent\)/);
    expect(glow).toMatch(/color-mix\(in srgb, var\(--color-state-thinking\) \d+%, transparent\)/);
  });

  it('ガラスのぼかしは 24px（オーナーの確認 9）', () => {
    expect(css).toMatch(/--glass-blur: 24px;/);
  });

  it('広い画面の記録の列は、上に行くほど背景に溶ける: 面と右の線を縦のグラデーションで消す（オーナーの確認 10）', () => {
    // 面（ガラス・ぼかし・影）は列の後ろの疑似要素に描き、上端が透明になる mask をかける（中の文字は消さない）
    const face = block('.jv-sidebar-column::before').replace(/\s+/g, ' ');
    expect(face).toContain('backdrop-filter: blur(var(--glass-blur))');
    expect(face).toContain('var(--glass-bg-sidebar)');
    expect(face).toMatch(/mask-image: linear-gradient\(to top, #000 \d+%, transparent\)/);
    // 右の線も上端は透明
    const line = block('.jv-sidebar-column::after').replace(/\s+/g, ' ');
    expect(line).toContain('width: 1px');
    expect(line).toMatch(
      /linear-gradient\(to top, rgb\(255 255 255 \/ 0\.08\) \d+%, transparent\)/,
    );
  });

  it('ガラスの面は白を 5% 混ぜて背景より少し明るくし、上端のハイライトと 1px の枠（白 8%）で面の存在が分かる（オーナーの確認 9）', () => {
    for (const name of ['.jv-glass', '.jv-glass-flat']) {
      const glass = block(name);
      expect(glass, name).toContain(
        'linear-gradient(rgb(255 255 255 / 0.05), rgb(255 255 255 / 0.05))',
      );
      expect(glass, name).toContain('var(--glass-ring)');
    }
    expect(css).toMatch(/--glass-ring: inset 0 0 0 1px rgb\(255 255 255 \/ 0\.08\);/);
  });

  it('ガラスの後ろを通る光の玉をはっきりさせる: violet は記録の列の後ろ（左）、sky は入力欄の後ろ（下）（オーナーの確認 9）', () => {
    const glow = block('.jv-backdrop::before').replace(/\s+/g, ' ');
    expect(glow).toMatch(
      /circle at 8% 42%, color-mix\(in srgb, var\(--color-state-thinking\) (1[6-9]|2\d)%/,
    );
    expect(glow).toMatch(
      /circle at 62% 96%, color-mix\(in srgb, var\(--color-state-idle\) (1[6-9]|2\d)%/,
    );
  });

  it('ガラスの上端のハイライト（白 10%。12% 未満）が面と見分けられる（1.2:1 以上）', () => {
    const alpha = Number(
      css.match(/--glass-highlight: inset 0 1px 0 rgb\(255 255 255 \/ ([\d.]+)\);/)?.[1],
    );
    expect(alpha).toBe(0.1);
    expect(alpha).toBeLessThan(0.12);
    const ink = hex(css.match(/--color-ink: (#[0-9a-f]{6});/)?.[1] ?? '#000000');
    const surface = over([10, 16, 32], 0.5, ink);
    const line = over([255, 255, 255], alpha, surface);
    expect(contrast(line, surface)).toBeGreaterThanOrEqual(1.2);
  });
});

describe('モーダルの後ろの幕', () => {
  it('どのモーダルも同じ幕（.jv-scrim）で、後ろを少し暗くして少しぼかす', () => {
    const scrim = block('.jv-scrim-dialog::backdrop');
    expect(scrim).toContain('background-color: rgb(3 6 14 / 0.45)');
    expect(scrim).toContain('backdrop-filter: blur(4px)');
    expect(css).toMatch(/\.jv-scrim,\s*\.jv-scrim-dialog::backdrop \{/);
  });

  it('部品は幕を自分で作らない（暗い色の全面の幕・dialog の backdrop: を書かない）', () => {
    const dir = join(process.cwd(), 'src', 'components');
    const files = (readdirSync(dir, { recursive: true }) as string[]).filter(
      (f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'),
    );
    for (const f of files) {
      const source = readFileSync(join(dir, f), 'utf8');
      expect(source, f).not.toMatch(/fixed inset-0[^"'`]*\bbg-(?:black|slate-950|ink)\//);
      expect(source, f).not.toMatch(/\bbackdrop:bg-/);
    }
  });

  it('透明を減らす設定では、幕のぼかしを止めて暗くする', () => {
    const reduced =
      css.match(/@media \(prefers-reduced-transparency: reduce\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(reduced).toMatch(
      /\.jv-scrim,\s*\.jv-scrim-dialog::backdrop \{\s*background-color: rgb\(3 6 14 \/ 0\.8\);\s*backdrop-filter: none;/,
    );
  });
});
