"""タスク・予定の読み書き（リポジトリ層）。SQL はここだけに書く。

MCP ツール（mcp_server.py）と画面用 HTTP API（DT-5-2）の両方がここを呼ぶ。
"""

import re
import sqlite3
from datetime import date

from jarvis_tools.models import Event, EventList, Task, TaskList

LIST_LIMIT = 50
_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
_TASK_STATUSES = {"open", "done", "all"}


class InvalidArgumentError(ValueError):
    """引数の誤り。メッセージは利用者に言い直せる日本語にする。"""


def _parse_date(value: str, name: str) -> date:
    try:
        if _DATE.fullmatch(value):
            return date.fromisoformat(value)
    except ValueError:
        pass
    raise InvalidArgumentError(
        f"{name} は YYYY-MM-DD の形にしてください（例: 2026-12-05）。受け取った値: {value!r}"
    )


def list_tasks(
    conn: sqlite3.Connection, status: str = "open", due_on_or_before: str | None = None
) -> TaskList:
    """タスクの一覧。期限の近い順で、期限なしは最後。最大 50 件。"""
    if status not in _TASK_STATUSES:
        raise InvalidArgumentError("status は open・done・all のどれかにしてください")
    where: list[str] = []
    params: list[object] = []
    if status != "all":
        where.append("status = ?")
        params.append(status)
    if due_on_or_before is not None:
        _parse_date(due_on_or_before, "due_on_or_before")
        where.append("due_date IS NOT NULL AND due_date <= ?")
        params.append(due_on_or_before)
    sql = "SELECT * FROM tasks"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY due_date IS NULL, due_date, id LIMIT ?"
    params.append(LIST_LIMIT + 1)
    rows = conn.execute(sql, params).fetchall()
    return TaskList(
        items=[Task(**dict(r)) for r in rows[:LIST_LIMIT]], truncated=len(rows) > LIST_LIMIT
    )


def list_events(
    conn: sqlite3.Connection,
    *,
    today: date,
    from_date: str | None = None,
    to_date: str | None = None,
) -> EventList:
    """予定の一覧。日付を省略すると今日だけ。始まりの早い順（終日の予定が先）。最大 50 件。"""
    start = _parse_date(from_date, "from_date") if from_date is not None else today
    end = _parse_date(to_date, "to_date") if to_date is not None else start
    if end < start:
        raise InvalidArgumentError(
            "終わりの日（to_date）は始まりの日（from_date）以降にしてください"
        )
    rows = conn.execute(
        "SELECT * FROM events WHERE substr(start_at, 1, 10) BETWEEN ? AND ?"
        " ORDER BY start_at, id LIMIT ?",
        (start.isoformat(), end.isoformat(), LIST_LIMIT + 1),
    ).fetchall()
    items = [Event(**{**dict(r), "all_day": bool(r["all_day"])}) for r in rows[:LIST_LIMIT]]
    return EventList(items=items, truncated=len(rows) > LIST_LIMIT)


def count_all(conn: sqlite3.Connection) -> int:
    """タスクと予定の件数の合計（テスト用データを入れるかの判断に使う）。"""
    tasks = conn.execute("SELECT count(*) FROM tasks").fetchone()[0]
    events = conn.execute("SELECT count(*) FROM events").fetchone()[0]
    return int(tasks) + int(events)


def insert_task(
    conn: sqlite3.Connection,
    *,
    title: str,
    now: str,
    due_date: str | None = None,
    notes: str = "",
    done: bool = False,
) -> int:
    """タスクを 1 件入れて ID を返す（承認を通さない。テスト用データと、承認後の実行に使う）。"""
    cur = conn.execute(
        "INSERT INTO tasks (title, notes, due_date, status, created_at, updated_at, completed_at)"
        " VALUES (?, ?, ?, ?, ?, ?, ?)",
        (title, notes, due_date, "done" if done else "open", now, now, now if done else None),
    )
    return int(cur.lastrowid or 0)


def insert_event(
    conn: sqlite3.Connection,
    *,
    title: str,
    start_at: str,
    now: str,
    end_at: str | None = None,
    all_day: bool = False,
    location: str = "",
) -> int:
    """予定を 1 件入れて ID を返す（承認を通さない。テスト用データと、承認後の実行に使う）。"""
    cur = conn.execute(
        "INSERT INTO events (title, location, start_at, end_at, all_day, created_at, updated_at)"
        " VALUES (?, ?, ?, ?, ?, ?, ?)",
        (title, location, start_at, end_at, int(all_day), now, now),
    )
    return int(cur.lastrowid or 0)
