"""プロフィール「多忙な大学生」（DT-6-4）のテスト。

プロフィールは指示文ではなくデータで持つ（docs/ARCHITECTURE.md「作業計画のロジック」の表）。
"""

import pytest
from pydantic import ValidationError

from jarvis_tools.profile import Profile, load_profile


def test_多忙な大学生のプロフィールを読める() -> None:
    p = load_profile()
    assert p.id == "busy_student"
    assert p.name == "多忙な大学生"
    assert (p.work_start, p.work_end) == ("09:00", "22:00")
    assert p.buffer_minutes == 15
    assert (p.block_min_minutes, p.block_max_minutes, p.block_step_minutes) == (30, 90, 15)
    assert p.daily_limit_minutes == 120
    assert p.skip_due_date is True


def test_予定の種類は授業バイトインターン部活サークルその他() -> None:
    kinds = {k.id: k.label for k in load_profile().event_kinds}
    assert kinds == {
        "class": "授業",
        "part_time": "バイト",
        "internship": "インターン",
        "club": "部活",
        "circle": "サークル",
        "other": "その他",
    }


@pytest.mark.parametrize(
    ("kind", "days", "minutes", "steps"),
    [
        (
            "report",
            5,
            240,
            [("資料を集める", 2), ("構成を決める", 2), ("下書きを書く", 3), ("見直す", 1)],
        ),
        (
            "exam",
            7,
            360,
            [("範囲を確かめる", 1), ("まとめる", 3), ("問題を解く", 3), ("見直す", 1)],
        ),
        ("assignment", 3, 120, [("問題を読む", 1), ("解く", 2), ("見直す", 1)]),
        ("presentation", 5, 180, [("スライドを作る", 1), ("原稿を書く", 1), ("通しで練習する", 1)]),
        (
            "group_project",
            10,
            300,
            [
                ("役割と締切を決める", 1),
                ("自分の担当を進める", 3),
                ("持ち寄って合わせる", 1),
                ("見直す", 1),
            ],
        ),
        ("catch_up", 7, 60, [("資料・録画を確かめる", 1), ("ノートをまとめる", 1)]),
        ("other", 2, 90, [("始める", 1), ("進める", 1), ("仕上げる", 1)]),
    ],
)
def test_作業の種類ごとの逆算の雛形(
    kind: str, days: int, minutes: int, steps: list[tuple[str, int]]
) -> None:
    t = load_profile().task_kind(kind)
    assert t.start_days_before == days
    assert t.default_minutes == minutes
    assert [(s.name, s.weight) for s in t.steps] == steps


def test_知らない作業の種類はその他として扱う() -> None:
    p = load_profile()
    assert p.task_kind("unknown").id == "other"
    assert p.default_task_kind == "other"


def test_雛形の重みが0以下や種類の重なりは読み込みで断る() -> None:
    data = load_profile().model_dump()
    data["task_kinds"][0]["steps"][0]["weight"] = 0
    with pytest.raises(ValidationError):
        Profile.model_validate(data)
    data = load_profile().model_dump()
    data["task_kinds"] = [*data["task_kinds"], data["task_kinds"][0]]
    with pytest.raises(ValidationError, match="重なって"):
        Profile.model_validate(data)


def test_プロフィールは書き換えられない() -> None:
    with pytest.raises(ValidationError):
        load_profile().daily_limit_minutes = 999  # type: ignore[misc]
