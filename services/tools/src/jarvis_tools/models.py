"""タスク・予定のデータの形（docs/ARCHITECTURE.md「データ設計・ツール仕様」）。"""

from datetime import date
from typing import Literal

from pydantic import BaseModel, computed_field

TaskStatus = Literal["open", "done"]
EventStatus = Literal["scheduled", "done"]

_WEEKDAYS = "月火水木金土日"


def _weekday(iso: str) -> str:
    """YYYY-MM-DD（または時刻付き）の先頭の日付の曜日（月〜日）。"""
    return _WEEKDAYS[date.fromisoformat(iso[:10]).weekday()]


class Task(BaseModel):
    id: int
    title: str
    notes: str
    due_date: str | None  # YYYY-MM-DD
    status: TaskStatus
    created_at: str
    updated_at: str
    completed_at: str | None

    @computed_field  # type: ignore[prop-decorator]
    @property
    def due_weekday(self) -> str | None:
        """締切の曜日（月〜日）。AI が曜日を自分で計算して誤るので、データに入れて渡す（QA-5-1）"""
        return _weekday(self.due_date) if self.due_date else None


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

    @computed_field  # type: ignore[prop-decorator]
    @property
    def weekday(self) -> str:
        """始まりの日の曜日（月〜日。QA-5-1）"""
        return _weekday(self.start_at)


class TaskList(BaseModel):
    """タスクの一覧。50 件より多いときは truncated が true（声で読み上げきれないため）。"""

    items: list[Task]
    truncated: bool


class EventList(BaseModel):
    """予定の一覧。50 件より多いときは truncated が true。"""

    items: list[Event]
    truncated: bool


ChangeStatus = Literal["done", "pending"]


class TaskChange(BaseModel):
    """タスクを変えるツールの結果。p5 は status=done（すぐ実行）、p6 から pending（承認待ち）。

    summary は承認カードと読み上げにそのまま使う日本語の 1 文。
    """

    status: ChangeStatus
    summary: str
    item: Task | None = None
    pending_id: int | None = None


class EventChange(BaseModel):
    """予定を変えるツールの結果。形は TaskChange と同じ。"""

    status: ChangeStatus
    summary: str
    item: Event | None = None
    pending_id: int | None = None


# --- 承認（DT-6-1）---

PendingActionName = Literal[
    "add_task", "complete_task", "delete_task", "add_event", "complete_event", "delete_event"
]
PendingStatus = Literal["pending", "approved", "rejected", "expired", "failed"]
PayloadValue = str | int | bool | None


class PendingAction(BaseModel):
    """承認待ち（承認カードの 1 枚）。summary は承認を求める日本語の 1 文。

    payload は実行する内容（確かめて整えた後のツールの引数）。result は実行の結果か失敗の理由
    （失敗のときは code と message）。
    """

    id: int
    action: PendingActionName
    payload: dict[str, PayloadValue]
    summary: str
    status: PendingStatus
    created_at: str
    expires_at: str
    resolved_at: str | None
    result: dict[str, PayloadValue] | None


class ApprovalList(BaseModel):
    """承認待ちの一覧（古い順）。"""

    items: list[PendingAction]


class ApprovalResult(BaseModel):
    """承認して実行した結果。summary は実行した後の 1 文（「〜を追加しました」）。

    item は変えた後のもの（削除は消す前のもの）。
    """

    status: Literal["done"]
    summary: str
    pending_id: int
    item: Task | Event


# --- 記憶（INT-6-2）---


class Memory(BaseModel):
    """利用者が「覚えておいて」と頼んだメモ。"""

    id: int
    text: str
    created_at: str


class MemoryList(BaseModel):
    """メモの一覧（探した結果は当たりの多い順、それ以外は新しい順）。"""

    items: list[Memory]


class MemoryChange(BaseModel):
    """メモを覚えた・忘れた結果。承認は通さないので、status はいつも done。"""

    status: Literal["done"]
    summary: str
    item: Memory
