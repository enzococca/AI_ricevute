import unittest
from unittest.mock import AsyncMock, MagicMock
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


if __name__ == "__main__":
    unittest.main()
