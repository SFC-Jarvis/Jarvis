/**
 * JARVIS の返事を表示する前に整える（オーナーの確認 8）。
 * モデルが OpenClaw の道具を使おうとして、その呼び出しの文字（MESSAGE: の行・[embed] の指示・ローカルのファイルのパス）が
 * 返事に混じることがある。画面には出さず、省いたことだけ小さく知らせる。コードブロック（``` や ~~~）の中は触らない
 */

/** 整えた結果が空のときに出す文 */
export const EMPTY_REPLY_NOTICE =
  '表示できない形式で返事が届きました。もう一度、表か図で答えるよう頼んでください';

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
/** 道具の呼び出しの行 */
const MESSAGE_LINE = /^[ \t]*MESSAGE:.*$/gm;
/** 埋め込みの指示（[embed]・[embed url="…" …/]）。前後の空白は 1 つにまとめる */
const EMBED = /[ \t]*\[embed\b[^\]\n]*\][ \t]*/gi;
/** コードブロックの区切り（行頭の ``` か ~~~） */
const FENCE = /^[ \t]*(`{3,}|~{3,})/;

/** コードブロックの外の 1 かたまりを整える */
function cleanProse(text: string): { text: string; omitted: boolean } {
  let omitted = false;
  const out = text
    .replace(MESSAGE_LINE, () => {
      omitted = true;
      return '';
    })
    .replace(EMBED, () => {
      omitted = true;
      return ' ';
    })
    // 行の終わりに残った空白を外す（行頭の字下げはリストなどのため触らない）
    .replace(/[ \t]+$/gm, '');
  return { text: out, omitted };
}

/** 返事を表示用に整える。普通の返事は変えない */
export function cleanReply(raw: string): CleanedReply {
  let text = raw;
  let omitted = false;
  // 先頭の話し手の名前（名前を外すだけなので、省いたことにはしない）
  if (SPEAKER.test(text)) text = text.replace(SPEAKER, '');

  // コードブロックの中と外に分け、外だけ整える
  const lines = text.split('\n');
  const parts: { code: boolean; lines: string[] }[] = [];
  let fence: string | null = null;
  for (const line of lines) {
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
    return r.text;
  });

  if (!omitted) return { text: text.trim() === raw.trim() ? raw : text.trim(), omitted: false };
  // 消したあとに続いた空行は 1 つにまとめる
  const out = cleaned
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text: out, omitted: true };
}
