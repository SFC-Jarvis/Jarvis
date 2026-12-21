"""記憶（INT-6-2。リポジトリ層の一部。SQL はここにも書く）。

OpenClaw の標準の記憶は、画面と声が使う HTTP の口（OpenAI 互換 API）の会話では働かない
（OpenClaw 2026.10.10。openclaw/README.md「記憶」）。そこで、利用者が「覚えておいて」と頼んだことを
PC の中の SQLite にメモとして保存し、別の会話から探せるようにする。エンジンを替えても残る。

メモは承認なしで保存する。タスク・予定と違い、計画や画面の表示を変えないため（毎回の承認カードは手間）。
"""

import re
import sqlite3
from datetime import datetime

from jarvis_tools.errors import InvalidArgumentError, NotFoundError
from jarvis_tools.inputs import timestamp
from jarvis_tools.models import Memory, MemoryList

TEXT_MAX = 500
RECALL_LIMIT = 20
LIST_LIMIT = 200
# 探すときに読むメモの数の上限（新しい順）。PC 1 台の利用者のメモなら足りる
_SCAN_LIMIT = 2000
# 言葉の 2 文字ずつの組のうち、この割合以上がメモにあれば「当たり」とする
_MATCH_RATIO = 0.5
_SEPARATORS = re.compile(r"[\s、。,，.・/／]+")
_SPACES = re.compile(r"\s+")


def _clean_text(text: str) -> str:
    cleaned = text.strip()
    if not 1 <= len(cleaned) <= TEXT_MAX:
        raise InvalidArgumentError(f"メモは 1〜{TEXT_MAX} 文字にしてください")
    return cleaned


def _row(row: sqlite3.Row) -> Memory:
    return Memory(**dict(row))


def remember(conn: sqlite3.Connection, *, text: str, now: datetime) -> Memory:
    """メモを 1 件保存する（承認なし）。"""
    cleaned = _clean_text(text)
    with conn:
        cur = conn.execute(
            "INSERT INTO memories (text, created_at) VALUES (?, ?)", (cleaned, timestamp(now))
        )
    return get_memory(conn, int(cur.lastrowid or 0))


def get_memory(conn: sqlite3.Connection, memory_id: int) -> Memory:
    row = conn.execute("SELECT * FROM memories WHERE id = ?", (memory_id,)).fetchone()
    if row is None:
        raise NotFoundError(f"メモ {memory_id} は見つかりません。recall で ID を確かめてください")
    return _row(row)


def forget(conn: sqlite3.Connection, memory_id: int) -> Memory:
    """メモを本当に消す。消したものを返す。"""
    with conn:
        memo = get_memory(conn, memory_id)
        conn.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
    return memo


def list_memories(conn: sqlite3.Connection) -> MemoryList:
    """メモの一覧（新しい順・最大 200 件）。画面で見て消すために使う。"""
    rows = conn.execute("SELECT * FROM memories ORDER BY id DESC LIMIT ?", (LIST_LIMIT,)).fetchall()
    return MemoryList(items=[_row(r) for r in rows])


def _grams(term: str) -> set[str]:
    """2 文字ずつの組（1 文字の言葉はその文字）。

    日本語は単語の区切りがないので、組の重なりで比べる。
    """
    if len(term) == 1:
        return {term}
    return {term[i : i + 2] for i in range(len(term) - 1)}


def _score(terms: list[set[str]], text: str) -> float:
    """言葉ごとの当たりの割合の合計。どの言葉も当たりの割合に届かなければ 0。"""
    flat = _SPACES.sub("", text)
    ratios = [sum(g in flat for g in grams) / len(grams) for grams in terms]
    if max(ratios) < _MATCH_RATIO:
        return 0.0
    return sum(r for r in ratios if r >= _MATCH_RATIO)


def recall(conn: sqlite3.Connection, *, query: str) -> MemoryList:
    """メモを探す。空白や読点で区切った言葉のどれかに近いものを、当たりの多い順に返す。

    同じ当たりなら新しい順。言い回しが違っても見つかるよう、言葉を 2 文字ずつの組に分け、
    その半分以上がメモにあれば当たりとする
    （例: 「ゼミの発表のテーマ」で「ゼミで…というテーマの発表」が見つかる）。
    言葉がなければ最近のメモを返す。
    """
    terms = [_grams(t) for t in _SEPARATORS.split(query) if t]
    rows = conn.execute(
        "SELECT * FROM memories ORDER BY id DESC LIMIT ?",
        (RECALL_LIMIT if not terms else _SCAN_LIMIT,),
    ).fetchall()
    if not terms:
        return MemoryList(items=[_row(r) for r in rows])
    scored = [(s, r) for r in rows if (s := _score(terms, r["text"])) > 0]
    scored.sort(key=lambda sr: (-sr[0], -sr[1]["id"]))
    return MemoryList(items=[_row(r) for _, r in scored[:RECALL_LIMIT]])
