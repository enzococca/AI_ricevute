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
