/**
 * 返事のあとの「続きの提案」（オーナーの確認 6）。入力欄に薄い文字で 1 つ出す。
 * AI を追加で呼ばず（無料枠の上限と contracts/ を変えないため）、最後の返事と自分の発言の言葉から決まりで作る。
 * あとで AI に替えられるよう、ChatView には Suggester の形で渡す
 */

/** 提案を作る関数（最後の返事・その会話で自分が送った文（古い順）→ 提案。出さないときは null） */
export type Suggester = (reply: string, sentByUser: string[]) => string | null;

/** 言葉と、その次に聞くとよいこと。上から順に見る（「今日の振り返り」は振り返りを優先するなど） */
const RULES: { words: RegExp; next: string }[] = [
  { words: /締切|締め切り|〆切|期限/, next: '締切までの作業の計画を立てて' },
  { words: /振り返り|ふりかえり/, next: '明日に回すことをまとめて' },
  { words: /明日/, next: '明日の予定を全部見せて' },
  { words: /今日/, next: '今日やることを優先順に並べて' },
  { words: /予定|スケジュール|授業|バイト|部活|サークル/, next: 'ほかに空いている時間はある？' },
  { words: /タスク|やること|ToDo/i, next: 'いちばん先にやるべきタスクはどれ？' },
  { words: /計画|プラン/, next: 'その計画を 1 日ごとに分けて' },
  { words: /レポート/, next: 'レポートの構成案を出して' },
  { words: /課題/, next: 'その課題を進める手順を分けて' },
];

const matches = (text: string) => RULES.filter((r) => r.words.test(text)).map((r) => r.next);

/**
 * 決まりで作る提案。返事に当てはまる言葉があればそれで決め、なければ直前の自分の発言で決める。
 * その会話で自分が送ったことと同じ提案はしない。当てはまる決まりがなければ出さない（汎用の提案で埋めない）
 */
export const suggestNext: Suggester = (reply, sentByUser) => {
  if (reply.trim() === '') return null;
  const sent = new Set(sentByUser.map((s) => s.trim()));
  const fromReply = matches(reply);
  const candidates = fromReply.length > 0 ? fromReply : matches(sentByUser.at(-1) ?? '');
  return candidates.find((c) => !sent.has(c)) ?? null;
};
