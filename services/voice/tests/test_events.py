import json

import pytest

from jarvis_voice import events


def test_音声から画面へのイベントは契約どおりのJSON() -> None:
    assert json.loads(events.transcript("今日の予定は？", final=True)) == {
        "type": "transcript",
        "text": "今日の予定は？",
        "final": True,
    }
    assert json.loads(events.reply("10 時から会議です")) == {
        "type": "reply",
        "text": "10 時から会議です",
    }
    assert json.loads(events.speaking("start")) == {"type": "speaking", "state": "start"}
    assert json.loads(events.error("no_speech", "x")) == {
        "type": "error",
        "code": "no_speech",
        "message": "x",
    }


def test_日本語はエスケープせずに送る() -> None:
    assert "今日" in events.reply("今日")


def test_startはセッションキーを受け取る() -> None:
    msg = events.parse_client_message('{"type":"start","sessionKey":"voice:abc-123"}')
    assert msg == events.Start(session_key="voice:abc-123")


def test_stopとcancelを読める() -> None:
    assert events.parse_client_message('{"type":"stop"}') == events.Stop()
    assert events.parse_client_message('{"type":"cancel"}') == events.Cancel()


@pytest.mark.parametrize(
    "raw",
    [
        "not json",
        "[]",
        '{"type":"jump"}',
        '{"type":"start"}',
        '{"type":"start","sessionKey":"web:abc"}',
        '{"type":"start","sessionKey":"subagent:x"}',
        '{"type":"start","sessionKey":"voice:"}',
        '{"type":"start","sessionKey":"voice:あ"}',
    ],
)
def test_形が正しくない操作はエラー(raw: str) -> None:
    with pytest.raises(events.BadMessageError):
        events.parse_client_message(raw)
