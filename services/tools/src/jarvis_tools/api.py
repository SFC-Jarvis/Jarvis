"""画面（apps/web）から使う HTTP API と、MCP の入口をまとめたアプリ。

API を変えたら `pnpm gen:contracts` で contracts/tools-api.json と画面側の型を更新する。
処理はリポジトリ層（repository.py・approvals.py）に書き、
ここは呼んでエラーを HTTP に直すだけにする。
"""

import logging
import sqlite3
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from datetime import datetime
from typing import Any, Literal

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel

from jarvis_tools import __version__, approvals, memories
from jarvis_tools.config import Settings, load_settings
from jarvis_tools.dates import local_now
from jarvis_tools.db import connect
from jarvis_tools.errors import ToolsError
from jarvis_tools.local_only import is_local_host, is_local_origin
from jarvis_tools.mcp_server import create_mcp
from jarvis_tools.models import ApprovalList, ApprovalResult, Memory, MemoryList, PendingAction
from jarvis_tools.schema import migrate

logger = logging.getLogger(__name__)

_HTTP_STATUS = {"invalid_argument": 400, "not_found": 404, "conflict": 409}


class Health(BaseModel):
    status: str
    version: str


class ErrorBody(BaseModel):
    """エラーの形。code は MCP と同じ種類、message は利用者に見せられる日本語。"""

    code: str
    message: str


_ERRORS: dict[int | str, dict[str, Any]] = {
    404: {"model": ErrorBody, "description": "承認待ちが見つからない"},
    409: {"model": ErrorBody, "description": "処理済み・期限切れ（10 分）"},
    500: {"model": ErrorBody, "description": "保存に失敗した"},
}


def create_app(
    settings: Settings | None = None, now: Callable[[], datetime] = local_now
) -> FastAPI:
    s = settings or load_settings()
    mcp_app = create_mcp(s.db_path, now=now).http_app(path="/")
    app = FastAPI(title="JARVIS Tools API", version=__version__, lifespan=mcp_app.lifespan)
    app.state.settings = s

    @app.middleware("http")
    async def local_only(
        req: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        # 外のサイトを開いたブラウザから、承認などを勝手に送られないようにする（local_only.py）
        if is_local_host(req.headers.get("host")) and is_local_origin(req.headers.get("origin")):
            return await call_next(req)
        body = ErrorBody(code="forbidden", message="PC の中の画面からだけ使えます")
        return JSONResponse(status_code=403, content=body.model_dump())

    @app.exception_handler(ToolsError)
    def tools_error(_req: Request, e: ToolsError) -> JSONResponse:
        body = ErrorBody(code=e.code, message=str(e))
        return JSONResponse(status_code=_HTTP_STATUS.get(e.code, 500), content=body.model_dump())

    @app.exception_handler(sqlite3.Error)
    def db_error(_req: Request, e: sqlite3.Error) -> JSONResponse:
        # 例外の文にはユーザーのデータが入ることがあるので、種類だけを書く
        logger.error("DB の処理に失敗しました（%s）", type(e).__name__)
        body = ErrorBody(code="internal", message="保存に失敗しました")
        return JSONResponse(status_code=500, content=body.model_dump())

    @contextmanager
    def open_db() -> Iterator[sqlite3.Connection]:
        conn = connect(s.db_path)
        try:
            migrate(conn)
            yield conn
        finally:
            conn.close()

    @app.get("/health", response_model=Health, operation_id="getHealth")
    def health() -> Health:
        return Health(status="ok", version=__version__)

    @app.get(
        "/approvals",
        response_model=ApprovalList,
        operation_id="listApprovals",
        responses={500: _ERRORS[500]},
    )
    def list_approvals(status: Literal["pending", "all"] = "pending") -> ApprovalList:
        """承認待ちの一覧（古い順）。承認カードに使う。期限（10 分）を過ぎたものは出さない。"""
        with open_db() as conn:
            return approvals.list_approvals(conn, now=now(), status=status)

    @app.post(
        "/approvals/{pending_id}/approve",
        response_model=ApprovalResult,
        operation_id="approveAction",
        responses=_ERRORS,
    )
    def approve(pending_id: int) -> ApprovalResult:
        """承認して実行する。summary は実行した後の 1 文（「〜を追加しました」）。"""
        with open_db() as conn:
            return approvals.approve(conn, pending_id, now=now())

    @app.post(
        "/approvals/{pending_id}/reject",
        response_model=PendingAction,
        operation_id="rejectAction",
        responses=_ERRORS,
    )
    def reject(pending_id: int) -> PendingAction:
        """断る（何も実行しない）。"""
        with open_db() as conn:
            return approvals.reject(conn, pending_id, now=now())

    @app.get(
        "/memories",
        response_model=MemoryList,
        operation_id="listMemories",
        responses={500: _ERRORS[500]},
    )
    def list_memories() -> MemoryList:
        """JARVIS が覚えたメモの一覧（新しい順・最大 200 件）。利用者が見て消せるようにする。"""
        with open_db() as conn:
            return memories.list_memories(conn)

    @app.delete(
        "/memories/{memory_id}",
        response_model=Memory,
        operation_id="deleteMemory",
        responses={
            404: {"model": ErrorBody, "description": "メモが見つからない"},
            500: _ERRORS[500],
        },
    )
    def delete_memory(memory_id: int) -> Memory:
        """メモを消す（元に戻せない）。消したメモを返す。"""
        with open_db() as conn:
            return memories.forget(conn, memory_id)

    app.mount("/mcp", mcp_app)
    return app
