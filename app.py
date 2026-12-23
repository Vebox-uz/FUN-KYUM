from __future__ import annotations

import asyncio
import ipaddress
import logging
import os
import subprocess
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

# Import spaces before Gradio: on ZeroGPU it patches mounted Gradio apps to
# register the startup report with the ZeroGPU runtime.
import spaces
import gradio as gr
import httpx
import uvicorn
from anyio import ClosedResourceError
from fastapi import FastAPI, Request, WebSocket
from starlette.background import BackgroundTask
from starlette.responses import JSONResponse, StreamingResponse
from starlette.websockets import WebSocketState
from websockets.exceptions import ConnectionClosed
from websockets.legacy.client import connect as open_websocket


ROOT = Path(__file__).resolve().parent
RUST_BINARY = ROOT / "bin" / "quizblast-server"
RUST_BIND_ADDR = "127.0.0.1:7861"
RUST_HTTP_ORIGIN = "http://127.0.0.1:7861"
MAX_BODY_BYTES = 4 * 1024 * 1024
STARTUP_TIMEOUT_SECONDS = 90
LOG = logging.getLogger("quizblast-space")

HOP_BY_HOP_HEADERS = {
    b"connection",
    b"keep-alive",
    b"proxy-authenticate",
    b"proxy-authorization",
    b"te",
    b"trailers",
    b"transfer-encoding",
    b"upgrade",
}


@spaces.GPU(duration=1)
def _zero_gpu_startup_probe() -> str:
    """Register one unused GPU event so the Space can start on ZeroGPU.

    QuizBlast's backend itself is CPU-bound Rust. The hidden event is never
    invoked by normal API or game traffic and performs no GPU work.
    """
    return "ok"


def _trusted_client_ip(peer_host: str | None, forwarded_for: str | None) -> str | None:
    """Use the rightmost public XFF address only when the direct peer is internal.

    Hugging Face's ingress connects to the Gradio process from a private address
    and appends the visitor address to X-Forwarded-For. The Rust listener is
    loopback-only, so forwarding a sanitized CF-Connecting-IP header is safe.
    """
    if not peer_host or not forwarded_for:
        return None
    try:
        peer = ipaddress.ip_address(peer_host)
    except ValueError:
        return None
    if isinstance(peer, ipaddress.IPv6Address) and peer.ipv4_mapped:
        peer = peer.ipv4_mapped
    if not (peer.is_private or peer.is_loopback or peer.is_link_local):
        return None

    for candidate_text in reversed(forwarded_for.split(",")):
        try:
            candidate = ipaddress.ip_address(candidate_text.strip())
        except ValueError:
            continue
        if isinstance(candidate, ipaddress.IPv6Address) and candidate.ipv4_mapped:
            candidate = candidate.ipv4_mapped
        if candidate.is_global:
            return str(candidate)
    return None


def _connection_tokens(raw_headers: list[tuple[bytes, bytes]]) -> set[bytes]:
    tokens: set[bytes] = set()
    for name, value in raw_headers:
        if name.lower() == b"connection":
            tokens.update(token.strip().lower() for token in value.split(b",") if token.strip())
    return tokens


def _filtered_headers(raw_headers: list[tuple[bytes, bytes]]) -> list[tuple[bytes, bytes]]:
    blocked = HOP_BY_HOP_HEADERS | _connection_tokens(raw_headers) | {
        b"host",
        b"cf-connecting-ip",
        # This Space is not a Cloudflare edge. Never let a browser supply
        # edge-derived country or legacy location metadata to the Rust API.
        b"cf-ipcountry",
        b"cf-ipcity",
        b"cf-region",
        b"cf-latitude",
        b"cf-longitude",
        b"true-client-ip",
        b"x-forwarded-for",
        b"x-real-ip",
    }
    return [(name, value) for name, value in raw_headers if name.lower() not in blocked]


def _filtered_response_headers(raw_headers: list[tuple[bytes, bytes]]) -> list[tuple[bytes, bytes]]:
    blocked = HOP_BY_HOP_HEADERS | _connection_tokens(raw_headers)
    return [(name, value) for name, value in raw_headers if name.lower() not in blocked]


def _request_headers(request: Request) -> list[tuple[bytes, bytes]]:
    headers = _filtered_headers(list(request.headers.raw))
    peer_host = request.client.host if request.client else None
    forwarded_for = request.headers.get("x-forwarded-for")
    client_ip = _trusted_client_ip(peer_host, forwarded_for)
    if client_ip:
        headers.append((b"cf-connecting-ip", client_ip.encode("ascii")))
    return headers


def _websocket_headers(websocket: WebSocket) -> list[tuple[str, str]]:
    raw_headers = list(websocket.scope.get("headers", []))
    websocket_handshake_headers = {
        b"sec-websocket-key",
        b"sec-websocket-version",
        b"sec-websocket-extensions",
        b"sec-websocket-protocol",
    }
    filtered = [
        (name, value)
        for name, value in _filtered_headers(raw_headers)
        if name.lower() not in websocket_handshake_headers
    ]
    client = websocket.scope.get("client")
    peer_host = client[0] if client else None
    forwarded_for = websocket.headers.get("x-forwarded-for")
    client_ip = _trusted_client_ip(peer_host, forwarded_for)
    if client_ip:
        filtered.append((b"cf-connecting-ip", client_ip.encode("ascii")))
    return [(name.decode("latin-1"), value.decode("latin-1")) for name, value in filtered]


def _start_rust_api() -> subprocess.Popen[bytes]:
    if not RUST_BINARY.is_file():
        raise RuntimeError(f"Rust API binary is missing: {RUST_BINARY}")
    RUST_BINARY.chmod(0o755)
    child_env = os.environ.copy()
    child_env["BIND_ADDR"] = RUST_BIND_ADDR
    child_env["NODE_ENV"] = "production"
    # Rust only listens on loopback; the Python proxy sanitizes the forwarded IP.
    child_env["TRUST_PROXY_HEADERS"] = "true"
    process = subprocess.Popen([str(RUST_BINARY)], cwd=ROOT, env=child_env)

    deadline = time.monotonic() + STARTUP_TIMEOUT_SECONDS
    health_url = f"{RUST_HTTP_ORIGIN}/health"
    with httpx.Client(timeout=1, trust_env=False) as health_client:
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise RuntimeError(f"Rust API exited during startup (code {process.returncode})")
            try:
                response = health_client.get(health_url)
                if response.status_code == 200:
                    LOG.info("Rust API is ready on %s", RUST_BIND_ADDR)
                    return process
                time.sleep(0.5)
            except httpx.HTTPError:
                time.sleep(0.5)
    _stop_rust_api(process)
    raise TimeoutError(f"Rust API did not become healthy within {STARTUP_TIMEOUT_SECONDS} seconds")


def _stop_rust_api(process: subprocess.Popen[bytes] | None) -> None:
    if process is None or process.poll() is not None:
        return
    process.terminate()
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait(timeout=5)


async def _proxy_http(request: Request, *, no_buffer: bool = False) -> StreamingResponse | JSONResponse:
    client: httpx.AsyncClient = request.app.state.http_client
    backend_url: str = request.app.state.backend_url
    target = f"{backend_url}{request.url.path}"
    query = request.scope.get("query_string", b"")
    if query:
        target = f"{target}?{query.decode('latin-1')}"

    body: AsyncIterator[bytes] | None = None
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        body = request.stream()
    try:
        upstream_request = client.build_request(
            request.method,
            target,
            headers=_request_headers(request),
            content=body,
        )
        upstream_response = await client.send(upstream_request, stream=True)
    except httpx.HTTPError:
        LOG.exception("Rust API HTTP proxy request failed")
        return JSONResponse(
            status_code=502,
            content={"error": {"code": "api_unavailable", "message": "The QuizBlast API is temporarily unavailable."}},
        )

    response = StreamingResponse(
        upstream_response.aiter_raw(),
        status_code=upstream_response.status_code,
        background=BackgroundTask(upstream_response.aclose),
    )
    response_headers = _filtered_response_headers(upstream_response.headers.raw)
    if no_buffer:
        response_headers = [
            (name, value)
            for name, value in response_headers
            if name.lower() not in {b"cache-control", b"pragma", b"x-accel-buffering"}
        ]
        response_headers.extend(
            [
                (b"cache-control", b"no-store, no-transform"),
                (b"pragma", b"no-cache"),
                (b"x-accel-buffering", b"no"),
            ]
        )
    response.raw_headers = response_headers
    return response


async def _proxy_websocket(websocket: WebSocket) -> None:
    backend_url: str = websocket.app.state.websocket_url
    target = f"{backend_url}{websocket.url.path}"
    if websocket.scope.get("query_string"):
        target = f"{target}?{websocket.scope['query_string'].decode('latin-1')}"
    subprotocols = websocket.scope.get("subprotocols") or None

    try:
        async with open_websocket(
            target,
            extra_headers=_websocket_headers(websocket),
            subprotocols=subprotocols,
            max_size=MAX_BODY_BYTES,
            ping_interval=None,
            open_timeout=15,
        ) as upstream:
            await websocket.accept(subprotocol=upstream.subprotocol)
            client_disconnected = asyncio.Event()

            async def client_to_rust() -> None:
                while True:
                    message = await websocket.receive()
                    if message["type"] == "websocket.disconnect":
                        client_disconnected.set()
                        code = message.get("code", 1000)
                        await upstream.close(code=code if 1000 <= code <= 4999 else 1000)
                        return
                    if message.get("text") is not None:
                        await upstream.send(message["text"])
                    elif message.get("bytes") is not None:
                        await upstream.send(message["bytes"])

            async def rust_to_client() -> None:
                try:
                    async for message in upstream:
                        if isinstance(message, bytes):
                            await websocket.send_bytes(message)
                        else:
                            await websocket.send_text(message)
                except ConnectionClosed:
                    pass
                finally:
                    if not client_disconnected.is_set() and websocket.application_state == WebSocketState.CONNECTED:
                        code = upstream.close_code or 1000
                        try:
                            await websocket.close(code=code if 1000 <= code <= 4999 else 1000)
                        except (ClosedResourceError, RuntimeError):
                            # The browser can disconnect between the state check and ASGI send.
                            pass

            tasks = {
                asyncio.create_task(client_to_rust()),
                asyncio.create_task(rust_to_client()),
            }
            done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
            for task in done:
                task.result()
    except Exception:
        LOG.exception("Rust API WebSocket proxy failed")
        if websocket.application_state == WebSocketState.CONNECTED:
            try:
                await websocket.close(code=1011, reason="The QuizBlast API WebSocket is unavailable")
            except (ClosedResourceError, RuntimeError):
                pass
        elif websocket.client_state == WebSocketState.CONNECTING:
            try:
                await websocket.close(code=1011)
            except (ClosedResourceError, RuntimeError):
                pass


def create_app(*, start_backend: bool = True, backend_url: str = RUST_HTTP_ORIGIN) -> FastAPI:
    @asynccontextmanager
    async def lifespan(application: FastAPI):
        normalized_backend_url = backend_url.rstrip("/")
        if normalized_backend_url.startswith("https://"):
            websocket_url = "wss://" + normalized_backend_url[len("https://"):]
        elif normalized_backend_url.startswith("http://"):
            websocket_url = "ws://" + normalized_backend_url[len("http://"):]
        else:
            raise ValueError("backend_url must start with http:// or https://")

        process = await asyncio.to_thread(_start_rust_api) if start_backend else None
        application.state.backend_process = process
        application.state.backend_url = normalized_backend_url
        application.state.websocket_url = websocket_url
        limits = httpx.Limits(max_connections=500, max_keepalive_connections=100)
        async with httpx.AsyncClient(timeout=None, trust_env=False, limits=limits) as http_client:
            application.state.http_client = http_client
            try:
                yield
            finally:
                await http_client.aclose()
                await asyncio.to_thread(_stop_rust_api, process)

    application = FastAPI(title="QuizBlast ZeroGPU bridge", lifespan=lifespan)

    @application.api_route(
        "/api/v1",
        methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        include_in_schema=False,
    )
    @application.api_route(
        "/api/v1/{path:path}",
        methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        include_in_schema=False,
    )
    @application.api_route(
        "/api/docs",
        methods=["GET", "HEAD", "OPTIONS"],
        include_in_schema=False,
    )
    @application.api_route(
        "/health",
        methods=["GET", "HEAD", "OPTIONS"],
        include_in_schema=False,
    )
    async def proxy_http(request: Request):
        return await _proxy_http(request)

    @application.api_route(
        "/socket.io",
        methods=["GET", "HEAD", "POST", "OPTIONS"],
        include_in_schema=False,
    )
    @application.api_route(
        "/socket.io/",
        methods=["GET", "HEAD", "POST", "OPTIONS"],
        include_in_schema=False,
    )
    @application.api_route(
        "/socket.io/{path:path}",
        methods=["GET", "HEAD", "POST", "OPTIONS"],
        include_in_schema=False,
    )
    async def proxy_socket_polling(request: Request):
        return await _proxy_http(request, no_buffer=True)

    @application.websocket("/socket.io")
    @application.websocket("/socket.io/")
    async def proxy_socket(websocket: WebSocket):
        await _proxy_websocket(websocket)

    @application.websocket("/socket.io/{path:path}")
    async def proxy_socket_subpath(websocket: WebSocket, path: str):
        await _proxy_websocket(websocket)

    with gr.Blocks(title="QuizBlast API") as demo:
        gr.Markdown(
            "# QuizBlast API\n"
            "This Space runs the QuizBlast Rust API on ZeroGPU-compatible Gradio. "
            "The REST API is available at `/api/v1`; Socket.IO uses `/socket.io`."
        )
        gr.Markdown("The API process starts with this Space and is proxied locally by the Gradio app.")
        zero_gpu_probe = gr.Button("ZeroGPU startup probe", visible=False)
        zero_gpu_probe_result = gr.Textbox(visible=False)
        zero_gpu_probe.click(
            fn=_zero_gpu_startup_probe,
            inputs=[],
            outputs=zero_gpu_probe_result,
            api_name="zero_gpu_probe",
        )

    # Spaces enable GRADIO_SSR_MODE=true by default. Inside mount_gradio_app,
    # Gradio 6 eagerly spawns a Node SSR front proxy on GRADIO_SERVER_PORT (7860)
    # before the ZeroGPU startup report and before Uvicorn binds the port.
    return gr.mount_gradio_app(application, demo, path="/", ssr_mode=False)


def _configure_logging() -> None:
    if not LOG.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(levelname)s:     %(name)s: %(message)s"))
        LOG.addHandler(handler)
    LOG.setLevel(logging.INFO)
    LOG.propagate = False


def _report_zerogpu_startup(application: FastAPI) -> bool:
    """Report mounted GPU events explicitly before the custom Uvicorn server starts."""
    zero = spaces.zero
    if not zero.zerogpu_mode_enabled():
        return False

    zero.startup()
    # The Spaces package also adds startup-report middleware to mount_gradio_app.
    # We have just sent the report before Uvicorn starts, so avoid sending it twice.
    for middleware in application.user_middleware:
        if middleware.cls is zero.ZeroGPUMiddleware:
            middleware.kwargs["skip_zerogpu_startup"] = True
    LOG.info("ZeroGPU startup report sent")
    return True


app = create_app()


if __name__ == "__main__":
    _configure_logging()
    _report_zerogpu_startup(app)
    port = int(os.environ.get("PORT", os.environ.get("GRADIO_SERVER_PORT", "7860")))
    # Keep Uvicorn's socket peer intact so the proxy layer can distinguish the
    # trusted private HF ingress from a direct client spoofing X-Forwarded-For.
    uvicorn.run(app, host="0.0.0.0", port=port, proxy_headers=False)
