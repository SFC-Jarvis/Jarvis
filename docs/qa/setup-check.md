# 手順書だけで環境を作れるかの確認（QA-5-2）

手順書（docs/SETUP.md・docs/SETUP_WINDOWS.md・openclaw/README.md）**だけ**を見て、JARVIS の開発環境を作れるかを確かめる。
確かめる人は、手順書を書いていない人（第5回は A・QA-5-3）。詰まったら、手順書の外の知識で進めずに、その場所と表示をメモする。
所要時間の目安: 60〜90 分（OpenClaw まで）。

## 進め方
- 新しく始める人は手順の最初から。すでに環境がある人は、最新の main を取ってきて（`/start` か `git switch main && git pull`）、**OpenClaw の節から**確かめる
- 各行の結果に「OK」か「詰まった（どこで・何が出たか）」を書く。トークン・API キー・個人のデータは書かない
- 終わったら、このファイルの「結果」を埋めた PR を出すか、C にチャットで伝える（C が手順書を直す）

## 確認表
| # | 手順書の場所 | 確かめること | 結果 |
|---|---|---|---|
| 1 | SETUP.md 1 ／ SETUP_WINDOWS.md 5 | `node -v` が v24.22.1 以上、`claude --version` が出る | |
| 2 | SETUP.md 2 ／ SETUP_WINDOWS.md 6 | `./scripts/setup.sh` が「完了」まで進む | |
| 3 | SETUP.md 3 | `dev.sh --mock` で画面が開き、「今日の予定は？」にモックの返答が出る | |
| 4 | SETUP.md「OpenClaw」1 | 自分の Google アカウントで Gemini の API キーを作れた | |
| 5 | 同 2・3 | `openclaw --version` が出る。onboard が終わる（エージェントは `jarvis`） | |
| 6 | 同 4 | `openclaw agents list` に `jarvis (default)` と `google/gemini-3.5-flash-lite` | |
| 7 | 同 5 | `node scripts/gemini-key.mjs status` が「キーあり」「設定済み」 | |
| 8 | 同 6 | `.env.local` にトークンを貼り、`JARVIS_MOCK=0` にした | |
| 9 | 同 7 | `node scripts/openclaw-setup.mjs` が「入れた設定 …」か「安全設定はそろっています」 | |
| 10 | 同 8 | `node scripts/openclaw-check.mjs` が `OK` | |
| 11 | 同 9 | `dev.sh`（`--mock` なし）の画面で「今日の予定は？」に、予定を見て答える | |
| 12 | 全体 | 手順書の外で調べたこと・人に聞いたことがない | |

（Ollama を使う人だけ）
| # | 手順書の場所 | 確かめること | 結果 |
|---|---|---|---|
| O1 | SETUP.md「Ollama」1 | `curl http://127.0.0.1:11434/api/tags` に `qwen3.5:9b` が出る | |
| O2 | 同 2 | onboard 後の `openclaw models list` に「not present」の警告が出ない | |

## 結果
- 確かめた日・人・PC（OS）:
- かかった時間:
- 詰まった所と、手順書の直し:

## これまでの確認
- 2026-12-08（C・Claude Code）: 新しい複製で、setup.sh の依存の部分（`pnpm install`・`uv sync` ×2・`.env.local` の作成）→ `pnpm check` 成功 → モックの画面が 200 を返し、/api/chat がモックの返答を返すことを確かめた。手順書に出てくる OpenClaw のコマンドとオプションが 2026.10.10 にあること、手順書の中のリンクの行き先があることも確かめた。対話の部分（メンバー登録・GitHub のログイン・onboard）と、手順書だけで進められるかは、A の確認（上の表）で確かめる
