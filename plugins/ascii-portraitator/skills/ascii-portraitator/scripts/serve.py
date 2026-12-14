"""Serve ASCII Portraitator and optional person masking on the local device."""
import argparse
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
from io import BytesIO
import json
from pathlib import Path
import secrets
from tempfile import NamedTemporaryFile
import threading
from urllib.parse import urlsplit

from PIL import Image

from matte import person_mask

ROOT = Path(__file__).resolve().parents[1]
LOCAL_CONFIG = ROOT.parent / ".ascii-portraitator-local.js"
LOCAL_HEADER = "X-Portraitator-Key"
LOCAL_ALIAS = "ascii-portraitator.localhost"
API_METHODS = {"/api/masking": "GET", "/api/person-mask": "POST"}
MODEL = "isnet-general-use"
MAX_UPLOAD = 8 * 1024 * 1024
MAX_SIDE = 960
INFERENCE = threading.Lock()


class PortraitRequest(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_data(self, data, content_type, status=HTTPStatus.OK):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if self.headers.get("Origin") == "null":
            self.send_header("Access-Control-Allow-Origin", "null")
            self.send_header("Vary", "Origin")
        self.end_headers()
        self.wfile.write(data)

    def local_host(self):
        port = self.server.server_port
        return self.headers.get("Host") in {f"127.0.0.1:{port}", f"localhost:{port}", LOCAL_ALIAS, f"{LOCAL_ALIAS}:8787"}

    def authorized(self):
        origin = self.headers.get("Origin")
        if origin == "null":
            # Other opaque documents also send Origin: null. Only the local script has the key.
            supplied = self.headers.get(LOCAL_HEADER, "").encode("latin-1")
            return self.server.editor_key and secrets.compare_digest(supplied, self.server.editor_key.encode("ascii"))
        return self.headers.get("Sec-Fetch-Site") != "cross-site" and origin in {
            None, f"http://{self.headers.get('Host')}",
        }

    def do_OPTIONS(self):
        method = API_METHODS.get(urlsplit(self.path).path)
        if not (self.local_host() and self.server.editor_key and method
                and self.headers.get("Origin") == "null"
                and self.headers.get("Access-Control-Request-Method") == method):
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Access-Control-Allow-Origin", "null")
        self.send_header("Access-Control-Allow-Methods", method)
        self.send_header("Access-Control-Allow-Headers", f"Content-Type, {LOCAL_HEADER}")
        self.send_header("Vary", "Origin, Access-Control-Request-Method")
        self.end_headers()

    def do_GET(self):
        if not self.local_host():
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        path = urlsplit(self.path).path
        if path == "/":
            self.send_response(HTTPStatus.FOUND)
            self.send_header("Location", "/assets/renderer.html")
            self.end_headers()
        elif path == "/api/masking":
            if not self.authorized():
                self.send_error(HTTPStatus.FORBIDDEN)
                return
            config = {"app": "ascii-portraitator", "person": importlib.util.find_spec("rembg") is not None}
            if self.headers.get("Origin") == "null":
                try:
                    config["palettes"] = json.loads((ROOT / "palettes.yaml").read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    pass
            self.send_data(json.dumps(config).encode("utf-8"), "application/json")
        else:
            super().do_GET()

    def do_POST(self):
        if urlsplit(self.path).path != "/api/person-mask":
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        if not self.local_host() or not self.authorized():
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        if self.headers.get_content_type() != "image/png":
            self.send_error(HTTPStatus.UNSUPPORTED_MEDIA_TYPE)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if not 0 < length <= MAX_UPLOAD:
            self.send_error(HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            return
        try:
            with Image.open(BytesIO(self.rfile.read(length)), formats=("PNG",)) as photo:
                if max(photo.size) > MAX_SIDE:
                    raise ValueError("The mask sample is too large.")
                with INFERENCE:
                    matte = person_mask(photo, MODEL)
            output = BytesIO()
            matte.save(output, format="PNG")
            self.send_data(output.getvalue(), "image/png")
        except (OSError, ValueError):
            self.send_data(b"Person detection could not open this image or load its model.",
                           "text/plain", HTTPStatus.UNPROCESSABLE_ENTITY)
        except Exception as error:
            self.log_error("Person masking failed (%s)", type(error).__name__)
            self.send_data(b"Person detection could not run. Check the local server and model installation.",
                           "text/plain", HTTPStatus.SERVICE_UNAVAILABLE)


def connect_standalone_editor(port):
    """Write a private per-process connection outside the HTTP document root."""
    key = secrets.token_urlsafe(32)
    config = json.dumps({"origin": f"http://127.0.0.1:{port}", "key": key})
    temporary = None
    try:
        with NamedTemporaryFile("w", dir=LOCAL_CONFIG.parent, encoding="utf-8", delete=False) as file:
            temporary = Path(file.name)
            file.write(f"globalThis.PortraitatorLocalService = {config};\n")
        temporary.replace(LOCAL_CONFIG)
    except OSError:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
        print("The standalone editor connection could not be written. The localhost editor is available.", flush=True)
        return None
    return key


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), PortraitRequest) as server:
        server.editor_key = connect_standalone_editor(server.server_port)
        print(f"ASCII Portraitator is ready at http://127.0.0.1:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
