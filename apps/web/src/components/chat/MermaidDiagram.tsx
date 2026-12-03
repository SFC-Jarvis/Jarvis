'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { diagramMinWidth, repairMermaid, stripMermaidStyles } from '@/lib/diagram';
import { createMermaidLoader, diagramMinHeight, isSafeSvg } from '@/lib/markdown';
import { Tooltip } from '../ui/Tooltip';
import { CodeBlock } from './CodeBlock';
import { DiagramViewer } from './DiagramViewer';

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
  /** 拡大表示を開いているか（オーナーの確認 11） */
  const [zoomed, setZoomed] = useState(false);
  const zoomRef = useRef<HTMLButtonElement>(null);
  /** 閉じたあとにフォーカスを「拡大」ボタンへ戻すか（dialog が消えてから戻す） */
  const returnFocus = useRef(false);
  const open = () => setZoomed(true);
  const close = () => {
    returnFocus.current = true;
    setZoomed(false);
  };
  useEffect(() => {
    if (zoomed || !returnFocus.current) return;
    returnFocus.current = false;
    zoomRef.current?.focus();
  }, [zoomed]);

  useEffect(() => {
    let alive = true;
    setView({ kind: 'drawing' });
    // モデルが書いた色の指定を取り除き、画面のテーマの色だけで描く（lib/diagram.ts）
    const source = stripMermaidStyles(code);
    const repaired = repairMermaid(source);
    loadMermaid()
      .then((mermaid) =>
        mermaid.render(id, source).catch((first: unknown) => {
          // 書き方の誤りで描けなかったら、よくある誤りを直して 1 回だけ描き直す（第5回）
          if (repaired === source) throw first;
          return mermaid.render(`${id}-r`, repaired);
        }),
      )
      .then(({ svg }) => {
        // 念のため: 許すもの（図の中の参照だけ）以外が入っていたら図にしない（lib/markdown.ts の isSafeSvg）
        if (!isSafeSvg(svg)) throw new Error('図に許していない要素・外への参照が含まれています');
        if (alive) setView({ kind: 'done', svg });
      })
      .catch((e: unknown) => {
        // モデルの書き方の誤りは想定内の失敗なので warn にする（error だと開発時の赤いバッジが出る）。
        // 原因は開発者向けにコンソールへ。画面には日本語の短い知らせと元のコードを出す
        console.warn('図を描けませんでした', e);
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
    <div className="relative w-full max-w-full min-w-0">
      <figure
        aria-label="図"
        aria-busy={view.kind === 'drawing'}
        className={`jv-diagram jv-glass-flat max-w-full overflow-x-auto rounded-field border border-white/10 p-4 ${
          view.kind === 'drawing'
            ? `${diagramMinHeight(code)} flex items-center justify-center`
            : ''
        }`}
      >
        {view.kind === 'drawing' ? (
          <span className="text-caption text-slate-400">図を描いています</span>
        ) : (
          // strict モードの mermaid が消毒した SVG（スクリプト・クリックの動きは入らない）。
          // 自然な大きさの 0.75 倍より小さくしない（それ以上は図の箱だけ横にスクロール。オーナーの確認 10）。
          // 図を押しても拡大表示を開く（キーボードでは右上の「拡大」ボタン。オーナーの確認 11）
          // biome-ignore lint/a11y/useKeyWithClickEvents: キーボードでは同じ動きの「拡大」ボタンを使う
          // biome-ignore lint/a11y/noStaticElementInteractions: 同上（図を押して開くのはマウス・タッチの近道）
          <div
            onClick={open}
            className="cursor-zoom-in [&>svg]:mx-auto [&>svg]:block"
            style={minWidthStyle(view.svg)}
            // biome-ignore lint/security/noDangerouslySetInnerHtml: mermaid の strict モードの出力（DOMPurify で消毒済み・外への通信なしを確認済み）だけを入れる
            dangerouslySetInnerHTML={{ __html: view.svg }}
          />
        )}
      </figure>
      {view.kind === 'done' && (
        // 図の右上の「拡大」ボタン（横にスクロールしても動かないよう、スクロールする箱の外に重ねる）
        <div className="absolute top-2 right-2">
          <Tooltip label="拡大して見る" side="bottom" align="end">
            {(tip) => (
              <button
                {...tip}
                ref={zoomRef}
                type="button"
                aria-label="図を拡大"
                aria-haspopup="dialog"
                onClick={open}
                className="flex size-btn-sm items-center justify-center rounded-chip border border-white/10 bg-ink/70 text-slate-300 transition-colors duration-(--motion-fast) ease-standard hover:text-slate-100 focus-visible:text-slate-100"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="size-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
                </svg>
              </button>
            )}
          </Tooltip>
        </div>
      )}
      {zoomed && view.kind === 'done' && <DiagramViewer svg={view.svg} onClose={close} />}
    </div>
  );
}
