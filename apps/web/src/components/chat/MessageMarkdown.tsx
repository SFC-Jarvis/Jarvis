'use client';

import { memo } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { languageOf, numericColumns, safeUrl } from '@/lib/markdown';
import { CodeBlock } from './CodeBlock';
import { MermaidDiagram } from './MermaidDiagram';

/** react-markdown が部品に渡す構文木（hast）のうち、使う部分だけ */
type HastNode = {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

/** 構文木の中の文字をつなげる */
function textOf(node: HastNode | undefined): string {
  if (!node) return '';
  if (node.type === 'text') return node.value ?? '';
  return (node.children ?? []).map(textOf).join('');
}

/** 子の要素（tagName で選ぶ） */
const childElements = (node: HastNode | undefined, tag?: string) =>
  (node?.children ?? []).filter((c) => c.type === 'element' && (!tag || c.tagName === tag));

/** 数字の列のセル（右寄せにする）。表を描くときに印を付け、セルを描くときに見る */
const numericCells = new WeakSet<object>();

/** 表の本体の行から数字の列を決め、見出しと本体のその列のセルに印を付ける */
function markNumericCells(table: HastNode | undefined): void {
  const rows = [...childElements(table, 'thead'), ...childElements(table, 'tbody')].flatMap((s) =>
    childElements(s, 'tr'),
  );
  const body = childElements(table, 'tbody').flatMap((s) => childElements(s, 'tr'));
  const cols = numericColumns(body.map((tr) => childElements(tr).map(textOf)));
  for (const tr of rows) {
    childElements(tr).forEach((cell, i) => {
      if (cols.has(i)) numericCells.add(cell);
    });
  }
}

const cellClass = (node: HastNode | undefined) =>
  node && numericCells.has(node) ? 'text-right tabular-nums' : 'text-left';

/**
 * Markdown の要素ごとの見た目（Notion のように整える。オーナーの確認 5）。
 * 見出しは会話の中の見出しなので h3〜h5 にし（画面の h1・h2 とぶつけない）、大きさは本文より 1〜2 段だけ大きく
 */
const COMPONENTS: Components = {
  h1: ({ children }) => <h3 className="text-display font-semibold text-slate-50">{children}</h3>,
  h2: ({ children }) => <h4 className="text-lead font-semibold text-slate-50">{children}</h4>,
  h3: ({ children }) => <h5 className="text-body font-semibold text-slate-50">{children}</h5>,
  h4: ({ children }) => <h6 className="text-body font-semibold text-slate-200">{children}</h6>,
  h5: ({ children }) => <h6 className="text-body font-semibold text-slate-200">{children}</h6>,
  h6: ({ children }) => <h6 className="text-body font-semibold text-slate-200">{children}</h6>,
  p: ({ children }) => <p className="jv-phrase">{children}</p>,
  ul: ({ children, className }) => (
    <ul
      className={`flex flex-col gap-1 [&_ol]:mt-1 [&_ul]:mt-1 ${
        className?.includes('contains-task-list') ? 'list-none' : 'list-disc pl-6'
      }`}
    >
      {children}
    </ul>
  ),
  ol: ({ children, start }) => (
    <ol start={start} className="flex list-decimal flex-col gap-1 pl-6 [&_ol]:mt-1 [&_ul]:mt-1">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="jv-phrase marker:text-slate-400">{children}</li>,
  // チェックリストは読むだけ（押しても変わらない）
  input: ({ checked }) => (
    <input
      type="checkbox"
      checked={checked ?? false}
      disabled
      readOnly
      className="mr-2 size-4 align-middle accent-sky-400"
    />
  ),
  strong: ({ children }) => <strong className="font-semibold text-slate-50">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  del: ({ children }) => <del className="text-slate-400 line-through">{children}</del>,
  blockquote: ({ children }) => (
    <blockquote className="flex flex-col gap-3 rounded-r-field border-l-2 border-sky-400/60 bg-black/20 py-2 pr-4 pl-4 text-slate-300">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="border-white/10" />,
  // リンクは http・https・mailto だけ（urlTransform で消えたものは文字だけにする）。新しいタブで開く
  a: ({ children, href }) =>
    href ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-sky-300 underline decoration-sky-300/40 underline-offset-4 hover:decoration-sky-300"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  // 画像は読み込まない（外へ通信しない）。説明の文字だけ出す
  img: ({ alt }) => (alt ? <span className="text-slate-400">{alt}</span> : null),
  code: ({ children }) => (
    <code className="rounded-code bg-white/10 px-1 font-mono text-slate-100">{children}</code>
  ),
  pre: ({ node }) => {
    const code = childElements(node, 'code')[0];
    const text = textOf(code).replace(/\n$/, '');
    const language = languageOf(code?.properties?.className);
    return language === 'mermaid' ? (
      <MermaidDiagram code={text} />
    ) : (
      <CodeBlock code={text} language={language} />
    );
  },
  table: ({ children, node }) => {
    markNumericCells(node);
    return (
      // 狭い画面では表の箱だけ横にスクロールする
      <div className="max-w-full min-w-0 overflow-x-auto rounded-field border border-white/10">
        <table className="w-full border-collapse text-meta">{children}</table>
      </div>
    );
  },
  thead: ({ children }) => <thead className="bg-white/5">{children}</thead>,
  tr: ({ children }) => <tr className="border-b border-white/10 last:border-b-0">{children}</tr>,
  th: ({ children, node }) => (
    <th className={`px-3 py-2 font-semibold whitespace-nowrap text-slate-100 ${cellClass(node)}`}>
      {children}
    </th>
  ),
  td: ({ children, node }) => (
    <td className={`px-3 py-2 text-slate-200 ${cellClass(node)}`}>{children}</td>
  ),
};

type Props = {
  content: string;
  /** 一番外の要素の class（発言の大きさ・幅） */
  className?: string;
  /** スクリーンリーダー向けに先頭に付ける話し手（例: 「JARVIS: 」） */
  label?: string;
};

/**
 * JARVIS の返事（Markdown）を整えて出す（オーナーの確認 5）。生の HTML は描かない（skipHtml）。
 * 段落やリストなどのかたまりの間は 12px。日本語の本文の字間は広げない
 */
export const MessageMarkdown = memo(function MessageMarkdown({
  content,
  className = '',
  label,
}: Props) {
  return (
    <div className={`flex min-w-0 flex-col gap-3 ${className}`}>
      {label && <span className="sr-only">{label}</span>}
      <Markdown remarkPlugins={[remarkGfm]} skipHtml urlTransform={safeUrl} components={COMPONENTS}>
        {content}
      </Markdown>
    </div>
  );
});
