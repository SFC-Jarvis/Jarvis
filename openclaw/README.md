# OpenClaw の設定（担当: 統合）

OpenClaw の設定とエージェントの人格を、**誰の PC でも同じに再現できる形で**ここに置く（INT-3-1・INT-4-1）。

## 置くもの
- `openclaw.example.json5` … チームでそろえる設定の例（トークン・キーは書かない）
- `agents/jarvis/` … 人格・話し方の指示
- 自作スキル（公開マーケットの ClawHub のスキルは使わない）

## 必ず入れる設定
- OpenAI 互換 API を有効にする: `gateway.http.endpoints.chatCompletions.enabled: true`
- 認証は token モード。トークンは onboard が作って `~/.openclaw/openclaw.json` に保存する。同じ値を各自の `.env.local` の `OPENCLAW_GATEWAY_TOKEN` に書く（リポジトリには書かない）
- 待ち受けはループバック（127.0.0.1）のみ
- タスク・予定ツール（MCP）: `http://127.0.0.1:8700/mcp/`（INT-5-1 で登録）

## 導入手順（OpenClaw 2026.10.10・macOS と WSL2 で確認）
所要時間: 20〜30 分。先に Node.js 24.22.1 以上（`node -v`）と、使う AI の API キーを用意する。
**AI は Gemini の API が基本**（Mac・Windows とも。docs/PROJECT.md「AI の使い方」）。キーは**各自が自分の Google アカウントで**作る（https://aistudio.google.com/apikey。共通のキーは配らない）。無料枠は送った内容が製品改善に使われるので、試しの会話だけにする。
キーの取り方を初めての人向けにまとめた手順書は INT-5-2 で `docs/guides/gemini-api-key.md` に書き、初回の画面（WEB-6-2）でも表示する。
Ollama（PC の中の AI）は選べる。GPU（メモリ 8GB 以上が目安）がある PC で使うときは、下の「Windows（WSL2）で Ollama を使うとき」を読む。

### 1. インストール
```bash
curl -fsSL https://openclaw.ai/install.sh | bash
openclaw --version
```

### 2. 初期設定（onboard）
大事な答えはオプションで先に決める（Gemini のキーはコマンドに書かず、画面で貼る）:
```bash
openclaw onboard --flow manual --mode local --agent-name jarvis \
  --auth-choice gemini-api-key \
  --gateway-bind loopback --gateway-port 18789 --gateway-auth token \
  --tailscale off \
  --skip-channels --skip-search --skip-skills --skip-hooks
```
画面で聞かれたら:

| 聞かれること | 答え |
|---|---|
| Quick start / Custom setup | Custom（上のコマンドなら聞かれない） |
| テレメトリ | No |
| エージェント 1 つか small team か | One agent（名前は `jarvis`） |
| アクセスの範囲 | Ask first（full access にしない） |
| AI を自動で探すか（look around） | No |
| Gemini の API キー | 貼る |
| Workspace | 既定（`~/.openclaw/workspace`。リポジトリの中にしない） |
| Gateway secret の保存 | Plaintext（既定。LaunchAgent から環境変数が読めないため） |
| `.claude` の記憶の取り込み | No |
| Memory embeddings | Skip（なければ Ollama） |
| プラグインの追加・設定 | 何も入れない |
| Gateway service を入れるか | Yes（ランタイムは node） |
| シェルの補完 | どちらでも |

### 3. モデルと OpenAI 互換 API の設定
```bash
openclaw models set google/gemini-3.5-flash-lite
openclaw config set gateway.http.endpoints.chatCompletions.enabled true
openclaw agents list        # jarvis (default) と Model: google/gemini-3.5-flash-lite を確認
```
他の設定が `openclaw.example.json5` と同じかは `openclaw config get gateway` で確かめる（トークンは伏せ字で出る）。

### 4. トークンを .env.local に書く
```bash
openclaw gateway auth-token --show   # 本物のトークン（config get の大文字の値は伏せ字で、トークンではない）
```
表示された値を `.env.local` の `OPENCLAW_GATEWAY_TOKEN=` に貼り、`JARVIS_MOCK=0` にする。

### 5. 会話が続くか確かめる
```bash
node scripts/openclaw-check.mjs
```
同じセッションキー（会話を続けるための ID）で 3 往復し、3 往復目で最初の合言葉を覚えていれば `OK`。

### 6. 安全設定を入れる（INT-4-3）
初期値の `tools.profile: "full"` のままだと、AI が**確認なしでコマンドを実行し、ホームのファイルも読める**（2026-12-02 に実際に `find /home/...` の実行と、ホームの md の読み取りを確認）。人格の指示で禁止しても、モデルによっては守らないので、**設定で止める**:
```bash
openclaw config set tools.exec.mode deny                       # コマンドを実行しない
openclaw config set tools.fs.workspaceOnly true --strict-json  # ファイルの読み書きは workspace の中だけ
openclaw config set tools.elevated.enabled false --strict-json # 強い権限での実行を止める
openclaw config get tools                                      # exec.mode: deny などを確認
```
確認: `node scripts/openclaw-check.mjs` が `OK` のまま、`ls ~ を実行して` と頼んでも「制限されています」と返る。Gateway の再起動はいらない。
`openclaw security audit` の結果と Bonjour の停止は、INT-4-3 で追記する。

### 7. JARVIS の人格を入れる（INT-4-1）
onboard が作る workspace（`~/.openclaw/workspace`）の人格のファイルは、OpenClaw の英語のひな形のまま（英語で返事をし、名前もない）。リポジトリの `openclaw/agents/jarvis/` を入れる:
```bash
node scripts/openclaw-persona.mjs                               # SOUL.md・IDENTITY.md・AGENTS.md・USER.md を入れる
openclaw config set agents.entries.jarvis.thinkingDefault off   # 考える途中の文を返事に出さない
openclaw config set agents.entries.jarvis.reasoningDefault off
```
- 元のファイルは `~/.openclaw/jarvis-persona-backup/<日時>/` に退避される（workspace の中に置くと、AI が古いひな形を読むため外に置く）
- `BOOTSTRAP.md`（初回の自己紹介の儀式）は退避してから消す
- `USER.md` は AI が会話から好みを書き足すので、ないとき・ひな形のままのときだけ入れる。2 回目以降は書き足した内容を残す
- 人格のファイルを直したら、もう一度 `node scripts/openclaw-persona.mjs` を実行する。新しい会話から反映される（Gateway の再起動はいらない）

確認（2026-12-02・`ollama/qwen3.5:9b`）:
| 聞くこと | 期待する返事 |
|---|---|
| あなたは誰？ | 「JARVIS です。予定と締切を覚えて、毎日の計画を一緒に立てます。」 |
| 今日の予定は？ | 「タスク・予定の機能は準備中です。今は会話だけできます。」（ツールができるまで） |
| 英語で質問する | 日本語で答える |

`qwen3.5:9b` は、太字を使わない・箇条書きは 3 つまで、などの細かい指示を守りきれないことがある（Gemini で比べるのは INT-5-1）。

### Windows（WSL2）で Ollama を使うとき
Ollama は Windows 側に入れ、OpenClaw は WSL2 の Ubuntu に入れる。上の手順との違いは次のとおり。

1. Windows に Ollama を入れて起動し、モデルを取ってくる（6.6GB。GPU のメモリは 8GB 以上が目安。未検証で、確かめたのは 12GB のみ）: `ollama pull qwen3.5:9b`
2. Windows の `%USERPROFILE%\.wslconfig` に `networkingMode=mirrored`（`[wsl2]` の下）があることを確かめる。WSL2 から `curl http://127.0.0.1:11434/api/version` で返事があれば OK
3. onboard は `--auth-choice gemini-api-key` を `--auth-choice ollama` に替えて実行する:
   ```bash
   openclaw onboard --flow manual --mode local --agent-name jarvis \
     --auth-choice ollama \
     --gateway-bind loopback --gateway-port 18789 --gateway-auth token \
     --tailscale off \
     --skip-channels --skip-search --skip-skills --skip-hooks
   ```
4. onboard の答えは上の表に加えて次のとおり（Mac では聞かれなかったものを含む）:

   | 聞かれること | 答え |
   |---|---|
   | Ollama の URL（画面で聞かれるかは未確認。できた設定の値） | `http://127.0.0.1:11434`（`/v1` は付けない） |
   | モデル（画面で聞かれるかは未確認。できた設定の値） | `qwen3.5:9b` |
   | Gateway の bind address | ループバック（`127.0.0.1`） |
   | Tailscale exposure | Off |
   | Test AI access（試しの会話） | Yes（送り先は PC 内の Ollama） |

5. 手順 3 の `openclaw models set` は不要。`openclaw config set gateway.http.endpoints.chatCompletions.enabled true` だけ行い、`openclaw agents list` で `Model: ollama/qwen3.5:9b` を確認する
6. 手順 4・5 は同じ

### 起動・停止・状態
| やること | コマンド |
|---|---|
| 状態を見る | `openclaw gateway status` |
| 止める | `openclaw gateway stop --force`（バックグラウンドのサービスを止めるときは `--force` が必要） |
| 動かす | `openclaw gateway start` |
| ログ | `/tmp/openclaw/openclaw-<日付>.log` |
| ターミナルで話す | `openclaw tui` |

サインイン情報の一覧・削除（`openclaw models auth list` / `logout <ID>`）と `models status --probe` は、Gateway を止めているときしか使えない。

### うまくいかないとき
| 症状 | 原因と対処 |
|---|---|
| インストールで `EACCES: permission denied`・「openclaw binary already exists」 | 過去の `sudo npm` で `~/.npm` に root のファイルがある。`sudo chown -R "$(id -u):$(id -g)" ~/.npm` のあと入れ直す（`--force` では直らない） |
| onboard の接続テストで 429 | 選ばれたモデルが無料枠の対象外。onboard 後に `openclaw models set google/gemini-3.5-flash-lite` |
| `gemini-2.5-flash` で 404 | 新しい利用者には提供終了 |
| 400「API key not valid」 | 間違ったキーのサインイン情報が残っている。Gateway を止めて `openclaw models auth list` で探し、`openclaw models auth logout <ID>` |
| 確認スクリプトで 401 | `.env.local` のトークンが違う。`openclaw gateway auth-token --show` の値を貼り直す |
| 確認スクリプトで「トークンが空」 | `.env.local` を保存したか確かめる |
| 再起動後に Gateway が動かない | サービスは fnm の Node 24.22.2 を直接使う。その版を消したら `openclaw gateway install` で入れ直す |
| WSL2 から `127.0.0.1:11434` につながらない | Windows の Ollama が動いていないか、`.wslconfig` が `mirrored` でない。Ollama を起動し、設定を直したら Windows 側で `wsl --shutdown`（この対処は未検証） |
| WSL2 で `ollama.exe list` を実行したら更新が始まった | Ollama のアプリが起動し、新しい版があると自動で更新する。終わるまで API につながらない（数分で戻る）。状態を見るだけなら `curl http://127.0.0.1:11434/api/tags` を使う |

## 無料 AI の上限の実測（INT-3-2）
測り方: `node scripts/openclaw-check.mjs` が往復ごとに「かかった時間」と「入力・出力のトークン数」を出す。
**OpenClaw は 1 回の発言ごとに約 15K トークン（指示文・ツールの説明・会話の履歴）を AI に送る**ので、
「1 分あたりのトークン数（TPM）」の上限が小さい AI は、回数の上限より先にそちらで止まる。

| AI | 1 回あたり（実測） | 実際に話せる回数（計算） | 測った日 | メモ |
|---|---|---|---|---|
| Gemini 3.5 Flash Lite（無料枠・Mac の既定） | 入力 15.3〜15.6K・出力 64〜167 トークン、1.4〜4.0 秒 | 1 分 15 回・1 日 500 回（上限: 1 分 15 回・250K トークン・1 日 500 回） | 2026-11-05 | 内容が製品改善に使われる。ツールを使う発言は AI を複数回呼ぶので、回数はもっと減る |
| Gemini 3.8 Flash（無料枠） | 未測定 | 1 日 20 回（上限の表示） | — | 接続テストがタイムアウト。1 日の回数が少なく開発に向かない |
| Gemma 4 31B（Gemini API 無料枠） | — | **0 回**（1 回の入力 約 15K が、1 分 16K トークンの上限にほぼ届く） | 2026-11-05 | 上限の表示は 1 分 30 回・16K トークン・1 日 14,400 回。OpenClaw からは最初の 1 回目から 429 |
| Ollama `qwen3.5:9b`（Windows・RTX 4070 12GB・WSL2 の OpenClaw から） | 入力 16.3〜16.7K・出力 2〜16 トークン。読み込み前の最初の 1 回は 7.9〜12.0 秒、読み込み後は 0.4〜0.5 秒 | 回数の上限なし（速さで決まる） | 2026-11-05 | PC の外に出ない。下の補足を参照 |

Ollama の補足（2026-11-05 に測定）:
- **返事が短いときの数字。** 生成の速さは 1 秒あたり 64〜69 トークン（Ollama に直接 3 回送って測定）。300 トークンの返事なら約 4.5 秒かかる
- 読み込み後の 0.4〜0.5 秒は、同じ指示文の処理結果を再利用しているためとみている（未検証）。指示文が変わると、もっとかかる可能性がある
- ツールを使う発言は未測定（INT-5-1 で確かめる）
- 読み込める量は 32,768 トークン（OpenClaw が自動で設定）で、1 回の 16.3〜16.7K は収まる。短い返事で 1 往復あたり約 180 トークン増えた。長い会話で上限に近づいたときの動きは未確認
- `qwen3.5:9b` はすべて GPU に載る（6.6GB。読み込み後の GPU のメモリ使用量は 12GB のうち約 10GB。読み込み前で約 2.8GB）

参考: https://docs.openclaw.ai/gateway/openai-http-api
