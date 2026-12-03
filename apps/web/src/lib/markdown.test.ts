import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createMermaidLoader,
  isNumericCell,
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
    expect(config.themeVariables.fontFamily).toBe('system-ui');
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
