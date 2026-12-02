# 音声サービス ⇄ 画面のイベント

音声（A）と画面（B）で決める仕様（VO-3-3）。画面側の案（`apps/web/src/lib/voice.ts`・PR #27）をもとに、通信方式と足りない決まりを加えた。
**画面側の型（`VoiceEvent`・`VoiceClient`）は変えずに使える**（加えたのは任意の項目と、VoiceClient の実装の中の決まり）。

前提（決定済み）: マイクの音声はブラウザで取得して音声サービスへ送る。読み上げの音声もブラウザで再生する（Windows の人は WSL の中で音声サービスを動かすため）。

## 接続
- **WebSocket**: `ws://127.0.0.1:8710/ws`（ポートは `JARVIS_VOICE_PORT`）。1 つの画面で 1 本つなぎ、何往復でも使う
- **テキストのメッセージ** = JSON 1 つ = 1 イベント・1 操作
- **バイナリのメッセージ** = 音声（画面 → 音声: マイクの PCM、音声 → 画面: 読み上げの WAV）
- 接続元: PC の中の画面（`Origin` が `127.0.0.1`・`localhost`・`[::1]`）だけ。外のサイトからは 403
- 見本: 音声サービスを起動して `http://127.0.0.1:8710/` を開くと、マイクで 1 往復話せる。ブラウザ側の実装の見本は `/voice-client.js`（`VoiceClient` と同じ形）

## 画面 → 音声
| 種類 | 形 | いつ |
|---|---|---|
| 録音開始 | `{"type":"start","sessionKey":"voice:<会話ID>"}` | マイクボタンを押したとき（`VoiceClient.start`） |
| マイクの音声 | バイナリ: **PCM 16bit・リトルエンディアン・16kHz・モノラル**（約 100ms ごと。大きさは自由） | start と stop の間 |
| 録音停止 | `{"type":"stop"}` | もう一度押したとき（`VoiceClient.stop`）。ここから文字起こしが始まる |
| 取りやめ | `{"type":"cancel"}` | 録音・処理・読み上げをやめる（任意。以後の結果は届かない） |

- `sessionKey` は `voice:` で始め、後ろは英数字と `_.:-`（160 文字まで）。`voiceSessionKeyOf()` の形のまま
- 録音は 1 回 60 秒まで（`VOICE_MAX_RECORD_SEC`）。超えると `error`（`too_long`）
- 処理中・録音中に start すると `error`（`busy`）

## 音声 → 画面
| 方向 | イベント名 | データ | 例 |
|---|---|---|---|
| 音声 → 画面 | `transcript` | `text`・`final`（途中なら false） | `{"type":"transcript","text":"今日の予定は？","final":true}` |
| 音声 → 画面 | `reply` | `text`（AI の返答。会話に入れる。考えている途中の部分は除いてある） | `{"type":"reply","text":"10 時から会議です"}` |
| 音声 → 画面 | `speaking` | `state`: `start` / `end` | `{"type":"speaking","state":"start"}` |
| 音声 → 画面 | （バイナリ） | 読み上げの **WAV**（1 つ以上。`speaking` の start と end の間に届く） | — |
| 音声 → 画面 | `error` | `code`（下の表）・`message`（開発者向けの原因。画面には出さない） | `{"type":"error","code":"no_speech","message":"声を検出できなかった"}` |

1 往復の順番（正常時）: `transcript(final)` → `reply` → `speaking:start` → WAV → `speaking:end`
- 今は録音を止めてからまとめて文字にするので、途中の `transcript`（final: false）は送らない（届いても扱えるようにしておく）
- 読み上げる文がない返答（記号だけなど）は、WAV なしで `speaking:start` → `speaking:end`

### error の code（`code` は任意の項目。`parseVoiceEvent` は無視してよい）
| code | 意味 | 画面の扱い（今の `useVoiceChat` のまま） |
|---|---|---|
| `no_speech` | 声を検出できなかった・短すぎた | 「声をうまく聞き取れませんでした」 |
| `too_long` | 録音が上限を超えた | 同上 |
| `busy` | 処理中に start した | 同上 |
| `bad_request` | 操作の形が正しくない（実装の誤り） | 同上 |
| `stt` / `llm` / `tts` | 文字起こし・返答・読み上げに失敗（`llm` と `tts` の前に `transcript`・`reply` は届いている） | 同上 |

どの error の後も、音声サービスは待機（録音していない）に戻る。画面も `off` に戻す（今の実装どおり）。

## VoiceClient（ブラウザ側の実装）が守ること
1. **`speaking:end` は、届いた WAV を再生し終えてから画面に渡す。** 音声サービスは WAV を送り終えた時点で end を送るため、そのまま渡すと「話している」表示が音より先に消える
2. 再生できない（ブラウザが再生を許可していない）と終わりの合図が来ないので、**音声の長さ + 1 秒で終わったことにする**（画面が「話している」のまま止まらないように）
3. 再生の許可（`AudioContext.resume()`）はマイクボタンを押した操作の中で呼ぶ。ただし完了は待たない
4. `start` では、先に `{"type":"start"}` を送ってからマイクの音声を送る。マイクを開けなければ reject し、`cancel` を送る
5. `error` を受けたらマイクを止める

## 後の期間で足すもの（今は決めない）
- 声での承認（はい・いいえ）: VO-6-1 で `{"type":"approval",...}` を足す
- 返答を 1 文ずつ読み上げる: VO-5-1。WAV が複数届き、`reply` が途中から届く形になる（順番の決まりは同じ）
- 話し終わりの自動検出（ボタンを押さずに送る）: 発話検出（VAD）は音声サービスの中にあるので、必要になったら `stop` を音声サービス側から出す形で足す
