import { parseInline, parseMarkdown, toSteps } from './guide-markdown';

describe('parseMarkdown', () => {
  it('見出し・段落・箇条書き・番号付き・注意書き・画像・コードに分ける', () => {
    const md = [
      '# 手順書',
      '',
      '最初の段落です。',
      '続きの行。',
      '',
      '1. AI Studio を開く',
      '2. キーを作る',
      '',
      '- 注意 1',
      '- 注意 2',
      '',
      '> 無料枠では内容が使われます。',
      '',
      '![キーを作るボタン](images/create-key.png)',
      '',
      '```',
      'node scripts/gemini-key.mjs set',
      '```',
    ].join('\n');
    expect(parseMarkdown(md).map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'list',
      'list',
      'note',
      'image',
      'code',
    ]);
    const [h, p, ol, ul, , img, code] = parseMarkdown(md);
    expect(h).toMatchObject({ level: 1 });
    expect(p).toMatchObject({ inline: [{ type: 'text', text: '最初の段落です。 続きの行。' }] });
    expect(ol).toMatchObject({ ordered: true });
    expect(ul).toMatchObject({ ordered: false });
    expect(img).toEqual({ type: 'image', alt: 'キーを作るボタン', src: 'images/create-key.png' });
    expect(code).toEqual({ type: 'code', text: 'node scripts/gemini-key.mjs set' });
  });
});

describe('parseInline', () => {
  it('太字・コード・リンクを分ける', () => {
    expect(parseInline('**大事** と `code` と [AI Studio](https://aistudio.google.com)')).toEqual([
      { type: 'strong', text: '大事' },
      { type: 'text', text: ' と ' },
      { type: 'code', text: 'code' },
      { type: 'text', text: ' と ' },
      { type: 'link', text: 'AI Studio', href: 'https://aistudio.google.com' },
    ]);
  });
  it('https 以外のリンクは文字のまま（javascript: などを開かせない）', () => {
    expect(parseInline('[x](javascript:alert(1))')).toEqual([
      { type: 'text', text: '[x](javascript:alert(1))' },
    ]);
  });
});

describe('toSteps', () => {
  const md = `# キーを作って貼る

5 分ほど・無料です。

## 1. AI Studio を開く
[Google AI Studio](https://aistudio.google.com) にログインする

![最初の画面](images/01.png)

## 2. キーを作る
- **Get API key** を押す
- **Create API key** を押す

> キーは人に見せない

## うまくいかないとき
- 作り直す`;

  it('番号付きの見出しごとに、短い手順のカードにする（画像と、番号のない節は除く）', () => {
    const g = toSteps(parseMarkdown(md));
    expect(g.title).toBe('キーを作って貼る');
    expect(g.intro).toEqual([{ type: 'text', text: '5 分ほど・無料です。' }]);
    expect(g.steps.map((s) => s.title)).toEqual(['AI Studio を開く', 'キーを作る']);
    expect(g.steps[1]?.body).toEqual([
      { type: 'strong', text: 'Get API key' },
      { type: 'text', text: ' を押す → ' },
      { type: 'strong', text: 'Create API key' },
      { type: 'text', text: ' を押す' },
    ]);
    expect(g.notes).toEqual([[{ type: 'text', text: 'キーは人に見せない' }]]);
  });
});
