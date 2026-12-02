"""読み上げ（AivisSpeech / 開発用の代わりに macOS の say）。どれも WAV のバイト列を返す。"""

import subprocess
import tempfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

import httpx

# 最初の 1 回は声のモデルの読み込みで 1 分ほどかかることがある（起動時に慣らし運転をする）
TIMEOUT = httpx.Timeout(120.0, connect=5.0)


class TtsError(RuntimeError):
    """読み上げの音声を作れなかった（message は開発者向け）"""


class Synthesizer(Protocol):
    def synthesize(self, text: str) -> bytes: ...


@dataclass
class AivisSynthesizer:
    """本番: AivisSpeech Engine（VOICEVOX 互換の API: audio_query → synthesis）"""

    client: httpx.Client
    base_url: str
    speaker: int

    def synthesize(self, text: str) -> bytes:
        base = self.base_url.rstrip("/")
        try:
            q = self.client.post(
                f"{base}/audio_query",
                params={"text": text, "speaker": self.speaker},
                timeout=TIMEOUT,
            )
            if q.status_code != 200:
                raise TtsError(f"audio_query が HTTP {q.status_code}")
            s = self.client.post(
                f"{base}/synthesis",
                params={"speaker": self.speaker},
                json=q.json(),
                timeout=TIMEOUT,
            )
        except httpx.HTTPError as e:
            raise TtsError(f"AivisSpeech に接続できない: {base} ({type(e).__name__})") from e
        if s.status_code != 200:
            raise TtsError(f"synthesis が HTTP {s.status_code}")
        if not s.content.startswith(b"RIFF"):
            raise TtsError("synthesis の結果が WAV ではない")
        return s.content


Runner = Callable[[list[str]], None]


def _run(cmd: list[str]) -> None:
    # 固定のコマンド（say）と引数のリストで、シェルを通さない
    subprocess.run(cmd, check=True, capture_output=True, timeout=60)  # noqa: S603


@dataclass
class SaySynthesizer:
    """開発用の代わり（macOS だけ）: AivisSpeech がないときに say で WAV を作る"""

    voice: str = "Kyoko"
    run: Runner = _run

    def synthesize(self, text: str) -> bytes:
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "speech.wav"
            cmd = [
                "say",
                "-v",
                self.voice,
                "-o",
                str(out),
                "--file-format=WAVE",
                "--data-format=LEI16@24000",
                text,
            ]
            try:
                self.run(cmd)
                data = out.read_bytes()
            except (OSError, subprocess.SubprocessError) as e:
                raise TtsError(f"say で音声を作れない ({type(e).__name__})") from e
        if not data.startswith(b"RIFF"):
            raise TtsError("say の結果が WAV ではない")
        return data
