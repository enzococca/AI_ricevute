"""
Finestra principale dell'applicazione.
"""

import os
import time
import json
import shutil
from datetime import datetime

import pandas as pd
from watchdog.observers import Observer

from PyQt5.QtGui import QTextCharFormat, QColor, QFont, QDesktopServices
from PyQt5.QtWidgets import (QMainWindow, QVBoxLayout, QHBoxLayout, QPushButton, QTableWidget,
    QTableWidgetItem, QFileDialog, QLabel, QHeaderView, QWidget, QTextEdit, QInputDialog,
    QLineEdit)
from PyQt5.QtCore import pyqtSignal, pyqtSlot, QTimer, QUrl

from ..agents.expense_analyzer import ExpenseAnalysisAgent
from ..services.receipt_watcher import ReceiptWatcher
from ..workers.processing import ProcessingWorker
from ..agents.date_formatter import DateFormatterAgent
from ..models.currency_manager import CurrencyConversionManager
from ..services.receipt_analyzer import ReceiptAnalysisChain
from ..agents.file_agent import FileAgent
from ..agents.ocr_agent import OCRAgent
from ..utils import api_keys
from ..utils import llm_settings
from .llm_settings_dialog import LlmSettingsDialog
from ..utils.currency import normalize_currency
from ..utils.config import (DATA_DIR, WATCH_DIR, INBOX_DIR, REPORTS_DIR, EXCEL_PATH,
                            FONTS_DIR, CONFIG_DIR, IMAGE_EXTENSIONS,
                            RAG_STORAGE_DIR, RAG_OUTPUT_DIR)
from ..services.rag_service import RagReceiptService
from ..workers.rag_workers import RagIndexWorker, RagQueryWorker

EXCHANGE_SKIP_MARKER = os.path.join(CONFIG_DIR, ".exchange_key_skip")


def rag_available() -> bool:
    """RAG-Anything è opzionale (pesante): non è incluso negli eseguibili."""
    import importlib.util
    return importlib.util.find_spec("raganything") is not None

# Tassi statici usati solo se il worker non è riuscito a convertire
STATIC_EUR_RATES = {
    "EUR": 1.0,
    "OMR": 2.42,
    "AED": 0.25,
    "USD": 0.92,
}


class ConsoleWidget(QWidget):
    log_signal = pyqtSignal(str, str)  # message, level

    def __init__(self, parent=None):
        super().__init__(parent)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)

        # Console text widget
        self.console = QTextEdit()
        self.console.setReadOnly(True)
        self.console.setFont(QFont('Consolas', 10))
        self.console.setStyleSheet("""
            QTextEdit {
                background-color: black;
                color: white;
                border: 1px solid #333;
            }
        """)
        layout.addWidget(self.console)

        # Configure text formats
        self.formats = {
            'error': self._create_format('red'),
            'warning': self._create_format('yellow'),
            'info': self._create_format('green'),
            'timestamp': self._create_format('cyan')
        }

        # Connect signal
        self.log_signal.connect(self._log_message)

    def _create_format(self, color):
        fmt = QTextCharFormat()
        fmt.setForeground(QColor(color))
        return fmt

    def log(self, message, level='info'):
        self.log_signal.emit(message, level)

    def _log_message(self, message, level):
        cursor = self.console.textCursor()
        cursor.movePosition(cursor.End)

        # Add timestamp
        timestamp = datetime.now().strftime("%H:%M:%S")
        cursor.insertText(f"{timestamp} ", self.formats['timestamp'])

        # Add message with level format
        cursor.insertText(f"{message}\n", self.formats.get(level, self.formats['info']))

        # Scroll to bottom
        self.console.setTextCursor(cursor)
        self.console.ensureCursorVisible()



class ReceiptProcessor(QMainWindow):
    # Segnale per il logging (può essere emesso da qualunque thread)
    log_signal = pyqtSignal(str)
    # Segnale emesso dal watcher della cartella "da_elaborare"
    file_detected = pyqtSignal(str)

    def __init__(self):
        super().__init__()
        self.setWindowTitle("Analisi Scontrini con IA")
        self.setGeometry(100, 100, 1200, 800)
        self.setup_ui()

        self.log_signal.connect(self.log_action)
        self.file_detected.connect(self.on_file_detected)

        self.data = []
        self.current_workers = []
        self.observer = None
        self.rag_service = None          # creato lazy: serve la chiave API
        self._rag_workers = []           # mantiene i riferimenti (evita GC dei QThread)

        # Agenti
        self.date_formatter = DateFormatterAgent()
        self.file_agent = FileAgent(WATCH_DIR)
        self.ocr_agent = OCRAgent()

        # API key e servizi
        self.openai_api_key = api_keys.find_openai_key()  # usata anche dalla ricerca RAG
        self.llm_config = llm_settings.load_config()
        self.currency_conversion_manager = CurrencyConversionManager(
            self, exchange_api_key=self._load_exchange_key()
        )
        self.receipt_analysis_chain = None

        self.log_action(f"Cartella dati: {DATA_DIR}")
        self.log_action(f"Copia le immagini in '{INBOX_DIR}' per elaborarle automaticamente.")

        self.start_watching()
        # Chiede il servizio di analisi dopo che la finestra è visibile
        QTimer.singleShot(0, self._ensure_analysis_chain)

    # ------------------------------------------------------------------ setup
    def _load_exchange_key(self):
        key = api_keys.find_exchange_key()
        if key or os.path.exists(EXCHANGE_SKIP_MARKER):
            return key
        key = api_keys.ask_exchange_key(self)
        if key is None:
            # Non richiedere di nuovo a ogni avvio
            try:
                open(EXCHANGE_SKIP_MARKER, "w").close()
            except OSError:
                pass
        return key

    def _ensure_analysis_chain(self) -> bool:
        """Garantisce che servizio di analisi e catena LLM siano pronti."""
        if self.receipt_analysis_chain is not None:
            return True
        if self.llm_config is None and LlmSettingsDialog(self).exec_():
            self.llm_config = llm_settings.load_config()
        if self.llm_config is None:
            self.log_action("Servizio di analisi non configurato: l'analisi degli scontrini è disabilitata.", "warning")
            self.status_label.setText("Servizio di analisi non configurato: premi 'Servizio di analisi'")
            return False
        try:
            self.receipt_analysis_chain = ReceiptAnalysisChain(self, self.llm_config)
            self.log_action(f"Analisi scontrini con {self.llm_config.label} ({self.llm_config.model})")
            return True
        except Exception as e:
            self.handle_error(f"Impossibile inizializzare l'analisi: {str(e)}")
            return False

    def configure_llm(self):
        """Cambia il servizio che legge gli scontrini (Gemini, OpenAI, Ollama...)."""
        if LlmSettingsDialog(self).exec_():
            self.llm_config = llm_settings.load_config()
            self.receipt_analysis_chain = None
            self._ensure_analysis_chain()

    def log_action(self, message: str, level: str = "info"):
        """Logga un'azione nella finestra dei log."""
        print(f"[{level}] {message}")
        self.log_widget.log(message, level)

    def setup_ui(self):
        central_widget = QWidget()
        self.setCentralWidget(central_widget)
        layout = QVBoxLayout(central_widget)

        # Pulsante per caricare gli scontrini
        self.load_button = QPushButton("Carica Scontrini")
        self.load_button.setMinimumHeight(40)
        self.load_button.clicked.connect(self.load_receipts)
        layout.addWidget(self.load_button)

        # Status Label
        self.status_label = QLabel("Pronto")
        self.status_label.setWordWrap(True)
        layout.addWidget(self.status_label)

        # Tabella risultati
        self.table = QTableWidget()
        self.table.setColumnCount(8)
        self.table.setHorizontalHeaderLabels([
            "Data", "Importo", "Valuta",
            "Importo (EUR)", "Descrizione", "Categoria", "Sottocategoria",
            "File"
        ])
        header = self.table.horizontalHeader()
        header.setSectionResizeMode(QHeaderView.Stretch)
        layout.addWidget(self.table)

        # Widget per i log degli agenti
        self.log_widget = ConsoleWidget()
        layout.addWidget(self.log_widget)

        buttons = QHBoxLayout()
        self.export_button = QPushButton("Esporta PDF")
        self.export_button.setMinimumHeight(40)
        self.export_button.clicked.connect(self.export_to_pdf)
        buttons.addWidget(self.export_button)

        self.excel_button = QPushButton("Aggiorna Excel")
        self.excel_button.setMinimumHeight(40)
        self.excel_button.clicked.connect(self.save_to_excel)
        buttons.addWidget(self.excel_button)

        self.folder_button = QPushButton("Apri cartella dati")
        self.folder_button.setMinimumHeight(40)
        self.folder_button.clicked.connect(
            lambda: QDesktopServices.openUrl(QUrl.fromLocalFile(DATA_DIR)))
        buttons.addWidget(self.folder_button)

        self.llm_button = QPushButton("Servizio di analisi")
        self.llm_button.setMinimumHeight(40)
        self.llm_button.clicked.connect(self.configure_llm)
        buttons.addWidget(self.llm_button)
        layout.addLayout(buttons)

        # --- Sezione "Chiedi ai tuoi scontrini" (RAG) ---
        self.rag_question = QLineEdit()
        self.rag_question.setPlaceholderText(
            "Es: quanto ho speso in ristoranti a gennaio?"
        )
        self.rag_question.returnPressed.connect(self.ask_receipts)

        self.rag_ask_button = QPushButton("Chiedi")
        self.rag_ask_button.setMinimumHeight(40)
        self.rag_ask_button.clicked.connect(self.ask_receipts)

        self.rag_backfill_button = QPushButton("Indicizza archivio")
        self.rag_backfill_button.setMinimumHeight(40)
        self.rag_backfill_button.clicked.connect(self.backfill_rag_index)

        rag_row = QHBoxLayout()
        rag_row.addWidget(self.rag_question)
        rag_row.addWidget(self.rag_ask_button)
        rag_row.addWidget(self.rag_backfill_button)
        layout.addLayout(rag_row)

        self.rag_answer = QTextEdit()
        self.rag_answer.setReadOnly(True)
        self.rag_answer.setPlaceholderText("La risposta apparira' qui...")
        self.rag_answer.setMaximumHeight(160)
        layout.addWidget(self.rag_answer)

        if not rag_available():
            for w in (self.rag_question, self.rag_ask_button, self.rag_backfill_button):
                w.setEnabled(False)
            self.rag_answer.setPlaceholderText(
                "Ricerca negli scontrini non disponibile in questa versione: "
                "esegui da sorgente con 'pip install -r requirements-rag.txt'."
            )

    # -------------------------------------------------------------- analisi
    def analyze_expenses(self):
        """Analisi completa delle spese usando ExpenseAnalysisAgent."""
        try:
            expense_agent = ExpenseAnalysisAgent(EXCEL_PATH)
            analysis_result = expense_agent.analyze_expenses()

            self.status_label.setText(analysis_result)
            self.log_action(f"Analisi spese completata: {analysis_result}")

            if os.path.exists(EXCEL_PATH):
                df = pd.read_excel(EXCEL_PATH)
                total_spent = df['Importo (EUR)'].sum()
                self.log_action(f"Totale spese: {total_spent:.2f} EUR")
                self.log_action(f"Numero totale transazioni: {len(df)}")

        except Exception as e:
            self.handle_error(f"Errore nell'analisi delle spese: {str(e)}")

    def _unique_archive_path(self, ext: str) -> str:
        date_str = time.strftime('%Y%m%d_%H%M%S')
        candidate = os.path.join(WATCH_DIR, f"Scontrino_{date_str}{ext}")
        n = 1
        while os.path.exists(candidate):
            candidate = os.path.join(WATCH_DIR, f"Scontrino_{date_str}_{n}{ext}")
            n += 1
        return candidate

    def process_and_move_file(self, original_path: str):
        """
        Controlla duplicati, ottimizza l'immagine e la archivia in WATCH_DIR.
        Ritorna (percorso_archiviato, hash) oppure (None, None) se duplicato/errore.
        """
        try:
            file_hash = self.file_agent.file_hash(original_path)
            if self.file_agent.is_duplicate(original_path):
                self.log_action(f"File duplicato ignorato: {os.path.basename(original_path)}", "warning")
                return None, None

            optimized_path = self.ocr_agent.optimize_image(original_path)
            if optimized_path != original_path:
                self.log_action(f"Immagine ottimizzata: {os.path.basename(original_path)}")

            ext = os.path.splitext(optimized_path)[1].lower() or ".jpg"
            new_path = self._unique_archive_path(ext)
            shutil.copy2(optimized_path, new_path)

            if optimized_path != original_path:
                try:
                    os.remove(optimized_path)
                except OSError:
                    pass

            return new_path, file_hash

        except Exception as e:
            self.handle_error(f"Errore nel processamento del file: {str(e)}")
            return None, None

    def update_table(self):
        try:
            self.table.setRowCount(len(self.data))
            for row, item in enumerate(self.data):
                self.table.setItem(row, 0, QTableWidgetItem(str(item["Data"])))
                self.table.setItem(row, 1, QTableWidgetItem(f"{float(item['Importo']):.3f}"))
                self.table.setItem(row, 2, QTableWidgetItem(item["Valuta"]))
                self.table.setItem(row, 3, QTableWidgetItem(f"{float(item['Importo (EUR)']):.2f}"))
                self.table.setItem(row, 4, QTableWidgetItem(item["Descrizione"]))
                self.table.setItem(row, 5, QTableWidgetItem(item["Categoria"]))
                self.table.setItem(row, 6, QTableWidgetItem(item["Sottocategoria"]))
                self.table.setItem(row, 7, QTableWidgetItem(item["File"]))

        except Exception as e:
            self.handle_error(f"Errore nell'aggiornamento della tabella: {str(e)}")

    normalize_currency = staticmethod(normalize_currency)

    def convert_to_eur(self, amount: float, currency: str = "OMR") -> float:
        """Conversione di riserva con tassi statici (se il worker non ha convertito)."""
        try:
            currency = self.normalize_currency(currency)
            amount = float(str(amount).replace(',', '.')) if isinstance(amount, str) else float(amount)
            rate = STATIC_EUR_RATES.get(currency)
            if rate is None:
                self.log_action(f"Nessun tasso disponibile per {currency}: importo EUR non convertito", "warning")
                rate = 1.0
            return round(amount * rate, 2)

        except Exception as e:
            self.handle_error(f"Errore nella conversione valuta: {str(e)}")
            return 0.0

    # ---------------------------------------------------------- caricamento
    def load_receipts(self):
        """Selezione manuale delle immagini da analizzare."""
        if not self._ensure_analysis_chain():
            return

        files, _ = QFileDialog.getOpenFileNames(
            self,
            "Seleziona Scontrini",
            os.path.expanduser("~"),
            "Immagini (*.png *.jpg *.jpeg *.webp *.heic *.heif);;Tutti i file (*.*)"
        )
        for file_path in files:
            self.process_file(file_path)

    @pyqtSlot(str)
    def on_file_detected(self, path: str):
        """Nuovo file nella cartella monitorata: attendi che la copia sia completa."""
        self.log_action(f"Nuovo file rilevato: {os.path.basename(path)}")
        QTimer.singleShot(1500, lambda: self._process_inbox_file(path))

    def _process_inbox_file(self, path: str):
        if not os.path.exists(path):
            return
        if self.process_file(path):
            try:
                os.remove(path)  # l'originale è stato archiviato in WATCH_DIR
            except OSError:
                pass

    def process_file(self, file_path: str) -> bool:
        """Archivia il file e avvia l'analisi in un thread separato."""
        if os.path.splitext(file_path)[1].lower() not in IMAGE_EXTENSIONS:
            self.log_action(f"Formato non supportato: {os.path.basename(file_path)}", "warning")
            return False
        if not self._ensure_analysis_chain():
            return False

        processed_path, file_hash = self.process_and_move_file(file_path)
        if processed_path is None:
            return False

        self.status_label.setText("Elaborazione in corso...")
        worker = ProcessingWorker(self, llm=self.llm_config,
                                  currency_manager=self.currency_conversion_manager)
        worker.setup(processed_path, self.receipt_analysis_chain)

        worker.finished.connect(lambda data, fp=processed_path: self.handle_results(data, fp))
        worker.error.connect(self.handle_error)
        worker.error.connect(lambda _msg, h=file_hash: self.file_agent.forget(h))
        worker.progress.connect(self.status_label.setText)
        worker.log_message.connect(self.log_action)
        worker.category_requested.connect(lambda name, w=worker: self.ask_category(w, name))
        # QThread.finished (fine del thread) per rimuovere il riferimento
        QThreadFinished = super(ProcessingWorker, worker).finished
        QThreadFinished.connect(lambda w=worker: self._cleanup_worker(w))

        self.current_workers.append(worker)
        worker.start()
        return True

    def _cleanup_worker(self, worker):
        if worker in self.current_workers:
            self.current_workers.remove(worker)
        worker.deleteLater()
        if not self.current_workers and self.status_label.text().startswith("Analisi"):
            self.status_label.setText("Pronto")

    def ask_category(self, worker, file_name: str):
        """Mostra il dialogo per la categoria manuale (thread GUI)."""
        category, ok = QInputDialog.getText(
            self,
            "Inserisci Categoria",
            f"Non è stato possibile identificare la categoria di '{file_name}'.\nInseriscila manualmente:"
        )
        worker.provide_category(category.strip() if ok and category.strip() else None)

    def handle_results(self, data: dict, file_path: str):
        try:
            if isinstance(data, str):
                data = json.loads(data)

            raw_date = data.get("data") or data.get("date", "N/A")
            formatted_date = self.date_formatter.format_date(raw_date)
            valuta = self.normalize_currency(data.get("valuta", ""))

            try:
                importo = float(str(data.get("importo", 0)).replace(',', '.'))
            except (ValueError, TypeError):
                importo = 0.0

            if data.get("importo_eur") is not None:
                importo_eur = float(data["importo_eur"])
            else:
                importo_eur = self.convert_to_eur(importo, valuta)

            esercente = data.get("esercente", "") or ""
            luogo = data.get("luogo", "") or ""
            descrizione = f"{esercente} - {luogo}".strip(" -")

            categoria = "Altro"
            sottocategoria = ""
            if isinstance(data.get("categorization"), dict):
                cat_data = data["categorization"].get("categoria", {})
                if isinstance(cat_data, dict):
                    categoria = cat_data.get("categoria", "Altro") or "Altro"
                    sottocategoria = cat_data.get("sottocategoria", "") or ""

            row_data = {
                "Data": formatted_date,
                "Importo": importo,
                "Valuta": valuta,
                "Importo (EUR)": importo_eur,
                "Descrizione": descrizione,
                "Categoria": categoria,
                "Sottocategoria": sottocategoria,
                "File": os.path.basename(file_path)
            }

            self.log_action(f"Dati processati: {row_data}")
            self.data.append(row_data)
            self.index_receipt_in_rag(row_data, file_path)
            self.update_table()
            self.save_to_excel()

        except Exception as e:
            self.handle_error(f"Errore nell'elaborazione dei risultati: {str(e)}")

    def handle_error(self, error_msg: str):
        self.status_label.setText(f"Errore: {error_msg}")
        self.log_action(error_msg, "error")

    # ------------------------------------------------------------------- RAG
    def _get_rag_service(self):
        """Crea il servizio RAG al primo utilizzo, riusando la chiave OpenAI."""
        if self.rag_service is None:
            if not rag_available():
                raise RuntimeError("libreria raganything non installata")
            if not self.openai_api_key:
                raise RuntimeError("API key OpenAI mancante")
            self.rag_service = RagReceiptService(
                api_key=self.openai_api_key,
                storage_dir=RAG_STORAGE_DIR,
                output_dir=RAG_OUTPUT_DIR,
                logger=self.log_signal.emit,  # thread-safe: chiamato dai worker
            )
        return self.rag_service

    def _start_rag_worker(self, worker):
        # I worker RAG non ridefiniscono `finished`: è il QThread.finished (fine thread)
        worker.finished.connect(
            lambda w=worker: w in self._rag_workers and self._rag_workers.remove(w)
        )
        self._rag_workers.append(worker)
        worker.start()

    def index_receipt_in_rag(self, row_data, image_path):
        """Indicizza in background lo scontrino appena elaborato (se il RAG è disponibile)."""
        if not rag_available():
            return
        try:
            service = self._get_rag_service()
        except Exception as e:
            self.log_action(f"RAG non disponibile: {e}", "warning")
            return
        worker = RagIndexWorker(service, row_data=row_data, image_path=image_path)
        worker.done.connect(self.log_action)
        worker.error.connect(lambda msg: self.log_action(msg, "error"))
        self._start_rag_worker(worker)

    def ask_receipts(self):
        """Esegue la domanda dell'utente sull'archivio scontrini."""
        if not self.rag_ask_button.isEnabled():
            return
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
        self._start_rag_worker(worker)

    def _on_rag_answer(self, text):
        self.rag_answer.setPlainText(text)
        self.rag_ask_button.setEnabled(True)

    def backfill_rag_index(self):
        """Indicizza tutto l'archivio scontrini esistente."""
        try:
            service = self._get_rag_service()
        except Exception as e:
            self.log_action(f"RAG non disponibile: {e}", "warning")
            return
        self.log_action("Avvio indicizzazione archivio...")
        self.rag_backfill_button.setEnabled(False)
        worker = RagIndexWorker(
            service, backfill=True, excel_path=EXCEL_PATH, scontrini_dir=WATCH_DIR
        )
        worker.done.connect(self.log_action)
        worker.error.connect(lambda msg: self.log_action(msg, "error"))
        worker.finished.connect(lambda: self.rag_backfill_button.setEnabled(True))
        self._start_rag_worker(worker)

    # ---------------------------------------------------------------- export
    def save_to_excel(self):
        try:
            os.makedirs(REPORTS_DIR, exist_ok=True)

            formatted_data = []
            for item in self.data:
                try:
                    importo_originale = float(str(item['Importo']).replace(',', '.'))
                    importo_eur = float(str(item['Importo (EUR)']).replace(',', '.'))
                except ValueError as e:
                    self.log_action(f"Errore conversione importo: {str(e)}", "warning")
                    importo_originale = 0.0
                    importo_eur = 0.0

                formatted_data.append({
                    'Data': item['Data'],
                    'Importo Originale': importo_originale,
                    'Valuta': item['Valuta'],
                    'Importo (EUR)': importo_eur,
                    'Descrizione': item.get('Descrizione', ''),
                    'Categoria': item.get('Categoria', ''),
                    'Sottocategoria': item.get('Sottocategoria', ''),
                    'File': item['File']
                })

            df = pd.DataFrame(formatted_data, columns=[
                'Data', 'Importo Originale', 'Valuta', 'Importo (EUR)',
                'Descrizione', 'Categoria', 'Sottocategoria', 'File'])

            if os.path.exists(EXCEL_PATH):
                existing_df = pd.read_excel(EXCEL_PATH)
                existing_df['Importo Originale'] = pd.to_numeric(existing_df['Importo Originale'], errors='coerce')
                existing_df['Importo (EUR)'] = pd.to_numeric(existing_df['Importo (EUR)'], errors='coerce')

                combined_df = pd.concat([existing_df, df], ignore_index=True)
                df = combined_df.drop_duplicates(
                    subset=['Data', 'Importo Originale', 'Descrizione', 'Categoria', 'Sottocategoria'],
                    keep='last'
                )

            with pd.ExcelWriter(EXCEL_PATH, engine='xlsxwriter') as writer:
                df.to_excel(writer, index=False, sheet_name='Scontrini')
                workbook = writer.book
                worksheet = writer.sheets['Scontrini']

                money_format = workbook.add_format({'num_format': '#,##0.00'})
                worksheet.set_column('A:A', 15)               # Data
                worksheet.set_column('B:B', 15, money_format)  # Importo Originale
                worksheet.set_column('C:C', 10)               # Valuta
                worksheet.set_column('D:D', 15, money_format)  # Importo (EUR)
                worksheet.set_column('E:E', 40)               # Descrizione
                worksheet.set_column('F:F', 20)               # Categoria
                worksheet.set_column('G:G', 25)               # Sottocategoria
                worksheet.set_column('H:H', 25)               # File

            self.status_label.setText(f"Dati salvati in: {EXCEL_PATH}")

        except PermissionError:
            self.handle_error(f"Impossibile scrivere {EXCEL_PATH}: il file è aperto in Excel? Chiudilo e riprova.")
        except Exception as e:
            self.handle_error(f"Errore nel salvataggio Excel: {str(e)}")

    def _font_paths(self):
        """Trova i font NotoSans (inclusi nell'app) o li scarica nella cartella dati."""
        regular, bold = "NotoSans-Regular.ttf", "NotoSans-Bold.ttf"
        for folder in (FONTS_DIR, os.path.join(DATA_DIR, "fonts")):
            r, b = os.path.join(folder, regular), os.path.join(folder, bold)
            if os.path.exists(r) and os.path.exists(b):
                return r, b

        folder = os.path.join(DATA_DIR, "fonts")
        os.makedirs(folder, exist_ok=True)
        self.status_label.setText("Scaricamento font in corso...")
        import urllib.request
        base = "https://github.com/googlefonts/noto-fonts/raw/main/hinted/ttf/NotoSans/"
        r, b = os.path.join(folder, regular), os.path.join(folder, bold)
        urllib.request.urlretrieve(base + regular, r)
        urllib.request.urlretrieve(base + bold, b)
        return r, b

    @staticmethod
    def _arabic_font_paths():
        r = os.path.join(FONTS_DIR, "NotoSansArabic-Regular.ttf")
        b = os.path.join(FONTS_DIR, "NotoSansArabic-Bold.ttf")
        return (r, b) if os.path.exists(r) and os.path.exists(b) else None

    def export_to_pdf(self):
        """Esporta i dati in PDF con supporto Unicode usando FPDF2."""
        from fpdf import FPDF
        import arabic_reshaper
        from bidi.algorithm import get_display

        def process_text(text):
            try:
                return get_display(arabic_reshaper.reshape(str(text)))
            except Exception:
                return str(text)

        class PDF(FPDF):
            def __init__(self, font_regular, font_bold, arabic_fonts=None):
                super().__init__(orientation='L', unit='mm', format='A4')
                # Larghezza utile A4 orizzontale: 297 - 2*10 = 277 mm
                self.col_widths = {
                    "Data": 22,
                    "Importo": 22,
                    "Valuta": 14,
                    "EUR": 20,
                    "Descrizione": 74,
                    "Categoria": 35,
                    "Sottocategoria": 36,
                    "File": 54
                }
                self.add_font("NotoSans", fname=font_regular)
                self.add_font("NotoSans", fname=font_bold, style="B")
                if arabic_fonts:
                    # Font di riserva per i caratteri arabi (scontrini Medio Oriente)
                    self.add_font("NotoSansArabic", fname=arabic_fonts[0])
                    self.add_font("NotoSansArabic", fname=arabic_fonts[1], style="B")
                    self.set_fallback_fonts(["NotoSansArabic"])
                self.set_auto_page_break(auto=True, margin=15)

            def header(self):
                self.set_font("NotoSans", "B", 16)
                self.cell(0, 10, "Report Scontrini", align="C")
                self.ln()
                self.set_font("NotoSans", size=10)
                self.cell(0, 5, f"Generato il: {time.strftime('%d/%m/%Y %H:%M:%S')}", align="R")
                self.ln(10)

                self.set_font("NotoSans", "B", 9)
                self.set_fill_color(230, 230, 230)
                x_pos = 10
                y = self.get_y()
                for header, width in self.col_widths.items():
                    self.set_xy(x_pos, y)
                    self.cell(width, 8, header, border=1, align="C", fill=True)
                    x_pos += width
                self.ln(8)

            def footer(self):
                self.set_y(-15)
                self.set_font("NotoSans", size=8)
                self.cell(0, 10, f'Pagina {self.page_no()}', align="C")

            def add_row(self, data):
                self.set_font("NotoSans", size=8)
                line_h = 5
                wrapped = {}
                n_lines = 1
                for key, width in self.col_widths.items():
                    text = process_text(data.get(key, ""))
                    if key in ("Descrizione", "Categoria", "Sottocategoria", "File"):
                        lines = self.wrap_text(text, width - 2)
                    else:
                        lines = [text]
                    wrapped[key] = lines
                    n_lines = max(n_lines, len(lines))
                row_h = n_lines * line_h

                if self.get_y() + row_h > self.h - 20:
                    self.add_page()

                x = 10
                y = self.get_y()
                for key, width in self.col_widths.items():
                    self.rect(x, y, width, row_h)
                    for i, line in enumerate(wrapped[key]):
                        self.set_xy(x, y + i * line_h)
                        align = "L" if len(wrapped[key]) > 1 or key == "Descrizione" else "C"
                        self.cell(width, line_h, line, align=align)
                    x += width
                self.set_xy(10, y + row_h)

            def wrap_text(self, text, width):
                lines, current = [], ""
                for word in str(text).split():
                    # Spezza parole più lunghe della colonna (es. nomi file)
                    while self.get_string_width(word) > width:
                        cut = len(word)
                        while cut > 1 and self.get_string_width(word[:cut]) > width:
                            cut -= 1
                        if current:
                            lines.append(current)
                            current = ""
                        lines.append(word[:cut])
                        word = word[cut:]
                    test = f"{current} {word}".strip()
                    if self.get_string_width(test) <= width:
                        current = test
                    else:
                        if current:
                            lines.append(current)
                        current = word
                if current:
                    lines.append(current)
                return lines or [""]

        try:
            font_regular, font_bold = self._font_paths()

            rows = self.prepare_data(self.read_excel_data())
            if not rows:
                self.status_label.setText("Nessun dato da esportare: carica prima degli scontrini.")
                return

            pdf = PDF(font_regular, font_bold, self._arabic_font_paths())
            pdf.add_page()

            for item in rows:
                pdf.add_row({
                    "Data": str(item.get("Data", "")),
                    "Importo": f"{float(item.get('Importo Originale', 0)):.3f}",
                    "Valuta": str(item.get("Valuta", "")),
                    "EUR": f"{float(item.get('Importo (EUR)', 0)):.2f}",
                    "Descrizione": str(item.get("Descrizione", "")),
                    "Categoria": str(item.get("Categoria", "Non specificata")),
                    "Sottocategoria": str(item.get("Sottocategoria", "")),
                    "File": str(item.get("File", ""))
                })

            # Riepilogo
            pdf.add_page()
            pdf.set_font("NotoSans", "B", 12)
            pdf.cell(0, 10, "Riepilogo", align="L")
            pdf.ln()

            total_eur = sum(float(item.get("Importo (EUR)", 0)) for item in rows)
            pdf.set_font("NotoSans", size=10)
            pdf.cell(0, 8, f"Totale spese: {total_eur:.2f} EUR", align="L")
            pdf.ln()
            pdf.cell(0, 8, f"Numero scontrini elaborati: {len(rows)}", align="L")
            pdf.ln(12)

            by_cat = {}
            for item in rows:
                cat = item.get("Categoria") or "Non specificata"
                by_cat[cat] = by_cat.get(cat, 0.0) + float(item.get("Importo (EUR)", 0))
            pdf.set_font("NotoSans", "B", 11)
            pdf.cell(0, 8, "Spese per categoria", align="L")
            pdf.ln()
            pdf.set_font("NotoSans", size=10)
            for cat, tot in sorted(by_cat.items(), key=lambda kv: -kv[1]):
                pdf.cell(0, 7, f"{process_text(cat)}: {tot:.2f} EUR", align="L")
                pdf.ln()

            os.makedirs(REPORTS_DIR, exist_ok=True)
            pdf_filename = f"report_scontrini_{time.strftime('%Y%m%d_%H%M%S')}.pdf"
            pdf_path = os.path.join(REPORTS_DIR, pdf_filename)
            pdf.output(pdf_path)

            self.status_label.setText(f"PDF esportato: {pdf_path}")
            self.log_action(f"PDF esportato: {pdf_path}")

        except Exception as e:
            self.handle_error(f"Errore nell'esportazione PDF: {str(e)}")

    def read_excel_data(self):
        try:
            if not os.path.exists(EXCEL_PATH):
                return []
            df = pd.read_excel(EXCEL_PATH)
            df.columns = df.columns.str.strip()
            df = df.astype(object).fillna("")
            return df.to_dict(orient="records")
        except Exception as e:
            self.log_action(f"Errore nella lettura del file Excel: {str(e)}", "error")
            return []

    def prepare_data(self, data):
        prepared_data = []
        for item in data:
            try:
                prepared_data.append({
                    "Data": self.date_formatter.format_date(item.get("Data", "")),
                    "Importo Originale": float(item.get("Importo Originale") or 0),
                    "Valuta": str(item.get("Valuta", "")),
                    "Importo (EUR)": float(item.get("Importo (EUR)") or 0),
                    "Descrizione": str(item.get("Descrizione", "")),
                    "Categoria": str(item.get("Categoria") or "Non specificata"),
                    "Sottocategoria": str(item.get("Sottocategoria", "")),
                    "File": str(item.get("File", "")),
                })
            except Exception as e:
                self.log_action(f"Riga ignorata nel report ({item}): {str(e)}", "warning")
        return prepared_data

    # ------------------------------------------------------------- watcher
    def start_watching(self):
        try:
            self.observer = Observer()
            self.observer.schedule(ReceiptWatcher(self), INBOX_DIR, recursive=False)
            self.observer.daemon = True
            self.observer.start()
        except Exception as e:
            self.observer = None
            self.log_action(f"Monitoraggio cartella non disponibile: {str(e)}", "warning")

    def closeEvent(self, event):
        """Chiusura pulita: ferma il watcher e i worker."""
        try:
            if self.observer is not None:
                self.observer.stop()
                self.observer.join(timeout=3)
            for worker in list(self.current_workers):
                worker.provide_category(None)  # sblocca eventuali attese
                worker.wait(10000)
            for worker in list(self._rag_workers):
                worker.wait(10000)
        except Exception:
            pass
        super().closeEvent(event)
