"""タスク・予定の読み書き（リポジトリ層）。SQL はここだけに書く。

MCP ツール（mcp_server.py）と画面用 HTTP API（DT-5-2）の両方がここを呼ぶ。
"""

import sqlite3
from datetime import date, datetime, timedelta, tzinfo

from jarvis_tools import recurring
from jarvis_tools.errors import ConflictError, InvalidArgumentError, NotFoundError
from jarvis_tools.inputs import parse_date, parse_new_event, parse_new_task, timestamp
from jarvis_tools.models import Event, EventList, Task, TaskList

__all__ = [
    "ConflictError",
    "InvalidArgumentError",
    "NotFoundError",
    "add_event",
    "add_task",
    "complete_event",
    "complete_task",
    "count_all",
    "delete_event",
    "delete_task",
    "get_event",
    "get_task",
    "insert_event",
    "insert_task",
    "list_events",
    "list_tasks",
]

LIST_LIMIT = 50
_TASK_STATUSES = {"open", "done", "all"}


def _title_filter(title_contains: str, where: list[str], params: list[object]) -> None:
    """名前の一部で絞る条件を足す。

    空白（半角・全角）の有無は無視し、% と _ はそのままの文字として扱う。

    AI が「QA用」を「QA 用」のように書き換えて渡しても見つかるようにする（QA-5-1 の T3）
    """
    needle = _strip_spaces(title_contains)
    escaped = needle.replace("!", "!!").replace("%", "!%").replace("_", "!_")
    where.append("replace(replace(title, ' ', ''), ?, '') LIKE ? ESCAPE '!'")
    params += [_FULL_SPACE, f"%{escaped}%"]


_FULL_SPACE = "　"


def _strip_spaces(text: str) -> str:
    return text.replace(" ", "").replace(_FULL_SPACE, "")


def list_tasks(
    conn: sqlite3.Connection,
    status: str = "open",
    due_on_or_before: str | None = None,
    title_contains: str | None = None,
) -> TaskList:
    """タスクの一覧。期限の近い順で、期限なしは最後。最大 50 件。

    title_contains で名前の一部で絞れる（空白の有無は無視する）。
    """
    if status not in _TASK_STATUSES:
        raise InvalidArgumentError("status は open・done・all のどれかにしてください")
    where: list[str] = []
    params: list[object] = []
    if status != "all":
        where.append("status = ?")
        params.append(status)
    if due_on_or_before is not None:
        parse_date(due_on_or_before, "due_on_or_before")
        where.append("due_date IS NOT NULL AND due_date <= ?")
        params.append(due_on_or_before)
    if title_contains:
        _title_filter(title_contains, where, params)
    sql = "SELECT * FROM tasks"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY due_date IS NULL, due_date, id LIMIT ?"
    params.append(LIST_LIMIT + 1)
    rows = conn.execute(sql, params).fetchall()
    return TaskList(
        items=[Task(**dict(r)) for r in rows[:LIST_LIMIT]], truncated=len(rows) > LIST_LIMIT
    )


# 名前で探して日付を省いたとき、毎週の予定を展開する日数（今日から）
TITLE_SEARCH_RECURRING_DAYS = 7


def list_events(
    conn: sqlite3.Connection,
    *,
    today: date,
    tz: tzinfo | None = None,
    from_date: str | None = None,
    to_date: str | None = None,
    title_contains: str | None = None,
) -> EventList:
    """予定の一覧。日付を省略すると今日だけ。始まりの早い順（終日の予定が先）。最大 50 件。

    毎週の繰り返しの予定（DT-6-4）も、その日の時刻に展開して混ぜる（id は None）。tz は展開した
    時刻の時差（省略すると PC のタイムゾーン）。
    title_contains で名前の一部で絞れる。そのとき日付を両方省略すると、ふつうの予定は全期間から探し
    （名前で言われた予定が今日の範囲の外にあって見つからなかったため。QA-5-1 の T8）、
    毎週の予定はこの先 7 日分を出す
    """
    where: list[str] = []
    params: list[object] = []
    if title_contains and from_date is None and to_date is None:
        start = today
        end = today + timedelta(days=TITLE_SEARCH_RECURRING_DAYS - 1)
    else:
        start = parse_date(from_date, "from_date") if from_date is not None else today
        end = parse_date(to_date, "to_date") if to_date is not None else start
        if end < start:
            raise InvalidArgumentError(
                "終わりの日（to_date）は始まりの日（from_date）以降にしてください"
            )
        where.append("substr(start_at, 1, 10) BETWEEN ? AND ?")
        params += [start.isoformat(), end.isoformat()]
    if title_contains:
        _title_filter(title_contains, where, params)
    sql = "SELECT * FROM events"
    if where:
        sql += " WHERE " + " AND ".join(where)
    params.append(LIST_LIMIT + 1)
    rows = conn.execute(sql + " ORDER BY start_at, id LIMIT ?", params).fetchall()
    items = [Event(**{**dict(r), "all_day": bool(r["all_day"])}) for r in rows]
    items += recurring.occurrences(
        conn,
        start=start,
        end=end,
        tz=tz or _local_tz(),
        title_contains=title_contains,
    )
    items.sort(key=lambda e: (e.start_at, e.id is None, e.id or e.recurring_event_id or 0))
    return EventList(items=items[:LIST_LIMIT], truncated=len(items) > LIST_LIMIT)


def _local_tz() -> tzinfo:
    """PC のタイムゾーン（astimezone() は必ず時差を付ける）。"""
    tz = datetime.now().astimezone().tzinfo
    if tz is None:  # pragma: no cover
        raise RuntimeError("PC のタイムゾーンを読めません")
    return tz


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
    kind: str = "other",
    effort_minutes: int | None = None,
) -> int:
    """タスクを 1 件入れて ID を返す（承認を通さない。テスト用データと、承認後の実行に使う）。"""
    cur = conn.execute(
        "INSERT INTO tasks (title, notes, due_date, status, created_at, updated_at, completed_at,"
        " kind, effort_minutes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            title,
            notes,
            due_date,
            "done" if done else "open",
            now,
            now,
            now if done else None,
            kind,
            effort_minutes,
        ),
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
    notes: str = "",
) -> int:
    """予定を 1 件入れて ID を返す（承認を通さない。テスト用データと、承認後の実行に使う）。"""
    cur = conn.execute(
        "INSERT INTO events"
        " (title, notes, location, start_at, end_at, all_day, created_at, updated_at)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (title, notes, location, start_at, end_at, int(all_day), now, now),
    )
    return int(cur.lastrowid or 0)


# --- 追加・完了・削除（DT-5-1）---
# MCP ツールと画面用 HTTP API（DT-5-2）が呼ぶ。入力を確かめてから 1 つのトランザクションで変え、
# 変えた後のもの（削除は消す前のもの）を返す。now は時差付きの現在時刻（PC のタイムゾーン）。


def get_task(conn: sqlite3.Connection, task_id: int) -> Task:
    row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    if row is None:
        raise NotFoundError(
            f"タスク {task_id} は見つかりません。list_tasks で ID を確かめてください"
        )
    return Task(**dict(row))


def get_event(conn: sqlite3.Connection, event_id: int) -> Event:
    row = conn.execute("SELECT * FROM events WHERE id = ?", (event_id,)).fetchone()
    if row is None:
        raise NotFoundError(
            f"予定 {event_id} は見つかりません。list_events で ID を確かめてください"
        )
    return Event(**{**dict(row), "all_day": bool(row["all_day"])})


def add_task(
    conn: sqlite3.Connection,
    *,
    title: str,
    now: datetime,
    due_date: str | None = None,
    notes: str = "",
    kind: str = "other",
    effort_minutes: int | None = None,
) -> Task:
    """タスクを追加する。タイトルは 1〜100 文字、期限は YYYY-MM-DD、メモは 1000 文字まで。

    kind は作業の種類（プロフィールの雛形）、effort_minutes は作業の大きさ（15〜1440 分。省略可）。
    """
    new = parse_new_task(title, due_date, notes, kind, effort_minutes)
    with conn:
        task_id = insert_task(
            conn,
            title=new.title,
            due_date=new.due_date,
            notes=new.notes,
            kind=new.kind,
            effort_minutes=new.effort_minutes,
            now=timestamp(now),
        )
        return get_task(conn, task_id)


def complete_task(conn: sqlite3.Connection, task_id: int, *, now: datetime) -> Task:
    """タスクを完了にする。すでに完了なら ConflictError。"""
    with conn:
        task = get_task(conn, task_id)
        if task.status == "done":
            raise ConflictError(f"タスク {task_id} はすでに完了しています")
        at = timestamp(now)
        conn.execute(
            "UPDATE tasks SET status = 'done', completed_at = ?, updated_at = ? WHERE id = ?",
            (at, at, task_id),
        )
        return get_task(conn, task_id)


def delete_task(conn: sqlite3.Connection, task_id: int) -> Task:
    """タスクを本当に消す（ゴミ箱に残さない）。消したものを返す。"""
    with conn:
        task = get_task(conn, task_id)
        conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
        return task


def add_event(
    conn: sqlite3.Connection,
    *,
    title: str,
    start_at: str,
    now: datetime,
    end_at: str | None = None,
    all_day: bool = False,
    location: str = "",
    notes: str = "",
) -> Event:
    """予定を追加する。時刻は時差付きで受け取り、now と同じタイムゾーンにそろえて保存する。

    終日の予定（all_day=True）は start_at・end_at を YYYY-MM-DD で受け取る。
    """
    if now.tzinfo is None:
        raise ValueError("now には時差付きの時刻を渡してください")
    new = parse_new_event(
        title=title,
        start_at=start_at,
        end_at=end_at,
        all_day=all_day,
        location=location,
        notes=notes,
        tz=now.tzinfo,
    )
    with conn:
        event_id = insert_event(
            conn,
            title=new.title,
            start_at=new.start_at,
            end_at=new.end_at,
            all_day=new.all_day,
            location=new.location,
            notes=new.notes,
            now=timestamp(now),
        )
        return get_event(conn, event_id)


def complete_event(conn: sqlite3.Connection, event_id: int, *, now: datetime) -> Event:
    """予定を完了にする。すでに完了なら ConflictError。"""
    with conn:
        event = get_event(conn, event_id)
        if event.status == "done":
            raise ConflictError(f"予定 {event_id} はすでに完了しています")
        at = timestamp(now)
        conn.execute(
            "UPDATE events SET status = 'done', completed_at = ?, updated_at = ? WHERE id = ?",
            (at, at, event_id),
        )
        return get_event(conn, event_id)


def delete_event(conn: sqlite3.Connection, event_id: int) -> Event:
    """予定を本当に消す。消したものを返す。"""
    with conn:
        event = get_event(conn, event_id)
        conn.execute("DELETE FROM events WHERE id = ?", (event_id,))
        return event
