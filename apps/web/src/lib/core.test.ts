import {
  announcementFor,
  blendStateColor,
  COMPOSER_RESERVE,
  type CoreCanvas,
  type CoreMode,
  coreSizeForArea,
  coreTargetSize,
  displacement,
  drawCore,
  groundShadow,
  hexToRgb,
  initialMotion,
  MAX_POINTS,
  MIN_POINTS,
  MODE_LABELS,
  orbitLevel,
  pointCountFor,
  type Rgb,
  rotate,
  STATE_COLORS,
  sheenHighlight,
  spherePoints,
  stepMotion,
  tabTitle,
} from './core';

const length = (p: { x: number; y: number; z: number }) => Math.hypot(p.x, p.y, p.z);
const SKY: Rgb = [0x38, 0xbd, 0xf8];

/** WCAG の相対輝度とコントラスト比（テストで色の約束を確かめるため） */
const luminance = ([r, g, b]: Rgb) => {
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
};
const contrast = (a: Rgb, b: Rgb) => {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

/** いろいろな時刻で揺れの大きさ（1 からのずれ）の最大を測る */
const maxSwing = (mode: CoreMode) => {
  const points = spherePoints(50, () => 0.5);
  let max = 0;
  for (let t = 0; t < 10; t += 0.05) {
    for (const p of points) max = Math.max(max, Math.abs(displacement(mode, t, p) - 1));
  }
  return max;
};

const fakeCanvas = () => {
  const ctx = {
    fillStyle: '' as unknown,
    strokeStyle: '' as unknown,
    lineWidth: 1,
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    clip: vi.fn(),
  };
  return ctx;
};

describe('spherePoints', () => {
  it('指定した数の点を作り、すべて半径 1 の球面上にある', () => {
    const points = spherePoints(200);
    expect(points).toHaveLength(200);
    for (const p of points) expect(length(p)).toBeCloseTo(1, 9);
  });

  it('上下の端から端まで散らばる', () => {
    const ys = spherePoints(100).map((p) => p.y);
    expect(Math.max(...ys)).toBeCloseTo(1);
    expect(Math.min(...ys)).toBeCloseTo(-1);
  });
});

describe('rotate', () => {
  it('回しても球の大きさは変わらない', () => {
    for (const p of spherePoints(30)) {
      expect(length(rotate(p, 1.2, 0.38))).toBeCloseTo(1, 9);
    }
  });

  it('角度 0 なら動かない', () => {
    const r = rotate({ x: 0.6, y: 0, z: 0.8 }, 0, 0);
    expect(r.x).toBeCloseTo(0.6);
    expect(r.z).toBeCloseTo(0.8);
  });
});

describe('displacement', () => {
  it('待機中は揺れが小さく、話している間は大きい', () => {
    expect(maxSwing('idle')).toBeLessThan(0.02);
    expect(maxSwing('speaking')).toBeGreaterThan(0.05);
    expect(maxSwing('thinking')).toBeLessThan(maxSwing('speaking'));
  });

  it('聞いている間は、待機中より大きく、話している間より小さく揺れる', () => {
    expect(maxSwing('listening')).toBeGreaterThan(maxSwing('idle'));
    expect(maxSwing('listening')).toBeLessThan(maxSwing('speaking'));
  });
});

describe('MODE_LABELS', () => {
  it('状態ごとに英語と日本語の名前と記号がある', () => {
    expect(MODE_LABELS.thinking).toEqual({ en: 'THINKING', ja: '考えています', symbol: '⋯' });
    expect(MODE_LABELS.speaking).toEqual({
      en: 'SPEAKING',
      ja: '話しています',
      symbol: '▮▮▮',
    });
    expect(MODE_LABELS.idle).toEqual({ en: 'STANDBY', ja: '待機中', symbol: '○' });
    expect(MODE_LABELS.listening).toEqual({ en: 'LISTENING', ja: '聞いています', symbol: '●' });
  });

  it('待機は JARVIS の水色、話し中は琥珀（灰色にせず、待機と話し中を見分けられる）', () => {
    expect(STATE_COLORS.idle).toBe('#38bdf8');
    expect(STATE_COLORS.speaking).toBe('#fcd34d');
  });

  it('聞いている間の色は緑（赤はエラーに見えるので使わない）', () => {
    expect(STATE_COLORS.listening).toBe('#34d399');
  });

  it('記号は状態ごとにすべて違う（色だけで区別しない）', () => {
    const symbols = Object.values(MODE_LABELS).map((l) => l.symbol);
    expect(new Set(symbols).size).toBe(symbols.length);
  });
});

describe('STATE_COLORS', () => {
  it('状態ごとに違う色で、どれも背景 #070b14 に対して 4.5:1 以上', () => {
    const colors = Object.values(STATE_COLORS);
    expect(new Set(colors).size).toBe(colors.length);
    for (const c of colors) {
      expect(contrast(hexToRgb(c), hexToRgb('#070b14'))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('tabTitle', () => {
  it('待機中は名前だけ', () => {
    expect(tabTitle('idle')).toBe('JARVIS');
  });

  it('それ以外は記号と状態を前に出す', () => {
    expect(tabTitle('listening')).toBe('● 聞いています — JARVIS');
    expect(tabTitle('thinking')).toBe('⋯ 考えています — JARVIS');
  });
});

describe('announcementFor', () => {
  it('聞き始めと考え始めを知らせる', () => {
    expect(announcementFor('idle', 'listening')).toBe('聞いています');
    expect(announcementFor('idle', 'thinking')).toBe('考えています');
  });

  it('録音を止めて考え始めたときは「止めました」も知らせる', () => {
    expect(announcementFor('listening', 'thinking')).toBe('止めました。考えています');
  });

  it('録音を取り消したときは、そのことを知らせる', () => {
    expect(announcementFor('listening', 'idle', true)).toBe('録音を取り消しました');
  });

  it('待機に戻ったときと話し始めたときは知らせない（読み上げの声が聞こえるため）', () => {
    expect(announcementFor('thinking', 'idle')).toBe('');
    expect(announcementFor('thinking', 'speaking')).toBe('');
  });
});

describe('coreTargetSize', () => {
  it('全文を開いたときと、高さが 560px 以下のときは 96px', () => {
    expect(coreTargetSize(1366, 768, true)).toBe(96);
    expect(coreTargetSize(844, 390, false)).toBe(96);
  });

  it('横長は高さの 35% と幅の 33% の小さい方（190〜420px。オーナーの確認 4 で約 17% 大きく）', () => {
    expect(coreTargetSize(1366, 768, false)).toBeCloseTo(268.8);
    expect(coreTargetSize(3840, 2160, false)).toBe(420);
  });

  it('縦長（幅 768px 未満）は高さの 28% と幅の 58% の小さい方（140〜280px）', () => {
    expect(coreTargetSize(390, 844, false)).toBeCloseTo(226.2);
    expect(coreTargetSize(200, 600, false)).toBe(140);
  });
});

describe('coreSizeForArea（使える領域に合わせた球体の大きさ）', () => {
  const layout = { wide: false, narrow: false, compact: false };

  it('測れないとき（テスト・サーバー側の描画）は null を返し、CSS の大きさに任せる', () => {
    expect(coreSizeForArea(null, layout)).toBeNull();
    expect(coreSizeForArea({ width: 0, height: 0 }, layout)).toBeNull();
  });

  it('全文を開いたとき・高さが低い画面（compact）は、測れなくても 96px', () => {
    expect(coreSizeForArea(null, { ...layout, compact: true })).toBe(96);
    expect(coreSizeForArea({ width: 1200, height: 900 }, { ...layout, compact: true })).toBe(96);
  });

  it('縦長は、入力欄の分を除いた高さの 34% と幅の 64% の小さい方（140〜280px）', () => {
    const narrow = { ...layout, narrow: true };
    // 390×844 の画面: ヘッダー 56px・下の余白 24px・左右の余白 16px を除いた本体は 358×764（確認 7）
    expect(coreSizeForArea({ width: 358, height: 764 }, narrow)).toBe(229);
    // 幅に余裕があれば、入力欄の分を除いた高さで決まる
    expect(coreSizeForArea({ width: 500, height: 788 }, narrow)).toBe(
      Math.round(0.34 * (788 - COMPOSER_RESERVE)),
    );
    expect(coreSizeForArea({ width: 200, height: 500 }, narrow)).toBe(140);
    expect(coreSizeForArea({ width: 900, height: 2000 }, narrow)).toBe(280);
  });

  it('横長（2 列でない）は、入力欄の分を除いた高さの 40% と幅の 33% の小さい方（190〜420px）', () => {
    expect(coreSizeForArea({ width: 1000, height: 700 }, layout)).toBe(
      Math.round(0.4 * (700 - COMPOSER_RESERVE)),
    );
    expect(coreSizeForArea({ width: 680, height: 700 }, layout)).toBe(224);
  });

  it('2 列では、球体の列（本体の 40%。オーナーの確認 9）の 68% と、高さの 40% の小さい方（190〜420px）', () => {
    const wide = { ...layout, wide: true };
    // 1366×768: ヘッダー 56px・下の余白 32px・左右 24px を除いた本体は 1318×680（確認 7）
    expect(coreSizeForArea({ width: 1318, height: 680 }, wide)).toBe(272);
    // サイドバーを開いて本体の幅が狭くなると、球体も小さくなる
    expect(coreSizeForArea({ width: 900, height: 712 }, wide)).toBe(245);
    expect(coreSizeForArea({ width: 3840, height: 2100 }, wide)).toBe(420);
  });

  it('390×844・1366×768・1920×1080 で、球体と入力欄・ヘッダーが重ならない（本体に収まる）', () => {
    // 本体 = 画面からヘッダー・下と左右の余白を除いた部分（オーナーの確認 7。ヘッダーは帯にせず、上の余白はない）。
    // 下の余白は画面の高さの 4%（24〜48px。オーナーの確認 10）: 390×844 で 34px、1366×768 で 31px、1920×1080 で 43px。
    // 縦長は球体の上の余白 8px と入力欄（上の余白 12px を含む）を除いて会話の領域が残る。
    // 球体の大きさは確認 6 から変えない（229px）
    const narrowSize = coreSizeForArea({ width: 358, height: 754 }, { ...layout, narrow: true });
    expect(narrowSize).toBe(229);
    expect(754 - (narrowSize ?? 0) - 8 - COMPOSER_RESERVE).toBeGreaterThanOrEqual(440);
    // マイク 48px（入力欄の外の右隣。オーナーの確認 10）と、その上の余白 12px と、余裕 8px
    expect(COMPOSER_RESERVE).toBe(68);
    // 2 列は球体の列に入力欄がない。球体と状態の文字（上下の余白 48px・文字 28px）が本体の高さに収まる
    for (const [w, h, expected] of [
      [1318, 681, 272],
      [1872, 981, 392],
    ] as const) {
      const size = coreSizeForArea({ width: w, height: h }, { ...layout, wide: true });
      expect(size).toBe(expected);
      expect((size ?? 0) + 48 + 28).toBeLessThanOrEqual(h);
    }
  });
});

describe('pointCountFor', () => {
  it('小さい球体は 400 個、大きい球体は 1100 個', () => {
    expect(pointCountFor(96)).toBe(MIN_POINTS);
    expect(pointCountFor(144)).toBe(MIN_POINTS);
    expect(pointCountFor(400)).toBe(MAX_POINTS);
    expect(pointCountFor(2000)).toBe(MAX_POINTS);
  });

  it('途中の大きさでは 100 個きざみで増える', () => {
    const n = pointCountFor(272);
    expect(n % 100).toBe(0);
    expect(n).toBeGreaterThan(MIN_POINTS);
    expect(n).toBeLessThan(MAX_POINTS);
    expect(pointCountFor(300)).toBeGreaterThanOrEqual(pointCountFor(200));
  });
});

describe('blendStateColor', () => {
  it('1 つの状態だけなら、その状態の色そのもの', () => {
    expect(blendStateColor(initialMotion('listening').weights)).toEqual(
      hexToRgb(STATE_COLORS.listening),
    );
    expect(blendStateColor(initialMotion('idle').weights)).toEqual(hexToRgb(STATE_COLORS.idle));
  });

  it('切り替えの途中は、2 つの色の間になる', () => {
    const colors = { idle: '#000000', listening: '#ffffff', thinking: '#000', speaking: '#000' };
    const half = { idle: 0.5, listening: 0.5, thinking: 0, speaking: 0 };
    expect(blendStateColor(half, colors)).toEqual([128, 128, 128]);
  });

  it('混ざり具合がすべて 0 なら、待機の色にする', () => {
    const none = { idle: 0, listening: 0, thinking: 0, speaking: 0 };
    expect(blendStateColor(none)).toEqual(hexToRgb(STATE_COLORS.idle));
  });
});

describe('hexToRgb', () => {
  it('#rrggbb と #rgb を数値にする', () => {
    expect(hexToRgb('#38bdf8')).toEqual([0x38, 0xbd, 0xf8]);
    expect(hexToRgb('#fff')).toEqual([255, 255, 255]);
  });

  it('読めない色は既定の水色にする', () => {
    expect(hexToRgb('blue')).toEqual([0x38, 0xbd, 0xf8]);
  });
});

describe('drawCore', () => {
  it('点の数だけ円を描く（待機中）', () => {
    const ctx = fakeCanvas();
    drawCore(ctx as unknown as CoreCanvas, spherePoints(40), initialMotion('idle'), 1, SKY, 420);
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 420, 420);
    // 点の数 + 反射のハイライトを球体の円で切り抜く 1 回
    expect(ctx.arc).toHaveBeenCalledTimes(41);
  });

  it('反射のハイライトは球体の円（半径）で切り抜いて描き、はみ出さない', () => {
    const ctx = fakeCanvas();
    drawCore(ctx as unknown as CoreCanvas, spherePoints(1), initialMotion('idle'), 1, SKY, 400);
    expect(ctx.clip).toHaveBeenCalledTimes(1);
    // 切り抜きの円は球体の中心・半径（待機は 0.31 × 0.92 倍）
    const clipArc = ctx.arc.mock.calls.find((c) => Number(c[2]) > 50);
    expect(clipArc?.[0]).toBe(200);
    expect(clipArc?.[1]).toBe(200);
    expect(Number(clipArc?.[2])).toBeCloseTo(400 * 0.31 * 0.92, 0);
    expect(ctx.save).toHaveBeenCalledTimes(2);
    expect(ctx.restore).toHaveBeenCalledTimes(2);
  });

  it('考えている間・話している間は、周りの粒子の輪も描く', () => {
    const idle = fakeCanvas();
    const thinking = fakeCanvas();
    const points = spherePoints(40);
    drawCore(idle as unknown as CoreCanvas, points, initialMotion('idle'), 1, SKY, 420);
    drawCore(thinking as unknown as CoreCanvas, points, initialMotion('thinking'), 1, SKY, 420);
    expect(thinking.arc.mock.calls.length).toBeGreaterThan(idle.arc.mock.calls.length);
  });

  it('渡した色で点を塗る', () => {
    const ctx = fakeCanvas();
    drawCore(ctx as unknown as CoreCanvas, spherePoints(1), initialMotion('idle'), 1, SKY, 420);
    expect(String(ctx.fillStyle)).toMatch(/^rgba\(56,189,248,/);
  });

  it('点より先に、球体の下に楕円の接地の影を 1 つ描く（縦につぶして描き、元に戻す）', () => {
    const ctx = fakeCanvas();
    drawCore(ctx as unknown as CoreCanvas, spherePoints(1), initialMotion('idle'), 1, SKY, 420);
    // save・restore は接地の影と反射のハイライトで 1 回ずつ。縦につぶすのは影だけ
    expect(ctx.save).toHaveBeenCalledTimes(2);
    expect(ctx.scale).toHaveBeenCalledTimes(1);
    expect(ctx.restore).toHaveBeenCalledTimes(2);
    const [sx, sy] = ctx.scale.mock.calls[0] ?? [];
    expect(sx).toBe(1);
    expect(Number(sy)).toBeLessThan(1);
    expect(ctx.save.mock.invocationCallOrder[0]).toBeLessThan(
      ctx.arc.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('接地の影は状態ごとの球体の大きさに追従する（話している間は待機より大きい）', () => {
    const idle = fakeCanvas();
    const speaking = fakeCanvas();
    const points = spherePoints(1);
    drawCore(idle as unknown as CoreCanvas, points, initialMotion('idle'), 1, SKY, 420);
    drawCore(speaking as unknown as CoreCanvas, points, initialMotion('speaking'), 1, SKY, 420);
    // 影のグラデーション（最初の createRadialGradient）の外側の半径
    const outer = (c: ReturnType<typeof fakeCanvas>) =>
      Number((c.createRadialGradient.mock.calls[0] as unknown[] | undefined)?.[5]);
    expect(outer(speaking)).toBeGreaterThan(outer(idle));
  });

  it('小さく描くときは、点も小さくする', () => {
    const big = fakeCanvas();
    const small = fakeCanvas();
    const points = spherePoints(1);
    drawCore(big as unknown as CoreCanvas, points, initialMotion('idle'), 1, SKY, 420);
    drawCore(small as unknown as CoreCanvas, points, initialMotion('idle'), 1, SKY, 96);
    const radiusOf = (c: ReturnType<typeof fakeCanvas>) => Number(c.arc.mock.calls[0]?.[2]);
    expect(radiusOf(small)).toBeLessThan(radiusOf(big));
  });
});

describe('sheenHighlight（球体の反射のハイライト）', () => {
  it('球体の左上寄りに、球体より小さく置く（中心は球体の中）', () => {
    const s = sheenHighlight(400, 124, SKY);
    expect(s.cx).toBeLessThan(200);
    expect(s.cy).toBeLessThan(200);
    expect(Math.hypot(s.cx - 200, s.cy - 200)).toBeLessThan(124 * 0.6);
    expect(s.r).toBeLessThan(124);
    expect(s.r).toBeGreaterThan(124 * 0.3);
  });

  it('球体が大きいほど、ハイライトも大きい（状態の大きさの変化に追従）', () => {
    expect(sheenHighlight(400, 140, SKY).r).toBeGreaterThan(sheenHighlight(400, 110, SKY).r);
  });

  it('色はごく薄い白（不透明度 0.08）に状態の色を少し混ぜる', () => {
    const [r, g, b, a] =
      sheenHighlight(400, 124, SKY)
        .color.match(/[\d.]+/g)
        ?.map(Number) ?? [];
    expect(a).toBe(0.08);
    expect(Math.min(r ?? 0, g ?? 0, b ?? 0)).toBeGreaterThan(150);
  });
});

describe('groundShadow（球体の接地の影）', () => {
  it('球体のすぐ下（下端の少し下）に、横長の楕円で置く', () => {
    const size = 400;
    const radius = 124; // 待機の球体（size × 0.31）
    const s = groundShadow(size, radius, SKY);
    expect(s.cx).toBe(200);
    // 影の上端は球体の下端（中心 + 半径）の少し上、下端は canvas の中
    expect(s.cy - s.ry).toBeGreaterThan(200 + radius * 0.8);
    expect(s.cy - s.ry).toBeLessThan(200 + radius * 1.1);
    expect(s.cy + s.ry).toBeLessThanOrEqual(size);
    expect(s.rx).toBeGreaterThan(s.ry * 3);
    expect(s.rx).toBeLessThan(radius);
  });

  it('球体が大きいほど、影も大きく下になる', () => {
    const small = groundShadow(400, 110, SKY);
    const big = groundShadow(400, 140, SKY);
    expect(big.rx).toBeGreaterThan(small.rx);
    expect(big.cy).toBeGreaterThan(small.cy);
  });

  it('色は黒に状態の色を少しだけ混ぜた、薄い影（光る影にしない）', () => {
    const s = groundShadow(400, 124, SKY);
    const [r, g, b, a] = s.color.match(/[\d.]+/g)?.map(Number) ?? [];
    expect(Math.max(r ?? 255, g ?? 255, b ?? 255)).toBeLessThanOrEqual(40);
    expect(b).toBeGreaterThan(r ?? 0);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThanOrEqual(0.5);
  });
});

/** 60fps で sec 秒ぶん、target に向けて動かす */
const run = (from: CoreMode, target: CoreMode, sec: number) => {
  let m = initialMotion(from);
  for (let t = 0; t < sec; t += 1 / 60) m = stepMotion(m, target, 1 / 60);
  return m;
};
const sum = (w: Record<CoreMode, number>) => w.idle + w.thinking + w.speaking;

describe('stepMotion（状態の切り替わりを滑らかにする）', () => {
  it('最初はその状態だけの動き', () => {
    expect(initialMotion('speaking').weights).toEqual({
      idle: 0,
      listening: 0,
      thinking: 0,
      speaking: 1,
    });
  });

  it('切り替えた直後は、前の動きと次の動きが混ざる（急に変わらない）', () => {
    const m = stepMotion(initialMotion('idle'), 'thinking', 1 / 60);
    expect(m.weights.thinking).toBeGreaterThan(0);
    expect(m.weights.thinking).toBeLessThan(0.2);
    expect(sum(m.weights)).toBeCloseTo(1);
  });

  it('時間がたつと次の状態の動きになる', () => {
    expect(run('idle', 'thinking', 3).weights.thinking).toBeGreaterThan(0.99);
    expect(run('thinking', 'speaking', 3).weights.speaking).toBeGreaterThan(0.99);
    expect(run('speaking', 'idle', 5).weights.idle).toBeGreaterThan(0.99);
  });

  it('回転の角度は飛ばない（1 コマで進むのは最速の回転ぶんまで）', () => {
    let m = run('idle', 'idle', 2);
    for (const target of ['thinking', 'speaking', 'idle'] as const) {
      for (let i = 0; i < 120; i++) {
        const next = stepMotion(m, target, 1 / 60);
        expect(Math.abs(next.angle - m.angle)).toBeLessThanOrEqual(0.9 / 60 + 1e-9);
        m = next;
      }
    }
  });

  it('状態の文字の色の切り替え（0.4 秒）とそろって、0.4 秒でほぼ移りきる', () => {
    expect(run('idle', 'thinking', 0.4).weights.thinking).toBeGreaterThan(0.9);
    expect(run('thinking', 'listening', 0.4).weights.listening).toBeGreaterThan(0.9);
  });

  it('待機に戻るときは、考え始めるときよりゆっくり落ち着く', () => {
    const toThinking = run('idle', 'thinking', 0.15).weights.thinking;
    const toIdle = run('speaking', 'idle', 0.15).weights.idle;
    expect(toThinking).toBeGreaterThan(0.5);
    expect(toIdle).toBeLessThan(0.5);
  });

  it('タブを離れて間が空いても、1 コマで一気に変わらない', () => {
    const m = stepMotion(initialMotion('idle'), 'thinking', 5);
    expect(m.weights.thinking).toBeLessThan(0.5);
  });

  it('周りの輪は待機では消え、考えている間は広がりきる。途中は少しずつ', () => {
    expect(orbitLevel(initialMotion('idle'))).toBe(0);
    expect(orbitLevel(initialMotion('thinking'))).toBe(1);
    const mid = orbitLevel(stepMotion(initialMotion('idle'), 'thinking', 0.1));
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });
});
