"""ツールと画面用 API の入力の確認（docs/ARCHITECTURE.md「決めごと」）。

AI の書き間違いを、保存する前にここで止める。メッセージは AI が読んで言い直せる日本語にする。
"""

import calendar
import re
from dataclasses import dataclass
from datetime import date, datetime, tzinfo

from jarvis_tools.errors import InvalidArgumentError
from jarvis_tools.profile import load_profile

TITLE_MAX = 100
NOTES_MAX = 1000
LOCATION_MAX = 100
_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
_DATETIME = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})")
_DATETIME_EXAMPLE = "2026-12-05T10:40:00+09:00"


@dataclass(frozen=True)
class NewTask:
    title: str
    due_date: str | None
    notes: str
    kind: str = "other"
    effort_minutes: int | None = None


@dataclass(frozen=True)
class NewEvent:
    title: str
    start_at: str
    end_at: str | None
    all_day: bool
    location: str
    notes: str


def _no_such_date(value: str, name: str) -> str:
    """形は合っているがない日付（2026-02-30 など）の説明。何月が何日までかをコードで計算して書く。

    AI が「2 月は 29 日まで（平年）」のように誤って説明したため（QA-5-1 の T9）
    """
    year, month = int(value[:4]), int(value[5:7])
    if not 1 <= month <= 12:
        return (
            f"{name}: {value} という日付はありません。月は 1〜12 にしてください（YYYY-MM-DD の形）"
        )
    last = calendar.monthrange(year, month)[1]
    return (
        f"{name}: {value} という日付はありません。{year} 年 {month} 月は {last} 日までです"
        "（YYYY-MM-DD の形で、ある日付を渡してください）"
    )


def parse_date(value: str, name: str) -> date:
    """YYYY-MM-DD の日付を確かめて返す。"""
    if _DATE.fullmatch(value):
        try:
            return date.fromisoformat(value)
        except ValueError:
            raise InvalidArgumentError(_no_such_date(value, name)) from None
    raise InvalidArgumentError(
        f"{name} は YYYY-MM-DD の形にしてください（例: 2026-12-05）。受け取った値: {value!r}"
    )


def parse_datetime(value: str, name: str, tz: tzinfo) -> datetime:
    """時差付きの日時を確かめ、PC のタイムゾーン（tz）にそろえて返す。"""
    if _DATE.fullmatch(value):
        raise InvalidArgumentError(
            f"{name} が日付だけです。終日の予定なら all_day を true にしてください。"
            f"時刻があるなら {_DATETIME_EXAMPLE} の形にしてください"
        )
    try:
        if _DATETIME.fullmatch(value):
            return datetime.fromisoformat(value).astimezone(tz)
    except ValueError:
        pass
    raise InvalidArgumentError(
        f"{name} は時差付きの日時にしてください（例: {_DATETIME_EXAMPLE}）。受け取った値: {value!r}"
    )


def timestamp(now: datetime) -> str:
    """保存する時刻の文字列（例: 2026-12-02T09:00:00+09:00）。時差のない時刻はプログラムの誤り。"""
    if now.tzinfo is None:
        raise ValueError("now には時差付きの時刻を渡してください")
    return now.isoformat("T", "seconds")


def clean_text(value: str, label: str, max_len: int, *, required: bool = False) -> str:
    text = value.strip()
    if required and not 1 <= len(text) <= max_len:
        raise InvalidArgumentError(f"{label}は 1〜{max_len} 文字にしてください")
    if len(text) > max_len:
        raise InvalidArgumentError(f"{label}は {max_len} 文字以内にしてください")
    return text


_END_BEFORE_START = "終わり（end_at）は始まり（start_at）以降にしてください"


def _all_day_range(start_at: str, end_at: str | None) -> tuple[str, str | None]:
    start = parse_date(start_at, "終日の予定の start_at")
    if end_at is None:
        return start.isoformat(), None
    end = parse_date(end_at, "終日の予定の end_at")
    if end < start:
        raise InvalidArgumentError(_END_BEFORE_START)
    return start.isoformat(), end.isoformat()


def _timed_range(start_at: str, end_at: str | None, tz: tzinfo) -> tuple[str, str | None]:
    start = parse_datetime(start_at, "start_at", tz)
    if end_at is None:
        return start.isoformat("T", "seconds"), None
    end = parse_datetime(end_at, "end_at", tz)
    if end < start:
        raise InvalidArgumentError(_END_BEFORE_START)
    return start.isoformat("T", "seconds"), end.isoformat("T", "seconds")


EFFORT_MIN, EFFORT_MAX = 15, 1440


def parse_task_kind(kind: str) -> str:
    """作業の種類（プロフィールの task_kinds）を確かめる。"""
    ids = load_profile().task_kind_ids
    if kind not in ids:
        raise InvalidArgumentError(f"作業の種類（kind）は {'・'.join(ids)} のどれかにしてください")
    return kind


def parse_new_task(
    title: str,
    due_date: str | None,
    notes: str,
    kind: str = "other",
    effort_minutes: int | None = None,
) -> NewTask:
    if due_date is not None:
        parse_date(due_date, "due_date")
    if effort_minutes is not None and not EFFORT_MIN <= effort_minutes <= EFFORT_MAX:
        raise InvalidArgumentError(
            f"作業の大きさ（effort_minutes）は {EFFORT_MIN}〜{EFFORT_MAX} 分にしてください"
        )
    return NewTask(
        title=clean_text(title, "タイトル", TITLE_MAX, required=True),
        due_date=due_date,
        notes=clean_text(notes, "メモ", NOTES_MAX),
        kind=parse_task_kind(kind),
        effort_minutes=effort_minutes,
    )


def parse_new_event(
    *,
    title: str,
    start_at: str,
    end_at: str | None,
    all_day: bool,
    location: str,
    notes: str,
    tz: tzinfo,
) -> NewEvent:
    clean_title = clean_text(title, "タイトル", TITLE_MAX, required=True)
    if all_day:
        start, end = _all_day_range(start_at, end_at)
    else:
        start, end = _timed_range(start_at, end_at, tz)
    return NewEvent(
        title=clean_title,
        start_at=start,
        end_at=end,
        all_day=all_day,
        location=clean_text(location, "場所", LOCATION_MAX),
        notes=clean_text(notes, "メモ", NOTES_MAX),
    )
