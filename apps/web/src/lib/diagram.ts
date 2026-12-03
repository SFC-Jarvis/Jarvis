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
