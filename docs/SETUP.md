# 開発環境の作り方（メンバー全員）

> **Windows の人は [SETUP_WINDOWS.md](SETUP_WINDOWS.md) から始める**（WSL2 を使う）。手順 3 以降の使い方は共通。
> 以下の 0〜2 は macOS の手順。

所要時間: 30〜60 分（OpenClaw・音声の準備は担当者以外は後回しでよい）

## 0. 事前に用意するもの
- GitHub アカウント（Sota に招待してもらい、メールの招待を承認する）
- Claude Code が使えるアカウント
- Homebrew（https://brew.sh）

## 1. Node.js 24 と Claude Code
```bash
brew install fnm
fnm install 24 && fnm default 24     # ~/.zshrc に eval "$(fnm env --use-on-cd)" を追加（fnm の案内に従う）
node -v                              # v24.x
```
Claude Code:
```bash
curl -fsSL https://claude.ai/install.sh | bash
claude --version      # 見つからなければ表示された PATH の設定を ~/.zshrc に追加
```
最新の手順は https://docs.claude.com/en/docs/claude-code/overview を確認する。

## 2. リポジトリを取得してセットアップ
```bash
git clone https://github.com/SFC-Jarvis/Jarvis.git
cd Jarvis
./scripts/setup.sh
```
`setup.sh` が行うこと:
- git / gh / uv / pnpm / tmux のインストール
- 依存ライブラリのインストール
- `.env.local` の作成
- **メンバー ID（A/B/C）の選択と登録**（担当が未定なら、先に README の A・B のページを読んでチームで決める。登録済みの ID は選べない。続けて**名前**を聞かれる〈`/report` のファイル名と進捗ページに出る〉。GitHub のユーザー名と名前を書いた登録の PR が自動で作られ、Owner の Approve で確定。登録済みでも名前が仮〈「メンバーA」など〉のままなら、名前だけの PR を作れる）
- GitHub へのログイン

## 3. 開いてみる
```bash
./scripts/dev.sh --mock      # OpenClaw なしで画面を開く（http://localhost:3000）
```
ターミナルは tmux（画面を分ける道具）に切り替わり、Claude Code のウィンドウが前面に出る（正常）。
**画面の一番下のバー**に、左はウィンドウの一覧（`0:web 1:tools 2:claude`、今いるウィンドウは色付き）、その下の 2 行目に操作方法が常に出ている（幅の狭い画面でも切れない）。
- ウィンドウの切り替え: **`Ctrl-b` を押して離してから、番号のキー**（例: `Ctrl-b` → `0` で画面のログ、`Ctrl-b` → `2` で claude）。マウスでバーをクリックしても選べる
- 全部止める: `Ctrl-b` → `X`（大文字）→ `y`（tmux の外からなら `dev.sh stop`）
- 開いたまま抜ける: `Ctrl-b` → `d` ／ 戻る: `dev.sh`（`setup.sh` が登録。未登録なら `./scripts/dev.sh install`）

## 4. Claude Code で作業する
tmux の `claude` ウィンドウ（または `claude` コマンド）で:
```
/start      今の期間のタスクを始める・再開する
/done       作業の終わりに毎回（テスト→コミット→Push→Draft PR）
```
詳しくは docs/WORKFLOW.md。自分の担当の作業と読む資料は **docs/members/<自分のID>.md**。

## 5. 部品ごとの準備（必要になったら）
各担当者が、自分の部品の導入手順をここに追記する（QA-3-1）。

### 画面（apps/web）（画面: B が記入）
JARVIS の画面（真ん中の粒子の球体・字幕・右の会話の記録・入力欄）。設計は docs/design/chat-screen.md。

**追加で入れるもの**: なし（`setup.sh` で済む）。OpenClaw がなくても、モック（固定の返答）で動かせる。

**起動する**
```bash
dev.sh --mock               # いつもはこれ。OpenClaw なしで http://localhost:3000 が開く
```
画面だけを起動したいとき（リポジトリの一番上のフォルダで）:
```bash
set -a; source .env.local; set +a          # .env.local を読み込む（これを忘れるとモックにならない）
JARVIS_MOCK=1 pnpm --filter @jarvis/web dev
```
- `pnpm --filter @jarvis/web dev` だけで起動すると、リポジトリの一番上の `.env.local` が読まれない（Next.js は `apps/web/` の中しか見ない）。モックにならず、送信すると「返答を受け取れませんでした」になる
- Windows（WSL）の人も、開くのは Windows 側のブラウザでよい（http://localhost:3000）

**設定（`.env.local`）**
| 名前 | 意味 | 既定 |
|---|---|---|
| `JARVIS_MOCK` | `1` で OpenClaw なしの固定の返答。`dev.sh --mock` なら `1` になる | `1` |
| `JARVIS_MOCK_DELAY_MS` | モックの返答までの待ち時間（ミリ秒）。「考えています」の表示を確かめるため。`0` で待たない | `1500` |
| `OPENCLAW_BASE_URL`・`OPENCLAW_GATEWAY_TOKEN` | 本物の OpenClaw につなぐとき（下の「OpenClaw」の節） | — |

`.env.local` を変えたら、起動し直す（`dev.sh stop` → `dev.sh --mock`）。

**動いたことを確かめる**
1. http://localhost:3000 を開くと、真ん中で粒子の球体がゆっくり回り、下に `STANDBY` と出る
2. 「今日の予定は？」を押して Enter → 球体が速く回って `THINKING`（約 1.5 秒）→ 字幕に「（モック）「今日の予定は？」を受け取りました」→ 球体が波打って `SPEAKING` → 6 秒ほどで `STANDBY` に戻る
3. 右上の「＋」で新しい会話になり、前の会話が右の列に残る

ターミナルから確かめるとき（返答が 1 行出れば OK）:
```bash
curl -s -X POST http://127.0.0.1:3000/api/chat -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"こんにちは"}],"sessionKey":"web:test"}'
# → {"reply":"（モック）「こんにちは」を受け取りました"}
```

**テスト**
```bash
pnpm --filter @jarvis/web test     # 画面のテストだけ（ブラウザは使わない）
```

**うまくいかないとき**
| 症状 | 原因と直し方 |
|---|---|
| 送ると「返答を受け取れませんでした」 | モックになっていない（`.env.local` を読み込まずに起動した、または `JARVIS_MOCK=0`）。`dev.sh --mock` で起動し直す。本物の OpenClaw を使うときは `dev.sh status` で OpenClaw が起動中か見る。原因はブラウザの開発者ツールのコンソールに出る |
| 球体が出ない（リングだけ見える） | ブラウザのハードウェアアクセラレーション（グラフィック処理を GPU に任せる設定）が切れている。Chrome なら 設定 → システム →「グラフィック アクセラレーションが使用可能な場合は使用する」をオン |
| 球体が止まっている | PC の「動きを減らす」設定がオンだと、わざと止めて表示する（仕様）。macOS: システム設定 → アクセシビリティ → ディスプレイ →「視差効果を減らす」、Windows: 設定 → アクセシビリティ → 視覚効果 →「アニメーション効果」 |
| `Another next dev server is already running.` と出る | 画面はすでに別のところ（`dev.sh` の tmux など）で動いている。表示された URL をそのまま開けばよい。起動し直したいときは `dev.sh stop` で止めてから起動する |
| `Port 3000 is in use` と出る | 別の `dev.sh` か画面が動いている。`dev.sh stop` で止める。止まらなければ `lsof -iTCP:3000 -sTCP:LISTEN` で動いているものを確かめる |

### OpenClaw（統合: C が記入）
画面や音声を本物の AI とつなぐときに必要（それまでは `--mock` で開発できる）。所要時間 20〜30 分。
詳しい手順・画面での答え方・うまくいかないときは **[openclaw/README.md](../openclaw/README.md)**。
AI は Gemini の API が基本（Mac・Windows とも）。Ollama を選ぶときは、下の「Ollama」の節に従う（Gemini のキーはいらない）。

**先に確かめる**: `node -v` が **v24.22.1 以上**（OpenClaw の条件）。古ければ `fnm install 24 && fnm default 24` でそろえる。

基本の流れ（コマンドはすべてリポジトリの一番上のフォルダで実行する）:

1. 自分の Google アカウントで Gemini の API キーを作る（https://aistudio.google.com/apikey。共通のキーは使わない）。無料枠では、送った内容が Google の製品改善に使われることがある（docs/PROJECT.md「AI の使い方」）
2. `curl -fsSL https://openclaw.ai/install.sh | bash` でインストールし、`openclaw --version` で確かめる
3. README の手順 2 のコマンドで `openclaw onboard`（待ち受けは 127.0.0.1・認証は token・エージェントは `jarvis` 1 つ）。キーはここで貼る
4. `openclaw models set google/gemini-3.5-flash-lite` と `openclaw config set gateway.http.endpoints.chatCompletions.enabled true`
5. **キーを OS の保管庫に移す**: `node scripts/gemini-key.mjs migrate`（Gateway が 1 回だけ再起動する）→ `node scripts/gemini-key.mjs status` で「OS の保管庫（…）: キーあり」と「OpenClaw の参照: 設定済み」を確かめる。キーを替えるときは `node scripts/gemini-key.mjs set`
6. **自分のターミナルで** `openclaw gateway auth-token --show` を実行し、表示された値を `.env.local` の `OPENCLAW_GATEWAY_TOKEN=` に貼り、`JARVIS_MOCK=0` にする（Claude Code からは表示されない作り）
7. `node scripts/openclaw-setup.mjs` で、安全設定・JARVIS の人格・タスクと予定のツール（MCP）の登録をまとめて入れる。`入れた設定 …` か `安全設定はそろっています` と出れば OK。**`/start` と `/sync` が毎回自動で実行する**ので、2 回目からは何もしなくてよい
8. `node scripts/openclaw-check.mjs` で `OK` が出れば会話はつながっている（3 往復して話が続くかを確かめる）
9. `dev.sh`（`--mock` を付けない）で開き、画面で「今日の予定は？」と聞く。予定の一覧で答えればツールも動いている。**ツールは dev.sh の tools のウィンドウ（127.0.0.1:8700）が動いている間だけ使える**

- キーは画面からも貼れる。AI がつながっていないと、画面が自動で案内（キーの入力と Ollama のつなぎ方）を出す。初めてキーを作る人は、画像つきの手順書（docs/guides/gemini-api-key.md。画面のヘッダーの手順書のボタンからも開ける）を見る
- トークンと API キーは、チャット・PR・スクリーンショットに出さない。`.env.local` は Claude にも読ませない

### Ollama（統合: C が記入・選ぶ人だけ）
PC の中の AI を使いたい人だけ（GPU のメモリ 8GB 以上が目安）。Windows（WSL2）は Windows 側にアプリ版を入れ、WSL2 の OpenClaw から `http://127.0.0.1:11434` でつなぐ（RTX 4070 で確認）。
1. Ollama を入れてモデルを取る:
   ```bash
   brew install ollama        # Mac。Windows は https://ollama.com からアプリ版を入れる
   ollama serve               # アプリ版なら起動するだけ
   ollama pull qwen3.5:9b     # 使うモデル（6.6GB）。WSL2 からは README の API での取り方を使う
   curl http://127.0.0.1:11434/api/tags   # qwen3.5:9b が出れば OK（WSL2 からも確かめる）
   ```
2. **モデルが出ることを確かめてから** OpenClaw をつなぐ。README の「Windows（WSL2）で Ollama を使うとき」の手順 4〜7（onboard を `--auth-choice ollama` で行う。Mac も同じ）。モデルがないまま onboard すると、入っていない別のモデル（`gemma4` など）が設定され、`openclaw models list` に「not present」の警告が出る
3. 上の「OpenClaw」の手順 6〜9 は同じ（手順 4・5 は不要）
4. Gemini と両方つないだときは `openclaw models set ollama/qwen3.5:9b`（または `google/gemini-3.5-flash-lite`）で使う方を選ぶ

### AivisSpeech（音声: A が記入）
読み上げのエンジン。GUI のアプリは不要で、エンジンだけを入れる（Mac・2026-12-02 確認）。
1. https://github.com/Aivis-Project/AivisSpeech-Engine/releases から自分の OS のファイルを取る
   （Mac の Apple Silicon は `AivisSpeech-Engine-macOS-arm64-<版>.7z.001`、約 210MB。Windows の人は WSL ではなく Windows 版を入れてよい）
2. 展開する: `brew install sevenzip` → `7zz x AivisSpeech-Engine-macOS-arm64-<版>.7z.001 -o ~/AivisSpeech-Engine`（リポジトリの中に置かない）
3. 起動する: `~/AivisSpeech-Engine/macOS-arm64/run --host 127.0.0.1 --port 10101`
   - 初回は言語モデルなどを取ってくるので数分かかる。`curl http://127.0.0.1:10101/version` で版が出れば起動済み
4. 声: 最初から入っている「まお（ノーマル）」を使う（`.env.local` の `AIVIS_SPEAKER=888753760`）。一覧は `curl http://127.0.0.1:10101/speakers`

### 音声サービスの依存（音声: A が記入）
```bash
cd services/voice && uv sync --extra runtime   # faster-whisper・FastAPI など
uv run --extra runtime python -m jarvis_voice  # または ./scripts/dev.sh --voice
```
- 文字起こしのモデル（Whisper `small`、約 500MB）は初回に Hugging Face から自動で取ってくる
- 起動したら http://127.0.0.1:8710/ で、マイクで 1 往復話せるか確かめる（詳しくは services/voice/README.md）
- OpenClaw をまだ入れていないときは `.env.local` に `VOICE_LLM=ollama` を書くと、PC 内の Ollama で返答する

## うまくいかないとき
- `./scripts/dev.sh status` で周辺サービスの状態を見る
- 本物の AI につないだときのよくある症状:

  | 症状 | 原因と直し方 |
  |---|---|
  | 「今日の予定は？」に、予定を見ずに答える | tools が動いていないか、ツールが登録されていない。`dev.sh` の tools のウィンドウを見る。`node scripts/openclaw-setup.mjs --check` で足りない設定を確かめる |
  | Gemini で 401・「No API key」 | 保管庫にキーがない。`node scripts/gemini-key.mjs status` → `set` |
  | Gemini で 429・「quota」「rate_limit」 | 無料枠の上限（1 分あたりの回数・トークン数、1 日あたりの回数）。1 分ほど待つ。1 日の上限は太平洋時間の 0 時（日本時間 17 時、夏時間は 16 時）に戻る |
  | `openclaw-check` がトークンの誤り（401・403）で止まる | `.env.local` のトークンが古い（onboard をやり直すと変わる）。手順 6 をもう一度 |
  | OpenClaw のコマンドが Node.js の版が古いと言って止まる | `node -v` を見て、v24.22.1 より古ければ `fnm install 24 && fnm default 24` |

- `pnpm check` で CI と同じチェックを手元で実行できる
- 解決したら、その方法をこのファイルに追記する
