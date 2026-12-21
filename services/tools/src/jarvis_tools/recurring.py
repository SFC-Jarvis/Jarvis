"""毎週の繰り返しの予定と欠席（DT-6-4。リポジトリ層の一部。SQL はここにも書く）。

授業・バイト・部活などを「曜日と時刻」で 1 回だけ登録し、一覧（list_events）と今日の予定には
その日の時刻に展開して出す。追加・削除・欠席の記録は承認を通す（approvals.py が呼ぶ）。
"""

import re
import sqlite3
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, tzinfo

from jarvis_tools.errors import ConflictError, InvalidArgumentError, NotFoundError
from jarvis_tools.inputs import (
    LOCATION_MAX,
    NOTES_MAX,
    TITLE_MAX,
    clean_text,
    parse_date,
    timestamp,
)
from jarvis_tools.models import Event, RecurringAbsence, RecurringEvent, RecurringEventList
from jarvis_tools.profile import load_profile

WEEKDAYS = "月火水木金土日"
_TIME = re.compile(r"([01]?\d|2[0-3]):([0-5]\d)")


@dataclass(frozen=True)
class NewRecurring:
    title: str
    kind: str
    weekday: int  # 0 が月曜
    start_time: str  # HH:MM
    end_time: str
    location: str
    notes: str
    starts_on: str | None
    ends_on: str | None


def parse_weekday(value: str) -> int:
    """「月」「月曜」「月曜日」を 0〜6（0 が月曜）にする。"""
    v = value.strip()
    for suffix in ("曜日", "曜"):
        v = v.removesuffix(suffix)
    if len(v) != 1 or v not in WEEKDAYS:
        raise InvalidArgumentError(
            "曜日（weekday）は 月・火・水・木・金・土・日 のどれか 1 つにしてください。"
            f"受け取った値: {value!r}"
        )
    return WEEKDAYS.index(v)


def parse_time(value: str, name: str) -> str:
    """「9:00」「09:00」を HH:MM にそろえる。"""
    m = _TIME.fullmatch(value.strip())
    if not m:
        raise InvalidArgumentError(
            f"{name} は HH:MM の形（00:00〜23:59。例: 10:40）にしてください。"
            f"受け取った値: {value!r}"
        )
    return f"{int(m.group(1)):02d}:{m.group(2)}"


def parse_new_recurring(
    *,
    title: str,
    weekday: str,
    start_time: str,
    end_time: str,
    kind: str,
    location: str,
    notes: str,
    starts_on: str | None,
    ends_on: str | None,
) -> NewRecurring:
    profile = load_profile()
    if kind not in profile.event_kind_ids:
        labels = "・".join(f"{k.id}（{k.label}）" for k in profile.event_kinds)
        raise InvalidArgumentError(f"予定の種類（kind）は {labels} のどれかにしてください")
    start, end = parse_time(start_time, "start_time"), parse_time(end_time, "end_time")
    if end <= start:
        raise InvalidArgumentError(
            "終わり（end_time）は始まり（start_time）より後にしてください（日をまたぐ予定は登録できません）"
        )
    if starts_on is not None:
        parse_date(starts_on, "starts_on")
    if ends_on is not None:
        parse_date(ends_on, "ends_on")
    if starts_on is not None and ends_on is not None and ends_on < starts_on:
        raise InvalidArgumentError("期間の終わり（ends_on）は始まり（starts_on）以降にしてください")
    return NewRecurring(
        title=clean_text(title, "タイトル", TITLE_MAX, required=True),
        kind=kind,
        weekday=parse_weekday(weekday),
        start_time=start,
        end_time=end,
        location=clean_text(location, "場所", LOCATION_MAX),
        notes=clean_text(notes, "メモ", NOTES_MAX),
        starts_on=starts_on,
        ends_on=ends_on,
    )


def _to_model(row: sqlite3.Row) -> RecurringEvent:
    data = dict(row)
    data["weekday"] = WEEKDAYS[data["weekday"]]
    return RecurringEvent(**data)


def get_recurring_event(conn: sqlite3.Connection, recurring_event_id: int) -> RecurringEvent:
    row = conn.execute(
        "SELECT * FROM recurring_events WHERE id = ?", (recurring_event_id,)
    ).fetchone()
    if row is None:
        raise NotFoundError(
            f"毎週の予定 {recurring_event_id} は見つかりません。"
            "list_recurring_events で ID を確かめてください"
        )
    return _to_model(row)


def _no_spaces(text: str) -> str:
    return text.replace(" ", "").replace("　", "")


def list_recurring_events(
    conn: sqlite3.Connection, title_contains: str | None = None
) -> RecurringEventList:
    """毎週の予定の一覧（曜日・始まりの順）。title_contains で名前の一部で絞れる（空白は無視）。"""
    rows = conn.execute(
        "SELECT * FROM recurring_events ORDER BY weekday, start_time, id"
    ).fetchall()
    items = [_to_model(r) for r in rows]
    if title_contains:
        needle = _no_spaces(title_contains)
        items = [r for r in items if needle in _no_spaces(r.title)]
    return RecurringEventList(items=items)


def add_recurring_event(
    conn: sqlite3.Connection, new: NewRecurring, *, now: datetime
) -> RecurringEvent:
    """毎週の予定を入れる（承認の後に呼ぶ）。"""
    at = timestamp(now)
    with conn:
        cur = conn.execute(
            "INSERT INTO recurring_events (title, kind, weekday, start_time, end_time, location,"
            " notes, starts_on, ends_on, created_at, updated_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                new.title,
                new.kind,
                new.weekday,
                new.start_time,
                new.end_time,
                new.location,
                new.notes,
                new.starts_on,
                new.ends_on,
                at,
                at,
            ),
        )
    return get_recurring_event(conn, int(cur.lastrowid or 0))


def delete_recurring_event(conn: sqlite3.Connection, recurring_event_id: int) -> RecurringEvent:
    """毎週の予定を消す（欠席の記録も一緒に消える）。消したものを返す。"""
    with conn:
        r = get_recurring_event(conn, recurring_event_id)
        conn.execute("DELETE FROM recurring_events WHERE id = ?", (recurring_event_id,))
    return r


def _in_period(r: RecurringEvent, d: date) -> bool:
    iso = d.isoformat()
    return (r.starts_on is None or r.starts_on <= iso) and (r.ends_on is None or iso <= r.ends_on)


def check_absence(
    conn: sqlite3.Connection, recurring_event_id: int, day: str
) -> tuple[RecurringEvent, date]:
    """欠席を付けられる回かを確かめる（その曜日・期間の中・まだ付けていない）。"""
    r = get_recurring_event(conn, recurring_event_id)
    d = parse_date(day, "date")
    actual = WEEKDAYS[d.weekday()]
    if actual != r.weekday:
        raise InvalidArgumentError(
            f"「{r.title}」は{r.weekday}曜の予定です。"
            f"{day} は{actual}曜なので、その日の回はありません"
        )
    if not _in_period(r, d):
        raise InvalidArgumentError(f"{day} は「{r.title}」の期間の外です")
    dup = conn.execute(
        "SELECT 1 FROM recurring_absences WHERE recurring_event_id = ? AND date = ?",
        (recurring_event_id, day),
    ).fetchone()
    if dup is not None:
        raise ConflictError(f"「{r.title}」の {day} は、すでに欠席として記録しています")
    return r, d


def record_absence(
    conn: sqlite3.Connection, recurring_event_id: int, *, day: str, now: datetime
) -> RecurringAbsence:
    """欠席を記録する（承認の後に呼ぶ）。"""
    check_absence(conn, recurring_event_id, day)
    with conn:
        cur = conn.execute(
            "INSERT INTO recurring_absences (recurring_event_id, date, created_at)"
            " VALUES (?, ?, ?)",
            (recurring_event_id, day, timestamp(now)),
        )
    return _absence(conn, int(cur.lastrowid or 0))


_ABSENCE_SQL = (
    "SELECT a.id, a.recurring_event_id, r.title, a.date, a.created_at"
    " FROM recurring_absences a JOIN recurring_events r ON r.id = a.recurring_event_id"
)


def _absence(conn: sqlite3.Connection, absence_id: int) -> RecurringAbsence:
    row = conn.execute(f"{_ABSENCE_SQL} WHERE a.id = ?", (absence_id,)).fetchone()
    return RecurringAbsence(**dict(row))


def list_absences(conn: sqlite3.Connection) -> list[RecurringAbsence]:
    """欠席の記録（日付の順）。作業計画（DT-7-2）の「欠席」の判定に使う。"""
    rows = conn.execute(f"{_ABSENCE_SQL} ORDER BY a.date, a.id").fetchall()
    return [RecurringAbsence(**dict(r)) for r in rows]


def occurrences(
    conn: sqlite3.Connection,
    *,
    start: date,
    end: date,
    tz: tzinfo,
    title_contains: str | None = None,
) -> list[Event]:
    """start〜end の各日に、毎週の予定をその日の時刻に展開する。

    欠席した回には absent を付ける。
    """
    rules = list_recurring_events(conn, title_contains).items
    if not rules:
        return []
    absent = {
        (a.recurring_event_id, a.date)
        for a in list_absences(conn)
        if start.isoformat() <= a.date <= end.isoformat()
    }
    events: list[Event] = []
    d = start
    while d <= end:
        for r in rules:
            if r.weekday == WEEKDAYS[d.weekday()] and _in_period(r, d):
                events.append(_occurrence(r, d, tz, (r.id, d.isoformat()) in absent))
        d += timedelta(days=1)
    return events


def _at(d: date, hhmm: str, tz: tzinfo) -> str:
    hour, minute = (int(x) for x in hhmm.split(":"))
    return datetime.combine(d, time(hour, minute), tzinfo=tz).isoformat("T", "seconds")


def _occurrence(r: RecurringEvent, d: date, tz: tzinfo, absent: bool) -> Event:
    return Event(
        id=None,
        title=r.title,
        notes=r.notes,
        location=r.location,
        start_at=_at(d, r.start_time, tz),
        end_at=_at(d, r.end_time, tz),
        all_day=False,
        status="scheduled",
        created_at=r.created_at,
        updated_at=r.updated_at,
        completed_at=None,
        recurring_event_id=r.id,
        kind=r.kind,
        absent=absent,
    )
