"""音声サービスの入口（FastAPI。runtime の依存）。

ロジックは session.py などに置き、ここでは組み立てだけを行う。

- WebSocket: ws://127.0.0.1:8710/ws（contracts/voice-events.md）
- GET /health: 起動確認
- GET /: 確認用のページ（マイクで 1 往復話せる。画面側の VoiceClient を作るときの見本）
"""

import logging
from pathlib import Path
from typing import Any

import httpx

from jarvis_voice.config import Settings
from jarvis_voice.llm import OllamaReplier, OpenClawReplier, Replier
from jarvis_voice.origin import is_allowed_origin
from jarvis_voice.session import Transcriber, VoiceSession
from jarvis_voice.tts import AivisSynthesizer, SaySynthesizer, Synthesizer

log = logging.getLogger(__name__)
STATIC = Path(__file__).parent / "static"
# 確認用のページは常に最新を読む（古い見本が残らないように）
NO_STORE = {"Cache-Control": "no-store"}


def build_replier(s: Settings, client: httpx.Client) -> Replier:
    if s.llm == "ollama":
        return OllamaReplier(client=client, base_url=s.ollama_base_url, model=s.ollama_model)
    return OpenClawReplier(
        client=client, base_url=s.openclaw_base_url, token=s.openclaw_token, model=s.openclaw_model
    )


def build_synthesizer(s: Settings, client: httpx.Client) -> Synthesizer:
    if s.tts == "say":
        return SaySynthesizer(voice=s.say_voice)
    return AivisSynthesizer(client=client, base_url=s.aivis_base_url, speaker=s.aivis_speaker)


def create_app(s: Settings, stt: Transcriber) -> Any:
    from fastapi import FastAPI, WebSocket, WebSocketDisconnect
    from fastapi.responses import FileResponse, JSONResponse

    client = httpx.Client()
    llm = build_replier(s, client)
    tts = build_synthesizer(s, client)
    app = FastAPI(title="JARVIS voice")
    app.state.tts = tts  # 起動時の慣らし運転で使う

    async def health() -> Any:
        return JSONResponse({"ok": True, "llm": s.llm, "tts": s.tts, "stt": s.stt_model})

    async def page() -> Any:
        return FileResponse(STATIC / "index.html", headers=NO_STORE)

    async def client_js() -> Any:
        return FileResponse(
            STATIC / "voice-client.js", media_type="text/javascript", headers=NO_STORE
        )

    async def ws(socket: WebSocket) -> None:
        if not is_allowed_origin(socket.headers.get("origin")):
            await socket.close(code=1008)
            return
        await socket.accept()
        session = VoiceSession(
            stt=stt,
            llm=llm,
            tts=tts,
            send_text=socket.send_text,
            send_bytes=socket.send_bytes,
            max_record_sec=s.max_record_sec,
        )
        try:
            while True:
                msg = await socket.receive()
                if msg.get("type") == "websocket.disconnect":
                    break
                if msg.get("text") is not None:
                    await session.on_text(msg["text"])
                elif msg.get("bytes") is not None:
                    await session.on_bytes(msg["bytes"])
        except WebSocketDisconnect:
            pass
        finally:
            await session.cancel()

    app.add_api_route("/health", health, methods=["GET"])
    app.add_api_route("/", page, methods=["GET"])
    app.add_api_route("/voice-client.js", client_js, methods=["GET"])
    app.add_api_websocket_route("/ws", ws)
    return app
