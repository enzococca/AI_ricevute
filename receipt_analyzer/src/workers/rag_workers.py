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
