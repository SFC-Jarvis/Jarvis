"""PC の中からの要求だけを受け付けるための確認（純粋な関数）。

tools は 127.0.0.1 だけで待ち受けるが、利用者がブラウザで開いた外のサイトからも、
この PC の 127.0.0.1:8700 に要求を送れてしまう。本文のない POST はブラウザが事前の確認なしに
送るため、承認（/approvals/{id}/approve）を勝手に通されるおそれがある。そこで:
- Origin（要求を出したページ）があれば、PC の中の画面（127.0.0.1・localhost・::1）に限る
- Host（要求の宛先の名前）を、PC の中の名前に限る（DNS リバインディング〈外のサイトの名前を
  127.0.0.1 に向ける攻撃〉で、メモなどを読まれないように）
Origin がない要求（画面のサーバー・OpenClaw・curl など、ブラウザ以外）は受け付ける。
"""

from urllib.parse import urlsplit

_LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}


def _hostname(netloc: str) -> str | None:
    try:
        return urlsplit(f"//{netloc}").hostname
    except ValueError:
        return None


def is_local_host(host: str | None) -> bool:
    """Host ヘッダー（例: 127.0.0.1:8700）が PC の中の名前か。"""
    if not host:
        return False
    return _hostname(host) in _LOCAL_HOSTS


def is_local_origin(origin: str | None) -> bool:
    """Origin ヘッダーがない、または PC の中の画面か。"""
    if not origin:
        return True
    try:
        parts = urlsplit(origin)
    except ValueError:
        return False
    return parts.scheme in ("http", "https") and parts.hostname in _LOCAL_HOSTS
