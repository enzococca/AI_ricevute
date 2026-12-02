"""Caricamento e salvataggio delle API key (da chiamare solo dal thread GUI)."""

import os
from typing import Callable, Optional

from .config import OPENAI_KEY_FILE, EXCHANGE_KEY_FILE, RESOURCE_DIR


def _read_key(paths, validator: Callable[[str], bool]) -> Optional[str]:
    for path in paths:
        try:
            if path and os.path.exists(path):
                with open(path, "r", encoding="utf-8") as f:
                    key = f.read().strip()
                if validator(key):
                    return key
        except OSError as e:
            print(f"Errore nella lettura di {path}: {e}")
    return None


def _save_key(path: str, key: str) -> bool:
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(key.strip())
        return True
    except OSError as e:
        print(f"Errore nel salvare l'API key in {path}: {e}")
        return False


def _legacy_paths(filename: str):
    """Posizioni usate dalle versioni precedenti (cartella corrente / progetto)."""
    return [os.path.join(os.getcwd(), filename), os.path.join(RESOURCE_DIR, filename)]


def is_valid_openai_key(key: str) -> bool:
    return bool(key) and key.startswith("sk-") and len(key) > 20


def is_valid_exchange_key(key: str) -> bool:
    return bool(key) and len(key) >= 24


def find_openai_key() -> Optional[str]:
    env = os.environ.get("OPENAI_API_KEY", "").strip()
    if is_valid_openai_key(env):
        return env
    key = _read_key([OPENAI_KEY_FILE], is_valid_openai_key)
    if key:
        return key
    key = _read_key(_legacy_paths("api_key.txt"), is_valid_openai_key)
    if key:
        _save_key(OPENAI_KEY_FILE, key)  # migra nella nuova posizione
    return key


def find_exchange_key() -> Optional[str]:
    env = os.environ.get("EXCHANGE_RATE_API_KEY", "").strip()
    if is_valid_exchange_key(env):
        return env
    key = _read_key([EXCHANGE_KEY_FILE], is_valid_exchange_key)
    if key:
        return key
    key = _read_key(_legacy_paths("exchange_api_key.txt"), is_valid_exchange_key)
    if key:
        _save_key(EXCHANGE_KEY_FILE, key)
    return key


def ask_openai_key(parent_widget) -> Optional[str]:
    """Chiede la chiave OpenAI all'utente. Ritorna None se annulla."""
    from PyQt5.QtWidgets import QInputDialog, QMessageBox, QLineEdit

    while True:
        api_key, ok = QInputDialog.getText(
            parent_widget,
            "Inserisci API Key",
            "Inserisci la tua OpenAI API key (sk-...):",
            QLineEdit.Password,
        )
        if not ok:
            return None
        api_key = api_key.strip()
        if is_valid_openai_key(api_key):
            _save_key(OPENAI_KEY_FILE, api_key)
            return api_key
        QMessageBox.warning(
            parent_widget,
            "API Key non valida",
            "L'API key deve iniziare con 'sk-' ed essere sufficientemente lunga.\nRiprova.",
        )


def ask_exchange_key(parent_widget) -> Optional[str]:
    """Chiede (facoltativamente) la chiave ExchangeRate-API. None = usa fallback."""
    from PyQt5.QtWidgets import QInputDialog, QMessageBox, QLineEdit

    reply = QMessageBox.question(
        parent_widget,
        "Exchange Rate API Key",
        "Vuoi configurare l'API key di Exchange Rate?\n"
        "Se non la configuri, verranno usati i tassi di fallback.",
        QMessageBox.Yes | QMessageBox.No,
        QMessageBox.No,
    )
    if reply == QMessageBox.No:
        return None

    while True:
        api_key, ok = QInputDialog.getText(
            parent_widget,
            "Inserisci Exchange Rate API Key",
            "Inserisci la tua Exchange Rate API key:\n(o premi Annulla per usare i tassi di fallback)",
            QLineEdit.Password,
        )
        if not ok:
            return None
        api_key = api_key.strip()
        if is_valid_exchange_key(api_key):
            _save_key(EXCHANGE_KEY_FILE, api_key)
            return api_key
        again = QMessageBox.warning(
            parent_widget,
            "API Key non valida",
            "L'API key di Exchange Rate non sembra valida.\nVuoi riprovare?",
            QMessageBox.Yes | QMessageBox.No,
            QMessageBox.Yes,
        )
        if again == QMessageBox.No:
            return None
