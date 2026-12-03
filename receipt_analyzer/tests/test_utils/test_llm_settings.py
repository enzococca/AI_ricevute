import os

import pytest

from src.utils import llm_settings as ls


@pytest.fixture(autouse=True)
def tmp_config(tmp_path, monkeypatch):
    monkeypatch.setattr(ls, "CONFIG_DIR", str(tmp_path))
    monkeypatch.setattr(ls, "OPENAI_KEY_FILE", str(tmp_path / "api_key.txt"))
    for var in ("OPENAI_API_KEY", "GEMINI_API_KEY"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setattr(ls, "_legacy_openai_key", lambda: None)
    return tmp_path


def test_gemini_preset_usa_endpoint_compatibile_openai():
    g = ls.PROVIDERS["gemini"]
    assert g["base_url"] == "https://generativelanguage.googleapis.com/v1beta/openai/"
    assert g["model"] == "gemini-flash-lite-latest"


def test_senza_chiavi_il_fornitore_predefinito_e_gemini_e_manca_la_config():
    assert ls.current_provider() == "gemini"
    assert ls.load_config() is None


def test_chi_ha_gia_la_chiave_openai_resta_su_openai(tmp_config):
    (tmp_config / "api_key.txt").write_text("sk-" + "x" * 30)
    assert ls.current_provider() == "openai"
    cfg = ls.load_config()
    assert cfg.provider == "openai" and cfg.model == "gpt-4o" and cfg.base_url is None


def test_salva_gemini_con_chiave_e_modello_personalizzato(tmp_config):
    ls.save_key("gemini", "AIza-test-key")
    ls.save_settings("gemini", model="gemini-2.5-pro", url="")
    cfg = ls.load_config()
    assert (cfg.provider, cfg.model, cfg.api_key) == ("gemini", "gemini-2.5-pro", "AIza-test-key")
    assert cfg.base_url == ls.PROVIDERS["gemini"]["base_url"]
    if os.name != "nt":  # su Windows i permessi POSIX non esistono
        assert oct(os.stat(tmp_config / "api_key_gemini.txt").st_mode & 0o777) == "0o600"


def test_ollama_senza_chiave_con_indirizzo_completato():
    cfg = ls.resolve("ollama", model="", url="192.168.1.20", api_key=None)
    assert cfg.base_url == "http://192.168.1.20:11434/v1"
    assert cfg.model == "qwen2.5vl"
    assert cfg.client_key == "ollama"  # l'SDK OpenAI richiede comunque una chiave
    assert ls.resolve("ollama", model="", url="", api_key=None) is None


def test_chiave_obbligatoria_mancante():
    assert ls.resolve("gemini", model="", url="", api_key="  ") is None


def test_ragionamento_richiede_piu_token_fuori_da_openai():
    assert ls.resolve("openai", "", "", "sk-" + "x" * 30).max_tokens == 1000
    assert ls.resolve("gemini", "", "", "AIza").max_tokens >= 4096
