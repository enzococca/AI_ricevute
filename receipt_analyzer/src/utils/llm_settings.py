"""Scelta del servizio che legge gli scontrini (API compatibile OpenAI).

Le impostazioni stanno in llm_settings.json nella cartella dati, le chiavi in file
separati (api_key.txt per OpenAI, api_key_<fornitore>.txt per gli altri).
"""

import json
import os
import re
from dataclasses import dataclass
from typing import Optional

from .config import CONFIG_DIR, OPENAI_KEY_FILE

PROVIDERS = {
    "gemini": {
        "label": "Google Gemini (gratuito)",
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai/",
        "model": "gemini-flash-lite-latest",
        "needs_key": True,
        "key_hint": "AIza...",
        "key_url": "https://aistudio.google.com/apikey",
        "env": "GEMINI_API_KEY",
    },
    "openai": {
        "label": "OpenAI",
        "base_url": None,
        "model": "gpt-4o",
        "needs_key": True,
        "key_hint": "sk-...",
        "key_url": "https://platform.openai.com/api-keys",
        "env": "OPENAI_API_KEY",
    },
    "openrouter": {
        "label": "OpenRouter (modelli open)",
        "base_url": "https://openrouter.ai/api/v1",
        "model": "qwen/qwen2.5-vl-72b-instruct:free",
        "needs_key": True,
        "key_hint": "sk-or-...",
        "key_url": "https://openrouter.ai/keys",
        "env": "OPENROUTER_API_KEY",
    },
    "ollama": {
        "label": "Ollama (locale)",
        "base_url": "",
        "model": "qwen2.5vl",
        "needs_key": False,
        "key_hint": "",
        "key_url": None,
        "env": None,
    },
    "custom": {
        "label": "Altro (compatibile OpenAI)",
        "base_url": "",
        "model": "",
        "needs_key": False,
        "key_hint": "chiave (se richiesta)",
        "key_url": None,
        "env": None,
    },
}

PROVIDER_ORDER = ["gemini", "openai", "openrouter", "ollama", "custom"]
DEFAULT_PROVIDER = "gemini"


@dataclass
class LlmConfig:
    provider: str
    label: str
    base_url: Optional[str]
    model: str
    api_key: Optional[str]

    @property
    def client_key(self) -> str:
        """L'SDK OpenAI vuole sempre una chiave, anche per servizi che non la usano."""
        return self.api_key or "ollama"

    @property
    def max_tokens(self) -> int:
        # i modelli che "ragionano" (Gemini) consumano token prima della risposta
        return 1000 if self.provider == "openai" else 4096


def _settings_file() -> str:
    return os.path.join(CONFIG_DIR, "llm_settings.json")


def _key_file(provider: str) -> str:
    return OPENAI_KEY_FILE if provider == "openai" else os.path.join(CONFIG_DIR, f"api_key_{provider}.txt")


def _legacy_openai_key() -> Optional[str]:
    from .api_keys import find_openai_key
    return find_openai_key()


def _read(path: str) -> Optional[str]:
    try:
        with open(path, "r", encoding="utf-8") as f:
            return f.read().strip() or None
    except OSError:
        return None


def find_key(provider: str) -> Optional[str]:
    env = PROVIDERS[provider]["env"]
    if env and os.environ.get(env, "").strip():
        return os.environ[env].strip()
    key = _read(_key_file(provider))
    if not key and provider == "openai":
        key = _legacy_openai_key()
    return key


def save_key(provider: str, key: str) -> None:
    path = _key_file(provider)
    key = key.strip()
    if not key:
        if os.path.exists(path):
            os.remove(path)
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(key)
    os.chmod(path, 0o600)


def load_settings() -> dict:
    try:
        with open(_settings_file(), "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_settings(provider: str, model: str = "", url: str = "") -> None:
    data = load_settings()
    data["provider"] = provider
    data.setdefault("models", {})[provider] = model.strip()
    data.setdefault("urls", {})[provider] = url.strip()
    os.makedirs(CONFIG_DIR, exist_ok=True)
    with open(_settings_file(), "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)


def current_provider() -> str:
    saved = load_settings().get("provider")
    if saved in PROVIDERS:
        return saved
    return "openai" if find_key("openai") else DEFAULT_PROVIDER


def saved_model(provider: str) -> str:
    return load_settings().get("models", {}).get(provider, "") or ""


def saved_url(provider: str) -> str:
    return load_settings().get("urls", {}).get(provider, "") or ""


def _base_url(provider: str, raw: str) -> Optional[str]:
    u = (raw or "").strip().rstrip("/")
    if not u:
        return None
    if not re.match(r"^https?://", u, re.I):
        u = "http://" + u
    u = re.sub(r"/chat/completions$", "", u)
    if provider == "ollama":
        host = re.sub(r"^https?://", "", u, flags=re.I).split("/")[0]
        if not re.search(r":\d+$", host):
            u = re.sub(r"^(https?://[^/]+)", r"\1:11434", u, flags=re.I)
        if not u.endswith("/v1"):
            u += "/v1"
    return u


def resolve(provider: str, model: str, url: str, api_key: Optional[str]) -> Optional[LlmConfig]:
    p = PROVIDERS.get(provider) or PROVIDERS[DEFAULT_PROVIDER]
    key = (api_key or "").strip() or None
    if p["needs_key"] and not key:
        return None
    base_url = p["base_url"] if p["base_url"] != "" else _base_url(provider, url)
    if p["base_url"] == "" and not base_url:
        return None
    model = (model or "").strip() or p["model"]
    if not model:
        return None
    return LlmConfig(provider=provider, label=p["label"], base_url=base_url, model=model, api_key=key)


def load_config() -> Optional[LlmConfig]:
    provider = current_provider()
    return resolve(provider, saved_model(provider), saved_url(provider), find_key(provider))
