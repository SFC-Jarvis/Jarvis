import asyncio
import json
from dataclasses import dataclass, field

from jarvis_voice.llm import LlmError
from jarvis_voice.session import VoiceSession
from jarvis_voice.tts import TtsError

SPEECH = b"\1\0" * 16000  # 1 秒


@dataclass
class Fakes:
    heard: str = "今日の予定は？"
    answer: str = "10 時から会議です"
    stt_error: Exception | None = None
    llm_error: Exception | None = None
    tts_error: Exception | None = None
    llm_delay: float = 0.0
    texts: list[dict[str, object]] = field(default_factory=list)
    wavs: list[bytes] = field(default_factory=list)
    got_pcm: list[bytes] = field(default_factory=list)
    asked: list[tuple[str, str]] = field(default_factory=list)
    spoken: list[str] = field(default_factory=list)

    def transcribe(self, pcm: bytes) -> str:
        self.got_pcm.append(pcm)
        if self.stt_error:
            raise self.stt_error
        return self.heard

    def reply(self, session_key: str, text: str) -> str:
        self.asked.append((session_key, text))
        if self.llm_delay:
            import time

            time.sleep(self.llm_delay)
        if self.llm_error:
            raise self.llm_error
        return self.answer

    def synthesize(self, text: str) -> bytes:
        self.spoken.append(text)
        if self.tts_error:
            raise self.tts_error
        return b"RIFFwav"

    async def send_text(self, s: str) -> None:
        self.texts.append(json.loads(s))

    async def send_bytes(self, b: bytes) -> None:
        self.wavs.append(b)
        self.texts.append({"type": "<wav>"})

    def session(self, max_sec: float = 60) -> VoiceSession:
        return VoiceSession(
            stt=self,
            llm=self,
            tts=self,
            send_text=self.send_text,
            send_bytes=self.send_bytes,
            max_record_sec=max_sec,
        )

    def types(self) -> list[object]:
        return [t.get("type") if t.get("type") != "speaking" else t["state"] for t in self.texts]


def run(coro: object) -> None:
    asyncio.run(coro)  # type: ignore[arg-type]


async def talk(f: Fakes, s: VoiceSession, pcm: bytes = SPEECH) -> None:
    await s.on_text('{"type":"start","sessionKey":"voice:c1"}')
    for i in range(0, len(pcm), 3200):
        await s.on_bytes(pcm[i : i + 3200])
    await s.on_text('{"type":"stop"}')
    await s.wait()


def test_1往復で文字起こし_返答_読み上げの順に送る() -> None:
    f = Fakes(answer="**10 時**から会議です")

    async def go() -> None:
        s = f.session()
        await talk(f, s)
        assert s.state == "idle"

    run(go())
    assert f.types() == ["transcript", "reply", "start", "<wav>", "end"]
    assert f.texts[0] == {"type": "transcript", "text": "今日の予定は？", "final": True}
    assert f.texts[1] == {"type": "reply", "text": "**10 時**から会議です"}
    assert f.got_pcm == [SPEECH]
    assert f.asked == [("voice:c1", "今日の予定は？")]
    # 読み上げには Markdown の記号を渡さない
    assert f.spoken == ["10 時から会議です"]


def test_短すぎる録音はno_speech() -> None:
    f = Fakes()
    run(talk(f, f.session(), pcm=b"\1\0" * 1000))
    assert f.texts == [{"type": "error", "code": "no_speech", "message": "録音が短すぎる"}]
    assert f.got_pcm == []


def test_声が聞き取れなければno_speechで返答を作らない() -> None:
    f = Fakes(heard="  ")
    run(talk(f, f.session()))
    assert f.types() == ["error"]
    assert f.texts[0]["code"] == "no_speech"
    assert f.asked == []


def test_文字起こしの失敗はstt() -> None:
    f = Fakes(stt_error=RuntimeError("model"))
    run(talk(f, f.session()))
    assert f.types() == ["error"]
    assert f.texts[0]["code"] == "stt"


def test_返答の失敗はllmで文字起こしは届いている() -> None:
    f = Fakes(llm_error=LlmError("HTTP 401: http://oc"))
    run(talk(f, f.session()))
    assert f.types() == ["transcript", "error"]
    assert f.texts[1] == {"type": "error", "code": "llm", "message": "HTTP 401: http://oc"}


def test_読み上げの失敗はttsで返答は届いている() -> None:
    f = Fakes(tts_error=TtsError("AivisSpeech に接続できない"))
    run(talk(f, f.session()))
    assert f.types() == ["transcript", "reply", "error"]
    assert f.texts[2]["code"] == "tts"


def test_読み上げる文がなければ音声なしで開始と終了だけ送る() -> None:
    f = Fakes(answer="<think>…</think>")
    run(talk(f, f.session()))
    assert f.types() == ["transcript", "reply", "start", "end"]
    assert f.spoken == []


def test_録音が上限を超えたらtoo_longで受け付けをやめる() -> None:
    f = Fakes()

    async def go() -> None:
        s = f.session(max_sec=0.5)
        await talk(f, s)
        assert s.state == "idle"

    run(go())
    assert f.types() == ["error"]
    assert f.texts[0]["code"] == "too_long"
    assert f.got_pcm == []


def test_処理中のstartはbusy() -> None:
    f = Fakes(llm_delay=0.2)

    async def go() -> None:
        s = f.session()
        await s.on_text('{"type":"start","sessionKey":"voice:c1"}')
        await s.on_bytes(SPEECH)
        await s.on_text('{"type":"stop"}')
        await s.on_text('{"type":"start","sessionKey":"voice:c1"}')
        await s.wait()

    run(go())
    assert f.texts[0] == {
        "type": "error",
        "code": "busy",
        "message": "processing の間は録音を始められない",
    }
    assert f.types()[1:] == ["transcript", "reply", "start", "<wav>", "end"]


def test_cancelで処理をやめ以後の結果を送らない() -> None:
    f = Fakes(llm_delay=0.3)

    async def go() -> None:
        s = f.session()
        await s.on_text('{"type":"start","sessionKey":"voice:c1"}')
        await s.on_bytes(SPEECH)
        await s.on_text('{"type":"stop"}')
        await asyncio.sleep(0.05)
        await s.on_text('{"type":"cancel"}')
        assert s.state == "idle"
        await asyncio.sleep(0.4)

    run(go())
    assert "reply" not in f.types()


def test_録音していないときの音声とstopは無視する() -> None:
    f = Fakes()

    async def go() -> None:
        s = f.session()
        await s.on_bytes(SPEECH)
        await s.on_text('{"type":"stop"}')
        assert s.state == "idle"

    run(go())
    assert f.texts == []


def test_形が正しくない操作はbad_request() -> None:
    f = Fakes()

    async def go() -> None:
        await f.session().on_text('{"type":"start","sessionKey":"web:1"}')

    run(go())
    assert f.texts[0]["code"] == "bad_request"
