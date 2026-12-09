import sqlite3
from collections.abc import Iterator
from datetime import date
from pathlib import Path

import pytest

from jarvis_tools.db import connect
from jarvis_tools.repository import InvalidArgumentError, list_events, list_tasks
from jarvis_tools.schema import SCHEMA_VERSION, migrate

TODAY = date(2026, 12, 2)
NOW = "2026-12-01T09:00:00+09:00"


@pytest.fixture
def conn(tmp_path: Path) -> Iterator[sqlite3.Connection]:
    c = connect(tmp_path / "jarvis.db")
    migrate(c)
    yield c
    c.close()


def add_task(
    c: sqlite3.Connection, title: str, due: str | None = None, *, done: bool = False
) -> None:
    c.execute(
        "INSERT INTO tasks (title, due_date, status, created_at, updated_at, completed_at)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (title, due, "done" if done else "open", NOW, NOW, NOW if done else None),
    )


def add_event(c: sqlite3.Connection, title: str, start: str, *, all_day: bool = False) -> None:
    c.execute(
        "INSERT INTO events (title, start_at, all_day, created_at, updated_at)"
        " VALUES (?, ?, ?, ?, ?)",
        (title, start, int(all_day), NOW, NOW),
    )


def test_dbを作ると版1のテーブルができる(conn: sqlite3.Connection) -> None:
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    assert {"tasks", "events", "pending_actions"} <= tables
    assert conn.execute("PRAGMA user_version").fetchone()[0] == SCHEMA_VERSION


def test_dbを2回作っても壊れずデータが残る(conn: sqlite3.Connection) -> None:
    add_task(conn, "レポート")
    migrate(conn)
    assert len(list_tasks(conn).items) == 1


def test_タスクは期限の近い順で期限なしは最後(conn: sqlite3.Connection) -> None:
    add_task(conn, "期限なし")
    add_task(conn, "来週", "2026-12-09")
    add_task(conn, "明日", "2026-12-03")
    titles = [t.title for t in list_tasks(conn).items]
    assert titles == ["明日", "来週", "期限なし"]


def test_タスクは既定で未完了だけを返しstatusで絞れる(conn: sqlite3.Connection) -> None:
    add_task(conn, "未完了")
    add_task(conn, "完了", done=True)
    assert [t.title for t in list_tasks(conn).items] == ["未完了"]
    assert [t.title for t in list_tasks(conn, status="done").items] == ["完了"]
    assert len(list_tasks(conn, status="all").items) == 2


def test_期限で絞ると期限なしのタスクは入らない(conn: sqlite3.Connection) -> None:
    add_task(conn, "今日", "2026-12-02")
    add_task(conn, "来週", "2026-12-09")
    add_task(conn, "期限なし")
    items = list_tasks(conn, due_on_or_before="2026-12-02").items
    assert [t.title for t in items] == ["今日"]


def test_51件以上なら50件で切りtruncatedを付ける(conn: sqlite3.Connection) -> None:
    for i in range(51):
        add_task(conn, f"タスク{i}")
    result = list_tasks(conn)
    assert len(result.items) == 50
    assert result.truncated is True
    assert list_tasks(conn, status="done").truncated is False


def test_予定は日付を省略すると今日だけを始まりの早い順に返す(conn: sqlite3.Connection) -> None:
    add_event(conn, "バイト", "2026-12-02T18:00:00+09:00")
    add_event(conn, "授業", "2026-12-02T10:40:00+09:00")
    add_event(conn, "学園祭の準備", "2026-12-02", all_day=True)
    add_event(conn, "明日の部活", "2026-12-03T17:00:00+09:00")
    result = list_events(conn, today=TODAY)
    assert [e.title for e in result.items] == ["学園祭の準備", "授業", "バイト"]
    assert result.items[0].all_day is True


def test_予定は期間で絞れる(conn: sqlite3.Connection) -> None:
    add_event(conn, "今日", "2026-12-02T10:00:00+09:00")
    add_event(conn, "明日", "2026-12-03T10:00:00+09:00")
    add_event(conn, "来週", "2026-12-09T10:00:00+09:00")
    result = list_events(conn, from_date="2026-12-02", to_date="2026-12-03", today=TODAY)
    assert [e.title for e in result.items] == ["今日", "明日"]


@pytest.mark.parametrize("bad", ["2026/12/02", "12月2日", "2026-13-01", "20261202", ""])
def test_日付の形が違うとエラーにする(conn: sqlite3.Connection, bad: str) -> None:
    with pytest.raises(InvalidArgumentError, match="YYYY-MM-DD"):
        list_tasks(conn, due_on_or_before=bad)
    with pytest.raises(InvalidArgumentError):
        list_events(conn, from_date=bad, today=TODAY)


def test_終わりの日が始まりの日より前ならエラーにする(conn: sqlite3.Connection) -> None:
    with pytest.raises(InvalidArgumentError, match="終わり"):
        list_events(conn, from_date="2026-12-05", to_date="2026-12-01", today=TODAY)


def test_知らないstatusはエラーにする(conn: sqlite3.Connection) -> None:
    with pytest.raises(InvalidArgumentError, match="status"):
        list_tasks(conn, status="later")


# QA-5-1（B の確認表）で見つかった問題への対応（2026-12-09）


def test_タスクと予定に曜日が付く(conn: sqlite3.Connection) -> None:
    # AI が曜日を自分で計算して誤るので（T1・T2）、データに曜日を入れて渡す
    add_task(conn, "レポート", "2026-12-15")
    add_task(conn, "いつか")
    add_event(conn, "学園祭", "2026-12-04", all_day=True)
    add_event(conn, "授業", "2026-12-04T10:40:00+09:00")
    tasks = list_tasks(conn).items
    assert [t.due_weekday for t in tasks] == ["火", None]
    events = list_events(conn, today=TODAY, from_date="2026-12-04").items
    assert [e.weekday for e in events] == ["金", "金"]


def test_名前の一部でタスクを探せて空白の有無は無視する(conn: sqlite3.Connection) -> None:
    # AI が「QA用」を「QA 用」と書き換えても見つかるようにする（T3）
    add_task(conn, "QA用レポート課題", "2026-12-15")
    add_task(conn, "買い物")
    found = list_tasks(conn, title_contains="QA 用 レポート").items
    assert [t.title for t in found] == ["QA用レポート課題"]
    assert [t.title for t in list_tasks(conn, title_contains="qa用").items] == ["QA用レポート課題"]


def test_名前で予定を探すときは日付を省略すると全期間から探す(conn: sqlite3.Connection) -> None:
    # 12/18 の予定が「今日だけ」の範囲から外れて見つからなかった（T8）
    add_event(conn, "QA用バイト", "2026-12-18T18:00:00+09:00")
    add_event(conn, "授業", "2026-12-02T10:40:00+09:00")
    found = list_events(conn, today=TODAY, title_contains="QA 用バイト").items
    assert [e.title for e in found] == ["QA用バイト"]
    # 日付を渡せば、その範囲の中から探す
    assert (
        list_events(conn, today=TODAY, from_date="2026-12-02", title_contains="バイト").items == []
    )


def test_名前の検索で記号はそのままの文字として扱う(conn: sqlite3.Connection) -> None:
    add_task(conn, "100%の力")
    add_task(conn, "1000の力")
    assert [t.title for t in list_tasks(conn, title_contains="100%").items] == ["100%の力"]
    assert [t.title for t in list_tasks(conn, title_contains="_").items] == []


def test_形は合っているがない日付は何月が何日までかを伝える(conn: sqlite3.Connection) -> None:
    # AI が「2 月は 29 日まで（平年）」と誤って説明した（T9）
    with pytest.raises(
        InvalidArgumentError, match=r"2026-02-30 という日付はありません.*2026 年 2 月は 28 日まで"
    ):
        list_tasks(conn, due_on_or_before="2026-02-30")
