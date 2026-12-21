"""DB のテーブル（docs/ARCHITECTURE.md「データ設計・ツール仕様」）。

版 1: タスク・予定・承認待ち。版 2: 記憶（INT-6-2）。
版 3: 毎週の繰り返しの予定・欠席・作業の種類（DT-6-4）。
種類の一覧は profiles/busy_student.json と同じ。

`PRAGMA user_version` で版を持ち、足りない分だけ作る。3 人の PC の DB を消さずに更新するため。
"""

import sqlite3

SCHEMA_VERSION = 3

_V1 = """
CREATE TABLE IF NOT EXISTS tasks (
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
CREATE INDEX IF NOT EXISTS tasks_status_due ON tasks (status, due_date);

CREATE TABLE IF NOT EXISTS events (
  id           INTEGER PRIMARY KEY,
  title        TEXT    NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 100),
  notes        TEXT    NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  location     TEXT    NOT NULL DEFAULT '' CHECK (length(location) <= 100),
  start_at     TEXT    NOT NULL,
  end_at       TEXT,
  all_day      INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0, 1)),
  status       TEXT    NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'done')),
  created_at   TEXT    NOT NULL,
  updated_at   TEXT    NOT NULL,
  completed_at TEXT,
  CHECK ((status = 'done') = (completed_at IS NOT NULL)),
  CHECK (end_at IS NULL OR end_at >= start_at)
);
CREATE INDEX IF NOT EXISTS events_start ON events (start_at);

CREATE TABLE IF NOT EXISTS pending_actions (
  id          INTEGER PRIMARY KEY,
  action      TEXT NOT NULL CHECK (action IN (
                'add_task', 'complete_task', 'delete_task',
                'add_event', 'complete_event', 'delete_event')),
  payload     TEXT NOT NULL CHECK (json_valid(payload)),
  summary     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'failed')),
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  resolved_at TEXT,
  result      TEXT CHECK (result IS NULL OR json_valid(result))
);
CREATE INDEX IF NOT EXISTS pending_actions_status ON pending_actions (status, created_at);
"""

# 版 2: 記憶（INT-6-2）。利用者が「覚えておいて」と頼んだメモ
_V2 = """
CREATE TABLE IF NOT EXISTS memories (
  id         INTEGER PRIMARY KEY,
  text       TEXT NOT NULL CHECK (length(trim(text)) BETWEEN 1 AND 500),
  created_at TEXT NOT NULL
);
"""

# 版 3: 毎週の繰り返しの予定と欠席、タスクの作業の種類と大きさ、作業ブロックのタスク（DT-6-4）。
# 承認待ちの操作を足すため、pending_actions を作り直す（SQLite は CHECK を変えられない）
_V3 = """
CREATE TABLE IF NOT EXISTS recurring_events (
  id          INTEGER PRIMARY KEY,
  title       TEXT    NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 100),
  kind        TEXT    NOT NULL DEFAULT 'other' CHECK (kind IN (
                'class', 'part_time', 'internship', 'club', 'circle', 'other')),
  weekday     INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),  -- 0 が月曜
  start_time  TEXT    NOT NULL,                                  -- HH:MM
  end_time    TEXT    NOT NULL,
  location    TEXT    NOT NULL DEFAULT '' CHECK (length(location) <= 100),
  notes       TEXT    NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  starts_on   TEXT    CHECK (starts_on IS NULL OR date(starts_on) IS starts_on),
  ends_on     TEXT    CHECK (ends_on IS NULL OR date(ends_on) IS ends_on),
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL,
  CHECK (end_time > start_time),
  CHECK (starts_on IS NULL OR ends_on IS NULL OR ends_on >= starts_on)
);

CREATE TABLE IF NOT EXISTS recurring_absences (
  id                 INTEGER PRIMARY KEY,
  recurring_event_id INTEGER NOT NULL REFERENCES recurring_events (id) ON DELETE CASCADE,
  date               TEXT    NOT NULL CHECK (date(date) IS date),
  created_at         TEXT    NOT NULL,
  UNIQUE (recurring_event_id, date)
);

ALTER TABLE tasks ADD COLUMN kind TEXT NOT NULL DEFAULT 'other' CHECK (kind IN (
  'report', 'exam', 'assignment', 'presentation', 'group_project', 'catch_up', 'other'));
ALTER TABLE tasks ADD COLUMN effort_minutes INTEGER
  CHECK (effort_minutes IS NULL OR effort_minutes BETWEEN 15 AND 1440);
ALTER TABLE events ADD COLUMN task_id INTEGER REFERENCES tasks (id) ON DELETE SET NULL;

CREATE TABLE pending_actions_v3 (
  id          INTEGER PRIMARY KEY,
  action      TEXT NOT NULL CHECK (action IN (
                'add_task', 'complete_task', 'delete_task',
                'add_event', 'complete_event', 'delete_event',
                'add_recurring_event', 'delete_recurring_event', 'record_absence')),
  payload     TEXT NOT NULL CHECK (json_valid(payload)),
  summary     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'failed')),
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  resolved_at TEXT,
  result      TEXT CHECK (result IS NULL OR json_valid(result))
);
INSERT INTO pending_actions_v3 SELECT * FROM pending_actions;
DROP TABLE pending_actions;
ALTER TABLE pending_actions_v3 RENAME TO pending_actions;
CREATE INDEX pending_actions_status ON pending_actions (status, created_at);
"""


def migrate(conn: sqlite3.Connection) -> None:
    """DB の版が古ければ、足りない版の分だけテーブルを作って版を上げる。何度呼んでもよい。"""
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    if version >= SCHEMA_VERSION:
        return
    with conn:
        for target, script in ((1, _V1), (2, _V2), (3, _V3)):
            if version < target:
                conn.executescript(script)
        conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
