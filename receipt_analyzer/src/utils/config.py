import os
import sys

APP_NAME = "AnalizzatoreScontrini"

# Cartella del codice sorgente / delle risorse impacchettate.
# Con PyInstaller le risorse vengono estratte in sys._MEIPASS.
if getattr(sys, "frozen", False):
    RESOURCE_DIR = getattr(sys, "_MEIPASS", os.path.dirname(sys.executable))
else:
    RESOURCE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Mantenuto per compatibilità con il codice esistente
BASE_DIR = RESOURCE_DIR
FONTS_DIR = os.path.join(RESOURCE_DIR, "fonts")


def _user_data_dir() -> str:
    """Cartella scrivibile per dati, report e configurazione."""
    override = os.environ.get("RICEVUTE_DATA_DIR")
    if override:
        return override
    if not getattr(sys, "frozen", False):
        # Esecuzione da sorgente: tieni i dati accanto al progetto come prima
        return os.path.join(RESOURCE_DIR, "data")
    if sys.platform == "win32":
        base = os.environ.get("APPDATA") or os.path.expanduser("~")
    elif sys.platform == "darwin":
        base = os.path.expanduser("~/Library/Application Support")
    else:
        base = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    return os.path.join(base, APP_NAME)


DATA_DIR = _user_data_dir()
# Archivio degli scontrini già acquisiti
WATCH_DIR = os.path.join(DATA_DIR, "scontrini")
# Cartella monitorata: le immagini copiate qui vengono elaborate automaticamente
INBOX_DIR = os.path.join(DATA_DIR, "da_elaborare")
REPORTS_DIR = os.path.join(DATA_DIR, "Reports")
CONFIG_DIR = DATA_DIR

OPENAI_KEY_FILE = os.path.join(CONFIG_DIR, "api_key.txt")
EXCHANGE_KEY_FILE = os.path.join(CONFIG_DIR, "exchange_api_key.txt")

IMAGE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".webp", ".heic", ".heif")

# File names
EXCEL_FILE = "pagamenti.xlsx"
EXCEL_PATH = os.path.join(REPORTS_DIR, EXCEL_FILE)
PDF_REPORT = "report_pagamenti.pdf"

# Configurazione RAG-Anything
RAG_STORAGE_DIR = os.path.join(DATA_DIR, "rag_storage")   # indice persistente
RAG_OUTPUT_DIR = os.path.join(DATA_DIR, "rag_output")     # output parsing MinerU
RAG_LLM_MODEL = "gpt-4o-mini"
RAG_EMBED_MODEL = "text-embedding-3-large"
RAG_EMBED_DIM = 3072

# Tassi di cambio di fallback
FALLBACK_RATES = {
    ('USD', 'EUR'): 0.85,
    ('EUR', 'USD'): 1.18,
    ('EUR', 'OMR'): 0.44,
    ('OMR', 'EUR'): 2.27,
}

# Assicurati che le directory esistano
for _d in (DATA_DIR, WATCH_DIR, INBOX_DIR, REPORTS_DIR, RAG_STORAGE_DIR, RAG_OUTPUT_DIR):
    os.makedirs(_d, exist_ok=True)
