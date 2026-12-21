# services/voice（音声）

マイク（ブラウザ）→ 発話検出（VAD）→ 文字起こし（STT）→ OpenClaw → 読み上げ（TTS）→ ブラウザで再生、を受け持つ。
画面とのやりとりは [contracts/voice-events.md](../../contracts/voice-events.md)（WebSocket `ws://127.0.0.1:8710/ws`）。

## 起動
```bash
uv sync --extra runtime              # 初回だけ（faster-whisper・FastAPI など）
uv run --extra runtime python -m jarvis_voice
```
- `./scripts/dev.sh --voice` でも起動する（tmux の voice ウィンドウ）
- 起動すると文字起こしと読み上げを 1 回ずつ動かして慣らす（「慣らし運転が終わりました」が出たら準備完了）
- **確認用のページ**: http://127.0.0.1:8710/ 。「話す」を押して話し、もう一度押すと 1 往復する（マイクの許可が必要）
- 画面（apps/web）の `VoiceClient` の見本: http://127.0.0.1:8710/voice-client.js

## 構成
| 段階 | 使うもの | 設定（`.env.local`） |
|---|---|---|
| 発話検出 | faster-whisper に入っている Silero VAD（無音を除く） | — |
| 文字起こし | faster-whisper（Whisper `small`、CPU・int8） | `VOICE_STT_MODEL`・`VOICE_STT_DEVICE` |
| 返答 | OpenClaw（本番）／ Ollama（開発用の代わり） | `VOICE_LLM=openclaw` か `ollama`、`OPENCLAW_GATEWAY_TOKEN` |
| 読み上げ | AivisSpeech Engine（本番）／ macOS の say（開発用の代わり） | `VOICE_TTS=aivis` か `say`、`AIVIS_SPEAKER` |

- OpenClaw がまだないときは `VOICE_LLM=ollama` で PC 内の Ollama に直接聞く（OpenClaw の記憶・ツールは使えない）
- Pipecat は今は使っていない。画面との口（contracts）と `session.py` の形を保ったまま、後で差し替えられる
- コードの分け方: `session.py`（1 往復の進め方・テストあり）/ `events.py`（メッセージの形）/ `llm.py`・`tts.py`（通信。httpx）/ `stt.py`・`server.py`（runtime の依存。CI では動かさない）

## 動作の記録（2026-12-02・Apple Silicon の Mac・ほかの処理で負荷の高い状態）
同じ録音「今日の予定を教えてください」（2.7 秒）を WebSocket で送り、慣らし運転の後に測った。

| 段階 | 送信からの時間 |
|---|---|
| 文字起こしが届く | 1.8 秒 |
| 返答が届く（Ollama `qwen3.5:9b`） | 10.6 秒 |
| 読み上げの WAV が届く（AivisSpeech・16.5 秒の音声） | 21.4 秒 |

- 慣らし運転の前の 1 回目は、モデルの読み込みで AivisSpeech だけで 50 秒ほどかかった
- 長い返答ほど読み上げを作る時間が延びる。返答を 1 文ずつ読み上げる（VO-5-1）で、最初の声までの時間を縮める

## うまくいかないとき
| 症状 | 原因と対処 |
|---|---|
| `No module named jarvis_voice` | Desktop を iCloud で同期していると、`.venv` の中の `.pth` に「隠しファイル」の印が付き、Python 3.12 が読まない。`chflags nohidden .venv/lib/python3.12/site-packages/*.pth` |
| `error`（`tts`・ReadTimeout） | AivisSpeech が起動していない、または最初の 1 回でモデルを読み込み中。慣らし運転が終わるまで待つ |
| `error`（`llm`・HTTP 401） | `.env.local` の `OPENCLAW_GATEWAY_TOKEN` が違う（openclaw/README.md の手順 4） |
| `error`（`no_speech`） | 声が小さい・短い。マイクの許可と入力の音量を確かめる |
| 接続が 403 | 127.0.0.1・localhost 以外のページからつないでいる（外のサイトからは受け付けない） |

## 音声認識の比較（VO-3-1・未実施）
同じ録音（10 文程度）で比べる。今は PC に保存済みだった Whisper `small` を仮に使っている。

| 項目 | kotoba-whisper v2.0 | Qwen3-ASR |
|---|---|---|
| 誤り（文字数） | | |
| 処理時間（10 文） | | |
| メモリ | | |
| 判定 | | |

## 読み上げの声（VO-3-1）
- AivisSpeech のモデル: まお（ノーマル・style id `888753760`）。AivisSpeech Engine 1.3.0 に最初から入っている声（仮の選択。聞き比べは未実施）
- 選んだ理由: 追加のダウンロードなしで使える
