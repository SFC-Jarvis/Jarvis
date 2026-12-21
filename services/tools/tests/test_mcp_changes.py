"""追加・完了・削除の MCP ツール（DT-5-1・DT-6-1 で承認待ちに変えた）のテスト。

返事の形は docs/ARCHITECTURE.md「変更の結果の形」。
"""

import asyncio
import logging
import sqlite3
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytest
from fastmcp import Client
from fastmcp.exceptions import ToolError

from jarvis_tools import approvals, repository
from jarvis_tools.db import connect
from jarvis_tools.mcp_server import create_mcp
from jarvis_tools.schema import migrate

JST = timezone(timedelta(hours=9))
NOW = datetime(2026, 12, 2, 9, 0, tzinfo=JST)


def call(db_path: Path, tool: str, args: dict[str, Any]) -> Any:
    mcp = create_mcp(db_path, today=lambda: date(2026, 12, 2), now=lambda: NOW)

    async def run() -> Any:
        async with Client(mcp) as client:
            result = await client.call_tool(tool, args)
            return result.structured_content

    return asyncio.run(run())


def test_add_taskは追加せずに承認待ちと承認を求める文を返す(tmp_path: Path) -> None:
    db = tmp_path / "jarvis.db"
    data = call(db, "add_task", {"title": "社会学のレポート", "due_date": "2026-12-05"})
    assert data["status"] == "pending"
    assert data["summary"] == (
        "タスク「社会学のレポート」（締切 12月5日）を追加します。よろしいですか？"
    )
    assert data["pending_id"] == 1
    assert data["item"] is None
    assert call(db, "list_tasks", {})["items"] == []


def test_期限なしのタスクの文には締切を入れない(tmp_path: Path) -> None:
    data = call(tmp_path / "jarvis.db", "add_task", {"title": "会計をまとめる"})
    assert data["summary"] == "タスク「会計をまとめる」を追加します。よろしいですか？"


def seed_task_and_event(db: Path) -> None:
    conn = connect(db)
    migrate(conn)
    repository.add_task(conn, title="英語の課題", now=NOW)
    repository.add_event(conn, title="面談", start_at="2026-12-02T15:00:00+09:00", now=NOW)
    conn.close()


def test_完了と削除のツールは承認待ちを返し何も変えない(tmp_path: Path) -> None:
    db = tmp_path / "jarvis.db"
    seed_task_and_event(db)
    results = [
        call(db, "complete_task", {"task_id": 1}),
        call(db, "delete_task", {"task_id": 1}),
        call(db, "complete_event", {"event_id": 1}),
        call(db, "delete_event", {"event_id": 1}),
    ]
    assert [(r["status"], r["pending_id"]) for r in results] == [
        ("pending", 1),
        ("pending", 2),
        ("pending", 3),
        ("pending", 4),
    ]
    assert [r["summary"] for r in results] == [
        "タスク「英語の課題」を完了にします。よろしいですか？",
        "タスク「英語の課題」を削除します。よろしいですか？",
        "予定「面談」を完了にします。よろしいですか？",
        "予定「面談」を削除します。よろしいですか？",
    ]
    assert call(db, "list_tasks", {})["items"][0]["status"] == "open"
    assert call(db, "list_events", {})["items"][0]["status"] == "scheduled"


def test_add_eventは追加せずに日時を承認を求める文に入れる(tmp_path: Path) -> None:
    db = tmp_path / "jarvis.db"
    data = call(
        db,
        "add_event",
        {
            "title": "バイト",
            "start_at": "2026-12-02T18:00:00+09:00",
            "end_at": "2026-12-02T22:00:00+09:00",
        },
    )
    assert data["status"] == "pending"
    assert data["summary"] == "予定「バイト」（12月2日 18:00〜22:00）を追加します。よろしいですか？"
    assert call(db, "list_events", {})["items"] == []


def test_日をまたぐ予定と終日の予定の文(tmp_path: Path) -> None:
    db = tmp_path / "jarvis.db"
    night = call(
        db,
        "add_event",
        {
            "title": "夜勤",
            "start_at": "2026-12-02T22:00:00+09:00",
            "end_at": "2026-12-03T05:00:00+09:00",
        },
    )
    assert night["summary"] == (
        "予定「夜勤」（12月2日 22:00〜12月3日 05:00）を追加します。よろしいですか？"
    )
    fes = call(
        db,
        "add_event",
        {"title": "学園祭", "start_at": "2026-12-05", "end_at": "2026-12-06", "all_day": True},
    )
    assert fes["summary"] == "予定「学園祭」（12月5日〜12月6日 終日）を追加します。よろしいですか？"
    one = call(db, "add_event", {"title": "休講", "start_at": "2026-12-07", "all_day": True})
    assert one["summary"] == "予定「休講」（12月7日 終日）を追加します。よろしいですか？"


def test_aiが呼べるツールに承認と却下はない(tmp_path: Path) -> None:
    mcp = create_mcp(tmp_path / "jarvis.db")

    async def names() -> set[str]:
        async with Client(mcp) as client:
            return {t.name for t in await client.list_tools()}

    tools = asyncio.run(names())
    assert {"add_task", "complete_task", "delete_event"} <= tools
    assert not any("approv" in n or "reject" in n for n in tools)


def test_入力の誤りはinvalid_argumentのエラーになる(tmp_path: Path) -> None:
    with pytest.raises(ToolError, match=r"^invalid_argument: タイトル"):
        call(tmp_path / "jarvis.db", "add_task", {"title": " "})


def test_ないidはnot_foundのエラーになる(tmp_path: Path) -> None:
    with pytest.raises(ToolError, match=r"^not_found: タスク 5 は見つかりません"):
        call(tmp_path / "jarvis.db", "complete_task", {"task_id": 5})
    with pytest.raises(ToolError, match=r"^not_found: 予定 5 は見つかりません"):
        call(tmp_path / "jarvis.db", "delete_event", {"event_id": 5})


def test_完了済みをもう一度完了にするとconflictのエラーになる(tmp_path: Path) -> None:
    db = tmp_path / "jarvis.db"
    seed_task_and_event(db)
    conn = connect(db)
    repository.complete_task(conn, 1, now=NOW)
    conn.close()
    with pytest.raises(ToolError, match=r"^conflict: タスク 1 はすでに完了しています"):
        call(db, "complete_task", {"task_id": 1})


def test_dbの失敗はinternalのエラーにしてログにユーザーのデータを書かない(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def broken(*_args: object, **_kwargs: object) -> None:
        raise sqlite3.OperationalError("database is locked: 秘密の課題")

    monkeypatch.setattr(approvals, "request_add_task", broken)
    with (
        caplog.at_level(logging.ERROR),
        pytest.raises(ToolError, match=r"^internal: 保存に失敗しました$"),
    ):
        call(tmp_path / "jarvis.db", "add_task", {"title": "秘密の課題"})
    assert "OperationalError" in caplog.text
    assert "秘密の課題" not in caplog.text


def test_失敗した追加はdbに残らない(tmp_path: Path) -> None:
    db = tmp_path / "jarvis.db"
    with pytest.raises(ToolError):
        call(db, "add_event", {"title": "バイト", "start_at": "2026-12-02T18:00:00"})
    assert call(db, "list_events", {})["items"] == []
