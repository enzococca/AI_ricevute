# Analizzatore Scontrini

Un'applicazione desktop Python per l'automazione della gestione e analisi degli scontrini, con supporto per valute multiple e generazione di report dettagliati.

## Caratteristiche Principali

### 🖥️ Interfaccia Utente
- Interfaccia grafica intuitiva basata su PyQt5
- Visualizzazione dati in formato tabellare
- Area di log per monitoraggio in tempo reale
- Pulsanti per:
  - Caricamento scontrini
  - Esportazione PDF
  - Aggiornamento Excel

### 🔍 Analisi degli Scontrini
- Integrazione con GPT-4o per estrazione dati
- Riconoscimento automatico di:
  - Data
  - Importo
  - Valuta
  - Esercente
- Categorizzazione automatica delle spese
- Standardizzazione dei formati data

### 💱 Gestione Valute
Sistema di conversione multi-livello:
1. ExchangeRate API
2. Forex Python
3. Fixer.io
4. Tassi di fallback predefiniti

Conversione automatica di tutti gli importi in EUR.

### 📊 Archiviazione e Report
- **Excel**: 
  - Salvataggio automatico dei dati
  - Formattazione personalizzata
  
- **PDF**:
  - Report dettagliati
  - Tabelle transazioni
  - Riepiloghi spese
  - Analisi per categoria
  - Dettagli singole transazioni

### 🤖 Ricerca Conversazionale (RAG)
- Indicizzazione automatica degli scontrini elaborati (dati + immagini)
- Domande in linguaggio naturale sull'archivio spese
  (es. "Quanto ho speso in ristoranti a gennaio?")
- Pulsante "Indicizza archivio" per indicizzare gli scontrini già presenti
- Basato su RAG-Anything (multimodale) + OpenAI gpt-4o-mini

**Installazione aggiuntiva** (solo esecuzione da sorgente, non inclusa negli eseguibili perché richiede PyTorch):
```bash
pip install -r requirements-rag.txt   # raganything[all], include MinerU
```

### 🔄 Altre funzionalità
- [x] Monitoraggio cartella automatico (`da_elaborare/`)
- [x] Rilevamento duplicati
- [x] Ottimizzazione immagini
- [x] App mobile iPhone/iPad/Android (`mobile/`)

## 📱 App mobile (iPhone, iPad, Android)

Cartella `mobile/` (Expo / React Native). Fotografi o scegli dalla galleria gli scontrini,
GPT-4o li analizza, l'importo viene convertito in EUR **al tasso del giorno dello scontrino**.

- **Progetti** (es. "Viaggio Oman 2026") con totale in EUR.
- **Coda offline**: senza rete le foto restano in attesa e vengono analizzate al ritorno della connessione.
- **Esporta Excel/PDF** (stesse colonne del desktop) tramite condivisione (AirDrop, Mail, File…).
- **Condividi progetto**: crea un file `.scontrini` (dati + foto). Chi lo riceve lo apre con l'app,
  aggiunge o corregge scontrini e lo rimanda; reimportandolo le modifiche si uniscono
  (per ogni scontrino vince la modifica più recente).
- Servizio di analisi a scelta: **Google Gemini (gratuito)**, OpenAI, OpenRouter (modelli open), Ollama sul proprio computer o un servizio compatibile OpenAI. Le chiavi restano nel Portachiavi/Keystore del dispositivo; ognuno usa la propria.

**Installazione su iPhone/iPad**: collega i dispositivi via cavo, attiva *Modalità sviluppatore*, poi
```bash
cd mobile && npm install && ./scripts/install-ios.sh
```

**Android**: l'APK è prodotto da GitHub Actions (workflow *Mobile*, artifact `Scontrini-android`).
Per firmarlo con una chiave stabile (necessaria per installare gli aggiornamenti) esegui una volta
`mobile/scripts/setup-android-signing.sh`.

**Sviluppo**: `cd mobile && npm test` (test logica) · `npx expo run:ios` (simulatore).

## Casi d'Uso

✓ Gestione spese aziendali  
✓ Tracciamento spese personali  
✓ Organizzazione contabile  
✓ Analisi tendenze di spesa  
✓ Gestione multi-valuta

## Eseguibili pronti (Windows e macOS)

Ogni push su `main` compila automaticamente con GitHub Actions
(tab **Actions** → ultimo run → *Artifacts*):

- **Windows**: `AnalizzatoreScontrini.exe` (un unico file)
- **macOS** (Apple Silicon): `AnalizzatoreScontrini-macOS.zip` → contiene `AnalizzatoreScontrini.app`

Creando un tag `v*` (es. `git tag v1.0.0 && git push --tags`) entrambi vengono allegati a una **Release**.
Non serve installare Python. Al primo avvio l'app chiede quale servizio usare per leggere gli scontrini (Gemini è gratuito).

> **macOS**: l'app non è firmata da Apple. La prima volta aprila con *tasto destro → Apri*
> (oppure Impostazioni di Sistema → Privacy e sicurezza → "Apri comunque").

## Esecuzione da sorgente

```bash
cd receipt_analyzer
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
# facoltativo, per la ricerca RAG: pip install -r requirements-rag.txt
python main.py
```

Test: `python -m pytest -q` (dalla cartella `receipt_analyzer`).

## Configurazione

Al primo avvio l'app chiede il **servizio di analisi** (pulsante *Servizio di analisi* per cambiarlo):
Google Gemini (gratuito, chiave da https://aistudio.google.com/apikey), OpenAI, OpenRouter, Ollama in locale
o un servizio compatibile OpenAI. Facoltativa la chiave **ExchangeRate-API**. Le chiavi sono salvate nella
cartella dati. In alternativa si possono usare variabili d'ambiente:

| Variabile | Uso |
|---|---|
| `GEMINI_API_KEY` | chiave Google Gemini |
| `OPENAI_API_KEY` | chiave OpenAI (GPT-4o; serve anche per la ricerca RAG) |
| `OPENROUTER_API_KEY` | chiave OpenRouter |
| `EXCHANGE_RATE_API_KEY` | tassi di cambio aggiornati (facoltativa) |
| `FIXER_API_KEY` | fonte alternativa tassi (facoltativa) |
| `RICEVUTE_DATA_DIR` | cartella dati personalizzata |

## Cartella dati

| Modalità | Percorso |
|---|---|
| da sorgente | `receipt_analyzer/data/` |
| exe Windows | `%APPDATA%\AnalizzatoreScontrini\` |
| app macOS | `~/Library/Application Support/AnalizzatoreScontrini/` |

Il pulsante **Apri cartella dati** la apre direttamente. Contiene:

- `scontrini/` – archivio delle immagini elaborate
- `da_elaborare/` – **le immagini copiate qui vengono analizzate automaticamente**
- `Reports/` – `pagamenti.xlsx` e i report PDF

Sono supportate anche le foto HEIC dell'iPhone (convertite automaticamente in JPEG).

## Creare l'eseguibile in locale

```bash
cd receipt_analyzer
pip install pyinstaller
pyinstaller --noconfirm AnalizzatoreScontrini.spec   # output in dist/
```

PyInstaller crea l'eseguibile solo per il sistema su cui gira: su Windows ottieni `dist/AnalizzatoreScontrini.exe`,
su macOS `dist/AnalizzatoreScontrini.app`.

## Contribuire

Le pull request sono benvenute. Per modifiche importanti, apri prima una issue per discutere cosa vorresti cambiare.

## Licenza

[MIT](https://choosealicense.com/licenses/mit/)

## Supporto

Per supporto, apri una issue o contatta il team di sviluppo.

## Roadmap

- [ ] Implementazione OCR locale
- [ ] Supporto per più valute di base
- [ ] Dashboard web
- [ ] API REST
- [x] App mobile companion