# App mobile Analizzatore Scontrini (iOS + Android) — Design

Data: 2026-12-03

## Intento

Portare l'Analizzatore Scontrini sul telefono e sul tablet del proprietario
(iPhone, iPad, Android) per **fotografare uno scontrino nel momento in cui lo si riceve**
e ottenere subito data, importo, valuta, conversione in EUR e categoria, come fa oggi
la versione desktop (PyQt5, `receipt_analyzer/`). Uso personale: l'app iOS va
installata direttamente sui dispositivi del proprietario, non pubblicata sull'App Store.

## Obiettivi

- App per iPhone, iPad e Android, interfaccia in italiano.
- Acquisizione scontrino da **fotocamera** o **galleria** (anche più foto alla volta).
- Analisi con OpenAI GPT-4o vision → data, importo, valuta, esercente, luogo,
  categoria, sottocategoria.
- Conversione in EUR con il **tasso del giorno dello scontrino** (storico), con tassi di riserva offline.
- **Progetti** (es. "Viaggio Oman 2026") che raccolgono scontrini e si possono **condividere
  con un'altra persona tramite file**: lei lo importa, aggiunge/corregge scontrini e rimanda
  il file; reimportandolo le modifiche si uniscono senza duplicati.
- Elenco scontrini con totale in EUR, dettaglio modificabile (correzione campi e categoria).
- Rilevamento duplicati (stessa foto non analizzata due volte).
- Esportazione **Excel** (`pagamenti.xlsx`, stesse colonne del desktop) e **PDF**
  (report + riepilogo per categoria, testo arabo corretto) tramite il foglio
  di condivisione di sistema (AirDrop, Mail, File, Drive…).
- Installazione diretta su iPhone e iPad del proprietario; APK Android installabile.

## Non-obiettivi

- Nessuna sincronizzazione automatica/in tempo reale né server cloud: la condivisione è
  solo tramite file di progetto (scelta del proprietario, alternativa a un archivio cloud
  Supabase che è stata scartata).
- Nessuna importazione dei file di progetto nella versione desktop (possibile in futuro).
- Nessun sistema di permessi/utenti: chi riceve il file può modificare tutto.
- Nessuna pubblicazione su App Store / Play Store.
- Nessuna ricerca conversazionale RAG (presente solo sul desktop da sorgente).
- Nessun backend/server proprio.
- Nessuna pre-elaborazione OpenCV (contrasto/denoise): sul telefono basta ridimensionare.

## Anti-obiettivi (sarebbe un fallimento anche se "funziona")

- Chiavi API nel repository o incluse nel pacchetto dell'app.
- Dati degli scontrini inviati a servizi diversi da OpenAI (analisi) e dal servizio
  tassi di cambio (che riceve solo codice valuta e data). La condivisione avviene solo
  quando l'utente invia esplicitamente il file.
- Perdere modifiche in silenzio durante un'importazione (serve sempre il riepilogo).
- Foto HEIC che falliscono l'analisi (bug già visto sul desktop).
- Blocco dell'interfaccia durante l'analisi (deve restare utilizzabile, con stato per scontrino).

## Vincoli

- Mac di sviluppo con **solo ~12 GB liberi**: preferire build Android su GitHub Actions;
  la build iOS va fatta in locale (serve per installare sui dispositivi collegati).
- Apple: presente il team sviluppatore `668967U5LQ` (account a pagamento, c'è un certificato
  Developer ID). Per installare sui dispositivi servono: firma automatica Xcode con certificato
  "Apple Development" (Xcode lo crea se l'account è collegato in Xcode → Settings → Accounts),
  dispositivi collegati via cavo almeno la prima volta, Modalità sviluppatore attiva.
  Le build di sviluppo con account a pagamento valgono 1 anno.
- Toolchain disponibile: Xcode 27.1, simulatori iOS 18.6/26.5, CocoaPods, Node 22, Android SDK 34–37.
- Il progetto Python desktop resta invariato; la CI esistente (`.github/workflows/build.yml`)
  non deve rompersi.

## Approcci considerati

1. **Expo / React Native (TypeScript)** — *scelto dal proprietario.*
   Fotocamera/galleria native con conversione automatica HEIC→JPEG, Portachiavi iOS per la
   chiave, PDF generato dal sistema (arabo gestito), layout iPad, meno spazio disco di Flutter.
   Costo: la logica va riscritta in TypeScript (~400 righe), due codebase (desktop Python, mobile TS).
2. **Flet (Python)** — riusa parte del Python, ma richiede Flutter SDK (~3 GB), OpenCV e HEIC
   non disponibili su iOS, app più pesante e firma iOS più macchinosa. Scartato.
3. **PWA** — limiti iOS su fotocamera/file e non è un'app installata. Scartato.

## Decisioni (prese con il proprietario)

- Framework: Expo / React Native, TypeScript.
- Niente cloud; collaborazione tramite **file di progetto** condiviso (opzione B).
  Alternative considerate: archivio cloud Supabase con login e sync in tempo reale (A, scartata:
  foto su server, login, più lavoro); iCloud (escluderebbe Android).
- Tasso di cambio: **quello della data dello scontrino**.
- iOS installata direttamente su iPhone e iPad del proprietario.

## Design (proposte di Claude, correggibili)

### Struttura
- Nuova cartella `mobile/` nel repo (progetto Expo, workflow "prebuild": cartelle native
  generate, non committate).
- Identificativo app: `com.enzococca.scontrini` (iOS bundle id e Android package).
- Nome visualizzato: "Scontrini".

### Schermate
0. **Progetti**: elenco progetti con totale EUR e numero scontrini; crea, rinomina,
   elimina, **Condividi** (esporta file progetto), **Importa** (o apertura diretta del file da
   Mail/WhatsApp/File). Al primo avvio esiste un progetto "Generale".
1. **Scontrini** (dentro un progetto): elenco con data, esercente, importo originale e in EUR, categoria,
   stato (in analisi / errore / ok); in alto il totale EUR. Pulsante "+" → Fotocamera o Galleria.
   Pulsanti Esporta Excel / Esporta PDF.
2. **Dettaglio scontrino**: foto ingrandibile, campi modificabili (data, importo, valuta,
   esercente, luogo, categoria, sottocategoria); al cambio di importo/valuta si ricalcola
   l'EUR. Riprova analisi, Elimina.
3. **Impostazioni**: chiave OpenAI (obbligatoria, chiesta al primo avvio; ogni persona usa
   la propria), nome dell'autore (scritto sugli scontrini che aggiunge, utile quando si
   condivide), cancella archivio.
- iPad (e telefoni in orizzontale ampi): vista a due colonne elenco + dettaglio.

```
┌──────────────────────────────┐
│ Scontrini          Tot 75,33€│
│──────────────────────────────│
│ 16/12 Lulu Hypermarket       │
│       12,500 OMR → 29,89 €  🍽│
│ 17/12 Bar Roma      40,00 €  │
│ 18/12 Café …  7 USD → 6,44 € │
│ ⏳ in analisi…               │
│──────────────────────────────│
│ [Excel] [PDF]            (+) │
└──────────────────────────────┘
```

### Pipeline di analisi (per ogni foto, in parallelo fino a 2)
*Scelta di Claude:* una foto = uno scontrino; selezionando più foto si creano più scontrini.
*Scelta di Claude:* **coda automatica**: la foto viene salvata subito come "in attesa";
l'analisi parte appena c'è rete e riprende da sola all'avvio dell'app e al ritorno della
connessione (utile all'estero). Dopo 3 tentativi falliti per errore non di rete → "errore" + Riprova.

1. Ridimensiona a lato max 2000 px, JPEG qualità 0.8 (risolve anche HEIC).
2. Hash SHA-256 del file originale scelto → se già presente nel progetto, scarta come duplicato.
   Dopo l'analisi, se data + importo + esercente coincidono con uno scontrino esistente,
   lo si segnala come "possibile duplicato" (l'utente decide).
3. **Una sola chiamata** GPT-4o vision con output JSON vincolato (structured outputs)
   che restituisce tutti i campi incluse categoria (una tra: Cibo e Ristorazione, Trasporti,
   Shopping, Servizi, Altro) e sottocategoria, con data in formato AAAA-MM-GG.
   *Differenza voluta dal desktop* (che fa 4 chiamate: estrazione, analisi, validazione,
   categorizzazione): più veloce ed economico su rete mobile. Niente ricerca online
   del luogo né dialogo bloccante: se la categoria è incerta → "Altro", correggibile nel dettaglio.
4. Normalizzazione valuta con gli stessi alias del desktop (`RO`→`OMR`, `€`→`EUR`, …).
5. Conversione EUR al **tasso della data dello scontrino**: API gratuita senza chiave
   `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@{AAAA-MM-GG}/v1/currencies/{valuta}.json`
   con dominio di riserva `https://{AAAA-MM-GG}.currency-api.pages.dev/v1/currencies/{valuta}.json`
   (verificata il 2026-12-03: include OMR, storico da marzo 2024). Date precedenti allo storico
   o future → tasso più vicino disponibile, segnalato. Cache per (valuta, data) nel DB.
   Se offline: lo scontrino resta "in attesa del tasso" e si completa al ritorno della rete
   (la tabella di riserva del desktop si usa solo se il servizio non risponde dopo 3 tentativi,
   segnalandolo). Se l'utente modifica data, importo o valuta → ricalcolo.
   Si salvano tasso, data del tasso e fonte. La chiave ExchangeRate-API non serve più.
6. Errori (rete, chiave non valida, JSON non valido) → scontrino in stato "errore" con
   messaggio e pulsante Riprova; la foto resta salvata.

### Dati
- SQLite locale (expo-sqlite):
  - `projects` (id UUID, nome, creato_il, aggiornato_il)
  - `receipts` (id UUID, project_id, data, importo, valuta, importo_eur, tasso, data_tasso,
    fonte_tasso, esercente, luogo, categoria, sottocategoria, file, hash, stato, errore,
    autore, creato_il, aggiornato_il, eliminato (tombstone per propagare le cancellazioni))
  - `rates` (valuta, data, tasso_eur, fonte)
- Foto copiate nella cartella documenti dell'app.
- Chiavi in expo-secure-store (Portachiavi iOS / Keystore Android).

### Condivisione progetto (file)
- File `NomeProgetto.scontrini` = zip con `project.json` (versione formato, progetto,
  scontrini inclusi i tombstone) + cartella `foto/`.
- Condiviso col foglio di condivisione; l'app si registra come gestore dei file `.scontrini`
  (iOS document type / Android intent filter) per aprirli direttamente.
- Importazione: se il progetto (stesso UUID) non esiste lo crea; altrimenti unisce
  scontrino per scontrino tramite UUID con regola **"vince la modifica più recente"**
  (`aggiornato_il`), le cancellazioni si propagano via tombstone, le foto mancanti vengono copiate.
  Mostra un riepilogo: N nuovi, N aggiornati, N eliminati.
- Scontrini "in attesa"/"errore" vengono esportati con la foto, così chi importa può analizzarli.

### Export
- Excel (per progetto): libreria SheetJS, foglio "Scontrini" con le stesse colonne e formati
  del desktop (Data AAAA-MM-GG, Importo Originale, Valuta, Importo (EUR), Descrizione,
  Categoria, Sottocategoria, File), Descrizione = "esercente - luogo", numeri come numeri.
  È un report dell'intero progetto (non un'importazione nel file del desktop).
- PDF: HTML → PDF con expo-print (A4 orizzontale, tabella + riepilogo per categoria).
- Entrambi condivisi con expo-sharing.

### Build e installazione
- iOS: `expo prebuild` + build Release con Xcode, firma automatica team `668967U5LQ`,
  installazione su iPhone e iPad collegati (`xcrun devicectl`).
- Android: job GitHub Actions che produce un APK firmato con una chiave di firma
  conservata nei Secrets del repo (mai nel repo); in alternativa build locale se lo spazio lo consente.
- Test: Jest per la logica pura (normalizzazione valute, conversione e scelta del tasso,
  parsing risposta, costruzione righe Excel, **unione dei file di progetto**);
  job CI che esegue lint + test di `mobile/`.

## Lasciato al costruttore
- Librerie di navigazione e componenti UI, stile grafico (pulito, nativo).
- Dettagli dello schema JSON, prompt esatto, gestione concorrenza.
- Tabella dei tassi di riserva: una sola, aggiornata (il desktop ne ha due incoerenti per OMR).
- Icona dell'app (semplice, generata).
