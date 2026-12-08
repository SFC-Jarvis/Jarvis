---
description: 作業の始めに使う。取り組む順（ほかの人が待っているもの・前提・古い順）にタスクを選び（途中なら続きから）、計画と手順のチェックリストを作る
argument-hint: "[YYYY-MM-DD]（省略時は今日）"
allowed-tools: Bash(node scripts/jarvis.mjs:*), Bash(node scripts/openclaw-setup.mjs:*), Bash(git status:*), Bash(git log:*), Bash(git diff:*), Bash(git fetch:*), Bash(git switch:*), Bash(git pull --ff-only:*), Bash(git branch:*), Bash(gh pr list:*), Bash(gh pr view:*), Read, Grep, Glob
---

# 期間のタスクを始める・再開する

## いまの状況
!`node scripts/jarvis.mjs context $ARGUMENTS`

!`git status -sb 2>/dev/null | head -20`

自分の未マージの PR:
!`gh pr list --author @me --state open --json number,title,headRefName,isDraft,url 2>/dev/null || echo "（gh が未ログイン: gh auth login を実行）"`

OpenClaw の安全設定と人格（openclaw/README.md の手順 6・7。足りない分だけ自動で入れる）:
!`[ -f scripts/openclaw-setup.mjs ] && node scripts/openclaw-setup.mjs 2>&1 | tail -6 || echo "（このブランチにはまだない。main を取り込むと実行される）"`

## 手順
1. **メンバーが未設定**なら止めて、`./scripts/setup.sh` の実行を案内する。
   - 「いまの状況」の OpenClaw の設定で、入れた設定・再起動・注意が出ていたら、1〜2 行で伝える（jarvis エージェントがない注意は、openclaw/README.md の onboard のやり直しを案内する）。
   - 「Gemini のキーが平文のまま」の注意が出ていたら、作業の前に伝え、ユーザー自身のターミナルで `node scripts/gemini-key.mjs migrate` → `node scripts/gemini-key.mjs status` を実行してもらう（キーを扱うので Claude は実行しない。Gateway が 1 回だけ再起動する）。status が「キーあり／なし／設定済み」になれば、その人の INT-6-4・INT-6-5 を `[x]` にしてよい
1.5. **部分的に完了のタスクを確かめる**（学期の終わりに全部を完了にするため、毎回行う）。
   - 「いまの状況」の「部分的に完了のタスク」が 1 件以上あれば、作業の前に 1 件ずつ短く示し、ユーザーに進んだかを聞く（AskUserQuestion。複数選択で「進んだもの」を選んでもらう）。
   - 「待ち: ID（人）」のものは、その ID が main か未マージの PR で完了したかを `gh pr list --state all --search <ID>` や進捗ページ（http://127.0.0.1:3100）で確かめてから聞く。「前提は終わった」と出ているものは、完了にできる候補として先に示す。
   - 進んだものは、完了条件を満たしていれば docs/tasks/ で `[x]` に、まだ残りがあれば「残り:」「前提:」を書き直す。変更は今回の作業ブランチに含める（/done でコミットする）。
2. **再開か開始かを判定する。**
   - 今のブランチが `<自分のID小文字>/<今の期間ID>-*` なら **再開**。
   - 手元にそのブランチがなくても、`git fetch origin` 後に `git branch -r --list 'origin/<自分のID小文字>/<今の期間ID>-*'` で見つかれば、`git switch <ブランチ名>`（origin を追跡）してから **再開**（別の PC で作業していた場合）。
   - それ以外なら **開始**。
3. **再開の場合**
   - `gh pr view --json body,url` で PR 本文の「引き継ぎメモ」を読む。
   - `git log origin/main..HEAD --oneline` と `git status` で、どこまで進んだかを確認する。
   - PR 本文の「手順の進み具合」を、CLAUDE.md「応答のしかた」の形でそのまま表示する（`[x]` は前回確かめた手順）。
   - その下に次の 3 点を短く示し、ユーザーの了承を得てから続ける。
     - 前回までにできたこと
     - 次にやること（「← いまここ」の手順）
     - 未完了タスクの完了条件
   - 「いまの状況」の**取り組む順**の一番上が今のブランチの作業でなければ、その一覧も添える（今のブランチの作業を終えたら、次は上から取り組む）。
4. **開始の場合**
   - 未コミットの変更があれば、先に `/done` するか確認して止める。
   - `git fetch origin && git switch main && git pull --ff-only` を実行する。
   - 「いまの状況」で OpenClaw の設定が「まだない」と出ていたら、ここで `node scripts/openclaw-setup.mjs` を実行する（最新の main で安全設定と人格を入れる）。
   - 前の期間の自分の PR がまだ未マージの場合:
     - その成果が今回のタスクに**必要なら**、そのブランチから分岐する。マージ後に `/sync` で付け替えると伝える。
     - **必要でなければ**、main から分岐する。
   - 未完了タスクの一覧を、「いまの状況」の**取り組む順（上から）**のとおりに示し、**一番上から選ぶことを勧める**。順番は scripts/task-priority.mjs が、タスクの「前提:」の行から決めている。
       1. ほかの人が待っていて（「待っている人」が付いている）、自分の前提が残っていないもの
       2. 自分のほかのタスクの前提になるもの
       3. ほかの人が待っているもの（自分の前提が残っている。前提のほうが先に並ぶ）
       4. 残りを古い期間から（前の期間からの持ち越しは「〜から持ち越し」と付く。何も飛ばさない）
     - 「ほかの人の作業待ち」の見出しの下のものは、誰の何を待っているかを添えて「待ち」と書き、勧めない。
     - ユーザーが一番上以外を選んだときは、飛ばすもの（特に、ほかの人が待っているもの）と、いつ取り組むかを確認してから進める。
     - 作業中に、新しく前提がわかったら、docs/tasks/ のそのタスクの下に `  - 前提: ID（説明）` を足すことを提案する。
     - 品質保証のタスクを引き受けるなら、docs/tasks/qa.md の行末に `@自分のID` を付ける。
   - `node scripts/jarvis.mjs branch <英語の短い内容>` でブランチ名を作り、`git switch -c <名前>` を実行する。
5. **計画を立てる**（コードを書く前に必ず行う）
   - 次の資料を読む。
     - `docs/members/<自分のID>.md`（担当・受け渡し・必要な技術）
     - 選んだタスクの完了条件
     - 関係するフォルダの CLAUDE.md
     - contracts/
     - docs/ARCHITECTURE.md
   - 他のメンバーの未マージの成果が必要な場合:
     - `gh pr list` で相手の Draft PR を確認する。
     - 依存部分は contracts/ に沿ったモックで進める。相手のブランチは取り込まない。
   - 次の形で計画を示し、了承を得る。
     - 変更するファイル
     - 先に書くテスト（何を確かめるか）
     - 完了条件をどう確かめるか
     - **手順のチェックリスト**（CLAUDE.md「応答のしかた」の形。すべて `[ ]`）
       - 1 つの手順は 1 回の確認で終わる大きさにする（例: 「テストを書いて失敗を確認」「実装してテストを通す」「`pnpm check` を通す」）
       - ユーザーの作業が必要な手順には「あなたの番」と書く
6. 了承後、**テスト → 実装 → `pnpm check`** の順に進める。
   - 応答のたびに進み具合を先頭に出し、確かめられた手順だけ `[x]` にする。
   - 区切りのよいところで、`/done` でセッションを終えられることを伝える。
