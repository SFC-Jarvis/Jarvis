"""OpenClaw から呼ばれる MCP ツール。

ルール（docs/CODING_RULES.md）:
- 追加・変更・削除をするツールは直接実行せず「承認待ち」を返す（p5 で実装）
- ツールの説明文（docstring）は OpenClaw の AI が読むので、日本語で具体的に書く
- 処理はリポジトリ層（repository.py）に書き、ここは引数を渡してエラーを言い直すだけにする
"""

import sqlite3
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import date
from pathlib import Path
from typing import Literal

from fastmcp import FastMCP
from fastmcp.exceptions import ToolError

from jarvis_tools import repository
from jarvis_tools.db import connect
from jarvis_tools.models import EventList, TaskList
from jarvis_tools.schema import migrate


def create_mcp(db_path: Path, today: Callable[[], date] = date.today) -> FastMCP:
    """MCP サーバーを作る。テストでは DB の場所と「今日」を差し替える。"""
    mcp: FastMCP = FastMCP("jarvis-tools")

    @contextmanager
    def open_db() -> Iterator[sqlite3.Connection]:
        conn = connect(db_path)
        try:
            migrate(conn)
            yield conn
        except repository.InvalidArgumentError as e:
            raise ToolError(f"invalid_argument: {e}") from e
        finally:
            conn.close()

    @mcp.tool
    def ping() -> str:
        """ツールサーバーが動いているか確認する。"""
        return "pong"

    @mcp.tool
    def list_tasks(
        status: Literal["open", "done", "all"] = "open",
        due_on_or_before: str | None = None,
    ) -> TaskList:
        """利用者のタスク（やること・課題・締切のある作業）の一覧を返す。

        いつ使うか: 「やることは？」「今週の締切は？」と聞かれたとき。完了・削除の前に、
        名前で言われたタスクの ID を調べるとき。
        引数:
        - status: open（未完了・既定）／ done（完了済み）／ all（両方）
        - due_on_or_before: この日までに期限が来るタスクだけにする。YYYY-MM-DD の形
          （例: 2026-12-05）。「今週」「明日」などは、今日の日付から実際の日付に直してから渡す
        返すもの: 期限の近い順（期限なしは最後）。50 件より多いときは truncated が true
        """
        with open_db() as conn:
            return repository.list_tasks(conn, status=status, due_on_or_before=due_on_or_before)

    @mcp.tool
    def list_events(from_date: str | None = None, to_date: str | None = None) -> EventList:
        """利用者の予定（授業・バイト・部活・約束など、時間の決まったもの）の一覧を返す。

        いつ使うか: 「今日の予定は？」「明日空いてる？」と聞かれたとき。
        引数:
        - from_date: この日から（YYYY-MM-DD）。省略すると今日
        - to_date: この日まで（YYYY-MM-DD）。省略すると from_date と同じ日だけ
          「明日」「来週の金曜」などは、今日の日付から実際の日付に直してから渡す
        返すもの: 始まりの早い順（終日の予定が先）。start_at は終日なら YYYY-MM-DD、
        それ以外は時差付きの時刻。50 件より多いときは truncated が true
        """
        with open_db() as conn:
            return repository.list_events(conn, today=today(), from_date=from_date, to_date=to_date)

    return mcp
