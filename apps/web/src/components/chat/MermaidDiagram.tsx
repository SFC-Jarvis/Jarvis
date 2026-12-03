'use client';

import { useEffect, useId, useState } from 'react';
import { diagramMinWidth, stripMermaidStyles } from '@/lib/diagram';
import { createMermaidLoader, diagramMinHeight, isSafeSvg } from '@/lib/markdown';
import { CodeBlock } from './CodeBlock';

/** 画面と同じフォントを図にも使う */
const pageFont = () =>
  typeof document === 'undefined'
    ? 'system-ui, sans-serif'
    : getComputedStyle(document.body).fontFamily;

/** mermaid は最初の図を描くときだけ読み込む（最初の読み込みを重くしない） */
const loadMermaid = createMermaidLoader(() => import('mermaid'), pageFont);

const minWidthStyle = (svg: string) => {
  const width = diagramMinWidth(svg);
  return width === null ? undefined : { minWidth: `${width}px` };
};

type View = { kind: 'drawing' } | { kind: 'done'; svg: string } | { kind: 'failed' };

/**
 * ```mermaid のコードブロックを図にする（表・図・グラフ。オーナーの確認 5）。
 * 描いている間も最低の高さを取り、画面がガタつかないようにする。図にできなければコードとして出す
 */
export function MermaidDiagram({ code }: { code: string }) {
  // mermaid の id は CSS のセレクタにも使われるので、英数字と - だけにする
  const id = `jv-mermaid-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [view, setView] = useState<View>({ kind: 'drawing' });

  useEffect(() => {
    let alive = true;
    setView({ kind: 'drawing' });
    loadMermaid()
      // モデルが書いた色の指定を取り除き、画面のテーマの色だけで描く（lib/diagram.ts）
      .then((mermaid) => mermaid.render(id, stripMermaidStyles(code)))
      .then(({ svg }) => {
        // 念のため: 許すもの（図の中の参照だけ）以外が入っていたら図にしない（lib/markdown.ts の isSafeSvg）
        if (!isSafeSvg(svg)) throw new Error('図に許していない要素・外への参照が含まれています');
        if (alive) setView({ kind: 'done', svg });
      })
      .catch((e: unknown) => {
        // 原因は開発者向けにコンソールへ。画面には日本語の短い知らせとコードを出す
        console.error('図を描けませんでした', e);
        if (alive) setView({ kind: 'failed' });
      });
    return () => {
      alive = false;
    };
  }, [id, code]);

  if (view.kind === 'failed') {
    return (
      <div className="flex flex-col gap-1">
        <CodeBlock code={code} language="mermaid" />
        <p className="text-caption text-slate-400">図にできませんでした</p>
      </div>
    );
  }

  return (
    <figure
      aria-label="図"
      aria-busy={view.kind === 'drawing'}
      className={`jv-diagram jv-glass-flat max-w-full overflow-x-auto rounded-field border border-white/10 p-4 ${
        view.kind === 'drawing' ? `${diagramMinHeight(code)} flex items-center justify-center` : ''
      }`}
    >
      {view.kind === 'drawing' ? (
        <span className="text-caption text-slate-400">図を描いています</span>
      ) : (
        // strict モードの mermaid が消毒した SVG（スクリプト・クリックの動きは入らない）
        // 自然な大きさの 0.75 倍より小さくしない（それ以上は図の箱だけ横にスクロール。オーナーの確認 10）
        <div
          className="[&>svg]:mx-auto [&>svg]:block"
          style={minWidthStyle(view.svg)}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: mermaid の strict モードの出力（DOMPurify で消毒済み・外への通信なしを確認済み）だけを入れる
          dangerouslySetInnerHTML={{ __html: view.svg }}
        />
      )}
    </figure>
  );
}
