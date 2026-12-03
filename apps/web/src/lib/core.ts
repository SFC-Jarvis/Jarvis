/**
 * JARVIS のコア（粒子の球体）の計算と描画。
 * 計算は純粋な関数に分け、描画は canvas 2D の一部だけを使う（テストで偽物を渡せるように）。
 * 設計: docs/design/chat-screen.md「案 2」・docs/design/chat-screen-review.md（U-2・U-6・U-17）
 */

/** コアの状態 */
export type CoreMode = 'idle' | 'listening' | 'thinking' | 'speaking';

/** 状態ごとの名前と記号。色だけで伝えないように、記号と日本語の文字を必ず添える */
export const MODE_LABELS: Record<CoreMode, { en: string; ja: string; symbol: string }> = {
  idle: { en: 'STANDBY', ja: '待機中', symbol: '○' },
  listening: { en: 'LISTENING', ja: '聞いています', symbol: '●' },
  thinking: { en: 'THINKING', ja: '考えています', symbol: '⋯' },
  speaking: { en: 'SPEAKING', ja: '話しています', symbol: '▮▮▮' },
};

/**
 * 状態の色（背景 #070b14 に対してどれも 4.5:1 以上）。
 * 待機は JARVIS の水色（聞ける状態・準備ができている）、聞いている間は緑（赤はエラーに見えて焦るため）、
 * 話し中は待機の水色と区別できる琥珀。globals.css の --color-state-* と同じ値にする
 */
export const STATE_COLORS: Record<CoreMode, string> = {
  idle: '#38bdf8',
  listening: '#34d399',
  thinking: '#a78bfa',
  speaking: '#fcd34d',
};

/** タブの題名。待機中は名前だけ、それ以外は状態を前に出す（例: 「● 聞いています — JARVIS」） */
export function tabTitle(mode: CoreMode): string {
  if (mode === 'idle') return 'JARVIS';
  const { symbol, ja } = MODE_LABELS[mode];
  return `${symbol} ${ja} — JARVIS`;
}

/**
 * 状態が prev から next に変わったときに、スクリーンリーダーに知らせる文（U-13・R-E5）。
 * 大事なときだけ知らせ、それ以外は空文字。canceled は録音を取り消したとき
 */
export function announcementFor(prev: CoreMode, next: CoreMode, canceled = false): string {
  if (canceled) return '録音を取り消しました';
  if (next === 'listening') return '聞いています';
  if (next === 'thinking')
    return prev === 'listening' ? '止めました。考えています' : '考えています';
  return '';
}

/** 縦長とみなす幅（これ未満）と、球体を小さくする高さ（これ以下）。globals.css と同じ値 */
const PORTRAIT_MAX_WIDTH = 768;
const SHORT_MAX_HEIGHT = 560;
const COMPACT_SIZE = 96;

const clamp = (min: number, v: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * 球体の目標の大きさ（CSS の px）。globals.css の --core-size と同じ計算。
 * 点の数はこの大きさで決め、大きさが変わっている途中では変えない（R-D2）
 */
export function coreTargetSize(width: number, height: number, compact: boolean): number {
  if (compact || height <= SHORT_MAX_HEIGHT) return COMPACT_SIZE;
  return width < PORTRAIT_MAX_WIDTH
    ? clamp(140, Math.min(0.28 * height, 0.58 * width), 280)
    : clamp(190, Math.min(0.35 * height, 0.33 * width), 420);
}

/**
 * 本体の下の入力欄（マイク 48px と上の余白 12px と余裕 8px）に取っておく高さ。下の余白は本体の padding
 * （測る大きさに入らない。確認 10 で画面の高さに応じて 24〜48px）。確認 7 で入力欄の上の余白を +8px。
 * 2 列では球体の下に入力欄がないので使わない
 */
export const COMPOSER_RESERVE = 68;
/** 2 列のときの球体の列の幅（本体の 40%。ChatView の wide:w-2/5 と同じ。会話の列を広くする: オーナーの確認 9） */
const WIDE_COLUMN = 0.4;

/** 使える領域（ヘッダーと記録の列を除いた本体）の大きさ。ResizeObserver で測る */
export type CoreArea = { width: number; height: number };

/**
 * 使える領域に合わせた球体の大きさ（CSS の px・整数。オーナーの確認 3。確認 4 で約 17% 大きく）。
 * 画面の幅ではなく本体の大きさで決めるので、記録の列を開閉すると球体も変わる。
 * compact（全文を開いた・高さが低い）は 96px。測れないとき（テスト・サーバー側の描画）は null を返し、
 * globals.css の --core-size（画面の幅と高さからの計算）に任せる
 */
export function coreSizeForArea(
  area: CoreArea | null,
  layout: { wide: boolean; narrow: boolean; compact: boolean },
): number | null {
  if (layout.compact) return COMPACT_SIZE;
  if (!area || area.width <= 0 || area.height <= 0) return null;
  if (layout.wide) {
    const column = WIDE_COLUMN * area.width;
    // ヘッダーの帯をやめて本体が高くなったぶん、係数を 0.42→0.4 にして大きさはほぼ前のまま（確認 7）
    return Math.round(clamp(190, Math.min(0.4 * area.height, 0.68 * column), 420));
  }
  const height = area.height - COMPOSER_RESERVE;
  return Math.round(
    layout.narrow
      ? clamp(140, Math.min(0.34 * height, 0.64 * area.width), 280)
      : clamp(190, Math.min(0.4 * height, 0.33 * area.width), 420),
  );
}

export type Vec3 = { x: number; y: number; z: number };
export type CorePoint = Vec3 & { seed: number };
export type Rgb = [number, number, number];

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const DEFAULT_RGB: Rgb = [0x38, 0xbd, 0xf8];

/** 点の数の下限と上限。小さい球体は少なく、大きい球体は多く描く */
export const MIN_POINTS = 400;
export const MAX_POINTS = 1100;
const MIN_POINTS_SIZE = 144;
const MAX_POINTS_SIZE = 400;

/**
 * 描く大きさ（CSS の px）に合わせた点の数（400〜1100）。
 * 大きさが少し変わるたびに点を作り直さないよう、100 個きざみにする
 */
export function pointCountFor(size: number): number {
  const t = (size - MIN_POINTS_SIZE) / (MAX_POINTS_SIZE - MIN_POINTS_SIZE);
  const raw = MIN_POINTS + Math.min(1, Math.max(0, t)) * (MAX_POINTS - MIN_POINTS);
  return Math.round(raw / 100) * 100;
}

/** 半径 1 の球面に、点をむらなく並べる（フィボナッチ球） */
export function spherePoints(count: number, random: () => number = Math.random): CorePoint[] {
  const points: CorePoint[] = [];
  for (let i = 0; i < count; i++) {
    const y = count === 1 ? 0 : 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const th = i * GOLDEN_ANGLE;
    points.push({ x: Math.cos(th) * r, y, z: Math.sin(th) * r, seed: random() });
  }
  return points;
}

/** 縦の軸で angleY 回し、横の軸で tiltX 傾ける */
export function rotate(p: Vec3, angleY: number, tiltX: number): Vec3 {
  const ca = Math.cos(angleY);
  const sa = Math.sin(angleY);
  const cb = Math.cos(tiltX);
  const sb = Math.sin(tiltX);
  const x = p.x * ca + p.z * sa;
  const z1 = -p.x * sa + p.z * ca;
  return { x, y: p.y * cb - z1 * sb, z: p.y * sb + z1 * cb };
}

/** 状態ごとの、点の半径の倍率（1 が元の大きさ） */
export function displacement(mode: CoreMode, t: number, p: CorePoint): number {
  switch (mode) {
    case 'speaking':
      return (
        1 +
        0.07 * Math.sin(t * 7 + p.y * 5) * (0.6 + 0.4 * Math.sin(t * 2.3)) +
        0.02 * Math.sin(t * 13 + p.seed * 40)
      );
    case 'listening':
      // ゆっくり呼吸するようにふくらむ（耳を傾けている感じ）
      return 1 + 0.03 * Math.sin(t * 2.5) + 0.01 * Math.sin(t * 6 + p.seed * 30);
    case 'thinking':
      return 1 + 0.015 * Math.sin(t * 9 + p.seed * 50);
    default:
      return 1 + 0.01 * Math.sin(t * 1.2 + p.seed * 20);
  }
}

const MODES: CoreMode[] = ['idle', 'listening', 'thinking', 'speaking'];
/** 状態ごとの回転の速さ（ラジアン/秒）。周りの輪の速さ */
const SPEED: Record<CoreMode, number> = {
  idle: 0.12,
  listening: 0.2,
  thinking: 0.9,
  speaking: 0.32,
};
const ORBIT_SPEED: Record<CoreMode, number> = {
  idle: 0.3,
  listening: 0.4,
  thinking: 1.6,
  speaking: 0.5,
};
/** 待機中は少し小さく、聞いている間は少し大きく、考えている間は少しだけ縮む（集中している感じ） */
const SCALE: Record<CoreMode, number> = {
  idle: 0.92,
  listening: 1.03,
  thinking: 0.96,
  speaking: 1,
};
/**
 * 次の状態に移りきるまでの速さ（時定数・秒）。
 * 札や文字の色の切り替え（400ms）とそろうよう、すばやく移る。待機に戻るときだけ少しゆっくり（R-D3）
 */
const EASE_SEC: Record<CoreMode, number> = {
  idle: 0.24,
  listening: 0.13,
  thinking: 0.13,
  speaking: 0.13,
};
/** タブを離れていた後などに、1 コマで進める時間の上限（秒） */
const MAX_STEP_SEC = 0.05;

/** 切り替えの途中も含めた、今の動き。weights は各状態の混ざり具合（合計 1） */
export type CoreMotion = {
  weights: Record<CoreMode, number>;
  angle: number;
  orbitAngle: number;
};

export function initialMotion(mode: CoreMode): CoreMotion {
  return {
    weights: { idle: 0, listening: 0, thinking: 0, speaking: 0, [mode]: 1 },
    angle: 0,
    orbitAngle: 0,
  };
}

const mix = (w: Record<CoreMode, number>, values: Record<CoreMode, number>) =>
  MODES.reduce((acc, m) => acc + w[m] * values[m], 0);

/** dt 秒ぶん、target の動きに近づける。回転は速さを積み重ねるので角度が飛ばない */
export function stepMotion(motion: CoreMotion, target: CoreMode, dt: number): CoreMotion {
  const step = Math.min(Math.max(dt, 0), MAX_STEP_SEC);
  const k = 1 - Math.exp(-step / EASE_SEC[target]);
  const weights = { ...motion.weights };
  for (const m of MODES) weights[m] += ((m === target ? 1 : 0) - weights[m]) * k;
  return {
    weights,
    angle: motion.angle + mix(weights, SPEED) * step,
    orbitAngle: motion.orbitAngle + mix(weights, ORBIT_SPEED) * step,
  };
}

/** 周りの粒子の輪の出具合（0 = 消えている、1 = 広がりきっている） */
export function orbitLevel(motion: CoreMotion): number {
  return Math.min(1, motion.weights.thinking + 0.6 * motion.weights.speaking);
}

export function hexToRgb(hex: string): Rgb {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) return DEFAULT_RGB;
  const h = m[1].length === 3 ? Array.from(m[1], (c) => c + c).join('') : m[1];
  const n = Number.parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * 状態の色を、混ざり具合（weights）に合わせて混ぜる。
 * 状態が切り替わる途中も、点の色が前の状態の色から次の状態の色へ滑らかに移る
 */
export function blendStateColor(
  weights: Record<CoreMode, number>,
  colors: Record<CoreMode, string> = STATE_COLORS,
): Rgb {
  const total = MODES.reduce((acc, m) => acc + Math.max(0, weights[m]), 0);
  if (total <= 0) return hexToRgb(colors.idle);
  let r = 0;
  let g = 0;
  let b = 0;
  for (const m of MODES) {
    const w = Math.max(0, weights[m]) / total;
    const [cr, cg, cb] = hexToRgb(colors[m]);
    r += cr * w;
    g += cg * w;
    b += cb * w;
  }
  return [Math.round(r), Math.round(g), Math.round(b)];
}

/** 描画に使う canvas 2D の一部 */
export type CoreCanvas = Pick<
  CanvasRenderingContext2D,
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'clearRect'
  | 'fillRect'
  | 'beginPath'
  | 'arc'
  | 'fill'
  | 'stroke'
  | 'createRadialGradient'
  | 'save'
  | 'restore'
  | 'scale'
  | 'clip'
>;

/** 球体の接地の影（canvas の px）。中心・横と縦の半径・色 */
export type GroundShadow = { cx: number; cy: number; rx: number; ry: number; color: string };

/**
 * 球体の下に置く、柔らかい楕円の接地の影（オーナーの確認 4・レビュー）。
 * 描く球体の半径（状態ごとの大きさの変化を含む）から決めるので、球体に追従する。
 * 色は黒に状態の色を 12% だけ混ぜた薄い影（光る影にはしない）。影は canvas の中に収める
 */
export function groundShadow(size: number, radius: number, rgb: Rgb): GroundShadow {
  const ry = radius * 0.14;
  const cy = Math.min(size / 2 + radius * 1.08, size - ry);
  const [r, g, b] = rgb.map((v) => Math.round(v * 0.12));
  return { cx: size / 2, cy, rx: radius * 0.8, ry, color: `rgba(${r},${g},${b},0.4)` };
}

/** 球体の反射のハイライト（canvas の px）。中心・半径・色 */
export type SheenHighlight = { cx: number; cy: number; r: number; color: string };

/**
 * 球体の左上寄りに置く、ごく薄い反射のハイライト（オーナーの確認 6）。
 * 描く球体の半径（状態ごとの大きさの変化を含む）から決め、描くときは球体の円で切り抜く（はみ出さない）。
 * 色は白に状態の色を 30% 混ぜ、不透明度 0.08（ガラス玉に見せない）
 */
export function sheenHighlight(size: number, radius: number, rgb: Rgb): SheenHighlight {
  const c = size / 2;
  const [r, g, b] = rgb.map((v) => Math.round(255 * 0.7 + v * 0.3));
  return {
    cx: c - radius * 0.32,
    cy: c - radius * 0.38,
    r: radius * 0.6,
    color: `rgba(${r},${g},${b},0.08)`,
  };
}

/** ハイライトを描く。球体の円（中心・半径）で切り抜いてから、円のグラデーションを塗る */
function drawSheen(ctx: CoreCanvas, c: number, radius: number, s: SheenHighlight): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, radius, 0, Math.PI * 2);
  ctx.clip();
  const shine = ctx.createRadialGradient(s.cx, s.cy, 0, s.cx, s.cy, s.r);
  shine.addColorStop(0, s.color);
  shine.addColorStop(1, s.color.replace(/[\d.]+\)$/, '0)'));
  ctx.fillStyle = shine;
  ctx.fillRect(c - radius, c - radius, radius * 2, radius * 2);
  ctx.restore();
}

/** 接地の影を描く。円のグラデーションを縦につぶして楕円にする */
function drawGroundShadow(ctx: CoreCanvas, s: GroundShadow): void {
  const k = s.ry / s.rx;
  const y = s.cy / k;
  ctx.save();
  ctx.scale(1, k);
  const shade = ctx.createRadialGradient(s.cx, y, 0, s.cx, y, s.rx);
  shade.addColorStop(0, s.color);
  shade.addColorStop(1, s.color.replace(/[\d.]+\)$/, '0)'));
  ctx.fillStyle = shade;
  ctx.fillRect(s.cx - s.rx, y - s.rx, s.rx * 2, s.rx * 2);
  ctx.restore();
}

const ORBIT_COUNT = 140;

/** 点の大きさを決めるときの基準の大きさ（この大きさで点の半径が 1 倍） */
const DOT_BASE_SIZE = 420;

/** 時刻 t（秒）・動き motion のコアを、色 rgb で size × size の正方形に描く */
export function drawCore(
  ctx: CoreCanvas,
  points: CorePoint[],
  motion: CoreMotion,
  t: number,
  rgb: Rgb,
  size: number,
): void {
  const [r, g, b] = rgb;
  const color = (a: number) => `rgba(${r},${g},${b},${a.toFixed(3)})`;
  const w = motion.weights;
  const active = 1 - w.idle;
  const c = size / 2;
  const radius = size * 0.31 * mix(w, SCALE);
  // 小さい球体では点も小さくし、つぶれて見えないようにする
  const dot = Math.min(1.2, Math.max(0.5, size / DOT_BASE_SIZE));

  ctx.clearRect(0, 0, size, size);
  drawGroundShadow(ctx, groundShadow(size, radius, rgb));
  const glow = ctx.createRadialGradient(c, c, 0, c, c, radius * 1.25);
  glow.addColorStop(0, color(0.1 + 0.1 * active));
  glow.addColorStop(1, color(0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  // 反射のハイライトは点の下に薄く敷く（点の色はそのまま。球体の円で切り抜く）
  drawSheen(ctx, c, radius, sheenHighlight(size, radius, rgb));

  for (const p of points) {
    const q = rotate(p, motion.angle, 0.38);
    // 各状態の揺れを、混ざり具合に合わせて足し合わせる
    const d = 1 + MODES.reduce((acc, m) => acc + w[m] * (displacement(m, t, p) - 1), 0);
    const depth = (q.z + 1) / 2;
    const persp = 1.7 / (2.7 - q.z);
    ctx.fillStyle = color(0.08 + 0.04 * active + 0.85 * depth * depth);
    ctx.beginPath();
    ctx.arc(
      c + q.x * radius * d * persp * 1.6,
      c + q.y * radius * d * persp * 1.6,
      (0.5 + 1.3 * depth) * dot,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // 周りの輪は、球の表面から広がって出てきて、待機に戻ると球の中へ縮んで消える
  const level = orbitLevel(motion);
  if (level < 0.01) return;
  const rx = radius * (1 + 0.45 * level);
  const ry = radius * 0.32 * level;
  for (let i = 0; i < ORBIT_COUNT; i++) {
    const a = (i / ORBIT_COUNT) * Math.PI * 2 + motion.orbitAngle;
    const front = (Math.sin(a) + 1) / 2;
    ctx.fillStyle = color((0.15 + 0.4 * front) * level);
    ctx.beginPath();
    ctx.arc(c + Math.cos(a) * rx, c + Math.sin(a) * ry, 0.9 * dot, 0, Math.PI * 2);
    ctx.fill();
  }
}
