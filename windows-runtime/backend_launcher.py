from __future__ import annotations

import json
import os
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CONFIG_PATH = Path(os.environ.get("RUNTIME_CONFIG_PATH", ROOT / "backend.runtime.json")).resolve()
BACKEND_PROJECT = ROOT / "backend"


def load_config() -> dict:
    with CONFIG_PATH.open("r", encoding="utf-8-sig") as handle:
        return json.load(handle)


def ensure_runtime_dirs(config: dict) -> None:
    # Storage identity belongs to the stable configuration, never versioned code.
    root = CONFIG_PATH.parent
    (root / str(config.get("local_storage_dir", "./runtime-data/storage"))).mkdir(parents=True, exist_ok=True)
    database_url = str(config.get("database_url", "sqlite:///./runtime-data/app.db"))
    if database_url.startswith("sqlite:///"):
        raw = database_url[len("sqlite:///"):]
        if raw and raw != ":memory:":
            (root / raw).parent.mkdir(parents=True, exist_ok=True)


def watch_parent(server, stream) -> None:
    # No public shutdown endpoint, second process or forced timeout cancellation.
    stream.read()
    server.should_exit = True


def publish_ready(server, path: Path, stopped: threading.Event) -> None:
    while not stopped.wait(0.025):
        if server.started and not server.should_exit:
            path.write_text(str(os.getpid()), encoding="ascii")
            return


def main() -> int:
    config = load_config()
    ensure_runtime_dirs(config)
    os.environ["RUNTIME_CONFIG_PATH"] = str(CONFIG_PATH)
    if str(config.get("openai_api_key", "")).strip():
        os.environ["OPENAI_API_KEY"] = str(config["openai_api_key"]).strip()
    sys.path.insert(0, str(BACKEND_PROJECT))
    os.chdir(CONFIG_PATH.parent)
    import uvicorn
    managed = os.environ.get("NOTIVA_MANAGED_READY")
    if managed and config.get("task_always_eager") is not True:
        raise RuntimeError("Managed desktop requires eager jobs; close external workers before updating")
    server = uvicorn.Server(uvicorn.Config("app.main:app", host=config.get("host", "127.0.0.1"),
        port=int(config.get("port", 8765)), timeout_graceful_shutdown=None))
    stopped = threading.Event()
    if managed:
        threading.Thread(target=watch_parent, args=(server, sys.stdin.buffer), daemon=True).start()
        threading.Thread(target=publish_ready, args=(server, Path(managed), stopped), daemon=True).start()
    try:
        server.run()
        return 0 if server.started else 1
    finally:
        stopped.set()
        if managed:
            Path(managed).unlink(missing_ok=True)


if __name__ == "__main__":
    raise SystemExit(main())
