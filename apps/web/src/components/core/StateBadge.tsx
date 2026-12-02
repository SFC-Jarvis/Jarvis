import { type CoreMode, MODE_LABELS } from '@/lib/core';

/** 幅 640px 未満で使う短い文字（ヘッダーがあふれないように。R-D5） */
export const SHORT_LABELS: Record<CoreMode, string> = {
  idle: '話しかけて',
  listening: '聞いています',
  thinking: '考えています',
  speaking: '話しています',
};

/**
 * ヘッダーの右に出す状態の札（U-2）。色・記号・日本語で今の状態を示す。
 * 状態の表示は画面の中で 1 か所にするため、球体が小さいとき（全文を開いた・縦長・高さが低い）だけ
 * 見える（globals.css の .jv-state-badge）。球体の下と同じ内容なので、スクリーンリーダーには読ませない
 */
export function StateBadge({ mode }: { mode: CoreMode }) {
  const { symbol, ja } = MODE_LABELS[mode];
  return (
    <span
      aria-hidden="true"
      data-testid="state-badge"
      className="jv-state-badge h-8 items-center gap-2 rounded-full bg-state/10 px-3 text-meta whitespace-nowrap text-state ring-1 ring-state/40"
    >
      <span>{symbol}</span>
      <span className="hidden sm:inline">{ja}</span>
      <span className="sm:hidden">{SHORT_LABELS[mode]}</span>
    </span>
  );
}
