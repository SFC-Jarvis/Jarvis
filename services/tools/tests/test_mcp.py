import asyncio
from datetime import date
from pathlib import Path
from typing import Any

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError

from jarvis_tools.db import connect
from jarvis_tools.mcp_server import create_mcp
from jarvis_tools.schema import migrate

TODAY = date(2026, 12, 2)
NOW = "2026-12-01T09:00:00+09:00"


def call(db_path: Path, tool: str, args: dict[str, Any]) -> Any:
    mcp = create_mcp(db_path, today=lambda: TODAY)

    async def run() -> Any:
        async with Client(mcp) as client:
            result = await client.call_tool(tool, args)
            return result.structured_content

    return asyncio.run(run())


def seed_one(db_path: Path) -> None:
    conn = connect(db_path)
    migrate(conn)
    conn.execute(
        "INSERT INTO tasks (title, due_date, created_at, updated_at) VALUES (?, ?, ?, ?)",
        ("レポートを書く", "2026-12-05", NOW, NOW),
    )
    conn.execute(
        "INSERT INTO events (title, start_at, created_at, updated_at) VALUES (?, ?, ?, ?)",
        ("授業", "2026-12-02T10:40:00+09:00", NOW, NOW),
    )
    conn.commit()
    conn.close()


def test_pingツールはpongを返す(tmp_path: Path) -> None:
    assert call(tmp_path / "jarvis.db", "ping", {}) == {"result": "pong"}


def test_list_tasksはタスクの一覧を返す(tmp_path: Path) -> None:
    db = tmp_path / "jarvis.db"
    seed_one(db)
    data = call(db, "list_tasks", {})
    assert data["truncated"] is False
    assert data["items"][0]["title"] == "レポートを書く"
    assert data["items"][0]["due_date"] == "2026-12-05"


def test_list_eventsは日付を省略すると今日の予定を返す(tmp_path: Path) -> None:
    db = tmp_path / "jarvis.db"
    seed_one(db)
    data = call(db, "list_events", {})
    assert [e["title"] for e in data["items"]] == ["授業"]


def test_dbがまだなくても空の一覧を返す(tmp_path: Path) -> None:
    data = call(tmp_path / "new" / "jarvis.db", "list_tasks", {})
    assert data == {"items": [], "truncated": False}


def test_日付の形が違うとinvalid_argumentのエラーになる(tmp_path: Path) -> None:
    with pytest.raises(ToolError, match=r"^invalid_argument: "):
        call(tmp_path / "jarvis.db", "list_tasks", {"due_on_or_before": "12月5日"})


def test_list_eventsとlist_tasksは名前の一部で探せる(tmp_path: Path) -> None:
    db = tmp_path / "jarvis.db"
    seed_one(db)
    events = call(db, "list_events", {"title_contains": "授業"})
    assert [e["title"] for e in events["items"]] == ["授業"]
    assert events["items"][0]["weekday"] == "水"
    tasks = call(db, "list_tasks", {"title_contains": "レポート"})
    assert tasks["items"][0]["due_weekday"] == "土"
