# "Chiedi ai tuoi scontrini" (RAG-Anything) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aggiungere all'app desktop "Analizzatore Scontrini" un layer di ricerca conversazionale (RAG multimodale) per fare domande in linguaggio naturale sull'archivio scontrini.

**Architecture:** Un servizio `RagReceiptService` disaccoppiato dalla UI incapsula `RAGAnything`; due `QThread` worker eseguono indicizzazione e query fuori dal thread UI; un pannello in `main_window` aggancia l'auto-indicizzazione a `ProcessingWorker.finished` e offre query + backfill dell'archivio. Indicizzazione ibrida: documento strutturato (`insert_content_list`) + immagine OCR (`process_document_complete`), con `doc_id` per dedup.

**Tech Stack:** Python 3.9+, PyQt5, RAG-Anything (`raganything[all]`) su LightRAG, OpenAI (`gpt-4o-mini` + `text-embedding-3-large`), pandas, unittest.

**Convenzioni del repo (importanti):**
- I test usano `unittest` (non pytest). Si lanciano da `receipt_analyzer/` con `python -m unittest`.
- I test aggiungono il path con `sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))` e importano `from src...`.
- Commit come autore **Enzo Cocca**, conventional commits, **nessun** riferimento a Claude.
- Comandi git di commit in questo piano usano:
  `git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" commit ...`

**Percorso base di lavoro:** tutti i path relativi sono dentro `receipt_analyzer/` salvo dove indicato (la spec e i doc stanno in `docs/`).

---

## File Structure

| File | Stato | Responsabilità |
|---|---|---|
| `requirements.txt` | Modify | Aggiunge `raganything[all]` |
| `src/utils/config.py` | Modify | Costanti RAG (`RAG_STORAGE_DIR`, `RAG_OUTPUT_DIR`, `RAG_LLM_MODEL`, `RAG_EMBED_MODEL`, `RAG_EMBED_DIM`) |
| `src/services/rag_service.py` | Create | `RagReceiptService`: helper puri, indicizzazione, query, backfill |
| `src/workers/rag_workers.py` | Create | `RagIndexWorker`, `RagQueryWorker` (QThread) |
| `src/ui/main_window.py` | Modify | Pannello "Chiedi ai tuoi scontrini" + wiring auto-index + pulsante backfill |
| `tests/test_services/__init__.py` | Create | Package test |
| `tests/test_services/test_rag_service.py` | Create | Unit test del servizio |
| `README.md` (root repo) | Modify | Doc installazione + nuova funzione |

---

## Task 1: Dipendenze e configurazione

**Files:**
- Modify: `receipt_analyzer/requirements.txt`
- Modify: `receipt_analyzer/src/utils/config.py`

- [ ] **Step 1: Aggiungere la dipendenza**

In fondo a `receipt_analyzer/requirements.txt` aggiungi una riga:

```
raganything[all]
```

- [ ] **Step 2: Aggiungere le costanti di config**

In `receipt_analyzer/src/utils/config.py`, dopo il blocco `PDF_REPORT = "report_pagamenti.pdf"` (riga ~11), aggiungi:

```python
# Configurazione RAG-Anything
RAG_STORAGE_DIR = os.path.join(DATA_DIR, "rag_storage")   # indice persistente
RAG_OUTPUT_DIR = os.path.join(DATA_DIR, "rag_output")     # output parsing MinerU
RAG_LLM_MODEL = "gpt-4o-mini"
RAG_EMBED_MODEL = "text-embedding-3-large"
RAG_EMBED_DIM = 3072
```

E in fondo al file, accanto agli altri `os.makedirs(...)`, aggiungi:

```python
os.makedirs(RAG_STORAGE_DIR, exist_ok=True)
os.makedirs(RAG_OUTPUT_DIR, exist_ok=True)
```

- [ ] **Step 3: Installare la dipendenza**

Run: `cd receipt_analyzer && pip install 'raganything[all]'`
Expected: installazione completata senza errori (scarica anche MinerU). Se l'ambiente è offline, annotalo e prosegui: i test unitari usano mock e non richiedono la libreria a runtime se `rag_service` importa `raganything` in modo lazy (vedi Task 3, Step 5).

- [ ] **Step 4: Commit**

```bash
cd receipt_analyzer
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" add requirements.txt src/utils/config.py
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" commit -m "chore: aggiunge dipendenza raganything e config indice RAG"
```

---

## Task 2: Helper puri di `RagReceiptService` (testo strutturato + doc_id)

Iniziamo dalle funzioni pure, testabili senza mock né rete.

**Files:**
- Create: `receipt_analyzer/src/services/rag_service.py`
- Create: `receipt_analyzer/tests/test_services/__init__.py`
- Test: `receipt_analyzer/tests/test_services/test_rag_service.py`

- [ ] **Step 1: Creare il package dei test**

Crea `receipt_analyzer/tests/test_services/__init__.py` vuoto (file senza contenuto).

- [ ] **Step 2: Scrivere il test che fallisce**

Crea `receipt_analyzer/tests/test_services/test_rag_service.py`:

```python
import unittest
import sys
import os

# Aggiunge la root di receipt_analyzer al PYTHONPATH (coerente con gli altri test)
sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from src.services.rag_service import RagReceiptService


class TestRagHelpers(unittest.TestCase):
    def setUp(self):
        self.service = RagReceiptService(api_key="test-key", storage_dir="/tmp/rag_test")

    def test_build_structured_text_contiene_campi_chiave(self):
        row = {
            "Data": "2025-01-24",
            "Importo": 12.5,
            "Valuta": "EUR",
            "Importo (EUR)": 12.5,
            "Descrizione": "Bar Centrale - Roma",
            "Categoria": "Cibo e Ristorazione",
            "Sottocategoria": "Caffetteria",
            "File": "Scontrino_20250124_210727.jpg",
        }
        text = self.service.build_structured_text(row)
        self.assertIn("2025-01-24", text)
        self.assertIn("Bar Centrale - Roma", text)
        self.assertIn("Cibo e Ristorazione", text)
        self.assertIn("12.5", text)
        self.assertIn("EUR", text)

    def test_doc_id_struct_e_img_dal_filename(self):
        self.assertEqual(
            self.service.doc_id("Scontrino_20250124_210727.jpg", "struct"),
            "Scontrino_20250124_210727__struct",
        )
        self.assertEqual(
            self.service.doc_id("Scontrino_20250124_210727.jpg", "img"),
            "Scontrino_20250124_210727__img",
        )

    def test_doc_id_gestisce_filename_vuoto(self):
        self.assertEqual(self.service.doc_id("", "struct"), "scontrino__struct")


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 3: Eseguire il test e verificare il fallimento**

Run: `cd receipt_analyzer && python -m unittest tests.test_services.test_rag_service -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'src.services.rag_service'`

- [ ] **Step 4: Implementare il minimo (helper puri)**

Crea `receipt_analyzer/src/services/rag_service.py`:

```python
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
```

- [ ] **Step 5: Eseguire il test e verificare il successo**

Run: `cd receipt_analyzer && python -m unittest tests.test_services.test_rag_service -v`
Expected: PASS (3 test)

- [ ] **Step 6: Commit**

```bash
cd receipt_analyzer
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" add src/services/rag_service.py tests/test_services/
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" commit -m "feat: helper puri RagReceiptService (testo strutturato e doc_id)"
```

---

## Task 3: Costruzione lazy di RAGAnything + `index_receipt`

**Files:**
- Modify: `receipt_analyzer/src/services/rag_service.py`
- Test: `receipt_analyzer/tests/test_services/test_rag_service.py`

- [ ] **Step 1: Scrivere il test che fallisce (async, con mock)**

Aggiungi in `test_rag_service.py`, prima di `if __name__`:

```python
from unittest.mock import AsyncMock, MagicMock


class TestRagIndex(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.service = RagReceiptService(api_key="test-key", storage_dir="/tmp/rag_test")
        # Inietta un RAGAnything finto: _ensure_rag lo restituira' senza costruire nulla
        self.fake_rag = MagicMock()
        self.fake_rag.insert_content_list = AsyncMock()
        self.fake_rag.process_document_complete = AsyncMock()
        self.service._rag = self.fake_rag

    async def test_index_receipt_inserisce_doc_strutturato(self):
        row = {
            "Data": "2025-01-24", "Importo": 12.5, "Valuta": "EUR",
            "Importo (EUR)": 12.5, "Descrizione": "Bar Centrale - Roma",
            "Categoria": "Cibo e Ristorazione", "Sottocategoria": "Caffetteria",
            "File": "Scontrino_20250124_210727.jpg",
        }
        await self.service.index_receipt(row, image_path=None)

        self.fake_rag.insert_content_list.assert_awaited_once()
        kwargs = self.fake_rag.insert_content_list.await_args.kwargs
        self.assertEqual(kwargs["doc_id"], "Scontrino_20250124_210727__struct")
        self.assertEqual(kwargs["content_list"][0]["type"], "text")
        self.assertIn("Bar Centrale", kwargs["content_list"][0]["text"])
        # Nessuna immagine -> niente parsing immagine
        self.fake_rag.process_document_complete.assert_not_awaited()

    async def test_index_receipt_processa_immagine_se_esiste(self):
        row = {"Data": "2025-01-24", "Descrizione": "X", "File": "r.jpg"}
        img = os.path.join(os.path.dirname(__file__), "fixtures_dummy.jpg")
        with open(img, "wb") as f:
            f.write(b"\xff\xd8\xff")  # header jpg fittizio
        try:
            await self.service.index_receipt(row, image_path=img)
            self.fake_rag.process_document_complete.assert_awaited_once()
            kwargs = self.fake_rag.process_document_complete.await_args.kwargs
            self.assertEqual(kwargs["doc_id"], "r__img")
            self.assertEqual(kwargs["file_path"], img)
        finally:
            os.remove(img)

    async def test_index_receipt_fallback_se_immagine_fallisce(self):
        self.fake_rag.process_document_complete.side_effect = RuntimeError("MinerU ko")
        row = {"Data": "2025-01-24", "Descrizione": "X", "File": "r.jpg"}
        img = os.path.join(os.path.dirname(__file__), "fixtures_dummy2.jpg")
        with open(img, "wb") as f:
            f.write(b"\xff\xd8\xff")
        try:
            # non deve sollevare: fallback al solo doc strutturato
            await self.service.index_receipt(row, image_path=img)
            self.fake_rag.insert_content_list.assert_awaited_once()
        finally:
            os.remove(img)
```

- [ ] **Step 2: Eseguire il test e verificare il fallimento**

Run: `cd receipt_analyzer && python -m unittest tests.test_services.test_rag_service.TestRagIndex -v`
Expected: FAIL — `AttributeError: 'RagReceiptService' object has no attribute 'index_receipt'`

- [ ] **Step 3: Implementare `_ensure_rag` + `index_receipt`**

In `rag_service.py`, aggiungi i metodi alla classe (dopo `_log`):

```python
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
```

- [ ] **Step 4: Eseguire il test e verificare il successo**

Run: `cd receipt_analyzer && python -m unittest tests.test_services.test_rag_service.TestRagIndex -v`
Expected: PASS (3 test)

- [ ] **Step 5: Commit**

```bash
cd receipt_analyzer
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" add src/services/rag_service.py tests/test_services/test_rag_service.py
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" commit -m "feat: indicizzazione scontrino (doc strutturato + immagine) in RagReceiptService"
```

---

## Task 4: `query` con gestione indice vuoto

**Files:**
- Modify: `receipt_analyzer/src/services/rag_service.py`
- Test: `receipt_analyzer/tests/test_services/test_rag_service.py`

- [ ] **Step 1: Scrivere il test che fallisce**

Aggiungi in `test_rag_service.py` prima di `if __name__`:

```python
import tempfile


class TestRagQuery(unittest.IsolatedAsyncioTestCase):
    async def test_query_messaggio_se_indice_vuoto(self):
        empty_dir = tempfile.mkdtemp()
        service = RagReceiptService(api_key="k", storage_dir=empty_dir)
        # nessun file .json nello storage -> indice considerato vuoto
        result = await service.query("quanto ho speso?")
        self.assertIn("Nessuno scontrino indicizzato", result)

    async def test_query_invoca_aquery_in_modalita_hybrid(self):
        storage = tempfile.mkdtemp()
        with open(os.path.join(storage, "kv_store_full_docs.json"), "w") as f:
            f.write("{}")  # finge un indice popolato
        service = RagReceiptService(api_key="k", storage_dir=storage)
        fake = MagicMock()
        fake.aquery = AsyncMock(return_value="Hai speso 100 EUR")
        service._rag = fake

        result = await service.query("quanto ho speso?")

        fake.aquery.assert_awaited_once()
        args, kwargs = fake.aquery.await_args
        self.assertEqual(kwargs.get("mode", args[1] if len(args) > 1 else None), "hybrid")
        self.assertEqual(result, "Hai speso 100 EUR")
```

- [ ] **Step 2: Eseguire il test e verificare il fallimento**

Run: `cd receipt_analyzer && python -m unittest tests.test_services.test_rag_service.TestRagQuery -v`
Expected: FAIL — `AttributeError: ... has no attribute 'query'`

- [ ] **Step 3: Implementare `has_index` + `query`**

In `rag_service.py`, aggiungi alla classe:

```python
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
```

- [ ] **Step 4: Eseguire il test e verificare il successo**

Run: `cd receipt_analyzer && python -m unittest tests.test_services.test_rag_service.TestRagQuery -v`
Expected: PASS (2 test)

- [ ] **Step 5: Commit**

```bash
cd receipt_analyzer
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" add src/services/rag_service.py tests/test_services/test_rag_service.py
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" commit -m "feat: query RAG con gestione indice vuoto"
```

---

## Task 5: `backfill` dell'archivio esistente

**Files:**
- Modify: `receipt_analyzer/src/services/rag_service.py`
- Test: `receipt_analyzer/tests/test_services/test_rag_service.py`

- [ ] **Step 1: Scrivere il test che fallisce**

Aggiungi in `test_rag_service.py` prima di `if __name__`:

```python
class TestRagBackfill(unittest.IsolatedAsyncioTestCase):
    async def test_backfill_indicizza_ogni_riga_excel(self):
        import pandas as pd
        tmp = tempfile.mkdtemp()
        excel_path = os.path.join(tmp, "pagamenti.xlsx")
        scontrini_dir = os.path.join(tmp, "scontrini")
        os.makedirs(scontrini_dir)
        pd.DataFrame([
            {"Data": "2025-01-24", "Importo": 10, "Valuta": "EUR",
             "Importo (EUR)": 10, "Descrizione": "A - Roma",
             "Categoria": "Altro", "Sottocategoria": "", "File": "a.jpg"},
            {"Data": "2025-02-05", "Importo": 20, "Valuta": "EUR",
             "Importo (EUR)": 20, "Descrizione": "B - Milano",
             "Categoria": "Altro", "Sottocategoria": "", "File": "b.jpg"},
        ]).to_excel(excel_path, index=False)

        service = RagReceiptService(api_key="k", storage_dir=tmp)
        service.index_receipt = AsyncMock()

        n = await service.backfill(excel_path, scontrini_dir)

        self.assertEqual(n, 2)
        self.assertEqual(service.index_receipt.await_count, 2)
        # l'image_path passato e' scontrini_dir/<File>
        first_call = service.index_receipt.await_args_list[0]
        self.assertEqual(first_call.args[1], os.path.join(scontrini_dir, "a.jpg"))

    async def test_backfill_excel_mancante_ritorna_zero(self):
        service = RagReceiptService(api_key="k", storage_dir=tempfile.mkdtemp())
        n = await service.backfill("/percorso/inesistente.xlsx", "/tmp")
        self.assertEqual(n, 0)
```

- [ ] **Step 2: Eseguire il test e verificare il fallimento**

Run: `cd receipt_analyzer && python -m unittest tests.test_services.test_rag_service.TestRagBackfill -v`
Expected: FAIL — `AttributeError: ... has no attribute 'backfill'`

- [ ] **Step 3: Implementare `backfill`**

In `rag_service.py`, aggiungi alla classe:

```python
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
```

- [ ] **Step 4: Eseguire il test e verificare il successo**

Run: `cd receipt_analyzer && python -m unittest tests.test_services.test_rag_service.TestRagBackfill -v`
Expected: PASS (2 test)

- [ ] **Step 5: Eseguire l'intera suite del servizio**

Run: `cd receipt_analyzer && python -m unittest tests.test_services.test_rag_service -v`
Expected: PASS (tutti i test: helper + index + query + backfill)

- [ ] **Step 6: Commit**

```bash
cd receipt_analyzer
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" add src/services/rag_service.py tests/test_services/test_rag_service.py
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" commit -m "feat: backfill archivio scontrini in RagReceiptService"
```

---

## Task 6: Worker QThread (indicizzazione e query)

Le chiamate RAG sono async e potenzialmente lente (MinerU): vanno fuori dal thread UI, con lo stesso pattern `asyncio.new_event_loop()` di `ProcessingWorker.run`.

**Files:**
- Create: `receipt_analyzer/src/workers/rag_workers.py`

- [ ] **Step 1: Creare i worker**

Crea `receipt_analyzer/src/workers/rag_workers.py`:

```python
"""QThread worker per indicizzazione e query RAG fuori dal thread UI."""

import asyncio
from PyQt5.QtCore import QThread, pyqtSignal


class RagIndexWorker(QThread):
    """Indicizza un singolo scontrino oppure esegue il backfill dell'archivio."""

    done = pyqtSignal(str)     # messaggio di esito per la console
    error = pyqtSignal(str)

    def __init__(self, service, row_data=None, image_path=None,
                 backfill=False, excel_path=None, scontrini_dir=None, parent=None):
        super().__init__(parent)
        self.service = service
        self.row_data = row_data
        self.image_path = image_path
        self.backfill = backfill
        self.excel_path = excel_path
        self.scontrini_dir = scontrini_dir

    def run(self):
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            if self.backfill:
                n = loop.run_until_complete(
                    self.service.backfill(self.excel_path, self.scontrini_dir)
                )
                self.done.emit(f"Indicizzazione archivio completata: {n} scontrini.")
            else:
                loop.run_until_complete(
                    self.service.index_receipt(self.row_data, self.image_path)
                )
                self.done.emit("Scontrino indicizzato nel RAG.")
        except Exception as e:
            self.error.emit(f"Errore indicizzazione RAG: {e}")
        finally:
            loop.close()


class RagQueryWorker(QThread):
    """Esegue una query in linguaggio naturale e restituisce la risposta."""

    answer = pyqtSignal(str)
    error = pyqtSignal(str)

    def __init__(self, service, question, parent=None):
        super().__init__(parent)
        self.service = service
        self.question = question

    def run(self):
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            result = loop.run_until_complete(self.service.query(self.question))
            self.answer.emit(str(result))
        except Exception as e:
            self.error.emit(f"Errore query RAG: {e}")
        finally:
            loop.close()
```

- [ ] **Step 2: Verificare l'import (smoke)**

Run: `cd receipt_analyzer && python -c "from src.workers.rag_workers import RagIndexWorker, RagQueryWorker; print('ok')"`
Expected: stampa `ok` senza errori di import.

- [ ] **Step 3: Commit**

```bash
cd receipt_analyzer
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" add src/workers/rag_workers.py
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" commit -m "feat: QThread worker per indicizzazione e query RAG"
```

---

## Task 7: Integrazione UI in `main_window`

Aggancia: (a) creazione lazy del servizio, (b) pannello "Chiedi ai tuoi scontrini", (c) auto-index dopo ogni scontrino, (d) pulsante backfill.

**Files:**
- Modify: `receipt_analyzer/src/ui/main_window.py`

> Nota: `main_window.py` è grande. NON ristrutturarlo. Aggiungi solo i pezzi indicati seguendo lo stile esistente (widget creati in `init_ui`, slot come metodi della classe).

- [ ] **Step 1: Import dei nuovi moduli**

In testa a `main_window.py`, accanto agli altri import `from ..`, aggiungi:

```python
from ..services.rag_service import RagReceiptService
from ..workers.rag_workers import RagIndexWorker, RagQueryWorker
```

E assicurati che siano importate dalla config le costanti RAG (il file usa già `from ..utils.config import *`, quindi `RAG_STORAGE_DIR`, `RAG_OUTPUT_DIR`, `WATCH_DIR`, `EXCEL_FILE`, `REPORTS_DIR` sono disponibili).

- [ ] **Step 2: Inizializzare lo stato RAG nel costruttore**

Nel metodo `__init__` della `MainWindow` (dopo l'inizializzazione degli altri attributi, es. dopo `self.data = ...`), aggiungi:

```python
        self.rag_service = None          # creato lazy: serve la chiave API
        self._rag_workers = []           # mantiene i riferimenti (evita GC dei QThread)
```

- [ ] **Step 3: Aggiungere il pannello UI**

Dentro il metodo che costruisce l'interfaccia (lo stesso che crea `self.excel_button`, vicino a riga ~150-160), dopo l'aggiunta del pulsante Excel aggiungi:

```python
        from PyQt5.QtWidgets import QLineEdit, QHBoxLayout

        # --- Sezione "Chiedi ai tuoi scontrini" (RAG) ---
        self.rag_question = QLineEdit()
        self.rag_question.setPlaceholderText(
            "Es: quanto ho speso in ristoranti a gennaio?"
        )
        self.rag_question.returnPressed.connect(self.ask_receipts)

        self.rag_ask_button = QPushButton("Chiedi")
        self.rag_ask_button.setMinimumHeight(40)
        self.rag_ask_button.clicked.connect(self.ask_receipts)

        rag_row = QHBoxLayout()
        rag_row.addWidget(self.rag_question)
        rag_row.addWidget(self.rag_ask_button)
        layout.addLayout(rag_row)

        self.rag_answer = QTextEdit()
        self.rag_answer.setReadOnly(True)
        self.rag_answer.setPlaceholderText("La risposta apparira' qui...")
        self.rag_answer.setMaximumHeight(160)
        layout.addWidget(self.rag_answer)

        self.rag_backfill_button = QPushButton("Indicizza archivio")
        self.rag_backfill_button.setMinimumHeight(40)
        self.rag_backfill_button.clicked.connect(self.backfill_rag_index)
        layout.addWidget(self.rag_backfill_button)
```

(`QTextEdit` e `QPushButton` sono già importati in cima al file; aggiungiamo solo `QLineEdit`/`QHBoxLayout` con l'import locale qui sopra.)

- [ ] **Step 4: Aggiungere i metodi del servizio e degli slot**

Aggiungi questi metodi alla classe `MainWindow` (es. dopo `save_to_excel`):

```python
    def _get_rag_service(self):
        """Crea il servizio RAG al primo utilizzo, riusando la chiave OpenAI."""
        if self.rag_service is None:
            api_key = ProcessingWorker().load_or_get_api_key(self)
            self.rag_service = RagReceiptService(
                api_key=api_key,
                storage_dir=RAG_STORAGE_DIR,
                output_dir=RAG_OUTPUT_DIR,
                logger=self.log_action,
            )
        return self.rag_service

    def index_receipt_in_rag(self, row_data, image_path):
        """Indicizza in background lo scontrino appena elaborato."""
        try:
            service = self._get_rag_service()
        except Exception as e:
            self.log_action(f"RAG non disponibile: {e}")
            return
        worker = RagIndexWorker(service, row_data=row_data, image_path=image_path)
        worker.done.connect(self.log_action)
        worker.error.connect(self.log_action)
        worker.finished.connect(lambda w=worker: self._rag_workers.remove(w))
        self._rag_workers.append(worker)
        worker.start()

    def ask_receipts(self):
        """Esegue la domanda dell'utente sull'archivio scontrini."""
        question = self.rag_question.text().strip()
        if not question:
            return
        try:
            service = self._get_rag_service()
        except Exception as e:
            self.rag_answer.setPlainText(f"RAG non disponibile: {e}")
            return
        self.rag_answer.setPlainText("Sto cercando tra i tuoi scontrini...")
        self.rag_ask_button.setEnabled(False)
        worker = RagQueryWorker(service, question)
        worker.answer.connect(self._on_rag_answer)
        worker.error.connect(self._on_rag_answer)
        worker.finished.connect(lambda w=worker: self._rag_workers.remove(w))
        self._rag_workers.append(worker)
        worker.start()

    def _on_rag_answer(self, text):
        self.rag_answer.setPlainText(text)
        self.rag_ask_button.setEnabled(True)

    def backfill_rag_index(self):
        """Indicizza tutto l'archivio scontrini esistente."""
        try:
            service = self._get_rag_service()
        except Exception as e:
            self.log_action(f"RAG non disponibile: {e}")
            return
        # Stesso percorso usato da save_to_excel: <cwd>/Reports/pagamenti.xlsx
        excel_path = os.path.join(os.getcwd(), "Reports", EXCEL_FILE)
        self.log_action("Avvio indicizzazione archivio...")
        self.rag_backfill_button.setEnabled(False)
        worker = RagIndexWorker(
            service, backfill=True, excel_path=excel_path, scontrini_dir=WATCH_DIR
        )
        worker.done.connect(self.log_action)
        worker.error.connect(self.log_action)
        worker.finished.connect(lambda: self.rag_backfill_button.setEnabled(True))
        worker.finished.connect(lambda w=worker: self._rag_workers.remove(w))
        self._rag_workers.append(worker)
        worker.start()
```

> Percorso Excel confermato: `save_to_excel` (main_window.py ~358-360) scrive in `os.path.join(os.getcwd(), "Reports", EXCEL_FILE)`. La riga Excel usa la colonna `Importo Originale` (non `Importo`): `build_structured_text` la gestisce già (Task 2). `WATCH_DIR` (config) = `data/scontrini`, dove stanno le immagini.

- [ ] **Step 5: Agganciare l'auto-index in `handle_results`**

In `handle_results`, subito dopo `self.data.append(row_data)` (riga ~343), aggiungi:

```python
            self.index_receipt_in_rag(row_data, file_path)
```

- [ ] **Step 6: Smoke test import della UI**

Run: `cd receipt_analyzer && python -c "import src.ui.main_window; print('ok')"`
Expected: stampa `ok` senza errori di import/sintassi.

- [ ] **Step 7: Verifica manuale (GUI)**

Run: `cd receipt_analyzer && python main.py`
Verifica:
1. L'app si avvia e mostra la sezione "Chiedi ai tuoi scontrini" (campo, "Chiedi", area risposta, "Indicizza archivio").
2. Click su "Indicizza archivio" → la console mostra "Avvio indicizzazione archivio..." e poi "Indicizzazione archivio completata: N scontrini." (N≥2 con i fixture esistenti). Richiede chiave OpenAI valida e MinerU installato.
3. Scrivi una domanda (es. "quanto ho speso in totale?") e premi Invio → compare una risposta sensata.

Se MinerU non è installato, l'indicizzazione del **testo** funziona comunque; nella console compaiono warning "Indicizzazione immagine fallita" — è il fallback previsto.

- [ ] **Step 8: Commit**

```bash
cd receipt_analyzer
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" add src/ui/main_window.py
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" commit -m "feat: sezione 'Chiedi ai tuoi scontrini' con auto-index e backfill"
```

---

## Task 8: Documentazione

**Files:**
- Modify: `README.md` (root del repo)

- [ ] **Step 1: Aggiornare il README**

Nel `README.md` di root, nella sezione "Requisiti di Sistema" aggiungi `raganything` all'elenco dipendenze, e aggiungi una nuova sottosezione sotto "Caratteristiche Principali":

```markdown
### 🤖 Ricerca Conversazionale (RAG)
- Indicizzazione automatica degli scontrini elaborati (dati + immagini)
- Domande in linguaggio naturale sull'archivio spese
  (es. "Quanto ho speso in ristoranti a gennaio?")
- Pulsante "Indicizza archivio" per indicizzare gli scontrini già presenti
- Basato su RAG-Anything (multimodale) + OpenAI gpt-4o-mini

**Installazione aggiuntiva:**
```bash
pip install 'raganything[all]'
# MinerU (incluso) per il parsing delle immagini scontrino
```
```

- [ ] **Step 2: Commit**

```bash
cd /Users/enzo/AI_ricevute/AI_ricevute
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" add README.md
git -c user.name="Enzo Cocca" -c user.email="enzo.ccc@gmail.com" commit -m "docs: documenta la ricerca conversazionale RAG sugli scontrini"
```

---

## Verifica finale

- [ ] **Suite completa del servizio verde**

Run: `cd receipt_analyzer && python -m unittest tests.test_services.test_rag_service -v`
Expected: tutti PASS.

- [ ] **Suite esistente non regredita**

Run: `cd receipt_analyzer && python -m unittest discover -s tests -v`
Expected: i test preesistenti continuano a passare (i nuovi test del servizio inclusi).

- [ ] **Verifica manuale end-to-end** (vedi Task 7 Step 7): backfill + una query reale restituiscono una risposta sensata.
