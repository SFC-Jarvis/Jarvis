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
    kind: str = "other"  # 作業の種類（プロフィールの task_kinds。DT-6-4）
    effort_minutes: int | None = None  # 作業の大きさ（分）。なければ雛形の標準

    @computed_field  # type: ignore[prop-decorator]
    @property
    def due_weekday(self) -> str | None:
        """締切の曜日（月〜日）。AI が曜日を自分で計算して誤るので、データに入れて渡す（QA-5-1）"""
        return _weekday(self.due_date) if self.due_date else None


class Event(BaseModel):
    """予定。

    毎週の繰り返しの予定をその日に展開した回は、id が None で recurring_event_id を持つ。
    """

    id: int | None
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
    task_id: int | None = None  # 作業計画で入れた作業ブロックなら、そのタスク（DT-7-2）
    recurring_event_id: int | None = None  # 毎週の繰り返しの予定を展開した回（DT-6-4）
    kind: str | None = None  # 繰り返しの予定の種類（授業・バイトなど）
    absent: bool = False  # 繰り返しの予定のうち、欠席を記録した回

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
    "add_task",
    "complete_task",
    "delete_task",
    "add_event",
    "complete_event",
    "delete_event",
    "add_recurring_event",
    "delete_recurring_event",
    "record_absence",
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
    item: "Task | Event | RecurringEvent | RecurringAbsence"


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


# --- 毎週の繰り返しの予定（DT-6-4）---


class RecurringEvent(BaseModel):
    """毎週の繰り返しの予定（授業・バイト・部活など）。一覧ではその日の時刻に展開して出す。"""

    id: int
    title: str
    kind: str  # プロフィールの予定の種類（class・part_time など）
    weekday: str  # 月〜日
    start_time: str  # HH:MM
    end_time: str
    location: str
    notes: str
    starts_on: str | None  # この日から（学期の始まりなど。なければずっと）
    ends_on: str | None  # この日まで
    created_at: str
    updated_at: str


class RecurringEventList(BaseModel):
    """毎週の予定の一覧（曜日と始まりの順）。"""

    items: list[RecurringEvent]


class RecurringAbsence(BaseModel):
    """繰り返しの予定のうち、その日だけ出なかった回（欠席）。"""

    id: int
    recurring_event_id: int
    title: str
    date: str  # YYYY-MM-DD
    created_at: str


class PendingChange(BaseModel):
    """承認待ちを作った結果（毎週の予定の追加・削除・欠席）。summary は承認を求める 1 文。"""

    status: Literal["pending"]
    summary: str
    pending_id: int


ApprovalResult.model_rebuild()
