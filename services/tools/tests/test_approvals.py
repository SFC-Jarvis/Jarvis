"""承認待ちの仕組み（DT-6-1）のテスト。

変更系のツールは実行せずに承認待ちを作り、承認したときだけ実行する（docs/ARCHITECTURE.md「承認の設計」）。
"""

import sqlite3
from collections.abc import Iterator
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from jarvis_tools import approvals, repository
from jarvis_tools.db import connect
from jarvis_tools.errors import ConflictError, InvalidArgumentError, NotFoundError
from jarvis_tools.schema import migrate

JST = timezone(timedelta(hours=9))
NOW = datetime(2026, 12, 2, 9, 0, tzinfo=JST)


@pytest.fixture
def conn(tmp_path: Path) -> Iterator[sqlite3.Connection]:
    c = connect(tmp_path / "jarvis.db")
    migrate(c)
    yield c
    c.close()


def task_titles(conn: sqlite3.Connection) -> list[str]:
    return [t.title for t in repository.list_tasks(conn, status="all").items]


# --- 承認待ちを作る ---


def test_追加を頼んでもタスクは増えず承認を求める文が返る(conn: sqlite3.Connection) -> None:
    req = approvals.request_add_task(
        conn, title=" 社会学のレポート ", due_date="2026-12-05", notes="", now=NOW
    )
    assert req.pending_id == 1
    assert req.summary == "タスク「社会学のレポート」（締切 12月5日）を追加します。よろしいですか？"
    assert task_titles(conn) == []


def test_完了と削除を頼んでもタスクは変わらない(conn: sqlite3.Connection) -> None:
    task = repository.add_task(conn, title="英語の課題", now=NOW)
    done = approvals.request_complete_task(conn, task.id, now=NOW)
    deleted = approvals.request_delete_task(conn, task.id, now=NOW)
    assert done.summary == "タスク「英語の課題」を完了にします。よろしいですか？"
    assert deleted.summary == "タスク「英語の課題」を削除します。よろしいですか？"
    assert repository.list_tasks(conn).items[0].status == "open"


def test_予定の追加完了削除も承認を求める(conn: sqlite3.Connection) -> None:
    add = approvals.request_add_event(
        conn,
        title="バイト",
        start_at="2026-12-02T18:00:00+09:00",
        end_at="2026-12-02T22:00:00+09:00",
        all_day=False,
        location="",
        notes="",
        now=NOW,
    )
    assert add.summary == "予定「バイト」（12月2日 18:00〜22:00）を追加します。よろしいですか？"
    assert repository.list_events(conn, today=NOW.date()).items == []
    event = repository.add_event(conn, title="面談", start_at="2026-12-02T15:00:00+09:00", now=NOW)
    done = approvals.request_complete_event(conn, event.id, now=NOW)
    deleted = approvals.request_delete_event(conn, event.id, now=NOW)
    assert done.summary == "予定「面談」を完了にします。よろしいですか？"
    assert deleted.summary == "予定「面談」を削除します。よろしいですか？"
    assert repository.list_events(conn, today=NOW.date()).items[0].status == "scheduled"


def test_入力の誤りは承認待ちを作る前にエラーになる(conn: sqlite3.Connection) -> None:
    with pytest.raises(InvalidArgumentError):
        approvals.request_add_task(conn, title=" ", due_date=None, notes="", now=NOW)
    with pytest.raises(InvalidArgumentError):
        approvals.request_add_event(
            conn,
            title="バイト",
            start_at="2026-12-02T18:00:00",
            end_at=None,
            all_day=False,
            location="",
            notes="",
            now=NOW,
        )
    with pytest.raises(NotFoundError):
        approvals.request_complete_task(conn, 5, now=NOW)
    assert approvals.list_approvals(conn, now=NOW).items == []


def test_完了済みの完了を頼むとその場でconflict(conn: sqlite3.Connection) -> None:
    task = repository.add_task(conn, title="英語の課題", now=NOW)
    repository.complete_task(conn, task.id, now=NOW)
    with pytest.raises(ConflictError):
        approvals.request_complete_task(conn, task.id, now=NOW)


# --- 一覧 ---


def test_一覧は承認待ちだけを古い順に出し期限切れは外す(conn: sqlite3.Connection) -> None:
    approvals.request_add_task(conn, title="古い", due_date=None, notes="", now=NOW)
    later = NOW + timedelta(minutes=5)
    approvals.request_add_task(conn, title="新しい", due_date=None, notes="", now=later)
    items = approvals.list_approvals(conn, now=later).items
    assert [(p.id, p.action, p.status) for p in items] == [
        (1, "add_task", "pending"),
        (2, "add_task", "pending"),
    ]
    assert items[0].payload["title"] == "古い"
    assert items[0].expires_at == "2026-12-02T09:10:00+09:00"
    assert [
        p.id for p in approvals.list_approvals(conn, now=NOW + timedelta(minutes=11)).items
    ] == [2]
    every = approvals.list_approvals(conn, now=NOW + timedelta(minutes=11), status="all").items
    assert [(p.id, p.status) for p in every] == [(1, "expired"), (2, "pending")]


# --- 承認・却下 ---


def test_承認するとタスクが追加され結果の文が返る(conn: sqlite3.Connection) -> None:
    req = approvals.request_add_task(
        conn, title="社会学のレポート", due_date="2026-12-05", notes="2000 字", now=NOW
    )
    result = approvals.approve(conn, req.pending_id, now=NOW + timedelta(minutes=1))
    assert result.status == "done"
    assert result.pending_id == req.pending_id
    assert result.summary == "タスク「社会学のレポート」（締切 12月5日）を追加しました"
    assert result.item is not None
    assert result.item.title == "社会学のレポート"
    assert task_titles(conn) == ["社会学のレポート"]
    resolved = approvals.list_approvals(conn, now=NOW, status="all").items[0]
    assert resolved.status == "approved"
    assert resolved.resolved_at == "2026-12-02T09:01:00+09:00"


def test_承認すると完了と削除が実行される(conn: sqlite3.Connection) -> None:
    task = repository.add_task(conn, title="英語の課題", now=NOW)
    done = approvals.approve(
        conn, approvals.request_complete_task(conn, task.id, now=NOW).pending_id, now=NOW
    )
    assert done.summary == "タスク「英語の課題」を完了にしました"
    deleted = approvals.request_delete_task(conn, task.id, now=NOW)
    approvals.approve(conn, deleted.pending_id, now=NOW)
    assert task_titles(conn) == []


def test_承認すると予定が追加完了削除される(conn: sqlite3.Connection) -> None:
    req = approvals.request_add_event(
        conn,
        title="学園祭",
        start_at="2026-12-05",
        end_at="2026-12-06",
        all_day=True,
        location="キャンパス",
        notes="",
        now=NOW,
    )
    added = approvals.approve(conn, req.pending_id, now=NOW)
    assert added.summary == "予定「学園祭」（12月5日〜12月6日 終日）を追加しました"
    events = repository.list_events(conn, today=NOW.date(), title_contains="学園祭").items
    assert [(e.location, e.all_day) for e in events] == [("キャンパス", True)]
    event_id = events[0].id
    approvals.approve(
        conn, approvals.request_complete_event(conn, event_id, now=NOW).pending_id, now=NOW
    )
    approvals.approve(
        conn, approvals.request_delete_event(conn, event_id, now=NOW).pending_id, now=NOW
    )
    assert repository.list_events(conn, today=NOW.date(), title_contains="学園祭").items == []


def test_却下すると何も変わらず二度と承認できない(conn: sqlite3.Connection) -> None:
    req = approvals.request_add_task(conn, title="牛乳を買う", due_date=None, notes="", now=NOW)
    rejected = approvals.reject(conn, req.pending_id, now=NOW)
    assert rejected.status == "rejected"
    assert task_titles(conn) == []
    with pytest.raises(ConflictError, match="すでに却下されています"):
        approvals.approve(conn, req.pending_id, now=NOW)


def test_二回承認しても一回しか実行しない(conn: sqlite3.Connection) -> None:
    req = approvals.request_add_task(conn, title="牛乳を買う", due_date=None, notes="", now=NOW)
    approvals.approve(conn, req.pending_id, now=NOW)
    with pytest.raises(ConflictError, match="すでに承認されています"):
        approvals.approve(conn, req.pending_id, now=NOW)
    assert task_titles(conn) == ["牛乳を買う"]


def test_期限の十分を過ぎると承認も却下もできない(conn: sqlite3.Connection) -> None:
    req = approvals.request_add_task(conn, title="牛乳を買う", due_date=None, notes="", now=NOW)
    late = NOW + timedelta(minutes=10)
    with pytest.raises(ConflictError, match=r"^承認の期限が切れました"):
        approvals.approve(conn, req.pending_id, now=late)
    with pytest.raises(ConflictError, match=r"^承認の期限が切れました"):
        approvals.reject(conn, req.pending_id, now=late)
    assert task_titles(conn) == []


def test_ない承認待ちはnot_found(conn: sqlite3.Connection) -> None:
    with pytest.raises(NotFoundError, match="承認待ち 9 は見つかりません"):
        approvals.approve(conn, 9, now=NOW)
    with pytest.raises(NotFoundError):
        approvals.reject(conn, 9, now=NOW)


def test_承認までの間に消えたタスクは失敗として記録する(conn: sqlite3.Connection) -> None:
    task = repository.add_task(conn, title="英語の課題", now=NOW)
    req = approvals.request_complete_task(conn, task.id, now=NOW)
    repository.delete_task(conn, task.id)
    with pytest.raises(NotFoundError):
        approvals.approve(conn, req.pending_id, now=NOW)
    failed = approvals.list_approvals(conn, now=NOW, status="all").items[0]
    assert failed.status == "failed"
    assert failed.result == {
        "code": "not_found",
        "message": f"タスク {task.id} は見つかりません。list_tasks で ID を確かめてください",
    }
