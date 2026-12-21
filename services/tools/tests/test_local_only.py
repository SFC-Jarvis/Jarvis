from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from jarvis_tools.api import create_app
from jarvis_tools.config import Settings
from jarvis_tools.local_only import is_local_host, is_local_origin


def test_PCの中のホスト名だけを受け付ける() -> None:
    for host in ("127.0.0.1:8700", "localhost:8700", "[::1]:8700", "127.0.0.1", "LOCALHOST"):
        assert is_local_host(host), host
    for host in (None, "", "evil.example:8700", "192.168.0.5:8700", "127.0.0.1.evil.example"):
        assert not is_local_host(host), host


def test_接続元がないかPCの中の画面なら受け付ける() -> None:
    for origin in (None, "", "http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"):
        assert is_local_origin(origin), origin


def test_外のサイトからの接続元は断る() -> None:
    for origin in ("https://evil.example", "http://localhost.evil.example", "null", "file://"):
        assert not is_local_origin(origin), origin


def _app(tmp_path: Path) -> FastAPI:
    # 本物のデータ保存先に触れないよう、一時フォルダの DB を使う
    return create_app(Settings(port=0, data_dir=tmp_path))


def test_外のサイトからの承認は403で何も実行しない(tmp_path: Path) -> None:
    with TestClient(_app(tmp_path), base_url="http://127.0.0.1:8700") as c:
        res = c.post("/approvals/1/approve", headers={"Origin": "https://evil.example"})
    assert res.status_code == 403
    assert res.json()["code"] == "forbidden"


def test_PCの外の名前で届いた要求は403(tmp_path: Path) -> None:
    # DNS リバインディング（外のサイトの名前を 127.0.0.1 に向ける攻撃）で、メモを読まれないように
    with TestClient(_app(tmp_path), base_url="http://evil.example:8700") as c:
        res = c.get("/memories")
    assert res.status_code == 403


def test_画面のサーバーからの要求は通る(tmp_path: Path) -> None:
    with TestClient(_app(tmp_path), base_url="http://127.0.0.1:8700") as c:
        res = c.get("/health", headers={"Origin": "http://localhost:3000"})
    assert res.status_code == 200
