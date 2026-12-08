"""今日と、この先の日付・曜日の早見表（get_today）のテスト。

AI は曜日の計算を間違えやすい（INT-5-1 の評価で「今週の金曜」を土曜の日付にした）ので、
コードで決めた表を渡す。週は月曜始まり。
"""

import asyncio
from datetime import date
from pathlib import Path
from typing import Any

from fastmcp import Client

from jarvis_tools.dates import today_info
from jarvis_tools.mcp_server import create_mcp

TUE = date(2026, 12, 8)  # 火曜


def test_今日の日付と曜日を返す() -> None:
    info = today_info(TUE)
    assert info.today == "2026-12-08"
    assert info.weekday == "火"


def test_この先14日を今日明日と今週来週の曜日で呼べる() -> None:
    days = today_info(TUE).days
    assert len(days) == 14
    assert days[0].date == "2026-12-08"
    assert days[0].names == ["今日", "今週の火曜"]
    assert days[1].names == ["明日", "今週の水曜"]
    assert days[2].names == ["明後日", "今週の木曜"]
    friday = next(d for d in days if "今週の金曜" in d.names)
    assert friday.date == "2026-12-11"
    assert friday.weekday == "金"
    monday = next(d for d in days if "来週の月曜" in d.names)
    assert monday.date == "2026-12-14"


def test_日曜は今週の最後の日で次の日から来週() -> None:
    days = today_info(date(2026, 12, 13)).days  # 日曜
    assert days[0].names == ["今日", "今週の日曜"]
    assert days[1].names == ["明日", "来週の月曜"]


def test_土曜には今週の金曜は過ぎているので表に出ない() -> None:
    days = today_info(date(2026, 12, 12)).days  # 土曜
    assert not any("今週の金曜" in d.names for d in days)
    assert next(d for d in days if "来週の金曜" in d.names).date == "2026-12-18"


def test_再来週の日は曜日だけで呼ぶ() -> None:
    last = today_info(TUE).days[-1]
    assert last.date == "2026-12-21"
    assert last.names == ["再来週の月曜"]


def test_get_todayツールで同じ表を返す(tmp_path: Path) -> None:
    mcp = create_mcp(tmp_path / "jarvis.db", today=lambda: TUE)

    async def run() -> Any:
        async with Client(mcp) as client:
            return (await client.call_tool("get_today", {})).structured_content

    data = asyncio.run(run())
    assert data["today"] == "2026-12-08"
    assert data["weekday"] == "火"
    assert data["days"][3] == {"date": "2026-12-11", "weekday": "金", "names": ["今週の金曜"]}


def test_get_todayの説明は今日の曜日や返事に曜日を書くときにも使うよう伝える(
    tmp_path: Path,
) -> None:
    # INT-5-1 の後: 「今日は 12 月 8 日（月）」と、ツールを呼ばずに曜日を間違えた（正しくは火）
    mcp = create_mcp(tmp_path / "jarvis.db", today=lambda: TUE)

    async def run() -> str:
        async with Client(mcp) as client:
            tools = {t.name: t for t in await client.list_tools()}
            return tools["get_today"].description or ""

    description = asyncio.run(run())
    assert "今日の日付や曜日を聞かれたとき" in description
    assert "返事に曜日を書くとき" in description
    assert "使わなくてよい" not in description
