/**
 * ロゴ「JARVIS」（画面の h1）。狭い画面ではヘッダー、広い画面では記録の列の一番上に置く（オーナーの確認 8）。
 * 帯のないヘッダーの見出しに見えるよう、右上のアイコン（40px の丸）とつり合う大きさにする
 */
export function Logo() {
  return (
    <h1 className="font-mono text-body font-medium tracking-logo text-slate-100 sm:text-display mr-[calc(var(--tracking-logo)*-1)]">
      {/* 一文字目だけ sky→violet のグラデーション */}
      <span className="bg-linear-to-r from-sky-400 to-violet-400 bg-clip-text text-transparent">
        J
      </span>
      ARVIS
    </h1>
  );
}
