"""設定。値は環境変数から読む。"""

import os
import sys
from dataclasses import dataclass
from typing import Literal, cast

LlmBackend = Literal["openclaw", "ollama"]
TtsBackend = Literal["aivis", "say"]


@dataclass(frozen=True)
class Settings:
    port: int
    openclaw_base_url: str
    openclaw_token: str
    openclaw_model: str
    aivis_base_url: str
    aivis_speaker: int
    ollama_base_url: str
    ollama_model: str
    # 返答を作る先: openclaw（本番）/ ollama（OpenClaw がないときの開発用の代わり）
    llm: LlmBackend
    # 読み上げ: aivis（本番）/ say（AivisSpeech がないときの開発用の代わり。macOS だけ）
    tts: TtsBackend
    say_voice: str
    stt_model: str
    stt_device: str
    # 1 回の録音の上限（秒）。超えたら受け付けをやめる
    max_record_sec: float


class SettingsError(ValueError):
    """設定の値が正しくない"""


def load_settings(env: dict[str, str] | None = None, platform: str = sys.platform) -> Settings:
    e = dict(os.environ) if env is None else env
    llm = e.get("VOICE_LLM", "openclaw")
    if llm not in ("openclaw", "ollama"):
        raise SettingsError(f"VOICE_LLM は openclaw か ollama: {llm}")
    tts = e.get("VOICE_TTS", "aivis")
    if tts not in ("aivis", "say"):
        raise SettingsError(f"VOICE_TTS は aivis か say: {tts}")
    if tts == "say" and platform != "darwin":
        raise SettingsError("VOICE_TTS=say は macOS だけで使える（開発用の代わり）")
    return Settings(
        port=int(e.get("JARVIS_VOICE_PORT", "8710")),
        openclaw_base_url=e.get("OPENCLAW_BASE_URL", "http://127.0.0.1:18789"),
        openclaw_token=e.get("OPENCLAW_GATEWAY_TOKEN", ""),
        openclaw_model=e.get("OPENCLAW_MODEL", "openclaw/default"),
        aivis_base_url=e.get("AIVIS_BASE_URL", "http://127.0.0.1:10101"),
        aivis_speaker=int(e.get("AIVIS_SPEAKER", "888753760")),
        ollama_base_url=e.get("OLLAMA_BASE_URL", "http://127.0.0.1:11434"),
        ollama_model=e.get("VOICE_OLLAMA_MODEL", "qwen3.5:9b-q4_K_M"),
        llm=cast(LlmBackend, llm),
        tts=cast(TtsBackend, tts),
        say_voice=e.get("VOICE_SAY_VOICE", "Kyoko"),
        stt_model=e.get("VOICE_STT_MODEL", "small"),
        stt_device=e.get("VOICE_STT_DEVICE", "cpu"),
        max_record_sec=float(e.get("VOICE_MAX_RECORD_SEC", "60")),
    )
