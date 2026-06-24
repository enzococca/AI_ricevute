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

    # --- Costruzione lazy di RAGAnything ---------------------------------

    async def _ensure_rag(self):
        """Costruisce RAGAnything una sola volta. Import lazy: la libreria
        serve solo a runtime reale, non nei test (che iniettano self._rag)."""
        if self._rag is not None:
            return self._rag

        from functools import partial
        from raganything import RAGAnything, RAGAnythingConfig
        from lightrag.llm.openai import openai_complete_if_cache, openai_embed
        from lightrag.utils import EmbeddingFunc

        from src.utils.config import RAG_LLM_MODEL, RAG_EMBED_MODEL, RAG_EMBED_DIM

        config = RAGAnythingConfig(
            working_dir=self.storage_dir,
            parser="mineru",
            enable_image_processing=True,
        )
        api_key = self.api_key
        self._rag = RAGAnything(
            config=config,
            llm_model_func=lambda prompt, **kwargs: openai_complete_if_cache(
                RAG_LLM_MODEL, prompt, api_key=api_key, **kwargs
            ),
            embedding_func=EmbeddingFunc(
                embedding_dim=RAG_EMBED_DIM,
                func=partial(
                    openai_embed.func, model=RAG_EMBED_MODEL, api_key=api_key
                ),
            ),
        )
        return self._rag

    # --- Indicizzazione --------------------------------------------------

    async def index_receipt(self, row, image_path=None):
        """Indicizza uno scontrino: documento strutturato + (se c'e') immagine.

        Usa due doc_id distinti per scontrino cosi' il reindex aggiorna senza
        che un contributo sovrascriva l'altro. Se il parsing immagine fallisce,
        resta indicizzato il solo documento strutturato (fallback)."""
        rag = await self._ensure_rag()
        filename = row.get("File") or (os.path.basename(image_path) if image_path else "")

        content_list = [
            {"type": "text", "text": self.build_structured_text(row), "page_idx": 0}
        ]
        await rag.insert_content_list(
            content_list=content_list,
            file_path=f"{self._stem(filename)}.txt",
            doc_id=self.doc_id(filename, "struct"),
        )

        if image_path and os.path.exists(image_path):
            try:
                os.makedirs(self.output_dir, exist_ok=True)
                await rag.process_document_complete(
                    file_path=image_path,
                    output_dir=self.output_dir,
                    doc_id=self.doc_id(filename, "img"),
                )
            except Exception as e:
                self._log(f"Indicizzazione immagine fallita per {filename}: {e}")

    # --- Backfill --------------------------------------------------------

    async def backfill(self, excel_path, scontrini_dir):
        """Reindicizza l'archivio: una riga Excel = uno scontrino. Ritorna il
        numero di scontrini indicizzati."""
        if not os.path.exists(excel_path):
            return 0
        import pandas as pd

        df = pd.read_excel(excel_path)
        df.columns = df.columns.str.strip()
        count = 0
        for _, row in df.iterrows():
            row_data = {col: row[col] for col in df.columns}
            filename = str(row_data.get("File", "")).strip()
            image_path = (
                os.path.join(scontrini_dir, filename) if filename else None
            )
            await self.index_receipt(row_data, image_path)
            count += 1
        return count

    # --- Query -----------------------------------------------------------

    def has_index(self):
        """Euristica: l'indice e' popolato se lo storage contiene file .json."""
        if not os.path.isdir(self.storage_dir):
            return False
        return any(f.endswith(".json") for f in os.listdir(self.storage_dir))

    async def query(self, question, mode="hybrid"):
        if not self.has_index():
            return (
                "Nessuno scontrino indicizzato. Elabora qualche scontrino "
                "oppure usa 'Indicizza archivio'."
            )
        rag = await self._ensure_rag()
        return await rag.aquery(question, mode=mode)
