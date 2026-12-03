"""タスク・予定のデータの形（docs/ARCHITECTURE.md「データ設計・ツール仕様」）。"""

from typing import Literal

from pydantic import BaseModel

TaskStatus = Literal["open", "done"]
EventStatus = Literal["scheduled", "done"]


class Task(BaseModel):
    id: int
    title: str
    notes: str
    due_date: str | None  # YYYY-MM-DD
    status: TaskStatus
    created_at: str
    updated_at: str
    completed_at: str | None


class Event(BaseModel):
    id: int
    title: str
    notes: str
    location: str
    start_at: str  # 終日なら YYYY-MM-DD、それ以外は時差付きの時刻
    end_at: str | None
    all_day: bool
    status: EventStatus
    created_at: str
    updated_at: str
    completed_at: str | None


class TaskList(BaseModel):
    """タスクの一覧。50 件より多いときは truncated が true（声で読み上げきれないため）。"""

    items: list[Task]
    truncated: bool


class EventList(BaseModel):
    """予定の一覧。50 件より多いときは truncated が true。"""

    items: list[Event]
    truncated: bool
