"""JARVIS の記憶（INT-6-2）のテスト。

OpenClaw の標準の記憶は、画面と声が使う HTTP の口の会話では働かないため、メモを PC の中の SQLite に
保存し、別の会話から探せるようにする。メモは承認なしで保存する（タスク・予定と違い、計画や表示を変えない）。
"""

import asyncio
import sqlite3
from collections.abc import Iterator
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from fastmcp import Client
from fastmcp.exceptions import ToolError

from jarvis_tools import memories, schema
from jarvis_tools.api import create_app
from jarvis_tools.config import Settings
from jarvis_tools.db import connect
from jarvis_tools.errors import InvalidArgumentError, NotFoundError
from jarvis_tools.mcp_server import create_mcp
from jarvis_tools.schema import SCHEMA_VERSION, migrate

JST = timezone(timedelta(hours=9))
NOW = datetime(2026, 12, 21, 20, 0, tzinfo=JST)


@pytest.fixture
def conn(tmp_path: Path) -> Iterator[sqlite3.Connection]:
    c = connect(tmp_path / "jarvis.db")
    migrate(c)
    yield c
    c.close()


# --- DB の版 ---


def test_版1のdbに記憶のテーブルを足しても今のデータは残る(tmp_path: Path) -> None:
    c = connect(tmp_path / "jarvis.db")
    c.executescript(schema._V1)
    c.execute("INSERT INTO tasks (title, created_at, updated_at) VALUES ('残すタスク', 'x', 'x')")
    c.execute("PRAGMA user_version = 1")
    c.commit()
    migrate(c)
    assert c.execute("PRAGMA user_version").fetchone()[0] == SCHEMA_VERSION
    assert c.execute("SELECT title FROM tasks").fetchone()[0] == "残すタスク"
    assert memories.list_memories(c).items == []
    c.close()


# --- 覚える・探す・消す ---


def test_覚えたメモは前後の空白を除いて保存する(conn: sqlite3.Connection) -> None:
    memo = memories.remember(conn, text="  ゼミの発表のテーマは「虹色ラッコ」  ", now=NOW)
    assert memo.id == 1
    assert memo.text == "ゼミの発表のテーマは「虹色ラッコ」"
    assert memo.created_at == "2026-12-21T20:00:00+09:00"


def test_空と500文字を超えるメモは断る(conn: sqlite3.Connection) -> None:
    with pytest.raises(InvalidArgumentError, match="1〜500 文字"):
        memories.remember(conn, text="  ", now=NOW)
    with pytest.raises(InvalidArgumentError):
        memories.remember(conn, text="あ" * 501, now=NOW)
    memories.remember(conn, text="あ" * 500, now=NOW)


def test_言い回しが違っても日本語の言葉の重なりで見つける(conn: sqlite3.Connection) -> None:
    memories.remember(
        conn, text="12月28日（月）にゼミで「虹色ラッコ」というテーマの発表がある", now=NOW
    )
    memories.remember(conn, text="コーヒーより紅茶が好き", now=NOW)
    found = memories.recall(conn, query="ゼミの発表のテーマ").items
    assert [m.id for m in found] == [1]


def test_空白や読点で区切った言葉のどれかが当たれば出し多く当たる順に並べる(
    conn: sqlite3.Connection,
) -> None:
    memories.remember(conn, text="バイトは火曜と金曜", now=NOW)
    memories.remember(conn, text="火曜の 2 限は統計学で、バイトの前に課題を出す", now=NOW)
    memories.remember(conn, text="紅茶が好き", now=NOW)
    found = memories.recall(conn, query="統計学、バイト").items
    assert [m.id for m in found] == [2, 1]


def test_何も当たらなければ空(conn: sqlite3.Connection) -> None:
    memories.remember(conn, text="紅茶が好き", now=NOW)
    assert memories.recall(conn, query="サッカー部の合宿").items == []


def test_言葉を省くと新しい順に最近のメモを返す(conn: sqlite3.Connection) -> None:
    for i in range(25):
        memories.remember(conn, text=f"メモ {i}", now=NOW)
    found = memories.recall(conn, query="").items
    assert len(found) == memories.RECALL_LIMIT
    assert found[0].text == "メモ 24"


def test_記号はそのままの文字として探す(conn: sqlite3.Connection) -> None:
    memories.remember(conn, text="達成率は 100% にしたい", now=NOW)
    memories.remember(conn, text="ほかのメモ", now=NOW)
    assert [m.id for m in memories.recall(conn, query="100%").items] == [1]


def test_消すとメモがなくなり消したものを返す(conn: sqlite3.Connection) -> None:
    memories.remember(conn, text="紅茶が好き", now=NOW)
    gone = memories.forget(conn, 1)
    assert gone.text == "紅茶が好き"
    assert memories.list_memories(conn).items == []
    with pytest.raises(NotFoundError, match="メモ 1 は見つかりません"):
        memories.forget(conn, 1)


# --- MCP（AI が使う） ---


def call(db_path: Path, tool: str, args: dict[str, Any]) -> Any:
    mcp = create_mcp(db_path, today=lambda: date(2026, 12, 21), now=lambda: NOW)

    async def run() -> Any:
        async with Client(mcp) as client:
            result = await client.call_tool(tool, args)
            return result.structured_content

    return asyncio.run(run())


def test_rememberは承認なしですぐ保存し読み上げの文を返す(tmp_path: Path) -> None:
    db = tmp_path / "jarvis.db"
    data = call(db, "remember", {"text": "コーヒーより紅茶が好き"})
    assert data["status"] == "done"
    assert data["summary"] == "「コーヒーより紅茶が好き」を覚えました"
    assert data["item"]["id"] == 1
    found = call(db, "recall", {"query": "紅茶"})
    assert [m["text"] for m in found["items"]] == ["コーヒーより紅茶が好き"]


def test_長いメモの読み上げの文は30文字で切る(tmp_path: Path) -> None:
    data = call(tmp_path / "jarvis.db", "remember", {"text": "あ" * 40})
    assert data["summary"] == f"「{'あ' * 30}…」を覚えました"


def test_forgetで消せてないidはnot_found(tmp_path: Path) -> None:
    db = tmp_path / "jarvis.db"
    call(db, "remember", {"text": "紅茶が好き"})
    assert call(db, "forget", {"memory_id": 1})["summary"] == "「紅茶が好き」を忘れました"
    with pytest.raises(ToolError, match=r"^not_found: メモ 1 は見つかりません"):
        call(db, "forget", {"memory_id": 1})


# --- 画面用の HTTP API ---


@pytest.fixture
def client(tmp_path: Path) -> Iterator[TestClient]:
    with TestClient(
        create_app(Settings(port=0, data_dir=tmp_path), now=lambda: NOW),
        base_url="http://127.0.0.1:8700",
    ) as c:
        yield c


def test_画面からメモの一覧を見て消せる(client: TestClient, tmp_path: Path) -> None:
    c = connect(tmp_path / "jarvis.db")
    migrate(c)
    memories.remember(c, text="古いメモ", now=NOW)
    memories.remember(c, text="新しいメモ", now=NOW)
    c.close()
    listed = client.get("/memories").json()["items"]
    assert [m["text"] for m in listed] == ["新しいメモ", "古いメモ"]
    res = client.delete("/memories/1")
    assert res.status_code == 200
    assert res.json()["text"] == "古いメモ"
    assert [m["id"] for m in client.get("/memories").json()["items"]] == [2]
    missing = client.delete("/memories/1")
    assert missing.status_code == 404
    assert missing.json()["code"] == "not_found"
