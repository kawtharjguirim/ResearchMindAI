from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings, read from environment variables or a .env file."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "ResearchMind AI API"
    api_prefix: str = "/api/v1"
    environment: str = "development"

    # Database (SQLite for quick local dev, PostgreSQL in Docker / production)
    database_url: str = "sqlite:///./researchmind.db"

    # Supabase Auth
    supabase_url: str = ""
    # Legacy HS256 secret (Project Settings > API > JWT Secret). Leave empty if the
    # project uses asymmetric signing keys: tokens are then verified through JWKS.
    supabase_jwt_secret: str = ""
    supabase_jwt_audience: str = "authenticated"
    # Signs short-lived video playback links (<video> cannot send an Authorization header).
    # Falls back to supabase_jwt_secret, then to an insecure dev default, if left empty.
    media_token_secret: str = ""

    # Comma-separated list of allowed frontend origins
    cors_origins: str = "http://localhost:3000"

    # Neo4j (graphe de connaissances). Dans docker-compose, l'hôte est « neo4j ».
    neo4j_uri: str = "bolt://localhost:7687"
    neo4j_user: str = "neo4j"
    neo4j_password: str = "researchmind-neo4j"

    # Invitations par email (SMTP). Sans SMTP_HOST, l'invitation est créée sans email.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""           # adresse expéditrice (avec Gmail : celle du compte)
    smtp_starttls: bool = True    # port 587 : STARTTLS (par défaut)
    smtp_ssl: bool = False        # port 465 : SSL direct (mettre alors SMTP_STARTTLS=false et SMTP_SSL=true)
    # Adresse publique de l'application, pour le lien de l'email.
    app_public_url: str = "http://localhost:3000"

    # Stripe (abonnements). Clés de test (sk_test_...) pendant le développement.
    # Sans STRIPE_SECRET_KEY, les paiements sont désactivés et l'API répond 503.
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""  # whsec_... (stripe listen, ou Dashboard > Webhooks)
    stripe_price_researcher_monthly: str = ""  # price_... de chaque forfait et période
    stripe_price_researcher_yearly: str = ""
    stripe_price_lab_monthly: str = ""
    stripe_price_lab_yearly: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def supabase_jwks_url(self) -> str:
        return f"{self.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"


@lru_cache
def get_settings() -> Settings:
    return Settings()
