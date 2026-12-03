import { createMockVoiceClient, parseVoiceEvent, type VoiceEvent } from './voice';

describe('parseVoiceEvent', () => {
  it('決めた形のイベントを受け取る', () => {
    expect(parseVoiceEvent('{"type":"transcript","text":"今日の予定は？","final":true}')).toEqual({
      type: 'transcript',
      text: '今日の予定は？',
      final: true,
    });
    expect(parseVoiceEvent('{"type":"reply","text":"10 時から会議です"}')).toEqual({
      type: 'reply',
      text: '10 時から会議です',
    });
    expect(parseVoiceEvent('{"type":"speaking","state":"start"}')).toEqual({
      type: 'speaking',
      state: 'start',
    });
    expect(parseVoiceEvent('{"type":"error","message":"STT が落ちました"}')).toEqual({
      type: 'error',
      message: 'STT が落ちました',
    });
  });

  it('知らない形・壊れた JSON は null', () => {
    expect(parseVoiceEvent('{"type":"unknown"}')).toBeNull();
    expect(parseVoiceEvent('{"type":"transcript","text":1}')).toBeNull();
    expect(parseVoiceEvent('{"type":"speaking","state":"pause"}')).toBeNull();
    expect(parseVoiceEvent('{壊れた')).toBeNull();
  });
});

describe('createMockVoiceClient', () => {
  it('止めると、文字起こし → 返答 → 読み上げ開始 → 終了 の順にイベントが来る', async () => {
    const client = createMockVoiceClient({ sleep: () => Promise.resolve() });
    const events: VoiceEvent[] = [];
    client.onEvent((e) => events.push(e));

    await client.start('voice:c1');
    expect(events).toEqual([]);
    await client.stop();

    expect(events.map((e) => e.type)).toEqual(['transcript', 'reply', 'speaking', 'speaking']);
    expect(events[0]).toMatchObject({ final: true });
    expect(events[2]).toEqual({ type: 'speaking', state: 'start' });
    expect(events[3]).toEqual({ type: 'speaking', state: 'end' });
  });

  it('登録を外すと、それ以降のイベントは来ない', async () => {
    const client = createMockVoiceClient({ sleep: () => Promise.resolve() });
    const listener = vi.fn();
    const off = client.onEvent(listener);
    off();
    await client.start('voice:c1');
    await client.stop();
    expect(listener).not.toHaveBeenCalled();
  });

  it('取り消すと、話した内容を送らず、そのあと止めても何も起きない', async () => {
    const client = createMockVoiceClient({ sleep: () => Promise.resolve() });
    const listener = vi.fn();
    client.onEvent(listener);
    await client.start('voice:c1');
    await client.cancel();
    await client.stop();
    expect(listener).not.toHaveBeenCalled();
  });

  it('録音していないときに止めても何も起きない', async () => {
    const client = createMockVoiceClient({ sleep: () => Promise.resolve() });
    const listener = vi.fn();
    client.onEvent(listener);
    await client.stop();
    expect(listener).not.toHaveBeenCalled();
  });
});
