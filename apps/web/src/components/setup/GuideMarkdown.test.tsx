import { fireEvent, render, screen } from '@testing-library/react';
import { GuideMarkdown } from './GuideMarkdown';

const md = `# キーを作る

1. [AI Studio](https://aistudio.google.com) を開く
2. **Create API key** を押す

> キーは人に見せない

![キーを作るボタン](images/create-key.png)`;

describe('GuideMarkdown', () => {
  it('見出し・番号付きの手順・リンク・注意書きを出す', () => {
    render(<GuideMarkdown markdown={md} />);
    expect(screen.getByRole('heading', { name: 'キーを作る' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'AI Studio' })).toHaveAttribute(
      'href',
      'https://aistudio.google.com',
    );
    expect(screen.getByRole('complementary')).toHaveTextContent('キーは人に見せない');
  });

  it('画像は /guides の下から読み、まだなければ何を写すかを出す', () => {
    render(<GuideMarkdown markdown={md} />);
    const img = screen.getByRole('img', { name: 'キーを作るボタン' });
    expect(img).toHaveAttribute('src', '/guides/images/create-key.png');
    fireEvent.error(img);
    expect(screen.getByText(/画像（準備中）: キーを作るボタン/)).toBeInTheDocument();
  });
});
