"""テスト用データを入れる（DT-4-1）。プロフィール「多忙な大学生」の数日を想定した例。

使い方: uv run python -m jarvis_tools.seed
- 保存先は設定（JARVIS_DATA_DIR）の DB
- タスクか予定がすでにあれば何もしない（本物のデータを壊さない）
- 日付は実行した日を「今日」として決める
"""

import sqlite3
from datetime import date, datetime, timedelta

from jarvis_tools.config import load_settings
from jarvis_tools.db import connect
from jarvis_tools.repository import count_all, insert_event, insert_task
from jarvis_tools.schema import migrate


def _at(day: date, hm: str) -> str:
    """その日の時刻を、PC の時差付きの ISO 8601 にする（例: 2026-12-02T10:40:00+09:00）。"""
    hour, minute = (int(x) for x in hm.split(":"))
    return (
        datetime(day.year, day.month, day.day, hour, minute).astimezone().isoformat("T", "seconds")
    )


def seed(conn: sqlite3.Connection, today: date) -> int:
    """空の DB にテスト用データを入れ、入れた件数を返す。データがあれば 0。"""
    if count_all(conn) > 0:
        return 0
    now = datetime.now().astimezone().isoformat("T", "seconds")

    def day(n: int) -> date:
        return today + timedelta(days=n)

    tasks = [
        ("英語の課題を出す", day(1).isoformat(), False),
        ("社会学のレポート（2000 字）", day(3).isoformat(), False),
        ("バイトのシフト希望を出す", day(5).isoformat(), False),
        ("サークルの会計をまとめる", None, False),
        ("小テストの勉強", day(-1).isoformat(), True),
    ]
    # （題名, 始まり, 終わり, 終日か, 場所）
    events = [
        ("統計学の授業", _at(today, "10:40"), _at(today, "12:10"), False, "κ11"),
        ("カフェのバイト", _at(today, "18:00"), _at(today, "22:00"), False, ""),
        ("学園祭の準備", today.isoformat(), None, True, ""),
        ("部活の練習", _at(day(1), "17:00"), _at(day(1), "19:00"), False, ""),
        ("インターンの面談", _at(day(2), "13:00"), _at(day(2), "14:00"), False, "オンライン"),
    ]
    with conn:
        for title, due, done in tasks:
            insert_task(conn, title=title, due_date=due, done=done, now=now)
        for title, start, end, all_day, location in events:
            insert_event(
                conn,
                title=title,
                start_at=start,
                end_at=end,
                all_day=all_day,
                location=location,
                now=now,
            )
    return len(tasks) + len(events)


def main(env: dict[str, str] | None = None, today: date | None = None) -> str:
    settings = load_settings(env)
    conn = connect(settings.db_path)
    try:
        migrate(conn)
        added = seed(conn, today or date.today())
    finally:
        conn.close()
    if added == 0:
        return f"すでにデータがあるので、入れませんでした（{settings.db_path}）"
    return f"テスト用データを {added} 件入れました（{settings.db_path}）"


if __name__ == "__main__":
    print(main())
