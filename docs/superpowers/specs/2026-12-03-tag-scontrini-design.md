# Tag sugli scontrini (app mobile) — design breve

Approvato il 2026-12-03.

## Perché
Raggruppare gli scontrini di un progetto (es. "Hotel", "Cliente Rossi", "Rimborsabile") per vederli insieme, filtrarli e avere i subtotali per la nota spese, anche nell'Excel/PDF e nei progetti condivisi.

## Decisioni dell'utente
- Tag sugli **scontrini**, dentro un progetto (non sui progetti).
- **Più tag** per scontrino: uno scontrino compare in ogni suo gruppo; la somma dei subtotali può superare il totale (detto esplicitamente nel riepilogo).
- Su Android il menu del progetto deve mostrare tutte le voci (Rinomina/Elimina erano nascoste dal limite di 3 pulsanti di Alert).

## Approcci
- **Lista di tag dentro lo scontrino (scelto):** colonna `tags` (JSON) nella tabella receipts e campo `tags: string[]` nel file `.scontrini`. Viaggia con lo scontrino e usa le regole di unione esistenti (vince la versione più recente dello scontrino).
- Tabella separata tag/scontrino: più "normalizzata" ma complica l'unione dei progetti condivisi senza vantaggi per l'utente. Scartata.

## Comportamento
1. Scheda scontrino: tag come pastiglie con ✕; campo "+ tag" con suggerimenti dai tag del progetto. Normalizzazione: spazi tolti/compressi, doppioni senza distinzione di maiuscole (resta la prima grafia), massimo 30 caratteri.
2. Lista progetto: barra filtri `Tutti · <tag…> · Senza tag`; un tag selezionato filtra la lista e mostra il suo totale. Pressione lunga su un tag: rinomina (unisce se il nuovo nome esiste) o elimina da tutti gli scontrini del progetto.
3. Riepilogo per tag: conteggio e totale EUR per tag, con la nota "Uno scontrino con più tag è contato in ognuno".
4. Excel: colonna "Tag" (tag separati da ", ") e foglio "Per tag" (Tag, Scontrini, Totale EUR). PDF: colonna Tag e riepilogo per tag.
5. File `.scontrini`: campo `tags`; file senza il campo → nessun tag.
6. Versione 1.1.0 insieme al menu Android completo.

## Esclusi
- App desktop (non ha progetti).
- Tag assegnati automaticamente dall'analisi.

## Lasciato a chi costruisce
Aspetto grafico delle pastiglie e della barra filtri, nel tema esistente.
