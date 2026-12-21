"""承認待ちの読み書き（DT-6-1。リポジトリ層の一部。SQL はここと repository.py だけに書く）。

AI（MCP ツール）からの追加・完了・削除は、すぐには実行しない（docs/ARCHITECTURE.md「承認の設計」）:
1. request_*: 入力を確かめて承認待ちを作り、承認を求める文を返す（データは変えない）
2. approve: 画面か声で承認されたら実行する。reject: 断る
承認する口は HTTP API（api.py）だけに置き、MCP には置かない（AI が自分で承認できないようにする）。
"""

import json
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from jarvis_tools import recurring, repository, summary
from jarvis_tools.errors import ConflictError, NotFoundError, ToolsError
from jarvis_tools.inputs import parse_new_event, parse_new_task, timestamp
from jarvis_tools.models import (
    ApprovalList,
    ApprovalResult,
    Event,
    PayloadValue,
    PendingAction,
    PendingActionName,
    RecurringAbsence,
    RecurringEvent,
    Task,
)

EXPIRES_IN = timedelta(minutes=10)

_STATUS_WORDS = {
    "approved": "承認されています",
    "rejected": "却下されています",
    "failed": "実行に失敗しています",
}


@dataclass(frozen=True)
class Requested:
    """承認待ちを作った結果。summary は承認を求める 1 文。"""

    pending_id: int
    summary: str


# --- 承認待ちを作る ---


def _create(
    conn: sqlite3.Connection,
    action: PendingActionName,
    payload: dict[str, PayloadValue],
    text: str,
    now: datetime,
) -> Requested:
    ask = summary.ask(text)
    with conn:
        cur = conn.execute(
            "INSERT INTO pending_actions (action, payload, summary, created_at, expires_at)"
            " VALUES (?, ?, ?, ?, ?)",
            (
                action,
                json.dumps(payload, ensure_ascii=False),
                ask,
                timestamp(now),
                timestamp(now + EXPIRES_IN),
            ),
        )
    return Requested(pending_id=int(cur.lastrowid or 0), summary=ask)


def request_add_task(
    conn: sqlite3.Connection,
    *,
    title: str,
    due_date: str | None,
    notes: str,
    now: datetime,
    kind: str = "other",
    effort_minutes: int | None = None,
) -> Requested:
    new = parse_new_task(title, due_date, notes, kind, effort_minutes)
    payload: dict[str, PayloadValue] = {
        "title": new.title,
        "due_date": new.due_date,
        "notes": new.notes,
        "kind": new.kind,
        "effort_minutes": new.effort_minutes,
    }
    return _create(conn, "add_task", payload, summary.add_task_text(new.title, new.due_date), now)


def _open_task(conn: sqlite3.Connection, task_id: int) -> Task:
    task = repository.get_task(conn, task_id)
    if task.status == "done":
        raise ConflictError(f"タスク {task_id} はすでに完了しています")
    return task


def request_complete_task(conn: sqlite3.Connection, task_id: int, *, now: datetime) -> Requested:
    task = _open_task(conn, task_id)
    return _create(
        conn, "complete_task", {"task_id": task_id}, summary.complete_task_text(task), now
    )


def request_delete_task(conn: sqlite3.Connection, task_id: int, *, now: datetime) -> Requested:
    task = repository.get_task(conn, task_id)
    return _create(conn, "delete_task", {"task_id": task_id}, summary.delete_task_text(task), now)


def request_add_event(
    conn: sqlite3.Connection,
    *,
    title: str,
    start_at: str,
    end_at: str | None,
    all_day: bool,
    location: str,
    notes: str,
    now: datetime,
) -> Requested:
    if now.tzinfo is None:
        raise ValueError("now には時差付きの時刻を渡してください")
    new = parse_new_event(
        title=title,
        start_at=start_at,
        end_at=end_at,
        all_day=all_day,
        location=location,
        notes=notes,
        tz=now.tzinfo,
    )
    payload: dict[str, PayloadValue] = {
        "title": new.title,
        "start_at": new.start_at,
        "end_at": new.end_at,
        "all_day": new.all_day,
        "location": new.location,
        "notes": new.notes,
    }
    text = summary.add_event_text(new.title, new.start_at, new.end_at, new.all_day)
    return _create(conn, "add_event", payload, text, now)


def request_complete_event(conn: sqlite3.Connection, event_id: int, *, now: datetime) -> Requested:
    event = repository.get_event(conn, event_id)
    if event.status == "done":
        raise ConflictError(f"予定 {event_id} はすでに完了しています")
    return _create(
        conn, "complete_event", {"event_id": event_id}, summary.complete_event_text(event), now
    )


def request_delete_event(conn: sqlite3.Connection, event_id: int, *, now: datetime) -> Requested:
    event = repository.get_event(conn, event_id)
    return _create(
        conn, "delete_event", {"event_id": event_id}, summary.delete_event_text(event), now
    )


def request_add_recurring_event(
    conn: sqlite3.Connection,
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
    now: datetime,
) -> Requested:
    new = recurring.parse_new_recurring(
        title=title,
        weekday=weekday,
        start_time=start_time,
        end_time=end_time,
        kind=kind,
        location=location,
        notes=notes,
        starts_on=starts_on,
        ends_on=ends_on,
    )
    payload: dict[str, PayloadValue] = {
        "title": new.title,
        "weekday": recurring.WEEKDAYS[new.weekday],
        "start_time": new.start_time,
        "end_time": new.end_time,
        "kind": new.kind,
        "location": new.location,
        "notes": new.notes,
        "starts_on": new.starts_on,
        "ends_on": new.ends_on,
    }
    text = summary.add_recurring_text(
        new.title, recurring.WEEKDAYS[new.weekday], new.start_time, new.end_time, new.kind
    )
    return _create(conn, "add_recurring_event", payload, text, now)


def request_delete_recurring_event(
    conn: sqlite3.Connection, recurring_event_id: int, *, now: datetime
) -> Requested:
    r = recurring.get_recurring_event(conn, recurring_event_id)
    payload: dict[str, PayloadValue] = {"recurring_event_id": recurring_event_id}
    return _create(conn, "delete_recurring_event", payload, summary.delete_recurring_text(r), now)


def request_record_absence(
    conn: sqlite3.Connection, recurring_event_id: int, *, date: str, now: datetime
) -> Requested:
    r, d = recurring.check_absence(conn, recurring_event_id, date)
    payload: dict[str, PayloadValue] = {"recurring_event_id": recurring_event_id, "date": date}
    return _create(conn, "record_absence", payload, summary.absence_text(r.title, d), now)


# --- 一覧・承認・却下 ---


def _row_to_action(row: sqlite3.Row) -> PendingAction:
    data = dict(row)
    data["payload"] = json.loads(data["payload"])
    data["result"] = json.loads(data["result"]) if data["result"] is not None else None
    return PendingAction(**data)


def _expire_old(conn: sqlite3.Connection, now: datetime) -> None:
    """期限を過ぎた承認待ちを expired にする（時差が違っても正しく比べるため Python で比べる）。"""
    rows = conn.execute(
        "SELECT id, expires_at FROM pending_actions WHERE status = 'pending'"
    ).fetchall()
    expired = [r["id"] for r in rows if datetime.fromisoformat(r["expires_at"]) <= now]
    if not expired:
        return
    with conn:
        conn.executemany(
            "UPDATE pending_actions SET status = 'expired', resolved_at = ?"
            " WHERE id = ? AND status = 'pending'",
            [(timestamp(now), i) for i in expired],
        )


def list_approvals(
    conn: sqlite3.Connection, *, now: datetime, status: Literal["pending", "all"] = "pending"
) -> ApprovalList:
    """承認待ちの一覧（古い順）。期限を過ぎたものは expired にして、pending の一覧から外す。"""
    _expire_old(conn, now)
    sql = "SELECT * FROM pending_actions"
    if status == "pending":
        sql += " WHERE status = 'pending'"
    rows = conn.execute(sql + " ORDER BY id").fetchall()
    return ApprovalList(items=[_row_to_action(r) for r in rows])


def _get_pending(conn: sqlite3.Connection, pending_id: int, now: datetime) -> PendingAction:
    """承認・却下できる承認待ちを返す。なければ NotFound、処理済み・期限切れは Conflict。"""
    _expire_old(conn, now)
    row = conn.execute("SELECT * FROM pending_actions WHERE id = ?", (pending_id,)).fetchone()
    if row is None:
        raise NotFoundError(f"承認待ち {pending_id} は見つかりません")
    action = _row_to_action(row)
    if action.status == "pending":
        return action
    if action.status == "expired":
        raise ConflictError("承認の期限が切れました。もう一度頼んでください")
    raise ConflictError(f"承認待ち {pending_id} はすでに{_STATUS_WORDS[action.status]}")


def _claim(
    conn: sqlite3.Connection, pending_id: int, status: Literal["approved", "rejected"], now: str
) -> None:
    """状態を pending から変える。同時に 2 回押されても、変えられるのは 1 回だけにする。"""
    with conn:
        cur = conn.execute(
            "UPDATE pending_actions SET status = ?, resolved_at = ?"
            " WHERE id = ? AND status = 'pending'",
            (status, now, pending_id),
        )
    if cur.rowcount != 1:
        raise ConflictError(f"承認待ち {pending_id} はすでに処理されています")


def _str(payload: dict[str, PayloadValue], key: str) -> str:
    return str(payload[key])


def _opt_str(payload: dict[str, PayloadValue], key: str) -> str | None:
    value = payload.get(key)
    return None if value is None else str(value)


def _int(payload: dict[str, PayloadValue], key: str) -> int:
    return int(payload[key] or 0)


def _opt_int(payload: dict[str, PayloadValue], key: str) -> int | None:
    value = payload.get(key)
    return None if value is None else int(value)


Changed = Task | Event | RecurringEvent | RecurringAbsence


def _run(conn: sqlite3.Connection, action: PendingAction, now: datetime) -> tuple[Changed, str]:
    """承認待ちの中身を実行し、変えたものと実行後の文を返す。"""
    p = action.payload
    match action.action:
        case "add_task":
            task = repository.add_task(
                conn,
                title=_str(p, "title"),
                due_date=_opt_str(p, "due_date"),
                notes=_str(p, "notes"),
                kind=_opt_str(p, "kind") or "other",
                effort_minutes=_opt_int(p, "effort_minutes"),
                now=now,
            )
            return task, summary.task_added(task)
        case "complete_task":
            task = repository.complete_task(conn, _int(p, "task_id"), now=now)
            return task, summary.task_completed(task)
        case "delete_task":
            task = repository.delete_task(conn, _int(p, "task_id"))
            return task, summary.task_deleted(task)
        case "add_event":
            event = repository.add_event(
                conn,
                title=_str(p, "title"),
                start_at=_str(p, "start_at"),
                end_at=_opt_str(p, "end_at"),
                all_day=bool(p.get("all_day")),
                location=_str(p, "location"),
                notes=_str(p, "notes"),
                now=now,
            )
            return event, summary.event_added(event)
        case "complete_event":
            event = repository.complete_event(conn, _int(p, "event_id"), now=now)
            return event, summary.event_completed(event)
        case "delete_event":
            event = repository.delete_event(conn, _int(p, "event_id"))
            return event, summary.event_deleted(event)
        case "add_recurring_event":
            new = recurring.parse_new_recurring(
                title=_str(p, "title"),
                weekday=_str(p, "weekday"),
                start_time=_str(p, "start_time"),
                end_time=_str(p, "end_time"),
                kind=_str(p, "kind"),
                location=_str(p, "location"),
                notes=_str(p, "notes"),
                starts_on=_opt_str(p, "starts_on"),
                ends_on=_opt_str(p, "ends_on"),
            )
            r = recurring.add_recurring_event(conn, new, now=now)
            text = summary.add_recurring_text(r.title, r.weekday, r.start_time, r.end_time, r.kind)
            return r, summary.done(text)
        case "delete_recurring_event":
            r = recurring.delete_recurring_event(conn, _int(p, "recurring_event_id"))
            return r, summary.done(summary.delete_recurring_text(r))
        case "record_absence":
            absence = recurring.record_absence(
                conn, _int(p, "recurring_event_id"), day=_str(p, "date"), now=now
            )
            day = datetime.fromisoformat(absence.date).date()
            return absence, summary.done(summary.absence_text(absence.title, day))


def _save_result(
    conn: sqlite3.Connection, pending_id: int, status: str, result: dict[str, PayloadValue]
) -> None:
    with conn:
        conn.execute(
            "UPDATE pending_actions SET status = ?, result = ? WHERE id = ?",
            (status, json.dumps(result, ensure_ascii=False), pending_id),
        )


_ID_KEYS: dict[type, str] = {
    Task: "task_id",
    Event: "event_id",
    RecurringEvent: "recurring_event_id",
    RecurringAbsence: "absence_id",
}


def approve(conn: sqlite3.Connection, pending_id: int, *, now: datetime) -> ApprovalResult:
    """承認して実行する。実行できなかったら failed にして、理由を result に残してエラーを投げる。"""
    action = _get_pending(conn, pending_id, now)
    _claim(conn, pending_id, "approved", timestamp(now))
    try:
        item, done_text = _run(conn, action, now)
    except ToolsError as e:
        _save_result(conn, pending_id, "failed", {"code": e.code, "message": str(e)})
        raise
    _save_result(
        conn, pending_id, "approved", {_ID_KEYS[type(item)]: item.id, "summary": done_text}
    )
    return ApprovalResult(status="done", summary=done_text, pending_id=pending_id, item=item)


def reject(conn: sqlite3.Connection, pending_id: int, *, now: datetime) -> PendingAction:
    """断る（何も実行しない）。断った後の承認待ちを返す。"""
    _get_pending(conn, pending_id, now)
    _claim(conn, pending_id, "rejected", timestamp(now))
    row = conn.execute("SELECT * FROM pending_actions WHERE id = ?", (pending_id,)).fetchone()
    return _row_to_action(row)
