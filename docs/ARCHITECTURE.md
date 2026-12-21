# 全体構成

```mermaid
flowchart LR
  subgraph PC["ユーザーの PC（すべて 127.0.0.1）"]
    web["apps/web<br/>Next.js :3000<br/>チャット・承認カード・設定"]
    voice["services/voice<br/>Pipecat :8710<br/>VAD→STT→TTS"]
    oc["OpenClaw Gateway :18789<br/>会話・記憶"]
    tools["services/tools :8700<br/>FastAPI + FastMCP"]
    db[("SQLite<br/>端末内")]
    ollama["Ollama :11434<br/>（選べる）"]
    aivis["AivisSpeech :10101"]
  end
  cloud["Gemini の API（基本）<br/>各自のキー・無料枠は同意後"]
  web -- "/api/chat → OpenAI 互換" --> oc
  voice -- "OpenAI 互換" --> oc
  voice --> aivis
  oc -- "MCP /mcp" --> tools
  web -- "HTTP API（一覧・承認）" --> tools
  tools --> db
  oc --> ollama
  oc -.-> cloud
```

## 主な流れ
1. **文字の会話**: 画面 → `/api/chat`（サーバー側）→ OpenClaw `/v1/chat/completions` → 返答を画面に表示
2. **声の会話**: マイク → voice（VAD・STT）→ OpenClaw → TTS → 再生。文字起こしと返答は画面の会話にも出す（contracts/voice-events.md）
3. **タスク操作**: OpenClaw が MCP ツールを呼ぶ → 変更系は「承認待ち」を返す → 画面に承認カード → 承認 API → 実行
4. **ブリーフ**: 起動時・設定時刻に（きっかけは画面が作る: INT-6-3。OpenClaw の定期実行は使わない）、ブリーフ用ツールでまとめた内容（今日の予定と計画案）を OpenClaw が文章化 → 画面表示と読み上げ
5. **先回り**: 締切から逆算した作業計画（仕様は下の「作業計画のロジック」。実装は DT-7-2）と 1 日の振り返り（VO-7-2）。「締切が近いのに作業がない」などの判定と空き時間への割り当ては services/tools のコードで行い、AI は提案の文を作るときだけ使う。案は承認待ちとして返す（docs/PROJECT.md「JARVIS を作る意味」）
6. **API キー**: 初回の画面（WEB-6-2）で各自のキーを受け取り、サーバー側から OpenClaw に設定する。キーは画面に戻さない（受け渡しの仕様は INT-5-2 で contracts/ に決める）

## 記憶の設計（INT-6-2）
OpenClaw の標準の記憶は使わない。OpenClaw 2026.10.10 では、画面と声が使う HTTP の口（OpenAI 互換 API）の会話は、
会話をまたいで思い出す対象から外れるため（openclaw/README.md「記憶（INT-6-2）」）。代わりに JARVIS のツールで覚える:
- 利用者が「覚えておいて」とはっきり頼んだときだけ、AI が `remember` でメモを保存する。**承認は通さない**（タスク・予定と違い、計画や画面の表示を変えない。毎回の承認カードは手間になる）
- 「〇〇は忘れて」と言われたら、AI が `forget` で消す。**これも承認は通さない**（消えるのは利用者が話したメモだけで、計画や予定は変わらない。データの方針「いつでも全部消せる」の側の操作で、外に出す方向ではない。「覚えて」がすぐ効くのに「忘れて」だけカードが出るのは分かりにくい）。recall はあいまいに探すので、当たりが 2 件以上なら AI がどれを消すか聞き返す（AGENTS.md）
- 「前に話した〜」と聞かれたら、AI が `recall` で探す。日本語は単語の区切りがないので、言葉を 2 文字ずつの組に分け、その半分以上が入っているメモを当たりとする（言い回しの違いに少し強い。意味で探す方式は、記憶をクラウドに送るので使わない）
- メモは PC の中の SQLite（`memories`）にだけ置く。画面から一覧を見て消せる（`GET /memories`・`DELETE /memories/{id}`。画面は WEB-7-2 などで作る）
- 秘密（パスワード・API キーなど）は保存しないよう、人格（AGENTS.md）とツールの説明で AI に指示する

## 承認の設計
OpenClaw 自体の承認機能は Control UI 向けのため使わない。**承認は自作ツール側で実装する**:
変更系ツールは実行せずに `pending_id` を返す → 画面が承認カードを出す → `POST /approvals/{id}/approve` で実行。

DT-6-1 で実装した（`services/tools/src/jarvis_tools/approvals.py`）:
- 変更系のツールは、入力を確かめてから承認待ち（`pending_actions`）を作る。入力の誤り・ない ID・完了済みの完了は、この時点でエラーにする（AI がその場で言い直せるように）
- **承認・却下の口は HTTP API だけに置き、MCP には置かない。** AI が自分で承認できないようにするため（テストで確かめている）
- **HTTP API は PC の中からの要求だけを受け付ける**（`local_only.py`）。`Origin` があれば 127.0.0.1・localhost・::1 の画面に限り、`Host` も PC の中の名前に限る。外のサイトを開いたブラウザから承認を送られる・メモを読まれる（DNS リバインディング）のを防ぐ。違えば 403（`code: "forbidden"`）。画面のサーバー・OpenClaw・curl は `Origin` を付けないので通る
- 承認するときに中身を実行する。2 回押されても、状態を `pending` から変えられるのは 1 回だけ（実行も 1 回）
- 承認までの間に対象が消えた・完了したなどで実行できなかったら `failed` にし、`result` に `{"code","message"}` を残してエラーを返す
- 期限（10 分）を過ぎたものは、一覧を読むときと承認・却下のときに `expired` にする

| 口 | 返すもの |
|---|---|
| `GET /approvals?status=pending`（既定）／ `all` | `{"items": [承認待ち]}`。承認待ちは `id`・`action`・`payload`（確かめて整えた後の引数）・`summary`（「〜します。よろしいですか？」）・`status`・`created_at`・`expires_at`・`resolved_at`・`result` |
| `POST /approvals/{id}/approve` | `{"status": "done", "summary": "〜しました", "pending_id": 7, "item": タスクか予定}`。404（ない）・409（処理済み・期限切れ）・500 |
| `POST /approvals/{id}/reject` | 却下した後の承認待ち（`status: "rejected"`）。404・409・500 |

## データ設計・ツール仕様
DT-3-1 の仕様案（2026-11-05・全員で確認中）。実装は DT-4-1・DT-5-1（MCP）、DT-5-2（画面用 HTTP API）、DT-6-1（承認）。
記憶（INT-6-2）は版 2 として加えた。毎週の繰り返しの予定とプロフィール「多忙な大学生」（予定の種類・逆算の雛形）は DT-6-4 で版 3 として加えた。作業計画のツール（DT-7-2）はそれを使う。

### 決めごと
| 項目 | 決めたこと | 理由 |
|---|---|---|
| ID | 数字の連番（`INTEGER PRIMARY KEY`） | AI や声で「3 番のタスク」と指しやすい。PC 1 台の中だけで使う |
| 日付 | `YYYY-MM-DD` の文字列 | 期限は「日」で十分。時差の問題が起きない |
| 時刻 | ISO 8601 の文字列で、時差を付ける（例: `2026-11-05T09:00:00+09:00`） | 文字列のまま並べ替えでき、日付がずれない |
| 「今日」 | PC のタイムゾーンで決める | ブリーフの「今日の予定」をユーザーの感覚と合わせる |
| 削除 | 本当に消す（ゴミ箱に残さない） | データの方針「いつでも全部消せる」 |
| 文字数 | タイトル 1〜100 文字、メモ 0〜1000 文字、場所 0〜100 文字（前後の空白は除く） | 声で読み上げられる長さ。AI の書き間違いで巨大な値が入るのを防ぐ |
| 古い DB との互換 | `PRAGMA user_version` で版を持ち、起動時に足りない分だけ作り直す | 3 人の PC の DB を消さずに更新する |
| 接続 | `db.connect()` だけを使う（services/tools/CLAUDE.md） | p6 の暗号化を 1 か所で入れるため |

### テーブル
```sql
-- 版 1
CREATE TABLE tasks (
  id           INTEGER PRIMARY KEY,
  title        TEXT    NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 100),
  notes        TEXT    NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  due_date     TEXT             CHECK (due_date IS NULL OR date(due_date) IS due_date),
  status       TEXT    NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL,
  completed_at TEXT,
  CHECK ((status = 'done') = (completed_at IS NOT NULL))
);
CREATE INDEX tasks_status_due ON tasks (status, due_date);

CREATE TABLE events (
  id           INTEGER PRIMARY KEY,
  title        TEXT    NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 100),
  notes        TEXT    NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  location     TEXT    NOT NULL DEFAULT '' CHECK (length(location) <= 100),
  start_at     TEXT    NOT NULL,             -- 終日なら YYYY-MM-DD、それ以外は時差付きの時刻
  end_at       TEXT,                         -- なくてよい。あれば start_at 以降
  all_day      INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0, 1)),
  status       TEXT    NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'done')),
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL,
  completed_at TEXT,
  CHECK ((status = 'done') = (completed_at IS NOT NULL)),
  CHECK (end_at IS NULL OR end_at >= start_at)
);
CREATE INDEX events_start ON events (start_at);

-- 承認待ち（DT-6-1。版 3 で action を足した）
CREATE TABLE pending_actions (
  id          INTEGER PRIMARY KEY,
  action      TEXT NOT NULL CHECK (action IN (
                'add_task', 'complete_task', 'delete_task',
                'add_event', 'complete_event', 'delete_event')),
  payload     TEXT NOT NULL CHECK (json_valid(payload)),  -- ツールの引数そのまま
  summary     TEXT NOT NULL,                              -- 承認カードと読み上げに使う日本語の 1 文
  status      TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'failed')),
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,                              -- 作ってから 10 分
  resolved_at TEXT,
  result      TEXT CHECK (result IS NULL OR json_valid(result))  -- 実行結果、または失敗の理由
);
CREATE INDEX pending_actions_status ON pending_actions (status, created_at);

-- 版 2: 記憶（INT-6-2）。利用者が「覚えておいて」と頼んだメモ
CREATE TABLE memories (
  id         INTEGER PRIMARY KEY,
  text       TEXT NOT NULL CHECK (length(trim(text)) BETWEEN 1 AND 500),
  created_at TEXT NOT NULL
);

-- 版 3: 毎週の繰り返しの予定・欠席・作業の種類（DT-6-4）。種類の一覧はプロフィールと同じ
CREATE TABLE recurring_events (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL,         -- 1〜100 文字
  kind TEXT NOT NULL DEFAULT 'other',                  -- class・part_time・internship・club・circle・other
  weekday INTEGER NOT NULL,                            -- 0 が月曜
  start_time TEXT NOT NULL, end_time TEXT NOT NULL,    -- HH:MM。end_time > start_time（日をまたがない）
  location TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  starts_on TEXT, ends_on TEXT,                        -- 期間（学期など。なければずっと）
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE recurring_absences (                      -- 欠席した回
  id INTEGER PRIMARY KEY,
  recurring_event_id INTEGER NOT NULL REFERENCES recurring_events (id) ON DELETE CASCADE,
  date TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (recurring_event_id, date)
);
ALTER TABLE tasks ADD COLUMN kind TEXT NOT NULL DEFAULT 'other';   -- report・exam・assignment など
ALTER TABLE tasks ADD COLUMN effort_minutes INTEGER;               -- 15〜1440。なければ雛形の標準
ALTER TABLE events ADD COLUMN task_id INTEGER REFERENCES tasks (id) ON DELETE SET NULL;
-- pending_actions は作り直して、action に add_recurring_event・delete_recurring_event・record_absence を足す
```
- 毎週の予定は、`list_events`（今日の予定を含む）でその日の時刻に展開して出す。展開した回は `id` が `null` で、`recurring_event_id`・`kind`・`absent`（欠席を記録した回）を持つ。名前で探して日付を省いたときは、この先 7 日分を出す
- 時刻の列は、アプリが ISO 8601（時差付き）で入れる。SQLite の `CHECK` では形までは確かめない（入口の Pydantic で確かめる）
- `end_at >= start_at` の比較は、どちらも同じ時差で保存する前提（アプリが PC のタイムゾーンにそろえて入れる）

### MCP ツール（OpenClaw の AI が使う）
| ツール | 引数 | 返すもの | 種類 |
|---|---|---|---|
| `list_tasks` | `status`: `open`（既定）/ `done` / `all`、`due_on_or_before`: 日付（省略可）、`title_contains`: 名前の一部（省略可。空白の有無は無視） | タスクの一覧（期限の近い順、期限なしは最後）。各項目に締切の曜日 `due_weekday` | 読む |
| `add_task` | `title`、`due_date`（省略可）、`notes`（省略可）、`kind`（作業の種類。既定 `other`）・`effort_minutes`（省略可。DT-6-4） | 変更の結果（下） | 変える |
| `complete_task` | `task_id` | 変更の結果 | 変える |
| `delete_task` | `task_id` | 変更の結果 | 変える |
| `list_events` | `from_date`・`to_date`: 日付（省略すると今日だけ）、`title_contains`: 名前の一部（省略可。日付を両方省くと全期間から探す） | 予定の一覧（始まりの早い順）。各項目に始まりの曜日 `weekday` | 読む |
| `add_event` | `title`、`start_at`、`end_at`（省略可）、`all_day`（既定 false）、`location`・`notes`（省略可） | 変更の結果 | 変える |
| `complete_event` | `event_id` | 変更の結果 | 変える |
| `delete_event` | `event_id` | 変更の結果 | 変える |
| `get_today` | なし | 今日の日付・曜日と、この先 14 日の早見表（「明日」「今週の金曜」「来週の月曜」などの呼び方つき。週は月曜始まり）。AI は曜日の計算を間違えやすいため（INT-5-1 の評価） | 読む |
| `get_brief` | なし | 今日の予定・今日までのタスク・期限切れのタスク（DT-6-2 で A が作る） | 読む |
| `list_recurring_events` | `title_contains`（省略可） | 毎週の予定の一覧（曜日・始まりの順） | 読む（DT-6-4） |
| `add_recurring_event` | `title`・`weekday`（月〜日）・`start_time`・`end_time`（HH:MM）・`kind`・`location`・`notes`・`starts_on`・`ends_on` | 承認待ち | 変える（DT-6-4） |
| `delete_recurring_event` | `recurring_event_id` | 承認待ち（欠席の記録も消える） | 変える（DT-6-4） |
| `record_absence` | `recurring_event_id`・`date`（その予定の曜日の日） | 承認待ち | 変える（DT-6-4） |
| `remember` | `text`（1〜500 文字） | 変更の結果（`status` はいつも `done`。**承認なしですぐ保存する**） | 覚える（INT-6-2） |
| `recall` | `query`: 探す言葉（空白で区切ると、どれかに近いもの。省くと最近の 20 件） | メモの一覧（当たりの多い順） | 読む（INT-6-2） |
| `forget` | `memory_id` | 変更の結果（消したメモ） | 消す（INT-6-2） |

- 一覧は最大 50 件。それより多いときは `truncated: true` を付ける（声で読み上げきれないため）
- 引数の名前と docstring は、AI が迷わないように具体的に書く（例: 「`due_date` は `2026-11-05` の形。『明日』などは AI が日付に直してから渡す」）
- 完了・削除は ID で指定する。名前で指定されたら、AI が先に一覧で ID を調べる（同じ名前が複数あるときは AI がユーザーに聞き返す）

**変更の結果の形**（p5 と p6 で `status` だけが変わる。画面と音声は両方に対応しておく。p6 から `pending` だけ）
```json
// p5（DT-5-1）: すぐ実行する
{ "status": "done", "summary": "タスク「牛乳を買う」を追加しました", "item": { "id": 3, "title": "牛乳を買う", "...": "..." } }
// p6（DT-6-1）から: 実行せず承認を待つ
{ "status": "pending", "summary": "タスク「牛乳を買う」を追加します。よろしいですか？", "pending_id": 7 }
```

**リポジトリ層の関数**（DT-5-1 で実装。画面用 HTTP API〈DT-5-2〉も同じものを呼ぶ）: `services/tools/src/jarvis_tools/repository.py`
| 関数 | 返すもの | 投げるエラー |
|---|---|---|
| `add_task(conn, *, title, now, due_date=None, notes="")` | `Task` | `InvalidArgumentError` |
| `complete_task(conn, task_id, *, now)` ／ `delete_task(conn, task_id)` | `Task`（削除は消す前のもの） | `NotFoundError`・`ConflictError`（完了済みを完了） |
| `add_event(conn, *, title, start_at, now, end_at=None, all_day=False, location="", notes="")` | `Event` | `InvalidArgumentError` |
| `complete_event(conn, event_id, *, now)` ／ `delete_event(conn, event_id)` | `Event` | `NotFoundError`・`ConflictError` |
- `now` は時差付きの現在時刻（`datetime.now().astimezone()`）。予定の時刻は、この時差にそろえて保存する
- 時差のない時刻と、終日でないのに日付だけの `start_at` は断る（AI に言い直させる）
- エラーは `jarvis_tools.errors` にあり、`code` が下の種類（`invalid_argument` など）。HTTP の状態コードへの対応は DT-5-2 で決める
- 読み上げの文は `jarvis_tools.summary`（例: 「予定「バイト」（12月2日 18:00〜22:00）を追加しました」。日付は「12/5」ではなく「12月5日」）

**エラーの形**: FastMCP の `ToolError` を、次の形の日本語メッセージで投げる。AI はそれを読んで、ユーザーに言い直す。
| 種類 | 例 |
|---|---|
| `invalid_argument` | `invalid_argument: タイトルは 1〜100 文字にしてください` |
| `not_found` | `not_found: タスク 12 は見つかりません。list_tasks で ID を確かめてください` |
| `conflict` | `conflict: タスク 3 はすでに完了しています` |
| `internal` | `internal: 保存に失敗しました`（原因はサーバーのログにだけ書く。ユーザーのデータは書かない） |

### 画面用 HTTP API（DT-5-2・A が作る）
MCP ツールと**同じリポジトリ層の関数**を呼ぶ（処理を二重に書かない）。形は FastAPI から `contracts/tools-api.json` に自動生成する。
| メソッドとパス | 中身 |
|---|---|
| `GET /tasks?status=open` ／ `POST /tasks` ／ `POST /tasks/{id}/complete` ／ `DELETE /tasks/{id}` | タスクの一覧・追加・完了・削除 |
| `GET /events?from=&to=` ／ `POST /events` ／ `POST /events/{id}/complete` ／ `DELETE /events/{id}` | 予定の一覧・追加・完了・削除 |
| `GET /approvals?status=pending` | 承認待ちの一覧（承認カード用。DT-6-1） |
| `POST /approvals/{id}/approve` ／ `POST /approvals/{id}/reject` | 承認して実行する／断る（DT-6-1） |
| `GET /memories` ／ `DELETE /memories/{id}` | JARVIS が覚えたメモの一覧（新しい順・最大 200 件）と、消す（INT-6-2。データの方針「いつでも全部消せる」） |

- **画面のボタンで行う変更は、承認カードを出さずにすぐ実行する**（ボタンを押すこと自体が承認）。承認カードが出るのは、AI（文字・声の会話）からの変更だけ
- エラーは HTTP の状態コード（400・404・409・500）と、`{"code": "not_found", "message": "日本語"}` で返す。種類は MCP と同じ
- 期限切れの承認待ち（10 分）は、承認しようとすると 409（`conflict: 承認の期限が切れました`）

### 確認してほしい点（A・B）
1. 予定の「完了」は要るか（MVP の条件「タスクと予定を追加・完了」に合わせて入れた。不要なら `complete_event` と `status` を外す）
2. 画面のボタンからの変更は承認なしで実行してよいか
3. 承認待ちの期限 10 分は短すぎないか（声で「はい」と言うまでの時間）
4. 一覧の最大 50 件・タイトル 100 文字で足りるか
5. 変更の結果の `summary` を、承認カードの文と読み上げの文に、そのまま使えるか

## 作業計画のロジック（DT-5-3）
DT-5-3 の仕様（2026-12-08・Sota が確認済み）。データは DT-6-4、計画を作るツールは DT-7-2、振り返りで翌日に回す処理は VO-7-2 がこの仕様で作る。
**判定と割り当てはすべてコード（`services/tools/src/jarvis_tools/planner.py`）で行う。** AI は、結果の `summary` と `findings` を言い直すときだけ使う。同じ入力からは、いつも同じ案ができる（テストで確かめられる）。

### 入力
| 入力 | 中身 | どこから |
|---|---|---|
| タスク | `id`・`title`・`due_date`・`kind`（作業の種類）・`effort_minutes`（作業の大きさ。なければ雛形の標準） | `tasks`（版 3 で `kind`・`effort_minutes` を足した） |
| 作業ブロック | 計画で入れた作業の時間。`task_id` 付きの予定。完了にしたか（`status`）も見る | `events`（版 3 で `task_id` を足した） |
| ふさがった時間 | 予定と、毎週の繰り返しの予定（授業・バイトなど）をその日の時刻に展開したもの | `events`・`recurring_events`（版 3。展開は `recurring.occurrences`。`list_events` も同じものを返す） |
| プロフィール | 作業してよい時間・余白・ブロックの長さ・1 日の上限・作業の種類ごとの雛形（下の表） | データのファイル `services/tools/src/jarvis_tools/profiles/busy_student.json`（`profile.load_profile()` が Pydantic で読み込む。指示文ではない） |
| 利用者の設定 | 作業してよい時間（曜日ごと）・1 日の上限。プロフィールの値より優先する | `settings`（DT-7-2 で足す。設定画面 WEB-7-2 で変える） |
| 欠席 | 繰り返しの予定のうち、その日だけ出なかった回 | `recurring_absences`（版 3。`recurring.list_absences`） |
| 今 | 時差付きの現在時刻 | 呼び出し元 |

**プロフィール「多忙な大学生」**（DT-6-4 でこの値のファイルを作る）。下の値は既定値で、作業してよい時間と 1 日の上限は利用者が変えられる（生活の時間帯は人によって違うため）
| 設定 | 値 |
|---|---|
| 作業してよい時間 | 毎日 9:00〜22:00（利用者が曜日ごとに変えられる） |
| 予定の前後の余白 | 15 分（移動・休憩） |
| 1 つのブロック | 30〜90 分、15 分刻み（始まりは :00・:15・:30・:45） |
| 1 日の作業の上限 | 120 分（すべてのタスクの合計。利用者が変えられる） |
| 締切の当日 | 入れない（提出の時刻が分からないため。前日までに終える） |

| 作業の種類（`kind`） | 何日前から | 標準の大きさ | 手順（重み） |
|---|---|---|---|
| `report` レポート | 5 | 240 分 | 資料を集める 2・構成を決める 2・下書きを書く 3・見直す 1 |
| `exam` 試験 | 7 | 360 分 | 範囲を確かめる 1・まとめる 3・問題を解く 3・見直す 1 |
| `assignment` 課題 | 3 | 120 分 | 問題を読む 1・解く 2・見直す 1 |
| `presentation` 発表 | 5 | 180 分 | スライドを作る 1・原稿を書く 1・通しで練習する 1 |
| `group_project` グループ課題 | 10 | 300 分 | 役割と締切を決める 1・自分の担当を進める 3・持ち寄って合わせる 1・見直す 1 |
| `catch_up` 欠席した授業の補習 | 7 | 60 分 | 資料・録画を確かめる 1・ノートをまとめる 1 |
| `other` その他（既定） | 2 | 90 分 | 始める 1・進める 1・仕上げる 1 |

- グループ課題は、ほかの人と予定を合わせる時間が要るので早く始める（300 分 → 45・90・75・45・45 の 5 回）。「持ち寄って合わせる」は MVP では自分の作業の時間として入れる。メンバーとの日程調整は次学期
- 補習のタスクは利用者が作るのではなく、下の「欠席」の判定で JARVIS が提案する

### 判定の規則
対象は、未完了で締切のあるタスクのうち、**準備を始める日（締切 − 何日前から）を過ぎたもの**。締切のないタスクと、まだ始める日が来ていないタスクは見ない（毎日のブリーフで作り直すので、日が来たら入る）。
1. **期限切れ**（`overdue`）: 締切が今日より前。案は作らず、完了にするか締切を変えるかを利用者に聞く
2. **残りの作業** = 大きさ − 完了したブロック − これからのブロック（始まりが今より後）。過ぎたのに完了にしていないブロックは「やり残し」として数えない。0 以下なら何もしない（計画済み）
3. **作業が入っていない**（`no_work_planned`）: そのタスクのブロックが 1 つもない → 雛形の手順に分けて入れる
4. **やり残し**（`carried_over`）: 過ぎたのに完了にしていないブロックがある → 同じ名前・同じ長さのまま、元の順に入れ直す
5. **空き時間が足りない**（`not_enough_time`）: 締切の前日までに入りきらない → 入る分だけ案にし、足りない分（分）を返す
6. **欠席**（`missed_class`）: 種類が「授業」の繰り返しの予定に欠席の記録があり、その回の補習タスクがまだない → 補習のタスク（`catch_up`・名前は「<授業名>の補習（12月14日の欠席分）」・締切は同じ授業の次の回の日）を作る案と、その作業の計画を一緒に出す。欠席の記録は、利用者が「今日の社会学は休んだ」と言ったときに AI がツールで付ける（承認を通す。DT-6-4）。欠席した回の時間は空き時間に戻す
- 1 つのタスクに出す判定は 1 つ。重なったら 1 → 5 → 4 → 3 の順で優先する（6 は新しいタスクに付ける）。`findings` はタスクと同じ締切の早い順に並べる

### 割り当ての規則
1. **手順に分ける**: 残りの作業を重みで分け、15 分単位に切り捨てる。端数は重みの一番大きい手順（同じなら前の手順）に足す。30 分未満になった手順は次の手順にまとめる（最後なら前にまとめる）
2. **長い手順を割る**: 90 分を超える手順は前から 90 分ずつに割る。最後が 30 分未満なら、1 つ前から 15 分ずつ移して 30 分にする（例: 195 分 → 90・75・30）
3. **空き時間**: その日の作業してよい時間（利用者の設定があればそれ）から、ふさがった時間（前後に余白 15 分を足す）と、入れ済みのブロック（余白なし）を除いたもの。今日は、今を 15 分単位に切り上げた時刻から
4. **置く順**: タスクは締切の早い順（同じなら ID の小さい順）。手順は前から順に、**入る中で一番早い空き時間**に置く。次の手順は前の手順の終わりより後から探す
5. **上限**: 1 日の作業の合計が上限（既定 120 分）を超える置き方はしない。締切の当日と、今日から 14 日より先には置かない

### 出力（承認待ちの計画案）
MCP ツール `propose_plan(task_id: int | None = None)`（DT-7-2）。省略するとすべての対象のタスク。ブリーフ（DT-6-2）と振り返り（VO-7-2）も同じ関数を呼ぶ。
中身は純粋な関数 `make_plan(*, tasks, blocks, busy, absences, profile, settings, now) -> PlanProposal` で、DB を読まない（DB を読むのと繰り返しの予定の展開はリポジトリ層）。
```json
{
  "status": "pending",
  "pending_id": 12,
  "summary": "社会学のレポート（12月18日〆）の作業がまだ入っていません。今日と明日に 4 回に分けて入れる案です。よろしいですか？",
  "plan": {
    "items": [
      { "task_id": 1, "title": "社会学のレポート: 資料を集める", "start_at": "2026-12-14T09:00:00+09:00", "end_at": "2026-12-14T10:00:00+09:00", "minutes": 60 }
    ],
    "findings": [
      { "code": "no_work_planned", "task_id": 1, "message": "社会学のレポート（12月18日〆）の作業がまだ入っていません", "shortage_minutes": null }
    ]
  }
}
```
- 欠席の判定があるときは、`plan.new_tasks`（作るタスク: `title`・`kind`・`due_date`）も返す。`items` の `task_id` は、まだないタスクには `null` と `new_task_index`（`new_tasks` の何番目か）を入れる。承認するとタスクを作ってから予定を入れる
- 案が空で `findings` だけのときは、承認待ちを作らない（`status: "done"`・`pending_id: null`）
- 承認すると、`items` を `task_id` 付きの予定として入れる（`pending_actions.action` に `apply_plan` を足す。DT-6-1）。画面で一部を外す・時刻を変える（WEB-7-3）ときは、承認のときに残す `items` を送る形にする（形は DT-7-2 で contracts/ に決める）

### テストの例
例で共通のふさがった時間（繰り返しの予定）: 月・水・金 授業「社会学」10:40〜12:10 と「統計」13:00〜14:30、月 バイト 18:00〜22:00、火 授業 9:00〜10:30。2026-12-14 は月曜。

**例 1: 作業が入っていない → 雛形で分けて入れる**
- 今: 12/14（月）8:00。タスク 1「社会学のレポート」`report`・締切 12/18（金）・大きさなし（→ 240 分）。ブロックなし
- 手順: 資料を集める 60・構成を決める 60・下書きを書く 90・見直す 30
- 月の空き: 9:00〜10:25、12:25〜12:45、14:45〜17:45（授業・バイトの前後 15 分を除く）
- 期待する案:
  | 手順 | 時間 | 理由 |
  |---|---|---|
  | 資料を集める | 12/14 9:00〜10:00 | 一番早い空き |
  | 構成を決める | 12/14 14:45〜15:45 | 10:00〜10:25 と 12:25〜12:45 は 30 分未満 |
  | 下書きを書く | 12/15 10:45〜12:15 | 月は合計 120 分に達した。火は授業の後 15 分から |
  | 見直す | 12/15 12:15〜12:45 | 火の合計 120 分まで |
- `findings`: `no_work_planned`（タスク 1）

**例 2: 空き時間が足りない → 入る分だけ入れ、足りない分を返す**
- 今: 12/14（月）16:00。タスク 2「統計の課題」`assignment`・締切 12/15（火）・大きさなし（→ 120 分）。ブロックなし
- 手順: 問題を読む 30・解く 60・見直す 30。締切の当日（火）は入れないので、使えるのは月の 16:00〜17:45（バイトの前 15 分まで）だけ
- 期待する案: 問題を読む 12/14 16:00〜16:30、解く 12/14 16:30〜17:30（見直すは 17:30〜17:45 の 15 分しかなく入らない）
- `findings`: `not_enough_time`（タスク 2・`shortage_minutes: 30`）

**例 3: 振り返り → やり残しを翌日に回す。期限切れと締切なしは案にしない**
- 今: 12/14（月）22:30（振り返りの時刻）
- タスク 3「英語のプレゼン準備」`presentation`・締切 12/17（木）・大きさ 180 分。ブロック: 12/14 15:00〜16:00「スライドを作る」完了、12/14 16:00〜17:00「原稿を書く」未完了（やり残し）、12/16 9:00〜10:00「通しで練習する」これから
- タスク 4「図書館の本を返す」`other`・締切 12/12（期限切れ）。タスク 5「部活の名簿を作る」締切なし
- 残りの作業: 180 − 60（完了）− 60（これから）= 60 分 = やり残しの「原稿を書く」
- 期待する案: 原稿を書く 12/15 10:45〜11:45（今日は作業してよい時間を過ぎた。火は授業の後 15 分から）
- `findings`: `overdue`（タスク 4）、`carried_over`（タスク 3）の順。タスク 5 は出さない

**例 4: 欠席 → 補習のタスクを作り、次の回までに入れる**
- 今: 12/14（月）12:30。12/14 の「社会学」に欠席の記録がある。補習のタスクはまだない
- 作るタスク: 「社会学の補習（12月14日の欠席分）」`catch_up`・締切 12/16（水。次の社会学）→ 60 分: 資料・録画を確かめる 30・ノートをまとめる 30
- 月の空き: 12:30〜12:45、14:45〜17:45（社会学の時間は空きに戻るが、もう過ぎている。統計の前後 15 分とバイトの前 15 分を除く）
- 期待する案: `new_tasks` に補習のタスク 1 件。資料・録画を確かめる 12/14 14:45〜15:15、ノートをまとめる 12/14 15:15〜15:45（12:30〜12:45 は 30 分未満）
- `findings`: `missed_class`（新しいタスク）

### 決めたこと（2026-12-08・Sota の確認）
1. 締切の当日は入れない
2. 作業してよい時間 9:00〜22:00・1 日 120 分は既定値でよい。ただし利用者が変えられるようにする（`settings`・設定画面 WEB-7-2）
3. 雛形は妥当。グループ課題（早く始める）と、欠席した授業の補習を足す
