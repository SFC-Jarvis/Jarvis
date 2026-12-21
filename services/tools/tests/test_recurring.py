"""毎週の繰り返しの予定と欠席（DT-6-4）のテスト。

繰り返しの予定は、一覧（list_events）と今日の予定に、その日の時刻に展開して出す。
追加・削除・欠席の記録は承認待ちになる（DT-6-1）。2026-12-21 は月曜。
"""

import asyncio
import sqlite3
from collections.abc import Iterator
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError

from jarvis_tools import approvals, recurring, repository, schema
from jarvis_tools.db import connect
from jarvis_tools.errors import ConflictError, InvalidArgumentError, NotFoundError
from jarvis_tools.mcp_server import create_mcp

JST = timezone(timedelta(hours=9))
MONDAY = date(2026, 12, 21)
NOW = datetime(2026, 12, 21, 8, 0, tzinfo=JST)


@pytest.fixture
def conn(tmp_path: Path) -> Iterator[sqlite3.Connection]:
    c = connect(tmp_path / "jarvis.db")
    schema.migrate(c)
    yield c
    c.close()


def add(conn: sqlite3.Connection, **kw: Any) -> int:
    """承認待ちを作って承認する（利用者が承認カードを押す代わり）。"""
    args: dict[str, Any] = {
        "title": "社会学",
        "weekday": "月",
        "start_time": "10:40",
        "end_time": "12:10",
        "kind": "class",
        "location": "",
        "notes": "",
        "starts_on": None,
        "ends_on": None,
    }
    args.update(kw)
    req = approvals.request_add_recurring_event(conn, now=NOW, **args)
    result = approvals.approve(conn, req.pending_id, now=NOW)
    assert result.item is not None
    return int(result.item.id or 0)


def titles(conn: sqlite3.Connection, **kw: Any) -> list[tuple[str, str]]:
    items = repository.list_events(conn, today=MONDAY, tz=JST, **kw).items
    return [(e.title, e.start_at) for e in items]


# --- DB の版 ---


def test_版2のdbを版3にしてもタスク予定承認待ちメモは残る(tmp_path: Path) -> None:
    c = connect(tmp_path / "jarvis.db")
    c.executescript(schema._V1)
    c.executescript(schema._V2)
    c.execute("PRAGMA user_version = 2")
    c.execute("INSERT INTO tasks (title, created_at, updated_at) VALUES ('残すタスク', 'x', 'x')")
    c.execute(
        "INSERT INTO pending_actions (action, payload, summary, created_at, expires_at)"
        " VALUES ('add_task', '{}', 's', 'x', 'y')"
    )
    c.execute("INSERT INTO memories (text, created_at) VALUES ('残すメモ', 'x')")
    c.commit()
    schema.migrate(c)
    assert c.execute("PRAGMA user_version").fetchone()[0] == schema.SCHEMA_VERSION == 3
    task = repository.list_tasks(c).items[0]
    assert (task.title, task.kind, task.effort_minutes) == ("残すタスク", "other", None)
    assert c.execute("SELECT action FROM pending_actions").fetchone()[0] == "add_task"
    assert c.execute("SELECT text FROM memories").fetchone()[0] == "残すメモ"
    c.close()


# --- 追加と一覧 ---


def test_追加は承認待ちになり承認するまで一覧に出ない(conn: sqlite3.Connection) -> None:
    req = approvals.request_add_recurring_event(
        conn,
        title=" 社会学 ",
        weekday="月曜",
        start_time="10:40",
        end_time="12:10",
        kind="class",
        location="Ω11",
        notes="",
        starts_on=None,
        ends_on=None,
        now=NOW,
    )
    assert (
        req.summary
        == "毎週の予定「社会学」（月曜 10:40〜12:10・授業）を追加します。よろしいですか？"
    )
    assert recurring.list_recurring_events(conn).items == []
    approvals.approve(conn, req.pending_id, now=NOW)
    r = recurring.list_recurring_events(conn).items[0]
    assert (r.title, r.weekday, r.start_time, r.end_time, r.kind, r.location) == (
        "社会学",
        "月",
        "10:40",
        "12:10",
        "class",
        "Ω11",
    )


def test_今日の予定に繰り返しの予定を時刻の順に混ぜて出す(conn: sqlite3.Connection) -> None:
    add(conn, title="統計", start_time="13:00", end_time="14:30")
    add(conn)
    add(conn, title="火曜の授業", weekday="火", start_time="09:00", end_time="10:30")
    repository.add_event(conn, title="面談", start_at="2026-12-21T12:15:00+09:00", now=NOW)
    repository.add_event(conn, title="学園祭", start_at="2026-12-21", all_day=True, now=NOW)
    assert titles(conn) == [
        ("学園祭", "2026-12-21"),
        ("社会学", "2026-12-21T10:40:00+09:00"),
        ("面談", "2026-12-21T12:15:00+09:00"),
        ("統計", "2026-12-21T13:00:00+09:00"),
    ]
    occ = repository.list_events(conn, today=MONDAY, tz=JST).items[1]
    assert occ.id is None
    assert occ.recurring_event_id == 2
    assert (occ.kind, occ.absent, occ.weekday, occ.end_at) == (
        "class",
        False,
        "月",
        "2026-12-21T12:10:00+09:00",
    )


def test_期間の中の同じ曜日にだけ出る(conn: sqlite3.Connection) -> None:
    add(conn, starts_on="2026-12-22", ends_on="2027-01-11")
    week = titles(conn, from_date="2026-12-21", to_date="2027-01-31")
    assert [s[:10] for _, s in week] == ["2026-12-28", "2027-01-04", "2027-01-11"]


def test_名前で探して日付を省くと繰り返しはこの先7日分を出す(conn: sqlite3.Connection) -> None:
    add(conn)
    add(conn, title="バイト", kind="part_time", start_time="18:00", end_time="22:00")
    found = titles(conn, title_contains="社会 学")
    assert [s[:10] for _, s in found] == ["2026-12-21"]


def test_繰り返しの予定の一覧は曜日と時刻の順で名前で絞れる(conn: sqlite3.Connection) -> None:
    add(conn, title="火曜の授業", weekday="火", start_time="09:00", end_time="10:30")
    add(conn, title="バイト", kind="part_time", start_time="18:00", end_time="22:00")
    add(conn)
    assert [r.title for r in recurring.list_recurring_events(conn).items] == [
        "社会学",
        "バイト",
        "火曜の授業",
    ]
    assert [
        r.title for r in recurring.list_recurring_events(conn, title_contains="バイト").items
    ] == ["バイト"]


@pytest.mark.parametrize(
    ("kw", "message"),
    [
        ({"weekday": "月火"}, "曜日"),
        ({"start_time": "25:00"}, "start_time"),
        ({"start_time": "12:10", "end_time": "10:40"}, "終わり"),
        ({"kind": "party"}, "種類"),
        ({"starts_on": "2027-01-11", "ends_on": "2026-12-22"}, "ends_on"),
        ({"title": " "}, "タイトル"),
    ],
)
def test_入力の誤りは承認待ちを作る前に断る(
    conn: sqlite3.Connection, kw: dict[str, Any], message: str
) -> None:
    with pytest.raises(InvalidArgumentError, match=message):
        add(conn, **kw)
    assert approvals.list_approvals(conn, now=NOW).items == []


# --- 欠席 ---


def test_欠席を承認するとその回にabsentが付く(conn: sqlite3.Connection) -> None:
    rid = add(conn)
    req = approvals.request_record_absence(conn, rid, date="2026-12-21", now=NOW)
    assert req.summary == "「社会学」（12月21日）を欠席として記録します。よろしいですか？"
    assert repository.list_events(conn, today=MONDAY, tz=JST).items[0].absent is False
    result = approvals.approve(conn, req.pending_id, now=NOW)
    assert result.summary == "「社会学」（12月21日）を欠席として記録しました"
    assert repository.list_events(conn, today=MONDAY, tz=JST).items[0].absent is True
    next_week = repository.list_events(conn, today=date(2026, 12, 28), tz=JST).items[0]
    assert next_week.absent is False
    assert [(a.date, a.title) for a in recurring.list_absences(conn)] == [("2026-12-21", "社会学")]


def test_その予定のない日の欠席と二重の欠席は断る(conn: sqlite3.Connection) -> None:
    rid = add(conn)
    with pytest.raises(InvalidArgumentError, match="月曜"):
        approvals.request_record_absence(conn, rid, date="2026-12-22", now=NOW)
    approvals.approve(
        conn,
        approvals.request_record_absence(conn, rid, date="2026-12-21", now=NOW).pending_id,
        now=NOW,
    )
    with pytest.raises(ConflictError, match="すでに欠席"):
        approvals.request_record_absence(conn, rid, date="2026-12-21", now=NOW)
    with pytest.raises(NotFoundError, match="毎週の予定 9 は見つかりません"):
        approvals.request_record_absence(conn, 9, date="2026-12-21", now=NOW)


# --- 削除 ---


def test_削除を承認すると一覧と欠席の記録から消える(conn: sqlite3.Connection) -> None:
    rid = add(conn)
    approvals.approve(
        conn,
        approvals.request_record_absence(conn, rid, date="2026-12-21", now=NOW).pending_id,
        now=NOW,
    )
    req = approvals.request_delete_recurring_event(conn, rid, now=NOW)
    assert req.summary == "毎週の予定「社会学」（月曜 10:40〜12:10）を削除します。よろしいですか？"
    assert len(titles(conn)) == 1
    approvals.approve(conn, req.pending_id, now=NOW)
    assert titles(conn) == []
    assert recurring.list_absences(conn) == []


# --- タスクの種類と大きさ ---


def test_タスクに作業の種類と大きさを付けられる(conn: sqlite3.Connection) -> None:
    req = approvals.request_add_task(
        conn,
        title="社会学のレポート",
        due_date="2026-12-25",
        notes="",
        kind="report",
        effort_minutes=180,
        now=NOW,
    )
    task = approvals.approve(conn, req.pending_id, now=NOW).item
    assert task is not None
    assert (getattr(task, "kind", None), getattr(task, "effort_minutes", None)) == ("report", 180)
    with pytest.raises(InvalidArgumentError, match="種類"):
        approvals.request_add_task(
            conn, title="x", due_date=None, notes="", kind="party", effort_minutes=None, now=NOW
        )
    with pytest.raises(InvalidArgumentError, match="effort_minutes"):
        approvals.request_add_task(
            conn, title="x", due_date=None, notes="", kind="other", effort_minutes=5, now=NOW
        )


# --- MCP ---


def call(db_path: Path, tool: str, args: dict[str, Any]) -> Any:
    mcp = create_mcp(db_path, today=lambda: MONDAY, now=lambda: NOW)

    async def run() -> Any:
        async with Client(mcp) as client:
            result = await client.call_tool(tool, args)
            return result.structured_content

    return asyncio.run(run())


def test_aiのツールで追加と欠席と削除は承認待ちを返す(tmp_path: Path) -> None:
    db = tmp_path / "jarvis.db"
    added = call(
        db,
        "add_recurring_event",
        {
            "title": "社会学",
            "weekday": "月",
            "start_time": "10:40",
            "end_time": "12:10",
            "kind": "class",
        },
    )
    assert (added["status"], added["pending_id"]) == ("pending", 1)
    assert call(db, "list_recurring_events", {})["items"] == []
    c = connect(db)
    approvals.approve(c, 1, now=NOW)
    c.close()
    listed = call(db, "list_recurring_events", {})["items"]
    assert [(r["id"], r["weekday"]) for r in listed] == [(1, "月")]
    today = call(db, "list_events", {})["items"]
    assert [(e["title"], e["recurring_event_id"], e["id"]) for e in today] == [("社会学", 1, None)]
    absent = call(db, "record_absence", {"recurring_event_id": 1, "date": "2026-12-21"})
    assert absent["status"] == "pending"
    deleted = call(db, "delete_recurring_event", {"recurring_event_id": 1})
    assert deleted["summary"].startswith("毎週の予定「社会学」")
    with pytest.raises(ToolError, match=r"^invalid_argument: "):
        call(
            db,
            "add_recurring_event",
            {"title": "x", "weekday": "x", "start_time": "1", "end_time": "2"},
        )
