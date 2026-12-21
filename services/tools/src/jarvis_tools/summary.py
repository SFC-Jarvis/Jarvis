"""変更の結果の summary（承認カードと読み上げに使う日本語の 1 文）を作る。

日付は「12月5日」の形にする（「12/5」は読み上げで分数に聞こえることがあるため）。
"""

from datetime import date, datetime

from jarvis_tools.models import Event, RecurringEvent, Task
from jarvis_tools.profile import load_profile


def _day(d: date) -> str:
    return f"{d.month}月{d.day}日"


def when(start_at: str, end_at: str | None, all_day: bool) -> str:
    """予定の日時を読み上げやすい形にする（例: 「12月2日 18:00〜22:00」「12月5日 終日」）。"""
    if all_day:
        start_day = date.fromisoformat(start_at)
        if end_at is None or end_at == start_at:
            return f"{_day(start_day)} 終日"
        return f"{_day(start_day)}〜{_day(date.fromisoformat(end_at))} 終日"
    start = datetime.fromisoformat(start_at)
    text = f"{_day(start)} {start:%H:%M}"
    if end_at is None:
        return text
    end = datetime.fromisoformat(end_at)
    if end.date() == start.date():
        return f"{text}〜{end:%H:%M}"
    return f"{text}〜{_day(end)} {end:%H:%M}"


# --- 何をするか（「〜を追加」まで）。実行後は「しました」、承認待ちは ask() で問いかけにする ---


def add_task_text(title: str, due_date: str | None) -> str:
    due = f"（締切 {_day(date.fromisoformat(due_date))}）" if due_date else ""
    return f"タスク「{title}」{due}を追加"


def complete_task_text(task: Task) -> str:
    return f"タスク「{task.title}」を完了に"


def delete_task_text(task: Task) -> str:
    return f"タスク「{task.title}」を削除"


def add_event_text(title: str, start_at: str, end_at: str | None, all_day: bool) -> str:
    return f"予定「{title}」（{when(start_at, end_at, all_day)}）を追加"


def complete_event_text(event: Event) -> str:
    return f"予定「{event.title}」を完了に"


def delete_event_text(event: Event) -> str:
    return f"予定「{event.title}」を削除"


def done(text: str) -> str:
    """実行した後の文（例: 「タスク「牛乳を買う」を追加しました」）。"""
    return f"{text}しました"


def ask(text: str) -> str:
    """承認を求める文（例: 「タスク「牛乳を買う」を追加します。よろしいですか？」）。"""
    return f"{text}します。よろしいですか？"


def task_added(task: Task) -> str:
    return done(add_task_text(task.title, task.due_date))


def task_completed(task: Task) -> str:
    return done(complete_task_text(task))


def task_deleted(task: Task) -> str:
    return done(delete_task_text(task))


def event_added(event: Event) -> str:
    return done(add_event_text(event.title, event.start_at, event.end_at, event.all_day))


def event_completed(event: Event) -> str:
    return done(complete_event_text(event))


def event_deleted(event: Event) -> str:
    return done(delete_event_text(event))


# --- 記憶（INT-6-2）---

_MEMO_PREVIEW = 30


def _memo(text: str) -> str:
    """読み上げが長くならないよう、メモは 30 文字で切る。"""
    return text if len(text) <= _MEMO_PREVIEW else f"{text[:_MEMO_PREVIEW]}…"


def memory_saved(text: str) -> str:
    return f"「{_memo(text)}」を覚えました"


def memory_forgotten(text: str) -> str:
    return f"「{_memo(text)}」を忘れました"


# --- 毎週の繰り返しの予定と欠席（DT-6-4）---


def _weekly(weekday: str, start_time: str, end_time: str) -> str:
    return f"{weekday}曜 {start_time}〜{end_time}"


def add_recurring_text(title: str, weekday: str, start_time: str, end_time: str, kind: str) -> str:
    label = load_profile().event_kind_label(kind)
    return f"毎週の予定「{title}」（{_weekly(weekday, start_time, end_time)}・{label}）を追加"


def delete_recurring_text(r: RecurringEvent) -> str:
    return f"毎週の予定「{r.title}」（{_weekly(r.weekday, r.start_time, r.end_time)}）を削除"


def absence_text(title: str, day: date) -> str:
    return f"「{title}」（{_day(day)}）を欠席として記録"
