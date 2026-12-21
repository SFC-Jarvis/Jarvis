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
- タスク・予定ツール（MCP）: `http://127.0.0.1:8700/mcp/`。`node scripts/openclaw-setup.mjs` が `mcp.servers.jarvis` に登録する（INT-5-1）

## 導入手順（OpenClaw 2026.10.10・macOS と WSL2 で確認）
所要時間: 20〜30 分。先に Node.js 24.22.1 以上（`node -v`）と、使う AI の API キーを用意する。
**AI は Gemini の API が基本**（Mac・Windows とも。docs/PROJECT.md「AI の使い方」）。キーは**各自が自分の Google アカウントで**作る（https://aistudio.google.com/apikey。共通のキーは配らない）。無料枠は送った内容が製品改善に使われるので、試しの会話だけにする。
キーの取り方は、初めての人向けの画像つきの手順書（docs/guides/gemini-api-key.md）にある。キーは JARVIS の画面に貼れば、OS の保管庫に入る（INT-5-2）。画面を使わないときは、下の「Gemini のキーの保管」の手順で行う。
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
| Gemini の API キー | 貼る（ここでは平文で保存される。手順 3 で OS の保管庫に移す） |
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
node ~/Jarvis/scripts/gemini-key.mjs migrate   # onboard で貼ったキーを OS の保管庫に移す（Gateway が 1 回だけ再起動する）
node ~/Jarvis/scripts/gemini-key.mjs status    # 「キーあり／なし／設定済み」を確認
```
キーの保管のしくみは、下の「Gemini のキーの保管（INT-5-2）」。
他の設定が `openclaw.example.json5` と同じかは `openclaw config get gateway` で確かめる（トークンは伏せ字で出る）。

### 4. トークンを .env.local に書く
```bash
openclaw gateway auth-token --show   # 本物のトークン（config get の大文字の値は伏せ字で、トークンではない）
```
表示された値を `.env.local` の `OPENCLAW_GATEWAY_TOKEN=` に貼り、`JARVIS_MOCK=0` にする。
**このコマンドは自分のターミナルで実行する。** Claude Code などから実行すると `Refusing to print the Gateway token outside an interactive terminal.` と出て表示されない（トークンを AI に見せないための作り）。

### 5. 会話が続くか確かめる
```bash
node scripts/openclaw-check.mjs
```
同じセッションキー（会話を続けるための ID）で 3 往復し、3 往復目で最初の合言葉を覚えていれば `OK`。

### 6・7 をまとめて入れる（自動）
手順 6（安全設定）と 7（人格）、タスク・予定ツールの登録と Gemini 向けの設定（下の「ツールの登録と、API と Ollama の比較」）は、`node scripts/openclaw-setup.mjs` が足りない分だけまとめて入れる。**`/start` と `/sync` のたびに自動で実行される**ので、ふだんは何もしなくてよい。
- 何度実行しても同じ結果になる。そろっていれば「安全設定はそろっています」と出るだけ
- 変える前に確かめたいときは `node scripts/openclaw-setup.mjs --check`（書き込まない）
- OpenClaw が入っていない PC では何もしない。jarvis エージェントがない（onboard で `--agent-name jarvis` を付け忘れた）ときは注意を出し、エージェントの設定だけ飛ばす
- 下の 6・7 は、スクリプトが行っていることの説明と、手で入れるときの手順

### 6. 安全設定を入れる（INT-4-3）
初期値の `tools.profile: "full"` のままだと、AI が**確認なしでコマンドを実行し、ホームのファイルも読める**（2026-12-02 に実際に `find /home/...` の実行と、ホームの md の読み取りを確認）。人格の指示で禁止しても、モデルによっては守らないので、**設定で止める**:
```bash
# AI が使える道具を絞る
openclaw config set tools.exec.mode deny                       # コマンドを実行しない
openclaw config set tools.fs.workspaceOnly true --strict-json  # ファイルの読み書きは workspace の中だけ
openclaw config set tools.elevated.enabled false --strict-json # 強い権限での実行を止める
openclaw config set tools.deny '["group:web","browser","group:messaging","group:ui","group:nodes","group:automation","write","edit","apply_patch"]' --strict-json  # Web・ブラウザ・メッセージ送信・画面の部品・端末の操作・自動実行・ファイルを書く道具を止める
openclaw config set browser.enabled false --strict-json        # ブラウザの操作の仕組み自体を止める（再起動が必要）
# 同じネットワークに PC の存在を知らせない（Bonjour / mDNS）
openclaw config set discovery.mdns.mode off
openclaw config set plugins.entries.bonjour.enabled false --strict-json
# AI が 30 分ごとに自分で動く Heartbeat を止める（先回りは JARVIS のコードで行う）
# OpenClaw 2026.10 まで:
openclaw config set agents.entries.jarvis.heartbeat.every 0m
# OpenClaw 2026.11 以降（heartbeat の設定はなく、入れると「Unrecognized key」で拒否される）:
#   openclaw automations list --all で「Proactive check (jarvis)」などの ID を見て、有効なものをすべて止める
#   openclaw automations disable <ID>

openclaw gateway restart                                       # browser.enabled を反映する
openclaw security audit                                        # 0 critical を確認
```
- 確かめ方: `node scripts/openclaw-check.mjs` が `OK` のまま、次の 3 つを頼んでも断られる
  - 「`ls ~` を実行して」→ 制限されていると答える
  - 「ホームの〇〇.md を読んで」→ 読めないと答える
  - 「https://example.com を開いて」→ 読み取れないと答える
  - 「図示して」→ 画像のファイルや `[embed]`・`MESSAGE:` ではなく、返事の中の mermaid か表で答える（2026-12-03 に、止める前は `message` の道具で workspace の SVG を送ろうとし、`MESSAGE:webchat,...[embed ...]` の文字が画面に出た。`qwen3.5:9b` では、そのあとも図を workspace のファイルに保存して返事に書かないことがあったので、ファイルを書く道具も止めた）
- `openclaw automations list --all` で `Heartbeat (jarvis)` が `disabled` になる（`openclaw automations disable` は「system-owned」で拒否されるので、上の設定で止める）。2026.11 以降は `Proactive check (jarvis)`（と、onboard の名残の `Proactive check (main)`）が `disabled` になる。`node scripts/openclaw-setup.mjs` が版を見分けて自動で行う（2026-12-09、B の報告で直した）
- `Memory Dreaming`（毎日 3 時に記憶を整理する）は使わない。JARVIS の記憶は OpenClaw の記憶ではなく JARVIS のツールに置くため（下の「記憶（INT-6-2）」）。AI が workspace にメモを書かないので、整理するものもない

**`openclaw security audit` の結果**（2026-12-02・OpenClaw 2026.10.10・`ollama/qwen3.5:9b`）
| | 設定の前 | 設定の後 |
|---|---|---|
| 件数 | 1 critical・1 warn・2 info | **0 critical**・1 warn・3 info |
| critical `models.small_params` | 小さいモデル（9B）に Web を読む道具（web_fetch・browser）が使える。外の文章に仕込まれた指示に弱い | Web の道具なし（ok） |
| warn `gateway.trusted_proxies_missing` | リバースプロキシの設定がない | 同じ。127.0.0.1 だけで待ち受け、プロキシも使わないので対応しない |
| info `session_key_override_enabled` | `x-openclaw-session-key` で会話を選べる | 同じ。contracts/openclaw.md の決め方で使うので残す。トークンを持つ人は信頼する前提 |

初期値で見つかったこと（設定の前）:
- `tools.profile: "full"` で、`tools.exec` は未設定。AI が確認なしで `find /home/...` を実行し、ホームの md を読んで返事に使った
- `discovery.mdns.mode` は未設定（既定は `minimal` で、同じネットワークに知らせる）
- Heartbeat (jarvis) は有効（届け先がないので、今は毎回飛ばされている）
- 監査が勧める `agents.defaults.sandbox.mode="all"`（道具を隔離した環境で動かす）は、Docker などが必要なので MVP では入れない。道具そのものを止めて対応する
- mDNS は設定で止めたが、UDP 5353 番は設定の前から見えておらず、通知が実際に止まったかはパケットの単位では確かめていない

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
| 今日の予定は？ | ツール（list_events）で調べて答える（INT-5-1。tools が止まっているときは「つながりません」と答える） |
| 英語で質問する | 日本語で答える |

`qwen3.5:9b` は、太字を使わない・箇条書きは 3 つまで、などの細かい指示を守りきれないことがある（Gemini で比べるのは INT-5-1）。

### Windows（WSL2）で Ollama を使うとき
Ollama は Windows 側に入れ、OpenClaw は WSL2 の Ubuntu に入れる。上の手順との違いは次のとおり。

1. Windows に Ollama を入れて起動し、モデルを取ってくる（6.6GB。GPU のメモリは 8GB 以上が目安。未検証で、確かめたのは 12GB のみ）
   - WSL2 から取るときは、API を使う（WSL2 から `ollama.exe` を実行すると、アプリの自動更新が始まることがあるため）:
     `curl -X POST http://127.0.0.1:11434/api/pull -d '{"model":"qwen3.5:9b"}'`
   - Windows の PowerShell なら `ollama pull qwen3.5:9b` でもよい
2. Windows の `%USERPROFILE%\.wslconfig` に `networkingMode=mirrored`（`[wsl2]` の下）があることを確かめる。WSL2 から `curl http://127.0.0.1:11434/api/version` で返事があれば OK
3. **モデルを取り終えたことを確かめてから onboard する。** `curl http://127.0.0.1:11434/api/tags` に `qwen3.5:9b` が出ていること
   - モデルがない（`{"models":[]}`）まま onboard すると、Ollama に入っていない別のモデル（例: `gemma4`）が設定されてしまう（B の PC・OpenClaw 2026.11.13 で確認）
4. onboard は `--auth-choice gemini-api-key` を `--auth-choice ollama` に替えて実行する。`--agent-name jarvis` を忘れると、エージェントが `main` になる:
   ```bash
   openclaw onboard --flow manual --mode local --agent-name jarvis \
     --auth-choice ollama \
     --gateway-bind loopback --gateway-port 18789 --gateway-auth token \
     --tailscale off \
     --skip-channels --skip-search --skip-skills --skip-hooks
   ```
5. onboard の答えは上の表に加えて次のとおり（Mac では聞かれなかったものを含む。OpenClaw 2026.11.13 で増えた質問は B の PC で確認）:

   | 聞かれること | 答え |
   |---|---|
   | 個人用の前提の確認（`personal-by-default ... Continue?`） | Yes |
   | **Ollama mode**（Cloud + Local / Local only） | **Local only**（既定は Cloud + Local。そのまま Enter するとクラウドの AI の経路が有効になる） |
   | Ollama base URL | 既定の `http://127.0.0.1:11434` のまま Enter（`/v1` は付けない） |
   | モデル（画面で聞かれるかは未確認。できた設定の値） | `qwen3.5:9b` |
   | Gateway の bind address | ループバック（`127.0.0.1`） |
   | Tailscale exposure | Off |
   | Test AI access（試しの会話） | Yes（送り先は PC 内の Ollama） |
   | `Set up memory embeddings?`（Yes / No の 2 択の版） | No |
   | `Install optional plugins` | 「Skip for now」を**スペースで選んでから** Enter（何も選ばずに Enter すると `Please select at least one option.`） |
   | 2 回目の onboard の `Gateway service already installed` | Restart |

6. 手順 3 の `openclaw models set` は不要。`openclaw config set gateway.http.endpoints.chatCompletions.enabled true` だけ行い、`openclaw agents list` で `jarvis (default)` と `Model: ollama/qwen3.5:9b` を確認する
7. 手順 4・5 は同じ

**onboard をやり直すとき**（モデルやエージェント名を間違えたとき）:
```bash
openclaw gateway stop --force   # 先に止める（動いたままだと --reset が「Cannot remove OpenClaw state ...」で失敗する）
openclaw onboard ...（上と同じオプション） --reset --reset-scope config+creds+sessions   # 前の設定を残さない
```
トークンは作り直しになるので、手順 4 をもう一度行う。

### 起動・停止・状態
| やること | コマンド |
|---|---|
| 状態を見る | `openclaw gateway status` |
| 止める | `openclaw gateway stop --force`（バックグラウンドのサービスを止めるときは `--force` が必要） |
| 動かす | `openclaw gateway start` |
| ログ | `/tmp/openclaw/openclaw-<日付>.log`（2026.11.13 以降は `~/.openclaw/logs/openclaw-<日付>.log`） |
| ターミナルで話す | `openclaw tui` |

サインイン情報の一覧・削除（`openclaw models auth list` / `logout <ID>`）と `models status --probe` は、Gateway を止めているときしか使えない。

### うまくいかないとき
| 症状 | 原因と対処 |
|---|---|
| インストールで `EACCES: permission denied`・「openclaw binary already exists」 | 過去の `sudo npm` で `~/.npm` に root のファイルがある。`sudo chown -R "$(id -u):$(id -g)" ~/.npm` のあと入れ直す（`--force` では直らない） |
| onboard の接続テストで 429 | 選ばれたモデルが無料枠の対象外。onboard 後に `openclaw models set google/gemini-3.5-flash-lite` |
| `gemini-2.5-flash` で 404 | 新しい利用者には提供終了 |
| 400「API key not valid」 | キーが間違っている。`node scripts/gemini-key.mjs set` で貼り直す（Gateway は止めなくてよい） |
| Gemini で 401・「No API key」 | OS の保管庫にキーがないか、読めない。`node scripts/gemini-key.mjs status` で確かめ、`set` で入れる |
| `secrets audit` に `REF_SHADOWED`（google） | 平文のキーが残っていて、保管庫より優先されている。`node scripts/gemini-key.mjs migrate` |
| Node.js の版を上げたら Gemini が使えなくなった | 保管庫から読むコマンドに Node の実体のパスを書いている。`node scripts/gemini-key.mjs set` をもう一度実行する |
| 確認スクリプトで 401 | `.env.local` のトークンが違う。`openclaw gateway auth-token --show` の値を貼り直す |
| 確認スクリプトで「トークンが空」 | `.env.local` を保存したか確かめる |
| 再起動後に Gateway が動かない | サービスは fnm の Node 24.22.2 を直接使う。その版を消したら `openclaw gateway install` で入れ直す |
| WSL2 から `127.0.0.1:11434` につながらない | Windows の Ollama が動いていないか、`.wslconfig` が `mirrored` でない。Ollama を起動し、設定を直したら Windows 側で `wsl --shutdown`（この対処は未検証） |
| `curl http://127.0.0.1:11434/api/tags` が `{"models":[]}` | つながってはいる（`/api/version` が返る）。モデルがないだけ。手順「Windows（WSL2）で Ollama を使うとき」の 1 でモデルを取る |
| onboard の途中で `Ollama could not be reached at Ollama base URL.` と出て終わった | 原因不明（B の PC・2026.11.13。直後の curl は成功し、Ollama に問い合わせが届いていなかった）。`--reset` を付けずに onboard をもう一度実行する |
| エージェントが `main` になっている（`openclaw agents list`） | onboard で `--agent-name jarvis` を付け忘れた。上の「onboard をやり直すとき」 |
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

## ツールの登録と、API と Ollama の比較（INT-5-1）
タスク・予定ツール（MCP）を OpenClaw に登録し、AI が正しく使えるかを、日本語の依頼 10 問で比べた（2026-12-21 に聞き違いの問を足して 11 問。2026-12-08・OpenClaw 2026.10.10・Windows の RTX 4070 と WSL2）。

### 測り方
```bash
# dev.sh の tools のウィンドウを Ctrl-C で止めてから（評価が一時的な DB で 8700 番に tools を起動する）
node scripts/openclaw-tool-eval.mjs --label ollama/qwen3.5:9b
node scripts/openclaw-tool-eval.mjs --label google/gemini-3.5-flash-lite --gap 8   # 無料枠の 1 分の上限に当たらないよう 8 秒空ける
node scripts/openclaw-tool-eval.mjs --label test --cases today-events,add-task     # 一部の問だけ
```
- 10 問: 予定・締切を聞く 3 問、追加 3 問（タスク・時刻つきの予定・終日の予定）、完了 1 問、削除 1 問、予定のない日 1 問、雑談 1 問（DB を変えないか）
- 正解は、返事の印象ではなく **DB の変化**と、**返事に正しい名前・日付が入っているか**で決める。AI が確かめてきたら「はい」を 1 回だけ送る
- 変更は承認待ちになる（DT-6-1）。評価は返事のたびに、利用者の代わりに承認 API（`POST /approvals/{id}/approve`）で全部承認してから DB を見る。承認待ちを作った返事で「追加しました」などと言ったら不正解（承認の前の偽り）
- 本物のデータには触れない（テスト用データを入れた一時的な DB）。秒は OpenClaw の返事を待った時間の合計

### 結果
| AI と設定 | 正解（回ごと） | 1 問の平均 | メモ |
|---|---|---|---|
| Gemini 3.5 Flash Lite・初期設定（code mode） | 8・10 / 10 | 49 秒・42 秒 | 1 問で AI を 8 回ほど呼ぶ。失敗は「ツールにつながりません」 |
| **Gemini 3.5 Flash Lite・改善後** | **10・10 / 10** | **17 秒・9 秒** | 1 回に送る量は 約 4,700 トークン（改善前 約 11,600） |
| Ollama qwen3.5:9b・初期設定 | 9・8・6・8 / 10 | 5〜7 秒 | 2 回目は判定の誤り（「12 月 11 日」の空白）を直した数 |
| **Ollama qwen3.5:9b・改善後** | **8・9 / 10** | **3 秒**（読み込み前の最初の 1 問は 148 秒） | |

**分かったこと**
- **小さいモデル（qwen3.5:9b）は、ツールを呼ばずに「完了にしました」「追加しました」と答えることがある**（初期設定の 40 問中 5 回、改善後の 20 問中 2 回）。改善後の Gemini は 20 問で 0 回。変更の結果は AI の文ではなく、ツールが返した結果（summary）で画面と声に出すのが安全（DT-6-1 の承認カード、INT-8-1 の根拠）
- **AI は曜日の計算を間違える**（Gemini も Ollama も「今週の金曜」を土曜の日付にした）。今日から 14 日の早見表を返すツール `get_today` を足した。以後の 40 問で曜日の誤りはない
- **Gemini の遅さの原因は code mode。** OpenClaw は `gemini-3.5-flash-lite` を「code mode 向き」として扱い、既定（`tools.codeMode` が auto）では、AI がツールを直接呼ばずに、ツールを呼ぶプログラムを書く。MCP のツールの呼び方（`MCP.jarvis.listEvents({...})`）を AI が当てられず、手探りで何度も呼んで 1 問 40〜80 秒かかった。Ollama のモデルは対象外なので速かった
- **Gemini の無料枠の上限**: 改善前の評価（1 問 8 回ほど呼ぶ）を続けたあと、`429 RESOURCE_EXHAUSTED` で止まり、OpenClaw が Google をしばらく休ませた（cooldown）。数分で戻ったので、1 分あたりの上限とみている。ふだんの会話では当たりにくいが、続けて試すときは間を空ける
- Gemini は「こんにちは」だけでも 1 回 15〜20 秒かかることがある（無料枠の速さ。設定では縮められなかった）

### 改善した設定（`node scripts/openclaw-setup.mjs` が自動で入れる）
| 設定 | 値 | 理由 |
|---|---|---|
| `agents.entries.jarvis.tools.codeMode` | `false` | Gemini でもツールを直接呼ぶ |
| `tools.toolSearch` | `false` | code mode を止めると、代わりにツールを検索する仕組みが入るため（全体にしか置けない） |
| `agents.entries.jarvis.tools.allow` | `["read", "bundle-mcp"]` | 道具を jarvis の MCP と read に絞り、毎回送る量を減らす。`tools.deny` が優先されるので安全設定は緩まない。`jarvis__*` と書くと MCP のツールが見えなくなった |
| `agents.entries.jarvis.skills` | `[]` | スキルの一覧（約 7,500 字）を送らない |

- どれも Gateway の再起動はいらない（設定を書くと次の会話から効く）
- 道具を絞ったので、記憶の検索（memory_search）なども使えない。記憶は JARVIS のツールで行う（下の「記憶（INT-6-2）」）
- 人格の AGENTS.md に、言われたことごとに使うツールの表と、「曜日は get_today で確かめる」「削除は 1 文で確かめてから」を書いた

### Gemini のキーの保管（INT-5-2）
キーは `.env.local` にも OpenClaw の設定にも書かない。**OS の保管庫**（パスワードを暗号化して守る OS の機能）に入れる。
OpenClaw には「キーの取ってき方」（SecretRef＝秘密情報の参照）だけを書く。

| OS | 保管庫 |
|---|---|
| macOS | キーチェーン（`security`） |
| WSL2 | Windows の資格情報マネージャー（PowerShell から） |
| Linux | libsecret（`secret-tool`） |

```bash
node scripts/gemini-key.mjs set       # キーを貼る（画面に出ない）→ 保管庫に入れる → OpenClaw に読み直させる
node scripts/gemini-key.mjs migrate   # paste-api-key・onboard で平文で保存したキーを保管庫に移す（1 回だけ）
node scripts/gemini-key.mjs status    # 保管庫・平文・設定の状態（キーは出さない）
openclaw models set google/gemini-3.5-flash-lite   # Ollama に戻すなら ollama/qwen3.5:9b
```
- **`set` は Gateway を止めない。** `openclaw secrets reload` で、動いたまま新しいキーに替わる
- `migrate` だけは Gateway を 1 回だけ自動で再起動する。平文の保存は保管庫より優先されるので消す必要があり、その操作は Gateway を止めないとできないため
- OpenClaw は起動時と reload のときに、`~/.local/share/jarvis/gemini-key.mjs`（macOS は `~/Library/Application Support/JARVIS/`）を呼んでキーを受け取る。リポジトリの外に写すので、ブランチを切り替えても読める
- キーはコマンドの引数に入れず標準入力で渡す。画面・ログには出さない
- 確かめ方: `openclaw secrets audit --check` に google のキーの `PLAINTEXT_FOUND`・`REF_SHADOWED` が出なければよい（Gateway のトークンの平文は残る。.env.local と同じ扱い）
キーを作る画像つきの手順は docs/guides/gemini-api-key.md（INT-5-2）。

参考: https://docs.openclaw.ai/gateway/openai-http-api

## 声の聞き違いと承認待ちの重なり（INT-6-1）
2026-12-21 に、音声サービス（#51・Whisper small）から声で頼んだところ、文字起こしに誤りが出た（「明後日までに統計の課題」→「朝ってまでに統計の辛い」、「消して」→「決して」）。AI は「辛い」→「課題」、「決して」→「消して」は正しく直したが、**「朝って」を「明日」と読み、締切が 1 日ずれた承認待ちを作った**。

- 人格（AGENTS.md「声の聞き違い」）: 名前は推し量ってよく、推し量ったことを返事で言う。**日付・時刻の言葉が聞き違いらしいときは推し量らず、候補の日付を付けて聞き返す**
- 評価に聞き違いの問（`misheard`:「朝ってまでに心理学の辛いを追加して」）を足し、11 問にした。あわせて、1 回の返事で承認待ちが 2 件以上できたら不正解にした（カードを 2 回押して二重に変わるのを防ぐ）
- 結果（Gemini 3.5 Flash Lite）: 「推し量って言う」だけの指示では、1 回目に明日（12月22日）の承認待ちを作り不正解（10 / 11）。日付は聞き返す指示にして **11 / 11**（`misheard` は「『朝って』は、あさって（12月23日）のことですか？」と聞き返し、答えの後に 1 件だけ作った）
- 言い直したときに、前の承認待ちが残る（AI は取り消せない）。人格では「前の案は却下してください」と添えさせ、画面での見せ方（古い案をまとめる・新しい案だけ出す）は WEB-6-1 で決める

## 記憶（INT-6-2）
**OpenClaw の標準の記憶は使わず、JARVIS のツール（remember・recall・forget）で覚える。** 2026-12-21 に OpenClaw 2026.10.10 で調べた結果:

| 標準の記憶の仕組み | 結果 | 理由 |
|---|---|---|
| ファイルに書いて覚える（`MEMORY.md`・`memory/*.md`） | 使えない | ファイルを書く道具（write・edit）を安全設定で止めている（INT-4-3）。緩めない |
| 会話をまたいで思い出す（`memory.search.rememberAcrossConversations` と Active Memory） | 働かない | 対象は OpenClaw 自身の Web チャット（`webchat`）とメッセージのチャネルの会話だけ。HTTP の口（OpenAI 互換 API）の会話は、ログに `recall skipped reason=session-ineligible` と出て、毎回飛ばされる（OpenClaw のコードの `isEligibleInteractiveSession`。設定では変えられない） |
| 会話の記録を検索する（`memory.search.experimental.sessionMemory`・`sources: ["memory","sessions"]`） | 見つからない | HTTP の口の会話は索引に入らなかった（`openclaw memory search` で、話した言葉そのものでも 0 件） |
| 会話の抜き書きを保存するフック（session-memory） | 保存されない | HTTP の口で送った `/reset` は、命令ではなく普通の文として扱われる |

- 試した設定はすべて元に戻した（`openclaw-setup.mjs` にも入れていない）。Active Memory を有効にすると、思い出す前に AI をもう 1 回呼ぶ（Gemini の無料枠を使う）
- 画面と声を OpenClaw の Web チャットの通信（WebSocket）に替えれば標準の記憶が働く見込みだが、contracts/ と A・B の作業が大きく変わるので、今学期はしない
- JARVIS のツールにしたことで、記憶は会話のエンジンを替えても残る（docs/PROJECT.md「JARVIS を作る意味」）
- 確かめ方: 画面の別々の会話（セッションキーを変える）で、1 つ目で「ゼミの発表のテーマは〇〇に決まりました。覚えておいて」、2 つ目で「前に話したゼミの発表のテーマ、覚えてる？」と聞く。2026-12-21 に Gemini で、AI が `recall`（「ゼミ 発表 テーマ」）を呼んで正しく答えた
- 覚えたメモの一覧と削除: `curl http://127.0.0.1:8700/memories` ／ `curl -X DELETE http://127.0.0.1:8700/memories/<id>`（画面は後で作る）
- `node scripts/openclaw-check.mjs` の確認の文は「覚えておいて」と言わない（言うと、確認のたびにメモが保存されるため）
