import json
import subprocess
from pathlib import Path

import httpx
import pytest

from jarvis_voice.llm import LlmError, OllamaReplier, OpenClawReplier
from jarvis_voice.tts import AivisSynthesizer, SaySynthesizer, TtsError


def _chat_ok(content: str) -> httpx.Response:
    return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})


def test_OpenClawにはトークンとセッションキーを付けて聞く() -> None:
    seen: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        return _chat_ok("10 時から会議です")

    r = OpenClawReplier(
        client=httpx.Client(transport=httpx.MockTransport(handler)),
        base_url="http://oc/",
        token="tkn",
    )
    assert r.reply("voice:c1", "今日の予定は？") == "10 時から会議です"
    req = seen[0]
    assert str(req.url) == "http://oc/v1/chat/completions"
    assert req.headers["authorization"] == "Bearer tkn"
    assert req.headers["x-openclaw-session-key"] == "voice:c1"
    body = json.loads(req.content)
    assert body["model"] == "openclaw/default"
    assert body["messages"] == [{"role": "user", "content": "今日の予定は？"}]


def test_OpenClawのトークンが空ならエラー() -> None:
    r = OpenClawReplier(client=httpx.Client(), base_url="http://oc", token="")
    with pytest.raises(LlmError, match="TOKEN"):
        r.reply("voice:c1", "x")


def test_返答の失敗はLlmErrorにしてトークンを出さない() -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(401)

    r = OpenClawReplier(
        client=httpx.Client(transport=httpx.MockTransport(handler)),
        base_url="http://oc",
        token="secret-token",
    )
    with pytest.raises(LlmError) as e:
        r.reply("voice:c1", "x")
    assert "401" in str(e.value)
    assert "secret-token" not in str(e.value)


def test_接続できないときもLlmError() -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused")

    r = OllamaReplier(
        client=httpx.Client(transport=httpx.MockTransport(handler)), base_url="http://ol", model="m"
    )
    with pytest.raises(LlmError, match="接続できない"):
        r.reply("voice:c1", "x")


def test_返答の形が違えばLlmError() -> None:
    r = OllamaReplier(
        client=httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(200, json={}))),
        base_url="http://ol",
        model="m",
    )
    with pytest.raises(LlmError, match="形"):
        r.reply("voice:c1", "x")


def test_Ollamaは会話ごとに続きを覚え考え中の部分を消す() -> None:
    bodies: list[dict[str, object]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(req.content))
        return _chat_ok(f"<think>…</think>答え{len(bodies)}")

    r = OllamaReplier(
        client=httpx.Client(transport=httpx.MockTransport(handler)),
        base_url="http://ol",
        model="qwen",
        keep=2,
    )
    assert r.reply("voice:a", "一") == "答え1"
    assert r.reply("voice:a", "二") == "答え2"
    assert r.reply("voice:b", "別") == "答え3"
    msgs = bodies[1]["messages"]
    assert isinstance(msgs, list)
    assert [m["content"] for m in msgs[1:]] == ["一", "答え1", "二"]
    assert msgs[0]["role"] == "system"
    # 別の会話には混ざらない
    other = bodies[2]["messages"]
    assert isinstance(other, list) and len(other) == 2
    # 直近 keep 件だけ覚える
    assert len(r.history["voice:a"]) == 2


def test_AivisSpeechはaudio_queryからsynthesisの順に呼ぶ() -> None:
    calls: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(req.url.path)
        if req.url.path == "/audio_query":
            assert req.url.params["speaker"] == "7"
            assert req.url.params["text"] == "こんにちは"
            return httpx.Response(200, json={"q": 1})
        assert json.loads(req.content) == {"q": 1}
        return httpx.Response(200, content=b"RIFF....WAVE")

    s = AivisSynthesizer(
        client=httpx.Client(transport=httpx.MockTransport(handler)), base_url="http://av", speaker=7
    )
    assert s.synthesize("こんにちは").startswith(b"RIFF")
    assert calls == ["/audio_query", "/synthesis"]


@pytest.mark.parametrize("fail", ["query", "synthesis", "notwav", "connect"])
def test_AivisSpeechの失敗はTtsError(fail: str) -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        if fail == "connect":
            raise httpx.ConnectError("refused")
        if req.url.path == "/audio_query":
            return httpx.Response(500 if fail == "query" else 200, json={})
        if fail == "synthesis":
            return httpx.Response(500)
        return httpx.Response(200, content=b"not wav")

    s = AivisSynthesizer(
        client=httpx.Client(transport=httpx.MockTransport(handler)), base_url="http://av", speaker=1
    )
    with pytest.raises(TtsError):
        s.synthesize("x")


def test_sayは指定の声でWAVを作る() -> None:
    seen: list[list[str]] = []

    def fake_run(cmd: list[str]) -> None:
        seen.append(cmd)
        Path(cmd[cmd.index("-o") + 1]).write_bytes(b"RIFFdata")

    assert SaySynthesizer(voice="Kyoko", run=fake_run).synthesize("こんにちは") == b"RIFFdata"
    assert seen[0][:3] == ["say", "-v", "Kyoko"]
    assert seen[0][-1] == "こんにちは"


def test_sayの失敗はTtsError() -> None:
    def fake_run(cmd: list[str]) -> None:
        raise subprocess.CalledProcessError(1, cmd)

    with pytest.raises(TtsError):
        SaySynthesizer(run=fake_run).synthesize("x")
