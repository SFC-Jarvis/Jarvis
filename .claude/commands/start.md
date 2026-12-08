---
description: 作業の始めに使う。前の期間からの持ち越しを先に、今の期間のタスクを選び（途中なら続きから）、計画と手順のチェックリストを作る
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
   - 「いまの状況」に**前の期間からの持ち越し**があれば、その一覧も添える（今のブランチの作業を終えたら、次は持ち越しから取り組む）。
4. **開始の場合**
   - 未コミットの変更があれば、先に `/done` するか確認して止める。
   - `git fetch origin && git switch main && git pull --ff-only` を実行する。
   - 「いまの状況」で OpenClaw の設定が「まだない」と出ていたら、ここで `node scripts/openclaw-setup.mjs` を実行する（最新の main で安全設定と人格を入れる）。
   - 前の期間の自分の PR がまだ未マージの場合:
     - その成果が今回のタスクに**必要なら**、そのブランチから分岐する。マージ後に `/sync` で付け替えると伝える。
     - **必要でなければ**、main から分岐する。
   - 未完了タスクの一覧を示し、今回取り組むタスクを選んでもらう。**何も飛ばさないため、前の期間からの持ち越しを先に**示す。
     - 「いまの状況」の「前の期間からの持ち越し」を、古い期間から順に一番上に出し、**持ち越しから選ぶことを勧める**。今の期間のタスクはその下に出す。
     - 持ち越しのうち、ほかの人の作業待ちで今は進められないもの（`[~]` の「残り」が他の人の確認など）は、誰の何を待っているかを添えて「待ち」と書く。待ちでない持ち越しが残っている間は、今の期間のタスクを勧めない。
     - ユーザーが今の期間のタスクを先に選んだときは、残る持ち越しの件数と、いつ取り組むか（このセッションの後など）を確認してから進める。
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
