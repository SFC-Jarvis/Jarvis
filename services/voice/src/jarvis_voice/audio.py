"""音声データの扱い（標準ライブラリだけ。CI でテストする）。"""

import io
import wave

SAMPLE_RATE = 16000
SAMPLE_WIDTH = 2  # 16bit
# 短すぎる録音は「話していない」とみなす（押してすぐ離した場合など）
MIN_SPEECH_SEC = 0.3


def duration_sec(pcm: bytes, rate: int = SAMPLE_RATE) -> float:
    return len(pcm) / (rate * SAMPLE_WIDTH)


def to_wav(pcm: bytes, rate: int = SAMPLE_RATE) -> bytes:
    """PCM 16bit モノラルを WAV にする"""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(SAMPLE_WIDTH)
        w.setframerate(rate)
        w.writeframes(pcm)
    return buf.getvalue()


class RecordBuffer:
    """録音中の音声をためる。上限を超えたら受け付けない"""

    def __init__(self, max_sec: float, rate: int = SAMPLE_RATE) -> None:
        self._max_bytes = int(max_sec * rate * SAMPLE_WIDTH)
        self._chunks: list[bytes] = []
        self._size = 0
        self.overflow = False

    def add(self, chunk: bytes) -> bool:
        """ためられたら True。上限を超えたら False（以後は受け付けない）"""
        if self.overflow:
            return False
        # 16bit なので奇数バイトの塊は形が正しくない（末尾を捨てる）
        if len(chunk) % SAMPLE_WIDTH:
            chunk = chunk[: len(chunk) - 1]
        if self._size + len(chunk) > self._max_bytes:
            self.overflow = True
            return False
        self._chunks.append(chunk)
        self._size += len(chunk)
        return True

    def pcm(self) -> bytes:
        return b"".join(self._chunks)
