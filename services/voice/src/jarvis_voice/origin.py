"""WebSocket の接続元の確認（純粋な関数）。

PC の中の画面（127.0.0.1 / localhost）からの接続だけを受け付ける。
外のサイトを開いたブラウザから、この PC の音声サービスに勝手につながれないようにするため。
Origin がない接続（ブラウザ以外: 確認用のスクリプトなど）は受け付ける。
"""

from urllib.parse import urlsplit

_LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}


def is_allowed_origin(origin: str | None) -> bool:
    if origin is None or origin == "":
        return True
    try:
        parts = urlsplit(origin)
    except ValueError:
        return False
    return parts.scheme in ("http", "https") and parts.hostname in _LOCAL_HOSTS
