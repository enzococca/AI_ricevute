import unittest
from unittest.mock import AsyncMock, MagicMock
import sys
import os
import tempfile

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


if __name__ == "__main__":
    unittest.main()
