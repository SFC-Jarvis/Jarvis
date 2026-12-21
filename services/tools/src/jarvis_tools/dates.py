"""今日と、この先 14 日の日付・曜日の早見表（get_today ツール）。

AI は曜日の計算を間違えやすい（INT-5-1 の評価で、Gemini も Ollama も「今週の金曜」を
土曜の日付にした）。「金曜」「来週の月曜」を日付に直す表をコードで作って渡す。週は月曜始まり。
"""

from datetime import date, datetime, timedelta

from pydantic import BaseModel

DAYS_AHEAD = 14
_WEEKDAYS = "月火水木金土日"
_NEAR = {0: "今日", 1: "明日", 2: "明後日"}
_WEEK_NAMES = {0: "今週", 1: "来週", 2: "再来週"}


class DayInfo(BaseModel):
    date: str  # YYYY-MM-DD
    weekday: str  # 月〜日
    names: list[str]  # この日の呼び方（例: ["明日", "今週の水曜"]）


class TodayInfo(BaseModel):
    """今日の日付と、この先 14 日（今日を含む）の早見表。"""

    today: str
    weekday: str
    days: list[DayInfo]


def today_info(today: date) -> TodayInfo:
    monday = today - timedelta(days=today.weekday())
    days: list[DayInfo] = []
    for n in range(DAYS_AHEAD):
        d = today + timedelta(days=n)
        weekday = _WEEKDAYS[d.weekday()]
        names = [_NEAR[n]] if n in _NEAR else []
        week = (d - monday).days // 7
        names.append(f"{_WEEK_NAMES[week]}の{weekday}曜")
        days.append(DayInfo(date=d.isoformat(), weekday=weekday, names=names))
    return TodayInfo(today=today.isoformat(), weekday=_WEEKDAYS[today.weekday()], days=days)


def local_now() -> datetime:
    """時差付きの現在時刻（PC のタイムゾーン）。"""
    return datetime.now().astimezone()
