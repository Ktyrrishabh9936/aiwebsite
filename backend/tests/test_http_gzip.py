import gzip

from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient

from http_gzip import OneShotGZip


def make_app():
    app = FastAPI()
    app.add_middleware(OneShotGZip, minimum_size=1024)

    @app.get("/big")
    def big():
        return {"rows": ["lead"] * 800}

    @app.get("/small")
    def small():
        return {"ok": True}

    @app.get("/stream")
    def stream():
        def events():
            yield "data: one\n\n"
            yield "data: two\n\n"
        return StreamingResponse(events(), media_type="text/event-stream")

    return app


def test_large_json_is_gzipped_and_small_or_streams_are_not():
    client = TestClient(make_app())
    big = client.get("/big", headers={"Accept-Encoding": "gzip"})
    assert big.headers["content-encoding"] == "gzip"
    assert big.json()["rows"][0] == "lead"  # the client decodes it
    small = client.get("/small", headers={"Accept-Encoding": "gzip"})
    assert "content-encoding" not in small.headers
    stream = client.get("/stream", headers={"Accept-Encoding": "gzip"})
    assert "content-encoding" not in stream.headers
    assert stream.text == "data: one\n\ndata: two\n\n"


def test_no_gzip_when_client_does_not_ask():
    raw = TestClient(make_app()).get("/big", headers={"Accept-Encoding": "identity"})
    assert "content-encoding" not in raw.headers
    assert gzip.compress(b"x")  # sanity
