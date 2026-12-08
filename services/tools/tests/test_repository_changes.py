"""追加・完了・削除（DT-5-1）のリポジトリ層のテスト。"""

import sqlite3
from collections.abc import Iterator
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from jarvis_tools.db import connect
from jarvis_tools.repository import (
    ConflictError,
    InvalidArgumentError,
    NotFoundError,
    add_event,
    add_task,
    complete_event,
    complete_task,
    delete_event,
    delete_task,
    list_events,
    list_tasks,
)
from jarvis_tools.schema import migrate

JST = timezone(timedelta(hours=9))
NOW = datetime(2026, 12, 2, 9, 0, tzinfo=JST)


@pytest.fixture
def conn(tmp_path: Path) -> Iterator[sqlite3.Connection]:
    c = connect(tmp_path / "jarvis.db")
    migrate(c)
    yield c
    c.close()


# --- タスク ---


def test_タスクを追加するとタイトルの前後の空白を除いて保存する(conn: sqlite3.Connection) -> None:
    task = add_task(
        conn, title="  レポートを書く ", due_date="2026-12-05", notes="2000 字", now=NOW
    )
    assert task.id > 0
    assert task.title == "レポートを書く"
    assert task.due_date == "2026-12-05"
    assert task.notes == "2000 字"
    assert task.status == "open"
    assert task.created_at == "2026-12-02T09:00:00+09:00"
    assert [t.title for t in list_tasks(conn).items] == ["レポートを書く"]


def test_期限なしのタスクも追加できる(conn: sqlite3.Connection) -> None:
    assert add_task(conn, title="会計をまとめる", now=NOW).due_date is None


@pytest.mark.parametrize("bad", ["", "   ", "あ" * 101])
def test_タイトルが1から100文字でなければエラーにする(conn: sqlite3.Connection, bad: str) -> None:
    with pytest.raises(InvalidArgumentError, match="タイトル"):
        add_task(conn, title=bad, now=NOW)
    assert list_tasks(conn, status="all").items == []


def test_メモが1000文字を超えるとエラーにする(conn: sqlite3.Connection) -> None:
    with pytest.raises(InvalidArgumentError, match="メモ"):
        add_task(conn, title="課題", notes="あ" * 1001, now=NOW)


@pytest.mark.parametrize("bad", ["12月5日", "2026/12/05", "2026-02-30"])
def test_タスクの期限の形が違うとエラーにする(conn: sqlite3.Connection, bad: str) -> None:
    with pytest.raises(InvalidArgumentError, match="YYYY-MM-DD"):
        add_task(conn, title="課題", due_date=bad, now=NOW)


def test_時差のない現在時刻は受け付けない(conn: sqlite3.Connection) -> None:
    with pytest.raises(ValueError):
        add_task(conn, title="課題", now=datetime(2026, 12, 2, 9, 0))


def test_タスクを完了にすると完了の時刻が入る(conn: sqlite3.Connection) -> None:
    task = add_task(conn, title="課題", now=NOW)
    later = NOW + timedelta(hours=3)
    done = complete_task(conn, task.id, now=later)
    assert done.status == "done"
    assert done.completed_at == "2026-12-02T12:00:00+09:00"
    assert done.updated_at == "2026-12-02T12:00:00+09:00"
    assert list_tasks(conn).items == []


def test_完了済みのタスクをもう一度完了にするとconflict(conn: sqlite3.Connection) -> None:
    task = add_task(conn, title="課題", now=NOW)
    complete_task(conn, task.id, now=NOW)
    with pytest.raises(ConflictError, match="すでに完了"):
        complete_task(conn, task.id, now=NOW)


def test_ないタスクを完了や削除にするとnot_found(conn: sqlite3.Connection) -> None:
    with pytest.raises(NotFoundError, match="タスク 99"):
        complete_task(conn, 99, now=NOW)
    with pytest.raises(NotFoundError, match="list_tasks"):
        delete_task(conn, 99)


def test_タスクを削除すると消えて消したものを返す(conn: sqlite3.Connection) -> None:
    task = add_task(conn, title="課題", now=NOW)
    deleted = delete_task(conn, task.id)
    assert deleted.title == "課題"
    assert list_tasks(conn, status="all").items == []


def test_完了済みのタスクも削除できる(conn: sqlite3.Connection) -> None:
    task = add_task(conn, title="課題", now=NOW)
    complete_task(conn, task.id, now=NOW)
    delete_task(conn, task.id)
    assert list_tasks(conn, status="all").items == []


# --- 予定 ---


def test_予定を追加すると時刻をpcの時差にそろえて保存する(conn: sqlite3.Connection) -> None:
    event = add_event(
        conn,
        title=" 社会学 ",
        start_at="2026-12-02T01:40:00+00:00",
        end_at="2026-12-02T12:10:00+09:00",
        location="κ12",
        notes="小テスト",
        now=NOW,
    )
    assert event.title == "社会学"
    assert event.start_at == "2026-12-02T10:40:00+09:00"
    assert event.end_at == "2026-12-02T12:10:00+09:00"
    assert event.location == "κ12"
    assert event.notes == "小テスト"
    assert event.all_day is False
    assert [e.title for e in list_events(conn, today=NOW.date()).items] == ["社会学"]


def test_秒のない時刻も受け付ける(conn: sqlite3.Connection) -> None:
    event = add_event(conn, title="バイト", start_at="2026-12-02T18:00+09:00", now=NOW)
    assert event.start_at == "2026-12-02T18:00:00+09:00"


def test_utcのzで書いた時刻も受け付ける(conn: sqlite3.Connection) -> None:
    event = add_event(conn, title="バイト", start_at="2026-12-02T09:00:00Z", now=NOW)
    assert event.start_at == "2026-12-02T18:00:00+09:00"


def test_時差のない時刻はエラーにする(conn: sqlite3.Connection) -> None:
    with pytest.raises(InvalidArgumentError, match="時差"):
        add_event(conn, title="バイト", start_at="2026-12-02T18:00:00", now=NOW)


def test_日付だけで終日でない予定はエラーにして終日の指定を案内する(
    conn: sqlite3.Connection,
) -> None:
    with pytest.raises(InvalidArgumentError, match="all_day"):
        add_event(conn, title="学園祭", start_at="2026-12-05", now=NOW)


def test_終日の予定は日付で受け付ける(conn: sqlite3.Connection) -> None:
    event = add_event(
        conn, title="学園祭", start_at="2026-12-05", end_at="2026-12-06", all_day=True, now=NOW
    )
    assert event.all_day is True
    assert event.start_at == "2026-12-05"
    assert event.end_at == "2026-12-06"


def test_終日の予定に時刻を渡すとエラーにする(conn: sqlite3.Connection) -> None:
    with pytest.raises(InvalidArgumentError, match="YYYY-MM-DD"):
        add_event(conn, title="学園祭", start_at="2026-12-05T10:00:00+09:00", all_day=True, now=NOW)


def test_終わりが始まりより前ならエラーにする(conn: sqlite3.Connection) -> None:
    with pytest.raises(InvalidArgumentError, match="終わり"):
        add_event(
            conn,
            title="バイト",
            start_at="2026-12-02T18:00:00+09:00",
            end_at="2026-12-02T17:00:00+09:00",
            now=NOW,
        )


def test_場所が100文字を超えるとエラーにする(conn: sqlite3.Connection) -> None:
    with pytest.raises(InvalidArgumentError, match="場所"):
        add_event(
            conn, title="バイト", start_at="2026-12-02T18:00:00+09:00", location="あ" * 101, now=NOW
        )


def test_予定を完了にすると完了の時刻が入り二度目はconflict(conn: sqlite3.Connection) -> None:
    event = add_event(conn, title="面談", start_at="2026-12-02T15:00:00+09:00", now=NOW)
    done = complete_event(conn, event.id, now=NOW)
    assert done.status == "done"
    assert done.completed_at == "2026-12-02T09:00:00+09:00"
    with pytest.raises(ConflictError, match="予定"):
        complete_event(conn, event.id, now=NOW)


def test_予定を削除すると消える_ないidはnot_found(conn: sqlite3.Connection) -> None:
    event = add_event(conn, title="面談", start_at="2026-12-02T15:00:00+09:00", now=NOW)
    assert delete_event(conn, event.id).title == "面談"
    assert list_events(conn, today=NOW.date()).items == []
    with pytest.raises(NotFoundError, match="list_events"):
        delete_event(conn, event.id)
    with pytest.raises(NotFoundError, match="予定 7"):
        complete_event(conn, 7, now=NOW)
