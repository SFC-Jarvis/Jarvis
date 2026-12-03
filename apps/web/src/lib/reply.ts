/**
 * JARVIS の返事を表示する前に整える（オーナーの確認 8）。
 * モデルが OpenClaw の道具を使おうとして、その呼び出しの文字（MESSAGE: の行・[embed] の指示・ローカルのファイルのパス）が
 * 返事に混じることがある。画面には出さず、省いたことだけ小さく知らせる。コードブロック（``` や ~~~）の中は触らない
 */

/** 整えた結果が空のときに出す文 */
export const EMPTY_REPLY_NOTICE =
  '表示できない形式で返事が届きました。もう一度送るか、言い方を変えて頼んでください';

/** 省いたものがあるときに返事の下に出す文 */
export const OMITTED_NOTICE = '表示できない形式の内容を省きました';

export type CleanedReply = {
  /** 表示する本文（空なら EMPTY_REPLY_NOTICE を出す） */
  text: string;
  /** 道具の呼び出しの文字を省いたか */
  omitted: boolean;
};

/** 先頭の話し手の名前（「JARVIS:」「JARVIS：」） */
const SPEAKER = /^\s*JARVIS\s*[:：][ \t]*\n*/;
/** 段落の頭の、話し手の名前だけの行 */
const SPEAKER_LINE = /^[ \t]*JARVIS[ \t]*[:：][ \t]*$/;
/**
 * 道具の呼び出しの行。大文字の MESSAGE: のすぐあとに呼び出しの形（webchat,・action=・target=・to=・{）が続くものだけ。
 * 引用（> …）の中も同じ。「MESSAGE: ファイルが見つかりません」のような普通の文は残す
 */
const MESSAGE_LINE = /^[ \t]*(?:>[ \t]*)*MESSAGE:[ \t]*(?:webchat,|action=|target=|to=|\{)/;
/** 埋め込みの指示（[embed]・[embed url="…" …/]）。Markdown のリンク [embed](…) は除く。前後の空白は 1 つにまとめる */
const EMBED = /[ \t]*\[embed\b[^\]\n]*\](?!\()[ \t]*/gi;
/** 行内のコード（`…`）。中は触らない */
const INLINE_CODE = /(`+)[^`\n]*?\1/g;
/** コードブロックの区切り（行頭の ``` か ~~~） */
const FENCE = /^[ \t]*(`{3,}|~{3,})/;

/** 1 行の中の、行内のコードの外だけ [embed] を外す */
function stripEmbeds(line: string): { text: string; omitted: boolean } {
  let omitted = false;
  let out = '';
  let last = 0;
  const outside = (part: string) =>
    part.replace(EMBED, () => {
      omitted = true;
      return ' ';
    });
  for (const m of line.matchAll(INLINE_CODE)) {
    out += outside(line.slice(last, m.index)) + m[0];
    last = m.index + m[0].length;
  }
  out += outside(line.slice(last));
  return { text: out, omitted };
}

/** コードブロックの外の 1 かたまりを整える。removedName は話し手の名前だけの行を外したか */
function cleanProse(text: string): { text: string; omitted: boolean; removedName: boolean } {
  let omitted = false;
  let removedName = false;
  const out: string[] = [];
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    if (MESSAGE_LINE.test(line)) {
      omitted = true;
      return;
    }
    const prev = lines[i - 1];
    if (SPEAKER_LINE.test(line) && (prev === undefined || prev.trim() === '')) {
      removedName = true;
      return;
    }
    const r = stripEmbeds(line);
    if (r.omitted) omitted = true;
    // 行の終わりに残った空白を外す（行頭の字下げはリストなどのため触らない）
    out.push(r.omitted ? r.text.replace(/[ \t]+$/, '') : line);
  });
  return { text: out.join('\n'), omitted, removedName };
}

/** 返事を表示用に整える。普通の返事は変えない */
export function cleanReply(raw: string): CleanedReply {
  let text = raw;
  let omitted = false;
  let changed = false;
  // 先頭の話し手の名前（名前を外すだけなので、省いたことにはしない）
  if (SPEAKER.test(text)) {
    text = text.replace(SPEAKER, '');
    changed = true;
  }

  // コードブロックの中と外に分け、外だけ整える
  const parts: { code: boolean; lines: string[] }[] = [];
  let fence: string | null = null;
  for (const line of text.split('\n')) {
    const m = FENCE.exec(line);
    const inCode = fence !== null;
    if (!inCode && m?.[1]) fence = m[1];
    else if (inCode && m?.[1]?.startsWith(fence ?? '')) fence = null;
    const code = inCode || fence !== null;
    const lastPart = parts.at(-1);
    if (lastPart && lastPart.code === code) lastPart.lines.push(line);
    else parts.push({ code, lines: [line] });
  }
  const cleaned = parts.map((p) => {
    const joined = p.lines.join('\n');
    if (p.code) return joined;
    const r = cleanProse(joined);
    if (r.omitted) omitted = true;
    if (r.removedName) changed = true;
    return r.text;
  });

  if (!omitted && !changed) return { text: raw, omitted: false };
  // 消したあとに続いた空行は 1 つにまとめる
  const out = cleaned
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text: out, omitted };
}
