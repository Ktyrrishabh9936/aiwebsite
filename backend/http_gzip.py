"""Gzip for one-shot responses only.

Starlette's GZipMiddleware also compresses streamed responses, which buffers Server-Sent Events (the AI chats) inside
the gzip stream. This middleware compresses a response only when its whole body arrives in one message, it is not
an event stream, it is not already encoded and it is at least ``minimum_size`` bytes. Everything else passes through
untouched. On Lambda, Mangum sends the gzip bytes base64-encoded, which Function URLs and API Gateway decode.
"""
import gzip

from starlette.datastructures import Headers, MutableHeaders

SKIP_TYPES = ("text/event-stream", "image/", "video/", "audio/", "application/zip", "application/gzip", "application/pdf")


class OneShotGZip:
    def __init__(self, app, minimum_size=1024, compresslevel=6):
        self.app = app
        self.minimum_size = minimum_size
        self.compresslevel = compresslevel

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or "gzip" not in Headers(scope=scope).get("accept-encoding", ""):
            await self.app(scope, receive, send)
            return
        start = None
        decided = False

        async def wrapped(message):
            nonlocal start, decided
            if message["type"] == "http.response.start":
                start = message
                if Headers(raw=message["headers"]).get("content-type", "").startswith("text/event-stream"):
                    decided = True  # streams go out at once, never held back
                    await send(message)
                return
            if message["type"] != "http.response.body" or decided:
                await send(message)
                return
            decided = True
            headers = Headers(raw=start["headers"])
            body = message.get("body", b"")
            content_type = headers.get("content-type", "")
            if (message.get("more_body") or "content-encoding" in headers or len(body) < self.minimum_size
                    or any(content_type.startswith(kind) for kind in SKIP_TYPES)):
                await send(start)
                await send(message)
                return
            packed = gzip.compress(body, compresslevel=self.compresslevel)
            out = MutableHeaders(raw=start["headers"])
            out["Content-Encoding"] = "gzip"
            out["Content-Length"] = str(len(packed))
            out.add_vary_header("Accept-Encoding")
            await send(start)
            await send({**message, "body": packed})

        await self.app(scope, receive, wrapped)
