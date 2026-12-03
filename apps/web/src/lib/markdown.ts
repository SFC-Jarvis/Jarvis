/**
 * JARVIS の返事（Markdown）を整えて出すための、純粋な関数と図（mermaid）の設定（オーナーの確認 5）。
 * 描画は components/chat/MessageMarkdown.tsx。mermaid 本体は必要になったときだけ読み込む
 */
import type { MermaidConfig } from 'mermaid';

/** 通すリンクの種類。ほか（javascript:・data:・相対パスなど）は通さない */
const SAFE_PROTOCOLS = ['http:', 'https:', 'mailto:'];

/** リンクの行き先。http・https・mailto だけそのまま返し、それ以外は空文字（リンクにしない） */
export function safeUrl(url: string): string {
  const trimmed = url.trim();
  const protocol = /^([a-z][a-z0-9+.-]*:)/i.exec(trimmed)?.[1]?.toLowerCase();
  return protocol && SAFE_PROTOCOLS.includes(protocol) ? trimmed : '';
}

/** 数として読むセル（符号・通貨・桁区切り・小数・% と、うしろの短い単位を許す） */
const NUMERIC = /^[-+]?[¥$€]?\d{1,3}(,\d{3})*(\.\d+)?%?\s*(件|個|回|人|円|時間|分|秒|日|h|m|kg)?$/;
const PLAIN_NUMBER = /^[-+]?[¥$€]?\d+(\.\d+)?%?\s*(件|個|回|人|円|時間|分|秒|日|h|m|kg)?$/;

/** 表のセルが数字か（数字の列は右寄せにする） */
export function isNumericCell(text: string): boolean {
  const t = text.trim();
  return t !== '' && (NUMERIC.test(t) || PLAIN_NUMBER.test(t));
}

/** 表の本体の行から、空でないセルがすべて数字の列の番号を返す */
export function numericColumns(rows: string[][]): Set<number> {
  const width = Math.max(0, ...rows.map((r) => r.length));
  const result = new Set<number>();
  for (let col = 0; col < width; col++) {
    const cells = rows.map((r) => (r[col] ?? '').trim()).filter((t) => t !== '');
    if (cells.length > 0 && cells.every(isNumericCell)) result.add(col);
  }
  return result;
}

/** コードブロックの class（language-xxx）から言語を取り出す */
export function languageOf(className: unknown): string {
  const names = Array.isArray(className) ? className : [className];
  for (const name of names) {
    const m = typeof name === 'string' ? /^language-(.+)$/.exec(name) : null;
    if (m?.[1]) return m[1];
  }
  return '';
}

/** 画面の色（globals.css と同じ値。markdown.test.ts で確かめる） */
const INK = '#070b14';
const PANEL = '#0a1020';
const SURFACE = '#0f1a33';
const SKY = '#38bdf8';
const VIOLET = '#a78bfa';
const EMERALD = '#34d399';
const AMBER = '#fcd34d';
/** 文字と線（Tailwind の slate） */
const TEXT = '#e2e8f0';
const TITLE = '#f1f5f9';
const MUTED = '#94a3b8';
const GRID = '#334155';

/** 図の中の %%{init}%% で変えさせない設定 */
const SECURE_KEYS = [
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
] as const;

/** 図の設定。暗い画面になじむ色と、画面と同じフォント */
export function mermaidConfig(fontFamily: string) {
  return {
    startOnLoad: false,
    // 図の中にスクリプトやクリックの動きを入れない（出力の SVG も消毒される）
    securityLevel: 'strict',
    // 図の中の %%{init}%% の指示で上書きさせない項目（themeCSS の url(https…) で外へ通信させないなど）
    secure: [...SECURE_KEYS],
    // 描けなかったときに mermaid のエラーの図を出さない（画面ではコードとして出す）
    suppressErrorRendering: true,
    theme: 'base',
    fontFamily,
    themeVariables: {
      darkMode: true,
      fontFamily,
      fontSize: '13px',
      background: INK,
      primaryColor: SURFACE,
      primaryTextColor: TEXT,
      primaryBorderColor: SKY,
      secondaryColor: PANEL,
      secondaryTextColor: TEXT,
      secondaryBorderColor: GRID,
      tertiaryColor: PANEL,
      tertiaryTextColor: TEXT,
      tertiaryBorderColor: GRID,
      mainBkg: SURFACE,
      nodeBorder: SKY,
      clusterBkg: PANEL,
      clusterBorder: GRID,
      lineColor: MUTED,
      textColor: TEXT,
      titleColor: TITLE,
      edgeLabelBackground: PANEL,
      // シーケンス図
      actorBkg: SURFACE,
      actorBorder: SKY,
      actorTextColor: TEXT,
      actorLineColor: MUTED,
      signalColor: MUTED,
      signalTextColor: TEXT,
      labelBoxBkgColor: PANEL,
      labelBoxBorderColor: GRID,
      labelTextColor: TEXT,
      loopTextColor: TEXT,
      noteBkgColor: PANEL,
      noteBorderColor: GRID,
      noteTextColor: TEXT,
      activationBkgColor: SURFACE,
      activationBorderColor: SKY,
      // 円グラフ（状態の色を順に使う。区切りは背景の色）
      pie1: SKY,
      pie2: VIOLET,
      pie3: EMERALD,
      pie4: AMBER,
      pie5: MUTED,
      pieStrokeColor: INK,
      pieOuterStrokeColor: GRID,
      pieTitleTextColor: TITLE,
      pieSectionTextColor: INK,
      pieLegendTextColor: TEXT,
      pieOpacity: '0.9',
      // ガントチャート
      // 明るい帯（進行中・完了・重要）の上の文字は濃い色（taskTextDarkColor）
      sectionBkgColor: PANEL,
      altSectionBkgColor: SURFACE,
      sectionBkgColor2: PANEL,
      taskBkgColor: SURFACE,
      taskBorderColor: SKY,
      taskTextColor: TEXT,
      taskTextLightColor: TEXT,
      taskTextDarkColor: INK,
      taskTextOutsideColor: TEXT,
      activeTaskBkgColor: SKY,
      activeTaskBorderColor: SKY,
      doneTaskBkgColor: MUTED,
      doneTaskBorderColor: GRID,
      critBkgColor: AMBER,
      critBorderColor: AMBER,
      gridColor: GRID,
      todayLineColor: VIOLET,
      // 棒・折れ線（xychart-beta）
      xyChart: {
        backgroundColor: 'transparent',
        titleColor: TITLE,
        xAxisLabelColor: TEXT,
        xAxisTitleColor: TEXT,
        xAxisTickColor: MUTED,
        xAxisLineColor: MUTED,
        yAxisLabelColor: TEXT,
        yAxisTitleColor: TEXT,
        yAxisTickColor: MUTED,
        yAxisLineColor: MUTED,
        plotColorPalette: `${SKY}, ${VIOLET}, ${EMERALD}, ${AMBER}`,
      },
    },
  } satisfies MermaidConfig;
}

/**
 * 描いた SVG に外への通信になるもの（url(http…)・url(//…)・@import）が入っていないか。
 * secure で防いでいるが、念のため入っていたら図にしない。図の中の参照（url(#id)）は通す
 */
export function isUnsafeSvg(svg: string): boolean {
  return /url\(\s*['"]?\s*(https?:|\/\/)/i.test(svg) || /@import/i.test(svg);
}

/** 図の種類ごとの、描いている間の最低の高さ（画面がガタつかないように。Tailwind のクラス） */
const MIN_HEIGHTS: { type: RegExp; className: string }[] = [
  { type: /^pie\b/, className: 'min-h-70' },
  { type: /^xychart(-beta)?\b/, className: 'min-h-70' },
  { type: /^sequenceDiagram\b/, className: 'min-h-60' },
  { type: /^gantt\b/, className: 'min-h-50' },
  { type: /^(flowchart|graph)\b/, className: 'min-h-40' },
];

/** 図のコードの最初の行（%% の指示・コメント・空行を飛ばす）から、描いている間の最低の高さを決める */
export function diagramMinHeight(code: string): string {
  const first = code
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line !== '' && !line.startsWith('%%'));
  return MIN_HEIGHTS.find((m) => m.type.test(first ?? ''))?.className ?? 'min-h-40';
}

/** 使う mermaid の機能（テストで偽物を渡せるように、必要な分だけ） */
export type MermaidApi = {
  initialize: (config: MermaidConfig) => void;
  render: (id: string, code: string) => Promise<{ svg: string }>;
};

type Importer = () => Promise<{ default: MermaidApi }>;

/**
 * mermaid を読み込む関数を作る。最初に呼んだときだけ読み込んで初期化し、あとは同じものを返す。
 * 読み込みに失敗したら覚えず、次に呼んだときにもう一度読み込む
 */
export function createMermaidLoader(
  importer: Importer,
  fontFamily: () => string = () => 'system-ui, sans-serif',
): () => Promise<MermaidApi> {
  let loading: Promise<MermaidApi> | null = null;
  return () => {
    loading ??= importer().then(
      ({ default: api }) => {
        api.initialize(mermaidConfig(fontFamily()));
        return api;
      },
      (e: unknown) => {
        loading = null;
        throw e;
      },
    );
    return loading;
  };
}
