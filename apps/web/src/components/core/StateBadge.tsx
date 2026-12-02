import { type CoreMode, MODE_LABELS } from '@/lib/core';

/**
 * ヘッダーの右に出す状態の札（U-2）。色・記号・日本語で今の状態を示す。
 * 球体の下の表示と同じ内容なので、スクリーンリーダーには読ませない（二重に読まれないように）
 */
export function StateBadge({ mode }: { mode: CoreMode }) {
  const { symbol, ja } = MODE_LABELS[mode];
  return (
    <span
      aria-hidden="true"
      data-testid="state-badge"
      className="inline-flex h-8 items-center gap-2 rounded-full bg-state/10 px-3 text-meta text-state ring-1 ring-state/40"
    >
      <span>{symbol}</span>
      <span>{ja}</span>
    </span>
  );
}
