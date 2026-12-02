# App mobile Scontrini (iOS + Android) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App Expo per iPhone/iPad/Android che fotografa scontrini, li analizza con GPT-4o, converte in EUR al tasso del giorno dello scontrino, li organizza in progetti condivisibili via file `.scontrini` ed esporta Excel/PDF.

**Architecture:** Logica pura in `mobile/src/logic/` (nessun import di moduli nativi, testata con Jest in Node). Persistenza SQLite dietro un'interfaccia `Db` (in test: adattatore `better-sqlite3`). Servizi di orchestrazione (`queue`, `projectFile`) ricevono le dipendenze per iniezione, così sono testabili. UI con expo-router.

**Tech Stack:** Expo SDK 58 (React Native 0.88), TypeScript, expo-router, expo-sqlite, expo-secure-store, expo-image-picker, expo-image-manipulator, expo-file-system, expo-crypto, expo-network, expo-print, expo-sharing, expo-document-picker, jszip, SheetJS (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`), Jest (jest-expo), better-sqlite3 (solo dev).

**Spec:** `docs/superpowers/specs/2026-12-03-app-mobile-design.md`

## Global Constraints

- Cartella `mobile/`; cartelle native `ios/` e `android/` generate da `expo prebuild`, **non committate**.
- Bundle id iOS e package Android: `com.enzococca.scontrini`; nome visualizzato: `Scontrini`.
- Interfaccia in italiano.
- Team Apple: `668967U5LQ`, firma automatica.
- Categorie ammesse: `Cibo e Ristorazione`, `Trasporti`, `Shopping`, `Servizi`, `Altro`.
- Colonne Excel, in quest'ordine: `Data`, `Importo Originale`, `Valuta`, `Importo (EUR)`, `Descrizione`, `Categoria`, `Sottocategoria`, `File`; Data `AAAA-MM-GG`; Descrizione = `esercente - luogo`.
- Estensione file progetto: `.scontrini` (zip con `project.json` + `foto/`), `formatVersion: 1`.
- API tassi: `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@{YYYY-MM-DD}/v1/currencies/{cur}.json`, riserva `https://{YYYY-MM-DD}.currency-api.pages.dev/v1/currencies/{cur}.json`; `cur` minuscolo; storico da 2024-03.
- Immagini: lato max 2000 px, JPEG qualità 0.8. Analisi in parallelo max 2. 3 tentativi per errori non di rete.
- Nessuna chiave nel repo o nel bundle: chiave OpenAI solo in expo-secure-store.
- Dati inviati solo a OpenAI (foto) e all'API tassi (valuta + data).
- La CI esistente `.github/workflows/build.yml` (desktop) non va modificata; i job mobile vanno in `.github/workflows/mobile.yml`.
- Commit senza alcuna attribuzione AI (istruzione globale dell'utente).

## Review Focus

1. Foto illeggibile (GPT restituisce `importo`/`data` null) → scontrino salvato come `done` con campi vuoti e badge "da completare"; totali ed export non vanno in crash e lo ignorano nel totale EUR. (Test in Task 4 e Task 6.)
2. Valuta sconosciuta all'API tassi (es. `XYZ`) e nessuna riserva → `amountEur` null, `status='done'`, `error` "tasso non disponibile"; non resta in coda all'infinito. (Test in Task 3 e Task 8.)
3. Importazione di un file con lo stesso scontrino modificato da entrambi, o cancellato da uno e modificato dall'altro → vince `updatedAt` più recente, anche per le tombstone. (Test in Task 5.)
4. App chiusa durante l'analisi → al riavvio gli scontrini `analyzing` tornano `pending` e ripartono. (Test in Task 8.)
5. Importo inserito a mano con virgola (`12,5` o `12,500`) → `parseAmount` restituisce 12.5; `1.234,56` → 1234.56. (Test in Task 2.)

---

### Task 1: Scaffold Expo + Jest + CI test

**Files:**
- Create: `mobile/` (via `npx create-expo-app@latest mobile --template blank-typescript`)
- Create: `mobile/app.json` (modifica del generato), `mobile/jest.config.js`, `mobile/src/logic/types.ts`, `mobile/src/logic/__tests__/smoke.test.ts`
- Create: `.github/workflows/mobile.yml` (solo job `test` per ora)
- Modify: `.gitignore` (aggiungi `mobile/node_modules/`, `mobile/ios/`, `mobile/android/`, `mobile/.expo/`)

**Interfaces:**
- Produces (`src/logic/types.ts`):
```ts
export type ReceiptStatus = 'pending' | 'analyzing' | 'waiting_rate' | 'done' | 'error';
export type Category = 'Cibo e Ristorazione' | 'Trasporti' | 'Shopping' | 'Servizi' | 'Altro';
export interface Project { id: string; name: string; createdAt: string; updatedAt: string; deleted: boolean }
export interface Receipt {
  id: string; projectId: string;
  date: string | null; amount: number | null; currency: string | null;
  amountEur: number | null; rate: number | null; rateDate: string | null; rateSource: string | null;
  merchant: string; place: string; category: Category; subcategory: string;
  file: string; hash: string; status: ReceiptStatus; error: string | null; attempts: number;
  author: string; possibleDuplicateOf: string | null;
  createdAt: string; updatedAt: string; deleted: boolean;
}
```

- [ ] **Step 1:** Crea il progetto, installa con `npx expo install expo-router expo-sqlite expo-secure-store expo-image-picker expo-image-manipulator expo-file-system expo-crypto expo-network expo-print expo-sharing expo-document-picker` e `npm i jszip https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`, dev: `npx expo install jest-expo jest @types/jest -- -D` e `npm i -D better-sqlite3 @types/better-sqlite3`.
- [ ] **Step 2:** `app.json`: `name: "Scontrini"`, `slug: "scontrini"`, `scheme: "scontrini"`, `ios.bundleIdentifier` e `android.package` = `com.enzococca.scontrini`, `ios.supportsTablet: true`, `ios.appleTeamId: "668967U5LQ"`, `orientation: "default"`, plugin `expo-router`, `expo-image-picker` con testi permessi italiani ("Serve la fotocamera per fotografare gli scontrini", "Serve l'accesso alle foto per scegliere gli scontrini").
- [ ] **Step 3:** Test smoke `expect(1 + 1).toBe(2)` e `types.ts`; `npx jest` → PASS; `npx tsc --noEmit` → nessun errore.
- [ ] **Step 4:** `mobile.yml`: su push/PR che toccano `mobile/**`, ubuntu, Node 22, `npm ci`, `npx tsc --noEmit`, `npx jest`.
- [ ] **Step 5:** Commit `feat(mobile): scaffold Expo app con Jest e CI test`.

### Task 2: Valute e importi

**Files:**
- Create: `mobile/src/logic/currency.ts`, test `mobile/src/logic/__tests__/currency.test.ts`

**Interfaces:**
- Produces:
```ts
export function normalizeCurrency(raw: string | null | undefined): string | null; // alias come desktop
export function parseAmount(raw: string | number | null | undefined): number | null;
export const FALLBACK_EUR_RATES: Record<string, number>; // 1 unità -> EUR
export function roundEur(n: number): number; // 2 decimali
```

- [ ] **Step 1: Test**
```ts
test.each([['RO','OMR'],['r.o.','OMR'],['Rial','OMR'],['€','EUR'],['euro','EUR'],['US$','USD'],['$','USD'],['£','GBP'],['Dhs','AED'],['SR','SAR'],['Rp','IDR'],[' eur ','EUR']])('normalizeCurrency(%s)=%s', (a,b)=>expect(normalizeCurrency(a)).toBe(b));
test('vuoto -> null', ()=>{ expect(normalizeCurrency('')).toBeNull(); expect(normalizeCurrency(null)).toBeNull(); });
test.each([['12,5',12.5],['12,500',12.5],['1.234,56',1234.56],['1,234.56',1234.56],[7,7],['abc',null],['',null]])('parseAmount(%s)', (a,b)=>expect(parseAmount(a as any)).toBe(b));
test('riserva contiene OMR, USD, AED, SAR, IDR, KZT, UZS, EUR=1', ()=>{ for (const c of ['OMR','USD','AED','SAR','IDR','KZT','UZS']) expect(FALLBACK_EUR_RATES[c]).toBeGreaterThan(0); expect(FALLBACK_EUR_RATES.EUR).toBe(1); });
```
- [ ] **Step 2:** `npx jest currency` → FAIL (modulo mancante).
- [ ] **Step 3:** Implementa. Alias: quelli di `receipt_analyzer/src/utils/currency.py`. `parseAmount`: se ci sono sia `.` sia `,` il separatore decimale è l'ultimo che compare; con sola `,` è decimale (anche `12,500` → 12.5, caso OMR a 3 decimali). Riserva (valori di riferimento fine 2026, documentati come approssimati): OMR 2.39, USD 0.92, AED 0.25, SAR 0.245, IDR 0.000057, KZT 0.0018, UZS 0.000072, GBP 1.17, EUR 1.
- [ ] **Step 4:** `npx jest currency` → PASS.
- [ ] **Step 5:** Commit `feat(mobile): normalizzazione valute e parsing importi`.

### Task 3: Tassi di cambio storici

**Files:**
- Create: `mobile/src/logic/rates.ts`, test `mobile/src/logic/__tests__/rates.test.ts`

**Interfaces:**
- Consumes: `FALLBACK_EUR_RATES`, `normalizeCurrency` (Task 2).
- Produces:
```ts
export type FetchFn = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;
export interface RateResult { rate: number; rateDate: string; source: 'currency-api' | 'currency-api-mirror' | 'riserva' | 'identità'; approximate: boolean }
export class NetworkError extends Error {}
export function rateUrls(currency: string, date: string): string[]; // [cdn, mirror]
export async function getRateToEur(currency: string, date: string | null, fetchFn: FetchFn, today: string): Promise<RateResult | null>;
```
Regole: `EUR` → `{rate:1, source:'identità'}` senza rete. `date` null o futura → usa `'latest'` al posto della data e `rateDate = today`, `approximate: true`. Data < `2024-03-06` → usa `2024-03-06`, `approximate: true`. Prova CDN poi mirror; 404 su entrambi per la data → ritorna `null` se la valuta non c'è (chiave mancante nel JSON) altrimenti prova `latest`. Se **tutte** le richieste falliscono per errore di rete → lancia `NetworkError` (lo gestisce la coda). Riserva: usata solo dal chiamante (Task 8) dopo 3 tentativi, non qui.

- [ ] **Step 1: Test** (fetch finto che registra gli URL)
```ts
test('EUR non chiama la rete', async()=>{ const f=jest.fn(); expect(await getRateToEur('EUR','2025-01-10',f,'2026-12-03')).toMatchObject({rate:1,source:'identità'}); expect(f).not.toHaveBeenCalled(); });
test('data storica: URL con data e valuta minuscola', async()=>{ const f=fakeFetch({'omr.json':{date:'2024-12-16',omr:{eur:2.4698}}}); const r=await getRateToEur('OMR','2024-12-16',f,'2026-12-03'); expect(f.mock.calls[0][0]).toBe('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@2024-12-16/v1/currencies/omr.json'); expect(r).toEqual({rate:2.4698,rateDate:'2024-12-16',source:'currency-api',approximate:false}); });
test('CDN 500 -> mirror', ...); // source 'currency-api-mirror', URL https://2024-12-16.currency-api.pages.dev/v1/currencies/omr.json
test('data prima dello storico -> 2024-03-06 approssimato', ...);
test('data futura o null -> latest, approximate', ...);
test('valuta assente nel JSON -> null', ...); // Review Focus 2
test('tutte le richieste rifiutate -> NetworkError', ...);
```
- [ ] **Step 2:** `npx jest rates` → FAIL.
- [ ] **Step 3:** Implementa in `rates.ts`.
- [ ] **Step 4:** `npx jest rates` → PASS.
- [ ] **Step 5:** Commit `feat(mobile): tassi di cambio storici con mirror`.

### Task 4: Estrazione con GPT-4o

**Files:**
- Create: `mobile/src/logic/extract.ts`, test `mobile/src/logic/__tests__/extract.test.ts`

**Interfaces:**
- Consumes: `normalizeCurrency`, `parseAmount`, `Category`.
- Produces:
```ts
export interface Extraction { date: string | null; amount: number | null; currency: string | null; merchant: string; place: string; category: Category; subcategory: string }
export class AuthError extends Error {}      // 401: chiave non valida, niente retry
export function buildRequestBody(imageBase64: string): object; // chat.completions, model 'gpt-4o', response_format json_schema strict
export function parseExtraction(content: string): Extraction;
export async function extractReceipt(apiKey: string, imageBase64: string, fetchFn: (url: string, init: any) => Promise<any>): Promise<Extraction>;
```
Endpoint `https://api.openai.com/v1/chat/completions`, header `Authorization: Bearer <key>`. Immagine come `data:image/jpeg;base64,...`. Schema JSON (strict): `data` (string|null, AAAA-MM-GG), `importo` (number|null), `valuta` (string|null, ISO 4217), `esercente`, `luogo`, `categoria` (enum delle 5 categorie), `sottocategoria`. Prompt in italiano: estrarre il **totale pagato**, data in AAAA-MM-GG, valuta ISO dedotta anche da simboli/paese. `parseExtraction`: tollera ```` ```json ```` attorno, normalizza valuta, categoria fuori enum → `Altro`, data non valida → null. HTTP 401 → `AuthError`; 429/5xx/errore fetch → `NetworkError` (riusa da Task 3) per il retry.

- [ ] **Step 1: Test**
```ts
test('corpo richiesta: gpt-4o, json_schema strict, immagine jpeg', ()=>{ const b:any=buildRequestBody('QUJD'); expect(b.model).toBe('gpt-4o'); expect(b.response_format.type).toBe('json_schema'); expect(b.response_format.json_schema.strict).toBe(true); expect(JSON.stringify(b)).toContain('data:image/jpeg;base64,QUJD'); expect(b.response_format.json_schema.schema.properties.categoria.enum).toEqual(['Cibo e Ristorazione','Trasporti','Shopping','Servizi','Altro']); });
test('parse con code fence e alias valuta', ()=>{ expect(parseExtraction('```json\n{"data":"2024-12-16","importo":12.5,"valuta":"RO","esercente":"Lulu","luogo":"Muscat","categoria":"Shopping","sottocategoria":"Supermercato"}\n```')).toEqual({date:'2024-12-16',amount:12.5,currency:'OMR',merchant:'Lulu',place:'Muscat',category:'Shopping',subcategory:'Supermercato'}); });
test('foto illeggibile: campi null non rompono', ()=>{ expect(parseExtraction('{"data":null,"importo":null,"valuta":null,"esercente":"","luogo":"","categoria":"Altro","sottocategoria":""}')).toMatchObject({date:null,amount:null,currency:null}); }); // Review Focus 1
test('categoria sconosciuta -> Altro; data "16/12/24" -> null', ...);
test('401 -> AuthError; 503 -> NetworkError', ...);
```
- [ ] **Step 2:** FAIL → **Step 3:** implementa → **Step 4:** `npx jest extract` PASS.
- [ ] **Step 5:** Commit `feat(mobile): estrazione scontrino con GPT-4o structured outputs`.

### Task 5: Unione file di progetto e duplicati

**Files:**
- Create: `mobile/src/logic/merge.ts`, `mobile/src/logic/duplicates.ts`, test `mobile/src/logic/__tests__/merge.test.ts`, `.../duplicates.test.ts`

**Interfaces:**
- Produces:
```ts
export interface ProjectFile { formatVersion: 1; project: Project; receipts: Receipt[] }
export interface MergeResult { project: Project; upserts: Receipt[]; summary: { nuovi: number; aggiornati: number; eliminati: number; invariati: number } }
export function mergeProjectFile(localProject: Project | null, localReceipts: Receipt[], incoming: ProjectFile): MergeResult;
export function findPossibleDuplicate(r: Receipt, others: Receipt[]): Receipt | null; // stessa data, stesso importo (±0.005), esercente uguale case-insensitive dopo trim; esclude sé stesso, eliminati e campi null
```
Regola: per ogni scontrino in arrivo, se manca in locale → `nuovo`; se presente e `incoming.updatedAt > local.updatedAt` → upsert (`eliminati` se il vincente ha `deleted: true` e il locale no, altrimenti `aggiornati`); altrimenti `invariati`. Il progetto prende il nome con `updatedAt` più recente. `formatVersion !== 1` → lancia `Error('Formato file non supportato')`.

- [ ] **Step 1: Test** — casi: progetto nuovo (tutti `nuovi`); modifica remota più recente vince; modifica locale più recente resta (`invariati`); tombstone remota più recente → `eliminati`; modifica locale più recente di una tombstone remota → resta viva (Review Focus 3); formatVersion 2 → errore; duplicato: stesso data/importo/esercente (" LULU " vs "lulu") → trovato; importo null → mai duplicato.
- [ ] **Step 2:** FAIL → **Step 3:** implementa → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(mobile): unione file progetto e rilevamento duplicati`.

### Task 6: Builder Excel e PDF (HTML)

**Files:**
- Create: `mobile/src/logic/excel.ts`, `mobile/src/logic/pdfHtml.ts`, test `.../excel.test.ts`, `.../pdfHtml.test.ts`

**Interfaces:**
- Produces:
```ts
export const EXCEL_COLUMNS: readonly string[]; // Global Constraints
export function receiptsToRows(receipts: Receipt[]): (string | number | null)[][]; // header + righe, esclude deleted, ordina per data asc (null in fondo)
export function buildWorkbookBase64(receipts: Receipt[]): string; // XLSX.write type 'base64', foglio 'Scontrini'
export function totalEur(receipts: Receipt[]): { total: number; missing: number }; // missing = non eliminati con amountEur null
export function buildReportHtml(project: Project, receipts: Receipt[], generatedAt: string): string; // A4 orizzontale (@page size: A4 landscape), tabella + "Totale spese" + "Spese per categoria"; testo escapato HTML; dir="auto" sulle celle
```

- [ ] **Step 1: Test** — header uguale a `EXCEL_COLUMNS`; riga con `Descrizione` `"Lulu - Muscat"` (e `"Lulu"` se luogo vuoto); importi come numeri; eliminati esclusi; il workbook riletto con `XLSX.read(b64,{type:'base64'})` ha foglio `Scontrini` e 2 righe dati; `totalEur` con un importo null → `{total: 46.44, missing: 1}` (Review Focus 1); HTML contiene `@page`, `landscape`, `Totale spese: 46,44 EUR`, testo arabo `مقهى` intatto, e `<script>` nel nome esercente viene escapato.
- [ ] **Step 2:** FAIL → **Step 3:** implementa → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(mobile): builder Excel e report PDF`.

### Task 7: Database e chiavi

**Files:**
- Create: `mobile/src/db/db.ts` (interfaccia + apertura expo-sqlite), `mobile/src/db/schema.ts`, `mobile/src/db/repo.ts`, `mobile/src/db/__tests__/repo.test.ts`, `mobile/src/db/testDb.ts` (adattatore better-sqlite3), `mobile/src/services/keys.ts`

**Interfaces:**
- Produces:
```ts
export interface Db { exec(sql: string): Promise<void>; run(sql: string, params?: any[]): Promise<void>; all<T>(sql: string, params?: any[]): Promise<T[]> }
export async function openAppDb(): Promise<Db>;          // expo-sqlite 'scontrini.db'
export async function migrate(db: Db): Promise<void>;    // tabelle projects, receipts, rates (spec); crea progetto "Generale" se non esistono progetti
// repo.ts
export async function listProjects(db: Db): Promise<(Project & { totalEur: number; count: number })[]>;
export async function saveProject(db: Db, p: Project): Promise<void>;
export async function listReceipts(db: Db, projectId: string, includeDeleted?: boolean): Promise<Receipt[]>;
export async function getReceipt(db: Db, id: string): Promise<Receipt | null>;
export async function saveReceipt(db: Db, r: Receipt): Promise<void>;          // upsert, aggiorna updatedAt solo se il chiamante lo cambia
export async function receiptsByStatus(db: Db, statuses: ReceiptStatus[]): Promise<Receipt[]>;
export async function hashExists(db: Db, projectId: string, hash: string): Promise<boolean>;
export async function cachedRate(db: Db, currency: string, date: string): Promise<RateResult | null>;
export async function cacheRate(db: Db, currency: string, date: string, r: RateResult): Promise<void>;
// keys.ts
export async function getOpenAIKey(): Promise<string | null>; export async function setOpenAIKey(k: string): Promise<void>;
export async function getAuthor(): Promise<string>; export async function setAuthor(name: string): Promise<void>;
```
Mappatura colonne snake_case ↔ campi camelCase in `repo.ts`; `deleted` come INTEGER 0/1.

- [ ] **Step 1: Test** con `testDb()` in memoria: `migrate` crea "Generale"; round-trip `saveReceipt`/`getReceipt` identico (incluso `deleted`, null); `listProjects` somma `totalEur` escludendo eliminati e null; `hashExists`; cache tassi round-trip; `migrate` due volte non duplica "Generale".
- [ ] **Step 2:** FAIL → **Step 3:** implementa → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(mobile): database SQLite e archivio chiavi`.

### Task 8: Coda di elaborazione

**Files:**
- Create: `mobile/src/services/queue.ts`, test `mobile/src/services/__tests__/queue.test.ts`

**Interfaces:**
- Consumes: `extractReceipt`, `AuthError`, `NetworkError`, `getRateToEur`, `FALLBACK_EUR_RATES`, `findPossibleDuplicate`, repo (Task 7).
- Produces:
```ts
export interface QueueDeps { db: Db; getApiKey(): Promise<string | null>; readImageBase64(file: string): Promise<string>; extract: typeof extractReceipt; getRate: typeof getRateToEur; fetchFn: FetchFn; today(): string; now(): string; onChange(): void }
export async function recoverInterrupted(deps: QueueDeps): Promise<void>; // analyzing -> pending
export async function processOne(deps: QueueDeps, r: Receipt): Promise<Receipt>;
export async function runQueue(deps: QueueDeps, concurrency?: number): Promise<void>; // default 2; elabora pending + waiting_rate; non rientrante
export async function recomputeEur(deps: QueueDeps, r: Receipt): Promise<Receipt>; // dopo modifica data/importo/valuta
```
Transizioni: `pending` → `analyzing` → (estrazione ok) → tasso: ok → `done`; `NetworkError` sul tasso → `waiting_rate`; dopo 3 tentativi sul tasso → riserva `FALLBACK_EUR_RATES` con `rateSource 'riserva'`, `done`; valuta sconosciuta (null dal tasso e senza riserva) → `done` + `error 'Tasso non disponibile per XYZ'`. `NetworkError` in estrazione → torna `pending` (senza contare il tentativo). `AuthError` → `error 'Chiave OpenAI non valida'` (nessun retry). Altri errori → `attempts+1`, a 3 → `error`. Importo null → `done`, `amountEur` null. Al termine calcola `possibleDuplicateOf`. Ogni salvataggio aggiorna `updatedAt = now()` e chiama `onChange`.

- [ ] **Step 1: Test** con dipendenze finte: flusso felice OMR (amountEur = round(12.5×2.4698)=30.87, rateSource 'currency-api'); offline in estrazione → resta `pending`, attempts 0; offline sul tasso → `waiting_rate`, poi rete ok → `done`; 3 errori tasso → riserva; `XYZ` → `done` con error (Review Focus 2); `AuthError` → `error`; `recoverInterrupted` porta `analyzing` → `pending` (Review Focus 4); duplicato segnato; `runQueue` non avvia due esecuzioni sovrapposte.
- [ ] **Step 2:** FAIL → **Step 3:** implementa → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(mobile): coda di elaborazione con retry e tassi`.

### Task 9: File di progetto `.scontrini`

**Files:**
- Create: `mobile/src/services/projectFile.ts`, test `mobile/src/services/__tests__/projectFile.test.ts`

**Interfaces:**
- Consumes: `ProjectFile`, `mergeProjectFile` (Task 5), repo (Task 7).
- Produces:
```ts
export interface FileIO { readBase64(path: string): Promise<string>; writeBase64(path: string, b64: string): Promise<void>; exists(path: string): Promise<boolean>; photoPath(file: string): string }
export async function exportProject(db: Db, io: FileIO, projectId: string): Promise<string>; // base64 dello zip: project.json + foto/<file> (include eliminati come tombstone, senza foto)
export async function importProject(db: Db, io: FileIO, zipBase64: string): Promise<MergeResult['summary'] & { projectId: string }>;
export function exportFileName(projectName: string): string; // es. "Viaggio Oman 2026.scontrini", caratteri non validi per file -> "_"
```
Import: legge `project.json`, chiama `mergeProjectFile`, salva gli upsert, copia le foto solo se assenti.

- [ ] **Step 1: Test** con `FileIO` in memoria: export→import su DB vuoto ricrea progetto, scontrini e foto; import due volte → secondo summary tutto `invariati`; foto esistente non sovrascritta; zip senza `project.json` → errore `'File non valido'`; `exportFileName('Oman/2026: spese')` → `'Oman_2026_ spese.scontrini'`.
- [ ] **Step 2:** FAIL → **Step 3:** implementa → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(mobile): esportazione e importazione file progetto`.

### Task 10: Interfaccia (expo-router)

**Files:**
- Create: `mobile/app/_layout.tsx` (stack, provider DB/coda), `mobile/app/index.tsx` (Progetti), `mobile/app/project/[id].tsx` (Scontrini; su larghezza ≥ 768 mostra elenco + dettaglio affiancati), `mobile/app/receipt/[id].tsx` (Dettaglio), `mobile/app/settings.tsx`, `mobile/src/ui/ReceiptForm.tsx`, `mobile/src/ui/ReceiptRow.tsx`, `mobile/src/services/capture.ts`, `mobile/src/services/runtime.ts`

**Interfaces:**
- Consumes: tutto quanto sopra.
- Produces:
```ts
// capture.ts
export async function addPhotos(db: Db, projectId: string, source: 'camera' | 'library'): Promise<{ added: number; duplicates: number }>; // picker multiplo (library), ridimensiona 2000px JPEG 0.8, hash SHA-256 del file originale, copia in documentDirectory/foto/<uuid>.jpg, crea Receipt 'pending'
// runtime.ts
export function startQueueRuntime(db: Db, onChange: () => void): () => void; // recoverInterrupted + runQueue all'avvio, al ritorno in foreground (AppState) e al ritorno della rete (expo-network); ritorna unsubscribe
```
Testi UI (copia esatta): titolo "Scontrini"; pulsanti "Fotocamera", "Galleria", "Esporta Excel", "Esporta PDF", "Condividi progetto", "Importa progetto", "Riprova", "Elimina"; stati "In attesa", "In analisi…", "In attesa del tasso", "Errore", "Da completare"; badge "Possibile duplicato"; al primo avvio senza chiave apre Impostazioni con "Inserisci la tua chiave OpenAI per analizzare gli scontrini". Totale in alto: "Totale: 75,33 €" e, se `missing > 0`, "(N senza importo)". Formati: date `gg/mm/aaaa`, importi con virgola decimale (`Intl.NumberFormat('it-IT')`). Export Excel/PDF: scrive in cache, poi `Sharing.shareAsync`.

- [ ] **Step 1:** Implementa le schermate.
- [ ] **Step 2:** `npx tsc --noEmit` e `npx jest` → PASS.
- [ ] **Step 3: Verifica su simulatore** — `npx expo run:ios` su simulatore iPhone e iPad (iOS 26.5): crea progetto, aggiungi una foto da galleria (trascina `receipt_analyzer/data/scontrini/Scontrino_20250124_210727.jpg` e una HEIC `Scontrino_20251206_220004.png` nel simulatore), con chiave finta l'elemento va in "Errore" con "Chiave OpenAI non valida"; modifica a mano importo/valuta e verifica ricalcolo EUR; Esporta Excel/PDF apre il foglio di condivisione. Screenshot iPhone e iPad (split view) con `xcrun simctl io booted screenshot`.
- [ ] **Step 4:** Commit `feat(mobile): interfaccia progetti, scontrini, dettaglio e impostazioni`.

### Task 11: Apertura diretta dei file `.scontrini`

**Files:**
- Modify: `mobile/app.json` (iOS `infoPlist.CFBundleDocumentTypes` + `UTExportedTypeDeclarations` con UTI `com.enzococca.scontrini.project`, estensione `scontrini`, conforme a `public.zip-archive`; Android `intentFilters` VIEW per `application/zip`, `application/octet-stream` e pathPattern `.*\\.scontrini`)
- Create: `mobile/app/+native-intent.tsx` (instrada gli URL `file://…scontrini` e `content://` verso `/import?uri=`), `mobile/app/import.tsx` (legge il file, `importProject`, mostra riepilogo "Importati: N nuovi, N aggiornati, N eliminati" e apre il progetto)
- Modify: `mobile/app/index.tsx` ("Importa progetto" usa expo-document-picker e la stessa schermata)

- [ ] **Step 1:** Implementa.
- [ ] **Step 2: Verifica su simulatore** — esporta un progetto, `xcrun simctl openurl booted file://<path>.scontrini` (o AirDrop simulato tramite app File), compare il riepilogo; reimportando lo stesso file → "0 nuovi, 0 aggiornati".
- [ ] **Step 3:** Commit `feat(mobile): apertura e importazione file .scontrini`.

### Task 12: Installazione su iPhone e iPad

**Files:**
- Create: `mobile/scripts/install-ios.sh` (prebuild, `xcodebuild -workspace ios/Scontrini.xcworkspace -scheme Scontrini -configuration Release -destination generic/platform=iOS -allowProvisioningUpdates DEVELOPMENT_TEAM=668967U5LQ`, poi per ogni device in `xcrun devicectl list devices` → `xcrun devicectl device install app --device <id> <.app>`)
- Modify: `README.md` (sezione "App mobile": installazione iOS, Android, condivisione progetti)

- [ ] **Step 1:** Chiedi al proprietario di collegare iPhone e iPad via cavo, sbloccarli, "Autorizza questo computer", e attivare Impostazioni → Privacy e sicurezza → Modalità sviluppatore; verificare che l'account Apple sia in Xcode → Settings → Accounts.
- [ ] **Step 2:** Esegui lo script; Expected: `App installed` per ciascun dispositivo. Se la firma fallisce per mancanza del certificato "Apple Development", aprire una volta il progetto in Xcode (Signing & Capabilities → team 668967U5LQ) e riprovare.
- [ ] **Step 3:** Commit `chore(mobile): script installazione iOS e documentazione`.

### Task 13: APK Android in CI

**Files:**
- Modify: `.github/workflows/mobile.yml` (job `android` dopo `test`: Java 17, `npx expo prebuild --platform android --no-install`, keystore da secret base64 `ANDROID_KEYSTORE_B64` + `ANDROID_KEYSTORE_PASSWORD` + `ANDROID_KEY_ALIAS` + `ANDROID_KEY_PASSWORD`, `./gradlew assembleRelease` con firma passata via proprietà Gradle iniettate dallo step (o config plugin `mobile/plugins/withReleaseSigning.js`), artifact `Scontrini-android.apk`, allegato alle release `v*`)
- Create: `mobile/plugins/withReleaseSigning.js`

- [ ] **Step 1:** Genera localmente il keystore (`keytool -genkeypair -v -storetype PKCS12 -keystore scontrini-release.keystore -alias scontrini -keyalg RSA -keysize 2048 -validity 10000`) **fuori dal repo** (es. `~/.scontrini-keys/`), carica i 4 secret con `gh secret set`, ricorda al proprietario di conservare il keystore (senza di esso non si possono installare aggiornamenti sopra l'app esistente).
- [ ] **Step 2:** Push; Expected: job `android` verde, artifact APK ~30–60 MB; `apksigner verify --print-certs` nello step stampa il certificato.
- [ ] **Step 3:** Commit `ci(mobile): build APK Android firmato`.

---

## Self-review (eseguita)

- Copertura spec: progetti (T7, T10), foto/galleria multiple (T10), GPT-4o una chiamata (T4), tasso storico + mirror + riserva + ricalcolo (T3, T8), coda offline (T8, T10 runtime), duplicati (T5, T8, T10), Excel/PDF + condivisione (T6, T10), file `.scontrini` + unione + apertura diretta (T5, T9, T11), chiave in Portachiavi + autore (T7), iPad due colonne (T10), install iOS (T12), APK CI (T13), test Jest + CI (T1). Nessun requisito scoperto.
- Tipi coerenti: `Receipt`/`Project` (T1) usati ovunque; `NetworkError` definita in T3 e riusata in T4/T8; `RateResult` T3 → T7.
