"""変更の結果の summary（承認カードと読み上げに使う日本語の 1 文）を作る。

日付は「12月5日」の形にする（「12/5」は読み上げで分数に聞こえることがあるため）。
"""

from datetime import date, datetime

from jarvis_tools.models import Event, Task


def _day(d: date) -> str:
    return f"{d.month}月{d.day}日"


def _when(event: Event) -> str:
    if event.all_day:
        start_day = date.fromisoformat(event.start_at)
        if event.end_at is None or event.end_at == event.start_at:
            return f"{_day(start_day)} 終日"
        return f"{_day(start_day)}〜{_day(date.fromisoformat(event.end_at))} 終日"
    start = datetime.fromisoformat(event.start_at)
    text = f"{_day(start)} {start:%H:%M}"
    if event.end_at is None:
        return text
    end = datetime.fromisoformat(event.end_at)
    if end.date() == start.date():
        return f"{text}〜{end:%H:%M}"
    return f"{text}〜{_day(end)} {end:%H:%M}"


def task_added(task: Task) -> str:
    due = f"（締切 {_day(date.fromisoformat(task.due_date))}）" if task.due_date else ""
    return f"タスク「{task.title}」{due}を追加しました"


def task_completed(task: Task) -> str:
    return f"タスク「{task.title}」を完了にしました"


def task_deleted(task: Task) -> str:
    return f"タスク「{task.title}」を削除しました"


def event_added(event: Event) -> str:
    return f"予定「{event.title}」（{_when(event)}）を追加しました"


def event_completed(event: Event) -> str:
    return f"予定「{event.title}」を完了にしました"


def event_deleted(event: Event) -> str:
    return f"予定「{event.title}」を削除しました"
