"""読み上げ用に返答の文章を整える（純粋な関数）。"""

import re

_THINK = re.compile(r"<think>.*?</think>", re.DOTALL)
_CODE = re.compile(r"```.*?```", re.DOTALL)
_URL = re.compile(r"https?://\S+")
_MARK = re.compile(r"[*_`#>|]+")
_LIST = re.compile(r"^\s*(?:[-・]|\d+[.)])\s*", re.MULTILINE)
_SPACE = re.compile(r"[ \t　]+")


def strip_thinking(text: str) -> str:
    """考えている途中の部分（<think>…</think>）を取り除く。画面にも出さない"""
    return _THINK.sub("", text).strip()


def for_speech(text: str) -> str:
    """Markdown の記号・コード・URL を読み上げない形にする"""
    t = strip_thinking(text)
    t = _CODE.sub("（コードは画面を見てください）", t)
    t = _URL.sub("（リンク）", t)
    t = _LIST.sub("", t)
    t = _MARK.sub("", t)
    t = "。".join(line.strip() for line in t.splitlines() if line.strip())
    t = t.replace("。。", "。")
    return _SPACE.sub(" ", t).strip()
