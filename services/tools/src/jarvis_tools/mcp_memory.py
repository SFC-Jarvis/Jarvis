"""記憶の MCP ツール（INT-6-2）。メモは承認なしで保存する（計画や表示を変えないため）。"""

import sqlite3
from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import datetime

from fastmcp import FastMCP

from jarvis_tools import memories, summary
from jarvis_tools.models import MemoryChange, MemoryList

OpenDb = Callable[[], AbstractContextManager[sqlite3.Connection]]


def register_memory_tools(mcp: FastMCP, open_db: OpenDb, now: Callable[[], datetime]) -> None:
    """remember・recall・forget を mcp に登録する。"""

    @mcp.tool
    def remember(text: str) -> MemoryChange:
        """利用者が覚えておいてほしいことを、メモとして保存する（承認なしで、すぐ保存される）。

        いつ使うか: 「覚えておいて」「忘れないで」とはっきり頼まれたときだけ。頼まれていないことは
        保存しない。締切や日時の決まったことは、タスク（add_task）か予定（add_event）にするかを先に聞く。
        パスワード・API キー・カードの番号などの秘密は、頼まれても保存しない。
        引数:
        - text: 覚えること（1〜500 文字）。後で探しやすいよう、名前・日付・テーマなどの言葉を
          利用者の言葉のまま入れ、1 文で完結させる
          （例: 「12月28日のゼミの発表のテーマは虹色ラッコ」）
        返すもの: status=done、summary（利用者にそのまま伝える 1 文）、item（保存したメモ）
        """
        with open_db() as conn:
            memo = memories.remember(conn, text=text, now=now())
            return MemoryChange(status="done", summary=summary.memory_saved(memo.text), item=memo)

    @mcp.tool
    def recall(query: str = "") -> MemoryList:
        """前の会話で覚えたメモを探す。

        いつ使うか: 「前に話した」「この前の」「覚えてる？」のように、前の会話のことを聞かれたとき。
        利用者の好みや事情を踏まえて答えたほうがよいとき。
        引数:
        - query: 探す言葉。名前・テーマなど、利用者が言った言葉をそのまま入れる。いくつかの言葉を
          空白で区切って渡すと、どれかに近いものを探す（例: 「ゼミ 発表 テーマ」）。
          省略すると最近のメモを 20 件返す
        返すもの: items（当たりの多い順。各メモに id・text・created_at）。空なら、覚えていない。
        そのときは想像で答えず、覚えていないと伝える
        """
        with open_db() as conn:
            return memories.recall(conn, query=query)

    @mcp.tool
    def forget(memory_id: int) -> MemoryChange:
        """メモを 1 件消す（元に戻せない）。

        いつ使うか: 「〇〇のことは忘れて」「そのメモは消して」と言われたとき。
        引数:
        - memory_id: メモの ID。先に recall で探して ID を調べる
        返すもの: status=done・summary・item（消したメモ）
        """
        with open_db() as conn:
            memo = memories.forget(conn, memory_id)
            return MemoryChange(
                status="done", summary=summary.memory_forgotten(memo.text), item=memo
            )
