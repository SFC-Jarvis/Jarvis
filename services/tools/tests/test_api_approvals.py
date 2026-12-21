"""承認 API（DT-6-1）のテスト。画面の承認カード（WEB-6-1）と声の承認（VO-6-1）が使う。"""

import sqlite3
from collections.abc import Iterator
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from jarvis_tools import approvals, repository
from jarvis_tools.api import create_app
from jarvis_tools.config import Settings
from jarvis_tools.db import connect
from jarvis_tools.schema import migrate

JST = timezone(timedelta(hours=9))
NOW = datetime(2026, 12, 2, 9, 0, tzinfo=JST)


class Clock:
    """テストで「今」を進めるための時計。"""

    def __init__(self) -> None:
        self.now = NOW

    def __call__(self) -> datetime:
        return self.now


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def client(tmp_path: Path, clock: Clock) -> Iterator[TestClient]:
    settings = Settings(port=0, data_dir=tmp_path)
    with TestClient(create_app(settings, now=clock), base_url="http://127.0.0.1:8700") as c:
        yield c


def db(client: TestClient) -> sqlite3.Connection:
    data_dir = client.app.state.settings.data_dir  # type: ignore[attr-defined]
    conn = connect(Path(data_dir) / "jarvis.db")
    migrate(conn)
    return conn


def request_add(client: TestClient, title: str) -> int:
    conn = db(client)
    req = approvals.request_add_task(conn, title=title, due_date=None, notes="", now=NOW)
    conn.close()
    return req.pending_id


def test_承認待ちの一覧を返す(client: TestClient) -> None:
    request_add(client, "牛乳を買う")
    res = client.get("/approvals")
    assert res.status_code == 200
    body = res.json()
    assert [(p["id"], p["action"], p["status"]) for p in body["items"]] == [
        (1, "add_task", "pending")
    ]
    assert body["items"][0]["summary"] == "タスク「牛乳を買う」を追加します。よろしいですか？"


def test_承認するとタスクが追加される(client: TestClient) -> None:
    pending_id = request_add(client, "牛乳を買う")
    res = client.post(f"/approvals/{pending_id}/approve")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "done"
    assert body["summary"] == "タスク「牛乳を買う」を追加しました"
    assert body["item"]["title"] == "牛乳を買う"
    conn = db(client)
    assert [t.title for t in repository.list_tasks(conn).items] == ["牛乳を買う"]
    conn.close()
    assert client.get("/approvals").json()["items"] == []


def test_却下するとタスクは追加されない(client: TestClient) -> None:
    pending_id = request_add(client, "牛乳を買う")
    res = client.post(f"/approvals/{pending_id}/reject")
    assert res.status_code == 200
    assert res.json()["status"] == "rejected"
    conn = db(client)
    assert repository.list_tasks(conn).items == []
    conn.close()


def test_二回目の承認は409(client: TestClient) -> None:
    pending_id = request_add(client, "牛乳を買う")
    client.post(f"/approvals/{pending_id}/approve")
    res = client.post(f"/approvals/{pending_id}/approve")
    assert res.status_code == 409
    assert res.json() == {
        "code": "conflict",
        "message": f"承認待ち {pending_id} はすでに承認されています",
    }


def test_期限切れの承認は409(client: TestClient, clock: Clock) -> None:
    pending_id = request_add(client, "牛乳を買う")
    clock.now = NOW + timedelta(minutes=10)
    res = client.post(f"/approvals/{pending_id}/approve")
    assert res.status_code == 409
    assert res.json()["message"].startswith("承認の期限が切れました")


def test_ない承認待ちは404(client: TestClient) -> None:
    res = client.post("/approvals/9/reject")
    assert res.status_code == 404
    assert res.json()["code"] == "not_found"


def test_一覧の状態の指定が誤っていると422(client: TestClient) -> None:
    assert client.get("/approvals", params={"status": "approved"}).status_code == 422


def test_dbの失敗は500でユーザーのデータを返さない(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*_args: object, **_kwargs: object) -> None:
        raise sqlite3.OperationalError("database is locked: 秘密の課題")

    monkeypatch.setattr(approvals, "list_approvals", broken)
    res = client.get("/approvals")
    assert res.status_code == 500
    assert res.json() == {"code": "internal", "message": "保存に失敗しました"}
