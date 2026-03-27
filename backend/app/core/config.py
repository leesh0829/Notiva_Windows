import json
import os
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parents[2]
_RUNTIME_CONFIG_ENV = "RUNTIME_CONFIG_PATH"


def _runtime_config_candidate() -> Path | None:
    configured = os.environ.get(_RUNTIME_CONFIG_ENV, "").strip()
    if configured:
        candidate = Path(configured)
        if not candidate.is_absolute():
            candidate = Path.cwd() / candidate
        if candidate.exists():
            return candidate.resolve()

    fallback = Path.cwd() / "backend.runtime.json"
    if fallback.exists():
        return fallback.resolve()

    return None


def _load_runtime_payload() -> tuple[dict, Path | None]:
    runtime_path = _runtime_config_candidate()
    if not runtime_path:
        return {}, None

    payload = json.loads(runtime_path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError("Runtime config JSON must be an object")
    payload["runtime_config_path"] = str(runtime_path)
    return payload, runtime_path


class Settings(BaseSettings):
    app_name: str = "Meeting AI API"
    app_env: str = "dev"
    runtime_config_path: str | None = None

    database_url: str = "sqlite:///./app.db"
    redis_url: str = "redis://localhost:6379/0"
    task_always_eager: bool = True

    s3_endpoint_url: str | None = None
    s3_access_key: str | None = None
    s3_secret_key: str | None = None
    s3_bucket: str = "recordings"
    s3_region: str = "us-east-1"
    local_storage_dir: str = ".local_s3"

    openai_api_key: str | None = None
    openai_stt_model: str = "gpt-4o-mini-transcribe"
    openai_stt_language: str | None = "ko"
    openai_stt_prompt: str = (
        "This audio is primarily Korean meeting speech. Transcribe faithfully in Korean. "
        "Preserve technical terms, English acronyms, filler words, and sentence endings. "
        "Do not summarize or omit meaningful speech."
    )
    openai_stt_chunk_seconds: int = 420
    openai_stt_prompt_tail_chars: int = 800
    openai_chat_model: str = "gpt-4.1-mini"
    openai_embed_model: str = "text-embedding-3-small"
    openai_timeout_sec: float = 60.0

    jwt_secret_key: str = "change-me-in-production"
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 60 * 24 * 7
    enable_dev_auth_routes: bool = True

    embedding_dim: int = 1536
    rag_top_k: int = 4
    chunk_max_chars: int = 800
    chunk_overlap_chars: int = 120
    qa_max_context_chars: int = 2800
    qa_history_turns: int = 3
    qa_history_chars_per_turn: int = 280
    summary_map_chunk_chars: int = 1800
    summary_map_max_chunks: int = 60
    trash_retention_days: int = 7

    token_budget_total: int = 2_000_000
    monthly_budget_usd: float = 5.0
    price_chat_input_per_1m: float = 0.4
    price_chat_output_per_1m: float = 1.6
    price_embedding_per_1m: float = 0.02
    price_stt_per_minute: float = 0.006

    cors_origins: str = "*"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    @property
    def s3_enabled(self) -> bool:
        return bool(
            self.s3_endpoint_url and self.s3_access_key and self.s3_secret_key
        )

    @property
    def runtime_root_dir(self) -> Path:
        if self.runtime_config_path:
            return Path(self.runtime_config_path).resolve().parent
        return _BACKEND_DIR

    def resolve_runtime_path(self, raw_path: str) -> Path:
        path = Path(raw_path)
        if path.is_absolute():
            return path
        return (self.runtime_root_dir / path).resolve()


@lru_cache
def get_settings() -> Settings:
    runtime_payload, _ = _load_runtime_payload()
    return Settings(**runtime_payload)


settings = get_settings()
