"""起動: uv run --extra runtime python -m jarvis_voice（127.0.0.1:8710 だけで待ち受ける）"""

import logging
import threading

from jarvis_voice.config import load_settings
from jarvis_voice.session import Transcriber
from jarvis_voice.tts import Synthesizer

log = logging.getLogger("jarvis_voice")


def warm_up(stt: Transcriber, tts: Synthesizer) -> None:
    """慣らし運転: 最初の 1 往復が遅くならないように、文字起こしと読み上げを 1 回ずつ動かしておく"""
    try:
        stt.transcribe(b"\0\0" * 16000)
        tts.synthesize("準備ができました。")
        log.info("慣らし運転が終わりました")
    except Exception as e:
        log.warning("慣らし運転に失敗（読み上げのサービスが起動していないかもしれない）: %s", e)


def main() -> None:
    import uvicorn  # runtime の依存

    from jarvis_voice.server import create_app
    from jarvis_voice.stt import WhisperTranscriber

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )
    settings = load_settings()
    log.info("音声認識モデル %s を読み込み中…", settings.stt_model)
    stt = WhisperTranscriber(settings.stt_model, settings.stt_device)
    log.info(
        "返答: %s / 読み上げ: %s / 待ち受け: 127.0.0.1:%d",
        settings.llm,
        settings.tts,
        settings.port,
    )
    app = create_app(settings, stt)
    threading.Thread(target=warm_up, args=(stt, app.state.tts), daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=settings.port, log_level="info")


if __name__ == "__main__":
    main()
