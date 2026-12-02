"""
Monitoraggio della cartella "da_elaborare": ogni nuova immagine viene
segnalata al thread GUI, che la elabora come un caricamento manuale.
"""

import os

from watchdog.events import FileSystemEventHandler

from ..utils.config import IMAGE_EXTENSIONS


class ReceiptWatcher(FileSystemEventHandler):
    def __init__(self, processor):
        self.processor = processor

    def _notify(self, path: str):
        if os.path.splitext(path)[1].lower() in IMAGE_EXTENSIONS:
            # Emesso da thread watchdog: Qt lo consegna in coda al thread GUI
            self.processor.file_detected.emit(path)

    def on_created(self, event):
        if not event.is_directory:
            self._notify(event.src_path)

    def on_moved(self, event):
        if not event.is_directory:
            self._notify(event.dest_path)
