"""声の会話の 1 接続ぶんの進め方（Web の口や音声認識の実装に依存しない。テストでは偽物を渡す）。

状態: idle → recording（start）→ processing（stop: 文字起こし → 返答 → 読み上げ）→ idle
- 文字起こしが空・短すぎる → error(no_speech)
- 録音が上限を超えた → error(too_long)
- 処理中・録音中の start → error(busy)
- cancel → 録音・処理をやめ、以後の結果を送らない
"""

import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable
from typing import Literal, Protocol

from jarvis_voice import events
from jarvis_voice.audio import MIN_SPEECH_SEC, RecordBuffer, duration_sec
from jarvis_voice.llm import Replier
from jarvis_voice.text import for_speech
from jarvis_voice.tts import Synthesizer

log = logging.getLogger(__name__)

SendText = Callable[[str], Awaitable[None]]
SendBytes = Callable[[bytes], Awaitable[None]]


class Transcriber(Protocol):
    def transcribe(self, pcm: bytes) -> str: ...


State = Literal["idle", "recording", "processing"]


class VoiceSession:
    def __init__(
        self,
        *,
        stt: Transcriber,
        llm: Replier,
        tts: Synthesizer,
        send_text: SendText,
        send_bytes: SendBytes,
        max_record_sec: float,
    ) -> None:
        self._stt = stt
        self._llm = llm
        self._tts = tts
        self._send_text = send_text
        self._send_bytes = send_bytes
        self._max_record_sec = max_record_sec
        self.state: State = "idle"
        self._buffer: RecordBuffer | None = None
        self._session_key = ""
        self._turn: asyncio.Task[None] | None = None

    async def on_text(self, raw: str) -> None:
        try:
            msg = events.parse_client_message(raw)
        except events.BadMessageError as e:
            await self._send_text(events.error("bad_request", str(e)))
            return
        if isinstance(msg, events.Start):
            if self.state != "idle":
                await self._send_text(
                    events.error("busy", f"{self.state} の間は録音を始められない")
                )
                return
            self._session_key = msg.session_key
            self._buffer = RecordBuffer(self._max_record_sec)
            self.state = "recording"
        elif isinstance(msg, events.Stop):
            if self.state != "recording" or self._buffer is None:
                return  # 録音していなければ何もしない（二重に押した場合など）
            pcm = self._buffer.pcm()
            self._buffer = None
            self.state = "processing"
            self._turn = asyncio.create_task(self._process(self._session_key, pcm))
        else:
            await self.cancel()

    async def on_bytes(self, chunk: bytes) -> None:
        if self.state != "recording" or self._buffer is None:
            return  # 録音中でなければ捨てる
        if not self._buffer.add(chunk):
            self._buffer = None
            self.state = "idle"
            await self._send_text(
                events.error("too_long", f"録音が {self._max_record_sec:.0f} 秒を超えた")
            )

    async def cancel(self) -> None:
        self._buffer = None
        if self._turn and not self._turn.done():
            self._turn.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._turn
        self.state = "idle"

    async def wait(self) -> None:
        """処理中の 1 往復が終わるまで待つ（テスト・接続を閉じるとき用）"""
        if self._turn:
            await asyncio.gather(self._turn, return_exceptions=True)

    async def _process(self, session_key: str, pcm: bytes) -> None:
        try:
            await self._turn_steps(session_key, pcm)
        finally:
            self.state = "idle"

    async def _turn_steps(self, session_key: str, pcm: bytes) -> None:
        if duration_sec(pcm) < MIN_SPEECH_SEC:
            await self._send_text(events.error("no_speech", "録音が短すぎる"))
            return
        # 1. 文字起こし（発話検出で無音を除く）
        try:
            heard = str(await asyncio.to_thread(self._stt.transcribe, pcm)).strip()
        except Exception as e:
            log.exception("文字起こしに失敗")
            await self._send_text(events.error("stt", f"文字起こしに失敗 ({type(e).__name__})"))
            return
        if not heard:
            await self._send_text(events.error("no_speech", "声を検出できなかった"))
            return
        await self._send_text(events.transcript(heard, final=True))
        # 2. 返答
        try:
            answer = str(await asyncio.to_thread(self._llm.reply, session_key, heard)).strip()
        except Exception as e:
            log.warning("返答を受け取れなかった: %s", e)
            await self._send_text(events.error("llm", str(e)))
            return
        await self._send_text(events.reply(answer))
        # 3. 読み上げ（音声を作ってから、開始 → WAV → 終了の順に送る）
        speech = for_speech(answer)
        wav = b""
        if speech:
            try:
                wav = await asyncio.to_thread(self._tts.synthesize, speech)
            except Exception as e:
                log.warning("読み上げの音声を作れなかった: %s", e)
                await self._send_text(events.error("tts", str(e)))
                return
        await self._send_text(events.speaking("start"))
        if wav:
            await self._send_bytes(wav)
        await self._send_text(events.speaking("end"))
