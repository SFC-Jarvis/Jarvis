"""プロフィール（DT-6-4）。指示文ではなく、データ（profiles/*.json）として持つ。

作業計画（DT-7-2）がこの値で判定と割り当てを行う。AI には渡さない（エンジンを替えても同じに動く）。
値の意味は docs/ARCHITECTURE.md「作業計画のロジック」。
"""

import re
from functools import cache
from pathlib import Path
from typing import Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

PROFILES_DIR = Path(__file__).resolve().parent / "profiles"
DEFAULT_PROFILE = "busy_student"
_HHMM = re.compile(r"([01]\d|2[0-3]):[0-5]\d")


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class EventKind(_Frozen):
    """予定の種類（授業・バイトなど）。"""

    id: str
    label: str


class Step(_Frozen):
    """作業の手順。重みで残りの作業の時間を分ける。"""

    name: str
    weight: int = Field(gt=0)


class TaskKind(_Frozen):
    """作業の種類ごとの逆算の雛形（例: レポートは締切の 5 日前から・240 分）。"""

    id: str
    label: str
    start_days_before: int = Field(ge=1)
    default_minutes: int = Field(gt=0)
    steps: tuple[Step, ...] = Field(min_length=1)


class Profile(_Frozen):
    id: str
    name: str
    description: str = ""
    event_kinds: tuple[EventKind, ...] = Field(min_length=1)
    work_start: str  # 作業してよい時間（HH:MM）。利用者の設定があればそちらを使う
    work_end: str
    buffer_minutes: int = Field(ge=0)  # 予定の前後の余白
    block_min_minutes: int = Field(gt=0)
    block_max_minutes: int = Field(gt=0)
    block_step_minutes: int = Field(gt=0)
    daily_limit_minutes: int = Field(gt=0)  # 1 日の作業の上限（すべてのタスクの合計）
    skip_due_date: bool  # 締切の当日は入れない
    default_task_kind: str
    task_kinds: tuple[TaskKind, ...] = Field(min_length=1)

    @field_validator("work_start", "work_end")
    @classmethod
    def _hhmm(cls, v: str) -> str:
        if not _HHMM.fullmatch(v):
            raise ValueError("時刻は HH:MM の形にしてください")
        return v

    @model_validator(mode="after")
    def _consistent(self) -> Self:
        for name, ids in (
            ("予定の種類", [k.id for k in self.event_kinds]),
            ("作業の種類", [k.id for k in self.task_kinds]),
        ):
            if len(ids) != len(set(ids)):
                raise ValueError(f"{name}の ID が重なっています")
        if self.default_task_kind not in self.task_kind_ids:
            raise ValueError("default_task_kind が作業の種類にありません")
        if self.work_end <= self.work_start:
            raise ValueError("work_end は work_start より後にしてください")
        if self.block_max_minutes < self.block_min_minutes:
            raise ValueError("block_max_minutes は block_min_minutes 以上にしてください")
        return self

    @property
    def task_kind_ids(self) -> tuple[str, ...]:
        return tuple(k.id for k in self.task_kinds)

    @property
    def event_kind_ids(self) -> tuple[str, ...]:
        return tuple(k.id for k in self.event_kinds)

    def task_kind(self, kind_id: str) -> TaskKind:
        """作業の種類の雛形。知らない種類は既定（その他）として扱う。"""
        by_id = {k.id: k for k in self.task_kinds}
        return by_id.get(kind_id) or by_id[self.default_task_kind]

    def event_kind_label(self, kind_id: str) -> str:
        return {k.id: k.label for k in self.event_kinds}.get(kind_id, kind_id)


@cache
def load_profile(profile_id: str = DEFAULT_PROFILE) -> Profile:
    """プロフィールを読む（1 回読んだら使い回す）。"""
    path = PROFILES_DIR / f"{profile_id}.json"
    return Profile.model_validate_json(path.read_text(encoding="utf-8"))
