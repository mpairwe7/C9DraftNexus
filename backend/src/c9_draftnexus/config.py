from pathlib import Path

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_ROOT.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="C9_",
        env_file=(".env", str(REPO_ROOT / ".env"), str(REPO_ROOT / ".env.local")),
        extra="ignore",
    )

    grid_api_key: str | None = None
    grid_central_url: str = "https://api-op.grid.gg/central-data/graphql"
    grid_series_state_url: str = "https://api-op.grid.gg/live-data-feed/series-state/graphql"
    database_url: str | None = Field(
        default=None,
        validation_alias=AliasChoices("C9_DATABASE_URL", "DATABASE_URL"),
    )
    data_dir: Path = BACKEND_ROOT / "data"
    raw_dir: Path = BACKEND_ROOT / "data" / "raw"
    aggregates_dir: Path = BACKEND_ROOT / "data" / "aggregates"
    demo_mode: bool = True
    cors_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    ]


settings = Settings()
