/**
 * 画面 ⇄ 音声サービス（services/voice）のやりとり（ブラウザ側）。
 *
 * 【案】contracts/voice-events.md は A（音声）と決めるまで空なので、画面側の案をここに置く。
 * 決まったら contracts/voice-events.md に移し、この型を合わせる。
 *
 * 音声 → 画面のイベント（JSON 1 つ = 1 イベント）
 *   {"type":"transcript","text":"今日の","final":false}   文字起こしの途中
 *   {"type":"transcript","text":"今日の予定は？","final":true} 文字起こしの確定（会話に入れる）
 *   {"type":"reply","text":"10 時から会議です"}            AI の返答（会話に入れる）
 *   {"type":"speaking","state":"start"}                    読み上げ開始（"end" で終了）
 *   {"type":"error","message":"..."}                       エラー（開発者向けの原因）
 * 画面 → 音声: 録音開始（セッションキー `voice:<会話ID>` を渡す）・録音停止・録音の取り消し（送らない）。
 * マイクの音声の送信と読み上げの再生は、VoiceClient の実装（Pipecat のクライアントなど）が受け持つ。
 * 取り消し（cancel）は 2026-12-02 の画面の見直し（R-E9）で足した案。A と決めるまでは案のまま。
 */

export type VoiceEvent =
  | { type: 'transcript'; text: string; final: boolean }
  | { type: 'reply'; text: string }
  | { type: 'speaking'; state: 'start' | 'end' }
  | { type: 'error'; message: string };

export type VoiceClient = {
  /** マイクを開いて録音を始める。マイクが使えなければ reject する */
  start: (sessionKey: string) => Promise<void>;
  /** 録音を止め、話した内容を音声サービスに渡す */
  stop: () => Promise<void>;
  /** 録音を止め、話した内容を捨てる（音声サービスに渡さない） */
  cancel: () => Promise<void>;
  /** イベントを受け取る。戻り値の関数で登録を外す */
  onEvent: (listener: (e: VoiceEvent) => void) => () => void;
};

/** 声の会話のセッションキー（contracts/openclaw.md） */
export function voiceSessionKeyOf(conversationId: string): string {
  return `voice:${conversationId}`;
}

/** 受け取った文字列をイベントにする。知らない形なら null */
export function parseVoiceEvent(raw: string): VoiceEvent | null {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null) return null;
  const e = v as Record<string, unknown>;
  switch (e.type) {
    case 'transcript':
      return typeof e.text === 'string' && typeof e.final === 'boolean'
        ? { type: 'transcript', text: e.text, final: e.final }
        : null;
    case 'reply':
      return typeof e.text === 'string' ? { type: 'reply', text: e.text } : null;
    case 'speaking':
      return e.state === 'start' || e.state === 'end' ? { type: 'speaking', state: e.state } : null;
    case 'error':
      return typeof e.message === 'string' ? { type: 'error', message: e.message } : null;
    default:
      return null;
  }
}

type MockOptions = {
  sleep?: (ms: number) => Promise<void>;
  /** 返答までの待ち時間と、読み上げの長さ（ミリ秒） */
  replyDelayMs?: number;
  speakMs?: number;
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * 音声サービスなしで画面を作るためのモック。マイクは使わない。
 * 止めると、決まった文字起こしと返答を返し、読み上げの開始・終了を知らせる
 */
export function createMockVoiceClient({
  sleep = wait,
  replyDelayMs = 1200,
  speakMs = 3000,
}: MockOptions = {}): VoiceClient {
  const listeners = new Set<(e: VoiceEvent) => void>();
  const emit = (e: VoiceEvent) => {
    for (const l of listeners) l(e);
  };
  let recording = false;

  return {
    async start() {
      recording = true;
    },
    async stop() {
      if (!recording) return;
      recording = false;
      emit({ type: 'transcript', text: '（モック）声で話しかけました', final: true });
      await sleep(replyDelayMs);
      emit({ type: 'reply', text: '（モック）声を受け取りました' });
      emit({ type: 'speaking', state: 'start' });
      await sleep(speakMs);
      emit({ type: 'speaking', state: 'end' });
    },
    async cancel() {
      recording = false;
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
