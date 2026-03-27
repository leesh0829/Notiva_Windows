from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parent
CONFIG_PATH = ROOT / "backend.runtime.json"
BACKEND_PROJECT = ROOT / "backend"
VENV_PYTHON = ROOT / ".venv" / "Scripts" / "python.exe"


def load_config() -> dict:
    with CONFIG_PATH.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def ensure_runtime_dirs(config: dict) -> None:
    storage_dir = ROOT / str(config.get("local_storage_dir", "./runtime-data/storage"))
    storage_dir.mkdir(parents=True, exist_ok=True)

    database_url = str(config.get("database_url", "sqlite:///./runtime-data/app.db"))
    sqlite_prefix = "sqlite:///"
    if database_url.startswith(sqlite_prefix):
        raw_path = database_url[len(sqlite_prefix) :]
        if raw_path and raw_path != ":memory:":
            db_path = ROOT / raw_path
            db_path.parent.mkdir(parents=True, exist_ok=True)


def build_env(config: dict) -> dict[str, str]:
    env = os.environ.copy()
    env["RUNTIME_CONFIG_PATH"] = str(CONFIG_PATH)
    if str(config.get("openai_api_key", "")).strip():
        env["OPENAI_API_KEY"] = str(config["openai_api_key"]).strip()
    return env


def main() -> int:
    config = load_config()
    ensure_runtime_dirs(config)
    env = build_env(config)
    host = config.get("host", "127.0.0.1")
    port = str(config.get("port", 8765))
    python_exe = str(VENV_PYTHON if VENV_PYTHON.exists() else Path(sys.executable))

    command = [
        python_exe,
        "-m",
        "uvicorn",
        "app.main:app",
        "--host",
        host,
        "--port",
        port,
    ]

    process = subprocess.Popen(command, cwd=BACKEND_PROJECT, env=env)
    return process.wait()


if __name__ == "__main__":
    raise SystemExit(main())
