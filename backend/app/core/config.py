import os
from pathlib import Path


class Settings:
    app_name: str = "Sealbook · Encrypted Team Notebook"
    data_dir: Path = Path(os.getenv("DATA_DIR", "./data"))
    database_url: str = os.getenv("DATABASE_URL", "")
    static_dir: Path = Path(os.getenv("STATIC_DIR", str(Path(__file__).resolve().parents[2] / "static")))
    max_input_chars: int = int(os.getenv("MAX_INPUT_CHARS", str(500_000)))
    max_file_bytes: int = int(os.getenv("MAX_FILE_MB", "50")) * 1024 * 1024
    session_hours: int = int(os.getenv("SESSION_HOURS", "12"))
    allow_signup: bool = os.getenv("ALLOW_SIGNUP", "true").lower() in ("1", "true", "yes")
    cors_origins: list[str] = [o for o in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if o]

    def __init__(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        if not self.database_url:
            self.database_url = f"sqlite:///{self.data_dir / 'sanitizer.db'}"


settings = Settings()
