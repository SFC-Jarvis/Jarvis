import pytest

from jarvis_voice.config import SettingsError, load_settings


def test_既定値は本番の構成() -> None:
    s = load_settings({}, platform="linux")
    assert s.port == 8710
    assert s.aivis_base_url == "http://127.0.0.1:10101"
    assert s.llm == "openclaw"
    assert s.tts == "aivis"
    assert s.stt_model == "small"
    assert s.max_record_sec == 60


def test_環境変数で上書きできる() -> None:
    s = load_settings(
        {"JARVIS_VOICE_PORT": "9100", "VOICE_LLM": "ollama", "VOICE_STT_MODEL": "medium"},
        platform="linux",
    )
    assert (s.port, s.llm, s.stt_model) == (9100, "ollama", "medium")


def test_知らない返答先はエラー() -> None:
    with pytest.raises(SettingsError):
        load_settings({"VOICE_LLM": "gpt"})


def test_知らない読み上げはエラー() -> None:
    with pytest.raises(SettingsError):
        load_settings({"VOICE_TTS": "x"})


def test_sayはmacOSだけで使える() -> None:
    assert load_settings({"VOICE_TTS": "say"}, platform="darwin").tts == "say"
    with pytest.raises(SettingsError):
        load_settings({"VOICE_TTS": "say"}, platform="linux")
