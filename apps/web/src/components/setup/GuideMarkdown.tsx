'use client';

import { useState } from 'react';
import { type Block, type Inline, parseMarkdown } from '@/lib/guide-markdown';

type Props = {
  markdown: string;
  /** 手順書の画像（images/...）の置き場所。apps/web/public/guides に置く */
  imageBase?: string;
};

export function InlineText({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        const key = `${n.type}-${i}`;
        if (n.type === 'strong')
          return (
            <strong key={key} className="font-semibold text-slate-50">
              {n.text}
            </strong>
          );
        if (n.type === 'code')
          return (
            <code
              key={key}
              className="rounded-code bg-white/8 px-1.5 py-0.5 font-mono text-meta text-sky-100"
            >
              {n.text}
            </code>
          );
        if (n.type === 'link')
          return (
            <a
              key={key}
              href={n.href}
              target="_blank"
              rel="noreferrer noopener"
              className="text-sky-300 underline underline-offset-2 hover:text-sky-200"
            >
              {n.text}
            </a>
          );
        return <span key={key}>{n.text}</span>;
      })}
    </>
  );
}

/** 画像がまだないとき（撮る前）は、何を写すかを枠で出す */
function GuideImage({ alt, src }: { alt: string; src: string }) {
  const [missing, setMissing] = useState(false);
  if (missing)
    return (
      <div className="rounded-field border border-dashed border-white/15 px-4 py-6 text-center text-meta text-slate-400">
        画像（準備中）: {alt}
      </div>
    );
  return (
    // biome-ignore lint/performance/noImgElement: 手順書の画像は大きさが決まっておらず、最適化は要らない
    <img
      src={src}
      alt={alt}
      onError={() => setMissing(true)}
      className="rounded-field ring-1 ring-white/10"
    />
  );
}

function resolveSrc(src: string, base: string): string {
  return /^https:\/\//.test(src) || src.startsWith('/') ? src : `${base}/${src}`;
}

function renderBlock(b: Block, i: number, imageBase: string) {
  const key = `${b.type}-${i}`;
  switch (b.type) {
    case 'heading': {
      const cls = ['text-display font-medium', 'text-lead font-medium', 'text-body font-medium'][
        b.level - 1
      ];
      const Tag = (['h3', 'h4', 'h5'] as const)[b.level - 1] ?? 'h5';
      return (
        <Tag key={key} className={`${cls} text-slate-50`}>
          <InlineText nodes={b.inline} />
        </Tag>
      );
    }
    case 'list': {
      const Tag = b.ordered ? 'ol' : 'ul';
      return (
        <Tag
          key={key}
          className={`${b.ordered ? 'list-decimal' : 'list-disc'} space-y-1 pl-6 text-slate-200`}
        >
          {b.items.map((item, j) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 手順書の行は並べ替えない
            <li key={j}>
              <InlineText nodes={item} />
            </li>
          ))}
        </Tag>
      );
    }
    case 'note':
      return (
        <aside
          key={key}
          className="rounded-field border-l-4 border-amber-300/70 bg-amber-300/10 px-4 py-2 text-meta text-amber-50"
        >
          <InlineText nodes={b.inline} />
        </aside>
      );
    case 'image':
      return <GuideImage key={key} alt={b.alt} src={resolveSrc(b.src, imageBase)} />;
    case 'code':
      return (
        <pre
          key={key}
          className="overflow-x-auto rounded-field bg-black/30 px-4 py-3 font-mono text-meta text-sky-100"
        >
          <code>{b.text}</code>
        </pre>
      );
    default:
      return (
        <p key={key} className="leading-relaxed text-slate-200">
          <InlineText nodes={b.inline} />
        </p>
      );
  }
}

/** 手順書（Markdown）を画面に出す */
export function GuideMarkdown({ markdown, imageBase = '/guides' }: Props) {
  return (
    <div className="space-y-4 text-body">
      {parseMarkdown(markdown).map((b, i) => renderBlock(b, i, imageBase))}
    </div>
  );
}
