# tests/test_workers/test_processing_worker.py
import asyncio
import unittest
from unittest.mock import Mock, AsyncMock, patch
import sys
import os

sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(__file__))))
from src.workers.processing import ProcessingWorker
from src.utils.llm_settings import resolve

OPENAI = resolve("openai", "", "", "sk-test-key-1234567890")
GEMINI = resolve("gemini", "", "", "AIza-test")


class TestProcessingWorker(unittest.TestCase):
    def setUp(self):
        self.currency_manager = Mock()
        self.worker = ProcessingWorker(llm=OPENAI,
                                       currency_manager=self.currency_manager)
        self.mock_analysis_chain = Mock()
        self.worker.analysis_chain = self.mock_analysis_chain

    @patch('src.workers.processing.openai.OpenAI')
    def test_worker_initialization(self, mock_openai):
        """Il worker crea il client OpenAI con la chiave passata."""
        worker = ProcessingWorker(llm=OPENAI)
        self.assertIsNotNone(worker.client)
        mock_openai.assert_called_once_with(api_key="sk-test-key-1234567890", base_url=None)

    @patch('src.workers.processing.openai.OpenAI')
    def test_worker_gemini_usa_endpoint_e_modello_scelti(self, mock_openai):
        worker = ProcessingWorker(llm=GEMINI)
        mock_openai.assert_called_once_with(api_key="AIza-test", base_url=GEMINI.base_url)
        worker.image_path = "x.jpg"
        create = mock_openai.return_value.chat.completions.create
        create.return_value.choices = [Mock(message=Mock(content=' {"data": null} '))]
        self.assertEqual(worker.extract_text_from_image("QUJD"), '{"data": null}')
        kwargs = create.call_args.kwargs
        self.assertEqual(kwargs["model"], "gemini-flash-lite-latest")
        self.assertGreaterEqual(kwargs["max_tokens"], 4096)

    def test_worker_without_key_emits_error(self):
        """Senza chiave il worker non apre dialoghi ma emette un errore."""
        worker = ProcessingWorker()
        self.assertIsNone(worker.client)
        error_signal = Mock()
        worker.error.connect(error_signal)
        worker.image_path = "test.jpg"
        worker.run()
        error_signal.assert_called_once()
        self.assertIn("API key", error_signal.call_args[0][0])

    def test_setup(self):
        image_path = "test.jpg"
        analysis_chain = Mock()
        worker = self.worker.setup(image_path, analysis_chain)
        self.assertEqual(worker.image_path, image_path)
        self.assertEqual(worker.analysis_chain, analysis_chain)
        self.assertIs(worker, self.worker)

    @patch('base64.b64encode')
    @patch('builtins.open', create=True)
    def test_image_processing(self, mock_open, mock_b64encode):
        mock_b64encode.return_value = b"test-encoded"
        mock_open.return_value.__enter__.return_value.read.return_value = b"test-image"

        self.worker.image_path = "test.png"
        self.worker.client.chat.completions.create = Mock(return_value=Mock(
            choices=[Mock(message=Mock(content='{"test": "data"}'))]
        ))
        self.worker.process_chains = Mock(return_value={"ok": True})

        self.worker.run()

        mock_open.assert_called_once_with("test.png", "rb")
        mock_b64encode.assert_called_once_with(b"test-image")
        # Il MIME type segue l'estensione del file
        sent = self.worker.client.chat.completions.create.call_args.kwargs["messages"][0]["content"][1]
        self.assertTrue(sent["image_url"]["url"].startswith("data:image/png;base64,"))

    def test_process_chains(self):
        test_json = '{"data": "2024-01-16", "importo": 100, "valuta": "EUR"}'
        self.mock_analysis_chain.analysis_chain.ainvoke = AsyncMock(return_value=test_json)
        self.mock_analysis_chain.validation_chain.ainvoke = AsyncMock(
            return_value='```json\n{"data_valida": true, "correzioni": {"data": null, "importo": null, "valuta": null}}\n```'
        )
        self.mock_analysis_chain.categorize_with_intermediate_steps = AsyncMock(
            return_value={"descrizione": "x", "categoria": {"categoria": "Altro"}}
        )

        result = asyncio.run(self.worker.process_chains(test_json))

        self.assertIsInstance(result, dict)
        self.assertEqual(result["importo_eur"], 100.0)  # EUR non viene convertito
        self.assertEqual(result["categorization"]["categoria"]["categoria"], "Altro")
        self.mock_analysis_chain.analysis_chain.ainvoke.assert_called_once()
        self.mock_analysis_chain.validation_chain.ainvoke.assert_called_once()

    def test_validation_corrections_applied(self):
        data = {"data": "2024-13-01", "importo": 10, "valuta": "EUR"}
        validation = {"correzioni": {"data": "2024-01-13", "importo": None, "valuta": None}}
        result = ProcessingWorker.apply_corrections(data, validation)
        self.assertEqual(result["data"], "2024-01-13")
        self.assertEqual(result["importo"], 10)

    def test_currency_conversion_uses_manager(self):
        self.currency_manager.try_exchangerate_api = AsyncMock(return_value=(None, None))
        self.currency_manager.try_forex_python = AsyncMock(return_value=(None, None))
        self.currency_manager.try_fixer_io = Mock(return_value=None)
        self.currency_manager.get_fallback_rate = Mock(return_value=2.27)

        result = asyncio.run(self.worker.handle_currency_conversion({"importo": "10,5", "valuta": "omr"}))

        self.assertAlmostEqual(result["importo_eur"], 23.84)
        self.assertEqual(result["fonte_cambio"], "Fallback")

    def test_error_handling(self):
        self.worker.image_path = "missing-file.jpg"
        error_signal = Mock()
        self.worker.error.connect(error_signal)
        self.worker.run()
        error_signal.assert_called_once()

    @patch('builtins.open', create=True)
    def test_successful_processing(self, mock_open):
        mock_open.return_value.__enter__.return_value.read.return_value = b"img"
        mock_results = {"data": "2024-01-16", "importo": 100, "valuta": "EUR", "esercente": "Test Shop"}

        self.worker.image_path = "test.jpg"
        self.worker.extract_text_from_image = Mock(return_value="testo")
        self.worker.process_chains = AsyncMock(return_value=mock_results)

        finished_signal = Mock()
        self.worker.finished.connect(finished_signal)
        self.worker.run()

        finished_signal.assert_called_once_with(mock_results)

    def test_manual_category_roundtrip(self):
        """La richiesta di categoria passa per un segnale e attende la risposta."""
        self.worker.image_path = "x.jpg"
        self.worker.category_requested.connect(lambda _name: self.worker.provide_category("Musei"))
        self.assertEqual(self.worker.ask_user_for_category(), "Musei")

    def tearDown(self):
        self.worker = None


if __name__ == '__main__':
    unittest.main()
