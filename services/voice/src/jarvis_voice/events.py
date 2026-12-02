"""画面 ⇄ 音声サービスのメッセージ（contracts/voice-events.md）。

- 音声 → 画面: JSON のイベント（transcript・reply・speaking・error）と、読み上げの WAV（バイナリ）
- 画面 → 音声: JSON の操作（start・stop・cancel）と、マイクの音声
  （PCM 16bit・16kHz・モノラルのバイナリ）
"""

import json
import re
from dataclasses import dataclass
from typing import Literal

ErrorCode = Literal["bad_request", "busy", "no_speech", "too_long", "stt", "llm", "tts"]


def transcript(text: str, final: bool) -> str:
    return json.dumps({"type": "transcript", "text": text, "final": final}, ensure_ascii=False)


def reply(text: str) -> str:
    return json.dumps({"type": "reply", "text": text}, ensure_ascii=False)


def speaking(state: Literal["start", "end"]) -> str:
    return json.dumps({"type": "speaking", "state": state})


def error(code: ErrorCode, message: str) -> str:
    """message は開発者向けの原因（画面には出さない）。秘密情報を入れない"""
    return json.dumps({"type": "error", "code": code, "message": message}, ensure_ascii=False)


@dataclass(frozen=True)
class Start:
    session_key: str


@dataclass(frozen=True)
class Stop:
    pass


@dataclass(frozen=True)
class Cancel:
    pass


ClientMessage = Start | Stop | Cancel

# セッションキー: 声の会話は voice: で始める（contracts/openclaw.md）。予約された接頭辞は使えない
_SESSION_KEY = re.compile(r"^voice:[A-Za-z0-9_.:-]{1,160}$")


class BadMessageError(ValueError):
    """画面から届いた操作の形が正しくない"""


def parse_client_message(raw: str) -> ClientMessage:
    try:
        v = json.loads(raw)
    except json.JSONDecodeError as e:
        raise BadMessageError("JSON ではない") from e
    if not isinstance(v, dict):
        raise BadMessageError("オブジェクトではない")
    t = v.get("type")
    if t == "start":
        key = v.get("sessionKey")
        if not isinstance(key, str) or not _SESSION_KEY.match(key):
            raise BadMessageError("sessionKey は voice:<会話ID> の形にする")
        return Start(session_key=key)
    if t == "stop":
        return Stop()
    if t == "cancel":
        return Cancel()
    raise BadMessageError(f"知らない操作: {t!r}")
