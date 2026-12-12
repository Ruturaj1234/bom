"""Application configuration loaded from environment variables."""
import os
from functools import lru_cache
from pydantic_settings import BaseSettings
from pydantic import field_validator


class Settings(BaseSettings):
    # Firebase
    firebase_service_account_path: str = "./firebase-service-account.json"
    firebase_project_id: str = ""
    firebase_web_api_key: str = ""

    # App
    secret_key: str = "dev-secret-change-in-production"
    environment: str = "development"
    cors_origins: str = "http://localhost:5173,http://localhost:3000"

    # AI
    llm_provider: str = "none"
    openai_api_key: str = ""
    anthropic_api_key: str = ""

    # ML
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"

    # Admin setup
    admin_email: str = ""
    admin_password: str = ""
    admin_display_name: str = "System Administrator"

    # Emulator
    use_firebase_emulator: bool = False
    firebase_auth_emulator_host: str = "localhost:9099"
    firestore_emulator_host: str = "localhost:8080"

    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_development(self) -> bool:
        return self.environment == "development"


@lru_cache()
def get_settings() -> Settings:
    return Settings()
