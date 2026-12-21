"""OpenClaw から呼ばれる MCP ツール。

ルール（docs/CODING_RULES.md）:
- 追加・変更・削除をするツールは実行せずに「承認待ち」（status=pending）を返す（DT-6-1）。
  承認・却下は画面と声が HTTP API（api.py）で行う。AI が自分で承認できないよう、MCP には置かない
- ツールの説明文（docstring）は OpenClaw の AI が読むので、日本語で具体的に書く
- 処理はリポジトリ層（repository.py・approvals.py）に書き、
  ここは引数を渡してエラーを言い直すだけにする
"""

import logging
import sqlite3
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path
from typing import Literal

from fastmcp import FastMCP
from fastmcp.exceptions import ToolError

from jarvis_tools import approvals, repository
from jarvis_tools.dates import TodayInfo, local_now, today_info
from jarvis_tools.db import connect
from jarvis_tools.errors import ToolsError
from jarvis_tools.mcp_memory import register_memory_tools
from jarvis_tools.mcp_recurring import register_recurring_tools
from jarvis_tools.models import EventChange, EventList, TaskChange, TaskList
from jarvis_tools.schema import migrate

logger = logging.getLogger(__name__)


def create_mcp(
    db_path: Path,
    today: Callable[[], date] = date.today,
    now: Callable[[], datetime] = local_now,
) -> FastMCP:
    """MCP サーバーを作る。テストでは DB の場所と「今日」「今」を差し替える。"""
    mcp: FastMCP = FastMCP("jarvis-tools")

    @contextmanager
    def open_db() -> Iterator[sqlite3.Connection]:
        conn = connect(db_path)
        try:
            migrate(conn)
            yield conn
        except ToolsError as e:
            raise ToolError(f"{e.code}: {e}") from e
        except sqlite3.Error as e:
            # 例外の文にはユーザーのデータが入ることがあるので、種類だけを書く
            logger.error("DB の処理に失敗しました（%s）", type(e).__name__)
            raise ToolError("internal: 保存に失敗しました") from None
        finally:
            conn.close()

    @mcp.tool
    def ping() -> str:
        """ツールサーバーが動いているか確認する。"""
        return "pong"

    @mcp.tool
    def get_today() -> TodayInfo:
        """今日の日付・曜日と、この先 14 日の早見表を返す。

        いつ使うか: 今日の日付や曜日を聞かれたとき。返事に曜日を書くとき（「12月5日（金）」など）。
        「金曜」「来週の月曜」「明後日」のように、曜日や言い方で日付を言われたとき。
        曜日は自分で計算せず、この表の weekday と names を使う（週は月曜始まり）。
        返すもの: today（YYYY-MM-DD）、weekday（月〜日）、days（date・weekday・names。
        names は「明日」「今週の金曜」「来週の月曜」などの呼び方）
        """
        return today_info(today())

    @mcp.tool
    def list_tasks(
        status: Literal["open", "done", "all"] = "open",
        due_on_or_before: str | None = None,
        title_contains: str | None = None,
    ) -> TaskList:
        """利用者のタスク（やること・課題・締切のある作業）の一覧を返す。

        いつ使うか: 「やることは？」「今週の締切は？」と聞かれたとき。完了・削除の前に、
        名前で言われたタスクの ID を調べるとき（title_contains を使う）。
        引数:
        - status: open（未完了・既定）／ done（完了済み）／ all（両方）
        - due_on_or_before: この日までに期限が来るタスクだけにする。YYYY-MM-DD の形
          （例: 2026-12-05）。「今週」「明日」などは、今日の日付から実際の日付に直してから渡す
        - title_contains: 名前の一部（例: 「レポート」）。利用者の言葉のまま渡す。
          空白の有無は無視する
        返すもの: 期限の近い順（期限なしは最後）。due_weekday は締切の曜日（返事に曜日を書くときは
        これを使い、自分で計算しない）。50 件より多いときは truncated が true
        """
        with open_db() as conn:
            return repository.list_tasks(
                conn,
                status=status,
                due_on_or_before=due_on_or_before,
                title_contains=title_contains,
            )

    @mcp.tool
    def list_events(
        from_date: str | None = None,
        to_date: str | None = None,
        title_contains: str | None = None,
    ) -> EventList:
        """利用者の予定（授業・バイト・部活・約束など、時間の決まったもの）の一覧を返す。

        いつ使うか: 「今日の予定は？」「明日空いてる？」と聞かれたとき。完了・削除の前に、
        名前で言われた予定の ID を調べるとき（title_contains を使い、日付は省略する）。
        引数:
        - from_date: この日から（YYYY-MM-DD）。省略すると今日
        - to_date: この日まで（YYYY-MM-DD）。省略すると from_date と同じ日だけ
          「明日」「来週の金曜」などは、今日の日付から実際の日付に直してから渡す
        - title_contains: 名前の一部（例: 「バイト」）。利用者の言葉のまま渡す。
          空白の有無は無視する。
          日付を両方省略すると、全期間から探す
        返すもの: 始まりの早い順（終日の予定が先）。start_at は終日なら YYYY-MM-DD、
        それ以外は時差付きの時刻。weekday は始まりの日の曜日（返事に曜日を書くときはこれを使い、
        自分で計算しない）。50 件より多いときは truncated が true
        """
        with open_db() as conn:
            return repository.list_events(
                conn,
                today=today(),
                tz=now().tzinfo,
                from_date=from_date,
                to_date=to_date,
                title_contains=title_contains,
            )

    @mcp.tool
    def add_task(
        title: str,
        due_date: str | None = None,
        notes: str = "",
        kind: str = "other",
        effort_minutes: int | None = None,
    ) -> TaskChange:
        """タスク（やること・課題・締切のある作業）の追加を、利用者の承認待ちにする。

        いつ使うか: 「〇〇をやることに入れて」「レポートの締切は金曜」のように、
        時刻の決まっていない作業を覚えてほしいと言われたとき。時刻の決まった予定は add_event。
        引数:
        - title: 短い名前（1〜100 文字）。例: 「社会学のレポート（2000 字）」
        - due_date: 締切の日。YYYY-MM-DD の形。「金曜」「明日」は今日の日付から実際の日付に
          直してから渡す。締切がなければ省略する
        - notes: 補足（1000 文字まで）。なければ省略する
        - kind: 作業の種類。report（レポート）・exam（試験）・assignment（課題）・
          presentation（発表）・group_project（グループ課題）・catch_up（欠席した授業の補習）・
          other（その他・既定）のどれか。作業計画で、締切の何日前から始めるかに使う
        - effort_minutes: 作業にかかる時間（分。15〜1440）。利用者が言ったときだけ渡す
        返すもの: status=pending（承認待ち）、summary（利用者にそのまま伝える 1 文）、pending_id
        まだ実行しない。利用者が画面か声で承認したときだけ実行される。summary（「〜します。
        よろしいですか？」）をそのまま伝え、「しました」とは言わない
        """
        with open_db() as conn:
            req = approvals.request_add_task(
                conn,
                title=title,
                due_date=due_date,
                notes=notes,
                kind=kind,
                effort_minutes=effort_minutes,
                now=now(),
            )
            return TaskChange(status="pending", summary=req.summary, pending_id=req.pending_id)

    @mcp.tool
    def complete_task(task_id: int) -> TaskChange:
        """タスクを 1 件完了にすることを、利用者の承認待ちにする。

        いつ使うか: 「〇〇終わった」「〇〇を完了にして」と言われたとき。
        引数:
        - task_id: タスクの ID。名前で言われたら、先に list_tasks で ID を調べる。
          同じような名前が複数あるときは、どれかを利用者に聞き返す（推測で選ばない）
        返すもの: status=pending・summary・pending_id。すでに完了なら conflict のエラー
        まだ実行しない。利用者が画面か声で承認したときだけ実行される。summary（「〜します。
        よろしいですか？」）をそのまま伝え、「しました」とは言わない
        """
        with open_db() as conn:
            req = approvals.request_complete_task(conn, task_id, now=now())
            return TaskChange(status="pending", summary=req.summary, pending_id=req.pending_id)

    @mcp.tool
    def delete_task(task_id: int) -> TaskChange:
        """タスクを 1 件削除する（元に戻せない）ことを、利用者の承認待ちにする。

        いつ使うか: 「〇〇は消して」「〇〇はやらなくなった」と言われたとき。
        終わった作業は削除ではなく complete_task を使う。
        引数:
        - task_id: タスクの ID。名前で言われたら、先に list_tasks で ID を調べる
        返すもの: status=pending・summary・pending_id
        まだ実行しない。利用者が画面か声で承認したときだけ実行される。summary（「〜します。
        よろしいですか？」）をそのまま伝え、「しました」とは言わない
        """
        with open_db() as conn:
            req = approvals.request_delete_task(conn, task_id, now=now())
            return TaskChange(status="pending", summary=req.summary, pending_id=req.pending_id)

    @mcp.tool
    def add_event(
        title: str,
        start_at: str,
        end_at: str | None = None,
        all_day: bool = False,
        location: str = "",
        notes: str = "",
    ) -> EventChange:
        """予定（授業・バイト・部活・約束など、時間の決まったもの）の追加を、利用者の承認待ちにする。

        いつ使うか: 「明日 18 時からバイト」「金曜は学園祭」のように、日時の決まったことを
        言われたとき。締切のある作業は add_task。
        引数:
        - title: 短い名前（1〜100 文字）
        - start_at: 始まり。時差付きの日時（例: 2026-12-05T18:00:00+09:00）。
          「明日の 18 時」などは今日の日付から実際の日時に直してから渡す
        - end_at: 終わり（省略可）。start_at と同じ形で、start_at 以降
        - all_day: 終日の予定なら true。そのときは start_at・end_at を YYYY-MM-DD で渡す
        - location: 場所（100 文字まで。省略可）
        - notes: 補足（1000 文字まで。省略可）
        返すもの: status=pending（承認待ち）、summary（利用者にそのまま伝える 1 文）、pending_id
        まだ実行しない。利用者が画面か声で承認したときだけ実行される。summary（「〜します。
        よろしいですか？」）をそのまま伝え、「しました」とは言わない
        """
        with open_db() as conn:
            req = approvals.request_add_event(
                conn,
                title=title,
                start_at=start_at,
                end_at=end_at,
                all_day=all_day,
                location=location,
                notes=notes,
                now=now(),
            )
            return EventChange(status="pending", summary=req.summary, pending_id=req.pending_id)

    @mcp.tool
    def complete_event(event_id: int) -> EventChange:
        """予定を 1 件完了にする（出席した・済ませたことを記録する）ことを、利用者の承認待ちにする。

        いつ使うか: 「〇〇の予定は済んだ」「〇〇は終わった」と予定について言われたとき。
        引数:
        - event_id: 予定の ID。名前で言われたら、先に list_events で ID を調べる
        返すもの: status=pending・summary・pending_id。すでに完了なら conflict のエラー
        まだ実行しない。利用者が画面か声で承認したときだけ実行される。summary（「〜します。
        よろしいですか？」）をそのまま伝え、「しました」とは言わない
        """
        with open_db() as conn:
            req = approvals.request_complete_event(conn, event_id, now=now())
            return EventChange(status="pending", summary=req.summary, pending_id=req.pending_id)

    @mcp.tool
    def delete_event(event_id: int) -> EventChange:
        """予定を 1 件削除する（元に戻せない）ことを、利用者の承認待ちにする。

        いつ使うか: 「〇〇の予定はなくなった」「〇〇を消して」と言われたとき。
        引数:
        - event_id: 予定の ID。名前で言われたら、先に list_events で ID を調べる
        返すもの: status=pending・summary・pending_id
        まだ実行しない。利用者が画面か声で承認したときだけ実行される。summary（「〜します。
        よろしいですか？」）をそのまま伝え、「しました」とは言わない
        """
        with open_db() as conn:
            req = approvals.request_delete_event(conn, event_id, now=now())
            return EventChange(status="pending", summary=req.summary, pending_id=req.pending_id)

    register_memory_tools(mcp, open_db, now)
    register_recurring_tools(mcp, open_db, now)

    return mcp
