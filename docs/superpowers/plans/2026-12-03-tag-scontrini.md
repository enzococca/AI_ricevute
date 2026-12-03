# Tag sugli scontrini Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Più tag per scontrino dentro un progetto, con filtro, subtotali, rinomina/elimina tag, Excel/PDF e condivisione; più il menu Android completo del progetto.

**Architecture:** `tags: string[]` nel tipo `Receipt`, salvato come JSON nella colonna `receipts.tags` (aggiunta con ALTER se manca). Logica pura in `src/logic/tags.ts` (normalizzazione, raccolta, riepilogo, filtro, rinomina). UI: pastiglie nella scheda scontrino, barra filtri nella lista del progetto.

**Tech Stack:** Expo SDK 58 / React Native, TypeScript, jest-expo, expo-sqlite, xlsx.

**Spec:** `docs/superpowers/specs/2026-12-03-tag-scontrini-design.md`

## Global Constraints
- Testi UI in italiano.
- Normalizzazione tag: trim, spazi interni compressi a uno, doppioni senza distinzione di maiuscole (resta la prima grafia), massimo 30 caratteri (si tronca), tag vuoti scartati.
- Nota riepilogo, testo esatto: `Uno scontrino con più tag è contato in ognuno.`
- Excel: colonna `Tag` (tag uniti da `, `) dopo `Sottocategoria`; foglio `Per tag` con intestazioni `Tag`, `Scontrini`, `Totale EUR`.
- Filtro "Senza tag": etichetta esatta `Senza tag`.
- Versione app 1.1.0, android versionCode 4, ios buildNumber 4.
- Comandi da `mobile/`: test `npx jest`, tipi `npx tsc --noEmit`.

## Review Focus
- Database esistente senza colonna `tags` (app già installata): la migrazione deve aggiungerla senza perdere dati, e rieseguirla non deve fallire.
- File `.scontrini` vecchio senza `tags` o con `tags` non valido (numero, lista con non-stringhe): → tag normalizzati / `[]`, mai errore.
- Rinomina di un tag in un nome già presente nello stesso scontrino: niente doppione.
- Scontrini eliminati o senza importo EUR: esclusi da conteggi/totali per tag come dal totale progetto (senza EUR contano nel numero ma non nel totale).
- Modificare solo i tag di uno scontrino in coda non deve far ripartire il ricalcolo EUR né l'analisi in modo diverso da oggi.

---

### Task 1: Logica dei tag

**Files:**
- Create: `mobile/src/logic/tags.ts`
- Modify: `mobile/src/logic/types.ts` (Receipt: `tags: string[]`), `mobile/src/testing/fixtures.ts` (`tags: []` di default)
- Test: `mobile/src/logic/__tests__/tags.test.ts`

**Interfaces:**
- Produces:
  - `normalizeTags(input: unknown): string[]`
  - `projectTags(receipts: Receipt[]): string[]` — tag degli scontrini non eliminati, ordinati alfabeticamente (localeCompare 'it', sensitivity base)
  - `TagFilter = { kind: 'all' } | { kind: 'none' } | { kind: 'tag'; tag: string }`
  - `filterByTag(receipts: Receipt[], f: TagFilter): Receipt[]` (confronto senza maiuscole)
  - `tagSummary(receipts: Receipt[]): { tag: string; count: number; totalEur: number; missing: number }[]` — un elemento per tag di `projectTags`, stesso ordine; non eliminati; totale arrotondato con `roundEur`
  - `renameTagIn(tags: string[], from: string, to: string): string[]` — `to` vuoto = elimina; risultato normalizzato

- [ ] **Step 1: test che falliscono**

```ts
test('normalizeTags: spazi, doppioni senza maiuscole, 30 caratteri, non-stringhe', () => {
  expect(normalizeTags(['  Hotel ', 'hotel', 'Cliente   Rossi', '', 3, 'x'.repeat(40)])).toEqual(['Hotel', 'Cliente Rossi', 'x'.repeat(30)]);
  expect(normalizeTags(undefined)).toEqual([]);
  expect(normalizeTags('Hotel')).toEqual([]);
});
test('projectTags: unione ordinata, esclusi gli eliminati', () => { /* r1 ['Hotel','Rimborsabile'], r2 ['hotel','Cliente Rossi'], r3 deleted ['Vecchio'] → ['Cliente Rossi','Hotel','Rimborsabile'] */ });
test('filterByTag: tag (senza maiuscole), Senza tag, Tutti', () => { /* ... */ });
test('tagSummary: scontrino con due tag contato in entrambi; senza EUR conta nel numero ma non nel totale', () => {
  // r1 Hotel+Rimborsabile 30.87; r2 Hotel amountEur null; r3 Rimborsabile 10
  // → [{tag:'Hotel',count:2,totalEur:30.87,missing:1},{tag:'Rimborsabile',count:2,totalEur:40.87,missing:0}]
});
test('renameTagIn: rinomina, unisce se già presente, elimina con nome vuoto', () => {
  expect(renameTagIn(['Hotel', 'Albergo'], 'hotel', 'Albergo')).toEqual(['Albergo']);
  expect(renameTagIn(['Hotel', 'Cena'], 'Hotel', 'Alloggio')).toEqual(['Alloggio', 'Cena']);
  expect(renameTagIn(['Hotel', 'Cena'], 'Hotel', '')).toEqual(['Cena']);
});
```

- [ ] **Step 2:** `npx jest src/logic/__tests__/tags.test.ts` → FAIL (modulo mancante)
- [ ] **Step 3:** implementare `tags.ts`, aggiungere `tags` a `Receipt` e alla fixture; correggere ogni punto che costruisce un `Receipt` finché `npx tsc --noEmit` è pulito (es. creazione scontrino in `src/services`, `parseReceipt` in merge: per ora `tags: normalizeTags(raw.tags)`).
- [ ] **Step 4:** `npx jest && npx tsc --noEmit` → tutto verde
- [ ] **Step 5:** commit `feat(mobile): logica dei tag degli scontrini`

### Task 2: Database e file condiviso

**Files:**
- Modify: `mobile/src/db/schema.ts`, `mobile/src/db/repo.ts`, `mobile/src/logic/merge.ts`
- Test: `mobile/src/db/__tests__/repo.test.ts`, `mobile/src/logic/__tests__/merge.test.ts`

**Interfaces:**
- Consumes: `normalizeTags` (Task 1)
- Produces: `renameTagInProject(db: Db, projectId: string, from: string, to: string, now: string): Promise<number>` in `repo.ts` — aggiorna solo gli scontrini (non eliminati) che contengono `from`, imposta `updated_at = now`, ritorna quanti ne ha cambiati.

- [ ] **Step 1: test che falliscono**
  - repo: `saveReceipt` + `getReceipt` conserva `tags: ['Hotel','Rimborsabile']`.
  - repo: database creato con lo schema vecchio (tabella receipts senza `tags`, una riga) → `migrate` → la riga si legge con `tags: []`; `migrate` due volte non fallisce.
  - repo: `renameTagInProject(db,'p1','Hotel','Alloggio','T9')` cambia 2 scontrini su 3, ritorna 2, `updatedAt` 'T9' sui cambiati, invariato sull'altro.
  - merge: scontrino remoto con `tags: ['Hotel']` arriva; con `tags: 5` → `[]`; senza campo → `[]`.
- [ ] **Step 2:** `npx jest src/db src/logic/__tests__/merge.test.ts` → FAIL
- [ ] **Step 3:** `migrate`: dopo il CREATE, `PRAGMA table_info(receipts)` e `ALTER TABLE receipts ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'` se manca. `RECEIPT_COLUMNS`/`saveReceipt` includono `tags` (JSON.stringify); `toReceipt` usa `normalizeTags(JSON.parse(...))` con fallback `[]` su JSON non valido. Implementare `renameTagInProject` con `renameTagIn`.
- [ ] **Step 4:** `npx jest && npx tsc --noEmit` → verde
- [ ] **Step 5:** commit `feat(mobile): tag salvati nel database e nel file condiviso`

### Task 3: Excel e PDF

**Files:**
- Modify: `mobile/src/logic/excel.ts`, `mobile/src/logic/pdfHtml.ts`
- Test: `mobile/src/logic/__tests__/excel.test.ts`, `mobile/src/logic/__tests__/pdfHtml.test.ts`

**Interfaces:**
- Consumes: `tagSummary` (Task 1)
- Produces: `tagSummaryRows(receipts: Receipt[]): (string | number)[][]` in `excel.ts` — intestazione + una riga per tag `[tag, count, totalEur]`.

- [ ] **Step 1: test che falliscono**
  - `EXCEL_COLUMNS` contiene `'Tag'` subito dopo `'Sottocategoria'`; una riga con tags `['Hotel','Rimborsabile']` ha `'Hotel, Rimborsabile'` in quella colonna.
  - `tagSummaryRows` → `[['Tag','Scontrini','Totale EUR'], ['Hotel', 2, 30.87], ...]`.
  - workbook letto con `XLSX.read(base64,{type:'base64'})`: fogli `['Scontrini','Per tag']`; senza tag nel progetto → solo `['Scontrini']`.
  - PDF: contiene `<th>Tag</th>`, `Hotel, Rimborsabile` e la frase esatta della nota quando ci sono tag; senza tag la sezione riepilogo per tag non compare.
- [ ] **Step 2:** `npx jest src/logic/__tests__/excel.test.ts src/logic/__tests__/pdfHtml.test.ts` → FAIL
- [ ] **Step 3:** implementare (larghezza colonna Tag 25; tag escapati con `esc` nel PDF).
- [ ] **Step 4:** `npx jest && npx tsc --noEmit` → verde
- [ ] **Step 5:** commit `feat(mobile): tag nell'Excel e nel PDF`

### Task 4: Interfaccia (pastiglie, filtri, menu)

**Files:**
- Create: `mobile/src/ui/TagEditor.tsx`, `mobile/src/ui/TagBar.tsx`
- Modify: `mobile/src/ui/ReceiptForm.tsx`, `mobile/app/project/[id].tsx`, `mobile/app.json`
- Already done on branch (commit here): `mobile/src/ui/ActionMenu.tsx` + uso in `app/project/[id].tsx`

**Interfaces:**
- Consumes: `normalizeTags`, `projectTags`, `filterByTag`, `tagSummary`, `TagFilter`, `renameTagInProject`, `ActionMenu`/`MenuAction`, `NameDialog`
- Produces: `TagEditor({ value: string[]; suggestions: string[]; onChange(tags: string[]): void })`; `TagBar({ tags: string[]; value: TagFilter; onChange(f: TagFilter): void; onLongPress(tag: string): void })`

- [ ] **Step 1:** `TagEditor` nella scheda scontrino sotto Sottocategoria: pastiglie con ✕, campo "+ tag" (aggiunge con invio, passa da `normalizeTags`), suggerimenti = tag del progetto non ancora presenti che iniziano con il testo (max 6). I tag fanno parte delle modifiche salvate con "Salva" (`dirty`), passando da `saveUserEdit` come oggi.
- [ ] **Step 2:** `TagBar` in cima alla lista del progetto (solo se il progetto ha tag): `Tutti`, ogni tag, `Senza tag`; selezione → lista filtrata e card totale che mostra il totale del filtro. Sotto, card "Per tag" con `tagSummary` (tag, numero, totale) e la nota esatta. Pressione lunga su un tag → `ActionMenu` con "Rinomina tag" (NameDialog, poi `renameTagInProject`) ed "Elimina tag" (conferma, poi `renameTagInProject(..., '')`); poi `refresh()` e filtro su `Tutti`.
- [ ] **Step 3:** versione 1.1.0 / versionCode 4 / buildNumber 4 in `app.json`.
- [ ] **Step 4:** `npx jest && npx tsc --noEmit` → verde; build iOS e prova su iPhone: aggiungere 2 tag a uno scontrino, filtrare, rinominare e eliminare un tag, esportare Excel.
- [ ] **Step 5:** commit `feat(mobile): tag nella scheda e filtri per tag; menu Android completo; versione 1.1.0`
