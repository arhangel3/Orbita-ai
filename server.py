"""Orbita AI — сервер: статика + прокси к LLM API.

Запуск:
    python server.py
    PORT=8080 python server.py

По умолчанию подключается Pollinations AI (полностью бесплатный, без ключей).
Можно переключить на любой OpenAI-совместимый API через переменные окружения.
"""
from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"

DEFAULT_BASE_URL = "https://text.pollinations.ai/openai"
DEFAULT_MODEL = "openai-fast"
MAX_BODY = 2 * 1024 * 1024
UPSTREAM_TIMEOUT = 180

MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".txt": "text/plain; charset=utf-8",
    ".xml": "application/xml; charset=utf-8",
    ".woff2": "font/woff2",
}

# Бесплатные модели Pollinations
POLLINATIONS_MODELS = [
    "openai-fast",      # GPT-OSS 20B (по умолчанию)
    "mistral",          # Mistral 7B
    "llama",            # Llama 3.3 70B
    "qwen-coder",       # Qwen 2.5 Coder 32B
    "deepseek",         # DeepSeek V3
    "gpt-4o-mini",      # GPT-4o Mini
    "sonnet",           # Claude Sonnet
    "gemini-pro",       # Gemini 1.5 Pro
    "google-advanced",  # Gemini 2.5 Pro
]

# API с ключами (через .env)
API_PROVIDERS = [
    ("OPENROUTER_API_KEY", "https://openrouter.ai/api/v1"),
    ("OPENAI_API_KEY", "https://api.openai.com/v1"),
    ("GROQ_API_KEY", "https://api.groq.com/openai/v1"),
]


def _find_key() -> tuple[str, str] | None:
    """Находит первый заданный ключ и соответствующий base_url."""
    for env_key, base_url in API_PROVIDERS:
        value = os.environ.get(env_key, "").strip()
        if value:
            return (value, base_url)
    return None


class Handler(BaseHTTPRequestHandler):
    server_version = "OrbitaAI/1.0"

    def log_message(self, fmt: str, *args) -> None:
        sys.stderr.write("[orbita-ai] " + (fmt % args) + "\n")

    def _send_json(self, status: int, payload: dict) -> None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _read_body(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        if length > MAX_BODY:
            raise ValueError("Слишком большой запрос")
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    # -------------------------------------------------------------------- GET
    def do_GET(self) -> None:
        path = unquote(urlparse(self.path).path)

        if path == "/api/config":
            key_info = _find_key()
            self._send_json(200, {
                "provider": "pollinations" if not key_info else "custom",
                "baseUrl": key_info[1] if key_info else DEFAULT_BASE_URL,
                "defaultModel": "gpt-4o-mini" if key_info else DEFAULT_MODEL,
                "models": POLLINATIONS_MODELS,
            })
            return

        if path == "/healthz":
            self._send_json(200, {"ok": True})
            return

        if path in ("/", ""):
            path = "/index.html"

        target = (PUBLIC / path.lstrip("/")).resolve()
        try:
            target.relative_to(PUBLIC.resolve())
        except ValueError:
            self._send_json(403, {"error": "forbidden"})
            return

        if target.is_dir():
            target = target / "index.html"

        if not target.is_file():
            fallback = PUBLIC / "index.html"
            if "." not in Path(path).name and fallback.is_file():
                target = fallback
            else:
                self._send_json(404, {"error": "not found"})
                return

        data = target.read_bytes()
        ext = target.suffix.lower()
        self.send_response(200)
        self.send_header("Content-Type", MIME.get(ext, "application/octet-stream"))
        self.send_header("Content-Length", str(len(data)))
        if ext in (".svg", ".png", ".jpg", ".jpeg", ".webp", ".ico", ".woff2"):
            self.send_header("Cache-Control", "public, max-age=86400")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    # ------------------------------------------------------------------- POST
    def do_POST(self) -> None:
        path = urlparse(self.path).path
        if path != "/api/chat":
            self._send_json(404, {"error": "not found"})
            return

        try:
            body = self._read_body()
        except ValueError as exc:
            self._send_json(413, {"error": str(exc)})
            return
        except json.JSONDecodeError:
            self._send_json(400, {"error": "Некорректный JSON"})
            return

        messages = body.get("messages")
        if not isinstance(messages, list) or not messages:
            self._send_json(400, {"error": "Нужен непустой список messages"})
            return

        base_url = (body.get("baseUrl") or DEFAULT_BASE_URL).strip().rstrip("/")
        model = (body.get("model") or DEFAULT_MODEL).strip()

        # Определяем провайдера
        key = ""
        is_custom = bool(re.search(r"^https?://(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)", base_url))
        if not is_custom:
            # Проверяем, не Pollinations ли
            is_pollinations = "pollinations" in base_url
            if not is_pollinations:
                # Нужно проверить API-ключ
                key_info = _find_key()
                if not key_info:
                    self._send_json(401, {
                        "error": "Для этого API нужен ключ. Оставьте адрес по умолчанию — Pollinations AI бесплатный и без ключей.",
                        "code": "no_key",
                    })
                    return
                key = key_info[0]

        request = urllib.request.Request(
            base_url + "/chat/completions",
            data=json.dumps({
                "model": model,
                "messages": messages,
                "stream": True,
                "temperature": float(body.get("temperature", 0.7)),
            }, ensure_ascii=False).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Accept": "text/event-stream",
                "User-Agent": "OrbitaAI/1.0",
                **({"Authorization": f"Bearer {key}"} if key else {}),
            },
            method="POST",
        )

        try:
            upstream = urllib.request.urlopen(request, timeout=UPSTREAM_TIMEOUT)
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")[:1500]
            try:
                detail = json.loads(detail).get("error", {}).get("message", detail)
            except (ValueError, AttributeError):
                pass
            self._send_json(exc.code, {"error": str(detail)})
            return
        except (urllib.error.URLError, TimeoutError) as exc:
            self._send_json(502, {"error": f"Провайдер недоступен: {exc}"})
            return

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Accel-Buffering", "no")
        self.end_headers()

        try:
            with upstream:
                while True:
                    chunk = upstream.read(2048)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass


def main() -> None:
    port = int(os.environ.get("PORT", "8080"))
    host = os.environ.get("HOST", "0.0.0.0")
    httpd = ThreadingHTTPServer((host, port), Handler)
    print(f"Orbita AI запущена: http://localhost:{port}")
    print(f"Провайдер: Pollinations AI (бесплатно, без ключей)")
    print(f"Модель: {DEFAULT_MODEL}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nОстановлено.")


if __name__ == "__main__":
    main()
