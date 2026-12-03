/**
 * 返事のあとの「続きの提案」（オーナーの確認 6）。入力欄に薄い文字で 1 つ出す。
 * AI を追加で呼ばず（無料枠の上限と contracts/ を変えないため）、最後の返事と直前の自分の発言の言葉から決まりで作る。
 * あとで AI に替えられるよう、ChatView には Suggester の形で渡す
 */

/** 提案を作る関数（最後の返事・直前の自分の発言 → 提案。出さないときは null） */
export type Suggester = (reply: string, previousUser: string) => string | null;

/** どれにも当てはまらないときの提案 */
export const DEFAULT_SUGGESTION = 'もう少し詳しく教えて';

/** 言葉と、その次に聞くとよいこと。上から順に見る（「今日の振り返り」は振り返りを優先するなど） */
const RULES: { words: RegExp; next: string }[] = [
  { words: /締切|締め切り|〆切|期限/, next: '締切までの作業の計画を立てて' },
  { words: /振り返り|ふりかえり/, next: '明日に回すことをまとめて' },
  { words: /明日/, next: '明日の予定を全部見せて' },
  { words: /今日/, next: '今日やることを優先順に並べて' },
  { words: /予定|スケジュール|授業|バイト|部活|サークル/, next: 'ほかに空いている時間はある？' },
  { words: /タスク|やること|ToDo/i, next: 'いちばん先にやるべきタスクはどれ？' },
  { words: /計画|プラン/, next: 'その計画を 1 日ごとに分けて' },
  { words: /レポート|課題/, next: 'レポートの構成案を出して' },
];

const matches = (text: string) => RULES.filter((r) => r.words.test(text)).map((r) => r.next);

/**
 * 決まりで作る提案。返事に当てはまる言葉があればそれで決め、なければ直前の自分の発言で決める。
 * 直前に自分が聞いたことと同じ提案はしない（そのときは汎用の提案）
 */
export const suggestNext: Suggester = (reply, previousUser) => {
  if (reply.trim() === '') return null;
  const asked = previousUser.trim();
  const fromReply = matches(reply);
  const candidates = fromReply.length > 0 ? fromReply : matches(previousUser);
  return candidates.find((c) => c !== asked) ?? DEFAULT_SUGGESTION;
};
