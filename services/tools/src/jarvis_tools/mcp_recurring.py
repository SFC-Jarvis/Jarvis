"""毎週の繰り返しの予定と欠席の MCP ツール（DT-6-4）。

追加・削除・欠席の記録は実行せず、承認待ちを返す（DT-6-1）。
"""

import sqlite3
from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import datetime

from fastmcp import FastMCP

from jarvis_tools import approvals, recurring
from jarvis_tools.models import PendingChange, RecurringEventList

OpenDb = Callable[[], AbstractContextManager[sqlite3.Connection]]


def _pending(req: approvals.Requested) -> PendingChange:
    return PendingChange(status="pending", summary=req.summary, pending_id=req.pending_id)


def register_recurring_tools(mcp: FastMCP, open_db: OpenDb, now: Callable[[], datetime]) -> None:
    """毎週の予定の一覧・追加・削除と、欠席の記録のツールを登録する。"""

    @mcp.tool
    def list_recurring_events(title_contains: str | None = None) -> RecurringEventList:
        """毎週の繰り返しの予定（授業・バイト・部活など）の一覧を返す。

        いつ使うか: 「時間割は？」「毎週の予定は？」と聞かれたとき。毎週の予定の削除・欠席の前に、
        名前で言われた予定の ID を調べるとき（title_contains を使う）。
        その日の予定を聞かれたときは list_events を使う（毎週の予定もその日の時刻で入っている）。
        引数:
        - title_contains: 名前の一部（例: 「社会学」）。利用者の言葉のまま渡す。空白の有無は無視する
        返すもの: 曜日・始まりの順。weekday は 月〜日、start_time・end_time は HH:MM、
        kind は種類（class 授業・part_time バイト・internship インターン・club 部活・
        circle サークル・other その他）
        """
        with open_db() as conn:
            return recurring.list_recurring_events(conn, title_contains)

    @mcp.tool
    def add_recurring_event(
        title: str,
        weekday: str,
        start_time: str,
        end_time: str,
        kind: str = "other",
        location: str = "",
        notes: str = "",
        starts_on: str | None = None,
        ends_on: str | None = None,
    ) -> PendingChange:
        """毎週決まった曜日・時刻にある予定（授業・バイト・部活など）の追加を、利用者の承認待ちにする。

        いつ使うか: 「毎週月曜の 2 限は社会学」「火曜と金曜の 18 時からバイト」のように、毎週の
        決まった予定を言われたとき。曜日が 2 つ以上なら、曜日ごとに 1 回ずつ呼ぶ。1 回だけの予定は
        add_event。
        引数:
        - title: 短い名前（1〜100 文字）。例: 「社会学」「カフェのバイト」
        - weekday: 曜日。月・火・水・木・金・土・日 のどれか 1 つ
        - start_time・end_time: 始まりと終わり。HH:MM（24 時間。例: 10:40・12:10）。
          「2 限」などの時限は、利用者に時刻を聞いてから渡す（推測しない）。
          日をまたぐ予定は登録できない
        - kind: 種類。class（授業）・part_time（バイト）・internship（インターン）・club（部活）・
          circle（サークル）・other（その他・既定）のどれか
        - location・notes: 場所（100 文字まで）・補足（1000 文字まで）。省略可
        - starts_on・ends_on: この日から・この日まで（YYYY-MM-DD。学期の始まりと終わりなど）。
          言われなければ省略する（ずっと続く）
        返すもの: status=pending（承認待ち）、summary、pending_id。
        まだ実行しない。利用者が画面か声で承認したときだけ実行される。summary（「〜します。
        よろしいですか？」）をそのまま伝え、「しました」とは言わない
        """
        with open_db() as conn:
            return _pending(
                approvals.request_add_recurring_event(
                    conn,
                    title=title,
                    weekday=weekday,
                    start_time=start_time,
                    end_time=end_time,
                    kind=kind,
                    location=location,
                    notes=notes,
                    starts_on=starts_on,
                    ends_on=ends_on,
                    now=now(),
                )
            )

    @mcp.tool
    def delete_recurring_event(recurring_event_id: int) -> PendingChange:
        """毎週の予定を 1 件削除する（元に戻せない）ことを、利用者の承認待ちにする。

        いつ使うか: 「バイトを辞めた」「社会学はもう出ない」のように、毎週の予定がなくなったとき。
        その日だけ休むときは record_absence。
        引数:
        - recurring_event_id: 毎週の予定の ID。先に list_recurring_events で調べる
        返すもの: status=pending・summary・pending_id。
        まだ実行しない。利用者が画面か声で承認したときだけ実行される。summary（「〜します。
        よろしいですか？」）をそのまま伝え、「しました」とは言わない
        """
        with open_db() as conn:
            return _pending(
                approvals.request_delete_recurring_event(conn, recurring_event_id, now=now())
            )

    @mcp.tool
    def record_absence(recurring_event_id: int, date: str) -> PendingChange:
        """毎週の予定のうち、その日の回を欠席したことの記録を、利用者の承認待ちにする。

        いつ使うか: 「今日の社会学は休んだ」「来週の月曜のバイトは休み」と言われたとき。
        作業計画で、欠席した授業の補習を提案するのに使う。
        引数:
        - recurring_event_id: 毎週の予定の ID。先に list_recurring_events で調べる
        - date: 欠席した日（YYYY-MM-DD）。その予定の曜日の日にする。「今日」などは get_today で直す
        返すもの: status=pending・summary・pending_id。
        まだ実行しない。利用者が画面か声で承認したときだけ実行される。summary（「〜します。
        よろしいですか？」）をそのまま伝え、「しました」とは言わない
        """
        with open_db() as conn:
            return _pending(
                approvals.request_record_absence(conn, recurring_event_id, date=date, now=now())
            )
