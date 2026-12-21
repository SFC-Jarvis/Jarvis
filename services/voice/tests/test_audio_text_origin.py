import io
import wave

import pytest

from jarvis_voice.audio import RecordBuffer, duration_sec, to_wav
from jarvis_voice.origin import is_allowed_origin
from jarvis_voice.text import for_speech, strip_thinking


def test_PCMの長さを秒で求める() -> None:
    assert duration_sec(b"\0\0" * 16000) == 1.0


def test_PCMをWAVにする() -> None:
    data = to_wav(b"\0\0" * 1600)
    with wave.open(io.BytesIO(data)) as w:
        assert (w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()) == (
            1,
            2,
            16000,
            1600,
        )


def test_録音は上限までためられる() -> None:
    b = RecordBuffer(max_sec=0.1)  # 3200 バイト
    assert b.add(b"\1\0" * 1000)
    assert b.add(b"\1\0" * 600)
    assert not b.add(b"\1\0")
    assert b.overflow
    assert not b.add(b"\1\0")
    assert len(b.pcm()) == 3200


def test_奇数バイトの塊は末尾を捨てる() -> None:
    b = RecordBuffer(max_sec=1)
    b.add(b"\1\2\3")
    assert b.pcm() == b"\1\2"


def test_考えている途中の部分を消す() -> None:
    assert strip_thinking("<think>えーと\n考え中</think>\nこんにちは") == "こんにちは"


def test_読み上げではMarkdownの記号とURLを読まない() -> None:
    text = "## 予定\n- **10 時** 会議\n- 詳しくは https://example.com\n```py\nx=1\n```"
    spoken = for_speech(text)
    assert "#" not in spoken and "*" not in spoken and "http" not in spoken
    assert "10 時 会議" in spoken
    assert "（リンク）" in spoken
    assert "（コードは画面を見てください）" in spoken


@pytest.mark.parametrize(
    ("origin", "ok"),
    [
        (None, True),
        ("", True),
        ("http://127.0.0.1:3000", True),
        ("http://localhost:3000", True),
        ("http://[::1]:8710", True),
        ("https://evil.example.com", False),
        ("http://127.0.0.1.evil.com", False),
        ("file://", False),
    ],
)
def test_PCの中の画面からの接続だけを受け付ける(origin: str | None, ok: bool) -> None:
    assert is_allowed_origin(origin) is ok
