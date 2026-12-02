"""起動: uv run --extra runtime python -m jarvis_voice（127.0.0.1:8710 だけで待ち受ける）"""

import logging

from jarvis_voice.config import load_settings


def main() -> None:
    import uvicorn  # runtime の依存

    from jarvis_voice.server import create_app
    from jarvis_voice.stt import WhisperTranscriber

    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )
    settings = load_settings()
    log = logging.getLogger("jarvis_voice")
    log.info("音声認識モデル %s を読み込み中…", settings.stt_model)
    stt = WhisperTranscriber(settings.stt_model, settings.stt_device)
    log.info(
        "返答: %s / 読み上げ: %s / 待ち受け: 127.0.0.1:%d",
        settings.llm,
        settings.tts,
        settings.port,
    )
    uvicorn.run(create_app(settings, stt), host="127.0.0.1", port=settings.port, log_level="info")


if __name__ == "__main__":
    main()
