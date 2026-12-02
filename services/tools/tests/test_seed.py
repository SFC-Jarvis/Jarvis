from datetime import date
from pathlib import Path

from jarvis_tools.db import connect
from jarvis_tools.repository import list_events, list_tasks
from jarvis_tools.schema import migrate
from jarvis_tools.seed import main, seed

TODAY = date(2026, 12, 2)


def test_空のdbにテスト用データを入れる(tmp_path: Path) -> None:
    conn = connect(tmp_path / "jarvis.db")
    migrate(conn)
    added = seed(conn, TODAY)
    assert added > 0
    assert len(list_tasks(conn).items) >= 3
    assert len(list_tasks(conn, status="done").items) >= 1
    assert len(list_events(conn, today=TODAY).items) >= 2
    conn.close()


def test_データがあれば入れない(tmp_path: Path) -> None:
    conn = connect(tmp_path / "jarvis.db")
    migrate(conn)
    seed(conn, TODAY)
    before = len(list_tasks(conn, status="all").items)
    assert seed(conn, TODAY) == 0
    assert len(list_tasks(conn, status="all").items) == before
    conn.close()


def test_コマンドは設定の保存先に入れる(tmp_path: Path) -> None:
    message = main(env={"JARVIS_DATA_DIR": str(tmp_path)}, today=TODAY)
    assert (tmp_path / "jarvis.db").exists()
    assert "入れました" in message
    assert "すでにデータ" in main(env={"JARVIS_DATA_DIR": str(tmp_path)}, today=TODAY)
