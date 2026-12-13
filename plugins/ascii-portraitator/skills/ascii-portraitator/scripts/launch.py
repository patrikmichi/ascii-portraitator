"""Start the local Portraitator helper and open the editor in your default browser."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from urllib.request import build_opener, ProxyHandler
import venv
import webbrowser

SKILL = Path(__file__).resolve().parents[1]
APP = "ascii-portraitator"
LOOPBACK = build_opener(ProxyHandler({}))


def default_environment():
    if sys.platform == "win32":
        cache = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
    elif sys.platform == "darwin":
        cache = Path.home() / "Library" / "Caches"
    else:
        cache = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache"))
    return cache / APP / f"python-{sys.version_info.major}.{sys.version_info.minor}"


def install_runtime():
    if sys.version_info[:2] not in {(3, 12), (3, 13)}:
        raise RuntimeError("The launcher needs Python 3.12 or 3.13.")

    environment = default_environment()
    python = environment / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
    requirements = [SKILL / "requirements.txt", SKILL / "requirements-masking.txt"]
    fingerprint = hashlib.sha256(b"\0".join(path.read_bytes() for path in requirements)).hexdigest()
    marker = environment / "portraitator-requirements"
    if python.is_file() and marker.is_file() and marker.read_text(encoding="ascii").strip() == fingerprint:
        return python

    print("Setting up automatic masking. The first launch installs the Python dependencies.", flush=True)
    if not python.is_file():
        venv.EnvBuilder(with_pip=True).create(environment)
    subprocess.run([str(python), "-m", "pip", "install", "-r", str(requirements[1])], check=True)
    marker.write_text(fingerprint, encoding="ascii")
    return python


def helper_running(url):
    try:
        with LOOPBACK.open(url + "api/masking", timeout=1) as response:
            state = json.load(response)
            return isinstance(state, dict) and state.get("app") == APP and state.get("person") is True
    except (OSError, ValueError):
        return False


def open_editor(url, open_browser):
    print(f"ASCII Portraitator is ready at {url}", flush=True)
    if open_browser:
        webbrowser.open(url)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true", help="start the helper without opening a browser tab")
    parser.add_argument("--python", type=Path, help="use a Python executable with the masking dependencies installed")
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535:
        parser.error("--port must be 1024–65535")
    url = f"http://127.0.0.1:{args.port}/"
    try:
        if helper_running(url):
            open_editor(url, not args.no_browser)
            return
        python = args.python.absolute() if args.python else install_runtime()
        with subprocess.Popen([str(python), str(SKILL / "scripts" / "serve.py"), "--port", str(args.port)], cwd=SKILL) as helper:
            try:
                for _ in range(40):
                    if helper_running(url):
                        open_editor(url, not args.no_browser)
                        print("Keep this window open while you use automatic masking.", flush=True)
                        helper.wait()
                        return
                    if helper.poll() is not None:
                        break
                    time.sleep(.25)
                raise RuntimeError(f"The masking helper could not start on port {args.port}.")
            finally:
                if helper.poll() is None:
                    helper.terminate()
    except KeyboardInterrupt:
        return
    except (OSError, RuntimeError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Could not launch ASCII Portraitator: {error}\n")


if __name__ == "__main__":
    main()
