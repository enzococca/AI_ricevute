"""Servizio RAG multimodale sull'archivio scontrini (RAG-Anything).

Disaccoppiato dalla UI: la costruzione di RAGAnything è lazy così gli helper
puri e i test non richiedono né la libreria né la rete.
"""

import os


class RagReceiptService:
    """Indicizza gli scontrini e risponde a domande in linguaggio naturale."""

    def __init__(self, api_key, storage_dir, output_dir=None, logger=None):
        self.api_key = api_key
        self.storage_dir = storage_dir
        self.output_dir = output_dir or os.path.join(storage_dir, "output")
        self._logger = logger or (lambda msg: None)
        self._rag = None  # costruito lazy in _ensure_rag()

    # --- Helper puri -----------------------------------------------------

    @staticmethod
    def _stem(filename):
        """Nome file senza estensione; fallback 'scontrino' se vuoto."""
        base = os.path.splitext(os.path.basename(str(filename or "")))[0]
        return base or "scontrino"

    def doc_id(self, filename, kind):
        """doc_id deterministico per dedup. kind in {'struct', 'img'}."""
        return f"{self._stem(filename)}__{kind}"

    def build_structured_text(self, row):
        """Documento testuale dai campi gia' estratti dalla pipeline.

        Tollera sia il dict 'live' (chiave 'Importo', da handle_results) sia la
        riga letta dall'Excel (chiave 'Importo Originale', da save_to_excel)."""
        importo = row.get("Importo", row.get("Importo Originale", 0))
        return (
            f"Scontrino del {row.get('Data', 'N/A')}. "
            f"Esercente: {row.get('Descrizione', 'N/A')}. "
            f"Categoria: {row.get('Categoria', 'Altro')} / "
            f"{row.get('Sottocategoria', '')}. "
            f"Importo: {importo} {row.get('Valuta', '')} "
            f"(pari a {row.get('Importo (EUR)', 0)} EUR). "
            f"File: {row.get('File', '')}."
        )

    def _log(self, msg):
        try:
            self._logger(msg)
        except Exception:
            pass
