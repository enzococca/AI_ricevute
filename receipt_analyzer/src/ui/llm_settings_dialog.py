"""Finestra di scelta del servizio che legge gli scontrini."""

from PyQt5.QtWidgets import (QComboBox, QDialog, QDialogButtonBox, QFormLayout, QLabel,
                             QLineEdit, QMessageBox, QVBoxLayout)

from ..utils import llm_settings as ls


class LlmSettingsDialog(QDialog):
    def __init__(self, parent=None):
        super().__init__(parent)
        self.setWindowTitle("Servizio di analisi scontrini")
        self.setMinimumWidth(480)

        layout = QVBoxLayout(self)
        intro = QLabel("Scegli il servizio che legge le foto degli scontrini. "
                       "Google Gemini è gratuito: basta una chiave del tuo account Google.")
        intro.setWordWrap(True)
        layout.addWidget(intro)

        form = QFormLayout()
        self.provider = QComboBox()
        for pid in ls.PROVIDER_ORDER:
            self.provider.addItem(ls.PROVIDERS[pid]["label"], pid)
        form.addRow("Servizio:", self.provider)

        self.url = QLineEdit()
        self.url_label = QLabel("Indirizzo:")
        form.addRow(self.url_label, self.url)

        self.key = QLineEdit()
        self.key.setEchoMode(QLineEdit.Password)
        self.key_label = QLabel("Chiave:")
        form.addRow(self.key_label, self.key)

        self.key_link = QLabel()
        self.key_link.setOpenExternalLinks(True)
        form.addRow("", self.key_link)

        self.model = QLineEdit()
        form.addRow("Modello:", self.model)
        layout.addLayout(form)

        note = QLabel("Le chiavi restano solo su questo computer. Le foto vengono inviate al servizio scelto.")
        note.setWordWrap(True)
        layout.addWidget(note)

        buttons = QDialogButtonBox(QDialogButtonBox.Save | QDialogButtonBox.Cancel)
        buttons.accepted.connect(self._save)
        buttons.rejected.connect(self.reject)
        layout.addWidget(buttons)

        self.provider.currentIndexChanged.connect(self._load_provider)
        self.provider.setCurrentIndex(ls.PROVIDER_ORDER.index(ls.current_provider()))
        self._load_provider()

    def _pid(self) -> str:
        return self.provider.currentData()

    def _load_provider(self):
        pid = self._pid()
        p = ls.PROVIDERS[pid]
        ask_url = p["base_url"] == ""
        self.url_label.setVisible(ask_url)
        self.url.setVisible(ask_url)
        self.url.setPlaceholderText("localhost" if pid == "ollama" else "https://.../v1")
        self.url.setText(ls.saved_url(pid) or ("localhost" if pid == "ollama" else ""))

        ask_key = p["needs_key"] or pid == "custom"
        has_key = bool(ls.find_key(pid))
        self.key_label.setVisible(ask_key)
        self.key.setVisible(ask_key)
        self.key.clear()
        self.key.setPlaceholderText("già salvata: lascia vuoto per non cambiarla" if has_key else p["key_hint"])
        self.key_link.setVisible(bool(p["key_url"]))
        if p["key_url"]:
            self.key_link.setText(f'<a href="{p["key_url"]}">Ottieni una chiave</a>')

        self.model.setText(ls.saved_model(pid))
        self.model.setPlaceholderText(p["model"] or "nome del modello (deve leggere immagini)")

    def _save(self):
        pid = self._pid()
        key = self.key.text().strip()
        if pid == "openai" and key and not key.startswith("sk-"):
            QMessageBox.warning(self, "Chiave non valida", "La chiave OpenAI inizia con 'sk-'.")
            return
        effective = key or ls.find_key(pid)
        if ls.resolve(pid, self.model.text(), self.url.text(), effective) is None:
            QMessageBox.warning(self, "Impostazioni incomplete",
                                "Manca la chiave, l'indirizzo o il modello per il servizio scelto.")
            return
        if key:
            ls.save_key(pid, key)
        ls.save_settings(pid, self.model.text(), self.url.text())
        self.accept()
