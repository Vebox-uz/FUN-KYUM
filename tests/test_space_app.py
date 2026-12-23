from __future__ import annotations

import asyncio
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch
from typing import Any

from fastapi import FastAPI
from spaces.zero import ZeroGPUMiddleware, zerogpu_mode_enabled
from starlette.testclient import TestClient
from websockets.legacy.server import serve as serve_websocket

from app import (
    _report_zerogpu_startup,
    _request_headers,
    _trusted_client_ip,
    _zero_gpu_startup_probe,
    create_app,
)


class _EchoHttpHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _send_echo(self, status: int, body: bytes) -> None:
        response = json.dumps(
            {
                "method": self.command,
                "path": self.path,
                "body": body.decode("utf-8"),
                "client_ip": self.headers.get("CF-Connecting-IP"),
                "country": self.headers.get("CF-IPCountry"),
                "forwarded_for": self.headers.get("X-Forwarded-For"),
                "spoofed_header": self.headers.get("X-Drop-Me"),
                "origin": self.headers.get("Origin"),
            }
        ).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(response)))
        self.send_header("X-Backend", "quizblast-test")
        self.send_header("Set-Cookie", "session=preserved; HttpOnly; Path=/")
        self.end_headers()
        self.wfile.write(response)

    def do_GET(self) -> None:  # noqa: N802 - stdlib handler API
        self._send_echo(200, b"")

    def do_POST(self) -> None:  # noqa: N802 - stdlib handler API
        length = int(self.headers.get("Content-Length", "0"))
        self._send_echo(201, self.rfile.read(length))

    def log_message(self, _format: str, *_args: Any) -> None:
        pass


class _WebSocketEchoServer:
    def __init__(self) -> None:
        self.loop = asyncio.new_event_loop()
        self.thread = threading.Thread(target=self.loop.run_forever, daemon=True)
        self.server = None
        self.port: int | None = None
        self.observed_headers: list[dict[str, str | None]] = []
        self.thread.start()
        self.port = asyncio.run_coroutine_threadsafe(self._start(), self.loop).result(timeout=10)

    async def _start(self) -> int:
        self.server = await serve_websocket(self._handle, "127.0.0.1", 0)
        return self.server.sockets[0].getsockname()[1]

    async def _handle(self, socket) -> None:
        self.observed_headers.append(
            {
                "client_ip": socket.request_headers.get("CF-Connecting-IP"),
                "country": socket.request_headers.get("CF-IPCountry"),
                "forwarded_for": socket.request_headers.get("X-Forwarded-For"),
                "origin": socket.request_headers.get("Origin"),
            }
        )
        async for message in socket:
            await socket.send(f"api:{message}")

    def close(self) -> None:
        async def shutdown() -> None:
            if self.server is not None:
                self.server.close()
                await self.server.wait_closed()

        asyncio.run_coroutine_threadsafe(shutdown(), self.loop).result(timeout=10)
        self.loop.call_soon_threadsafe(self.loop.stop)
        self.thread.join(timeout=10)
        self.loop.close()


class SpaceAppTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.http_server = ThreadingHTTPServer(("127.0.0.1", 0), _EchoHttpHandler)
        cls.http_server.daemon_threads = True
        cls.http_thread = threading.Thread(target=cls.http_server.serve_forever, daemon=True)
        cls.http_thread.start()
        cls.http_url = f"http://127.0.0.1:{cls.http_server.server_port}"
        cls.websocket_server = _WebSocketEchoServer()
        cls.application = create_app(start_backend=False, backend_url=cls.http_url)
        cls.client = TestClient(cls.application, client=("10.0.0.2", 4321))
        cls.client.__enter__()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.client.__exit__(None, None, None)
        cls.http_server.shutdown()
        cls.http_server.server_close()
        cls.http_thread.join(timeout=10)
        cls.websocket_server.close()

    def test_trusts_only_a_public_address_from_an_internal_hf_proxy(self) -> None:
        self.assertEqual(
            _trusted_client_ip("10.0.0.2", "203.0.113.8, 1.1.1.1"),
            "1.1.1.1",
        )
        self.assertIsNone(_trusted_client_ip("1.2.3.4", "8.8.8.8"))
        self.assertIsNone(_trusted_client_ip("10.0.0.2", "not-an-ip, 192.168.1.2"))
        self.assertEqual(
            _trusted_client_ip("fd00::2", "2001:db8::1, 2606:4700:4700::1111"),
            "2606:4700:4700::1111",
        )

    def test_http_proxy_preserves_api_response_and_sanitizes_client_ip_headers(self) -> None:
        response = self.client.post(
            "/api/v1/proxy-check?mode=test",
            content=b"hello through the proxy",
            headers={
                "Origin": "https://quiz.example.com",
                "X-Forwarded-For": "203.0.113.20, 1.1.1.1",
                "CF-Connecting-IP": "6.6.6.6",
                "CF-IPCountry": "UZ",
                "CF-IPCity": "Tashkent",
                "CF-Latitude": "41.3111",
                "X-Real-IP": "7.7.7.7",
                "True-Client-IP": "8.8.8.8",
                "Connection": "X-Drop-Me",
                "X-Drop-Me": "should-not-reach-the-api",
            },
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.headers.get("x-backend"), "quizblast-test")
        self.assertEqual(response.headers.get("set-cookie"), "session=preserved; HttpOnly; Path=/")
        self.assertEqual(
            response.json(),
            {
                "method": "POST",
                "path": "/api/v1/proxy-check?mode=test",
                "body": "hello through the proxy",
                "client_ip": "1.1.1.1",
                "country": None,
                "forwarded_for": None,
                "spoofed_header": None,
                "origin": "https://quiz.example.com",
            },
        )

    def test_gradio_ui_and_socket_io_polling_route_are_available(self) -> None:
        page = self.client.get("/")
        response = self.client.get(
            "/socket.io/?EIO=4&transport=polling",
            headers={
                "Origin": "https://quiz.example.com",
                "X-Forwarded-For": "192.0.2.5, 1.1.1.1",
            },
        )

        self.assertEqual(page.status_code, 200)
        self.assertIn("QuizBlast API", page.text)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers.get("cache-control"), "no-store, no-transform")
        self.assertEqual(response.headers.get("x-accel-buffering"), "no")
        self.assertEqual(response.json()["path"], "/socket.io/?EIO=4&transport=polling")
        self.assertEqual(response.json()["client_ip"], "1.1.1.1")

    def test_hidden_gradio_event_registers_the_zero_gpu_probe(self) -> None:
        config_response = self.client.get("/config")
        self.assertEqual(config_response.status_code, 200)
        config = config_response.json()

        probe_components = [
            component
            for component in config["components"]
            if component["type"] == "button"
            and component["props"].get("value") == "ZeroGPU startup probe"
        ]
        self.assertEqual(len(probe_components), 1)
        probe = probe_components[0]
        self.assertFalse(probe["props"]["visible"])

        probe_outputs = [
            component
            for component in config["components"]
            if component["type"] == "textbox" and component["id"] != probe["id"]
        ]
        self.assertEqual(len(probe_outputs), 1)
        probe_output = probe_outputs[0]
        self.assertFalse(probe_output["props"]["visible"])

        probe_events = [
            dependency
            for dependency in config["dependencies"]
            if [probe["id"], "click"] in dependency["targets"]
        ]
        self.assertEqual(len(probe_events), 1)
        self.assertEqual(probe_events[0]["inputs"], [])
        self.assertEqual(probe_events[0]["outputs"], [probe_output["id"]])
        self.assertEqual(probe_events[0]["api_name"], "zero_gpu_probe")
        self.assertEqual(probe_events[0]["api_visibility"], "public")
        self.assertTrue(
            not zerogpu_mode_enabled() or hasattr(_zero_gpu_startup_probe, "zerogpu"),
            "On ZeroGPU, the registered Gradio event must retain its @spaces.GPU marker.",
        )

    def test_mount_disables_gradio_ssr_even_when_env_enables_it(self) -> None:
        with (
            patch.dict("os.environ", {"GRADIO_SSR_MODE": "true"}, clear=False),
            patch("gradio.routes.get_node_path", return_value="/usr/local/bin/node"),
            patch("gradio.routes.start_node_server") as start_node_server,
        ):
            mounted = create_app(start_backend=False, backend_url=self.http_url)

        start_node_server.assert_not_called()
        with TestClient(mounted) as client:
            self.assertEqual(client.get("/").status_code, 200)
            self.assertEqual(client.get("/config").status_code, 200)

    def test_explicit_startup_report_runs_once_and_disables_middleware_duplicate(self) -> None:
        application = FastAPI()
        application.add_middleware(ZeroGPUMiddleware, skip_zerogpu_startup=False)

        with (
            patch("spaces.zero.zerogpu_mode_enabled", return_value=True),
            patch("spaces.zero.startup") as startup,
        ):
            self.assertTrue(_report_zerogpu_startup(application))

        startup.assert_called_once_with()
        middleware = next(
            item for item in application.user_middleware if item.cls is ZeroGPUMiddleware
        )
        self.assertTrue(middleware.kwargs["skip_zerogpu_startup"])

    def test_explicit_startup_report_is_a_noop_off_zerogpu(self) -> None:
        with (
            patch("spaces.zero.zerogpu_mode_enabled", return_value=False),
            patch("spaces.zero.startup") as startup,
        ):
            self.assertFalse(_report_zerogpu_startup(FastAPI()))

        startup.assert_not_called()

    def test_socket_io_websocket_is_bidirectionally_proxied(self) -> None:
        assert self.websocket_server.port is not None
        previous_websocket_url = self.application.state.websocket_url
        self.application.state.websocket_url = f"ws://127.0.0.1:{self.websocket_server.port}"
        try:
            with self.client.websocket_connect(
                "/socket.io/?EIO=4&transport=websocket",
                headers={
                    "Origin": "https://quiz.example.com",
                    "X-Forwarded-For": "192.0.2.3, 1.1.1.1",
                    "CF-Connecting-IP": "6.6.6.6",
                    "CF-IPCountry": "UZ",
                },
            ) as socket:
                socket.send_text("engine.io-test")
                self.assertEqual(socket.receive_text(), "api:engine.io-test")
        finally:
            self.application.state.websocket_url = previous_websocket_url

        observed = self.websocket_server.observed_headers[-1]
        self.assertEqual(observed["client_ip"], "1.1.1.1")
        self.assertIsNone(observed["country"])
        self.assertIsNone(observed["forwarded_for"])
        self.assertEqual(observed["origin"], "https://quiz.example.com")

    def test_request_header_filter_does_not_trust_client_ip_headers(self) -> None:
        from starlette.requests import Request

        request = Request(
            {
                "type": "http",
                "asgi": {"version": "3.0"},
                "http_version": "1.1",
                "method": "GET",
                "scheme": "http",
                "path": "/api/v1/me",
                "raw_path": b"/api/v1/me",
                "query_string": b"",
                "headers": [
                    (b"cf-connecting-ip", b"6.6.6.6"),
                    (b"cf-ipcountry", b"UZ"),
                    (b"cf-ipcity", b"Tashkent"),
                    (b"x-forwarded-for", b"8.8.8.8"),
                    (b"x-real-ip", b"7.7.7.7"),
                    (b"true-client-ip", b"9.9.9.9"),
                    (b"x-forwarded-for", b"203.0.113.20, 1.1.1.1"),
                ],
                "client": ("10.0.0.2", 4321),
                "server": ("test", 80),
            }
        )
        names = [name.lower() for name, _ in _request_headers(request)]
        self.assertEqual(names.count(b"cf-connecting-ip"), 1)
        self.assertNotIn(b"cf-ipcountry", names)
        self.assertNotIn(b"cf-ipcity", names)
        self.assertNotIn(b"x-forwarded-for", names)
        self.assertNotIn(b"x-real-ip", names)
        self.assertNotIn(b"true-client-ip", names)


if __name__ == "__main__":
    unittest.main()
