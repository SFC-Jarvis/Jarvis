import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHORT_QUERY, SIDEBAR_QUERY, WIDE_QUERY } from './layout';

// テストは apps/web で動く（vitest.config.ts の場所）
const css = readFileSync(join(process.cwd(), 'src', 'app', 'globals.css'), 'utf8');

describe('画面の形の条件', () => {
  it('2 列の条件は、CSS の wide: と同じ値を使う', () => {
    expect(css).toContain(`@custom-variant wide (@media ${WIDE_QUERY});`);
    expect(css).toContain(`@media ${WIDE_QUERY} {`);
  });

  it('会話の一覧にキーボードでフォーカスしたら、ぼかしを外して枠を内側に描く（枠が切れない）', () => {
    expect(css).toMatch(
      /\.jv-fade-top:focus-visible \{\s*mask-image: none;\s*outline-offset: -2px;\s*\}/,
    );
  });

  it('高さが低い画面と、右の列を出す幅も CSS と同じ値', () => {
    expect(css).toContain(`@media ${SHORT_QUERY} {`);
    expect(css).toContain(`@media ${SIDEBAR_QUERY} {`);
  });
});
