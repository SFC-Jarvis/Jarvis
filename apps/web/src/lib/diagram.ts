/**
 * 図（mermaid）のための純粋な関数（オーナーの確認 10・11）。
 * 描画は components/chat/MermaidDiagram.tsx
 */

/** 色を指定する文（これらで始まる行・文は取り除く） */
const STYLE_STATEMENT = /^(style|classdef|class|linkstyle)(\s|$)/i;
/** ノードに付けたクラス（A:::hot） */
const CLASS_SUFFIX = /:::[A-Za-z_][\w-]*/g;

/** 最初の意味のある行（%% の指示・コメント・空行を飛ばす） */
export function firstStatement(code: string): string {
  return (
    code
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '' && !line.startsWith('%%')) ?? ''
  );
}

/**
 * 描く前に、モデルが書いた色の指定（style・classDef・class・linkStyle と :::クラス名）を取り除く。
 * 図は画面のテーマの色だけで描く。クラス図の class は図の中身なので残す。
 * flowchart は ; で文を区切れるので、文ごとに見る。コードブロックの表示には元のコードを使う
 */
export function stripMermaidStyles(code: string): string {
  const type = firstStatement(code);
  const isClassDiagram = /^classDiagram\b/.test(type);
  const isFlowchart = /^(flowchart|graph)\b/.test(type);
  const isStyle = (statement: string) => {
    const s = statement.trim();
    if (isClassDiagram && /^class\s/.test(s)) return false;
    return STYLE_STATEMENT.test(s);
  };
  const kept: string[] = [];
  for (const line of code.split('\n')) {
    const parts = isFlowchart ? line.split(';') : [line];
    const rest = parts.filter((p) => !isStyle(p));
    if (rest.length === 0 || (rest.length < parts.length && rest.join('').trim() === '')) continue;
    kept.push(rest.join(';').replace(CLASS_SUFFIX, ''));
  }
  return kept.join('\n');
}

/** チャット欄の図は、自然な大きさのこの倍率より小さくしない（それ以上は図の箱を横にスクロール） */
export const DIAGRAM_MIN_SCALE = 0.75;

/** 描いた SVG の viewBox の幅から、縮める下限の幅（px）を決める。読めなければ null */
export function diagramMinWidth(svg: string): number | null {
  const box = /viewBox="([^"]*)"/
    .exec(svg)?.[1]
    ?.trim()
    .split(/[\s,]+/);
  const width = Number(box?.[2]);
  if (box?.length !== 4 || !Number.isFinite(width) || width <= 0) return null;
  return Math.round(width * DIAGRAM_MIN_SCALE);
}

/** 図の文字の大きさ（px）。縮小の下限（0.75 倍）でも 12px 以上で読めるようにする（オーナーの確認 11） */
export const DIAGRAM_FONT_PX = 16;

/** 拡大表示の見え方（transform: translate(x, y) scale(scale)。transform-origin は左上） */
export type ZoomView = { scale: number; x: number; y: number };
export type Point = { x: number; y: number };

/** 画面に収まる大きさ（拡大表示を開いたときと「元の大きさ」） */
export const ZOOM_RESET: ZoomView = { scale: 1, x: 0, y: 0 };
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 8;
/** ＋・− ボタン 1 回の倍率 */
export const ZOOM_STEP = 1.25;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** 指した点（拡大表示の枠の中の座標）を動かさずに、倍率を factor 倍にする */
export function zoomAt(view: ZoomView, factor: number, point: Point): ZoomView {
  const scale = clamp(view.scale * factor, ZOOM_MIN, ZOOM_MAX);
  const k = scale / view.scale;
  if (k === 1) return view;
  return { scale, x: point.x - (point.x - view.x) * k, y: point.y - (point.y - view.y) * k };
}

/** ドラッグの分だけ動かす */
export function panBy(view: ZoomView, dx: number, dy: number): ZoomView {
  return { ...view, x: view.x + dx, y: view.y + dy };
}

/** ホイールの回した量（deltaY。下へ回すと正）を倍率に変える */
export function wheelFactor(deltaY: number): number {
  return Math.exp(-deltaY * 0.0015);
}

/** ラベルを引用符で囲まないと mermaid が読めない文字 */
const NEEDS_QUOTE = /[:()/<>#;"|]/;
/** 全角の矢印・ダッシュの矢印 */
const BAD_ARROW = /\s*(?:→|⟶|—>|–>|－＞|ー>)\s*/g;
/** ID[ラベル](補足)（ID は英数字・_・日本語） */
const LABEL_WITH_NOTE = /([\w぀-ヿ㐀-鿿]+)\[([^\]"\n]*)\]\(([^)\n]*)\)/g;
/** ID のすぐ後ろの、引用符のない [ラベル]・(ラベル)・{ラベル}（[( (( {{ などの形の指定は除く） */
const PLAIN_LABELS = [
  /([\w぀-ヿ㐀-鿿])\[(?![("[/\\])([^[\]\n]*)\]/g,
  /([\w぀-ヿ㐀-鿿])\((?![(["])([^()\n]*)\)/g,
  /([\w぀-ヿ㐀-鿿])\{(?![{"])([^{}\n]*)\}/g,
];
const OPEN_CLOSE: Record<string, [string, string]> = {
  '[': ['[', ']'],
  '(': ['(', ')'],
  '{': ['{', '}'],
};

/** その位置が引用符の外か（それまでの " の数が偶数） */
const outsideQuotes = (line: string, at: number) =>
  (line.slice(0, at).match(/"/g)?.length ?? 0) % 2 === 0;
const quoted = (label: string) => `"${label.replace(/"/g, '#quot;')}"`;

/** flowchart の 1 行を直す */
function repairLine(line: string): string {
  let s = line.replace(BAD_ARROW, (m: string, at: number, str: string) =>
    outsideQuotes(str, at) ? ' --> ' : m,
  );
  // (a) ID[ラベル](補足) → ID["ラベル（補足）"]
  s = s.replace(
    LABEL_WITH_NOTE,
    (m: string, id: string, label: string, note: string, at: number, str: string) =>
      outsideQuotes(str, at) ? `${id}[${quoted(`${label}（${note}）`)}]` : m,
  );
  // (b) 読めない文字を含む、引用符のないラベルを囲む
  for (const re of PLAIN_LABELS) {
    s = s.replace(re, (m: string, id: string, label: string, at: number, str: string) => {
      if (!outsideQuotes(str, at) || !NEEDS_QUOTE.test(label)) return m;
      const [open, close] = OPEN_CLOSE[m.charAt(id.length)] ?? ['[', ']'];
      return `${id}${open}${quoted(label)}${close}`;
    });
  }
  return s;
}

/**
 * モデルがよく書く mermaid の誤りを直す（第5回）。描けなかったときに 1 回だけ、直したコードで描き直す。
 * - ID[ラベル](補足) → ID["ラベル（補足）"]
 * - 引用符のない [] () {} のラベルに : ( ) / < > # ; " | があれば "..." で囲む（中の " は #quot;）
 * - 全角の矢印・ダッシュの矢印（→ —> など）を --> にする
 * flowchart（graph）だけを直す。正しいコードは変えない
 */
export function repairMermaid(code: string): string {
  if (!/^(flowchart|graph)\b/.test(firstStatement(code))) return code;
  return code
    .split('\n')
    .map((line) => {
      const t = line.trim();
      if (t === '' || t.startsWith('%%') || /^(flowchart|graph|subgraph|end)\b/.test(t)) {
        return line;
      }
      return repairLine(line);
    })
    .join('\n');
}
