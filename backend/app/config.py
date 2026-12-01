import os
from dataclasses import dataclass
from dataclasses import field
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import dotenv_values


@dataclass(frozen=True)
class Settings:
    cors_origins: tuple[str, ...]
    database_url: str = field(repr=False)
    llm_key: str = field(repr=False)
    llm_base: str
    llm_model: str
    embedding_revision: str
    pdf_browser: str


def load_settings() -> Settings:
    env_file = Path(__file__).resolve().parents[1] / ".env"
    values = {**dotenv_values(env_file), **os.environ}
    raw = values.get("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    origins = tuple(item.strip() for item in (raw or "").split(",") if item.strip())
    for origin in origins:
        url = urlsplit(origin)
        if (url.scheme not in {"http", "https"} or not url.hostname
                or url.username is not None or "*" in origin
                or origin != f"{url.scheme}://{url.netloc}"
                or any(char.isspace() for char in origin)):
            raise ValueError("CORS_ORIGINS must contain explicit HTTP(S) origins")
        # Accessing port validates the numeric value and range.
        _ = url.port
    return Settings(origins, values.get("DATABASE_URL") or "", values.get("LLM_API_KEY") or "",
                    values.get("LLM_BASE_URL") or "https://api.openai.com/v1",
                    values.get("LLM_MODEL") or "", values.get("EMBEDDING_REVISION") or "",
                    values.get("PDF_BROWSER") or "")
