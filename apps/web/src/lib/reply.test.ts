import { cleanReply, EMPTY_REPLY_NOTICE } from './reply';

describe('cleanReply（返事を表示する前に整える）', () => {
  it('実際に届いた返事: 話し手の名前・MESSAGE: の行・[embed] の指示を外し、省いたことを知らせる', () => {
    const raw = [
      'JARVIS:',
      '',
      '図示しました！画像を開いて確認できますか？[embed] で表示します。',
      '',
      'MESSAGE:webchat,action=send,target=webchat,message=[embed url="/home/soda1110/.openclaw/workspace/jarvis-diagram.svg" title="JARVIS の機能図" height=600/]',
    ].join('\n');
    const r = cleanReply(raw);
    expect(r.text).toBe('図示しました！画像を開いて確認できますか？ で表示します。');
    expect(r.omitted).toBe(true);
    expect(r.text).not.toMatch(/JARVIS:|MESSAGE:|embed|\/home\//);
  });

  it('先頭の「JARVIS：」（全角のコロン）も外す。省いたことにはしない（名前だけなので）', () => {
    expect(cleanReply('JARVIS：はい、どうぞ')).toEqual({ text: 'はい、どうぞ', omitted: false });
  });

  it('ローカルのファイルを指す [embed ...] の指示は、文の途中にあっても外す', () => {
    const r = cleanReply('こちらです [embed url="/Users/a/x.svg" title="図"/] 見てください');
    expect(r.text).toBe('こちらです 見てください');
    expect(r.omitted).toBe(true);
  });

  it('コードブロック（```）の中は触らない（MESSAGE: や [embed] も残る）', () => {
    const raw = [
      '例です。',
      '',
      '```text',
      'JARVIS: こんにちは',
      'MESSAGE:webchat,action=send',
      '[embed url="/home/a/x.svg"/]',
      '```',
    ].join('\n');
    expect(cleanReply(raw)).toEqual({ text: raw, omitted: false });
  });

  it('普通の返事は変えない（文の途中の「MESSAGE:」や JARVIS という語も残す）', () => {
    const normal = [
      '## 今日の予定',
      '',
      '| 予定 | 時間 |',
      '| --- | --- |',
      '| 授業 | 90分 |',
      '',
      '- JARVIS は予定を覚えています',
      '- 件名に MESSAGE: と書く必要はありません',
    ].join('\n');
    expect(cleanReply(normal)).toEqual({ text: normal, omitted: false });
  });

  it('消した結果が空なら、もう一度頼むよう案内する文にする', () => {
    const r = cleanReply('MESSAGE:webchat,action=send,message=[embed url="/home/a/x.svg"/]');
    expect(r).toEqual({ text: '', omitted: true });
    expect(EMPTY_REPLY_NOTICE).toBe(
      '表示できない形式で返事が届きました。もう一度、表か図で答えるよう頼んでください',
    );
  });
});
