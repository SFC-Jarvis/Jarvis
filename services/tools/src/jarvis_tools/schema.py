"""DB のテーブル（docs/ARCHITECTURE.md「データ設計・ツール仕様」）。

版 1: タスク・予定・承認待ち。版 2: 記憶（INT-6-2）。

`PRAGMA user_version` で版を持ち、足りない分だけ作る。3 人の PC の DB を消さずに更新するため。
"""

import sqlite3

SCHEMA_VERSION = 2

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


def migrate(conn: sqlite3.Connection) -> None:
    """DB の版が古ければ、足りない版の分だけテーブルを作って版を上げる。何度呼んでもよい。"""
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    if version >= SCHEMA_VERSION:
        return
    with conn:
        for target, script in ((1, _V1), (2, _V2)):
            if version < target:
                conn.executescript(script)
        conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
