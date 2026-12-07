from supabase import Client, create_client

from backend.core.config import Settings, get_settings

settings: Settings = get_settings()

supabase_client: Client = create_client(
    settings.supabase_url,
    settings.supabase_secret_key.get_secret_value(),
)
