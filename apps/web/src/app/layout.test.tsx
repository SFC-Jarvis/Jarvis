import { renderToStaticMarkup } from 'react-dom/server';
import RootLayout, { viewport } from './layout';

describe('RootLayout', () => {
  it('CSS を読み込む前から暗い配色をブラウザに伝える', () => {
    expect(viewport.colorScheme).toBe('dark');
  });

  it('本文を画面の背景色（ink）と明るい文字で表示する', () => {
    const html = renderToStaticMarkup(
      <RootLayout>
        <p>本文</p>
      </RootLayout>,
    );
    expect(html).toContain('bg-ink');
    expect(html).toContain('text-slate-100');
    expect(html).not.toContain('bg-neutral-50 ');
  });
});
