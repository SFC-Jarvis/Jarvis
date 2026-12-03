import { DEFAULT_SUGGESTION, suggestNext } from './suggest';

describe('suggestNext（返事のあとの続きの提案）', () => {
  it('返事に出てきた言葉に合わせて、日本語の自然な続きの質問を 1 つ返す', () => {
    expect(suggestNext('レポートの締切は金曜です', '締切はいつ？')).toBe(
      '締切までの作業の計画を立てて',
    );
    expect(suggestNext('明日は 10 時から授業です', '予定は？')).toBe('明日の予定を全部見せて');
    expect(suggestNext('今日は 3 つのタスクがあります', '今日は？')).toBe(
      '今日やることを優先順に並べて',
    );
    expect(suggestNext('来週のスケジュールはこちらです', '来週は？')).toBe(
      'ほかに空いている時間はある？',
    );
    expect(suggestNext('タスクを追加しました', '追加して')).toBe(
      'いちばん先にやるべきタスクはどれ？',
    );
    expect(suggestNext('この計画で進めましょう', 'どうすれば？')).toBe(
      'その計画を 1 日ごとに分けて',
    );
    expect(suggestNext('今日の振り返りです', 'まとめて')).toBe('明日に回すことをまとめて');
  });

  it('返事に当てはまる言葉がなければ、直前の自分の発言の言葉でも決める', () => {
    expect(suggestNext('わかりました。進め方を考えましょう', 'レポートの相談をしたい')).toBe(
      'レポートの構成案を出して',
    );
  });

  it('どれにも当てはまらなければ、汎用の「もう少し詳しく教えて」', () => {
    expect(suggestNext('こんにちは！', 'やあ')).toBe(DEFAULT_SUGGESTION);
    expect(DEFAULT_SUGGESTION).toBe('もう少し詳しく教えて');
  });

  it('直前に自分が聞いたことと同じ提案はしない（次の決まりか汎用にする）', () => {
    expect(suggestNext('締切は金曜です', '締切までの作業の計画を立てて')).toBe(DEFAULT_SUGGESTION);
  });

  it('返事が空なら提案しない', () => {
    expect(suggestNext('', '予定は？')).toBeNull();
    expect(suggestNext('   ', '予定は？')).toBeNull();
  });
});
