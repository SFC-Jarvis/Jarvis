"""ツールと画面用 API が共通で使うエラー（docs/ARCHITECTURE.md「エラーの形」）。

メッセージは、AI や画面がそのまま利用者に言い直せる日本語にする。ユーザーのデータは
必要なとき（どのタスクか）だけ入れ、ログには書かない。
"""


class ToolsError(Exception):
    """エラーの種類（code）を持つ基底のクラス。"""

    code = "internal"


class InvalidArgumentError(ToolsError, ValueError):
    """引数の誤り。"""

    code = "invalid_argument"


class NotFoundError(ToolsError):
    """指定した ID のものがない。"""

    code = "not_found"


class ConflictError(ToolsError):
    """今の状態ではできない（例: すでに完了している）。"""

    code = "conflict"
