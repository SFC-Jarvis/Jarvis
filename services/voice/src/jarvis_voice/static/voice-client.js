// 画面側の VoiceClient の見本（apps/web/src/lib/voice.ts の VoiceClient と同じ形: start / stop / onEvent）。
// 仕様: contracts/voice-events.md
// - マイクの音声は 16kHz・16bit・モノラルの PCM にして、WebSocket のバイナリで送る（約 100ms ごと）
// - 読み上げの WAV はバイナリで届く。ブラウザで再生し、再生し終えてから speaking: end を画面に知らせる

const WORKLET = `
class Pcm16 extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(1600); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        const s = Math.max(-1, Math.min(1, ch[i]));
        this.buf[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
        if (this.n === this.buf.length) { this.port.postMessage(this.buf.buffer.slice(0)); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('pcm16', Pcm16);
`;

/** Float32（-1〜1）を 16bit の PCM にする */
function toPcm16(f32) {
  const out = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) {
    const s = Math.max(-1, Math.min(1, f32[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

export function createWsVoiceClient(url = 'ws://127.0.0.1:8710/ws') {
  const listeners = new Set();
  const emit = (e) => {
    for (const l of listeners) l(e);
  };
  let ws = null;
  let mic = null; // { ctx, stream, node }
  const out = new AudioContext();
  let playing = Promise.resolve();

  function connect() {
    if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve(ws);
    return new Promise((resolve, reject) => {
      const s = new WebSocket(url);
      s.binaryType = 'arraybuffer';
      s.onopen = () => {
        ws = s;
        resolve(s);
      };
      s.onerror = () => reject(new Error('音声サービスに接続できません'));
      s.onclose = () => {
        if (ws === s) ws = null;
      };
      s.onmessage = (m) => {
        if (typeof m.data !== 'string') {
          // 読み上げの WAV: 順番に再生する
          const wav = m.data;
          playing = playing.then(
            () =>
              new Promise((done) => {
                out.decodeAudioData(wav.slice(0)).then((buf) => {
                  const src = out.createBufferSource();
                  src.buffer = buf;
                  src.connect(out.destination);
                  // 再生が許可されていない（AudioContext が止まっている）と onended が来ないので、
                  // 音声の長さ + 1 秒たったら終わったことにする（画面が「話している」のまま止まらないように）
                  const timer = setTimeout(done, (buf.duration + 1) * 1000);
                  src.onended = () => {
                    clearTimeout(timer);
                    done();
                  };
                  src.start();
                }, done);
              }),
          );
          return;
        }
        let e;
        try {
          e = JSON.parse(m.data);
        } catch {
          return;
        }
        if (e.type === 'speaking' && e.state === 'end') {
          // 再生し終えてから「終了」を知らせる
          playing.then(() => emit(e));
          return;
        }
        if (e.type === 'error') stopMic();
        emit(e);
      };
    });
  }

  function stopMic() {
    if (!mic) return;
    mic.node.port.onmessage = null;
    for (const t of mic.stream.getTracks()) t.stop();
    mic.ctx.close();
    mic = null;
  }

  return {
    async start(sessionKey) {
      // ボタンを押した操作の中で再生を許可しておく（許可されなくても待たない）
      out.resume();
      const s = await connect();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      const ctx = new AudioContext({ sampleRate: 16000 });
      const blobUrl = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      await ctx.audioWorklet.addModule(blobUrl);
      const node = new AudioWorkletNode(ctx, 'pcm16');
      s.send(JSON.stringify({ type: 'start', sessionKey }));
      node.port.onmessage = (ev) => {
        if (s.readyState === WebSocket.OPEN) s.send(ev.data);
      };
      ctx.createMediaStreamSource(stream).connect(node);
      mic = { ctx, stream, node };
    },
    async stop() {
      stopMic();
      if (ws) ws.send(JSON.stringify({ type: 'stop' }));
    },
    async cancel() {
      stopMic();
      if (ws) ws.send(JSON.stringify({ type: 'cancel' }));
    },
    /** マイクの代わりに音声ファイルを送る（確認用） */
    async sendFile(arrayBuffer, sessionKey) {
      out.resume();
      const s = await connect();
      const decoded = await out.decodeAudioData(arrayBuffer);
      const frames = Math.ceil(decoded.duration * 16000);
      const off = new OfflineAudioContext(1, frames, 16000);
      const src = off.createBufferSource();
      src.buffer = decoded;
      src.connect(off.destination);
      src.start();
      const pcm = toPcm16((await off.startRendering()).getChannelData(0));
      s.send(JSON.stringify({ type: 'start', sessionKey }));
      for (let i = 0; i < pcm.length; i += 1600) s.send(pcm.slice(i, i + 1600).buffer);
      s.send(JSON.stringify({ type: 'stop' }));
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
