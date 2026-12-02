import { render, screen } from '@testing-library/react';
import { SHORT_LABELS, StateBadge } from './StateBadge';

describe('StateBadge', () => {
  it('状態の記号と日本語を出す', () => {
    render(<StateBadge mode="listening" />);
    expect(screen.getByTestId('state-badge')).toHaveTextContent('●聞いています');
  });

  it('状態が変わると札も変わる', () => {
    const { rerender } = render(<StateBadge mode="idle" />);
    expect(screen.getByTestId('state-badge')).toHaveTextContent('○話しかけてください');
    rerender(<StateBadge mode="thinking" />);
    expect(screen.getByTestId('state-badge')).toHaveTextContent('⋯考えています');
  });

  it('幅 640px 未満では短い文字にする（ヘッダーがあふれないように）', () => {
    render(<StateBadge mode="speaking" />);
    expect(screen.getByText('話しています')).toHaveClass('sm:hidden');
    expect(screen.getByText('JARVIS が話しています')).toHaveClass('hidden', 'sm:inline');
    // 短い文字はどれも 6 文字以内
    for (const label of Object.values(SHORT_LABELS)) {
      expect(Array.from(label).length).toBeLessThanOrEqual(6);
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
