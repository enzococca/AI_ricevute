# Design — "Chiedi ai tuoi scontrini" (RAG-Anything)

**Data:** 2026-06-24
**Progetto:** Analizzatore Scontrini (`receipt_analyzer`)
**Stato:** Approvato — pronto per il piano di implementazione

## Obiettivo

Aggiungere all'app desktop un layer di **ricerca conversazionale** sull'archivio
scontrini, basato su [RAG-Anything](https://github.com/HKUDS/RAG-Anything)
(RAG multimodale su LightRAG). L'utente potrà fare domande in linguaggio naturale
sulle proprie spese, ad esempio:

- "Quanto ho speso in ristoranti a gennaio?"
- "Mostrami tutti gli acquisti sopra 50€"
- "Qual è stato il mese più costoso e perché?"
- "Quante volte ho comprato il caffè?" (dettaglio voci-riga dalle immagini)

Sostituisce di fatto l'attuale analisi rigida (`ExpenseAnalysisAgent`, una singola
query `groupby/idxmax`) con qualcosa di flessibile.

## Decisioni di design (confermate)

| Tema | Scelta |
|---|---|
| Cosa indicizzare | **Ibrido**: dati strutturati + immagini scontrini (multimodale) |
| Interfaccia | **Nuova sezione nell'app PyQt5** (`main_window`) |
| Quando indicizzare | **Automatico** dopo ogni scontrino elaborato + backfill una-tantum |
| Modello LLM | **gpt-4o-mini** per query e indicizzazione (economico) |
| Embeddings | `text-embedding-3-large` (dim. 3072) |
| Chiave API | **Riuso** della chiave OpenAI esistente (`api_key.txt` / `load_or_get_api_key`) |
| Dedup | `doc_id` = nome file immagine scontrino |
| Backfill | **Pulsante UI** "Indicizza archivio" |

## Architettura

Componenti isolati, ciascuno con una responsabilità chiara. Il servizio RAG è
**disaccoppiato dalla UI** così resta testabile in isolamento.

| Componente | File | Responsabilità | Dipende da |
|---|---|---|---|
| **RagReceiptService** | `src/services/rag_service.py` (nuovo) | Wrapper su `RAGAnything`. Costruisce/aggiorna l'indice e risponde alle query. | `raganything`, `config`, chiave OpenAI |
| **Config RAG** | `src/utils/config.py` (modifica) | Costanti: `RAG_STORAGE_DIR`, `RAG_LLM_MODEL`, `RAG_EMBED_MODEL`, `RAG_EMBED_DIM`. | — |
| **Worker RAG** | `src/workers/rag_workers.py` (nuovo) | `RagIndexWorker(QThread)` e `RagQueryWorker(QThread)`: eseguono le chiamate async/pesanti fuori dal thread UI. | `RagReceiptService`, `PyQt5` |
| **Pannello UI** | `src/ui/main_window.py` (modifica) | Sezione "Chiedi ai tuoi scontrini": input domanda, pulsante invio, pulsante "Indicizza archivio", area risposta. Aggancia `ProcessingWorker.finished` per l'auto-index. | worker, service |

### API di `RagReceiptService`

```python
class RagReceiptService:
    def __init__(self, api_key: str, storage_dir: str) -> None: ...

    async def index_receipt(self, data: dict, image_path: str | None) -> None:
        """Indicizza un singolo scontrino: doc strutturato + (se presente) immagine.
        doc_id derivato dal nome file immagine; reindicizzare aggiorna, non duplica."""

    async def query(self, question: str, mode: str = "hybrid") -> str:
        """Risponde a una domanda in linguaggio naturale sull'archivio."""

    async def backfill(self, excel_path: str, scontrini_dir: str) -> int:
        """Reindicizza l'archivio esistente (righe Excel + immagini). Ritorna n. scontrini indicizzati."""
```

## Flusso dati

### Indicizzazione automatica
```
ProcessingWorker.finished(dict)
   └─► slot in main_window
         └─► RagIndexWorker(data, image_path)
               └─► RagReceiptService.index_receipt(data, image_path)
                     ├─ doc strutturato (testo): data, importo EUR, valuta orig.,
                     │                            esercente, luogo, categoria, descrizione
                     └─ immagine via process_document_complete (MinerU → voci-riga)
               └─► RAG storage  (RAG_STORAGE_DIR = ./data/rag_storage)
```

### Query
```
UI (domanda)
   └─► RagQueryWorker(question)
         └─► RagReceiptService.query(question, mode="hybrid")
   └─► segnale risultato ──► area risposta UI
```

### Backfill (una-tantum, pulsante)
```
Pulsante "Indicizza archivio"
   └─► RagIndexWorker(modalità backfill)
         └─► RagReceiptService.backfill(EXCEL_FILE, WATCH_DIR)
               └─► per ogni scontrino in data/scontrini + riga Excel: index_receipt(...)
```

## Indicizzazione ibrida

Per ogni scontrino vengono indicizzati due contributi nello stesso storage:

1. **Documento testuale strutturato** — riassume i campi già estratti dalla
   pipeline (data, importo in EUR, valuta originale, esercente, luogo, categoria,
   descrizione). Serve a rispondere velocemente su totali, categorie, periodi.
2. **Immagine dello scontrino** — parsata col parser multimodale (MinerU) via
   `process_document_complete`, per estrarre le singole voci-riga d'acquisto.

`mode="hybrid"` in fase di query combina i due livelli.

**Dedup:** ogni scontrino usa `doc_id` = nome del file immagine (es.
`Scontrino_20250205_175252`). Reindicizzare lo stesso file **aggiorna** la voce
invece di duplicarla.

**Tradeoff accettato:** MinerU gira su ogni immagine → indicizzazione più lenta e
più token. Mitigazione: esecuzione in background (`QThread`), la UI non si blocca.

## Gestione errori

- **Isolamento dalla pipeline esistente:** se l'indicizzazione RAG fallisce, lo
  scontrino viene **comunque** salvato in Excel. L'errore è solo loggato nella
  console esistente (`log_signal`), nessun blocco del flusso principale.
- **Indice vuoto / inesistente:** la query ritorna un messaggio chiaro
  ("Nessuno scontrino indicizzato. Usa 'Indicizza archivio'.").
- **Chiave API mancante:** riuso del dialog esistente (`load_or_get_api_key`).
- **MinerU non disponibile / parsing immagine fallito:** fallback
  all'indicizzazione del **solo documento strutturato** per quello scontrino
  (la ricerca resta utile, perde solo il dettaglio voci-riga).

## Threading

Le chiamate a RAG-Anything sono `async` e potenzialmente lente (MinerU). Vengono
incapsulate in `QThread` (`RagIndexWorker`, `RagQueryWorker`) seguendo il pattern
già usato da `ProcessingWorker`, che internamente gestisce un event loop asyncio.
La UI comunica coi worker via segnali PyQt (`finished`, `error`).

## Testing

- **Unit test `RagReceiptService`** con `RAGAnything` mockato: verifica che
  `index_receipt` costruisca il documento testuale coi campi attesi e il
  `doc_id` corretto; che `query` invochi `aquery` con `mode="hybrid"`. Stile
  coerente coi test già presenti in `receipt_analyzer/tests/`.
- **Smoke test backfill** sui 2 scontrini reali in `data/scontrini` +
  `pagamenti.xlsx`: verifica conteggio scontrini indicizzati > 0 e che una query
  semplice ritorni una risposta non vuota.

## Dipendenze

- **`requirements.txt`:** aggiunta di `raganything[all]`.
- **Sistema:** MinerU per il parsing immagini (incluso in `raganything[all]`);
  `Pillow` per i formati immagine. **LibreOffice** serve solo per documenti
  Office, non per le immagini scontrino — quindi non richiesto per questo caso.
- **README:** documentare l'installazione (`pip install 'raganything[all]'`) e
  la nuova sezione "Chiedi ai tuoi scontrini".

## Fuori scope (YAGNI)

- Sostituzione dell'OCR esistente con il parser di RAG-Anything (la pipeline
  attuale funziona).
- Estensione a documenti generici (fatture, estratti conto PDF).
- Indicizzazione manuale incrementale (è automatica; il pulsante serve solo al
  backfill dell'archivio).
