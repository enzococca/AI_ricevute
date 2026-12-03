"""
Worker (QThread) che analizza un singolo scontrino.
"""

import os
import json
import asyncio
import base64
import threading
from typing import Dict, Any, Optional, Tuple

from PyQt5.QtCore import QThread, pyqtSignal
import openai

from ..utils.currency import normalize_currency
from ..utils.llm_settings import LlmConfig

_MIME_TYPES = {
    ".png": "image/png",
    ".webp": "image/webp",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
}

MANUAL_INPUT_TIMEOUT = 300  # secondi


class ProcessingWorker(QThread):
    finished = pyqtSignal(dict)
    error = pyqtSignal(str)
    progress = pyqtSignal(str)
    log_message = pyqtSignal(str)
    # Chiede al thread GUI di mostrare il dialogo per la categoria manuale
    category_requested = pyqtSignal(str)

    def __init__(self, parent=None, llm: Optional[LlmConfig] = None, currency_manager=None):
        super().__init__(parent)
        self.image_path = None
        self.analysis_chain = None
        self.llm = llm
        self.client = openai.OpenAI(api_key=llm.client_key, base_url=llm.base_url) if llm else None
        self._currency_manager = currency_manager
        self._category_event = threading.Event()
        self._manual_category = None

    @property
    def currency_manager(self):
        if self._currency_manager is not None:
            return self._currency_manager
        parent = self.parent()
        return getattr(parent, "currency_conversion_manager", None)

    def setup(self, image_path: str, analysis_chain) -> 'ProcessingWorker':
        self.image_path = image_path
        self.analysis_chain = analysis_chain
        return self

    # ---- Input manuale della categoria (chiamato dal thread del worker) ----
    def ask_user_for_category(self) -> str:
        self._manual_category = None
        self._category_event.clear()
        self.category_requested.emit(os.path.basename(self.image_path or ""))
        if not self._category_event.wait(MANUAL_INPUT_TIMEOUT):
            return "Generico"
        return self._manual_category or "Generico"

    def provide_category(self, category: Optional[str]):
        """Chiamato dal thread GUI con la risposta dell'utente."""
        self._manual_category = category
        self._category_event.set()

    # ---- Pipeline ----
    async def process_chains(self, text_content: str) -> Dict[str, Any]:
        """Gestisce l'intero processo di analisi dello scontrino"""
        try:
            self.log_message.emit("1. Primo Step: Iniziando l'analisi con la catena principale...")
            analysis_result = await self.analysis_chain.analysis_chain.ainvoke({"text": text_content})
            analysis_data = self.parse_json_result(analysis_result)
            self.log_message.emit(f"Questo è cio che è stato estratto: {json.dumps(analysis_data, ensure_ascii=False)}")

            self.log_message.emit("2. Secondo Step: Validazione in corso...")
            validation_result = await self.analysis_chain.validation_chain.ainvoke(
                {"json": json.dumps(analysis_data)}
            )
            validation_data = self.parse_json_result(validation_result)
            analysis_data = self.apply_corrections(analysis_data, validation_data)

            self.log_message.emit("3. Terzo Step: Sto convertendo la valuta...")
            analysis_data = await self.handle_currency_conversion(analysis_data)

            self.log_message.emit("4. Quarto step: Categorizzazione della spesa...")
            categorization_result = await self.analysis_chain.categorize_with_intermediate_steps(
                analysis_data,
                self
            )

            return {
                **analysis_data,
                "validation": validation_data,
                "categorization": categorization_result
            }

        except Exception as e:
            self.log_message.emit(f"Errore nel processo delle catene: {str(e)}")
            raise

    @staticmethod
    def apply_corrections(data: Dict[str, Any], validation: Dict[str, Any]) -> Dict[str, Any]:
        """Applica le correzioni suggerite dalla validazione, se presenti."""
        corrections = (validation or {}).get("correzioni") or {}
        if isinstance(corrections, dict):
            for field in ("data", "importo", "valuta"):
                value = corrections.get(field)
                if value not in (None, "", "null"):
                    data[field] = value
        return data

    def parse_json_result(self, result: str) -> Dict[str, Any]:
        """Gestisce il parsing del JSON con gestione errori migliorata"""
        try:
            if isinstance(result, dict):
                return result

            cleaned = self.clean_json_string(result)
            return json.loads(cleaned)

        except json.JSONDecodeError:
            return self.extract_json_from_string(result)

    def clean_json_string(self, text: str) -> str:
        """Pulisce una stringa JSON da markup e caratteri non necessari"""
        cleaned = text.strip()
        if cleaned.startswith("```json"):
            cleaned = cleaned[7:]
        elif cleaned.startswith("```"):
            cleaned = cleaned[3:]
        if cleaned.endswith("```"):
            cleaned = cleaned[:-3]
        return cleaned.strip()

    def extract_json_from_string(self, text: str) -> Dict[str, Any]:
        """Estrae JSON da una stringa con gestione errori"""
        json_start = text.find('{')
        json_end = text.rfind('}') + 1

        if json_start >= 0 and json_end > json_start:
            try:
                return json.loads(text[json_start:json_end])
            except json.JSONDecodeError:
                raise ValueError("JSON non valido nel testo estratto")
        raise ValueError("Nessun JSON trovato nel testo")

    async def handle_currency_conversion(self, data: Dict[str, Any]) -> Dict[str, Any]:
        """Gestisce la conversione della valuta con fallback multipli"""
        if not ('valuta' in data and 'importo' in data):
            return data

        currency = normalize_currency(data['valuta'])
        data['valuta'] = currency
        try:
            amount = float(str(data['importo']).replace(',', '.'))
        except (TypeError, ValueError):
            self.log_message.emit(f"Importo non numerico: {data['importo']}")
            return data
        self.log_message.emit(f"Valuta originale: {currency}, Importo: {amount}")

        if currency == "EUR":
            data['importo_eur'] = round(amount, 2)
            return data

        try:
            rate, source = await self.get_conversion_rate(currency)
            if rate:
                data['importo_eur'] = round(amount * rate, 2)
                data['tasso_cambio'] = rate
                data['fonte_cambio'] = source
                self.log_message.emit(
                    f"Conversione: {amount} {currency} = {data['importo_eur']} EUR (Fonte: {source})"
                )
            else:
                self.log_message.emit("Conversione non possibile da nessuna fonte")

        except Exception as e:
            self.log_message.emit(f"Errore conversione: {str(e)}")

        return data

    async def get_conversion_rate(self, currency: str) -> Tuple[Optional[float], Optional[str]]:
        """Ottiene il tasso di conversione provando diversi servizi"""
        manager = self.currency_manager
        if manager is None:
            return None, None

        services = [
            (manager.try_exchangerate_api, "ExchangeRate API"),
            (manager.try_forex_python, "Forex Python"),
            (manager.try_fixer_io, "Fixer.io"),
            (manager.get_fallback_rate, "Fallback"),
        ]

        for service, name in services:
            try:
                rate = service(currency, 'EUR')
                if asyncio.iscoroutine(rate):
                    rate = await rate
                if isinstance(rate, tuple):
                    rate, _ = rate
                if rate:
                    return rate, name
            except Exception as e:
                self.log_message.emit(f"Errore con {name}: {str(e)}")

        return None, None

    def run(self):
        """Esegue il processo principale di analisi"""
        loop = None
        try:
            if self.client is None:
                raise ValueError("API key mancante: configura il servizio di analisi")

            self.log_message.emit(f"Avvio analisi scontrino: {os.path.basename(self.image_path)}")
            self.progress.emit(f"Analisi di {os.path.basename(self.image_path)}...")

            image_base64 = self.encode_image()
            analysis_text = self.extract_text_from_image(image_base64)
            self.log_message.emit(f"Testo estratto: {analysis_text}")

            result = self.process_chains(analysis_text)
            if asyncio.iscoroutine(result):
                loop = asyncio.new_event_loop()
                asyncio.set_event_loop(loop)
                result = loop.run_until_complete(result)

            self.log_message.emit("Processo completato con successo")
            self.finished.emit(result)

        except Exception as e:
            error_msg = f"Errore elaborazione: {str(e)}"
            self.log_message.emit(error_msg)
            self.error.emit(error_msg)
        finally:
            if loop is not None:
                loop.close()

    def encode_image(self) -> str:
        """Codifica l'immagine in base64"""
        with open(self.image_path, "rb") as image_file:
            return base64.b64encode(image_file.read()).decode('utf-8')

    def extract_text_from_image(self, image_base64: str) -> str:
        """Estrae i dati dall'immagine con il modello vision scelto"""
        ext = os.path.splitext(self.image_path or "")[1].lower()
        mime = _MIME_TYPES.get(ext, "image/jpeg")
        completion = self.client.chat.completions.create(
            model=self.llm.model,
            messages=[{
                "role": "user",
                "content": [{
                    "type": "text",
                    "text": """Analizza questo scontrino ed estrai:
{
    "data": "data scontrino",
    "importo": numero,
    "valuta": "codice valuta",
    "esercente": "nome",
    "luogo": "località"
}
Rispondi SOLO con il JSON."""
                }, {
                    "type": "image_url",
                    "image_url": {
                        "url": f"data:{mime};base64,{image_base64}"
                    }
                }]
            }],
            max_tokens=self.llm.max_tokens
        )
        return completion.choices[0].message.content.strip()
