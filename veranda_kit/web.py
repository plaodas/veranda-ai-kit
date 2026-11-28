"""Loopback-only interface for the local experiment library."""

import csv
import hmac
import io
import json
import logging
import secrets
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit


STATIC = Path(__file__).with_name("static")
FILES = {"/": ("index.html", "text/html; charset=utf-8"), "/style.css": ("style.css", "text/css"),
         "/app.js": ("app.js", "text/javascript"), "/veranda.png": ("veranda.png", "image/png")}


class Server(ThreadingHTTPServer):
    def __init__(self, library, port=0):
        super().__init__(("127.0.0.1", port), Handler)
        self.library = library
        self.token = secrets.token_urlsafe(32)
        self.host = f"127.0.0.1:{self.server_port}"
        self.url = f"http://{self.host}"


class Handler(BaseHTTPRequestHandler):
    def reply(self, body, status=200, content_type="application/json; charset=utf-8", filename=None):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'")
        self.send_header("Referrer-Policy", "no-referrer")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, *_):
        pass

    def authenticated(self, token):
        return isinstance(token, str) and hmac.compare_digest(self.server.token.encode(), token.encode())

    def do_GET(self):
        if self.headers.get("Host") != self.server.host:
            self.reply({"error": "ランチャーが表示したアドレスで開いてください。"}, 403)
            return
        url = urlsplit(self.path)
        if url.path in FILES:
            filename, mime = FILES[url.path]
            body = (STATIC / filename).read_bytes()
            if url.path == "/":
                body = body.replace(b"__SESSION_TOKEN__", self.server.token.encode())
            self.reply(body, content_type=mime)
            return
        if not self.authenticated(self.headers.get("X-Veranda-Session")):
            self.reply({"error": "ブラウザでベランダを開き直してください。"}, 403)
            return
        self.dispatch(url, None)

    def do_POST(self):
        if self.headers.get("Host") != self.server.host or self.headers.get("Origin") != self.server.url:
            self.reply({"error": "ベランダからもう一度操作してください。"}, 403)
            return
        url = urlsplit(self.path)
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 1_200_000:
                raise ValueError("リクエストの大きさを確認してください。")
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError("設定の形式を確認してください。")
        except (ValueError, UnicodeError) as error:
            self.reply({"error": str(error)}, 400)
            return
        if not self.authenticated(self.headers.get("X-Veranda-Session") or
                                  (body.get("token") if url.path == "/api/pulse" else None)):
            self.reply({"error": "ブラウザでベランダを開き直してください。"}, 403)
            return
        self.dispatch(url, body)

    def dispatch(self, url, body):
        try:
            payload = self.route(url, body)
            if isinstance(payload, tuple):
                self.reply(payload[0], content_type=payload[1], filename=payload[2])
            else:
                self.reply(payload)
        except (ValueError, KeyError, TypeError) as error:
            self.reply({"error": str(error)}, 400)
        except Exception:
            logging.exception("Could not complete local request")
            self.reply({"error": "処理を完了できませんでした。保存場所と空き容量を確認してください。"}, 500)

    def route(self, url, body):
        from .library import DEFAULT, LABELS, LIMITS
        lib = self.server.library
        parts = url.path.strip("/").split("/")
        if parts[0] != "api":
            raise ValueError("ページが見つかりません。")
        if body is None:
            if parts == ["api", "home"]:
                return {"runs": lib.list(), "bookmarks": lib.bookmarks(), "reviews": lib.reviews(),
                        "path": str(lib.root)}
            if parts == ["api", "defaults"]:
                return {"config": DEFAULT, "labels": LABELS, "limits": LIMITS}
            if len(parts) == 3 and parts[1] == "runs":
                return lib.detail(parts[2])
            if len(parts) == 3 and parts[1] == "review":
                return lib.review(parts[2])
            if len(parts) == 3 and parts[1] == "export":
                query = parse_qs(url.query)
                record = lib.export(parts[2], query.get("text") == ["1"])
                if query.get("format") == ["csv"]:
                    return point_csv(record), "text/csv; charset=utf-8", f"veranda-{parts[2][:8]}.csv"
                return (json.dumps(record, ensure_ascii=False, indent=2).encode(),
                        "application/json; charset=utf-8", f"veranda-{parts[2][:8]}.json")
        else:
            if parts == ["api", "runs"]:
                return {"id": lib.create(body)}
            if parts == ["api", "bookmark"]:
                return {"id": lib.bookmark(body)}
            if parts == ["api", "journal"]:
                lib.journal(body)
                return {"ok": True}
            if parts == ["api", "pulse"]:
                lib.pulse(body.get("run_id"), body.get("owner"), body.get("leaving", False))
                return {"ok": True}
            if parts == ["api", "comparison"]:
                return {"items": [{"point": item["point"], "name": item["run"]["name"],
                                   "config": item["run"]["config"], "data": item["run"]["data"]}
                                  for item in lib.compare(body.get("entries", []))]}
            if parts == ["api", "review"]:
                return {"id": lib.begin_review(body.get("entries", []))}
            if len(parts) == 3 and parts[1] == "review":
                return lib.review(parts[2], body)
            if len(parts) == 4 and parts[1] == "runs":
                run, action = parts[2:]
                if action == "name":
                    lib.rename(run, body.get("name", ""))
                elif action == "start":
                    owner = body.get("owner")
                    if not isinstance(owner, str) or len(owner) != 36:
                        raise ValueError("ブラウザを開き直してから開始してください。")
                    lib.start(run, keep_running=body.get("keep_running") is True, owner=owner)
                elif action == "stop":
                    lib.stop(run)
                elif action == "duplicate":
                    return {"id": lib.duplicate(run, body)}
                elif action == "child":
                    return {"id": lib.create(body, parent=run, parent_step=body.get("step"))}
                else:
                    raise ValueError("操作が見つかりません。")
                return {"ok": True}
        raise ValueError("操作が見つかりません。")


def point_csv(record):
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(("step", "train_loss", "validation_loss", "validation_known_loss", "targets",
                     "unknown", "checkpoint_sha256"))
    for point in record["run"]["points"]:
        train, validation = (point["metrics"][field] for field in ("train", "validation"))
        writer.writerow((point["step"], train["loss"], validation["loss"], validation["known_loss"],
                         validation["targets"], validation["unknown"], point["sha256"]))
    return buffer.getvalue().encode("utf-8-sig")


def serve(library, port=0, open_browser=True):
    with Server(library, port) as server:
        print(f"{server.url}/", flush=True)
        if open_browser:
            threading.Thread(target=webbrowser.open, args=(server.url,), daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            library.shutdown()
