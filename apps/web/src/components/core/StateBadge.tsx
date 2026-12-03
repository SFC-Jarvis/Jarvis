import { type CoreMode, MODE_LABELS } from '@/lib/core';

/**
 * ヘッダーの右に出す状態の札（U-2）。色・記号・短い日本語（1〜2 語）で今の状態を示す。
 * 状態の表示は画面の中で 1 か所にするため、球体が小さいとき（全文を開いた・縦長・高さが低い）だけ
 * 見える（globals.css の .jv-state-badge）。球体の下と同じ内容なので、スクリーンリーダーには読ませない
 */
export function StateBadge({ mode }: { mode: CoreMode }) {
  const { symbol, ja } = MODE_LABELS[mode];
  return (
    <span
      aria-hidden="true"
      data-testid="state-badge"
      className="jv-state-badge h-7 items-center gap-1 rounded-chip bg-state/10 px-2 text-caption whitespace-nowrap text-state ring-1 ring-state/40"
    >
      <span>{symbol}</span>
      <span>{ja}</span>
    </span>
  );
}
