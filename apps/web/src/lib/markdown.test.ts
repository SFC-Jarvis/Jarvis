import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIAGRAM_FONT_PX } from './diagram';
import {
  createMermaidLoader,
  diagramMinHeight,
  isNumericCell,
  isSafeSvg,
  languageOf,
  type MermaidApi,
  mermaidConfig,
  numericColumns,
  safeUrl,
} from './markdown';

// テストは apps/web で動く（vitest.config.ts の場所）
const css = readFileSync(join(process.cwd(), 'src', 'app', 'globals.css'), 'utf8');
const cssColor = (name: string) => css.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))?.[1];

describe('safeUrl（リンクの行き先）', () => {
  it('http・https・mailto はそのまま通す', () => {
    expect(safeUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(safeUrl('http://example.com')).toBe('http://example.com');
    expect(safeUrl('mailto:someone@example.com')).toBe('mailto:someone@example.com');
  });

  it('javascript: などほかの行き先は通さない（大文字や前の空白でごまかしても同じ）', () => {
    for (const url of [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      '  javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox',
      'file:///etc/passwd',
      '/relative/path',
      '',
    ]) {
      expect(safeUrl(url), url).toBe('');
    }
  });
});

describe('isNumericCell（表の数字のセル）', () => {
  it('数・桁区切り・小数・符号・% や ¥・短い単位は数字とみなす', () => {
    for (const text of [
      '12',
      '1,200',
      '-3.5',
      '+4',
      '45%',
      '¥1,000',
      '$9.99',
      '3 件',
      '12時間',
      '90分',
    ]) {
      expect(isNumericCell(text), text).toBe(true);
    }
  });

  it('文字・日付・空のセルは数字とみなさない', () => {
    for (const text of ['', 'レポート', '1a2', '2026-12-03', '12/3', '第 3 回']) {
      expect(isNumericCell(text), text).toBe(false);
    }
  });
});

describe('numericColumns（右寄せにする列）', () => {
  it('空でないセルがすべて数字の列だけを返す', () => {
    const rows = [
      ['レポート', '3', '45%'],
      ['バイト', '12', ''],
      ['部活', '-', '10%'],
    ];
    expect([...numericColumns(rows)]).toEqual([2]);
  });

  it('すべて空の列は数字の列にしない', () => {
    expect([
      ...numericColumns([
        ['a', ''],
        ['b', ''],
      ]),
    ]).toEqual([]);
  });
});

describe('languageOf（コードブロックの言語）', () => {
  it('language-xxx のクラスから言語を取り出す', () => {
    expect(languageOf(['language-mermaid'])).toBe('mermaid');
    expect(languageOf('language-ts')).toBe('ts');
    expect(languageOf(undefined)).toBe('');
    expect(languageOf(['other'])).toBe('');
  });
});

describe('mermaidConfig（図の設定）', () => {
  it('勝手に描かず、strict（スクリプトやリンクを入れない）、base のテーマ', () => {
    const config = mermaidConfig('system-ui');
    expect(config.startOnLoad).toBe(false);
    expect(config.securityLevel).toBe('strict');
    expect(config.theme).toBe('base');
    expect(config.fontFamily).toBe('system-ui');
    expect(config.themeVariables.fontFamily).toBe('system-ui'); // 縮小の下限（0.75 倍）でも 12px 以上で読める大きさ（オーナーの確認 11）
    expect(config.themeVariables.fontSize).toBe(`${DIAGRAM_FONT_PX}px`);
  });

  it('テーマの色は画面の色（globals.css の背景・面・状態の色）と同じ', () => {
    const v = mermaidConfig('system-ui').themeVariables;
    expect(v.background).toBe(cssColor('ink'));
    expect(v.primaryColor).toBe(cssColor('surface'));
    expect(v.secondaryColor).toBe(cssColor('panel'));
    expect(v.primaryBorderColor).toBe(cssColor('state-idle'));
    expect(v.pie1).toBe(cssColor('state-idle'));
    expect(v.pie2).toBe(cssColor('state-thinking'));
    expect(v.pie3).toBe(cssColor('state-listening'));
    expect(v.pie4).toBe(cssColor('state-speaking'));
    expect(v.xyChart.plotColorPalette.split(',')[0]?.trim()).toBe(cssColor('state-idle'));
    expect(v.darkMode).toBe(true);
  });

  it('図の中の %%{init}%% で、安全と見た目の設定を上書きさせない（secure）。失敗の図は描かない', () => {
    const config = mermaidConfig('system-ui');
    expect(config.secure).toEqual(
      expect.arrayContaining([
        'secure',
        'securityLevel',
        'startOnLoad',
        'maxTextSize',
        'maxEdges',
        'suppressErrorRendering',
        'theme',
        'themeCSS',
        'themeVariables',
        'fontFamily',
        'altFontFamily',
        'darkMode',
        'htmlLabels',
        'dompurifyConfig',
      ]),
    );
    expect(config.suppressErrorRendering).toBe(true);
  });

  it('ガントチャートの文字が背景と見分けられる色（濃い文字・明るい完了の帯）', () => {
    const v = mermaidConfig('system-ui').themeVariables;
    expect(v.taskTextDarkColor).toBe(cssColor('ink'));
    expect(v.doneTaskBkgColor).toBe('#94a3b8');
    expect(v.doneTaskBorderColor).toBe('#334155');
    expect(v.altSectionBkgColor).toBe(cssColor('surface'));
  });
});

describe('createMermaidLoader が mermaid に渡す設定', () => {
  it('初期化に安全の設定（secure・strict・suppressErrorRendering）を渡す。init の指示はこれらを上書きできない', async () => {
    const api: MermaidApi = { initialize: vi.fn(), render: vi.fn() };
    await createMermaidLoader(() => Promise.resolve({ default: api }))();
    const passed = vi.mocked(api.initialize).mock.calls[0]?.[0];
    expect(passed?.securityLevel).toBe('strict');
    expect(passed?.suppressErrorRendering).toBe(true);
    expect(passed?.secure).toEqual(
      expect.arrayContaining(['themeCSS', 'themeVariables', 'securityLevel', 'secure']),
    );
  });
});

describe('isSafeSvg（描いた図が外へ通信しないか。許すものだけ通す）', () => {
  const svg = (inner: string, attrs = '') =>
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"${attrs}>${inner}</svg>`;

  it('ふつうの mermaid の図（図の中の # への参照・foreignObject の文字）は通す', () => {
    const normal = svg(
      [
        '<style>#jv-mermaid-1{font-family:"Noto Sans JP",sans-serif;fill:#e2e8f0;}',
        '#jv-mermaid-1 .edge{stroke-width:2px;}#jv-mermaid-1 :root{--mermaid-font-family:sans-serif;}</style>',
        '<defs><marker id="arrowhead"><path d="M0,0 L10,5"/></marker>',
        '<linearGradient id="g"><stop offset="0"/></linearGradient></defs>',
        '<g class="node" style="fill:#0f1a33;stroke:#38bdf8"><rect width="10" height="10" fill="url(#g)"/>',
        '<foreignObject width="80" height="24"><div xmlns="http://www.w3.org/1999/xhtml" style="display:inline-block">',
        '<span class="nodeLabel">締切</span></div></foreignObject></g>',
        '<path marker-end="url(#arrowhead)" d="M0,0 L1,1"/><use href="#arrowhead"/>',
      ].join(''),
      ' style="max-width: 400px;" aria-roledescription="flowchart-v2" role="graphics-document document"',
    );
    expect(isSafeSvg(normal)).toBe(true);
  });

  it.each([
    ['style の url(https…)', svg('<style>.a{background:url(https://x.example/a.png)}</style>')],
    ['大文字・引用符・空白の url', svg('<style>.a{background:url( "HTTP://x.example")}</style>')],
    ['// で始まる url', svg("<style>.a{background:url('//x.example/a')}</style>")],
    ['@import', svg('<style>@import "x.css";</style>')],
    ['CSS のエスケープ u\\72l(', svg('<style>.a{background:u\\72l(https://x.example)}</style>')],
    ['CSS のエスケープ url(\\68ttp', svg('<style>.a{background:url(\\68ttp://x.example)}</style>')],
    ['CSS のエスケープ @\\69mport', svg('<style>@\\69mport "x.css";</style>')],
    ['image-set', svg('<style>.a{background:image-set("https://x.example/a.png" 1x)}</style>')],
    ['style 属性の url', svg('<g style="background:url(https://x.example/a)"></g>')],
    [
      'style 属性の文字参照 &#104;ttp',
      svg('<g style="background:url(&#104;ttps://x.example)"></g>'),
    ],
    ['塗りの属性の url', svg('<rect fill="url(https://x.example/p.svg#p)"/>')],
    ['image の href', svg('<image href="https://x.example/a.png"/>')],
    ['image の xlink:href', svg('<image xlink:href="https://x.example/a.png"/>')],
    ['文字参照の href', svg('<image href="&#104;ttps://x.example/a.png"/>')],
    ['feImage の href', svg('<filter id="f"><feImage href="https://x.example/a.png"/></filter>')],
    ['use の外部の href', svg('<use href="https://x.example/s.svg#a"/>')],
    ['a の href', svg('<a href="https://x.example"><text>x</text></a>')],
    ['script', svg('<script>1</script>')],
    [
      'あとから href を書き換えるアニメーション',
      svg('<a><set attributeName="href" to="https://x.example"/></a>'),
    ],
    ['on* 属性', svg('<g onload="1"></g>')],
    [
      'foreignObject の中の img',
      svg(
        '<foreignObject><img xmlns="http://www.w3.org/1999/xhtml" src="https://x.example/a.png"/></foreignObject>',
      ),
    ],
    [
      'foreignObject の中の iframe',
      svg('<foreignObject><iframe xmlns="http://www.w3.org/1999/xhtml"></iframe></foreignObject>'),
    ],
  ])('%s は拒む', (_, unsafe) => {
    expect(isSafeSvg(unsafe)).toBe(false);
  });
});

describe('diagramMinHeight（描いている間の最低の高さ）', () => {
  it.each([
    ['円グラフは凡例があるので 280px', 'pie title 1 日', 'min-h-70'],
    ['流れ図は 160px', 'flowchart LR\n  A --> B', 'min-h-40'],
    ['graph も流れ図と同じ 160px', 'graph TD\n  A --> B', 'min-h-40'],
    ['シーケンス図は 240px', 'sequenceDiagram\n  A->>B: やあ', 'min-h-60'],
    ['棒・折れ線は 280px', 'xychart-beta\n  bar [1, 2]', 'min-h-70'],
    ['ガントチャートは 200px', 'gantt\n  title 計画', 'min-h-50'],
    [
      '%% の指示とコメントは飛ばして種類を見る',
      '%%{init: {}}%%\n%% メモ\n\npie title 1 日',
      'min-h-70',
    ],
    ['ほかの種類は 160px', 'classDiagram', 'min-h-40'],
  ])('%s', (_, code, expected) => {
    expect(diagramMinHeight(code)).toBe(expected);
  });
});

describe('createMermaidLoader（必要になったときだけ読み込む）', () => {
  it('何度呼んでも読み込みと初期化は 1 回だけ', async () => {
    const api: MermaidApi = { initialize: vi.fn(), render: vi.fn() };
    const importer = vi.fn(() => Promise.resolve({ default: api }));
    const load = createMermaidLoader(importer);
    const [a, b] = await Promise.all([load(), load()]);
    expect(a).toBe(api);
    expect(b).toBe(api);
    expect(importer).toHaveBeenCalledTimes(1);
    expect(api.initialize).toHaveBeenCalledTimes(1);
  });

  it('読み込みに失敗したら、次に呼んだときにもう一度読み込む', async () => {
    const api: MermaidApi = { initialize: vi.fn(), render: vi.fn() };
    const importer = vi
      .fn()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ default: api });
    const load = createMermaidLoader(importer);
    await expect(load()).rejects.toThrow('network');
    await expect(load()).resolves.toBe(api);
  });
});
