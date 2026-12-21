"""文字起こし（faster-whisper。runtime の依存。CI では import しない）。

- 発話検出（VAD）は faster-whisper に入っている Silero VAD を使い、無音の部分を除いてから文字にする
- モデルは PC に保存済みのものを使う（初回だけ Hugging Face から取得される）
"""

from typing import Any

from jarvis_voice.audio import SAMPLE_WIDTH


class WhisperTranscriber:
    def __init__(self, model: str, device: str = "cpu") -> None:
        from faster_whisper import WhisperModel  # runtime の依存（遅延 import）

        compute = "int8" if device == "cpu" else "float16"
        self._model: Any = WhisperModel(model, device=device, compute_type=compute)

    def transcribe(self, pcm: bytes) -> str:
        import numpy as np  # runtime の依存

        usable = pcm[: len(pcm) - len(pcm) % SAMPLE_WIDTH]
        samples = np.frombuffer(usable, dtype=np.int16).astype(np.float32) / 32768.0
        segments, _info = self._model.transcribe(
            samples,
            language="ja",
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 500},
            beam_size=1,
            condition_on_previous_text=False,
        )
        return "".join(str(s.text) for s in segments).strip()
