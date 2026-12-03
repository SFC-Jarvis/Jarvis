import { render, screen } from '@testing-library/react';
import { MODE_LABELS } from '@/lib/core';
import { StateBadge } from './StateBadge';

describe('StateBadge', () => {
  it('状態の記号と日本語を出す', () => {
    render(<StateBadge mode="listening" />);
    expect(screen.getByTestId('state-badge')).toHaveTextContent('●聞いています');
  });

  it('状態が変わると札も変わる', () => {
    const { rerender } = render(<StateBadge mode="idle" />);
    expect(screen.getByTestId('state-badge')).toHaveTextContent('○待機中');
    rerender(<StateBadge mode="speaking" />);
    expect(screen.getByTestId('state-badge')).toHaveTextContent('▮▮▮話しています');
  });

  it('状態の文字は短い（6 文字以内）ので、狭い画面のヘッダーでもあふれない', () => {
    for (const { ja } of Object.values(MODE_LABELS)) {
      expect(Array.from(ja).length).toBeLessThanOrEqual(6);
    }
  });

  it('球体が小さいときだけ見える札の印（jv-state-badge）が付く', () => {
    render(<StateBadge mode="idle" />);
    expect(screen.getByTestId('state-badge')).toHaveClass('jv-state-badge');
  });

  it('球体の下と同じ内容なので、スクリーンリーダーには読ませない', () => {
    render(<StateBadge mode="speaking" />);
    expect(screen.getByTestId('state-badge')).toHaveAttribute('aria-hidden', 'true');
  });
});
