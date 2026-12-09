import {
  DIAGRAM_FONT_PX,
  DIAGRAM_MIN_SCALE,
  diagramMinWidth,
  panBy,
  repairMermaid,
  stripMermaidStyles,
  wheelFactor,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_RESET,
  zoomAt,
} from './diagram';

describe('stripMermaidStyles', () => {
  it('style・classDef・class・linkStyle の行を取り除き、ほかの行はそのまま残す', () => {
    const code = [
      'flowchart LR',
      '  A[授業] --> B[レポート]',
      '  style A fill:#f00,stroke:#333',
      '  classDef hot fill:#ff0',
      '  class A,B hot',
      '  linkStyle 0 stroke:#0f0',
      '  B --> C[提出]',
    ].join('\n');
    expect(stripMermaidStyles(code)).toBe(
      ['flowchart LR', '  A[授業] --> B[レポート]', '  B --> C[提出]'].join('\n'),
    );
  });

  it(':::クラス名 の指定を取り除く（矢印やラベルは残す）', () => {
    expect(stripMermaidStyles('flowchart LR\n  A[授業]:::hot --> B:::cold-1')).toBe(
      'flowchart LR\n  A[授業] --> B',
    );
  });

  it('flowchart の ; で区切った文も、色の指定だけ取り除く', () => {
    expect(stripMermaidStyles('graph TD\n  A --> B; style A fill:#f00; B --> C')).toBe(
      'graph TD\n  A --> B; B --> C',
    );
  });

  it('クラス図の class の行は図の中身なので残し、色の指定だけ取り除く', () => {
    const code = 'classDiagram\n  class 学生\n  classDef red fill:#f00\n  学生 : 名前';
    expect(stripMermaidStyles(code)).toBe('classDiagram\n  class 学生\n  学生 : 名前');
  });

  it('大文字小文字やインデントが違っても取り除き、style で始まる別の語（stylesheet など）は残す', () => {
    expect(stripMermaidStyles('flowchart LR\n\tSTYLE A fill:red\n  stylesheet --> B')).toBe(
      'flowchart LR\n  stylesheet --> B',
    );
  });

  it('色の指定がなければ、元のコードと同じ', () => {
    const code = 'sequenceDiagram\n  A->>B: やあ; また\n  B-->>A: はい';
    expect(stripMermaidStyles(code)).toBe(code);
  });
});

describe('diagramMinWidth', () => {
  it('SVG の viewBox の幅（自然な大きさ）の 0.75 倍を、縮める下限にする', () => {
    expect(DIAGRAM_MIN_SCALE).toBe(0.75);
    expect(diagramMinWidth('<svg viewBox="0 0 800 400"><g/></svg>')).toBe(600);
    expect(diagramMinWidth('<svg id="x" viewBox="-8 -8 401.5 120"></svg>')).toBe(301);
  });

  it('viewBox がない・読めないときは下限を付けない', () => {
    expect(diagramMinWidth('<svg width="100%"></svg>')).toBeNull();
    expect(diagramMinWidth('<svg viewBox="0 0 abc 10"></svg>')).toBeNull();
  });
});

describe('拡大表示の計算（オーナーの確認 11）', () => {
  it('指した点を動かさずに拡大する（transform-origin は左上）', () => {
    const v = zoomAt(ZOOM_RESET, 2, { x: 100, y: 50 });
    expect(v).toEqual({ scale: 2, x: -100, y: -50 });
    // 指した点（100, 50）にあった図の点は、拡大後も同じ位置: 100 = x + 100 × 2
    expect(v.x + 100 * v.scale).toBe(100);
  });

  it('倍率は ZOOM_MIN〜ZOOM_MAX に収める', () => {
    expect(zoomAt(ZOOM_RESET, 100, { x: 0, y: 0 }).scale).toBe(ZOOM_MAX);
    expect(zoomAt(ZOOM_RESET, 0.01, { x: 0, y: 0 }).scale).toBe(ZOOM_MIN);
    // 上限で止まったら、位置も動かさない
    const top = { scale: ZOOM_MAX, x: 10, y: 20 };
    expect(zoomAt(top, 2, { x: 300, y: 300 })).toEqual(top);
  });

  it('ドラッグの分だけ動かす', () => {
    expect(panBy({ scale: 2, x: 10, y: 20 }, 5, -7)).toEqual({ scale: 2, x: 15, y: 13 });
  });

  it('ホイールの量を倍率に変える（下へ回すと縮小・上へ回すと拡大）', () => {
    expect(wheelFactor(100)).toBeLessThan(1);
    expect(wheelFactor(-100)).toBeGreaterThan(1);
    expect(wheelFactor(0)).toBe(1);
  });

  it('チャット欄の図の文字は、縮めても 12px 以上（文字 16px × 下限 0.75 倍）', () => {
    expect(DIAGRAM_FONT_PX * DIAGRAM_MIN_SCALE).toBeGreaterThanOrEqual(12);
  });
});

describe('repairMermaid（よくある書き方の誤りを直す。第5回）', () => {
  it('実例: 箱の後ろの (補足) を括弧ごとラベルに入れ、: を含むラベルを引用符で囲む', () => {
    const code = [
      'graph TD',
      '    A[OpenClaw アーキテクチャ] --> B[JARVIS](大学生のための AI 相棒)',
      '    B --> C[タスク管理ツール jarvis-tools]',
      '    C --> E[list_tasks: タスク一覧表示]',
    ].join('\n');
    expect(repairMermaid(code)).toBe(
      [
        'graph TD',
        '    A[OpenClaw アーキテクチャ] --> B["JARVIS（大学生のための AI 相棒）"]',
        '    B --> C[タスク管理ツール jarvis-tools]',
        '    C --> E["list_tasks: タスク一覧表示"]',
      ].join('\n'),
    );
  });

  it('引用符のないラベルに ( ) / < > # ; " などがあれば引用符で囲む（中の " は #quot;）', () => {
    expect(repairMermaid('flowchart LR\n  A[予定 (授業)] --> B(締切/提出)')).toBe(
      'flowchart LR\n  A["予定 (授業)"] --> B("締切/提出")',
    );
    expect(repairMermaid('flowchart LR\n  A{条件 <3日} --> B[say "hi"; ok]')).toBe(
      'flowchart LR\n  A{"条件 <3日"} --> B["say #quot;hi#quot;; ok"]',
    );
  });

  it('全角の矢印・ダッシュの矢印を --> にする', () => {
    expect(repairMermaid('flowchart LR\n  A → B\n  B —> C\n  C ⟶ D')).toBe(
      'flowchart LR\n  A --> B\n  B --> C\n  C --> D',
    );
  });

  it('正しいコードは変えない（引用符のラベル・形の指定・辺のラベル）', () => {
    const code = [
      'flowchart LR',
      '  A["予定 (授業): 月曜"] --> B[(DB)]',
      '  B -->|保存 (毎日)| C([開始]) --> D{{判断}}',
      '  D --> E[[サブルーチン]] --> F[/入力/]',
      '  subgraph 集める',
      '    G[タスク] --> H(予定)',
      '  end',
    ].join('\n');
    expect(repairMermaid(code)).toBe(code);
  });

  it('flowchart 以外（シーケンス図など）は変えない', () => {
    const code = 'sequenceDiagram\n  A->>B: やあ (挨拶)\n  B → A: はい';
    expect(repairMermaid(code)).toBe(code);
  });
});
