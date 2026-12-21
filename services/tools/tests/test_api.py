from fastapi.testclient import TestClient

from jarvis_tools.api import create_app


def test_health() -> None:
    with TestClient(create_app(), base_url="http://127.0.0.1:8700") as client:
        res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"
