/**
 * 手順書（docs/guides/*.md）を画面に出すための、小さな Markdown の読み取り。
 * 使うのは見出し・段落・箇条書き・注意書き（>）・画像・コード・太字・リンクだけ。
 * HTML は解釈しない（文字として出す）。リンクは https だけを開く
 */
export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong'; text: string }
  | { type: 'code'; text: string }
  | { type: 'link'; text: string; href: string };

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; inline: Inline[] }
  | { type: 'paragraph'; inline: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'note'; inline: Inline[] }
  | { type: 'image'; alt: string; src: string }
  | { type: 'code'; text: string };

const INLINE = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ type: 'text', text: text.slice(last, i) });
    if (m[1] !== undefined) out.push({ type: 'strong', text: m[1] });
    else if (m[2] !== undefined) out.push({ type: 'code', text: m[2] });
    else out.push({ type: 'link', text: m[3] ?? '', href: m[4] ?? '' });
    last = i + m[0].length;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
  return out;
}

const ORDERED = /^\d+\.\s+/;
const UNORDERED = /^[-*]\s+/;
const IMAGE = /^!\[([^\]]*)\]\(([^)\s]+)\)$/;

export function parseMarkdown(md: string): Block[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = (lines[i] ?? '').trimEnd();
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.startsWith('```')) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? '').startsWith('```')) body.push(lines[i++] ?? '');
      i++;
      blocks.push({ type: 'code', text: body.join('\n') });
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      blocks.push({
        type: 'heading',
        level: (h[1] ?? '#').length as 1 | 2 | 3,
        inline: parseInline(h[2] ?? ''),
      });
      i++;
      continue;
    }
    const img = IMAGE.exec(line.trim());
    if (img) {
      blocks.push({ type: 'image', alt: img[1] ?? '', src: img[2] ?? '' });
      i++;
      continue;
    }
    if (ORDERED.test(line) || UNORDERED.test(line)) {
      const ordered = ORDERED.test(line);
      const re = ordered ? ORDERED : UNORDERED;
      const items: Inline[][] = [];
      while (i < lines.length && re.test(lines[i] ?? ''))
        items.push(parseInline((lines[i++] ?? '').replace(re, '').trim()));
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    const isNote = line.startsWith('>');
    const parts: string[] = [];
    while (i < lines.length) {
      const l = (lines[i] ?? '').trimEnd();
      if (!l.trim() || l.startsWith('#') || l.startsWith('```') || IMAGE.test(l.trim())) break;
      if (isNote !== l.startsWith('>')) break;
      if (!isNote && (ORDERED.test(l) || UNORDERED.test(l))) break;
      parts.push(isNote ? l.replace(/^>\s?/, '') : l.trim());
      i++;
    }
    const inline = parseInline(parts.join(' '));
    blocks.push(isNote ? { type: 'note', inline } : { type: 'paragraph', inline });
  }
  return blocks;
}

export type GuideStep = { title: string; body: Inline[] };
export type GuideSummary = {
  title: string;
  intro: Inline[];
  steps: GuideStep[];
  notes: Inline[][];
};

const plain = (nodes: Inline[]) => nodes.map((n) => n.text).join('');
const STEP = /^\d+\.\s*/;

/** 文を「 → 」でつなぐ（箇条書きの手順を 1 行にする） */
function joinInline(parts: Inline[][], sep: string): Inline[] {
  const out: Inline[] = [];
  parts.forEach((p, i) => {
    if (i > 0) out.push({ type: 'text', text: sep });
    out.push(...p);
  });
  // となり合う文字はまとめる
  return out.reduce<Inline[]>((acc, n) => {
    const prev = acc.at(-1);
    if (prev?.type === 'text' && n.type === 'text')
      acc[acc.length - 1] = { ...prev, text: prev.text + n.text };
    else acc.push(n);
    return acc;
  }, []);
}

/**
 * 手順書を、画面のポップアップに収まる短い形にする。
 * 番号付きの見出し（## 1. …）ごとに 1 枚のカード。画像と、番号のない節（「うまくいかないとき」など）は除く
 */
export function toSteps(blocks: Block[]): GuideSummary {
  const g: GuideSummary = { title: '', intro: [], steps: [], notes: [] };
  let current: { title: string; parts: Inline[][] } | null = null;
  let inSteps = false;
  let done = false;
  const flush = () => {
    if (current) g.steps.push({ title: current.title, body: joinInline(current.parts, ' → ') });
    current = null;
  };
  for (const b of blocks) {
    if (done) break;
    if (b.type === 'heading' && b.level === 1 && !g.title) {
      g.title = plain(b.inline);
      continue;
    }
    if (b.type === 'heading' && b.level === 2) {
      const t = plain(b.inline);
      flush();
      if (!STEP.test(t)) {
        if (inSteps) done = true;
        continue;
      }
      inSteps = true;
      current = { title: t.replace(STEP, ''), parts: [] };
      continue;
    }
    if (b.type === 'note') {
      g.notes.push(b.inline);
      continue;
    }
    const parts = b.type === 'paragraph' ? [b.inline] : b.type === 'list' ? b.items : [];
    if (current) (current as { parts: Inline[][] }).parts.push(...parts);
    else if (!inSteps && b.type === 'paragraph' && g.intro.length === 0) g.intro = b.inline;
  }
  flush();
  return g;
}
