#!/usr/bin/env python3
import os
import sys

# Permette l'avvio da qualunque cartella (python receipt_analyzer/main.py)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from PyQt5.QtWidgets import QApplication

from src.ui.main_window import ReceiptProcessor


def selftest_imports():
    """Verifica che moduli caricati in modo lazy e risorse siano presenti
    (utile per controllare l'eseguibile creato con PyInstaller)."""
    import importlib
    from src.utils.config import FONTS_DIR

    modules = ["fpdf", "arabic_reshaper", "bidi.algorithm", "cv2", "numpy", "PIL.Image",
               "pillow_heif", "langchain_openai", "langchain_core.prompts", "openai",
               "aiohttp", "requests", "forex_python.converter", "openpyxl", "xlsxwriter",
               "watchdog.observers"]
    for name in modules:
        importlib.import_module(name)
    for font in ("NotoSans-Regular.ttf", "NotoSans-Bold.ttf",
                 "NotoSansArabic-Regular.ttf", "NotoSansArabic-Bold.ttf"):
        path = os.path.join(FONTS_DIR, font)
        if not os.path.exists(path):
            raise FileNotFoundError(path)


def _selftest_report(ok: bool, message: str):
    out = os.environ.get("RICEVUTE_SELFTEST_OUT")
    if out:
        with open(out, "w", encoding="utf-8") as f:
            f.write(("SELFTEST OK\n" if ok else "SELFTEST FAILED\n") + message)
    if sys.stdout:
        print("SELFTEST OK" if ok else f"SELFTEST FAILED\n{message}", flush=True)


def main():
    selftest = os.environ.get("RICEVUTE_SELFTEST") == "1"
    if selftest:
        try:
            selftest_imports()
        except Exception:
            import traceback
            _selftest_report(False, traceback.format_exc())
            os._exit(1)

    app = QApplication(sys.argv)
    app.setApplicationName("Analizzatore Scontrini")
    window = ReceiptProcessor()
    window.show()

    if selftest:
        from PyQt5.QtCore import QTimer

        def done():
            _selftest_report(True, "")
            window.close()
            app.quit()
        QTimer.singleShot(2000, done)

    sys.exit(app.exec_())


if __name__ == "__main__":
    main()
