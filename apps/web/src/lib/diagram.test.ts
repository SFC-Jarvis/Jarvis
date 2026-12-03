import { DIAGRAM_MIN_SCALE, diagramMinWidth, stripMermaidStyles } from './diagram';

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
