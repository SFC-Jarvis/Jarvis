"""返答を作る先（OpenClaw / 開発用の代わりに Ollama）。通信は httpx（テストではモックを渡す）。"""

from dataclasses import dataclass, field
from typing import Any, Protocol

import httpx

from jarvis_voice.text import strip_thinking

# 声の会話では短く答えてもらう（Ollama を直接使うときだけ。OpenClaw はエージェントの人格に任せる）
VOICE_SYSTEM_PROMPT = (
    "あなたは JARVIS です。ユーザーの PC で動く個人用の AI エージェントです。"
    "声で会話しているので、日本語で 1〜3 文の短い話し言葉で答えてください。"
    "Markdown・箇条書き・絵文字は使わないでください。"
)
TIMEOUT = httpx.Timeout(60.0, connect=5.0)


class LlmError(RuntimeError):
    """返答を受け取れなかった（message は開発者向け。トークンを入れない）"""


class Replier(Protocol):
    def reply(self, session_key: str, text: str) -> str: ...


def _content_of(data: Any) -> str:
    try:
        content = data["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as e:
        raise LlmError("返答の形が想定と違う") from e
    if not isinstance(content, str):
        raise LlmError("返答の本文が文字列ではない")
    return strip_thinking(content)


def _post(client: httpx.Client, url: str, body: dict[str, Any], headers: dict[str, str]) -> Any:
    try:
        r = client.post(url, json=body, headers=headers, timeout=TIMEOUT)
    except httpx.HTTPError as e:
        raise LlmError(f"接続できない: {url} ({type(e).__name__})") from e
    if r.status_code != 200:
        raise LlmError(f"HTTP {r.status_code}: {url}")
    return r.json()


@dataclass
class OpenClawReplier:
    """本番: OpenClaw の OpenAI 互換 API（contracts/openclaw.md）。

    会話の続きは OpenClaw がセッションキーで持つ
    """

    client: httpx.Client
    base_url: str
    token: str
    model: str = "openclaw/default"

    def reply(self, session_key: str, text: str) -> str:
        if not self.token:
            raise LlmError("OPENCLAW_GATEWAY_TOKEN が空")
        data = _post(
            self.client,
            f"{self.base_url.rstrip('/')}/v1/chat/completions",
            {"model": self.model, "messages": [{"role": "user", "content": text}], "stream": False},
            {"Authorization": f"Bearer {self.token}", "x-openclaw-session-key": session_key},
        )
        return _content_of(data)


@dataclass
class OllamaReplier:
    """開発用の代わり: PC 内の Ollama に直接聞く。会話の続きはここで覚える（直近 20 発言）"""

    client: httpx.Client
    base_url: str
    model: str
    history: dict[str, list[dict[str, str]]] = field(default_factory=dict)
    keep: int = 20

    def reply(self, session_key: str, text: str) -> str:
        past = self.history.setdefault(session_key, [])
        messages = [
            {"role": "system", "content": VOICE_SYSTEM_PROMPT},
            *past,
            {"role": "user", "content": text},
        ]
        data = _post(
            self.client,
            f"{self.base_url.rstrip('/')}/v1/chat/completions",
            # reasoning_effort: none で「考える途中」を省き、声の返答を速くする
            {
                "model": self.model,
                "messages": messages,
                "stream": False,
                "reasoning_effort": "none",
            },
            {},
        )
        answer = _content_of(data)
        past.extend([{"role": "user", "content": text}, {"role": "assistant", "content": answer}])
        del past[: max(0, len(past) - self.keep)]
        return answer
