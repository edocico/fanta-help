# L'asta di riparazione di gennaio — piano d'implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** far svincolare giocatori con un rimborso, e rimetterli all'asta a gennaio insieme a chi
era rimasto libero e a chi è arrivato in Serie A nel frattempo — senza aggiungere uno stato alla
lega e senza spostare l'impronta di nessuna fotografia già cristallizzata.

**Architecture:** additiva, e appesa all'annata. Nasce `repair_window`, una riga figlia di `league`
con tre fasi proprie — `release` → `bidding` → `done` — e accanto `player_release`, che congela ogni
svincolo: prezzo pagato, ruolo di slot, sequenza, uuid dell'acquisto e la ragione confermata. La
finestra **vive dentro `review`**, che è già scrivibile: `snapshot.reopen` porta `closed → review` e
lì `assign`, `purchase.update` e `purchase.delete` passano già da `editablePhase`. Un sesto stato di
`league` è stato misurato e scartato — la migrazione che allarga quel CHECK fa `DROP TABLE league`
dentro una transazione dove `PRAGMA foreign_keys = OFF` è inerte, svuota sette tabelle in cascata e
stampa `migrate: ok`. I crediti diventano `budget − spesi − bruciati`, dove *bruciato* è
`prezzo_pagato − rimborso`, e ogni annata mai riparata ha `bruciati = 0`: quindi ogni numero di oggi
resta identico, impronte comprese.

**Tech Stack:** Electron + electron-vite · React + TypeScript · better-sqlite3 + Drizzle nel main ·
Tailwind v4 + shadcn/ui · Zustand + TanStack Query nel renderer · Vitest · electron-builder.

**Spec:** [`docs/superpowers/specs/2026-09-08-asta-di-riparazione-design.md`](../specs/2026-09-08-asta-di-riparazione-design.md)

**Base:** `main` a `17dbbfa` (0.4.0, la Fase 9 fusa), **464 test verdi**, 63 canali, 68 codici
d'errore, 20 invarianti nel documento 1, ultima migrazione `0004`. I commit fra `3ec049d` e questo
non toccano `src/`: verificato con `git diff --stat 3ec049d 17dbbfa -- src/`, che e' vuoto — quindi
ogni misura presa su `3ec049d` o su `24fc400` vale ancora, ed e' il motivo per cui i task li citano.

---

## Global Constraints

Valgono per **ogni** task, e non vengono ripetuti dentro i task.

**Le tre regole di casa.** Il database vive solo nel main — il renderer non importa Drizzle e parla
solo con l'API tipizzata via IPC. Le invarianti stanno nei servizi, non nell'interfaccia: il bottone
si disabilita per cortesia, il servizio rivalida sempre. Ogni tipo è definito una volta sola in
`src/shared`, che non importa mai da `main` o `renderer` e non dipende né da Node né dal DOM.

**Lingua.** Codice, identificatori, commenti e nomi di file in **inglese**. Testi rivolti all'utente
in **italiano**, e stanno in `src/shared/errors.ts` accanto al codice, mai sparsi nei componenti.
**L'apostrofo a schermo è ’ (U+2019)**, come in `errors.ts`, non quello dritto.

**Errori.** Mai eccezioni attraverso il confine IPC: sempre `Result<T>` con un codice. Un servizio
che rifiuta chiama `raise('CODICE', {…})`; un `throw new Error` qualsiasi arriva al renderer come
`UNKNOWN` e il messaggio giusto sparisce senza che niente fallisca. Se una tabella ha un `UNIQUE`,
il servizio che la alimenta deve rifiutare **prima** che l'indice lanci. Un giudizio di *merito*
invece non passa da `raise`: è una `Violation`, unione discriminata, che diventa frase in
`violationMessage`.

**Scrittura.** Ogni scrittura che tocca più tabelle sta in una transazione, e ogni guardia va
**dentro** la transazione che protegge: `ipcMain.handle` non serializza le invoke, e una guardia
separata dalla sua scrittura da un'attesa protegge il passato.

**Migrazioni.** Gli statement di un `.sql` vanno separati da `--> statement-breakpoint`. La voce
nuova di `drizzle/meta/_journal.json` vuole un `when` **maggiore dell'ultimo**, o su ogni database
esistente la migrazione viene saltata in silenzio. E `drizzle/meta/0003_snapshot.json` **non
esiste**: `drizzle-kit generate` diffa dall'ultimo snapshot che trova, quindi va guardato cosa
emette prima di crederci.

**Un `enum` di Drizzle non emette SQL.** Tipizza in TypeScript e basta: senza un `check()` accanto
il vincolo esiste solo nel compilatore e il database accetta qualunque cosa.

**I totali dei test si leggono in forma relativa.** Al Passo 1 di ogni task,
`npm test 2>&1 | grep -E '^ *Tests '` e si **segna il numero N**; al passo di chiusura il totale
deve dire **N + k**, e mai meno di N. Un numero assoluto preso dal `main` intatto è sbagliato da
questo task in poi, perché i task prima hanno aggiunto i propri: la base misurata, 464 test su 19
file a `24fc400`, serve al solo Task 1. Un totale **più basso** di N non è una prova andata bene, è
una prova non eseguita: vuol dire che un file non compila e Vitest l'ha scartato.

**Prima di mutare un file apposta, `git add`.** Ogni ripristino che legge dall'indice —
`git checkout <file>`, `git checkout -- <file>`, `git restore <file>`, sono la stessa cosa — riscrive
il file **dall'indice**, quindi butta via anche le modifiche non ancora messe in stage, non solo la
mutazione. È successo eseguendo il Task 2 di questo piano. Con un `git add` prima, il ripristino
rimette il lavoro e toglie la sola mutazione, e non c'è nessun passo di ripristino da dimenticare —
è meglio del `cp` che i passi scrivono, che resta corretto. **Non** «migliorare» il comando in
`git checkout HEAD -- <file>`: quello riscrive anche l'indice e uccide la difesa. La riga completa
sta nella tabella delle trappole del `CLAUDE.md`.

**Test.** I test girano su Node e **non possono toccare il database**: la logica pura va in
`src/shared/domain.ts` e si prova con Vitest, i servizi si provano con `/prova-servizio` — sempre
**nei due versi**, il caso che passa e il caso che deve fallire. Un harness eseguito in un verso
solo stampa i numeri giusti anche col codice rotto. Dopo aver scritto una guardia, `/muta`.

**Il fissato viene prima.** Il database di sviluppo non regge questa fase, ed è misurato: «Prova del
giro» ha 34 acquisti **tutti da 1 credito** — dove `refundOf(1,'all')` e `refundOf(1,'half')` danno
entrambi 1, quindi le due politiche sono indistinguibili — ed è in `auction` senza versione
cristallizzata, quindi l'invariante 22 non lascia aprire nessuna finestra. «Fanta fotta» è `closed`
ma ha **tre squadre e un acquisto da 100**. Il Task 4 ne costruisce uno apposta, in
`<userData> (dev)`, perché il main fa `app.setPath('userData', … + ' (dev)')` e sbagliando l'app
parte su un database nuovo e vuoto.

**Le parole.** Il contenitore è la «lega», il figlio è l'«annata». «stagione» è il listone, e
«serie» nel senso del contenitore non compare mai a schermo. I crediti che tornano indietro sono
**recuperati**, non «rientrati»: quella parola è già stampata da `Comparison.tsx:57` per i
*giocatori* tornati nel listone, due schermate prima. E l'app **non conosce il mese**: non si scrive
«ad agosto» né «a settembre», si nomina il listone.

**Copy che conta.** Un messaggio che conta sa contare fino a **uno e a zero**, e l'accordo non è
solo di numero: l'articolo deve concordare. Dove una frase porta **due** conteggi che variano
indipendentemente si compone da frammenti che contano da soli, come `credits()`, `purchases()` e
`teams()` in `errors.ts` — non da frasi intere scelte da un ternario. E una cifra animata da
`Figure kind="money"` arrotonda ogni fotogramma su 200ms mentre singolare e plurale si scelgono sul
valore d'arrivo: accanto a lei il sostantivo si **toglie**, non si anima.

**L'ordine dell'import è un vincolo, non una preferenza.** `frozenBy` (`dataset-import.ts:146-159`)
filtra per **stagione** e non per lega: basta un'altra annata della stessa stagione in `auction` o
`review` per rifiutare l'import a tutte. Quindi il listone di gennaio si importa **una volta sola,
prima di aprire qualunque finestra**.

**Le invarianti nuove sono la 21-35.** Il documento 1 §5 ne elenca già **20** su `main`. I canali
sono **63** e diventano 72; il numero autorevole è `Object.keys(contracts).length`, che è
l'espressione di `coverage.test.ts` — un `grep` che assomiglia alla forma di un canale ne conta 65,
e due di quelli canali non sono.

---

## Struttura dei file

Generata dai blocchi **Files:** dei quattordici task, non ricordata: quando l'ordine cambia, questa
tabella e' la prima cosa che invecchia, e nella prima stesura mandava sistematicamente al task
sbagliato. Cinquantasei file in tutto; qui i ventidue che portano il lavoro.

| File | Responsabilità | Task |
|---|---|---|
| `src/shared/domain.ts` | `refundOf`, `sunkOf`, `creditsOf`, `bidBounds`, `REPAIR_TRANSITIONS`, la quinta `Violation`, `inSerieAInRepair` | 1, 2, 8, 9, 11 |
| `drizzle/0005_repair_window.sql` | La migrazione additiva: due tabelle, una colonna, **cinque** indici (tre nominati più i due dei `uuid` unique), dieci CHECK | 3 |
| `drizzle/meta/_journal.json` · `meta/0005_snapshot.json` | La voce della 0005, con `when` maggiore dell'ultima | 3 |
| `src/main/db/schema.ts` | `repairWindow`, `playerRelease`, `player.arrivedAt` | 3 |
| `tools/fixtures/riparazione.ts` · `package.json` | **Nuovo.** Dieci squadre, rose piene, prezzi larghi, una versione cristallizzata | 4 |
| `src/main/services/repair.ts` | **Nuovo.** La finestra, lo svincolo, la popolazione comprabile | 5, 6, 9 |
| `src/main/services/league.ts` | `repairPhase` dentro `league.list` | 5 |
| `src/main/services/snapshot.ts` | L'invariante 32 in `crystallise`, e `buildContent` che emette la quarta chiave | 5, 7 |
| `src/shared/snapshot.ts` | `snapshotRepair`, la quarta chiave di `canonicalize`, `formatVersion` 2, `snapshotReport` | 7, 8, 14 |
| `src/main/services/auction.ts` | I crediti al netto del bruciato, la popolazione, il pavimento, l'annulla | 2, 8, 9, 10 |
| `src/main/services/price-history.ts` | Acquisti **∪** svincoli, o il prezzo di settembre sparisce | 8 |
| `src/main/services/comparison.ts` | `spent + sunk`, e la versione dichiarata in intestazione | 8 |
| `src/main/services/listone-import.ts` · `dataset-import.ts` · `folder-import.ts` | `arrived_at` nei `values` e il ciclo dei rientrati | 11 |
| `src/main/services/snapshot-io.ts` · `src/shared/workbook.ts` | La riparazione attraversa export, import e il foglio Excel | 12 |
| `src/shared/contracts.ts` · `src/main/ipc/handlers.ts` · `src/shared/types.ts` | I nove canali, e i campi nuovi di `auction.state` e `league.list` | 5, 6, 8, 9, 11, 14 |
| `src/shared/errors.ts` | I tredici codici, e le parole | 2, 5, 6, 9, 10, 12, 13, 14 |
| `src/renderer/src/features/repair/` | **Nuovo.** `RepairView`, `RulesPanel`, `TeamReleases`, `board.ts` e le loro etichette | 13 |
| `src/renderer/src/features/report/ReportView.tsx` | **Il 13 nel piede** (la porta: i gesti 2 e 3), **il 14 altrove** (il resoconto di gennaio) | 13, 14 |
| `src/renderer/src/features/review/ReviewView.tsx` · `Row.tsx` · `Controls.tsx` | Il minimo che viaggia, l'annulla, la chiusura della riparazione | 9, 10, 14 |
| `src/renderer/src/features/auction/AssignPanel.tsx` · `AuctionView.tsx` | Il pavimento, la banda, la provenienza | 2, 9, 14 |
| `src/renderer/src/features/leagues/` · `settings/DataSection.tsx` · `App.tsx` | La riga di stato in tre schermate, la rotta, l'anteprima dell'import | 11, 13 |
| `docs/01` · `docs/02` · `docs/03` · `docs/05` · `docs/06` · `CLAUDE.md` | I documenti — `docs/02` §6 lo tocca il task dell'annulla, non quello dei documenti | 10, 11, 14 |

---

### Task 1: Le tre funzioni dei soldi, e la prova che il fissato non le regge

L'asta di riparazione introduce un secondo modo di spendere crediti — svincolare e non
riprenderseli tutti — e la spec §7 lo riduce a tre righe di aritmetica: `refundOf`, `sunkOf`,
`creditsOf`. Sono le uniche tre righe di questa fase che si possono provare senza un database,
quindi vengono prima di tutto: il servizio del Task successivo le chiamerà invece di riscrivere la
sottrazione, e la macchina a stati della finestra (`REPAIR_TRANSITIONS`, `canRepairStep`) nasce qui
per la stessa ragione per cui `LEAGUE_TRANSITIONS` è dati e non una catena di `if` sparsa nei
servizi.

Il task esiste anche per una seconda ragione, che è metà del suo valore: **il fissato che questa
repo ha sotto mano non distingue le due politiche di rimborso.** Nel database di sviluppo
`purchase` ha 35 righe e **34 valgono 1 credito** — misurato l'8 settembre 2026 leggendo una copia
dei tre file di `~/.config/Fanta Help (dev)` con `node:sqlite`, `select price, count(*) from
purchase group by price` risponde `{price: 1, n: 34}` e `{price: 100, n: 1}`. Su un prezzo di 1,
`refundOf(1, 'all')` e `refundOf(1, 'half')` danno **entrambi 1**: una prova costruita su quel
valore passerebbe identica con le due politiche scambiate. È la riga del `CLAUDE.md` sui due campi
di un fissato con lo stesso valore, e qui arriva prima del codice invece che dopo.

**File:**
- Modifica: `src/shared/domain.ts:1247` (il docblock di una riga sopra `export type PlanTotals`) e
  **in fondo al file**, dopo `groupRebuys`, che chiude a riga 2184
- Modifica: `src/shared/domain.test.ts:2-66` (il blocco di import) e **in fondo al file**, dopo
  `describe('groupRebuys', …)`, che chiude a riga 2674
- Test: `src/shared/domain.test.ts`
- Temporaneo, non committato: il TSV delle mutazioni e i due file minificati del Passo 2, sotto
  `$(mktemp -d)`

**Interfacce:**

- *Consuma:* niente dai task precedenti — è il primo. Dal codice esistente conosce solo la **forma**
  di quello a cui si affiancherà, mai una tabella: `LEAGUE_TRANSITIONS` /`canTransition`
  (`domain.ts:342-354`) di cui la coppia nuova è la gemella; `shareOut` (`domain.ts:1053-1064`),
  cioè l'arrotondamento *opposto* e il perché; `maxBid` (`domain.ts:605-609`), che è l'unico posto
  dove uno zero va imposto; `planTotals` (`domain.ts:1269`), che fa la sottrazione somigliante e
  risponde a un'altra domanda; `rosterState` (`src/main/services/auction.ts:99`), che oggi scrive
  `credits: budget - spent` e nel Task del servizio diventerà una chiamata a `creditsOf`.
  `domain.ts` è puro — nessun import da `main`, da `renderer`, da Node o dal DOM — e questo task non
  ne aggiunge nessuno.
- *Produce*, e i task successivi importano da `@shared/domain` con questi nomi esatti:
  - `export const REFUND_POLICIES = ['all', 'half'] as const`
  - `export type RefundPolicy = (typeof REFUND_POLICIES)[number]`
  - `export const RELEASE_REASONS = ['still_in_serie_a', 'gone_from_serie_a'] as const`
  - `export type ReleaseReason = (typeof RELEASE_REASONS)[number]`
  - `export const REPAIR_PHASES = ['release', 'bidding', 'done'] as const`
  - `export type RepairPhase = (typeof REPAIR_PHASES)[number]`
  - `export function refundOf(pricePaid: number, policy: RefundPolicy): number`
  - `export function sunkOf(pricePaid: number, refund: number): number`
  - `export function creditsOf(budget: number, spent: number, sunk: number): number`
  - `export const REPAIR_TRANSITIONS: Readonly<Record<RepairPhase, readonly RepairPhase[]>>`
  - `export function canRepairStep(from: RepairPhase, to: RepairPhase): boolean`

  Le tre costanti sono anche i valori che la migrazione scriverà nei `CHECK` di `repair_window` e
  di `player_release` (`phase in ('release','bidding','done')`,
  `refund_… in ('all','half')`, `reason in ('still_in_serie_a','gone_from_serie_a')`) e che gli
  `z.enum(...)` dei contratti e dello snapshot consumeranno: **le stringhe qui sono il contratto**,
  non un'etichetta interna.

**Cosa questo task NON tocca**, perché appartiene ad altri: `Violation` e la sua quinta variante
`BELOW_REPURCHASE_FLOOR`, `BidBounds`, `bidBounds`, la firma di `checkPurchase`, `RosterState`, e
qualunque file fuori da `src/shared/domain.ts` e `src/shared/domain.test.ts`.

---

- [ ] **Passo 1: le tre misure di partenza**

Prima di scrivere, prendi i tre numeri contro cui leggerai tutto il resto. Il totale dei test è
quello che distingue una guardia inerte da un file che Vitest ha buttato via, e senza averlo scritto
prima non si riconosce.

```bash
git status --porcelain
npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
npm test -- src/shared/domain.test.ts 2>&1 | grep -E '^ *Tests '
```

Atteso, misurato l'8 settembre 2026 su `main` a `24fc400`:

- `git status --porcelain` non stampa niente;
- la suite intera: `Tests  464 passed (464)`;
- il solo `domain.test.ts`: `Tests  239 passed (239)`.

Se il primo numero non torna, non proseguire indovinando: l'albero ha del lavoro dentro che non è di
questo task, e il `git add` del Passo 10 nomina i due percorsi per esteso proprio perché un commit
deve contenere i file che il task nomina.

- [ ] **Passo 2: il docblock di `PlanTotals`, e la prova che è solo un commento**

L'invariante 28 dice che i crediti residui di una rosa hanno **una sola** implementazione,
`creditsOf`, e che i vicini che fanno una sottrazione somigliante **lo dicono nel proprio
docblock**. Il vicino che vive in questo file è `planTotals`, e la riga di commento che ha oggi non
lo dice. Va scritto adesso, prima che `creditsOf` esista, perché è precisamente il momento in cui
un lettore comincerebbe a scambiarli.

In `src/shared/domain.ts`, sostituisci la riga 1247 — il commento di una riga sopra
`export type PlanTotals` — con:

```ts
/**
 * What the bar of document 2 §4.7 shows above a plan.
 *
 * `remaining` is `budget - spent` and stays that way. Invariant 28 gives the credits left to a
 * **roster** a single implementation, `creditsOf` at the foot of this file, and this is not it: a
 * plan weighs an intention against the whole grid — `slotsTotal` is `totalSlots(slots)`, all
 * twenty-five cells — while `creditsOf` weighs money already spent, and money burned by a release,
 * against one team. There is no team here to burn anything: `plan` carries no `fanta_team_id` at
 * all, and `PlansView.tsx:246` hands this function `league.budget`.
 *
 * Handing it the credits left after a January repair would compare the money of three slots with
 * the cost of twenty-five; the repair spec §7 point 4 measures the result, `byRole.C.budgetShare`
 * coming out at 290%. Written here because the mistake is not visible from the call site.
 */
```

Nient'altro. Poi **dimostra** che è solo un commento, invece di leggerlo nel diff: il `CLAUDE.md`
dice che «ho toccato solo commenti» si dimostra minificando le due versioni e confrontando l'sha256.

```bash
D=$(mktemp -d)
git show HEAD:src/shared/domain.ts > "$D/prima.ts"
node_modules/.bin/esbuild --minify "$D/prima.ts" > "$D/prima.min.js"
node_modules/.bin/esbuild --minify src/shared/domain.ts > "$D/dopo.min.js"
wc -c "$D/prima.min.js" "$D/dopo.min.js"
sha256sum "$D/prima.min.js" "$D/dopo.min.js"
```

Atteso: due file **non vuoti** (13149 byte a `24fc400`) e due sha256 **identici**, entrambi
`df60f5367b88b77a88931c87de261b2c206e68f64a89e6d37b5a24ed9b2690fd`. Guarda la dimensione prima
dell'hash: se esbuild fallisce e lo stderr è soppresso restano due file **vuoti con lo stesso
hash**, `e3b0c442…`, che sembra esattamente la prova che cercavi. Niente `--loader=tsx`: su un file
che ha già la sua estensione esbuild rifiuta l'opzione.

- [ ] **Passo 3: i test, prima del codice**

Aggiungi i nomi al blocco di import in testa a `src/shared/domain.test.ts`, rispettando l'ordine dei
vicini: le funzioni in ordine alfabetico nel corpo della lista, i tipi in fondo fra gli altri
`type`.

```ts
import {
  backupsToPrune,
  bonusIndex,
  byPlayerNewestFirst,
  callRound,
  canCarryFrom,
  canRepairStep,
  canStartAuction,
  canTransition,
  chartBounds,
  checkPurchase,
  creditsOf,
  // … il resto invariato, fino a …
  normalizeName,
  REFUND_POLICIES,
  refundOf,
  RELEASE_REASONS,
  reliability,
  REPAIR_PHASES,
  REPAIR_TRANSITIONS,
  rosterAnomalies,
  spelledOut,
  startShare,
  sunkOf,
  TEAM_COLORS,
  // … il resto invariato, e in fondo ai tipi …
  type ClassicRole,
  type PricedPlayer,
  type RefundPolicy,
  type ReleaseReason,
  type RepairPhase,
  type RosterAnomaly,
  type RosterState,
  type SeriesBuy,
  type Violation,
} from './domain'
```

Poi, **in fondo al file**, dopo l'ultimo `describe`:

```ts
/**
 * Fase 10, l'aritmetica dei crediti della riparazione di gennaio, spec §7.
 *
 * **I numeri qui sono scritti a mano, e il perché è la metà del valore di questo file.** Il
 * fissato che la repo ha sotto mano non regge queste prove: misurato l'8 settembre 2026 su una
 * copia dei tre file di `~/.config/Fanta Help (dev)`, `purchase` ha 35 righe e **34 valgono 1
 * credito** — `select price, count(*) from purchase group by price` risponde `{1: 34}` e
 * `{100: 1}`. Su un credito solo `refundOf(1, 'all')` e `refundOf(1, 'half')` danno **entrambi 1**,
 * quindi una prova costruita sul prezzo che il database di sviluppo ha davvero passerebbe identica
 * con le due politiche scambiate — nel servizio, nel dialogo delle regole, nel resoconto di
 * gennaio. È la riga del CLAUDE.md sui due campi di un fissato con lo stesso valore, presa prima
 * che diventasse un difetto.
 *
 * I valori d'oro sono quelli della risposta 4 dell'utente: 47 → 24, 45 → 23, 1 → 1, 0 → 0. I primi
 * due sono quelli che l'utente ha nominato per decidere l'arrotondamento, e sono dispari apposta:
 * su un prezzo pari le tre funzioni di arrotondamento coincidono e non provano niente. Lo 0 non è
 * inventato — `purchase_price` è `>= 0` (`schema.ts:407`, DDL riga 211) e la spec §8 ricorda che la
 * revisione ammette un acquisto a zero — ma va detto per intero: **oggi nessuna riga vale 0**, e
 * questo è un caso legale mai visto, non un caso misurato.
 */
describe('i crediti della riparazione di gennaio, spec §7', () => {
  it('con la politica «tutto» torna indietro esattamente la cifra pagata', () => {
    expect(refundOf(47, 'all')).toBe(47)
    expect(refundOf(45, 'all')).toBe(45)
    expect(refundOf(1, 'all')).toBe(1)
    expect(refundOf(0, 'all')).toBe(0)
  })

  it('con la politica «metà» arrotonda al più vicino: i quattro valori della risposta 4', () => {
    // Valore d'oro, scritto per intero: è il contratto, non un campione. 23,5 → 24 e 22,5 → 23,
    // cioè il mezzo credito va sempre alla squadra che svincola.
    expect(refundOf(47, 'half')).toBe(24)
    expect(refundOf(45, 'half')).toBe(23)
    expect(refundOf(1, 'half')).toBe(1)
    expect(refundOf(0, 'half')).toBe(0)
  })

  it('le due politiche danno cifre diverse su un prezzo che le distingue', () => {
    // La prova che uno scambio fra `all` e `half` non è invisibile. Senza questa riga i due rami
    // del ternario potrebbero essere invertiti e tutto il resto resterebbe verde sul fissato vero.
    expect(refundOf(47, 'all')).not.toBe(refundOf(47, 'half'))
    expect(refundOf(100, 'all')).not.toBe(refundOf(100, 'half'))
  })

  it('su un credito solo le due politiche coincidono, ed è il fissato che non regge', () => {
    // Non è un difetto: è il fatto che rende inutilizzabili i 34 acquisti da 1 credito del
    // database di sviluppo. Scritto come prova perché il giorno che qualcuno costruisce un
    // fissato per la riparazione questa riga gli dice in faccia quale prezzo non deve scegliere.
    expect(refundOf(1, 'half')).toBe(refundOf(1, 'all'))
  })

  it('non inventa crediti: il rimborso sta fra zero e la cifra pagata', () => {
    // La rete che il CHECK `player_release_refund` mette nel database, provata qui dove la regola
    // vive davvero — un rifiuto che passasse dal CHECK arriverebbe al renderer come `UNKNOWN`.
    for (let price = 0; price <= 300; price += 1) {
      for (const policy of REFUND_POLICIES) {
        const refund = refundOf(price, policy)
        expect(refund).toBeGreaterThanOrEqual(0)
        expect(refund).toBeLessThanOrEqual(price)
      }
    }
  })

  it('le due politiche sono due, e sono queste', () => {
    // `REFUND_POLICIES` non è un'etichetta interna: le stesse due stringhe stanno nei CHECK di
    // `repair_window` e negli `z.enum` dei contratti e dello snapshot. Rinominarne una qui e non
    // là passerebbe il typecheck e romperebbe la scrittura.
    expect(REFUND_POLICIES).toEqual(['all', 'half'])
    expect(RELEASE_REASONS).toEqual(['still_in_serie_a', 'gone_from_serie_a'])
  })

  it('quello che lo svincolo brucia è la parte non tornata indietro', () => {
    expect(sunkOf(47, refundOf(47, 'all'))).toBe(0)
    expect(sunkOf(47, refundOf(47, 'half'))).toBe(23)
    expect(sunkOf(45, refundOf(45, 'half'))).toBe(22)
    expect(sunkOf(1, refundOf(1, 'half'))).toBe(0)
  })

  it('recuperati più bruciati fanno sempre la cifra pagata', () => {
    // L'identità su cui si appoggia il resoconto di gennaio: se questa cade, «recuperati» e
    // «bruciati» stampati a pochi centimetri l'uno dall'altro smettono di raccontare la stessa
    // storia, e nessuno dei due numeri fallisce da solo.
    for (let price = 0; price <= 300; price += 1) {
      for (const policy of REFUND_POLICIES) {
        const refund = refundOf(price, policy)
        expect(refund + sunkOf(price, refund)).toBe(price)
      }
    }
  })

  it('senza finestra i crediti sono la sottrazione di sempre', () => {
    // Il caso di ogni annata precedente alla Fase 10: `sunk` vale 0 e `creditsOf` deve dare
    // esattamente quello che `rosterState` dava prima, o il numero cambia sotto i piedi di leghe
    // già cristallizzate.
    expect(creditsOf(500, 415, 0)).toBe(85)
    expect(creditsOf(500, 0, 0)).toBe(500)
  })

  it('toglie anche i bruciati, e sono i tre numeri del resoconto di gennaio', () => {
    // «spesi 415 · bruciati 23 · in mano 62» del gesto 11, che somma al budget.
    expect(creditsOf(500, 415, 23)).toBe(62)
    expect(415 + 23 + 62).toBe(500)
  })

  it('l’identità budget = spesi + bruciati + in mano regge su qualunque terna', () => {
    for (const budget of [0, 1, 300, 500]) {
      for (const spent of [0, 1, 199, 415]) {
        for (const sunk of [0, 1, 23, 84]) {
          expect(spent + sunk + creditsOf(budget, spent, sunk)).toBe(budget)
        }
      }
    }
  })

  it('scende sotto zero invece di fingere, come fa oggi rosterState', () => {
    // Nessun `Math.max(0, …)` qui, e non per dimenticanza: il §4.10 del documento 2 permette di
    // spostare un giocatore su una squadra già sforata, quindi una rosa in rosso esiste davvero e
    // va **mostrata**. Lo zero lo impone `maxBid` (`domain.ts:608`), che risponde a un'altra
    // domanda — quanto si può offrire, che negativo non ha senso.
    expect(creditsOf(500, 520, 0)).toBe(-20)
    expect(creditsOf(500, 480, 40)).toBe(-20)
  })
})

/**
 * La macchina a stati della finestra, invariante 23.
 *
 * Gemella del ciclo di vita della lega qui sopra, e per la stessa ragione del documento 6 §3: la
 * transizione è una funzione pura, il servizio la chiama invece di riscriverla, e Vitest può
 * guardarla senza toccare il database. Il CHECK `repair_window_phase_times` copre la metà che
 * SQLite sa fare da solo — fase e timbri coerenti nella stessa riga — e non può coprire questa,
 * perché un CHECK non vede la riga di prima.
 */
describe('le fasi della riparazione, invariante 23', () => {
  it('percorre le due frecce, in avanti', () => {
    expect(canRepairStep('release', 'bidding')).toBe(true)
    expect(canRepairStep('bidding', 'done')).toBe(true)
  })

  it('non torna indietro: gli svincoli chiusi restano chiusi', () => {
    // Il gesto 7 è un confine, non un interruttore: riaprirlo rimetterebbe in gioco crediti già
    // rimborsati con l'asta in corso.
    expect(canRepairStep('bidding', 'release')).toBe(false)
    expect(canRepairStep('done', 'bidding')).toBe(false)
    expect(canRepairStep('done', 'release')).toBe(false)
  })

  it('non salta la fase degli svincoli', () => {
    // Saltare da `release` a `done` chiuderebbe una riparazione senza che l'asta sia mai stata
    // aperta, e il CHECK dei timbri non se ne accorgerebbe: `releases_closed_at` e `closed_at`
    // sarebbero entrambi valorizzati, che è esattamente la riga che `done` ammette.
    expect(canRepairStep('release', 'done')).toBe(false)
  })

  it('non resta fermo dicendo di essersi mosso', () => {
    for (const phase of REPAIR_PHASES) expect(canRepairStep(phase, phase)).toBe(false)
  })

  it('«chiusa» è un capolinea', () => {
    expect(REPAIR_TRANSITIONS.done).toEqual([])
  })

  /**
   * Le tre fasi hanno **due** frecce e nient'altro. Contarle è il solo modo di accorgersi di una
   * freccia aggiunta per comodità in un task futuro: i casi qui sopra dicono che ogni freccia
   * *attesa* c'è, non che non ce ne siano altre. È lo stesso test che il ciclo di vita della lega
   * ha per le sue cinque.
   */
  it('ha esattamente le due transizioni della spec §3', () => {
    const arrows = REPAIR_PHASES.flatMap((from) => REPAIR_TRANSITIONS[from])
    expect(arrows).toHaveLength(2)
  })

  it('le tre fasi sono tre, e sono queste', () => {
    // Le stesse tre stringhe del CHECK `repair_window_phase`.
    expect(REPAIR_PHASES).toEqual(['release', 'bidding', 'done'])
  })
})
```

- [ ] **Passo 4: guardali fallire, e per la ragione giusta**

```bash
npm test -- src/shared/domain.test.ts
```

Atteso: il file **non compila** e Vitest lo scarta, perché gli import nominano funzioni che non
esistono — `No matching export in "src/shared/domain.ts" for import "refundOf"` o simile. Questa è
l'unica volta del task in cui un file scartato è la risposta giusta. Se invece leggi un `expect`
che fallisce su un valore, hai scritto per sbaglio delle funzioni prima dei test: torna indietro.

- [ ] **Passo 5: le tre funzioni e la macchina a stati, in `src/shared/domain.ts`**

In fondo al file, dopo `groupRebuys`:

```ts
/* ------------------------------ the January repair window, spec §7 */

/**
 * How much of the original price a release hands back. Two values and no third:
 * the user asked for "tutto o metà", twice — once for who is still in Serie A
 * and once for who is gone — and a percentage field would invite a 37% nobody
 * asked for and no screen knows how to round.
 *
 * These two strings are the contract, not a label: the same pair lives in the
 * `repair_window_refund_still` / `repair_window_refund_gone` CHECKs and in the
 * `z.enum` of the contracts and of the snapshot file.
 */
export const REFUND_POLICIES = ['all', 'half'] as const
export type RefundPolicy = (typeof REFUND_POLICIES)[number]

/**
 * Why a player was released, frozen on the row at the moment the user confirmed
 * it.
 *
 * The listone proposes and the user confirms (answer 3), and the confirmation is
 * what survives: `player.delisted_at` is reset to `null` by the next import —
 * it sits inside the `columns` object that is both the values and the
 * `onConflictDoUpdate` set — so a reason re-read from there in March would
 * quietly become the opposite of what was decided in January.
 */
export const RELEASE_REASONS = ['still_in_serie_a', 'gone_from_serie_a'] as const
export type ReleaseReason = (typeof RELEASE_REASONS)[number]

export const REPAIR_PHASES = ['release', 'bidding', 'done'] as const
export type RepairPhase = (typeof REPAIR_PHASES)[number]

/**
 * What a release hands back, answer 4: "metà" is to the nearest whole credit.
 * Half of 47 is 24, of 45 is 23, of 1 is 1, of 0 is 0.
 *
 * `Math.round` here, while `shareOut` a thousand lines above exists precisely so
 * that a split is **not** rounded this way. They are not in disagreement: they
 * answer different questions. `shareOut` divides a `total` "across `weights` as
 * whole numbers that still add up to `total`", and takes the largest-remainder
 * route because "rounding each share on its own loses or invents credits — on
 * this dataset the drift ran from −5 to +4". Here there is one value and no
 * total to conserve: a refund is not a share of anything, no second figure has
 * to come out right beside it, and the half credit rounding adds is a half
 * credit the league decided to hand back. Nothing to reconcile.
 *
 * `Math.ceil` would answer the same on every input this function can be given,
 * and that is not an accident waiting to be fixed. `price_paid` is `>= 0`
 * (`purchase_price` in `schema.ts:407`), the only fraction `x / 2` can carry is
 * exactly .5, and JavaScript rounds .5 away from zero — so over the whole domain
 * the two are the same function (checked over 0..100000: zero disagreements).
 * `Math.round` is what is written because "al più vicino" is the sentence of
 * answer 4. `Math.floor` and `Math.trunc` are a different matter: they disagree
 * on every odd price, which is half of them, and the golden values catch them.
 */
export function refundOf(pricePaid: number, policy: RefundPolicy): number {
  return policy === 'all' ? pricePaid : Math.round(pricePaid / 2)
}

/**
 * The credits a release burned: paid once and never handed back. Zero under the
 * "all" policy.
 *
 * It takes the refund and not the policy, and that is the point. The refund is
 * computed once by the service with the rules in force at that moment and frozen
 * on `player_release` (invariant 27); a caller that passed the policy again
 * would be re-deciding an old release with today's rules, and would produce a
 * burn that does not match the row it is describing.
 */
export function sunkOf(pricePaid: number, refund: number): number {
  return pricePaid - refund
}

/**
 * Invariant 28: the one implementation of the credits a roster has left.
 * `budget` minus what it spent minus what its releases burned.
 *
 * The identity every screen of the repair rests on is
 * **budget = spesi + bruciati + in mano**. The refund is deliberately *not* a
 * fourth term — it is the part of the spending that gets cancelled — so it is
 * printed as a detail of the releases and never in line with the other three.
 * The first draft of the spec put it in line and produced two different sums,
 * neither of which was the budget.
 *
 * `sunk` is 0 for an annata without a repair window, so this is also the
 * arithmetic of every league that came before: `rosterState` in
 * `services/auction.ts` calls this instead of writing `budget - spent`, and gets
 * the same number it always got.
 *
 * No `Math.max(0, …)`. A roster can genuinely be in the red — document 2 §4.10
 * allows moving a player onto a team that is already over — and the figure has
 * to say so. The zero belongs to `maxBid` above, which answers the other
 * question: what may still be bid, where a negative has no meaning.
 *
 * Two neighbours that must not start calling this one: `planTotals`, whose
 * `remaining` weighs an intention against the whole grid (its docblock says
 * why), and `snapshotReport` in `shared/snapshot.ts`, which walks `left` down
 * one purchase and one release at a time because it is reproducing a frozen
 * report rather than measuring a live roster.
 */
export function creditsOf(budget: number, spent: number, sunk: number): number {
  return budget - spent - sunk
}

/**
 * The life cycle of a repair window, as data rather than as a chain of `if`s —
 * the twin of `LEAGUE_TRANSITIONS` above, and read the same way.
 *
 * Two arrows and nothing else: releases, then the bidding, then closed. `done`
 * is a terminus with an empty list, and the emptiness is the statement — a
 * window is not reopened. What comes after it is not a fourth phase but the
 * annata going back to being an ordinary `review`, where the corrections that
 * answer 9 postponed become possible again.
 *
 * The half SQLite can enforce on its own is the other one: the
 * `repair_window_phase_times` CHECK ties the phase to its two timestamps within
 * a single row. It cannot enforce this one, because a CHECK never sees the
 * previous row — which is also why the phase and its timestamp must travel in
 * the same `UPDATE`.
 */
export const REPAIR_TRANSITIONS: Readonly<Record<RepairPhase, readonly RepairPhase[]>> = {
  release: ['bidding'],
  bidding: ['done'],
  done: [],
}

export function canRepairStep(from: RepairPhase, to: RepairPhase): boolean {
  return REPAIR_TRANSITIONS[from].includes(to)
}
```

- [ ] **Passo 6: verde e tipi**

```bash
npm test -- src/shared/domain.test.ts && npm run typecheck
```

Atteso: `Tests  258 passed (258)` — le 239 di partenza più le diciannove nuove — e il typecheck
muto su tutt'e due i progetti. **Guarda il totale, non solo l'assenza di falliti**: un file scartato
mostra *meno* test, non test rossi.

Poi la suite intera, perché questo file lo importano altri:

```bash
npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
```

Atteso: `Tests  483 passed (483)`.

- [ ] **Passo 7: contare le occorrenze prima di mutare**

`perl -0pi -e 's///'` senza `/g` sostituisce la **prima** occorrenza, e in questa repo la prima è
quasi sempre dentro un commento, perché i docblock citano i valori che spiegano. Qui i docblock
nominano `Math.round`, `Math.ceil`, `Math.floor`, `Math.trunc`, `budget - spent`, `all` e `half`:
il rischio è reale, e una mutazione che colpisce la prosa esce come `SOPRAVVISSUTA` per la ragione
sbagliata. Ogni espressione è ancorata alla **riga del dato** e va contata prima:

```bash
grep -c "return policy === 'all' ? pricePaid : Math.round(pricePaid / 2)" src/shared/domain.ts
grep -c 'return pricePaid - refund' src/shared/domain.ts
grep -c 'return budget - spent - sunk' src/shared/domain.ts
grep -c 'return REPAIR_TRANSITIONS\[from\].includes(to)' src/shared/domain.ts
grep -c "^  release: \['bidding'\]," src/shared/domain.ts
grep -c '^  done: \[\],' src/shared/domain.ts
```

Devono rispondere **1** tutte e sei. Se una risponde 2, allunga l'espressione finché non è unica —
non accorciarla.

- [ ] **Passo 8: il giro delle mutazioni**

Undici mutazioni, ognuna una modifica che un lettore distratto potrebbe fare davvero. Il TSV vuole
una tabulazione vera fra descrizione ed espressione, quindi si scrive con `printf` e non a mano.

```bash
TSV="$(mktemp -d)/mutazioni-riparazione.tsv"
printf '%s\t%s\n' \
  "rimborso troncato invece che arrotondato" "s/return policy === 'all' \? pricePaid : Math\.round\(pricePaid \/ 2\)/return policy === 'all' ? pricePaid : Math.floor(pricePaid \/ 2)/" \
  "rimborso arrotondato per eccesso (equivalente atteso)" "s/return policy === 'all' \? pricePaid : Math\.round\(pricePaid \/ 2\)/return policy === 'all' ? pricePaid : Math.ceil(pricePaid \/ 2)/" \
  "le due politiche scambiate" "s/return policy === 'all' \? pricePaid : Math\.round\(pricePaid \/ 2\)/return policy === 'half' ? pricePaid : Math.round(pricePaid \/ 2)/" \
  "meta di tutto invece che di meta" "s/return policy === 'all' \? pricePaid : Math\.round\(pricePaid \/ 2\)/return Math.round(pricePaid \/ 2)/" \
  "il bruciato girato al contrario" 's/return pricePaid - refund/return refund - pricePaid/' \
  "il bruciato sommato invece che sottratto" 's/return pricePaid - refund/return pricePaid + refund/' \
  "i crediti dimenticano i bruciati" 's/return budget - spent - sunk/return budget - spent/' \
  "i bruciati sommati ai crediti" 's/return budget - spent - sunk/return budget - spent + sunk/' \
  "ogni passo di fase ammesso" 's/return REPAIR_TRANSITIONS\[from\]\.includes\(to\)/return true/' \
  "la finestra torna agli svincoli" "s/^  done: \[\],/  done: ['bidding'],/m" \
  "gli svincoli saltano dritti alla chiusura" "s/^  release: \['bidding'\],/  release: ['bidding', 'done'],/m" \
  > "$TSV"
cat -A "$TSV" | head -3   # deve mostrare un ^I fra le due colonne
bash .claude/skills/muta/muta.sh src/shared/domain.ts "$TSV" src/shared/domain.test.ts
```

Atteso: **base 258 test**, dieci `uccisa`, e **una `SOPRAVVISSUTA`, la seconda**, che è quella
prevista e va lasciata viva. Le tre risposte da distinguere leggendo l'uscita:

| Esito | Cosa vuol dire, e cosa fare |
|---|---|
| `uccisa (N falliti)` | la guardia esiste e i test la vedono. È l'esito atteso per dieci righe su undici |
| `ESPRESSIONE NON APPLICATA` | il `perl` non ha combaciato, il file è rimasto identico e la mutazione non è mai avvenuta. Torna al Passo 7 e riallinea l'espressione: non è un risultato |
| `FILE SCARTATO` (il totale cala sotto 258) | la mutazione ha rotto la sintassi e Vitest ha buttato il file. Non è una guardia inerte, è una prova non eseguita |
| `SOPRAVVISSUTA` | vedi il passo qui sotto |

- [ ] **Passo 9: la mutazione che deve sopravvivere, e cosa farne**

La seconda — `Math.ceil` al posto di `Math.round` — **sopravvive per costruzione, e non va
coperta.** È il secondo dei tre modi in cui il `CLAUDE.md` dice che questa prova mente: la guardia è
irraggiungibile, non manca un test. Il dominio della funzione è `pricePaid >= 0` per il CHECK
`purchase_price`, l'unica frazione che `x / 2` può portare è esattamente .5, e JavaScript arrotonda
.5 verso l'alto: sull'intero dominio le due funzioni **sono la stessa funzione**. Verificalo invece
di crederci — e nell'altro verso insieme, che è il modo di sapere che la sonda funziona:

```bash
node -e "
let ceil = 0, floor = 0
for (let x = 0; x <= 100000; x++) {
  if (Math.round(x / 2) !== Math.ceil(x / 2)) ceil++
  if (Math.round(x / 2) !== Math.floor(x / 2)) floor++
}
console.log('round vs ceil:', ceil, '· round vs floor:', floor)
"
```

Atteso, misurato: `round vs ceil: 0 · round vs floor: 50000`. Zero da una parte è la prova
dell'equivalenza; cinquantamila dall'altra è la prova che la sonda sa dire di no, e senza il secondo
numero il primo si legge come un ciclo che non ha girato.

Non aggiungere un test per tenerla in vita: un `expect(refundOf(x, 'half')).toBe(Math.ceil(x / 2))`
passerebbe **anche sulla versione mutata**, cioè sarebbe un test che non può fallire. Il rimedio è
quello che il `CLAUDE.md` prescrive per questo caso: **dirlo**, e il posto dov'è già detto è il
docblock di `refundOf`. Se invece a sopravvivere è una delle altre dieci, quella sì è un caso
mancante: quasi sempre è il confronto sul filo — il valore esatto in cui le due versioni si
distinguono — e il valore lo dà lo stesso ciclo qui sopra.

- [ ] **Passo 10: il commit, in due comandi separati**

Due chiamate e non una `&&`: un comando Bash negato non esegue **niente**, nemmeno le parti prima
della `&&`, e un `git add … && git commit …` respinto lascia l'indice intatto mentre il commit
successivo prende quello vecchio.

```bash
git add src/shared/domain.ts src/shared/domain.test.ts
```

```bash
git commit -m "$(cat <<'EOF'
I soldi della riparazione sono tre funzioni pure, e il fissato di casa non le distingue

`refundOf` arrotonda al più vicino — metà di 47 è 24, di 45 è 23 — e il docblock
dice perché qui `Math.round` va bene mentre `shareOut` esiste apposta per non
arrotondare così: là c'è un totale da conservare, qui un valore solo.

`sunkOf` prende il rimborso e non la politica, perché il rimborso è congelato
sulla riga di svincolo e ricalcolarlo con le regole di oggi descriverebbe uno
svincolo di ieri con la matematica di domani. `creditsOf` è l'unica sottrazione
dei crediti di una rosa, e non arrotonda a zero: una rosa in rosso esiste per il
§4.10 e va mostrata.

`REPAIR_TRANSITIONS` è la gemella di `LEAGUE_TRANSITIONS`, due frecce contate da
un test, e `done` è un capolinea con la lista vuota.

Il fissato del database di sviluppo non serve a provarli: 34 acquisti su 35
valgono 1 credito, e su 1 le due politiche danno la stessa cifra. I valori d'oro
sono scritti a mano e il test lo dice.

Undici mutazioni con /muta: dieci uccise, e l'undicesima — `Math.ceil` al posto
di `Math.round` — sopravvive per costruzione, perché su un prezzo mai negativo le
due sono la stessa funzione. Misurato su 0..100000 nei due versi.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Nessun trailer `Release:`. Questo task non aggiunge niente che l'utente possa vedere, quindi pesa
`patch`, che è il pavimento e non un default nascosto; il `minor` della fase arriverà col commit dei
gesti.

---

### Task 2: Il pavimento si sdoppia dalla riserva, e il compilatore nomina i tre chiamanti

Oggi il quarto argomento di `checkPurchase` fa **due mestieri**: è il pavimento sotto cui un prezzo
non può scendere, ed è la riserva che `maxBid` tiene da parte per gli slot ancora vuoti. Finché
esiste un solo minimo — quello dell'annata — i due mestieri coincidono e nessuno se ne accorge. La
riparazione ne introduce un secondo: chi ha svincolato un giocatore può ricomprarselo, ma paga la
cifra intera che aveva pagato (risposta 5 della spec). Quel pavimento è **per coppia (giocatore ×
squadra)** e sale sopra il minimo, e scritto sopra il quarto argomento di oggi sposterebbe in
silenzio anche il tetto di ogni squadra con più di uno slot libero.

**È misurato, non temuto.** Eseguito sul `checkPurchase` di `main` (`24fc400`) con `npx tsx`:

| Rosa | slot liberi | `checkPurchase(rosa, 'A', 24, **1**, 'blocking')` | `checkPurchase(rosa, 'A', 24, **24**, 'blocking')` |
|---|---|---|---|
| 500 crediti, vuota | 25 | `[]` | `[EXCEEDS_MAX_BID { max: 0, keep: 576 }]` |
| 30 crediti, `A: 4` | 2 | `[]` | `[EXCEEDS_MAX_BID { max: 6, keep: 24 }]` |
| 30 crediti, `A: 5` | 1 | `[]` | `[]` |

Le due chiamate coincidono **solo** sulla terza riga, perché con un solo slot libero `maxBid` è
`crediti − 0 × minBid` e il minimo esce dal conto. Su ogni altra rosa il quarto argomento decide
anche il tetto.

Quindi la firma cambia — quarto argomento `BidBounds` al posto di `minBid` — e **non si aggiunge un
opzionale**: è il modo in cui il typecheck nomina tutti i chiamanti invece di lasciarne uno indietro
in silenzio. Sono **sedici**, e sono stati contati facendo davvero la modifica e leggendo l'uscita
di `tsc`: tre di produzione e tredici siti nel file di test.

**File:**
- Modifica: `src/shared/domain.ts` — inserisce `BidBounds` e `bidBounds` subito dopo la chiusura di
  `maxBid` (`:609` su `24fc400`), aggiunge la quinta variante a `Violation` (`:629-634`), corregge
  il docblock di `ViolationCode` (`:611-616`) e riscrive la firma e le prime righe di
  `checkPurchase` (`:651-706`)
- Modifica: `src/shared/errors.ts` — `BELOW_REPURCHASE_FLOOR` in `errorMessages` subito dopo
  `BELOW_MIN_BID` (`:228`), e il caso nuovo in `violationMessage` (`:544-560`)
- Modifica: `src/main/services/auction.ts:4-15` (il blocco di import), `:447` (`assign`), `:695`
  (`updatePurchase`)
- Modifica: `src/renderer/src/features/auction/AssignPanel.tsx:8` (l'import) e `:283`
- Test: `src/shared/domain.test.ts:2-57` (il blocco di import) e `:1547-1650` (il `describe('il
  controllo di un acquisto, documento 6 §4', …)` per intero, dove nasce anche un `describe` nuovo)
- Test: `src/shared/errors.test.ts:1-3` (gli import) e in fondo al file
- Temporaneo, non committato: due TSV di mutazioni sotto `$(mktemp -d)`

**Interfacce:**
- Consuma: **niente dal Task 1**. `bidBounds` non tocca né `RefundPolicy` né le fasi: la sola cosa
  che i due task condividono è il file. Il Task 1 scrive `refundOf`, `sunkOf`, `creditsOf`,
  `REPAIR_TRANSITIONS` e `canRepairStep` **in fondo a `domain.ts`**; questo task scrive **in mezzo**,
  accanto a `maxBid` e a `checkPurchase`, che è dove quelle due funzioni vivono. Nessuna delle due
  regioni si sovrappone all'altra.
- Consuma da ciò che già esiste su `main`: `maxBid(r: RosterState, minBid: number): number`,
  `freeSlots(r: RosterState): number`, `RosterState = { credits, filled, slots }`,
  `violationMessage(v: Violation, team: string, role: ClassicRole): string`,
  `credits(n: number): string` di `errors.ts`, `ErrorCode = keyof typeof errorMessages`.
- Produce, e i task successivi importano da `@shared/domain`:
  - `export type BidBounds = { floor: number; reserve: number; floorFrom: 'league' | 'repurchase' }`
  - `export function bidBounds(minBid: number, paidByThisTeam: number | null): BidBounds` —
    l'unica implementazione del pavimento, invariante 30. La chiameranno `assign` e `updatePurchase`
    dentro la transazione, leggendo `price_paid` dalla riga di svincolo di **quella** squadra, e
    `AssignPanel` per spegnere il bottone.
  - `checkPurchase(r: RosterState, role: ClassicRole, price: number, bid: BidBounds, severity:
    'blocking' | 'advisory'): Violation[]` — firma nuova, quarto argomento.
  - La quinta variante di `Violation`:
    `| { code: 'BELOW_REPURCHASE_FLOOR'; blocking: boolean; detail: { n: number } }`, quindi
    `ViolationCode` guadagna il quinto valore.
  - Da `@shared/errors`: il codice `BELOW_REPURCHASE_FLOOR`, con la frase del §6 gesto 8.
- **`RosterState` non cambia.** Resta `{ credits, filled, slots }`, e i tredici fissati che lo
  costruiscono nel file di test non si toccano: cambia soltanto il quarto argomento delle chiamate.
  Sarà la funzione di servizio `rosterState` in `auction.ts` a tornare di più, in un altro task.

---

- [ ] **Passo 1: la misura di partenza, e i test di `bidBounds` prima della funzione**

```bash
npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
```

Segna il numero dei test: chiamalo **N**. È da lì che si conta, non da 464 — quello è il totale di
`main` prima della fase, e i task che ti precedono ne hanno già aggiunti. Un totale **sotto N**, in
qualunque passo di questo task, non è una prova andata male: è una prova non eseguita, perché un
file di test che non compila Vitest lo scarta e mostra *meno* test.

Poi aggiungi i due nomi al blocco di import in testa a `src/shared/domain.test.ts`. `bidBounds` va fra
`backupsToPrune` e `bonusIndex`, dove i vicini sono in ordine alfabetico; il tipo `BidBounds` va in
testa al blocco dei `type` che chiude la lista, prima di `type CarryCheck`:

```ts
import {
  backupsToPrune,
  bidBounds,
  bonusIndex,
  byPlayerNewestFirst,
  // … il resto invariato …
  totalSlots,
  type BidBounds,
  type CarryCheck,
  type ClassicRole,
  // … il resto invariato …
} from './domain'
```

`type BoardCell` sta **fuori** da quel blocco, appaiato a `boardGrid` a `:29`: lasciacelo, non è il
posto di `BidBounds`. Non toccare nient'altro della lista.

Poi, **subito prima** di `describe('il controllo di un acquisto, documento 6 §4', …)` — cioè prima
della riga 1547 — il `describe` nuovo:

```ts
describe('il pavimento e la riserva di una puntata, spec §8', () => {
  /**
   * `bidBounds` esiste per separare due numeri che fino a oggi erano lo stesso:
   * il **pavimento**, sotto cui il prezzo non scende, e la **riserva**, che
   * `maxBid` tiene da parte per gli slot ancora vuoti.
   *
   * Il ramo `league` ha per costruzione `floor === reserve`, quindi uno scambio
   * fra i due campi lì dentro è invisibile — è la trappola dei due campi di un
   * fissato con lo stesso valore. È il ramo `repurchase` a dover portare due
   * numeri diversi, e li porta: 47 contro 1.
   */

  it('senza uno svincolo di quella squadra il pavimento è il minimo dell’annata', () => {
    expect(bidBounds(1, null)).toEqual({ floor: 1, reserve: 1, floorFrom: 'league' })
    expect(bidBounds(12, null)).toEqual({ floor: 12, reserve: 12, floorFrom: 'league' })
  })

  it('con uno svincolo di quella squadra il pavimento è la cifra pagata, e la riserva no', () => {
    // I due campi valgono numeri diversi apposta: qui uno scambio si vede.
    expect(bidBounds(1, 47)).toEqual({ floor: 47, reserve: 1, floorFrom: 'repurchase' })
  })

  it('una cifra pagata sotto il minimo non abbassa il pavimento', () => {
    // La revisione permette un acquisto a 0 — il CHECK dello schema si chiama
    // `purchase_price` e dice `price >= 0`, non `>= min_bid` — quindi un
    // pavimento preso alla lettera nascerebbe sotto il minimo legale.
    expect(bidBounds(5, 3)).toEqual({ floor: 5, reserve: 5, floorFrom: 'league' })
    expect(bidBounds(5, 0)).toEqual({ floor: 5, reserve: 5, floorFrom: 'league' })
  })

  it('una cifra pagata uguale al minimo non è un riacquisto', () => {
    // Il numero sarebbe lo stesso; a cambiare sarebbe soltanto la frase del
    // rifiuto, che direbbe «per riprenderlo serve la stessa cifra» dove la cifra
    // è la puntata minima di tutti. `<=` e non `<`.
    expect(bidBounds(5, 5)).toEqual({ floor: 5, reserve: 5, floorFrom: 'league' })
  })
})
```

Esegui adesso, e guarda che falliscano per il motivo giusto — `bidBounds is not a function`, non un
`expect` sbagliato:

```bash
npm test -- src/shared/domain.test.ts
```

- [ ] **Passo 2: `BidBounds` e `bidBounds` in `src/shared/domain.ts`**

Subito dopo la chiusura di `maxBid` (la graffa a `:609`) e **prima** del docblock di
`ViolationCode`:

```ts
/**
 * The two numbers a price is judged against, kept apart.
 *
 * `floor` is what the price may not go under. `reserve` is what `maxBid` keeps
 * back for the slots still empty. Until the repair window they were the same
 * number — the league minimum — and `checkPurchase` took it once and used it
 * twice.
 */
export type BidBounds = { floor: number; reserve: number; floorFrom: 'league' | 'repurchase' }

/**
 * Invariant 30: the floor of a price has one implementation, and this is it.
 * The service calls it inside the transaction; the assignment panel calls it to
 * grey the button out "per cortesia", rule 2 of CLAUDE.md.
 *
 * Two numbers and not one, and the reason is measured rather than argued. On the
 * `checkPurchase` of before this split, an empty roster with 500 credits accepts
 * a price of 24 with a minimum of 1 and answers `EXCEEDS_MAX_BID { max: 0, keep:
 * 576 }` with a minimum of 24; at 30 credits and two free slots, `{ max: 6, keep:
 * 24 }`. The two agree only when exactly one slot is free, because there `maxBid`
 * is `credits − 0 × minBid` and the minimum drops out of the arithmetic. So a
 * repurchase floor written over that one parameter would silently move the
 * ceiling — and the `keep` in the sentence — of every team with more than one
 * free slot.
 *
 * `paidByThisTeam` is what **this** team paid for **this** player before
 * releasing him, and `null` is the ordinary case. It is answer 5 of the spec:
 * whoever releases a player may take him back at the full price he cost;
 * everybody else pays the window's minimum. Which is why the floor is a fact
 * about a **pair**, player × team, and cannot be a column on either of them.
 *
 * `floorFrom` is not decoration: it is what tells the caller which of the two
 * refusals to word, and they are two different sentences. Deriving it again from
 * `floor > minBid` at the point of the message is the same rule written twice.
 */
export function bidBounds(minBid: number, paidByThisTeam: number | null): BidBounds {
  // Sotto il minimo non si scende: la revisione permette un acquisto a 0
  // (`purchase_price >= 0`), quindi un pavimento preso alla lettera potrebbe
  // nascere sotto il minimo legale. E `<=` e non `<`, perché a parità di cifra il
  // numero sarebbe lo stesso e cambierebbe soltanto la frase del rifiuto, che
  // direbbe «per riprenderlo serve la stessa cifra» dove la cifra è la puntata
  // minima di tutti.
  if (paidByThisTeam === null || paidByThisTeam <= minBid) {
    return { floor: minBid, reserve: minBid, floorFrom: 'league' }
  }
  return { floor: paidByThisTeam, reserve: minBid, floorFrom: 'repurchase' }
}
```

```bash
npm test -- src/shared/domain.test.ts
```

Verde. Il typecheck **non** si esegue adesso: `checkPurchase` è ancora quello di prima e non c'è
niente di rotto da leggere.

- [ ] **Passo 3: i due test di `src/shared/errors.test.ts`, prima del messaggio**

`ViolationCode` — che è `Violation['code']` — oggi ha **un** consumatore, e non è quello che sembra:
`refuse` in `auction.ts:343-348` costruisce un `AppError` con `code: violation.code`, e `AppError.code`
è `ErrorCode`. Quindi la garanzia «ogni `ViolationCode` è un `ErrorCode`» oggi è già fatta rispettare,
ma **per effetto collaterale, dentro il main, da una funzione che potrebbe cambiare forma domani**.
Verificato: aggiungendo la quinta variante senza il suo messaggio, `tsc` risponde
`src/main/services/auction.ts(345,5): error TS2322`, che nomina `refuse` e non la coppia di tipi che
ha davvero il problema. Questo passo le dà una casa accanto ai due tipi.

Aggiorna le prime tre righe del file:

```ts
import { describe, expect, it } from 'vitest'
import { CLASSIC_ROLES, ROLE_LABELS, ROLE_LABELS_ONE, type ViolationCode } from './domain'
import {
  errorMessages,
  notices,
  openAnnate,
  pairings,
  teamsLeaving,
  unpairedTeams,
  violationMessage,
  type ErrorCode,
} from './errors'
```

Poi, **in fondo al file**:

```ts
/**
 * La garanzia che `ViolationCode` esiste per portare: ogni codice che
 * `checkPurchase` può produrre è anche un codice di `errorMessages`.
 *
 * Metà tipo e metà esecuzione, e le due metà cadono in momenti diversi. Il
 * `satisfies Record<ViolationCode, ErrorCode>` è **esaustivo sulle chiavi** — una
 * variante aggiunta a `Violation` e dimenticata qui non compila — e vincola ogni
 * valore a essere un `ErrorCode`; ma Vitest cancella i tipi prima di eseguire,
 * quindi quella metà la fa cadere soltanto `npm run typecheck`, mai `npm test`.
 * Il ciclo qui sotto è la metà che `npm test` vede: che il messaggio esista
 * davvero e sia una funzione.
 */
const VIOLATION_CODES = {
  BELOW_MIN_BID: 'BELOW_MIN_BID',
  BELOW_REPURCHASE_FLOOR: 'BELOW_REPURCHASE_FLOOR',
  ROLE_SLOTS_FULL: 'ROLE_SLOTS_FULL',
  INSUFFICIENT_CREDITS: 'INSUFFICIENT_CREDITS',
  EXCEEDS_MAX_BID: 'EXCEEDS_MAX_BID',
} as const satisfies Record<ViolationCode, ErrorCode>

describe('ogni ViolationCode è un ErrorCode', () => {
  it('e ognuno ha la sua frase', () => {
    for (const [key, code] of Object.entries(VIOLATION_CODES)) {
      expect(key).toBe(code)
      expect(typeof errorMessages[code]).toBe('function')
    }
  })
})

describe('BELOW_REPURCHASE_FLOOR', () => {
  /**
   * La frase del §6 gesto 8, parola per parola. La squadra nominata è quella che
   * sta comprando **ed è la stessa** che aveva svincolato: il pavimento del
   * riacquisto nasce soltanto su quella coppia, quindi «lo aveva pagato» parla di
   * chi sta puntando adesso e non di un terzo.
   */
  it('nomina la squadra e la cifra che aveva pagato', () => {
    expect(
      violationMessage(
        { code: 'BELOW_REPURCHASE_FLOOR', blocking: true, detail: { n: 47 } },
        'Gambe Grosse',
        'A',
      ),
    ).toBe('Gambe Grosse lo aveva pagato 47 crediti: per riprenderlo serve la stessa cifra')
  })
})
```

```bash
npm test -- src/shared/errors.test.ts
```

Rosso, e il motivo giusto è che `violationMessage` non conosce il codice: il `switch` non ha il caso
e la funzione torna `undefined`, quindi `toBe` fallisce con `undefined`. Se invece fallisce con
`errorMessages[code] is not a function` nel primo dei due test, va bene lo stesso: è lo stesso
buco letto dall'altro capo.

- [ ] **Passo 4: la quinta variante, e la sua frase**

In `src/shared/domain.ts`, il docblock di `ViolationCode` a `:611-615` dice «The four codes», e da
adesso sono cinque. Un'affermazione di completezza dentro un commento non fallisce mai da sola:

```ts
/**
 * The five codes an assignment can break. A subset of `ErrorCode` by hand,
 * because `shared/errors.ts` imports this file and the arrow cannot go both
 * ways: the service that raises them turns each into its message.
 *
 * That "subset" is checked and not promised: `errors.test.ts` keeps a
 * `satisfies Record<ViolationCode, ErrorCode>` whose keys are exhaustive, so a
 * sixth variant added here without its message is a compile error there.
 */
export type ViolationCode = Violation['code']
```

Poi la quinta variante, **subito sotto** `BELOW_MIN_BID`, che è la sua gemella — i due pavimenti
stanno vicini perché non parlano mai insieme:

```ts
export type Violation =
  | { code: 'BELOW_MIN_BID'; blocking: boolean; detail: { n: number } }
  | { code: 'BELOW_REPURCHASE_FLOOR'; blocking: boolean; detail: { n: number } }
  | { code: 'ROLE_SLOTS_FULL'; blocking: boolean; detail: { n: number } }
  | { code: 'INSUFFICIENT_CREDITS'; blocking: boolean; detail: { n: number } }
  | { code: 'EXCEEDS_MAX_BID'; blocking: boolean; detail: { max: number; keep: number } }
```

In `src/shared/errors.ts`, subito dopo `BELOW_MIN_BID` (`:228`) e prima di `LEAGUE_FROZEN`:

```ts
  BELOW_MIN_BID: (p: { n: number }) => `La puntata minima è ${p.n}`,
  // Il pavimento dell'altra metà, e una frase intera invece di un numero: chi
  // legge sta puntando su un giocatore che **ha svincolato lui**, e «La puntata
  // minima è 47» sarebbe falso — la puntata minima della finestra è un'altra, e
  // quel 47 vale solo per questa coppia. È la ragione per cui la spec §14 esclude
  // di riusare `BELOW_MIN_BID`.
  //
  // `credits()` come tutti gli altri, anche se il ramo a uno qui non si raggiunge:
  // il minimo è almeno 1 — il `min(1)` di `minBid`, in `repairWindow` e
  // nell'input di `repair.open`, in `contracts.ts` — e il CHECK
  // `repair_window_min_bid` per la finestra — e il pavimento del riacquisto
  // nasce solo **sopra** il minimo, quindi `n` è almeno 2. Non è un ramo in
  // più: è la funzione di casa chiamata dove si contano crediti.
  BELOW_REPURCHASE_FLOOR: (p: { team: string; n: number }) =>
    `${p.team} lo aveva pagato ${credits(p.n)}: per riprenderlo serve la stessa cifra`,
```

E il caso in `violationMessage`, **accanto** a quello di `BELOW_MIN_BID`:

```ts
    case 'BELOW_MIN_BID':
      return errorMessages.BELOW_MIN_BID({ n: v.detail.n })
    case 'BELOW_REPURCHASE_FLOOR':
      return errorMessages.BELOW_REPURCHASE_FLOOR({ team, n: v.detail.n })
```

```bash
npm test -- src/shared/errors.test.ts
```

Verde, due test in più.

- [ ] **Passo 5: la firma cambia, e il compilatore nomina i sedici**

In `src/shared/domain.ts`, `checkPurchase`. Prima il docblock, che va esteso con la ragione dello
sdoppiamento — la parte «What is *not* here» resta com'è, parola per parola:

```ts
/**
 * Every rule of merit an assignment has to satisfy, in one function with the
 * severity as a parameter.
 *
 * One function and not two, and that is invariant 11 made testable: during the
 * auction these refuse, in revision they are computed and shown. Two
 * implementations would share the arithmetic on the first day and disagree on
 * some later one — and the one that runs a single evening a year is the one that
 * would be wrong.
 *
 * The fourth argument is a `BidBounds` and not a number, because the number was
 * doing two jobs: the floor of the price, and the reserve inside `maxBid` and
 * `keep`. They were the same number until the repair window gave a team its own
 * floor on a player it had released. Measured before the split: an empty roster
 * with 500 credits accepts 24 against a minimum of 1 and refuses it against a
 * minimum of 24, `{ max: 0, keep: 576 }`. Passing the repurchase floor in that
 * slot would have moved the ceiling of every team with more than one free slot.
 *
 * The floor is tested **once**, and `floorFrom` picks which of the two sentences
 * it is: two minimums racing on one refusal would print two rows about the same
 * price, which is exactly what invariants 2 and 4 are kept apart to avoid below.
 * It stays the first of the three checks, so the specific sentence wins over the
 * generic one.
 *
 * What is *not* here: invariants 1, 6 and 7 — the same player twice, the slot
 * that must match the role, the player from another season. Document 1 §5 calls
 * them structural and keeps them blocking even in revision, and they need the
 * database to answer, so they stay in the service beside the query that sees
 * them.
 */
export function checkPurchase(
  r: RosterState,
  role: ClassicRole,
  price: number,
  bid: BidBounds,
  severity: 'blocking' | 'advisory',
): Violation[] {
  const blocking = severity === 'blocking'
  const violations: Violation[] = []

  if (price < bid.floor) {
    violations.push(
      bid.floorFrom === 'repurchase'
        ? { code: 'BELOW_REPURCHASE_FLOOR', blocking, detail: { n: bid.floor } }
        : { code: 'BELOW_MIN_BID', blocking, detail: { n: bid.floor } },
    )
  }
```

Il resto del corpo cambia in **due punti soli**, tutti e due dentro il blocco delle invarianti 2 e 4:

```ts
    const max = maxBid(r, bid.reserve)
```

```ts
        detail: { max, keep: Math.max(0, freeSlots(r) - 1) * bid.reserve },
```

`maxBid(r, bid.reserve)` è identico a prima, `Math.max(0, …)` compreso: `maxBid` non cambia firma e
non cambia una riga.

Adesso il punto del task. **`npm run typecheck` non basta**, e questo è misurato: lo script è
`typecheck:node && typecheck:web`, quindi si ferma sulla prima metà e il chiamante del renderer non
lo nomina nessuno. Le due metà vanno lanciate separate:

```bash
npm run typecheck:node 2>&1 | grep "error TS"
npm run typecheck:web 2>&1 | grep "error TS"
```

Atteso, contato eseguendo davvero la modifica su `24fc400` e leggendo l'uscita di `tsc`, **col Passo
4 già fatto**:

- `typecheck:node` → **15 errori**: `auction.ts(447,64)` e `auction.ts(695,58)`, tutt'e due
  `TS2345: Argument of type 'number' is not assignable to parameter of type 'BidBounds'`, più
  tredici in `domain.test.ts`.
- `typecheck:web` → **14 errori**: `AssignPanel.tsx(283,11)`, lo stesso `TS2345`, più gli stessi
  tredici di `domain.test.ts`, che sta dentro tutti e due i `tsconfig`.

Unione: **16 siti**, tre di produzione e tredici di test. I tredici sono `domain.test.ts` righe
1556, 1574, 1578, 1587, 1588, 1592, 1598, 1608, 1614, 1627, 1628, 1641, 1646.

Se il Passo 4 **non** fosse stato fatto ce ne sarebbero due in più, e vale la pena saperlo perché
sono la garanzia dei codici che si fa sentire da sola: `auction.ts(345,5)` con `TS2322`, che è
`refuse` a cui la quinta variante non entra in un `ErrorCode`, e `errors.ts(544,82)` con
`TS2366: Function lacks ending return statement`, che è il `switch` di `violationMessage` senza il
suo caso. Diciassette in tutto.

Se `typecheck:node` ne nomina meno di quindici, manca una delle tre modifiche di questo passo:
rileggile prima di andare avanti. Se ne nomina **di più**, o qualcuno ha aggiunto un chiamante dopo
la misura — e va aggiustato come gli altri, non aggirato con un cast — o il Passo 4 è rimasto a metà.

- [ ] **Passo 6: i tre chiamanti di produzione**

`src/main/services/auction.ts`, il blocco di import a `:4-15`. `bidBounds` va in testa, prima di
`canStartAuction`, che è dove lo mette l'ordine alfabetico che quella lista già tiene:

```ts
import {
  bidBounds,
  canStartAuction,
  canTransition,
  checkPurchase,
  freeSlots,
  frozen,
  maxBid,
  totalSlots,
  type ClassicRole,
  type RosterState,
  type Violation,
} from '@shared/domain'
```

`:447`, dentro `assign`. Prima:

```ts
    const violations = checkPurchase(state, role, input.price, row.minBid, severityOf(phase))
```

Dopo:

```ts
    // Invariant 30. `null` perché in questo task nessuno ha ancora svincolato
    // nessuno: la tabella `player_release` non esiste, quindi il pavimento del
    // riacquisto non nasce mai in produzione e questa chiamata si comporta
    // esattamente come la riga di prima. Il task che legge gli svincoli mette qui
    // il prezzo pagato da **questa** squadra per **questo** giocatore.
    const bid = bidBounds(row.minBid, null)
    const violations = checkPurchase(state, role, input.price, bid, severityOf(phase))
```

`:695`, dentro `updatePurchase`. Prima:

```ts
    const violations = checkPurchase(state, role, price, row.minBid, severityOf(phase))
```

Dopo:

```ts
    // Invariant 30, come in `assign`, e con lo stesso `null` provvisorio.
    const bid = bidBounds(row.minBid, null)
    const violations = checkPurchase(state, role, price, bid, severityOf(phase))
```

`src/renderer/src/features/auction/AssignPanel.tsx:8`:

```ts
import { bidBounds, checkPurchase, normalizeName, spelledOut, type ClassicRole } from '@shared/domain'
```

e `:283`, dentro il calcolo di `violation`. Prima:

```ts
          state.league.minBid,
```

Dopo:

```ts
          bidBounds(state.league.minBid, null),
```

Aggiungi in fondo al docblock che sta sopra (quello che finisce a `:276`), come ultimo paragrafo:

```text
   * Il quarto argomento passa da `bidBounds` e non è più un numero: pavimento e
   * riserva sono due cose diverse da quando esiste il riacquisto. Il `null` dice
   * che questa squadra non ha svincolato questo giocatore — che è ancora sempre
   * vero fuori dalla finestra di riparazione.
```

```bash
npm run typecheck:node 2>&1 | grep -c "error TS"
```

Deve rispondere **13**: restano i soli siti del file di test.

- [ ] **Passo 7: i tredici siti del test, in un colpo solo**

Sono tutti la stessa modifica — il quarto argomento `1` diventa un `BidBounds` — e stanno tutti
dentro il `describe` che comincia a `:1547` e finisce a `:1650`. Prima i due costruttori, subito
sotto `roster` e `codes` in cima al `describe`:

```ts
describe('il controllo di un acquisto, documento 6 §4', () => {
  const roster = (credits: number, filled: Partial<Record<ClassicRole, number>>): RosterState => ({
    credits,
    slots: DEFAULT_SLOTS,
    filled: { P: 0, D: 0, C: 0, A: 0, ...filled },
  })
  const codes = (v: Violation[]): string[] => v.map((x) => x.code)

  /**
   * I due limiti scritti a mano e non prodotti da `bidBounds`.
   *
   * Di proposito: questi test fissano il contratto di `checkPurchase`, e
   * passargli l'uscita dell'altra funzione li farebbe dipendere da lei — una
   * mutazione a `bidBounds` li farebbe cadere qui invece che nel `describe` che
   * esiste per prenderla, e un difetto verrebbe segnalato due volte dal posto
   * sbagliato.
   */
  const leagueFloor = (minBid: number): BidBounds => ({
    floor: minBid,
    reserve: minBid,
    floorFrom: 'league',
  })
  const repurchaseFloor = (paid: number, minBid: number): BidBounds => ({
    floor: paid,
    reserve: minBid,
    floorFrom: 'repurchase',
  })
```

Poi la sostituzione, che è meccanica e va fatta **solo dentro quell'intervallo di righe** — fuori di
lì la stessa sequenza di caratteri compare in chiamate ad altre funzioni:

```bash
perl -pi -e "s/, 1, '/, leagueFloor(1), '/g if \$. >= 1547 && \$. <= 1650" src/shared/domain.test.ts
```

Verifica nei due versi — che le tredici ci siano tutte e che nessun'altra riga del file sia stata
toccata:

```bash
grep -c "leagueFloor(1)" src/shared/domain.test.ts   # deve rispondere 13
git diff --numstat src/shared/domain.test.ts          # le righe cambiate devono essere 13, più le aggiunte a mano
```

Se `grep -c` risponde diverso da 13, la sostituzione ha preso o lasciato qualcosa: `git checkout` sul
file, rifà gli import e i due costruttori, e riprova leggendo l'intervallo con
`sed -n '1547,1650p'`.

Due righe restano lunghe più di cento caratteri dopo la sostituzione — la 1578 e la 1614 di prima —
e vanno mandate a capo a mano perché si continuino a leggere:

```ts
  it('e lascia passare il prezzo 5 della riga accanto', () => {
    expect(
      checkPurchase(roster(20, { P: 3, D: 5, C: 2, A: 0 }), 'A', 5, leagueFloor(1), 'blocking'),
    ).toEqual([])
  })
```

```ts
  it('porta i numeri che il messaggio dovrà scrivere', () => {
    const [violation] = checkPurchase(
      roster(20, { P: 3, D: 5, C: 2, A: 0 }),
      'A',
      19,
      leagueFloor(1),
      'blocking',
    )
    // «può arrivare a 6: deve tenere 14 crediti per gli slot rimasti»
    expect(violation.detail).toEqual({ max: 6, keep: 14 })
  })
```

```bash
npm test -- src/shared/domain.test.ts && npm run typecheck
```

Verde tutt'e due, e il totale dei test del file **non deve essere calato**: un file che non compila
mostra *meno* test, non test che falliscono.

- [ ] **Passo 8: i cinque test che fissano la separazione**

Vanno **in fondo al `describe`**, dopo `it('accumula più violazioni insieme', …)` e prima della
graffa di chiusura.

Questi cinque non nascono rossi, e va detto invece di fingere il contrario: la funzione ha già la
forma nuova dal Passo 5, quindi passano appena scritti. La loro prova di valore non è un giro rosso,
è il Passo 11 — se una mutazione li attraversa, non stavano guardando niente. In cambio portano i
numeri **misurati** del §8, che sono la specifica eseguibile di questo task.

```ts
  /**
   * Il pavimento del riacquisto, invariante 30, e la sua frase è un'altra.
   *
   * `BELOW_MIN_BID` direbbe «La puntata minima è 47», che è falso: la puntata
   * minima della finestra è un'altra e quel 47 vale solo per questa coppia. È la
   * ragione per cui la spec §14 esclude di riusare quel codice.
   */
  it('rifiuta un prezzo sotto il pavimento di chi lo aveva svincolato', () => {
    const violations = checkPurchase(roster(500, {}), 'A', 10, repurchaseFloor(47, 1), 'blocking')
    expect(violations).toEqual([
      { code: 'BELOW_REPURCHASE_FLOOR', blocking: true, detail: { n: 47 } },
    ])
  })

  it('e non mette mai i due minimi in gara sullo stesso rifiuto', () => {
    // Una prova sola sul pavimento: `floorFrom` sceglie la frase, non ne aggiunge
    // una seconda. Due righe sullo stesso prezzo sono il difetto che le invarianti
    // 2 e 4 sono tenute separate per evitare.
    expect(codes(checkPurchase(roster(500, {}), 'A', 10, repurchaseFloor(47, 1), 'blocking'))).toEqual(
      ['BELOW_REPURCHASE_FLOOR'],
    )
    expect(codes(checkPurchase(roster(500, {}), 'A', 0, leagueFloor(1), 'blocking'))).toEqual([
      'BELOW_MIN_BID',
    ])
  })

  it('sul filo del riacquisto passa: la cifra esatta è ammessa', () => {
    expect(checkPurchase(roster(500, {}), 'A', 47, repurchaseFloor(47, 1), 'blocking')).toEqual([])
  })

  /**
   * Le tre rose del §8, che sono la ragione per cui la firma è cambiata invece di
   * ricevere un opzionale.
   *
   * Col pavimento a 24 e la **riserva a 1** nessuna delle tre rifiuta: il
   * pavimento non tocca il tetto. Le stesse tre rose col pavimento **e** la
   * riserva a 24 — che è ciò che il quarto argomento faceva da solo prima di
   * questo task — danno i numeri misurati su `main` prima della modifica. Tre rose
   * e non una: con esattamente uno slot libero le due chiamate coincidono, perché
   * `maxBid` è `crediti − 0 × minBid` e il minimo esce dal conto, quindi un
   * fissato solo avrebbe potuto essere proprio quello che non distingue niente.
   */
  it('il pavimento non muove più il tetto, e la riserva sì', () => {
    const vuota = roster(500, {})
    const dueSlot = roster(30, { P: 3, D: 8, C: 8, A: 4 })
    const unoSlot = roster(30, { P: 3, D: 8, C: 8, A: 5 })
    expect([freeSlots(vuota), freeSlots(dueSlot), freeSlots(unoSlot)]).toEqual([25, 2, 1])

    const alto = repurchaseFloor(24, 1)
    expect(checkPurchase(vuota, 'A', 24, alto, 'blocking')).toEqual([])
    expect(checkPurchase(dueSlot, 'A', 24, alto, 'blocking')).toEqual([])
    expect(checkPurchase(unoSlot, 'A', 24, alto, 'blocking')).toEqual([])

    // I numeri di prima dello sdoppiamento, misurati col `checkPurchase` di
    // `main` su `24fc400`.
    expect(checkPurchase(vuota, 'A', 24, leagueFloor(24), 'blocking')).toEqual([
      { code: 'EXCEEDS_MAX_BID', blocking: true, detail: { max: 0, keep: 576 } },
    ])
    expect(checkPurchase(dueSlot, 'A', 24, leagueFloor(24), 'blocking')).toEqual([
      { code: 'EXCEEDS_MAX_BID', blocking: true, detail: { max: 6, keep: 24 } },
    ])
    expect(checkPurchase(unoSlot, 'A', 24, leagueFloor(24), 'blocking')).toEqual([])
  })

  it('il «keep» del messaggio si misura sulla riserva, non sul pavimento', () => {
    // Quindici slot liberi, riserva 1: `keep` è 14. Col pavimento a 24 al posto
    // della riserva sarebbe 336, cioè «deve tenere 336 crediti» su una squadra che
    // ne ha 20 — e nessun altro test lo vedrebbe, perché ovunque altrove pavimento
    // e riserva valgono lo stesso numero.
    const r = roster(20, { P: 3, D: 5, C: 2, A: 0 })
    const violations = checkPurchase(r, 'A', 19, repurchaseFloor(24, 1), 'blocking')
    expect(codes(violations)).toEqual(['BELOW_REPURCHASE_FLOOR', 'EXCEEDS_MAX_BID'])
    expect(violations[1].detail).toEqual({ max: 6, keep: 14 })
  })
```

- [ ] **Passo 9: verde, tipi, e il totale**

```bash
npm test && npm run typecheck
```

Atteso: **il numero N che hai segnato al Passo 1, più undici**, su 19 file. Il conto si legge
sempre in forma **relativa**, mai assoluta: i task prima di questo aggiungono i propri test, quindi
un numero fisso preso dal `main` intatto sarebbe sbagliato da qui in poi. Gli undici sono quattro su
`bidBounds`, cinque su `checkPurchase` e due in `errors.test.ts`, di cui uno è la garanzia dei
`ViolationCode`. Nessun file di test nuovo, quindi il conto dei file resta 19. Un totale **più
basso** di N vuol dire che un file non compila e Vitest l'ha scartato: non è una prova andata bene,
è una prova non eseguita.

- [ ] **Passo 10: la garanzia dei tipi, provata nei due versi**

`satisfies` non fa fallire nessun test, perché Vitest cancella i tipi. Prima di credergli va rotto
apposta, come si fa con un hook nuovo. Due versi, e nessuno dei due si committa.

**Il ripristino è una copia, non un `git checkout`.** `git checkout <file>` butta via **ogni**
modifica non ancora nell'indice, non solo la mutazione: se in questo stesso task hai già toccato
quel file senza metterlo in stage, quel comando cancella anche il tuo lavoro. È successo davvero
eseguendo questo piano — è la trappola del passo irreversibile applicata a uno strumento di prova.
Si copia prima e si rimette dopo, che è sicuro comunque stia l'indice:

```bash
cp src/shared/errors.test.ts /tmp/errors.test.ts.bak
perl -0pi -e "s/  BELOW_REPURCHASE_FLOOR: 'BELOW_REPURCHASE_FLOOR',\n//" src/shared/errors.test.ts
npm run typecheck:node 2>&1 | grep "errors.test"
cp /tmp/errors.test.ts.bak src/shared/errors.test.ts
```

Atteso: un `TS2741`/`TS2345` che nomina `BELOW_REPURCHASE_FLOOR` come proprietà mancante. È il verso
«una variante senza il suo posto».

```bash
cp src/shared/errors.test.ts /tmp/errors.test.ts.bak
perl -0pi -e "s/  EXCEEDS_MAX_BID: 'EXCEEDS_MAX_BID',/  EXCEEDS_MAX_BID: 'EXCEEDS_MAX_BIDD',/" src/shared/errors.test.ts
npm run typecheck:node 2>&1 | grep "errors.test"
cp /tmp/errors.test.ts.bak src/shared/errors.test.ts
```

Atteso: un errore che dice che `'EXCEEDS_MAX_BIDD'` non è un `ErrorCode`. È il verso «un codice che
non ha una frase».

Se **uno dei due tace**, la garanzia non c'è: `satisfies` è stato scritto male, o il file non è nel
`tsconfig`. Leggere «non ha parlato» non dice quale dei due.

```bash
git status --short
```

Deve essere pulito a parte i file che questo task modifica davvero.

- [ ] **Passo 11: contare le occorrenze, poi le otto mutazioni su `domain.ts`**

Il `perl -0pi -e 's///'` senza `/g` colpisce la **prima** occorrenza, e in questa repo la prima è
quasi sempre dentro un commento, perché i docblock citano i valori che spiegano. I docblock scritti
qui sopra nominano `floorFrom`, `maxBid`, `keep` e `paidByThisTeam`, quindi il rischio è reale. Conta
prima, e ogni riga deve rispondere **1**:

```bash
grep -c "  if (paidByThisTeam === null || paidByThisTeam <= minBid) {" src/shared/domain.ts
grep -c "  return { floor: paidByThisTeam, reserve: minBid, floorFrom: 'repurchase' }" src/shared/domain.ts
grep -c "  if (price < bid.floor) {" src/shared/domain.ts
grep -c "        ? { code: 'BELOW_REPURCHASE_FLOOR', blocking, detail: { n: bid.floor } }" src/shared/domain.ts
grep -c "    const max = maxBid(r, bid.reserve)" src/shared/domain.ts
grep -c "keep: Math.max(0, freeSlots(r) - 1) \* bid.reserve" src/shared/domain.ts
```

Se una risponde 2, allunga l'espressione della mutazione finché non è unica: una mutazione che
colpisce la prosa non avviene, il file compila, i test passano, e la skill risponde `SOPRAVVISSUTA`
per la ragione sbagliata — indistinguibile da una guardia inerte, che è la cosa che quello strumento
esiste per distinguere.

Il TSV vuole una tabulazione vera fra descrizione ed espressione, quindi si scrive con `printf`. Le
espressioni che contengono `'` stanno fra doppi apici, quelle che contengono `"` fra apici semplici;
qui servono i doppi apici quasi ovunque perché il codice è pieno di apici semplici.

```bash
TSV="$(mktemp -d)/mutazioni-bid.tsv"
printf '%s\t%s\n' \
  "il pavimento sotto il minimo non viene alzato" "s/  if \(paidByThisTeam === null \|\| paidByThisTeam <= minBid\) \{/  if (paidByThisTeam === null) {/" \
  "una cifra pagata uguale al minimo diventa un riacquisto" "s/paidByThisTeam === null \|\| paidByThisTeam <= minBid/paidByThisTeam === null || paidByThisTeam < minBid/" \
  "la riserva sale insieme al pavimento" "s/  return \{ floor: paidByThisTeam, reserve: minBid, floorFrom: 'repurchase' \}/  return { floor: paidByThisTeam, reserve: paidByThisTeam, floorFrom: 'repurchase' }/" \
  "il pavimento si prova sulla riserva" "s/  if \(price < bid\.floor\) \{/  if (price < bid.reserve) {/" \
  "il prezzo esattamente al pavimento viene rifiutato" "s/  if \(price < bid\.floor\) \{/  if (price <= bid.floor) {/" \
  "i due codici del pavimento si scambiano" "s/        \? \{ code: 'BELOW_REPURCHASE_FLOOR', blocking, detail: \{ n: bid\.floor \} \}\n        : \{ code: 'BELOW_MIN_BID', blocking, detail: \{ n: bid\.floor \} \},/        ? { code: 'BELOW_MIN_BID', blocking, detail: { n: bid.floor } }\n        : { code: 'BELOW_REPURCHASE_FLOOR', blocking, detail: { n: bid.floor } },/" \
  "il tetto torna a dipendere dal pavimento" "s/    const max = maxBid\(r, bid\.reserve\)/    const max = maxBid(r, bid.floor)/" \
  "il keep si misura sul pavimento" "s/keep: Math\.max\(0, freeSlots\(r\) - 1\) \* bid\.reserve/keep: Math.max(0, freeSlots(r) - 1) * bid.floor/" \
  > "$TSV"
cat -A "$TSV" | head -3   # deve mostrare un ^I fra le due colonne
bash .claude/skills/muta/muta.sh src/shared/domain.ts "$TSV" src/shared/domain.test.ts
```

Atteso: **otto `uccisa`**. Chi le uccide, in ordine:

1. `bidBounds(5, 3)` e `bidBounds(5, 0)` — il pavimento tornerebbe 3 e 0.
2. `bidBounds(5, 5)` — direbbe `repurchase` dove il numero è lo stesso.
3. `bidBounds(1, 47)` — la riserva uscirebbe 47 invece di 1. È la mutazione che il fissato con due
   campi diversi esiste per prendere: sul ramo `league` sarebbe invisibile.
4. «rifiuta un prezzo sotto il pavimento di chi lo aveva svincolato» — 10 non è sotto 1.
5. «sul filo del riacquisto passa» — 47 verrebbe rifiutato a 47.
6. «rifiuta un prezzo sotto il pavimento…» e «rifiuta un prezzo sotto la puntata minima» insieme,
   una per verso.
7. «il pavimento non muove più il tetto» — la rosa vuota tornerebbe a `EXCEEDS_MAX_BID`.
8. «il keep si misura sulla riserva» — 14 diventerebbe 336.

Leggi il **totale** a ogni giro, non solo i falliti: `FILE SCARTATO` — la mutazione ha rotto la
sintassi e Vitest ha buttato il file — si riconosce solo dal totale che cala, e non è una guardia
inerte ma una prova non eseguita. `ESPRESSIONE NON APPLICATA` vuol dire che il `perl` non ha
combaciato: si torna al conteggio qui sopra.

- [ ] **Passo 12: le due mutazioni su `errors.ts`**

```bash
grep -cF '${p.team} lo aveva pagato' src/shared/errors.ts
grep -cF "      return errorMessages.BELOW_REPURCHASE_FLOOR({ team, n: v.detail.n })" src/shared/errors.ts
```

Devono rispondere **1** tutt'e due. `-F` non è pignoleria: senza, il primo dei due risponde **0** su
un file dove la riga c'è — provato — perché `${p.team}` finisce dentro l'interpretazione delle
espressioni regolari e lo zero si legge come «la riga non c'è», che è il silenzio di un `grep` nella
sua forma più costosa.

```bash
TSV2="$(mktemp -d)/mutazioni-frase.tsv"
printf '%s\t%s\n' \
  "la frase del riacquisto perde la squadra" 's/\$\{p\.team\} lo aveva pagato/Lo aveva pagato/' \
  "il caso nuovo torna la frase generica del minimo" "s/      return errorMessages\.BELOW_REPURCHASE_FLOOR\(\{ team, n: v\.detail\.n \}\)/      return errorMessages.BELOW_MIN_BID({ n: v.detail.n })/" \
  > "$TSV2"
cat -A "$TSV2" | head -2
bash .claude/skills/muta/muta.sh src/shared/errors.ts "$TSV2" src/shared/errors.test.ts
```

Atteso: **due `uccisa`**, tutt'e due dal test della frase, che è scritto come stringa d'oro intera e
non come `toContain`. Un `toContain` sopravvivrebbe alla prima.

- [ ] **Passo 13: riportare i sopravvissuti invece di archiviarli**

Scrivi l'esito nel messaggio finale del task, mutazione per mutazione. Una `SOPRAVVISSUTA` non è
automaticamente un test da aggiungere: le tre letture, in ordine di frequenza in questa repo, sono

1. **manca un caso al limite** — quasi sempre il confronto sul filo, il valore esatto in cui `<` e
   `<=` si distinguono: qui sono la 2 e la 5, e i rimedi sono `bidBounds(5, 5)` e «sul filo del
   riacquisto passa»;
2. **la guardia è irraggiungibile per costruzione** — il rimedio è togliere la riga, non scrivere un
   test più contorto;
3. **il caso non esiste nei dati** — la mutazione muore come deve e la guardia non scatta su nessuna
   riga vera. **Qui vale per tutto il ramo `repurchase`**, e va detto: finita questa modifica,
   `floorFrom: 'repurchase'` in produzione non nasce mai, perché i due chiamanti passano `null` e
   `player_release` non esiste ancora. Lo esercitano soltanto questi test, finché non arriva il task
   che legge gli svincoli.

Se una sopravvive e la si copre, si rilancia il giro intero: il TSV è già lì.

- [ ] **Passo 14: il commit, in due comandi separati**

Se il permesso viene negato su una delle due chiamate, **non è stato eseguito niente**: guarda
`git status` prima di riprovare, o il commit successivo prende un indice vecchio.

```bash
git add src/shared/domain.ts src/shared/errors.ts src/shared/domain.test.ts src/shared/errors.test.ts src/main/services/auction.ts src/renderer/src/features/auction/AssignPanel.tsx
```

```bash
git commit -m "$(cat <<'EOF'
Il pavimento di una puntata si stacca dalla riserva, e il quarto argomento smette di fare due mestieri

`checkPurchase` prendeva un `minBid` e lo usava due volte: come cifra sotto cui il
prezzo non scende, e come riserva dentro `maxBid` e dentro il `keep` del
messaggio. Finché il minimo era uno solo le due cose coincidevano. La
riparazione di gennaio dà a chi ha svincolato un giocatore il diritto di
riprenderselo alla cifra intera, cioè un pavimento per coppia giocatore-squadra:
scritto sopra quel parametro avrebbe spostato in silenzio anche il tetto. Misurato
prima di toccarlo — a rosa vuota con 500 crediti un prezzo di 24 passa col minimo
a 1 e diventa `EXCEEDS_MAX_BID {max: 0, keep: 576}` col minimo a 24, e le due
chiamate coincidono solo quando resta esattamente uno slot libero.

Quindi `bidBounds` torna pavimento e riserva separati, e il quarto argomento
cambia tipo invece di guadagnare un opzionale: il typecheck ha nominato sedici
siti, tre di produzione e tredici di test, e li ha nominati in due metà — quella
del renderer si legge solo lanciando `typecheck:web` a parte, perché lo script
si ferma sulla prima.

`BELOW_REPURCHASE_FLOOR` è la quinta variante di `Violation` e ha una frase sua:
«La puntata minima è 47» sarebbe falso, perché quel 47 vale per una coppia sola.
Il pavimento resta una prova unica, con `floorFrom` a scegliere quale delle due
frasi esce: due minimi in gara stamperebbero due righe sullo stesso prezzo.

`ViolationCode` aveva zero consumatori dichiarati e adesso ne ha uno che è la sua
ragione d'essere: la garanzia «ogni ViolationCode è un ErrorCode», provata nei due
versi col typecheck perché Vitest i tipi li cancella.

Dieci mutazioni con /muta, tutte uccise.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Nessun trailer `Release:`: questo passo non aggiunge niente che l'utente possa vedere — i due
chiamanti passano `null` e il ramo del riacquisto non nasce mai — quindi pesa `patch`, che è il
pavimento e non un default nascosto.

---

### Task 3: La migrazione 0005 e lo schema Drizzle

Le due tabelle della riparazione e la colonna che segna gli arrivi di gennaio. È
il primo task che scrive nel database, e non ha niente da provare con Vitest: i
test girano su Node e non possono toccare SQLite. La prova sta tutta in un
harness usa-e-getta che applica le sei migrazioni a un database di scorta e
prova **ogni CHECK nei due versi** — una riga che passa e una che viene
rifiutata. Senza quel secondo verso un CHECK inerte è indistinguibile da un dato
sempre pulito.

**File:**
- Crea: `drizzle/0005_repair_window.sql`
- Crea: `drizzle/meta/0005_snapshot.json` (lo emette `drizzle-kit`, non si scrive a mano)
- Modifica: `src/main/db/schema.ts:117` (`arrivedAt` subito sotto `delistedAt`, dentro `player`)
- Modifica: `src/main/db/schema.ts:415` (le due tabelle nuove fra la chiusura di `purchase` e `export const auctionLog`, che oggi è alla riga 417)
- Modifica: `drizzle/meta/_journal.json` (la voce `idx: 5`, scritta da `drizzle-kit`)
- Test: **nessun file Vitest.** Il guardrail del documento 6 §2 tiene il database fuori dai test, e un CHECK, un indice unico e una cascata non sono provabili da Node senza SQLite. La prova è l'harness del Passo 6, che vive fuori dalla repo.

**Interfacce:**

*Consuma* — dallo stato attuale di `main` (`3ec049d`, 0.4.0), non dai task 1 e 2:
- `export const league` (`src/main/db/schema.ts:260`), `export const fantaTeam` (`:331`), `export const player` (`:71`), `export const purchase` (`:386`)
- la costante locale `const ROLES = ['P', 'D', 'C', 'A'] as const` (`:37`)
- gli import già in cima al file (`:1-13`): `sql`, `check`, `index`, `integer`, `sqliteTable`, `text`, `uniqueIndex`. **Non aggiungere import**: servono tutti e ci sono tutti.
- `runMigrations(db)` di `src/main/db/migrate.ts`, che **non cambia**

*Non consuma* niente dei Task 1 e 2. `REPAIR_PHASES`, `REFUND_POLICIES` e
`RELEASE_REASONS` nascono in `src/shared/domain.ts`, e questo file **non li
importa**: `schema.ts` oggi importa solo da `drizzle-orm`, e ha già il precedente
di `ROLES`, che è la copia locale di `CLASSIC_ROLES`. Misurato che un import
relativo funzionerebbe (`drizzle-kit generate` risolve `'../../shared/domain'`
senza errori), e resta comunque la scelta sbagliata: i valori vanno scritti
**per esteso dentro il `check()`** in ogni caso — un `enum` di Drizzle emette
zero SQL — quindi l'import toglierebbe una delle due copie e ne aggiungerebbe una
dipendenza fra strati a un file che non ne ha nessuna.

*Produce*, e i task successivi importano da `src/main/db/schema.ts`:
- `export const repairWindow` — `id: integer` (pk), `uuid: text` (unique), `leagueId: integer` (not null, FK `league` cascade), `phase: 'release' | 'bidding' | 'done'` (not null, default `'release'`), `openedFrom: 'closed' | 'review'` (not null), `baseVersion: integer`, `baseSequence: integer`, `minBid: integer`, `refundStillInSerieA: 'all' | 'half'`, `refundGoneFromSerieA: 'all' | 'half'`, `openedAt: integer`, `releasesClosedAt: integer | null`, `closedAt: integer | null`
- `export const playerRelease` — `id: integer` (pk), `uuid: text` (unique), `windowId: integer` (not null, FK `repair_window` cascade), `fantaTeamId: integer` (not null, FK `fanta_team` cascade), `playerId: integer` (not null, FK `player` no action), `purchaseUuid: text`, `pricePaid: integer`, `refund: integer`, `slotRole: 'P' | 'D' | 'C' | 'A'`, `reason: 'still_in_serie_a' | 'gone_from_serie_a'`, `sequence: integer`, `boughtAt: integer`, `createdAt: integer`
- `player.arrivedAt: number` — `integer('arrived_at').notNull().default(0)`
- a schema applicato: `idx_repair_league` UNIQUE su `(repair_window.league_id)` — è l'invariante 21 — e `idx_release_player` UNIQUE su `(player_release.window_id, player_release.player_id)`, che è la metà database dell'invariante 26; più `idx_release_team` non unico su `(player_release.fanta_team_id)`

**Cosa questo task NON fa**, e va detto perché leggendo il §4 della spec viene
voglia di farlo: non tocca i due import del listone. `arrivedAt` **non** va
nell'oggetto `columns` di `listone-import.ts:373` né in quello di
`dataset-import.ts:381`, e il ciclo sui rientrati non si scrive qui. Dopo questa
migrazione la colonna vale `0` su tutte le righe, e «nuovo a gennaio» è l'insieme
vuoto: è il comportamento voluto finché il task dell'import non arriva. E non
tocca i documenti: `docs/01` §3 riceve le due tabelle nel task dei documenti, non
qui.

---

- [ ] **Passo 1: la misura di partenza, e `arrivedAt` dentro `player`**

```bash
npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
```

Segna il numero dei test: chiamalo **N**. È da lì che si conta, non da 464 — quello è il totale di
`main` prima della fase, e i task che ti precedono ne hanno già aggiunti. Un totale **sotto N**, in
qualunque passo di questo task, non è una prova andata male: è una prova non eseguita, perché un
file di test che non compila Vitest lo scarta e mostra *meno* test.

Poi `arrivedAt`: una riga sola, subito sotto `delistedAt` (`src/main/db/schema.ts:117`), col
commento che dice perché il default è `0` e perché non basta:

```ts
    delistedAt: integer('delisted_at'), // gone from a later listone
    // When this player first showed up in a listone of this season. The 0005
    // backfills every existing row with 0, so right after the migration
    // "arrived in January" is the empty set — by design, not by omission.
    //
    // It is deliberately absent from the `columns` object the two importers
    // build, because that object is *both* the values to insert and the `set` of
    // the onConflictDoUpdate: writing it there would restamp every row of the
    // season on every reimport, and "who is new" would become "everybody". It is
    // the same mechanism that resets `delisted_at`, read from the other side.
    arrivedAt: integer('arrived_at').notNull().default(0),
```

Il commento nomina un difetto che questo task non introduce e non ripara: serve
perché il task che scriverà gli import lo trova qui prima di sbagliare.

- [ ] **Passo 2: `repairWindow` e `playerRelease` in `src/main/db/schema.ts`**

Vanno **fra `purchase` e `auctionLog`**, cioè dopo la parentesi che chiude
`purchase` alla riga 415 e prima di `export const auctionLog = sqliteTable(`
alla 417. L'ordine di dichiarazione conta: `playerRelease` referenzia
`repairWindow` con `references(() => repairWindow.id)`, e nessuna delle due è
circolare — quindi niente `AnySQLiteColumn`, che in questo file serve solo a
`league.currentTurnTeamId`.

```ts
/**
 * The January repair window, one per year at most (`idx_repair_league`,
 * invariant 21). It hangs off `league` and lives *inside* `review`: document 1
 * keeps its five `league.status` values and its CHECK untouched, because
 * widening that CHECK is a table rebuild and the Fase 10 spec §3 measured what
 * that costs — `DROP TABLE league` inside a transaction where
 * `PRAGMA foreign_keys = OFF` is a no-op, seven tables emptied by cascade, and
 * `migrate: ok` on the way out.
 *
 * `id` is an autoincrementing key and `league_id` is a separate NOT NULL column
 * with a unique index on it. Do not fold the two into `league_id integer PRIMARY
 * KEY`: in SQLite an INTEGER PRIMARY KEY is an alias of the rowid, so the NOT
 * NULL is not enforced and an omitted value is invented rather than refused.
 * `team_lineage` above uses that shape — measured, an insert with no `team_id`
 * is accepted and gets `team_id = 1` — and it is a precedent to know about, not
 * one to copy.
 *
 * `min_bid` is NOT `league.min_bid`. Invariant 16 freezes that one from
 * `auction` onwards, and moving it would make August's purchases retroactively
 * illegal; it also travels inside the snapshot, so two photographs of the same
 * year with different minimums would not even be representable.
 *
 * `base_version` says which crystallised version the repair builds on, and
 * `base_sequence` holds the highest `purchase.sequence` at the moment the window
 * opened — that is how `auction.undo` tells a January purchase from a September
 * one (invariant 35), on the sequence and not on the clock.
 *
 * `repair_window_phase_times` is the piece of the state machine SQLite can hold
 * on its own, and it is the first CHECK in this schema that ties more than one
 * column of a row together. It is immediate, not deferrable: the phase and its
 * timestamp have to travel in the *same* UPDATE, or the transaction dies
 * halfway. What it cannot say — that phases only move forwards — lives in
 * `canRepairStep`, because a CHECK never sees the previous row.
 */
export const repairWindow = sqliteTable(
  'repair_window',
  {
    id: integer('id').primaryKey(),
    uuid: text('uuid').notNull().unique(),
    leagueId: integer('league_id')
      .notNull()
      .references(() => league.id, { onDelete: 'cascade' }),
    phase: text('phase', { enum: ['release', 'bidding', 'done'] })
      .notNull()
      .default('release'),
    openedFrom: text('opened_from', { enum: ['closed', 'review'] }).notNull(),
    baseVersion: integer('base_version').notNull(),
    baseSequence: integer('base_sequence').notNull(),
    minBid: integer('min_bid').notNull(),
    refundStillInSerieA: text('refund_still_in_serie_a', {
      enum: ['all', 'half'],
    }).notNull(),
    refundGoneFromSerieA: text('refund_gone_from_serie_a', {
      enum: ['all', 'half'],
    }).notNull(),
    openedAt: integer('opened_at').notNull(),
    releasesClosedAt: integer('releases_closed_at'),
    closedAt: integer('closed_at'),
  },
  (t) => [
    check('repair_window_phase', sql`${t.phase} in ('release','bidding','done')`),
    check('repair_window_opened_from', sql`${t.openedFrom} in ('closed','review')`),
    check('repair_window_min_bid', sql`${t.minBid} >= 1`),
    check('repair_window_refund_still', sql`${t.refundStillInSerieA} in ('all','half')`),
    check('repair_window_refund_gone', sql`${t.refundGoneFromSerieA} in ('all','half')`),
    check(
      'repair_window_phase_times',
      sql`(${t.phase} = 'release' and ${t.releasesClosedAt} is null and ${t.closedAt} is null)
        or (${t.phase} = 'bidding' and ${t.releasesClosedAt} is not null and ${t.closedAt} is null)
        or (${t.phase} = 'done' and ${t.releasesClosedAt} is not null and ${t.closedAt} is not null)`,
    ),
    // Invariant 21: one window per year. The service raises its own refusal
    // beside it, because a UNIQUE constraint escaping a transaction reaches the
    // renderer as UNKNOWN.
    uniqueIndex('idx_repair_league').on(t.leagueId),
  ],
)

/**
 * One released player, frozen. The `purchase` row is deleted for real — the same
 * reason `idx_purchase_player` gives for undo — so everything the undo of a
 * release needs to put back has to be copied here first: `purchase_uuid`,
 * `sequence` and `bought_at` make the restored purchase the *same* purchase, not
 * a new one with the same fields, which is what keeps it matching version 1 of
 * the snapshot.
 *
 * `slot_role` is copied and never re-derived, the same trick `purchase.slot_role`
 * plays: the January listone rewrites `player.role_classic`, so a release read
 * back in March would claim it freed a slot it never freed.
 *
 * `reason` is the user's confirmation and is never re-read from the listone.
 * `player.delisted_at` resets itself on the next import — it sits inside the
 * `columns` object that is both the insert and the `set` of the upsert — so it
 * cannot be the memory of anything.
 *
 * `player_release_refund` is a net and not the rule. The rule is `refundOf`; a
 * refusal arriving from here would reach the renderer as UNKNOWN.
 *
 * `player_id` does NOT cascade: a player row is never deleted by anything the
 * app does, and pointing at one that vanished should fail loudly rather than
 * take the release down with it.
 */
export const playerRelease = sqliteTable(
  'player_release',
  {
    id: integer('id').primaryKey(),
    uuid: text('uuid').notNull().unique(),
    windowId: integer('window_id')
      .notNull()
      .references(() => repairWindow.id, { onDelete: 'cascade' }),
    fantaTeamId: integer('fanta_team_id')
      .notNull()
      .references(() => fantaTeam.id, { onDelete: 'cascade' }),
    playerId: integer('player_id')
      .notNull()
      .references(() => player.id),
    purchaseUuid: text('purchase_uuid').notNull(),
    pricePaid: integer('price_paid').notNull(),
    refund: integer('refund').notNull(),
    slotRole: text('slot_role', { enum: ROLES }).notNull(),
    reason: text('reason', { enum: ['still_in_serie_a', 'gone_from_serie_a'] }).notNull(),
    sequence: integer('sequence').notNull(),
    boughtAt: integer('bought_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    check(
      'player_release_reason',
      sql`${t.reason} in ('still_in_serie_a','gone_from_serie_a')`,
    ),
    check('player_release_slot_role', sql`${t.slotRole} in ('P','D','C','A')`),
    check('player_release_price_paid', sql`${t.pricePaid} >= 0`),
    check(
      'player_release_refund',
      sql`${t.refund} >= 0 and ${t.refund} <= ${t.pricePaid}`,
    ),
    // Invariant 26, database half: a player is released at most once per window.
    uniqueIndex('idx_release_player').on(t.windowId, t.playerId),
    index('idx_release_team').on(t.fantaTeamId),
  ],
)
```

**Dieci `check()` in tutto**, sei su `repair_window` e quattro su
`player_release`, e nessuno è ridondante con l'`enum` accanto: l'`enum` di
Drizzle tipizza in TypeScript ed emette **zero** SQL. Contali prima di passare
oltre — e **non con `grep -c`**, che conta le *righe* che combaciano e non le
occorrenze: tre dei dieci hanno il nome sulla riga dopo l'apertura di `check(`,
quindi `grep -c` risponde `7` su un codice giusto, che si legge come un errore
che non c'è. Il comando che regge l'andata a capo:

```bash
perl -0ne "my @m = /check\(\s*'(?:repair_window|player_release)_/gs; print scalar(@m), \"\n\"" src/main/db/schema.ts
```

Deve dire `10`.

Nessuna costante nuova: `phase`, `opened_from` e `reason` compaiono una volta
sola e stanno in linea come già fanno `league.mode`, `league.auctionFormat` e
`auctionLog.phase`; `slotRole` riusa la `ROLES` che esiste dalla riga 37.

- [ ] **Passo 3: generare `.sql`, snapshot e voce di journal con `drizzle-kit`**

```bash
node_modules/.bin/drizzle-kit generate --name repair_window
```

Mai `npx drizzle-kit`: senza la dipendenza installata `npx` **scarica un
pacchetto diverso da internet** e lo esegue, e l'errore che ne esce sembra un
config rotto. Il binario locale c'è (`drizzle-kit@0.31.10`, fra le
devDependencies).

**Perché si passa da qui e non si scrive tutto a mano.** `drizzle-kit` emette
tre cose, e due sono la ragione del passo: `drizzle/meta/0005_snapshot.json`, e
la voce di journal con `when: Date.now()`, che è maggiore di quello della 0004
per costruzione.

**E qui c'è una cosa da sapere sul terreno.** `drizzle/meta/0003_snapshot.json`
**non esiste** — la cartella ha 0000, 0001, 0002 e 0004 — perché la 0003 è un
`UPDATE` scritto a mano e non una modifica di schema. `drizzle-kit` non legge il
journal per scegliere la base: elenca `meta/*.json` saltando quelli che
cominciano per `_`, **li ordina per nome e prende l'ultimo**
(`prepareOutFolder` in `node_modules/drizzle-kit/bin.cjs`). Con 0004 presente la
base è quella giusta, e la catena è intatta — verificato che
`0004_snapshot.json.prevId` è l'`id` di `0002_snapshot.json`, cioè la 0003
mancante non spezza niente. **Prima della Fase 9 non era così**: l'ultimo
snapshot era il 0002, e una migrazione generata da lì avrebbe riemesso i
`league_series` e `team_lineage` già applicati.

Non è un fatto da credere: il Passo 4 lo misura.

- [ ] **Passo 4: guardare cosa ha emesso, prima di fidarsene**

```bash
grep -c 'statement-breakpoint' drizzle/0005_repair_window.sql
grep -nE 'league_series|team_lineage|series_id|fanta_team.*color' drizzle/0005_repair_window.sql
```

Atteso: **`7`** dal primo comando — sette separatori, quindi otto statement — e
**nessuna riga** dal secondo. Il silenzio del secondo `grep` qui è una risposta
buona solo perché il primo dice che il file non è vuoto: cercare e non trovare
non prova un'assenza da solo.

Poi il file, letto per intero:

```bash
cat drizzle/0005_repair_window.sql
```

Misurato l'8 settembre 2026, `drizzle-kit` emette gli **stessi otto statement**
del §4 della spec, con due differenze e nessuna delle due è una perdita:

1. **L'ordine delle due `CREATE TABLE` è alfabetico**, quindi `player_release`
   viene prima di `repair_window`, che è la tabella a cui la sua chiave esterna
   punta. SQLite lo accetta — risolve le chiavi esterne in scrittura, non in
   creazione — ma si legge male.
2. Il `CHECK` a tre rami è avvolto diversamente. Solo spaziatura.

- [ ] **Passo 5: riscrivere `drizzle/0005_repair_window.sql` nell'ordine del §4**

Sostituisci **l'intero contenuto** del file generato con questo, che è il §4 della
spec parola per parola. L'indentazione dentro le `CREATE TABLE` è a
**tabulazioni**, come in tutte le migrazioni generate di questa repo.

```sql
CREATE TABLE `repair_window` (
	`id` integer PRIMARY KEY NOT NULL,
	`uuid` text NOT NULL,
	`league_id` integer NOT NULL,
	`phase` text DEFAULT 'release' NOT NULL,
	`opened_from` text NOT NULL,
	`base_version` integer NOT NULL,
	`base_sequence` integer NOT NULL,
	`min_bid` integer NOT NULL,
	`refund_still_in_serie_a` text NOT NULL,
	`refund_gone_from_serie_a` text NOT NULL,
	`opened_at` integer NOT NULL,
	`releases_closed_at` integer,
	`closed_at` integer,
	FOREIGN KEY (`league_id`) REFERENCES `league`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "repair_window_phase" CHECK("repair_window"."phase" in ('release','bidding','done')),
	CONSTRAINT "repair_window_opened_from" CHECK("repair_window"."opened_from" in ('closed','review')),
	CONSTRAINT "repair_window_min_bid" CHECK("repair_window"."min_bid" >= 1),
	CONSTRAINT "repair_window_refund_still" CHECK("repair_window"."refund_still_in_serie_a" in ('all','half')),
	CONSTRAINT "repair_window_refund_gone" CHECK("repair_window"."refund_gone_from_serie_a" in ('all','half')),
	CONSTRAINT "repair_window_phase_times" CHECK(
		("repair_window"."phase" = 'release' and "repair_window"."releases_closed_at" is null and "repair_window"."closed_at" is null)
		or ("repair_window"."phase" = 'bidding' and "repair_window"."releases_closed_at" is not null and "repair_window"."closed_at" is null)
		or ("repair_window"."phase" = 'done' and "repair_window"."releases_closed_at" is not null and "repair_window"."closed_at" is not null)
	)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repair_window_uuid_unique` ON `repair_window` (`uuid`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_repair_league` ON `repair_window` (`league_id`);
--> statement-breakpoint
CREATE TABLE `player_release` (
	`id` integer PRIMARY KEY NOT NULL,
	`uuid` text NOT NULL,
	`window_id` integer NOT NULL,
	`fanta_team_id` integer NOT NULL,
	`player_id` integer NOT NULL,
	`purchase_uuid` text NOT NULL,
	`price_paid` integer NOT NULL,
	`refund` integer NOT NULL,
	`slot_role` text NOT NULL,
	`reason` text NOT NULL,
	`sequence` integer NOT NULL,
	`bought_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`window_id`) REFERENCES `repair_window`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`fanta_team_id`) REFERENCES `fanta_team`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`player_id`) REFERENCES `player`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "player_release_reason" CHECK("player_release"."reason" in ('still_in_serie_a','gone_from_serie_a')),
	CONSTRAINT "player_release_slot_role" CHECK("player_release"."slot_role" in ('P','D','C','A')),
	CONSTRAINT "player_release_price_paid" CHECK("player_release"."price_paid" >= 0),
	CONSTRAINT "player_release_refund" CHECK("player_release"."refund" >= 0 and "player_release"."refund" <= "player_release"."price_paid")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `player_release_uuid_unique` ON `player_release` (`uuid`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_release_player` ON `player_release` (`window_id`,`player_id`);
--> statement-breakpoint
CREATE INDEX `idx_release_team` ON `player_release` (`fanta_team_id`);
--> statement-breakpoint
ALTER TABLE `player` ADD `arrived_at` integer DEFAULT 0 NOT NULL;
```

**`drizzle/meta/0005_snapshot.json` non si tocca.** Lo snapshot non registra
l'ordine degli statement — registra tabelle, colonne, indici e
`checkConstraints` — quindi riordinare il `.sql` non lo rende bugiardo. Ed è
l'unico artefatto che serve alla prossima migrazione: cancellarlo rimetterebbe la
repo nella condizione da cui la 0003 l'aveva tirata fuori.

**I sette `--> statement-breakpoint` non sono decorazione.** `migrate()` spezza il
file su quel marcatore e passa ogni pezzo a `prepare().run()`, che con
better-sqlite3 rifiuta una stringa con più di uno statement: la 0004 l'ha
misurato («The supplied SQL string contains more than one statement»). Le 0001,
0002 e 0003 non sono un precedente, sono statement singoli.

L'`ALTER TABLE … ADD` con `DEFAULT 0 NOT NULL` è lecito perché il default è una
costante: SQLite rifiuterebbe un `NOT NULL` senza default su una tabella non
vuota, e rifiuterebbe un default non costante in ogni caso.

E la riga di `player` è **una sola**. Non ci va nessun `UPDATE` accanto: il
default `0` la riempie su tutte le righe già scritte, ed è quello che si vuole.

- [ ] **Passo 6: controllare la voce di journal caricando il JSON**

Un file di configurazione si verifica **caricandolo**, non cercandone il testo:
una chiave duplicata vince l'ultima e un `grep` troverebbe la prima.

```bash
python3 -c "
import json
j = json.load(open('drizzle/meta/_journal.json'))
e = j['entries'][-1]
print(e)
assert len(j['entries']) == 6, j['entries']
assert e['tag'] == '0005_repair_window', e
assert e['idx'] == 5, e
assert e['when'] > 1788857509174, 'when non maggiore di quello della 0004'
print('journal ok')
"
```

`1788857509174` è il `when` della 0004, letto dal file. Il migratore confronta
**solo** il timestamp dell'ultima riga di `__drizzle_migrations`, e l'hash lo
scrive senza mai rileggerlo: un `when` minore o uguale fa saltare la 0005 **in
silenzio** su ogni database esistente, mentre su uno nuovo passerebbe lo stesso.
Scritta da `drizzle-kit`, la voce è maggiore per costruzione — questo passo serve
a dirlo, non a sperarlo.

- [ ] **Passo 7: typecheck e test**

```bash
npm run typecheck && npm test
```

Attesi verdi e il totale **identico a N**, il numero che hai segnato al Passo 1:
questo task non aggiunge nessun test. **Non è 464**, che è la base di `main` prima
della fase — i task che ti precedono ne hanno già aggiunti una trentina, e leggere
un numero assoluto qui è il modo in cui la guardia smette di guardare. Il numero
conta quanto il colore: un file di test che non compila mostra *meno* test, non
test rossi, quindi un totale **sotto N** è una prova non eseguita.

Nessun test tocca le tabelle nuove, non può, e non è il posto. E il conteggio non
si muove perché `coverage.test.ts` conta i canali IPC, che questo task non
aggiunge: i 63 di oggi restano 63 fino al task dei contratti.

- [ ] **Passo 8: scrivere l'harness di verifica**

Vive nella cartella temporanea della sessione, non in repo: è uno strumento per
guardare, non una suite. Sostituisci `<scratchpad>` col percorso della cartella
di sessione.

Gira su **Node normale** con `node:sqlite`, e non sotto l'ABI di Electron:
`sqlite3` non è installato su questa macchina, better-sqlite3 è compilato per
Electron, e qui non serve né l'uno né l'altro — non si prova un servizio, si
prova del DDL. Niente in questo file importa l'app.

```bash
cat > <scratchpad>/m0005.ts <<'TS'
/**
 * Throwaway: applies 0000..0005 to a scratch database and pokes every CHECK of
 * the 0005 in BOTH directions — one row that passes and one that is refused.
 *
 * Runs on plain Node with `node:sqlite`, because `sqlite3` is not installed on
 * this machine and better-sqlite3 is built for the Electron ABI. Nothing here
 * imports the app.
 */
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const DIR = process.env.MIGRATIONS ?? 'drizzle'
const FILES = [
  '0000_initial_schema',
  '0001_player_birth_year',
  '0002_player_full_name',
  '0003_team_colours',
  '0004_league_series',
  '0005_repair_window',
]

const out = (s: string) => process.stdout.write(s + '\n')

/* -- A. the pieces, counted per file. A missing separator merges two statements
      into one piece, and better-sqlite3's prepare() would reject it at run time. */
const pieces: Record<string, string[]> = {}
for (const f of FILES) {
  const raw = readFileSync(join(DIR, `${f}.sql`), 'utf8')
  pieces[f] = raw.split('--> statement-breakpoint').map((s) => s.trim()).filter((s) => s.length > 0)
}
out(`A. pezzi per file: ${JSON.stringify(Object.fromEntries(FILES.map((f) => [f, pieces[f].length])))}`)
out(`A. la 0005 ha 8 pezzi: ${pieces['0005_repair_window'].length === 8}`)

/* -- B. apply them in order, foreign keys on from the first statement */
const db = new DatabaseSync(join(mkdtempSync(join(tmpdir(), 'fh-0005-')), 'verify.db'))
db.exec('PRAGMA foreign_keys = ON')
out(`B. foreign_keys: ${JSON.stringify(db.prepare('PRAGMA foreign_keys').get())}`)
for (const f of FILES) for (const p of pieces[f]) db.exec(p)
const tables = (db.prepare(
  "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name",
).all() as { name: string }[]).map((r) => r.name)
out(`B. tabelle: ${tables.length} · repair_window: ${tables.includes('repair_window')} · player_release: ${tables.includes('player_release')}`)
out(`B. integrity_check: ${JSON.stringify(db.prepare('PRAGMA integrity_check').get())}`)
out(`B. foreign_key_check: ${JSON.stringify(db.prepare('PRAGMA foreign_key_check').all())}`)

/* -- C. seed the minimum the two tables need to hang from */
db.exec(`
  insert into season (id, label, dataset_version, source, imported_at)
    values ('2026-27', '2026-27', 'x', 'xlsx', 0);
  insert into serie_a_team (id, season_id, name) values (1, '2026-27', 'Milan');
  insert into player (id, season_id, source_id, identity_key, name, name_normalized, serie_a_team_id, role_classic)
    values (1, '2026-27', 100, 'fc-100', 'Paleari', 'paleari', 1, 'P'),
           (2, '2026-27', 200, 'fc-200', 'Martinez L.', 'martinez l', 1, 'A');
  insert into league (id, uuid, name, season_id, mode, auction_format, status, created_at, updated_at)
    values (1, 'l1', 'Fanta fotta', '2026-27', 'classic', 'call', 'review', 0, 0),
           (2, 'l2', 'Prova del giro', '2026-27', 'classic', 'call', 'review', 0, 0);
  insert into fanta_team (id, uuid, league_id, name, order_index)
    values (1, 't1', 1, 'Gambe Grosse', 0), (2, 't2', 1, 'Notte Fonda', 1);
`)

/* -- C bis. arrived_at exists on rows written before the column did */
out(`C. arrived_at sulle righe esistenti: ${JSON.stringify(db.prepare('select id, arrived_at from player order by id').all())}`)

const say = (label: string, fn: () => void) => {
  try {
    fn()
    out(`${label}: accettato`)
  } catch (e) {
    out(`${label}: RIFIUTATO — ${(e as Error).message}`)
  }
}

const WIN = (over: Record<string, unknown>) => {
  const row: Record<string, unknown> = {
    id: null, uuid: 'w' + Math.random().toString(36).slice(2), league_id: 1,
    phase: 'release', opened_from: 'review', base_version: 1, base_sequence: 34,
    min_bid: 1, refund_still_in_serie_a: 'half', refund_gone_from_serie_a: 'all',
    opened_at: 1000, releases_closed_at: null, closed_at: null, ...over,
  }
  const keys = Object.keys(row).filter((k) => !(k === 'id' && row.id === null))
  db.prepare(
    `insert into repair_window (${keys.join(',')}) values (${keys.map(() => '?').join(',')})`,
  ).run(...keys.map((k) => row[k] as never))
}

/* -- D. the six CHECKs of repair_window, both ways */
say('D1. phase = release (buona)', () => WIN({ phase: 'release', league_id: 2 }))
db.exec('delete from repair_window')
say('D1. phase = suspended (cattiva)', () => WIN({ phase: 'suspended', releases_closed_at: null }))
say('D2. opened_from = closed (buona)', () => WIN({ opened_from: 'closed' }))
db.exec('delete from repair_window')
say('D2. opened_from = auction (cattiva)', () => WIN({ opened_from: 'auction' }))
say('D3. min_bid = 1 (buona)', () => WIN({ min_bid: 1 }))
db.exec('delete from repair_window')
say('D3. min_bid = 0 (cattiva)', () => WIN({ min_bid: 0 }))
say('D4. refund_still = all (buona)', () => WIN({ refund_still_in_serie_a: 'all' }))
db.exec('delete from repair_window')
say('D4. refund_still = quarter (cattiva)', () => WIN({ refund_still_in_serie_a: 'quarter' }))
say('D5. refund_gone = half (buona)', () => WIN({ refund_gone_from_serie_a: 'half' }))
db.exec('delete from repair_window')
say('D5. refund_gone = none (cattiva)', () => WIN({ refund_gone_from_serie_a: 'none' }))

/* -- E. repair_window_phase_times, all three phases and four violations */
say('E1. release · due timbri nulli', () => WIN({ phase: 'release' }))
db.exec('delete from repair_window')
say('E2. bidding · chiusi gli svincoli, non la finestra', () =>
  WIN({ phase: 'bidding', releases_closed_at: 2000, closed_at: null }))
db.exec('delete from repair_window')
say('E3. done · tutti e due i timbri', () =>
  WIN({ phase: 'done', releases_closed_at: 2000, closed_at: 3000 }))
db.exec('delete from repair_window')
say('E4. release con un timbro (cattiva)', () =>
  WIN({ phase: 'release', releases_closed_at: 2000 }))
say('E5. bidding senza il timbro (cattiva)', () =>
  WIN({ phase: 'bidding', releases_closed_at: null }))
say('E6. bidding gia chiusa (cattiva)', () =>
  WIN({ phase: 'bidding', releases_closed_at: 2000, closed_at: 3000 }))
say('E7. done senza il secondo timbro (cattiva)', () =>
  WIN({ phase: 'done', releases_closed_at: 2000, closed_at: null }))

/* -- F. the shape of the key: id autoincrementale piu' league_id NOT NULL */
say('F1. finestra senza league_id (cattiva)', () => {
  db.prepare(
    `insert into repair_window (uuid, phase, opened_from, base_version, base_sequence, min_bid,
      refund_still_in_serie_a, refund_gone_from_serie_a, opened_at)
     values ('wx', 'release', 'review', 1, 0, 1, 'all', 'all', 0)`,
  ).run()
})
say('F2. team_lineage senza team_id, la forma da non copiare', () => {
  db.prepare('insert into team_lineage (carried_from_team_id, created_at) values (2, 0)').run()
})
out(`F2. riga nata comunque: ${JSON.stringify(db.prepare('select * from team_lineage').all())}`)
db.exec('delete from team_lineage')

/* -- G. one window per league */
say('G1. la prima finestra della lega 1', () => WIN({ league_id: 1 }))
say('G2. una seconda finestra sulla stessa lega (cattiva)', () => WIN({ league_id: 1 }))
say('G3. una finestra su un altra annata', () => WIN({ league_id: 2 }))
const winId = (db.prepare('select id from repair_window where league_id = 1').get() as { id: number }).id

/* -- H. the four CHECKs of player_release, both ways */
const REL = (over: Record<string, unknown>) => {
  const row: Record<string, unknown> = {
    uuid: 'r' + Math.random().toString(36).slice(2), window_id: winId, fanta_team_id: 1,
    player_id: 1, purchase_uuid: 'p1', price_paid: 47, refund: 24,
    slot_role: 'P', reason: 'still_in_serie_a', sequence: 12, bought_at: 500, created_at: 900, ...over,
  }
  const keys = Object.keys(row)
  db.prepare(
    `insert into player_release (${keys.join(',')}) values (${keys.map(() => '?').join(',')})`,
  ).run(...keys.map((k) => row[k] as never))
}
say('H1. reason = gone_from_serie_a (buona)', () => REL({ reason: 'gone_from_serie_a' }))
db.exec('delete from player_release')
say('H1. reason = retired (cattiva)', () => REL({ reason: 'retired' }))
say('H2. slot_role = A (buona)', () => REL({ slot_role: 'A', player_id: 2 }))
db.exec('delete from player_release')
say('H2. slot_role = POR (cattiva)', () => REL({ slot_role: 'POR' }))
say('H3. price_paid = 0 (buona)', () => REL({ price_paid: 0, refund: 0 }))
db.exec('delete from player_release')
say('H3. price_paid = -1 (cattiva)', () => REL({ price_paid: -1, refund: 0 }))
say('H4. refund 24 su 47 (buona)', () => REL({ price_paid: 47, refund: 24 }))
db.exec('delete from player_release')
say('H4. refund 48 su 47 (cattiva)', () => REL({ price_paid: 47, refund: 48 }))
say('H4. refund -1 (cattiva)', () => REL({ refund: -1 }))

/* -- I. one release per player per window, and the cascades */
say('I1. il primo svincolo', () => REL({ player_id: 1 }))
say('I2. lo stesso giocatore nella stessa finestra (cattiva)', () => REL({ player_id: 1 }))
say('I3. un altro giocatore', () => REL({ player_id: 2 }))
say('I4. uno svincolo su una finestra che non esiste (cattiva)', () => REL({ window_id: 99, player_id: 2 }))
say('I5. uno svincolo su un giocatore che non esiste (cattiva)', () => REL({ player_id: 99 }))

const n = (t: string) => (db.prepare(`select count(*) c from ${t}`).get() as { c: number }).c
out(`I. prima della cancellazione · finestre ${n('repair_window')} svincoli ${n('player_release')}`)
db.prepare('delete from league where id = 1').run()
out(`I. dopo delete league 1 · finestre ${n('repair_window')} svincoli ${n('player_release')}`)
out(`I. foreign_key_check finale: ${JSON.stringify(db.prepare('PRAGMA foreign_key_check').all())}`)
TS
```

Sei cose che questo file fa apposta e che non vanno tolte credendole rumore:

1. **Ogni CHECK è provato nei due versi.** Una guardia che non scatta mai è
   indistinguibile da un dato sempre pulito, e il verso che vale è quello che
   deve fallire: il verso buono lo supera anche uno schema senza nessun vincolo.
2. **`repair_window_phase_times` è provato in tutte e tre le fasi e violato
   quattro volte.** Tre fasi per due timbri fanno dodici combinazioni, di cui
   tre legali: le quattro violazioni scelte sono quelle che un servizio scritto
   male produce davvero — dimenticare il timbro, metterlo troppo presto,
   metterne uno di troppo.
3. **Il file si applica pezzo per pezzo, spezzando su `--> statement-breakpoint`.**
   Non per fedeltà al migratore: perché `node:sqlite` **non** si comporta come
   better-sqlite3 qui. Misurato — `db.prepare('create table a(x); create table
   b(y);').run()` è **accettato** e crea la sola `a`, cioè butta via la coda in
   silenzio. Un harness scritto con `prepare()` sul file intero direbbe
   «accettato» e sarebbe cieco. La prova dei separatori resta quella della 0004,
   fatta con better-sqlite3.
4. **`PRAGMA foreign_keys = ON` prima del primo statement**, e riletto per
   stamparne il valore. SQLite lo tiene spento e la regola è per-connessione:
   senza, la metà delle prove del blocco I misurerebbe niente.
5. **`process.stdout.write` e non `console.log`.** In questa repo `console.log`
   sparisce dagli harness e il blocco sembra non essere stato eseguito.
6. **Il blocco F prova la forma della chiave nei due versi**, e il secondo verso
   è `team_lineage`. Non è pignoleria: è il precedente della Fase 9 che questa
   migrazione ha deciso di non copiare, e l'unico modo di far vedere che la
   differenza esiste è inserire in tutt'e due.

- [ ] **Passo 9: eseguirlo e confrontare con l'atteso**

Dalla radice della repo:

```bash
node --experimental-strip-types <scratchpad>/m0005.ts
```

Uscita misurata l'8 settembre 2026, riga per riga:

```
A. pezzi per file: {"0000_initial_schema":42,"0001_player_birth_year":1,"0002_player_full_name":1,"0003_team_colours":1,"0004_league_series":6,"0005_repair_window":8}
A. la 0005 ha 8 pezzi: true
B. foreign_keys: {"foreign_keys":1}
B. tabelle: 26 · repair_window: true · player_release: true
B. integrity_check: {"integrity_check":"ok"}
B. foreign_key_check: []
C. arrived_at sulle righe esistenti: [{"id":1,"arrived_at":0},{"id":2,"arrived_at":0}]
D1. phase = release (buona): accettato
D1. phase = suspended (cattiva): RIFIUTATO — CHECK constraint failed: repair_window_phase
D2. opened_from = closed (buona): accettato
D2. opened_from = auction (cattiva): RIFIUTATO — CHECK constraint failed: repair_window_opened_from
D3. min_bid = 1 (buona): accettato
D3. min_bid = 0 (cattiva): RIFIUTATO — CHECK constraint failed: repair_window_min_bid
D4. refund_still = all (buona): accettato
D4. refund_still = quarter (cattiva): RIFIUTATO — CHECK constraint failed: repair_window_refund_still
D5. refund_gone = half (buona): accettato
D5. refund_gone = none (cattiva): RIFIUTATO — CHECK constraint failed: repair_window_refund_gone
E1. release · due timbri nulli: accettato
E2. bidding · chiusi gli svincoli, non la finestra: accettato
E3. done · tutti e due i timbri: accettato
E4. release con un timbro (cattiva): RIFIUTATO — CHECK constraint failed: repair_window_phase_times
E5. bidding senza il timbro (cattiva): RIFIUTATO — CHECK constraint failed: repair_window_phase_times
E6. bidding gia chiusa (cattiva): RIFIUTATO — CHECK constraint failed: repair_window_phase_times
E7. done senza il secondo timbro (cattiva): RIFIUTATO — CHECK constraint failed: repair_window_phase_times
F1. finestra senza league_id (cattiva): RIFIUTATO — NOT NULL constraint failed: repair_window.league_id
F2. team_lineage senza team_id, la forma da non copiare: accettato
F2. riga nata comunque: [{"team_id":1,"carried_from_team_id":2,"created_at":0}]
G1. la prima finestra della lega 1: accettato
G2. una seconda finestra sulla stessa lega (cattiva): RIFIUTATO — UNIQUE constraint failed: repair_window.league_id
G3. una finestra su un altra annata: accettato
H1. reason = gone_from_serie_a (buona): accettato
H1. reason = retired (cattiva): RIFIUTATO — CHECK constraint failed: player_release_reason
H2. slot_role = A (buona): accettato
H2. slot_role = POR (cattiva): RIFIUTATO — CHECK constraint failed: player_release_slot_role
H3. price_paid = 0 (buona): accettato
H3. price_paid = -1 (cattiva): RIFIUTATO — CHECK constraint failed: player_release_price_paid
H4. refund 24 su 47 (buona): accettato
H4. refund 48 su 47 (cattiva): RIFIUTATO — CHECK constraint failed: player_release_refund
H4. refund -1 (cattiva): RIFIUTATO — CHECK constraint failed: player_release_refund
I1. il primo svincolo: accettato
I2. lo stesso giocatore nella stessa finestra (cattiva): RIFIUTATO — UNIQUE constraint failed: player_release.window_id, player_release.player_id
I3. un altro giocatore: accettato
I4. uno svincolo su una finestra che non esiste (cattiva): RIFIUTATO — FOREIGN KEY constraint failed
I5. uno svincolo su un giocatore che non esiste (cattiva): RIFIUTATO — FOREIGN KEY constraint failed
I. prima della cancellazione · finestre 2 svincoli 2
I. dopo delete league 1 · finestre 1 svincoli 0
I. foreign_key_check finale: []
```

Cosa leggere in ognuna:

- **A** conta i pezzi. `0005: 8` è il conteggio che dice che nessun separatore è
  caduto durante la riscrittura del Passo 5: sette separatori, otto statement.
  Se ne uscissero sette, due statement starebbero nello stesso pezzo e
  `migrate()` morirebbe in produzione su un file che qui sembra a posto.
- **B** è la migrazione applicata: 26 tabelle dove ce n'erano 24, le due nuove
  presenti, `integrity_check` a `ok` e `foreign_key_check` vuoto **con le chiavi
  esterne accese**, che il `PRAGMA` riletto dimostra.
- **C** è `arrived_at` sulle righe scritte prima che la colonna esistesse: `0`,
  che è la ragione per cui «nuovo a gennaio» sarà l'insieme vuoto finché
  l'import non tocca la colonna.
- **D** sono i cinque CHECK a dominio chiuso, uno per riga di enumerazione. Il
  verso «cattiva» nomina il vincolo che ha rifiutato: se un `CONSTRAINT` fosse
  stato scritto col nome sbagliato, il messaggio direbbe un altro nome e non un
  errore.
- **E** è la macchina a stati che SQLite regge da sola: le tre combinazioni
  legali passano, le quattro illegali cadono tutte sullo stesso vincolo.
- **F** sono le due forme di chiave affiancate. La finestra rifiuta un
  `league_id` mancante; `team_lineage` con `team_id` omesso **nasce comunque**, e
  con `team_id = 1`, cioè un id che nel database vero esisterebbe quasi sempre e
  supererebbe la chiave esterna. È la riga che questa migrazione esiste per non
  ripetere.
- **G** è l'invariante 21 nei due versi, più il controllo che il vincolo sia
  **per annata** e non globale: la terza finestra, su un'altra lega, passa.
- **H** sono i quattro CHECK di `player_release`. Nota `refund 48 su 47` e
  `refund -1`: sono i due rami dello **stesso** vincolo, e provarne uno solo
  lascerebbe l'altro senza copertura.
- **I** sono l'unicità per finestra, le due chiavi esterne, e le due cascate
  lette insieme: cancellando la lega 1 spariscono la sua finestra **e** i suoi
  svincoli, e `foreign_key_check` resta vuoto, cioè non è rimasto niente orfano.
  I rifiuti sono `UNIQUE`/`FOREIGN KEY constraint failed` grezzi, e va bene qui:
  convertirli nel rifiuto di casa è compito del servizio del task successivo, e
  un `UNIQUE constraint failed` che sfugge da lì arriva al renderer come
  `UNKNOWN`.

L'harness è usa e getta: finito il confronto, cancellalo. Vive fuori dalla repo,
quindi `untracked-guard` non ha niente da dire.

- [ ] **Passo 10: commit, in due comandi separati**

```bash
git add drizzle/0005_repair_window.sql drizzle/meta/0005_snapshot.json drizzle/meta/_journal.json src/main/db/schema.ts
```

```bash
git commit -m "$(cat <<'EOF'
La riparazione di gennaio ha dove stare, e ogni CHECK è stato rotto apposta

repair_window è la finestra — una per annata, con le sue tre fasi — e
player_release congela ogni svincolo: prezzo, ruolo di slot, sequenza, uuid
dell'acquisto e ragione, perché annullare uno svincolo deve rimettere lo stesso
acquisto e non uno nuovo con gli stessi campi. player.arrived_at nasce a 0 su
tutte le righe, quindi «nuovo a gennaio» è per ora l'insieme vuoto: la riempirà
l'import, e il commento sopra la colonna dice perché non può stare nell'oggetto
columns dei due importatori.

La chiave è id autoincrementale più league_id NOT NULL con indice unico, e non
league_id PRIMARY KEY: in SQLite un INTEGER PRIMARY KEY è un alias del rowid e
il NOT NULL non si applica. Misurato affiancando le due forme — la finestra
senza league_id viene rifiutata, team_lineage senza team_id nasce comunque con
team_id = 1.

Dieci CHECK, perché un enum di Drizzle emette zero SQL, e uno di questi è il
primo dello schema che lega più colonne della stessa riga: phase e i due timbri
devono essere coerenti, ed è immediato, quindi fase e timbro viaggiano nello
stesso UPDATE.

Verificato applicando 0000..0005 a un database di scorta con le chiavi esterne
accese e provando ogni CHECK nei due versi: tre fasi legali accettate e quattro
combinazioni di timbri rifiutate, refund 48 su 47 e refund -1 caduti sullo
stesso vincolo, la seconda finestra sulla stessa annata rifiutata e quella su
un'altra accettata, e le due cascate che lasciano foreign_key_check vuoto.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Il trailer `Release:` sta **accanto** a `Co-Authored-By:`, senza riga vuota in
mezzo: git considera trailer solo l'ultimo blocco contiguo del messaggio, e
staccandolo `npm run release:bump -- --spiega` direbbe che nessun commit dichiara
un salto mentre il salto verrebbe applicato lo stesso. E se `git add` viene
negato dal sistema dei permessi non è stato eseguito **niente**: guarda
`git status` prima di rilanciare il commit.

---

### Task 4: Il fissato, senza il quale niente di questa fase e' osservabile

**File:**
- Crea: `tools/fixtures/riparazione.ts`
- Modifica: `package.json` — una riga dentro `"scripts"`, subito sotto `"fixture:multi-annata"` che sta alla **28**; la nuova diventa la **29**
- Test: nessun file Vitest. La prova sono le **tre esecuzioni nel verso rotto** del passo 6. Il fissato scrive su un database, e il guardrail del `CLAUDE.md` tiene il database fuori da Vitest: qui non c'è un test da aggiungere, c'è uno script da eseguire nei due versi

**Interfacce:**

*Consuma*
- Da `@shared/domain`, che il **Task 1** scrive: `refundOf(pricePaid: number, policy: RefundPolicy): number` e il tipo `RefundPolicy = 'all' | 'half'`. Sono le uniche due cose che questo task prende dai task precedenti, e senza il Task 1 lo script non compila.
- Da `@shared/snapshot`, che esiste già su `main` e non cambia qui: `SNAPSHOT_FORMAT`, `SNAPSHOT_FORMAT_VERSION`, `hashOf(content: SnapshotContent, digest: (canonical: string) => string): string`, lo schema zod `snapshotFile`, e i tipi `SnapshotContent` e `SnapshotFile`.
- `tools/fixtures/node-sqlite.d.ts`, scritto dalla Fase 9 e **già in repo**: senza quel file `import { DatabaseSync } from 'node:sqlite'` non compila, perché `@types/node` qui è la 20.19.43 e non conosce il modulo.
- `drizzle/meta/_journal.json`, **letto a runtime** con `readFileSync`, non importato.
- **Non** consuma la `0005`, e non è una dimenticanza: v. il Passo 2.

*Produce*
- Una copia di `userData` in `"<dest> (dev)"` che contiene una lega **`Lega di gennaio`** sulla stagione **2026-27**, stato **`closed`**, con **una versione cristallizzata**, **10 squadre**, **250 acquisti** (rose piene, `P3 D8 C8 A6` = 25 a testa), prezzi da **1** a **145** con **25 distinti dentro ogni squadra** e **53** distinti in tutto, il più alto **145** e unico, e **7** giocatori in rosa che il listone ha già lasciato fuori.
- Lo **script npm** `fixture:riparazione`, e la **riga di lancio che stampa a fine esecuzione**. Vale quanto le righe di codice: `run.sh dev` e `npm run dev` non prendono `--user-data-dir` e aprono `~/.config/Fanta Help (dev)`, cioè il database di sviluppo intatto, dove questa lega non esiste. Ogni misura presa lì sarebbe plausibile e riferita a un altro mondo.
- Il modo **`--check`**, di sola lettura, che si rilancia **dopo** il reimport del listone e conta gli arrivi: è l'unico modo di guardare `player.arrived_at`, che nessun test può toccare.
- **Nessun simbolo TypeScript.** Nessun task successivo importa questo file: lo **eseguono**.

---

- [ ] **Passo 1: misurare da dove si parte, invece di crederci**

Tre numeri di questo task vengono dal database di sviluppo, e se sono cambiati il fissato va aggiustato prima di scriverlo, non dopo. Copia i **tre** file — il contenuto vivo può stare nel WAL, e copiando il solo `.db` `node:sqlite` risponde `database disk image is malformed`, che sembra corruzione e non lo è — e interrogali:

```bash
mkdir -p /tmp/fh-probe
for suf in "" "-wal" "-shm"; do
  f="$HOME/.config/Fanta Help (dev)/fanta-help.db$suf"
  [ -f "$f" ] && cp "$f" "/tmp/fh-probe/fanta-help.db$suf"
done
cat > /tmp/fh-probe/q.mjs <<'EOF'
import { DatabaseSync } from 'node:sqlite'
const db = new DatabaseSync('/tmp/fh-probe/fanta-help.db', { readOnly: true })
const row = (l, r) => console.log(l, JSON.stringify(r))
row('leghe', db.prepare(`select id,name,status,
 (select count(*) from fanta_team t where t.league_id=l.id) squadre,
 (select count(*) from purchase p where p.league_id=l.id) acquisti,
 (select count(distinct price) from purchase p where p.league_id=l.id) prezzi,
 (select max(price) from purchase p where p.league_id=l.id) max,
 (select count(*) from league_snapshot s where s.league_id=l.id) versioni
 from league l order by id`).all())
row('2026-27', db.prepare(`select count(*) righe, sum(delisted_at is null) vive,
 sum(delisted_at is not null) fuori from player where season_id='2026-27'`).get())
row('vivi/ruolo', db.prepare(`select role_classic r, count(*) n from player
 where season_id='2026-27' and delisted_at is null group by 1 order by 1`).all())
row('fuori/ruolo', db.prepare(`select role_classic r, count(*) n from player
 where season_id='2026-27' and delisted_at is not null group by 1 order by 1`).all())
row('migrazioni', db.prepare(`select count(*) n, max(created_at) ultima from __drizzle_migrations`).get())
EOF
node /tmp/fh-probe/q.mjs
```

Misurato l'8 settembre 2026, ed è esattamente questo:

```
leghe [{"id":1,"name":"Lega degli amici","status":"pre_auction","squadre":2,"acquisti":0,"prezzi":0,"max":null,"versioni":0},
       {"id":2,"name":"Lega dell’ufficio","status":"pre_auction","squadre":2,"acquisti":0,"prezzi":0,"max":null,"versioni":0},
       {"id":3,"name":"Fanta fotta","status":"closed","squadre":3,"acquisti":1,"prezzi":1,"max":100,"versioni":1},
       {"id":4,"name":"Prova del giro","status":"auction","squadre":12,"acquisti":34,"prezzi":1,"max":1,"versioni":0}]
2026-27 {"righe":555,"vive":531,"fuori":24}
vivi/ruolo [{"r":"A","n":86},{"r":"C","n":192},{"r":"D","n":189},{"r":"P","n":64}]
fuori/ruolo [{"r":"A","n":9},{"r":"C","n":6},{"r":"D","n":7},{"r":"P","n":2}]
migrazioni {"n":4,"ultima":1788540919607}
```

Cosa dicono, una riga per volta, perché **ognuna decide una scelta dello script**:

- **«Prova del giro» non è il candidato che sembra.** Ha dodici squadre — l'unica cosa che serve — ma `prezzi 1, max 1`: trentaquattro acquisti da un credito. «Metà di 1 fa 1», quindi le due politiche di rimborso danno lo stesso numero e uno scambio fra loro è invisibile; e `1 · max 1` non mostra nessuna larghezza di colonna. Peggio: è in `auction` con **zero** versioni, e l'invariante 22 non lascia aprire una finestra su un'annata senza versione cristallizzata. Non è un fissato mediocre, è un fissato su cui la fase **non parte**.
- **«Fanta fotta» ha lo stato giusto e la taglia sbagliata.** `closed` con una versione: su questa la finestra si aprirebbe. Ma tre squadre e **un** acquisto da 100: otto caselle di difensore e zero difensori, e ogni conteggio per reparto è degenere. Ci vogliono dieci squadre perché la board ceda alla lista di ripiego, che è una soglia **per squadra** e non sulla larghezza della finestra.
- **555 righe e 24 fuori** sono i due listoni 2026-27 importati uno sopra l'altro (524 e 531, con 500 Id in comune: `524 + 531 − 500 = 555` e `524 − 500 = 24`). È la metà delle **partenze**: i 24 sopravvivono perché una colonna li ricorda. Gli **arrivi** non sono seminati, e non possono esserlo con una INSERT — v. il Passo 8.
- **I vivi per ruolo** dicono che le rose piene ci stanno: servono `P 30, D 80, C 80, A 60` e ce ne sono `64, 189, 192, 86`. L'attacco è il ruolo stretto, 60 su 86.
- **I fuori per ruolo** dicono quanti giocatori già delistati si possono mettere in rosa: `A 9, C 6, D 7, P 2`. Lo script ne chiede `A 3, C 2, D 1, P 1`, e rifiuta se non li trova.
- **Quattro migrazioni, l'ultima `1788540919607`** = `0003_team_colours`. Il database di sviluppo **non ha la 0004** e non ha la 0005. È il fatto che decide il Passo 2.

Se i numeri non tornano, fermati e guarda perché prima di scrivere lo script: il fissato è tarato su questi.

- [ ] **Passo 2: lo script**

Prima tre decisioni che il codice qui sotto incarna e che non si leggono da sole.

**Nessuna migrazione applicata a mano, ed è deliberato.** Il fissato della Fase 9 (`tools/fixtures/multi-annata.ts`) applica la `0004` alla copia e ne scrive la riga in `__drizzle_migrations`. Quello che allora era corretto qui sarebbe un disastro silenzioso: il migratore confronta **solo il timestamp dell'ultima riga**, e il database di sviluppo è fermo alla `0003`. Scrivendo a mano la riga della `0005`, la `0004` risulterebbe già applicata e verrebbe **saltata per sempre**, su un database che non ha nessuna delle sue tabelle. Niente di ciò che questo script scrive ha bisogno della `0004` o della `0005` — `league.series_id` è nullable e `player.arrived_at` qui non si legge — quindi le applica l'app al primo avvio, in ordine, col migratore vero. Lo script si limita a **dire quante ne restano in coda**.

**La versione cristallizzata non è inventata a mano.** L'invariante 22 non lascia aprire la finestra senza, quindi il fissato deve portarsene una, e uno snapshot scritto a occhio sarebbe il doppione più gentile della cosa che imita. Perciò la forma canonica e l'impronta escono dalle funzioni **di produzione** — `canonicalize` e `hashOf` di `src/shared/snapshot.ts`, che girano su Node liscio — il file passa dallo schema zod **di produzione** prima di essere scritto, e il report rilegge il JSON salvato e lo riasca. L'unica cosa riscritta due volte è la `select` che raccoglie il contenuto, e anche per quella c'è una controprova nei due versi: il Passo 9.

**La stagione si sblocca nella copia.** `frozenBy` filtra per **stagione e non per lega**, quindi «Prova del giro» in `auction` rifiuta il listone di gennaio a **tutte** le annate del 2026-27, nominando una lega che non c'entra. La copia è usa-e-getta, quindi lo script porta a `closed` le leghe della stagione che stanno in `auction` o `review` e **dice quali**. `--keep-locked` le lascia dov'erano, per chi vuole leggere `DATASET_LOCKED` a schermo, che è il rifiuto del gesto 1.

Crea `tools/fixtures/riparazione.ts` con esattamente questo contenuto:

```ts
import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { refundOf } from '@shared/domain'
import {
  SNAPSHOT_FORMAT,
  SNAPSHOT_FORMAT_VERSION,
  hashOf,
  snapshotFile as snapshotFileSchema,
  type SnapshotContent,
  type SnapshotFile,
} from '@shared/snapshot'

/**
 * The annata the repair window can actually be opened on, which no database has.
 *
 * Phase 10 needs one league and it needs it to be a particular shape. Measured
 * on the development database on 2026-09-08, neither of the two candidates is:
 *
 * - «Prova del giro» has ten-plus teams and 34 purchases, but every purchase
 *   costs **1 credit** and the league is in `auction` with **no crystallised
 *   version**. Invariant 22 refuses to open a window on it at all, so it is not
 *   even a candidate; and if it were, «metà di 1 fa 1» shows nothing about the
 *   rounding of answer 4 and `1 · max 1` shows nothing about column widths.
 * - «Fanta fotta» is `closed` with a version, which is the right status — but it
 *   has **three teams and one purchase of 100**. Every per-role count is
 *   degenerate: eight defender slots, zero defenders.
 *
 * So this script builds the missing annata:
 *
 *   Lega di gennaio  ·  2026-27  ·  closed, one crystallised version
 *     10 teams, rosters full (P3 D8 C8 A6 = 25 each), 250 purchases
 *     prices 1..145, all 25 distinct **inside each team**
 *     spent 465..474 per team, credits 35..26 — three digits and two digits
 *     7 rostered players the current listone has already dropped
 *
 * **What «all different» can and cannot mean here, measured.** The design note
 * of the spec §13 asks for prices «tutti diversi fra loro». Two hundred and
 * fifty pairwise distinct positive integers sum to at least 31 375, and ten
 * teams on a 500-credit budget have 5 000 to spend: globally distinct prices are
 * not a fixture that was not written, they are arithmetically impossible at this
 * budget. What the trap is actually about — a swap between two rows being
 * invisible — is a *within-team* property, because a team's roster and the
 * release board's team block are what a reader compares. So: 25 distinct prices
 * inside every team, ten distinct three-digit «star» prices (109..145, one per
 * team, all of them odd, so `refundOf(_, 'half')` always lands on a half; the
 * even side is exercised by the two-digit prices),
 * and a unique maximum. Across the whole annata that is **53** distinct values
 * over 250 purchases, and the script prints the number instead of claiming it.
 *
 * **Why the budget stays 500.** It is not inertia: the spec's own worked example
 * at §6 gesto 11 is «spesi 415 · bruciati 23 · in mano 62», which sums to 500.
 * Raising the budget to make more prices distinct would move every figure the
 * copy of this phase was written against.
 *
 * **It applies no migration, and that is the point.** The migrator compares only
 * the timestamp of the **last** row of `__drizzle_migrations`. The development
 * database is at 0003 (four rows, the last one `0003_team_colours`), so writing
 * a row for 0005 by hand would make 0004 look already applied and it would be
 * skipped forever, silently, on a database that has none of its tables. Nothing
 * this script writes needs 0004 or 0005 — `league.series_id` is nullable and
 * `player.arrived_at` is not read here — so the app applies both at first
 * launch, in order, with the real migrator. The report says how many are queued.
 *
 * **The arrivals are not seeded here.** Population (c) of the spec §0 — whoever
 * is in the January listone and was not in the previous one — cannot be written
 * with an INSERT: `player.arrived_at` is filled to `0` on every existing row by
 * the 0005, so right after the migration «new in January» is the empty set. It
 * gets values from a **re-import**, which is the same gesture the column exists
 * to serve. The script prints that gesture and `--check` measures its outcome.
 *
 * **It unlocks the season, in the copy.** `frozenBy` filters by **season and not
 * by league**, so one other annata of 2026-27 in `auction` or `review` refuses
 * the import to all of them — and «Prova del giro» is in `auction`. The copy is
 * disposable, so the script moves every 2026-27 league out of those two statuses
 * and says which ones it moved. `--keep-locked` leaves them alone for whoever
 * wants to read `DATASET_LOCKED` on screen instead.
 *
 * **The crystallised version is not forged by hand.** Invariant 22 will not open
 * a window without one, so the fixture has to carry one, and a snapshot invented
 * here would be the gentler double the CLAUDE.md warns about. The canonical form
 * and the fingerprint therefore come from the **production** functions —
 * `canonicalize` and `hashOf` from `src/shared/snapshot.ts`, which run on plain
 * Node — the file is validated against the **production** zod schema before it
 * is written, and the report re-reads the stored JSON and re-hashes it. Only the
 * SELECT that gathers the content is written twice, and there is a two-way check
 * for that too: reopen the annata in the app and crystallise again, and version
 * 2 must carry the **same** `contentHash` as version 1, because nothing changed
 * in between. A different hash means this SELECT and `buildContent` disagree.
 *
 * Where the copy goes, and why the name looks wrong: `src/main/index.ts` does
 * `app.setPath('userData', app.getPath('userData') + ' (dev)')`. So an app
 * launched with `--user-data-dir=<dir>` reads `<dir> (dev)`, and a copy put in
 * `<dir>` starts the app on a brand new, empty database — `league.list` answers
 * `[]` and the copy looks like it failed. This script writes into `<dir> (dev)`
 * and prints the launch line that matches.
 *
 * And the launch line is not a courtesy. `run.sh dev` and `npm run dev` take no
 * --user-data-dir: they open `~/.config/Fanta Help (dev)`, the untouched
 * development database, where this league does not exist and where every measure
 * is plausible and about another world.
 *
 * Usage:
 *   npm run fixture:riparazione
 *   npm run fixture:riparazione -- --dest ~/prove/gennaio --keep-locked
 *   npm run fixture:riparazione -- --check          (read-only, after the re-import)
 *
 * It runs on plain Node through `tsx`, so it uses `node:sqlite` and not
 * better-sqlite3, which is compiled for Electron's ABI.
 */

/* ------------------------------------------------------------------ layout */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const SEASON = '2026-27'
const LEAGUE_NAME = 'Lega di gennaio'
const BUDGET = 500
const MIN_BID = 1

const SLOTS = { P: 3, D: 8, C: 8, A: 6 } as const
const ROLES = ['P', 'D', 'C', 'A'] as const
type Role = (typeof ROLES)[number]

/**
 * Ten teams, one colour each from `TEAM_COLORS` in document 7 §3, in its order.
 *
 * The initials run A · B · C · D · E · F · G · H · I · L, the Italian alphabet
 * without J and K, so a reader tells a team's position in the call order without
 * counting rows — the same trick «Prova del giro» uses. `Gambe Grosse` is mine
 * and is the seventh, which is also the name the spec's own copy examples use.
 */
const TEAMS = [
  { name: 'Astri Storti', manager: 'Ada', color: '#E89A3C' },
  { name: 'Bar dello Sport', manager: 'Bruno', color: '#6FC3EC' },
  { name: 'Cavalli Lenti', manager: 'Carla', color: '#3FAE83' },
  { name: 'Divano Dinamo', manager: 'Dario', color: '#7E9DE8' },
  { name: 'Eleven Friends', manager: 'Elsa', color: '#E8735A' },
  { name: 'Fuori Rosa', manager: 'Fausto', color: '#D48FB5' },
  { name: 'Gambe Grosse', manager: 'Edo', color: '#A9C34A' },
  { name: 'Hotel Panchina', manager: 'Ivo', color: '#B78FE0' },
  { name: 'Idea Fissa', manager: 'Lia', color: '#C79B6B' },
  { name: 'Lupi di Gennaio', manager: 'Marta', color: '#C67DBD' },
]
const MINE = 6

/**
 * The price of one slot, and the whole design of the fixture is in here.
 *
 * Team `t` pays `145 − 4t` for its first attacker, so the ten stars are
 * 145, 141, … 109: ten distinct three-digit numbers, one per team, every one of
 * them odd. Odd matters: `refundOf(145, 'half')` is `Math.round(72.5)` = 73,
 * which is the «al più vicino» of answer 4 landing on a half — the case the
 * dialog of gesto 3 shows, and the case a fixture of round numbers never
 * reaches. The five two-digit values shift by `+t`, the nineteen one-digit and
 * teen values are the same everywhere: at a 500-credit budget with 25 filled
 * slots there is no room for anything else (see the docblock).
 *
 * The sums this produces, all of them read back from the database by `verify`:
 * spent `465 + t`, credits `35 − t`, and per role for team 0
 * A 244 · C 114 · D 91 · P 16.
 */
function priceOf(t: number, role: Role, slot: number): number {
  if (role === 'A') return [145 - 4 * t, 34 + t, 29 + t, 19, 12, 5][slot]
  if (role === 'C') return [25 + t, 22 + t, 18, 16, 13, 10, 7, 3][slot]
  if (role === 'D') return [20 + t, 17, 15, 14, 11, 8, 4, 2][slot]
  return [9, 6, 1][slot]
}

/**
 * Where a player the listone has already dropped sits in the rosters.
 *
 * Hand-picked and not derived, because each position answers a different
 * question of the release screen:
 *
 *   team 0, A slot 0 → 145, the highest price of the annata, so the proposal
 *                      «non è più in Serie A» and the biggest refund coincide
 *   team 2, P slot 2 →   1, the lowest, where «metà di 1 fa 1» and the two
 *                      policies give the same number on purpose
 *   team 3, C slot 1 →  25
 *   team 5, D slot 0 →  25, the same price on another team and another role
 *   team 6, A slot 1 →  40, on my team
 *   team 6, C slot 0 →  31, my team again — two on one team, so «svincolati 2»
 *                      has a neighbour that says «svincolati 1» and one «0»
 *   team 8, A slot 2 →  37
 *
 * Seven rows over five teams. Available in the database: 2 P, 7 D, 6 C, 9 A
 * delisted in 2026-27, so the four counts are all within reach.
 */
const GONE_SLOTS: { team: number; role: Role; slot: number }[] = [
  { team: 0, role: 'A', slot: 0 },
  { team: 2, role: 'P', slot: 2 },
  { team: 3, role: 'C', slot: 1 },
  { team: 5, role: 'D', slot: 0 },
  { team: 6, role: 'A', slot: 1 },
  { team: 6, role: 'C', slot: 0 },
  { team: 8, role: 'A', slot: 2 },
]

/* -------------------------------------------------------------- arguments */

type Args = { dest: string; from: string; keepLocked: boolean; check: boolean }

function parseArgs(argv: string[]): Args {
  let dest = join(tmpdir(), 'fanta-help-riparazione')
  let from = join(homedir(), '.config', 'Fanta Help (dev)')
  let keepLocked = false
  let check = false
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dest' && argv[i + 1]) dest = expandHome(argv[(i += 1)])
    else if (argv[i] === '--from' && argv[i + 1]) from = expandHome(argv[(i += 1)])
    else if (argv[i] === '--keep-locked') keepLocked = true
    else if (argv[i] === '--check') check = true
  }
  return { dest: resolve(dest), from: resolve(from), keepLocked, check }
}

function expandHome(p: string): string {
  return p.startsWith('~') ? join(homedir(), p.slice(1)) : p
}

/* ------------------------------------------------------------------- copy */

/**
 * The WAL is not an optimisation to skip. Copying only the `.db` leaves the live
 * content behind and `node:sqlite` answers `database disk image is malformed`,
 * which reads as corruption and is not.
 */
function copyUserData(from: string, to: string): string {
  const source = join(from, 'fanta-help.db')
  if (!existsSync(source)) {
    throw new Error(`Non trovo ${source}. Passa la cartella giusta con --from.`)
  }
  if (resolve(to) === resolve(from)) {
    throw new Error('La destinazione coincide con la sorgente: rifiuto di scrivere sul database vero.')
  }
  rmSync(to, { recursive: true, force: true })
  mkdirSync(to, { recursive: true })
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${source}${suffix}`
    if (existsSync(file)) copyFileSync(file, join(to, `fanta-help.db${suffix}`))
  }
  return join(to, 'fanta-help.db')
}

/** How many journal entries the app will still have to apply to this copy. */
function pending(db: DatabaseSync): string[] {
  const last =
    db
      .prepare('select max(created_at) as n from __drizzle_migrations')
      .get<{ n: number | null }>()?.n ?? 0
  const journal = JSON.parse(readFileSync(join(ROOT, 'drizzle', 'meta', '_journal.json'), 'utf8')) as {
    entries: { when: number; tag: string }[]
  }
  return journal.entries.filter((e) => e.when > last).map((e) => e.tag)
}

/* ------------------------------------------------------------------ query */

type PlayerRow = { id: number; name: string }

function playersOf(db: DatabaseSync, role: Role, delisted: boolean, limit: number): PlayerRow[] {
  return db
    .prepare(
      `select p.id, p.name
         from player p
        where p.season_id = ? and p.role_classic = ?
          and p.delisted_at is ${delisted ? 'not null' : 'null'}
        order by coalesce(p.qt_classic_initial, -1) desc, p.source_id asc
        limit ?`,
    )
    .all<PlayerRow>(SEASON, role, limit)
}

/* ------------------------------------------------------------------- seed */

function seed(db: DatabaseSync, keepLocked: boolean): { leagueId: number; unlocked: string[] } {
  const now = Date.now()
  const unlocked: string[] = []

  db.exec('begin')
  try {
    // Invariant 17 filters by season, not by league: one other 2026-27 annata in
    // `auction` or `review` refuses the January listone to every league of the
    // season, naming a league that has nothing to do with the one being
    // repaired. In a copy that is a status column to move, not a rule to bend.
    if (!keepLocked) {
      for (const l of db
        .prepare(`select id, name from league where season_id = ? and status in ('auction','review')`)
        .all<{ id: number; name: string }>(SEASON)) {
        db.prepare('update league set status = ?, updated_at = ? where id = ?').run('closed', now, l.id)
        unlocked.push(l.name)
      }
    }

    const leagueUuid = randomUUID()
    const leagueId = Number(
      db
        .prepare(
          `insert into league
             (uuid, name, season_id, mode, auction_format, budget, min_bid, defense_modifier,
              scoring_weights, instance_role, status, current_turn_team_id, created_at, updated_at)
           values (?, ?, ?, 'classic', 'call', ?, ?, 0, null, 'admin', 'review', null, ?, ?)`,
        )
        .run(leagueUuid, LEAGUE_NAME, SEASON, BUDGET, MIN_BID, now, now).lastInsertRowid,
    )
    for (const role of ROLES) {
      db.prepare('insert into league_slot (league_id, role_code, slots) values (?, ?, ?)').run(
        leagueId,
        role,
        SLOTS[role],
      )
    }

    const teams = TEAMS.map((t, i) => {
      const uuid = randomUUID()
      const id = Number(
        db
          .prepare(
            `insert into fanta_team (uuid, league_id, name, manager, is_mine, order_index, color)
             values (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(uuid, leagueId, t.name, t.manager, i === MINE ? 1 : 0, i, t.color).lastInsertRowid,
      )
      return { id, uuid, name: t.name, manager: t.manager, orderIndex: i }
    })

    // Two pools per role: the ones the listone has already dropped, which the
    // release board must propose, and the live ones that fill everything else.
    const gone: Record<Role, PlayerRow[]> = { P: [], D: [], C: [], A: [] }
    const alive: Record<Role, PlayerRow[]> = { P: [], D: [], C: [], A: [] }
    for (const role of ROLES) {
      const wantGone = GONE_SLOTS.filter((g) => g.role === role).length
      const wantAlive = SLOTS[role] * TEAMS.length - wantGone
      gone[role] = playersOf(db, role, true, wantGone)
      alive[role] = playersOf(db, role, false, wantAlive)
      if (gone[role].length < wantGone) {
        throw new Error(
          `Solo ${gone[role].length} ${role} fuori dal listone ${SEASON}: ne servono ${wantGone}. ` +
            'Il fissato ha bisogno di giocatori con delisted_at in rosa: senza, la schermata degli svincoli non propone niente.',
        )
      }
      if (alive[role].length < wantAlive) {
        throw new Error(`Solo ${alive[role].length} ${role} vivi nel listone ${SEASON}: ne servono ${wantAlive}.`)
      }
    }

    const forced = new Map<string, PlayerRow>()
    for (const [i, g] of GONE_SLOTS.entries()) {
      const used = GONE_SLOTS.slice(0, i).filter((x) => x.role === g.role).length
      forced.set(`${g.team}:${g.role}:${g.slot}`, gone[g.role][used])
    }

    const cursor: Record<Role, number> = { P: 0, D: 0, C: 0, A: 0 }
    let sequence = 0
    for (const role of ROLES) {
      for (let slot = 0; slot < SLOTS[role]; slot += 1) {
        for (let t = 0; t < TEAMS.length; t += 1) {
          const player = forced.get(`${t}:${role}:${slot}`) ?? alive[role][cursor[role]++]
          sequence += 1
          db.prepare(
            `insert into purchase
               (uuid, league_id, fanta_team_id, player_id, price, slot_role, sequence, created_at, updated_at)
             values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            randomUUID(),
            leagueId,
            teams[t].id,
            player.id,
            priceOf(t, role, slot),
            role,
            sequence,
            now,
            now,
          )
        }
      }
    }

    /* -- the crystallised version, with the production canonical form and hash */

    const content: SnapshotContent = {
      league: {
        uuid: leagueUuid,
        name: LEAGUE_NAME,
        seasonId: SEASON,
        mode: 'classic',
        auctionFormat: 'call',
        budget: BUDGET,
        minBid: MIN_BID,
        defenseModifier: false,
        slots: { ...SLOTS },
      },
      teams: teams.map((t) => ({
        uuid: t.uuid,
        name: t.name,
        manager: t.manager,
        orderIndex: t.orderIndex,
      })),
      // The same seven columns `buildContent` selects, in the same order, with
      // the same LEFT JOIN on the club — left and not inner, because with the
      // foreign keys off a broken club reference would make the purchase
      // disappear from the snapshot instead of arriving with `playerTeam` null.
      purchases: db
        .prepare(
          `select pu.uuid as uuid, ft.uuid as teamUuid, pl.identity_key as playerIdentityKey,
                  pl.name as playerName, sat.name as playerTeam, pu.price as price,
                  pu.slot_role as slotRole
             from purchase pu
             join fanta_team ft on ft.id = pu.fanta_team_id
             join player pl on pl.id = pu.player_id
             left join serie_a_team sat on sat.id = pl.serie_a_team_id
            where pu.league_id = ?
            order by pu.sequence asc`,
        )
        .all<SnapshotContent['purchases'][number]>(leagueId),
    }

    const hash = hashOf(content, (canonical) =>
      createHash('sha256').update(canonical, 'utf8').digest('hex'),
    )
    const instance = db
      .prepare('select uuid, label from app_instance where id = 1')
      .get<{ uuid: string; label: string | null }>()
    const snapshotUuid = randomUUID()
    const file: SnapshotFile = {
      format: SNAPSHOT_FORMAT,
      formatVersion: SNAPSHOT_FORMAT_VERSION,
      producedBy: {
        instanceUuid: instance?.uuid ?? randomUUID(),
        label: instance?.label ?? null,
        role: 'admin',
      },
      snapshot: { uuid: snapshotUuid, version: 1, createdAt: now, contentHash: hash },
      ...content,
    }
    // The production schema, not a hand check: a shape this rejects is a shape
    // the app would reject when it reads the version back.
    snapshotFileSchema.parse(file)

    db.prepare(
      `insert into league_snapshot
         (uuid, league_id, version, content, content_hash, produced_by, produced_role, note, created_at)
       values (?, ?, 1, ?, ?, ?, 'admin', null, ?)`,
    ).run(
      snapshotUuid,
      leagueId,
      JSON.stringify(file),
      hash,
      file.producedBy.label ?? file.producedBy.instanceUuid,
      now,
    )
    // What `crystallise` does last: the annata is closed by the version, not
    // before it.
    db.prepare('update league set status = ?, updated_at = ? where id = ?').run('closed', now, leagueId)

    db.exec('commit')
    return { leagueId, unlocked }
  } catch (e) {
    db.exec('rollback')
    throw e
  }
}

/* ----------------------------------------------------------------- verify */

type TeamLine = { orderIndex: number; name: string; buys: number; spent: number; distinct: number }

type Report = {
  teams: TeamLine[]
  buys: number
  distinctPrices: number
  max: number
  goneInRoster: number
  integrity: string
  orphans: number
  hash: string
}

/**
 * Everything read back from the database, and every claim of the docblock
 * refused if it does not hold.
 *
 * The refusals are the point. A fixture script that only printed numbers would
 * print them just as happily with the design broken — all prices at 1, no
 * delisted player in any roster — and those are exactly the two ways the
 * existing leagues are useless. Here the script stops.
 */
function verify(db: DatabaseSync, leagueId: number): Report {
  const teams = db
    .prepare(
      `select ft.order_index as orderIndex, ft.name as name, count(*) as buys,
              sum(pu.price) as spent, count(distinct pu.price) as distinct_
         from purchase pu join fanta_team ft on ft.id = pu.fanta_team_id
        where pu.league_id = ?
        group by ft.id
        order by ft.order_index`,
    )
    .all<{ orderIndex: number; name: string; buys: number; spent: number; distinct_: number }>(leagueId)
    .map((r) => ({ orderIndex: r.orderIndex, name: r.name, buys: r.buys, spent: r.spent, distinct: r.distinct_ }))

  if (teams.length !== TEAMS.length) {
    throw new Error(`${teams.length} squadre invece di ${TEAMS.length}: la board non cede alla lista di ripiego sotto le dieci.`)
  }

  /*
    I prezzi prima delle rose, e l'ordine è deliberato.

    «Ogni prezzo vale 1» rompe tutte e cinque le condizioni insieme, e quella che
    parla è la prima che si controlla. Il rifiuto utile è quello sulle due
    politiche — è la malattia di «Prova del giro», ed è la ragione per cui questo
    fissato esiste — mentre «due righe con la stessa cifra» descrive lo stesso
    guasto da più lontano. Messo dopo, il primo non scatterebbe mai: venticinque
    prezzi distinti hanno per forza un massimo ≥ 24, e `refundOf(24, …)` dà 24 e
    12. Sarebbe la guardia irraggiungibile per costruzione del `CLAUDE.md`.
  */
  const prices = db
    .prepare('select price from purchase where league_id = ?')
    .all<{ price: number }>(leagueId)
    .map((r) => r.price)
  const max = Math.max(...prices)
  if (refundOf(max, 'all') === refundOf(max, 'half')) {
    throw new Error(
      `refundOf(${max}, 'all') e refundOf(${max}, 'half') danno lo stesso numero: ` +
        'uno scambio fra le due politiche sarebbe invisibile, ed è la cifra che il dialogo del gesto 3 mostra come esempio.',
    )
  }
  if (max % 2 === 0) {
    throw new Error(
      `Il prezzo più alto è ${max}, pari: metà di un numero pari è una divisione esatta, e ` +
        "l'arrotondamento «al più vicino» della risposta 4 non si vede su nessuna schermata.",
    )
  }
  if (!prices.some((p) => p >= 100)) throw new Error('Nessun prezzo a tre cifre: le larghezze delle colonne non sono osservabili.')
  if (!prices.some((p) => p >= 10 && p < 100)) throw new Error('Nessun prezzo a due cifre.')

  const slotsTotal = ROLES.reduce((n, r) => n + SLOTS[r], 0)
  for (const t of teams) {
    if (t.buys !== slotsTotal) throw new Error(`${t.name} ha ${t.buys} acquisti invece di ${slotsTotal}: la rosa non è piena.`)
    if (t.distinct !== t.buys) {
      throw new Error(
        `${t.name} ha ${t.distinct} prezzi distinti su ${t.buys}: due righe con la stessa cifra e uno scambio fra loro è invisibile.`,
      )
    }
    if (t.spent > BUDGET) throw new Error(`${t.name} ha speso ${t.spent} su un budget di ${BUDGET}.`)
  }

  const goneInRoster =
    db
      .prepare(
        `select count(*) as n from purchase pu join player pl on pl.id = pu.player_id
          where pu.league_id = ? and pl.delisted_at is not null`,
      )
      .get<{ n: number }>(leagueId)?.n ?? 0
  if (goneInRoster === 0) {
    throw new Error('Nessun giocatore in rosa è fuori dal listone: la schermata degli svincoli non propone niente.')
  }

  // The stored file re-hashed. If this disagrees, what was written is not what
  // the app will read back.
  const stored = db
    .prepare('select content, content_hash as hash from league_snapshot where league_id = ? and version = 1')
    .get<{ content: string; hash: string }>(leagueId)
  if (!stored) throw new Error("L'annata non ha la versione 1: senza, l'invariante 22 non lascia aprire la riparazione.")
  const parsed = snapshotFileSchema.parse(JSON.parse(stored.content))
  const again = hashOf(
    { league: parsed.league, teams: parsed.teams, purchases: parsed.purchases },
    (canonical) => createHash('sha256').update(canonical, 'utf8').digest('hex'),
  )
  if (again !== stored.hash) throw new Error(`L'impronta salvata è ${stored.hash} e il contenuto salvato dà ${again}.`)

  return {
    teams,
    buys: prices.length,
    distinctPrices: new Set(prices).size,
    max,
    goneInRoster,
    integrity: db.prepare('pragma integrity_check').get<{ integrity_check: string }>()?.integrity_check ?? '?',
    orphans: db.prepare('pragma foreign_key_check').all().length,
    hash: stored.hash,
  }
}

/* ------------------------------------------------------------------ check */

/**
 * Read-only, for after the re-import of the January listone.
 *
 * Nothing in Vitest can look at this: the guardrail keeps the database out of
 * the tests. So the two questions the spec §13 asks by hand are asked here.
 */
function check(db: DatabaseSync): void {
  const hasArrived = db
    .prepare("select count(*) as n from pragma_table_info('player') where name = 'arrived_at'")
    .get<{ n: number }>()?.n
  const players = db
    .prepare(
      `select count(*) as total,
              sum(case when delisted_at is null then 1 else 0 end) as alive,
              sum(case when delisted_at is not null then 1 else 0 end) as gone
         from player where season_id = ?`,
    )
    .get<{ total: number; alive: number; gone: number }>(SEASON)
  const league = db
    .prepare('select id from league where name = ? and season_id = ?')
    .get<{ id: number }>(LEAGUE_NAME, SEASON)
  if (!league) throw new Error(`In questa copia non c'è nessuna «${LEAGUE_NAME}»: lancia lo script senza --check, prima.`)
  const goneInRoster =
    db
      .prepare(
        `select count(*) as n from purchase pu join player pl on pl.id = pu.player_id
          where pu.league_id = ? and pl.delisted_at is not null`,
      )
      .get<{ n: number }>(league.id)?.n ?? 0

  console.log(`\nListone ${SEASON}: ${players?.total} righe, ${players?.alive} vive, ${players?.gone} fuori`)
  if (!hasArrived) {
    console.log('  arrived_at: la colonna non c\'è ancora — la 0005 la applica l\'app al primo avvio')
  } else {
    const arrivals =
      db
        .prepare('select count(*) as n from player where season_id = ? and arrived_at > 0')
        .get<{ n: number }>(SEASON)?.n ?? 0
    console.log(`  arrivi (arrived_at > 0): ${arrivals}`)
    if (arrivals === 0) {
      console.log(
        '  ZERO. Se il listone di gennaio è stato importato, due cause possibili: la colonna non è\n' +
          '  ancora scritta da nessuna parte, oppure è il difetto del §4 — `arrivedAt` messo nei soli\n' +
          '  `values` lascia fuori i rientrati, e su questo listone i rientrati sono tutti.',
      )
    }
  }
  console.log(`  in rosa e fuori dal listone: ${goneInRoster}`)
}

/* ------------------------------------------------------------------- main */

function main(): void {
  const { dest, from, keepLocked, check: checkOnly } = parseArgs(process.argv.slice(2))
  // The name is not a typo: the app appends ' (dev)' to whatever
  // --user-data-dir says, so this is the folder it will actually open.
  const userData = `${dest} (dev)`

  if (checkOnly) {
    const db = new DatabaseSync(join(userData, 'fanta-help.db'), { readOnly: true })
    try {
      check(db)
    } finally {
      db.close()
    }
    console.log('')
    return
  }

  const dbPath = copyUserData(from, userData)
  const db = new DatabaseSync(dbPath)
  db.exec('pragma journal_mode = WAL')
  db.exec('pragma foreign_keys = ON')
  db.exec('pragma wal_checkpoint(TRUNCATE)')

  if (!db.prepare('select id from season where id = ?').get(SEASON)) {
    db.close()
    throw new Error(`Il listone ${SEASON} non è installato in ${from}.`)
  }

  let report: Report
  let leagueId: number
  let unlocked: string[]
  let queued: string[]
  try {
    const seeded = seed(db, keepLocked)
    leagueId = seeded.leagueId
    unlocked = seeded.unlocked
    report = verify(db, leagueId)
    queued = pending(db)
  } finally {
    db.close()
  }

  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

  console.log(`\nScritto in ${userData}`)
  console.log(`\nLega «${LEAGUE_NAME}» — ${SEASON}, closed, versione 1 cristallizzata (id ${leagueId})`)
  for (const t of report.teams) {
    console.log(
      `  ${t.orderIndex}  ${t.name.padEnd(16)} ${t.buys} acquisti · spesi ${t.spent} · in mano ${BUDGET - t.spent} · prezzi distinti ${t.distinct}`,
    )
  }
  console.log(`\n  acquisti ${report.buys}, prezzi distinti ${report.distinctPrices}, il più alto ${report.max}`)
  console.log(
    `  metà di ${report.max} fa ${refundOf(report.max, 'half')}, tutto fa ${refundOf(report.max, 'all')}`,
  )
  console.log(`  ${plural(report.goneInRoster, 'giocatore in rosa è', 'giocatori in rosa sono')} fuori dal listone`)
  console.log(`  impronta ${report.hash}`)
  console.log(`\n  integrity_check ${report.integrity}, righe orfane ${report.orphans}`)
  if (unlocked.length) {
    console.log(
      `\n  Portate a «closed» nella copia, per sbloccare l'import del listone:\n    ${unlocked.join(', ')}\n` +
        "  Nella copia e non nel database vero. Con --keep-locked restano dov'erano e l'import\n" +
        '  risponde DATASET_LOCKED nominandole, che è il rifiuto del gesto 1.',
    )
  }
  if (queued.length) console.log(`\n  Migrazioni che l'app applicherà al primo avvio: ${queued.join(', ')}`)

  console.log(`\nPer aprirla — «run.sh dev» e «npm run dev» NON la vedono: non prendono`)
  console.log(`--user-data-dir e aprono ~/.config/Fanta Help (dev), dove questa lega`)
  console.log(`non esiste. Copia queste due righe:\n`)
  console.log(`  npm run build`)
  console.log(
    `  env -u ELECTRON_RUN_AS_NODE node_modules/electron/dist/$(cat node_modules/electron/path.txt) . \\\n    --user-data-dir="${dest}" --remote-debugging-port=9222`,
  )
  console.log(
    `\n  --user-data-dir vuole «${dest}», senza il « (dev)»: il suffisso lo aggiunge\n` +
      `  il main. Passando «${userData}» l'app apre un database nuovo e vuoto, la Home\n` +
      `  è vuota, e sembra che la copia non sia riuscita.`,
  )
  console.log(
    `\nGli arrivi non ci sono ancora, ed è voluto: nascono da un gesto, non da una INSERT.\n` +
      `Nell'app aperta sulla copia — Impostazioni → Dati → importa un listone, scegli\n` +
      `  tools/dataset/input/Quotazioni_Fantacalcio_Stagione_2026_27.xlsx\n` +
      `e conferma la stagione ${SEASON}. Misurato su questa copia: 0 aggiunti, 24 rientrati,\n` +
      `31 usciti, di cui 14 in rosa. Poi:\n\n  npm run fixture:riparazione -- --check\n`,
  )
}

// Confronto di URL risolti, non `endsWith` su una stringa: un file che finisce
// per 'riparazione.ts' non è per forza questo.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (e) {
    console.error(`\n${e instanceof Error ? e.message : String(e)}\n`)
    process.exitCode = 1
  }
}
```

- [ ] **Passo 3: lo script npm, che evita `npx`**

`npx tsx tools/fixtures/riparazione.ts` con tsx assente **non fallisce**: scarica un pacchetto qualsiasi da internet e lo esegue, e l'errore che ne esce parla d'altro. Lo script di `package.json` passa dal binario locale o non parte.

In `package.json`, dentro `"scripts"`, subito **sotto** la riga 28 (`"fixture:multi-annata"`):

```json
    "fixture:riparazione": "tsx tools/fixtures/riparazione.ts",
```

- [ ] **Passo 4: typecheck e lint**

```bash
npm run typecheck && npm run lint
```

Devono passare tutti e due, senza avvisi (`--max-warnings 0`). Se il typecheck si lamenta di `node:sqlite`, il file `tools/fixtures/node-sqlite.d.ts` non c'è o è stato spostato fuori da `tools/`; se si lamenta di `refundOf`, il Task 1 non è atterrato.

- [ ] **Passo 5: il verso che funziona**

```bash
npm run fixture:riparazione
```

Deve stampare esattamente questo, tranne l'impronta — che cambia a ogni esecuzione, perché gli `uuid` sono casuali, e **per questo il valore dell'impronta non è una specifica**: quello che si verifica è che il contenuto salvato la riproduca, e lo fa `verify` da solo:

```
Scritto in /tmp/fanta-help-riparazione (dev)

Lega «Lega di gennaio» — 2026-27, closed, versione 1 cristallizzata (id 5)
  0  Astri Storti     25 acquisti · spesi 465 · in mano 35 · prezzi distinti 25
  1  Bar dello Sport  25 acquisti · spesi 466 · in mano 34 · prezzi distinti 25
  2  Cavalli Lenti    25 acquisti · spesi 467 · in mano 33 · prezzi distinti 25
  3  Divano Dinamo    25 acquisti · spesi 468 · in mano 32 · prezzi distinti 25
  4  Eleven Friends   25 acquisti · spesi 469 · in mano 31 · prezzi distinti 25
  5  Fuori Rosa       25 acquisti · spesi 470 · in mano 30 · prezzi distinti 25
  6  Gambe Grosse     25 acquisti · spesi 471 · in mano 29 · prezzi distinti 25
  7  Hotel Panchina   25 acquisti · spesi 472 · in mano 28 · prezzi distinti 25
  8  Idea Fissa       25 acquisti · spesi 473 · in mano 27 · prezzi distinti 25
  9  Lupi di Gennaio  25 acquisti · spesi 474 · in mano 26 · prezzi distinti 25

  acquisti 250, prezzi distinti 53, il più alto 145
  metà di 145 fa 73, tutto fa 145
  7 giocatori in rosa sono fuori dal listone
  impronta sha256:…

  integrity_check ok, righe orfane 0

  Portate a «closed» nella copia, per sbloccare l'import del listone:
    Prova del giro
  …

  Migrazioni che l'app applicherà al primo avvio: 0004_league_series
```

Cinque cose da guardare, e sono le cinque ragioni per cui questo fissato esiste:

| | valore | perché conta |
|---|---|---|
| squadre | **10** | la board cede alla lista di ripiego su una soglia **per squadra**, e sotto le dieci quella lista non si può guardare |
| acquisti | **250** | rose piene: `callRound` dà `current: null` ovunque, e il buco che si apre svincolando è l'unico buco |
| prezzi distinti dentro ogni squadra | **25 su 25** | uno scambio fra due righe della stessa rosa è visibile |
| il più alto | **145**, unico e dispari | `metà di 145 fa 73` — `Math.round(72.5)`, cioè l'arrotondamento «al più vicino» della risposta 4 che atterra su un mezzo. È la cifra che il dialogo del gesto 3 mostra come esempio |
| in rosa e fuori dal listone | **7** su sei squadre | la schermata degli svincoli ha qualcosa da proporre, e «Gambe Grosse» ne ha **due**, così accanto a «svincolati 2» ci sono cinque «1» e quattro «0» |

L'ultima riga dirà **`0004_league_series, 0005_repair_window`** appena la `0005` è nel journal, cioè dopo il task della migrazione. Se dice solo la `0004`, quel task non è atterrato — non è un guasto di questo script.

- [ ] **Passo 6: i tre versi rotti, che sono la vera prova**

Uno script che stampa numeri li stamperebbe identici col fissato rotto. Qui i numeri non si stampano e basta: `verify` li rilegge dal database e **rifiuta**. Tre mutazioni, tre messaggi diversi, tutte e tre misurate.

**A · «Prova del giro», cioè ogni prezzo a 1.** Sostituisci il corpo di `priceOf` con quattro liste di `1`:

```bash
cp tools/fixtures/riparazione.ts /tmp/riparazione.bak
python3 - <<'EOF'
p = 'tools/fixtures/riparazione.ts'; s = open(p).read()
pairs = [
  ("  if (role === 'A') return [145 - 4 * t, 34 + t, 29 + t, 19, 12, 5][slot]",
   "  if (role === 'A') return [1, 1, 1, 1, 1, 1][slot]"),
  ("  if (role === 'C') return [25 + t, 22 + t, 18, 16, 13, 10, 7, 3][slot]",
   "  if (role === 'C') return [1, 1, 1, 1, 1, 1, 1, 1][slot]"),
  ("  if (role === 'D') return [20 + t, 17, 15, 14, 11, 8, 4, 2][slot]",
   "  if (role === 'D') return [1, 1, 1, 1, 1, 1, 1, 1][slot]"),
  ("  return [9, 6, 1][slot]", "  return [1, 1, 1][slot]"),
]
for old, new in pairs:
    assert s.count(old) == 1, old
    s = s.replace(old, new)
open(p, 'w').write(s)
EOF
npm run fixture:riparazione -- --dest /tmp/fh-a
cp /tmp/riparazione.bak tools/fixtures/riparazione.ts
```

Deve morire con, alla lettera:

```
refundOf(1, 'all') e refundOf(1, 'half') danno lo stesso numero: uno scambio fra le due politiche
sarebbe invisibile, ed è la cifra che il dialogo del gesto 3 mostra come esempio.
```

Non con «prezzi distinti», che descrive lo stesso guasto da più lontano: se parla quello, l'ordine dei controlli dentro `verify` è stato cambiato e la guardia sulle due politiche è diventata **irraggiungibile per costruzione** — venticinque prezzi distinti hanno per forza un massimo ≥ 24, e `refundOf(24, …)` dà 24 e 12.

**B · il massimo pari.** Una cifra sola:

```bash
python3 -c "
p='tools/fixtures/riparazione.ts'; s=open(p).read()
o='return [145 - 4 * t, 34 + t, 29 + t, 19, 12, 5][slot]'
assert s.count(o)==1
open(p,'w').write(s.replace(o,'return [146 - 4 * t, 34 + t, 29 + t, 19, 12, 5][slot]'))
"
npm run fixture:riparazione -- --dest /tmp/fh-b
cp /tmp/riparazione.bak tools/fixtures/riparazione.ts
```

```
Il prezzo più alto è 146, pari: metà di un numero pari è una divisione esatta, e l'arrotondamento
«al più vicino» della risposta 4 non si vede su nessuna schermata.
```

**C · nessun delistato in rosa.** Svuota `GONE_SLOTS` commentandone le sette righe, rilancia, e deve dire:

```
Nessun giocatore in rosa è fuori dal listone: la schermata degli svincoli non propone niente.
```

Poi **rimetti il file** e cancella le copie rotte. `git status` deve tornare a nominare solo i due file di questo task:

```bash
cp /tmp/riparazione.bak tools/fixtures/riparazione.ts
rm -rf "/tmp/fh-a (dev)" "/tmp/fh-b (dev)" "/tmp/fh-c (dev)"
git status --short
```

Non usare `perl -0pi -e 's///'` per mutare: senza `/g` colpisce la **prima** occorrenza, che in questo file è quasi sempre dentro un commento — i docblock citano i valori che spiegano, e `145` compare tre volte in prosa prima di comparire nel codice. La mutazione non avverrebbe, lo script passerebbe, e sembrerebbe una guardia inerte.

- [ ] **Passo 7: aprire l'app sulla copia e guardarla**

È la riga che lo script ha appena stampato, e si esegue **quella** — non `run.sh dev`, che non prende `--user-data-dir` e aprirebbe il database di sviluppo vero:

```bash
npm run build
env -u ELECTRON_RUN_AS_NODE node_modules/electron/dist/$(cat node_modules/electron/path.txt) . \
  --user-data-dir="/tmp/fanta-help-riparazione" --remote-debugging-port=9222
```

Cosa deve comparire: nella Home **cinque** leghe, e la nuova è «Lega di gennaio», `chiusa`. Aprendola, dieci squadre con venticinque giocatori a testa, i crediti residui che vanno da 35 a 26 scendendo lungo l'elenco, e il resoconto con **una** versione. «Prova del giro» risulta `chiusa` anche lei: è lo sblocco della stagione, nella copia e non nel database vero.

Se invece la Home mostra **le quattro leghe di sempre** e nessuna «Lega di gennaio», l'app è partita sul database di sviluppo: hai lanciato `run.sh dev` o hai dimenticato `--user-data-dir`. Se è **vuota**, la copia è finita nella cartella sbagliata — `--user-data-dir` vuole il percorso **senza** ` (dev)`, che il main aggiunge da sé. Guardare quale delle due è, prima di guardare qualunque altra cosa.

Chiudi per PID esplicito, letto e stampato prima. Mai `pkill -f` né `pgrep -f … | while read p; do kill $p; done`: il pattern combacia con la shell che lo esegue, l'uscita è 144 e i passi dopo non girano.

- [ ] **Passo 8: gli arrivi, che sono un gesto e non una INSERT**

La popolazione (c) — chi nel listone di gennaio c'è e in quello di prima non c'era — **non si semina scrivendo righe**. La `0005` riempie `arrived_at` a `0` su tutte le righe esistenti, quindi subito dopo la migrazione «nuovo a gennaio» è l'insieme vuoto: i valori diversi da zero li dà un **reimport**, che è lo stesso gesto per cui quella colonna esiste.

Con l'app aperta sulla copia: **Impostazioni → Dati → «Importa un listone XLSX»**, scegli

```
tools/dataset/input/Quotazioni_Fantacalcio_Stagione_2026_27.xlsx
```

e conferma la stagione `2026-27`. È l'**altro** listone 2026-27 — quello da 524 giocatori — mentre il database porta l'unione dei due. Le due cartelle hanno gli stessi otto nomi di file e sei file su otto sono identici: le due che differiscono sono proprio le 2026-27, quindi scegliere la cartella sbagliata qui dà numeri veri e riferiti a un'altra domanda.

Misurato sulla copia, con l'anteprima che l'app mostra prima di confermare:

| | |
|---|---|
| aggiunti | **0** |
| rientrati (`restoring`) | **24** |
| in uscita (`leaving`) | **31**, di cui **14 in rosa** |

Poi, con l'app **chiusa**:

```bash
npm run fixture:riparazione -- --check
```

Deve dire `555 righe, 524 vive, 31 fuori`, `arrivi (arrived_at > 0): 24`, `in rosa e fuori dal listone: 14`.

E qui c'è la prova che vale più di tutte le altre, perché nessun test può farla. **`aggiunti` è zero**: su questo listone i «nuovi» sono **tutti** rientrati. Quindi se `arrivedAt` è stato messo nei soli `values` dell'upsert — la forma che sembra giusta e che il §4 della spec smonta — i rientrati prendono il ramo del `DO UPDATE`, conservano lo `0` della migrazione, e `--check` stampa **`arrivi: 0`** mentre l'anteprima ne ha appena elencati ventiquattro. Lo script lo dice a voce:

```
  ZERO. Se il listone di gennaio è stato importato, due cause possibili: la colonna non è
  ancora scritta da nessuna parte, oppure è il difetto del §4 — `arrivedAt` messo nei soli
  `values` lascia fuori i rientrati, e su questo listone i rientrati sono tutti.
```

Il verso opposto, «su due reimport di fila», è il secondo import: rifallo scegliendo `fanta-help-dati/Quotazioni_Fantacalcio_Stagione_2026_27.xlsx` (quello da 531) e `--check` deve dire **55** arrivi — i 24 di prima più i 31 che rientrano adesso — e **non** 555. Cinquecentocinquantacinque vorrebbe dire che `arrivedAt` è finito dentro l'oggetto `columns`, che è insieme i valori da inserire **e** il `set` dell'`onConflictDoUpdate`: «chi è nuovo a gennaio» sarebbe diventato «tutti».

Se `--check` dice che `arrived_at` non c'è, la `0005` non è ancora atterrata: rifai questo passo dopo il task della migrazione.

- [ ] **Passo 9: la controprova dell'impronta, su una copia a parte**

La `select` che raccoglie il contenuto dello snapshot è l'unica cosa che questo script riscrive invece di riusare. Se non combacia con `buildContent` non fallisce niente: `contentHash` ha **una sola chiamata in produzione** e nessuno la ricontrolla mai. La controprova è il gesto vero.

Su una copia **diversa**, perché il fissato deve restare con una versione sola — il gesto 10 della spec vuole che la seconda nasca dalla riparazione:

```bash
npm run fixture:riparazione -- --dest /tmp/fh-impronta
```

Apri l'app su quella, vai al resoconto di «Lega di gennaio», premi **«Riapri per modifiche»** e poi **«Cristallizza»** senza toccare nient'altro. Nasce la versione 2, e la sua impronta deve essere **identica** a quella della versione 1: il contenuto non è cambiato, e `canonicalize` ordina per `uuid`, quindi due impronte diverse vogliono dire che questa `select` e `buildContent` non guardano le stesse colonne.

Fallo **prima** di aprire qualunque finestra di riparazione: l'invariante 32 rifiuta `snapshot.create` finché la finestra non è `done`, e il rifiuto arriverebbe prima del confronto.

```bash
rm -rf "/tmp/fh-impronta (dev)"
```

- [ ] **Passo 10: commit, in due comandi separati**

Due e non uno: se il permesso viene negato non è stato eseguito niente, nemmeno le parti prima della `&&`, e un `add && commit` negato lascia l'indice intatto mentre il commit successivo prende quello vecchio.

```bash
git add tools/fixtures/riparazione.ts package.json
```

```bash
git commit -m "$(cat <<'EOF'
Nessuna delle due leghe candidate regge, quindi la fase non si poteva guardare

«Prova del giro» ha dodici squadre e trentaquattro acquisti tutti da un credito,
ed e' in asta senza nessuna versione cristallizzata: l'invariante 22 non ci lascia
aprire niente, e «meta' di 1 fa 1» non mostra ne' l'arrotondamento ne' la
larghezza di una colonna. «Fanta fotta» ha lo stato giusto e tre squadre con un
acquisto solo. Lo script costruisce l'annata che manca, in una copia di userData:
dieci squadre, rose piene, duecentocinquanta acquisti, venticinque prezzi distinti
dentro ogni squadra, il piu' alto centoquarantacinque e dispari, e sette giocatori
in rosa che il listone ha gia' lasciato fuori.

I conteggi non li stampa e basta: li rilegge dal database e rifiuta. Con ogni
prezzo a uno dice che le due politiche di rimborso darebbero lo stesso numero, col
massimo pari che l'arrotondamento non si vedrebbe, senza delistati che la
schermata degli svincoli non avrebbe niente da proporre. Provate tutte e tre.

La versione cristallizzata non e' inventata: la forma canonica e l'impronta escono
da canonicalize e hashOf, il file passa dallo schema zod vero, e il contenuto
salvato viene riletto e riasciato. Nessuna migrazione applicata a mano — il
migratore guarda solo il timestamp dell'ultima riga, e il database di sviluppo e'
fermo alla 0003: una riga scritta per la 0005 farebbe saltare la 0004 per sempre.

Gli arrivi non ci sono, ed e' voluto: nascono da un reimport, non da una INSERT.
Lo script stampa il gesto e «--check» ne misura l'esito, che e' l'unico modo di
guardare arrived_at con il guardrail che tiene il database fuori dai test.

Release: patch
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Il servizio della finestra: apre, cambia le regole, annulla, chiude

La riparazione di gennaio è una riga figlia dell'annata con tre fasi sue, e questo task
scrive la metà che la governa: aprirla, cambiarne le regole finché nessuno ha svincolato,
annullarla se non ha prodotto niente, chiudere gli svincoli, chiuderla. L'altra metà — la
lavagna degli svincoli, `repair.release`, `repair.undoRelease` — arriva col Task 6 e si
appoggia a quello che qui viene esposto.

Il punto delicato non è nessuna delle sei funzioni: è **l'apertura**. La spec §1 ha
misurato che la porta era già aperta — `snapshot.reopen` porta `closed → review` e in
`review` le scritture su `purchase` sono già ammesse — quindi aprire la finestra su
un'annata cristallizzata vuol dire fare, nella stessa transazione, quello che «Riapri per
modifiche» fa da solo. Scriverlo una seconda volta sarebbe la maniera più facile di
perdere una riga di registro: la riga `league.reopen` è ciò che dice *quando* gli
acquisti sono tornati scrivibili, e l'invariante 13 la pretende. Per questo il Passo 6
estrae da `reopen` la sua scrittura e la fa chiamare a tutti e due, invece di copiarla.

Il secondo punto è più piccolo e si vede solo dal di fuori: **`league.list` guadagna
`repairPhase`**. La finestra vive dentro `review`, quindi per tutta la riparazione
`league.status` dice `review` e la riga di stato della Home direbbe «in revisione» dal
primo svincolo all'ultimo acquisto — una cosa vera e inutile. Il campo nasce qui e non
nella schermata che lo stampa, perché è il servizio a saperlo.

**File:**
- Crea: `src/main/services/repair.ts`
- Modifica: `src/shared/errors.ts` — l'aiutante `releases(n)` subito dopo `pairings` (oggi
  chiude alla riga 193) e prima di `export const errorMessages` (oggi riga 195); i sette
  codici in fondo a `errorMessages`, subito prima del `} as const` che oggi sta alla riga
  497. **I due numeri di riga sono di oggi e il Task 2 ha già scritto dentro
  `errorMessages`**, quindi il `} as const` si è spostato più in basso: cercalo, non
  contarlo.
- Modifica: `src/shared/contracts.ts:3` (l'import da `./domain`), `:396` (le due costanti
  zod, subito dopo `INSTANCE_ROLE`), `:437-454` (il campo nuovo di `leagueSummary`),
  `:852` (lo schema `repairWindow`, subito dopo `snapshotDetail`), `:1511-1513` (i sei
  canali, fra la graffa che chiude `'snapshot.import'` e il commento
  `/* i confronti fra annate — spec §7 */`, che sta alla **1513**)
- Modifica: `src/shared/types.ts:74` (in fondo al file)
- Modifica: `src/main/services/league.ts:4-12` (il blocco di import da `@shared/domain`),
  `:16` (il blocco di import da `../db/schema`), `:153-181` (dentro `listLeagues`: una
  quarta mappa e un campo nel `map` finale)
- Modifica: `src/main/services/snapshot.ts:16-25` (il blocco di import da `../db/schema`),
  `:37` (accanto a `type Reader`), `:217` (l'invariante 32, accanto ai due controlli che
  ci sono già), `:298-330` (`reopen` si spacca in due, e la metà che scrive diventa
  esportata)
- Modifica: `src/main/ipc/handlers.ts:48` (l'import, dopo il blocco che chiude con
  `} from '../services/series'`), `:298` (le sei registrazioni, dopo `'snapshot.import'` e
  prima di `'series.spending'`)
- Modifica: `src/shared/errors.test.ts:3` (l'import) e in fondo al file (i tre gruppi che
  contano fino a zero e a uno)
- Test: `src/shared/errors.test.ts` (Vitest, +7) · `src/main/ipc/coverage.test.ts`
  (esistente: diventa rosso quando i canali ci sono e gli handler no, e torna verde
  quando ci sono tutti e due) · harness usa-e-getta di `/prova-servizio`

**Interfacce:**

- *Consuma, dal Task 1 (`src/shared/domain.ts`)*: `REFUND_POLICIES` (`['all','half']`),
  `RefundPolicy`, `REPAIR_PHASES` (`['release','bidding','done']`), `RepairPhase`,
  `REPAIR_TRANSITIONS: Readonly<Record<RepairPhase, readonly RepairPhase[]>>`,
  `canRepairStep(from: RepairPhase, to: RepairPhase): boolean`.
- *Consuma, dal Task 3 (`src/main/db/schema.ts` + `drizzle/0005_repair_window.sql`)*: la
  tabella `repairWindow` con le colonne `id`, `uuid`, `leagueId`, `phase`, `openedFrom`,
  `baseVersion`, `baseSequence`, `minBid`, `refundStillInSerieA`, `refundGoneFromSerieA`,
  `openedAt`, `releasesClosedAt`, `closedAt`; la tabella `playerRelease` con `id`, `uuid`,
  `windowId`, `fantaTeamId`, `playerId`, `purchaseUuid`, `pricePaid`, `refund`, `slotRole`,
  `reason`, `sequence`, `boughtAt`, `createdAt`; l'indice
  `idx_repair_league UNIQUE (repair_window.league_id)` e il CHECK
  `repair_window_phase_times`. Le colonne `phase`, `openedFrom` e le due `refund_*` sono
  dichiarate con l'opzione `enum` di Drizzle, quindi `typeof repairWindow.$inferSelect`
  porta già le unioni strette e non `string`.
- *Consuma, dal codice di oggi*: `raise` da `@shared/errors` · `type Input` e
  `type Output` da `@shared/contracts` · `type Db` da `../db/client` (sempre
  `import type`: `db/client.ts` importa `better-sqlite3`, e un import di valore farebbe
  morire `coverage.test.ts` sotto Node) · `league`, `leagueSnapshot`, `purchase` da
  `../db/schema` · `log(on, leagueId, phase, action, payload, actorUuid)` da `./log` · la
  coppia `Reader`/`Writer` nella forma di `src/main/services/series.ts:39-43` · il
  ritorno `.returning({ … }).get()` dopo un insert, che è la forma di
  `createLeague` (`league.ts:310-324`).
- *Produce, per i task successivi*:
  - In `src/main/services/repair.ts`:
    - `export type WindowRow = typeof repairWindow.$inferSelect` — **la riga grezza**, ed è
      la forma che gira dentro il servizio.
    - `export function toWindow(row: WindowRow): RepairWindow` — l'unico punto che traduce
      per il confine. Lo consuma il Task 6.
    - `export function windowOf(on: Reader, leagueId: number): WindowRow | null`
    - `export function requireWindow(on: Reader, windowId: number): WindowRow` — lo consuma
      il Task 6, che riceve anche lui un `windowId` e deve rifiutarlo con lo stesso codice.
    - `export function releaseTotals(on: Reader, windowId: number): { n: number; refunded: number }`
      — la chiamano **le due guardie di questo file e `closeReleases`**, tre siti, tutti qui
      dentro. La lavagna degli svincoli somma da sé le righe che ha già letto, e la schermata
      legge i totali dal contratto: nessuno dei due la importa.
      — lo consumano il Task 6 e il Task 13.
    - `export function getWindow(on: Reader, leagueId: number): RepairWindow | null`
    - `export function openWindow(input: Input<'repair.open'>, db: Db, actorUuid: string): RepairWindow`
    - `export function updateWindow(input: Input<'repair.update'>, db: Db, actorUuid: string): RepairWindow`
    - `export function cancelWindow(input: Input<'repair.cancel'>, db: Db, actorUuid: string): void`
    - `export function closeReleases(input: Input<'repair.closeReleases'>, db: Db, actorUuid: string): RepairWindow`
    - `export function closeWindow(input: Input<'repair.close'>, db: Db, actorUuid: string): RepairWindow`
  - In `src/main/services/snapshot.ts`:
    `export function reopenInto(on: Writer, leagueId: number, actorUuid: string, now: number): void`
    — la scrittura di «Riapri per modifiche» senza la sua transazione e senza la sua
    guardia.
  - In `src/shared/errors.ts`: l'aiutante `releases(n: number): string` **a tre rami**
    («nessuno svincolo» / «1 svincolo» / «N svincoli») — lo consumano il Task 6 e il Task
    13 — e i codici `REPAIR_MISSING`, `REPAIR_ALREADY_EXISTS`, `REPAIR_NEEDS_SNAPSHOT`,
    `REPAIR_PHASE_CLOSED`, `REPAIR_HAS_RELEASES` (`{ n: number }`), `REPAIR_RULES_LOCKED`
    (`{ n: number }`), `REPAIR_NOT_CLOSED`. `REPAIR_MISSING` lo consumano il Task 6 (che
    riceve `windowId` e `releaseId`) e il Task 13.
  - In `src/shared/contracts.ts`: le due costanti `REFUND_POLICY` e `REPAIR_PHASE` (non
    esportate, come `LEAGUE_STATUS`), lo schema zod `repairWindow` (non esportato, come
    `snapshotDetail`), il campo `repairPhase` dentro `leagueSummary`, e i sei canali
    `repair.open`, `repair.get`, `repair.update`, `repair.cancel`, `repair.closeReleases`,
    `repair.close`. Il Task 6 costruisce sopra `repairWindow` il suo `releaseBoard`
    — `window: repairWindow` è un suo campo — e aggiunge i propri tre canali **nello stesso
    blocco**, subito sotto `'repair.close'`.
  - In `src/shared/types.ts`: `RepairWindow`.
  - In `src/main/services/league.ts`: `listLeagues` risponde con `repairPhase`, quindi
    `LeagueSummary` in `@shared/types` guadagna il campo. Lo consuma il Task 13 in tre
    punti — `useRepairPhases()`, `Home.tsx`, e il nome della lega in `RepairView`.

**Cosa questo task aggiunge oltre l'elenco della fase, e perché.** Un codice:
`REPAIR_MISSING`. I **tredici** codici che la tabella del §5 della spec elenca nella
colonna «Rifiuto» coprono i rifiuti *di merito*, e nessuno di loro risponde alla domanda
«e se quel `windowId` non nomina niente?» — che è una schermata rimasta aperta su una
finestra nel frattempo annullata, cioè esattamente il caso di `PURCHASE_MISSING`,
`PLAN_MISSING` e `SERIES_MISSING`. Senza, il servizio dovrebbe o mentire con un codice di
fase o lasciar passare un `undefined`. La frase è **«Questa riparazione non esiste più.»**,
e vale la pena scriverla qui una volta: è la stessa chiave che serve al Task 6, che la
riusa e non la riscrive.

**Il conteggio dei codici si misura, non si ricorda.** Su `main` a `24fc400`
`Object.keys(errorMessages).length` risponde **68**, ma il Task 2 ha già aggiunto
`BELOW_REPURCHASE_FLOOR` prima che questo task cominci, e altri task della fase ne
aggiungeranno dopo. Quindi il numero assoluto qui non vuol dire niente: al Passo 1 si legge
il totale, e al Passo 10 deve essere **quel totale più sette**. Vale identico per il totale
dei test.

**Cosa questo task NON tocca**, e chi lo fa:

- **`PLAYER_ALREADY_RELEASED` e `REPAIR_RELEASES_CLOSED` li scrive il Task 6**, che è
  l'unico a sollevarli. Non aggiungerli qui: il docblock di `notices`
  (`src/shared/errors.ts:600-615`) dà la regola per esteso — «aggiungere un codice che
  niente solleva metterebbe un ramo irraggiungibile nel file che promette che ogni codice è
  un rifiuto vero». Stessa ragione per `RELEASE_MISSING` (Task 6),
  `PURCHASE_LOCKED_BY_REPAIR`, `PURCHASE_FROM_BEFORE_REPAIR`, `REPAIR_BIDDING_NOT_OPEN` e
  `PLAYER_GONE_FROM_SERIE_A` (Task 9), `NOTHING_TO_UNDO_IN_REPAIR` (Task 10) e
  `SNAPSHOT_DUPLICATE_RELEASE` (Task 12).
- **`buildContent` in `src/main/services/snapshot.ts:50` non si tocca.** È il produttore
  della quarta chiave `repair` dello snapshot e lo scrive il **Task 7**, insieme allo
  schema che quella chiave deve rispettare. Qui di `snapshot.ts` si toccano solo il blocco
  di import, il tipo `Writer`, la guardia dell'invariante 32 dentro `crystallise` e lo
  spacco di `reopen`: `buildContent` viene **chiamata** e non riscritta.
- **`auction.state` non guadagna `repair`**, e neanche `severity` o `bidMinimum`: sono del
  **Task 9**, che apre `auctionState` e ci mette dentro anche `inSerieAInRepair` e
  `requireBuyableInWindow`.
- **Le due guardie condivise `requireBuyableInWindow` e `requireReleasePhase`**, che la
  spec §5 mette in questo file, non si scrivono qui: la prima è del Task 9, la seconda del
  Task 6. Qui non esiste ancora nessun chiamante.
- **`creditsBack(n)` in `errors.ts` è del Task 13**, che compone con lei l'intestazione
  della schermata. Qui serve solo `releases`.
- **`REPAIR_STATUS_LABELS` è del Task 13**, e vive nel renderer
  (`features/leagues/labels.ts`), non qui.
- **I gesti non si rendono qui.** Il bottone «Apri la riparazione di gennaio» e il dialogo
  delle tre domande sono del **Task 13**; «Chiudi la riparazione» è del **Task 14**. Questo
  task lascia sei canali dichiarati, registrati e implementati, e nessuno che li chiami dal
  renderer: è voluto, e i due task che li chiamano lo sanno.
- **Il documento 3 non si tocca**: la spec §15 assegna il ricalcolo dei canali al Task 14,
  che conta l'insieme una volta sola invece che due volte a metà.

**Cosa `repair.ts` legge da `ctx`.** Due cose e nient'altro: `ctx.db` e
`ctx.instance.uuid`. Non `readGrid`, non `backup`, non `chooseSnapshot`, non `emit`. È
scritto qui perché serve prima di provarlo: la trappola del `CLAUDE.md` su
`/prova-servizio` — «un servizio provato con `ctx as any`» — morde quando una funzione del
contesto resta `undefined` e il servizio converte l'esplosione nel proprio rifiuto, che poi
si legge come un difetto dell'app. Qui non può succedere, e la ragione è che questo
servizio non riceve funzioni.

---

- [ ] **Passo 1: le quattro misure di partenza**

Nessun numero di questo task è assoluto. Prima di scrivere, prendi i quattro contro cui
leggerai tutto il resto, e **annotali**.

```bash
git status --porcelain
npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
npx tsx -e "import {contracts} from './src/shared/contracts'; console.log('canali', Object.keys(contracts).length)"
npx tsx -e "import {errorMessages} from './src/shared/errors'; console.log('codici', Object.keys(errorMessages).length)"
```

Cosa deve uscire:

- `git status --porcelain` non stampa niente. Se stampa, l'albero ha del lavoro dentro che
  non è di questo task, e il `git add` del Passo 12 nomina i file per esteso proprio perché
  un commit deve contenere quelli che il task nomina.
- il totale dei test: chiamalo **N**. Su `main` a `24fc400` erano 464 su 19 file, ma i
  Task 1 e 2 ne hanno già aggiunti: il numero vero è più alto, e quello che conta è che al
  Passo 10 sia **N + 7** e mai meno di N. Un totale **più basso** non è un test che
  fallisce, è un file che Vitest ha buttato via perché non compila.
- **canali: 63.** Se dice 69 i canali ci sono già e questo task è stato fatto a metà; se
  dice 72 ci sono dentro anche i tre della lavagna, che sono del Task 6.
- i codici: chiamalo **C**. Al Passo 10 deve dire **C + 7**.

Le due espressioni con `npx tsx` sono le sole autorevoli. `node --experimental-strip-types`
qui **non funziona**: `contracts.ts` importa `./snapshot` e `./domain` senza estensione, e
il caricatore ESM di Node non li risolve — è la trappola già scritta nel `CLAUDE.md` per
`errors.ts`, e con lo stderr soppresso il fallimento si legge come un conteggio. E non
sostituirle con un `grep`: quello che assomiglia alla forma di un canale ne conta 65, e due
di quelli canali non sono.

---

- [ ] **Passo 2: `releases(n)` a tre rami, e i sette codici**

In `src/shared/errors.ts`, l'aiutante va **subito dopo `pairings`** — che oggi chiude alla
riga 193 — e prima di `export const errorMessages`. Lì e non accanto a `credits`, perché il
Task 13 scriverà `creditsBack` nello stesso posto: le due compongono una frase sola
(«nessuno svincolo · 0 crediti recuperati») e separarle di duecento righe è il modo in cui
due frammenti gemelli prendono strade diverse.

```ts
/**
 * «1 svincolo» / «21 svincoli», e lo zero a parole.
 *
 * Qui accanto a `credits`, `purchases`, `teams` e `pairings` per la ragione che
 * il CLAUDE.md ripete: un messaggio che conta sa contare fino a uno **e a zero**.
 * Gli svincoli sono contati in quattro posti — l'intestazione della schermata
 * degli svincoli, la conferma di «Chiudi gli svincoli», e i due rifiuti
 * `REPAIR_HAS_RELEASES` e `REPAIR_RULES_LOCKED` qui sotto — e il primo che si
 * dimentica un ramo è indistinguibile dagli altri finché non lo si legge a
 * schermo.
 *
 * Il ramo dello zero serve a **uno** solo dei quattro, l'intestazione, che il
 * primo giorno legge «nessuno svincolo · 0 crediti recuperati». Gli altri tre non
 * lo incontrano, e per due ragioni diverse: la conferma del gesto 7 a zero
 * svincoli cambia frase intera («Nessuno svincolo. Apro lo stesso l'asta di
 * riparazione?»), perché lì cambia anche la domanda; i due rifiuti a zero non
 * esistono, perché zero è precisamente lo stato in cui non rifiutano. Il ramo
 * c'è lo stesso, ed è la differenza fra «0 svincoli» e una frase italiana.
 */
export function releases(n: number): string {
  return n === 0 ? 'nessuno svincolo' : n === 1 ? '1 svincolo' : `${n} svincoli`
}
```

I sette codici vanno in fondo a `errorMessages`, subito **prima** del `} as const`. Quella
graffa oggi sta alla riga 497, ma il Task 2 ha già inserito `BELOW_REPURCHASE_FLOOR` dentro
l'oggetto: cercala (`grep -n '^} as const' src/shared/errors.ts`, la prima delle due
occorrenze) invece di fidarti del numero.

```ts

  /* l'asta di riparazione — Fase 10, invarianti 21, 22, 23, 24, 27 e 32 */
  /**
   * La finestra non c'è: una schermata rimasta aperta su una riparazione che nel
   * frattempo è stata annullata. Come `PURCHASE_MISSING` e `PLAN_MISSING`,
   * constata e basta.
   *
   * Non è fra i tredici codici che la tabella del §5 della spec elenca, e il
   * motivo è che quelli sono i rifiuti di merito. Questo è l'altro genere, ed è
   * obbligatorio lo stesso: senza, un `windowId` che non nomina niente uscirebbe
   * da qui o come un codice di fase che dice il falso, o come `UNKNOWN` dopo un
   * accesso a `undefined`.
   */
  REPAIR_MISSING: () => 'Questa riparazione non esiste più.',
  /**
   * Invariante 21: un'annata ha al più una finestra di riparazione.
   *
   * `idx_repair_league` la fa rispettare da sé, ed è proprio per questo che il
   * codice esiste — la stessa ragione di `SEASON_TAKEN_IN_SERIES`: un
   * `UNIQUE constraint failed` da dentro una transazione arriva al renderer come
   * `UNKNOWN`, dopo che l'interfaccia aveva detto di sì.
   *
   * Al passato e non al presente: la risposta 2 della spec §2 dice «una sola, a
   * gennaio», quindi una finestra chiusa non si riapre e non se ne fa una
   * seconda. «Ne ha già una aperta» sarebbe falso proprio nel caso più comune,
   * che è quello di una riparazione finita.
   */
  REPAIR_ALREADY_EXISTS: () => 'Questa annata ha già avuto la sua riparazione.',
  /**
   * Invariante 22: si ripara solo quello che è stato fotografato almeno una volta.
   *
   * Non `frozen(status)`, che è una domanda diversa — la riparazione si apre
   * anche da `review`, dove la lega non è congelata affatto. La domanda è se
   * esiste una versione su cui appoggiarsi, e `base_version` è `NOT NULL`.
   *
   * La stessa frase copre l'annata che non è mai arrivata alla revisione: senza
   * nessuna versione, «cristallizza prima» è il consiglio giusto anche a chi ha
   * l'asta ancora aperta.
   */
  REPAIR_NEEDS_SNAPSHOT: () => 'Cristallizza il resoconto prima di aprire la riparazione.',
  /**
   * Invariante 23: le fasi vanno solo avanti, `release → bidding → done`.
   *
   * Un solo messaggio per cinque chiamanti — chiudere gli svincoli due volte,
   * chiudere la riparazione prima di averli chiusi, cambiare le regole o
   * annullare quando l'asta è già partita — e non è pigrizia: la cosa successa è
   * la stessa in tutti e cinque, e la finestra non torna indietro da nessuna
   * fase. Il CHECK `repair_window_phase_times` copre la coerenza fra fase e
   * timbri, non l'ordine: un CHECK non vede la riga di prima.
   */
  REPAIR_PHASE_CLOSED: () => 'La riparazione è già andata avanti: questo passo non si rifà.',
  /**
   * Invariante 24: la riparazione si annulla finché non ha prodotto niente.
   *
   * Due rami interi e non un frammento condiviso, perché cambia anche il verbo:
   * «C’è già 1 svincolo» contro «Ci sono già 3 svincoli». È il difetto di
   * concordanza che questa casa ha già preso tre volte, e succede sempre così —
   * il ramo copre il sostantivo e il verbo gli sta accanto, fuori.
   *
   * Lo zero non ha ramo perché a zero questo codice non esiste: è il caso in cui
   * l'annullamento riesce. `releases(0)` esiste comunque, e il suo lettore è
   * l'intestazione della schermata.
   */
  REPAIR_HAS_RELEASES: (p: { n: number }) =>
    p.n === 1
      ? `C’è già ${releases(1)}: la riparazione non si annulla più.`
      : `Ci sono già ${releases(p.n)}: la riparazione non si annulla più.`,
  /**
   * Invariante 27: le due politiche e il minimo si cambiano finché non c'è
   * nessuno svincolo.
   *
   * Il rimborso lo calcola il servizio al momento dello svincolo e non si
   * ricalcola mai: cambiare la politica dopo il primo lascerebbe nella stessa
   * finestra due righe fatte con due regole diverse, e nessuna delle due
   * saprebbe di esserlo.
   */
  REPAIR_RULES_LOCKED: (p: { n: number }) =>
    p.n === 1
      ? `C’è già ${releases(1)}: le regole non si cambiano più.`
      : `Ci sono già ${releases(p.n)}: le regole non si cambiano più.`,
  /**
   * Invariante 32: non si cristallizza con la riparazione aperta.
   *
   * Una fotografia scattata a metà riparazione mostrerebbe le rose senza i
   * giocatori appena svincolati e senza quelli non ancora ricomprati, e sarebbe
   * l'unica cosa che questa applicazione produce e non può più correggere.
   *
   * Non nomina «la versione 2», che la spec §6 gesto 10 scrive: il numero è
   * giusto solo per un'annata che ne ha esattamente una, e un'annata riaperta e
   * ricristallizzata prima di gennaio ne ha due. Il codice non porta parametri,
   * quindi la frase dice il fatto e non il conto.
   */
  REPAIR_NOT_CLOSED: () => 'La riparazione è ancora aperta: chiudila prima di cristallizzare.',
```

Verifica che l'apostrofo sia quello tipografico (U+2019) e non quello dritto, che è la
regola di scrittura della spec §6:

```bash
grep -c "C'è già" src/shared/errors.ts
```

Deve stampare `0` — e il `grep` è scritto con l'apostrofo **dritto** apposta, perché è
quello che si cerca. Misurato su `main`: stampa `0` ed **esce con 1**, che è il modo di
`grep` di dire «nessuna riga», quindi non incatenarlo con `&&` a quello che viene dopo.
Poi:

```bash
npm run typecheck
```

Esito atteso: verde. `releases` è usata dai due codici qui sopra, quindi non è una funzione
esportata e mai chiamata.

---

- [ ] **Passo 3: `repairPhase` sul confine, e chi lo riempie**

Due file in un passo solo, e non è pigrizia: il campo non è opzionale, quindi fra
l'aggiunta al contratto e la riga che lo produce il typecheck è **rosso** — è precisamente
il modo in cui il compilatore nomina il chiamante invece di lasciarlo indietro in silenzio.
Un solo `npm run typecheck`, in fondo.

**(a)** In `src/shared/contracts.ts`, la riga 3 diventa:

```ts
import { CLASSIC_ROLES, LEAGUE_STATUSES, REFUND_POLICIES, REPAIR_PHASES } from './domain'
```

**(b)** Le due costanti zod vanno **subito dopo `INSTANCE_ROLE`**, cioè dopo la riga 396 e
prima del commento di `COLOR`. Lì e non accanto allo schema `repairWindow` di seicento
righe più in basso, e la ragione è meccanica: `leagueSummary` (riga 437) usa `REPAIR_PHASE`
e il modulo si valuta dall'alto in basso, quindi una costante dichiarata dopo il suo uso
sarebbe un `ReferenceError` a caricamento, non un errore di tipo.

```ts

/* le due politiche e le tre fasi della riparazione di gennaio, Fase 10 */
const REFUND_POLICY = z.enum(REFUND_POLICIES)
const REPAIR_PHASE = z.enum(REPAIR_PHASES)
```

**(c)** Dentro `leagueSummary`, dopo `updatedAt: z.number().int(),` e prima della graffa che
lo chiude (righe 453-454):

```ts
  /**
   * La fase della riparazione di gennaio, o null per un'annata che non ne ha
   * nessuna — che sono quasi tutte.
   *
   * Qui e non derivato da `status`, perché da `status` non si deriva: la finestra
   * vive **dentro** `review`, quindi per tutta la riparazione lo stato resta
   * `review` e la riga della Home direbbe «in revisione» dal primo svincolo
   * all'ultimo acquisto — una cosa vera e inutile. Le tre schermate che stampano
   * lo stato leggono questo accanto a quello.
   *
   * Non opzionale: un campo che può mancare lascerebbe le tre schermate a
   * indovinare fra «non c'è nessuna riparazione» e «questa risposta è vecchia».
   */
  repairPhase: REPAIR_PHASE.nullable(),
```

**(d)** In `src/main/services/league.ts`, il blocco di import da `@shared/domain`
(righe 4-12) guadagna `type RepairPhase`. I tipi in quel blocco stanno in fondo, dopo i
valori: va accanto a `type ClassicRole`, e il blocco diventa

```ts
import {
  CLASSIC_ROLES,
  frozen,
  permutationOf,
  rulesEditable,
  teamListEditable,
  totalSlots,
  type ClassicRole,
  type RepairPhase,
} from '@shared/domain'
```

E il blocco di import da `../db/schema` (riga 16) guadagna `repairWindow`:

```ts
import {
  fantaTeam,
  league,
  leagueSlot,
  purchase,
  repairWindow,
  season,
  teamLineage,
} from '../db/schema'
```

**(e)** Dentro `listLeagues`, la quarta mappa va dopo `filled` — che chiude alla riga 160 —
e prima del `return rows.map(…)`:

```ts

  /*
    La fase della riparazione, spec §6 gesto 4.

    Una `Map` come le tre qui sopra, e **senza `groupBy`**: quello serve dove più
    righe cadono sulla stessa lega, e `idx_repair_league` è UNIQUE su `league_id`,
    quindi ce n'è al più una — un `groupBy` senza niente da aggregare direbbe al
    prossimo lettore che ce ne possono essere due. Un `leftJoin` sulla query
    principale sarebbe altrettanto corretto per la stessa ragione, ma le altre tre
    grandezze derivate di questa funzione arrivano così, e una quarta scritta in
    un altro modo è la differenza che qualcuno dovrà spiegarsi.
  */
  const phases = new Map<number, RepairPhase>()
  for (const row of db
    .select({ leagueId: repairWindow.leagueId, phase: repairWindow.phase })
    .from(repairWindow)
    .all()) {
    phases.set(row.leagueId, row.phase)
  }
```

E nel `map` finale, dopo `updatedAt: l.updatedAt,`:

```ts
      repairPhase: phases.get(l.id) ?? null,
```

```bash
npm run typecheck && npm test
```

Esito atteso: verde, e il totale dei test **uguale a N** — qui non ne nasce nessuno. Se
cala, un file di test non compila: cercalo, non tirare dritto.

Se `phases.set(row.leagueId, row.phase)` non compila lamentandosi che `string` non è
assegnabile a `RepairPhase`, la colonna `phase` è stata dichiarata nel Task 3 senza
l'opzione `enum` di Drizzle. Il rimedio è aggiungerla lì, non un `as` qui: l'`enum` è ciò
che porta l'unione fino a questo punto, e senza si perde in ogni altro lettore.

---

- [ ] **Passo 4: lo schema della finestra e i sei canali**

In `src/shared/contracts.ts`, subito dopo `snapshotDetail` (riga 852) e prima del docblock
che segue:

```ts

/* ------------------------------------------- l'asta di riparazione, Fase 10 */

/**
 * La finestra di riparazione di gennaio, spec §4.
 *
 * Tredici campi e nessuno derivato: è la riga `repair_window` così com'è, e le
 * cose che si calcolano — quanti svincoli, quanti crediti recuperati — stanno
 * sulla lavagna, che è un'altra risposta.
 *
 * `minBid` **non** è `league.min_bid` e i due non vanno confusi: l'invariante 16
 * congela quello dell'annata da `auction` in poi, e cambiarlo renderebbe
 * illegali gli acquisti di agosto. Questo è il minimo della riparazione, vive
 * qui e viaggia dentro lo snapshot di gennaio.
 *
 * `openedFrom` è due valori e non i cinque di `LEAGUE_STATUS`, perché la
 * finestra si apre solo da lì: serve all'annullamento, che deve rimettere
 * **esattamente** lo stato di prima e non uno stato plausibile.
 */
const repairWindow = z.object({
  id: z.number().int(),
  uuid: z.string(),
  leagueId: z.number().int(),
  phase: REPAIR_PHASE,
  openedFrom: z.enum(['closed', 'review']),
  baseVersion: z.number().int(),
  baseSequence: z.number().int(),
  minBid: z.number().int().min(1),
  refundStillInSerieA: REFUND_POLICY,
  refundGoneFromSerieA: REFUND_POLICY,
  openedAt: z.number().int(),
  releasesClosedAt: z.number().int().nullable(),
  closedAt: z.number().int().nullable(),
})
```

E i sei canali fra la graffa che chiude `'snapshot.import'` (riga 1511) e il commento
`/* i confronti fra annate — spec §7 */`, che sta alla riga **1513**:

```ts

  /* --------------------------------------- l'asta di riparazione, Fase 10 */

  /**
   * Apre la riparazione di gennaio, spec §6 gesto 3.
   *
   * Le tre regole arrivano tutte insieme e nessuna è facoltativa: sono le tre
   * domande del dialogo, e una finestra aperta a metà delle sue regole sarebbe
   * una finestra le cui righe di svincolo non si sanno leggere. Il minimo è
   * precompilato col minimo dell'annata dal renderer, non da qui: un default nel
   * contratto sarebbe una quarta regola che nessuno ha scelto.
   */
  'repair.open': {
    input: z.object({
      leagueId: z.number().int(),
      minBid: z.number().int().min(1),
      refundStillInSerieA: REFUND_POLICY,
      refundGoneFromSerieA: REFUND_POLICY,
    }),
    output: repairWindow,
  },

  /** Null per un'annata che non ha nessuna riparazione, che sono quasi tutte. */
  'repair.get': {
    input: z.object({ leagueId: z.number().int() }),
    output: repairWindow.nullable(),
  },

  /**
   * «Cambia le regole», finché non c'è nessuno svincolo.
   *
   * I tre campi sono facoltativi e arriva solo quello che cambia, come
   * `league.update`: il dialogo li rende tutti e tre, ma un canale che
   * pretendesse l'oggetto intero riscriverebbe anche quello che nessuno ha
   * toccato, e la riga di registro direbbe che sono cambiate tre cose ogni volta.
   */
  'repair.update': {
    input: z.object({
      windowId: z.number().int(),
      minBid: z.number().int().min(1).optional(),
      refundStillInSerieA: REFUND_POLICY.optional(),
      refundGoneFromSerieA: REFUND_POLICY.optional(),
    }),
    output: repairWindow,
  },

  /**
   * «Annulla la riparazione»: la finestra sparisce e l'annata torna dov'era.
   *
   * `void` e non la finestra, che non esiste più. Chi ha chiamato ricarica
   * l'annata, che è l'unica cosa rimasta da guardare — e il suo stato può essere
   * cambiato, perché una finestra aperta da `closed` ce la riporta. Il precedente
   * della firma è `snapshot.reopen` (`:1468`), che risponde `void` per la stessa
   * ragione.
   */
  'repair.cancel': {
    input: z.object({ windowId: z.number().int() }),
    output: z.void(),
  },

  /** «Chiudi gli svincoli», spec §6 gesto 7: da qui in poi si compra e basta. */
  'repair.closeReleases': {
    input: z.object({ windowId: z.number().int() }),
    output: repairWindow,
  },

  /**
   * «Chiudi la riparazione», spec §6 gesto 9.
   *
   * L'annata torna una revisione normale: adesso si correggono i prezzi di
   * settembre e si sistemano le sviste, che la risposta 9 aveva rimandato. E
   * solo adesso si può cristallizzare la versione nuova, invariante 32.
   */
  'repair.close': {
    input: z.object({ windowId: z.number().int() }),
    output: repairWindow,
  },
```

Conta i canali, **contando l'insieme** e non sommando sei al numero di prima:

```bash
npx tsx -e "import {contracts} from './src/shared/contracts'; console.log(Object.keys(contracts).length)"
```

Deve dire **69**: i 63 del Passo 1 più i sei di qui. Se dice 72 ci sono dentro anche i tre
canali della lavagna, che sono del Task 6.

Adesso guarda la guardia che questo passo ha appena rotto, invece di scoprirla per caso fra
sei passi:

```bash
npm test -- src/main/ipc/coverage.test.ts
```

Esito atteso: **rosso**, e sul primo `it` («has a handler for every contract»), con i sei
nomi `repair.*` dentro il `toEqual([])` fallito. È il verso in cui quella prova deve
parlare, e vederla parlare adesso vale più che vederla verde alla fine — una guardia che
non scatta mai è indistinguibile da un codice che non sbaglia mai. Torna verde al Passo 9,
quando i sei handler ci saranno. **Fino ad allora, fra un passo e l'altro lancia
`npm run typecheck` e non `npm test`**, o leggerai lo stesso rosso quattro volte credendo
di aver rotto qualcos'altro.

```bash
npm run typecheck
```

Esito atteso: verde.

---

- [ ] **Passo 5: il tipo, derivato e non riscritto**

In fondo a `src/shared/types.ts`:

```ts

/**
 * La finestra di riparazione di gennaio, Fase 10.
 *
 * Derivata dal contratto come tutto il resto di questo file: se il canale cambia
 * forma, TypeScript si rompe dai due lati nello stesso momento. `repair.get`
 * risponde null per un'annata che non ha nessuna riparazione — che sono quasi
 * tutte — e ogni schermata quel caso l'ha già trattato, quindi il tipo che gira
 * è quello non nullo.
 */
export type RepairWindow = NonNullable<Output<'repair.get'>>
```

```bash
npm run typecheck
```

Esito atteso: verde.

---

- [ ] **Passo 6: la scrittura di `reopen`, estratta invece che copiata**

Questa è la ragione per cui il task esiste in questa forma. `repair.open` deve portare
`closed → review` e non può chiamare `reopen`, che apre una transazione sua e rifiuta tutto
ciò che non è `closed`: `openWindow` accetta anche `review`, e una transazione dentro
l'altra è un `BEGIN` dentro un `BEGIN`. Copiare le tre righe funzionerebbe **e farebbe
sparire dal registro la riga `league.reopen`** il giorno che una delle due copie cambia:
quella riga è l'unica memoria di quando gli acquisti di quell'annata sono tornati
scrivibili, e l'invariante 13 la pretende.

In `src/main/services/snapshot.ts`, accanto al `type Reader` della riga 37:

```ts
type Reader = Pick<Db, 'select'>

/** Quel che serve a scrivere una riapertura: la riga della lega, e il registro. */
type Writer = Pick<Db, 'select' | 'insert' | 'update'>
```

Poi `reopen` (righe 298-330, docblock compreso) si spacca in due. Sostituisci il docblock e
la funzione con:

```ts
/**
 * La scrittura di «Riapri per modifiche», senza la sua guardia e senza la sua
 * transazione.
 *
 * Esiste perché ha due chiamanti: `reopen` qui sotto, e `openWindow` in
 * `repair.ts`, che porta `closed → review` dentro la transazione che apre la
 * finestra di riparazione. Le condizioni per farlo sono diverse — la prima
 * pretende `closed`, la seconda accetta anche `review` e allora non chiama
 * niente — ma la scrittura è la stessa, e due copie farebbero sparire dal
 * registro, il giorno che una sola cambia, la riga che dice quando gli acquisti
 * di quell'annata sono tornati scrivibili. L'invariante 13 la pretende.
 *
 * Prende `now` invece di leggerlo: chi apre una riparazione timbra la lega, la
 * finestra e il registro nello stesso istante, e due `Date.now()` a un
 * millisecondo di distanza sarebbero due istanti diversi in un file che si
 * legge per ricostruire un ordine.
 */
export function reopenInto(on: Writer, leagueId: number, actorUuid: string, now: number): void {
  on.update(league).set({ status: 'review', updatedAt: now }).where(eq(league.id, leagueId)).run()

  const last = on
    .select({ version: leagueSnapshot.version })
    .from(leagueSnapshot)
    .where(eq(leagueSnapshot.leagueId, leagueId))
    .orderBy(desc(leagueSnapshot.version))
    .get()

  log(on, leagueId, 'review', 'league.reopen', { from: last?.version ?? null }, actorUuid)
}

/**
 * «Riapri per modifiche», §4.11: riporta in revisione.
 *
 * L'invariante 13 la chiama «l'unica transizione» consentita a lega
 * cristallizzata, e chiede che sia **registrata nel log**. Le versioni restano
 * dove sono: la prossima cristallizzazione ne aggiunge una, e il §4.11 avvisa
 * che sarà «la versione successiva» proprio perché la precedente non sparisce.
 */
export function reopen(input: Input<'snapshot.reopen'>, db: Db, actorUuid: string): void {
  db.transaction((tx) => {
    const row = tx
      .select({ status: league.status })
      .from(league)
      .where(eq(league.id, input.leagueId))
      .get()
    if (!row) raise('LEAGUE_MISSING')
    if (row.status !== 'closed') raise('NOT_CRYSTALLISED')

    reopenInto(tx, input.leagueId, actorUuid, Date.now())
  })
}
```

```bash
npm run typecheck
```

Esito atteso: verde. Il comportamento di `snapshot.reopen` non cambia di una riga — è lo
stesso codice, con un confine in mezzo.

---

- [ ] **Passo 7: `src/main/services/repair.ts`, la metà della finestra**

Crea il file per intero:

```ts
import { randomUUID } from 'node:crypto'
import { and, count, eq, gt, sql } from 'drizzle-orm'
import type { Input } from '@shared/contracts'
import { canRepairStep } from '@shared/domain'
import { raise } from '@shared/errors'
import type { RepairWindow } from '@shared/types'
import type { Db } from '../db/client'
import { log } from './log'
import { reopenInto } from './snapshot'
import { league, leagueSnapshot, playerRelease, purchase, repairWindow } from '../db/schema'

/**
 * L'asta di riparazione di gennaio, Fase 10 — la metà che governa la finestra.
 *
 * Una finestra è una riga `repair_window` legata a un'annata, con tre fasi sue —
 * `release` → `bidding` → `done` — che vivono **dentro** `review`, che è già uno
 * stato scrivibile. `league.status` conserva i suoi cinque valori: la spec §3 ha
 * misurato che un sesto costerebbe un `DROP TABLE league` dentro una migrazione
 * che stampa `migrate: ok`.
 *
 * Cosa questo servizio riceve dal contesto degli handler: `ctx.db` e
 * `ctx.instance.uuid`, e nient'altro. Non apre dialoghi, non legge file, non
 * emette eventi — il che vuol dire che si può esercitare con l'harness di
 * `/prova-servizio` senza costruirgli niente attorno.
 *
 * **La riga grezza gira dentro, il tipo del confine esce.** `windowOf` e
 * `requireWindow` rispondono `WindowRow`, cioè `repair_window` così com'è, e
 * `toWindow` è l'**unico** punto che traduce, chiamato solo dove il valore lascia
 * il servizio. Il file della lavagna riusa le prime due e la terza: con due
 * strade per la stessa riga, chi domani aggiunge una colonna a `repair_window`
 * deve indovinare quale delle due la porta fino a schermo.
 *
 * Sei invarianti abitano qui e da nessun'altra parte.
 *
 * **21** — un'annata ha al più una finestra. `idx_repair_league` lo fa
 * rispettare, ed è per questo che `openWindow` guarda prima: un
 * `UNIQUE constraint failed` da dentro una transazione arriva al renderer come
 * `UNKNOWN`, dopo che l'interfaccia aveva detto di sì.
 *
 * **22** — si apre solo su un'annata con almeno una versione cristallizzata, e
 * solo da `closed` o da `review`. Aprendola da `closed` la riporta in `review`
 * nella stessa transazione, riusando la scrittura di `reopen`.
 *
 * **23** — le fasi vanno solo avanti, e a dirlo è `canRepairStep` in
 * `domain.ts`, gemella di `canTransition`. Il CHECK `repair_window_phase_times`
 * copre un'altra cosa: che fase e timbri siano coerenti fra loro. È immediato e
 * non differibile, quindi ogni cambio di fase viaggia in **un solo** `UPDATE`
 * insieme al suo timbro, o la transazione muore a metà.
 *
 * **24** — si annulla solo in fase `release` e con zero svincoli, e allora
 * rimette lo stato di `opened_from`. Funziona perché in `release` non si scrive
 * nient'altro (invariante 25): con zero svincoli l'annata è identica
 * all'istante dell'apertura, quindi il ritorno è esatto e non approssimato.
 *
 * **27**, metà — le due politiche e il minimo si cambiano solo finché non c'è
 * nessuno svincolo e la fase è `release`. L'altra metà — che il rimborso lo
 * calcola il servizio e non si ricalcola mai — sta in `repair.release`.
 *
 * **32** — non sta qui ma in `crystallise`, accanto ai due controlli che aveva
 * già: la fotografia si scatta a riparazione chiusa. L'import è in quella
 * direzione e non in questa, così i due file non si chiamano a vicenda.
 */

/** Anything that can read: the database, or a transaction inside it. */
type Reader = Pick<Db, 'select'>

/** One `repair_window` row exactly as the database holds it. */
export type WindowRow = typeof repairWindow.$inferSelect

/* -------------------------------------------------------------- reading */

/**
 * The row on its way out to the renderer.
 *
 * The only place in this phase that turns a `repair_window` row into the shape
 * the contract promises, and it is a field-by-field copy on purpose: a
 * `{ ...row }` would ship every column the table grows later without anyone
 * deciding that it should cross the boundary.
 *
 * No casts. `phase`, `opened_from` and the two refund columns are declared with
 * Drizzle's `enum` option, so `$inferSelect` already carries the narrow unions.
 */
export function toWindow(row: WindowRow): RepairWindow {
  return {
    id: row.id,
    uuid: row.uuid,
    leagueId: row.leagueId,
    phase: row.phase,
    openedFrom: row.openedFrom,
    baseVersion: row.baseVersion,
    baseSequence: row.baseSequence,
    minBid: row.minBid,
    refundStillInSerieA: row.refundStillInSerieA,
    refundGoneFromSerieA: row.refundGoneFromSerieA,
    openedAt: row.openedAt,
    releasesClosedAt: row.releasesClosedAt,
    closedAt: row.closedAt,
  }
}

/** La finestra di quest'annata, o null: quasi tutte non ne hanno nessuna. */
export function windowOf(on: Reader, leagueId: number): WindowRow | null {
  return on.select().from(repairWindow).where(eq(repairWindow.leagueId, leagueId)).get() ?? null
}

/**
 * La finestra per id, o il rifiuto.
 *
 * Sei canali su nove ricevono un `windowId` e non un `leagueId` — contati sulla
 * tabella della spec §11: `update`, `cancel`, `board`, `release`, `closeReleases`
 * e `close`; `open` e `get` prendono la lega, `undoRelease` uno `releaseId`. È la
 * finestra la cosa su cui si agisce, e il caso «non c'è più» è vero: la si
 * annulla da una schermata che qualcun altro può avere ancora aperta.
 */
export function requireWindow(on: Reader, windowId: number): WindowRow {
  const row = on.select().from(repairWindow).where(eq(repairWindow.id, windowId)).get()
  if (!row) raise('REPAIR_MISSING')
  return row
}

/** Quello che `repair.get` risponde. */
export function getWindow(on: Reader, leagueId: number): RepairWindow | null {
  const row = windowOf(on, leagueId)
  return row ? toWindow(row) : null
}

/**
 * Quanti svincoli, e quanti crediti sono tornati indietro.
 *
 * Una `select` sola per due numeri che tre chiamanti chiedono insieme, tutti in
 * questo file: le due guardie (`updateWindow`, `cancelWindow`) e la chiusura
 * degli svincoli (`closeReleases`), che logga il totale invece di ricalcolarlo.
 * La lavagna degli svincoli e la schermata che stampa i totali non la chiamano:
 * sommano da sole le righe che hanno già letto, e leggono i totali dal
 * contratto — è il Task 6 a farlo, non questo file. La somma passa da `sql`
 * invece che da `sum()` di Drizzle perché quest'ultima risponde una
 * **stringa**, e il numero che esce di qui finisce dentro una frase che conta.
 *
 * `sum()` su zero righe risponde `NULL`, non `0`: il `?? 0` è per l'unico caso
 * in cui questa funzione viene chiamata di sicuro, cioè il primo.
 */
export function releaseTotals(on: Reader, windowId: number): { n: number; refunded: number } {
  const row = on
    .select({ n: count(), refunded: sql<number | null>`sum(${playerRelease.refund})` })
    .from(playerRelease)
    .where(eq(playerRelease.windowId, windowId))
    .get()

  return { n: row?.n ?? 0, refunded: row?.refunded ?? 0 }
}

/* -------------------------------------------------------------- writing */

/**
 * Apre la riparazione, spec §6 gesto 3. Tre cose in una transazione.
 *
 * L'ordine dei controlli non è casuale. Prima l'esistenza dell'annata, poi
 * l'invariante 21 — che è la sola che l'indice difenderebbe da sola, e quindi la
 * sola che deve parlare prima di lui — poi l'invariante 22, che è la ragione per
 * cui esiste il gesto: senza una versione cristallizzata non c'è nessuna
 * `base_version` da scrivere, e la colonna è `NOT NULL`.
 *
 * `base_sequence` è la sequenza più alta dell'annata **al momento
 * dell'apertura**, e serve all'invariante 35: `auction.undo` in riparazione deve
 * distinguere un acquisto di gennaio da uno di settembre, e lo fa sulla sequenza
 * e non sul tempo. Zero quando non c'è nessun acquisto, che è un'annata
 * cristallizzata vuota — legittima, e il `?? 0` è lì per lei.
 */
export function openWindow(input: Input<'repair.open'>, db: Db, actorUuid: string): RepairWindow {
  const now = Date.now()

  return db.transaction((tx) => {
    const row = tx
      .select({ status: league.status })
      .from(league)
      .where(eq(league.id, input.leagueId))
      .get()
    if (!row) raise('LEAGUE_MISSING')

    // Invariante 21, prima che ci pensi `idx_repair_league`.
    if (windowOf(tx, input.leagueId)) raise('REPAIR_ALREADY_EXISTS')

    // Invariante 22. Dal massimo e non da un conteggio, per la stessa ragione
    // che `crystallise` scrive accanto al suo: dopo una riapertura un conteggio
    // darebbe un numero già usato.
    const baseVersion =
      tx
        .select({ n: sql<number | null>`max(${leagueSnapshot.version})` })
        .from(leagueSnapshot)
        .where(eq(leagueSnapshot.leagueId, input.leagueId))
        .get()?.n ?? null
    if (baseVersion === null) raise('REPAIR_NEEDS_SNAPSHOT')

    /*
      L'altra metà dell'invariante 22, e non è una guardia sui dati.

      È il restringimento che dà a `openedFrom` i suoi due soli valori, e oggi il
      caso che rifiuterebbe non esiste: `LEAGUE_TRANSITIONS` non ammette
      `review → auction`, e `crystallise` scrive una versione solo passando da
      `review` a `closed`, quindi un'annata con almeno una versione è per forza
      `closed` o `review`. Una mutazione su questa riga sopravvive, ed è giusto
      così — la riga c'è perché senza di lei `openedFrom` sarebbe cinque stati, e
      l'annullamento potrebbe rimettere uno stato che la finestra non ha mai
      trovato. La frase è la stessa perché il fatto è lo stesso: un'annata che
      non è arrivata a un resoconto non ha niente da riparare.
    */
    if (row.status !== 'closed' && row.status !== 'review') raise('REPAIR_NEEDS_SNAPSHOT')
    const openedFrom = row.status

    if (openedFrom === 'closed') {
      // Riusata e non riscritta: due implementazioni della stessa transizione
      // farebbero sparire dal registro la riga che ha reso di nuovo scrivibili
      // gli acquisti.
      reopenInto(tx, input.leagueId, actorUuid, now)
    } else {
      // La Home ordina le annate per `updated_at`, e quella su cui si sta
      // lavorando è questa. Nell'altro ramo l'ha già timbrata `reopenInto`.
      tx.update(league).set({ updatedAt: now }).where(eq(league.id, input.leagueId)).run()
    }

    const baseSequence =
      tx
        .select({ n: sql<number | null>`max(${purchase.sequence})` })
        .from(purchase)
        .where(eq(purchase.leagueId, input.leagueId))
        .get()?.n ?? 0

    // `.returning()` e non una rilettura: è la forma di `createLeague`
    // (`league.ts:310-324`), con tutte le colonne perché il chiamante vuole la
    // finestra intera e non il suo id.
    const created = tx
      .insert(repairWindow)
      .values({
        uuid: randomUUID(),
        leagueId: input.leagueId,
        phase: 'release',
        openedFrom,
        baseVersion,
        baseSequence,
        minBid: input.minBid,
        refundStillInSerieA: input.refundStillInSerieA,
        refundGoneFromSerieA: input.refundGoneFromSerieA,
        openedAt: now,
        releasesClosedAt: null,
        closedAt: null,
      })
      .returning()
      .get()

    log(
      tx,
      input.leagueId,
      'review',
      'repair.open',
      {
        openedFrom,
        baseVersion,
        baseSequence,
        minBid: input.minBid,
        refundStillInSerieA: input.refundStillInSerieA,
        refundGoneFromSerieA: input.refundGoneFromSerieA,
      },
      actorUuid,
    )

    return toWindow(created)
  })
}

/**
 * «Cambia le regole», invariante 27.
 *
 * La fase prima del conteggio, e l'ordine conta: in `bidding` gli svincoli
 * possono essere zero — il gesto 7 lo dichiara legittimo, «Nessuno svincolo. Apro
 * lo stesso l'asta di riparazione?» — e chiedendo prima il conteggio la frase
 * uscirebbe «Ci sono già 0 svincoli», che è il difetto che il CLAUDE.md dice già
 * uscito da tre codici diversi in tre task di fila.
 *
 * Arriva solo quello che cambia, e quello che non arriva resta com'era: il `??`
 * legge la riga vecchia invece di un default, o cambiare una politica sola
 * riporterebbe le altre due al valore di fabbrica.
 */
export function updateWindow(
  input: Input<'repair.update'>,
  db: Db,
  actorUuid: string,
): RepairWindow {
  const now = Date.now()

  return db.transaction((tx) => {
    const win = requireWindow(tx, input.windowId)
    if (win.phase !== 'release') raise('REPAIR_PHASE_CLOSED')

    const { n } = releaseTotals(tx, win.id)
    if (n > 0) raise('REPAIR_RULES_LOCKED', { n })

    const rules = {
      minBid: input.minBid ?? win.minBid,
      refundStillInSerieA: input.refundStillInSerieA ?? win.refundStillInSerieA,
      refundGoneFromSerieA: input.refundGoneFromSerieA ?? win.refundGoneFromSerieA,
    }

    tx.update(repairWindow).set(rules).where(eq(repairWindow.id, win.id)).run()
    tx.update(league).set({ updatedAt: now }).where(eq(league.id, win.leagueId)).run()

    log(tx, win.leagueId, 'review', 'repair.update', rules, actorUuid)

    return toWindow(requireWindow(tx, win.id))
  })
}

/**
 * «Annulla la riparazione», invariante 24: la finestra sparisce e l'annata torna
 * dov'era.
 *
 * Esatto e non approssimato: in fase `release` non si scrive nient'altro, quindi
 * con zero svincoli l'annata è identica all'istante dell'apertura e rimettere
 * `opened_from` la riporta lì davvero. È anche l'uscita dal vicolo cieco
 * dell'import — una finestra aperta da `closed` la riporta a `closed`, e da lì
 * il listone di gennaio si importa — mentre una aperta da `review` non lo apre:
 * l'annata torna in `review` e `DATASET_LOCKED` resta.
 *
 * Il registro dice `review` come fase anche quando lo stato che si sta
 * rimettendo è `closed`, e non è un errore: la fase è quella in cui il gesto è
 * avvenuto, non quella in cui lascia l'annata.
 */
export function cancelWindow(input: Input<'repair.cancel'>, db: Db, actorUuid: string): void {
  const now = Date.now()

  db.transaction((tx) => {
    const win = requireWindow(tx, input.windowId)
    if (win.phase !== 'release') raise('REPAIR_PHASE_CLOSED')

    const { n } = releaseTotals(tx, win.id)
    if (n > 0) raise('REPAIR_HAS_RELEASES', { n })

    tx.delete(repairWindow).where(eq(repairWindow.id, win.id)).run()
    tx.update(league)
      .set({ status: win.openedFrom, updatedAt: now })
      .where(eq(league.id, win.leagueId))
      .run()

    log(tx, win.leagueId, 'review', 'repair.cancel', { restoredTo: win.openedFrom }, actorUuid)
  })
}

/**
 * «Chiudi gli svincoli», spec §6 gesto 7: il confine della risposta 7.
 *
 * Fase e timbro nello stesso `UPDATE`, e non è stile:
 * `repair_window_phase_times` è un CHECK immediato che lega le tre colonne della
 * stessa riga, quindi due `UPDATE` di fila morirebbero sul primo.
 *
 * Zero svincoli è un esito legittimo e non un caso limite: le popolazioni (b) e
 * (c) della spec §0 — chi era rimasto invenduto ad agosto, e chi nel listone di
 * gennaio è arrivato — esistono anche se nessuno ha liberato nessuno.
 */
export function closeReleases(
  input: Input<'repair.closeReleases'>,
  db: Db,
  actorUuid: string,
): RepairWindow {
  const now = Date.now()

  return db.transaction((tx) => {
    const win = requireWindow(tx, input.windowId)
    if (!canRepairStep(win.phase, 'bidding')) raise('REPAIR_PHASE_CLOSED')

    const { n, refunded } = releaseTotals(tx, win.id)

    tx.update(repairWindow)
      .set({ phase: 'bidding', releasesClosedAt: now })
      .where(eq(repairWindow.id, win.id))
      .run()
    tx.update(league).set({ updatedAt: now }).where(eq(league.id, win.leagueId)).run()

    log(tx, win.leagueId, 'review', 'repair.closeReleases', { releases: n, refunded }, actorUuid)

    return toWindow(requireWindow(tx, win.id))
  })
}

/**
 * «Chiudi la riparazione», spec §6 gesto 9: l'annata torna una revisione
 * normale, e adesso si cristallizza (invariante 32).
 *
 * Conta gli acquisti nati dentro la finestra e li scrive nel registro. Non è
 * decorazione: `base_sequence` è il solo modo che questa fase ha di distinguere
 * gennaio da settembre, e una riga che dice quanti ne sono nati è ciò che
 * permette di accorgersi che quel confine si è spostato.
 */
export function closeWindow(
  input: Input<'repair.close'>,
  db: Db,
  actorUuid: string,
): RepairWindow {
  const now = Date.now()

  return db.transaction((tx) => {
    const win = requireWindow(tx, input.windowId)
    if (!canRepairStep(win.phase, 'done')) raise('REPAIR_PHASE_CLOSED')

    const bought =
      tx
        .select({ n: count() })
        .from(purchase)
        .where(and(eq(purchase.leagueId, win.leagueId), gt(purchase.sequence, win.baseSequence)))
        .get()?.n ?? 0

    tx.update(repairWindow)
      .set({ phase: 'done', closedAt: now })
      .where(eq(repairWindow.id, win.id))
      .run()
    tx.update(league).set({ updatedAt: now }).where(eq(league.id, win.leagueId)).run()

    log(tx, win.leagueId, 'review', 'repair.close', { bought }, actorUuid)

    return toWindow(requireWindow(tx, win.id))
  })
}
```

```bash
npm run typecheck
```

Esito atteso: verde. Due diagnosi, se non lo è:

1. Se `toWindow` non compila perché `string` non è assegnabile a
   `'release' | 'bidding' | 'done'` (o alle altre tre unioni), le colonne del Task 3 sono
   state dichiarate senza l'opzione `enum` di Drizzle. **Il rimedio è aggiungerla lì**, non
   mettere quattro `as` qui: l'`enum` è ciò che porta l'unione fino a ogni lettore, e un
   cast la ripara in un punto solo. E in nessun caso un `as any`, che nasconderebbe anche
   un nome di colonna sbagliato.
2. Se `tx.update(repairWindow).set({ phase: 'bidding', … })` non compila, è lo stesso guasto
   dal lato della scrittura, e la stessa risposta.

---

- [ ] **Passo 8: l'invariante 32, accanto ai due controlli che `crystallise` aveva già**

In `src/main/services/snapshot.ts`, il blocco di import delle righe 16-25 guadagna
`repairWindow`, in ordine alfabetico fra `purchase` e `serieATeam`:

```ts
import {
  appInstance,
  fantaTeam,
  league,
  leagueSlot,
  leagueSnapshot,
  player,
  purchase,
  repairWindow,
  serieATeam,
} from '../db/schema'
```

E dentro `crystallise`, subito dopo la riga 217 e prima di
`const content = buildContent(tx, input.leagueId)`:

```ts
    if (frozen(row.status)) raise('LEAGUE_FROZEN')
    if (!canTransition(row.status, 'closed')) raise('NOT_IN_REVIEW')

    /*
      Invariante 32: non si fotografa una riparazione a metà.

      Il terzo controllo accanto ai due che c'erano, e nello stesso posto per la
      stessa ragione: sono le tre domande sullo *stato* dell'annata, e vengono
      tutte prima che `buildContent` legga qualunque cosa. Una fotografia scattata
      in fase `release` mostrerebbe le rose senza i giocatori appena svincolati e
      senza quelli non ancora ricomprati, e sarebbe l'unica cosa che questa
      applicazione produce e non può più correggere.

      Una `select` diretta e non `windowOf` di `repair.ts`: quel file importa
      `reopenInto` da qui, e chiamarlo da qui chiuderebbe il cerchio fra i due
      moduli per leggere una colonna.
    */
    const repair = tx
      .select({ phase: repairWindow.phase })
      .from(repairWindow)
      .where(eq(repairWindow.leagueId, input.leagueId))
      .get()
    if (repair && repair.phase !== 'done') raise('REPAIR_NOT_CLOSED')

    const content = buildContent(tx, input.leagueId)
```

```bash
npm run typecheck
```

Esito atteso: verde. **`buildContent` non si tocca**: la quarta chiave `repair` dello
snapshot è del Task 7, e qui la funzione viene solo chiamata.

---

- [ ] **Passo 9: i sei handler, e `coverage.test.ts` che torna verde**

In `src/main/ipc/handlers.ts`, l'import subito dopo il blocco che finisce con
`} from '../services/series'` (riga 48):

```ts
import {
  cancelWindow,
  closeReleases,
  closeWindow,
  getWindow,
  openWindow,
  updateWindow,
} from '../services/repair'
```

E le sei registrazioni subito dopo `'snapshot.import'` (riga 298), prima di
`'series.spending'`:

```ts

  /* --------------------------------------- l'asta di riparazione, Fase 10 */
  // Come per le leghe pluriennali: qui non c'è nessuna logica, le invarianti 21,
  // 22, 23, 24 e 27 stanno dentro le sei funzioni — regola 2. `repair.ts` legge
  // dal contesto solo `db` e `instance.uuid`, e non importa `electron`: è la
  // condizione perché questo file resti caricabile da `coverage.test.ts` sotto
  // Node puro, e `boundaries.sh` non ha nessun ramo per `src/main/services/*`
  // che la faccia rispettare mentre scrivi.
  'repair.open': (input, ctx) => openWindow(input, ctx.db, ctx.instance.uuid),
  'repair.get': (input, ctx) => getWindow(ctx.db, input.leagueId),
  'repair.update': (input, ctx) => updateWindow(input, ctx.db, ctx.instance.uuid),
  'repair.cancel': (input, ctx) => cancelWindow(input, ctx.db, ctx.instance.uuid),
  'repair.closeReleases': (input, ctx) => closeReleases(input, ctx.db, ctx.instance.uuid),
  'repair.close': (input, ctx) => closeWindow(input, ctx.db, ctx.instance.uuid),
```

```bash
npm run typecheck && npm test
```

Esito atteso: verde, e il totale dei test **uguale a N** — questo passo non ne aggiunge
nessuno, ne rimette in piedi uno. `coverage.test.ts` era rosso dal Passo 4 e adesso è
verde: i sei canali e i sei handler coincidono nei due versi, e dichiararne uno senza
registrarlo fa fallire il primo `it`, il contrario il secondo.

Se il totale è **più basso** di N, un file di test non compila e Vitest l'ha buttato via:
è il caso in cui `repair.ts` tira dentro qualcosa che sotto Node non si carica. Il sospetto
numero uno è un `import { Db }` al posto di `import type { Db }`, che porta con sé
`better-sqlite3` e lo fa morire con `NODE_MODULE_VERSION mismatch`.

---

- [ ] **Passo 10: le frasi che contano fino a zero e a uno**

In fondo a `src/shared/errors.test.ts` — che **esiste già** dalla Fase 9, e a cui il Task 2
ha già aggiunto in fondo: aggiungi dopo quello, non ricreare il file. L'import della riga 3
guadagna `releases`, in ordine alfabetico e senza toccare il resto di quello che c'è:

```ts
import {
  errorMessages,
  notices,
  openAnnate,
  pairings,
  releases,
  teamsLeaving,
  unpairedTeams,
} from './errors'
```

In fondo al file:

```ts

/**
 * I tre rami di `releases`, e i due rifiuti della Fase 10 che se la portano
 * dentro — spec §6 gesti 3 e 5.
 *
 * Lo zero è il ramo che vale la prova: senza, «0 svincoli» compila, esce, e lo
 * legge solo chi apre la schermata degli svincoli il primo giorno.
 *
 * Le due frasi dei rifiuti cambiano **anche il verbo** — «C’è già» contro «Ci
 * sono già» — e un ramo che coprisse il solo sostantivo lascerebbe fuori proprio
 * la parola che discorda. Il valore d'oro è scritto per intero e non con un
 * `toContain`: il contratto è la frase, apostrofo tipografico compreso, ed è
 * quello che dieci persone leggono a schermo.
 */
describe('releases', () => {
  it('a zero dice una parola, non una cifra', () => {
    expect(releases(0)).toBe('nessuno svincolo')
  })

  it('conta fino a uno', () => {
    expect(releases(1)).toBe('1 svincolo')
  })

  it('e oltre', () => {
    expect(releases(21)).toBe('21 svincoli')
  })
})

describe('REPAIR_HAS_RELEASES', () => {
  it('a uno concorda il verbo', () => {
    expect(errorMessages.REPAIR_HAS_RELEASES({ n: 1 })).toBe(
      'C’è già 1 svincolo: la riparazione non si annulla più.',
    )
  })

  it('sopra a uno anche', () => {
    expect(errorMessages.REPAIR_HAS_RELEASES({ n: 3 })).toBe(
      'Ci sono già 3 svincoli: la riparazione non si annulla più.',
    )
  })
})

describe('REPAIR_RULES_LOCKED', () => {
  it('a uno concorda il verbo', () => {
    expect(errorMessages.REPAIR_RULES_LOCKED({ n: 1 })).toBe(
      'C’è già 1 svincolo: le regole non si cambiano più.',
    )
  })

  it('sopra a uno anche', () => {
    expect(errorMessages.REPAIR_RULES_LOCKED({ n: 3 })).toBe(
      'Ci sono già 3 svincoli: le regole non si cambiano più.',
    )
  })
})
```

```bash
npm test
npx tsx -e "import {contracts} from './src/shared/contracts'; console.log('canali', Object.keys(contracts).length)"
npx tsx -e "import {errorMessages} from './src/shared/errors'; console.log('codici', Object.keys(errorMessages).length)"
```

Esito atteso: verde, il totale dei test **N + 7**, i canali **69**, i codici **C + 7**. Il
totale che **cala** non è un test che fallisce, è un file che non compila.

Poi rompi le tre guardie, una per volta, e guarda che i test se ne accorgano — che è la
riga del `CLAUDE.md` sulle guardie inerti. Prima conta le occorrenze, perché una mutazione
che colpisce la riga sbagliata muore lo stesso e dichiara coperta una guardia che nessuno
tocca:

```bash
grep -c "'nessuno svincolo'" src/shared/errors.ts
grep -c "'1 svincolo'" src/shared/errors.ts
grep -cF 'C’è già ${releases(1)}: la riparazione' src/shared/errors.ts
```

Devono dire `1`, `1` e `1`. Il terzo `grep` è a virgolette **singole** e con `-F`: fra
virgolette doppie la shell espanderebbe `${releases(1)}` in niente, e il conteggio
uscirebbe `0` — che si legge come «quella riga non c'è» invece che come «ho cercato
un'altra cosa».

**Mutazione 1, il ramo dello zero.** È quella che vale, perché è il ramo che questo task ha
aggiunto e che la prima stesura non aveva.

```bash
perl -pi -e "s/\? 'nessuno svincolo' :/? '0 svincoli' :/" src/shared/errors.ts
npm test -- src/shared/errors.test.ts 2>&1 | grep -E '^ *Tests '
perl -pi -e "s/\? '0 svincoli' :/? 'nessuno svincolo' :/" src/shared/errors.ts
```

Deve dire `1 failed | 6 passed (7)`, e il rosso è «a zero dice una parola, non una cifra».

**Mutazione 2, il ramo dell'uno.** Ne cadono tre, e i due in più sono la prova che i due
rifiuti passano davvero da `releases` invece di scriversi il numero a mano.

```bash
perl -pi -e "s/n === 1 \? '1 svincolo'/n === 1 ? '1 svincoli'/" src/shared/errors.ts
npm test -- src/shared/errors.test.ts 2>&1 | grep -E '^ *Tests '
perl -pi -e "s/n === 1 \? '1 svincoli'/n === 1 ? '1 svincolo'/" src/shared/errors.ts
```

Deve dire `3 failed | 4 passed (7)`: «conta fino a uno», e i due rifiuti a `n: 1`.

**Mutazione 3, il verbo fuori dal frammento.** È il difetto che il `CLAUDE.md` racconta —
il ramo copre il sostantivo e la concordanza gli sta accanto, fuori.

```bash
perl -pi -e 's/C’è già (\$\{releases\(1\)\}: la riparazione)/Ci sono già $1/' src/shared/errors.ts
npm test -- src/shared/errors.test.ts 2>&1 | grep -E '^ *Tests '
perl -pi -e 's/Ci sono già (\$\{releases\(1\)\}: la riparazione)/C’è già $1/' src/shared/errors.ts
```

Deve dire `1 failed | 6 passed (7)`, e il rosso è «REPAIR_HAS_RELEASES a uno concorda il
verbo». Le due espressioni della mutazione 3 sono a virgolette **singole** e usano un gruppo
di cattura: scritte fra virgolette doppie, perl vedrebbe `${releases(1)}` come una propria
interpolazione e morirebbe con `Undefined subroutine &main::releases` — provato, ed è
esattamente ciò che la prima stesura di questo passo faceva.

Le tre coppie sono state provate su un file di scorta che contiene queste righe: la
mutazione cambia una riga sola e l'inversa la riporta identica (`diff` vuoto). Dopo la
terza, rilancia `npm test` intero e rileggi `N + 7` verdi prima di andare avanti.

**Il totale fra parentesi è la cosa da leggere per prima**: se dice `(6)` o meno, la
sostituzione ha rotto la sintassi e Vitest ha scartato il file — che non è una guardia
inerte, è una prova non eseguita.

---

- [ ] **Passo 11: `/prova-servizio`, nei due versi**

I test girano su Node e non possono toccare il database: le sei invarianti di questo file
vivono su indici veri, CHECK veri e righe vere, e si guardano solo qui. E l'harness va
eseguito **nei due versi** — col codice giusto e col codice rotto — perché i numeri giusti
li stampa anche una prova che non prova niente.

```bash
SCRATCH=$(mktemp -d)
cp .claude/skills/prova-servizio/harness.ts "$SCRATCH/repair.ts"
echo "$SCRATCH"
```

Sostituisci il blocco `/* ------ le prove */` in fondo (dal `const P = player(…)` fino alla
fine del file) con questo. Gli import stanno al primo livello — li issa esbuild — e i
percorsi sono assoluti di proposito: il file vive fuori dal progetto e gli alias
`@shared/…` non lo raggiungono.

```ts
import { createLeague } from '/home/edoardocicognani/Code/fanta-help/src/main/services/league'
import {
  assign,
  closeAuction,
  startAuction,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/auction'
import { crystallise } from '/home/edoardocicognani/Code/fanta-help/src/main/services/snapshot'
import {
  cancelWindow,
  closeReleases,
  closeWindow,
  getWindow,
  openWindow,
  updateWindow,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/repair'

const P = player('2026-27', 1, 'Sommer', 'P')
const D = player('2026-27', 1, 'Dimarco', 'D')
const A = player('2026-27', 1, 'Lautaro', 'A')
void D

const SLOTS = { P: 1, D: 1, C: 1, A: 1 }
const squadre = [
  { name: 'Gambe Grosse', manager: null, color: null, isMine: true },
  { name: 'Notte Fonda', manager: null, color: null, isMine: false },
]

function lega(nome: string): number {
  return createLeague(
    {
      name: nome,
      seasonId: '2026-27',
      mode: 'classic',
      auctionFormat: 'call',
      budget: 500,
      minBid: 1,
      slots: SLOTS,
      teams: squadre,
    },
    db,
  ).id
}

const annata = lega('Fanta fotta 2026')
const vergine = lega('Mai cristallizzata')

const mia = (
  conn
    .prepare('select id from fanta_team where league_id = ? order by order_index')
    .all(annata) as any[]
)[0].id

// Prezzi a due e tre cifre e diversi fra loro, non tutti 1: un fissato in cui
// ogni valore è uguale nasconde gli scambi fra campi, e a prezzo 1 le due
// politiche di rimborso danno lo stesso numero.
startAuction({ leagueId: annata }, db, ME)
assign({ leagueId: annata, playerId: P, fantaTeamId: mia, price: 47 }, db, ME)
assign({ leagueId: annata, playerId: A, fantaTeamId: mia, price: 118 }, db, ME)
closeAuction({ leagueId: annata }, db, ME)
crystallise({ leagueId: annata }, db, ME)

const stato = (id: number): string =>
  (conn.prepare('select status from league where id = ?').get(id) as any).status
const azioni = (id: number): string =>
  (conn.prepare('select action from auction_log where league_id = ? order by id').all(id) as any[])
    .map((r) => r.action)
    .join(' · ')
const svincoli = (): number =>
  (conn.prepare('select count(*) as n from player_release').get() as any).n
const finestre = (): number =>
  (conn.prepare('select count(*) as n from repair_window').get() as any).n

console.log(`stato dopo la cristallizzazione: ${stato(annata)}   <- deve essere closed`)
prova('repair.get su un’annata senza finestra', () => String(getWindow(db, annata)))

// Invariante 22, il verso che deve fallire.
prova('open su un’annata mai cristallizzata', () =>
  openWindow(
    { leagueId: vergine, minBid: 1, refundStillInSerieA: 'all', refundGoneFromSerieA: 'half' },
    db,
    ME,
  ),
)

let win = 0
prova('open sull’annata cristallizzata', () => {
  const w = openWindow(
    { leagueId: annata, minBid: 5, refundStillInSerieA: 'all', refundGoneFromSerieA: 'half' },
    db,
    ME,
  )
  win = w.id
  return `fase ${w.phase}, da ${w.openedFrom}, base v${w.baseVersion}, base seq ${w.baseSequence}, minimo ${w.minBid}`
})
console.log(`stato dopo l’apertura: ${stato(annata)}   <- deve essere review`)
console.log(`registro: ${azioni(annata)}   <- deve contenere league.reopen E repair.open`)

// Invariante 21.
prova('open due volte', () =>
  openWindow(
    { leagueId: annata, minBid: 1, refundStillInSerieA: 'all', refundGoneFromSerieA: 'all' },
    db,
    ME,
  ),
)

// Invariante 32, dal lato del rifiuto.
prova('cristallizzare con la riparazione aperta', () => crystallise({ leagueId: annata }, db, ME))

prova('update delle regole con zero svincoli', () =>
  JSON.stringify(updateWindow({ windowId: win, refundStillInSerieA: 'half' }, db, ME)),
)
console.log('   ^ minBid deve essere ancora 5: quello che non arriva non cambia')

/*
  Uno svincolo scritto a mano, e non con `repair.release`: quella funzione la
  scrive il Task 6, e le due guardie che contano — l'invariante 24 e la metà
  dell'invariante 27 che sta qui — non si possono guardare senza almeno una riga
  in `player_release`.
*/
conn
  .prepare(
    'insert into player_release (uuid,window_id,fanta_team_id,player_id,purchase_uuid,price_paid,refund,slot_role,reason,sequence,bought_at,created_at)' +
      " values ('r-1',?,?,?,'p-1',47,24,'P','still_in_serie_a',1,1,1)",
  )
  .run(win, mia, P)

// Le due frasi, lette per intero: «C’è già 1 svincolo…», non il codice.
prova('update con uno svincolo dentro — invariante 27', () =>
  updateWindow({ windowId: win, minBid: 9 }, db, ME),
)
prova('cancel con uno svincolo dentro — invariante 24', () =>
  cancelWindow({ windowId: win }, db, ME),
)
console.log(`finestre ${finestre()} · svincoli ${svincoli()}   <- devono essere 1 e 1`)

conn.prepare('delete from player_release where window_id = ?').run(win)
prova('cancel a zero svincoli', () => {
  cancelWindow({ windowId: win }, db, ME)
  return `finestre rimaste: ${finestre()}`
})
console.log(`stato dopo l’annullamento: ${stato(annata)}   <- deve essere closed, cioè opened_from`)

prova('riaprire dopo l’annullamento', () => {
  const w = openWindow(
    { leagueId: annata, minBid: 5, refundStillInSerieA: 'all', refundGoneFromSerieA: 'half' },
    db,
    ME,
  )
  win = w.id
  return `${w.phase} da ${w.openedFrom}`
})

prova('closeReleases a zero svincoli — legittimo, gesto 7', () => {
  const w = closeReleases({ windowId: win }, db, ME)
  return `${w.phase}, chiusi a ${w.releasesClosedAt !== null}, closedAt ${String(w.closedAt)}`
})

// Invariante 23, tre porte chiuse.
prova('closeReleases due volte', () => closeReleases({ windowId: win }, db, ME))
prova('update in fase bidding', () => updateWindow({ windowId: win, minBid: 2 }, db, ME))
prova('cancel in fase bidding', () => cancelWindow({ windowId: win }, db, ME))

prova('close', () => {
  const w = closeWindow({ windowId: win }, db, ME)
  return `${w.phase}, closedAt ${w.closedAt !== null}`
})
prova('close due volte', () => closeWindow({ windowId: win }, db, ME))

// Invariante 32, dal lato del sì. La lega è in review: si cristallizza la 2.
prova(
  'cristallizzare a riparazione chiusa',
  () => `versione ${crystallise({ leagueId: annata }, db, ME).version}`,
)

prova('un windowId che non esiste', () => closeWindow({ windowId: 9999 }, db, ME))
console.log(`registro finale: ${azioni(annata)}`)
```

Lancia:

```bash
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/repair.ts"
```

Quello che deve uscire, letto riga per riga:

- `stato dopo la cristallizzazione: closed`
- `OK repair.get su un’annata senza finestra  null`
- `RIF open su un’annata mai cristallizzata -> REPAIR_NEEDS_SNAPSHOT :: Cristallizza il resoconto prima di aprire la riparazione.`
- `OK open sull’annata cristallizzata  fase release, da closed, base v1, base seq 2, minimo 5`
- `stato dopo l’apertura: review` e il registro con **tutte e due** `league.reopen` e
  `repair.open`
- `RIF open due volte -> REPAIR_ALREADY_EXISTS :: Questa annata ha già avuto la sua riparazione.`
- `RIF cristallizzare con la riparazione aperta -> REPAIR_NOT_CLOSED`
- `RIF update con uno svincolo dentro -> REPAIR_RULES_LOCKED :: C’è già 1 svincolo: le regole non si cambiano più.`
- `RIF cancel con uno svincolo dentro -> REPAIR_HAS_RELEASES :: C’è già 1 svincolo: la riparazione non si annulla più.`
- `finestre 1 · svincoli 1`
- `stato dopo l’annullamento: closed`
- le tre porte in `bidding` tutte `REPAIR_PHASE_CLOSED`
- `OK cristallizzare a riparazione chiusa  versione 2`
- `RIF un windowId che non esiste -> REPAIR_MISSING :: Questa riparazione non esiste più.`

**Un codice `UNKNOWN` in una qualunque di queste righe è la cosa che questo harness esiste
per trovare**: vuol dire che un CHECK o un `UNIQUE` è scattato prima della guardia, e il
messaggio giusto è sparito.

**Poi i tre versi rotti, che sono quelli che valgono.** Ogni volta: rompi, rilancia,
confronta con la riga qui sotto, rimetti, rilancia una terza volta per vedere che l'uscita
sia tornata quella di prima.

1. In `openWindow`, commenta la riga `reopenInto(tx, input.leagueId, actorUuid, now)`.
   `stato dopo l’apertura` deve passare da `review` a `closed`, e dal registro deve sparire
   `league.reopen`. **Se resta `review` in tutti e due i casi, la prova sta guardando
   altrove** — e allora è la prova a essere rotta, non il codice.
2. Nel `crystallise` di `snapshot.ts`, commenta le due righe dell'invariante 32
   (`const repair = …` e l'`if`). `cristallizzare con la riparazione aperta` deve passare
   da `RIF REPAIR_NOT_CLOSED` a `OK`.
3. In `cancelWindow`, commenta `if (n > 0) raise('REPAIR_HAS_RELEASES', { n })`.
   `cancel con uno svincolo dentro` deve passare a `OK`, e — questa è la metà che si
   dimentica — la riga stampata sotto deve dire `finestre 0 · svincoli 0`: la finestra se
   n'è andata con `ON DELETE cascade` e si è portata dietro lo svincolo, cioè i crediti che
   erano tornati indietro, **senza rimettere nessun acquisto**. È il perché
   dell'invariante 24, e senza quella riga di conteggio l'`OK` da solo sembrerebbe un
   successo.

---

- [ ] **Passo 12: il commit, in due comandi**

Due chiamate e non una con `&&`: un comando negato non esegue niente, nemmeno la parte
prima della `&&`, e un `add && commit` respinto lascia l'indice intatto mentre il commit
successivo prende quello vecchio.

```bash
git add src/main/services/repair.ts src/main/services/snapshot.ts src/main/services/league.ts src/shared/errors.ts src/shared/errors.test.ts src/shared/contracts.ts src/shared/types.ts src/main/ipc/handlers.ts
```

```bash
git status --porcelain
```

Otto file, tutti in `A`/`M`, e niente altro. L'harness sta sotto `$SCRATCH` e non c'entra.

```bash
git commit -m "$(cat <<'EOF'
La riparazione di gennaio si apre, cambia le sue regole finché nessuno ha svincolato, e si annulla senza lasciare tracce

I sei canali repair.* che governano la finestra, col servizio dietro. Aprire una
riparazione su un'annata cristallizzata vuol dire riportarla in revisione, e la
scrittura è quella di «Riapri per modifiche», estratta in reopenInto invece che
copiata: due implementazioni della stessa transizione farebbero sparire dal
registro la riga league.reopen, che è l'unica memoria di quando gli acquisti di
quell'annata sono tornati scrivibili.

L'invariante 21 parla prima di idx_repair_league, per la ragione di sempre — un
UNIQUE constraint failed da dentro una transazione arriva al renderer come
UNKNOWN, dopo che l'interfaccia aveva detto di sì. L'invariante 24 lascia
annullare solo a zero svincoli: la finestra se ne andrebbe in cascata con le
righe che ricordano i crediti tornati indietro, senza rimettere nessun acquisto.
E l'invariante 32 è il terzo controllo di crystallise, accanto ai due che aveva:
una fotografia scattata a metà riparazione mostrerebbe le rose senza i giocatori
appena svincolati e senza quelli non ancora ricomprati, e non si potrebbe più
correggere.

Fase e timbro viaggiano nello stesso UPDATE, perché repair_window_phase_times è
immediato e non differibile. E league.list impara a dire in che fase è la
riparazione: la finestra vive dentro review, quindi lo stato da solo direbbe «in
revisione» dal primo svincolo all'ultimo acquisto.

releases() conta fino a zero e a uno, perché i suoi lettori sono quattro e due di
loro incontrano numeri diversi: «nessuno svincolo» in cima alla schermata, «C'è
già 1 svincolo» dentro i due rifiuti che contano.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: Lo svincolo cancella l'acquisto e ne congela tutto

L'altra metà di `repair.ts`: la lavagna degli svincoli e i due gesti che la muovono. È il
task in cui un acquisto smette di esistere, e per questo è anche il task in cui **niente di
quell'acquisto può restare da rileggere**: prezzo, ruolo di slot, sequenza, uuid, data e
ragione vengono copiati nella riga di svincolo nella stessa transazione che cancella
`purchase`. Il perché non è prudenza generica, è misurato al Passo 2.

**File:**
- Modifica: `src/main/services/repair.ts` — in fondo al file che il Task 5 ha creato: le tre
  funzioni `releaseBoard`, `releasePlayer`, `undoRelease`, la guardia esportata
  `requireReleasePhase` e due aiutanti privati (`policyFor`, `roleOrder`)
- Modifica: `src/shared/contracts.ts` — la costante `RELEASE_REASON`, quattro schemi zod
  (`releasableRow`, `releasedRow`, `releaseBoardTeam`, `releaseBoard`) accanto a
  `repairWindow` del Task 5, e i tre canali in fondo al blocco della riparazione
- Modifica: `src/shared/types.ts` — i quattro alias derivati, sotto quelli della riparazione
  del Task 5
- Modifica: `src/shared/errors.ts` — **tre codici, scritti per esteso in questo task**:
  `PLAYER_ALREADY_RELEASED` (`{ team: string }`), `REPAIR_RELEASES_CLOSED` (senza parametri)
  e `RELEASE_MISSING` (senza parametri). Non `REPAIR_MISSING`, che è del Task 5: il Passo 3
  verifica che ci sia e non lo riscrive
- Modifica: `src/main/ipc/handlers.ts` — l'import da `../services/repair` e i tre handler
- Test: **nessun file di test nuovo.** `src/main/ipc/coverage.test.ts` copre i tre canali da
  sé, ed è esaustivo per costruzione: `HandlerMap` è `{ [C in Channel]: Handler<C> }`
  (`handlers.ts:148`), quindi un canale senza handler non compila prima ancora di fallire.
  L'aritmetica pura — `refundOf`, `sunkOf`, `creditsOf` — ha già i suoi test dai Task 1 e 2.
  La prova vera è l'harness del Passo 11, eseguito **nei due versi** al Passo 12: i test
  girano su Node e non possono toccare il database.

*(I numeri di riga citati sono quelli di `main` a `24fc400`, prima dei Task 1-5. Dopo il Task
5 `contracts.ts`, `errors.ts` e `handlers.ts` si sono allungati: gli ancoraggi che contano
sono i frammenti citati, non i numeri.)*

**Interfacce:**

- *Consuma, dai task precedenti:*
  - `refundOf(pricePaid: number, policy: RefundPolicy): number` · `sunkOf(pricePaid: number,
    refund: number): number` · `creditsOf(budget: number, spent: number, sunk: number): number`
    · `REFUND_POLICIES`, `type RefundPolicy`, `RELEASE_REASONS`, `type ReleaseReason`,
    `REPAIR_PHASES`, `type RepairPhase` — tutti da `src/shared/domain.ts` (Task 1 e 2).
  - Le tabelle Drizzle `repairWindow` e `playerRelease` da `src/main/db/schema.ts` (Task 3),
    con le colonne della migrazione `0005`: `repairWindow` = `id, uuid, leagueId, phase,
    openedFrom, baseVersion, baseSequence, minBid, refundStillInSerieA, refundGoneFromSerieA,
    openedAt, releasesClosedAt, closedAt`; `playerRelease` = `id, uuid, windowId, fantaTeamId,
    playerId, purchaseUuid, pricePaid, refund, slotRole, reason, sequence, boughtAt, createdAt`.
    In `playerRelease` le due colonne `slotRole` e `reason` sono dichiarate con
    `text(..., { enum: ... })`, quindi dal lato TypeScript sono già le due unioni strette e
    **non servono `as`** per rileggerle.
  - Lo schema zod `repairWindow` (non esportato) e il tipo `RepairWindow` (Task 5), che questo
    task incastona dentro `releaseBoard` senza ridefinirli.
  - Il codice `REPAIR_MISSING` (Task 5), con la frase «Questa riparazione non esiste più.», e
    `REPAIR_PHASE_CLOSED` (Task 5). Il Passo 3 verifica che ci siano e **non li riscrive**:
    una chiave ripetuta dentro `errorMessages` è un TS1117, non una fusione.
  - Da `repair.ts` del Task 5: `type Reader = Pick<Db, 'select'>`, l'aiutante che legge una
    riga `repair_window` per id e rifiuta se non c'è (`requireWindow`), e quello che la
    traduce nel DTO del confine (`toWindow`). Il Passo 1 dice come trovarli e cosa fare
    nei due casi in cui `requireWindow` può essere stata scritta.
  - `releases(n: number): string` da `src/shared/errors.ts` (Task 5), **a tre rami**:
    `n === 0` dà «nessuno svincolo», `n === 1` dà «1 svincolo», il resto «N svincoli».
    Questo task non la chiama: la nomina qui perché il Passo 3 apre `errors.ts` e la deve
    **lasciare stare**. Riscriverla senza il ramo dello zero è la forma che questo file ha
    già sbagliato una volta, e l'intestazione della lavagna del Task 13 la stampa proprio a
    zero, il primo giorno.
- *Dal codice esistente:* `raise<C extends ErrorCode>(code: C, ...args: ErrorParams<C>): never`
  (`src/shared/errors.ts:942`) · `log(on: Pick<Db, 'insert'>, leagueId: number, phase:
  'auction' | 'review', action: string, payload: unknown, actorUuid: string): void`
  (`src/main/services/log.ts:20`) · le tabelle `league`, `fantaTeam`, `purchase`, `player` ·
  i codici già esistenti `PURCHASE_MISSING` (`errors.ts:359`), `LEAGUE_MISSING`
  (`errors.ts:296`), `PLAYER_ALREADY_OWNED` (`errors.ts:203`).
- *Produce, per i task dopo:*
  - `releaseBoard(on: Reader, windowId: number): ReleaseBoard` — la lettura, riusabile
    **dentro una transazione**, perché è quello che i due gesti restituiscono.
  - `releasePlayer(input: Input<'repair.release'>, db: Db, actorUuid: string): ReleaseBoard`
  - `undoRelease(input: Input<'repair.undoRelease'>, db: Db, actorUuid: string): ReleaseBoard`
  - `requireReleasePhase(win: RepairWindow): void`, esportata: è la guardia dell'invariante 25
    dal lato degli svincoli. La chiama il task della popolazione comprabile, che scrive
    `requireBuyableInWindow` accanto a lei nello stesso file.
  - In `src/shared/errors.ts`: `PLAYER_ALREADY_RELEASED: (p: { team: string }) => string`,
    `REPAIR_RELEASES_CLOSED: () => string`, `RELEASE_MISSING: () => string`. Li consumano il
    task della popolazione comprabile e il task della schermata degli svincoli.
  - I tipi `ReleaseBoard`, `ReleaseBoardTeam`, `ReleasableRow`, `ReleasedRow` in
    `src/shared/types.ts`, che sono **tutto** quello che la schermata degli svincoli
    (spec §6 gesto 5) consuma.
  - I tre canali `repair.board`, `repair.release`, `repair.undoRelease`.

---

- [ ] **Passo 1: Le due misure di partenza, e la ricognizione di `repair.ts`**

Due numeri e una lettura, prima di scrivere una riga.

I numeri non sono decorativi: il totale dei test è l'unico modo di distinguere «una guardia
inerte» da «un file che Vitest ha scartato perché non compila», e un file scartato mostra
*meno* test, non test rossi. Il numero va **misurato adesso**, non ricordato: i task prima di
questo ne hanno aggiunti, e un atteso assoluto preso da `main` sarebbe sbagliato in un modo
che non si vede.

```bash
cd /home/edoardocicognani/Code/fanta-help
npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
npx tsx -e "import {contracts} from './src/shared/contracts'; console.log(Object.keys(contracts).length)"
```

- Il primo comando dà due righe: **segna il totale dei test, chiamalo N.** Alla fine del task
  deve dire N, non meno: questo task non aggiunge test, e un totale più basso vuol dire che un
  file ha smesso di compilare.
- Il secondo dà il numero dei canali: **chiamalo M.** Deve dire **69** — i 63 di `main` più i
  sei del Task 5. Se dice 63 il Task 5 non è atterrato e questo task non ha il file su cui
  lavorare: **fermati e dillo.** Alla fine del task deve dire M+3.

`npx tsx` e non `node --experimental-strip-types`: `contracts.ts` importa `./snapshot` e
`./domain` **senza estensione**, e il caricatore ESM di Node non le risolve — muore con
`ERR_MODULE_NOT_FOUND` su un percorso che esiste, che si legge come un file mancante e non
come una regola di risoluzione. `tsx` risolve sia quelle sia l'alias `@shared`.

Poi la ricognizione. Chi esegue questo task non ha visto scrivere il precedente, e
`repair.ts` **esiste già**: la prima metà del servizio ci vive. Tre cose servono anche a te, e
riscriverne una seconda con lo stesso ruolo è il modo in cui un campo aggiunto domani a
`RepairWindow` raggiunge un canale e non l'altro.

```bash
cd /home/edoardocicognani/Code/fanta-help
ls -l src/main/services/repair.ts
grep -n "^type \|^export type \|^function \|^export function " src/main/services/repair.ts
grep -n "export type RepairWindow" src/shared/types.ts
```

Cosa cercare, e cosa fare:

| Se nel file c'è… | Fai |
|---|---|
| `type Reader = Pick<Db, 'select'>` | riusalo, non ridichiararlo |
| `export function requireWindow(on: Reader, windowId: number): RepairWindow` | **è il caso previsto**: tutto il codice sotto è scritto su `RepairWindow`, usala com'è |
| `requireWindow` che torna la **riga grezza** (`typeof repairWindow.$inferSelect` o simile) | allora nel file c'è per forza anche `toWindow`, perché `repair.get` risponde col DTO: scrivi **una volta sola**, in cima al tuo blocco, `function windowFor(on: Reader, windowId: number): RepairWindow { return toWindow(requireWindow(on, windowId)) }` e chiama `windowFor` nei tre punti dove sotto scrivo `requireWindow`. Non riscrivere le firme sotto sulla riga grezza: `RepairWindow` porta gli stessi tredici campi già ristretti ai loro tipi, e la riga grezza no |
| `requireReleasePhase` già scritta | **non riscriverla**: verifica solo che rifiuti come dice il Passo 6 — `bidding` → `REPAIR_RELEASES_CLOSED`, `done` → `REPAIR_PHASE_CLOSED` — e salta quel blocco |
| nessun `requireWindow` e nessun `toWindow` | il Task 5 non è atterrato: **fermati e dillo**. Metà di quello che scrivi qui non avrebbe su cosa poggiare |

`export type RepairWindow` deve esistere in `src/shared/types.ts`. Se non c'è, vale la
riga qui sopra: fermati.

---

- [ ] **Passo 2: Guarda con i tuoi occhi perché si congela invece di rileggere**

Questo passo non scrive niente: stabilisce il fatto su cui poggia tutto il resto del task. Se
lo salti, al Passo 7 il congelamento di sei colonne sembrerà zelo.

```bash
cd /home/edoardocicognani/Code/fanta-help
sed -n '345,375p' src/main/services/listone-import.ts
```

Quello che deve leggersi, e che va letto due volte:

```ts
    for (const row of reading.rows) {
      const columns = {
        …
        roleClassic: row.roleClassic,
        …
        delistedAt: null,
      }

      tx.insert(player)
        .values(columns)
        .onConflictDoUpdate({
          target: [player.seasonId, player.sourceId],
          set: columns,
        })
        .run()
    }
```

`columns` è **insieme** i valori da inserire e il `set` dell'`onConflictDoUpdate`
(`roleClassic` alla riga 353, `delistedAt: null` alla 360, `set: columns` alla 373). Quindi a
ogni reimport del listone dentro la stessa stagione — che è esattamente il gesto 1 di questa
fase, il listone di gennaio — succedono due cose:

1. **`role_classic` viene riscritto** con quello del listone nuovo. Un difensore diventato
   centrocampista a gennaio è un caso normale, non un errore.
2. **`delisted_at` torna a `null`** per tutti. Misurato nella spec §4: un reimport identico
   della 2026-27 riporta a `null` tutti e ventiquattro i delistati.

E la stessa forma vive in un secondo file: `src/main/services/dataset-import.ts`, dove
`carried` (riga 346) porta `roleClassic` alla 353 e `delistedAt: null` alla 362, e l'upsert
sta alla 379-381.

Ne segue, per lo svincolo:

- **`slot_role` si congela**, o uno svincolo riletto a marzo direbbe che si è liberato uno
  slot che non si è liberato. È lo stesso motivo per cui `purchase.slot_role` esiste già come
  colonna copiata dal giocatore (`auction.ts:402`, «invariant 6 made impossible to break»):
  qui si copia dalla copia.
- **`reason` si congela**, perché la sola sorgente da cui la si potrebbe ridurre —
  `player.delisted_at` — si azzera da sola, e perché la risposta 3 della spec dice che «il
  listone propone, **l'utente conferma**»: la conferma non sta nel listone da nessuna parte.
- E il resto — `price_paid`, `purchase_uuid`, `sequence`, `bought_at` — si congela perché la
  riga `purchase` da cui verrebbe **non esisterà più**.

---

- [ ] **Passo 3: I tre codici che scrivi tu, e i due che devono già esserci**

Cinque codici servono a questo task, e si dividono in due gruppi che vanno verificati
**separatamente**. Un `grep` unico su cinque nomi risponde con un elenco parziale e non dice
quale manca: è la forma del silenzio che si legge come una risposta.

I due del Task 5, che devono esserci:

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -n "^  REPAIR_MISSING:" src/shared/errors.ts
grep -n "^  REPAIR_PHASE_CLOSED:" src/shared/errors.ts
```

Due comandi e non uno, così il silenzio nomina il colpevole. Ognuno deve dare **una** riga. Il
pattern è ancorato a due spazi e ai due punti perché è la forma della **dichiarazione** dentro
`errorMessages`: il solo nome combacia anche dentro un docblock, e trovarlo lì si leggerebbe
come conferma. Se uno dei due manca, il Task 5 non è atterrato: **fermati e dillo**, non
scriverli qui — sono suoi, e duplicare una chiave dentro `errorMessages` è un TS1117.

I tre di questo task, che **non** devono esserci:

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -n "^  PLAYER_ALREADY_RELEASED:\|^  REPAIR_RELEASES_CLOSED:\|^  RELEASE_MISSING:" src/shared/errors.ts
```

Atteso: **nessuna riga**. Se una c'è, quel codice l'ha già scritto qualcun altro: apri la sua
frase, e se dice la stessa cosa saltala invece di riscriverla.

Poi il blocco, in fondo a `errorMessages`, subito **prima** del `} as const` — che su `main`
sta alla riga 496, dopo `SEASON_TAKEN_IN_SERIES`, e dopo il Task 5 sta più in basso, in fondo
al blocco della riparazione:

```ts

  /* gli svincoli della riparazione — Fase 10, invarianti 25 e 26 */
  /**
   * Invariante 26, metà applicativa: un giocatore si svincola al più una volta
   * per finestra.
   *
   * `idx_release_player` è UNIQUE su (window_id, player_id) e lo farebbe
   * rispettare da sé, ed è proprio per questo che il codice esiste: da dentro una
   * transazione un `UNIQUE constraint failed` arriva al renderer come `UNKNOWN`,
   * cioè «Qualcosa non ha funzionato», dopo che l'interfaccia aveva detto di sì.
   * È la regola del documento 3 §3 — «un vincolo dello schema senza un codice
   * accanto è un messaggio che sparisce».
   *
   * Porta il nome della squadra, e la spec §6 gesto 5 scrive la frase più corta,
   * «È già svincolato.». È la stessa frase senza il soggetto, e il soggetto è
   * quello che chiude la questione: la lavagna mostra **tutte** le rose insieme,
   * quindi «chi» l'ha lasciato andare è l'unica cosa che chi legge non ha già
   * sotto gli occhi. Il precedente è `PLAYER_ALREADY_OWNED` (`:203`), che per la
   * stessa ragione nomina la squadra e il prezzo invece di dire «è già di
   * qualcuno».
   */
  PLAYER_ALREADY_RELEASED: (p: { team: string }) => `${p.team} l’ha già svincolato.`,
  /**
   * Invariante 25 dal lato degli svincoli: in fase `bidding` non si svincola più.
   *
   * Due frasi e non una per le due fasi che rifiutano, perché mandano in due
   * posti diversi. Questa dice che il gesto giusto adesso è un altro — si compra
   * — e quella di `REPAIR_PHASE_CLOSED` dice che non c'è più niente da fare.
   * Parola per parola dalla spec §6 gesto 5.
   */
  REPAIR_RELEASES_CLOSED: () => 'Gli svincoli sono chiusi: adesso si compra.',
  /**
   * Lo svincolo non c'è più: una lavagna rimasta aperta su una riga che nel
   * frattempo qualcun altro ha annullato, o due «Annulla» sulla stessa riga.
   *
   * Come `PURCHASE_MISSING` (`:359`) e `REPAIR_MISSING`, constata e basta, e usa
   * lo stesso verbo di tutta la famiglia: «non esiste più». `repair.undoRelease`
   * cancella la riga per davvero — non lascia nessun segnaposto — quindi senza
   * questo codice il `.get()` tornerebbe `undefined` e la riga dopo leggerebbe
   * una proprietà di `undefined`: un TypeError che attraversa il confine come
   * `UNKNOWN`.
   */
  RELEASE_MISSING: () => 'Questo svincolo non esiste più.',
```

Gli apostrofi sono quelli tipografici ’ (U+2019), come tutto il file: ce n'è uno in
«l’ha già svincolato».

**Non toccare `releases(n)`**, che sta più su nello stesso file e l'ha scritta il Task 5 a tre
rami, lo zero compreso. Non serve a questo task, e riscriverla senza il ramo dello zero
farebbe stampare «0 svincoli» all'intestazione della lavagna il primo giorno.

---

- [ ] **Passo 4: `RELEASE_REASON`, i quattro schemi zod e i tre canali in `src/shared/contracts.ts`**

Prima l'import in cima al file. Il Task 5 l'ha già portato a:

```ts
import { CLASSIC_ROLES, LEAGUE_STATUSES, REFUND_POLICIES, REPAIR_PHASES } from './domain'
```

Serve anche `RELEASE_REASONS`, in ordine alfabetico fra le due che ci sono già:

```ts
import {
  CLASSIC_ROLES,
  LEAGUE_STATUSES,
  REFUND_POLICIES,
  RELEASE_REASONS,
  REPAIR_PHASES,
} from './domain'
```

Poi, **accanto allo schema `repairWindow` del Task 5** (cercalo con
`grep -n "const repairWindow = z.object" src/shared/contracts.ts`), subito sotto:

```ts
/**
 * `RELEASE_REASON` sta qui e non in linea nei tre punti che lo usano, come `ROLE`
 * alla riga 18: un `z.enum` ripetuto è un elenco chiuso scritto tre volte.
 */
const RELEASE_REASON = z.enum(RELEASE_REASONS)

/**
 * One purchase a team could still release, and what releasing it would give back.
 *
 * `refundIfReleased` is computed by the main process with the very same
 * `refundOf` that the release will write — document §6 gesture 5 asks for that in
 * one line, "così la cifra letta prima di confermare è quella scritta". A
 * renderer that did the arithmetic itself would be a second implementation of
 * rounding, and the day the policy changed only one of the two would follow.
 *
 * `proposedReason` is the listone's proposal, never the answer: `player.delisted_at`
 * is not null means "gone from Serie A". The person running the repair confirms
 * or flips it, per answer 3 — and confirming includes saying no. Flipping it in
 * the panel changes the figure, and the panel recomputes it with the same pure
 * `refundOf`: both policies travel on `ReleaseBoard.window`, which is why the
 * window is part of the board and not a separate fetch.
 */
const releasableRow = z.object({
  purchaseId: z.number().int(),
  playerId: z.number().int(),
  playerName: z.string(),
  pricePaid: z.number().int(),
  slotRole: ROLE,
  proposedReason: RELEASE_REASON,
  refundIfReleased: z.number().int(),
})

/**
 * One release already made: the frozen row, not a join back to the player.
 *
 * `slotRole` and `reason` come from `player_release` and never from `player`,
 * and that is the whole point of the table — the January listone rewrites
 * `role_classic` and clears `delisted_at` on every reimport
 * (`listone-import.ts:345-375`). `pricePaid` has nowhere else left to come from:
 * the purchase row was deleted.
 *
 * `playerName` is the one field read live, because a name is what a person
 * recognises and `player.name` is not rewritten into something else — the upsert
 * overwrites it with the same surname. It is the surname: the listone names by
 * surname, with an initial when ambiguous.
 */
const releasedRow = z.object({
  id: z.number().int(),
  uuid: z.string(),
  playerId: z.number().int(),
  playerName: z.string(),
  pricePaid: z.number().int(),
  refund: z.number().int(),
  slotRole: ROLE,
  reason: RELEASE_REASON,
})

/**
 * One team on the release board: what it can still let go, what it has let go,
 * and the three numbers its header prints.
 *
 * The header of §6 gesture 5 is "Gambe Grosse · svincolati 3 · recuperati 24 · in
 * mano 62", with the label before the figure so no word has to agree with a
 * number, and with the zeroes spelled out rather than the row disappearing.
 * `releasedCount` is `released.length` and travels anyway, beside `refunded` and
 * `credits`, which the renderer could not compute at all: `credits` needs the
 * league budget, and the budget is not on this board.
 *
 * `credits` is `creditsOf(budget, spent, sunk)` — invariant 28, the app's single
 * subtraction. `sunk` is not a field here because it never appears alone on this
 * screen: it is the January report that prints "spesi · bruciati · in mano".
 */
const releaseBoardTeam = z.object({
  teamId: z.number().int(),
  name: z.string(),
  color: z.string().nullable(),
  releasable: z.array(releasableRow),
  released: z.array(releasedRow),
  releasedCount: z.number().int(),
  refunded: z.number().int(),
  credits: z.number().int(),
})

/**
 * The whole release screen in one answer, like `auctionState` for the auction.
 *
 * The window travels with it because three things on the screen depend on it and
 * none of them is derivable from the teams: which phase we are in (the buttons),
 * the two refund policies (the figure under a flipped toggle) and the minimum bid
 * of the repair. A second fetch for those would let the board and the window
 * disagree for one render — and the field they would disagree on is money.
 */
const releaseBoard = z.object({
  window: repairWindow,
  teams: z.array(releaseBoardTeam),
})
```

Poi i tre canali, **in fondo al blocco della riparazione**: dopo `'repair.close'` e prima del
commento `/* i confronti fra annate — spec §7 */`, che su `main` sta alla riga 1513.

```ts

  /**
   * The release board, read-only. Every roster, every price paid, and what each
   * release would give back — document §6 gesture 5.
   */
  'repair.board': {
    input: z.object({ windowId: z.number().int() }),
    output: releaseBoard,
  },

  /**
   * One release: the purchase row is deleted and a `player_release` written in its
   * place, in one transaction — invariant 26.
   *
   * `reason` is an input because it is the *confirmed* one (answer 3): the board
   * proposes what the listone says, and this channel carries what the person
   * decided. The refund is **not** an input and never will be: it is invariant 27,
   * and a refund that travelled in the request would be a policy the renderer
   * could rewrite.
   *
   * Answers with the whole board, like every mutation of T11 and T13: one release
   * changes the roster it left, the credits in that team's header, and the count
   * at the top of the screen.
   */
  'repair.release': {
    input: z.object({
      windowId: z.number().int(),
      purchaseId: z.number().int(),
      reason: RELEASE_REASON,
    }),
    output: releaseBoard,
  },

  /**
   * The exact inverse — same uuid, same price, same sequence, same date. Only in
   * phase `release`: once the bidding is open, a purchase put back would be a
   * player possibly already bought by somebody else.
   */
  'repair.undoRelease': {
    input: z.object({ releaseId: z.number().int() }),
    output: releaseBoard,
  },
```

---

- [ ] **Passo 5: I quattro alias in `src/shared/types.ts`**

Sotto quelli della riparazione lasciati dal Task 5:

```ts
/**
 * La lavagna degli svincoli, documento §6 gesto 5. Derivata dal contratto e non
 * riscritta accanto: se il canale cambia forma, TypeScript rompe dalle due parti
 * nello stesso momento.
 */
export type ReleaseBoard = Output<'repair.board'>
export type ReleaseBoardTeam = ReleaseBoard['teams'][number]
/** Un acquisto ancora in rosa, con quanto tornerebbe indietro a svincolarlo. */
export type ReleasableRow = ReleaseBoardTeam['releasable'][number]
/** Uno svincolo già fatto: la riga congelata, non un giro sul giocatore. */
export type ReleasedRow = ReleaseBoardTeam['released'][number]
```

---

- [ ] **Passo 6: La guardia di fase, i due aiutanti, e `releaseBoard`**

In fondo a `src/main/services/repair.ts`. Prima gli import: **aggiungi a quelli che il Task 5
ha già lasciato solo ciò che manca**, senza ridichiarare un import che c'è già — `noUnusedLocals`
è acceso e un doppione è un errore, non un avviso.

```ts
import { randomUUID } from 'node:crypto'
import { and, asc, eq } from 'drizzle-orm'
import type { Input } from '@shared/contracts'
import {
  CLASSIC_ROLES,
  creditsOf,
  refundOf,
  sunkOf,
  type ClassicRole,
  type RefundPolicy,
  type ReleaseReason,
} from '@shared/domain'
import { raise } from '@shared/errors'
import type { ReleaseBoard, ReleaseBoardTeam, RepairWindow } from '@shared/types'
import type { Db } from '../db/client'
import { fantaTeam, league, player, playerRelease, purchase } from '../db/schema'
import { log } from './log'
```

Poi la guardia di fase e i due aiutanti privati. **Salta `requireReleasePhase` se il Passo 1
l'ha trovata**; gli altri due sono di questo task e non esistono.

```ts
/**
 * Invariant 25 from the release side: you let players go while the releases are
 * open, and never after.
 *
 * Two refusals and not one, because they send you to two different places. In
 * `bidding` the releases are closed and the auction is running — "adesso si
 * compra" — and the gesture that would fix it is a different screen. In `done`
 * the repair is over and nothing moves: that is the phase machine of invariant
 * 23, which only goes forwards.
 *
 * The switch is exhaustive on purpose: a fourth phase added to `REPAIR_PHASES`
 * stops compiling here instead of falling through to "allowed". No fallthrough
 * either, with `noFallthroughCasesInSwitch` on: `raise` is annotated `: never`,
 * so the compiler knows those two clauses do not reach their end.
 */
export function requireReleasePhase(win: RepairWindow): void {
  switch (win.phase) {
    case 'release':
      return
    case 'bidding':
      raise('REPAIR_RELEASES_CLOSED')
    case 'done':
      raise('REPAIR_PHASE_CLOSED')
  }
}

/**
 * Which of the two policies applies to a reason — the only place that chooses.
 *
 * Answer 6 makes them two independent settings, and the whole point of splitting
 * them is that they can differ: a league can give everything back to whoever is
 * still in Serie A and half to whoever has been sold abroad, or the other way
 * round. Reading one of the two directly at the call site is how the reason would
 * stop mattering — and it would not fail anything, because on a league that set
 * both to the same value the two are indistinguishable.
 */
function policyFor(win: RepairWindow, reason: ReleaseReason): RefundPolicy {
  return reason === 'gone_from_serie_a' ? win.refundGoneFromSerieA : win.refundStillInSerieA
}

/**
 * P, D, C, A — the order of the grid, not the alphabet.
 *
 * Sorting in TypeScript and not in SQL: `order by slot_role` is text ordering and
 * would put the strikers first and the goalkeepers last, on a screen where every
 * other roster in the app reads top-down P D C A.
 */
function roleOrder(role: ClassicRole): number {
  return CLASSIC_ROLES.indexOf(role)
}
```

E infine la lettura:

```ts
/**
 * Everything the release screen of document §6 gesture 5 draws, in one answer.
 *
 * Takes a `Reader` and not a `Db` because the two mutations below return it from
 * *inside* their own transaction: a board read after the commit would be a second
 * connection's view of a write that has just happened, and the release the person
 * has just confirmed could be missing from the answer to their own click.
 *
 * The arithmetic is not here. `refundOf`, `sunkOf` and `creditsOf` are the pure
 * functions of shared/domain.ts, and `credits` is invariant 28: budget minus
 * spent minus sunk, with the single implementation the invariant names. What this
 * file does is the I/O around them — four selects, one loop.
 */
export function releaseBoard(on: Reader, windowId: number): ReleaseBoard {
  const win = requireWindow(on, windowId)

  const annata = on
    .select({ budget: league.budget })
    .from(league)
    .where(eq(league.id, win.leagueId))
    .get()
  if (!annata) raise('LEAGUE_MISSING')

  const teams = on
    .select({ id: fantaTeam.id, name: fantaTeam.name, color: fantaTeam.color })
    .from(fantaTeam)
    .where(eq(fantaTeam.leagueId, win.leagueId))
    .orderBy(fantaTeam.orderIndex)
    .all()

  /**
   * The live purchases, joined to the player only for the name and for
   * `delisted_at`, which is what proposes the reason.
   *
   * By `purchase.player_id` and never by `identity_key`: the same player carries
   * the same key in every season, so a lookup by key with two listoni installed
   * would hook the wrong year — club and role included. The purchase already
   * holds the foreign key to the right row.
   */
  const bought = on
    .select({
      purchaseId: purchase.id,
      fantaTeamId: purchase.fantaTeamId,
      playerId: purchase.playerId,
      price: purchase.price,
      slotRole: purchase.slotRole,
      playerName: player.name,
      delistedAt: player.delistedAt,
    })
    .from(purchase)
    .innerJoin(player, eq(purchase.playerId, player.id))
    .where(eq(purchase.leagueId, win.leagueId))
    .all()

  /**
   * The releases of this window, in the order they were made.
   *
   * `created_at` and then `id`, because two releases confirmed inside the same
   * millisecond are not impossible and a tie on the timestamp alone would leave
   * their order to the query planner — the list carries an "annulla" on every
   * row, and a list that reshuffles between two renders is a list you click
   * wrong.
   */
  const released = on
    .select({
      id: playerRelease.id,
      uuid: playerRelease.uuid,
      fantaTeamId: playerRelease.fantaTeamId,
      playerId: playerRelease.playerId,
      pricePaid: playerRelease.pricePaid,
      refund: playerRelease.refund,
      slotRole: playerRelease.slotRole,
      reason: playerRelease.reason,
      playerName: player.name,
    })
    .from(playerRelease)
    .innerJoin(player, eq(playerRelease.playerId, player.id))
    .where(eq(playerRelease.windowId, win.id))
    .orderBy(asc(playerRelease.createdAt), asc(playerRelease.id))
    .all()

  const rows: ReleaseBoardTeam[] = teams.map((team) => {
    const mine = bought.filter((p) => p.fantaTeamId === team.id)
    const gone = released.filter((r) => r.fantaTeamId === team.id)

    let spent = 0
    for (const p of mine) spent += p.price

    let sunk = 0
    let refunded = 0
    for (const r of gone) {
      refunded += r.refund
      sunk += sunkOf(r.pricePaid, r.refund)
    }

    return {
      teamId: team.id,
      name: team.name,
      color: team.color,
      releasable: mine
        .map((p) => {
          // Invariant 29 read from the listone's side: he is out of the listone,
          // so the proposal is "gone from Serie A". It is a proposal and not a
          // fact — answer 3 — and the confirmed one is what `repair.release`
          // writes.
          const proposedReason: ReleaseReason =
            p.delistedAt !== null ? 'gone_from_serie_a' : 'still_in_serie_a'
          return {
            purchaseId: p.purchaseId,
            playerId: p.playerId,
            playerName: p.playerName,
            pricePaid: p.price,
            slotRole: p.slotRole,
            proposedReason,
            // The same function the release will call, with the same policy.
            refundIfReleased: refundOf(p.price, policyFor(win, proposedReason)),
          }
        })
        .sort(
          (a, b) =>
            roleOrder(a.slotRole) - roleOrder(b.slotRole) ||
            b.pricePaid - a.pricePaid ||
            a.playerName.localeCompare(b.playerName),
        ),
      released: gone.map((r) => ({
        id: r.id,
        uuid: r.uuid,
        playerId: r.playerId,
        playerName: r.playerName,
        pricePaid: r.pricePaid,
        refund: r.refund,
        slotRole: r.slotRole,
        reason: r.reason,
      })),
      releasedCount: gone.length,
      refunded,
      credits: creditsOf(annata.budget, spent, sunk),
    }
  })

  return { window: win, teams: rows }
}
```

Nessun `as` su `slotRole` e su `reason`: le due colonne sono dichiarate in `schema.ts` con
`text(..., { enum: … })`, quindi Drizzle le tipizza già come le due unioni strette. Il
vincolo vero però non è quello — un `enum` di Drizzle emette **zero** SQL — sono i `CHECK`
della migrazione `0005`, e l'assenza degli `as` dice che quei CHECK hanno già filtrato la
riga.

*(Se il Passo 1 ti ha fatto scrivere `windowFor`, la prima riga di `releaseBoard` è
`const win = windowFor(on, windowId)`.)*

---

- [ ] **Passo 7: `releasePlayer`, la transazione che cancella e congela**

Sotto `releaseBoard`:

```ts
/**
 * Invariant 26: one release, one transaction. The purchase row goes, a
 * `player_release` takes its place carrying everything the purchase knew.
 *
 * The row is **deleted** and not marked, and the reason is written in the schema
 * of document 1: `idx_purchase_player` is a unique index on (league, player), so
 * a soft-deleted purchase would keep the player owned for ever and the repair
 * auction — where somebody else is meant to buy him back — could never happen.
 * The same argument the undo of T13 already makes.
 *
 * Six columns are copied rather than left to be read back later, and the reason is
 * not caution: the January listone rewrites `player.role_classic` and clears
 * `player.delisted_at` on every reimport (`listone-import.ts:345-375`,
 * `dataset-import.ts:379-381`), and the purchase itself will not exist to be read.
 * What is frozen is what the undo needs to be an *exact* inverse — uuid,
 * sequence, price, date — plus the two facts that would drift: the slot role and
 * the confirmed reason.
 *
 * The refund is computed here and never travels in the request: invariant 27.
 * The board showed a figure a moment ago and this writes the same one, because
 * both call `refundOf` with the policy `policyFor` picks — one function, one
 * choice, two callers.
 */
export function releasePlayer(
  input: Input<'repair.release'>,
  db: Db,
  actorUuid: string,
): ReleaseBoard {
  return db.transaction((tx) => {
    const win = requireWindow(tx, input.windowId)
    requireReleasePhase(win)

    /**
     * Scoped by the window's league and not by id alone, like the reads in
     * auction.ts: a board left open on another annata would otherwise write its
     * releases into this one, and no index would catch it — `player_release` is
     * unique on (window, player), and those would be two different windows.
     */
    const bought = tx
      .select({
        id: purchase.id,
        uuid: purchase.uuid,
        fantaTeamId: purchase.fantaTeamId,
        playerId: purchase.playerId,
        price: purchase.price,
        slotRole: purchase.slotRole,
        sequence: purchase.sequence,
        createdAt: purchase.createdAt,
        playerName: player.name,
        teamName: fantaTeam.name,
      })
      .from(purchase)
      .innerJoin(player, eq(purchase.playerId, player.id))
      .innerJoin(fantaTeam, eq(purchase.fantaTeamId, fantaTeam.id))
      .where(and(eq(purchase.id, input.purchaseId), eq(purchase.leagueId, win.leagueId)))
      .get()
    if (!bought) raise('PURCHASE_MISSING')

    /**
     * The twin of `idx_release_player`, read inside the transaction.
     *
     * The unique index (window_id, player_id) enforces it anyway, but from inside
     * a transaction it would reach the renderer as UNKNOWN — and the name of the
     * team that already let him go, which is the information that settles the
     * question, would be lost. Same shape and same reason as `PLAYER_ALREADY_OWNED`
     * at `auction.ts:427-441`.
     *
     * How both rows can exist at once, which is the only way to get here: a
     * released player has no purchase, but nothing yet stops `auction.assign`
     * from giving him to somebody in `review` — invariant 25 closes that from
     * `editablePhase` in a later task, and even then the window lives inside
     * `review`. So the player comes back on a roster, the release row of this
     * window is still there, and releasing him a second time would ask the index
     * to refuse. Two clicks on the same row are *not* the case: the first one
     * deletes the purchase, so the second gets `PURCHASE_MISSING` above.
     */
    const already = tx
      .select({ team: fantaTeam.name })
      .from(playerRelease)
      .innerJoin(fantaTeam, eq(playerRelease.fantaTeamId, fantaTeam.id))
      .where(and(eq(playerRelease.windowId, win.id), eq(playerRelease.playerId, bought.playerId)))
      .get()
    if (already) raise('PLAYER_ALREADY_RELEASED', { team: already.team })

    const refund = refundOf(bought.price, policyFor(win, input.reason))
    const now = Date.now()

    tx.insert(playerRelease)
      .values({
        uuid: randomUUID(),
        windowId: win.id,
        fantaTeamId: bought.fantaTeamId,
        playerId: bought.playerId,
        // The four that make the undo an exact inverse. Without the uuid the
        // purchase put back would have a new identity and would no longer match
        // version 1 of the snapshot, which is the file this repair is built on.
        purchaseUuid: bought.uuid,
        sequence: bought.sequence,
        boughtAt: bought.createdAt,
        pricePaid: bought.price,
        refund,
        // The two that would drift: the listone rewrites both.
        slotRole: bought.slotRole,
        reason: input.reason,
        createdAt: now,
      })
      .run()

    tx.delete(purchase).where(eq(purchase.id, bought.id)).run()

    /**
     * `review` and not a phase of its own.
     *
     * `auction_log.phase` has a CHECK with two values, and widening it would mean
     * rebuilding the table of an append-only register to distinguish something the
     * `action` strings already distinguish — the spec §14 rules it out by name.
     * The league really is in `review` while a window is open: invariant 22 puts
     * it there when the window opens.
     */
    log(
      tx,
      win.leagueId,
      'review',
      'repair.release',
      {
        player: bought.playerName,
        team: bought.teamName,
        price: bought.price,
        refund,
        reason: input.reason,
      },
      actorUuid,
    )

    tx.update(league).set({ updatedAt: now }).where(eq(league.id, win.leagueId)).run()
    return releaseBoard(tx, win.id)
  })
}
```

---

- [ ] **Passo 8: `undoRelease`, l'inverso esatto**

```ts
/**
 * "Annulla" on a released row — document §6 gesture 6. The purchase comes back
 * with the same uuid, price, sequence and date.
 *
 * The same uuid is the whole point and not a nicety: the repair is built on top of
 * version 1 of the crystallised report, which names purchases by uuid. A purchase
 * put back with a fresh one would be a new purchase that happens to look like the
 * old one — the same player, the same price, and no way to say they are the same
 * row. `created_at` comes back as `bought_at` for the same reason, and so does
 * `updated_at`: after an undo the row must be indistinguishable from the row
 * before the release, and `updated_at` is the only column that would betray a
 * release-and-undo cycle that changed nothing.
 *
 * Only in phase `release`. In `bidding` somebody may have bought him already, and
 * "put it back" would be a question with two right answers.
 */
export function undoRelease(
  input: Input<'repair.undoRelease'>,
  db: Db,
  actorUuid: string,
): ReleaseBoard {
  return db.transaction((tx) => {
    const row = tx
      .select()
      .from(playerRelease)
      .where(eq(playerRelease.id, input.releaseId))
      .get()
    if (!row) raise('RELEASE_MISSING')

    const win = requireWindow(tx, row.windowId)
    requireReleasePhase(win)

    /**
     * Invariant 1, on the way back in.
     *
     * The twin of `idx_purchase_player`, and it is *not* unreachable today: the
     * window lives inside `review`, and until `editablePhase` learns to read the
     * window — invariant 25, a later task — `auction.assign` still accepts
     * purchases in `review`. So a player released this evening can be assigned to
     * another team from the revision screen, and undoing the release would then
     * ask for a second owner. Without this the unique index would refuse from
     * inside the transaction and the renderer would read UNKNOWN.
     */
    const owned = tx
      .select({ price: purchase.price, team: fantaTeam.name })
      .from(purchase)
      .innerJoin(fantaTeam, eq(purchase.fantaTeamId, fantaTeam.id))
      .where(and(eq(purchase.leagueId, win.leagueId), eq(purchase.playerId, row.playerId)))
      .get()
    if (owned) raise('PLAYER_ALREADY_OWNED', { team: owned.team, price: owned.price })

    tx.insert(purchase)
      .values({
        uuid: row.purchaseUuid,
        leagueId: win.leagueId,
        fantaTeamId: row.fantaTeamId,
        playerId: row.playerId,
        price: row.pricePaid,
        // The frozen role, not the player's current one: putting it back from
        // `player.role_classic` would silently move the purchase to another
        // department if the January listone moved the player.
        slotRole: row.slotRole,
        sequence: row.sequence,
        createdAt: row.boughtAt,
        updatedAt: row.boughtAt,
      })
      .run()

    tx.delete(playerRelease).where(eq(playerRelease.id, row.id)).run()

    // Read before the row is gone from the reader's point of view, and with the
    // two names the register needs: the log is the only place that will still
    // say who gave him back and to whom.
    const named = tx
      .select({ player: player.name, team: fantaTeam.name })
      .from(fantaTeam)
      .innerJoin(player, eq(player.id, row.playerId))
      .where(eq(fantaTeam.id, row.fantaTeamId))
      .get()

    log(
      tx,
      win.leagueId,
      'review',
      'repair.undoRelease',
      {
        player: named?.player,
        team: named?.team,
        price: row.pricePaid,
        refund: row.refund,
        sequence: row.sequence,
      },
      actorUuid,
    )

    tx.update(league).set({ updatedAt: Date.now() }).where(eq(league.id, win.leagueId)).run()
    return releaseBoard(tx, win.id)
  })
}
```

---

- [ ] **Passo 9: I tre handler**

In `src/main/ipc/handlers.ts`. All'import da `../services/repair` che il Task 5 ha già scritto,
aggiungi le tre funzioni tenendo l'ordine alfabetico:

```ts
import {
  cancelWindow,
  closeReleases,
  closeWindow,
  getWindow,
  openWindow,
  releaseBoard,
  releasePlayer,
  undoRelease,
  updateWindow,
} from '../services/repair'
```

*(Se il Task 5 ha importato un sottoinsieme diverso, tieni il suo e aggiungi solo i tre nomi
nuovi.)*

E dentro `handlers`, nel blocco della riparazione, dopo `'repair.close'`:

```ts
  // Nessuna logica qui: le tre funzioni ricevono `db` e le invarianti 25, 26 e 27
  // stanno dentro di loro — regola 2. `repair.board` è una lettura e prende `db`
  // e l'id, come `snapshot.list` (`:287`); le due mutazioni prendono l'input
  // intero e l'uuid dell'istanza, che finisce in `auction_log.actor_uuid`.
  'repair.board': (input, ctx) => releaseBoard(ctx.db, input.windowId),
  'repair.release': (input, ctx) => releasePlayer(input, ctx.db, ctx.instance.uuid),
  'repair.undoRelease': (input, ctx) => undoRelease(input, ctx.db, ctx.instance.uuid),
```

---

- [ ] **Passo 10: Typecheck, test, e il conteggio dei canali**

```bash
cd /home/edoardocicognani/Code/fanta-help
npm run typecheck && npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
```

Il totale dei test deve dire **N**, il numero segnato al Passo 1: questo task non ne aggiunge
nessuno, e un totale **più basso** non vuol dire «un test in meno», vuol dire che un file non
compila e Vitest l'ha scartato. Guarda il totale, non solo i falliti.

Poi il conteggio dei canali, con la stessa espressione del Passo 1 — non con un `grep` che
assomiglia alla forma di un canale:

```bash
cd /home/edoardocicognani/Code/fanta-help
npx tsx -e "import {contracts} from './src/shared/contracts'; console.log(Object.keys(contracts).length)"
```

Deve dire **M+3**, cioè 72 se al Passo 1 diceva 69. Se ne mancano, uno dei tre canali non è
stato scritto — e non lo direbbe nessun altro controllo, perché `coverage.test.ts` confronta
contratti e handler fra loro: due elenchi sbagliati nello stesso modo si riconciliano
benissimo.

---

- [ ] **Passo 11: L'harness, il verso che deve funzionare**

I test girano su Node e non possono aprire il database. Tutto quello che questo task decide —
un rifiuto che perde la propria frase, una transazione che lascia dietro mezza riga, un ruolo
riletto invece che congelato — si vede solo qui.

```bash
mkdir -p /tmp/fanta-repair
cp /home/edoardocicognani/Code/fanta-help/.claude/skills/prova-servizio/harness.ts /tmp/fanta-repair/svincolo.ts
```

Poi **sostituisci tutto quello che sta sotto il commento `/* ------- le prove */`** con questo.
Il preambolo del modello resta com'è: porta il database in memoria con lo schema vero — cioè
tutte le migrazioni di `drizzle/`, la `0005` compresa — `foreign_keys = ON`, due stagioni, gli
aiutanti `player()` e `prova()` e l'uuid `ME`.

```ts
import { createLeague } from '/home/edoardocicognani/Code/fanta-help/src/main/services/league'
import {
  releaseBoard,
  releasePlayer,
  undoRelease,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/repair'

/* ---------------------------------------------------------------- la semina */

// Prezzi tutti diversi e a una, due e tre cifre: «metà» si vede solo se
// arrotonda davvero, e su un fissato dove ogni prezzo vale 1 metà di 1 fa 1 e
// non mostra niente. 47 -> 24 e 45 -> 23 sono i due numeri della risposta 4.
const SOMMER = player('2026-27', 1, 'Sommer', 'P')
const DIMARCO = player('2026-27', 1, 'Dimarco', 'D')
const BARELLA = player('2026-27', 1, 'Barella', 'C')
const LAUTARO = player('2026-27', 1, 'Martinez L.', 'A')
const PALEARI = player('2026-27', 1, 'Paleari', 'P')

const lega = createLeague(
  {
    name: 'Prova della riparazione',
    seasonId: '2026-27',
    mode: 'classic',
    auctionFormat: 'call',
    budget: 500,
    minBid: 1,
    slots: { P: 1, D: 1, C: 1, A: 1 },
    teams: [
      { name: 'Gambe Grosse', manager: null, color: '#C67DBD', isMine: true },
      { name: 'Notte Fonda', manager: null, color: '#4C9F70', isMine: false },
    ],
  },
  db,
)
const GG = lega.teams.find((t: any) => t.name === 'Gambe Grosse').id
const NF = lega.teams.find((t: any) => t.name === 'Notte Fonda').id

// La finestra vive dentro `review`, invariante 22.
conn.prepare("update league set status='review' where id=?").run(lega.id)

// Gli acquisti si seminano in SQL e non con `assign`: qui servono prezzi e
// *date* scelte da me, perché la prova dell'inverso esatto confronta proprio
// `created_at` e `updated_at` prima e dopo.
const COMPRATO_IL = 1_757_000_000_000
let seq = 0
function compra(team: number, playerId: number, prezzo: number, ruolo: string): string {
  seq += 1
  const uuid = `p-${seq}`
  conn
    .prepare(
      'insert into purchase (uuid,league_id,fanta_team_id,player_id,price,slot_role,sequence,created_at,updated_at)' +
        ' values (?,?,?,?,?,?,?,?,?)',
    )
    .run(uuid, lega.id, team, playerId, prezzo, ruolo, seq, COMPRATO_IL, COMPRATO_IL)
  return uuid
}
compra(GG, SOMMER, 47, 'P')
compra(GG, DIMARCO, 45, 'D')
compra(GG, BARELLA, 1, 'C')
compra(GG, LAUTARO, 100, 'A')
compra(NF, PALEARI, 12, 'P')

// Paleari è uscito dal listone: è lui a far proporre «non è più in Serie A».
conn.prepare('update player set delisted_at=? where id=?').run(COMPRATO_IL, PALEARI)

// La finestra, scritta in SQL: `openWindow` del Task 5 pretende una versione
// cristallizzata (invariante 22) e questo harness prova l'altra metà del file.
// `phase='release'` con i due timbri nulli è l'unico caso che il CHECK
// `repair_window_phase_times` accetta.
//
// Le due politiche sono DIVERSE apposta: con 'half' e 'half' uno scambio fra le
// due sarebbe invisibile per costruzione, che è la trappola dei due campi con lo
// stesso valore.
conn
  .prepare(
    'insert into repair_window (id,uuid,league_id,phase,opened_from,base_version,base_sequence,min_bid,' +
      "refund_still_in_serie_a,refund_gone_from_serie_a,opened_at) values (1,'w-1',?,'release','closed',1,?,1,'half','all',?)",
  )
  .run(lega.id, seq, Date.now())
const W = 1

/* ----------------------------------------------------------------- le prove */

function squadra(board: any, nome: string): any {
  return board.teams.find((t: any) => t.name === nome)
}
function riga(board: any, nome: string, giocatore: string): any {
  return squadra(board, nome).releasable.find((r: any) => r.playerName === giocatore)
}
function acquisti(): number {
  return (conn.prepare('select count(*) as n from purchase').get() as any).n
}
function svincoli(): number {
  return (conn.prepare('select count(*) as n from player_release').get() as any).n
}

/* 1 — la lavagna prima di toccare niente */
prova('lavagna iniziale', () => {
  const b = releaseBoard(db, W)
  const gg = squadra(b, 'Gambe Grosse')
  return (
    `GG credits ${gg.credits} (atteso 307) · svincolati ${gg.releasedCount} · recuperati ${gg.refunded}` +
    ` | ordine ${gg.releasable.map((r: any) => r.slotRole).join('')} (atteso PDCA)` +
    ` | rimborsi ${gg.releasable.map((r: any) => `${r.pricePaid}->${r.refundIfReleased}`).join(' ')}` +
    ` | NF Paleari ${riga(b, 'Notte Fonda', 'Paleari').proposedReason}` +
    ` ${riga(b, 'Notte Fonda', 'Paleari').refundIfReleased} (atteso gone_from_serie_a 12)` +
    ` | fase ${b.window.phase} minimo ${b.window.minBid}`
  )
})

/* 2 — lo svincolo, e i sei campi congelati */
const primaSommer = conn.prepare('select * from purchase where player_id=?').get(SOMMER) as any
prova('svincola Sommer (still, half) -> 24', () => {
  const b = releasePlayer(
    { windowId: W, purchaseId: primaSommer.id, reason: 'still_in_serie_a' },
    db,
    ME,
  )
  const gg = squadra(b, 'Gambe Grosse')
  const r = gg.released[0]
  return (
    `${r.playerName} pagato ${r.pricePaid} recuperato ${r.refund} ruolo ${r.slotRole} ${r.reason}` +
    ` | credits ${gg.credits} (atteso 331 = 500-146-23) · recuperati ${gg.refunded}` +
    ` | acquisti ${acquisti()} (atteso 4) svincoli ${svincoli()} (atteso 1)`
  )
})
const congelato = conn.prepare('select * from player_release where player_id=?').get(SOMMER) as any
console.log(
  `congelato: purchase_uuid ${congelato.purchase_uuid} (era ${primaSommer.uuid}) · sequence ${congelato.sequence}` +
    ` (era ${primaSommer.sequence}) · bought_at ${congelato.bought_at} (era ${primaSommer.created_at})`,
)

/* 3 — il listone riscrive il giocatore sotto lo svincolo, e lo svincolo non si muove */
conn.prepare("update player set role_classic='C', delisted_at=null where id=?").run(SOMMER)
prova('dopo un reimport che lo sposta a centrocampo', () => {
  const r = squadra(releaseBoard(db, W), 'Gambe Grosse').released[0]
  const vivo = conn
    .prepare('select role_classic, delisted_at from player where id=?')
    .get(SOMMER) as any
  return `svincolo ${r.slotRole}/${r.reason} · player ${vivo.role_classic}/${vivo.delisted_at} (devono divergere)`
})

/* 4 — lo stesso acquisto una seconda volta: la riga non c'è più, e il rifiuto lo dice */
prova('svincolare di nuovo lo stesso acquisto -> PURCHASE_MISSING', () =>
  releasePlayer({ windowId: W, purchaseId: primaSommer.id, reason: 'still_in_serie_a' }, db, ME),
)

/* 5 — la guardia gemella di idx_release_player, sull'unico stato che la raggiunge:
   Sommer torna in rosa con un acquisto nuovo mentre lo svincolo di GG è ancora lì.
   In produzione ce lo rimette `auction.assign` dalla revisione, che l'invariante 25
   non chiude fino a un task più avanti; qui lo scrivo in SQL, con il ruolo che il
   listone di gennaio gli dà adesso — 'C' — perché è quello che assign leggerebbe. */
const RIMESSO = compra(GG, SOMMER, 90, 'C')
const secondoSommer = conn.prepare('select * from purchase where uuid=?').get(RIMESSO) as any
prova('svincolarlo di nuovo -> PLAYER_ALREADY_RELEASED col nome', () =>
  releasePlayer({ windowId: W, purchaseId: secondoSommer.id, reason: 'still_in_serie_a' }, db, ME),
)
console.log(`dopo il rifiuto: acquisti ${acquisti()} svincoli ${svincoli()} (devono essere 5 e 1)`)

/* 6 — l'inverso esatto, prima impedito e poi eseguito */
prova('annullare mentre GG lo possiede di nuovo -> PLAYER_ALREADY_OWNED', () =>
  undoRelease({ releaseId: congelato.id }, db, ME),
)
conn.prepare('delete from purchase where uuid=?').run(RIMESSO)
prova('annulla lo svincolo di Sommer', () => {
  const b = undoRelease({ releaseId: congelato.id }, db, ME)
  const dopo = conn.prepare('select * from purchase where player_id=?').get(SOMMER) as any
  return (
    `uuid ${dopo.uuid === primaSommer.uuid} price ${dopo.price === primaSommer.price}` +
    ` sequence ${dopo.sequence === primaSommer.sequence} created_at ${dopo.created_at === primaSommer.created_at}` +
    ` updated_at ${dopo.updated_at === primaSommer.updated_at} slot ${dopo.slot_role}` +
    ` | credits ${squadra(b, 'Gambe Grosse').credits} (torna 307)`
  )
})
prova('annullarlo di nuovo -> RELEASE_MISSING', () =>
  undoRelease({ releaseId: congelato.id }, db, ME),
)

/* 7 — la ragione confermata sceglie la politica, e le due politiche differiscono */
const pPaleari = conn.prepare('select * from purchase where player_id=?').get(PALEARI) as any
prova('Paleari svincolato come gone (all) -> 12', () => {
  const nf = squadra(
    releasePlayer({ windowId: W, purchaseId: pPaleari.id, reason: 'gone_from_serie_a' }, db, ME),
    'Notte Fonda',
  )
  return `recuperati ${nf.refunded} (atteso 12) credits ${nf.credits} (atteso 500-0-0=500)`
})
const svPaleari = conn.prepare('select id from player_release where player_id=?').get(PALEARI) as any
prova('annulla e rifallo dicendo still (half) -> 6', () => {
  undoRelease({ releaseId: svPaleari.id }, db, ME)
  const rimesso = conn.prepare('select * from purchase where player_id=?').get(PALEARI) as any
  const nf = squadra(
    releasePlayer({ windowId: W, purchaseId: rimesso.id, reason: 'still_in_serie_a' }, db, ME),
    'Notte Fonda',
  )
  return `recuperati ${nf.refunded} (atteso 6) credits ${nf.credits} (atteso 500-0-6=494)`
})

/* 8 — le porte di fase */
conn
  .prepare("update repair_window set phase='bidding', releases_closed_at=? where id=?")
  .run(Date.now(), W)
const pDimarco = conn.prepare('select * from purchase where player_id=?').get(DIMARCO) as any
prova('svincolo in bidding -> REPAIR_RELEASES_CLOSED', () =>
  releasePlayer({ windowId: W, purchaseId: pDimarco.id, reason: 'still_in_serie_a' }, db, ME),
)
const svPaleari2 = conn
  .prepare('select id from player_release where player_id=?')
  .get(PALEARI) as any
prova('annulla in bidding -> REPAIR_RELEASES_CLOSED', () =>
  undoRelease({ releaseId: svPaleari2.id }, db, ME),
)
console.log(`la lavagna si legge lo stesso in bidding: ${releaseBoard(db, W).window.phase}`)

conn.prepare("update repair_window set phase='done', closed_at=? where id=?").run(Date.now(), W)
prova('svincolo a riparazione chiusa -> REPAIR_PHASE_CLOSED', () =>
  releasePlayer({ windowId: W, purchaseId: pDimarco.id, reason: 'still_in_serie_a' }, db, ME),
)
prova('finestra inesistente -> REPAIR_MISSING', () => releaseBoard(db, 9999))

void NF
console.log(`fine: acquisti ${acquisti()} (atteso 4) svincoli ${svincoli()} (atteso 1)`)
```

Lancialo:

```bash
bash /home/edoardocicognani/Code/fanta-help/.claude/skills/prova-servizio/run.sh /tmp/fanta-repair/svincolo.ts
```

**Cosa deve leggersi, riga per riga.** Non basta che sia tutto `OK`: quasi ogni riga porta il
numero atteso accanto, e il punto è confrontarli.

1. `GG credits 307` (500 − 47 − 45 − 1 − 100), ordine `PDCA`, rimborsi
   `47->24 45->23 1->1 100->50` — i due numeri della risposta 4 e lo `1->1` che dice che «metà
   di 1 fa 1». Paleari: `gone_from_serie_a 12`, cioè la politica `all`, **diversa** da quella
   dell'altra ragione. Fase `release`, minimo `1`.
2. Lo svincolo: `Sommer pagato 47 recuperato 24 ruolo P still_in_serie_a`, `credits 331`
   (500 − 146 speso − 23 bruciato), `acquisti 4 svincoli 1`. E la riga `congelato:` deve dire
   **tre volte lo stesso valore di prima**: `purchase_uuid p-1`, `sequence 1`, `bought_at
   1757000000000`.
3. `svincolo P/still_in_serie_a · player C/null`. **Questa riga è il Passo 2 eseguito**: il
   giocatore vivo dice centrocampista e non delistato, lo svincolo continua a dire portiere e
   «ancora in Serie A». Se le due metà coincidessero, qualcosa starebbe rileggendo.
4. `RIF … PURCHASE_MISSING :: Questo acquisto non esiste più.` — e non
   `PLAYER_ALREADY_RELEASED`: lo svincolo ha cancellato la riga, quindi due click sullo stesso
   bottone cadono qui. Serve saperlo, perché è il modo in cui una prova può credere di aver
   guardato la guardia gemella dell'indice senza averla mai toccata.
5. `RIF … PLAYER_ALREADY_RELEASED :: Gambe Grosse l’ha già svincolato.` — il **codice**, non
   un errore di SQLite, e il nome dentro la frase. Sotto, `acquisti 5 svincoli 1`: il rifiuto
   non ha lasciato niente a metà.
6. `RIF … PLAYER_ALREADY_OWNED :: Già a Gambe Grosse per 90` — l'invariante 1 sulla via del
   ritorno. Poi, tolto l'acquisto di comodo, cinque `true` di fila e `slot P` (non `C`, che è
   quello che il listone ha scritto nel frattempo), `credits` di nuovo `307`. Poi
   `RIF … RELEASE_MISSING`.
7. `recuperati 12` e poi `recuperati 6` sullo stesso giocatore e sullo stesso prezzo: è la
   ragione confermata a scegliere la politica.
8. Due `RIF … REPAIR_RELEASES_CLOSED`, la lavagna che si legge lo stesso in `bidding` — è una
   lettura, non un gesto — un `RIF … REPAIR_PHASE_CLOSED` in `done`, e
   `RIF … REPAIR_MISSING` per la finestra che non c'è. In fondo, `acquisti 4 svincoli 1`.

---

- [ ] **Passo 12: I due versi rotti**

Un harness eseguito in un verso solo stampa i numeri giusti anche col codice rotto: il verso
che conta è quello **rotto**, perché il verso giusto lo stampa anche una prova che non prova
niente. Due guardie di questo task vanno provate rompendole.

**Primo: la guardia gemella dell'indice.**

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -c "PLAYER_ALREADY_RELEASED" src/main/services/repair.ts
perl -0pi -e "s/if \(already\) raise\('PLAYER_ALREADY_RELEASED', \{ team: already\.team \}\)/\/\/ GUARDIA TOLTA APPOSTA/g" src/main/services/repair.ts
grep -c "PLAYER_ALREADY_RELEASED" src/main/services/repair.ts
bash .claude/skills/prova-servizio/run.sh /tmp/fanta-repair/svincolo.ts
```

Il secondo `grep -c` deve dare **uno in meno** del primo: non «0», perché il conteggio conta le
righe che combaciano e il nome può comparire anche dentro un commento. Se i due numeri sono
uguali, la sostituzione non è avvenuta e quello che stai per leggere non prova niente — è
esattamente il modo in cui `perl -0pi` senza `/g` fa passare una mutazione per «sopravvissuta».

La prova 5 deve dire ora
`RIF … SqliteError :: UNIQUE constraint failed: player_release.window_id, player_release.player_id`.
Non `UNKNOWN`: **misurato** con una sonda sull'indice gemello `idx_purchase_player`, un
`.run()` di drizzle su un vincolo violato lancia un `SqliteError` nudo, senza `appError` — è
`toResult` a trasformarlo in `UNKNOWN` quando attraversa il confine IPC, ed è quello che
l'utente leggerebbe come «Qualcosa non ha funzionato». Il conteggio sotto resta `acquisti 5
svincoli 1` in tutti e due i versi, perché l'eccezione fa tornare indietro la transazione: a
distinguerli è **quale** rifiuto esce, non quanto resta scritto.

Rimetti la guardia **senza `git`**: `repair.ts` a questo punto ha modifiche non committate del
Task 5 e di questo, e un `git checkout --` le porterebbe via tutte.

```bash
cd /home/edoardocicognani/Code/fanta-help
perl -0pi -e "s|// GUARDIA TOLTA APPOSTA|if (already) raise('PLAYER_ALREADY_RELEASED', { team: already.team })|g" src/main/services/repair.ts
grep -c "GUARDIA TOLTA APPOSTA" src/main/services/repair.ts
grep -c "PLAYER_ALREADY_RELEASED" src/main/services/repair.ts
```

Il primo deve dare `0`, il secondo deve essere tornato al numero di partenza.

**Secondo: che la ragione confermata scelga davvero la politica.** È la mutazione che
`policyFor` esiste per rendere possibile: leggere una delle due politiche direttamente al
punto di chiamata compila, passa i tipi, e su una lega che le ha impostate uguali è
indistinguibile.

```bash
cd /home/edoardocicognani/Code/fanta-help
perl -0pi -e "s/refundOf\(bought\.price, policyFor\(win, input\.reason\)\)/refundOf(bought.price, win.refundStillInSerieA)/g" src/main/services/repair.ts
grep -n "refundOf(bought.price, win.refundStillInSerieA)" src/main/services/repair.ts
bash .claude/skills/prova-servizio/run.sh /tmp/fanta-repair/svincolo.ts
```

Il `grep -n` deve trovarla: se tace, la mutazione non è avvenuta. La prova 7 deve dire ora
`recuperati 6` dove diceva `recuperati 12`: Paleari confermato «non è più in Serie A» prende
la politica dell'altra ragione, e sei crediti su dodici spariscono senza che niente fallisca.
Rimetti:

```bash
cd /home/edoardocicognani/Code/fanta-help
perl -0pi -e "s/refundOf\(bought\.price, win\.refundStillInSerieA\)/refundOf(bought.price, policyFor(win, input.reason))/g" src/main/services/repair.ts
bash .claude/skills/prova-servizio/run.sh /tmp/fanta-repair/svincolo.ts
npm run typecheck && npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
```

L'ultimo giro dell'harness deve tornare a dire `recuperati 12` **e**
`PLAYER_ALREADY_RELEASED`. Finché non li dice tutt'e due, il file è ancora mutato e non va
committato. Il totale dei test deve dire di nuovo **N**.

---

- [ ] **Passo 13: Commit**

```bash
cd /home/edoardocicognani/Code/fanta-help
git add src/main/services/repair.ts src/main/ipc/handlers.ts src/shared/contracts.ts src/shared/types.ts src/shared/errors.ts
```

```bash
cd /home/edoardocicognani/Code/fanta-help
git status --short
```

Cinque file modificati e niente altro. Il controllo esiste perché un comando Bash negato non
esegue **niente**, nemmeno le parti prima della `&&`: un `add` negato lascia l'indice vecchio,
e il commit dopo sembra riuscito e gli mancano dei file.

```bash
cd /home/edoardocicognani/Code/fanta-help
git commit -m "$(cat <<'EOF'
Lo svincolo cancella l'acquisto, e per questo se ne porta via sei colonne

La riga purchase viene cancellata per davvero: idx_purchase_player non
tollera una mezza cancellazione, e il giocatore deve poter essere
ricomprato. Quindi prezzo, ruolo di slot, sequenza, uuid, data d'acquisto
e ragione confermata si congelano dentro player_release nella stessa
transazione. Non e' prudenza: l'upsert del listone riscrive role_classic
e riazzera delisted_at a ogni reimport di gennaio, e senza l'uuid
l'acquisto rimesso da un annullamento non combacerebbe piu' con la
versione 1 dello snapshot.

Il rimborso lo calcola il servizio con refundOf e la politica che la
ragione confermata sceglie, mai la richiesta. Provato nei due versi:
togliendo la guardia gemella di idx_release_player il rifiuto scende a un
SqliteError nudo, che al confine diventa UNKNOWN, e leggendo una politica
al posto dell'altra Paleari recupera 6 invece di 12 senza che niente
fallisca.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 7: La quarta chiave dell'impronta, chi la emette, e le tre stringhe d'oro

Lo snapshot è l'unica cosa che questa applicazione produce e non può più correggere, e la sua
impronta esiste per una cosa sola: due persone che hanno registrato la stessa asta devono ottenere
lo stesso `contentHash`. Da questo task in poi un'annata può avere anche una riparazione, e la
riparazione è **contenuto** — chi ha svincolato chi, per quanto, con quale politica — non un
metadato di produzione. Se non entra nell'impronta, due annate che differiscono per otto svincoli
si dichiarano identiche.

Entra come **quarta chiave di primo livello**, `repair`, facoltativa. E il modo in cui è
facoltativa è la metà delicata del task: **omessa**, mai a `null`, perché un'annata senza
riparazione deve produrre la stringa di prima *carattere per carattere*. La prova che regge quella
metà è la stringa d'oro che sta **già** nel file di test e che questo task **non tocca**.

Tre casi, non due. «Nessuna finestra», «finestra aperta e zero svincoli» e «finestra con svincoli»
sono tre contenuti diversi e devono dare tre impronte diverse: una finestra con zero svincoli è
uno stato legittimo — il gesto che chiude gli svincoli lo benedice esplicitamente — e porta con sé
`minBid` e le due politiche, che nel file non stanno da nessun'altra parte. Con due sole prove il
caso di mezzo non si distinguerebbe da nessuno dei due estremi.

E c'è una seconda metà del lavoro, che è la ragione per cui questo task non è solo uno schema:
**chi aggiunge la chiave insegna anche a emetterla.** `buildContent` in
`src/main/services/snapshot.ts` è l'unico produttore di un `SnapshotContent` in tutta
l'applicazione, e senza il suo pezzo la quarta chiave esisterebbe nel tipo, entrerebbe in
`canonicalize`, e **nessuna fotografia cristallizzata la conterrebbe mai**. Uno schema senza
produttore non è metà lavoro: è lavoro che sembra fatto.

**Una nota di lingua, perché qui la regola del `CLAUDE.md` si applica al contrario di come sembra.**
I commenti del progetto vanno in inglese, ma i due file che questo task modifica —
`src/shared/snapshot.ts` e `src/main/services/snapshot.ts` — hanno **tutti** i loro docblock in
italiano, e così pure i nomi dei test in `src/shared/snapshot.test.ts`. Si continua nella lingua
del file: un docblock inglese in mezzo a dodici italiani non è più corretto, è più difficile da
leggere. Negli **altri** file la regola resta quella di sempre.

**File:**

- Modifica: `src/shared/snapshot.ts` — i due schemi nuovi e il loro docblock inseriti **subito
  prima** del docblock di `snapshotContent`; il docblock e il corpo di `snapshotContent`; la lista
  dei tipi esportati; il docblock e il valore di `SNAPSHOT_FORMAT_VERSION`; il docblock e il corpo
  di `canonicalize`
- Modifica: `src/main/services/snapshot.ts` — il blocco `import { … } from '@shared/snapshot'` in
  testa, il blocco `import { … } from '../db/schema'` in testa, e il corpo di `buildContent`
- Modifica: `src/shared/snapshot.test.ts` — il blocco di import in testa; i fissati nuovi subito
  dopo la riga `const content: SnapshotContent = { league, teams, purchases }`; un `describe` nuovo
  **subito prima** della riga `describe('l’impronta, invariante 15', () => {`
- Test: `src/shared/snapshot.test.ts`
- Harness usa-e-getta, **non committato**: `$SCRATCH/h-snapshot-repair.ts`, copiato da
  `.claude/skills/prova-servizio/harness.ts`
- Temporaneo, non committato: il TSV delle mutazioni sotto `$(mktemp -d)`

Gli ancoraggi sono **testuali e non numerici** apposta: i sei task che vengono prima di questo
toccano `src/shared/domain.ts`, `src/shared/errors.ts`, `src/main/db/schema.ts`,
`src/main/services/repair.ts` e `src/main/services/snapshot.ts`, e un numero di riga scritto oggi
sarebbe già scaduto. Ogni ancora qui sotto è una stringa che si cerca con `grep -n`.

**Interfacce:**

*Consuma*

- Da `@shared/domain`, che il **Task 1** ha scritto:
  - `export const REFUND_POLICIES = ['all', 'half'] as const`
  - `export type RefundPolicy = (typeof REFUND_POLICIES)[number]`
  - `export const RELEASE_REASONS = ['still_in_serie_a', 'gone_from_serie_a'] as const`
  - `export type ReleaseReason = (typeof RELEASE_REASONS)[number]`
- Da `@shared/domain`, che esiste già su `main` ed è già importato in testa a
  `src/shared/snapshot.ts`: `CLASSIC_ROLES` e il tipo `ClassicRole`. L'import di oggi è
  `import { CLASSIC_ROLES, type ClassicRole } from './domain'` e questo task ci aggiunge due nomi.
- Da `src/main/db/schema.ts`, che il **Task 3** ha scritto: le tabelle `repairWindow` e
  `playerRelease` della migrazione `0005`, con queste colonne in camelCase —
  `repairWindow`: `id, uuid, leagueId, phase, openedFrom, baseVersion, baseSequence, minBid,
  refundStillInSerieA, refundGoneFromSerieA, openedAt, releasesClosedAt, closedAt`;
  `playerRelease`: `id, uuid, windowId, fantaTeamId, playerId, purchaseUuid, pricePaid, refund,
  slotRole, reason, sequence, boughtAt, createdAt`.
- Da `src/main/services/snapshot.ts`, dove il **Task 5** ha già aggiunto `repairWindow` al blocco
  `import { … } from '../db/schema'` per la guardia dell'invariante 32 dentro `crystallise`.
  Se non c'è, lo aggiunge il Passo 10 di questo task.
- **Solo per l'harness dei Passi 12 e 13**, e non per il codice di produzione: da
  `src/main/services/repair.ts`, `openWindow(input, db, actorUuid)`, `closeReleases(input, db,
  actorUuid)` e `closeWindow(input, db, actorUuid)` del **Task 5**, e `releasePlayer(input, db,
  actorUuid)` del **Task 6**; da `src/main/services/league.ts`, `createLeague(input, db)`, che
  esiste su `main`.

*Produce*, e i task dopo questo lo importano da `@shared/snapshot` o se lo trovano nel file
cristallizzato:

- `export const snapshotRelease` — lo schema zod di uno svincolo dentro il file, undici campi:
  `{ uuid, teamUuid, playerIdentityKey, playerName, playerTeam, purchaseUuid, sequence, pricePaid,
  refund, slotRole, reason }`
- `export const snapshotRepair` — `{ baseVersion, minBid, refundStillInSerieA,
  refundGoneFromSerieA, releases }`
- `export type SnapshotRelease = z.infer<typeof snapshotRelease>` e
  `export type SnapshotRepair = z.infer<typeof snapshotRepair>`
- `snapshotContent` guadagna `repair: snapshotRepair.optional()`, quindi `SnapshotContent` guadagna
  `repair?: SnapshotRepair` — e con lui `snapshotFile`, che è un `.extend()` di `snapshotContent`,
  e `snapshotDetail` (`src/shared/contracts.ts:852`, `snapshotSummary.extend({ file: snapshotFile })`),
  che lo trasporta sull'IPC. **Nessuno dei due va toccato: la chiave arriva da sé**, e il Passo 11
  lo verifica invece di dichiararlo.
- `SNAPSHOT_FORMAT_VERSION = 2`
- `canonicalize(content: SnapshotContent): string` — stessa firma, quarta chiave dentro, per spread
  condizionale
- **`buildContent` emette `repair`**: da questo task in poi ogni fotografia cristallizzata di
  un'annata che ha una riga in `repair_window` porta la finestra e i suoi svincoli, e ogni
  fotografia di un'annata che non ce l'ha è byte per byte quella di prima.

Chi consuma cosa, per nome:

- **Il Task 8** (l'aritmetica dei crediti) legge `content.repair` dentro `snapshotReport` per
  scalare `left` anche dei crediti bruciati e per riempire `released`, `refunded` e `sunk` su
  `TeamReport`.
- **Il Task 12** (export e import) legge `file.repair` in `inspect`, in `importSnapshot` e nel
  foglio «Svincoli» dell'XLSX, e si appoggia a `SNAPSHOT_FORMAT_VERSION === 2`.
- **Il Task 14** (il resoconto) rende le righe degli svincoli guardando `file.repair !== undefined`.

*Non tocca*, e chi esegue questo task non deve mettercisi:

- **`snapshotReport`** in `src/shared/snapshot.ts`. È del **Task 8**, che viene **dopo** questo:
  finché quel task non è passato, `left` è `budget − spent` e ignora i crediti bruciati. È un conto
  incompleto, non un conto sbagliato da qui, e i suoi nove test restano verdi perché nessuno dei
  loro fissati ha una finestra. **Non anticiparlo**: `TeamReport` qui non guadagna nessun campo.
- **`src/main/services/snapshot-io.ts`**, dove `repair` dovrà viaggiare in import ed export: è del
  **Task 12**, che dichiara di essere l'unico task della fase a toccare quel file. Il controllo di
  versione che ci sta dentro è già scritto nel verso giusto — `declared > SNAPSHOT_FORMAT_VERSION`
  — quindi con la 2 i file di settembre continuano a entrare e i file di gennaio muoiono su
  un'app vecchia con `SNAPSHOT_FORMAT_TOO_NEW`, che è l'unico messaggio dell'app che dice «Aggiorna
  Fanta Help». Questo task non ci mette una riga.
- **`src/shared/contracts.ts`**: non c'è niente da fare, e il Passo 11 lo dimostra.
- **`src/shared/errors.ts`**: questo task non aggiunge nessun codice.
- **I documenti.** `docs/01` §7 contiene la frase «`contentHash` copre solo `league`, `teams` e
  `purchases`», che da qui è falsa, e l'esempio JSON lì sotto dichiara `"formatVersion": 1`: li
  aggiorna il **Task 14**, che possiede i sei documenti della fase. Il **commento gemello** dentro
  `src/shared/snapshot.ts` invece sì, perché sta nel file che questo task modifica e lasciarlo
  sarebbe un'affermazione di completezza falsa dentro un commento, che è una delle trappole scritte
  del progetto.

---

- [ ] **Passo 1: il terreno, e i due numeri contro cui leggerai tutto il resto**

Prima di scrivere una riga, apri `src/shared/snapshot.ts` **per intero**, dalla prima all'ultima
riga. Serve davvero: la divisione fra questo file e il main — qui la stringa, là `sha256` — è la
ragione per cui i test possono guardare l'impronta senza Node, e la si perde riscrivendo a memoria.

Poi le quattro cose che questo task si aspetta di trovare, e che non ha scritto lui:

```bash
grep -n "REFUND_POLICIES\|RELEASE_REASONS\|ReleaseReason" src/shared/domain.ts | head
grep -n "export const repairWindow\|export const playerRelease" src/main/db/schema.ts
grep -n "repairWindow" src/main/services/snapshot.ts
grep -n "export function openWindow\|export function closeReleases\|export function closeWindow\|export function releasePlayer" src/main/services/repair.ts
```

Attesi: il primo nomina `REFUND_POLICIES`, `RefundPolicy`, `RELEASE_REASONS` e `ReleaseReason`; il
secondo due righe; il terzo almeno la riga dell'import e quella della guardia dell'invariante 32; il
quarto quattro righe. Se il **primo** non trova niente, il Task 1 non è atterrato e qui non si
comincia: sono l'unica dipendenza esterna dello schema, e `npm run typecheck` lo direbbe comunque,
per nome. Se manca il **secondo**, non è atterrato il Task 3 e `buildContent` non ha da dove
leggere. Se manca il **terzo**, non è un blocco: il Passo 10 aggiunge `repairWindow` all'import lui
stesso. Se manca il **quarto**, si può fare tutto il task tranne l'harness dei Passi 12 e 13, e va
detto invece di saltarlo in silenzio.

Poi i due numeri. **Si leggono adesso e si segnano**, e non si prendono da nessuna tabella:

```bash
npm test 2>&1 | grep -E '^ *Tests '
```

Chiamalo **N**. È il totale della suite *con dentro* quello che i sei task prima di questo hanno
aggiunto, e non un numero che si può conoscere in anticipo. A fine task dovrà dire **N+10**, e mai
meno di N: un totale **più basso** non è una guardia che ha retto, è un file che Vitest ha
scartato perché non compila.

```bash
npm test -- src/shared/snapshot.test.ts 2>&1 | grep -E '^ *Tests '
```

Chiamalo **S**. Su `main` a `24fc400` vale **24**, ed è probabile che valga ancora 24 — nessuno dei
sei task precedenti tocca questo file — ma si legge invece di crederci. Al Passo 4 dovrà dire
**S+10** con **7 rossi**; al Passo 9 **S+10** tutti verdi.

Infine, chi dipende dalla versione del formato, perché nessun test la fissa a un numero e potresti
crederla libera quando non lo è:

```bash
grep -rn "SNAPSHOT_FORMAT_VERSION" src/ | grep -v node_modules
```

Misurato su `main`: **dieci righe in cinque file** — la dichiarazione in `src/shared/snapshot.ts`,
due usi in `src/main/services/snapshot.ts`, tre in `src/main/services/snapshot-io.ts`, due in
`src/shared/snapshot.test.ts`, due in `src/shared/workbook.test.ts`. Se il Task 4 è passato, il
fissato `tools/fixtures/riparazione.ts` ne aggiunge una fuori da `src/`. Il fatto che conta non è
il totale, è che **nessuna di quelle righe scrive il letterale `1`**: tutte usano il simbolo. Il
salto a 2 non rompe niente per costruzione, ed è questa la ragione, non la fiducia.

- [ ] **Passo 2: i fissati della finestra, nel file di test**

In `src/shared/snapshot.test.ts`, subito dopo la riga

```ts
const content: SnapshotContent = { league, teams, purchases }
```

aggiungi (una riga vuota sopra e una sotto):

```ts
/* ----------------------------------------- la finestra di riparazione, §9 */

/**
 * Una finestra e i suoi due svincoli, con i numeri scelti perché uno scambio si
 * veda.
 *
 * Il `CLAUDE.md` lo chiede per nome — «due campi di un fissato con lo stesso
 * valore»: uno scambio fra due campi che valgono uguale è invisibile per
 * costruzione, e qui i campi scambiabili sono parecchi. Quindi `baseVersion` è 4
 * e non 1, `minBid` è 12 e non 1 come quello della lega — sono due minimi
 * diversi apposta, e confonderli è precisamente l'errore che questa fase vieta —
 * le sequenze sono 9 e 17, e i prezzi 28 e 45 non compaiono altrove nel file.
 *
 * Le due politiche valgono **diverso** per la stessa ragione: con `half` e `half`
 * uno scambio fra `refundStillInSerieA` e `refundGoneFromSerieA` non cambierebbe
 * una virgola della stringa.
 *
 * Resta una sola uguaglianza, ed è voluta: sulla riga di Politano `refund` e
 * `pricePaid` valgono tutti e due 28, perché la politica `all` rimborsa per
 * definizione l'intero. Uno scambio fra quei due campi **su quella riga** questa
 * prova non lo vede; lo vede sulla riga di Zaccagni, dove 45 e 23 sono la metà
 * arrotondata al più vicino.
 *
 * Gli svincoli sono scritti **al rovescio** rispetto all'ordine di `uuid`:
 * `f2a8` prima di `e9c4`. Con l'array già ordinato, riordinarlo sul posto non lo
 * cambia e la mutazione che toglie la copia sopravvive — è lo stesso motivo per
 * cui il fissato degli acquisti, più in alto, viene rovesciato a mano.
 */
const releases: SnapshotRelease[] = [
  {
    uuid: 'f2a8',
    teamUuid: 'bb02',
    playerIdentityKey: 'fc-4176',
    playerName: 'Politano',
    playerTeam: 'Napoli',
    purchaseUuid: 'dd55',
    sequence: 9,
    pricePaid: 28,
    refund: 28,
    slotRole: 'A',
    reason: 'gone_from_serie_a',
  },
  {
    uuid: 'e9c4',
    teamUuid: 'aa01',
    playerIdentityKey: 'fc-2792',
    playerName: 'Zaccagni',
    playerTeam: 'Lazio',
    purchaseUuid: 'cc44',
    sequence: 17,
    pricePaid: 45,
    refund: 23,
    slotRole: 'C',
    reason: 'still_in_serie_a',
  },
]

const finestraVuota: SnapshotRepair = {
  baseVersion: 4,
  minBid: 12,
  refundStillInSerieA: 'half',
  refundGoneFromSerieA: 'all',
  releases: [],
}

const conFinestraVuota: SnapshotContent = { ...content, repair: finestraVuota }
const conSvincoli: SnapshotContent = { ...content, repair: { ...finestraVuota, releases } }
```

E sostituisci il blocco di import in testa al file con questo — `snapshotFile` fra `hashOf` e
`snapshotReport`, i due tipi nuovi in fondo alla lista dei `type`:

```ts
import { describe, expect, it } from 'vitest'
import {
  canonicalize,
  canonicalJson,
  hashOf,
  snapshotFile,
  snapshotReport,
  SNAPSHOT_FORMAT,
  SNAPSHOT_FORMAT_VERSION,
  type SnapshotContent,
  type SnapshotFile,
  type SnapshotRelease,
  type SnapshotRepair,
} from './snapshot'
```

- [ ] **Passo 3: i dieci test, prima del codice**

Sempre in `src/shared/snapshot.test.ts`, **subito prima** della riga

```ts
describe('l’impronta, invariante 15', () => {
```

(l'apostrofo è quello tipografico `’`, e `grep -n "invariante 15" src/shared/snapshot.test.ts` la
trova). Il blocco nuovo sta lì, con una riga vuota sopra e una sotto, quindi **dopo** la chiusura
del `describe` della serializzazione canonica e **prima** di quello dell'impronta.

```ts
describe('la quarta chiave, la riparazione di gennaio', () => {
  /**
   * La proprietà in due metà, e la seconda è quella che si dimentica.
   *
   * «L'impronta di uno snapshot copre anche gli svincoli, e un'annata senza
   * finestra produce l'impronta di prima **byte per byte**.» La prima metà la
   * provano le due stringhe d'oro qui sotto; la seconda la prova la stringa
   * d'oro che sta **già** nel file, dentro il test `ha esattamente questa
   * forma`, e che questo blocco non riscrive. Un test d'oro riscritto è il modo
   * esatto in cui la proprietà che doveva difendere si perde: la nuova stringa
   * combacia sempre con sé stessa.
   */

  /**
   * Tre contenuti, tre impronte. Il caso di mezzo è quello che una prova a due
   * casi non vede: una finestra aperta con zero svincoli è uno stato legittimo —
   * il gesto che chiude gli svincoli lo benedice — e porta `minBid` e le due
   * politiche, che nel file non stanno da nessun'altra parte. Senza questa
   * prova, «omesso» e «vuoto» potrebbero collassare sulla stessa stringa e
   * nessuno se ne accorgerebbe fino al primo confronto fra due macchine.
   */
  it('nessuna finestra, finestra vuota e finestra con svincoli sono tre stringhe diverse', () => {
    const tre = [canonicalize(content), canonicalize(conFinestraVuota), canonicalize(conSvincoli)]
    expect(new Set(tre).size).toBe(3)
  })

  /**
   * `repair: undefined` e la chiave assente sono la stessa cosa, e devono
   * restare la stessa stringa: un chiamante può benissimo costruire l'oggetto
   * con la chiave a `undefined` invece di ometterla, ed è un dettaglio di
   * scrittura, non un contenuto diverso.
   */
  it('una chiave repair indefinita dà la stringa di un’annata senza riparazione', () => {
    expect(canonicalize({ ...content, repair: undefined })).toBe(canonicalize(content))
  })

  /**
   * La forma esatta di una finestra a zero svincoli, scritta per intero.
   *
   * Stessa ragione della stringa d'oro che c'era già — un'uguaglianza fra due
   * uscite della stessa funzione prova che è deterministica, non *quale* forma
   * produce, e la forma è il contratto. Qui in più fissa due cose che nessun
   * confronto potrebbe fissare: che la quarta chiave si chiama `repair` e sta
   * fra `purchases` e `teams` (le chiavi vanno in ordine alfabetico, quindi la
   * sua posizione è una conseguenza del nome), e che `releases` esiste come
   * array vuoto invece di sparire.
   *
   * Se questa riga cambia, o è un errore o è un `formatVersion` nuovo.
   */
  it('una finestra a zero svincoli ha esattamente questa forma', () => {
    expect(canonicalize(conFinestraVuota)).toBe(
      '{"league":{"auctionFormat":"call","budget":500,"defenseModifier":false,"minBid":1,' +
        '"mode":"classic","name":"Lega degli Amici","seasonId":"2026-27",' +
        '"slots":{"A":6,"C":8,"D":8,"P":3},"uuid":"1d47"},' +
        '"purchases":[{"playerIdentityKey":"fc-2170","playerName":"Martinez L.",' +
        '"playerTeam":"Inter","price":47,"slotRole":"A","teamUuid":"aa01","uuid":"cc19"},' +
        '{"playerIdentityKey":"fc-2431","playerName":"Dimarco","playerTeam":"Inter",' +
        '"price":31,"slotRole":"D","teamUuid":"bb02","uuid":"dd20"}],' +
        '"repair":{"baseVersion":4,"minBid":12,"refundGoneFromSerieA":"all",' +
        '"refundStillInSerieA":"half","releases":[]},' +
        '"teams":[{"manager":"Edoardo","name":"Real Fanta","orderIndex":0,"uuid":"aa01"},' +
        '{"manager":null,"name":"Bomber Team","orderIndex":1,"uuid":"bb02"}]}',
    )
  })

  /**
   * E la forma esatta con gli svincoli dentro, che fissa l'ordine delle undici
   * chiavi di uno svincolo e il fatto che l'array è ordinato per `uuid` — nel
   * fissato è scritto al contrario, quindi `e9c4` che compare prima di `f2a8` è
   * un riordino avvenuto e non un array copiato così com'era.
   */
  it('una finestra con svincoli ha esattamente questa forma', () => {
    expect(canonicalize(conSvincoli)).toBe(
      '{"league":{"auctionFormat":"call","budget":500,"defenseModifier":false,"minBid":1,' +
        '"mode":"classic","name":"Lega degli Amici","seasonId":"2026-27",' +
        '"slots":{"A":6,"C":8,"D":8,"P":3},"uuid":"1d47"},' +
        '"purchases":[{"playerIdentityKey":"fc-2170","playerName":"Martinez L.",' +
        '"playerTeam":"Inter","price":47,"slotRole":"A","teamUuid":"aa01","uuid":"cc19"},' +
        '{"playerIdentityKey":"fc-2431","playerName":"Dimarco","playerTeam":"Inter",' +
        '"price":31,"slotRole":"D","teamUuid":"bb02","uuid":"dd20"}],' +
        '"repair":{"baseVersion":4,"minBid":12,"refundGoneFromSerieA":"all",' +
        '"refundStillInSerieA":"half","releases":[' +
        '{"playerIdentityKey":"fc-2792","playerName":"Zaccagni","playerTeam":"Lazio",' +
        '"pricePaid":45,"purchaseUuid":"cc44","reason":"still_in_serie_a","refund":23,' +
        '"sequence":17,"slotRole":"C","teamUuid":"aa01","uuid":"e9c4"},' +
        '{"playerIdentityKey":"fc-4176","playerName":"Politano","playerTeam":"Napoli",' +
        '"pricePaid":28,"purchaseUuid":"dd55","reason":"gone_from_serie_a","refund":28,' +
        '"sequence":9,"slotRole":"A","teamUuid":"bb02","uuid":"f2a8"}]},' +
        '"teams":[{"manager":"Edoardo","name":"Real Fanta","orderIndex":0,"uuid":"aa01"},' +
        '{"manager":null,"name":"Bomber Team","orderIndex":1,"uuid":"bb02"}]}',
    )
  })

  /**
   * L'ordine in cui il `select` restituisce gli svincoli non è un contenuto,
   * esattamente come non lo è quello degli acquisti: due persone che hanno
   * registrato la stessa riparazione lo hanno diverso.
   */
  it('gli svincoli in ordine diverso nell’array danno la stessa stringa', () => {
    const alrovescio: SnapshotContent = {
      ...content,
      repair: { ...finestraVuota, releases: [...releases].reverse() },
    }
    expect(canonicalize(alrovescio)).toBe(canonicalize(conSvincoli))
  })

  /**
   * `sort` muta, e il chiamante ci scrive dentro il file che poi pubblica.
   *
   * Un array **locale** e mai passato per `canonicalize` prima d'ora — non
   * `[...releases]`. `releases` condivide per riferimento lo stesso array che
   * `conSvincoli` porta in giro, e il primo test di questo blocco
   * («nessuna finestra, finestra vuota e finestra con svincoli sono tre
   * stringhe diverse») lo dà già in pasto a `canonicalize`: sotto la mutazione
   * che toglie la copia in `byUuid`, quella sola chiamata riordina `releases`
   * **in place e per sempre**, prima ancora che questo test parta. Una copia
   * presa a quel punto (`[...releases]`) erediterebbe l'ordine già corretto e
   * il secondo `sort` sarebbe un no-op silenzioso — provato rieseguendo la
   * mutazione 5 con `[...releases]`: sopravvive, perché l'unico test a cadere
   * resta il gemello sugli acquisti qui sopra, che con `purchases` non ha
   * questo problema perché nessun altro test lo passa per `canonicalize` prima
   * di riordinarlo da sé con `.reverse()`.
   *
   * Il rimedio è ricostruire i due svincoli per `uuid`, non copiare l'array: i
   * *valori* dei campi restano giusti qualunque sia l'ordine in cui il resto
   * della suite ha già rimescolato `releases`, e l'array che ne risulta è
   * nuovo di zecca — nessun altro test lo ha mai toccato.
   */
  it('non riordina l’array degli svincoli che gli passi', () => {
    const politano = { ...releases.find((r) => r.uuid === 'f2a8')! }
    const zaccagni = { ...releases.find((r) => r.uuid === 'e9c4')! }
    const suoi = [politano, zaccagni] // al rovescio rispetto all'uuid, come il fissato
    const comeErano = [...suoi]
    canonicalize({ ...content, repair: { ...finestraVuota, releases: suoi } })
    expect(suoi).toEqual(comeErano)
  })

  /**
   * Un credito, che è il passo più piccolo che esista qui, su un campo che vive
   * **solo** dentro la quarta chiave. Senza, un `repair` che entrasse
   * nell'impronta con metà dei campi sembrerebbe a posto: la stringa cambierebbe
   * comunque, perché gli altri campi ci sono.
   */
  it('un rimborso cambiato di un credito cambia la stringa', () => {
    const meno: SnapshotContent = {
      ...content,
      repair: {
        ...finestraVuota,
        releases: releases.map((r) => (r.uuid === 'e9c4' ? { ...r, refund: 22 } : r)),
      },
    }
    expect(canonicalize(meno)).not.toBe(canonicalize(conSvincoli))
  })

  /**
   * Facoltativa vuol dire **assente**, non `null`.
   *
   * Le due cose si somigliano e si comportano all'opposto: una chiave assente
   * sparisce dalla stringa canonica, una chiave a `null` ci entra come
   * `"repair":null` e cambia l'impronta di ogni annata senza riparazione, cioè
   * di tutte quelle già cristallizzate. Lo schema deve dire di no, così il
   * rifiuto arriva come `SNAPSHOT_INVALID` invece che come un'impronta che non
   * combacia con niente.
   */
  it('un file senza repair resta valido, e uno con repair a null no', () => {
    const settembre: unknown = {
      format: SNAPSHOT_FORMAT,
      formatVersion: 1,
      producedBy: { instanceUuid: '9f2c', label: 'PC di Edoardo', role: 'admin' },
      snapshot: { uuid: '4b81', version: 1, createdAt: 1725100000000, contentHash: 'sha256:a91f' },
      ...content,
    }
    expect(snapshotFile.safeParse(settembre).success).toBe(true)
    expect(snapshotFile.safeParse({ ...(settembre as object), repair: null }).success).toBe(false)
  })

  /**
   * E la quarta chiave dev'essere **guardata**, non solo trasportata.
   *
   * Uno `z.enum` scritto male, o un `z.string()` al suo posto, non fallisce
   * niente: le due stringhe d'oro qui sopra non passano dallo schema, e nessuna
   * altra prova di questo file guarda dentro un `repair`. Un file di gennaio con
   * una ragione che non esiste entrerebbe, e la chiave esterna o il `CHECK`
   * `player_release_reason` lo respingerebbero **da dentro la transazione**
   * dell'import, cioè come `UNKNOWN` — dopo che l'anteprima aveva detto di sì.
   *
   * Nei due versi, perché uno schema che rifiuta tutto passerebbe metà di questa
   * prova.
   */
  it('un file con una ragione di svincolo che non esiste viene rifiutato', () => {
    const busta = {
      format: SNAPSHOT_FORMAT,
      formatVersion: SNAPSHOT_FORMAT_VERSION,
      producedBy: { instanceUuid: '9f2c', label: 'PC di Edoardo', role: 'admin' },
      snapshot: { uuid: '4b81', version: 2, createdAt: 1725100000000, contentHash: 'sha256:a91f' },
    }
    expect(snapshotFile.safeParse({ ...busta, ...conSvincoli }).success).toBe(true)
    expect(
      snapshotFile.safeParse({
        ...busta,
        ...conSvincoli,
        repair: {
          ...finestraVuota,
          releases: releases.map((r) => ({ ...r, reason: 'sparito_nel_nulla' })),
        },
      }).success,
    ).toBe(false)
  })

  /**
   * Il salto di versione, e la ragione per cui un'**aggiunta** lo merita.
   *
   * La regola di casa è l'opposta — un campo aggiunto è additivo, il lettore lo
   * tratta come opzionale e il numero non si muove — e qui si alza lo stesso
   * perché `snapshotFile` non è `.strict()`: un'app della versione 1 che leggesse
   * un file di gennaio non fallirebbe, **butterebbe via `repair` in silenzio** e
   * scriverebbe nel database la fotografia potata con accanto la `contentHash`
   * originale copiata dal file. Un'impronta che non descrive più il suo
   * contenuto, in un sistema che non la ricontrolla mai.
   *
   * La seconda metà misura proprio quella potatura, che è il fatto su cui la
   * decisione si regge: uno schema non `.strict()` scarta le chiavi che non
   * conosce e restituisce un oggetto valido.
   */
  it('il formato è alla versione 2, perché un lettore vecchio taglierebbe il file in silenzio', () => {
    expect(SNAPSHOT_FORMAT_VERSION).toBe(2)

    const conIgnota = snapshotFile.parse({
      format: SNAPSHOT_FORMAT,
      formatVersion: SNAPSHOT_FORMAT_VERSION,
      producedBy: { instanceUuid: '9f2c', label: null, role: 'admin' },
      snapshot: { uuid: '4b81', version: 1, createdAt: 1725100000000, contentHash: 'sha256:a91f' },
      ...content,
      unaChiaveCheNonConosco: { e: 'sparisce senza dire niente' },
    })
    expect('unaChiaveCheNonConosco' in conIgnota).toBe(false)
  })
})
```

- [ ] **Passo 4: eseguire i test e guardare che il rosso sia quello giusto**

```bash
npm test -- src/shared/snapshot.test.ts 2>&1 | grep -E '^ *Tests '
```

Atteso: `Tests  7 failed | <S+3> passed (<S+10>)`, con **S** il numero letto al Passo 1. Se S vale
24, la riga dice `Tests  7 failed | 27 passed (34)`.

Il **totale** è la prima cosa da leggere, prima dei falliti: se dice ancora S, il blocco nuovo non è
stato caricato; se dice **meno** di S+10, Vitest ha scartato il file per un errore di sintassi e
nessuna di queste prove è stata eseguita — che non è una guardia inerte, è una prova non eseguita.

I sette falliti, uno per uno, e per quale motivo:

1. `nessuna finestra, finestra vuota e finestra con svincoli sono tre stringhe diverse` — oggi
   `canonicalize` ricostruisce tre chiavi e la quarta non la guarda, quindi le tre stringhe sono
   **una sola**: `Set` di dimensione 1.
2. `una finestra a zero svincoli ha esattamente questa forma` — manca il pezzo `"repair":{…}`.
3. `una finestra con svincoli ha esattamente questa forma` — idem.
4. `un rimborso cambiato di un credito cambia la stringa` — due stringhe identiche, perché nessuna
   delle due porta il rimborso.
5. `un file senza repair resta valido, e uno con repair a null no` — la prima metà passa, la
   seconda no: `repair` è oggi una chiave sconosciuta, e uno schema non `.strict()` la scarta
   invece di rifiutarla, quindi `success` è `true` dove il test vuole `false`. È lo stesso
   comportamento che l'ultimo test misura, letto qui dal lato che fa danno.
6. `un file con una ragione di svincolo che non esiste viene rifiutato` — la prima metà passa
   (`repair` viene potato e il resto è valido), la seconda no, per la stessa ragione del punto 5.
7. `il formato è alla versione 2…` — la costante vale ancora 1.

E **tre passano per la ragione sbagliata**, il che va detto adesso e non scoperto dopo:
`una chiave repair indefinita…`, `gli svincoli in ordine diverso…` e `non riordina l’array degli
svincoli che gli passi` sono verdi perché in questo momento nessuno guarda gli svincoli. Diventano
prove vere al Passo 8, e il giro delle mutazioni è il posto dove si verifica che lo siano diventate.

Il typecheck a questo punto **fallisce** — `SnapshotRelease` e `SnapshotRepair` non esistono, e
`repair` non è una proprietà di `SnapshotContent`. È previsto: Vitest transpila senza controllare i
tipi. Non eseguirlo qui, si esegue al Passo 9.

- [ ] **Passo 5: i due schemi nuovi, in `src/shared/snapshot.ts`**

Sostituisci l'import della riga 2 con:

```ts
import { CLASSIC_ROLES, REFUND_POLICIES, RELEASE_REASONS, type ClassicRole } from './domain'
```

Poi, **subito prima** del docblock che comincia con `Le tre parti che l'impronta copre` (cioè prima
di `export const snapshotContent`), inserisci i due schemi:

```ts
/**
 * Uno svincolo, come il file lo congela.
 *
 * Undici campi, e nessuno è deducibile a posteriori. `pricePaid` e `slotRole`
 * perché il listone di gennaio riscrive `player.role_classic` e le quotazioni, e
 * uno svincolo riletto a marzo direbbe che si è liberato uno slot diverso da
 * quello che si è liberato. `purchaseUuid` e `sequence` perché dicono **quale**
 * acquisto è stato annullato — sono contenuto, non un timbro: nominano una riga
 * che dal database è sparita, e senza di loro l'annullamento di uno svincolo non
 * potrebbe più essere l'inverso esatto dell'acquisto che ha cancellato.
 * `reason` perché è la conferma dell'utente, e `player.delisted_at` si azzera al
 * prossimo import del listone, quindi non è la memoria di niente.
 *
 * Il nome del giocatore è denormalizzato come negli acquisti, e per lo stesso
 * motivo del §7: il file deve restare leggibile da chi lo apre senza avere il
 * listone.
 */
export const snapshotRelease = z.object({
  uuid: z.string(),
  teamUuid: z.string(),
  playerIdentityKey: z.string(),
  playerName: z.string(),
  playerTeam: z.string().nullable(),
  purchaseUuid: z.string(),
  sequence: z.number().int(),
  pricePaid: z.number().int(),
  refund: z.number().int(),
  slotRole: z.enum(CLASSIC_ROLES),
  reason: z.enum(RELEASE_REASONS),
})

/**
 * La finestra di riparazione: quattro campi più i suoi svincoli.
 *
 * **Nessun orario.** Nessuno dei venti campi che il file congelava prima è un
 * orario, e non è un caso: con `closedAt` qui dentro, due macchine che
 * registrano la stessa riparazione produrrebbero due `contentHash` diversi, e
 * cadrebbe l'unica proprietà per cui `contentHash` esiste. I timbri della
 * finestra vivono nella busta, dove `createdAt` vive già.
 *
 * **`baseVersion` invece sì**, e non è un'eccezione alla riga qui sopra: dice su
 * quale versione cristallizzata la riparazione si appoggia, non quando è
 * successa, ed è uguale su ogni macchina. C'è anche una ragione pratica, ed è
 * dirimente: `repair_window.base_version` è `NOT NULL`, quindi senza il campo
 * nel file chi importa non ha da dove prenderla.
 *
 * **`minBid` non è quello della lega.** `snapshotLeague.minBid` è il minimo
 * dell'asta di agosto, che l'invariante 16 congela; questo è il pavimento della
 * riparazione, che la lega sceglie a gennaio. Sono due numeri diversi con lo
 * stesso nome, e il file deve saperli dire tutti e due o due fotografie della
 * stessa annata con minimi diversi non sarebbero nemmeno rappresentabili.
 *
 * **La regola per chi scrive questa chiave**, e riguarda la finestra e non gli
 * svincoli: `repair` si omette quando non c'è **nessuna riga** in
 * `repair_window` per l'annata; con una finestra aperta e zero svincoli si
 * scrive `releases: []`. Sono tre contenuti diversi e tre impronte diverse —
 * nessuna finestra, finestra vuota, finestra con svincoli — e una finestra a
 * zero svincoli è uno stato legittimo che porta comunque `minBid` e le due
 * politiche. Chi la scrive è `buildContent` in `src/main/services/snapshot.ts`,
 * ed è l'unico posto dell'applicazione che la scriva.
 */
export const snapshotRepair = z.object({
  baseVersion: z.number().int(),
  minBid: z.number().int(),
  refundStillInSerieA: z.enum(REFUND_POLICIES),
  refundGoneFromSerieA: z.enum(REFUND_POLICIES),
  releases: z.array(snapshotRelease),
})
```

- [ ] **Passo 6: la quarta chiave dentro `snapshotContent`, e il commento che diventerebbe falso**

Il docblock di `snapshotContent` cita il documento 1 §7 alla lettera — «`contentHash` copre solo
`league`, `teams` e `purchases`» — e da questo task quella frase è falsa in un documento e in un
commento insieme. Il documento lo aggiusta il Task 14; il commento è qui. Sostituisci il blocco
intero, docblock e schema:

```ts
/**
 * Le quattro parti che l'impronta copre, e nient'altro.
 *
 * Il §7 ne elencava tre — «`contentHash` copre `league`, `teams` e `purchases`,
 * non i metadati di produzione. Così due istanze che hanno registrato la stessa
 * asta producono lo stesso hash anche se firmato da persone diverse» — e la
 * quarta, `repair`, non cambia la regola ma la estende: la riparazione di
 * gennaio è contenuto, perché chi ha svincolato chi e per quanto è *cosa è
 * successo*, non *chi lo ha scritto*. Il tipo rende vero il resto per
 * costruzione: chi calcola l'impronta non ha in mano i metadati e non può
 * infilarceli per sbaglio.
 *
 * `repair` è **facoltativa e non nullable**, e la differenza si vede solo
 * nell'impronta: una chiave assente sparisce dalla forma canonica, una chiave a
 * `null` ci entra e sposterebbe l'impronta di ogni annata senza riparazione,
 * cioè di tutte quelle già cristallizzate.
 */
export const snapshotContent = z.object({
  league: snapshotLeague,
  teams: z.array(snapshotTeam),
  purchases: z.array(snapshotPurchase),
  repair: snapshotRepair.optional(),
})
```

E la lista dei tipi esportati, che diventa di sette righe. Le due nuove vanno **prima** di
`SnapshotContent`, che ora le usa:

```ts
export type SnapshotLeague = z.infer<typeof snapshotLeague>
export type SnapshotTeam = z.infer<typeof snapshotTeam>
export type SnapshotPurchase = z.infer<typeof snapshotPurchase>
export type SnapshotRelease = z.infer<typeof snapshotRelease>
export type SnapshotRepair = z.infer<typeof snapshotRepair>
export type SnapshotContent = z.infer<typeof snapshotContent>
export type SnapshotFile = z.infer<typeof snapshotFile>
```

`snapshotFile` non si tocca: è un `.extend()` di `snapshotContent` e la chiave gli arriva da sé.
Vale anche per `snapshotDetail` in `src/shared/contracts.ts:852`, che lo trasporta sull'IPC.

- [ ] **Passo 7: la versione del formato, e perché un'aggiunta la alza**

Sostituisci il docblock e il valore di `SNAPSHOT_FORMAT_VERSION` (il docblock comincia con
«`formatVersion` **1**, e si alza solo per un cambiamento…»):

```ts
/**
 * `formatVersion` **2**, e il salto è per un'**aggiunta**, che di regola non lo
 * meriterebbe.
 *
 * La regola di casa è quella del dataset, e il `CLAUDE.md` la scrive per esteso:
 * un campo aggiunto è additivo, il lettore lo tratta come opzionale e il numero
 * non si muove. La 1 diceva questo, ed era giusta.
 *
 * Qui si alza lo stesso perché la premessa non regge: `snapshotFile` è uno
 * `z.object` **non `.strict()`**, quindi un'applicazione della versione 1 che
 * aprisse un file di gennaio non fallirebbe. Butterebbe via `repair` in
 * silenzio, scriverebbe nel database la fotografia potata, e ci appiccicherebbe
 * accanto la `contentHash` copiata dal file — un'impronta che non descrive più
 * il suo contenuto, in un sistema che non la ricontrolla mai. Con la 2 quel file
 * muore su `SNAPSHOT_FORMAT_TOO_NEW`, che è l'unico messaggio dell'app che dice
 * «Aggiorna Fanta Help».
 *
 * Sale sui file prodotti **da qui in avanti**, e non tocca niente di ciò che è
 * già in archivio: il numero sta nella busta e non nel contenuto che si hascia,
 * quindi le fotografie di settembre restano versione 1 con la loro impronta. E i
 * file della 1 continuano a entrare: il controllo in `snapshot-io.ts` rifiuta
 * solo ciò che dichiara **più** di quanto questa app conosca.
 */
export const SNAPSHOT_FORMAT_VERSION = 2
```

- [ ] **Passo 8: `canonicalize`, la quarta chiave per spread condizionale**

Sostituisci il docblock e il corpo di `canonicalize` (il docblock comincia con «La forma canonica
del contenuto di uno snapshot.»):

```ts
/**
 * La forma canonica del contenuto di uno snapshot.
 *
 * Oltre alle chiavi, **tre array vengono riordinati**. Gli acquisti per `uuid`,
 * come dice l'invariante 15: l'ordine in cui sono stati registrati è l'ordine di
 * una serata, e due persone che hanno registrato la stessa asta lo hanno
 * diverso. Le squadre per `uuid`, che l'invariante non nomina perché dà per
 * scontato ciò che vale per gli acquisti: senza, la stessa lega letta con un
 * `ORDER BY` diverso darebbe due impronte, e lo scopo dichiarato del §7 — «due
 * istanze che hanno registrato la stessa asta producono lo stesso hash» —
 * cadrebbe sul primo confronto. L'ordine vero delle squadre non si perde: sta
 * dentro ogni squadra, in `orderIndex`. E gli svincoli, per la stessa ragione
 * degli acquisti: un array lasciato nell'ordine del `select` reintroduce nella
 * quarta chiave la fragilità che le altre tre hanno risolto.
 *
 * Riordinare copie, non gli array che arrivano: `sort` muta, e il chiamante ci
 * scrive dentro il file che poi pubblica.
 *
 * **Le chiavi si ricostruiscono a mano, una per una**, e questa è la riga da
 * ricordare: un campo aggiunto al solo `snapshotContent` sarebbe invisibile
 * all'impronta, perché qui non ci arriva. Vale per la quarta chiave come per la
 * quinta che verrà.
 */
export function canonicalize(content: SnapshotContent): string {
  const byUuid = <T extends { uuid: string }>(items: readonly T[]): T[] =>
    [...items].sort((a, b) => (a.uuid < b.uuid ? -1 : a.uuid > b.uuid ? 1 : 0))

  return canonicalJson({
    league: content.league as unknown as Json,
    teams: byUuid(content.teams) as unknown as Json,
    purchases: byUuid(content.purchases) as unknown as Json,
    // Chiave **omessa** e non chiave a `null`: un'annata senza riparazione deve
    // dare la stringa di prima, carattere per carattere. La prova che lo regge è
    // la stringa d'oro che sta nel file di test da prima di questo campo.
    ...(content.repair === undefined
      ? {}
      : {
          repair: {
            ...content.repair,
            releases: byUuid(content.repair.releases),
          } as unknown as Json,
        }),
  })
}
```

Lo spread condizionale dentro l'oggetto passato a `canonicalJson` compila sotto la configurazione
stretta di questo progetto — **verificato applicando la modifica su `main` e lanciando
`npm run typecheck`, verde su `typecheck:node` e su `typecheck:web`** — perché il ramo vuoto è `{}`
e non `{ repair: undefined }`, che sarebbe una proprietà opzionale non assegnabile a `Json`.

- [ ] **Passo 9: verde, tipi, e la stringa d'oro che non si è mossa**

```bash
npm test -- src/shared/snapshot.test.ts 2>&1 | grep -E '^ *Tests ' && npm run typecheck
```

Atteso: `Tests  <S+10> passed (<S+10>)` e typecheck silenzioso su `typecheck:node` e
`typecheck:web`.

E la verifica che vale più di tutte, perché è l'unica che dice che «un'annata senza finestra dà
l'impronta di prima» tiene davvero:

```bash
git diff -U0 -- src/shared/snapshot.test.ts | grep '^-' | grep -v '^---'
```

Atteso: **soltanto** le righe del blocco di import che hai sostituito. Se compare una riga che
comincia per `-` e contiene `"league":{"auctionFormat"`, hai riscritto la stringa d'oro esistente:
rimettila com'era e rifai le aggiunte accanto. Riscriverla è precisamente il modo in cui la
proprietà si perde — la stringa nuova combacerebbe sempre con sé stessa, e non direbbe più niente su
ciò che l'app produceva ieri.

- [ ] **Passo 10: il produttore — `buildContent` impara a emettere la quarta chiave**

Questo è il passo per cui il task esiste, e senza il quale tutto il resto è un tipo che nessuno
riempie. `buildContent` è l'unico posto dell'applicazione che costruisca un `SnapshotContent`, e il
suo unico chiamante è `crystallise`.

Prima l'import degli schemi. In `src/main/services/snapshot.ts` il blocco
`import { … } from '@shared/snapshot'` **non cambia**: `buildContent` restituisce un
`SnapshotContent` e i due tipi nuovi non gli servono per nome.

Il blocco `import { … } from '../db/schema'` invece sì. Deve contenere `playerRelease` e
`repairWindow` (quest'ultimo l'ha già messo il Task 5 per la guardia dell'invariante 32; se non
c'è, mettilo tu). In ordine alfabetico, `playerRelease` sta fra `player` e `purchase`:

```ts
import {
  appInstance,
  fantaTeam,
  league,
  leagueSlot,
  leagueSnapshot,
  player,
  playerRelease,
  purchase,
  repairWindow,
  serieATeam,
} from '../db/schema'
```

Poi, dentro `buildContent`, **subito dopo** il blocco che assegna `const purchases = on.select(…)`
— cioè dopo la sua riga `.all()` e prima del `return` — inserisci:

```ts
  /*
    La quarta chiave, e la regola sta sulla **finestra**, non sugli svincoli.

    `repair` si omette quando non c'è nessuna riga in `repair_window` per questa
    annata; con una finestra aperta e **zero** svincoli si scrive `releases: []`.
    Sono tre contenuti diversi e tre impronte diverse — nessuna finestra,
    finestra vuota, finestra con svincoli — perché una finestra a zero svincoli
    porta comunque `minBid` e le due politiche, che nel file non stanno da
    nessun'altra parte: `snapshotLeague.minBid` è il minimo dell'asta di agosto,
    un altro numero con lo stesso nome.

    Chiave **omessa** per spread condizionale e non chiave scritta a `undefined`,
    così `'repair' in file` è falso e chi legge il file non deve distinguere fra
    «non c'era» e «c'era e non diceva niente».

    `idx_repair_league` è UNIQUE su `league_id`, quindi questo `.get()` è una
    riga o nessuna e non il primo di molti.
  */
  const repairRow = on
    .select({
      id: repairWindow.id,
      baseVersion: repairWindow.baseVersion,
      minBid: repairWindow.minBid,
      refundStillInSerieA: repairWindow.refundStillInSerieA,
      refundGoneFromSerieA: repairWindow.refundGoneFromSerieA,
    })
    .from(repairWindow)
    .where(eq(repairWindow.leagueId, leagueId))
    .get()

  /*
    Gli undici campi di uno svincolo, e nessuno ricalcolato.

    `pricePaid`, `slotRole`, `purchaseUuid` e `sequence` si leggono da
    `player_release` e **non** da `purchase`: quella riga è stata cancellata per
    davvero quando lo svincolo è avvenuto, ed è per questo che la tabella se li è
    copiati. Un `join` su `purchase` qui non troverebbe niente.

    Il club è un `leftJoin` per la stessa ragione degli acquisti qui sopra:
    `player.serie_a_team_id` è NOT NULL, ma la chiave esterna la fa rispettare
    `PRAGMA foreign_keys`, e un file toccato da qualcos'altro può avere un
    riferimento rotto. Con un join interno lo svincolo **sparirebbe** dalla
    fotografia, e sarebbe una riga in meno che nessuno potrà più correggere.

    L'`ORDER BY` è per la leggibilità del JSON che finisce su disco, non per
    l'impronta: `canonicalize` riordina per `uuid` comunque. La sequenza è quella
    dell'acquisto annullato, quindi mette gli svincoli nell'ordine in cui quei
    giocatori erano stati comprati.
  */
  const releases = repairRow
    ? on
        .select({
          uuid: playerRelease.uuid,
          teamUuid: fantaTeam.uuid,
          playerIdentityKey: player.identityKey,
          playerName: player.name,
          playerTeam: serieATeam.name,
          purchaseUuid: playerRelease.purchaseUuid,
          sequence: playerRelease.sequence,
          pricePaid: playerRelease.pricePaid,
          refund: playerRelease.refund,
          slotRole: playerRelease.slotRole,
          reason: playerRelease.reason,
        })
        .from(playerRelease)
        .innerJoin(fantaTeam, eq(playerRelease.fantaTeamId, fantaTeam.id))
        .innerJoin(player, eq(playerRelease.playerId, player.id))
        .leftJoin(serieATeam, eq(player.serieATeamId, serieATeam.id))
        .where(eq(playerRelease.windowId, repairRow.id))
        .orderBy(asc(playerRelease.sequence))
        .all()
    : []
```

E il `return` in fondo alla funzione diventa:

```ts
  return {
    league: { ...row, defenseModifier: row.defenseModifier === 1, slots },
    teams,
    purchases: purchases.map((p) => ({ ...p, slotRole: p.slotRole as ClassicRole })),
    ...(repairRow === undefined
      ? {}
      : {
          repair: {
            baseVersion: repairRow.baseVersion,
            minBid: repairRow.minBid,
            refundStillInSerieA: repairRow.refundStillInSerieA,
            refundGoneFromSerieA: repairRow.refundGoneFromSerieA,
            releases,
          },
        }),
  }
```

Tre cose su questo blocco, tutte e tre misurate e non ricordate:

1. **Le due colonne `slotRole` e `reason` non hanno bisogno di nessun cast.** Sono dichiarate con
   l'opzione `enum` in `schema.ts`, e drizzle porta il tipo ristretto fin dentro la proiezione del
   `select`. Il `as ClassicRole` sulla riga degli acquisti qui sopra è un residuo: **misurato**,
   togliendolo `npm run typecheck:node` resta verde. Questo task non lo toglie — non è suo — ma non
   lo imita.
2. **`asc` e `eq` sono già importati** in testa al file (`import { and, asc, desc, eq, sql } from
   'drizzle-orm'`). Non aggiungere import da drizzle.
3. **`repairRow` e non `window`.** Un identificatore chiamato `window` in un file del main è un
   nome che il prossimo lettore leggerà due volte, e `crystallise` ha già una sua variabile locale
   `repair` per la guardia dell'invariante 32: due nomi uguali in due funzioni dello stesso file
   sono la cosa che si confonde rileggendo.

- [ ] **Passo 11: tipi, suite intera, e la prova che i due file che «non si toccano» davvero non si sono toccati**

```bash
npm run typecheck && npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
```

Atteso: typecheck silenzioso, e **N+10** test, tutti verdi, con **N** il numero letto al Passo 1.
Nessun altro file cambia comportamento: `workbook.test.ts` costruisce il suo `SnapshotFile` senza
`repair`, e con una chiave facoltativa continua a validare.

Poi la verifica che `contracts.ts` non serviva davvero, invece della dichiarazione che non serviva:

```bash
git status --porcelain
```

Atteso: **tre** file modificati e nient'altro — `src/shared/snapshot.ts`,
`src/shared/snapshot.test.ts`, `src/main/services/snapshot.ts`. Se compare `src/shared/contracts.ts`
o `src/main/services/snapshot-io.ts`, hai fatto il lavoro di un altro task e va tolto: il primo
riceve la chiave per estensione, il secondo è del Task 12.

- [ ] **Passo 12: l'harness, il verso che deve funzionare**

I test girano su Node e non possono aprire il database: il guardrail del `CLAUDE.md` lo vieta, e ha
ragione. Quindi tutto quello che il Passo 10 decide — un nome di colonna sbagliato, un join sulla
tabella sbagliata, la regola dell'omissione applicata agli svincoli invece che alla finestra — non
ha **nessun** test che possa accorgersene. Si vede solo qui.

`crystallise`, `openWindow`, `closeReleases`, `closeWindow` e `releasePlayer` hanno tutti la firma
`(input, db, actorUuid)` e **non leggono niente da `ctx`**: nessun `readGrid`, nessun `backup`,
nessun `chooseSnapshot`. È il motivo per cui questo harness può chiamarli direttamente senza che
un rifiuto arrivi dalla parte sbagliata.

```bash
mkdir -p /tmp/fanta-snapshot
cp /home/edoardocicognani/Code/fanta-help/.claude/skills/prova-servizio/harness.ts \
   /tmp/fanta-snapshot/h-snapshot-repair.ts
```

Poi **sostituisci tutto quello che sta sotto il commento `/* ------- le prove */`** con questo. Il
preambolo del modello resta com'è: porta il database in memoria con lo schema vero — tutte le
migrazioni di `drizzle/`, la `0005` compresa — `foreign_keys = ON`, due stagioni, la squadra di
Serie A numero 1, e gli aiutanti `player()` e `prova()`.

```ts
import { createLeague } from '/home/edoardocicognani/Code/fanta-help/src/main/services/league'
import {
  closeReleases,
  closeWindow,
  openWindow,
  releasePlayer,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/repair'
import { crystallise } from '/home/edoardocicognani/Code/fanta-help/src/main/services/snapshot'

/* ---------------------------------------------------------------- la semina */

// I prezzi sono tutti diversi e a una e due cifre: «metà» si vede solo se
// arrotonda davvero, e su un fissato dove ogni prezzo vale 1 metà di 1 fa 1 e
// non mostra niente. 47 -> 24 è l'arrotondamento al più vicino.
const SOMMER = player('2026-27', 1, 'Sommer', 'P')
const DIMARCO = player('2026-27', 1, 'Dimarco', 'D')
const BARELLA = player('2026-27', 1, 'Barella', 'C')
const PALEARI = player('2026-27', 1, 'Paleari', 'P')

const QUANDO = 1_757_000_000_000

// Paleari è fuori dal listone di gennaio: è lui a giustificare
// `gone_from_serie_a`, che è la ragione con la politica «tutto».
conn.prepare('update player set delisted_at=? where id=?').run(QUANDO, PALEARI)

/**
 * Un'annata in revisione con quattro acquisti, con uuid e sequenze scelti da me.
 *
 * Gli acquisti si seminano in SQL e non con `assign`: qui serve poter asserire
 * che `purchaseUuid` e `sequence` nello snapshot sono **copie congelate** della
 * riga cancellata, e con uuid generati a caso non ci sarebbe niente da
 * confrontare.
 */
function semina(nome: string): { id: number; gg: number; nf: number } {
  const lega = createLeague(
    {
      name: nome,
      seasonId: '2026-27',
      mode: 'classic',
      auctionFormat: 'call',
      budget: 500,
      minBid: 1,
      slots: { P: 1, D: 1, C: 1, A: 1 },
      teams: [
        { name: 'Gambe Grosse', manager: 'Edoardo', color: '#C67DBD', isMine: true },
        { name: 'Notte Fonda', manager: null, color: '#4C9F70', isMine: false },
      ],
    },
    db,
  )
  const gg = lega.teams.find((t: any) => t.name === 'Gambe Grosse').id
  const nf = lega.teams.find((t: any) => t.name === 'Notte Fonda').id

  let seq = 0
  const compra = (team: number, playerId: number, prezzo: number, ruolo: string): void => {
    seq += 1
    conn
      .prepare(
        'insert into purchase (uuid,league_id,fanta_team_id,player_id,price,slot_role,sequence,created_at,updated_at)' +
          ' values (?,?,?,?,?,?,?,?,?)',
      )
      .run(`${nome}-p${seq}`, lega.id, team, playerId, prezzo, ruolo, seq, QUANDO, QUANDO)
  }
  compra(gg, SOMMER, 47, 'P')
  compra(gg, DIMARCO, 45, 'D')
  compra(nf, BARELLA, 30, 'C')
  compra(nf, PALEARI, 12, 'P')

  // `crystallise` esige un'annata da cui si possa passare a `closed`.
  conn.prepare("update league set status='review' where id=?").run(lega.id)
  return { id: lega.id, gg, nf }
}

const senza = semina('Senza riparazione')
const vuota = semina('Finestra vuota')
const piena = semina('Finestra con svincoli')

const REGOLE = {
  minBid: 12,
  refundStillInSerieA: 'half' as const,
  refundGoneFromSerieA: 'all' as const,
}

/** L'id dell'acquisto di un giocatore, per nome, dentro un'annata. */
function acquistoDi(leagueId: number, nome: string): number {
  return (
    conn
      .prepare(
        'select p.id as id from purchase p join player pl on pl.id = p.player_id' +
          ' where p.league_id = ? and pl.name = ?',
      )
      .get(leagueId, nome) as any
  ).id
}

/* ----------------------------------------------------------------- le prove */

/*
  1 — Nessuna finestra: la chiave non c'è, e non c'è nemmeno nel JSON scritto su
  disco. È la metà dell'invariante che nessun test di Vitest può guardare, perché
  guarda il file che `crystallise` **salva**, non la stringa canonica.
*/
prova('senza finestra: la quarta chiave è assente, non vuota', () => {
  const d = crystallise({ leagueId: senza.id }, db, ME)
  return (
    `formatVersion ${d.file.formatVersion}` +
    ` · 'repair' in file: ${'repair' in d.file}` +
    ` · nel JSON: ${JSON.stringify(d.file).includes('"repair"')}` +
    ` · acquisti ${d.file.purchases.length}`
  )
})

/*
  2 — Finestra aperta e zero svincoli: la chiave c'è, `releases` è un array
  vuoto, e i quattro campi della finestra ci sono tutti. È lo stato che il gesto
  della chiusura degli svincoli benedice, ed è quello che una prova a due casi
  non distinguerebbe da «nessuna finestra».
*/
prova('finestra a zero svincoli: releases è [] e le regole ci sono', () => {
  crystallise({ leagueId: vuota.id }, db, ME)
  const w = openWindow({ leagueId: vuota.id, ...REGOLE }, db, ME)
  closeReleases({ windowId: w.id }, db, ME)
  closeWindow({ windowId: w.id }, db, ME)
  const d = crystallise({ leagueId: vuota.id }, db, ME)
  return `versione ${d.version} · repair ${JSON.stringify((d.file as any).repair)}`
})

/*
  3 — Due svincoli veri, fatti dal servizio vero.

  Le righe non sono scritte a mano: le scrive `releasePlayer`, che è l'unica cosa
  che le scriverà in produzione. Un fissato inventato qui sarebbe il doppione più
  gentile della cosa che imita — concorderebbe con le mie aspettative per
  costruzione — e non direbbe niente su un nome di colonna sbagliato.

  `teamUuid` viene risolto contro le squadre del file: un join sulla tabella
  sbagliata darebbe un uuid che esiste e appartiene a qualcun altro, che è
  esattamente il modo in cui un errore così non si vede.
*/
prova('finestra con due svincoli: undici campi, e sono copie congelate', () => {
  crystallise({ leagueId: piena.id }, db, ME)
  const w = openWindow({ leagueId: piena.id, ...REGOLE }, db, ME)
  releasePlayer(
    { windowId: w.id, purchaseId: acquistoDi(piena.id, 'Sommer'), reason: 'still_in_serie_a' },
    db,
    ME,
  )
  releasePlayer(
    { windowId: w.id, purchaseId: acquistoDi(piena.id, 'Paleari'), reason: 'gone_from_serie_a' },
    db,
    ME,
  )
  closeReleases({ windowId: w.id }, db, ME)
  closeWindow({ windowId: w.id }, db, ME)

  const d = crystallise({ leagueId: piena.id }, db, ME)
  const r = (d.file as any).repair
  const squadra = (uuid: string): string =>
    d.file.teams.find((t: any) => t.uuid === uuid)?.name ?? '??? uuid sconosciuto'

  return (
    `versione ${d.version} · acquisti rimasti ${d.file.purchases.length}` +
    ` · baseVersion ${r.baseVersion} · minBid ${r.minBid}` +
    ` · ${r.refundStillInSerieA}/${r.refundGoneFromSerieA}` +
    ` · svincoli ${r.releases.length}\n` +
    r.releases
      .map(
        (x: any) =>
          `       ${x.playerName} · ${x.playerTeam} · ${squadra(x.teamUuid)} · ${x.playerIdentityKey}` +
          ` · acquisto ${x.purchaseUuid} seq ${x.sequence}` +
          ` · pagato ${x.pricePaid} rimborso ${x.refund} ruolo ${x.slotRole} · ${x.reason}`,
      )
      .join('\n')
  )
})
```

```bash
bash .claude/skills/prova-servizio/run.sh /tmp/fanta-snapshot/h-snapshot-repair.ts
```

Atteso, riga per riga:

```
OK   senza finestra: la quarta chiave è assente, non vuota  formatVersion 2 · 'repair' in file: false · nel JSON: false · acquisti 4
OK   finestra a zero svincoli: releases è [] e le regole ci sono  versione 2 · repair {"baseVersion":1,"minBid":12,"refundStillInSerieA":"half","refundGoneFromSerieA":"all","releases":[]}
OK   finestra con due svincoli: undici campi, e sono copie congelate  versione 2 · acquisti rimasti 2 · baseVersion 1 · minBid 12 · half/all · svincoli 2
       Sommer · Inter · Gambe Grosse · fc-1 · acquisto Finestra con svincoli-p1 seq 1 · pagato 47 rimborso 24 ruolo P · still_in_serie_a
       Paleari · Inter · Notte Fonda · fc-4 · acquisto Finestra con svincoli-p4 seq 4 · pagato 12 rimborso 12 ruolo P · gone_from_serie_a
```

Cosa leggere davvero, perché un `OK` da solo non dice niente:

- **`nel JSON: false`** è la riga che vale di più: dice che la chiave non è nemmeno scritta a
  `undefined`, e che il file di un'annata senza riparazione è quello di prima.
- **`minBid 12`** e non 1. Se dicesse 1, il produttore sta leggendo `league.min_bid` invece di
  `repair_window.min_bid` — i due numeri con lo stesso nome — e nessun tipo lo direbbe.
- **`half/all`** e non `all/half`: le due politiche valgono diverso apposta, e uno scambio fra loro
  sarebbe invisibile se valessero uguale.
- **`Gambe Grosse` e `Notte Fonda`**, non `??? uuid sconosciuto` e non due volte la stessa: è il
  join su `fanta_team` che regge, non la fortuna.
- **`pagato 47 rimborso 24`** sulla riga di Sommer: prezzo e rimborso sono due numeri diversi,
  quindi uno scambio fra i due campi si vede. Su Paleari valgono tutti e due 12, perché la politica
  `all` rimborsa per definizione l'intero: **su quella riga uno scambio non si vede**, e va detto
  invece di lasciarlo credere coperto.
- **`acquisto …-p1 seq 1`**: sono le coordinate della riga `purchase` che lo svincolo ha
  cancellato, e quella riga dal database è sparita. Se comparissero due uuid uguali, o una sequenza
  ricalcolata, non sarebbero più copie congelate.
- **`acquisti rimasti 2`**: quattro meno i due svincolati. La fotografia di gennaio mostra le rose
  come sono adesso, e gli svincolati stanno nella quarta chiave.

- [ ] **Passo 13: l'harness nel verso rotto, che è l'unico verso che prova qualcosa**

Un harness eseguito in un verso solo stampa i numeri giusti anche col codice rotto. Il verso che
conta è l'altro.

**Prima il salvataggio, e non è una formalità.** `git checkout` su questo file butterebbe via tutto
il Passo 10:

```bash
cp src/main/services/snapshot.ts /tmp/fanta-snapshot/snapshot.ts.intatto
```

Poi rompi la lettura della finestra — la `where` di `buildContent`, che è diversa da quella della
guardia dell'invariante 32 dentro `crystallise` (quella dice `input.leagueId`):

```bash
grep -c 'eq(repairWindow.leagueId, leagueId)' src/main/services/snapshot.ts
perl -0pi -e 's/eq\(repairWindow\.leagueId, leagueId\)/eq(repairWindow.leagueId, -1)/' \
  src/main/services/snapshot.ts
bash .claude/skills/prova-servizio/run.sh /tmp/fanta-snapshot/h-snapshot-repair.ts
```

Il `grep -c` deve dire **1** prima di sostituire: se dicesse 2, l'espressione colpirebbe anche la
guardia dell'invariante 32 e la prova direbbe un'altra cosa.

Atteso col codice rotto:

```
OK   senza finestra: … (identica: questa prova non tocca la riga rotta)
OK   finestra a zero svincoli: …  versione 2 · repair undefined
RIF  finestra con due svincoli: … -> TypeError :: Cannot read properties of undefined (reading 'baseVersion')
```

**Se le tre righe restano quelle del Passo 12, l'harness non sta provando niente** e va capito
perché prima di andare avanti: la sostituzione non ha combaciato, oppure stai eseguendo un file
diverso da quello che hai modificato.

Poi rimetti a posto, e **con la copia, non con git**:

```bash
cp /tmp/fanta-snapshot/snapshot.ts.intatto src/main/services/snapshot.ts
npm run typecheck && npm test 2>&1 | grep -E '^ *Tests '
```

Atteso: verde, e di nuovo **N+10**.

- [ ] **Passo 14: contare le occorrenze, prima di mutare**

Le mutazioni si ancorano alla riga del dato, e `perl -0pi -e 's///'` senza `/g` colpisce la
**prima** occorrenza — che in questa repo è quasi sempre dentro un commento, perché i docblock
citano i valori che spiegano. Qui il rischio è reale: il comparatore per `uuid` compare **anche**
dentro `snapshotReport`, dove scioglie i pari fra due acquisti, e una mutazione che lo colpisse là
morirebbe grazie a un test che non c'entra niente — cioè dichiarerebbe coperta una guardia che
nessuno tocca.

```bash
grep -c 'const byUuid = <T extends { uuid: string }>(items: readonly T\[\]): T\[\] =>' src/shared/snapshot.ts
grep -c '\[\.\.\.items\]\.sort' src/shared/snapshot.ts
grep -c 'a\.uuid < b\.uuid ? -1 : a\.uuid > b\.uuid ? 1 : 0' src/shared/snapshot.ts
grep -c '\.\.\.(content\.repair === undefined' src/shared/snapshot.ts
grep -c '^      ? {}$' src/shared/snapshot.ts
grep -c 'releases: byUuid(content\.repair\.releases)' src/shared/snapshot.ts
grep -c 'repair: snapshotRepair\.optional()' src/shared/snapshot.ts
grep -c 'reason: z\.enum(RELEASE_REASONS)' src/shared/snapshot.ts
grep -c 'export const SNAPSHOT_FORMAT_VERSION = 2' src/shared/snapshot.ts
```

Attesi, nell'ordine: `1 1 2 1 1 1 1 1 1`. Il **2** della terza riga è quello previsto e spiegato
sopra, ed è la ragione per cui la mutazione sul verso dell'ordinamento è ancorata alle due righe di
`byUuid` insieme e non al solo comparatore. Ogni altra riga che risponda diverso da 1 va sistemata
prima di procedere: allunga l'espressione finché non è unica, o la skill risponderà `SOPRAVVISSUTA`
per la ragione sbagliata.

Una cosa da dire adesso, perché è una zona che il giro delle mutazioni **non** copre: `/muta` gira
Vitest, e `src/main/services/snapshot.ts` non ha nessun test che lo esegua. Qualunque mutazione su
`buildContent` sopravviverebbe, e non perché la guardia sia inerte: perché su Node quel file non si
può nemmeno importare. Il produttore lo coprono i due versi dell'harness, Passi 12 e 13, e sono
loro il pezzo di prova — non un elenco più lungo nel TSV.

- [ ] **Passo 15: il giro delle mutazioni**

Otto mutazioni, ognuna una modifica che un lettore distratto potrebbe fare davvero. Il TSV vuole una
tabulazione vera fra descrizione ed espressione, quindi si scrive con `printf`.

```bash
TSV="$(mktemp -d)/mutazioni-snapshot.tsv"
printf '%s\t%s\n' \
  "la quarta chiave non entra mai (guardia invertita)" 's/\.\.\.\(content\.repair === undefined/...(content.repair !== undefined/' \
  "chiave a null invece che omessa" 's/      \? \{\}/      ? { repair: null as unknown as Json }/' \
  "gli svincoli non si riordinano" 's/releases: byUuid\(content\.repair\.releases\)/releases: content.repair.releases/' \
  "verso dell ordinamento per uuid invertito" 's/const byUuid = <T extends \{ uuid: string \}>\(items: readonly T\[\]\): T\[\] =>\n    \[\.\.\.items\]\.sort\(\(a, b\) => \(a\.uuid < b\.uuid \? -1 : a\.uuid > b\.uuid \? 1 : 0\)\)/const byUuid = <T extends { uuid: string }>(items: readonly T[]): T[] =>\n    [...items].sort((a, b) => (a.uuid > b.uuid ? -1 : a.uuid < b.uuid ? 1 : 0))/' \
  "la copia sparisce: sort muta l array del chiamante" 's/\[\.\.\.items\]\.sort/(items as T[]).sort/' \
  "repair obbligatoria invece che facoltativa" 's/repair: snapshotRepair\.optional\(\)/repair: snapshotRepair/' \
  "la ragione dello svincolo non e piu un elenco chiuso" 's/reason: z\.enum\(RELEASE_REASONS\)/reason: z.string()/' \
  "il salto di versione tolto" 's/export const SNAPSHOT_FORMAT_VERSION = 2/export const SNAPSHOT_FORMAT_VERSION = 1/' \
  > "$TSV"
cat -A "$TSV" | head -3   # deve mostrare un ^I fra le due colonne
bash .claude/skills/muta/muta.sh src/shared/snapshot.ts "$TSV" src/shared/snapshot.test.ts
```

Atteso: `base: <S+10> test` e otto `uccisa`, poi `tutte uccise, e il totale non si è mosso`.

Cosa uccide cosa, perché un verde è una prova solo se sai **quale** test è caduto:

1. **guardia invertita** — con una finestra la chiave sparisce e le due stringhe d'oro nuove
   falliscono; **senza** finestra il ramo esegue `content.repair.releases` su `undefined` e la
   stringa d'oro **vecchia** muore con un `TypeError`. È la mutazione che dimostra che le due metà
   della proprietà sono difese da due prove diverse.
2. **chiave a null** — cade la stringa d'oro **esistente**, quella che nessuno ha toccato: la sua
   uscita guadagna `"repair":null`. Se questa sopravvivesse, vorrebbe dire che il test d'oro è stato
   riscritto.
3. **svincoli non riordinati** — cadono `gli svincoli in ordine diverso…` e la stringa d'oro con
   svincoli, perché il fissato è scritto al rovescio. È la prova che quei due test, verdi già al
   Passo 4 per la ragione sbagliata, ora guardano qualcosa.
4. **verso invertito** — cadono tutte e tre le stringhe d'oro insieme, la vecchia compresa.
5. **copia sparita** — cade `non riordina l’array degli svincoli che gli passi`, e con lui il
   gemello sugli acquisti.
6. **repair obbligatoria** — cade `un file senza repair resta valido…`: un file di settembre
   smetterebbe di validare, che è il modo peggiore di rompere l'import, perché il rifiuto direbbe
   «non ha la forma di un resoconto» a un file che ce l'ha.
7. **ragione non più un elenco chiuso** — cade la seconda metà di `un file con una ragione di
   svincolo che non esiste viene rifiutato`. È la mutazione che dice che lo schema **guarda** dentro
   la quarta chiave invece di limitarsi a trasportarla.
8. **versione tolta** — cade `il formato è alla versione 2…`.

- [ ] **Passo 16: riportare i sopravvissuti invece di archiviarli**

Scrivi l'esito nel messaggio finale del task, mutazione per mutazione. Una `SOPRAVVISSUTA` qui ha
tre letture possibili, in ordine di frequenza:

1. **il fissato non raggiunge il caso** — quasi sempre perché l'array degli svincoli è capitato già
   in ordine di `uuid`, e allora riordinarlo non lo cambia. Si controlla che nel fissato `f2a8`
   stia **prima** di `e9c4`.
2. **la mutazione ha colpito la prosa** — il file è cambiato, i test passano, e il codice è intatto:
   si torna al Passo 14 e si allunga l'espressione. `ESPRESSIONE NON APPLICATA` invece dice il
   contrario, che il `perl` non ha combaciato affatto.
3. **il totale è calato** — `FILE SCARTATO`: la mutazione ha rotto la sintassi e Vitest ha buttato
   via il file. Non è una guardia inerte, è una prova non eseguita.

Se una sopravvive e la si copre con un test nuovo, si rilancia il giro intero: il TSV è già lì.

E riporta anche i due versi dell'harness, che sono la sola copertura che `buildContent` ha: cosa ha
stampato col codice buono e cosa col codice rotto.

- [ ] **Passo 17: il commit, in due comandi separati**

```bash
git add src/shared/snapshot.ts src/shared/snapshot.test.ts src/main/services/snapshot.ts
```

```bash
git commit -m "$(cat <<'EOF'
L'impronta di uno snapshot copre anche la riparazione, e c'è chi la scrive

`repair` entra come quarta chiave di primo livello: la finestra con `baseVersion`,
il suo minimo e le due politiche, più gli svincoli con prezzo pagato, rimborso,
ruolo di slot, uuid e sequenza dell'acquisto annullato, e ragione confermata. Sono
contenuto — cosa è successo, non chi lo ha scritto — e senza di loro due annate che
differiscono per otto svincoli si dichiarerebbero identiche.

Nessun orario dentro: `closedAt` è tagliato apposta, perché due macchine che
registrano la stessa riparazione devono ottenere la stessa impronta, che è l'unica
cosa per cui `contentHash` esiste.

`canonicalize` guadagna la chiave per spread condizionale, **omessa** e non a
`null`: un'annata senza finestra continua a dare la stringa di prima carattere per
carattere, e a dirlo è la stringa d'oro che c'era già e che non è stata toccata.
Accanto ne stanno due nuove, letterali — finestra a zero svincoli e finestra con
svincoli — perché con due sole prove il caso di mezzo, che è legittimo, non si
distinguerebbe da nessuno dei due estremi.

E `buildContent` impara a emetterla, che è la metà senza la quale il resto sarebbe
un tipo che nessuno riempie: una lettura di `repair_window` per l'annata e una di
`player_release` in join con la squadra, il giocatore e il suo club. La regola sta
sulla finestra e non sugli svincoli — chiave assente quando non c'è nessuna riga,
`releases: []` quando la finestra c'è e nessuno è stato svincolato.

`SNAPSHOT_FORMAT_VERSION` sale a 2 per un'aggiunta, contro la regola di casa, e il
docblock dice perché: `snapshotFile` non è `.strict()`, quindi senza il salto
un'app vecchia accetterebbe un file di gennaio, ne butterebbe via la riparazione in
silenzio e le appiccicherebbe accanto l'impronta originale. Le fotografie in
archivio non si muovono: il numero sta nella busta, non nel contenuto che si hascia.

Otto mutazioni con /muta, tutte uccise. Il produttore, che Vitest non può toccare,
è provato con /prova-servizio nei due versi: col codice buono stampa i due svincoli
con le loro copie congelate, con la lettura della finestra rotta la chiave sparisce.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Nessun trailer `Release:`: questo passo cambia il formato di ciò che l'app scrive, ma non aggiunge
niente che l'utente possa vedere o premere, quindi pesa `patch`, che è il pavimento e non un default
nascosto. Il `minor` della fase arriva col commit dei gesti.

---

### Task 8: Il bruciato attraversa sei punti, e tre non sono sottrazioni

I crediti bruciati da uno svincolo — `price_paid − refund` — devono uscire dal budget di una
squadra ovunque quel budget venga speso, letto, fotografato o confrontato. La spec §7 elenca i
**sei** punti in cui il conto dei crediti è toccato, e la cosa che rende questo task pericoloso è
che **non sono sei sottrazioni**: tre scrivono la sottrazione, uno la scala a rate un acquisto per
volta, e due consumano il risultato senza sottrarre niente. Chi li cercasse tutti e sei come
`budget - spent` ne troverebbe tre, aggiusterebbe quelli, e lascerebbe vivi il quinto e il sesto —
che sono i due che sbagliano in silenzio: una matrice pluriennale che sotto-conta, e uno storico
dei prezzi da cui il prezzo di agosto **sparisce** il giorno che qualcuno svincola.

Il sesto è anche il difetto più grave dell’intera fase, e non riguarda gennaio: riguarda l’asta di
**agosto dell’anno prossimo**, dove `series.priceHistory` stampa «l’anno scorso 47 a Gambe Grosse»
accanto al giocatore che si sta chiamando. Cancellando la riga `purchase` lo svincolo porta via
quel 47 dallo storico pluriennale, con numeri plausibili e niente che fallisca.

Il quarto punto è l’unico che **non si tocca**, e il suo docblock — che spiega perché — l’ha già
scritto il Task 1. Questo task non lo riscrive: lo **verifica**, e ne misura l’unico numero che
quel docblock asserisce senza averlo misurato. Un numero asserito dentro un commento è la trappola
della proporzione asserita applicata a una percentuale, e si smonta nell’unico modo che vale:
eseguendola.

**Nota sull’ordine.** Il Task 7 viene prima e ha già scritto la quarta chiave `repair` dentro
`snapshotContent`, i due schemi `snapshotRelease`/`snapshotRepair`, i loro tipi, e i fissati
`releases`, `finestraVuota`, `conFinestraVuota`, `conSvincoli` in cima a `src/shared/snapshot.test.ts`.
Questo task li **consuma**, non li riscrive — riscriverli darebbe due dichiarazioni dello stesso
nome nello stesso file, che è un `TS2451` e non un doppione innocuo.

**File:**
- Modifica: `src/main/services/auction.ts` — l’import da `@shared/domain` e quello da `../db/schema`
  in testa (righe 4-15 e 20-29 su `main`); `rosterState` (`:60-100`: il docblock, la `select` in
  più e il tipo di ritorno); `auctionState` (`:111-178`: una `select` in più, tre campi nuovi
  nell’oggetto reso, e `spent` che smette di essere un derivato alla riga 153)
- Modifica: `src/shared/contracts.ts` — dentro `auctionTeam` (`:656-690` su `main`), la riga
  `spent: z.number().int(),` e tre campi nuovi accanto. **Non** `auctionState`, che è l’oggetto
  subito sotto (`:692`) e appartiene al Task 9
- Modifica: `src/shared/snapshot.ts` — l’import da `./domain` in testa; il docblock e il corpo di
  `TeamReport`; l’inizializzazione dentro `snapshotReport` e un ciclo nuovo dopo quello degli
  acquisti. **I numeri di riga di questo file non valgono più**: il Task 7 ha inserito due schemi
  sopra `snapshotContent` e tutto ciò che sta sotto si è spostato. Ancorati al testo
- Modifica: `src/shared/snapshot.test.ts` — cinque `it` in fondo al `describe('i numeri del
  resoconto, documento 2 §4.11', …)`. **Nessun fissato nuovo in cima**: quelli del Task 7 bastano
- Modifica: `src/main/services/comparison.ts` — la lettura dello snapshot per annata (`:196-206`) e
  la cella `spent` (`:230-247`)
- Modifica: `src/main/services/price-history.ts` — l’import da `drizzle-orm` (riga 1) e quello da
  `../db/schema` (riga 7); il docblock e il corpo di `readSeriesPurchases` (`:52-88`)
- Modifica: `src/shared/domain.ts` — **solo** il docblock di `groupRebuys` (`:2132-2147` su `main`,
  spostato più in basso dai Task 1 e 2: ancorati al testo). Nessuna riga di codice
- Modifica: `src/renderer/src/components/PastPrices.tsx` — le due righe del docblock che parlano di
  `key` (`:36-37`) e la `key` stessa (`:48`)
- Test: `src/shared/snapshot.test.ts`. Vitest è l’unico posto in cui l’aritmetica di questo task si
  prova: `rosterState`, `auctionState`, `seriesSpending` e `readSeriesPurchases` toccano il
  database, e il guardrail li tiene fuori. Per quelli l’harness di `/prova-servizio`, **eseguito
  nei due versi** ai Passi 13 e 15
- Temporaneo, non committato: il TSV delle mutazioni e l’harness, sotto la cartella temporanea
  della sessione

**Interfacce:**

*Consuma*, dai task precedenti di questa fase:
- Dal **Task 1**, in `src/shared/domain.ts`:
  - `export function sunkOf(pricePaid: number, refund: number): number`
  - `export function creditsOf(budget: number, spent: number, sunk: number): number`

  Questo task **non le riscrive e non le duplica**: le importa. `refundOf` non serve qui — il
  rimborso lo calcola e lo congela il servizio dello svincolo, e da questo momento in poi è un
  dato, non una formula.
- Dal **Task 1**, sempre in `src/shared/domain.ts`: il docblock sopra `export type PlanTotals`, che
  è il punto 4 del §7 e dichiara perché `planTotals` non diventa `creditsOf`. Questo task lo
  **legge e lo misura**, non lo scrive.
- Dal **Task 3**, in `src/main/db/schema.ts`: le tabelle Drizzle `playerRelease` (`player_release`)
  e `repairWindow` (`repair_window`) della migrazione `0005`, coi campi `id`, `uuid`, `windowId`,
  `fantaTeamId`, `playerId`, `purchaseUuid`, `pricePaid`, `refund`, `slotRole`, `reason`,
  `sequence`, `boughtAt`, `createdAt` sulla prima e `id`, `uuid`, `leagueId`, `phase`, `openedFrom`,
  `baseVersion`, `baseSequence`, `minBid`, `refundStillInSerieA`, `refundGoneFromSerieA`,
  `openedAt`, `releasesClosedAt`, `closedAt` sulla seconda. `playerRelease.slotRole` è attesa
  tipizzata come `purchase.slotRole` (`text('slot_role', { enum: ROLES })`, `schema.ts:401`): se
  arriva come `text` nuda il compilatore lo dice al Passo 14, e la riparazione è un
  `as ClassicRole` con accanto il perché.
- Dal **Task 7**, in `src/shared/snapshot.ts`: la quarta chiave `repair` dentro `snapshotContent`,
  opzionale, cioè `SnapshotContent` che guadagna
  `repair?: { baseVersion: number; minBid: number; refundStillInSerieA: RefundPolicy;
  refundGoneFromSerieA: RefundPolicy; releases: SnapshotRelease[] }`, dove `SnapshotRelease` è
  `{ uuid, teamUuid, playerIdentityKey, playerName, playerTeam, purchaseUuid, sequence, pricePaid,
  refund, slotRole, reason }`. Il Passo 1 verifica che ci sia; non c’è nessuna condizione di stop,
  perché il Task 7 gira prima e la scrive.
- Dal **Task 7**, in `src/shared/snapshot.test.ts`, in cima al file: i fissati `releases`
  (`SnapshotRelease[]` di due righe — Politano, `bb02`, `28 → 28`, ruolo `A`, `gone_from_serie_a`;
  Zaccagni, `aa01`, `45 → 23`, ruolo `C`, `still_in_serie_a`), `finestraVuota` (`SnapshotRepair`
  con `baseVersion: 4`, `minBid: 12`, `refundStillInSerieA: 'half'`, `refundGoneFromSerieA: 'all'`,
  `releases: []`), `conFinestraVuota` e `conSvincoli`. E i fissati che c’erano già: `league` (budget
  500), `teams` (`aa01` Real Fanta `orderIndex 0`, `bb02` Bomber Team `orderIndex 1`), `purchases`
  (`cc19` → `aa01`, Martinez L., 47, `A`; `dd20` → `bb02`, Dimarco, 31, `D`) e `content`.

*Consuma*, dal codice che c’era già:
- `RosterState = { credits, filled, slots }` e `maxBid(r: RosterState, minBid: number): number` da
  `@shared/domain` — **nessuno dei due cambia**, ed è il punto: il tipo di ritorno di `rosterState`
  si allarga per intersezione, quindi ogni chiamante che oggi passa `state` a `maxBid`, a
  `checkPurchase`, a `freeSlots` o a `rosterAnomalies` continua a compilare senza una riga toccata.
  Il Task 2 ha cambiato il **quarto argomento** di `checkPurchase` in `BidBounds`: quelle chiamate
  le ha già riscritte lui, e questo task non le rivede.
- `snapshotReport(content: SnapshotContent): SnapshotReport` e `TeamReport` da `@shared/snapshot`,
  letti da tre posti: `ReportView.tsx:283/321/345`, `workbook.ts:65`, `comparison.ts:204`.
- `readSnapshot(on, leagueId, version?)` e `listSnapshots(on, leagueId)` da
  `src/main/services/snapshot.ts` — verificato: `readSnapshot` accetta già una versione facoltativa
  e senza risponde la più alta (`snapshot.ts:164-178`), quindi il Passo 12 non cambia nessuna firma.
- `CarriedPurchase` (sette campi) e `readSeriesPurchases(on: Reader, seriesId: number)` da
  `src/main/services/price-history.ts`, coi suoi due consumatori: `priceHistory` nello stesso file
  e `seriesRebuys` in `comparison.ts:273-291`.
- `groupRebuys(buys, seasonIds)` da `@shared/domain`, che di questo task riceve solo un docblock.

*Produce*, per i task che vengono dopo:
- `src/main/services/auction.ts`:
  ```ts
  function rosterState(
    on: Reader, teamId: number, budget: number,
    slots: Record<ClassicRole, number>, except?: number,
  ): RosterState & { spent: number; sunk: number }
  ```
  — non esportata (resta interna al servizio d’asta), ma la **forma del ritorno** è il contratto
  che i task dell’asta di riparazione consumano: `state.credits` è già al netto del bruciato,
  quindi `maxBid`, `checkPurchase` e `rosterAnomalies` diventano giusti senza cambiare una riga.
- `src/shared/contracts.ts`, dentro `auctionTeam`, tre campi nuovi obbligatori:
  `released: z.number().int()`, `refunded: z.number().int()`, `sunk: z.number().int()`, e `spent`
  che smette di essere `budget − credits`. **Il lettore è uno solo ed è nominato**: la banda della
  riparazione che il task dell'asta di riparazione disegna nella revisione, che stampa i bruciati
  per squadra. Tre campi obbligatori che nessuno legge sarebbero la trappola del token dichiarato e
  mai usato applicata a un contratto — e questo contratto lo attraversano tutti i rendering
  dell'asta, quindi il costo di sbagliarlo non è teorico.
- `src/shared/snapshot.ts`:
  ```ts
  export type TeamReport = {
    uuid: string; name: string; manager: string | null; orderIndex: number
    players: number; spent: number
    released: number; refunded: number; sunk: number
    left: number
    byRole: Readonly<Record<ClassicRole, { spent: number; players: number; sunk: number }>>
  }
  ```
  — additivo: `players`, `spent`, `left` e `byRole[r].spent` conservano il significato di oggi.
  Il resoconto di gennaio e il foglio «Svincoli» dell’XLSX leggono i tre campi nuovi.
- `src/main/services/price-history.ts`: `readSeriesPurchases` torna **acquisti ∪ svincoli**, con
  `CarriedPurchase` fermo a sette campi. È l’invariante 34.

*Non produce, e non è una dimenticanza:*
- **`repair` su `auction.state`.** Questo task apre `auctionState` e `contracts.ts`, quindi la
  tentazione c’è; ma quel campo — la finestra con dentro `id`, `phase`, `baseSequence` e le righe di
  svincolo con la squadra — è del **Task 9**, insieme a `bidMinimum` e `severity`, perché è lì che
  nasce chi lo legge. I tre campi che questo task aggiunge stanno dentro `auctionTeam`, che è un
  altro oggetto: `auctionTeam` finisce alla riga 690 di `contracts.ts` e `auctionState` comincia
  alla 692.
- **`buildContent` in `src/main/services/snapshot.ts`.** È il **produttore** della quarta chiave, e
  l’ha scritto il Task 7. Questo task tocca il suo **lettore**, `snapshotReport`, che è un’altra
  funzione in un altro file (`src/shared/snapshot.ts`, puro, sotto Vitest).
- **Niente nel renderer.** Questo task calcola, non disegna: i lettori dei tre campi nuovi nascono
  nei task delle schermate. L’unica eccezione è la `key` di `PastPrices.tsx`, che è una correzione
  di correttezza e non un pezzo d’interfaccia nuovo.

---

- [ ] **Passo 1: le tre precondizioni, misurate invece che ricordate**

Questo task si aggancia a tre cose scritte da altri, e ognuna ha un modo silenzioso di non esserci.
Verificale tutte e tre **prima** di scrivere una riga:

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -n "export function sunkOf\|export function creditsOf" src/shared/domain.ts
grep -n "export const playerRelease\|export const repairWindow" src/main/db/schema.ts
grep -n "repair: snapshotRepair\|export const snapshotRelease\|export const snapshotRepair" src/shared/snapshot.ts
grep -n "^const releases\|^const finestraVuota\|^const conSvincoli\|^const conFinestraVuota" src/shared/snapshot.test.ts
```

Esito atteso: una riga per `sunkOf` e una per `creditsOf`; due righe di `schema.ts`; tre righe di
`snapshot.ts`, fra cui `repair: snapshotRepair.optional(),` dentro `snapshotContent`; quattro righe
di `snapshot.test.ts`.

Se una delle quattro risposte è vuota, **apri il file nel punto dove quella cosa dovrebbe essere**
prima di concludere che manchi: il silenzio di un `grep` prova che il pattern non combacia, non che
la cosa non ci sia — un nome scritto un po’ diverso dà lo stesso identico silenzio. Se davvero
manca la quarta chiave, il Task 7 non è stato eseguito e i Passi 6-9 non compileranno; il resto del
task (punti 1, 2, 4, 5, 6) è indipendente e si fa lo stesso.

Poi la linea di partenza dei test, che serve ai Passi 8 e 9 per distinguere «guardia inerte» da
«file scartato da Vitest»:

```bash
npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
npm test -- src/shared/snapshot.test.ts 2>&1 | grep -E '^ *Tests '
```

**Segna i due numeri**: chiamali `N` (tutta la suite) e `M` (il solo file dello snapshot). Non
scriverli in nessun commento e non confrontarli con un numero preso da qui: i task che ti hanno
preceduto in questa fase hanno già aggiunto prove, quindi il valore assoluto dipende da quanti ne
sono girati. Quello che conta è che siano **verdi** ora e che alla fine di questo task valgano
`N+5` e `M+5`, mai meno.

- [ ] **Passo 2: punto 1 — `rosterState` impara a leggere gli svincoli**

Apri `src/main/services/auction.ts` e guarda `rosterState` prima di cambiarla: la funzione fa una
`select` sugli acquisti, conta gli slot pieni, somma i prezzi, e chiude con
`return { credits: budget - spent, filled, slots }`. È la prima delle tre sottrazioni.

In cima al file, nell’import da `@shared/domain` (lista alfabetica), aggiungi `creditsOf` fra
`checkPurchase` e `freeSlots`, e `sunkOf` fra `maxBid` e `totalSlots`. Nell’import da
`../db/schema` (anch’esso alfabetico: `auctionLog, fantaTeam, league, leagueSlot, player, purchase,
serieATeam, target`) aggiungi `playerRelease` fra `player` e `purchase`, e `repairWindow` fra
`purchase` e `serieATeam`. Il Task 2 può avere aggiunto altri nomi a queste due liste: **inserisci
i tuoi nell’ordine che trovi, non riscrivere la riga a memoria.**

Poi sostituisci docblock e corpo della funzione. Il docblock del parametro `except` **resta com’è**,
parola per parola: dice una cosa vera che questo task non cambia.

```ts
/**
 * The three numbers the invariants ask for, for one team.
 *
 * This is what document 6 §3 calls `readRosterState`: all of `checkPurchase`'s
 * I/O lives here, and the pure function never learns that a database exists.
 *
 * Invariant 28: the credits left on a roster have one implementation, and it is
 * `creditsOf` — `budget − spent − sunk`. This is the only place that calls it,
 * and everything downstream (`maxBid`, `checkPurchase`, `rosterAnomalies`) reads
 * the number it produces without knowing a repair window exists.
 */
function rosterState(
  on: Reader,
  teamId: number,
  budget: number,
  slots: Record<ClassicRole, number>,
  /**
   * L'acquisto che si sta modificando, da non contare.
   *
   * Serve alla revisione e a nient'altro: alzare il prezzo di un acquisto da 10
   * a 12 con la riga vecchia ancora nel conto misurerebbe la squadra come se
   * pagasse ventidue, e la fascia alta di una rosa quasi piena verrebbe rifiutata
   * — o segnalata — per crediti che nessuno ha speso. Il caso non esiste in
   * asta, dove ogni acquisto è nuovo, e per questo il parametro non c'era.
   *
   * Non riguarda la seconda metà: uno svincolo non si corregge, si annulla — e
   * allora la sua riga sparisce invece di restare da scartare.
   */
  except?: number,
): RosterState & { spent: number; sunk: number } {
  const bought = on
    .select({ slotRole: purchase.slotRole, price: purchase.price })
    .from(purchase)
    .where(
      except === undefined
        ? eq(purchase.fantaTeamId, teamId)
        : and(eq(purchase.fantaTeamId, teamId), ne(purchase.id, except)),
    )
    .all()

  /**
   * I crediti bruciati: quello che uno svincolo si è mangiato.
   *
   * Nessun `league_id` nella `where`, e non è una dimenticanza. Una squadra sta
   * in una lega sola (`fanta_team.league_id`) e un'annata ha al più una finestra
   * (`idx_repair_league`, UNIQUE su `league_id`), quindi le righe di svincolo di
   * un `fanta_team_id` vengono per costruzione da quell'unica finestra: un join
   * su `repair_window` non filtrerebbe niente, perché non c'è niente da
   * escludere. Dove il filtro serve davvero è in `auctionState`, che parte dalla
   * lega e non dalla squadra — e infatti là il join c'è.
   *
   * Il bruciato non si recupera mai: una finestra chiusa resta chiusa e la sua
   * riga resta lì, quindi questa somma vale anche a marzo.
   */
  const released = on
    .select({ pricePaid: playerRelease.pricePaid, refund: playerRelease.refund })
    .from(playerRelease)
    .where(eq(playerRelease.fantaTeamId, teamId))
    .all()

  const filled: Record<ClassicRole, number> = { P: 0, D: 0, C: 0, A: 0 }
  let spent = 0
  for (const row of bought) {
    filled[row.slotRole as ClassicRole] += 1
    spent += row.price
  }

  let sunk = 0
  for (const row of released) sunk += sunkOf(row.pricePaid, row.refund)

  return { credits: creditsOf(budget, spent, sunk), filled, slots, spent, sunk }
}
```

Nota cosa **non** cambia, e verificalo leggendo invece di crederci: gli slot pieni contano gli
acquisti vivi, quindi uno svincolo libera lo slot — che è quello che deve fare — mentre i crediti
non tornano tutti. Sono le due metà della stessa riga e vanno nella stessa direzione solo se la
politica è «tutto».

- [ ] **Passo 3: punto 2 — `auctionState` smette di girare la sottrazione**

Questo è il punto che nessuno aveva elencato, e il modo in cui sbaglia è il peggiore. La riga è
`spent: row.budget - state.credits,` (riga 153 su `main`, dentro `teams.map`):

```bash
grep -n "row.budget - state.credits" src/main/services/auction.ts
```

Esito atteso: **una riga**. È la stessa sottrazione **girata**. Finché `credits` era
`budget − spent` quel campo valeva davvero «spesi»; dal Passo 2 vale «spesi + bruciati», il
typecheck tace, il campo continua a esistere, e nessuno se ne accorge.

Misuralo adesso, prima di toccarlo, invece di crederci:

```bash
grep -rn "\.spent" src/renderer/src
```

Esito atteso: **sei righe**, e nessuna viene da `auction.state`. Sono `cell.spent` in
`SpendingView.tsx:145` (che viene da `series.spending`), `totals.spent` e
`totals.byRole[role].spent` in `PlansView.tsx:270` e `:354` (che vengono da `planTotals`), e
`report.topAttack?.byRole.A.spent`, `team.spent`, `team.byRole[role].spent` in `ReportView.tsx:283`,
`:321` e `:345` (che vengono da `snapshotReport`). **`auctionTeam.spent` ha zero lettori nel
renderer**, ed è precisamente il genere di campo che resta sbagliato per un anno.

Prima il contratto. In `src/shared/contracts.ts`, dentro `auctionTeam` — non dentro `auctionState`,
che è l’oggetto subito sotto — sostituisci la riga `spent: z.number().int(),` con:

```ts
  /**
   * Quello che la squadra ha davvero speso in acquisti vivi.
   *
   * Somma vera e non `budget − credits`: dalla riparazione i crediti sono
   * `budget − spesi − bruciati` (invariante 28), quindi la differenza varrebbe
   * «spesi più bruciati» e li chiamerebbe «spesi». I tre numeri che sommano al
   * budget sono `spent`, `sunk` e `credits`; `refunded` non è un quarto addendo,
   * è la parte della spesa che si è annullata, e si stampa come dettaglio degli
   * svincoli.
   */
  spent: z.number().int(),
  /** Quanti giocatori questa squadra ha svincolato nella riparazione. Zero senza finestra. */
  released: z.number().int(),
  /** I crediti tornati indietro. Zero senza finestra. */
  refunded: z.number().int(),
  /** I crediti bruciati: `price_paid − refund`, sommato. Zero senza finestra. */
  sunk: z.number().int(),
```

Poi il servizio. In `auctionState`, dopo la `select` degli acquisti (`const bought = …`) e prima di
`const rosters = teams.map(…)`, aggiungi:

```ts
  /**
   * Gli svincoli dell'annata, per squadra.
   *
   * Qui il join su `repair_window` serve: si parte dalla lega, e senza il join
   * la `where` non avrebbe nessuna colonna di lega su cui appoggiarsi —
   * `player_release` conosce la finestra, non l'annata. È il rovescio esatto
   * della `select` dentro `rosterState`, che parte da una squadra e quindi non
   * ne ha bisogno.
   *
   * `sunk` **non** si ricalcola da queste righe: viene da `rosterState`, che è
   * la stessa somma che ha prodotto `credits`. Due somme sugli stessi dati
   * sarebbero due implementazioni di un'invariante, e la sera che divergono la
   * schermata direbbe due cose vere separatamente e false insieme.
   */
  const releases = on
    .select({ fantaTeamId: playerRelease.fantaTeamId, refund: playerRelease.refund })
    .from(playerRelease)
    .innerJoin(repairWindow, eq(playerRelease.windowId, repairWindow.id))
    .where(eq(repairWindow.leagueId, leagueId))
    .all()
```

e dentro `teams.map((team) => { … })`, subito dopo `const state = rosterState(on, team.id, row.budget, slots)`:

```ts
    const gone = releases.filter((r) => r.fantaTeamId === team.id)
```

Infine, nell’oggetto reso, sostituisci le tre righe `spent: row.budget - state.credits,` /
`credits: state.credits,` / `maxBid: maxBid(state, row.minBid),` con:

```ts
      spent: state.spent,
      released: gone.length,
      refunded: gone.reduce((n, r) => n + r.refund, 0),
      sunk: state.sunk,
      credits: state.credits,
      maxBid: maxBid(state, row.minBid),
```

- [ ] **Passo 4: il typecheck, che qui è la prova principale**

```bash
npm run typecheck
```

Esito atteso: **verde**. Questo passo prova due cose e nessun test le prova al posto suo: che i tre
campi nuovi del contratto sono riempiti in tutti e tre i punti dove `auctionTeam` viene costruito,
e che nessuno dei tre chiamanti di `rosterState` (`auction.ts:145`, `:445`, `:693` su `main`) si è
rotto per l’allargamento del tipo di ritorno — l’intersezione è assegnabile a `RosterState`, quindi
`maxBid`, `checkPurchase`, `freeSlots` continuano a ricevere quello che si aspettano.

Se il compilatore nomina `playerRelease.slotRole` come `string` invece che come `'P' | 'D' | 'C' | 'A'`,
è il Task 3 ad aver scritto `text('slot_role')` senza `{ enum: ROLES }`: **non aggirarlo con un
`as` qui**, va corretto là, perché quello è lo stesso difetto che il `CLAUDE.md` chiama «`enum` di
Drizzle» e vale per ogni lettore di quella colonna, non solo per questo.

- [ ] **Passo 5: guarda cosa hai appena cambiato nel renderer senza toccarlo**

Non è un passo decorativo: è la ragione per cui i punti 1 e 2 bastano da soli.

```bash
grep -n "rosterAnomalies(" -A 4 src/renderer/src/features/review/ReviewView.tsx \
  src/renderer/src/features/review/Controls.tsx
```

Esito atteso: due siti — `ReviewView.tsx:220-223` e `Controls.tsx:34-37` — che costruiscono un
`RosterState` a mano con `{ credits: t.credits, filled: t.filled, slots: state.slots }`. Da adesso
quel `credits` è al netto del bruciato, quindi `OVER_BUDGET` scatta su una squadra che ha bruciato
più di quanto le restava — senza che nessuno abbia scritto una riga nel renderer. Annotalo: è il
caso da guardare a mano quando l’app girerà.

- [ ] **Passo 6: punto 3 — i cinque test rossi del resoconto, sui fissati del Task 7**

TDD, e valori d’oro invece di confronti fra due uscite della stessa funzione: il `CLAUDE.md` lo
elenca fra i cinque modi in cui la prova mente.

**Nessun fissato nuovo in cima al file.** Il Task 7 ha già scritto `releases`, `finestraVuota`,
`conFinestraVuota` e `conSvincoli`, e ridichiararli darebbe un `TS2451` — «Cannot redeclare
block-scoped variable» — che si legge come un errore di sintassi e non come un doppione. Ricontrolla
i valori aprendo il file: servono per calcolare a mano cosa devono dire i test.

Con quei fissati i numeri sono questi, e sono **calcolati, non copiati**. Budget 500 per tutti.
Real Fanta (`aa01`) ha comprato Martinez L. per 47 in `A` e ha svincolato Zaccagni, `C`, pagato 45 e
rimborsato 23 → bruciati 22, quindi `left = 500 − 47 − 22 = 431`. Bomber Team (`bb02`) ha comprato
Dimarco per 31 in `D` e ha svincolato Politano, `A`, pagato 28 e rimborsato 28 → bruciati 0, quindi
`left = 500 − 31 − 0 = 469`. La forma è quella che serve: su Real Fanta la spesa viva sta in un
reparto (`A`) e il bruciato in un altro (`C`), quindi una somma che li confondesse **non** farebbe
zero uguale a zero.

In fondo al `describe('i numeri del resoconto, documento 2 §4.11', …)` — dopo il test dell’acquisto
orfano, che è l’ultimo — aggiungi:

```ts
  /**
   * L'identità che regge tutto: `budget = spesi + bruciati + in mano`.
   *
   * Il rimborso **non è un addendo**: è la parte della spesa che si annulla, e
   * infatti l'ultima riga somma tre numeri e non quattro. Real Fanta ha pagato
   * 45 per Zaccagni e ne ha ripresi 23, quindi ne ha bruciati 22; Bomber Team ha
   * ripreso tutto quello che aveva speso per Politano, e i suoi numeri sono la
   * prova che la politica «tutto» non lascia residui — `sunk` a zero con
   * `refunded` a 28.
   */
  it('scala i crediti bruciati, e tiene in piedi budget = spesi + bruciati + in mano', () => {
    const r = snapshotReport(conSvincoli)
    expect(
      r.teams.map((t) => [t.name, t.players, t.spent, t.released, t.refunded, t.sunk, t.left]),
    ).toEqual([
      ['Real Fanta', 1, 47, 1, 23, 22, 431],
      ['Bomber Team', 1, 31, 1, 28, 0, 469],
    ])
    for (const t of r.teams) expect(t.spent + t.sunk + t.left).toBe(500)
  })

  /**
   * La scomposizione per reparto non litiga col totale, ed è il motivo per cui
   * `sunk` è un campo suo dentro `byRole` invece di finire dentro `spent`:
   * P+D+C+A di `spent` continua a sommare `spent`, e chi vuole «i crediti usciti
   * dal reparto» somma le due colonne.
   *
   * Su Real Fanta la spesa viva e il bruciato stanno in **due reparti diversi**
   * — 47 in attacco, 22 a centrocampo — quindi confonderli sposta il totale per
   * reparto da 47 a 69. Con i due nello stesso reparto la somma tornerebbe
   * comunque, e questa prova non proverebbe niente.
   */
  it('tiene il bruciato fuori da `spent`, per reparto e in totale', () => {
    const [reale, bomber] = snapshotReport(conSvincoli).teams
    const perReparto = (t: typeof reale): number =>
      (['P', 'D', 'C', 'A'] as const).reduce((n, role) => n + t.byRole[role].spent, 0)
    expect([perReparto(reale), reale.spent]).toEqual([47, 47])
    expect([perReparto(bomber), bomber.spent]).toEqual([31, 31])
    expect(reale.byRole.A).toEqual({ spent: 47, players: 1, sunk: 0 })
    expect(reale.byRole.C).toEqual({ spent: 0, players: 0, sunk: 22 })
    expect(bomber.byRole.D).toEqual({ spent: 31, players: 1, sunk: 0 })
    expect(bomber.byRole.A).toEqual({ spent: 0, players: 0, sunk: 0 })
  })

  /**
   * «Chi ha chiuso con più crediti in mano» legge `left`, e dopo una
   * riparazione `left` non è più `budget − spent`: senza il bruciato la
   * classifica premierebbe chi ha svincolato di più.
   *
   * `conSvincoli` **non basta** a provarlo, ed è misurato: là Bomber Team vince
   * in tutti e due i modi (469 contro 431 col bruciato, 469 contro 453 senza),
   * quindi un `richest` che ignorasse `sunk` passerebbe lo stesso. Serve un
   * fissato in cui il bruciato **cambia il vincitore**: lo stesso svincolo da 45
   * spostato sulla squadra che aveva speso di meno.
   */
  it('nomina il più ricco al netto del bruciato', () => {
    const capovolta: SnapshotContent = {
      ...content,
      repair: {
        ...finestraVuota,
        releases: [
          {
            uuid: 'ab19',
            teamUuid: 'bb02',
            playerIdentityKey: 'fc-2792',
            playerName: 'Zaccagni',
            playerTeam: 'Lazio',
            purchaseUuid: 'cc44',
            sequence: 17,
            pricePaid: 45,
            refund: 23,
            slotRole: 'C',
            reason: 'still_in_serie_a',
          },
        ],
      },
    }
    // Real Fanta 500 − 47 − 0 = 453, Bomber Team 500 − 31 − 22 = 447.
    // Ignorando il bruciato sarebbero 453 e 469, e vincerebbe l'altra.
    expect(snapshotReport(capovolta).richest?.name).toBe('Real Fanta')
    expect(snapshotReport(conSvincoli).richest?.name).toBe('Bomber Team')
  })

  /**
   * I due casi che per questo conto sono lo stesso, e per l'impronta non lo
   * sono: un'annata senza finestra e una finestra che non ha prodotto svincoli.
   * `undefined` e `[]` devono dare tre zeri, non tre `undefined` — che è come un
   * `NaN` entrerebbe in un totale.
   */
  it('senza finestra, e con una finestra a zero svincoli, i tre campi valgono zero', () => {
    for (const c of [content, conFinestraVuota]) {
      const r = snapshotReport(c)
      expect(r.teams.map((t) => [t.released, t.refunded, t.sunk])).toEqual([
        [0, 0, 0],
        [0, 0, 0],
      ])
      expect(r.teams.map((t) => t.left)).toEqual([453, 469])
      for (const t of r.teams) expect(t.byRole.A.sunk).toBe(0)
    }
  })

  /**
   * Uno svincolo che nomina una squadra che non c'è, come già l'acquisto orfano
   * qui sopra: si scarta invece di sommarlo a nessuno.
   *
   * Quale delle due righe si duplichi non conta — l'orfana viene buttata comunque
   * — e per questo il fissato la copia per indice invece di riscriverla: la prova
   * non deve dipendere dall'ordine in cui il file di sopra ha scritto l'array.
   */
  it('scarta uno svincolo orfano invece di sommarlo a nessuno', () => {
    const orfano: SnapshotContent = {
      ...content,
      repair: {
        ...finestraVuota,
        releases: [...releases, { ...releases[0], uuid: 'cd20', teamUuid: 'zz99' }],
      },
    }
    const r = snapshotReport(orfano)
    expect(r.teams.reduce((n, t) => n + t.sunk, 0)).toBe(22)
    expect(r.teams.reduce((n, t) => n + t.released, 0)).toBe(2)
  })
```

- [ ] **Passo 7: eseguili e guarda che falliscano**

```bash
npm test -- src/shared/snapshot.test.ts 2>&1 | tail -20
```

Esito atteso: **rosso**, e leggi *come*. Se il file non compila — `Property 'released' does not
exist on type 'TeamReport'` — Vitest lo scarta e il totale **cala sotto `M`**: è una prova non
eseguita, non una guardia inerte, ed è il caso normale qui, perché i test citano campi che ancora
non esistono. Guarda il totale, non solo i falliti.

- [ ] **Passo 8: punto 3 — `snapshotReport` scala il bruciato a rate**

In `src/shared/snapshot.ts`, l’import da `./domain` in testa guadagna `sunkOf`. Su `main` la riga è
`import { CLASSIC_ROLES, type ClassicRole } from './domain'`; il Task 7 le ha aggiunto
`REFUND_POLICIES` e `RELEASE_REASONS`. **Apri la riga e inserisci il nome nell’ordine che trovi**,
fra l’ultima costante e il primo `type`, invece di riscriverla:

```ts
import { CLASSIC_ROLES, REFUND_POLICIES, RELEASE_REASONS, sunkOf, type ClassicRole } from './domain'
```

Poi `TeamReport`. Il docblock esistente dice che `left` è `budget − spent`: **è la frase da
correggere**, non solo i campi.

```ts
/**
 * Quanto ha speso una squadra, per ruolo e in tutto.
 *
 * `left` sono i crediti rimasti in mano, e dalla riparazione sono
 * `budget − spent − sunk`: l'identità è `budget = spesi + bruciati + in mano`.
 * Il rimborso non compare in quella somma perché non è un addendo — è la parte
 * della spesa che si annulla — e `refunded` sta qui come dettaglio degli
 * svincoli, mai in fila con gli altri tre.
 *
 * Può essere negativo, perché la revisione lo permette — l'invariante 11 declassa
 * il tetto a avviso — e uno snapshot registra quello che è successo, non quello
 * che sarebbe dovuto succedere.
 *
 * `spent` e `players` contano i soli acquisti **vivi**: la riga di chi è stato
 * svincolato è stata cancellata dall'asta e nella fotografia non c'è. Il suo
 * prezzo non è perso — sta in `sunk` e, per intero, nella riga di svincolo.
 */
export type TeamReport = {
  uuid: string
  name: string
  /** Chi la gioca. Il resoconto la nomina accanto al nome della squadra. */
  manager: string | null
  orderIndex: number
  players: number
  spent: number
  /** Quanti ne ha svincolati nella riparazione. Zero per un'annata che non ne ha avuta una. */
  released: number
  /** I crediti tornati indietro. */
  refunded: number
  /** I crediti bruciati: `price_paid − refund`, sommato. */
  sunk: number
  left: number
  /**
   * `sunk` è separato da `spent` di proposito: così P+D+C+A di `spent` continua a
   * sommare `spent`, e la scomposizione per reparto non litiga col totale. Chi
   * vuole «quanti crediti sono usciti da questo reparto» somma le due colonne.
   */
  byRole: Readonly<Record<ClassicRole, { spent: number; players: number; sunk: number }>>
}
```

Dentro `snapshotReport`, l’inizializzazione (`byUuid.set(team.uuid, { … })`) guadagna i tre campi e
il `sunk` per reparto:

```ts
    byUuid.set(team.uuid, {
      uuid: team.uuid,
      name: team.name,
      manager: team.manager,
      orderIndex: team.orderIndex,
      players: 0,
      spent: 0,
      released: 0,
      refunded: 0,
      sunk: 0,
      left: content.league.budget,
      byRole: Object.fromEntries(
        ROLES.map((r) => [r, { spent: 0, players: 0, sunk: 0 }]),
      ) as TeamReport['byRole'],
    })
```

e subito **dopo** il ciclo sugli acquisti — dopo `role.players += 1` e la sua graffa di chiusura —
prima di `const teams = [...byUuid.values()]…`:

```ts
  /**
   * La seconda rata, e l'unica sottrazione scritta a mano di questo file resta
   * quella: `left` parte dal budget e si scala un pezzo per volta, un acquisto o
   * uno svincolo. `creditsOf` non compare qui e non è una dimenticanza — quella
   * funzione vuole i due totali già fatti, e qui i totali si stanno costruendo.
   * `sunkOf` invece sì, perché è la stessa riga che il servizio ha scritto nel
   * database, e due sottrazioni scritte a mano avrebbero due modi di invertirsi.
   *
   * La chiave `repair` è omessa per un'annata senza finestra e presente con
   * `releases: []` per una finestra che non ha prodotto svincoli: sono due casi
   * diversi per l'impronta — l'invariante 33 — e lo stesso caso per questo conto.
   */
  for (const gone of content.repair?.releases ?? []) {
    const team = byUuid.get(gone.teamUuid)
    // Come per l'acquisto orfano: si scarta invece di sommarlo a nessuno.
    if (!team) continue
    const sunk = sunkOf(gone.pricePaid, gone.refund)
    team.released += 1
    team.refunded += gone.refund
    team.sunk += sunk
    team.left -= sunk
    team.byRole[gone.slotRole].sunk += sunk
  }
```

```bash
npm test -- src/shared/snapshot.test.ts 2>&1 | grep -E '^ *Tests '
```

Esito atteso: verde, e il totale vale `M+5`. Se dice `M`, il file è stato scartato e non hai una
suite verde: hai una suite che non ha eseguito i test nuovi.

- [ ] **Passo 9: rompi le guardie nuove e verifica che i test se ne accorgano**

Il `CLAUDE.md` lo impone, e qui la posta è alta: uno scambio fra `refund` e `pricePaid` produce
numeri plausibili in tutte e due le direzioni, e `refunded` e `sunk` sono due campi vicini che una
mano distratta somma con la variabile sbagliata.

Prima conta le occorrenze, perché `perl -0pi -e 's///'` senza `/g` sostituisce la **prima** e in
questa repo la prima è spesso dentro un commento:

```bash
mkdir -p /tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/2772f9bb-2d4b-4d3c-a8b7-d5e7ca4208da/scratchpad
grep -c "team\.left -= sunk" src/shared/snapshot.ts
grep -c "const sunk = sunkOf(gone.pricePaid, gone.refund)" src/shared/snapshot.ts
grep -c "team\.byRole\[gone\.slotRole\]\.sunk += sunk" src/shared/snapshot.ts
grep -c "team\.refunded += gone\.refund" src/shared/snapshot.ts
```

Esito atteso: **`1` quattro volte**. Se una risponde `0`, il pattern non combacia con quello che hai
scritto e la mutazione corrispondente non verrà mai applicata — che si legge come guardia inerte ed
è tutta un’altra cosa. Se una risponde `2` o più, ancora l’espressione al contesto prima di
lanciare.

Poi scrivi le mutazioni in un TSV nella cartella temporanea della sessione — cinque righe,
`descrizione`, una tabulazione, l’espressione per `perl -0pi -e`:

```
il bruciato non scala i crediti rimasti	s/    team\.left -= sunk\n//
bruciato e rimborso scambiati dentro sunkOf	s/const sunk = sunkOf\(gone\.pricePaid, gone\.refund\)/const sunk = sunkOf(gone.refund, gone.pricePaid)/
il bruciato finisce dentro la spesa del reparto	s/team\.byRole\[gone\.slotRole\]\.sunk \+= sunk/team.byRole[gone.slotRole].spent += sunk/
i recuperati contano il bruciato invece del rimborso	s/team\.refunded \+= gone\.refund/team.refunded += sunk/
gli svincoli orfani si sommano lo stesso	s/    if \(!team\) continue\n    const sunk = sunkOf/    const sunk = sunkOf/
```

L’ultima è ancorata alla riga che segue e non al solo `if (!team) continue`, che compare **due
volte** in quel file: la prima è nel ciclo degli acquisti, e mutare quella ucciderebbe grazie a un
test preesistente, dichiarando coperta una guardia che nessuno dei test nuovi tocca. È la mutazione
che uccide per la ragione sbagliata.

```bash
bash .claude/skills/muta/muta.sh src/shared/snapshot.ts \
  /tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/2772f9bb-2d4b-4d3c-a8b7-d5e7ca4208da/scratchpad/mutazioni-snapshot.tsv \
  src/shared/snapshot.test.ts
```

Esito atteso: cinque `uccisa (N falliti)`. Una `SOPRAVVISSUTA` va capita prima di andare avanti; un
`FILE SCARTATO` vuol dire che la mutazione ha rotto la sintassi e non è mai stata eseguita — il
totale cala sotto `M+5` e non è una guardia inerte. E controlla **quale** test cade per ognuna: un
verde è una prova solo se sai chi l’ha dato.

- [ ] **Passo 10: commit dei primi tre punti**

```bash
git add src/main/services/auction.ts src/shared/contracts.ts src/shared/snapshot.ts src/shared/snapshot.test.ts
```

```bash
git commit -m "$(cat <<'EOF'
I crediti bruciati escono dal budget nei primi tre punti che li attraversano

`rosterState` legge gli svincoli e chiude con `creditsOf`, e da li' il numero
netto arriva a `maxBid`, `checkPurchase` e `rosterAnomalies` senza che nessuno
dei tre cambi una riga. `auctionState` smette di girare la sottrazione: `spent`
era `budget - credits`, e appena i crediti perdono il bruciato quel campo vale
«spesi piu' bruciati» senza che niente fallisca — misurato, non lo legge nessuno
dei sei `.spent` del renderer, che e' il modo in cui sarebbe rimasto sbagliato
per un anno. Il resoconto scala `left` una rata per volta, un acquisto o uno
svincolo, e tiene il bruciato fuori da `spent` cosi' i quattro reparti
continuano a sommare il totale.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Se il permesso su `git add` viene negato, **non è stato eseguito niente**: guarda `git status`
prima di rilanciare, o il commit successivo prende l’indice vecchio e sembra riuscito senza i file.

- [ ] **Passo 11: punto 4 — verifica il docblock che c’è già, e misura il numero che asserisce**

`planTotals` è la quinta sottrazione **che non è la stessa domanda**, e il §7 punto 4 chiede che il
suo docblock lo dica. Quel docblock **c’è già**: l’ha scritto il Task 1, sopra `export type
PlanTotals`. Questo task non ne scrive un secondo — due docblock che dicono la stessa cosa in due
punti dello stesso file sono peggio di nessuno, perché il giorno che uno dei due cambia l’altro
resta a promettere il contrario.

Verifica che ci sia e che sia dove deve:

```bash
grep -B 16 "export type PlanTotals" src/shared/domain.ts | grep -c "creditsOf\|290%\|PlansView.tsx:246\|twenty-five"
grep -B 16 "export type PlanTotals" src/shared/domain.ts
```

Esito atteso: il primo comando dice **5** — le cinque righe di commento che nominano `creditsOf`, il
290%, `PlansView.tsx:246` e la griglia da venticinque caselle. Quattro nomi su cinque righe, non su
quattro: `creditsOf` e `twenty-five` stanno ognuno su due righe, e una le porta tutte e due, quindi
`grep -c`, che conta le righe, ne dà cinque dove le occorrenze sono sei — misurato il 12 settembre
2026 sul docblock qui sotto, con GNU grep 3.12 e con la `grep` del tool, che rispondono uguale. Il
secondo comando te le fa leggere, che è la metà che conta: trovare qualcosa non prova che sia la
cosa cercata. Su `main` a `24fc400` lì c’è una riga sola, `/** What the bar of document 2 §4.7
shows above a plan. */`, e il primo comando direbbe **0**.

Se dice 0, il Task 1 non ha scritto quel docblock: **allora scrivilo tu**, sopra
`export type PlanTotals` e al posto di quella riga sola, perché è il punto 4 del §7 e nessun altro
task lo rivendica:

```ts
/**
 * What the bar of document 2 §4.7 shows above a plan.
 *
 * `remaining` is `budget - spent` and stays that way. Invariant 28 gives the credits left to a
 * **roster** a single implementation, `creditsOf` at the foot of this file, and this is not it: a
 * plan weighs an intention against the whole grid — `slotsTotal` is `totalSlots(slots)`, all
 * twenty-five cells — while `creditsOf` weighs money already spent, and money burned by a release,
 * against one team. There is no team here to burn anything: `plan` carries no `fanta_team_id` at
 * all, and `PlansView.tsx:246` hands this function `league.budget`.
 *
 * Handing it the credits left after a January repair would compare the money of three slots with
 * the cost of twenty-five; the repair spec §7 point 4 measures the result, `byRole.C.budgetShare`
 * coming out at 290%. Written here because the mistake is not visible from the call site.
 */
```

Se invece dice 5, **non toccare niente**: c’è già, ed è là che va. Due docblock che dicono la stessa
cosa in due punti dello stesso file sono peggio di nessuno.

Poi la parte che tocca a questo task in ogni caso: quel docblock asserisce **290%**, e nessuno l’ha
eseguito. Un numero asserito dentro un commento è un giudizio travestito da misura, e si smonta
misurandolo. `domain.ts` è puro, quindi si esegue senza Vitest e senza l’app:

```bash
npx tsx -e "
import { planTotals, DEFAULT_SLOTS } from './src/shared/domain'
const items = [
  ...Array.from({length:3},()=>({slotRole:'P' as const, estPrice:10})),
  ...Array.from({length:8},()=>({slotRole:'D' as const, estPrice:10})),
  ...Array.from({length:7},()=>({slotRole:'C' as const, estPrice:18})),
  {slotRole:'C' as const, estPrice:19},
  ...Array.from({length:5},()=>({slotRole:'A' as const, estPrice:41})),
  {slotRole:'A' as const, estPrice:40},
]
console.log('griglia    ', planTotals(items, DEFAULT_SLOTS, 500).slotsTotal)
console.log('speso in C ', planTotals(items, DEFAULT_SLOTS, 500).byRole.C.spent)
console.log('col budget ', planTotals(items, DEFAULT_SLOTS, 500).byRole.C.budgetShare)
console.log('coi residui', planTotals(items, DEFAULT_SLOTS, 50).byRole.C.budgetShare)
"
```

Esito atteso, verificato su `main` a `24fc400`:

```
griglia     25
speso in C  145
col budget  0.29
coi residui 2.9
```

Cioè il 29% diventa il **290%** passando i crediti residui al posto del budget — un piano da 145
crediti di centrocampo confrontato con i 50 rimasti in mano, e una barra che disegna percentuali.
Il numero del docblock è vero: **non cambiare niente**, né il commento né il codice. Se invece
uscisse un altro numero, è il docblock a essere sbagliato e va corretto con quello misurato.

`npx tsx` e non `node --experimental-strip-types`: `domain.ts` sta in `shared` e il caricatore ESM
di Node non risolve gli import senza estensione né l’alias `@shared`, mentre `tsx` — che il progetto
ha già — fa tutti e due. E `npx` prende il binario locale, che c’è: senza, scaricherebbe un
pacchetto qualsiasi da internet.

- [ ] **Passo 12: punto 5 — la matrice pluriennale, e l’intestazione che diceva già la verità**

Apri `src/main/services/comparison.ts:196-206`. Prima di cambiare qualcosa, **verifica il fatto che
la spec dà per da fare**:

```bash
sed -n '43,58p' src/renderer/src/features/comparison/frame.tsx
grep -n "version: listSnapshots(on, a.leagueId)\[0\]?.version" src/main/services/comparison.ts
grep -n "readSnapshot(db, a.leagueId)" src/main/services/comparison.ts
```

Esito atteso: `AnnataHead` stampa già `versione ${annata.version}` sotto ogni colonna
(`frame.tsx:54`, montata da `SpendingView.tsx:103` e da `RebuysView.tsx:104`); `frameOf` calcola
quel `version` come `listSnapshots(…)[0]?.version ?? null` (`comparison.ts:95`), cioè la più alta; e
`seriesSpending` chiama `readSnapshot(db, a.leagueId)` **senza versione** (`comparison.ts:201`),
che risponde anch’essa la più alta. **L’intestazione che la spec §7 punto 5 chiede esiste già**, ed
è arrivata con la fase precedente. Ma esiste come *accordo*: due letture indipendenti che dicono
«l’ultima» e che oggi coincidono. Rendila un’identità — una riga sola:

```ts
    if (a.version === null) return null
    // La colonna dichiara `versione N` nella sua intestazione (`frame.tsx:54`):
    // qui si legge **quella**, non «l'ultima». Erano due letture indipendenti
    // che rispondevano entrambe «la più alta» e coincidevano per accordo;
    // passando la versione si accordano per costruzione, e il giorno che una
    // riparazione produce la versione 2 l'intestazione non può nominarne una e
    // la cella venire dall'altra.
    const detail = readSnapshot(db, a.leagueId, a.version)
```

Poi la cella. Sostituisci il `return { kind: 'spent', … }` in fondo a `frame.annate.map` con:

```ts
      return {
        kind: 'spent',
        teamId: team.id,
        teamName: team.name,
        /**
         * Spesi **più** bruciati, e la somma va fatta anche sui quattro reparti.
         *
         * `found.spent` da solo è la sola rosa sopravvissuta alla riparazione:
         * una fotografia di gennaio conta gli acquisti vivi, e tutto ciò che uno
         * svincolo si è mangiato sparirebbe dal confronto pluriennale. La
         * colonna è «quanti crediti sono usciti di tasca in quell'annata», e i
         * bruciati sono usciti.
         *
         * I quattro reparti la seguono perché la vista li disegna nella stessa
         * colonna, sopra il totale (`SpendingView.tsx:120-135` le righe dei
         * reparti, `:137-149` la riga «totale»): sommando `spent + sunk` sotto e
         * `spent` sopra, P+D+C+A non farebbe il totale sotto gli occhi di chi
         * guarda.
         *
         * Su una fotografia versione 1 `sunk` vale zero e la cifra è identica a
         * quella di prima: nessun file già pubblicato cambia numero.
         */
        spent: found.spent + found.sunk,
        byRole: {
          P: found.byRole.P.spent + found.byRole.P.sunk,
          D: found.byRole.D.spent + found.byRole.D.sunk,
          C: found.byRole.C.spent + found.byRole.C.sunk,
          A: found.byRole.A.spent + found.byRole.A.sunk,
        },
      }
```

```bash
npm run typecheck && npm test 2>&1 | grep -E '^ *Tests '
```

Esito atteso: verde, e il totale è `N+5` — lo stesso del Passo 8, perché questo passo non aggiunge
prove. Se è più basso di `N`, un file non compila.

- [ ] **Passo 13: punto 6 — l’harness che mostra il difetto, prima di aggiustarlo**

È il verso rotto, e va eseguito **adesso**, con la union ancora da scrivere: un harness che stampa i
numeri giusti li stamperebbe identici col codice rotto, e allora non prova niente. Il `CLAUDE.md`
lo dice per esteso — «un harness eseguito in un verso solo» — e il numero che vale è quello del
verso rotto.

```bash
S=/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/2772f9bb-2d4b-4d3c-a8b7-d5e7ca4208da/scratchpad
cp .claude/skills/prova-servizio/harness.ts "$S/h34.ts"
```

In fondo al file, al posto del `console.log` finale, scrivi:

```ts
import {
  priceHistory,
  readSeriesPurchases,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/price-history'

/*
  Due annate della stessa lega pluriennale, lo stesso giocatore in tutte e due i
  listoni con la stessa `identity_key` — che è il perno del giunto — e in quella
  vecchia una riparazione che se l'è portato via.

  Le righe si seminano con SQL grezzo e non con i servizi: qui non si prova
  nessuna scrittura, si prova una lettura, e passare da `repair.release`
  legherebbe questa misura a un altro task. E niente `ctx`: `readSeriesPurchases`
  e `priceHistory` leggono **solo** dal loro `Reader`, quindi non c'è nessuna
  funzione da riempire e nessun rifiuto finto da inseguire.

  Le colonne sono quelle vere, controllate in `schema.ts`: `fanta_team` non ha
  `created_at`/`updated_at`, `league_series` li ha tutti e due, e `source_id` è
  un intero.
*/
conn.exec(`
  insert into league_series (id,uuid,name,created_at,updated_at)
  values (1,'s1','Lega degli amici',1,1);

  insert into league (id,uuid,series_id,season_id,name,mode,auction_format,budget,min_bid,defense_modifier,status,created_at,updated_at)
  values (1,'l1',1,'2025-26','Annata vecchia','classic','call',500,1,0,'closed',1,1),
         (2,'l2',1,'2026-27','Annata nuova','classic','call',500,1,0,'auction',1,1);

  insert into fanta_team (id,uuid,league_id,name,manager,is_mine,order_index,color)
  values (1,'t1',1,'Gambe Grosse',null,1,0,null),
         (2,'t2',1,'Notte Fonda',null,0,1,null);

  insert into player (id,season_id,serie_a_team_id,identity_key,source_id,name,name_normalized,role_classic,penalty_taker)
  values (900,'2025-26',2,'fc-900',900,'Dimarco','dimarco','D',0),
         (901,'2026-27',1,'fc-900',900,'Dimarco','dimarco','D',0);

  insert into repair_window (id,uuid,league_id,phase,opened_from,base_version,base_sequence,min_bid,refund_still_in_serie_a,refund_gone_from_serie_a,opened_at,releases_closed_at,closed_at)
  values (1,'w1',1,'done','closed',1,1,1,'half','all',1,2,3);

  insert into player_release (id,uuid,window_id,fanta_team_id,player_id,purchase_uuid,price_paid,refund,slot_role,reason,sequence,bought_at,created_at)
  values (1,'r1',1,1,900,'p-vecchio',47,24,'D','still_in_serie_a',1,1,1);
`)

console.log('--- acquisti ∪ svincoli, come li vede il giunto')
for (const row of readSeriesPurchases(db, 1)) {
  console.log(`  ${row.seasonId}  ${row.playerName}  ${row.price}  ${row.teamName}`)
}

console.log('--- lo storico che l’asta di agosto stampa accanto al giocatore')
prova('priceHistory sull’annata nuova', () =>
  JSON.stringify(priceHistory({ leagueId: 2 }, db).prices),
)
```

La finestra è in fase `done` con tutti e due i timbri valorizzati perché il CHECK
`repair_window_phase_times` non accetta altro; il rimborso 24 su un prezzo 47 perché
`player_release_refund` vuole `refund <= price_paid`. Se uno dei due `insert` viene rifiutato, il
messaggio nomina il vincolo: è il database vero, non un doppione gentile.

```bash
bash .claude/skills/prova-servizio/run.sh "$S/h34.ts"
```

Esito atteso **adesso**, ed è il difetto:

```
--- acquisti ∪ svincoli, come li vede il giunto
--- lo storico che l’asta di agosto stampa accanto al giocatore
OK   priceHistory sull’annata nuova  []
```

Zero righe sotto la prima intestazione, e una lista vuota sotto la seconda: il giocatore è stato
pagato 47 crediti nel 2025-26, la lega lo ricorda in `player_release`, e la colonna «l’anno scorso»
è **vuota**. Nessun errore, nessun rifiuto, nessun test rosso. **Copia l’uscita da qualche parte**:
è il verso rotto, e il Passo 15 la confronta.

- [ ] **Passo 14: punto 6 — il giunto diventa acquisti ∪ svincoli**

In `src/main/services/price-history.ts`, riga 7, l’import da `../db/schema` diventa:

```ts
import { fantaTeam, league, player, playerRelease, purchase, repairWindow } from '../db/schema'
```

E riga 1: l’ordinamento smette di essere in SQL, quindi `asc` resta senza usi. È usato **solo**
dentro `readSeriesPurchases` — verificalo, non crederci:

```bash
grep -n "asc(" src/main/services/price-history.ts
```

Esito atteso: **una riga**, quella dell’`orderBy` che stai per togliere. Quindi:

```ts
import { and, desc, eq, lt } from 'drizzle-orm'
```

`desc` resta, perché lo usa ancora l’elenco delle annate precedenti. Lasciando `asc` il typecheck va
rosso con `TS6133` — `noUnusedLocals` è acceso in `tsconfig.node.json` — e l’errore parla di un
import, non della funzione che hai riscritto.

Poi il docblock di `readSeriesPurchases`. La frase da correggere è quella che dichiara «Un giocatore
ha al più un acquisto per annata»: dopo questa fase ne ha al più uno **vivo**.

```ts
/**
 * Tutti gli acquisti di tutte le annate di una lega pluriennale, **più gli
 * svincoli**.
 *
 * Nessun filtro di stagione, ed è il punto: chi chiama decide quali annate
 * guardare. Il confronto 2 le vuole tutte, il 3 solo quelle precedenti alla
 * propria, e la differenza sta nel chiamante — un `seasonId` in più qui dentro
 * darebbe due funzioni che si chiamano uguale e rispondono a due domande.
 *
 * `player` è la riga del listone **di quell'anno**: `purchase.player_id` punta
 * al giocatore della stagione della sua lega — è l'invariante 7 — quindi un
 * filtro di stagione su questo join sarebbe ridondante, e il vero filtro è il
 * `where` sulla lega pluriennale.
 *
 * **L'unione è l'invariante 34, e senza di lei questa lettura mente.** Uno
 * svincolo cancella la riga `purchase` per davvero — è la stessa ragione per cui
 * `idx_purchase_player` può restare UNIQUE — quindi la sola tabella viva
 * risponde «non l'ha mai comprato nessuno» per un giocatore che è costato 47
 * crediti. Numeri plausibili, niente che fallisca, e la cifra sbagliata compare
 * proprio dove serve giusta: durante l'asta dell'anno dopo, accanto al nome che
 * si sta chiamando. Lo svincolo congela `price_paid` apposta.
 *
 * Quindi la frase che stava qui — «un giocatore ha al più un acquisto per
 * annata», da `idx_purchase_player` — va letta per intero: ne ha al più uno
 * **vivo**. Dentro una stessa annata possono esistere una riga di svincolo e un
 * acquisto nuovo, quando qualcuno lo riprende nell'asta di riparazione, e sono
 * due fatti veri e diversi: 47 a chi l'aveva, 90 a chi se l'è ripreso.
 *
 * L'ordine è deciso qui e non lasciato a SQLite: annate dalla più recente, e
 * dentro l'annata la sequenza, che le due metà condividono — lo svincolo tiene
 * **congelata** quella dell'acquisto che ha cancellato. Quindi dentro una
 * stagione l'ordine resta quello in cui l'asta è andata, e una ripresa di
 * gennaio viene dopo l'acquisto di agosto invece che a caso. Si ordina in
 * memoria e non con due `orderBy`: un `ORDER BY` per query non ordina l'unione,
 * e due liste ordinate concatenate non sono una lista ordinata. `sequence`
 * ordina e basta: fuori da qui non serve a nessuno dei due consumatori, e
 * aggiungerla a `CarriedPurchase` la farebbe passare per un dato.
 */
export function readSeriesPurchases(on: Reader, seriesId: number): CarriedPurchase[] {
  const bought = on
    .select({
      seasonId: league.seasonId,
      teamId: fantaTeam.id,
      teamName: fantaTeam.name,
      identityKey: player.identityKey,
      playerName: player.name,
      price: purchase.price,
      slotRole: purchase.slotRole,
      sequence: purchase.sequence,
    })
    .from(purchase)
    .innerJoin(league, eq(purchase.leagueId, league.id))
    .innerJoin(fantaTeam, eq(purchase.fantaTeamId, fantaTeam.id))
    .innerJoin(player, eq(purchase.playerId, player.id))
    .where(eq(league.seriesId, seriesId))
    .all()

  /**
   * La seconda metà, e il join in più che le serve: `player_release` conosce la
   * finestra, e l'annata sta sulla finestra.
   *
   * `price_paid` e non un prezzo riletto da qualche parte: è la cifra pagata
   * all'asta, congelata al momento dello svincolo perché il listone di gennaio
   * riscrive tutto il resto. Il rimborso non c'entra con questa colonna — la
   * domanda è «quanto è costato», non «quanto ne è rimasto».
   */
  const released = on
    .select({
      seasonId: league.seasonId,
      teamId: fantaTeam.id,
      teamName: fantaTeam.name,
      identityKey: player.identityKey,
      playerName: player.name,
      price: playerRelease.pricePaid,
      slotRole: playerRelease.slotRole,
      sequence: playerRelease.sequence,
    })
    .from(playerRelease)
    .innerJoin(repairWindow, eq(playerRelease.windowId, repairWindow.id))
    .innerJoin(league, eq(repairWindow.leagueId, league.id))
    .innerJoin(fantaTeam, eq(playerRelease.fantaTeamId, fantaTeam.id))
    .innerJoin(player, eq(playerRelease.playerId, player.id))
    .where(eq(league.seriesId, seriesId))
    .all()

  return [...bought, ...released]
    .sort(
      (a, b) =>
        (a.seasonId < b.seasonId ? 1 : a.seasonId > b.seasonId ? -1 : 0) || a.sequence - b.sequence,
    )
    .map(
      (r): CarriedPurchase => ({
        seasonId: r.seasonId,
        teamId: r.teamId,
        teamName: r.teamName,
        identityKey: r.identityKey,
        playerName: r.playerName,
        price: r.price,
        slotRole: r.slotRole,
      }),
    )
}
```

- [ ] **Passo 15: rilancia l’harness, nel verso giusto, e guarda anche il doppione**

```bash
bash .claude/skills/prova-servizio/run.sh "$S/h34.ts"
```

Esito atteso adesso:

```
--- acquisti ∪ svincoli, come li vede il giunto
  2025-26  Dimarco  47  Gambe Grosse
--- lo storico che l’asta di agosto stampa accanto al giocatore
OK   priceHistory sull’annata nuova  [{"playerId":901,"seasonId":"2025-26","price":47,"teamName":"Gambe Grosse"}]
```

Il 47 è tornato. **La differenza fra questa uscita e quella del Passo 13 è la prova**: i numeri di
adesso, presi da soli, sarebbero identici a quelli di un codice che non ha mai perso niente.

Poi il caso del doppione, che il Passo 16 documenta. Aggiungi in fondo all’harness un acquisto di
gennaio nella **stessa** annata, fatto da un’altra squadra, con una sequenza più alta:

```ts
conn.exec(`
  insert into purchase (id,uuid,league_id,fanta_team_id,player_id,price,slot_role,sequence,created_at,updated_at)
  values (1,'p-gennaio',1,2,900,90,'D',2,1,1);
`)
console.log('--- la stessa annata con lo svincolo e la ripresa')
for (const row of readSeriesPurchases(db, 1)) {
  console.log(`  ${row.seasonId}  ${row.playerName}  ${row.price}  ${row.teamName}`)
}
```

L’`insert` passa proprio perché lo svincolo ha cancellato la riga d’acquisto: `idx_purchase_player`
è UNIQUE su `(league_id, player_id)` e la coppia `(1, 900)` è libera.

```bash
bash .claude/skills/prova-servizio/run.sh "$S/h34.ts"
```

Esito atteso, **in quest’ordine**:

```
--- la stessa annata con lo svincolo e la ripresa
  2025-26  Dimarco  47  Gambe Grosse
  2025-26  Dimarco  90  Notte Fonda
```

Agosto prima, gennaio dopo, perché la sequenza congelata dello svincolo è più bassa di quella
dell’acquisto nuovo. Due righe per la stessa annata: è il fatto che il Passo 16 va a scrivere nei
tre docblock che dichiarano il contrario.

- [ ] **Passo 16: i tre docblock che dichiarano un doppione impossibile**

La spec ne nomina due. Cercandoli si trova che sono **tre**, e il terzo è quello che decide
davvero qualcosa.

*Primo*, già riscritto al Passo 14 (`price-history.ts`).

*Secondo*, il docblock di `groupRebuys` in `src/shared/domain.ts` — su `main` è alle righe
2132-2147, ma i Task 1 e 2 hanno aggiunto codice sopra, quindi trovalo per testo:

```bash
grep -n "One cell per annata" src/shared/domain.ts
grep -n "branch for the duplicate" src/shared/domain.ts
```

Esito atteso: **due righe**, la prima e l’ultima del capoverso da sostituire — su `main` la 2135 e
la 2139, spostate più in basso dai task precedenti. Due `grep` e non uno, e non è pignoleria: il
capoverso va a capo in mezzo alla frase, e `grep -n "There is no branch for the duplicate"` non
combacia con niente perché «There is no» e «branch» stanno su due righe diverse. L’elenco vuoto si
leggerebbe come «il docblock non c’è più», che è la faccia peggiore del silenzio di un `grep`.

Dice per esteso: «at most one purchase per cell … There is no branch for the duplicate because
there is no duplicate». Il ramo continua a non esserci — `cells[at] = buy` sovrascrive — ma adesso
il doppione esiste, e quale delle due righe sopravviva dipende dall’ordine in cui arrivano.
Sostituisci quel capoverso — dalla riga `* One cell per annata` fino alla riga
`* branch for the duplicate because there is no duplicate.` inclusa — con:

```
 * One cell per annata, and **the last row wins** when an annata holds two.
 *
 * Until the repair window there could not be two: `player` is unique on
 * `(season_id, source_id)`, `identity_key` is `fc-<source_id>`, and
 * `idx_purchase_player` is UNIQUE on `(league_id, player_id)`. A repair window
 * breaks the pair, not the index: a released player leaves a frozen row behind
 * and can be bought again inside the same annata, so `readSeriesPurchases`
 * hands over both — 47 to whoever had him, 90 to whoever took him back.
 *
 * The overwrite is the answer, not an accident, and it is deterministic because
 * the caller sorts by frozen `sequence` inside the season: the last row is the
 * January one, so the cell names **who ended the annata with him**, which is the
 * question comparison 2 asks ("chi l'ha preso e a quanto"). The August price is
 * not lost — comparison 3 prints both rows.
```

**Nessuna riga di codice cambia in `domain.ts`.** Dimostralo invece di leggerlo nel diff, come
chiede il `CLAUDE.md`:

```bash
D=$(mktemp -d)
git show HEAD:src/shared/domain.ts > "$D/prima.ts"
node_modules/.bin/esbuild --minify "$D/prima.ts" > "$D/prima.min.js"
node_modules/.bin/esbuild --minify src/shared/domain.ts > "$D/dopo.min.js"
wc -c "$D/prima.min.js" "$D/dopo.min.js"
sha256sum "$D/prima.min.js" "$D/dopo.min.js"
```

Esito atteso: due file **non vuoti** con lo **stesso** sha256. Se sono vuoti e l’hash è
`e3b0c442…`, esbuild ha fallito e l’hash è quello della stringa vuota — che sembra esattamente la
prova che cercavi. Guarda `wc -c` prima dell’hash.

*Terzo*, `src/renderer/src/components/PastPrices.tsx`. Le due righe stanno dentro il docblock che va
da 4 a 43 — aprilo e guarda, non contare:

```bash
grep -n "key={r.seasonId}" src/renderer/src/components/PastPrices.tsx
```

Esito atteso: **due righe**, la 36 (dentro il docblock) e la 48 (il codice). La riga 36-37 dice:
«`key={r.seasonId}`: unico perché l’invariante 18 dà un’annata per stagione per lega e
`idx_purchase_player` un acquisto per giocatore per annata». Da adesso è falsa, e non è una nota: è
la chiave di React di una lista che può avere due righe **uguali in tutto**. Sostituisci quelle due
righe con:

```
 * `key`: la stagione non basta più. Un giocatore ha al più un acquisto **vivo**
 * per annata, ma un'annata con una riparazione ne porta due righe — quella di
 * agosto congelata nello svincolo, quella di gennaio di chi se l'è ripreso — e
 * le due possono coincidere in tutto: il pavimento di chi ricompra un giocatore
 * che aveva già è esattamente la cifra che aveva pagato, quindi stessa
 * stagione, stessa squadra, stesso prezzo, e nemmeno i tre campi insieme
 * sarebbero unici. La posizione lo è, e questa lista non viene mai riordinata
 * sul posto — `byPlayerNewestFirst` la ricostruisce a ogni giocatore. Le due
 * righe escono nell'ordine in cui i fatti sono successi, agosto prima.
```

e la riga 48:

```tsx
      {rows.map((r, i) => (
        <li key={`${r.seasonId}·${i}`} className="text-base text-fg-muted">
```

```bash
npm run typecheck && npm run lint && npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
```

Esito atteso: verde tutte e tre, e il totale è `N+5`.

- [ ] **Passo 17: rileggi la tua modifica come se fosse di un altro**

Quattro controlli che costano un minuto e prendono i difetti che il typecheck non vede.

Uno: nessuna delle sei sedi è rimasta indietro.

```bash
grep -n "budget - spent\|budget - state.credits\|row.budget -" src/main/services/auction.ts
grep -n "found.spent" src/main/services/comparison.ts
grep -n "orderBy" src/main/services/price-history.ts
```

Esito atteso: **nessuna riga** dal primo (`creditsOf` ha preso il posto della sottrazione e `spent`
non è più un derivato); dal secondo, **una sola** riga, `found.spent + found.sunk`; dal terzo, **una
sola** riga, quella dell’elenco delle annate precedenti — se ce ne sono due, l’`orderBy` del giunto
è rimasto e l’ordinamento è fatto due volte in due posti che possono divergere.

Due: la parola «bruciati» non è ancora arrivata a schermo, e va bene così — questo task calcola,
non disegna.

```bash
grep -rn "\.sunk\|\.released\|\.refunded" src/renderer/src
```

Esito atteso: **niente**. I lettori dei tre campi nuovi nascono nei task delle schermate. E il
pattern è scritto col punto davanti apposta: `released` nudo combacerebbe dentro parole più lunghe,
che è il modo in cui un conteggio esce gonfio e nessuna delle due cifre sembra assurda.

Tre: che i tre campi nuovi del contratto siano riempiti una volta sola.

```bash
grep -n "released:\|refunded:\|sunk:" src/main/services/auction.ts src/shared/contracts.ts
```

Esito atteso: tre righe in `auction.ts` (dentro `auctionState`) e tre in `contracts.ts` (dentro
`auctionTeam`). Se in `contracts.ts` ce ne fossero sei, ne hai scritta una copia dentro
`auctionState`, che è del Task 9.

Quattro: i giudizi di quantità. Rileggi i docblock che hai scritto cercando ogni frase che dice
«sempre», «mai», «al più uno», «nessuno», «la maggior parte»: ognuna è un numero travestito da
aggettivo. Quelle di questo task sono misurate — i sei `.spent` del renderer al Passo 3, il 290% al
Passo 11, l’unico `asc(` al Passo 14, le due righe dell’harness al Passo 15 — e le altre sono
citazioni di indici che si aprono in `schema.ts`. Se ne hai scritta una nuova, misurala o toglila.

- [ ] **Passo 18: il commit dei tre punti restanti**

```bash
git add src/shared/domain.ts src/main/services/comparison.ts src/main/services/price-history.ts src/renderer/src/components/PastPrices.tsx
```

```bash
git commit -m "$(cat <<'EOF'
Il prezzo di agosto non si perde piu' quando qualcuno svincola

Il giunto pluriennale leggeva la sola tabella viva, e uno svincolo la riga la
cancella per davvero: da quel momento «l'anno scorso 47 a Gambe Grosse»
diventava una colonna vuota durante l'asta dell'anno dopo, senza niente che
fallisse. Misurato coi due versi dell'harness, che sull'annata nuova rispondeva
lista vuota e adesso risponde 47. Ora legge acquisti unione svincoli, ordinati
in memoria per la sequenza che lo svincolo tiene congelata — due `ORDER BY` non
ordinano un'unione — quindi dentro un'annata agosto viene prima di gennaio.

Tre docblock dichiaravano che un doppione per annata non puo' esistere: il
giunto, `groupRebuys` e la lista dei prezzi passati, che ci appoggiava sopra la
chiave di React di due righe che possono coincidere in tutto. Adesso dicono
quale delle due vince e perche', e la chiave porta la posizione.

La matrice della spesa somma i bruciati al totale e ai quattro reparti, o le
righe non farebbero piu' la somma sotto gli occhi di chi guarda, e legge la
versione che la sua intestazione dichiara invece di richiedere «l'ultima»:
erano due letture indipendenti che coincidevano per accordo. `planTotals` resta
la sottrazione che non e' quella dei crediti, e il 290% che il suo docblock
asseriva e' stato eseguito: 0,29 col budget, 2,9 coi residui.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

**Criterio di fine.** `npm run typecheck` e `npm run lint` verdi; `npm test` a `N+5` e mai sotto
`N`; il giro delle mutazioni con cinque `uccisa` e nessuna sopravvissuta; l’harness del Passo 15 che
stampa il 47 dove il Passo 13 stampava `[]`, e le due righe nell’ordine agosto-gennaio; e i sei
punti del §7 tutti visitati — tre cambiati, uno verificato e misurato apposta per non essere
cambiato, e i due che consumavano il risultato senza sottrarre riportati a dire la verità.

---

### Task 9: Chi si può comprare a gennaio, e a che prezzo minimo

Fin qui la finestra di riparazione esiste, si apre, congela gli svincoli e li chiude. Ma
l'asta di gennaio è ancora l'asta di agosto: `assign` compra chiunque a qualunque prezzo
sopra il minimo dell'annata, `purchase.delete` restituisce il 100% dei crediti con due clic,
il pannello d'assegnazione decide da sé se una violazione blocca, e la board stampa una
puntata massima calcolata con un minimo che non è più quello in vigore. Sono tre invarianti
che mancano — la **29** (chi si può comprare), la **30** (a che prezzo minimo) e la **31**
(chi rifiuta e chi avvisa) — più la **25**, che chiude la porta di servizio: cancellare un
acquisto restituisce il prezzo intero e non lascia nessuna riga, cioè fa a mano e meglio
quello che lo svincolo fa a metà e per iscritto.

E una di queste è una **correzione**, non un'aggiunta. `handlers.ts:168` e `contracts.ts:59`
dichiarano oggi che un giocatore uscito dal listone «nobody can buy one»: è falso e misurato
— Paleari è stato marcato `delisted_at` il 5 settembre 2026 alle 21:18Z e comprato il giorno
dopo alle 12:59Z. `assign` non guarda `delistedAt` da nessuna parte. Chi progettasse leggendo
`contracts.ts`, che è il documento del confine, concluderebbe il contrario di quello che il
codice fa. I due commenti si riscrivono qui, nello stesso task che scrive per la prima volta
un divieto vero.

Questo task è anche il posto dove `auction.state` smette di essere il contratto dell'asta di
agosto: guadagna **tre** campi — `bidMinimum`, `severity` e `repair` — e da qui in avanti
nessun componente del renderer deduce da sé né il minimo, né la severità, né se una finestra
è aperta. I primi due li usa già questo task; il terzo lo spedisce questo task e lo consuma
la revisione, e non è rimandabile: senza, la schermata dell'asta di gennaio non avrebbe
nessun modo di sapere chi ha svincolato chi e per quanto.

---

**File:**

- Modifica: `src/shared/domain.ts` — `inSerieAInRepair`, subito dopo `checkPurchase`
- Modifica: `src/shared/domain.test.ts` — un `describe` nuovo, fra quello di `checkPurchase` e
  quello delle anomalie della rosa
- Modifica: `src/shared/errors.ts` — l'import da `./domain` in cima (riga 14-21 su `main`) e
  quattro codici in fondo a `errorMessages`, subito prima del `} as const`
- Modifica: `src/main/services/repair.ts` — `requireBuyableInWindow`, in fondo al file
- Modifica: `src/main/services/auction.ts` — gli import in cima (`:1-28` su `main`), tre
  aiutanti nuovi in fondo alla sezione `/* ---- reading */`, `auctionState` (`:111-246`),
  `editablePhase` e `severityOf` (`:294-321`), `assign` (`:405-449`), `purchaseOf`
  (`:609-625`), `updatePurchase` (`:645-696`), `deletePurchase` (`:740-745`)
- Modifica: `src/shared/contracts.ts` — il docblock di `playersByRole` (`:50-60`), i tre
  `z.enum` della riparazione spostati sopra il banner `/* --- the auction */` (`:645`), e i
  tre campi nuovi dentro `auctionState` (`:692-702`)
- Modifica: `src/main/ipc/handlers.ts` — il docblock di `dataset.list` (`:163-169`)
- Modifica: `src/renderer/src/features/auction/AssignPanel.tsx` — l'import (`:8`), il blocco
  di `violation` (`:252-286`), il segnaposto del prezzo (`:526`)
- Modifica: `src/renderer/src/features/review/Controls.tsx:36`
- Modifica: `src/renderer/src/features/review/ReviewView.tsx:222` e `:225`
- Test: `src/shared/domain.test.ts`, **due `it` nuovi**. Nessun canale IPC nuovo, quindi
  `src/main/ipc/coverage.test.ts` deve restare verde **senza cambiare numero**. La prova vera
  di tutto il resto è l'harness di `/prova-servizio` del Passo 15, eseguito **nei due versi**:
  quello che questo task può sbagliare vive dentro una transazione, e Vitest gira su Node.
- Temporaneo, non committato: l'harness e il TSV delle mutazioni, sotto
  `/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/2772f9bb-2d4b-4d3c-a8b7-d5e7ca4208da/scratchpad`

*(I numeri di riga sono quelli di `main` prima di questa fase. I task precedenti hanno
allungato `contracts.ts`, `errors.ts`, `auction.ts` e `domain.ts`: l'ancoraggio che conta è
il frammento citato, non il numero.)*

---

**Interfacce:**

*Consuma, dai task precedenti della fase:*

- Da `@shared/domain`: `bidBounds(minBid: number, paidByThisTeam: number | null): BidBounds`;
  il tipo `BidBounds = { floor: number; reserve: number; floorFrom: 'league' | 'repurchase' }`;
  la firma nuova `checkPurchase(r: RosterState, role: ClassicRole, price: number, bid: BidBounds, severity: 'blocking' | 'advisory'): Violation[]`;
  `type RepairPhase` e `REPAIR_PHASES`; `type ReleaseReason` e `RELEASE_REASONS`.
- Da `@shared/errors`: il messaggio `BELOW_REPURCHASE_FLOOR` e il suo ramo dentro
  `violationMessage`; i codici `REPAIR_RELEASES_CLOSED` e `PLAYER_ALREADY_RELEASED`, che
  questo task **non solleva** ma nomina in due docblock come i gemelli dal lato opposto del
  confine.
- Da `@shared/types`: `RepairWindow` — i tredici campi della finestra (`id, uuid, leagueId,
  phase, openedFrom, baseVersion, baseSequence, minBid, refundStillInSerieA,
  refundGoneFromSerieA, openedAt, releasesClosedAt, closedAt`).
- Da `@shared/contracts`: i tre `z.enum` `REFUND_POLICY`, `REPAIR_PHASE` e `RELEASE_REASON`,
  che questo task **sposta** (non riscrive) sopra `auctionState`.
- Da `src/main/services/repair.ts`: `windowOf(on: Reader, leagueId: number): WindowRow | null`,
  dove `WindowRow` è `typeof repairWindow.$inferSelect` — dentro `main` gira la **riga grezza**, e
  `toWindow` è l'unico punto che la traduce nel tipo del confine. Non è `RepairWindow`, che è quello
  che esce dal contratto
  e `requireReleasePhase`.
- Da `src/main/db/schema.ts`: le tabelle `repairWindow` e `playerRelease` della migrazione
  `0005`, con le colonne `repairWindow.leagueId`, `repairWindow.phase`, `repairWindow.minBid`,
  `repairWindow.baseSequence`, `playerRelease.windowId`, `playerRelease.playerId`,
  `playerRelease.fantaTeamId`, `playerRelease.pricePaid`, `playerRelease.reason`,
  `playerRelease.sequence`.
- Dal codice di oggi: `frozen`, `maxBid`, `freeSlots`, `totalSlots`, `canStartAuction`,
  `canTransition` da `@shared/domain`; `raise`, `DomainError`, `violationMessage` da
  `@shared/errors`; `and`, `eq`, `ne`, `desc`, `sql` da `drizzle-orm`; `Reader`/`Writer` come
  li scrive `auction.ts:46-47`.

*Produce, per i task successivi:*

- In `src/shared/domain.ts`:
  `export function inSerieAInRepair(delisted: boolean, released: ReleaseReason | null): boolean`
  — l'invariante 29 come funzione pura, e **la sola** definizione di «è in Serie A a gennaio»
  del progetto. Ha tre lettori: `requireBuyableInWindow` qui sotto (che è quello che rifiuta
  davvero), e — nel task dell'asta di riparazione — il filtro dei risultati del pannello e il
  conteggio della banda che gli sta sopra. Questo task ne rifornisce uno e non promette gli
  altri due: li rifornisce chi li scrive.
- In `src/main/services/repair.ts`:
  `export function requireBuyableInWindow(on: Reader, win: RepairWindow | null, leagueId: number, playerId: number): void`,
  scritta **in termini di `inSerieAInRepair`** e non con una seconda copia della regola.
- `auction.state` guadagna tre campi, e tutti e tre esistono perché il renderer smetta di
  dedurli:
  - **`bidMinimum: number`** — il minimo in vigore: quello della finestra finché la
    riparazione è aperta, quello dell'annata altrimenti.
  - **`severity: 'blocking' | 'advisory'`** — l'invariante 31.
  - **`repair: { id: number; phase: RepairPhase; baseSequence: number; releases: { playerId: number; fantaTeamId: number; teamName: string; pricePaid: number; reason: ReleaseReason }[] } | null`**
    — la finestra **aperta** con i suoi svincoli, ognuno con la squadra che l'ha fatto. È la
    forma da cui la revisione costruisce il contesto del pannello: il pavimento del riacquisto
    (`pricePaid` di **quella** squadra), la popolazione comprabile (`reason` dato a
    `inSerieAInRepair`), e il confine fra gli acquisti di gennaio e quelli di agosto
    (`baseSequence`).
- In `src/main/services/auction.ts`, interni al file e non esportati: `openRepairWindowOf(on, leagueId)`,
  `bidMinimumOf(leagueMinBid, win)`, `paidByThisTeam(on, win, teamId, playerId)`,
  `requirePurchaseFromWindow(win, sequence)`, e le due firme cambiate
  `editablePhase(row, win, doing)` e `severityOf(status, win)`.
- In `src/shared/errors.ts`, quattro codici: `PLAYER_GONE_FROM_SERIE_A`,
  `PURCHASE_LOCKED_BY_REPAIR` (`{ phase: RepairPhase }`), `PURCHASE_FROM_BEFORE_REPAIR`,
  `REPAIR_BIDDING_NOT_OPEN`.

**Cosa questo task NON fa, e perché.**

- **Non tocca `rosterState`.** A questo punto i crediti sono **già al netto del bruciato** —
  `rosterState` chiama `creditsOf(budget, spent, sunk)` da quando è passato il task
  dell'aritmetica, che ti precede — e riscriverci sopra la stessa sottrazione la metterebbe in
  due posti. Qui la si legge e basta.
- **Non tocca `undo`.** L'invariante 35 (`Ctrl/Cmd+Z` sugli acquisti nati nella finestra) è di
  un altro task: qui `undo` continua a passare da `requireOpenAuction` e in `review` risponde
  `AUCTION_NOT_OPEN`.
- **Non ridisegna `AssignPanel`.** Il pannello qui riceve `bidBounds(state.bidMinimum, null)`:
  conosce il pavimento di lega e non quello di riacquisto. Fuori dalla finestra è esatto,
  dentro è **permissivo**, e il servizio rifiuta per davvero con la frase giusta. È la regola 2
  del `CLAUDE.md` nel verso che tollera. Il dato che chiude il buco — `state.repair` — lo
  spedisce questo task; a tradurlo in una mappa `giocatore → prezzo pagato` e a passarlo al
  pannello è la revisione, nel task dell'asta di riparazione.
- **Non tocca i documenti.** Le invarianti 25 e 29-31 entrano nel `docs/01` §5 col task dei
  documenti, in un colpo solo e con la numerazione contata lì.

---

- [ ] **Passo 1: la ricognizione, e i due numeri contro cui leggerai tutto il resto**

Chi esegue questo task non ha visto gli altri. Prima i due numeri, perché senza averli scritti
prima non si distingue una guardia inerte da un file che Vitest ha buttato via.

```bash
cd /home/edoardocicognani/Code/fanta-help
git status --porcelain
npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
npm test -- src/main/ipc/coverage.test.ts 2>&1 | grep -E '^ *Tests '
```

`git status --porcelain` non deve stampare niente. **Segna i due totali** — chiamiamoli `N`
(la suite intera) e `C` (la sola copertura dei canali): alla fine del task la suite deve dire
**N+2**, e `C` deve essere **identico**, perché questo task non aggiunge nessun canale. Non
scrivere numeri assoluti da nessuna parte: i task prima di questo ne hanno già aggiunti, e il
numero assoluto giusto oggi è quello sbagliato domani.

Poi la ricognizione di quello che i task precedenti devono aver lasciato:

```bash
grep -n "export function bidBounds\|export type BidBounds\|export function inSerieAInRepair" src/shared/domain.ts
grep -n "bid: BidBounds\|export function checkPurchase" -A 6 src/shared/domain.ts | head -20
grep -n "BELOW_REPURCHASE_FLOOR\|REPAIR_RELEASES_CLOSED\|PLAYER_ALREADY_RELEASED" src/shared/errors.ts
grep -n "PLAYER_GONE_FROM_SERIE_A\|PURCHASE_LOCKED_BY_REPAIR\|PURCHASE_FROM_BEFORE_REPAIR\|REPAIR_BIDDING_NOT_OPEN" src/shared/errors.ts
grep -n "export function windowOf\|export function requireReleasePhase\|requireBuyableInWindow" src/main/services/repair.ts
grep -n "const REFUND_POLICY\|const REPAIR_PHASE\|const RELEASE_REASON\|const auctionState" src/shared/contracts.ts
grep -n "export const repairWindow\|export const playerRelease" src/main/db/schema.ts
```

Cosa fare con le risposte:

1. **`bidBounds` e `BidBounds` devono esistere in `domain.ts`**, e `checkPurchase` deve avere
   `bid: BidBounds` come quarto parametro. Se il quarto parametro è ancora `minBid: number`,
   il task che doveva sdoppiarlo non è atterrato: **fermati e dillo**, perché cambiarlo qui
   vuol dire riscrivere anche tredici siti di `domain.test.ts`, che è lavoro di quel task.
2. **`inSerieAInRepair` non deve esistere**: la scrive questo task, ai Passi 2 e 3. Se c'è già,
   qualcuno ha fatto due volte lo stesso lavoro: leggi il corpo, e se è diverso da quello del
   Passo 3, **fai vincere questo** e salta il Passo 3.
3. **I tre chiamanti di produzione di `bidBounds`** — `assign`, `updatePurchase`,
   `AssignPanel.tsx` — sono stati adattati dal task del pavimento nella forma minima
   `bidBounds(row.minBid, null)`, con un commento che dice per esteso che il `null` è
   provvisorio e che «il task che legge gli svincoli mette qui il prezzo pagato da **questa**
   squadra per **questo** giocatore». Quel task è questo, e i tre `null` sono il Passo 9, il
   Passo 10 e il Passo 14. Finché ci sono, il ramo `repurchase` di `bidBounds` non nasce mai in
   produzione: lo esercitano soltanto i test.
4. **`windowOf` e `requireReleasePhase` devono esistere in `repair.ts`.** Se mancano, il
   servizio della finestra e la lavagna degli svincoli non sono stati eseguiti: **fermati e
   dillo**. Non riscriverli qui — `windowOf` legge tredici colonne e le rimappa, e una seconda
   copia riceverebbe metà dei campi il giorno che ne nasce uno nuovo.
5. **`REPAIR_RELEASES_CLOSED` e `PLAYER_ALREADY_RELEASED` devono già esserci** in `errors.ts`.
   Questo task non li solleva, ma li **nomina** in due docblock come i gemelli dei propri
   codici, e un docblock che rimanda a un codice che non esiste è la stessa affermazione di
   completezza falsa che il `CLAUDE.md` elenca fra le trappole. Se mancano, si ferma per la
   stessa ragione del punto 4: sono del task degli svincoli, che deve girare prima.
6. **I quattro codici del Passo 5 non devono esistere**: se ce n'è già uno, leggi la sua frase
   contro il Passo 5 e tieni quella del Passo 5, che è citata parola per parola dalla spec §6.
   Aggiungerne uno doppio dentro `errorMessages` non è un merge, è un errore di compilazione.

Infine, la direzione degli import fra i due servizi:

```bash
grep -n "^import\|from '\./auction'" src/main/services/repair.ts | head -20
```

Da questo task in poi `auction.ts` importa da `repair.ts` (`windowOf` e
`requireBuyableInWindow`). Se `repair.ts` importasse a sua volta da `auction.ts`, il ciclo
esisterebbe nei due versi: non è un problema per il bundle — sono dichiarazioni di funzione,
issate, e nessuno dei due file ha effetti al primo livello — ma è la ragione per cui l'harness
del Passo 15 importa **tutti e due** i servizi. Un ciclo che si rompe si rompe all'esecuzione,
non al typecheck.

---

- [ ] **Passo 2: la prova che fallisce — l'invariante 29 come funzione pura**

L'invariante 29 dice quale insieme si compra dentro la finestra: **chi è in Serie A a gennaio
e non è di nessuno**, dove «in Serie A» è la **ragione confermata** dove esiste e
`player.delisted_at IS NULL` dove non c'è nessuno svincolo.

In `src/shared/domain.test.ts`, fra il `})` che chiude
`describe('il controllo di un acquisto, documento 6 §4', …)` e il
`describe('le anomalie di una rosa in revisione, documento 2 §4.10', …)`:

```ts
describe('chi è in Serie A a gennaio, invariante 29', () => {
  /**
   * I quattro casi sono 2×2 e non tre: la conferma vince in tutti e due i versi,
   * ed è il punto dell'invariante. Con un verso solo provato, la metà che la
   * spec §5 chiama «una correzione e non un'aggiunta» resterebbe scoperta.
   */
  it('senza svincolo decide il listone', () => {
    expect(inSerieAInRepair(false, null)).toBe(true)
    expect(inSerieAInRepair(true, null)).toBe(false)
  })

  it('con uno svincolo decide la ragione confermata, anche contro il listone', () => {
    expect(inSerieAInRepair(true, 'still_in_serie_a')).toBe(true)
    expect(inSerieAInRepair(false, 'gone_from_serie_a')).toBe(false)
  })
})
```

Aggiungi `inSerieAInRepair` all'import da `./domain` in cima al file, in ordine alfabetico fra
`groupRebuys` e `lineageThreads`.

```bash
npm test -- src/shared/domain.test.ts 2>&1 | tail -20
```

Esito atteso: **rosso**, e per un errore di *tipo* — `inSerieAInRepair` non esiste. Leggilo e
vai avanti: è la forma che prende qui il «prima il test» del documento 6.

---

- [ ] **Passo 3: la funzione, e il totale che sale di due**

In `src/shared/domain.ts`, subito dopo `checkPurchase` e prima del docblock di
`rosterAnomalies`:

```ts
/**
 * Invariante 29: chi si può comprare dentro la finestra di riparazione.
 *
 * «In Serie A a gennaio» ha due fonti che possono dire il contrario l'una
 * dell'altra, e la conferma dell'utente vince **in tutti e due i versi**. Un
 * giocatore che qualcuno ha svincolato dichiarando «non è più in Serie A» non si
 * ricompra nemmeno se il listone di gennaio è in ritardo e lo porta ancora; uno
 * svincolato come «resta in Serie A» si ricompra anche se il listone lo ha già
 * tolto. Il listone decide solo dove nessuno ha svincolato niente.
 *
 * Era il difetto comune alle tre proposte della progettazione: filtravano tutte
 * su `delisted_at`, e su quello la conferma dell'utente avrebbe spostato i
 * **crediti** e non la **disponibilità**. Il gesto che chiede all'utente di
 * confermare esiste proprio perché il listone può sbagliarsi: qui è dove quella
 * conferma serve a qualcosa.
 *
 * Qui e non nel servizio perché i lettori sono più d'uno e stanno in due
 * processi. Il primo è `requireBuyableInWindow` in `src/main/services/repair.ts`,
 * che è quello che rifiuta davvero; gli altri stanno nel pannello
 * d'assegnazione, che deve filtrare i risultati e contare la banda sopra la
 * lista con la **stessa** popolazione, o mostrerebbe un giocatore che l'Invio
 * poi rifiuta.
 *
 * Il primo argomento è ignorato quando il secondo c'è, ed è voluto: chi chiama
 * per una riga di svincolo passa `false` e non il `delisted` vero, così chi
 * legge la chiamata non crede che il listone abbia voce in capitolo.
 */
export function inSerieAInRepair(delisted: boolean, released: ReleaseReason | null): boolean {
  return released === null ? !delisted : released === 'still_in_serie_a'
}
```

`ReleaseReason` è già importata in questo file? No: è **definita** in questo file, dal task
delle tre funzioni dei soldi. Non aggiungere nessun import — `domain.ts` è puro e questo task
non gli aggiunge dipendenze.

```bash
npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
```

Esito atteso: verde, e il totale è **N+2**. Se è salito di meno, o è calato, il file di test
non ha compilato: guarda il totale, non solo i falliti.

---

- [ ] **Passo 4: rompila apposta**

```
/muta src/shared/domain.ts
```

Il TSV delle mutazioni, nella cartella temporanea della sessione — le tre righe sono
`descrizione`, una **tabulazione vera**, e l'espressione per `perl -0pi -e`:

```bash
SCRATCH=/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/2772f9bb-2d4b-4d3c-a8b7-d5e7ca4208da/scratchpad
cat > "$SCRATCH/mutazioni-29.tsv" <<'EOF'
la conferma è rovesciata	s/released === 'still_in_serie_a'/released !== 'still_in_serie_a'/g
la conferma non conta, decide sempre il listone	s/return released === null \? !delisted : released === 'still_in_serie_a'/return !delisted/g
il listone è rovesciato	s/released === null \? !delisted/released === null ? delisted/g
EOF
```

Il `/g` non è decorativo: senza, `perl -0pi -e` sostituisce la **prima** occorrenza, e in
questo file la prima è quasi sempre dentro un docblock che cita il valore che spiega — la
mutazione non avviene, i test passano, e lo strumento la riporta come sopravvissuta.

```bash
bash .claude/skills/muta/muta.sh src/shared/domain.ts "$SCRATCH/mutazioni-29.tsv" src/shared/domain.test.ts
```

Tutte e tre devono uscire **`uccisa`**. Se la seconda sopravvive, il caso che manca è il verso
che il Passo 2 chiama «la conferma vince anche contro il listone»: senza quello, una funzione
che ignora del tutto lo svincolo passa i test. Se una esce `ESPRESSIONE NON APPLICATA`, il
`perl` non ha combaciato e la mutazione non è mai avvenuta — non è una guardia inerte, è una
prova non eseguita; conta prima le occorrenze con `grep -c`.

---

- [ ] **Passo 5: i quattro codici d'errore**

In `src/shared/errors.ts`, prima l'import in cima al file (riga 14-21 su `main`), che guadagna
un tipo. Se `RepairPhase` c'è già perché un task precedente ce l'ha messa, lascia la riga
com'è:

```ts
import {
  ROLE_LABELS,
  ROLE_LABELS_ONE,
  type ClassicRole,
  type CoherenceWarning,
  type RepairPhase,
  type RosterAnomaly,
  type Violation,
} from './domain'
```

Poi i quattro codici, in fondo a `errorMessages`, subito **prima** del `} as const`:

```ts

  /* l'asta di riparazione, le guardie dell'asta — Fase 10, invarianti 25 e 29 */
  /**
   * Invariante 29: a gennaio si compra chi è in Serie A a gennaio.
   *
   * Il codice nasce perché il divieto **non esisteva**: `assign` non ha mai
   * guardato `delisted_at`, e sul database di sviluppo un giocatore marcato il 5
   * settembre è stato comprato il 6. Fuori da una finestra di riparazione resta
   * così, ed è voluto — l'invariante 10 tiene il delistato in tabella proprio
   * perché il suo acquisto di agosto debba sopravvivergli, e in revisione
   * normale spostarlo da una squadra all'altra è esattamente quello che il
   * documento 2 §4.10 esiste per fare.
   *
   * Constata e basta, come `PLAYER_ALREADY_OWNED`: non c'è niente da fare, e
   * l'unica azione possibile — reimportare il listone — è di due schermate e di
   * un mese fa.
   */
  PLAYER_GONE_FROM_SERIE_A: () => 'Non è più in Serie A: durante la riparazione non si compra.',
  /**
   * Invariante 25: dentro la finestra gli acquisti non si cancellano.
   *
   * Due rami e non tre, come `DATASET_LOCKED` qui sopra, e per la stessa
   * ragione: dicono due cose diverse a chi ha in mano due gesti diversi. In
   * `release` la strada c'è ed è un'altra — si svincola, e il rimborso segue la
   * politica che la lega ha deciso; in `bidding` questo codice rifiuta solo la
   * cancellazione — non si cancella mai un acquisto dentro la finestra —
   * mentre correggerlo si può: subito per un acquisto nato nella finestra, a
   * riparazione chiusa per uno di agosto (`PURCHASE_FROM_BEFORE_REPAIR`).
   *
   * Il terzo valore di `RepairPhase` non ha un ramo perché non arriva mai qui:
   * `editablePhase` solleva questo codice solo mentre la finestra è aperta, e
   * per quel file una finestra `done` è come una finestra che non c'è. Una
   * frase in più sarebbe un ramo irraggiungibile in un file che promette che
   * ogni codice è un rifiuto vero.
   */
  PURCHASE_LOCKED_BY_REPAIR: (p: { phase: RepairPhase }) =>
    p.phase === 'release'
      ? 'Mentre gli svincoli sono aperti un acquisto si toglie svincolando, non cancellando.'
      : 'Durante la riparazione un acquisto non si cancella. Se è stato fatto nella riparazione si può correggere; gli altri, a riparazione chiusa.',
  /**
   * L'altra metà dell'invariante 25, e sono due codici e non uno perché parlano
   * di due cose diverse: quello sopra del **gesto**, questo dell'**acquisto**.
   *
   * In `bidding` correggere si può, sugli acquisti nati dentro la finestra. Su
   * quelli di agosto no: cambiarne il prezzo mentre la riparazione è in corso
   * sposterebbe i crediti che l'asta di gennaio sta spendendo, e quella
   * correzione aspetta.
   */
  PURCHASE_FROM_BEFORE_REPAIR: () =>
    'Questo acquisto è di prima della riparazione: si corregge quando la riparazione è chiusa.',
  /**
   * Il gemello di `REPAIR_RELEASES_CLOSED`, dal lato opposto dello stesso
   * confine.
   *
   * Quello dice «gli svincoli sono chiusi: adesso si compra» a chi svincola
   * troppo tardi; questo dice a chi compra troppo presto che manca un passo, e
   * lo nomina. Senza, un `assign` in fase `release` cadrebbe su
   * `AUCTION_NOT_OPEN` — che in revisione è falso: l'asta non è «non aperta», è
   * un'altra.
   */
  REPAIR_BIDDING_NOT_OPEN: () =>
    'Gli svincoli sono ancora aperti: chiudili prima di comprare.',
```

L'apostrofo è quello tipografico ’ (U+2019), come tutto il file.

Controlla che i codici siano quelli e che nessuno sia doppio:

```bash
npx tsx -e "void import('/home/edoardocicognani/Code/fanta-help/src/shared/errors').then((m) => { const k = Object.keys(m.errorMessages); console.log('codici:', k.length, ' doppi:', k.filter((c, i) => k.indexOf(c) !== i)) })"
```

Esito atteso: `doppi: []`, e il conteggio sale di quattro rispetto a prima di questo passo.
Non scriverlo come numero assoluto da nessuna parte: gli altri task della fase ne aggiungono
altri, e il totale della fase lo conta il task dei documenti.

---

- [ ] **Passo 6: `requireBuyableInWindow`, cioè l'invariante 29 in una guardia**

In `src/main/services/repair.ts`, in fondo al file, dopo `requireReleasePhase`.

```ts
/**
 * Chi si può comprare dentro la finestra — invariante 29.
 *
 * La regola non è qui: è `inSerieAInRepair` in `shared/domain.ts`, e questa
 * funzione è la sua metà con l'I/O intorno. Il pannello d'assegnazione dà la
 * stessa risposta chiamando la stessa funzione sui dati che ha già in memoria, e
 * due implementazioni della stessa popolazione sono due popolazioni: quella che
 * decide cosa mostrare e quella che decide cosa accettare divergerebbero al
 * primo che ne cambia una.
 *
 * Le due chiamate sotto sono l'ordine dell'invariante: la conferma vince, e il
 * listone decide solo dove nessuno ha confermato niente. La riga di svincolo
 * riceve `false` come primo argomento e non il `delisted` vero — la funzione lo
 * ignorerebbe comunque, ma passarglielo farebbe credere il contrario a chi legge.
 *
 * Fuori dalla finestra non dice niente, e nemmeno con una finestra chiusa: chi
 * chiama passa `null` in tutti e due i casi. È voluto — l'invariante 10 tiene in
 * tabella il delistato perché l'acquisto di agosto gli sopravviva, e in revisione
 * normale spostare un delistato da una squadra all'altra è precisamente quello
 * che il documento 2 §4.10 esiste per fare.
 *
 * La riga di svincolo si cerca passando per la squadra e la sua annata, non per
 * la sola coppia `(window_id, player_id)`: è la stessa ragione per cui
 * `purchaseOf` in `auction.ts` è scoped per lega e non per solo id — una
 * finestra di un'altra annata non deve poter rispondere a questa domanda.
 */
export function requireBuyableInWindow(
  on: Reader,
  win: RepairWindow | null,
  leagueId: number,
  playerId: number,
): void {
  if (win === null) return

  const released = on
    .select({ reason: playerRelease.reason })
    .from(playerRelease)
    .innerJoin(fantaTeam, eq(playerRelease.fantaTeamId, fantaTeam.id))
    .where(
      and(
        eq(playerRelease.windowId, win.id),
        eq(playerRelease.playerId, playerId),
        eq(fantaTeam.leagueId, leagueId),
      ),
    )
    .get()

  if (released) {
    if (!inSerieAInRepair(false, released.reason)) raise('PLAYER_GONE_FROM_SERIE_A')
    return
  }

  const row = on
    .select({ delistedAt: player.delistedAt })
    .from(player)
    .where(eq(player.id, playerId))
    .get()
  if (row && !inSerieAInRepair(row.delistedAt !== null, null)) raise('PLAYER_GONE_FROM_SERIE_A')
}
```

Il `row &&` non è difensivo per abitudine: un `playerId` che non esiste lo rifiuta già
l'invariante 7 in `assign`, prima di arrivare qui, e questa guardia non deve dare una seconda
risposta alla domanda di un'altra.

Gli import che questa funzione richiede in cima a `repair.ts`, da aggiungere a quelli che ci
sono: `inSerieAInRepair` da `@shared/domain`; `fantaTeam` e `player` da `../db/schema` (
`playerRelease` c'è già dal task degli svincoli); `and` da `drizzle-orm` se manca. Se il file
non ha ancora un `type Reader`, prendilo com'è scritto in `auction.ts:46` —
`type Reader = Pick<Db, 'select'>` — e non inventarne un altro.

```bash
npm run typecheck
```

---

- [ ] **Passo 7: le tre letture della finestra dentro `auction.ts`**

Prima gli import. In cima a `src/main/services/auction.ts`, i blocchi delle righe 4-28
diventano:

```ts
import {
  bidBounds,
  canStartAuction,
  canTransition,
  checkPurchase,
  freeSlots,
  frozen,
  maxBid,
  totalSlots,
  type ClassicRole,
  type RosterState,
  type Violation,
} from '@shared/domain'
import { DomainError, raise, violationMessage } from '@shared/errors'
import type { AuctionLogEntry, AuctionState, RepairWindow } from '@shared/types'
import type { Db } from '../db/client'
import { log } from './log'
import { requireBuyableInWindow, windowOf } from './repair'
import {
  auctionLog,
  fantaTeam,
  league,
  leagueSlot,
  player,
  playerRelease,
  purchase,
  serieATeam,
  target,
} from '../db/schema'
```

Poi le tre letture, in fondo alla sezione `/* ---- reading */`, subito dopo `rosterState`
(che finisce alla riga 100) e prima del docblock di `auctionState`:

```ts
/**
 * La finestra di riparazione **aperta** di questa annata, o `null`.
 *
 * `idx_repair_league` è UNIQUE su `league_id`, quindi la domanda ha sempre al più
 * una risposta e non serve nessun ordinamento — invariante 21.
 *
 * Una finestra `done` risponde `null`, e non è una scorciatoia: per questo file
 * una riparazione chiusa **non è una finestra**. L'annata è tornata una revisione
 * normale, il minimo è di nuovo quello dell'annata, cancellare e correggere si
 * può di nuovo, e le invarianti di merito tornano avvisi. Le domande che questo
 * file pone a una finestra hanno tutte la stessa risposta su una `done`, e
 * scrivere `phase !== 'done'` in ogni posto che la legge sarebbe una regola sola
 * scritta più volte: si cambia in uno di meno, e quello dimenticato continua a
 * rifiutare per un mese senza che niente fallisca.
 *
 * Chi ha bisogno della riga vera, `done` compresa — lo snapshot, l'export, la
 * schermata della riparazione — chiama `windowOf` di `repair.ts`, che è quello
 * che questa funzione avvolge.
 *
 * Letta dentro ogni transazione che scrive, e non passata dall'alto: fra il
 * momento in cui il renderer ha chiesto lo stato e quello in cui preme Invio la
 * finestra può essere stata chiusa da un altro gesto, e `ipcMain.handle` non
 * serializza le invoke.
 */
function openRepairWindowOf(on: Reader, leagueId: number): RepairWindow | null {
  const win = windowOf(on, leagueId)
  return win !== null && win.phase !== 'done' ? win : null
}

/**
 * Il minimo in vigore: quello della finestra finché la riparazione è aperta,
 * quello dell'annata altrimenti.
 *
 * Sono due numeri diversi di proposito. `league.min_bid` è congelato
 * dall'invariante 16 da `auction` in poi, e cambiarlo renderebbe illegali gli
 * acquisti di agosto — per giunta viaggia dentro lo snapshot, quindi due
 * fotografie della stessa annata con minimi diversi non sarebbero nemmeno
 * rappresentabili. Il minimo della riparazione vive sulla finestra e vale finché
 * la finestra vale.
 *
 * Tre chiamanti: `assign`, `updatePurchase` e `auctionState`. Il terzo è quello
 * che conta: senza, la board stamperebbe una puntata massima calcolata col minimo
 * dell'annata mentre il servizio rifiuta con quello della finestra.
 */
function bidMinimumOf(leagueMinBid: number, win: RepairWindow | null): number {
  return win?.minBid ?? leagueMinBid
}

/**
 * Quanto **questa** squadra aveva pagato il giocatore che sta ricomprando, o
 * `null` se non l'ha svincolato lei.
 *
 * La parola che conta è «questa»: chi svincola può ricomprarsi il suo giocatore,
 * ma paga la cifra intera; chiunque altro paga il minimo della finestra come per
 * ogni altro. `idx_release_player` è UNIQUE su `(window_id, player_id)`, quindi
 * il filtro sulla squadra non taglia fra più righe — decide se la riga che esiste
 * è la sua.
 *
 * Nessuna condizione sulla fase: `win` qui è già la finestra **aperta**, e la
 * regola su `done` sta una volta sola in `openRepairWindowOf`.
 */
function paidByThisTeam(
  on: Reader,
  win: RepairWindow | null,
  teamId: number,
  playerId: number,
): number | null {
  if (win === null) return null
  return (
    on
      .select({ pricePaid: playerRelease.pricePaid })
      .from(playerRelease)
      .where(
        and(
          eq(playerRelease.windowId, win.id),
          eq(playerRelease.playerId, playerId),
          eq(playerRelease.fantaTeamId, teamId),
        ),
      )
      .get()?.pricePaid ?? null
  )
}
```

Se il typecheck si lamenta che `windowOf` torna un oggetto con `phase: string` invece di
`RepairPhase`, il difetto è nello schema e non qui: la colonna va dichiarata
`text('phase', { enum: REPAIR_PHASES })` come fa `league.status` in `schema.ts`. Non metterci
un cast: un cast spegnerebbe l'unica cosa che distingue la colonna dell'app da una colonna di
testo qualunque.

---

- [ ] **Passo 8: `editablePhase` impara a leggere la finestra, e `severityOf` anche**

Sostituisci per intero il blocco delle due guardie in `auction.ts` — dal docblock di
`editablePhase` alla fine di `severityOf`, che su `main` sono le righe 294-321:

```ts
/** I tre gesti che scrivono su `purchase`, che la finestra tratta diversamente. */
type Writing = 'assign' | 'update' | 'delete'

/**
 * The two states in which purchases can be written, and which one is writing.
 *
 * Invariant 11 lives on the answer: during the auction the rules of merit
 * refuse, in revision they are computed and shown. Both callers need to know
 * *which* phase they are in anyway — the log column of document 1 §4 records it
 * — so the phase is the return value. Two separate answers to the same question
 * is how a purchase would end up refused by an auction and written into the
 * register as revision.
 *
 * Invariante 25, dalla Fase 10: dentro una finestra di riparazione aperta i tre
 * gesti non valgono più uguale, e questa funzione è dove la differenza sta una
 * volta sola.
 *
 * - **cancellare** è chiuso in tutte e due le fasi. Se `purchase.delete` restasse
 *   aperto restituirebbe il 100% dei crediti senza lasciare traccia, cioè due
 *   clic per aggirare la politica «metà» che la lega ha deciso — e `bidBounds`
 *   non troverebbe nessuno svincolo, quindi anche il pavimento del riacquisto
 *   tornerebbe al minimo. Due clic contro due regole.
 * - **comprare** è chiuso finché gli svincoli sono aperti, ed è il confine che
 *   `REPAIR_RELEASES_CLOSED` guarda dall'altro lato: là si svincola troppo tardi,
 *   qui si compra troppo presto.
 * - **correggere** non è deciso qui, perché dipende da *quale* acquisto: lo dice
 *   `requirePurchaseFromWindow`, dopo che il chiamante ha letto la riga.
 *
 * Una finestra `done` non vieta niente, e non ha bisogno di un ramo: per questo
 * file una riparazione chiusa è `null`, e l'annata è di nuovo una revisione.
 */
function editablePhase(
  row: LeagueRow,
  win: RepairWindow | null,
  doing: Writing,
): 'auction' | 'review' {
  if (frozen(row.status)) raise('LEAGUE_FROZEN')
  if (row.status !== 'auction' && row.status !== 'review') raise('AUCTION_NOT_OPEN')

  if (win !== null) {
    if (doing === 'delete') raise('PURCHASE_LOCKED_BY_REPAIR', { phase: win.phase })
    if (doing === 'assign' && win.phase === 'release') raise('REPAIR_BIDDING_NOT_OPEN')
  }

  return row.status
}

/**
 * L'altra metà dell'invariante 25: si corregge solo quello che è nato dentro la
 * finestra.
 *
 * La prova è sulla **sequenza** e non sul tempo, e non è un dettaglio:
 * `purchase.sequence` è l'ordine con cui gli acquisti sono stati scritti,
 * `repair_window.base_sequence` è quanto valeva il massimo all'apertura della
 * finestra, e fra i due numeri non c'è nessun orologio da sincronizzare.
 *
 * In fase `release` questo rifiuta **tutto**, ed è giusto: nessun acquisto può
 * essere nato in una finestra che non ha ancora aperto la sua asta. La regola è
 * una sola e vale in tutte e due le fasi.
 */
function requirePurchaseFromWindow(win: RepairWindow | null, sequence: number): void {
  if (win === null) return
  if (sequence <= win.baseSequence) raise('PURCHASE_FROM_BEFORE_REPAIR')
}

/**
 * Chi rifiuta e chi avvisa — invariante 11, e dalla Fase 10 l'invariante 31.
 *
 * In `bidding` le invarianti di merito tornano bloccanti: l'asta di riparazione
 * è un'asta, e una squadra che sfora il budget mentre compra non è una svista da
 * segnalare come in revisione, è un acquisto che non si può fare.
 *
 * Prende lo `status` e non la fase che `editablePhase` ritorna, e **non è una
 * seconda risposta alla stessa domanda**: quel valore di ritorno *è* `row.status`,
 * riga per riga. Serve così perché il lettore nuovo è `auctionState`, che non può
 * chiamare `editablePhase` — quella solleva, e leggere lo stato di una lega in
 * `setup` non è un rifiuto.
 *
 * Gli stati in cui non si scrive affatto rispondono `blocking`, che è la risposta
 * severa alla domanda di chi non dovrebbe nemmeno chiedere: un pannello che li
 * incontrasse mostrerebbe le violazioni invece di ingoiarle.
 */
function severityOf(
  status: LeagueRow['status'],
  win: RepairWindow | null,
): 'blocking' | 'advisory' {
  if (status === 'auction') return 'blocking'
  if (win !== null && win.phase === 'bidding') return 'blocking'
  return status === 'review' ? 'advisory' : 'blocking'
}
```

---

- [ ] **Passo 9: `assign` — la popolazione e il pavimento**

Tre modifiche dentro `assign` (`auction.ts:405-449` su `main`).

**La prima**, dove oggi c'è `const phase = editablePhase(row)`, subito sotto il commento
italiano che spiega perché l'assegnazione vale anche in revisione:

```ts
    const win = openRepairWindowOf(tx, input.leagueId)
    const phase = editablePhase(row, win, 'assign')
```

**La seconda**, subito dopo il controllo dell'invariante 7 e **prima** del docblock
dell'invariante 1:

```ts
    if (!chosen) raise('PLAYER_WRONG_SEASON', { season: row.seasonId })

    /**
     * Invariante 29, in mezzo alle due strutturali e non a caso.
     *
     * Dopo la 7 perché «non è più in Serie A» ha senso solo di un giocatore che
     * è di questo listone: su uno dell'anno scorso la frase giusta è l'altra.
     * Prima della 1 perché «è già di Gambe Grosse» risponde a una domanda che qui
     * non si pone — dentro la finestra chi è di qualcuno non è comprabile
     * comunque, e chi non c'è più in Serie A non lo è nemmeno se è libero.
     */
    requireBuyableInWindow(tx, win, input.leagueId, input.playerId)
```

**La terza**, dove il task del pavimento ha lasciato `bidBounds(row.minBid, null)` col
commento che dichiara il `null` provvisorio. Sostituisci quel commento e quelle due righe con:

```ts
    /**
     * Il pavimento e la riserva, separati — invariante 30.
     *
     * Sono due mestieri che il quarto parametro di `checkPurchase` faceva
     * insieme, ed è misurato che non coincidono: su una rosa con più di uno slot
     * libero il minimo decide anche il tetto, perché `maxBid` tiene da parte una
     * puntata minima per ogni slot che resta. A rosa vuota con 500 crediti, 24
     * passa con minimo 1 e diventa `EXCEEDS_MAX_BID {max: 0, keep: 576}` con
     * minimo 24. Un pavimento di riacquisto scritto al posto del minimo avrebbe
     * spostato in silenzio il tetto di ogni squadra del tavolo.
     *
     * `bidBounds` è la sola implementazione del pavimento, ed è la stessa che il
     * pannello chiama per spegnere il bottone prima dell'Invio.
     */
    const bid = bidBounds(
      bidMinimumOf(row.minBid, win),
      paidByThisTeam(tx, win, team.id, input.playerId),
    )
    const violations = checkPurchase(state, role, input.price, bid, severityOf(row.status, win))
```

Il resto di `assign` non cambia: `blocking`, `refuse`, l'insert, il log, il turno del draft.

---

- [ ] **Passo 10: `updatePurchase` — la stessa coppia, più l'acquisto di prima**

Prima `purchaseOf` (`auction.ts:609-625`) impara a rendere la sequenza, che è quello su cui
l'invariante 25 decide:

```ts
function purchaseOf(
  on: Reader,
  leagueId: number,
  purchaseId: number,
): { id: number; playerId: number; fantaTeamId: number; price: number; sequence: number } {
  const row = on
    .select({
      id: purchase.id,
      playerId: purchase.playerId,
      fantaTeamId: purchase.fantaTeamId,
      price: purchase.price,
      // La sequenza è quello che distingue un acquisto di gennaio da uno di
      // agosto — invariante 25, e la prova è `> base_sequence`, non una data.
      sequence: purchase.sequence,
    })
    .from(purchase)
    .where(and(eq(purchase.id, purchaseId), eq(purchase.leagueId, leagueId)))
    .get()
  if (!row) raise('PURCHASE_MISSING')
  return row
}
```

Poi dentro `updatePurchase`, le tre righe che aprono la transazione:

```ts
    const row = requireLeague(tx, input.leagueId)
    const win = openRepairWindowOf(tx, input.leagueId)
    const phase = editablePhase(row, win, 'update')
    const current = purchaseOf(tx, input.leagueId, input.purchaseId)
    requirePurchaseFromWindow(win, current.sequence)
```

Poi la guardia della popolazione, subito dopo l'invariante 7 e prima del docblock
dell'invariante 1 — con `playerId`, che qui può essere quello nuovo:

```ts
    if (!chosen) raise('PLAYER_WRONG_SEASON', { season: row.seasonId })

    // Invariante 29, come in `assign`: correggere un acquisto cambiandogli il
    // giocatore è comprarne uno, e passa dalla stessa porta.
    requireBuyableInWindow(tx, win, input.leagueId, playerId)
```

E la chiamata a `checkPurchase`, dove il task del pavimento ha lasciato il secondo `null`:

```ts
    // Invariante 30, come in `assign`. Il pavimento si calcola sulla squadra **di
    // destinazione** e sul giocatore di destinazione: spostare su un'altra
    // squadra un giocatore che io avevo svincolato non è un mio riacquisto, e il
    // pavimento non deve seguirlo.
    const bid = bidBounds(bidMinimumOf(row.minBid, win), paidByThisTeam(tx, win, team.id, playerId))
    const violations = checkPurchase(state, role, price, bid, severityOf(row.status, win))
```

---

- [ ] **Passo 11: `deletePurchase` — la porta che l'invariante 25 chiude**

Le tre righe che aprono la transazione:

```ts
    const row = requireLeague(tx, input.leagueId)
    const win = openRepairWindowOf(tx, input.leagueId)
    const phase = editablePhase(row, win, 'delete')
    const current = purchaseOf(tx, input.leagueId, input.purchaseId)
```

E basta: il rifiuto lo solleva `editablePhase`, che è dove sta scritto perché. Il docblock di
`deletePurchase` guadagna un capoverso in fondo, dopo quello che spiega perché il turno non si
tocca:

```
 * Dentro una finestra di riparazione aperta questo gesto non c'è — invariante 25.
 * Non è una restrizione di comodo: cancellare restituisce il prezzo intero e non
 * lascia nessuna riga, cioè fa a mano e meglio quello che lo svincolo fa a metà e
 * per iscritto.
```

```bash
npm run typecheck
```

Esito atteso: **rosso**, e su `auction.ts`. `severityOf` ha cambiato firma e `auctionState` la
chiama ancora con un argomento solo: è il Passo 12. Un typecheck verde qui vorrebbe dire che
`auctionState` non è mai stato toccato.

---

- [ ] **Passo 12: `auction.state` porta il minimo, la severità e la finestra**

**Prima il contratto**, perché è dove sta la trappola di questo passo.

In `src/shared/contracts.ts` i tre `z.enum` della riparazione non stanno tutti nello stesso posto,
e la differenza conta. **`REFUND_POLICY` e `REPAIR_PHASE` stanno già sopra `leagueSummary`**, dove
il task della finestra li ha messi perché `leagueSummary` li usa: lì devono restare, e spostarli più
in basso li porterebbe **sotto** il loro primo uso. L'unica che sta sotto `auctionState` è
**`RELEASE_REASON`**, che il task dello svincolo ha messo accanto allo schema `repairWindow`.

Verificalo prima di muovere qualcosa, invece di crederci:

```bash
grep -n "const REFUND_POLICY\|const REPAIR_PHASE\|const RELEASE_REASON\|const leagueSummary\|const auctionState\|the auction" src/shared/contracts.ts
```

Le tre costanti devono uscire **prima** della riga che le usa per prima. Un `const` di modulo usato
prima della sua dichiarazione non è un avviso: è un `ReferenceError` al primo `import` del file, e
il file lo importano il main, il preload e il renderer.

Sposta la **sola** `RELEASE_REASON`, col suo docblock, subito **sopra** il
banner `/* --------------------------------------------------------- the auction */`
(riga 645 su `main`), sotto un banner loro:

```ts
/* ---------------------- gli elenchi chiusi della riparazione, Fase 10 --- */

/**
 * Qui sopra e non accanto allo schema `repairWindow`, che sta trecento righe più
 * in basso: `auctionState` li usa, e in un modulo un `const` letto prima della
 * sua riga è un `ReferenceError` all'import — non un errore del compilatore. È
 * la ragione per cui questi tre stanno da soli, staccati dallo schema che li ha
 * portati.
 */
const REFUND_POLICY = z.enum(REFUND_POLICIES)
const REPAIR_PHASE = z.enum(REPAIR_PHASES)
const RELEASE_REASON = z.enum(RELEASE_REASONS)
```

Controlla che l'import in cima al file porti tutte e tre le costanti di `./domain`, e che
nessuna delle tre `z.enum` sia rimasta dov'era:

```bash
grep -n "REFUND_POLICIES\|REPAIR_PHASES\|RELEASE_REASONS" src/shared/contracts.ts
grep -c "const REFUND_POLICY = \|const REPAIR_PHASE = \|const RELEASE_REASON = " src/shared/contracts.ts
```

Esito atteso: la prima riga è l'`import … from './domain'`, poi le tre `z.enum`, e il
conteggio dice **3**. Se dice 6, hai copiato invece di spostare.

Poi, dentro `auctionState`, subito dopo la chiusura dell'oggetto `league` (`}),` alla riga 702
su `main`) e prima di `slots,`:

```ts
  /**
   * La puntata minima in vigore: quella della finestra di riparazione se ce n'è
   * una aperta, quella dell'annata altrimenti.
   *
   * Accanto a `league.minBid` e non al posto suo, perché sono due numeri diversi
   * e tutti e due veri: quello dell'annata è congelato dall'invariante 16 e
   * viaggia dentro lo snapshot, questo è la regola dell'asta che si sta giocando
   * adesso. Ogni schermata che giudica un prezzo — il pannello d'assegnazione, il
   * segnaposto del campo, le anomalie della revisione — legge questo.
   */
  bidMinimum: z.number().int(),
  /**
   * Se le invarianti di merito rifiutano o avvisano — invariante 31.
   *
   * Calcolata dal main una volta sola e spedita, invece di essere dedotta dallo
   * stato in ogni componente che ne ha bisogno. Nel main la stessa domanda è
   * un'unione chiusa e il typecheck parla quando nasce un caso nuovo; nel
   * renderer era un ternario su `status === 'review'` che **taceva** e cadeva su
   * `blocking`, e con l'asta di riparazione — che vive dentro `review` e rifiuta
   * come un'asta — sarebbe caduto dalla parte sbagliata senza che niente
   * fallisse.
   */
  severity: z.enum(['blocking', 'advisory']),
  /**
   * La finestra di riparazione **aperta**, con i suoi svincoli, o `null`.
   *
   * `null` anche quando la finestra esiste ed è `done`: a riparazione chiusa
   * l'annata è di nuovo una revisione normale, e una schermata che credesse il
   * contrario spegnerebbe bottoni che il servizio accetta.
   *
   * Tre campi e una lista, e ognuno risponde a una domanda che la schermata
   * dell'asta di gennaio non può porre a nessun altro: `phase` dice se si sta
   * ancora svincolando o si sta già comprando; `baseSequence` separa gli acquisti
   * di gennaio da quelli di agosto senza guardare nessun orologio; ogni riga di
   * `releases` porta il `pricePaid` **della squadra che ha svincolato**, che è
   * l'unico modo che il pannello ha di chiamare `bidBounds` col pavimento vero
   * invece che col minimo, e la `reason`, che è la metà dell'invariante 29 che il
   * listone non sa.
   *
   * `teamName` viaggia accanto a `fantaTeamId` perché la frase che l'utente legge
   * è «svincolato da Gambe Grosse per 47» e la lista delle squadre di questo
   * stesso oggetto non basta a comporla senza una ricerca a ogni riga.
   *
   * Non c'è il rimborso: chi lo mostra è la lavagna degli svincoli, che ha il suo
   * canale. Qui c'è quello che serve a giudicare un acquisto.
   */
  repair: z
    .object({
      id: z.number().int(),
      phase: REPAIR_PHASE,
      baseSequence: z.number().int(),
      releases: z.array(
        z.object({
          playerId: z.number().int(),
          fantaTeamId: z.number().int(),
          teamName: z.string(),
          pricePaid: z.number().int(),
          reason: RELEASE_REASON,
        }),
      ),
    })
    .nullable(),
```

`AuctionState` in `@shared/types` è derivato da `Output<'auction.state'>`: i tre campi
arrivano da soli, e ogni lettore che non li usa continua a compilare.

**Poi il servizio.** In `auctionState` (`auction.ts:111-246`), subito dopo
`const slots = slotsOf(on, leagueId)`:

```ts
  const win = openRepairWindowOf(on, leagueId)
  /**
   * Il minimo che tutta la schermata deve usare — invariante 30, seconda metà.
   *
   * Senza questo campo la board stamperebbe `30 · max 27` calcolando col minimo
   * dell'annata mentre il servizio rifiuta a 15. Da qui in avanti
   * `state.league.minBid` resta nel contratto perché *è* il minimo dell'annata e
   * il resoconto lo mostra, ma nessuno lo usa più per giudicare un prezzo.
   */
  const bidMinimum = bidMinimumOf(row.minBid, win)

  /**
   * Gli svincoli della finestra aperta, con la squadra che li ha fatti.
   *
   * Il join su `fanta_team` serve due volte: porta il nome, e tiene la lettura
   * dentro questa annata. Una riga per acquisto svincolato, quindi al più
   * quanti slot ha la rosa, e la schermata le ricalcola a ogni mutazione come
   * tutto il resto di questa risposta — è la stessa scelta che il docblock qui
   * sopra fa per le rose.
   */
  const released =
    win === null
      ? []
      : on
          .select({
            playerId: playerRelease.playerId,
            fantaTeamId: playerRelease.fantaTeamId,
            teamName: fantaTeam.name,
            pricePaid: playerRelease.pricePaid,
            reason: playerRelease.reason,
          })
          .from(playerRelease)
          .innerJoin(fantaTeam, eq(playerRelease.fantaTeamId, fantaTeam.id))
          .where(and(eq(playerRelease.windowId, win.id), eq(fantaTeam.leagueId, leagueId)))
          .orderBy(playerRelease.sequence)
          .all()
```

Poi la puntata massima della board, che deve tenere da parte la **stessa** riserva che il
servizio userà. Dove oggi c'è `maxBid: maxBid(state, row.minBid),`:

```ts
      maxBid: maxBid(state, bidMinimum),
```

E i tre campi nell'oggetto di risposta, subito dopo la chiusura dell'oggetto `league` e prima
di `slots,`:

```ts
    bidMinimum,
    severity: severityOf(row.status, win),
    repair:
      win === null
        ? null
        : {
            id: win.id,
            phase: win.phase,
            baseSequence: win.baseSequence,
            releases: released,
          },
    slots,
```

```bash
npm run typecheck
```

Esito atteso: verde sul main, e **rosso sul renderer** — `AssignPanel.tsx` chiama ancora
`checkPurchase` col ternario e `state.league.minBid`. È il Passo 14.

---

- [ ] **Passo 13: i due commenti che dicevano il falso**

`src/shared/contracts.ts`, il docblock di `playersByRole` dentro `seasonSummary` (righe 50-60
su `main`). L'ultima frase — «Delisted players are excluded — invariant 10 keeps them in the
table with a `delisted_at`, and nobody can buy one.» — diventa:

```
   * Delisted players are excluded, because the question this count answers is how
   * many players the listone still offers. It is *not* a rule about buying, and it
   * used to say it was: outside a repair window `assign` never looks at
   * `delisted_at` — measured, a player marked on the 5th of September was bought
   * on the 6th — and invariant 10 keeps him in the table precisely so that his
   * August purchase outlives him. The only place where being out of the listone
   * stops a purchase is invariant 29, inside the January repair window.
```

`src/main/ipc/handlers.ts`, il docblock di `dataset.list` (righe 163-169 su `main`). La frase
«Delisted players are left out — invariant 10 keeps them in the table and nobody can buy one.»
diventa:

```
     * Players per role and per season, in one grouped query rather than one per
     * season: the right-hand side of the first coherence check of document 2
     * §4.3. Delisted players are left out because they are no longer on offer,
     * which is what the check is comparing the slots against — not because they
     * cannot be bought. Whether they can is invariant 29, and only inside a repair
     * window; see the same note on `seasonSummary.playersByRole` in contracts.ts.
```

Poi verifica che la frase falsa non sopravviva da nessuna parte — e **leggi il risultato**
invece di contare le righe, perché un `grep` che trova *altro* si legge come conferma:

```bash
grep -rn "nobody can buy\|cannot be bought" src/ docs/
```

Esito atteso: le sole righe sono le due appena scritte, che dicono «not because they cannot be
bought». Nessun'altra occorrenza.

---

- [ ] **Passo 14: il renderer smette di decidere**

Quattro file, cinque letture. Tutte sostituiscono `state.league.minBid` con
`state.bidMinimum`, e una toglie un ternario.

**`AssignPanel.tsx`**, l'import della riga 8 — se il task del pavimento ci ha già messo
`bidBounds`, questa riga è già così:

```ts
import { bidBounds, checkPurchase, normalizeName, spelledOut, type ClassicRole } from '@shared/domain'
```

Poi sostituisci per intero il blocco delle righe 252-286 — i due docblock e la
`const violation` — con:

```tsx
  /**
   * The refusal the service would raise, computed before the Enter.
   *
   * The first blocking violation and not all of them, which is what `assign`
   * does — `violations.find((v) => v.blocking)` — so the sentence on screen is
   * the sentence that would come back. §7 gives credits and maximum bid separate
   * rows for a reason `checkPurchase` documents: printed together, the precise
   * one makes an eighty-credit problem look like a thirteen-credit one.
   */
  /**
   * La severità arriva dal main, e questo componente non la deduce più.
   *
   * Era `state.league.status === 'review' ? 'advisory' : 'blocking'`, che era
   * giusto finché in `review` non si giocava nessuna asta. L'asta di riparazione
   * vive dentro `review` e rifiuta come un'asta — invariante 31 — quindi quel
   * ternario sarebbe caduto su `advisory` proprio mentre il servizio rifiutava:
   * bottone acceso, Invio, rifiuto. E sarebbe caduto in silenzio, perché un
   * ternario non ha un caso in più da coprire e il typecheck non ha niente da
   * dire. Nel main la stessa domanda è un'unione chiusa che parla.
   *
   * Quello che resta vero e che il campo porta con sé: in revisione niente
   * blocca. `checkPurchase` in `advisory` non marca nessuna violazione come
   * `blocking`, la `find` qui sotto torna `null`, la frase rossa non compare e il
   * bottone resta acceso — che è quello che il §4.10 chiede, «mentre sposti un
   * giocatore da una squadra all'altra la seconda è per forza sforata per un
   * istante».
   *
   * Il pavimento invece è quello di lega e non quello di riacquisto: `null` come
   * secondo argomento vuol dire «questo pannello non sa se questa squadra aveva
   * svincolato questo giocatore». Il dato per saperlo viaggia — `auction.state`
   * porta `repair` con il prezzo pagato di ogni svincolo — ma tradurlo in una
   * mappa e passarlo qui è della vista che monta questo pannello in revisione,
   * non di questo file. Fino ad allora la cortesia dentro la finestra è
   * permissiva: il bottone resta acceso e il servizio risponde «Gambe Grosse lo
   * aveva pagato 47 crediti: per riprenderlo serve la stessa cifra». È la regola
   * 2 del CLAUDE.md nel verso che tollera — l'interfaccia spegne il bottone per
   * cortesia, il servizio è l'unico a decidere.
   */
  const violation =
    chosen && team && priceValue !== null
      ? checkPurchase(
          { credits: team.credits, filled: team.filled, slots: state.slots },
          chosen.roleClassic as ClassicRole,
          priceValue,
          bidBounds(state.bidMinimum, null),
          state.severity,
        ).find((v) => v.blocking) ?? null
      : null
```

Poi la riga 526, il segnaposto del campo prezzo:

```tsx
          placeholder={String(state.bidMinimum)}
```

**`Controls.tsx`**, riga 36:

```tsx
        state.bidMinimum,
```

**`ReviewView.tsx`**, righe 222 e 225 — la chiamata e la dipendenza del `useMemo`, che vanno
cambiate insieme o l'elenco delle anomalie si ricalcola col numero vecchio:

```tsx
        rosterAnomalies(
          { credits: t.credits, filled: t.filled, slots: state.slots },
          state.bidMinimum,
        ).map((a) => `${t.name} · ${anomalyMessage(a)}`),
      ),
    [state.teams, state.slots, state.bidMinimum],
```

La completabilità si misura sul minimo che vale **adesso**: con la finestra aperta a minimo 5,
una squadra con 4 crediti e uno slot libero non è a posto, e con `league.minBid` il pannello
direbbe di sì mentre il servizio dice di no.

Infine la sonda, che qui è netta perché cerca il **percorso** e non il nome:

```bash
grep -rn "state.league.minBid" src/renderer/src
grep -rn "state.bidMinimum" src/renderer/src
```

Esito atteso: la prima **nessuna riga**; la seconda cinque, nei quattro file di questo passo.
Le occorrenze di `league.minBid` che restano — `PlayersView.tsx:342`, `LeagueView.tsx:154` e
`:280`, e il wizard — sono legittime e vengono da `league.get`, non da `auction.state`: lì
`minBid` è la **regola dell'annata** che si sta impostando, non un prezzo da giudicare.

---

- [ ] **Passo 15: il typecheck e i test**

```bash
npm run typecheck && npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
```

Attese: typecheck pulito; i test verdi a **N+2**, cioè i due `it` del Passo 2 e nient'altro.
Un totale più basso di N non è una prova in meno: è un file che non compila e che Vitest ha
buttato via.

```bash
npm test -- src/main/ipc/coverage.test.ts 2>&1 | grep -E '^ *Tests '
```

Deve dire **C**, identico al Passo 1: questo task non aggiunge nessun canale. E deve essere
verde da sola — se si lamenta, è perché la catena
`coverage.test.ts → handlers.ts → auction.ts → repair.ts` ha tirato dentro `electron` o
`better-sqlite3`, e allora il difetto è un import nuovo in `repair.ts`, non il test.

---

- [ ] **Passo 16: l'harness, e poi lo stesso harness col codice rotto**

I test girano su Node e non possono toccare il database: quello che questo task può sbagliare
vive tutto dentro una transazione. Copia il modello:

```bash
SCRATCH=/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/2772f9bb-2d4b-4d3c-a8b7-d5e7ca4208da/scratchpad
cp .claude/skills/prova-servizio/harness.ts "$SCRATCH/riparazione.ts"
```

Scrivi in fondo, al posto delle righe segnaposto (togli i `void P` e compagni, che servono
solo a far compilare il modello vuoto):

```ts
import { createLeague } from '/home/edoardocicognani/Code/fanta-help/src/main/services/league'
import {
  assign,
  auctionState,
  closeAuction,
  deletePurchase,
  startAuction,
  updatePurchase,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/auction'
// Importato anche se non lo chiamo direttamente: `auction.ts` importa da
// `repair.ts`, e se `repair.ts` importasse a sua volta da `auction.ts` il ciclo
// si romperebbe qui, all'esecuzione, e non al typecheck.
import { requireBuyableInWindow } from '/home/edoardocicognani/Code/fanta-help/src/main/services/repair'
void requireBuyableInWindow

const SLOTS = { P: 1, D: 2, C: 1, A: 2 }

const lega = createLeague(
  {
    name: 'Riparazione',
    seasonId: '2026-27',
    mode: 'classic',
    auctionFormat: 'call',
    budget: 500,
    minBid: 1,
    slots: SLOTS,
    teams: [
      { name: 'Gambe Grosse', manager: null, color: null, isMine: true },
      { name: 'Notte Fonda', manager: null, color: null, isMine: false },
    ],
  },
  db,
)

const squadre = conn
  .prepare('select id, name from fanta_team where league_id = ? order by order_index')
  .all(lega.id) as any[]
const MIA = squadre[0].id
const ALTRA = squadre[1].id

// Cinque giocatori: servono anche quelli liberi su cui provare la popolazione,
// non solo quello svincolato.
const BOMBER = player('2026-27', 1, 'Bomber', 'A')
const LIBERO = player('2026-27', 1, 'Libero', 'A')
const SPARITO = player('2026-27', 1, 'Sparito', 'A')
const TORNATO = player('2026-27', 1, 'Tornato', 'D')
const DIFENSORE = player('2026-27', 1, 'Difensore', 'D')

startAuction({ leagueId: lega.id }, db, ME)
assign({ leagueId: lega.id, playerId: BOMBER, fantaTeamId: MIA, price: 47 }, db, ME)
assign({ leagueId: lega.id, playerId: DIFENSORE, fantaTeamId: MIA, price: 30 }, db, ME)
closeAuction({ leagueId: lega.id }, db, ME)

/* --------------------------------------------------- la finestra a mano */
// Scritta con SQL e non con `repair.open`, che pretende una versione
// cristallizzata: qui la finestra è il fissato, non la cosa da provare, e i suoi
// timbri devono soddisfare il CHECK `repair_window_phase_times`.
function apriFinestra(fase: 'release' | 'bidding' | 'done', minBid: number): number {
  const seq = (
    conn
      .prepare('select coalesce(max(sequence),0) as n from purchase where league_id = ?')
      .get(lega.id) as any
  ).n
  const now = Date.now()
  conn
    .prepare(
      `insert into repair_window (uuid, league_id, phase, opened_from, base_version, base_sequence,
         min_bid, refund_still_in_serie_a, refund_gone_from_serie_a, opened_at, releases_closed_at, closed_at)
       values (?,?,?,'review',1,?,?,'all','half',?,?,?)`,
    )
    .run(
      'w-1',
      lega.id,
      fase,
      seq,
      minBid,
      now,
      fase === 'release' ? null : now,
      fase === 'done' ? now : null,
    )
  return (conn.prepare('select id from repair_window where league_id = ?').get(lega.id) as any).id
}

/** Fase e timbri nello stesso UPDATE: il CHECK è immediato, non differibile. */
function fase(windowId: number, nuova: 'release' | 'bidding' | 'done'): void {
  const now = Date.now()
  conn
    .prepare('update repair_window set phase = ?, releases_closed_at = ?, closed_at = ? where id = ?')
    .run(nuova, nuova === 'release' ? null : now, nuova === 'done' ? now : null, windowId)
}

/** Quello che fa `repair.release`: congela la riga e cancella l'acquisto. */
function svincola(windowId: number, playerId: number, reason: string): void {
  const p = conn
    .prepare(
      'select id, uuid, fanta_team_id, price, slot_role, sequence, created_at from purchase where league_id = ? and player_id = ?',
    )
    .get(lega.id, playerId) as any
  conn
    .prepare(
      `insert into player_release (uuid, window_id, fanta_team_id, player_id, purchase_uuid,
         price_paid, refund, slot_role, reason, sequence, bought_at, created_at)
       values (?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      `r-${playerId}`,
      windowId,
      p.fanta_team_id,
      playerId,
      p.uuid,
      p.price,
      Math.round(p.price / 2),
      p.slot_role,
      reason,
      p.sequence,
      p.created_at,
      Date.now(),
    )
  conn.prepare('delete from purchase where id = ?').run(p.id)
}

const W = apriFinestra('bidding', 15)
svincola(W, BOMBER, 'still_in_serie_a')
// Il caso che smonta la trappola: uscito dal listone, ma l'utente ha confermato
// che in Serie A c'è ancora. La conferma vince, e deve restare comprabile.
conn.prepare('update player set delisted_at = ? where id = ?').run(Date.now(), TORNATO)
conn
  .prepare(
    `insert into player_release (uuid, window_id, fanta_team_id, player_id, purchase_uuid,
       price_paid, refund, slot_role, reason, sequence, bought_at, created_at)
     values ('r-tornato',?,?,?,'p-finto',0,0,'D','still_in_serie_a',0,1,1)`,
  )
  .run(W, ALTRA, TORNATO)
// E il caso opposto: nel listone c'è ancora, ma l'utente ha confermato che se
// n'è andato.
conn
  .prepare(
    `insert into player_release (uuid, window_id, fanta_team_id, player_id, purchase_uuid,
       price_paid, refund, slot_role, reason, sequence, bought_at, created_at)
     values ('r-sparito',?,?,?,'p-finto2',0,0,'A','gone_from_serie_a',0,1,1)`,
  )
  .run(W, ALTRA, SPARITO)

/* ------------------------------------------------------------- le prove */

const stato = auctionState(db, lega.id) as any
console.log(`bidMinimum: ${stato.bidMinimum}   <- deve essere 15`)
console.log(`severity:   ${stato.severity}     <- deve essere blocking`)
console.log(`max della mia: ${stato.teams[0].maxBid}   <- calcolato con la riserva 15`)
console.log(`repair.phase: ${stato.repair?.phase}  baseSequence: ${stato.repair?.baseSequence}`)
console.log(
  'repair.releases: ' +
    JSON.stringify(
      stato.repair?.releases.map((r: any) => `${r.playerId}/${r.teamName}/${r.pricePaid}/${r.reason}`),
    ),
)

// Invariante 30, i due versi della coppia.
prova('chi lo aveva svincolato lo ricompra sotto la cifra intera', () =>
  assign({ leagueId: lega.id, playerId: BOMBER, fantaTeamId: MIA, price: 20 }, db, ME),
)
prova('e sotto il minimo di lega dà comunque la frase del riacquisto', () =>
  assign({ leagueId: lega.id, playerId: BOMBER, fantaTeamId: MIA, price: 3 }, db, ME),
)
prova(
  'un altro lo prende al minimo della finestra',
  () =>
    assign({ leagueId: lega.id, playerId: BOMBER, fantaTeamId: ALTRA, price: 15 }, db, ME).teams[1]
      .roster.length,
)
prova('ma non sotto: è il minimo della finestra, non quello dell’annata', () =>
  assign({ leagueId: lega.id, playerId: LIBERO, fantaTeamId: ALTRA, price: 14 }, db, ME),
)

// Invariante 31: in bidding le invarianti di merito tornano bloccanti.
prova('sforare il budget in bidding è un rifiuto, non un avviso', () =>
  assign({ leagueId: lega.id, playerId: LIBERO, fantaTeamId: ALTRA, price: 600 }, db, ME),
)

// Invariante 29, nei due versi che la trappola richiede.
prova('confermato «non c’è più»: rifiutato anche se nel listone c’è', () =>
  assign({ leagueId: lega.id, playerId: SPARITO, fantaTeamId: ALTRA, price: 20 }, db, ME),
)
prova(
  'confermato «resta in Serie A»: comprabile anche se delistato',
  () =>
    assign({ leagueId: lega.id, playerId: TORNATO, fantaTeamId: ALTRA, price: 20 }, db, ME).teams[1]
      .roster.length,
)
conn.prepare('update player set delisted_at = ? where id = ?').run(Date.now(), LIBERO)
prova('delistato e mai svincolato da nessuno: rifiutato dal listone', () =>
  assign({ leagueId: lega.id, playerId: LIBERO, fantaTeamId: MIA, price: 20 }, db, ME),
)

// Invariante 25.
const vecchio = (conn.prepare('select id from purchase where player_id = ?').get(DIFENSORE) as any).id
const nuovo = (conn.prepare('select id from purchase where player_id = ?').get(BOMBER) as any).id
prova('cancellare durante l’asta di riparazione', () =>
  deletePurchase({ leagueId: lega.id, purchaseId: vecchio }, db, ME),
)
prova('correggere un acquisto di agosto', () =>
  updatePurchase({ leagueId: lega.id, purchaseId: vecchio, price: 31 }, db, ME),
)
prova(
  'correggere un acquisto nato nella finestra',
  () =>
    updatePurchase({ leagueId: lega.id, purchaseId: nuovo, price: 16 }, db, ME).teams[1].roster[0]
      .price,
)

fase(W, 'release')
prova('comprare mentre gli svincoli sono ancora aperti', () =>
  assign({ leagueId: lega.id, playerId: SPARITO, fantaTeamId: MIA, price: 20 }, db, ME),
)
prova('cancellare mentre gli svincoli sono aperti — l’altro ramo della frase', () =>
  deletePurchase({ leagueId: lega.id, purchaseId: vecchio }, db, ME),
)

fase(W, 'done')
const chiusa = auctionState(db, lega.id) as any
console.log(
  `a riparazione chiusa — bidMinimum: ${chiusa.bidMinimum} (1), severity: ${chiusa.severity} (advisory), repair: ${chiusa.repair} (null)`,
)
prova('a riparazione chiusa si cancella di nuovo', () => {
  deletePurchase({ leagueId: lega.id, purchaseId: vecchio }, db, ME)
  return 'cancellato'
})
```

Lancia:

```bash
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/riparazione.ts"
```

Attese, riga per riga:

- `bidMinimum: 15`, `severity: blocking`, `repair.phase: bidding`;
- `repair.releases` con **tre** righe, e la prima è `<BOMBER>/Gambe Grosse/47/still_in_serie_a`
  — il nome della squadra e il prezzo pagato sono la cosa che questo campo esiste per portare;
- il riacquisto a 20 e a 3 rifiutati **tutti e due** con `BELOW_REPURCHASE_FLOOR` e la frase
  «Gambe Grosse lo aveva pagato 47 crediti: per riprenderlo serve la stessa cifra» — mai
  `BELOW_MIN_BID`, che sarebbe due minimi in gara sullo stesso rifiuto;
- l'altra squadra che lo prende a 15, e respinta a 14 con `BELOW_MIN_BID` «La puntata minima è
  15»;
- il rifiuto a 600 con `INSUFFICIENT_CREDITS` **bloccante**: in revisione senza finestra quello
  sarebbe passato;
- `PLAYER_GONE_FROM_SERIE_A` sul confermato «non c'è più» e sul delistato mai svincolato, e
  **acquisto riuscito** sul delistato che l'utente ha confermato in Serie A;
- `PURCHASE_LOCKED_BY_REPAIR` con le **due frasi diverse** nelle due fasi;
- `PURCHASE_FROM_BEFORE_REPAIR` sull'acquisto di agosto, e correzione riuscita a `16` su quello
  di gennaio;
- in fase `release`, `REPAIR_BIDDING_NOT_OPEN` sull'acquisto — e non
  `PLAYER_GONE_FROM_SERIE_A`, perché `editablePhase` viene prima: se esce l'altro codice,
  l'ordine dei controlli dentro `assign` è sbagliato;
- alla fine `bidMinimum: 1`, `severity: advisory`, `repair: null`, e la cancellazione riuscita.

**Poi il verso rotto, che è quello che vale.** Un harness eseguito in un verso solo stampa i
numeri giusti anche col codice rotto. Qui ci sono quattro cose indipendenti da rompere, e ogni
volta si rilancia, si legge, si rimette, e si rilancia una terza volta per vedere che l'uscita
torni quella di partenza:

1. Commenta la riga `requireBuyableInWindow(tx, win, input.leagueId, input.playerId)` dentro
   `assign`. Le due righe `PLAYER_GONE_FROM_SERIE_A` devono diventare **acquisti riusciti**. Se
   restano rifiuti, sta rifiutando qualcos'altro — quasi certamente gli slot pieni: cambia il
   giocatore, non la conclusione.
2. Sostituisci `paidByThisTeam(tx, win, team.id, input.playerId)` con `null` dentro `assign`.
   Il riacquisto a 20 deve **passare**. Se resta rifiutato, il pavimento non è quello che credi.
3. Nel corpo di `bidMinimumOf`, torna `leagueMinBid` sempre. La prova «respinto a 14» deve
   passare, e `bidMinimum` deve stampare 1 invece di 15 — **due** cambiamenti, e se ne vedi uno
   solo il campo del contratto e la guardia del servizio non stanno leggendo la stessa cosa.
4. Nel corpo di `severityOf`, torna `'advisory'` sempre. Il rifiuto a 600 deve diventare un
   acquisto riuscito, e da lì in poi l'uscita cambia: è il segno che l'invariante 31 non è
   decorativa.

---

- [ ] **Passo 17: il commit, in due comandi**

Se il permesso viene negato su una delle due chiamate, **non è stato eseguito niente**: guarda
`git status` prima di riprovare, o il commit successivo prende un indice vecchio.

```bash
git add src/shared/domain.ts src/shared/domain.test.ts src/shared/errors.ts src/shared/contracts.ts src/main/services/auction.ts src/main/services/repair.ts src/main/ipc/handlers.ts src/renderer/src/features/auction/AssignPanel.tsx src/renderer/src/features/review/Controls.tsx src/renderer/src/features/review/ReviewView.tsx
```

```bash
git commit -m "$(cat <<'EOF'
A gennaio non si compra chi non è più in Serie A, e chi svincola lo ricompra a prezzo pieno

Il divieto non esisteva: assign non ha mai guardato delisted_at, e sul database
di sviluppo un giocatore marcato il 5 settembre è stato comprato il 6. I commenti
di contracts.ts e handlers.ts dicevano il contrario — «nobody can buy one» — e
adesso dicono quello che il codice fa: quel conteggio risponde a quanti giocatori
il listone offre ancora, e il divieto è l'invariante 29, dentro la finestra.

E «in Serie A» è la ragione confermata dove esiste, non delisted_at. La conferma
di chi svincola deve spostare la disponibilità e non solo i crediti: senza, un
giocatore confermato «non c'è più» resterebbe comprabile con un listone in
ritardo, e uno confermato «c'è ancora» sparirebbe perché il listone lo ha già
tolto. La regola sta in inSerieAInRepair, che è pura e ha una definizione sola:
il servizio che rifiuta la chiama, e la chiamerà il pannello che filtra la lista.

Il pavimento è bidBounds e nient'altro: assign e updatePurchase leggono
price_paid dalla riga di svincolo di quella squadra, quindi chi svincola può
riprendersi il suo giocatore ma paga la cifra intera, mentre chiunque altro paga
il minimo della finestra. Pavimento e riserva viaggiano separati perché non sono
lo stesso numero: il quarto parametro di ieri decideva anche il tetto, misurato.

auction.state porta bidMinimum, severity e repair. Senza il primo la board
stamperebbe un massimo calcolato col minimo dell'annata mentre il servizio
rifiuta con quello della finestra; senza il secondo il ternario del pannello
cadrebbe su advisory proprio mentre l'asta di riparazione rifiuta, e cadrebbe in
silenzio, perché un ternario non ha un caso in più da coprire; senza il terzo la
schermata di gennaio non avrebbe nessun modo di sapere chi ha svincolato chi e
per quanto, che è la sola informazione da cui nasce il pavimento del riacquisto.

Per questo file una finestra done è una finestra che non c'è: la regola sta una
volta sola in openRepairWindowOf, invece che in cinque guardie che si aggiornano
in quattro.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 10: L'annulla torna vivo a gennaio, e solo su quello che gennaio ha comprato

L'invariante 35, e sono tre posti che oggi dicono tutti la stessa cosa sbagliata.
Il servizio rifiuta (`undo` passa da `requireOpenAuction`, che vuole
`status === 'auction'`), la scorciatoia non è montata (il gestore di tastiera vive
in `AuctionView.tsx:375`, e `AuctionView` sta sulla rotta `/lega/:id/asta`, che in
revisione nessuno visita), e un commento della revisione dichiara per esteso che
un annulla lì non c'è (`Row.tsx:280-283`). Toccarne due su tre lascia un tasto che
funziona e un testo che promette il contrario, o un testo giusto sopra un tasto
morto.

E c'è una quarta cosa, che non è in nessuno dei tre posti e senza la quale le
altre tre sono corrette e inutili: **il filtro dell'invariante 35 è
`gt(purchase.sequence, window.baseSequence)`, e la sequenza che `assign` assegna
oggi non è garantita stare sopra quella base.** Il Passo 6 è quello.

---

**Files:**

- Modify: `src/shared/errors.ts` — una voce accanto a `NOTHING_TO_UNDO` (oggi alla riga 353), **solo se non c'è già**
- Modify: `src/main/services/auction.ts` — gli import (riga 2 e 3-15 e 20-29), un lettore e una guardia nuovi accanto a `requireOpenAuction` (`:294-297`), il corpo di `undo` (`:520-577`) e la sola riga della sequenza dentro `assign` (`:451-456`)
- Modify: `src/renderer/src/features/review/ReviewView.tsx` — gli import (`:1` e `:1-27`), il docblock del modulo (`:29-45`), `absorb` (`:229-233`) e un blocco nuovo dopo `add` (`:255-264`)
- Modify: `src/renderer/src/features/review/Row.tsx:280-283` — il commento che dichiara il contrario
- Modify: `docs/02-flussi-e-schermate.md:454` e `:469` — la portata di `Ctrl/Cmd+Z`
- Test: **nessun file nuovo.** Il guardrail del `CLAUDE.md` tiene il database fuori da Vitest e qui non c'è nessuna aritmetica nuova da isolare in `domain.ts`: la decisione è «quale riga è l'ultima» dentro una transazione. La verifica è `npm run typecheck`, `npm test` in regressione, e l'harness del Passo 8 eseguito **nei due versi**.

*(I numeri di riga sono quelli di `main` prima di questa fase. I task che ti precedono hanno già
allungato alcuni di questi file: ancorati al **contenuto** citato, non alla riga, e se non combacia
cerca la stringa invece di contare.)*

**Interfaces:**

*Consumes*

- Dallo schema Drizzle: `repairWindow` da `../db/schema`, con le colonne `id`, `leagueId`, `phase`, `baseSequence`. `idx_repair_league` è UNIQUE su `league_id`, quindi una `.get()` è la risposta intera e non la prima di molte.
- Da `@shared/domain`: `type RepairPhase`, cioè `'release' | 'bidding' | 'done'`.
- Da `@shared/errors`: `raise`, già importata qui, e il codice `NOTHING_TO_UNDO_IN_REPAIR` — che questo task scrive se nessun altro l'ha ancora scritto (Passo 1 e 2).
- Dal contratto: `'repair.get'`, in `{ leagueId: number }`, out `RepairWindow | null`. È l'unico canale `repair.*` che questo task chiama.
- Da `@/lib/keys`: `isMod(e: { ctrlKey: boolean; metaKey: boolean }): boolean` e `isTypingTarget(target: EventTarget | null): boolean`, quest'ultima solo dentro `hasTypedText` — il Passo 9 dice perché.

*Produces*

- `repairWindowOf(on: Reader, leagueId: number): { id: number; phase: RepairPhase; baseSequence: number } | null` in `src/main/services/auction.ts`, privato al modulo. È il lettore che serve a `undo` e ad `assign`, e se il task dell'invariante 25 — quello che insegna a `editablePhase` a leggere la finestra — ne ha già scritto uno, **quello vale e questo non si duplica**: vedi il Passo 3.
- `requireUndoable(on: Reader, row: LeagueRow): { id, phase, baseSequence } | null` in `src/main/services/auction.ts`, privato al modulo. Torna la finestra quando l'annulla è quello di gennaio, `null` quando è quello dell'asta vera. `requireOpenAuction` **resta**, con `setTurn` come unico chiamante.
- In `errors.ts`: `NOTHING_TO_UNDO_IN_REPAIR`, senza parametri.
- Nel renderer: `ReviewView` guadagna una query su `['repair.get', leagueId]` e il primo `window.addEventListener('keydown')` della revisione. Chi aggiunge un'altra scorciatoia lì la aggancia a quell'ascoltatore invece di aprirne un secondo.
- **E qualcuno arriva davvero dopo, sullo stesso componente: il task dell'asta di riparazione**, quello che rende il gesto 8 della spec, chiude la finestra col gesto 9 e riallinea i documenti. Monta `AssignPanel` dentro lo stesso `Table` e legge la finestra per sapere chi si può comprare, quindi eredita quattro cose da qui e non deve riscriverne nessuna: il nome **`repair` in quello scope è di questo task** — la query qui sopra — e il contesto che quel task costruisce per il pannello si chiama `repairContext`; `absorb` e `undo` sono `useCallback` **da qui**, e `undo` fa `setRefusalToken` nel `catch`, che è il rimedio alla trappola del «campo che consegna al blur»; l'ascoltatore di `keydown` è **uno solo**, e quel task lo verifica con un `grep -c` invece di aprirne un altro — due ascoltatori sullo stesso tasto farebbero due `auction.undo` per una pressione, il secondo rifiutato.
- **Anche la riga `Ctrl/Cmd+Z` dei due elenchi è di questo task**, in tutti e due i versi: il Passo 12 riscrive la colonna «Dove» del §6 di `docs/02` e decide, per iscritto, che `SHORTCUTS` in `Reference.tsx` resta identica. Il task dell'asta di riparazione le **guarda** e non le tocca — è la lista chiusa cercata dai due lati, e il modo di sbagliarla è che due task la scrivano ognuno per conto suo.

*Non* consuma, e va detto perché non è un'omissione:

- **`repair.board`.** L'annulla vive in fase `bidding`, dove la schermata degli svincoli non è a schermo: la board è un gesto della fase `release`, e i suoi `credits` non hanno nessun lettore mentre l'asta di riparazione compra. Nessuna invalidazione di cache da fare, e inventarne la chiave sarebbe indovinare quella di un altro task.
- **`repair.ts` e le sue guardie** (`requireReleasePhase`, `requireBuyableInWindow`). L'annulla non compra e non svincola: toglie una riga che una di quelle guardie aveva già lasciato passare.
- **`callRound` e `CallOrder`.** Vedi la nota del Passo 13: c'è una ragione misurata per non toccarli, e la ragione ovvia è rovesciata.

---

- [ ] **Passo 1: guarda cosa i task precedenti hanno già lasciato, e cosa no**

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -n "export const repairWindow" src/main/db/schema.ts
grep -n "REPAIR_PHASES\|export type RepairPhase" src/shared/domain.ts
grep -n "'repair.get'" src/shared/contracts.ts src/main/ipc/handlers.ts
grep -n "NOTHING_TO_UNDO_IN_REPAIR" src/shared/errors.ts
grep -n "function repairWindowOf\|repairWindow" src/main/services/auction.ts
```

Le prime tre devono uscire: sono lo schema, i tipi puri e il canale, e li hanno
scritti i task prima di questo. **Il silenzio di un `grep` non prova un'assenza**
— se una manca, apri il file nel punto dove dovrebbe stare prima di concludere
che il task precedente non l'ha fatta: `schema.ts` in fondo, `domain.ts` accanto a
`LEAGUE_TRANSITIONS`, `contracts.ts` accanto agli altri `repair.*`.

Le ultime due dicono **cosa devi scrivere tu**, e la risposta cambia i passi 2 e
3:

- Se `NOTHING_TO_UNDO_IN_REPAIR` **non** esce, la scrive il Passo 2. Se esce, il
  Passo 2 diventa una rilettura: controlla solo che la frase sia quella, e non
  aggiungerne una seconda — una chiave ripetuta in un `object literal` è
  `ts(1117)`, non un silenzio.
- Se `repairWindowOf` **non** esce, lo scrive il Passo 3. Se esce, il Passo 3
  diventa «controlla che quel lettore selezioni anche `baseSequence`», e se non lo
  fa aggiungila alla sua `select` invece di scrivere un secondo lettore.

Poi prendi il numero da cui parti, che serve al Passo 7:

```bash
npm test 2>&1 | tail -5
```

Segnati il totale. Alla fine del task dev'essere **lo stesso**: questo task non
aggiunge né toglie test, e un totale che cala è un file che non compila — non
test che passano.

- [ ] **Passo 2: la frase del rifiuto, accanto alla sua gemella**

In `src/shared/errors.ts`, subito dopo `NOTHING_TO_UNDO` (oggi alla riga 353,
dentro il blocco `/* l'asta — T13, invarianti 8 e 13 */`). Ancorati al testo e non
al numero.

```ts
  NOTHING_TO_UNDO: () => 'Non c’è niente da annullare.',
  /**
   * L'altra metà, dall'invariante 35: dentro la finestra `Ctrl/Cmd+Z` esiste, e
   * arriva **solo** fino al confine della riparazione.
   *
   * Due codici e non uno con due rami, perché non sono lo stesso fatto. Il primo
   * dice che il registro è vuoto; questo dice che il registro ha delle righe e
   * che nessuna è tua da annullare — e la seconda metà della frase è la sola
   * cosa utile da dire a chi ha appena premuto il tasto, perché è quella che
   * gli dice dove sono finiti gli acquisti che vede a schermo.
   */
  NOTHING_TO_UNDO_IN_REPAIR: () =>
    'Non c’è nessun acquisto della riparazione da annullare: quelli di prima si correggono a riparazione chiusa.',
```

L'apostrofo è quello tipografico `’`, come tutto il file. E niente numeri dentro:
non c'è niente da contare, quindi non c'è nessun ramo singolare da sbagliare.

- [ ] **Passo 3: il lettore della finestra, dentro `auction.ts`**

Prima gli import. In `src/main/services/auction.ts` sostituisci la riga 2 con:

```ts
import { and, desc, eq, gt, ne, sql } from 'drizzle-orm'
```

Nel blocco `from '@shared/domain'` (righe 3-15) aggiungi `type RepairPhase` in
ordine alfabetico, cioè fra `maxBid` e `totalSlots`:

```ts
import {
  canStartAuction,
  canTransition,
  checkPurchase,
  freeSlots,
  frozen,
  maxBid,
  totalSlots,
  type ClassicRole,
  type RepairPhase,
  type RosterState,
  type Violation,
} from '@shared/domain'
```

E nel blocco `from '../db/schema'` (righe 20-29) aggiungi `repairWindow`, sempre
in ordine alfabetico, fra `purchase` e `serieATeam`:

```ts
import {
  auctionLog,
  fantaTeam,
  league,
  leagueSlot,
  player,
  purchase,
  repairWindow,
  serieATeam,
  target,
} from '../db/schema'
```

Poi il lettore. Va subito **sopra** `requireOpenAuction` (oggi righe 294-297),
dentro la sezione `/* --------------------------------------------------------------- guards */`:

```ts
/**
 * La finestra di riparazione di questa annata, o `null`.
 *
 * Tre colonne e non la riga intera, e non è avarizia: qui servono la fase, per
 * sapere se gennaio è aperto, e la sequenza di base, che è il confine fra quello
 * che ha comprato l'asta di settembre e quello che ha comprato la riparazione.
 * Il resto — le due politiche di rimborso, il minimo della finestra, i tre
 * timbri — è affare di `repair.ts`, e leggerlo anche da qui darebbe un secondo
 * posto da cui rispondere alle stesse domande.
 *
 * `idx_repair_league` è UNIQUE su `league_id`, quindi `.get()` è la risposta
 * intera e non la prima di molte: un'annata ha al più una finestra, ed è
 * l'invariante 21.
 */
function repairWindowOf(
  on: Reader,
  leagueId: number,
): { id: number; phase: RepairPhase; baseSequence: number } | null {
  const row = on
    .select({
      id: repairWindow.id,
      phase: repairWindow.phase,
      baseSequence: repairWindow.baseSequence,
    })
    .from(repairWindow)
    .where(eq(repairWindow.leagueId, leagueId))
    .get()
  return row === undefined ? null : { ...row, phase: row.phase as RepairPhase }
}
```

**Se il Passo 1 ha già trovato un `repairWindowOf`**, non scriverlo: apri quello e
guarda che la sua `select` porti `baseSequence`. Se non ce l'ha, aggiungila lì —
una seconda funzione che legge la stessa riga è esattamente il modo in cui due
metà di questo task finirebbero per rispondere a due finestre diverse.

- [ ] **Passo 4: la guardia, che torna la finestra invece di un booleano**

Sempre in `auction.ts`, subito **sotto** `requireOpenAuction`, che resta dov'è e
non si tocca. Aggiorna però il suo docblock, che oggi nomina due chiamanti e sta
per averne uno:

```ts
/** Un'asta aperta è quello che passare il turno presuppone. */
function requireOpenAuction(row: LeagueRow): void {
  if (frozen(row.status)) raise('LEAGUE_FROZEN')
  if (row.status !== 'auction') raise('AUCTION_NOT_OPEN')
}

/**
 * Chi può annullare, e su cosa. Invariante 35.
 *
 * Fino alla Fase 10 l'annulla passava da `requireOpenAuction` insieme al turno,
 * e le due domande sembravano una sola. Non lo sono, e la riparazione lo mostra:
 * a gennaio si compra, quindi annullare serve, mentre il turno **non esiste** —
 * `setTurn` resta chiuso e nessuna finestra glielo riapre, perché non c'è nessun
 * giro di chiamata da spostare in una revisione.
 *
 * Il valore di ritorno è la finestra e non un `boolean`, perché chi chiama ha
 * bisogno della **stessa** riga per due cose che devono essere d'accordo: il
 * confine della sequenza e la decisione sul turno. Rileggerla due volte è il modo
 * in cui le due metà finirebbero per rispondere a due finestre diverse.
 *
 * Una lega in `review` senza finestra, o con la finestra ancora agli svincoli,
 * risponde `AUCTION_NOT_OPEN`, cioè la stessa frase di oggi — «L'asta non è
 * aperta.» — che qui è vera alla lettera: l'asta di riparazione si apre chiudendo
 * gli svincoli, e prima di quel gesto non c'è. Il rifiuto per fase,
 * `REPAIR_BIDDING_NOT_OPEN`, è quello di chi prova a **comprare** durante gli
 * svincoli, cioè l'invariante 25: l'annulla non aggiunge una seconda voce alla
 * stessa porta. E ci si arriva solo da un'interfaccia rimasta indietro, che è il
 * caso per cui quella frase è scritta.
 */
function requireUndoable(
  on: Reader,
  row: LeagueRow,
): { id: number; phase: RepairPhase; baseSequence: number } | null {
  if (frozen(row.status)) raise('LEAGUE_FROZEN')
  if (row.status === 'auction') return null
  const win = row.status === 'review' ? repairWindowOf(on, row.id) : null
  if (win === null || win.phase !== 'bidding') raise('AUCTION_NOT_OPEN')
  return win
}
```

L'ordine dei due controlli non è indifferente: `frozen` per primo, come in
`editablePhase` e in `requireOpenAuction`, così una lega cristallizzata risponde
«Il resoconto è cristallizzato. Riaprilo per modificarlo.» invece di «L'asta non è
aperta.», che manderebbe a cercare il guasto dalla parte sbagliata.

- [ ] **Passo 5: `undo` — il filtro sulla sequenza, il turno che non c'è, il registro che dice `review`**

In `auction.ts`, sostituisci il docblock e il corpo di `undo` (oggi righe 520-577,
dal `/**` sopra `export function undo` fino alla `}` che la chiude) con:

```ts
/**
 * `Ctrl/Cmd+Z`: l'ultimo acquisto, tolto per davvero.
 *
 * Una cancellazione vera e non un flag, e il documento 1 lo scrive nello schema
 * stesso: l'indice unico `(league_id, player_id)` non tollera una riga
 * mezza-cancellata, quindi un giocatore annullato con un marchio non potrebbe
 * mai più essere comprato.
 *
 * Nel draft il turno torna indietro con lui. È l'inverso di quello che ha fatto
 * `assign` — un posto lungo l'ordine — e non «dai il turno a chi ha comprato»: i
 * due coincidono quando il compratore era la squadra di turno, e quando non lo
 * era (niente vieta di comprare fuori turno) solo il primo rimette la board com'era.
 *
 * **E a gennaio vale dentro la finestra, invariante 35.** In fase `bidding`
 * l'annulla è ammesso e arriva fino al confine della riparazione, non oltre: il
 * confine è la **sequenza**, `base_sequence`, e non il tempo. Il tempo direbbe la
 * cosa giusta quasi sempre e quella sbagliata il giorno che i due orologi non
 * concordano; la sequenza è un numero che questa lega si è dato da sé.
 *
 * Le tre differenze fra i due annulli sono tutte qui sotto, e nessuna è un caso
 * particolare del ramo dell'asta: il filtro, il turno che nella finestra non c'è,
 * e la parola che finisce nel registro.
 */
export function undo(input: Input<'auction.undo'>, db: Db, actorUuid: string): AuctionState {
  return db.transaction((tx) => {
    const row = requireLeague(tx, input.leagueId)
    const win = requireUndoable(tx, row)

    const last = tx
      .select({
        id: purchase.id,
        playerId: purchase.playerId,
        fantaTeamId: purchase.fantaTeamId,
        price: purchase.price,
        sequence: purchase.sequence,
      })
      .from(purchase)
      // Dentro la finestra l'ultimo acquisto è l'ultimo **di gennaio**. Senza il
      // `gt`, il primo `Ctrl/Cmd+Z` dopo aver comprato niente si mangerebbe
      // l'ultima riga dell'asta di settembre — un acquisto che nessuno stava
      // annullando, senza una riga di svincolo che lo ricordi e senza i crediti
      // che uno svincolo avrebbe restituito a metà.
      .where(
        win === null
          ? eq(purchase.leagueId, input.leagueId)
          : and(eq(purchase.leagueId, input.leagueId), gt(purchase.sequence, win.baseSequence)),
      )
      .orderBy(desc(purchase.sequence))
      .get()
    if (!last) {
      if (win === null) raise('NOTHING_TO_UNDO')
      raise('NOTHING_TO_UNDO_IN_REPAIR')
    }

    const name =
      tx.select({ name: player.name }).from(player).where(eq(player.id, last.playerId)).get()
        ?.name ?? ''
    const team =
      tx.select({ name: fantaTeam.name }).from(fantaTeam).where(eq(fantaTeam.id, last.fantaTeamId)).get()
        ?.name ?? ''

    tx.delete(purchase).where(eq(purchase.id, last.id)).run()

    // `row.status === 'auction'` e non `win === null`, che qui darebbe lo stesso
    // risultato: è la condizione che `assign` scrive già trenta righe più su
    // (`phase === 'auction'`), e le due devono restare leggibili come la stessa
    // frase. Nella finestra il turno non si muove **in nessuno dei due versi**:
    // un acquisto di gennaio non l'ha fatto avanzare, quindi non c'è niente da
    // riportare indietro, e farlo comunque sposterebbe `current_turn_team_id`,
    // che è l'unico turno che quella colonna ricorda — quello di settembre.
    if (row.status === 'auction' && row.auctionFormat === 'draft') {
      stepTurn(tx, input.leagueId, row.currentTurnTeamId, -1)
    }

    log(
      tx,
      input.leagueId,
      // `review` e non la costante `auction` che stava qui. Il registro è
      // l'unico posto che ricorda *quando* è successo qualcosa, e un annulla di
      // gennaio scritto come `auction` racconterebbe una serata che non c'è
      // stata. Il CHECK di `auction_log.phase` non si allarga per questo: le due
      // parole che ha bastano, ed è la stringa di `action` a distinguere il resto.
      row.status === 'auction' ? 'auction' : 'review',
      'purchase.undo',
      { player: name, team, price: last.price, sequence: last.sequence },
      actorUuid,
    )

    tx.update(league).set({ updatedAt: Date.now() }).where(eq(league.id, input.leagueId)).run()
    return auctionState(tx, input.leagueId) as AuctionState
  })
}
```

Il `if (!last) { … }` non ha bisogno di un `else`: `raise` è dichiarata `: never`,
quindi TypeScript sa che dopo il blocco `last` c'è. È la stessa forma di
`requireLeague` venti righe più su.

- [ ] **Passo 6: la sequenza di gennaio deve stare sopra la base, o il filtro del Passo 5 non vede niente**

Questo è il passo che il task esiste per fare, e non si vede leggendo il Passo 5.

`assign` calcola la prossima sequenza come `max(sequence) + 1` sulle righe **vive**
di `purchase`. Uno svincolo cancella la riga (invariante 26: «Uno svincolo cancella
la riga `purchase` e ne congela prezzo, ruolo di slot, sequenza, uuid…»), quindi
dentro la finestra quel massimo **scende**. Se la riga svincolata era l'ultima
dell'asta di settembre — cioè l'acquisto più recente, che è un caso normalissimo —
succede questo:

```
base_sequence = 250        (il massimo all'apertura della finestra)
svincoli il 250            -> max(sequence) = 249
il primo acquisto di gennaio nasce 250
250 > 250 è falso          -> `Ctrl/Cmd+Z` risponde
                              «Non c'è nessun acquisto della riparazione da annullare»
                              sopra un acquisto appena fatto
```

Non fallisce niente, non c'è nessun `UNIQUE` a proteggere: le sequenze **non sono
uniche di proposito**, e il documento 1 lo scrive. E lo stesso numero regge anche
l'altra metà dell'invariante 25 — `purchase.update` vale solo su un acquisto nato
dentro la finestra — quindi la stessa riga sbagliata farebbe rifiutare con
`PURCHASE_FROM_BEFORE_REPAIR` la correzione di un acquisto fatto due minuti prima.

In `auction.ts`, dentro `assign`, sostituisci il calcolo di `next` (oggi righe
451-456) con:

```ts
    /**
     * La prossima sequenza, con un pavimento che c'è solo dentro la finestra.
     *
     * `max(sequence) + 1` da solo si rompe in riparazione, e si rompe in
     * silenzio: uno svincolo **cancella** la riga `purchase`, e se quella riga
     * era l'ultima dell'asta di settembre il massimo scende sotto
     * `base_sequence`. Il primo acquisto di gennaio rinascerebbe con un numero
     * già usato, l'invariante 35 non lo vedrebbe, e `Ctrl/Cmd+Z` direbbe che non
     * c'è niente da annullare sopra la riga appena scritta.
     *
     * Il pavimento è la base della finestra e non il massimo delle sequenze
     * svincolate: la base è il massimo **all'apertura**, quindi copre da sola
     * ogni riga che la finestra ha cancellato da allora, e non ha bisogno di una
     * seconda query su `player_release`.
     *
     * Fuori dalla finestra `win` è `null` e il conto è quello di sempre.
     */
    const win = repairWindowOf(tx, input.leagueId)
    const next =
      Math.max(
        tx
          .select({ n: sql<number | null>`max(${purchase.sequence})` })
          .from(purchase)
          .where(eq(purchase.leagueId, input.leagueId))
          .get()?.n ?? 0,
        win?.baseSequence ?? 0,
      ) + 1
```

**Se `assign` ha già un `const win`** — il task dell'invariante 29 ne ha bisogno
per `requireBuyableInWindow(tx, win, leagueId, playerId)` — allora non
dichiararne un secondo: usa quello, e sposta questa riga sotto la sua
dichiarazione. Due letture della stessa finestra nella stessa transazione non
sono un errore, ma sono due nomi per una cosa sola, e il prossimo che ne cambia
una lascia l'altra indietro.

- [ ] **Passo 7: typecheck e test in regressione**

```bash
cd /home/edoardocicognani/Code/fanta-help
npm run typecheck && npm test 2>&1 | tail -5
```

Il totale dei test dev'essere **identico** a quello del Passo 1. Questo task non
ne aggiunge: se il numero cala, un file non compila e Vitest lo sta scartando in
silenzio — è la prima delle cinque righe del `CLAUDE.md` su come quella prova
mente.

- [ ] **Passo 8: l'harness, e va eseguito nei due versi**

Il guardrail tiene il database fuori da Vitest, quindi tutto quello che questo
task fa davvero — quale riga viene tolta, quale rifiuto esce con quale frase, se
il turno si è mosso — si guarda solo qui.

```bash
cd /home/edoardocicognani/Code/fanta-help
cp .claude/skills/prova-servizio/harness.ts /tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/*/scratchpad/undo.ts
```

In fondo al file copiato, **al posto** delle tre righe di `TODO` e del
`console.log('harness pronto…')`, incolla questo:

```ts
import { createLeague } from '/home/edoardocicognani/Code/fanta-help/src/main/services/league'
import {
  assign,
  closeAuction,
  startAuction,
  undo,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/auction'

const C = player('2026-27', 1, 'Barella', 'C')
const A_GENNAIO = player('2026-27', 1, 'Thuram', 'A')

/**
 * `draft` di proposito: è il solo formato in cui l'annulla muove il turno, ed è
 * la metà di questo task che nessun tipo protegge. Con `call` la prova passerebbe
 * anche col `if` sbagliato.
 */
const lega = createLeague(
  {
    name: 'Riparazione',
    seasonId: '2026-27',
    mode: 'classic',
    auctionFormat: 'draft',
    budget: 500,
    minBid: 1,
    slots: { P: 1, D: 1, C: 1, A: 1 },
    teams: [
      { name: 'Gambe Grosse', manager: 'io', color: '#C67DBD', isMine: true },
      { name: 'Notte Fonda', manager: 'tu', color: null, isMine: false },
    ],
  } as any,
  db,
)
const MIA = lega.teams[0].id

startAuction({ leagueId: lega.id }, db, ME)
assign({ leagueId: lega.id, playerId: P, fantaTeamId: MIA, price: 30 }, db, ME)
assign({ leagueId: lega.id, playerId: D, fantaTeamId: MIA, price: 40 }, db, ME)
assign({ leagueId: lega.id, playerId: C, fantaTeamId: MIA, price: 50 }, db, ME)
closeAuction({ leagueId: lega.id }, db, ME)

const seq = (): string =>
  (conn
    .prepare('select sequence from purchase where league_id = ? order by sequence')
    .all(lega.id) as any[])
    .map((r) => r.sequence)
    .join(',')
const turno = (): unknown =>
  (conn.prepare('select current_turn_team_id as t from league where id = ?').get(lega.id) as any).t

console.log(`sequenze dopo l'asta: ${seq()}   turno: ${turno()}`)

// Il massimo all'apertura della finestra: 3.
const BASE = 3

prova('review senza finestra: l’annulla resta chiuso', () => {
  undo({ leagueId: lega.id }, db, ME)
  return 'annullato'
})

conn
  .prepare(
    'insert into repair_window (uuid,league_id,phase,opened_from,base_version,base_sequence,min_bid,' +
      'refund_still_in_serie_a,refund_gone_from_serie_a,opened_at,releases_closed_at,closed_at)' +
      " values ('w-1',?,'release','review',1,?,1,'half','all',1,null,null)",
  )
  .run(lega.id, BASE)

prova('finestra agli svincoli: l’annulla resta chiuso', () => {
  undo({ leagueId: lega.id }, db, ME)
  return 'annullato'
})

/**
 * Quello che `repair.release` fa alla tabella `purchase`: la riga sparisce
 * davvero. Qui tolgo **l'ultima**, che è il solo caso in cui `max(sequence)`
 * scende sotto la base — e quindi il solo in cui il filtro dell'invariante 35 può
 * sbagliare. Uno svincolo di una riga in mezzo non proverebbe niente.
 */
conn.prepare('delete from purchase where league_id = ? and sequence = ?').run(lega.id, BASE)
conn
  .prepare("update repair_window set phase = 'bidding', releases_closed_at = 1 where league_id = ?")
  .run(lega.id)
console.log(`sequenze dopo lo svincolo: ${seq()}`)

prova('finestra all’asta, nessun acquisto di gennaio', () => {
  undo({ leagueId: lega.id }, db, ME)
  return 'annullato'
})

prova('gennaio compra', () => {
  assign({ leagueId: lega.id, playerId: A_GENNAIO, fantaTeamId: MIA, price: 7 }, db, ME)
  return `sequenze: ${seq()}   turno: ${turno()}`
})

prova('l’annulla di gennaio', () => {
  undo({ leagueId: lega.id }, db, ME)
  return `sequenze: ${seq()}   turno: ${turno()}`
})

prova('e non mangia settembre', () => {
  undo({ leagueId: lega.id }, db, ME)
  return 'annullato'
})

/* L'altra metà: l'annulla dell'asta vera non deve essere cambiato. */

const lega2 = createLeague(
  {
    name: 'Asta normale',
    seasonId: '2026-27',
    mode: 'classic',
    auctionFormat: 'call',
    budget: 500,
    minBid: 1,
    slots: { P: 1, D: 1, C: 1, A: 1 },
    teams: [
      { name: 'Anonima Sequestri', manager: 'a', color: null, isMine: true },
      { name: 'Notte Fonda', manager: 'b', color: null, isMine: false },
    ],
  } as any,
  db,
)
startAuction({ leagueId: lega2.id }, db, ME)
assign({ leagueId: lega2.id, playerId: P, fantaTeamId: lega2.teams[0].id, price: 10 }, db, ME)

prova('asta aperta: l’annulla di sempre', () => {
  undo({ leagueId: lega2.id }, db, ME)
  return String(
    (conn.prepare('select count(*) as n from purchase where league_id = ?').get(lega2.id) as any).n,
  )
})

prova('asta aperta e registro vuoto', () => {
  undo({ leagueId: lega2.id }, db, ME)
  return 'annullato'
})
```

Lancialo:

```bash
bash .claude/skills/prova-servizio/run.sh /tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/*/scratchpad/undo.ts
```

L'uscita attesa, riga per riga:

```
sequenze dopo l'asta: 1,2,3   turno: <un id di squadra>
RIF  review senza finestra: l’annulla resta chiuso -> AUCTION_NOT_OPEN :: L’asta non è aperta.
RIF  finestra agli svincoli: l’annulla resta chiuso -> AUCTION_NOT_OPEN :: L’asta non è aperta.
sequenze dopo lo svincolo: 1,2
RIF  finestra all’asta, nessun acquisto di gennaio -> NOTHING_TO_UNDO_IN_REPAIR :: Non c’è nessun acquisto della riparazione da annullare: quelli di prima si correggono a riparazione chiusa.
OK   gennaio compra  sequenze: 1,2,4   turno: <lo stesso di prima>
OK   l’annulla di gennaio  sequenze: 1,2   turno: <lo stesso di prima>
RIF  e non mangia settembre -> NOTHING_TO_UNDO_IN_REPAIR :: Non c’è nessun acquisto della riparazione da annullare: quelli di prima si correggono a riparazione chiusa.
OK   asta aperta: l’annulla di sempre  0
RIF  asta aperta e registro vuoto -> NOTHING_TO_UNDO :: Non c’è niente da annullare.
```

Le tre righe che valgono più delle altre:

- **`sequenze: 1,2,4`.** Il `4` è il Passo 6. Un `3` lì è il difetto, e la riga
  dopo lo direbbe da sola.
- **`turno` identico** prima e dopo l'acquisto di gennaio e dopo il suo annulla, in
  una lega `draft`. Se cambia, il `if` del Passo 5 sta guardando la cosa sbagliata.
- **L'ultima riga**: `NOTHING_TO_UNDO`, non `NOTHING_TO_UNDO_IN_REPAIR`. Il ramo
  vecchio dev'essere ancora quello vecchio.

**E adesso i versi rotti**, che sono la ragione per cui l'harness esiste. Un
harness eseguito in un verso solo stampa i numeri giusti anche col codice rotto.

1. In `assign`, rimetti `const next = (tx.select(…).get()?.n ?? 0) + 1` senza il
   `Math.max`, rilancia, e leggi: `gennaio compra` stampa `sequenze: 1,2,3`, e
   `l’annulla di gennaio` diventa
   `RIF … -> NOTHING_TO_UNDO_IN_REPAIR`, cioè il rifiuto sopra la riga appena
   scritta. Poi rimetti il `Math.max`.
2. In `undo`, rimetti `requireOpenAuction(row)` al posto di
   `const win = requireUndoable(tx, row)` (e il `win === null` di conseguenza),
   rilancia, e leggi: le tre prove della finestra rispondono tutte
   `AUCTION_NOT_OPEN`, che è lo stato di partenza di questo task. Poi rimetti la
   guardia.

Finito il confronto, cancella l'harness: vive fuori dalla repo, quindi
`untracked-guard` non ha niente da dire, ma non è una suite.

- [ ] **Passo 9: il renderer — la revisione impara il suo primo tasto**

`AuctionView` non è montata in revisione (`App.tsx:63` la mette su
`/lega/:id/asta`, e la finestra vive in `review`, rotta `/lega/:id/revisione`),
quindi la scorciatoia va dove la finestra vive: dentro `ReviewView`, accanto al
pannello di assegnazione che quella schermata monta già.

In `src/renderer/src/features/review/ReviewView.tsx`, la riga 1:

```tsx
import { useCallback, useEffect, useMemo, useState } from 'react'
```

e, subito dopo l'import di `@/lib/ipc` (riga 4), la riga nuova:

```tsx
import { isMod, isTypingTarget } from '@/lib/keys'
```

Poi, a livello di modulo — subito dopo il docblock del file e prima di
`export default function ReviewView` — la funzione che il tasto interroga, e che
è l'unica a chiamare `isTypingTarget`:

```tsx
/**
 * Se il bersaglio del tasto è un campo, e quel campo ha del testo dentro.
 *
 * `isTypingTarget` dice solo *che tipo* di elemento è: un `input` appena
 * svuotato lo soddisfa uguale a uno pieno, e qui la differenza è proprio quella
 * che conta (decisione dell'utente, giro 1 del Task 10). Il bersaglio può non
 * essere un campo affatto — `value` non esiste su ogni `EventTarget` — e un
 * bersaglio senza non conta come «campo con testo», non lancia.
 */
function hasTypedText(target: EventTarget | null): boolean {
  if (!isTypingTarget(target) || !(target instanceof HTMLElement)) return false
  return 'value' in target && typeof target.value === 'string' && target.value.length > 0
}
```

Poi, dentro `Table`, accanto alle altre due query (dopo il blocco
`const priceHistory = useQuery({…})` e il `pastPrices` che lo segue), aggiungi:

```tsx
  /**
   * La finestra di riparazione, per il solo tasto qui sotto.
   *
   * Una query e non un campo di `auction.state`: qui serve una domanda sola —
   * gennaio sta comprando? — e la risposta è la stessa riga che la schermata
   * degli svincoli legge, sulla stessa chiave, quindi passando fra le due non
   * c'è un secondo viaggio.
   *
   * Se la finestra si chiude senza che questa chiave venga invalidata, il tasto
   * resta acceso e il servizio rifiuta: è la regola 2 del CLAUDE.md nel verso
   * giusto, e il rifiuto ha già dove essere stampato.
   */
  const repair = useQuery({
    queryKey: ['repair.get', state.league.id],
    queryFn: () => call('repair.get', { leagueId: state.league.id }),
  })
  const bidding = repair.data?.phase === 'bidding'
```

Poi trasforma `absorb` in una `useCallback`, perché l'effetto qui sotto la
consuma e `react-hooks/exhaustive-deps` la vuole stabile — `npm run lint` gira con
`--max-warnings 0`, quindi non è un consiglio. Sostituisci le sue cinque righe
(oggi 229-233) con:

```tsx
  const absorb = useCallback(
    (next: AuctionState): void => {
      queryClient.setQueryData(['auction.state', state.league.id], next)
      void queryClient.invalidateQueries({ queryKey: ['league.list'] })
      void queryClient.invalidateQueries({ queryKey: ['auction.history', state.league.id] })
    },
    [queryClient, state.league.id],
  )
```

`update`, `remove` e `add` continuano a chiamarla come prima e non si toccano.

Infine, subito **dopo** la funzione `add` (oggi righe 255-264, chiusa dalla `}`
prima del docblock che comincia con «Se ci sono anomalie…»), aggiungi:

```tsx
  /**
   * `Ctrl/Cmd+Z` in revisione, e solo mentre gennaio compra. Invariante 35.
   *
   * La stessa chiamata dell'asta, con la stessa promessa del §6 — «in qualsiasi
   * momento» — e un confine in più che il servizio fa rispettare da solo: toglie
   * l'ultimo acquisto **nato dentro la finestra**, e quando non ce n'è nessuno
   * lo dice invece di mangiarsi l'ultima riga di settembre.
   */
  const undo = useCallback(async (): Promise<void> => {
    setRefusal(null)
    try {
      absorb(await call('auction.undo', { leagueId: state.league.id }))
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setRefusalToken((n) => n + 1)
    }
  }, [absorb, state.league.id])

  /**
   * L'unico ascoltatore di tastiera che questo file registra; `Ctrl/Cmd+K` e
   * `/` li ascolta `AssignPanel`, montato qui sotto, e `?` il riferimento della
   * shell — tutti tasti diversi da Z.
   *
   * **La guardia è sul contenuto del campo, non sul tipo di campo.** Quando il
   * fuoco è in un campo che contiene del testo, il tasto non tocca gli
   * acquisti: resta l'annulla del testo del browser, perché toglierlo di sotto
   * a chi sta scrivendo sarebbe peggio del tasto che tace. Quando il campo è
   * vuoto — il caso per cui l'annulla degli acquisti serve davvero: dopo un
   * acquisto il pannello rimette il fuoco nella ricerca, appena svuotata — il
   * tasto funziona come su qualunque altro punto dello schermo.
   *
   * Registrato solo in fase `bidding`, quindi durante gli svincoli questo
   * listener non c'è: `AssignPanel` e il riferimento della shell restano con le
   * proprie scorciatoie, indipendenti da questa fase.
   */
  useEffect(() => {
    if (!bidding) return
    function onKey(e: KeyboardEvent): void {
      if (!isMod(e) || e.key.toLowerCase() !== 'z') return
      if (hasTypedText(e.target)) return
      e.preventDefault()
      void undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [bidding, undo])
```

Il rifiuto ha un lettore che è sempre montato: il `<p>` di `refusal` sta sopra la
tabella, fuori dai rami che la nascondono quando non ci sono righe. È la trappola
dello «stato con un lettore solo» presa dal verso giusto — in asta la stessa cosa
era costata una riga in più per il modo proiezione.

- [ ] **Passo 10: il docblock di `ReviewView` che dice «niente scorciatoie»**

Sempre in `ReviewView.tsx`, il docblock del modulo (righe 29-45) apre con la
citazione del §4.10 e ne trae quattro conseguenze, la prima delle quali adesso ha
un'eccezione. Aggiungi un capoverso subito dopo quello che comincia con «Va
progettata con la logica opposta»:

```tsx
 * **Una sola scorciatoia, e solo a gennaio.** «Niente scorciatoie» resta la
 * regola della revisione, ma dentro l'asta di riparazione la revisione compra, e
 * lì `Ctrl/Cmd+Z` è la promessa del §6 — l'invariante 35. È l'unico ascoltatore
 * di tastiera che **questo file** registra, legato alla fase `bidding` della
 * finestra: `Ctrl/Cmd+K` e `/` li ascolta `AssignPanel`, montato qui sotto, e
 * `?` il riferimento della shell — tutti tasti diversi da Z.
```

Una frase che dichiara una completezza va corretta il giorno che smette di essere
vera, o il prossimo che la legge smette di cercare.

- [ ] **Passo 11: il commento di `Row.tsx`, che oggi dichiara il contrario**

In `src/renderer/src/features/review/Row.tsx`, sostituisci il commento delle righe
280-283 con:

```tsx
      {/* Il menu del §4.10, e il menu *è* la cautela: eliminare una riga in
          revisione non ha un annulla — `auction.undo` toglie l'ultimo acquisto,
          non una riga qualunque — quindi la protezione è che ci vogliano due
          gesti, non una domanda in mezzo allo schermo.

          L'eccezione è l'asta di riparazione, e non allarga la cautela: in fase
          `bidding` `Ctrl/Cmd+Z` esiste (invariante 35), ma arriva solo fino
          all'**ultimo** acquisto nato dentro la finestra. Una riga qualunque
          della tabella non ha un annulla nemmeno lì, e nessuna riga si elimina
          dal menu finché la riparazione è aperta — di gennaio come di agosto:
          `purchase.delete` rifiuta con `PURCHASE_LOCKED_BY_REPAIR` qualunque
          sia la sua fase. Per una riga di gennaio l'unica via che resta è
          `Ctrl/Cmd+Z`, e solo dall'ultima. */}
```

- [ ] **Passo 12: il documento 2, e la lista chiusa guardata dai due lati**

`Ctrl/Cmd+Z` non è una scorciatoia **nuova**: la riga c'è già in tutti e due i
posti che il `CLAUDE.md` nomina, e il conto non cambia. Quello che cambia è la sua
portata, e sta in una colonna sola.

In `docs/02-flussi-e-schermate.md`, riga 469, la colonna «Dove»:

```
| `Ctrl/Cmd+Z` | Annulla l'ultimo acquisto | asta, asta di riparazione |
```

E la prosa del §5, riga 454: dopo la frase che finisce con «…meno probabile
dell'errore nel correggerlo.», aggiungi nello stesso capoverso:

```
Dentro l'asta di riparazione il tasto funziona lo stesso e toglie solo gli acquisti nati nella finestra: quelli dell'asta di agosto si correggono a riparazione chiusa.
```

Poi controlla gli altri due posti dove quella riga vive, **senza toccarli**, e
guarda che dicano ancora la verità:

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -n "Ctrl/Cmd+Z" src/renderer/src/components/Reference.tsx docs/dimostrazione.md
grep -c "^  \['" src/renderer/src/components/Reference.tsx
```

- `SHORTCUTS` in `Reference.tsx` dice `['Ctrl/Cmd+Z', 'annulla l’ultimo acquisto']`
  e **non ha una colonna «dove»**: la frase resta vera parola per parola, quindi
  qui non si tocca niente. Il conteggio dev'essere ancora **13** contro le 14 righe
  del §6, e la differenza è quella voluta e commentata a `Reference.tsx:263-278`
  (`Ctrl/Cmd+F`), non un debito che questo task apre.
- `docs/dimostrazione.md:264` è il copione di una dimostrazione dell'asta di
  agosto: la riparazione non ci compare, e aggiungercela nominerebbe una fase che
  quel testo non attraversa.

- [ ] **Passo 13: il giro nell'app, e la nota su «il giro» che non c'entra**

```bash
cd /home/edoardocicognani/Code/fanta-help
bash .claude/skills/prova-pacchetto/run.sh dev
```

Con una lega in `review` e la finestra in `bidding` (il fissato della fase),
apri `/lega/<id>/revisione`, compra un giocatore dal pannello in fondo e premi
`Ctrl/Cmd+Z`. Due avvertenze misurate, che valgono più della prova:

- **Emetti il `keydown` su uno solo fra `document` e `window`.** L'ascoltatore sta
  su `window`; un evento con `bubbles` emesso su `document` ci risale, e
  emetterlo su tutti e due «per sicurezza» fa girare il gestore due volte —
  qui vorrebbe dire due annulli, e il secondo rifiutato.
- **Se stai guidando l'app che sta usando anche l'utente**, dillo prima e leggi lo
  stato *prima e dopo* ogni gesto: un acquisto che non hai fatto sembra un difetto
  dell'app e non lo è.

**E una nota che è lavoro non fatto, di proposito.** Verrebbe da chiedersi se il
giro di chiamata vada spento in riparazione, e la ragione ovvia è rovesciata:
`callRound` in riparazione non tacerebbe, **parlerebbe**. Misurato su dieci
squadre — a rose piene risponde `current: null` ovunque, ma con un solo buco in
attacco, che è esattamente quello che uno svincolo apre, risponde
`current: { role: 'A', caller: 1, queue: [1] }`, cioè un giro di chiamata in
un'asta che non ha turni. Non c'è però niente da spegnere: `CallOrder` è montato
**solo** in `AuctionView.tsx:517`, e `AuctionView` non esiste in revisione. Il
giorno che qualcuno lo montasse qui, andrebbe spento **visibilmente** e andrebbe
allineato anche `Ctrl/Cmd+G` (`AuctionView.tsx:403`), che oggi in `draft` tace e
basta. Questo task non tocca nessuno dei due.

- [ ] **Passo 14: commit, in due comandi separati**

```bash
git add src/shared/errors.ts src/main/services/auction.ts src/renderer/src/features/review/ReviewView.tsx src/renderer/src/features/review/Row.tsx docs/02-flussi-e-schermate.md
```

```bash
git commit -m "$(cat <<'EOF'
L'annulla torna vivo a gennaio, e arriva solo fino al confine della riparazione

Invariante 35. undo passava da requireOpenAuction insieme a setTurn, e le due
domande sembravano una sola: a gennaio si compra, quindi annullare serve, mentre
il turno non esiste e setTurn resta chiuso. La guardia nuova torna la finestra
invece di un booleano, perché il confine della sequenza e la decisione sul turno
devono guardare la stessa riga.

Il filtro è gt(sequence, base_sequence) e non il tempo, e senza la riga di assign
non avrebbe funzionato: uno svincolo cancella la riga purchase, quindi
max(sequence) scende, e con l'ultimo acquisto di settembre svincolato il primo
acquisto di gennaio rinasceva con un numero già usato — non maggiore della base,
invisibile all'annulla. Ora la sequenza ha come pavimento la base della finestra.

Nel registro l'annulla di gennaio si scrive review e non auction: il CHECK di
auction_log.phase non si allarga, è la stringa di action a distinguere il resto.

La scorciatoia vive ora anche in ReviewView, perché AuctionView non è montata in
revisione, ed è la prima e sola della schermata: registrata solo in fase bidding.
Il docblock che dichiarava «niente scorciatoie» e il commento di Row.tsx che
dichiarava che un annulla lì non c'è dicono adesso l'eccezione.

Misurato con l'harness nei due versi: senza il pavimento della sequenza, gennaio
compra 3 su una base di 3 e l'annulla risponde NOTHING_TO_UNDO_IN_REPAIR sopra la
riga appena scritta. E in una lega draft il turno non si muove né comprando né
annullando dentro la finestra.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Il trailer `Release:` sta **accanto** a `Co-Authored-By:`, senza riga vuota in
mezzo. E se `git add` viene negato dal sistema dei permessi non è stato eseguito
niente: guarda `git status` prima di rilanciare il commit.

---

### Task 11: Chi arriva a gennaio, e i due modi opposti di sbagliarlo

La popolazione (c) della spec §0 — «chi nel listone di gennaio c'è e in quello di agosto non
c'era» — è l'unica delle tre che il database non sa nominare. Le partenze hanno una colonna che
le ricorda (`player.delisted_at`); gli arrivi no, e `player` non ha nessuna data d'ingresso: letta
per intero, nessun `created_at`, nessun `imported_at`. La `0005` aggiunge `arrived_at`, e questo
task è quello che la **riempie**, nei tre programmi che installano un listone, e che ne mostra
l'insieme nell'anteprima prima che qualcosa venga scritto.

**Sono due errori opposti, e la spec §4 dice che la sua prima stesura prescriveva il secondo
credendo di aver evitato il primo.**

*Il primo.* Nei due upsert, l'oggetto `columns` è **insieme** i valori da inserire e il `set`
dell'`onConflictDoUpdate` — `listone-import.ts:364` e `:373`, `dataset-import.ts:380` e `:381`.
Metterci dentro `arrivedAt` riscriverebbe la data d'arrivo di **tutte** le righe della stagione a
ogni reimport, e «chi è nuovo a gennaio» diventerebbe «tutti». È lo stesso meccanismo per cui
`delisted_at` si azzera da solo, letto dal lato opposto: là `delistedAt: null` nel `set` cancella
un fatto vecchio, qua `arrivedAt: now` nel `set` ne inventerebbe uno nuovo.

*Il secondo.* Tenerlo nei soli `values` lascia fuori i **rientrati**. In `listoneDiff`
(`domain.ts:1480-1498`) un `restored` è per definizione una riga che **esiste già** — `if (was ===
undefined) added += 1; else { updated += 1; if (was.delistedAt !== null) restored += 1 }` — quindi
prende il ramo del `DO UPDATE`, conserva il valore che aveva, e non risulta mai «nuovo». Ma chi era
uscito e rientra a gennaio è nuovo per l'asta di gennaio esattamente quanto un `added`.

*La forma giusta*, che è quella che questo task scrive: `arrivedAt` nei `values`, e i rientrati
toccati da un **ciclo a parte**, simmetrico a quello che già marca i `leaving`
(`listone-import.ts:383-388`, `folder-import.ts:503-508`). Perché quel ciclo esista serve che
`listoneDiff` esponga `restoring` come **lista** e non solo `restored` come contatore: la forma
esiste già, `leaving` è una lista.

**E la stessa popolazione va detta due volte, in due posti.** L'insieme che `arrived_at` marca —
`added` ∪ `restoring` — **è** quello che l'anteprima elenca, e se le due definizioni vivono in due
funzioni diverse divergono al primo che ne cambia una sola. Qui vive una volta sola, dentro
`listoneDiff`, come campo `entering`, e i tre import ne prendono le due metà (`values` per i nuovi,
`restoring` per i rientrati) invece di ricalcolarle. **Il campo non si può chiamare `arriving`**:
quel nome è già occupato dentro `listoneDiff` (`domain.ts:1476`) e vuol dire un'altra cosa — il
`Set` dei `sourceId` in arrivo, che serve a calcolare chi esce.

I numeri di questo task sono misurati oggi, 8 settembre 2026, con `readGrid` e `collectRows` veri
sotto l'ABI di Electron, e **ogni numero dice su quale cartella è contato**, perché le due cartelle
hanno gli stessi otto nomi di file e contenuti diversi:

| Cartella | Giocatori 2026-27 |
|---|---|
| `/home/edoardocicognani/Code/fanta-help-dati` | **531** |
| `tools/dataset/input` | **524** |
| in comune | **500** |

Da cui: installando `input` sopra `fanta-help-dati` si ha `added 24, updated 500, delisted 31`;
nell'altro verso `added 0, updated 531, delisted 24, restored 31`. Sono le due direzioni con cui
il passo 15 prova i due errori, una per errore.

**Nessun test può guardare la colonna**: il guardrail tiene il database fuori da Vitest. Vitest
prova `listoneDiff`, che è pura; la colonna si prova a mano con `/prova-servizio`, nei due versi —
prima col codice giusto, poi rompendolo apposta, perché un harness eseguito in un verso solo
stampa i numeri giusti anche col codice rotto.

---

**File:**
- Modifica: `src/shared/listone.ts:167-175` (la costante del troncamento cambia nome)
- Modifica: `src/shared/domain.ts:1440-1498` (il tipo `ListoneDiff` e la funzione `listoneDiff`)
- Modifica: `src/shared/domain.test.ts:1793-1868` (il blocco `describe('il confronto fra due listoni, documento 4 §6', …)`)
- Modifica: `src/shared/contracts.ts:188-201` (`listoneDiffShape`)
- Modifica: `src/main/services/listone-import.ts:9` (l'import della costante), `:189-198` (l'anteprima), `:364` (i `values`), `:382-388` (accanto al ciclo dei `leaving`)
- Modifica: `src/main/services/dataset-import.ts:380` (i `values` dentro `writeSeason`) e `:688-696` (accanto al ciclo dei delistati)
- Modifica: `src/main/services/folder-import.ts:10` (l'import della costante), `:349-362` (l'anteprima), `:503-508` (accanto al ciclo dei `leaving`)
- Modifica: `src/renderer/src/features/data/Comparison.tsx:29-77` (la frase nuova)
- Modifica: `docs/02-flussi-e-schermate.md:381` (una frase: l'anteprima nomina anche chi entra)
- Test: `src/shared/domain.test.ts`
- Temporanei, non committati: due harness e un TSV di mutazioni sotto `$(mktemp -d)`

*(I numeri di riga sono quelli di `main` prima di questa fase. I task che ti precedono hanno già
allungato alcuni di questi file: ancorati al **contenuto** citato, non alla riga, e se non combacia
cerca la stringa invece di contare.)*

**Interfacce:**
- Consuma:
  - `player.arrivedAt` — la colonna `arrived_at integer DEFAULT 0 NOT NULL` che la migrazione
    `drizzle/0005_repair_window.sql` aggiunge a `player` e che lo schema Drizzle dichiara in
    `src/main/db/schema.ts` accanto a `delistedAt`. **È l'unica dipendenza da un task
    precedente**, e il passo 1 la verifica prima di scrivere una riga.
  - `listoneDiff(known, incoming)`, `MAX_LEAVING_SHOWN`, `writeSeason(tx, write, now, progress?)`:
    esistono già su `main`, questo task li modifica.
- Produce, e chi viene dopo usa questi nomi esatti:
  - `export const MAX_NAMES_SHOWN = 40` in `src/shared/listone.ts` — **rinominata** da
    `MAX_LEAVING_SHOWN`, perché adesso tronca due liste e non una.
  - `ListoneDiff` guadagna tre campi:
    `restoring: readonly ListoneIncoming[]` (i rientrati, per il ciclo degli import),
    `entering: readonly ListoneIncoming[]` (`added` ∪ `restoring`, ordinati per nome, per
    l'anteprima) e `arrived: number` (`entering.length`, il totale accanto alla lista troncata,
    come `delisted` sta accanto a `leaving`). `added`, `updated`, `delisted`, `restored` e
    `leaving` restano come sono, con gli stessi significati.
  - `listoneDiffShape` in `contracts.ts` guadagna `entering` (troncato a `MAX_NAMES_SHOWN`) e
    `arrived` (il totale). Li vedono `listone.preview` (una volta per stagione) e `folder.preview`
    (una volta alla radice).
  - `player.arrived_at` porta, dopo questo task, il timbro dell'import che ha fatto entrare quel
    giocatore nella stagione: «nuovo a gennaio» è `arrived_at` maggiore del minimo della stagione.
    Chi in questa fase deve elencare la popolazione comprabile legge quella colonna, non
    `ListoneDiff`, che vive solo il tempo di un'anteprima.

---

- [ ] **Passo 1: la colonna esiste? (senza, questo task non parte)**

```bash
npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
```

Segna il numero dei test: chiamalo **N**. Non è 464 — quello è il totale di `main` prima della
fase, e i task che ti precedono ne hanno già aggiunti. Un totale **sotto N** in qualunque passo di
questo task non è una prova andata male: è una prova non eseguita.


```bash
grep -n "arrivedAt" src/main/db/schema.ts
grep -n "arrived_at" drizzle/0005_repair_window.sql
```

Atteso: una riga per comando, `arrivedAt: integer('arrived_at').notNull().default(0)` nello schema
e `ALTER TABLE \`player\` ADD \`arrived_at\` integer DEFAULT 0 NOT NULL;` nella migrazione. Se una
delle due tace, **fermati**: la colonna la scrive il task della migrazione, e scrivere qui
`arrivedAt` senza di lei dà un errore di tipo che sembra un errore tuo.

E il rovescio, perché il silenzio di un `grep` non prova un'assenza ma solo che il pattern non
combacia: se `grep -n "arrived" src/main/db/schema.ts` risponde qualcosa con un nome diverso —
`arrivedOn`, `enteredAt` — è quello il nome da usare, e va segnalato invece che aggirato.

- [ ] **Passo 2: la costante che tronca adesso tronca due liste**

`MAX_LEAVING_SHOWN` sta in `src/shared/listone.ts:167-175` e il suo docblock parla di partenze.
Da qui in avanti tronca anche la lista degli arrivi, con lo stesso numero e per la stessa ragione:
una costante sola, non due con lo stesso valore, che sarebbero due campi indistinguibili da uno
scambio. Sostituisci **il docblock e la riga**:

```ts
/**
 * How many names — leaving or entering — the preview carries in full.
 *
 * Same reasoning as `MAX_REJECTED_ROWS`: enough to recognise a real January —
 * where they leave and arrive in tens or twenties — and not enough to become
 * the screen when the listone has been renumbered and five hundred move at
 * once. The total travels separately, and that is what tells the two cases
 * apart.
 *
 * One number for both directions on purpose. Two constants of the same value
 * would be two fields a swap between them could never show: the screen would
 * look identical, and only a listone that moves more than forty names in one
 * direction and not the other would ever tell them apart.
 */
export const MAX_NAMES_SHOWN = 40
```

Poi rinomina i quattro usi. Il compilatore li nomina tutti — è un `export const`, non una stringa —
ma il modo più corto è farlo a mano nei due import e nei due `slice`:

```bash
sed -i 's/MAX_LEAVING_SHOWN/MAX_NAMES_SHOWN/g' \
  src/main/services/listone-import.ts \
  src/main/services/folder-import.ts \
  src/shared/contracts.ts \
  src/renderer/src/features/data/Comparison.tsx
npm run typecheck
git grep -n 'MAX_LEAVING_SHOWN' -- src | wc -l
```

Atteso: typecheck verde e **0** occorrenze sotto `src/`. I piani delle fasi passate sotto
`docs/superpowers/plans/` continuano a nominare la costante vecchia e **si lasciano stare**:
registrano quello che fu scritto quel giorno, e riscriverli sarebbe un documento rifatto da una
copia.

- [ ] **Passo 3: i test, prima del codice**

In `src/shared/domain.test.ts`, sostituisci **l'intero** blocco
`describe('il confronto fra due listoni, documento 4 §6', …)` (righe 1793-1868) con questo. I
quattro casi esistenti restano, con le asserzioni allargate ai campi nuovi; i cinque nuovi
coprono `restoring`, `entering`, `arrived` e la proiezione.

```ts
describe('il confronto fra due listoni, documento 4 §6', () => {
  const noto = (sourceId: number, name: string, delistedAt: number | null = null) => ({
    sourceId,
    name,
    delistedAt,
  })

  it('conta chi arriva, chi resta e chi se ne va', () => {
    const d = listoneDiff(
      [noto(1, 'Maignan'), noto(2, 'Bastoni'), noto(3, 'Zirkzee')],
      [
        { sourceId: 1, name: 'Maignan' },
        { sourceId: 2, name: 'Bastoni' },
        { sourceId: 9, name: 'Nuovo' },
      ],
    )
    expect(d.added).toBe(1)
    expect(d.updated).toBe(2)
    expect(d.delisted).toBe(1)
    expect(d.restored).toBe(0)
    expect(d.leaving).toEqual([{ sourceId: 3, name: 'Zirkzee' }])
    expect(d.entering).toEqual([{ sourceId: 9, name: 'Nuovo' }])
    expect(d.arrived).toBe(1)
  })

  it('un listone rinumerato si vede: tutti dentro e tutti fuori', () => {
    // The case nobody has ever measured. The upsert on (season_id, source_id)
    // would not fail: it would insert an entire listone and mark delisted_at
    // on the old one. This is the only form in which it can be seen beforehand.
    const d = listoneDiff(
      [noto(1, 'Maignan'), noto(2, 'Bastoni'), noto(3, 'Zirkzee')],
      [
        { sourceId: 101, name: 'Maignan' },
        { sourceId: 102, name: 'Bastoni' },
        { sourceId: 103, name: 'Zirkzee' },
      ],
    )
    expect(d.added).toBe(3)
    expect(d.updated).toBe(0)
    expect(d.delisted).toBe(3)
    expect(d.leaving.map((p) => p.name)).toEqual(['Bastoni', 'Maignan', 'Zirkzee'])
    // Le due liste dicono la stessa cosa da due lati, ed è il valore
    // diagnostico dell'intera anteprima: tre nomi che escono e tre uguali che
    // entrano sono una rinumerazione, non un mercato.
    expect(d.entering.map((p) => p.name)).toEqual(['Bastoni', 'Maignan', 'Zirkzee'])
    expect(d.arrived).toBe(3)
  })

  it('chi era marcato e ricompare conta come aggiornato, come ripristinato e come in entrata', () => {
    const d = listoneDiff([noto(1, 'Maignan', 1_700_000_000_000)], [{ sourceId: 1, name: 'Maignan' }])
    expect(d.updated).toBe(1)
    expect(d.restored).toBe(1)
    expect(d.added).toBe(0)
    expect(d.delisted).toBe(0)
    // Il caso per cui `restoring` esiste: un rientrato è una riga che esiste
    // già, quindi l'upsert prende il ramo del DO UPDATE e non gli scrive
    // nessuna data d'arrivo. È l'import a doverlo toccare a parte, e questa è
    // la lista da cui lo prende.
    expect(d.restoring).toEqual([{ sourceId: 1, name: 'Maignan' }])
    expect(d.entering).toEqual([{ sourceId: 1, name: 'Maignan' }])
    expect(d.arrived).toBe(1)
  })

  it('chi era già marcato e resta fuori non si conta una seconda volta', () => {
    // Invariant 10: whoever disappears gets marked, not deleted. By the second
    // import they are still in the table, but it isn't news anymore.
    const d = listoneDiff(
      [noto(1, 'Maignan'), noto(7, 'Partito', 1_700_000_000_000)],
      [{ sourceId: 1, name: 'Maignan' }],
    )
    expect(d.delisted).toBe(0)
    expect(d.leaving).toEqual([])
    // E non entra nessuno: Maignan c'era e c'è, Partito non è tornato. La
    // guardia sul `delistedAt` del *conosciuto* è quella che li distingue, e
    // rovesciandola sarebbe Maignan a risultare rientrato.
    expect(d.restoring).toEqual([])
    expect(d.entering).toEqual([])
    expect(d.arrived).toBe(0)
  })

  it('il primo import di una stagione non fa uscire nessuno', () => {
    const d = listoneDiff([], [{ sourceId: 1, name: 'Maignan' }])
    expect(d).toEqual({
      added: 1,
      updated: 0,
      delisted: 0,
      restored: 0,
      leaving: [],
      restoring: [],
      entering: [{ sourceId: 1, name: 'Maignan' }],
      arrived: 1,
    })
  })

  it('ordina i nomi in modo indipendente dalla macchina', () => {
    // `localeCompare` depends on the system's ICU, and this project is
    // developed on Fedora and on macOS: an order that differs between the two
    // would fail this test on only one of them, which is the worst way to fail.
    const d = listoneDiff(
      [noto(1, 'Zaccagni'), noto(2, 'Adli'), noto(3, 'Maignan')],
      [],
    )
    expect(d.leaving.map((p) => p.name)).toEqual(['Adli', 'Maignan', 'Zaccagni'])
  })

  it('il valore d’oro: cinque conteggi diversi fra loro, e le tre liste per esteso', () => {
    // Cinque numeri e nessuna coppia uguale — 3, 5, 2, 1, 4 — di proposito:
    // due campi di un fissato con lo stesso valore rendono invisibile uno
    // scambio fra loro, e qui gli scambi possibili sono proprio quelli che le
    // mutazioni del passo 14 provano a fare.
    const known = [
      noto(1, 'Maignan'),
      noto(2, 'Bastoni'),
      noto(3, 'Calhanoglu'),
      noto(4, 'Dimarco'),
      noto(5, 'Adli', 1_700_000_000_000),
      noto(6, 'Zirkzee'),
      noto(7, 'Vasquez'),
      noto(8, 'Partito', 1_700_000_000_000),
    ]
    // In ordine di listone, che NON è l'ordine alfabetico: i tre nuovi prima,
    // il rientrato per ultimo. Se `entering` non riordinasse, uscirebbe
    // Zalewski, Bonny, Palestra, Adli.
    const incoming = [
      { sourceId: 1, name: 'Maignan' },
      { sourceId: 2, name: 'Bastoni' },
      { sourceId: 91, name: 'Zalewski' },
      { sourceId: 3, name: 'Calhanoglu' },
      { sourceId: 92, name: 'Bonny' },
      { sourceId: 4, name: 'Dimarco' },
      { sourceId: 93, name: 'Palestra' },
      { sourceId: 5, name: 'Adli' },
    ]

    expect(listoneDiff(known, incoming)).toEqual({
      added: 3,
      updated: 5,
      delisted: 2,
      restored: 1,
      leaving: [
        { sourceId: 7, name: 'Vasquez' },
        { sourceId: 6, name: 'Zirkzee' },
      ],
      restoring: [{ sourceId: 5, name: 'Adli' }],
      entering: [
        { sourceId: 5, name: 'Adli' },
        { sourceId: 92, name: 'Bonny' },
        { sourceId: 93, name: 'Palestra' },
        { sourceId: 91, name: 'Zalewski' },
      ],
      arrived: 4,
    })
  })

  it('«in entrata» è la somma di chi non c’era e di chi torna, non una delle due', () => {
    // La riga che regge `player.arrived_at`: l'insieme che l'anteprima elenca
    // e quello che l'import timbra sono lo stesso, e tenerne fuori una metà è
    // il secondo dei due errori opposti — quello che non fallisce niente,
    // perché il rientrato c'è, ha una riga, e semplicemente non risulta nuovo.
    const d = listoneDiff(
      [noto(1, 'Maignan'), noto(2, 'Adli', 1_700_000_000_000)],
      [
        { sourceId: 1, name: 'Maignan' },
        { sourceId: 2, name: 'Adli' },
        { sourceId: 9, name: 'Bonny' },
      ],
    )
    expect(d.added).toBe(1)
    expect(d.restored).toBe(1)
    expect(d.entering.map((p) => p.name)).toEqual(['Adli', 'Bonny'])
    expect(d.arrived).toBe(2)
  })

  it('porta solo il nome e l’Id, non la riga del listone', () => {
    // Le righe in arrivo sono `Quotazione` (undici campi) o giocatori del dataset (diciotto), con dentro: prezzi,
    // ruoli Mantra, squadra. `entering` finisce in un contratto e su uno
    // schermo che vuole dei nomi, quindi si proietta invece di inoltrare la
    // riga — come `leaving` fa già. `toEqual` fallisce su una chiave in più,
    // che è il punto di questa prova.
    const quotazione = {
      sourceId: 9,
      name: 'Bonny',
      team: 'Parma',
      roleClassic: 'A' as const,
      qtClassicCurrent: 12,
    }
    const d = listoneDiff([], [quotazione])
    expect(d.entering).toEqual([{ sourceId: 9, name: 'Bonny' }])
    expect(d.restoring).toEqual([])
  })
})
```

- [ ] **Passo 4: guardali fallire**

```bash
npm test -- src/shared/domain.test.ts
```

Atteso: il file **compila** e fallisce sulle asserzioni — `d.entering` è `undefined`, `d.arrived`
è `undefined`, e il `toEqual` del primo import lamenta tre chiavi mancanti. Se invece il totale
dei test del file **cala**, il file è stato scartato per un errore di sintassi e non hai una prova
rossa: hai una prova non eseguita.

- [ ] **Passo 5: `listoneDiff` costruisce le liste invece di contare**

In `src/shared/domain.ts`, sostituisci il tipo `ListoneDiff` (righe 1440-1455) e il corpo di
`listoneDiff` (righe 1470-1498) con questo. Il comparatore diventa una funzione con un nome,
perché adesso ordina due liste e due `sort` scritti in due posti ordinano diverso il giorno che ne
cambia uno solo.

```ts
export type ListoneDiff = {
  added: number
  updated: number
  /** Who was there, is not in the new file, and was not already marked. */
  delisted: number
  /** Who was marked and reappears: `delisted_at` goes back to null. */
  restored: number
  /**
   * The names of who is leaving, in full.
   *
   * A count says how many, and in January the question is *who*: they are the
   * players someone already has on their roster.
   */
  leaving: readonly ListoneIncoming[]
  /**
   * The rows behind `restored`, for the import rather than for the screen.
   *
   * A returning player is a row that already exists, so the upsert takes the
   * `DO UPDATE` branch and writes him no arrival date at all. Whoever installs
   * a listone stamps `player.arrived_at` on these separately, in a loop of its
   * own beside the one that marks `leaving` — and needs the rows, not a count,
   * to do it.
   */
  restoring: readonly ListoneIncoming[]
  /**
   * Who was not in the previous listone: `added` plus `restoring`, by name.
   *
   * **The same population `player.arrived_at` marks**, and that is the whole
   * reason it is one field and not two counts added up by each caller: the set
   * the preview lists and the set the import stamps have to be the same set, or
   * they come apart the day one of the two is changed alone.
   *
   * Someone who left in August and comes back in January is as new to the
   * January auction as someone who was never there — spec §6, gesture 1.
   */
  entering: readonly ListoneIncoming[]
  /** `entering.length`: the total beside the truncated list, as `delisted` is beside `leaving`. */
  arrived: number
}

/**
 * String comparison and not `localeCompare`: that depends on the system's ICU,
 * and this project is developed on two machines. An order that differs between
 * the two would fail the test on only one of them.
 *
 * One comparator for both lists, because they are read one under the other on
 * the same screen.
 */
const byName = (a: ListoneIncoming, b: ListoneIncoming): number =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0
```

Il docblock di `listoneDiff` resta com'è. Il corpo diventa:

```ts
export function listoneDiff(
  known: readonly ListoneKnown[],
  incoming: readonly ListoneIncoming[],
): ListoneDiff {
  const before = new Map(known.map((k) => [k.sourceId, k]))
  const arriving = new Set(incoming.map((r) => r.sourceId))

  let updated = 0
  // Projected and not pushed whole: the incoming rows are `Quotazione`s with
  // eleven fields (or dataset players, with eighteen), and these lists travel to a contract and to a
  // screen that want a name. `leaving` projects for the same reason.
  const added: ListoneIncoming[] = []
  const restoring: ListoneIncoming[] = []
  for (const row of incoming) {
    const was = before.get(row.sourceId)
    if (was === undefined) added.push({ sourceId: row.sourceId, name: row.name })
    else {
      updated += 1
      if (was.delistedAt !== null) restoring.push({ sourceId: row.sourceId, name: row.name })
    }
  }

  const leaving = known
    .filter((k) => !arriving.has(k.sourceId) && k.delistedAt === null)
    .map((k) => ({ sourceId: k.sourceId, name: k.name }))
    .sort(byName)

  const entering = [...added, ...restoring].sort(byName)

  return {
    added: added.length,
    updated,
    delisted: leaving.length,
    restored: restoring.length,
    leaving,
    restoring,
    entering,
    arrived: entering.length,
  }
}
```

`added` e `restored` non sono più due contatori a sé: sono la lunghezza delle due liste da cui
`entering` è composto, come `delisted` è già `leaving.length`. Un contatore incrementato accanto a
una lista costruita è il modo in cui i due numeri divergono senza che niente fallisca.

- [ ] **Passo 6: verde, e tipi**

```bash
npm test -- src/shared/domain.test.ts && npm run typecheck
```

Atteso: il blocco dei listoni tutto verde, e il typecheck **rosso** in `contracts.ts` no — il tipo
è strutturale e un campo in più non rompe niente. Se il typecheck si lamenta, si lamenta di
`MAX_NAMES_SHOWN`, che è il passo 2.

- [ ] **Passo 7: il contratto**

In `src/shared/contracts.ts`, `listoneDiffShape` (righe 194-201) guadagna due campi. Il commento
sul troncamento vale adesso per due liste, e il totale di ognuna sta accanto alla sua:

```ts
const listoneDiffShape = z.object({
  added: z.number().int(),
  updated: z.number().int(),
  delisted: z.number().int(),
  restored: z.number().int(),
  /** Truncated to `MAX_NAMES_SHOWN`; `delisted` stays the total. */
  leaving: z.array(z.object({ sourceId: z.number().int(), name: z.string() })),
  /**
   * `added` plus whoever was marked and is back: who was not in the previous
   * listone, which is the population the January auction buys from and the one
   * `player.arrived_at` marks. Truncated to `MAX_NAMES_SHOWN`; `arrived` stays
   * the total.
   */
  entering: z.array(z.object({ sourceId: z.number().int(), name: z.string() })),
  arrived: z.number().int(),
})
```

I tre resoconti — `importReport`, `folderReport`, `listoneReport` — **non si toccano**: portano già
`added` e `restored`, e un quarto conteggio che è la loro somma sarebbe un numero da tenere
allineato a mano in tre posti.

- [ ] **Passo 8: le due anteprime**

Sono due, e sono le sole due che costruiscono un `listoneDiffShape`: `listone.preview` una volta
per stagione installata, `folder.preview` una volta alla radice.

`src/main/services/listone-import.ts:189-198`, dentro `installedSeasons`:

```ts
        diff:
          full === null
            ? null
            : {
                added: full.added,
                updated: full.updated,
                delisted: full.delisted,
                restored: full.restored,
                leaving: full.leaving.slice(0, MAX_NAMES_SHOWN),
                entering: full.entering.slice(0, MAX_NAMES_SHOWN),
                arrived: full.arrived,
              },
```

`src/main/services/folder-import.ts:349-362`, dentro `previewFolder` — il commento sopra spiega
già perché si affetta anche quando la lista è più corta del massimo, e adesso vale per due liste:

```ts
    // Same shape `listonePreview` builds per season, and the same truncation:
    // `leaving` and `entering` are readonly on `ListoneDiff`, and slicing them
    // — even to their own length when under MAX_NAMES_SHOWN — is what turns
    // them back into the plain arrays the contract's shape wants.
    diff:
      full === null
        ? null
        : {
            added: full.added,
            updated: full.updated,
            delisted: full.delisted,
            restored: full.restored,
            leaving: full.leaving.slice(0, MAX_NAMES_SHOWN),
            entering: full.entering.slice(0, MAX_NAMES_SHOWN),
            arrived: full.arrived,
          },
```

```bash
npm run typecheck
```

Atteso: verde. Se resta rosso, il campo manca a una delle due anteprime — sono le due sole, e il
compilatore le nomina entrambe.

- [ ] **Passo 9: `arrivedAt` nei `values`, e in nessun `set`**

Il primo dei due errori. Due upsert, due file, e in tutti e due l'oggetto sta scritto una volta
sola e viene usato due volte.

`src/main/services/listone-import.ts:363-375` — la riga `.values(columns)` diventa uno spread:

```ts
      tx.insert(player)
        // `arrivedAt` here and NOT in `set`: `columns` is both the values to
        // insert and the `set` of the conflict branch, so a date put in it
        // would be rewritten on every row at every re-import and "who is new
        // in January" would become "everybody". It is the same mechanism that
        // clears `delisted_at`, read from the other side. Whoever was already
        // here keeps the date he arrived with; whoever comes back is stamped
        // by the loop below, because this branch never touches him.
        .values({ ...columns, arrivedAt: now })
        .onConflictDoUpdate({
          target: [player.seasonId, player.sourceId],
          // `birth_date`, `birth_year`, `full_name`, `penalty_taker` and the
          // external ids are absent from this file, not empty in it. Listing only
          // what the listone carries is what keeps an XLSX import from erasing
          // them — and `full_name` is the one that would be missed, because the
          // symptom is not an empty column but an auction search that quietly
          // goes back to finding nothing for `lauta`.
          set: columns,
        })
        .run()
```

`src/main/services/dataset-import.ts:379-382`, dentro `writeSeason`, che è il programma condiviso
dalla strada del dataset e da quella della cartella — `now` è già un suo parametro:

```ts
    tx.insert(player)
      // `arrivedAt` in the values and in no `set`: `columns` is both halves of
      // this upsert, so a date in it would be rewritten on every row at every
      // re-import and nobody would ever be new. The other half — whoever was
      // marked and is back — is stamped by each caller after this returns, for
      // the same reason the delisting is: `writeSeason` does not know who left
      // or who came back, and both callers know it in two different ways.
      .values({ ...columns, arrivedAt: now })
      .onConflictDoUpdate({ target: [player.seasonId, player.sourceId], set: columns })
      .run()
```

- [ ] **Passo 10: i tre cicli dei rientrati**

Il secondo errore. Tre programmi installano un listone e tutti e tre hanno già il ciclo che marca
chi esce: il ciclo dei rientrati gli sta accanto, stessa forma, verso opposto.

**`src/main/services/listone-import.ts`**, subito dopo il ciclo `for (const gone of diff.leaving)`
(riga 388), dentro la stessa transazione. `byId` è già lì, costruito una riga sopra:

```ts
    // The other half of `arrived_at`, and the half that is easy to miss: a
    // returning player is a row that already exists, so the upsert above took
    // the `DO UPDATE` branch and left him the date he had. He is new to the
    // January auction exactly as much as an `added` is, and `entering` — the
    // list the preview shows — counts him for the same reason.
    for (const back of diff.restoring) {
      tx.update(player)
        .set({ arrivedAt: now })
        .where(eq(player.id, byId.get(back.sourceId) as number))
        .run()
    }
```

**`src/main/services/folder-import.ts`**, subito dopo il suo `for (const gone of diff.leaving)`
(riga 509). Qui si indirizza per `(seasonId, sourceId)` come fa il ciclo sopra, che è la chiave
unica di `player`:

```ts
    // The other half of `arrived_at`: `writeSeason` stamped whoever the insert
    // branch created, and whoever was marked and is back took the `DO UPDATE`
    // branch instead and kept the date he had. `entering` in the preview is
    // the union of those inserted rows and these — not these rows alone.
    for (const back of diff.restoring) {
      tx.update(player)
        .set({ arrivedAt: now })
        .where(and(eq(player.seasonId, current), eq(player.sourceId, back.sourceId)))
        .run()
    }
```

**`src/main/services/dataset-import.ts`**, dentro `importDataset`, subito dopo il ciclo che marca i
delistati (righe 692-696). Qui `before` porta già gli id, quindi la mappa si costruisce da lì:

```ts
    // The other half of `arrived_at`, beside the other thing the two callers of
    // `writeSeason` know and it does not: who came back. The insert branch
    // stamped the newcomers; a returning player exists already, so he took the
    // `DO UPDATE` branch and kept his old date.
    const idBefore = new Map(before.map((p) => [p.sourceId, p.id]))
    for (const back of diff.restoring) {
      tx.update(player)
        .set({ arrivedAt: now })
        .where(eq(player.id, idBefore.get(back.sourceId) as number))
        .run()
    }
```

```bash
npm run typecheck
```

Atteso: verde. In `folder-import.ts` `and` ed `eq` sono già importati (li usa il ciclo dei
`leaving`); in `dataset-import.ts` e `listone-import.ts` `eq` pure.

- [ ] **Passo 11: la frase dell'anteprima**

`src/renderer/src/features/data/Comparison.tsx` è **un** componente montato da due schermate
(`ImportFlow.tsx:278` e `FolderFlow.tsx:433`): la frase si scrive una volta e la vedono tutte e
due. Sostituisci il corpo del componente e allunga il docblock:

```tsx
/**
 * What would change, before it happens.
 *
 * Labels and figures in a `dl`, not a sentence: "9 nuovi" and "1 nuovi" are
 * the same branch, and a noun next to a counting figure disagrees at one and
 * at zero — the defect that has come out of three different codes in three
 * tasks in a row in this repo. Where the adjective is not needed, the short
 * way out is to drop it, and a lowercase column of values drops it by
 * construction here.
 *
 * `delisted` is the total and `leaving` is truncated; `arrived` is the total
 * and `entering` is truncated. When one of the two pairs differs, the line
 * below says so. It is the difference between an ordinary January and a
 * renumbered listone — and with a renumbered one both lines fill up at once,
 * which is the shape of that accident on the screen.
 *
 * No fifth figure for `arrived`: it is `nuovi` plus `rientrati`, both already
 * in the list above, and a figure that is the sum of two others beside them is
 * a number to keep in agreement for nothing.
 *
 * ## It takes the diff, not the row that carries it
 *
 * It lived inside `ImportFlow` and took a `Preview['seasons'][number]`, of
 * which it read `season.diff` and nothing else. The two previews hang the same
 * `listoneDiffShape` in two different places on purpose — `listone.preview`
 * once per season, because the season is typed into a field after the preview
 * is read, and `folder.preview` once at the root, because the folder names its
 * own season — so a prop shaped like either one of them would have been
 * readable by one screen only, and the second would have grown a copy of this
 * that drifts.
 */
type Diff = NonNullable<Output<'folder.preview'>['diff']>

export default function Comparison({ diff }: { diff: Diff | null }): JSX.Element | null {
  if (!diff) return null
  const hidden = diff.delisted - diff.leaving.length
  const hiddenEntering = diff.arrived - diff.entering.length

  return (
    <div className="mt-4 rounded-md border border-line p-3">
      <dl className="grid grid-cols-4 gap-2 text-base">
        <div>
          <dt className="label text-micro text-fg-muted">nuovi</dt>
          <dd>
            <Figure value={diff.added} />
          </dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">aggiornati</dt>
          <dd>
            <Figure value={diff.updated} />
          </dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">in uscita</dt>
          <dd>
            <Figure value={diff.delisted} />
          </dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">rientrati</dt>
          <dd>
            <Figure value={diff.restored} />
          </dd>
        </div>
      </dl>

      {diff.leaving.length > 0 && (
        <p className="mt-3 text-base text-fg-muted">
          {/* Agrees with `delisted`, the total who left, not `leaving.length`,
              the printed slice: below MAX_NAMES_SHOWN the two coincide and the
              branch never shows on screen, but the subject of the sentence is
              the whole population, not just the names before "e altri N". */}
          Non {diff.delisted === 1 ? 'sarà' : 'saranno'} più nel listone:{' '}
          {diff.leaving.map((p) => p.name).join(', ')}
          {/* The singular branch: with 41 leaving and MAX_NAMES_SHOWN at 40 the
              rest is exactly one, and "e altri 1" is the defect that has come
              out of three different codes in three tasks in a row in this
              repo. */}
          {hidden === 1 && ', e un altro'}
          {hidden > 1 && `, e altri ${hidden}`}.
        </p>
      )}

      {diff.entering.length > 0 && (
        <p className="mt-3 text-base text-fg-muted">
          {/* "nel listone precedente" and not "ad agosto": the app does not know
              what month it is, and never names one. */}
          {/* Agrees with `arrived`, the total who entered, not
              `entering.length`, the printed slice — same reason as the
              `leaving` paragraph above. */}
          Non {diff.arrived === 1 ? 'c’era' : 'c’erano'} nel listone precedente:{' '}
          {diff.entering.map((p) => p.name).join(', ')}
          {hiddenEntering === 1 && ', e un altro'}
          {hiddenEntering > 1 && `, e altri ${hiddenEntering}`}.
        </p>
      )}
    </div>
  )
}
```

Tre cose che sembrano dettagli e non lo sono. L'apostrofo di «c’erano» è **’** (U+2019), come in
`errors.ts`, non quello dritto. La coda è la gemella di quella sopra e conta fino a uno, perché con
41 in entrata e il massimo a 40 il resto è esattamente uno. E l'ordine è quello che la spec §6
gesto 1 scrive: prima chi esce, poi chi entra.

- [ ] **Passo 12: verde, tipi, e la palette**

```bash
npm test && npm run typecheck
```

Atteso: tutti i test verdi e il typecheck pulito. Il totale dei test **sale** rispetto a prima di
questo task: sono tre `it` in più nel blocco dei listoni. Se il totale è calato, un file è stato
scartato.

- [ ] **Passo 13: contare le occorrenze prima di mutare**

Il `perl -0pi -e 's///'` di `/muta` senza `/g` colpisce la **prima** occorrenza, e in questa repo
la prima è quasi sempre dentro un commento, perché i docblock citano i valori che spiegano. Qui i
docblock nominano `added`, `restoring`, `entering` e `arrived_at` parecchie volte, quindi il
rischio è concreto:

```bash
grep -c 'const entering = \[\.\.\.added, \.\.\.restoring\]\.sort(byName)' src/shared/domain.ts
grep -c 'arrived: entering.length' src/shared/domain.ts
grep -c 'restored: restoring.length' src/shared/domain.ts
grep -c 'if (was.delistedAt !== null) restoring.push' src/shared/domain.ts
grep -c 'if (was === undefined) added.push({ sourceId: row.sourceId, name: row.name })' src/shared/domain.ts
```

Devono rispondere **1** tutte e cinque. Se una risponde 2, allunga l'espressione della mutazione
finché non è unica: una mutazione che colpisce la prosa non avviene, il file compila, i test
passano, e `/muta` la riporta come SOPRAVVISSUTA — indistinguibile da una guardia inerte, che è
proprio la cosa che quello strumento esiste per distinguere.

- [ ] **Passo 14: il giro delle mutazioni**

Sei mutazioni, e non sono astratte: la prima e la seconda **sono** i due errori opposti che questo
task esiste per chiudere, scritti dentro la funzione pura invece che dentro l'import.

```bash
TSV="$(mktemp -d)/mutazioni-arrivi.tsv"
printf '%s\t%s\n' \
  "in entrata dimentica i rientrati (il secondo errore)" "s/const entering = \[\.\.\.added, \.\.\.restoring\]/const entering = [...added]/" \
  "in entrata dimentica i nuovi" "s/const entering = \[\.\.\.added, \.\.\.restoring\]/const entering = [...restoring]/" \
  "il totale conta solo i nuovi" "s/arrived: entering\.length/arrived: added.length/" \
  "in entrata non e ordinata" "s/const entering = \[\.\.\.added, \.\.\.restoring\]\.sort\(byName\)/const entering = [...added, ...restoring]/" \
  "la guardia del rientro e rovesciata" "s/if \(was\.delistedAt !== null\) restoring\.push/if (was.delistedAt === null) restoring.push/" \
  "la riga del listone viaggia intera invece del solo nome" "s/if \(was === undefined\) added\.push\(\{ sourceId: row\.sourceId, name: row\.name \}\)/if (was === undefined) added.push(row)/" \
  > "$TSV"
cat -A "$TSV" | head -3   # deve mostrare un ^I fra le due colonne
bash .claude/skills/muta/muta.sh src/shared/domain.ts "$TSV" src/shared/domain.test.ts
```

Atteso: sei `uccisa`. Il totale dei test va letto a ogni giro — `FILE SCARTATO` si riconosce solo
dal totale che cala, e non è una guardia inerte ma una prova non eseguita; `ESPRESSIONE NON
APPLICATA` vuol dire che il `perl` non ha combaciato, e si torna al passo 13.

Se una sopravvive, le tre letture possibili in ordine di frequenza in questa repo sono: manca un
caso al limite (qui sarebbe l'ordinamento, che si vede solo su un fissato in cui l'ordine di
listone e quello alfabetico differiscono — il valore d'oro del passo 3 è costruito così); la
guardia è irraggiungibile per costruzione (e allora si toglie la riga, non si scrive un test più
contorto); il caso non esiste nei dati. La terza qui **non** vale, ed è una delle poche volte in
cui si può dirlo con un numero: i rientrati esistono davvero e sono 31 fra le due cartelle vere,
misurati al passo 15.

- [ ] **Passo 15: la colonna, a mano, sulla strada del listone XLSX**

Nessun test può guardare `arrived_at`: i test girano su Node e `better-sqlite3` è compilato per
l'ABI di Electron. Si guarda con `/prova-servizio`, che è l'altra strada.

`importListone` legge da `ctx` **tre** cose — `db`, `readGrid`, `backup` — e vanno riempite tutte:
un servizio provato con un `ctx` monco converte l'assenza nel proprio rifiuto e risponde
`XLSX_UNREADABLE` su un listone validissimo.

```bash
H="$(mktemp -d)/h-listone.ts"
cp .claude/skills/prova-servizio/harness.ts "$H"
echo "$H"
```

Tieni la shell aperta, o riscriviti il percorso: `$H` serve a questo passo e ai due dopo. Nel file, **sostituisci
tutto quello che sta sotto la riga `/* ------------------------------------------------------------- le prove */`**
con questo — i tre giocatori seminati dal modello vanno via, o l'import li marcherebbe come usciti
dal listone e sporcherebbe i conteggi di tre righe:

```ts
/* ------------------------------------------------------------- le prove */

import { importListone } from '/home/edoardocicognani/Code/fanta-help/src/main/services/listone-import'
import { readGrid } from '/home/edoardocicognani/Code/fanta-help/src/main/services/xlsx-reader'

// Le due cartelle hanno gli stessi otto nomi di file e contenuti diversi, e la
// 2026-27 è proprio quella che differisce: 531 giocatori di qua, 524 di là, 500
// in comune. Il nome della cartella sta accanto a ogni numero apposta.
const DATI = '/home/edoardocicognani/Code/fanta-help-dati/Quotazioni_Fantacalcio_Stagione_2026_27.xlsx'
const INPUT =
  '/home/edoardocicognani/Code/fanta-help/tools/dataset/input/Quotazioni_Fantacalcio_Stagione_2026_27.xlsx'

/** I conteggi dell'import, e la distribuzione vera della colonna sotto. */
function stampa(label: string, r: any): void {
  const righe: any[] = conn
    .prepare(
      "select arrived_at as a, count(*) as n from player where season_id = '2026-27' group by a order by a",
    )
    .all()
  console.log(
    `${label}  added ${r.added}  updated ${r.updated}  delisted ${r.delisted}  restored ${r.restored}`,
  )
  console.log(`        arrived_at: ${righe.map((x) => `${x.a}×${x.n}`).join('   ')}`)
}

void (async () => {
  const ctx = { db, readGrid, backup: async () => '/dev/null' }
  stampa('1 dati ', await importListone({ filePath: DATI, seasonId: '2026-27' }, ctx))
  stampa('2 input', await importListone({ filePath: INPUT, seasonId: '2026-27' }, ctx))
  stampa('3 input', await importListone({ filePath: INPUT, seasonId: '2026-27' }, ctx))
  stampa('4 dati ', await importListone({ filePath: DATI, seasonId: '2026-27' }, ctx))
})()
```

`void (async () => { … })()`: `run.sh` impacchetta in CJS e un `await` al primo livello muore con
un errore del bundler che sembra un problema di configurazione. Gli `import` invece restano dove
sono, li issa esbuild.

```bash
bash .claude/skills/prova-servizio/run.sh "$H"   # $H è il percorso stampato sopra
```

Atteso, e sono i numeri misurati l'8 settembre 2026 con `collectRows` vero sulle due cartelle:

```
1 dati    added 531  updated 0    delisted 0   restored 0
        arrived_at: t1×531
2 input   added 24   updated 500  delisted 31  restored 0
        arrived_at: t1×531   t2×24
3 input   added 0    updated 524  delisted 0   restored 0
        arrived_at: t1×531   t2×24
4 dati    added 0    updated 531  delisted 24  restored 31
        arrived_at: t1×500   t2×24   t4×31
```

`t1…t4` sono quattro millisecondi diversi, non quattro valori da confrontare: ogni import legge un
workbook da mezzo migliaio di righe e ci mette molto più di un millisecondo, quindi i gruppi non si
fondono. Quello che conta sono **quanti** gruppi ci sono e con quante righe dentro.

Le due righe che provano i due errori sono la 3 e la 4. La 3: dopo un reimport identico la
distribuzione **non si muove**. La 4: i 31 rientrati escono dal gruppo di partenza e finiscono in
uno nuovo — 500 + 24 + 31 = 555 righe, che è la stessa aritmetica con cui la spec §1 aveva contato
le 555 righe del database di sviluppo.

- [ ] **Passo 16: e adesso rompilo, che un harness in un verso solo non prova niente**

I numeri giusti li stampa anche un harness che non guarda niente. Le due rotture, una per volta,
rimettendo a posto dopo ognuna:

1. In `listone-import.ts`, sposta `arrivedAt: now` dentro `columns` (cioè nel `set`) e rilancia.
   Atteso: la riga 3 diventa **un gruppo solo, `t3×555`** — tutte le righe della stagione
   ridatate, e «nuovo a gennaio» che vuol dire «tutti». È il primo errore, visto.
2. Rimetti a posto, poi commenta il ciclo `for (const back of diff.restoring)` e rilancia. Atteso:
   la riga 4 resta a **`t1×531   t2×24`** con `restored 31` stampato accanto — l'import dichiara
   trentuno rientrati e non ne timbra nessuno. È il secondo errore, quello che non fallisce niente
   e che si vede solo così.

Rimetti a posto tutto e rilancia una terza volta: devono tornare i numeri del passo 15.

```bash
git diff --stat src/main/services/listone-import.ts
```

Atteso: le sole modifiche dei passi 9 e 10. Se il diff è più grande, una delle due rotture è
rimasta dentro.

- [ ] **Passo 17: le altre due strade, che passano da `writeSeason`**

L'import della cartella e quello del dataset scrivono i giocatori attraverso `writeSeason`, quindi
il passo 15 non li ha toccati: hanno il loro upsert condiviso e due cicli dei rientrati loro.

`importFolder` legge da `ctx` **quattro** cose — `db`, `readGrid`, `listDir`, `backup` —
e `importDataset` due, `db` e `backup`, più un `emit` facoltativo.

Copia un secondo harness dal modello — `H2="$(mktemp -d)/h-cartella.ts"; cp .claude/skills/prova-servizio/harness.ts "$H2"; echo "$H2"` — e sostituisci di nuovo tutto sotto `/* … le prove */`:

```ts
/* ------------------------------------------------------------- le prove */

import { readdirSync } from 'node:fs'
import { importFolder } from '/home/edoardocicognani/Code/fanta-help/src/main/services/folder-import'
import { importDataset } from '/home/edoardocicognani/Code/fanta-help/src/main/services/dataset-import'

const DATI = '/home/edoardocicognani/Code/fanta-help-dati'
const INPUT = '/home/edoardocicognani/Code/fanta-help/tools/dataset/input'
const OUTPUT = '/home/edoardocicognani/Code/fanta-help/tools/dataset/output'

function stampa(label: string, r: any): void {
  const righe: any[] = conn
    .prepare(
      "select arrived_at as a, count(*) as n from player where season_id = '2026-27' group by a order by a",
    )
    .all()
  console.log(
    `${label}  added ${r.added}  updated ${r.updated}  delisted ${r.delisted}  restored ${r.restored}`,
  )
  console.log(`        arrived_at: ${righe.map((x) => `${x.a}×${x.n}`).join('   ')}`)
}

void (async () => {
  const ctxF = {
    db,
    readGrid,
    listDir: (dir: string) => readdirSync(dir),
    backup: async () => '/dev/null',
  }
  stampa('1 cartella dati ', await importFolder({ dir: DATI }, ctxF))
  stampa('2 cartella input', await importFolder({ dir: INPUT }, ctxF))
  stampa('3 cartella input', await importFolder({ dir: INPUT }, ctxF))
  stampa('4 cartella dati ', await importFolder({ dir: DATI }, ctxF))

  // `force` non serve — la versione installata dalla cartella è 'xlsx-folder' e
  // non combacerà mai con quella del manifest — ma lo dico esplicito perché il
  // ramo «già aggiornato» torna zero dappertutto e si legge come un import che
  // non ha fatto niente.
  stampa(
    '5 dataset       ',
    await importDataset({ dir: OUTPUT, seasonId: '2026-27', force: true }, { db, backup: async () => '/dev/null' }),
  )
})()
```

`readGrid` va importato anche qui (stessa riga del passo 15). Ci vogliono un paio di minuti: ogni
import di cartella apre otto workbook.

Atteso:

```
1 cartella dati    added 531  updated 0    delisted 0   restored 0    →  u1×531
2 cartella input   added 24   updated 500  delisted 31  restored 0    →  u1×531  u2×24
3 cartella input   added 0    updated 524  delisted 0   restored 0    →  u1×531  u2×24
4 cartella dati    added 0    updated 531  delisted 24  restored 31   →  u1×500  u2×24  u4×31
5 dataset          added 0    updated 524  delisted 31  restored 24   →  u1×500  u4×31  u5×24
```

La riga 3 prova i `values` di `writeSeason`; la 4 prova il ciclo dei rientrati di
`folder-import.ts`; la 5 prova quello di `dataset-import.ts`, e i suoi 24 rientrati sono
esattamente i 24 che il passo 4 aveva marcato. Se `tools/dataset/output` non esiste su questa
macchina, la 5 muore leggendo il manifest: si costruisce con `npm run dataset:build`, e se non si
vuole, si salta la 5 **dicendolo** nel resoconto finale — un passo saltato in silenzio è una
strada non provata che sembra provata.

E anche qui il verso rotto: sposta `arrivedAt: now` dentro `columns` in `writeSeason` e rilancia.
Atteso, la riga 3 diventa un gruppo solo da 555. Rimetti a posto.

- [ ] **Passo 18: la riga del documento 2**

`docs/02-flussi-e-schermate.md:381` descrive cosa mostrano le anteprime e adesso ne descrive una
metà sola. È **una** frase, dentro un periodo lungo:

> confrontano col listone installato prima di scrivere — quanti nuovi, quanti aggiornati, chi esce, con i nomi —

diventa

> confrontano col listone installato prima di scrivere — quanti nuovi, quanti aggiornati, chi esce e chi entra, con i nomi —

Il resto del paragrafo non si tocca: il resoconto dell'import del dataset elenca ancora «nuovi,
aggiornati, in uscita, rientrati», che è vero, perché nessun contratto di resoconto è cambiato.

```bash
git diff --numstat docs/02-flussi-e-schermate.md
```

Atteso: `1	1	docs/02-flussi-e-schermate.md`. Una riga cambiata e una sola: se ne compaiono di
più, il file è stato riscritto da una copia stantia e le perdite si leggono come cancellazioni
decise.

- [ ] **Passo 19: il commit, in due comandi separati**

Due comandi e non uno con la `&&`: un comando negato dal permesso non esegue **niente**, nemmeno
la parte prima della `&&`, e un `add` perso lascia il commit successivo a prendere l'indice vecchio.

```bash
git add src/shared/listone.ts src/shared/domain.ts src/shared/domain.test.ts src/shared/contracts.ts src/main/services/listone-import.ts src/main/services/dataset-import.ts src/main/services/folder-import.ts src/renderer/src/features/data/Comparison.tsx docs/02-flussi-e-schermate.md
```

```bash
git status --short
```

Atteso: nove file in `M`, nessun file non tracciato — i due harness e il TSV stanno sotto
`$(mktemp -d)`, fuori dalla repo.

```bash
git commit -m "$(cat <<'EOF'
Chi arriva a gennaio ha una data, e i rientrati ci sono dentro

`arrived_at` si riempie nei tre programmi che installano un listone, e sono due
errori opposti a doversi evitare insieme. Nell'oggetto `columns`, che è insieme
i valori e il `set` del conflitto, la data verrebbe riscritta su tutte le righe
della stagione a ogni reimport: «nuovo a gennaio» diventerebbe «tutti». Tenuta
nei soli `values`, lascia fuori i rientrati, che sono righe già esistenti e
prendono il ramo del DO UPDATE — e chi era uscito e torna è nuovo per l'asta di
gennaio quanto chi non c'era mai stato.

Quindi la data sta nei `values` e i rientrati li tocca un ciclo a parte, uno per
strada, accanto a quello che marca chi esce. Perché quel ciclo esista,
`listoneDiff` espone `restoring` come lista invece del solo contatore, e con lei
`entering` — nuovi più rientrati, ordinati — che è la stessa popolazione che la
colonna marca: una definizione sola, o le due prove divergono al primo che ne
cambia una.

L'anteprima dice adesso tutte e due le metà: «Non c'erano nel listone
precedente», troncata come la gemella e con la stessa coda che sa contare fino a
uno. Non «ad agosto»: l'app non sa che mese è.

`MAX_LEAVING_SHOWN` diventa `MAX_NAMES_SHOWN`, perché tronca due liste.

Sei mutazioni con /muta, tutte uccise, comprese le due che rifanno i due errori.
La colonna l'ha provata a mano `/prova-servizio` sulle due cartelle vere, nei due
versi: quattro import di fila lasciano 500+24+31 righe in tre gruppi, e mettendo
la data nel `set` diventano 555 in uno solo.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Nessun trailer `Release:`. La frase nuova dell'anteprima è visibile, ma è una riga dentro un flusso
che c'era già: il `minor` della fase arriva col commit dei gesti della riparazione, e vince
comunque il più alto dell'intervallo.

---

### Task 12: La riparazione attraversa l'export e l'import

> Allineato a ciò che è stato eseguito: `8b43534` (il passo 1b), `953f4ee` (il task) ed `e608f74` (il giro di correzione). Dove il brief di partenza diceva altro, i blocchi sono il codice di quei commit, compresi due commenti di `inspect` corretti dopo, in un commit a sé. I messaggi di commit invece sono quelli corretti e non quelli storici: il passo 1b porta la frase del giro di correzione, e il passo 14 comprende il giro di correzione.

Uno svincolo è l'unica riga di questa fase che **non** sta in `purchase`, e i due
posti che leggono un'annata per intero — il file JSON che si sposta fra le due
macchine e il foglio Excel che finisce in mano agli amici — la conoscono
entrambi per la stessa strada: gli acquisti. Finché non imparano anche l'altra,
`inspect` dichiara «nessun giocatore mancante» su un file che nomina gente che il
listone locale non ha (gli svincolati non sono fra gli acquisti, per costruzione),
e l'import scopre il giocatore che manca solo **dentro** la transazione, con una
frase che non lo nomina — o come `UNKNOWN`, «Qualcosa non ha funzionato», se
nessuna guardia lo ferma prima della chiave esterna di `player_release.player_id`
— dopo che l'anteprima aveva detto di sì. E il foglio dice meno dello schermo che l'ha
prodotto: la spesa e i crediti in mano non sommano più al budget, senza una
colonna che spieghi il buco.

**File:**

- Modifica: `src/shared/errors.ts` — dentro `errorMessages`, accanto a
  `SNAPSHOT_DUPLICATE_PLAYER` e `SNAPSHOT_UNKNOWN_TEAM` (su `main` sono `:404` e
  `:406`, ma i tredici codici della fase 10 li spostano: **cercali per nome**, non
  per riga)
- Modifica: `src/shared/workbook.ts:1-3` (import), `:64-138` (`workbookSheets`; il docblock 57-63 resta),
  più un blocco nuovo fra `sheetName` e quel docblock
- Modifica: `src/main/services/snapshot-io.ts:1-23` (import), `:164-187`
  (`incoherent`), `:196-288` (`inspect`), `:585-807` (`importSnapshot`, docblock
  compreso). Le righe sono contate su `main` a `3ec049d`, e questo è **l'unico
  task della fase che tocca quel file**: se non combaciano, qualcun altro ci è
  passato e va capito perché prima di scrivere
- Modifica, in un commit a parte e **prima** del resto (passo 1b):
  `src/shared/domain.ts` — un paragrafo del docblock di `groupRebuys`, e
  `SeriesRowKey` con `orderSeriesRows` subito dopo; `src/main/services/price-history.ts`
  — `readSeriesPurchases`, cioè l'import, un paragrafo del docblock e il `return`
- Test: `src/shared/domain.test.ts` — due nomi nell'import e un `describe` nuovo dopo
  quello di `groupRebuys` (passo 1b)
- Test: `src/shared/workbook.test.ts` — un blocco nuovo in fondo, più **una riga
  sola** di un test esistente (passo 2, ed è motivata lì)
- Test: `src/shared/errors.test.ts` — un `describe` nuovo per la firma a due rami
- Test: `src/shared/snapshot.test.ts` — **non si tocca**. È il valore d'oro
  dell'impronta e questo task non ha nessun motivo di sfiorarlo: il formato lo
  ha già cambiato chi ha scritto `snapshotRepair`
- Harness usa-e-getta: `$SCRATCH/h-repair-io.ts`, copiato da
  `.claude/skills/prova-servizio/harness.ts`. `SCRATCH` si assegna per esteso in
  **ogni** blocco che la usa (passo 11): il tool Bash non tiene le variabili fra un
  comando e l'altro

**Interfacce:**

- Consuma, dai task prima di questo:
  - da `@shared/domain`: `sunkOf(pricePaid: number, refund: number): number`,
    il tipo `ReleaseReason` (`'still_in_serie_a' | 'gone_from_serie_a'`) e
    `RELEASE_REASONS`
  - da `@shared/snapshot`: `SNAPSHOT_FORMAT_VERSION === 2`; il campo facoltativo
    `repair` dentro `SnapshotContent`/`SnapshotFile`, di forma
    `{ baseVersion: number; minBid: number; refundStillInSerieA: RefundPolicy; refundGoneFromSerieA: RefundPolicy; releases: SnapshotRelease[] }`
    dove ogni `SnapshotRelease` è
    `{ uuid: string; teamUuid: string; playerIdentityKey: string; playerName: string; playerTeam: string | null; purchaseUuid: string; sequence: number; pricePaid: number; refund: number; slotRole: ClassicRole; reason: ReleaseReason }`;
    e `TeamReport` con i tre campi nuovi `released: number`, `refunded: number`,
    `sunk: number`, con `left = budget − spent − sunk`
  - da `src/main/db/schema.ts`: le tabelle `repairWindow` e `playerRelease` della
    migrazione `0005`, con le colonne in camelCase — `repairWindow`:
    `uuid, leagueId, phase, openedFrom, baseVersion, baseSequence, minBid,
    refundStillInSerieA, refundGoneFromSerieA, openedAt, releasesClosedAt, closedAt`;
    `playerRelease`: `uuid, windowId, fantaTeamId, playerId, purchaseUuid,
    pricePaid, refund, slotRole, reason, sequence, boughtAt, createdAt`
- Produce, per i task dopo:
  - in `src/shared/errors.ts`: il codice nuovo
    `SNAPSHOT_DUPLICATE_RELEASE: (p: { name: string }) => string`, e
    `SNAPSHOT_UNKNOWN_TEAM` che **cambia firma** da `() => string` a
    `(p: { what: 'purchase' | 'release' }) => string`. Il suo unico chiamante è
    `snapshot-io.ts`, e questo task lo aggiorna
  - in `src/shared/workbook.ts`: `workbookSheets` produce un foglio in più,
    `Svincoli`, subito dopo `Riepilogo`, quando e solo quando il file porta
    `repair`
  - in `src/shared/domain.ts`: il tipo `SeriesRowKey`
    (`{ seasonId: string; identityKey: string; sequence: number; released: boolean }`)
    e `orderSeriesRows<T extends SeriesRowKey>(rows: readonly T[]): T[]`, che
    `readSeriesPurchases` chiama e il docblock di `sequence` del passo 9 nomina
  - **Nessun canale IPC nuovo**: il conteggio dei 72 di `docs/03` non si muove
    per questo task
- **Non** produce: nessuna modifica a `src/shared/snapshot.ts`,
  `src/shared/contracts.ts` e `src/main/services/snapshot.ts`. `canonicalize`,
  `hashOf`, `snapshotFile` e `crystallise` restano come li ha lasciati chi ha
  scritto lo schema dello snapshot, e il passo 13 lo dimostra invece di
  dichiararlo

---

- [ ] **Passo 1: il terreno, prima di scrivere una riga**

Questo task si appoggia a tre cose che non ha scritto lui. Se una manca, il task
prima non è atterrato e qui non si comincia.

```bash
cd /home/edoardocicognani/Code/fanta-help
git status --short
grep -n 'SNAPSHOT_FORMAT_VERSION = ' src/shared/snapshot.ts
grep -n 'repair:' src/shared/snapshot.ts
grep -n 'export function sunkOf' src/shared/domain.ts
grep -n 'export const repairWindow\|export const playerRelease' src/main/db/schema.ts
grep -n 'sunk' src/shared/snapshot.ts | head
npm test 2>&1 | tail -5
```

Cosa deve rispondere:

- `git status --short` **vuoto**. I passi 12 e 13 rimettono a posto le loro
  mutazioni con `git checkout --`, che riscrive dall'**indice** e non da `HEAD`: il
  lavoro del task ci arriva con un `git add` prima di mutare, ma una modifica non
  committata che c'era già se ne andrebbe. Se non è vuoto, fermati e capisci di chi
  sono.
- `SNAPSHOT_FORMAT_VERSION = 2`. Se dice `1`, lo schema dello snapshot non è
  ancora della fase 10 e metà di questo task non ha su cosa appoggiarsi.
- `repair:` presente dentro `snapshotContent`, `sunkOf` esportata da `domain.ts`,
  `repairWindow` e `playerRelease` esportate da `schema.ts`, e `sunk` fra i campi
  di `TeamReport`.
- **Annota il totale dei test** (a `1f52c81` erano **521**). Serve al passo 1b e al
  passo 10: un file di test che non compila mostra *meno* test, non test che
  falliscono, e `21 passed (21)`
  dove prima erano 29 si legge come un successo.

E la lista di cosa i servizi di questo file leggono da `ctx`, che va scritta
prima di provarli e non scoperta dentro l'harness:

| servizio | legge da `ctx` |
|---|---|
| `previewSnapshot` | `db` |
| `importSnapshot` | `db`, `backup()`, `instanceUuid` |
| `exportJson` | `db`, `chooseSaveTo()` — e scrive su disco con `node:fs` |
| `exportXlsx` | `db`, `chooseSaveTo()`, `writeGrid()` |

`chooseSnapshot` non lo tocca nessuno dei quattro: è il dialogo, e vive in
`handlers.ts`. L'harness chiama anche `reopen` e `crystallise` da
`services/snapshot.ts` e `readSeriesPurchases` da `price-history.ts`: prendono `db`
— le prime due anche l'uuid dell'attore — e nessuna delle tre legge `ctx`.

- [ ] **Passo 1b: l'ordine delle righe pluriennali, in un commit suo**

Il passo 9 importa gli acquisti rinumerandoli da 1 e lascia agli svincoli la
sequenza del file, quindi da lì le due tabelle non condividono più una
numerazione: un riacquisto rinumerato a 3 si ordinerebbe **prima** del proprio
svincolo congelato a 7. Due consumatori lo subiscono — `groupRebuys` lascia
vincere l'ultima riga dell'annata e nominerebbe chi aveva il giocatore ad agosto,
e `byPlayerNewestFirst` riordina per sola stagione con un `sort` stabile, quindi lo
storico dei prezzi a schermo eredita l'ordine com'è — e oggi `readSeriesPurchases`
ordina per sola sequenza. Va prima del resto: il docblock che il passo 9 scrive
accanto a `sequence` nomina `orderSeriesRows`, e la sezione 6 dell'harness la
esercita.

Il comparatore che viene in mente — «a parità di giocatore lo svincolo prima,
altrimenti per sequenza» — **non è un ordine** e non va usato: è la trappola «Un
comparatore che mescola due chiavi non è un ordine» del `CLAUDE.md`.

In `src/shared/domain.ts`, nel docblock di `groupRebuys`, il paragrafo che comincia
con «The overwrite is the answer» diventa:

```ts
 * The overwrite is the answer, not an accident, and it is deterministic because
 * the caller orders the rows with `orderSeriesRows`, which puts a rebuy after
 * its own release inside the annata: the last row is the January one, so the
 * cell names **who ended the annata with him**, which is the question
 * comparison 2 asks ("chi l'ha preso e a quanto"). Not by frozen `sequence`
 * alone, which a snapshot import breaks. The August price is not lost —
 * comparison 3 prints both rows.
```

Subito dopo la fine di `groupRebuys`, e prima del separatore
`/* ------------------------------ the January repair window, spec §7 */`:

```ts
/**
 * One row of the multi-annata join, reduced to what orders it.
 *
 * `released` tells a `player_release` row from a live `purchase`, and
 * `sequence` is that table's own column. After a snapshot import the two
 * tables no longer share a numbering: `importSnapshot` renumbers purchases
 * from 1, while a release keeps the sequence frozen in the file, because that
 * number is one of the eleven fields the fingerprint hashes.
 */
export type SeriesRowKey = {
  seasonId: string
  identityKey: string
  sequence: number
  released: boolean
}

/**
 * The order `readSeriesPurchases` hands to comparisons 2 and 3: annate from
 * the most recent, and inside an annata **a rebuy always after its release**.
 *
 * Both consumers depend on it without saying so. `groupRebuys` lets the last
 * row of an annata win its cell, and `byPlayerNewestFirst` sorts by season
 * only, with a stable sort, so the order inside an annata reaches the screen
 * exactly as it leaves here.
 *
 * Sorting by `sequence` alone was right in the database that ran the repair —
 * a January purchase gets `max(live, base_sequence) + 1`, above every frozen
 * release — and wrong one import later: a rebuy renumbered to 3 sorts before
 * its release frozen at 7, and the cell names whoever had the player in August.
 *
 * Three facts hold the answer up. Inside one annata a player has at most one
 * release row (`idx_release_player`, and `idx_repair_league` allows one window
 * per league) and at most one live purchase (`idx_purchase_player`); and a
 * release deletes the purchase it frees, while undoing a release deletes the
 * release. So a live purchase next to a release of the same player in the same
 * annata was written after that release. And the comparator that comes to mind
 * first — "same player: release first; otherwise by sequence" — is **not an
 * order**: it mixes two keys, closes cycles, and V8's sort gives three
 * different results for the six permutations of the same three rows (the
 * CLAUDE.md trap on comparators).
 *
 * So the key is lexicographic on attributes computed per row, which is an
 * order by construction: season descending, then an **epoch**, then sequence.
 * The epoch is 1 for a live purchase whose annata also holds a release of the
 * same player — by the three facts above that purchase came after the
 * release: the January rebuy, or an assignment made in review once the window
 * is closed — and 0 for every other row. Inside the epochs the auction order
 * is untouched.
 * The epoch looks at `(season, player)` and not at the player alone: a release
 * from last year does not turn this year's ordinary purchase into a rebuy.
 *
 * A copy, never a sort in place, like `byPlayerNewestFirst`.
 */
export function orderSeriesRows<T extends SeriesRowKey>(rows: readonly T[]): T[] {
  // Season ids are `YYYY-YY` and identity keys `fc-<n>`: neither holds a
  // space, so the pair cannot collide with another pair.
  const pair = (r: SeriesRowKey): string => r.seasonId + ' ' + r.identityKey
  const releasedIn = new Set(rows.filter((r) => r.released).map(pair))
  const epoch = (r: SeriesRowKey): number => (!r.released && releasedIn.has(pair(r)) ? 1 : 0)

  return [...rows].sort(
    (a, b) =>
      (a.seasonId < b.seasonId ? 1 : a.seasonId > b.seasonId ? -1 : 0) ||
      epoch(a) - epoch(b) ||
      a.sequence - b.sequence,
  )
}
```

In `src/shared/domain.test.ts` l'import guadagna due nomi, subito dopo
`groupRebuys,`:

```ts
  groupRebuys,
  orderSeriesRows,
  type SeriesRowKey,
```

e dopo la chiusura di `describe('groupRebuys', …)`:

```ts
describe('orderSeriesRows', () => {
  type Row = SeriesRowKey & { label: string }

  /**
   * Una riga nuova a ogni chiamata, e ogni prova si costruisce le sue. Un array
   * di modulo ordinato sul posto da una prova arriverebbe già ordinato alla
   * successiva, e l'asserzione passerebbe in tutti e due i mondi: è la trappola
   * del fissato condiviso per riferimento.
   */
  const row = (
    label: string,
    seasonId: string,
    identityKey: string,
    sequence: number,
    released: boolean,
  ): Row => ({ label, seasonId, identityKey, sequence, released })
  const labels = (rows: readonly Row[]): string[] => orderSeriesRows(rows).map((r) => r.label)

  /**
   * Il caso per cui la funzione esiste, coi numeri dell'harness dell'export:
   * dopo un import gli acquisti ripartono da 1, lo svincolo di Zaccagni resta a
   * 7 e il suo riacquisto diventa 3. Per sola sequenza il riacquisto verrebbe
   * prima, e `groupRebuys` nominerebbe chi lo aveva prima della riparazione.
   */
  it('dopo un import il riacquisto viene dopo il suo svincolo, anche con la sequenza più bassa', () => {
    expect(
      labels([
        row('Dimarco', '2026-27', 'fc-2', 1, false),
        row('Lautaro', '2026-27', 'fc-3', 2, false),
        row('Zaccagni ripreso', '2026-27', 'fc-5', 3, false),
        row('Perin svincolato', '2026-27', 'fc-6', 3, true),
        row('Zaccagni svincolato', '2026-27', 'fc-5', 7, true),
      ]),
    ).toEqual(['Dimarco', 'Lautaro', 'Perin svincolato', 'Zaccagni svincolato', 'Zaccagni ripreso'])
  })

  /**
   * Le tre righe della trappola del comparatore nel CLAUDE.md: col confronto
   * «a parità di giocatore lo svincolo prima, altrimenti per sequenza» si chiude
   * un ciclo, e il `sort` di V8 dà tre ordini diversi per le sei permutazioni.
   * Un ordine vero ne dà uno solo, qualunque sia l'ingresso.
   */
  it('è un ordine: le sei permutazioni delle stesse tre righe danno la stessa lista', () => {
    const permutazioni = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ]
    for (const p of permutazioni) {
      const tre = [
        row('Zaccagni ripreso', '2026-27', 'fc-5', 3, false),
        row('Zaccagni svincolato', '2026-27', 'fc-5', 7, true),
        row('Kean', '2026-27', 'fc-9', 5, false),
      ]
      expect(labels(p.map((i) => tre[i]))).toEqual(['Kean', 'Zaccagni svincolato', 'Zaccagni ripreso'])
    }
  })

  it('le annate dalla più recente, qualunque sia la sequenza', () => {
    expect(
      labels([
        row('Bastoni 2025-26', '2025-26', 'fc-3', 1, false),
        row('Kean 2026-27', '2026-27', 'fc-9', 40, false),
      ]),
    ).toEqual(['Kean 2026-27', 'Bastoni 2025-26'])
  })

  /**
   * Uno svincolo sposta il riacquisto della **sua** annata. Zaccagni svincolato
   * l'anno prima e comprato normalmente in questa non è un riacquisto, e resta
   * al suo posto d'asta: una chiave sul solo giocatore lo manderebbe in fondo.
   */
  it('uno svincolo di un’altra annata non sposta l’acquisto dello stesso giocatore', () => {
    expect(
      labels([
        row('Zaccagni svincolato 2025-26', '2025-26', 'fc-5', 4, true),
        row('Kean 2026-27', '2026-27', 'fc-9', 2, false),
        row('Zaccagni 2026-27', '2026-27', 'fc-5', 1, false),
      ]),
    ).toEqual(['Zaccagni 2026-27', 'Kean 2026-27', 'Zaccagni svincolato 2025-26'])
  })

  /**
   * Una copia, come `byPlayerNewestFirst`: chi chiama può passare righe che
   * appartengono a qualcun altro.
   */
  it('non riordina l’array che riceve', () => {
    const righe = [row('secondo', '2026-27', 'fc-2', 2, false), row('primo', '2026-27', 'fc-1', 1, false)]
    expect(labels(righe)).toEqual(['primo', 'secondo'])
    expect(righe.map((r) => r.label)).toEqual(['secondo', 'primo'])
  })
})
```

In `src/main/services/price-history.ts` è `readSeriesPurchases` a chiamarla.
L'import di `@shared/domain`:

```ts
import { orderSeriesRows, type ClassicRole } from '@shared/domain'
```

nel docblock della funzione, il paragrafo che comincia con «L'ordine è deciso qui»
diventa:

```ts
 * L'ordine è deciso qui e non lasciato a SQLite, e lo decide `orderSeriesRows`:
 * annate dalla più recente, e dentro l'annata una ripresa di gennaio **dopo** il
 * suo svincolo, invece che a caso. Non per sola sequenza: lo svincolo tiene
 * congelata quella dell'acquisto che ha cancellato, ma un import di snapshot
 * rinumera gli acquisti da 1 e lascia gli svincoli dov'erano, quindi le due metà
 * smettono di condividere una numerazione. Si ordina in memoria e non con due
 * `orderBy`: un `ORDER BY` per query non ordina l'unione, e due liste ordinate
 * concatenate non sono una lista ordinata. `sequence` e `released` ordinano e
 * basta: fuori da qui non servono a nessuno dei due consumatori, e aggiungerle a
 * `CarriedPurchase` le farebbe passare per dati.
```

e in fondo alla funzione il `return [...bought, ...released].sort(…).map(…)`
diventa:

```ts
  return orderSeriesRows([
    ...bought.map((r) => ({ ...r, released: false })),
    ...released.map((r) => ({ ...r, released: true })),
  ]).map(
    (r): CarriedPurchase => ({
      seasonId: r.seasonId,
      teamId: r.teamId,
      teamName: r.teamName,
      identityKey: r.identityKey,
      playerName: r.playerName,
      price: r.price,
      slotRole: r.slotRole,
    }),
  )
```

```bash
cd /home/edoardocicognani/Code/fanta-help
npm run typecheck
npm test 2>&1 | tail -5
```

Il totale è quello del passo 1 **più cinque** (526). Poi `/muta`, con le cinque
mutazioni in un TSV — `descrizione`, una **tabulazione vera**, e l'espressione per
`perl -0pi -e`. Ognuna combacia una volta sola nel file; la terza è ancorata a
`epoch` perché la condizione sulla stagione compare altre due volte:

```bash
cd /home/edoardocicognani/Code/fanta-help
SCRATCH=/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/764a0867-c623-4ace-918d-12199690a7cf/scratchpad/task-12
mkdir -p "$SCRATCH"
cat > "$SCRATCH/muta-order.tsv" <<'EOF'
riacquisto non spostato (epoca sempre 0)	s/releasedIn\.has\(pair\(r\)\) \? 1 : 0/releasedIn.has(pair(r)) ? 0 : 0/
coppia sul solo giocatore	s/r\.seasonId \+ ' ' \+ r\.identityKey/r.identityKey/
annate dalla più vecchia (ancorata a epoch)	s/a\.seasonId < b\.seasonId \? 1 : a\.seasonId > b\.seasonId \? -1 : 0\) \|\|\n(\s*)epoch/a.seasonId < b.seasonId ? -1 : a.seasonId > b.seasonId ? 1 : 0) ||\n${1}epoch/
anche gli svincoli in epoca 1	s/\(!r\.released && releasedIn/(releasedIn/
ordina sul posto	s/return \[\.\.\.rows\]\.sort\(/return (rows as T[]).sort(/
EOF
bash .claude/skills/muta/muta.sh src/shared/domain.ts "$SCRATCH/muta-order.tsv" src/shared/domain.test.ts
```

Tutte e cinque devono uscire **`uccisa`**. Poi il commit, in due comandi:

```bash
cd /home/edoardocicognani/Code/fanta-help
git add src/shared/domain.ts src/shared/domain.test.ts src/main/services/price-history.ts
```

```bash
cd /home/edoardocicognani/Code/fanta-help && git commit -m "$(cat <<'EOF'
Dopo un import il riacquisto finiva prima del suo svincolo, e la tabella dei ricomprati nominava chi lo aveva prima

readSeriesPurchases ordinava acquisti e svincoli di un'annata per sola
sequenza, e nel database dove la riparazione si fa era giusto: un acquisto di
gennaio prende max(vivi, base_sequence) + 1, sopra ogni svincolo congelato. Un
import di snapshot rompe la premessa. Gli acquisti ripartono da 1, gli svincoli
tengono la sequenza del file perche' e' uno degli undici campi che l'impronta
hascia, e le due tabelle smettono di condividere una numerazione: un riacquisto
rinumerato a 3 si ordina prima del suo svincolo a 7. groupRebuys lascia vincere
l'ultima riga dell'annata e nomina la squadra sbagliata, e byPlayerNewestFirst
riordina per sola stagione con un sort stabile, quindi lo storico dei prezzi a
schermo eredita lo stesso ordine.

Il rimedio ovvio, «a parita' di giocatore lo svincolo prima, altrimenti per
sequenza», non e' un ordine: mescola due chiavi e chiude cicli. orderSeriesRows
ordina invece per una chiave calcolata per riga — stagione dalla piu' recente,
un'epoca, la sequenza — dove l'epoca vale 1 per l'acquisto vivo la cui coppia
(annata, giocatore) ha anche uno svincolo, e quell'acquisto e' per costruzione
successivo allo svincolo: il riacquisto, o un'assegnazione in revisione a
finestra chiusa. Cinque prove, fra cui le sei permutazioni delle stesse
tre righe e uno svincolo dell'anno prima che non deve spostare l'acquisto di
quest'anno; /muta ne uccide cinque su cinque, ancorate a epoch dove la stessa
condizione sulla stagione compare altre due volte nel file.

Release: patch
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

- [ ] **Passo 2: il test del foglio «Svincoli», che deve fallire**

In fondo a `src/shared/workbook.test.ts`, dopo il `describe` che c'è, aggiungi:

```ts
/**
 * Lo stesso file, ma di gennaio: la finestra di riparazione dentro.
 *
 * I due svincolati **non sono fra gli acquisti**, ed è la forma vera e non una
 * comodità del fissato: uno svincolo cancella la riga `purchase`, e qui nessuno
 * dei due è stato ricomprato.
 *
 * I tre numeri della prima riga — 23 pagati, 12 recuperati, 11 bruciati — sono
 * tutti **diversi fra loro** apposta. Due campi di un fissato con lo stesso
 * valore rendono invisibile uno scambio fra le due colonne, e qui le colonne
 * confinano. La seconda riga ha `refund === pricePaid` perché quella *è* la
 * politica «tutto», e serve a mostrare che il bruciato può essere zero senza che
 * la colonna sparisca.
 */
const riparazione: NonNullable<SnapshotFile['repair']> = {
  baseVersion: 1,
  minBid: 1,
  refundStillInSerieA: 'half',
  refundGoneFromSerieA: 'all',
  releases: [
    {
      uuid: 'ff30',
      teamUuid: 'aa01',
      playerIdentityKey: 'fc-3001',
      playerName: 'Zaccagni',
      playerTeam: 'Lazio',
      purchaseUuid: 'a7c1',
      sequence: 7,
      pricePaid: 23,
      refund: 12,
      slotRole: 'C',
      reason: 'still_in_serie_a',
    },
    {
      uuid: 'ab32',
      teamUuid: 'bb02',
      playerIdentityKey: 'fc-3002',
      playerName: 'Perin',
      playerTeam: 'Juventus',
      purchaseUuid: 'b3d9',
      sequence: 3,
      pricePaid: 9,
      refund: 9,
      slotRole: 'P',
      reason: 'gone_from_serie_a',
    },
  ],
}

const conRiparazione: SnapshotFile = { ...file, formatVersion: 2, repair: riparazione }

describe('il foglio degli svincoli, spec della fase 10 §9', () => {
  const sheets = workbookSheets(conRiparazione)

  /**
   * Subito dopo il riepilogo e prima delle schede, per la stessa ragione per
   * cui il riepilogo è primo: è l'unico foglio che attraversa tutte le squadre,
   * e una cartella di lavoro si legge dall'alto.
   */
  it('sta fra il riepilogo e le schede', () => {
    expect(sheets.map((s) => s.name)).toEqual(['Riepilogo', 'Svincoli', 'Real Fanta', 'Bomber Team'])
  })

  it('porta prezzo pagato, recuperati, bruciati e il motivo, per esteso', () => {
    expect(sheets[1].rows[0]).toEqual([
      'squadra',
      'ruolo',
      'giocatore',
      'club',
      'prezzo pagato',
      'recuperati',
      'bruciati',
      'motivo',
    ])
    // In ordine di lega, e i tre numeri sono distinti: uno scambio si vede.
    expect(sheets[1].rows[1]).toEqual([
      'Real Fanta',
      'C',
      'Zaccagni',
      'Lazio',
      23,
      12,
      11,
      'svincolato',
    ])
    expect(sheets[1].rows[2]).toEqual([
      'Bomber Team',
      'P',
      'Perin',
      'Juventus',
      9,
      9,
      0,
      'non è più in Serie A',
    ])
  })

  /**
   * L'identità che regge tutta la fase: `budget = spesi + bruciati + in mano`.
   *
   * Senza la colonna «bruciati» il foglio dà due numeri che non chiudono, e chi
   * riceve il file cerca l'errore dove non c'è. Il rimborso **non** è un
   * addendo: è la parte della spesa che si annulla, e sta nel foglio degli
   * svincoli.
   */
  it('il riepilogo guadagna i bruciati, e i tre numeri sommano al budget', () => {
    expect(sheets[0].rows[0]).toEqual([
      'squadra',
      'allenatore',
      'giocatori',
      'spesa',
      'bruciati',
      'in mano',
      'spesa portieri',
      'spesa difensori',
      'spesa centrocampisti',
      'spesa attaccanti',
    ])
    expect(sheets[0].rows[1]).toEqual(['Real Fanta', 'Edoardo', 2, 78, 11, 411, 0, 31, 0, 47])
    expect(sheets[0].rows[2]).toEqual(['Bomber Team', null, 1, 12, 0, 488, 12, 0, 0, 0])
    for (const row of sheets[0].rows.slice(1)) {
      expect((row[3] as number) + (row[4] as number) + (row[5] as number)).toBe(500)
    }
  })

  it('la scheda di una squadra chiude con totale, bruciati e in mano', () => {
    const rosa = sheets[2].rows
    expect(rosa.at(-3)).toEqual(['totale', null, null, 78])
    expect(rosa.at(-2)).toEqual(['bruciati', null, null, 11])
    expect(rosa.at(-1)).toEqual(['in mano', null, null, 411])
  })

  /**
   * Il caso che il gesto 7 dichiara legittimo: la finestra c'è, gli svincoli no.
   * Il foglio resta, con la sola intestazione, perché «nessuno ha svincolato» e
   * «non c'è stata nessuna riparazione» sono due fatti diversi, e un foglio
   * assente li confonderebbe.
   */
  it('con la finestra e zero svincoli il foglio c’è, vuoto', () => {
    const vuoto = workbookSheets({ ...conRiparazione, repair: { ...riparazione, releases: [] } })
    expect(vuoto.map((s) => s.name)).toEqual(['Riepilogo', 'Svincoli', 'Real Fanta', 'Bomber Team'])
    expect(vuoto[1].rows).toHaveLength(1)
    expect(vuoto[0].rows[1]).toEqual(['Real Fanta', 'Edoardo', 2, 78, 0, 422, 0, 31, 0, 47])
  })

  /**
   * Senza `repair` il foglio non nasce **e la colonna nemmeno**: un file di
   * settembre resta identico a sé stesso, che è la stessa regola con cui la
   * quarta chiave dell'impronta viene omessa invece che messa a `null`.
   */
  it('senza riparazione non c’è nulla di nuovo', () => {
    const agosto = workbookSheets(file)
    expect(agosto.map((s) => s.name)).toEqual(['Riepilogo', 'Real Fanta', 'Bomber Team'])
    expect(agosto[0].rows[0]).not.toContain('bruciati')
    expect(agosto[0].rows[1]).toEqual(['Real Fanta', 'Edoardo', 2, 78, 422, 0, 31, 0, 47])
  })

  /**
   * «Svincoli» è un nome di squadra plausibile, e due fogli omonimi sono un file
   * che Excel rifiuta di aprire. Non serve un ramo: il foglio nasce prima delle
   * schede, quindi il suo nome è già fra i `taken` che `sheetName` guarda.
   */
  it('una squadra che si chiama Svincoli non collide col foglio', () => {
    const collisione = workbookSheets({
      ...conRiparazione,
      teams: [conRiparazione.teams[0], { ...conRiparazione.teams[1], name: 'Svincoli' }],
    })
    expect(collisione.map((s) => s.name)).toEqual([
      'Riepilogo',
      'Svincoli',
      'Real Fanta',
      'Svincoli (2)',
    ])
  })
})
```

E **una riga sola** del test esistente «i prezzi sono numeri, non testo». Oggi
dice `for (const sheet of sheets.slice(1))`, cioè «ogni foglio dopo il primo è la
scheda di una squadra»: era vero e da questo task non lo è più. Sul fissato senza
riparazione continuerebbe a passare — il foglio degli svincoli lì non c'è — ed è
proprio il modo in cui un'assunzione sopravvive alla riga che la rende falsa.
Cambiala in:

```ts
    for (const sheet of sheets.filter((s) => s.name !== 'Svincoli').slice(1)) {
```

- [ ] **Passo 3: guardalo fallire, e leggi come**

```bash
cd /home/edoardocicognani/Code/fanta-help
npm test -- src/shared/workbook.test.ts
npm run typecheck
```

Deve fallire, e i falliti devono essere **sei su sette**, non «il file non
compila»: l'unico verde è «senza riparazione non c'è nulla di nuovo», che
asserisce il comportamento di oggi ed è la rete che il passo 4 non deve
strappare.
`conRiparazione` usa `repair`, che il tipo `SnapshotFile` conosce già dal task
dello schema. Un errore di tipo su quella chiave `npm test` però **non** lo mostra:
Vitest non controlla i tipi, quindi lo dice solo `npm run typecheck`, che qui deve
uscire verde. Se non esce, torna al passo 1 — il terreno non c'è.

- [ ] **Passo 4: `workbook.ts` impara gli svincoli**

Sostituisci la prima riga di `src/shared/workbook.ts`:

```ts
import { CLASSIC_ROLES, ROLE_LABELS, sunkOf, type ReleaseReason } from './domain'
```

Poi, subito dopo la fine della funzione `sheetName` e **prima** del docblock di
`workbookSheets` («I fogli del file, riepilogo per primo.»), inserisci:

```ts
/**
 * Le due parole della ragione congelata, spec della fase 10 §10.
 *
 * `still_in_serie_a` è «svincolato» e non «resta in Serie A»: nel foglio la
 * colonna si chiama «motivo», e le due voci devono essere due motivi, non due
 * stati. Chi legge il file sta leggendo cosa è successo, non scegliendo cosa
 * fare.
 */
const REASON_LABEL: Readonly<Record<ReleaseReason, string>> = {
  still_in_serie_a: 'svincolato',
  gone_from_serie_a: 'non è più in Serie A',
}
```

Poi riscrivi `workbookSheets` da `export function workbookSheets` alla fine del
file. **Il docblock sopra resta**: su `main` occupa le righe 57-63 e la funzione
comincia alla 64, quindi «dalla riga 57» si porterebbe via il commento senza che
niente fallisca:

```ts
export function workbookSheets(file: SnapshotFile): WorkbookSheet[] {
  const report = snapshotReport(file)
  const byTeam = new Map<string, SnapshotFile['purchases']>()
  for (const bought of file.purchases) {
    byTeam.set(bought.teamUuid, [...(byTeam.get(bought.teamUuid) ?? []), bought])
  }

  /**
   * La riparazione decide **una** cosa sola, e da lì scendono tutte e tre le
   * differenze: la colonna «bruciati» nel riepilogo, la riga «bruciati» in ogni
   * scheda, e il foglio degli svincoli.
   *
   * Sulla **finestra** e non sugli svincoli, come la quarta chiave
   * dell'impronta: una riparazione in cui nessuno ha svincolato è un caso che il
   * §6 gesto 7 benedice, e un file di settembre e una finestra vuota non devono
   * dare lo stesso foglio. Senza `repair` il file esce **identico a prima**,
   * colonna per colonna.
   */
  const repaired = file.repair !== undefined

  /**
   * `allenatore` e non `giocatore`: è come si chiama quel campo nell'app, e
   * accanto c'è `giocatori`, che sono i calciatori. Le due colonne erano il
   * singolare e il plurale della stessa parola con due significati diversi, e
   * nelle schede delle squadre `giocatore` torna a essere il calciatore — la
   * stessa parola per due cose in due fogli della stessa cartella.
   *
   * `spesa` davanti ai reparti per la stessa ragione: le quattro colonne finali
   * sono crediti, ma chi legge da sinistra ha appena incontrato un conteggio
   * («giocatori») e arriva a «portieri 32» già in modalità «conta». Nel
   * resoconto quel contesto lo dà l'ambra, qui non c'è.
   *
   * `bruciati` fra `spesa` e `in mano` perché quei tre numeri **sommano al
   * budget**: `budget = spesi + bruciati + in mano`. Senza la colonna di mezzo
   * le due che restano non chiudono più, e chi riceve il file cerca l'errore
   * dove non c'è. I crediti recuperati non stanno in fila con loro: non sono un
   * addendo, sono la parte della spesa che si è annullata, e vivono nel foglio
   * degli svincoli.
   */
  const summary: CellValue[][] = [
    [
      'squadra',
      'allenatore',
      'giocatori',
      'spesa',
      ...(repaired ? ['bruciati'] : []),
      'in mano',
      ...CLASSIC_ROLES.map((r) => `spesa ${ROLE_LABELS[r]}`),
    ],
    ...report.teams.map((team) => [
      team.name,
      team.manager,
      team.players,
      team.spent,
      ...(repaired ? [team.sunk] : []),
      team.left,
      ...CLASSIC_ROLES.map((r) => team.byRole[r].spent),
    ]),
  ]

  const sheets: WorkbookSheet[] = [{ name: 'Riepilogo', rows: summary }]

  if (file.repair !== undefined) {
    /**
     * Il foglio che attraversa le squadre, subito dopo il riepilogo.
     *
     * Prima delle schede, e non in coda: è l'unico altro foglio che risponde a
     * una domanda di tutta la lega, e chi apre il file legge dall'alto. Il
     * guadagno secondario è che «Svincoli» finisce fra i nomi già presi prima
     * che le squadre chiedano il loro, quindi una squadra chiamata davvero
     * Svincoli prende «Svincoli (2)» senza nessun ramo in più.
     *
     * Con zero svincoli resta l'intestazione da sola, ed è la risposta giusta:
     * «c'è stata una riparazione e nessuno ha liberato nessuno» è un fatto, e un
     * foglio assente lo confonderebbe con «non c'è stata nessuna riparazione».
     */
    const order = new Map(report.teams.map((t, i) => [t.uuid, i]))
    const nameOf = new Map(report.teams.map((t) => [t.uuid, t.name]))

    /**
     * Per squadra, poi per reparto, poi per prezzo: lo stesso ordine delle
     * schede. L'ordine in cui gli svincoli sono stati registrati è l'ordine di
     * una serata e nel foglio non dice più niente a nessuno.
     */
    const released = [...file.repair.releases].sort(
      (a, b) =>
        (order.get(a.teamUuid) ?? 0) - (order.get(b.teamUuid) ?? 0) ||
        CLASSIC_ROLES.indexOf(a.slotRole) - CLASSIC_ROLES.indexOf(b.slotRole) ||
        b.pricePaid - a.pricePaid ||
        (a.playerName < b.playerName ? -1 : a.playerName > b.playerName ? 1 : 0),
    )

    sheets.push({
      name: 'Svincoli',
      rows: [
        ['squadra', 'ruolo', 'giocatore', 'club', 'prezzo pagato', 'recuperati', 'bruciati', 'motivo'],
        ...released.map((r) => [
          // Il nome, e l'uuid come ripiego: uno svincolo che nomina una squadra
          // che il file non elenca non esiste — `incoherent` lo rifiuta — ma un
          // file di domani potrebbe non avere quella garanzia, e una cella con
          // dentro `undefined` è peggio di una con dentro un uuid.
          nameOf.get(r.teamUuid) ?? r.teamUuid,
          r.slotRole,
          r.playerName,
          r.playerTeam,
          r.pricePaid,
          r.refund,
          // La sottrazione non si riscrive qui: `sunkOf` è la sua unica
          // implementazione, ed è la stessa che il servizio ha usato per
          // scrivere la riga.
          sunkOf(r.pricePaid, r.refund),
          REASON_LABEL[r.reason],
        ]),
      ],
    })
  }

  for (const team of report.teams) {
    const bought = byTeam.get(team.uuid) ?? []
    /**
     * Per ruolo e poi per prezzo, non nell'ordine in cui sono stati comprati.
     *
     * Una rosa si legge per reparto: l'ordine dell'asta è l'ordine della serata
     * e nel foglio non dice più niente a nessuno. `CLASSIC_ROLES` dà l'ordine
     * P, D, C, A, che è quello di ogni altra tabella dell'app.
     */
    const rows = [...bought].sort(
      (a, b) =>
        CLASSIC_ROLES.indexOf(a.slotRole) - CLASSIC_ROLES.indexOf(b.slotRole) ||
        b.price - a.price ||
        (a.playerName < b.playerName ? -1 : a.playerName > b.playerName ? 1 : 0),
    )

    sheets.push({
      name: sheetName(
        team.name,
        sheets.map((s) => s.name),
      ),
      rows: [
        ['ruolo', 'giocatore', 'club', 'prezzo'],
        ...rows.map((p) => [p.slotRole, p.playerName, p.playerTeam, p.price]),
        // La riga dei totali, staccata da una vuota: sommata a mano da chi apre
        // il file sarebbe la prima cosa che qualcuno sbaglia. E con una
        // riparazione sono tre e non due, per la stessa aritmetica del
        // riepilogo: totale, bruciati, in mano.
        [],
        ['totale', null, null, team.spent],
        ...(repaired ? [['bruciati', null, null, team.sunk]] : []),
        ['in mano', null, null, team.left],
      ],
    })
  }

  return sheets
}
```

- [ ] **Passo 5: verde, e il foglio di settembre non si è mosso**

```bash
cd /home/edoardocicognani/Code/fanta-help
npm test -- src/shared/workbook.test.ts
git diff -- src/shared/workbook.test.ts | grep -c '^-' 
```

Tutti verdi. Il `grep -c '^-'` sul diff del file di test deve dare **2**: la riga
`---` dell'intestazione del diff e la sola riga del `for` cambiata al passo 2. Se
ne conta di più, hai riscritto un test che c'era invece di aggiungerne uno, e i
numeri del fissato di settembre — `78`, `422`, `47` — sono la prova che il foglio
degli amici non è cambiato per chi non ha fatto nessuna riparazione.

- [ ] **Passo 6: il codice nuovo, e la firma che sa dire quale delle due righe**

In `src/shared/errors.ts`, dentro `errorMessages`, sostituisci
`SNAPSHOT_UNKNOWN_TEAM` e aggiungi il codice nuovo subito sotto:

```ts
  // Due rami e non due codici: la domanda è la stessa — il file nomina una
  // squadra che non elenca — e cambia solo quale riga la nomina. Il precedente
  // della firma a due rami è DATASET_LOCKED. Senza il parametro la frase
  // direbbe «un acquisto» davanti a uno svincolo, che è la faccia più
  // economica del testo che mente.
  SNAPSHOT_UNKNOWN_TEAM: (p: { what: 'purchase' | 'release' }) =>
    p.what === 'purchase'
      ? 'Il file assegna un acquisto a una squadra che non elenca.'
      : 'Il file assegna uno svincolo a una squadra che non elenca.',
  // Il gemello di `idx_release_player`, UNIQUE su (window_id, player_id): in un
  // file c'è al più una finestra, quindi nessun giocatore svincolato due volte.
  // Un giocatore che sta sia fra gli svincoli sia fra gli acquisti invece è una
  // fotografia che l'app produce, e questo codice non lo guarda: il riacquisto
  // nella finestra (spec §0 regola 4 e §2 risposta 5, da qualunque squadra), e
  // l'assegnazione in revisione a finestra chiusa, dove `requireBuyableInWindow`
  // tace apposta — anche per uno svincolato «non è più in Serie A».
  SNAPSHOT_DUPLICATE_RELEASE: (p: { name: string }) =>
    `Nel file ${p.name} è svincolato due volte.`,
```

E in fondo a `src/shared/errors.test.ts`:

```ts
describe('SNAPSHOT_UNKNOWN_TEAM', () => {
  it('nomina l’acquisto quando è un acquisto', () => {
    expect(errorMessages.SNAPSHOT_UNKNOWN_TEAM({ what: 'purchase' })).toContain('un acquisto')
  })

  /**
   * Il ramo che serve: nei due versi, perché una firma a due rami sbagliata
   * stampa una frase vera per l'altro caso, e «acquisto» davanti a uno svincolo
   * non fallisce niente.
   */
  it('nomina lo svincolo quando è uno svincolo', () => {
    const frase = errorMessages.SNAPSHOT_UNKNOWN_TEAM({ what: 'release' })
    expect(frase).toContain('uno svincolo')
    expect(frase).not.toContain('acquisto')
  })
})
```

`errorMessages` è già nell'import in cima al file, che porta anche `releases`,
`violationMessage` e `type ErrorCode`: non serve toccarlo.

- [ ] **Passo 7: `incoherent` guadagna il gemello di `idx_release_player`, e quelli degli uuid**

In `src/main/services/snapshot-io.ts`, sostituisci il secondo ciclo di
`incoherent` (quello sugli acquisti) e aggiungi il terzo blocco:

```ts
  const bought = new Set<string>()
  const purchaseUuids = new Set<string>()
  for (const purchased of file.purchases) {
    if (!uuids.has(purchased.teamUuid)) {
      return appError('SNAPSHOT_UNKNOWN_TEAM', { what: 'purchase' })
    }
    if (bought.has(purchased.playerIdentityKey)) {
      return appError('SNAPSHOT_DUPLICATE_PLAYER', { name: purchased.playerName })
    }
    // Il gemello di `purchase.uuid` UNIQUE, da T18: nessun codice suo, perché
    // un acquisto ripetuto per uuid non ha un'azione dall'altra parte più di
    // quanto ne abbia un rimborso più grande del prezzo qui sotto.
    if (purchaseUuids.has(purchased.uuid)) return appError('SNAPSHOT_INVALID')
    bought.add(purchased.playerIdentityKey)
    purchaseUuids.add(purchased.uuid)
  }

  /**
   * Gli svincoli, con i vincoli che stanno nelle tabelle e non nello zod.
   *
   * `idx_release_player` è UNIQUE su `(window_id, player_id)` e in un file c'è
   * al più una finestra, quindi il gemello è «nessun giocatore svincolato due
   * volte» — ed è per questo che l'insieme è **suo**, e non quello degli
   * acquisti qui sopra: un giocatore può stare in tutte e due le liste, e non è
   * un file rotto. È la fotografia di un riacquisto nella finestra, o di
   * un'assegnazione in revisione a finestra chiusa — i due casi che il
   * commento di `SNAPSHOT_DUPLICATE_RELEASE` in `errors.ts` nomina — e questo
   * codice non li guarda.
   *
   * I tre numeri sono i CHECK di `player_release_refund`,
   * `player_release_price_paid` e `repair_window_min_bid`. Non hanno un codice
   * loro: le altre frasi di questa famiglia dicono cosa fare — importa l'altro
   * listone, chiedi il file giusto — mentre «il rimborso è più grande del
   * prezzo» non ha nessuna azione dall'altra parte. È un file rotto, e
   * `SNAPSHOT_INVALID` è la frase che lo dice. Senza questa guardia arriverebbe
   * da dentro la transazione come `UNKNOWN`, dopo che l'anteprima aveva detto
   * di sì.
   */
  if (file.repair !== undefined) {
    if (file.repair.minBid < 1) return appError('SNAPSHOT_INVALID')
    const released = new Set<string>()
    const releaseUuids = new Set<string>()
    for (const release of file.repair.releases) {
      if (!uuids.has(release.teamUuid)) {
        return appError('SNAPSHOT_UNKNOWN_TEAM', { what: 'release' })
      }
      if (release.pricePaid < 0 || release.refund < 0 || release.refund > release.pricePaid) {
        return appError('SNAPSHOT_INVALID')
      }
      if (released.has(release.playerIdentityKey)) {
        return appError('SNAPSHOT_DUPLICATE_RELEASE', { name: release.playerName })
      }
      // Il gemello di `idx_release_player` dal lato dell'uuid: due svincoli con
      // lo stesso uuid e giocatori diversi passerebbero il controllo qui sopra
      // e morirebbero nella transazione come `UNKNOWN`.
      if (releaseUuids.has(release.uuid)) return appError('SNAPSHOT_INVALID')
      released.add(release.playerIdentityKey)
      releaseUuids.add(release.uuid)
    }
  }

  return null
}
```

L'insieme degli svincoli è **suo**, e non quello degli acquisti. Un giocatore che
sta in tutte e due le liste non è un file rotto: è la fotografia di un riacquisto
nella finestra (spec §0 regola 4 e §2 risposta 5, da qualunque squadra), o di
un'assegnazione in revisione a finestra chiusa, dove `requireBuyableInWindow` tace
apposta. Un insieme condiviso rifiuterebbe file che l'app produce, con una frase
falsa. E `purchase.uuid` e `player_release.uuid` sono UNIQUE su tutto il database:
senza i due insiemi degli uuid, due righe con lo stesso uuid e giocatori diversi
passerebbero l'anteprima e morirebbero nella transazione.

Aggiorna anche il docblock di `incoherent`, che oggi elenca le tabelle con un
UNIQUE e degli uuid non dice niente. Diventa:

```ts
/**
 * I vincoli che lo schema zod non sa esprimere e le tabelle sì.
 *
 * La convenzione «Errori» del `CLAUDE.md` in una riga: «se una tabella ha un
 * `UNIQUE`, lo schema che la alimenta deve averlo». `fanta_team` è unica su
 * `(league_id, name)` e su `(league_id, order_index)`, `purchase` su
 * `(league_id, player_id)`, `player_release` su `(window_id, player_id)`: un
 * file che li viola passa la validazione, arriva fino a dentro la transazione,
 * e torna al renderer come `UNKNOWN` — «Qualcosa non ha funzionato» — dopo che
 * l'anteprima aveva detto di sì.
 *
 * Lo stesso vale per gli uuid: `purchase.uuid` e `player_release.uuid` sono
 * UNIQUE su tutto il database, e un file con due acquisti o due svincoli con lo
 * stesso uuid è altrettanto rotto. Ma **il controllo qui è solo dentro il
 * file**, come già per gli uuid delle squadre qui sopra: un uuid che
 * collide con un'altra lega del database resta fuori da questa funzione, e va
 * detto qui perché senza dichiararlo il prossimo lettore la crederebbe
 * completa.
 *
 * Non è un caso di scuola per il fatto che l'app non produce file simili: un
 * import esiste per leggere file che non ha scritto lui.
 */
```

Il controllo è **solo dentro il file**, e il docblock lo dichiara: un uuid che
collide con un'altra lega del database resta fuori, com'è per le squadre.

- [ ] **Passo 8: `inspect` risolve anche i giocatori degli svincoli**

Sempre in `src/main/services/snapshot-io.ts`, dentro `inspect`, sostituisci la
riga che costruisce `keys`:

```ts
  /**
   * Le chiavi degli acquisti **e degli svincoli**.
   *
   * Uno svincolato per costruzione non sta fra gli acquisti — lo svincolo
   * cancella la riga — quindi guardando i soli acquisti l'anteprima direbbe
   * «nessun giocatore mancante» su un file che nomina gente che il listone
   * locale non ha, e l'import lo scoprirebbe solo dentro la transazione, dove la
   * guardia degli svincoli risponde `SNAPSHOT_INVALID`: la frase sbagliata, su un
   * file ben formato, dopo un sì.
   */
  const named = [...file.purchases, ...(file.repair?.releases ?? [])]
  const keys = [...new Set(named.map((p) => p.playerIdentityKey))]
```

e, **subito dopo** il ciclo `for (const bought of file.purchases)` e **prima**
del `if (missing.length === 0 && changedRole.length > 0)`, aggiungi:

```ts
  /**
   * Gli svincoli cercano il giocatore e **non** il suo ruolo.
   *
   * L'invariante 6 lega `purchase.slot_role` al ruolo del giocatore, e il ciclo
   * qui sopra la difende. Per uno svincolo quella regola non esiste, ed è
   * deliberato: `player_release.slot_role` è congelato apposta perché l'upsert
   * del listone riscrive `player.role_classic`, e uno svincolo riletto a marzo
   * deve continuare a dire quale slot si era liberato allora. Confrontarlo col
   * listone di adesso rifiuterebbe un file corretto — che è il difetto opposto,
   * e più difficile da vedere, di quello che il ciclo sopra previene.
   */
  const purchasedKeys = new Set(file.purchases.map((p) => p.playerIdentityKey))
  for (const released of file.repair?.releases ?? []) {
    // Un giocatore ricomprato, o assegnato in revisione dopo lo svincolo, sta in
    // tutte e due le liste con la stessa chiave: il ciclo degli acquisti qui sopra
    // l'ha già contato una volta, se manca, e ricontarlo qui direbbe «2 giocatori»
    // per uno solo.
    if (purchasedKeys.has(released.playerIdentityKey)) continue
    if (!ids.has(released.playerIdentityKey)) missing.push(released.playerName)
  }
```

L'ordine conta: `SNAPSHOT_ROLE_CHANGED` esce solo `if (missing.length === 0)`, e
un nome mancante fra gli svincoli deve poter vincere su un ruolo cambiato fra gli
acquisti — «questo giocatore non c'è» è più urgente di «questo giocatore è
cambiato». Se metti il ciclo dopo quel controllo, il file col ruolo cambiato
nasconde quello col giocatore mancante.

E una chiave che sta **anche** fra gli acquisti si salta: con un riacquisto lo
stesso giocatore è in tutte e due le liste, il ciclo degli acquisti l'ha già
contato se manca, e ricontarlo farebbe dire al rifiuto «2 giocatori del file non
sono nel listone … Fantasma, Fantasma» per uno solo. Si salta per chiave e non per
nome: due giocatori diversi possono chiamarsi uguale nel file.

- [ ] **Passo 9: `importSnapshot` scrive la finestra e i suoi svincoli**

Prima gli import, in cima al file. Aggiungi `randomUUID` e le due tabelle:

```ts
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { and, eq, inArray, ne, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import type { Input, Output } from '@shared/contracts'
import { canCarryFrom, type ClassicRole } from '@shared/domain'
import { appError, DomainError, raise } from '@shared/errors'
import { snapshotFile, SNAPSHOT_FORMAT_VERSION, type SnapshotFile } from '@shared/snapshot'
import type { CellValue } from '@shared/sheet'
import { workbookSheets } from '@shared/workbook'
import type { Db } from '../db/client'
import { log } from './log'
import { readSnapshot } from './snapshot'
import {
  fantaTeam,
  league,
  leagueSeries,
  leagueSlot,
  leagueSnapshot,
  player,
  playerRelease,
  purchase,
  repairWindow,
  season,
  teamLineage,
} from '../db/schema'
```

Poi, nel docblock di `importSnapshot`, il paragrafo che comincia con «**La
cancellazione tocca più di quello che questo file scrive.**» diventa due. Non si
inserisce un inciso dopo «piani e snapshot»: lì la frase continua con la lega
pluriennale, e l'inciso la spezzerebbe. E «e il formato non cambia» se ne va, in
un task che il formato lo cambia:

```ts
 * **La cancellazione tocca più di quello che questo file scrive.** La cascata
 * porta via squadre, acquisti, obiettivi, piani e snapshot — e da quando esiste
 * la lega pluriennale anche il `series_id` dell'annata e ogni riga di
 * `team_lineage` che tocchi una sua squadra, in entrata *o* in uscita, perché
 * `ON DELETE cascade` sta su tutti e due i lati. Quelle due cose il file non le
 * porta: non sono nel formato. Si leggono qui prima della cancellazione, per
 * uuid, e si riscrivono dopo l'inserimento — quelle che ancora reggono. Le altre
 * l'anteprima le ha già contate.
 *
 * La stessa cascata porta via la finestra di riparazione e i suoi svincoli, per
 * `repair_window.league_id` e poi per `player_release.window_id`: per questo gli
 * uuid degli svincoli del file non collidono con quelli della lega sostituita,
 * che muore in questa stessa transazione.
```

Poi, **subito dopo** il ciclo che inserisce gli acquisti e **prima**
dell'`insert(leagueSnapshot)`, inserisci:

```ts
    /**
     * La riparazione, dopo le squadre e dopo gli acquisti.
     *
     * Dopo perché entrambe le chiavi esterne di `player_release` guardano lì —
     * `fanta_team_id` e, per il tramite della finestra, la lega — e perché
     * `base_sequence` si legge dal ciclo appena finito.
     *
     * **`phase: 'done'`** e non altro: il file è una fotografia
     * cristallizzata, e una finestra che atterrasse in `release` o in `bidding`
     * prometterebbe uno svincolo o un acquisto dentro una lega che entra
     * `closed`. `opened_from: 'closed'` per la stessa ragione, ed è l'unica
     * risposta che non mente: da `done` non si annulla più niente, quindi quel
     * campo qui è memoria e non un'uscita.
     *
     * **L'uuid della finestra nasce qui.** Non sta nel file — `snapshotRepair`
     * porta le regole e gli svincoli, non l'identità della riga — e non serve
     * che le due macchine siano d'accordo: quell'uuid non entra nell'impronta,
     * al contrario di quelli degli svincoli, che il file porta e che
     * `canonicalize` ordina.
     *
     * **I tre timbri sono `snapshot.createdAt`**, che sta nella busta e non nel
     * contenuto: l'orario vero non è nel file perché nessun timestamp entra
     * nell'impronta — con `closedAt` dentro, due macchine che registrano la
     * stessa riparazione darebbero due `contentHash` diversi. Uguali fra loro
     * soddisfano `repair_window_phase_times`, che a fase `done` pretende
     * entrambi non nulli, ed è un CHECK immediato: fase e timbri devono
     * viaggiare nello stesso INSERT.
     */
    if (file.repair !== undefined) {
      const stamp = file.snapshot.createdAt
      const windowId = tx
        .insert(repairWindow)
        .values({
          uuid: randomUUID(),
          leagueId,
          phase: 'done',
          openedFrom: 'closed',
          baseVersion: file.repair.baseVersion,
          /**
           * La sequenza più alta fra gli acquisti appena scritti, che è
           * `sequence` perché il ciclo li ha rinumerati da 1: al termine vale
           * esattamente quanti ne sono entrati. Con zero acquisti vale 0, ed è
           * giusto — non c'è niente che preceda la finestra. **Non è un
           * confine**: un giocatore può stare sia fra gli svincoli sia fra gli
           * acquisti di questo stesso file — il riacquisto nella finestra è
           * legittimo — quindi un acquisto di gennaio può stare fra quelli
           * appena rinumerati, e a fase `done` nessuno lo usa per separare un
           * acquisto di gennaio da uno di settembre — `openRepairWindowOf`
           * scarta le finestre `done`, e `closeWindow` da `done` rifiuta. Il
           * valore resta quello della spec §9, `max(sequence)` degli acquisti
           * importati.
           */
          baseSequence: sequence,
          minBid: file.repair.minBid,
          refundStillInSerieA: file.repair.refundStillInSerieA,
          refundGoneFromSerieA: file.repair.refundGoneFromSerieA,
          openedAt: stamp,
          releasesClosedAt: stamp,
          closedAt: stamp,
        })
        .returning({ id: repairWindow.id })
        .get().id

      for (const released of file.repair.releases) {
        const teamId = teamIds.get(released.teamUuid)
        const playerId = ids.get(released.playerIdentityKey)
        // Nessuno dei due può mancare: `inspect` risolve anche le chiavi degli
        // svincoli e rifiuta prima della transazione, e `incoherent` ha già
        // preteso che la squadra sia fra quelle elencate.
        if (teamId === undefined || playerId === undefined) raise('SNAPSHOT_INVALID')
        tx.insert(playerRelease)
          .values({
            uuid: released.uuid,
            windowId,
            fantaTeamId: teamId,
            playerId,
            purchaseUuid: released.purchaseUuid,
            pricePaid: released.pricePaid,
            refund: released.refund,
            slotRole: released.slotRole,
            reason: released.reason,
            /**
             * **La sequenza non si rinumera**, al contrario di quella degli
             * acquisti qui sopra, e la ragione è l'impronta.
             *
             * `sequence` è uno degli undici campi di `snapshotRelease`,
             * lo svincolo entra intero in `canonicalize`, e `buildContent` la
             * rilegge da `player_release.sequence`: rinumerarla darebbe a
             * quest'annata, ricristallizzata, un `contentHash` diverso da quello
             * del file. Il prezzo è che da qui acquisti e svincoli non
             * condividono più una numerazione, quindi l'ordine fra un riacquisto
             * e il suo svincolo non si ricava confrontando le due sequenze: lo
             * decide `orderSeriesRows`, che `readSeriesPurchases` chiama.
             */
            sequence: released.sequence,
            // La stessa divisione dei timbri della finestra: `bought_at` è
            // contenuto che il file non porta e si ancora alla fotografia,
            // `created_at` è quando questa riga è nata su questa macchina, come
            // per gli acquisti qui sopra.
            boughtAt: stamp,
            createdAt: now,
          })
          .run()
      }
    }
```

Infine, nel `log(...)` in fondo alla transazione, aggiungi una riga al payload
subito dopo `purchases`:

```ts
        purchases: file.purchases.length,
        // Nel registro, per la stessa ragione degli appaiamenti: «quanti
        // svincoli portava quel file» è una domanda che ci si fa mesi dopo.
        releases: file.repair?.releases.length ?? 0,
```

- [ ] **Passo 10: typecheck, lint e test**

```bash
cd /home/edoardocicognani/Code/fanta-help
npm run typecheck
npm run lint
npm test 2>&1 | tail -5
```

Il totale dei test deve essere quello del passo 1b **più** i sette del foglio e i
due della firma a due rami: **535**. Un totale più basso vuol dire un file che
Vitest ha scartato, non un test che passa. `npm run typecheck` deve girare tutte e
due le metà, e `npm run lint` esce a zero con `--max-warnings 0`: nessuno dei due
lo implica `npm test`.

- [ ] **Passo 11: `/prova-servizio`, il verso che deve reggere**

L'harness vive in `$SCRATCH`, i file che scrive in `$SCRATCH/tmp`: una
sottocartella, perché l'harness la svuota a ogni giro, e nella sua stessa
cartella cancellerebbe anche sé stesso.

```bash
cd /home/edoardocicognani/Code/fanta-help
SCRATCH=/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/764a0867-c623-4ace-918d-12199690a7cf/scratchpad/task-12
mkdir -p "$SCRATCH"
cp .claude/skills/prova-servizio/harness.ts "$SCRATCH/h-repair-io.ts"
```

In fondo a `$SCRATCH/h-repair-io.ts`, al posto del commento `// TODO` e del
`console.log` con cui il modello finisce. Il modello importa già `readFileSync` da
`node:fs`, e un secondo `import { readFileSync }` è un doppione che esbuild
rifiuta: qui entra come `readFileSyncFs`. `TMP` è scritto per esteso, perché
`SCRATCH` è una variabile di bash:

```ts
import { writeFileSync, readFileSync as readFileSyncFs, rmSync, mkdirSync } from 'node:fs'
import {
  previewSnapshot,
  importSnapshot,
  exportJson,
  exportXlsx,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/snapshot-io'
import {
  reopen,
  crystallise,
  contentHash,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/snapshot'
import { readSeriesPurchases } from '/home/edoardocicognani/Code/fanta-help/src/main/services/price-history'

// `$SCRATCH/tmp` per esteso: `SCRATCH` e' una variabile di bash e qui non esiste.
// Una sottocartella e non `$SCRATCH` stessa, perche' le due righe dopo la
// svuotano: nella cartella dell'harness cancellerebbero anche l'harness. E si
// svuota a ogni giro perche' i nomi sono fissi, e un file che un giro non
// riscrive restava dal giro prima e si leggeva come se fosse di questo.
const TMP = '/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/764a0867-c623-4ace-918d-12199690a7cf/scratchpad/task-12/tmp'
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })

// Due giocatori che non sono fra gli acquisti: e' la forma vera di uno
// svincolato, non una comodita' del fissato.
const ZACCAGNI = player('2026-27', 1, 'Zaccagni', 'C')
const PERIN = player('2026-27', 1, 'Perin', 'P')

/** Il timbro della fotografia: e' anche quello che i tre campi della finestra prendono. */
const CREATO = 1725100000000

// Due costanti per gli acquisti: servono alle due prove degli uuid, al
// riacquisto e al fantasma ricomprato, che passano `purchases` in `extra`.
const ACQ1 = {
  uuid: 'acq-1',
  teamUuid: 'sq-a',
  playerIdentityKey: `fc-${D}`,
  playerName: 'Dimarco',
  playerTeam: 'Inter',
  price: 31,
  slotRole: 'D',
}
const ACQ2 = {
  uuid: 'acq-2',
  teamUuid: 'sq-b',
  playerIdentityKey: `fc-${A}`,
  playerName: 'Lautaro',
  playerTeam: 'Inter',
  price: 84,
  slotRole: 'A',
}

function fileFor(repair: unknown, extra: Record<string, unknown> = {}) {
  return {
    format: 'fanta-help/league-snapshot',
    formatVersion: 2,
    producedBy: { instanceUuid: 'altra-macchina', label: 'Portatile', role: 'admin' },
    snapshot: { uuid: 'snap-gennaio', version: 2, createdAt: CREATO, contentHash: 'sha256:xyz' },
    league: {
      uuid: 'lega-2026',
      name: 'Fanta fotta',
      seasonId: '2026-27',
      mode: 'classic',
      auctionFormat: 'call',
      budget: 500,
      minBid: 1,
      defenseModifier: false,
      slots: { P: 3, D: 8, C: 8, A: 6 },
    },
    teams: [
      { uuid: 'sq-a', name: 'Real Fanta', manager: 'Edoardo', orderIndex: 0 },
      { uuid: 'sq-b', name: 'Bomber Team', manager: null, orderIndex: 1 },
    ],
    purchases: [ACQ1, ACQ2],
    ...(repair === undefined ? {} : { repair }),
    ...extra,
  }
}

// Club Inter, e non Lazio o Juventus: `buildContent` rilegge il club dal
// listone locale, e l'harness semina il solo club Inter. Con un altro club
// l'impronta ricristallizzata della sezione 4b differirebbe per una ragione che
// con gli uuid non c'entra. Il fissato di Vitest tiene Lazio e Juventus: li'
// non c'e' nessun listone.
const ZAC = {
  uuid: 'sv-zac',
  teamUuid: 'sq-a',
  playerIdentityKey: `fc-${ZACCAGNI}`,
  playerName: 'Zaccagni',
  playerTeam: 'Inter',
  purchaseUuid: 'acq-sparito-1',
  // Piu' alta del numero di acquisti importati: se qualcuno la rinumera si vede.
  sequence: 7,
  pricePaid: 23,
  refund: 12,
  slotRole: 'C',
  reason: 'still_in_serie_a',
}

const PER = {
  uuid: 'sv-per',
  teamUuid: 'sq-b',
  playerIdentityKey: `fc-${PERIN}`,
  playerName: 'Perin',
  playerTeam: 'Inter',
  purchaseUuid: 'acq-sparito-2',
  sequence: 3,
  pricePaid: 9,
  refund: 9,
  slotRole: 'P',
  reason: 'gone_from_serie_a',
}

const REPAIR = {
  baseVersion: 1,
  minBid: 1,
  refundStillInSerieA: 'half',
  refundGoneFromSerieA: 'all',
  releases: [ZAC, PER],
}

const gennaio = `${TMP}/snap-gennaio.json`
const agosto = `${TMP}/snap-agosto.json`
const fantasma = `${TMP}/snap-fantasma.json`
const doppio = `${TMP}/snap-doppio.json`
// Nessun file «in rosa e svincolato»: un giocatore che sta in tutte e due le
// liste e' un riacquisto, legittimo, e la sezione 6 lo importa. Al suo posto i
// due file dell'uuid ripetuto.
const uuidSvincolo = `${TMP}/snap-uuid-svincolo.json`
const uuidAcquisto = `${TMP}/snap-uuid-acquisto.json`
const rimborsoAssurdo = `${TMP}/snap-rimborso.json`
const troppoNuovo = `${TMP}/snap-v3.json`
const giro = `${TMP}/snap-giro.json`
const riacquistoFile = `${TMP}/snap-riacquisto.json`

writeFileSync(gennaio, JSON.stringify(fileFor(REPAIR)))
writeFileSync(agosto, JSON.stringify(fileFor(undefined)))
writeFileSync(
  fantasma,
  JSON.stringify(fileFor({ ...REPAIR, releases: [{ ...ZAC, playerIdentityKey: 'fc-99999', playerName: 'Fantasma' }] })),
)
writeFileSync(doppio, JSON.stringify(fileFor({ ...REPAIR, releases: [ZAC, { ...ZAC, uuid: 'sv-zac-2' }] })))
// Due giocatori diversi (Zaccagni e Perin), lo stesso uuid di svincolo: il
// controllo per `playerIdentityKey` non lo vede, serve l'insieme degli uuid.
writeFileSync(
  uuidSvincolo,
  JSON.stringify(fileFor({ ...REPAIR, releases: [ZAC, { ...PER, uuid: 'sv-zac' }] })),
)
// Stessa forma dal lato degli acquisti: Dimarco e Lautaro, con lo stesso uuid.
writeFileSync(
  uuidAcquisto,
  JSON.stringify(fileFor(REPAIR, { purchases: [ACQ1, { ...ACQ2, uuid: 'acq-1' }] })),
)
writeFileSync(rimborsoAssurdo, JSON.stringify(fileFor({ ...REPAIR, releases: [{ ...ZAC, refund: 99 }] })))
writeFileSync(troppoNuovo, JSON.stringify(fileFor(REPAIR, { formatVersion: 3 })))

const ctx: any = {
  db,
  instanceUuid: ME,
  backup: async () => '/tmp/finto-backup.db',
  chooseSaveTo: async (name: string) => `${TMP}/${name}`,
  chooseSnapshot: async () => null,
  writeGrid: async (fileName: string, sheets: { name: string; rows: unknown[][] }[]) => {
    console.log(`     XLSX ${fileName} -> ${sheets.map((s) => s.name).join(' | ')}`)
    console.log(`     Svincoli riga 1: ${JSON.stringify(sheets.find((s) => s.name === 'Svincoli')?.rows[1])}`)
  },
}

async function provaAsync(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    const out = await fn()
    console.log(`OK   ${label}  ${JSON.stringify(out)}`)
  } catch (e: any) {
    console.log(`RIF  ${label} -> ${e?.appError?.code ?? e?.constructor?.name} :: ${e?.message}`)
  }
}

// Finestre e svincoli per intero, gli acquisti come numero.
const stato = () => ({
  finestre: conn
    .prepare(
      'select phase, opened_from as da, base_version as bv, base_sequence as bs, min_bid as mb,' +
        ' refund_still_in_serie_a as still, refund_gone_from_serie_a as gone,' +
        ' opened_at as ap, releases_closed_at as chiusi, closed_at as fine from repair_window',
    )
    .all(),
  svincoli: conn
    .prepare(
      'select uuid, price_paid as pagato, refund as reso, slot_role as ruolo, reason as motivo,' +
        ' sequence as seq, bought_at as comprato, created_at as nato from player_release order by uuid',
    )
    .all(),
  acquisti: (conn.prepare('select count(*) as n from purchase').get() as any).n,
})

void (async () => {
  // --- 1. il file che nomina un giocatore che il listone non ha ---
  await provaAsync('anteprima, svincolato fantasma: lo deve VEDERE', async () => {
    const p = await previewSnapshot({ filePath: fantasma }, ctx)
    return { missing: p.missing, totale: p.missingTotal, rifiuto: p.refusal?.code }
  })
  await provaAsync('import, svincolato fantasma', () => importSnapshot({ filePath: fantasma }, ctx))

  // --- 2. i file incoerenti (il riacquisto non e' fra questi: e' la sezione 6) ---
  await provaAsync('import, stesso giocatore svincolato due volte', () =>
    importSnapshot({ filePath: doppio }, ctx),
  )
  await provaAsync('import, rimborso piu grande del prezzo', () =>
    importSnapshot({ filePath: rimborsoAssurdo }, ctx),
  )
  await provaAsync('import, uuid di svincolo ripetuto (giocatori diversi)', () =>
    importSnapshot({ filePath: uuidSvincolo }, ctx),
  )
  await provaAsync('import, uuid di acquisto ripetuto (giocatori diversi)', () =>
    importSnapshot({ filePath: uuidAcquisto }, ctx),
  )
  await provaAsync('anteprima, file di una versione piu nuova', async () => {
    const p = await previewSnapshot({ filePath: troppoNuovo }, ctx)
    return p.version
  })

  console.log('prima:', JSON.stringify(stato()))

  // --- 3. il caso normale ---
  await provaAsync('import del file di gennaio', () => importSnapshot({ filePath: gennaio }, ctx))
  console.log('dopo:', JSON.stringify(stato(), null, 1))
  console.log('adesso e:', Date.now())

  // --- 4. il giro completo: esporta, rileggi, e guarda se `repair` e sopravvissuto ---
  // Il percorso del JSON riesportato e' quello che `exportJson` rende, letto
  // dentro `provaAsync` — non un nome scritto a mano, che a import rifiutato
  // leggerebbe il file di un giro prima.
  let dove = conn.prepare("select id from league where uuid='lega-2026'").get() as { id: number } | undefined
  let exportedPath: string | undefined
  if (dove === undefined) {
    console.log('     nessuna lega da esportare')
  } else {
    await provaAsync('export JSON della lega importata', async () => {
      const out = await exportJson({ leagueId: dove!.id }, ctx)
      exportedPath = out?.path
      return out
    })
    await provaAsync('export XLSX della lega importata', () => exportXlsx({ leagueId: dove!.id }, ctx))
    if (exportedPath === undefined) {
      console.log('     nessun file esportato da rileggere')
    } else {
      const riletto = JSON.parse(readFileSyncFs(exportedPath, 'utf8'))
      console.log('     nel file riesportato:', JSON.stringify(riletto.repair?.releases?.length))
      writeFileSync(giro, JSON.stringify(riletto))
      await provaAsync('reimport del file riesportato', () => importSnapshot({ filePath: giro }, ctx))
      console.log('dopo il giro:', JSON.stringify(stato()))
    }
  }

  // --- 4b. riapri + cristallizza sulla lega reimportata, e confronta
  // l'impronta con quella del file esportato alla sezione 4 ---
  dove = conn.prepare("select id from league where uuid='lega-2026'").get() as { id: number } | undefined
  if (dove === undefined) {
    console.log('     nessuna lega da ricristallizzare')
  } else {
    let hashNuovo: string | undefined
    await provaAsync('riapri', async () => reopen({ leagueId: dove!.id }, db, ME))
    await provaAsync('cristallizza', async () => {
      const dettaglio = crystallise({ leagueId: dove!.id }, db, ME)
      hashNuovo = dettaglio.contentHash
      return dettaglio.version
    })
    const hashFile =
      exportedPath === undefined ? undefined : contentHash(JSON.parse(readFileSyncFs(exportedPath, 'utf8')))
    console.log('     impronta ricristallizzata:', hashNuovo)
    console.log('     impronta del file        :', hashFile)
    console.log('impronta:', hashNuovo !== undefined && hashNuovo === hashFile ? 'uguale' : 'diversa')
  }

  // --- 5. la sostituzione con un file senza riparazione ---
  await provaAsync('import del file di agosto, stessa lega', () =>
    importSnapshot({ filePath: agosto }, ctx),
  )
  console.log('dopo agosto:', JSON.stringify(stato()))

  // --- 6. il riacquisto: lo stesso giocatore fra gli svincoli e fra gli acquisti ---
  // Zaccagni, svincolato dal Real Fanta, ripreso dal Bomber Team in un unico
  // file: la fotografia porta sia la sua riga di svincolo sia il suo nuovo
  // acquisto, ed e' una fotografia che l'app produce.
  writeFileSync(
    riacquistoFile,
    JSON.stringify(
      fileFor(REPAIR, {
        purchases: [
          ACQ1,
          ACQ2,
          {
            uuid: 'acq-3',
            teamUuid: 'sq-b',
            playerIdentityKey: `fc-${ZACCAGNI}`,
            playerName: 'Zaccagni',
            playerTeam: 'Inter',
            price: 15,
            slotRole: 'C',
          },
        ],
      }),
    ),
  )
  await provaAsync('anteprima, il riacquisto', async () => {
    const p = await previewSnapshot({ filePath: riacquistoFile }, ctx)
    return { missing: p.missing, totale: p.missingTotal, rifiuto: p.refusal?.code ?? null }
  })
  await provaAsync('import del riacquisto', () => importSnapshot({ filePath: riacquistoFile }, ctx))
  console.log('dopo il riacquisto:', JSON.stringify(stato()))

  const nuovaLega = conn.prepare("select id from league where uuid='lega-2026'").get() as
    | { id: number }
    | undefined
  if (nuovaLega === undefined) {
    console.log('     nessuna lega per il riacquisto')
  } else {
    conn
      .prepare("insert into league_series (uuid,name,created_at,updated_at) values ('serie-riacquisto','Serie del riacquisto',?,?)")
      .run(CREATO, CREATO)
    const serie = conn.prepare("select id from league_series where uuid='serie-riacquisto'").get() as {
      id: number
    }
    conn.prepare("update league set series_id = ? where uuid='lega-2026'").run(serie.id)
    const righe = readSeriesPurchases(db, serie.id)
    console.log('     serie:', righe.map((r) => `${r.playerName} ${r.teamName} ${r.price}`).join(' | '))
  }

  // --- 7. un mancante che sta in tutte e due le liste non si conta due
  // volte. `Fantasma` (fc-99999) non e' nel listone: nello stesso file sta sia
  // fra gli acquisti (il suo riacquisto) sia fra gli svincoli, e la stessa
  // chiave d'identita' va contata una volta sola.
  const fantasmaRicomprato = `${TMP}/snap-fantasma-ricomprato.json`
  writeFileSync(
    fantasmaRicomprato,
    JSON.stringify(
      fileFor(
        { ...REPAIR, releases: [{ ...ZAC, playerIdentityKey: 'fc-99999', playerName: 'Fantasma' }, PER] },
        {
          purchases: [
            ACQ1,
            ACQ2,
            {
              uuid: 'acq-3',
              teamUuid: 'sq-b',
              playerIdentityKey: 'fc-99999',
              playerName: 'Fantasma',
              playerTeam: 'Inter',
              price: 15,
              slotRole: 'C',
            },
          ],
        },
      ),
    ),
  )
  await provaAsync('anteprima, mancante fra acquisti e svincoli', async () => {
    const p = await previewSnapshot({ filePath: fantasmaRicomprato }, ctx)
    return { missing: p.missing, totale: p.missingTotal }
  })
  await provaAsync('import, mancante fra acquisti e svincoli', () =>
    importSnapshot({ filePath: fantasmaRicomprato }, ctx),
  )
})()
```

```bash
cd /home/edoardocicognani/Code/fanta-help
SCRATCH=/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/764a0867-c623-4ace-918d-12199690a7cf/scratchpad/task-12
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-repair-io.ts"
```

Cosa deve stampare, e cosa dimostra ogni riga:

1. **`anteprima, svincolato fantasma`** → `{"missing":["Fantasma"],"totale":1,"rifiuto":"SNAPSHOT_PLAYERS_MISSING"}`.
   È il cuore del task: se `missing` è vuoto, `inspect` sta ancora guardando i
   soli acquisti.
2. **`import, svincolato fantasma`** → `RIF … SNAPSHOT_PLAYERS_MISSING :: Un
   giocatore del file non è nel listone 2026-27: Fantasma. Importa la versione
   del listone che lo contiene.` Il codice **e** la frase, e conta fino a uno.
   Se qui esce `SqliteError` o `UNKNOWN`, il rifiuto sta arrivando da dentro la
   transazione.
3. **`stesso giocatore svincolato due volte`** → `RIF … SNAPSHOT_DUPLICATE_RELEASE ::
   Nel file Zaccagni è svincolato due volte.`
4. **`rimborso piu grande del prezzo`** → `RIF … SNAPSHOT_INVALID :: Questo file
   non ha la forma di un resoconto di Fanta Help.`, non un CHECK di SQLite.
5. **`uuid di svincolo ripetuto`** e **`uuid di acquisto ripetuto`** → tutti e due
   `RIF … SNAPSHOT_INVALID`. I giocatori sono due, quindi il controllo per
   `playerIdentityKey` non li vede: li vedono i due insiemi degli uuid.
6. **`file di una versione piu nuova`** → `RIF … SNAPSHOT_FORMAT_TOO_NEW ::
   Questo file è nella versione 3 del formato e questa app arriva alla 2.
   Aggiorna Fanta Help.`
7. **`prima:`** → `{"finestre":[],"svincoli":[],"acquisti":0}`. Sette prove —
   due anteprime e cinque import rifiutati — e nessuna ha scritto niente.
8. **`import del file di gennaio`** → `OK`, e lo stato dopo deve dire:
   - una finestra sola, `phase: 'done'`, `da: 'closed'`, `bv: 1`, `mb: 1`,
     `still: 'half'`, `gone: 'all'`, e `ap`, `chiusi`, `fine` **tutti e tre**
     `1725100000000`;
   - `bs: 2`, cioè i due acquisti importati. Non 0 e non 7;
   - due svincoli, `sv-per` con `seq` **3** e `sv-zac` con `seq` **7** — le
     sequenze del file, non 1 e 2;
   - `comprato: 1725100000000` per entrambi, e `nato` un numero **di oggi**, che
     la riga `adesso e:` stampa accanto per confronto. Se coincidono, `created_at`
     sta prendendo il timbro della fotografia invece dell'adesso;
   - `"acquisti":2`.
9. **`export XLSX`** → la riga `XLSX <$SCRATCH/tmp>/fanta-fotta-v2.xlsx ->
   Riepilogo | Svincoli | Real Fanta | Bomber Team`, col percorso intero che
   `chooseSaveTo` ha reso, e la riga sotto
   `["Real Fanta","C","Zaccagni","Inter",23,12,11,"svincolato"]`. È il foglio
   provato sotto Vitest, questa volta uscito dal servizio vero — col club
   **Inter**, perché è quello che l'harness semina.
10. **`nel file riesportato: 2`**, letto dal percorso che `exportJson` ha reso, e
    il reimport riesce con `"replaced":true`: il giro export → import → export non
    perde gli svincoli, e gli uuid `sv-zac` e `sv-per`, che sono UNIQUE su tutto il
    database, non collidono perché la lega omonima muore nella stessa transazione.
    Lo stato dopo il giro deve essere di nuovo **una** finestra e **due** svincoli,
    non due finestre e quattro.
11. **La sezione 4b** → `OK   riapri  undefined`, `OK   cristallizza  3`, le due
    impronte stampate identiche (`sha256:224f2883…`) e `impronta: uguale`. È la
    prova che gli uuid degli svincoli viaggiano: `exportJson` rende la colonna
    congelata e non chiama mai `buildContent`, quindi il giro del punto 10 da solo
    non lo dice, e ricristallizzare sì.
12. **`dopo agosto`** → `{"finestre":[],"svincoli":[],"acquisti":2}`. La cascata
    funziona: sostituendo l'annata con una fotografia senza riparazione, finestra
    e svincoli se ne vanno con la lega.
13. **La sezione 6, il riacquisto** → anteprima
    `{"missing":[],"totale":0,"rifiuto":null}` — il `?? null` tiene la chiave, che
    `JSON.stringify` altrimenti toglierebbe —; import `OK` con `"purchases":3`;
    `dopo il riacquisto:` una finestra con `"bs":3`, gli svincoli `sv-per` e
    `sv-zac`, `"acquisti":3`; e la riga
    `serie: Dimarco Real Fanta 31 | Lautaro Bomber Team 84 | Perin Bomber Team 9 | Zaccagni Real Fanta 23 | Zaccagni Bomber Team 15`
    — lo svincolo di Zaccagni e **poi** il riacquisto, anche se l'import ha
    rinumerato il riacquisto a 3 e lo svincolo è rimasto a 7. **Tutte** le righe e
    non le sole di Zaccagni: filtrando su di lui, l'ordine giusto e «tutti gli
    svincoli prima di tutti gli acquisti» stamperebbero la stessa cosa.
14. **La sezione 7** → `{"missing":["Fantasma"],"totale":1}` e `RIF …
    SNAPSHOT_PLAYERS_MISSING :: Un giocatore del file non è nel listone 2026-27:
    Fantasma. Importa la versione del listone che lo contiene.` Lo stesso fantasma
    sta fra gli acquisti e fra gli svincoli, e si conta una volta.

Le sezioni 4, 4b e 6 hanno **ognuna** la sua riga di guardia per quando non c'è
una lega da guardare: senza, la 4b morirebbe con un `TypeError` fuori da
`provaAsync` e si porterebbe via le sezioni dopo, e la 6 stamperebbe una lista
vuota senza dire perché. Qui non scattano; al passo 13 sì.

- [ ] **Passo 12: lo stesso harness nel verso rotto**

Un harness eseguito in un verso solo stampa i numeri giusti anche col codice che
non protegge niente.

Prima il lavoro va **in stage**, file per file. `git checkout --` riscrive
dall'indice e non da `HEAD`: col lavoro dei passi 2-9 nell'indice il ripristino
toglie la sola mutazione; senza, se lo porta via per intero. Mai `git add -u`, `-A`
o una cartella, che dopo una mutazione metterebbero in stage anche quella; e mai
correggere un file del task mentre una mutazione è viva — si ripristina, si
corregge, si rifà il `git add`.

```bash
cd /home/edoardocicognani/Code/fanta-help
git add src/shared/errors.ts src/shared/errors.test.ts src/shared/workbook.ts src/shared/workbook.test.ts src/main/services/snapshot-io.ts
```

**La riga da rompere è la guardia del ciclo degli svincoli in `inspect`**, e non
`const named`: mutare `named` lascia vivo quel ciclo, che interroga una `ids`
costruita dalle sole chiavi degli acquisti, quindi il fantasma finirebbe fra i
mancanti identico al verso giusto e a rompersi sarebbe l'import di gennaio. Prima
si conta:

```bash
cd /home/edoardocicognani/Code/fanta-help
SCRATCH=/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/764a0867-c623-4ace-918d-12199690a7cf/scratchpad/task-12
grep -c 'if (!ids.has(released.playerIdentityKey))' src/main/services/snapshot-io.ts
sed -i 's/if (!ids.has(released.playerIdentityKey))/if (false \&\& !ids.has(released.playerIdentityKey))/' src/main/services/snapshot-io.ts
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-repair-io.ts"
```

Il `grep -c` deve dire **1** prima di sostituire: una sostituzione che colpisce
la prima di tre occorrenze — e in questa repo la prima è quasi sempre dentro un
commento — non muta niente e si legge come una guardia inerte.

Con la riga rotta cambiano due righe, dalla stessa causa:

- `anteprima, svincolato fantasma` → `{"missing":[],"totale":0}`, cioè **l'anteprima
  dice di sì** a un file che non entra. La chiave `rifiuto` sparisce: `refusal` è
  `null`, `null?.code` è `undefined`, e `JSON.stringify` la toglie — ed è per
  questo che la sezione 1, al contrario della 6, non ha `?? null`;
- `import, svincolato fantasma` → `RIF … SNAPSHOT_INVALID :: Questo file non ha la
  forma di un resoconto di Fanta Help.`, cioè la frase sbagliata su un file ben
  formato, dopo il sì. **Non** `FOREIGN KEY constraint failed`: la guardia del
  passo 9, `if (teamId === undefined || playerId === undefined)`, solleva subito
  prima dell'insert dello svincolo. Lega, squadre, acquisti e finestra sono già
  scritti, e la transazione li annulla.

Tutto il resto resta identico al passo 11, la sezione 7 compresa: la chiave del
suo fantasma sta anche fra gli acquisti, e il `continue` scatta prima della riga
mutata. Se le due esecuzioni stampano la stessa cosa, la prova non prova niente:
guarda perché prima di andare avanti.

Poi si ripristina, e si guarda che il lavoro sia ancora nell'indice:

```bash
cd /home/edoardocicognani/Code/fanta-help
git checkout -- src/main/services/snapshot-io.ts
git diff --stat
git diff --cached --stat
```

`git diff --stat` **vuoto** — nessuna mutazione rimasta — e `git diff --cached
--stat` coi cinque file del task. Sono due domande diverse: la prima da sola è
vuota anche quando il lavoro è perso.

**Il secondo verso rotto è quello della sezione 7**, il salto delle chiavi già
contate fra gli acquisti:

```bash
cd /home/edoardocicognani/Code/fanta-help
SCRATCH=/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/764a0867-c623-4ace-918d-12199690a7cf/scratchpad/task-12
grep -c 'if (purchasedKeys.has(released.playerIdentityKey)) continue' src/main/services/snapshot-io.ts
sed -i 's/if (purchasedKeys.has(released.playerIdentityKey)) continue/if (false \&\& purchasedKeys.has(released.playerIdentityKey)) continue/' src/main/services/snapshot-io.ts
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-repair-io.ts"
git checkout -- src/main/services/snapshot-io.ts
git diff --stat
```

Il `grep -c` dice **1**, e cambiano le due righe della sezione 7:
`{"missing":["Fantasma","Fantasma"],"totale":2}` e `RIF … SNAPSHOT_PLAYERS_MISSING
:: 2 giocatori del file non sono nel listone 2026-27: Fantasma, Fantasma. Importa
la versione del listone che li contiene.` — un mancante contato due volte.

**E i versi rotti delle altre prove nuove**, uno per volta, ognuno col suo `grep -c`
che dice **1** prima e lo stesso `git checkout --` dopo sul file che ha mutato. Le
righe dei due insiemi degli uuid sono gemelle: si ancorano per intero, non sul
nome dell'insieme.

- in `importSnapshot`, `uuid: released.uuid,` → `uuid: randomUUID(),`: la sezione
  4b stampa `impronta: diversa`;
- in `orderSeriesRows`, via la riga `epoch(a) - epoch(b) ||` — cioè il comparatore
  per sola sequenza: la riga della sezione 6 diventa
  `serie: Dimarco Real Fanta 31 | Lautaro Bomber Team 84 | Zaccagni Bomber Team 15 | Perin Bomber Team 9 | Zaccagni Real Fanta 23`,
  con Zaccagni ripreso prima del proprio svincolo;
- in `incoherent`, `if (released.has(release.playerIdentityKey))` spento con
  `false &&`: `import, stesso giocatore svincolato due volte -> SqliteError ::
  UNIQUE constraint failed: player_release.window_id, player_release.player_id`;
- `if (purchaseUuids.has(purchased.uuid)) return` spento: `import, uuid di acquisto
  ripetuto … -> SqliteError :: UNIQUE constraint failed: purchase.uuid`;
- `if (releaseUuids.has(release.uuid)) return` spento: `import, uuid di svincolo
  ripetuto … -> SqliteError :: UNIQUE constraint failed: player_release.uuid`. È la
  metà che decide se il file `uuidSvincolo` prova qualcosa: con un codice solo,
  `SNAPSHOT_INVALID`, il verso giusto non dice **quale** guardia ha parlato.

Ogni verso rotto che arriva alla transazione ha **già** chiamato `backup()`: un
rifiuto dall'interno consuma un posto della rotazione dei backup, che è un'altra
ragione per rifiutare prima.

- [ ] **Passo 13: un file v2 letto da un lettore v1 muore rumorosamente**

È la domanda che decide se il salto di `formatVersion` serviva a qualcosa, e ha
due metà: che il rifiuto scatti, e che **senza** il rifiuto la perdita sia
davvero silenziosa. Le due si guardano mutando e rimettendo.

Questo task **non tocca** `src/shared/snapshot.ts`. Il ripristino è lo stesso del
passo 12, e il lavoro del task deve essere nell'indice: il `git add` in testa lo
rifà, nel caso qualcosa sia stato corretto dopo il passo 12. Per `snapshot.ts` la
verifica si fa **contro `HEAD`**.

*Prima metà: il rifiuto scatta.* Riporta la costante a 1 — cioè fingi un lettore
di settembre:

```bash
cd /home/edoardocicognani/Code/fanta-help
SCRATCH=/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/764a0867-c623-4ace-918d-12199690a7cf/scratchpad/task-12
git add src/shared/errors.ts src/shared/errors.test.ts src/shared/workbook.ts src/shared/workbook.test.ts src/main/services/snapshot-io.ts
grep -c 'SNAPSHOT_FORMAT_VERSION = 2' src/shared/snapshot.ts
sed -i 's/SNAPSHOT_FORMAT_VERSION = 2/SNAPSHOT_FORMAT_VERSION = 1/' src/shared/snapshot.ts
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-repair-io.ts"
git checkout -- src/shared/snapshot.ts
git diff --exit-code HEAD -- src/shared/snapshot.ts && echo 'snapshot.ts intatto'
```

Il `grep -c` deve dire **1**. L'esecuzione rifiuta **ogni file con `formatVersion`
2** con `SNAPSHOT_FORMAT_TOO_NEW :: Questo file è nella versione 2 del formato e
questa app arriva alla 1. Aggiorna Fanta Help.` — non solo quelli di gennaio:
`fileFor` la mette a tutti, quindi anche agosto, il riacquisto e il fantasma
ricomprato, e compresi quelli che al passo 11 uscivano con altri codici, perché la
versione si guarda **prima** dello schema. Il file `v3` dice «versione **3** … alla
1». Nessun import riesce, quindi le sezioni 4, 4b e 6 non hanno una lega da
guardare e stampano ciascuna **la propria** guardia — `nessuna lega da esportare`,
`nessuna lega da ricristallizzare`, `nessuna lega per il riacquisto` — invece di un
`TypeError`.

*Seconda metà: senza il rifiuto la perdita è muta.* Riportare a 1 la costante e
spegnere la guardia **non basta** a fingere un lettore v1: lo schema di questo task
dichiara ancora `repair`, e il file di gennaio passerebbe lo zod con la finestra
intatta. Un lettore v1 quella riga non ce l'ha, quindi si toglie anche lei — con
`sed` e non con un `Edit`: l'hook `typecheck` scatta su `Edit` e blocca, e
spingerebbe a «sistemare» un errore di tipo che qui è voluto.

```bash
cd /home/edoardocicognani/Code/fanta-help
SCRATCH=/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/764a0867-c623-4ace-918d-12199690a7cf/scratchpad/task-12
sed -i 's/SNAPSHOT_FORMAT_VERSION = 2/SNAPSHOT_FORMAT_VERSION = 1/' src/shared/snapshot.ts
grep -c 'declared > SNAPSHOT_FORMAT_VERSION' src/main/services/snapshot-io.ts
sed -i 's/declared > SNAPSHOT_FORMAT_VERSION/false \&\& declared > SNAPSHOT_FORMAT_VERSION/' src/main/services/snapshot-io.ts
grep -c '^  repair: snapshotRepair\.optional(),$' src/shared/snapshot.ts
sed -i '/^  repair: snapshotRepair\.optional(),$/d' src/shared/snapshot.ts
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-repair-io.ts"
```

I due `grep -c` dicono **1**. `npm run typecheck` a questo punto **fallisce** — in
`canonicalize`, in `snapshotReport`, in `snapshot-io.ts`, `workbook.ts` e
`services/snapshot.ts` — e non importa: `run.sh` impacchetta con esbuild, che i
tipi non li guarda. Non va sistemato.

Lo zod adesso toglie `repair` da **ogni** file prima di `incoherent` e di
`inspect`, e l'uscita lo dice riga per riga. Queste righe si riportano, non si
confrontano col passo 11:

- `anteprima, svincolato fantasma` → `{"missing":[],"totale":0}`;
- gli import del fantasma, del doppio, del rimborso e dell'uuid di svincolo
  ripetuto → tutti **`OK`**, ognuno sostituendo la lega del precedente: la parte che
  li rompeva stava dentro `repair`;
- l'import con l'uuid di acquisto ripetuto → resta `RIF … SNAPSHOT_INVALID`, perché
  guarda gli acquisti: la perdita è mirata, non totale;
- l'anteprima del `v3` → `OK … 2`: la guardia è spenta, e `formatVersion` non ha un
  massimo;
- `prima:` → `{"finestre":[],"svincoli":[],"acquisti":2}`, la lega dell'ultimo
  import riuscito;
- `import del file di gennaio` → **`OK`** con `"replaced":true`, e `dopo:` con zero
  finestre e zero svincoli;
- `nel file riesportato: undefined`, e il foglio senza gli svincoli:
  `XLSX … -> Riepilogo | Real Fanta | Bomber Team` e `Svincoli riga 1: undefined`;
- la sezione 4b → `impronta: uguale`, con
  `sha256:1277048b58cc02de58ec969887693e855007ce82cf76bedceef8c02e918d2bf8`, che è
  l'impronta della stessa annata **senza** riparazione: il contenuto ricostruito è
  esattamente quello, cioè la finestra se n'è andata per intero e in silenzio;
- `dopo il riacquisto:` → `{"finestre":[],"svincoli":[],"acquisti":3}`, e
  `serie: Dimarco Real Fanta 31 | Lautaro Bomber Team 84 | Zaccagni Bomber Team 15`;
- la sezione 7 resta com'è al passo 11: il fantasma sta anche fra gli acquisti, che
  lo zod non tocca.

Quegli `OK` sono la prova migliore della perdita muta: `snapshotFile` è uno
`z.object` senza `.strict()`, quindi il lettore vecchio **accetta** il file, butta
via `repair` in silenzio, e scrive nel database una fotografia potata con accanto
la `contentHash` originale — un'impronta che non descrive più il suo contenuto, in
un sistema che non la ricontrolla mai. È la ragione per cui `formatVersion` sale
per un'aggiunta, scritta come numero invece che come opinione.

Poi rimetti a posto tutte e tre, e verifica che non sia rimasto niente:

```bash
cd /home/edoardocicognani/Code/fanta-help
SCRATCH=/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/764a0867-c623-4ace-918d-12199690a7cf/scratchpad/task-12
git checkout -- src/shared/snapshot.ts src/main/services/snapshot-io.ts
git diff --stat
git diff --cached --stat
git diff --exit-code HEAD -- src/shared/snapshot.ts && echo 'snapshot.ts intatto'
grep -n 'declared > SNAPSHOT_FORMAT_VERSION' src/main/services/snapshot-io.ts
grep -n 'repair: snapshotRepair' src/shared/snapshot.ts
npm run typecheck
npm run lint
npm test 2>&1 | tail -5
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-repair-io.ts"
```

`git diff --stat` vuoto e `git diff --cached --stat` coi cinque file; `git diff
--exit-code HEAD` esce 0 e stampa «snapshot.ts intatto» — **con** `HEAD`: senza,
confronta con l'indice ed esce 0 anche su una mutazione finita in stage. I due
`grep` mostrano la riga senza `false &&` e quella di `repair` al suo posto;
typecheck e lint tornano a zero, i test a **535**, e l'harness identico al passo
11 a meno dei timbri che dipendono dall'orologio (`nato`, `adesso e:`).

- [ ] **Passo 14: il commit, in due comandi separati**

Un `git add … && git commit …` negato lascia l'indice intatto e il commit dopo
prende quello vecchio: sembra riuscito e gli mancano i file.

```bash
cd /home/edoardocicognani/Code/fanta-help
git add src/shared/errors.ts src/shared/errors.test.ts src/shared/workbook.ts src/shared/workbook.test.ts src/main/services/snapshot-io.ts
```

```bash
cd /home/edoardocicognani/Code/fanta-help && git status --short
```

Devono comparire cinque file e nessun altro: `src/shared/snapshot.ts` e
`src/shared/contracts.ts` non sono di questo task, e `domain.ts`,
`domain.test.ts` e `price-history.ts` sono già nel commit del passo 1b.

```bash
cd /home/edoardocicognani/Code/fanta-help && git commit -m "$(cat <<'EOF'
L'import diceva di si' a un file che non poteva entrare, e l'XLSX taceva

Uno svincolato per costruzione non sta fra gli acquisti: lo svincolo cancella
la riga purchase. Quindi inspect, che risolveva le playerIdentityKey guardando
i soli acquisti, rispondeva «nessun giocatore mancante» su un file che nomina
gente che il listone locale non ha, e l'import se ne accorgeva solo da dentro
la transazione, al primo svincolo senza giocatore, dopo che l'anteprima aveva
detto di si'. Ora la lista dei nomi da cercare comprende gli svincoli; il ruolo no, ed
e' voluto: player_release.slot_role e' congelato apposta perche' l'upsert del
listone riscrive player.role_classic, e confrontarlo con il listone di adesso
rifiuterebbe un file corretto.
E una chiave che sta anche fra gli acquisti si conta una volta sola: con un
riacquisto che il listone non ha, il rifiuto direbbe «2 giocatori» per uno.

incoherent guadagna il gemello di idx_release_player, ma con un insieme suo:
un giocatore puo' comparire sia fra gli svincoli sia fra gli acquisti, ed e'
la fotografia che questa fase esiste per produrre — il riacquisto nella
finestra, o l'assegnazione in revisione a finestra chiusa — non un file
rotto. SNAPSHOT_DUPLICATE_RELEASE scatta solo su uno svincolato due volte.
Accanto, i tre CHECK che lo zod non porta — il rimborso non piu' grande del
prezzo, il prezzo non negativo, il minimo della finestra almeno 1 — e il
gemello degli uuid, per svincoli e per acquisti: purchase.uuid e
player_release.uuid sono UNIQUE su tutto il database e nessuno dei due era
controllato dentro il file. SNAPSHOT_UNKNOWN_TEAM prende due rami come
DATASET_LOCKED: senza, la frase diceva «un acquisto» davanti a uno svincolo.

L'import scrive la finestra dopo le squadre e gli acquisti, in fase done e
opened_from closed — una fotografia cristallizzata non atterra in una fase da
cui si svincola — con base_sequence pari al numero di acquisti importati e i
tre timbri uguali a snapshot.createdAt, che sta nella busta e fuori
dall'impronta. Le sequenze degli svincoli non si rinumerano, e la ragione e'
l'impronta: sequence e' uno degli undici campi di snapshotRelease, e
rinumerarla darebbe a quest'annata, ricristallizzata, un contentHash diverso
da quello del file. Il prezzo e' che acquisti e svincoli non condividono piu'
una numerazione: l'ordine fra un riacquisto e il proprio svincolo non si
ricava confrontando le sequenze, lo decide orderSeriesRows, che
readSeriesPurchases gia' chiama.

E workbookSheets guadagna il foglio Svincoli piu' la colonna «bruciati», o il
file per gli amici dava due numeri che non chiudono: budget = spesi +
bruciati + in mano, e i recuperati non sono un addendo. Tutte e due nascono
sulla finestra e non sugli svincoli, come la quarta chiave dell'impronta: un
file di settembre esce identico a prima, colonna per colonna.

Provato con /prova-servizio nei due versi: con la guardia degli svincoli
spenta l'anteprima non vede piu' il fantasma e l'import muore con
SNAPSHOT_INVALID invece del messaggio specifico — non una FOREIGN KEY
constraint failed, perche' la stessa guardia del Passo 9 la anticipa sempre.
E il salto di formatVersion misurato allo stesso modo — con la sola costante
riportata a 1 il file di gennaio muore su SNAPSHOT_FORMAT_TOO_NEW, e
togliendo anche la guardia in snapshot-io.ts e la riga repair dallo schema
entra, perde la riparazione in silenzio e si porta dietro la contentHash di
prima, con l'impronta ricristallizzata che lo conferma uguale byte per byte
a quella di un'annata senza riparazione.
Il salto delle chiavi gia' contate, spento, fa uscire il fantasma ricomprato
due volte.

535 test (526 + 9), typecheck sulle due meta' e lint a zero.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 13: La schermata degli svincoli, e la porta per entrarci

> Allineato a ciò che è stato eseguito: `2399c04` (il passo 6), `5d3d0b1` (il passo 9), `373a763` (il passo 19) ed `e06e0f4` (il giro di correzione). Dove il brief di partenza diceva altro, i blocchi sono il codice di quei commit, compresi i sei commenti corretti dopo e l'invalidazione di `league.list` aggiunta a `saveRules`, in un commit a sé; le ancore, le mutazioni del passo 6 e il giro nell'app del passo 18 sono quelli eseguiti. I messaggi di commit invece sono quelli corretti e non quelli storici: il passo 6 nomina il gemello di `policyOf` nel main, e il passo 19 comprende il giro di correzione.

Il gesto 5 della spec, che è la sola schermata nuova di questa fase — ogni rosa, ogni riga col
prezzo pagato e quanto tornerebbe indietro, un commutatore a due voci per la ragione, e in fondo
il passo che chiude gli svincoli e apre l'asta. Insieme al gesto 7 e alla riga di stato del gesto
4, che vive in **tre** schermate e non in una.

**E soprattutto: la porta.** I gesti 2 e 3 — «Apri la riparazione di gennaio» nel piede del
resoconto, e il dialogo delle tre domande che chiama `repair.open` — sono la sola strada che
esista per far nascere una finestra dall'applicazione. Il servizio della finestra è già scritto e
registrato, ma finché quel bottone non c'è nessun utente può arrivarci: `repair.get` risponde
`null` per sempre, questa schermata dice «Questa annata non ha una riparazione aperta» e manda a
cercare un bottone che nessuno ha scritto, e l'intera fase resta irraggiungibile. Per questo il
task tocca anche `src/renderer/src/features/report/ReportView.tsx`, che è un file **di un'altra
fase**, e va toccato in sette regioni, che il Passo 16 elenca.

**Il Task 14 riapre `ReportView.tsx` dopo di te**, in punti diversi: la fascia delle statistiche
in cima al corpo (la `<ul>` con «giocatore più pagato», «più speso in attacco», «più crediti in
mano») e il blocco delle rose sotto. Le tue regioni sono sette: gli import (la riga 3 e quello di
`RulesPanel`), la query `repair.get` e le due guardie del componente esterno col loro docblock, la
chiamata a `Report` con la sua destrutturazione e la sua firma, lo stato e `openRepair` dentro
`Report`, e il **piede** — il `<footer>` che contiene «Scarica XLSX», «Scarica JSON» e «Riapri per
modifiche» — col pannello subito sotto. Nessuna si sovrappone a quelle del 14. Chi esegue il 14 si
ancora al contenuto e non ai numeri di riga, perché dopo questo task si è spostato tutto quello
che sta sotto la riga 3.

**File:**
- Crea: `src/renderer/src/features/repair/board.ts`
- Crea: `src/renderer/src/features/repair/board.test.ts`
- Crea: `src/renderer/src/features/repair/labels.ts`
- Crea: `src/renderer/src/features/repair/RulesPanel.tsx`
- Crea: `src/renderer/src/features/repair/TeamReleases.tsx`
- Crea: `src/renderer/src/features/repair/RepairView.tsx`
- Modifica: `src/shared/errors.ts` — `creditsBack(n)` subito dopo `releases` (che la scrive il
  task della finestra, quindi su `main` non c'è), prima di `export const errorMessages`; e **tre**
  voci in fondo a `notices`, dopo `PAIRING_FIRST_YEAR` e prima del `} as const` che la chiude — su
  `main` la riga 881, ed è il **secondo** `} as const` del file
- Modifica: `src/renderer/src/features/leagues/labels.ts:17-23` (`STATUS_LABELS` smette di essere
  esportata, nascono `REPAIR_STATUS_LABELS` e `statusLabel`)
- Modifica: `src/renderer/src/lib/league.ts:1` (import) e in fondo (`useRepairPhases`)
- Modifica: `src/renderer/src/features/leagues/Home.tsx:8` (import) e `:257-259` (la cella)
- Modifica: `src/renderer/src/features/leagues/LeagueView.tsx:23` (import) e `:174` (la cella)
- Modifica: `src/renderer/src/features/settings/DataSection.tsx:6` (import), dentro `Delisted`
  (`:251`) per la chiamata all'hook, e `:290` (la cella)
- Modifica: `src/renderer/src/features/report/ReportView.tsx` — gli import in cima, la query
  `repair.get` e le due guardie del componente esterno col loro docblock, due prop nuove su
  `Report` (chiamata, destrutturazione e firma), lo stato e `openRepair` dentro `Report`, il
  `<footer>` e il pannello sotto
- Modifica: `src/renderer/src/App.tsx:6` (import) e `:64` (la rotta, subito dopo `/revisione`)
- Modifica: `src/renderer/src/components/AppShell.tsx:6` (import) e `:149-186` (`LeagueSections`)
- Test: `src/renderer/src/features/repair/board.test.ts`

**Lingua dei commenti.** I file **nuovi** sotto `features/repair/` portano commenti in inglese,
come dice il `CLAUDE.md`. Le due aggiunte a `src/shared/errors.ts` e quelle a `ReportView.tsx`
restano in **italiano**, perché in `ReportView.tsx` ogni docblock esistente è in italiano, e in `errors.ts`, che è
misto, lo sono quelli delle voci accanto a cui vanno le aggiunte (`releases`, `PAIRING_FIRST_YEAR`):
la regola pratica è che si scrive nella lingua del file
che si sta modificando. Su un file misto quella regola non decide, e `App.tsx` e `Home.tsx` lo
sono tutti e due: lì vince la lingua dei commenti vicini. Il commento della rotta in `App.tsx` è in
italiano, come i due commenti di rotta che lo precedono (`/lega/nuova/:seriesId` e
`/lega/:id/appaiamento`), mentre quello sopra `/lega/nuova` è in inglese; quello della cella in
`Home.tsx` è in inglese, come i due che lo precedono nella stessa riga (sopra `season.label` e sopra
`teams()`), mentre quello subito prima, sulla prima colonna dentro un gruppo, è in italiano. I testi
rivolti all'utente sono sempre in italiano, con l'apostrofo tipografico ’.

**Interfacce:**

*Consumes*
- Da `@shared/domain` (Task 1): `refundOf(pricePaid: number, policy: RefundPolicy): number`, i
  tipi `RefundPolicy`, `ReleaseReason`, `RepairPhase`, e le costanti `REFUND_POLICIES`
  (`['all','half']`) e `RELEASE_REASONS` (`['still_in_serie_a','gone_from_serie_a']`).
- Da `@shared/types`: `RepairWindow` (Task 5), `ReleaseBoard`, `ReleaseBoardTeam`,
  `ReleasableRow`, `ReleasedRow` (Task 6), e `LeagueSummary` **con il campo `repairPhase:
  RepairPhase | null`, che lo produce il Task 5** — nel contratto `leagueSummary` e nel servizio
  dietro `league.list`, e quindi anche in `leagueDetail`, che è `leagueSummary.extend({…})` e che
  `league.get` rende. Non lo scrivi tu: al Passo 1 verifichi che ci sia.
- I canali: `repair.open` (`{ leagueId, minBid, refundStillInSerieA, refundGoneFromSerieA }` →
  `RepairWindow`), `repair.get` (`{ leagueId }` → `RepairWindow | null`), `repair.update`
  (`{ windowId, minBid?, refundStillInSerieA?, refundGoneFromSerieA? }` → `RepairWindow`),
  `repair.cancel` (`{ windowId }` → `void`), `repair.closeReleases` (`{ windowId }` →
  `RepairWindow`) dal Task 5; `repair.board` (`{ windowId }` → `ReleaseBoard`), `repair.release`
  (`{ windowId, purchaseId, reason }` → `ReleaseBoard`), `repair.undoRelease` (`{ releaseId }` →
  `ReleaseBoard`) dal Task 6.
- Da `@shared/errors`: `errorMessages`, `notices`, `releases(n)` — **a tre rami, con lo zero, e
  la scrive il Task 5**: non la riscrivi — e il codice `REPAIR_RELEASES_CLOSED()` (senza
  parametri), che lo scrive il **Task 6**. Il codice `PLAYER_ALREADY_RELEASED` (Task 6) non lo
  chiami: arriva come messaggio dentro un `IpcError`.
- Da `@/lib/ipc`: `call`, `IpcError`. Da `@/components/Figure`: `Figure` (default). Da
  `@/components/RoleBadge`: `RoleBadge` (default). Da `@/stores/league`: `useLeagueStore`.
- **Non** consuma `auction.state.repair` (Task 9). La fase di un'annata arriva da `repairPhase`
  su `league.list` e su `league.get`, la finestra da `repair.get`, la lavagna da `repair.board`:
  tre risposte che questa schermata ha già e che il pannello d'asta non ha. Detto qui perché il
  campo esiste e chi legge potrebbe cercarlo.

*Produces*
- `src/renderer/src/features/repair/board.ts`, puro e **senza import da `@/`** (`vitest.config.ts`
  aliasa `@shared` e non `@`, misurato: `resolve.alias` ha una sola voce):
  - `policyOf(repair: RepairWindow, reason: ReleaseReason): RefundPolicy`
  - `refundPreview(repair: RepairWindow, row: ReleasableRow, reason: ReleaseReason): number`
  - `type ReleaseSummary = { released: number; refunded: number; proposed: number; topPricePaid: number | null }`
  - `releaseSummary(board: ReleaseBoard): ReleaseSummary`
- `src/renderer/src/features/repair/labels.ts`:
  `REFUND_POLICY_LABELS: Record<RefundPolicy, string>`, `REASON_LABELS: Record<ReleaseReason, string>`.
- `src/renderer/src/features/repair/RulesPanel.tsx`: il default export `RulesPanel` e il tipo
  `RepairRules = { minBid: number; refundStillInSerieA: RefundPolicy; refundGoneFromSerieA: RefundPolicy }`.
  **Un pannello solo per due gesti**: il dialogo delle tre domande del gesto 3, che apre la
  finestra dal resoconto, e «Cambia le regole» del gesto 5, che la aggiorna. Le tre domande sono
  le stesse, e scritte due volte prenderebbero due strade.
- In `src/shared/errors.ts`: `creditsBack(n: number): string`, e in `notices` le tre voci
  `REPAIR_OPENING`, `NO_LISTONE_PROPOSALS`, `CLOSING_RELEASES`.
- In `src/renderer/src/features/leagues/labels.ts`: **`REPAIR_STATUS_LABELS: Record<RepairPhase,
  string>`** — questo nome e non `REPAIR_PHASE_LABELS`; è il nome con cui il Task 14 lo importa —
  e `statusLabel(status: LeagueDetail['status'], repairPhase: RepairPhase | null): string`.
  **`STATUS_LABELS` smette di essere esportata**: da qui in avanti l'etichetta si prende solo
  passando anche la fase.
- In `src/renderer/src/lib/league.ts`: `useRepairPhases(): Map<number, RepairPhase>`.
- La rotta `/lega/:id/riparazione`, la voce «Riparazione» nella barra laterale, e il bottone
  «Apri la riparazione di gennaio» nel piede del resoconto.

---

- [ ] **Passo 1: Segna il totale dei test, e verifica che i cinque pezzi degli altri ci siano**

Cinque cose questo task le **usa** e non le scrive. Verificale prima di cominciare: sono tutte
scritte da task che vengono prima, e trovarne una assente adesso costa un `grep`, trovarla
assente al typecheck dei Passi 3, 9 e 16 costa la diagnosi.

**Il `cd` qui sotto è il percorso di `main`.** Se il task si esegue in un worktree, va alla radice
del worktree, e in **ogni** comando: il tool Bash riporta la cwd al checkout padre fra un comando e
l'altro, e dal padre `repairPhase` non esiste, `'repair.` compare zero volte e `npm run
fixture:riparazione` è «Missing script» — la tabella qui sotto farebbe fermare con un rifiuto
falso. `git rev-parse --show-toplevel` prima di credere a una misura.

```bash
cd /home/edoardocicognani/Code/fanta-help
npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
```

**Segna il numero N** che stampa la riga `Tests`. Nessun numero assoluto vale in questo piano: i
task prima di questo hanno aggiunto le loro prove, e l'unica cosa che si può pretendere è che
alla fine il totale sia **N+8** e mai meno di N. Un totale più basso vuol dire che un file di
prova non compila e Vitest l'ha scartato — che è un fallimento silenzioso, perché mostra *meno*
test e non test rossi.

```bash
grep -n "export function releases\|export function creditsBack" src/shared/errors.ts
grep -n "REPAIR_RELEASES_CLOSED\|PLAYER_ALREADY_RELEASED" src/shared/errors.ts
grep -n "repairPhase" src/shared/contracts.ts
grep -n "'repair.open'\|'repair.get'\|'repair.board'\|'repair.release'\|'repair.undoRelease'\|'repair.update'\|'repair.cancel'\|'repair.closeReleases'" src/shared/contracts.ts
grep -n "ReleaseBoard\|ReleasableRow\|ReleasedRow\|RepairWindow" src/shared/types.ts
```

Cosa deve rispondere, e cosa fare se non risponde:

| Domanda | Atteso | Se manca |
|---|---|---|
| `releases(n)` in `errors.ts` | **c'è** — la scrive il task della finestra. Aprila e guarda che abbia **tre** rami: `n === 0 ? 'nessuno svincolo' : n === 1 ? '1 svincolo' : \`${n} svincoli\`` | se c'è con due rami soli, aggiungi **lì** il ramo dello zero e vai avanti. Non ridichiararla qui: due funzioni con lo stesso mestiere e due rami singolari scritti separatamente sono il difetto che `teamsWithFreeSlots` documenta nel proprio docblock |
| `creditsBack(n)` in `errors.ts` | **non c'è** | la scrivi tu al Passo 2. Se c'è, aprila, leggi i suoi rami e salta il Passo 2 |
| `REPAIR_RELEASES_CLOSED` e `PLAYER_ALREADY_RELEASED` in `errorMessages` | **ci sono** — li scrive il task dello svincolo | fermati e dillo: non scriverli qui. La banda della fase `bidding` (Passo 13) stampa il primo, e `errorMessages.REPAIR_RELEASES_CLOSED()` non compila senza |
| `repairPhase` dentro `leagueSummary` in `contracts.ts` | **c'è** — lo scrive il task della finestra, insieme al `select` su `repair_window` nel servizio dietro `league.list` | fermati e dillo: senza, i Passi 8-9 non compilano e il typecheck del Passo 9 sarebbe rosso su tre file |
| gli otto canali `repair.*` **che questa schermata chiama** | **ci sono tutti e otto** — il nono, `repair.close`, lo scrive lo stesso task della finestra, ma il gesto che lo chiama è del Task 14: questa schermata non lo chiama, e il Passo 18 lo usa solo dal ponte | fermati e dillo, nominando quelli che mancano |
| i quattro tipi in `types.ts` | **ci sono** | fermati e dillo |

Il verso opposto è la trappola vera, ed è quella del silenzio di un `grep`: se una riga non
compare, **apri il file dove dovrebbe stare** prima di concludere che manca. `grep` è
sensibile alle maiuscole e i nomi qui sopra sono lunghi.

- [ ] **Passo 2: `creditsBack`, in `errors.ts`**

In `src/shared/errors.ts`, subito dopo la chiusura di `releases` e prima di `export const
errorMessages`. `releases` la scrive il task della finestra, quindi su `main` non c'è — lì
`pairings` chiude alla riga 193; dopo il task della finestra `releases` le sta subito sotto — e ci si
ancora al contenuto.
Sta accanto a `releases` perché ne è la metà nella conferma di «Chiudi gli svincoli»
(`CLOSING_RELEASES`, Passo 3):

```ts
/**
 * «1 credito recuperato» / «512 crediti recuperati».
 *
 * Non `credits(n)` con la parola accanto: «1 credito recuperati» è lo stesso
 * difetto che il CLAUDE.md racconta per «1 versione cristallizzate» — il ramo
 * singolare c'era per il sostantivo e la concordanza stava scritta fuori. Qui il
 * participio sta dentro il ramo, quindi concorda per costruzione.
 *
 * Nessun ramo per lo zero, e non è una dimenticanza: zero cade nel ramo plurale
 * e «0 crediti recuperati» è italiano corretto. Lo zero è raggiungibile, ed è la
 * prima cosa che si legge: l'intestazione della schermata dice «nessuno svincolo
 * · 0 crediti recuperati» prima del primo svincolo. E dopo, lo svincolo di un
 * acquisto da 0 — ammesso in revisione — recupera 0. Quindi la frase deve
 * reggerlo, non evitarlo. È la differenza con `releases`, che il ramo dello zero
 * ce l'ha perché lì «nessuno svincolo» è **un'altra frase** e non questo
 * sostantivo con un numero diverso davanti.
 *
 * **Una stringa e non una `Figure`**, e questo è il posto dove dirlo: la cifra
 * ambra dei recuperati non può portare un sostantivo animato accanto, perché
 * `Figure kind="money"` arrotonda ogni fotogramma su 200ms mentre singolare e
 * plurale si scelgono sul valore d'arrivo — un recupero che passa da 0 a 1
 * leggerebbe «0 credito» per metà dell'animazione. Dove serve l'ambra si mette
 * l'etichetta prima della cifra e si toglie il sostantivo («recuperati 24»);
 * dove serve la frase si usa questa, che non anima niente.
 */
export function creditsBack(n: number): string {
  return n === 1 ? '1 credito recuperato' : `${n} crediti recuperati`
}
```

- [ ] **Passo 3: Le tre frasi in `notices`**

In `src/shared/errors.ts`, in fondo a `notices`: subito dopo `PAIRING_FIRST_YEAR`, che ne è
l'ultima voce, e prima del `} as const` che la chiude. Su `main` è la riga 881, e dopo i task che
vengono prima non lo è più; ed è il **secondo** `} as const` del file, perché il primo chiude
`errorMessages`. Ci si ancora al contenuto, mai al numero:

```ts
  /**
   * La riga sotto le tre domande del dialogo che apre la riparazione, spec §6
   * gesto 3: «Il bottone dice cosa succede».
   *
   * **Corregge la prima stesura della spec, che ora dice questa.** Quella
   * scriveva «Il resoconto attuale resta la versione 1. A gennaio ne farai
   * una seconda.», che è vero sull'annata che la spec aveva in mente — una sola
   * versione cristallizzata — e falso su qualunque annata già riaperta e
   * ricristallizzata, che di versioni ne ha almeno due. Il caso non è di scuola:
   * «Riapri per modifiche» e «Cristallizza» sono due bottoni che si premono in
   * fila — «Riapri per modifiche» nel resoconto, «Cristallizza il resoconto» in
   * fondo alla revisione — e farlo è il modo normale di correggere una svista.
   * Una frase che nomina una versione sbagliata proprio mentre promette quale
   * numero avrà la prossima è peggio di una frase generica, quindi il numero lo
   * porta chi lo sa.
   *
   * **E non nomina il mese.** «A gennaio ne farai…» è un'affermazione di tempo, e
   * l'app non conosce il mese: è la decisione dell'utente che ha già tolto «a
   * gennaio» da `PLAYER_GONE_FROM_SERIE_A`. Il mese resta solo nel nome del
   * gesto, «Apri la riparazione di gennaio».
   *
   * Nessun ramo di concordanza: «la versione N» ha la stessa forma per ogni N ≥ 1,
   * e N ≥ 1 è garantito perché il bottone che apre questo dialogo esiste solo
   * dove una versione cristallizzata c'è (invariante **22**, `REPAIR_NEEDS_SNAPSHOT`
   * — la 31 è la severità, un'altra cosa).
   */
  REPAIR_OPENING: (p: { version: number }) =>
    `Il resoconto attuale resta la versione ${p.version}. Dopo la riparazione ne cristallizzerai un’altra, la ${p.version + 1}.`,
  /**
   * Lo stato vuoto della schermata degli svincoli, spec §6 gesto 5.
   *
   * **Due varianti, e la condizione che le sceglie non è quella che sembra.** La
   * frase parla della *proposta del listone* — nessun giocatore in rosa è fuori
   * dal listone — mentre il ramo si sceglie sul *numero di svincoli già fatti*,
   * che è un'altra cosa e varia per conto suo: si può avere zero proposte e tre
   * svincoli a mano, o tre proposte e zero svincoli. Le due condizioni sono
   * indipendenti, e la seconda decide solo se il consiglio in coda si può ancora
   * seguire.
   *
   * **Il consiglio sta solo dove è eseguibile, cioè a zero svincoli.** Dal primo
   * svincolo la finestra non si annulla più (invariante 24) e «Annulla la
   * riparazione» è già sparito dalla schermata, quindi resta la constatazione e
   * basta. Ed è vera nei due modi in cui ci si arriva: sulla strada normale,
   * quando si sono svincolati tutti i giocatori che il listone proponeva, e con
   * svincoli fatti a mano su un listone che non ne proponeva nessuno. Un
   * avvertimento su un import mancato, lì, parlerebbe proprio quando il listone
   * c'era.
   *
   * **La variante a zero svincoli vale per intero solo aperta da `closed`**, e
   * solo se nessun'altra annata della stessa stagione è in asta o in revisione:
   * `frozenBy` filtra per stagione, e una riparazione aperta altrove tiene la sua
   * annata in `review`. Aperta da `review`, annullare rimette l'annata in `review`
   * e l'import resta rifiutato (spec §6 gesto 3). In tutti e due i casi il
   * consiglio è corto di un passo, e il passo lo dice il rifiuto successivo:
   * `DATASET_LOCKED` nomina la lega che blocca, e nel ramo `review` chiede di
   * cristallizzare prima.
   *
   * Non è un ramo di concordanza e non va «semplificato» in uno: non c'è nessuna
   * parola che concordi con `released`, e la cifra non compare nella frase.
   */
  NO_LISTONE_PROPOSALS: (p: { released: number }) =>
    p.released === 0
      ? 'Nessun giocatore in rosa è fuori dal listone. Se il listone nuovo non è ancora importato, annulla la riparazione, importalo e riaprila.'
      : 'Nessun giocatore in rosa è fuori dal listone.',
  /**
   * La conferma del gesto 7, «Chiudi gli svincoli».
   *
   * Composta da **due frammenti che contano da soli**, come `REPLACING_LEAGUE`,
   * perché i due numeri variano indipendentemente: ventun svincoli possono
   * recuperare un credito solo, e un solo svincolo cinquecento. Un ramo singolare
   * scritto sulla coppia direbbe la cosa giusta per metà della frase.
   *
   * Il ramo a zero è una frase intera e non un frammento a zero, perché cambia
   * anche la domanda: senza nessuno svincolo non c'è niente da riassumere, e la
   * cosa da chiedere è se aprire lo stesso — che è legittimo, perché in asta ci
   * sono anche chi era rimasto invenduto e chi è nuovo nel listone di gennaio.
   */
  CLOSING_RELEASES: (p: { n: number; refunded: number }) =>
    p.n === 0
      ? 'Nessuno svincolo. Apro lo stesso l’asta di riparazione?'
      : `${releases(p.n)}, ${creditsBack(p.refunded)}. Dopo si compra e basta.`,
```

`releases` e `creditsBack` sono dichiarate più in alto **nello stesso file**, quindi sono in
scope senza import.

```bash
npm run typecheck
```

Esito atteso: verde.

- [ ] **Passo 4: Il test che fallisce, per le derivazioni della board**

Crea `src/renderer/src/features/repair/board.test.ts`. `board.ts` non esiste ancora: è il verso
giusto del ciclo.

```ts
import { describe, expect, it } from 'vitest'
import type { ReleasableRow, ReleaseBoard, ReleaseBoardTeam, RepairWindow } from '@shared/types'
import { policyOf, refundPreview, releaseSummary } from './board'

/**
 * The fixture carries **two different policies**, and that is not a detail.
 *
 * CLAUDE.md says it for fixtures where two fields hold the same value: a swap
 * between them is invisible by construction, because there is nothing to
 * compare. With `refundStillInSerieA` and `refundGoneFromSerieA` both set to
 * `half`, `policyOf` could read the wrong column and every test would still pass.
 */
const win: RepairWindow = {
  id: 7,
  uuid: 'w-000',
  leagueId: 4,
  phase: 'release',
  openedFrom: 'closed',
  baseVersion: 1,
  baseSequence: 34,
  minBid: 1,
  refundStillInSerieA: 'half',
  refundGoneFromSerieA: 'all',
  openedAt: 1_700_000_000_000,
  releasesClosedAt: null,
  closedAt: null,
}

function row(over: Partial<ReleasableRow> = {}): ReleasableRow {
  return {
    purchaseId: 1,
    playerId: 100,
    playerName: 'Martinez L.',
    pricePaid: 47,
    slotRole: 'A',
    proposedReason: 'still_in_serie_a',
    refundIfReleased: 24,
    ...over,
  }
}

function team(over: Partial<ReleaseBoardTeam> = {}): ReleaseBoardTeam {
  return {
    teamId: 1,
    name: 'Gambe Grosse',
    color: '#c67dbd',
    releasable: [],
    released: [],
    releasedCount: 0,
    refunded: 0,
    credits: 62,
    ...over,
  }
}

describe('policyOf', () => {
  it('legge la politica della ragione, e le due sono indipendenti', () => {
    expect(policyOf(win, 'still_in_serie_a')).toBe('half')
    expect(policyOf(win, 'gone_from_serie_a')).toBe('all')
  })
})

describe('refundPreview', () => {
  /**
   * The golden value here is **unreachable from `refundOf`**: 99 is neither 47
   * nor 24. It names who answered — for the proposed reason the main process
   * did, with the same `refundOf` it will later write, and the screen prints
   * that figure instead of recomputing it. With a consistent value both paths
   * would agree and the test would distinguish nothing.
   */
  it('per la ragione proposta usa la cifra che il main ha mandato', () => {
    const r = row({ proposedReason: 'gone_from_serie_a', refundIfReleased: 99 })
    expect(refundPreview(win, r, 'gone_from_serie_a')).toBe(99)
  })

  it('per l’altra ragione ricalcola con la stessa `refundOf`', () => {
    const r = row({ proposedReason: 'gone_from_serie_a', refundIfReleased: 99 })
    // `still_in_serie_a` → `half` → metà di 47 al più vicino, cioè 24.
    expect(refundPreview(win, r, 'still_in_serie_a')).toBe(24)
  })

  it('metà di 45 fa 23, il secondo esempio della risposta 4', () => {
    const r = row({ pricePaid: 45, proposedReason: 'gone_from_serie_a', refundIfReleased: 45 })
    expect(refundPreview(win, r, 'still_in_serie_a')).toBe(23)
  })

  it('con la politica «tutto» torna il prezzo intero', () => {
    const r = row({ pricePaid: 47, proposedReason: 'still_in_serie_a', refundIfReleased: 24 })
    expect(refundPreview(win, r, 'gone_from_serie_a')).toBe(47)
  })
})

describe('releaseSummary', () => {
  /** Every field a different number: a swap between two of them shows. */
  it('somma svincoli e recuperati di tutte le squadre', () => {
    const board: ReleaseBoard = {
      window: win,
      teams: [
        team({ teamId: 1, releasedCount: 3, refunded: 24, credits: 62 }),
        team({ teamId: 2, name: 'Notte Fonda', releasedCount: 5, refunded: 118, credits: 7 }),
      ],
    }
    expect(releaseSummary(board)).toEqual({
      released: 8,
      refunded: 142,
      proposed: 0,
      topPricePaid: null,
    })
  })

  it('conta come proposte solo le righe che il listone marca', () => {
    const board: ReleaseBoard = {
      window: win,
      teams: [
        team({
          releasable: [
            row({ purchaseId: 1, pricePaid: 11, proposedReason: 'still_in_serie_a' }),
            row({ purchaseId: 2, pricePaid: 93, proposedReason: 'gone_from_serie_a' }),
            row({ purchaseId: 3, pricePaid: 40, proposedReason: 'gone_from_serie_a' }),
          ],
        }),
      ],
    }
    const summary = releaseSummary(board)
    expect(summary.proposed).toBe(2)
    expect(summary.topPricePaid).toBe(93)
  })

  it('senza nessuna riga in rosa non inventa un prezzo più alto', () => {
    expect(releaseSummary({ window: win, teams: [] }).topPricePaid).toBeNull()
  })
})
```

```bash
npm test -- src/renderer/src/features/repair/board.test.ts
```

Esito atteso: **fallisce** con `Failed to load url ./board` (o `Cannot find module`). Non è un
test rosso, è il file che non c'è: nel prossimo passo diventa rosso e poi verde.

- [ ] **Passo 5: Le derivazioni pure**

Crea `src/renderer/src/features/repair/board.ts`:

```ts
import { refundOf, type RefundPolicy, type ReleaseReason } from '@shared/domain'
import type { ReleasableRow, ReleaseBoard, RepairWindow } from '@shared/types'

/**
 * What the release screen computes, outside the component.
 *
 * It lives here and not in `shared/domain.ts` for the reason `pairing.ts` and
 * `search.ts` do: it derives from DTOs that arrive over IPC, and no main-process
 * service calls it. But it is pure, and pure means Vitest exercises it without
 * mounting anything — the guardrail's rule is who calls it, not how pure it is.
 *
 * **No import from `@/`**: `vitest.config.ts` aliases `@shared` and nothing
 * else, so a renderer import in here would make the test file fail with an error
 * about paths rather than about this rule.
 */

/**
 * The policy in force for one reason.
 *
 * The two are independent settings of the window — answer 6 of the spec, and §4
 * keeps them in two separate columns on purpose — so on this side of the
 * boundary this function is the only place that chooses between them; the main
 * process has its twin, `policyFor` in `services/repair.ts`. Written inline
 * twice, the second one sooner or later reads the other reason's column, and
 * the wrong number is plausible: it is a refund either way.
 */
export function policyOf(repair: RepairWindow, reason: ReleaseReason): RefundPolicy {
  return reason === 'gone_from_serie_a' ? repair.refundGoneFromSerieA : repair.refundStillInSerieA
}

/**
 * How much comes back for releasing this row with this reason.
 *
 * **Asymmetric on purpose.** For the reason the main process proposed, the
 * figure is the one it sent (`refundIfReleased`), computed there with the same
 * `refundOf` it will later write: that is the spec's line "so the figure read
 * before confirming is the figure written", and using it instead of recomputing
 * is also what keeps that contract field read by somebody — a field nobody reads
 * is indistinguishable from a field that is broken.
 *
 * For the other reason the main process was never asked, because the request
 * never posed that case: there we recompute, with the **same** pure function and
 * the window's policies. It is not a second implementation: it is the same one,
 * called from this side of the boundary.
 */
export function refundPreview(
  repair: RepairWindow,
  row: ReleasableRow,
  reason: ReleaseReason,
): number {
  return reason === row.proposedReason
    ? row.refundIfReleased
    : refundOf(row.pricePaid, policyOf(repair, reason))
}

export type ReleaseSummary = {
  /** Releases already written across the whole window. */
  released: number
  /** Credits recovered across the whole window. */
  refunded: number
  /** Rows still on a roster that the listone marks as gone from Serie A. */
  proposed: number
  /**
   * The highest price still on a roster, for the rules panel's example.
   *
   * "Still on a roster" and not "of the season", and the two are the same thing
   * **as long as** the panel is visible: the rules only change with zero
   * releases (invariant 27), and with zero releases no purchase has been taken
   * away. Said here because outside that condition the name would lie — and the
   * report screen, which mounts the same panel to *open* the window, passes the
   * highest price of the version on screen — the latest, unless the selector says
   * otherwise — from the snapshot instead.
   */
  topPricePaid: number | null
}

/**
 * The four numbers the screen looks at, in one pass.
 *
 * The release count comes from `releasedCount` and not from `released.length`:
 * it is the number the main process declares, and it is the one its refusals
 * count.
 */
export function releaseSummary(board: ReleaseBoard): ReleaseSummary {
  let released = 0
  let refunded = 0
  let proposed = 0
  let topPricePaid: number | null = null
  for (const team of board.teams) {
    released += team.releasedCount
    refunded += team.refunded
    for (const row of team.releasable) {
      if (row.proposedReason === 'gone_from_serie_a') proposed += 1
      if (topPricePaid === null || row.pricePaid > topPricePaid) topPricePaid = row.pricePaid
    }
  }
  return { released, refunded, proposed, topPricePaid }
}
```

```bash
npm test -- src/renderer/src/features/repair/board.test.ts
```

Esito atteso: **8 test verdi in 1 file**. Guarda il **totale**, non solo i falliti: un file che non
compila mostra *meno* test, non test rossi.

- [ ] **Passo 6: Rompi le guardie e guarda che i test se ne accorgano**

Tre mutazioni a mano, una per volta, ognuna rimessa a posto prima della successiva.

**Prima della prima, `git add` dei tre file con i percorsi espliciti**, mai `-u`: il ripristino con
`git checkout -- <file>` riscrive il file **dall'indice**, e senza quel passo butterebbe via anche
il lavoro dei Passi 2-5. Per ognuna, `grep -c` sull'ancora deve dire **1**, e la sostituzione si
ancora alla riga di codice e non al valore nudo: `half` e `all` compaiono anche nei commenti, e una
`perl -0pi -e 's///'` senza `/g` colpirebbe la prima occorrenza, che qui è prosa. Dopo ognuna,
`git checkout -- src/renderer/src/features/repair/board.ts` e `git diff --stat` vuoto.

```bash
git add src/shared/errors.ts src/renderer/src/features/repair/board.ts src/renderer/src/features/repair/board.test.ts
```

1. In `policyOf`, scambia i due rami:
   `? repair.refundGoneFromSerieA : repair.refundStillInSerieA` →
   `? repair.refundStillInSerieA : repair.refundGoneFromSerieA`.
   Atteso: **`4 failed | 4 passed (8)`** — cadono «legge la politica della ragione, e le due sono
   indipendenti», «per l’altra ragione ricalcola con la stessa `refundOf`», «metà di 45 fa 23, il
   secondo esempio della risposta 4» e «con la politica «tutto» torna il prezzo intero».
2. In `refundPreview`, togli l'asimmetria: il `return` di tre righe diventa
   `return refundOf(row.pricePaid, policyOf(repair, reason))`. L'ancora per `grep -c` è
   `return reason === row.proposedReason` (una riga, 1 occorrenza); la sostituzione va a capo, quindi
   si fa con `python3` e un `assert` sul conteggio, non con `grep` né con `perl -pi`.
   Atteso: **`1 failed | 7 passed (8)`** — cade «per la ragione proposta usa la cifra che il main
   ha mandato» (99 contro 47). È l'unica prova che distingue le due sorgenti.
3. In `releaseSummary`, `released += team.released.length` al posto di `releasedCount`.
   Atteso: **`1 failed | 7 passed (8)`** — cade «somma svincoli e recuperati di tutte le squadre»
   (0 contro 8), perché il fissato dà `releasedCount` senza la lista.

Se una mutazione **sopravvive**, il test non c'è: aggiungilo prima di andare avanti. E guarda il
totale a ogni giro: se scende da 8, la mutazione ha rotto la sintassi e Vitest ha scartato il
file — non è una guardia inerte, è una prova non eseguita.

```bash
git add src/shared/errors.ts src/renderer/src/features/repair/board.ts src/renderer/src/features/repair/board.test.ts
```

```bash
git commit -m "$(cat <<'EOF'
Il rimborso che la schermata mostra è quello che il main scriverà, e per l'altra ragione lo stesso conto

Il commutatore della ragione fa due domande, e il main ne ha ricevuta una sola:
per la ragione proposta la cifra è la sua, per l'altra si ricalcola con la stessa
`refundOf`. `policyOf` è l'unico posto del renderer che sceglie fra le due
politiche — il main ha il suo gemello, `policyFor` — che sono impostazioni
indipendenti, e leggere quella sbagliata darebbe un numero plausibile.

`creditsBack` sta accanto a `releases`, che è la sua metà nella conferma di
«Chiudi gli svincoli», e la cifra dei recuperati non porta un sostantivo animato
accanto: `Figure` arrotonda a ogni fotogramma mentre singolare e plurale si
scelgono sul valore d'arrivo. La riga che apre la riparazione dice quale versione
resta e quale nascerà, invece di nominarne una che potrebbe non essere quella
corrente, e non nomina il mese.

Release: patch
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

- [ ] **Passo 7: L'etichetta di stato smette di poter essere presa da sola**

`STATUS_LABELS` ha **tre** lettori, e li si conta invece di ricordarseli:

```bash
grep -rn "STATUS_LABELS" src/renderer/src
```

Su `main` risponde **sette** righe: la dichiarazione, e due righe (import + uso) per ognuno di
`Home.tsx` (`:8`, `:258`), `LeagueView.tsx` (`:23`, `:174`), `DataSection.tsx` (`:6`, `:290`). Se
ne conta di più, c'è un quarto lettore che il conteggio della spec §6 gesto 4 non aveva:
trattalo come gli altri tre e **dillo**, perché il numero «tre» sta anche nella spec. **Dopo** il
task, per contare i lettori della tabella vecchia si usa `grep -rnw`: senza `-w`, `STATUS_LABELS`
combacia dentro `REPAIR_STATUS_LABELS`.

Il gesto 4 vuole tre valori nuovi, e la trappola della scorciatoia aggiunta in un posto solo dice
come va storta: si cambia il posto che si sta guardando e gli altri due restano a dire «in
revisione», che su un'annata in riparazione è vero e inutile.

Il rimedio non è ricordarsi di toccarli tutti e tre: è **togliere la porta**. `STATUS_LABELS`
smette di essere esportata, e l'unico modo di ottenere un'etichetta diventa passare anche la fase.

In `src/renderer/src/features/leagues/labels.ts`, aggiungi in cima al file, sopra l'import
esistente:

```ts
import type { RepairPhase } from '@shared/domain'
```

e sostituisci la dichiarazione di `STATUS_LABELS` — le righe 17-23 di `main`, che l'import appena
aggiunto sposta di una: ancorati al contenuto — con:

```ts
/**
 * **Not exported, and that is not an oversight.** The status label is obtained
 * only through `statusLabel`, which also demands the repair phase.
 *
 * It had three independent readers — the home, the league summary and the
 * out-of-listone panel in the settings — and this phase adds three values that
 * `status` alone does not carry. Left open, the normal way to get it
 * wrong would have been to update the one being looked at: the other two would
 * have said "in revisione" on a season under repair, which is true and useless.
 * Closed, that way does not exist — the typechecker names the three sites itself.
 */
const STATUS_LABELS: Record<LeagueDetail['status'], string> = {
  setup: 'in preparazione',
  pre_auction: 'pronta per l’asta',
  auction: 'asta in corso',
  review: 'in revisione',
  closed: 'cristallizzata',
}

/** The three words of spec §6 gesture 4, one per phase of the window. */
export const REPAIR_STATUS_LABELS: Record<RepairPhase, string> = {
  release: 'riparazione · svincoli',
  bidding: 'riparazione · asta',
  done: 'riparazione chiusa',
}

/**
 * A season's status, with the repair when there is one.
 *
 * **The phase only wins inside `review`**, and the two halves of that line pull
 * in opposite directions. On one side the repair lives inside the review — the
 * status really is `review`, and "in revisione" alone would not say that
 * releases are open. On the other the window **stays** in `done` after gesture
 * 10 has crystallised the season: from that moment the season is closed, and
 * "riparazione chiusa" in place of "cristallizzata" would describe the previous
 * step instead of the current one.
 *
 * All three phases are reachable under `review`, and `done` twice over:
 * between gesture 9 and gesture 10, and again after "Riapri per modifiche" on a
 * season whose repair is over — `snapshot.reopen` looks at the status, not at
 * the window. Both are a review whose repair is closed, which is what the word
 * says.
 */
export function statusLabel(
  status: LeagueDetail['status'],
  repairPhase: RepairPhase | null,
): string {
  return status === 'review' && repairPhase !== null
    ? REPAIR_STATUS_LABELS[repairPhase]
    : STATUS_LABELS[status]
}
```

`MODE_LABELS`, `FORMAT_LABELS` e `INSTANCE_ROLE_LABELS` restano esportate e intatte, e il
docblock del modulo in cima resta com'è.

**Il nome è `REPAIR_STATUS_LABELS` e non `REPAIR_PHASE_LABELS`.** Il Task 14 lo importa con
questo nome: cambiarlo qui lo lascia con un import che non risolve.

- [ ] **Passo 8: Da dove i tre lettori prendono la fase**

La fase viaggia su `league.list`, che il task della finestra ha arricchito di `repairPhase`, e
anche su `league.get`: `leagueDetail` è `leagueSummary.extend({…})`, e `readLeague` la legge e la
rende. Quindi la home e la scheda dell'annata l'hanno **già sulla propria riga**, e la scheda non
ha bisogno di nessun hook.

Non ce l'hanno due posti: la barra laterale, che conosce solo l'id aperto (Passo 15), e il
pannello «Fuori dal listone» di `DataSection`, che legge `dataset.affected`, le cui righe di lega
portano `leagueId`, `leagueName`, `status` e `teams`. Nessuno dei due canali va allargato:
`league.list` è **già in cache**, perché `AppShell` lo monta per la barra laterale e `useDense`,
nello stesso file, lo rilegge dalla stessa chiave senza costare una chiamata.

In quel pannello, oggi, la fase non vince mai: si monta solo subito dopo un import riuscito, e ogni
import passa da `frozenBy`, che rifiuta finché un'annata della stagione è in `auction` o in
`review` — dove la riparazione la tiene. `DataSection` passa lo stesso la fase vera, perché
`statusLabel` è la sola porta verso l'etichetta, ma nessun commento deve presentare quel pannello
come una ragione.

In `src/renderer/src/lib/league.ts`, la prima riga diventa due:

```ts
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
```

e accanto agli import esistenti:

```ts
import type { RepairPhase } from '@shared/domain'
```

Poi, in fondo al file:

```ts
/**
 * The repair phase of every season that has one, by id.
 *
 * Same query key as `useDense` and the sidebar, so it costs no call: TanStack
 * serves it from the cache the shell has already filled. Two callers, and
 * neither has a season row carrying the phase. The sidebar knows only the open
 * id. The out-of-listone panel reads `dataset.affected`, whose league rows are
 * `leagueId`, `leagueName`, `status` and `teams` — and there the phase never
 * wins today: the panel mounts only right after an import, and `frozenBy`
 * refuses every import while a season is in `review`, which is where a repair
 * lives. It is passed anyway, because `statusLabel` is the only door to the
 * label, and widening that contract for a label was the short road not taken.
 *
 * The league summary does not call this: `league.get` answers a `leagueDetail`,
 * which extends `leagueSummary` and so carries `repairPhase` already.
 *
 * A Map and not the array: both callers ask "the phase of this id".
 */
export function useRepairPhases(): Map<number, RepairPhase> {
  const leagues = useQuery({ queryKey: ['league.list'], queryFn: () => call('league.list') })
  return useMemo(() => {
    const map = new Map<number, RepairPhase>()
    for (const l of leagues.data ?? []) {
      if (l.repairPhase !== null) map.set(l.id, l.repairPhase)
    }
    return map
  }, [leagues.data])
}
```

- [ ] **Passo 9: I tre lettori**

`Home.tsx` — la riga 8 diventa:

```ts
import { FORMAT_LABELS, MODE_LABELS, statusLabel } from './labels'
```

e la cella (righe 257-259):

```tsx
          <span className="w-32 text-right text-base text-fg-muted">
            {/* The home row carries the phase already: `league.list` has it,
                and `league.get` has it for the league summary. */}
            {statusLabel(league.status, league.repairPhase)}
          </span>
```

`LeagueView.tsx` — la riga 23 diventa:

```ts
import { FORMAT_LABELS, INSTANCE_ROLE_LABELS, MODE_LABELS, statusLabel } from './labels'
```

e la riga 174. **Nessun** import da `@/lib/league` e **nessun** hook dentro `Loaded`: la riga che
la scheda stampa è un `leagueDetail`, e la fase ce l'ha già (Passo 8):

```tsx
        <span className="ml-auto text-base text-fg-muted">
          {statusLabel(league.status, league.repairPhase)}
        </span>
```

`DataSection.tsx` — la riga 6 diventa:

```ts
import { statusLabel } from '@/features/leagues/labels'
```

più, accanto agli altri import da `@/`:

```ts
import { useRepairPhases } from '@/lib/league'
```

L'hook si chiama dentro `Delisted` (riga 251), **subito dopo la `useQuery` e prima del
`if (!affected.data || affected.data.delisted === 0) return null`**: quel `return` è una uscita
anticipata, e un hook messo sotto girerebbe solo in alcune render — che è l'errore che React
segnala a runtime e che il typecheck non vede.

```tsx
  const repairPhases = useRepairPhases()
```

e la riga 290 diventa:

```tsx
                <span className="text-fg-muted">
                  · {statusLabel(league.status, repairPhases.get(league.leagueId) ?? null)}
                </span>
```

Attenzione al nome del campo: qui la lega è una riga di `dataset.affected`, dove l'id si chiama
`leagueId` e non `id`.

```bash
npm run typecheck && npm run lint
```

Esito atteso: verde. Se il typecheck si lamenta di `l.repairPhase` dentro `useRepairPhases`, il
campo non è su `leagueSummary`: torna al Passo 1 e fermati, non aggiungerlo qui.

```bash
git add src/renderer/src/features/leagues/labels.ts src/renderer/src/lib/league.ts src/renderer/src/features/leagues/Home.tsx src/renderer/src/features/leagues/LeagueView.tsx src/renderer/src/features/settings/DataSection.tsx
```

```bash
git commit -m "$(cat <<'EOF'
Tre schermate stampano lo stato di un'annata, e in riparazione «in revisione» è vero e inutile

La tabella delle etichette non è più esportata: l'unico modo di ottenerne una è
passare anche la fase della riparazione, così il modo normale di sbagliare —
aggiornare il posto che si sta guardando e lasciare gli altri due — non è più
rappresentabile. La fase vince solo dentro `review`, perché la finestra resta in
`done` anche dopo la cristallizzazione che segue la riparazione e lì la parola
giusta torna a essere «cristallizzata».

La scheda dell'annata legge `league.get`, che la fase la porta già; il pannello
dei giocatori fuori dal listone legge `dataset.affected`, che non la porta, e quel
contratto non è stato allargato per un'etichetta: la lista delle leghe è già in
cache, la stessa che decide se la barra laterale si ritrae.

Release: patch
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

- [ ] **Passo 10: Le parole della riparazione**

Crea `src/renderer/src/features/repair/labels.ts`:

```ts
import type { RefundPolicy, ReleaseReason } from '@shared/domain'

/**
 * The words of the repair's two enums, in one place.
 *
 * Same reason as `features/leagues/labels.ts`: the rules panel, the line that
 * summarises them and every row's toggle say the same things, and text spread
 * across components is text that ends up worded differently in each.
 */

/** The two answers to "how much comes back?". */
export const REFUND_POLICY_LABELS: Record<RefundPolicy, string> = {
  all: 'tutto',
  half: 'metà',
}

/**
 * The two reasons in words, and they **oppose each other**: spec §6 gesture 5
 * wants them that way because confirming includes saying no. "svincolato" /
 * "non è più in Serie A" would be two things on different axes — the first
 * describes the gesture, the second the player — and whoever read them would not
 * know they were choosing between two.
 *
 * **Both entries serve the toggle**, where the entry not chosen has to say what
 * would happen if it were. Outside the toggle only `gone_from_serie_a` is ever
 * printed — the listone's mark on a row still on a roster, and the mark on a
 * released row — because the vocabulary of spec §10 gives "svincolato (nessun
 * marchio)" for `still_in_serie_a`: its mark is the absence of one.
 */
export const REASON_LABELS: Record<ReleaseReason, string> = {
  still_in_serie_a: 'resta in Serie A',
  gone_from_serie_a: 'non è più in Serie A',
}
```

- [ ] **Passo 11: Il pannello delle tre domande, che serve due gesti**

Crea `src/renderer/src/features/repair/RulesPanel.tsx`.

Le tre domande della spec §6 gesto 3 compaiono in **due** momenti: quando la finestra si apre dal
resoconto (gesto 3, `repair.open`) e quando le regole si cambiano dalla schermata degli svincoli
finché nessuno ha svincolato (gesto 5, `repair.update`). Sono le stesse tre domande con lo stesso
esempio: un componente solo, con una `purpose` che dice quale verbo sta servendo.

La trappola del componente riusato da un'altra fase dice cosa elencare prima di riusarlo: cosa
**decide** oltre a cosa mostra. Qui decide due cose e nient'altro — l'etichetta del bottone che
consegna, e se sotto compare la riga sul resoconto. Tutto il resto (le due domande, l'esempio, la
puntata minima, il bottone d'annullamento) è identico nei due casi, e questo è scritto nel
docblock perché il prossimo che ci mette dentro una terza differenza sappia dove va.

```tsx
import { useState } from 'react'
import Figure from '@/components/Figure'
import { REFUND_POLICIES, refundOf, type RefundPolicy } from '@shared/domain'
import { notices } from '@shared/errors'
import { REFUND_POLICY_LABELS } from './labels'

/** The three rules a repair window carries, spec §6 gesture 3. */
export type RepairRules = {
  minBid: number
  refundStillInSerieA: RefundPolicy
  refundGoneFromSerieA: RefundPolicy
}

/**
 * Which of the two gestures is being served.
 *
 * A discriminated union and not two loose props: `open` cannot be built without
 * the version number its footnote names, and `update` cannot carry one. Written
 * as `{ kind: string; reportVersion?: number }` the compiler would allow both
 * mistakes.
 */
export type RulesPurpose =
  | { kind: 'open'; reportVersion: number }
  | { kind: 'update' }

/**
 * The three questions of spec §6 gesture 3, for both gestures that ask them.
 *
 * **Two callers, one panel.** The report screen mounts it to *open* the window
 * (`repair.open`); the release screen mounts it under "Cambia le regole" to
 * update one (`repair.update`), which invariant 27 allows only while no player
 * has been released. The questions are the same; writing them twice would let
 * the two drift, and the one that drifts is the one nobody is looking at.
 *
 * **What `purpose` decides, and it is the whole list**: the submit button's
 * label, and whether the line about the report versions appears underneath.
 * Nothing else branches. Anyone adding a third difference adds it here, so this
 * list stays the answer to "what does this component decide".
 *
 * A panel in the flow and not a modal dialog: document 2 §1 does not want them,
 * and the review already sets the precedent — the crystallisation confirmation
 * is a strip inside the page. "Il dialogo" in the spec names the moment, not a
 * window.
 *
 * **No field that hands over on blur.** The minimum is kept in a local draft
 * updated on every keystroke, and the button does not depend on its value: a
 * field that handed over on blur in front of a button disabled until the value
 * arrives would leave the click falling into nothing, which is the trap CLAUDE.md
 * spells out in full.
 */
export default function RulesPanel({
  purpose,
  initial,
  topPricePaid,
  busy,
  onSubmit,
  onCancel,
}: {
  purpose: RulesPurpose
  /** Where the three fields start: the season's minimum when opening, the window's when updating. */
  initial: RepairRules
  /** The highest price paid, for the example. Null when the source has no purchases. */
  topPricePaid: number | null
  busy: boolean
  onSubmit: (next: RepairRules) => void
  onCancel: () => void
}): JSX.Element {
  const [still, setStill] = useState<RefundPolicy>(initial.refundStillInSerieA)
  const [gone, setGone] = useState<RefundPolicy>(initial.refundGoneFromSerieA)
  const [minBid, setMinBid] = useState(initial.minBid)

  return (
    <div className="border-t border-line px-4 py-3">
      <div className="flex flex-col gap-3">
        <Question
          label="Chi svincola e resta in Serie A: quanto torna indietro?"
          value={still}
          onChange={setStill}
          topPricePaid={topPricePaid}
        />
        <Question
          label="Chi non c’è più in Serie A: quanto torna indietro?"
          value={gone}
          onChange={setGone}
          topPricePaid={topPricePaid}
        />
        <label className="flex items-center gap-2 text-base">
          {/*
            The repair's minimum and **not** the season's: invariant 16 freezes
            the second from `auction` onwards, and changing it would make
            August's purchases illegal. They are two different columns on
            purpose, and this label says so in full.
          */}
          <span>Puntata minima della riparazione</span>
          <input
            type="number"
            min={1}
            className="w-16 rounded-md border border-line bg-surface-panel px-2 py-1 text-base"
            value={minBid}
            onChange={(e) => {
              const parsed = window.Number(e.target.value)
              // Truncated and never below 1, like the wizard's twins:
              // `type="number"` accepts `1.5`, and this field feeds a
              // `z.number().int().min(1)`. An emptied field does not mean zero:
              // the value stays where it was.
              if (e.target.value !== '' && Number.isFinite(parsed)) {
                setMinBid(Math.max(1, Math.trunc(parsed)))
              }
            }}
          />
        </label>
      </div>

      {purpose.kind === 'open' && (
        <p className="pt-3 text-sm text-fg-muted">
          {/* "Il bottone dice cosa succede", spec §6 gesture 3. In `notices`
              because it counts — it names the current version and the next —
              and CLAUDE.md keeps sentences that count beside the code. */}
          {notices.REPAIR_OPENING({ version: purpose.reportVersion })}
        </p>
      )}

      <div className="flex items-center gap-3 pt-3">
        <button
          className="rounded-md border border-line bg-surface-raised px-3 py-1 text-base disabled:opacity-40"
          disabled={busy}
          onClick={() =>
            onSubmit({ minBid, refundStillInSerieA: still, refundGoneFromSerieA: gone })
          }
        >
          {purpose.kind === 'open' ? 'Apri la riparazione' : 'Salva le regole'}
        </button>
        <button
          className="rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg"
          onClick={onCancel}
        >
          Annulla
        </button>
      </div>
    </div>
  )
}

/**
 * One of the two questions, with its example.
 *
 * The example sits **on the highest price paid in the season**, spec §6 gesture
 * 3: the rounding of answer 4 shows only on a real figure, and on a fixture
 * where every price is 1, "half of 1 is 1" shows nothing.
 *
 * **The label before the figure, and no verb.** "di 47 tornano indietro 24"
 * agrees with the second number and breaks at one; "pagato 47 · recupera 24" is
 * the label-figure pair the report already uses, and has nothing to agree with.
 * With no purchases the example is not printed: there is no price for it to be
 * the example of, and inventing one would be a fake answer to a question that
 * has none.
 */
function Question({
  label,
  value,
  onChange,
  topPricePaid,
}: {
  label: string
  value: RefundPolicy
  onChange: (next: RefundPolicy) => void
  topPricePaid: number | null
}): JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="text-base">{label}</span>
      <div className="flex gap-1">
        {REFUND_POLICIES.map((policy) => (
          <button
            key={policy}
            className={`rounded-md border px-2.5 py-1 text-base ${
              policy === value
                ? 'border-line bg-surface-raised text-fg'
                : 'border-line text-fg-muted hover:text-fg'
            }`}
            aria-pressed={policy === value}
            onClick={() => onChange(policy)}
          >
            {REFUND_POLICY_LABELS[policy]}
            {/* Two questions, two identical pairs of buttons: without this the
                accessible name of four buttons is "tutto, metà, tutto, metà".
                The leading space is not an oversight — without it the name comes
                out glued to the word before. */}
            <span className="sr-only"> — {label}</span>
          </button>
        ))}
      </div>
      {topPricePaid !== null && (
        <span className="text-sm text-fg-muted">
          esempio · pagato <Figure value={topPricePaid} kind="money" /> · recupera{' '}
          <Figure value={refundOf(topPricePaid, value)} kind="money" />
        </span>
      )}
    </div>
  )
}
```

- [ ] **Passo 12: La carta di una squadra**

Crea `src/renderer/src/features/repair/TeamReleases.tsx`:

```tsx
import Figure from '@/components/Figure'
import RoleBadge from '@/components/RoleBadge'
import { RELEASE_REASONS, type ReleaseReason } from '@shared/domain'
import type { ReleasableRow, ReleaseBoardTeam, ReleasedRow, RepairWindow } from '@shared/types'
import { refundPreview } from './board'
import { REASON_LABELS } from './labels'

/**
 * One roster on the release screen, spec §6 gesture 5.
 *
 * **The header puts the label before the figure**, as the report already does
 * and for the same reason: no word then has to agree with a number. "svincolati
 * 3" has nothing to agree with, "3 svincolati" does, and with a single release
 * the line would read "1 svincolati" — the defect CLAUDE.md says came out of
 * three different codes in three tasks running.
 *
 * And the three fields are printed **always**, with the zeroes spelled out:
 * "svincolati 0 · recuperati 0 · in mano 62". A team that has released nobody
 * and one that has released three must have the same line with different
 * numbers, or comparing two rosters becomes comparing two layouts.
 *
 * **`repair` and not `window`** as the prop name: `window` is the browser
 * global, and the sibling panel reads it (`window.Number` in `RulesPanel`):
 * shadowing it inside a component is the kind of thing that compiles and then
 * does something else — which is also why `board.ts` calls its parameter
 * `repair`.
 */
export default function TeamReleases({
  team,
  repair,
  editable,
  busy,
  reasons,
  onReason,
  onRelease,
  onUndo,
}: {
  team: ReleaseBoardTeam
  repair: RepairWindow
  /** Only in phase `release`. Outside it, the card is the record of what happened. */
  editable: boolean
  busy: boolean
  /** The reason chosen by hand, per purchase. Absent means "the one the listone proposes". */
  reasons: ReadonlyMap<number, ReleaseReason>
  onReason: (purchaseId: number, reason: ReleaseReason) => void
  onRelease: (purchaseId: number, reason: ReleaseReason) => void
  onUndo: (releaseId: number) => void
}): JSX.Element {
  return (
    <li className="border-b border-line pb-2">
      <header className="flex flex-wrap items-baseline gap-x-3 border-b border-line px-3 py-1.5">
        {/* The team colour bar, as on the auction board: `aria-hidden` because
            the name is written next to it, and colour alone is never information
            (document 7 §12). `?? 'var(--color-line)'` because `color` is
            nullable on the contract and a null there is a type error, not a
            transparent bar — the roster board does the same. */}
        <span
          aria-hidden="true"
          className="h-3 w-1 shrink-0 rounded-sm"
          style={{ backgroundColor: team.color ?? 'var(--color-line)' }}
        />
        <h2 className="min-w-0 truncate text-base">{team.name}</h2>
        <span className="ml-auto text-base text-fg-muted">
          svincolati <Figure value={team.releasedCount} /> · recuperati{' '}
          {/* `money`, so amber and counted over 200ms: it is money, and the
              label in front removes the noun the animation would make disagree. */}
          <Figure value={team.refunded} kind="money" /> · in mano{' '}
          <Figure value={team.credits} kind="money" />
        </span>
      </header>

      {team.released.length > 0 && (
        <ul className="px-3 py-1">
          {team.released.map((row) => (
            <Released key={row.id} row={row} editable={editable} busy={busy} onUndo={onUndo} />
          ))}
        </ul>
      )}

      {editable && (
        <ul className="px-3 py-1">
          {/*
            In the order the main process sends them, without reordering. An
            order decided here and one decided there would give two different
            lists of the same roster, and the row the listone proposes is found
            by its mark, not by its position.
          */}
          {team.releasable.map((row) => (
            <Releasable
              key={row.purchaseId}
              row={row}
              repair={repair}
              busy={busy}
              reason={reasons.get(row.purchaseId) ?? row.proposedReason}
              onReason={onReason}
              onRelease={onRelease}
            />
          ))}
          {team.releasable.length === 0 && (
            <li className="py-0.5 text-base text-fg-muted">Nessun giocatore in rosa.</li>
          )}
        </ul>
      )}
    </li>
  )
}

/** A row still on the roster: it can be released. */
function Releasable({
  row,
  repair,
  busy,
  reason,
  onReason,
  onRelease,
}: {
  row: ReleasableRow
  repair: RepairWindow
  busy: boolean
  reason: ReleaseReason
  onReason: (purchaseId: number, reason: ReleaseReason) => void
  onRelease: (purchaseId: number, reason: ReleaseReason) => void
}): JSX.Element {
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-0.5 text-base">
      <RoleBadge role={row.slotRole} />
      <span className="min-w-0 flex-1 truncate">{row.playerName}</span>

      {/*
        The listone's mark, and it is **not** a duplicate of the toggle beside
        it. The toggle says what you chose; this says the January listone no
        longer has that player. The two come apart the moment "resta in Serie A"
        is pressed on a marked row, which is exactly the gesture the spec calls
        "confirming includes saying no". The colour is `--unavailable`, which in
        document 7 §3 already means "no longer available" and here needs to mean
        nothing else. The words come from `REASON_LABELS`, the same entry the
        toggle prints: two sources for one phrase are what that module exists
        to avoid.
      */}
      {row.proposedReason === 'gone_from_serie_a' && (
        <span className="label shrink-0 text-micro text-unavailable">
          {REASON_LABELS.gone_from_serie_a}
        </span>
      )}

      <span className="shrink-0 text-fg-muted">
        pagato <Figure value={row.pricePaid} kind="money" /> · recupera{' '}
        {/* Present tense and not the participle: nothing has happened yet. The
            already-released row below says "recuperati", which is a fact.
            Neither of the two agrees with a figure. */}
        <Figure value={refundPreview(repair, row, reason)} kind="money" />
      </span>

      <span className="flex shrink-0 gap-1">
        {RELEASE_REASONS.map((r) => (
          <button
            key={r}
            className={`rounded-md border px-2 py-0.5 text-micro ${
              r === reason
                ? 'border-line bg-surface-raised text-fg'
                : 'border-line text-fg-muted hover:text-fg'
            }`}
            aria-pressed={r === reason}
            onClick={() => onReason(row.purchaseId, r)}
          >
            {REASON_LABELS[r]}
            {/* Two hundred rows with the same accessible name are two hundred
                buttons that are indistinguishable to anyone not looking at the
                screen. The leading space is not an oversight: without it the
                name comes out glued to the word before. */}
            <span className="sr-only"> per {row.playerName}</span>
          </button>
        ))}
      </span>

      <button
        className="shrink-0 rounded-md border border-line bg-surface-raised px-2 py-0.5 text-base disabled:opacity-40"
        disabled={busy}
        onClick={() => onRelease(row.purchaseId, reason)}
      >
        Svincola<span className="sr-only"> {row.playerName}</span>
      </button>
    </li>
  )
}

/** A row already released: it can only be undone, and only in phase `release`. */
function Released({
  row,
  editable,
  busy,
  onUndo,
}: {
  row: ReleasedRow
  editable: boolean
  busy: boolean
  onUndo: (releaseId: number) => void
}): JSX.Element {
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-0.5 text-base text-fg-muted">
      <RoleBadge role={row.slotRole} />
      <span className="min-w-0 flex-1 truncate">{row.playerName}</span>
      {/*
        The **confirmed** reason, the one frozen into the release row, never
        re-read from the listone: `delisted_at` is cleared on the next import,
        this is not. Spec §4. And only one of the two reasons carries a mark,
        spec §10: `still_in_serie_a` is "svincolato (nessun marchio)". Nothing is
        lost — the row already reads as released: `recuperati` instead of
        `recupera`, no toggle, `Annulla` instead of `Svincola`.
      */}
      {row.reason === 'gone_from_serie_a' && (
        <span className="label shrink-0 text-micro">{REASON_LABELS.gone_from_serie_a}</span>
      )}
      <span className="shrink-0">
        pagato <Figure value={row.pricePaid} kind="money" /> · recuperati{' '}
        <Figure value={row.refund} kind="money" />
      </span>
      {editable && (
        <button
          className="shrink-0 rounded-md border border-line px-2 py-0.5 text-base hover:text-fg disabled:opacity-40"
          disabled={busy}
          onClick={() => onUndo(row.id)}
        >
          Annulla<span className="sr-only"> lo svincolo di {row.playerName}</span>
        </button>
      )}
    </li>
  )
}
```

- [ ] **Passo 13: La schermata**

Crea `src/renderer/src/features/repair/RepairView.tsx`:

```tsx
import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { call, IpcError } from '@/lib/ipc'
import { useLeagueStore } from '@/stores/league'
import { creditsBack, errorMessages, notices, releases } from '@shared/errors'
import type { ReleaseReason } from '@shared/domain'
import type { LeagueSummary, ReleaseBoard } from '@shared/types'
import { releaseSummary } from './board'
import { REFUND_POLICY_LABELS } from './labels'
import RulesPanel, { type RepairRules } from './RulesPanel'
import TeamReleases from './TeamReleases'

/**
 * The release screen, spec §6 gesture 5, plus gesture 7 in the footer.
 *
 * It lives inside the review: the repair window is not a sixth league state, it
 * is a child row with three phases of its own, and the season stays in `review`
 * until the report that follows the repair is crystallised; after that it is
 * `closed`, and the window stays, in `done`.
 *
 * **The board renders in all three phases, with gestures only in `release`.** In
 * `bidding` and in `done` the releases already made are the only place to read
 * them until the report that follows the repair is crystallised, and a screen
 * that said only "go elsewhere" would throw away the only record there is. The
 * rows still on rosters do disappear: showing them without the button would be
 * offering something that can no longer be done.
 *
 * The league name is not on `ReleaseBoard`, which carries the window and the
 * rosters: the name and the status are read off `league.list`, which the sidebar
 * already has in cache on the same key and which therefore costs no call.
 */
export default function RepairView(): JSX.Element {
  const params = useParams()
  const id = window.Number(params.id)
  const setActive = useLeagueStore((s) => s.setActiveLeague)

  useEffect(() => {
    if (Number.isInteger(id)) setActive(id)
  }, [id, setActive])

  const win = useQuery({
    queryKey: ['repair.get', id],
    queryFn: () => call('repair.get', { leagueId: id }),
    enabled: Number.isInteger(id),
  })

  const windowId = win.data?.id ?? null

  const board = useQuery({
    queryKey: ['repair.board', windowId],
    queryFn: () => call('repair.board', { windowId: windowId as number }),
    enabled: windowId !== null,
  })

  const leagues = useQuery({ queryKey: ['league.list'], queryFn: () => call('league.list') })

  if (win.isPending || leagues.isPending) return <Frame>{null}</Frame>

  if (win.isError || leagues.isError) {
    const e = win.error ?? leagues.error
    return (
      <Frame>
        <p className="text-base text-blocking">
          {e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </Frame>
    )
  }

  const league = leagues.data.find((l) => l.id === id)
  if (!league) {
    return (
      <Frame>
        <p className="text-base text-fg-muted">{errorMessages.LEAGUE_MISSING()}</p>
      </Frame>
    )
  }

  /**
   * No window: not an error, a season that is not under repair — most seasons,
   * for ever. The invitation names the gesture with the word on the button that
   * performs it, and sends you where that button is.
   */
  if (win.data === null) {
    return (
      <Frame>
        <p className="max-w-xl text-base text-fg-muted">
          Questa annata non ha una riparazione aperta. Si apre dal resoconto, con «Apri la
          riparazione di gennaio».
        </p>
        <p className="pt-2">
          <Link
            to={`/lega/${id}/resoconto`}
            className="text-base underline underline-offset-2 hover:text-fg"
          >
            Vai al resoconto
          </Link>
        </p>
      </Frame>
    )
  }

  if (board.isPending) return <Frame>{null}</Frame>

  if (board.isError) {
    return (
      <Frame>
        <p className="text-base text-blocking">
          {board.error instanceof IpcError ? board.error.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </Frame>
    )
  }

  return (
    <Screen
      leagueId={id}
      leagueName={league.name}
      leagueStatus={league.status}
      board={board.data}
    />
  )
}

function Frame({ children }: { children: React.ReactNode }): JSX.Element {
  return <div className="flex h-full flex-col p-4">{children}</div>
}

function Screen({
  leagueId,
  leagueName,
  leagueStatus,
  board,
}: {
  leagueId: number
  leagueName: string
  leagueStatus: LeagueSummary['status']
  board: ReleaseBoard
}): JSX.Element {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const repair = board.window
  const editable = repair.phase === 'release'
  const summary = useMemo(() => releaseSummary(board), [board])

  const [refusal, setRefusal] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [rulesOpen, setRulesOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)

  /**
   * The reason chosen by hand, per purchase, and it lives here and not inside a
   * team's card.
   *
   * Inside the card it would have reset on every release — the card remounts —
   * taking with it the toggles flipped on the *other* rows of that roster, which
   * is a silent loss. Here it survives the writes, and the keys of rows now
   * released stay inert: nobody reads them any more.
   */
  const [reasons, setReasons] = useState<ReadonlyMap<number, ReleaseReason>>(new Map())

  function absorb(next: ReleaseBoard): void {
    queryClient.setQueryData(['repair.board', repair.id], next)
    queryClient.setQueryData(['repair.get', leagueId], next.window)
    // A release deletes a purchase and changes credits and slots: whoever reads
    // `auction.state` — the review, the assignment panel, the board — is looking
    // at a roster that no longer exists. `league.list` too: a release and its
    // undo bump `league.updatedAt`, which orders `league.list` and so the
    // sidebar selector. The phase does not change here.
    void queryClient.invalidateQueries({ queryKey: ['auction.state', leagueId] })
    void queryClient.invalidateQueries({ queryKey: ['auction.history', leagueId] })
    void queryClient.invalidateQueries({ queryKey: ['league.list'] })
  }

  async function release(purchaseId: number, reason: ReleaseReason): Promise<void> {
    setBusy(true)
    setRefusal(null)
    try {
      absorb(await call('repair.release', { windowId: repair.id, purchaseId, reason }))
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    } finally {
      setBusy(false)
    }
  }

  async function undoRelease(releaseId: number): Promise<void> {
    setBusy(true)
    setRefusal(null)
    try {
      absorb(await call('repair.undoRelease', { releaseId }))
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    } finally {
      setBusy(false)
    }
  }

  /**
   * "Cambia le regole", gesture 5.
   *
   * Only what changed travels: `repair.update` takes its three fields as
   * optional on purpose, "arriva solo quello che cambia", so that the log line
   * does not claim three rules changed every time. Building the object by
   * comparison and not by spreading is the only way that promise stays true.
   */
  async function saveRules(next: RepairRules): Promise<void> {
    const changed = {
      ...(next.minBid !== repair.minBid ? { minBid: next.minBid } : {}),
      ...(next.refundStillInSerieA !== repair.refundStillInSerieA
        ? { refundStillInSerieA: next.refundStillInSerieA }
        : {}),
      ...(next.refundGoneFromSerieA !== repair.refundGoneFromSerieA
        ? { refundGoneFromSerieA: next.refundGoneFromSerieA }
        : {}),
    }
    // Nothing changed, nothing sent. The service would accept an empty update
    // and still bump `league.updatedAt` — which moves the season to the top of
    // the sidebar selector — and log a `repair.update` that says nothing.
    if (Object.keys(changed).length === 0) {
      setRulesOpen(false)
      return
    }
    setBusy(true)
    setRefusal(null)
    try {
      const updated = await call('repair.update', { windowId: repair.id, ...changed })
      queryClient.setQueryData(['repair.get', leagueId], updated)
      // The two policies decide `refundIfReleased` row by row, and the minimum
      // decides the floor in the auction panel: the board is re-fetched, not
      // patched by hand.
      await queryClient.invalidateQueries({ queryKey: ['repair.board', repair.id] })
      void queryClient.invalidateQueries({ queryKey: ['auction.state', leagueId] })
      // `updateWindow` bumps `league.updatedAt` too, like a release.
      void queryClient.invalidateQueries({ queryKey: ['league.list'] })
      setRulesOpen(false)
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    } finally {
      setBusy(false)
    }
  }

  async function cancelWindow(): Promise<void> {
    setBusy(true)
    setRefusal(null)
    try {
      await call('repair.cancel', { windowId: repair.id })
      await queryClient.invalidateQueries()
      // The season goes back where it was, and where it was is known by the
      // report: that is where the repair is opened from, and where it has to be
      // reopened from after importing the January listone.
      navigate(`/lega/${leagueId}/resoconto`)
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setBusy(false)
    }
  }

  /**
   * Gesture 7, and it always asks for confirmation.
   *
   * Not like crystallisation, which only asks when there is something to list:
   * there the step undoes itself ("Riapri per modifiche"), here the phases only
   * go forward — `release → bidding → done`, invariant 23 — and afterwards
   * nobody releases anyone.
   */
  async function closeReleases(): Promise<void> {
    if (!confirming) {
      setConfirming(true)
      return
    }
    setBusy(true)
    setRefusal(null)
    try {
      await call('repair.closeReleases', { windowId: repair.id })
      await queryClient.invalidateQueries()
      // Where the buying happens: the assignment panel is mounted in the review.
      navigate(`/lega/${leagueId}/revisione`)
    } catch (e) {
      setConfirming(false)
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setBusy(false)
    }
  }

  /**
   * What the strip says outside `release`, and where it sends you.
   *
   * In `bidding` it is the refusal's own sentence, the same fact told to the
   * same person — the precedent is `notices.CRYSTALLISED()` in the review. In
   * `done` it depends on the season and not on the window, whose phase never
   * leaves `done`: in `review` the prices get corrected and the season
   * crystallised — «Cristallizza il resoconto» is at the bottom of the review —
   * and in `closed` that has already happened. Neither names a version number:
   * after a reopen the next one is not `baseVersion + 1`.
   */
  const band =
    repair.phase === 'bidding'
      ? { text: errorMessages.REPAIR_RELEASES_CLOSED(), to: 'revisione', link: 'Vai all’asta di riparazione' }
      : leagueStatus === 'closed'
        ? { text: 'La riparazione è chiusa e il resoconto è cristallizzato.', to: 'resoconto', link: 'Vai al resoconto' }
        : { text: 'La riparazione è chiusa: adesso si correggono i prezzi e si cristallizza il resoconto.', to: 'revisione', link: 'Vai alla revisione' }

  return (
    <div className="flex h-screen min-h-0 flex-col">
      <header className="flex items-baseline gap-3 border-b border-line px-4 py-2">
        <h1 className="min-w-0 truncate font-display text-heading font-medium">{leagueName}</h1>
        <span className="shrink-0 text-base text-fg-muted">riparazione</span>
        <span className="ml-auto shrink-0 text-base text-fg-muted">
          {/* Two fragments that count on their own, like the review's header:
              "nessuno svincolo · 0 crediti recuperati" on day one. Text and not
              `Figure`, so no amber and no count-up — here the nouns are present,
              and a number animating beside a noun chosen on the arrival value
              makes them disagree halfway through. */}
          {releases(summary.released)} · {creditsBack(summary.refunded)}
        </span>
      </header>

      {!editable && (
        <p className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-1.5 text-base text-fg-muted">
          {band.text}
          <Link
            to={`/lega/${leagueId}/${band.to}`}
            className="underline underline-offset-2 hover:text-fg"
          >
            {band.link}
          </Link>
        </p>
      )}

      {editable && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2 text-base">
          {/* The rules in force, on screen always and not only while they are
              being changed: after the first release they cannot be touched
              (invariant 27) and they stay the only thing that explains the
              figures in the "recupera" column. */}
          <span className="text-fg-muted">
            resta in Serie A: {REFUND_POLICY_LABELS[repair.refundStillInSerieA]} · non è più in
            Serie A: {REFUND_POLICY_LABELS[repair.refundGoneFromSerieA]} · puntata minima{' '}
            {repair.minBid}
          </span>
          {/*
            The two gestures that invariants 27 and 24 close at the first release
            disappear together, and it is the only thing the interface decides
            here: the services refuse anyway, with `REPAIR_RULES_LOCKED` and
            `REPAIR_HAS_RELEASES`, which name the count.
          */}
          {summary.released === 0 && (
            <>
              <button
                className="ml-auto rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg"
                onClick={() => setRulesOpen((open) => !open)}
              >
                Cambia le regole
              </button>
              <button
                className="rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg disabled:opacity-40"
                disabled={busy}
                onClick={() => void cancelWindow()}
              >
                Annulla la riparazione
              </button>
            </>
          )}
        </div>
      )}

      {editable && rulesOpen && (
        <RulesPanel
          purpose={{ kind: 'update' }}
          initial={{
            minBid: repair.minBid,
            refundStillInSerieA: repair.refundStillInSerieA,
            refundGoneFromSerieA: repair.refundGoneFromSerieA,
          }}
          topPricePaid={summary.topPricePaid}
          busy={busy}
          onSubmit={(next) => void saveRules(next)}
          onCancel={() => setRulesOpen(false)}
        />
      )}

      {refusal !== null && (
        <p className="border-b border-line px-4 py-1.5 text-base text-blocking">{refusal}</p>
      )}

      <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
        {/*
          The empty state, and it is about the **listone's proposal**, not about
          the rosters: the roster rows are there, simply none of them is outside
          the January listone. That is why it sits above the teams and not inside
          a card — the condition belongs to the whole board — and why it shows
          even while the list below is full.
        */}
        {editable && summary.proposed === 0 && (
          <p className="max-w-2xl pb-3 text-base text-fg-muted">
            {notices.NO_LISTONE_PROPOSALS({ released: summary.released })}
          </p>
        )}

        <ul className="flex flex-col gap-3">
          {board.teams.map((team) => (
            <TeamReleases
              key={team.teamId}
              team={team}
              repair={repair}
              editable={editable}
              busy={busy}
              reasons={reasons}
              onReason={(purchaseId, reason) =>
                setReasons((prev) => new Map(prev).set(purchaseId, reason))
              }
              onRelease={(purchaseId, reason) => void release(purchaseId, reason)}
              onUndo={(releaseId) => void undoRelease(releaseId)}
            />
          ))}
        </ul>
      </div>

      {editable && (
        <div className="border-t border-line px-4 py-2">
          {confirming && (
            <p className="pb-2 text-base text-fg-muted">
              {notices.CLOSING_RELEASES({ n: summary.released, refunded: summary.refunded })}
            </p>
          )}
          <div className="flex items-center gap-3">
            {confirming && (
              <button
                className="rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg"
                onClick={() => setConfirming(false)}
              >
                Annulla
              </button>
            )}
            <button
              className="mx-auto rounded-md border border-line bg-surface-raised px-4 py-1.5 text-base disabled:opacity-40"
              disabled={busy}
              onClick={() => void closeReleases()}
            >
              {/* The second label is the same in both branches of the
                  confirmation, because the gesture is the same: what changes is
                  the sentence above, which at zero releases asks a question
                  instead of summarising. */}
              {confirming ? 'Chiudi e apri l’asta' : 'Chiudi gli svincoli'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
```

- [ ] **Passo 14: La rotta**

In `src/renderer/src/App.tsx`, dopo la riga 6 (`import ReviewView …`):

```ts
import RepairView from './features/repair/RepairView'
```

e subito dopo la rotta della revisione (riga 64), perché è lì che la riparazione vive:

```tsx
              {/* La riparazione di gennaio, spec §6 gesto 5. Sta accanto alla
                  revisione e non alla vista d'asta perché la finestra vive
                  dentro `review`: aprirla su un'annata `closed` la riporta in
                  `review` (`openWindow` riusa `reopenInto`), e non aggiunge un
                  sesto stato. Rotta a tre segmenti come le altre, quindi non
                  contende niente a `/lega/nuova/:seriesId`. */}
              <Route path="/lega/:id/riparazione" element={<RepairView />} />
```

- [ ] **Passo 15: La voce nella barra laterale**

Senza, la schermata si raggiunge solo dal resoconto e non si torna. Ma non è una sezione fissa
come le altre sei: compare quando l'annata ha una finestra, e resta anche a riparazione finita —
le sole scritture che tolgono una riga di `repair_window` sono `cancelWindow`, in `release` a zero
svincoli, e le cascate che tolgono o sostituiscono l'annata intera.

In `src/renderer/src/components/AppShell.tsx`, la riga 6 diventa:

```ts
import { useDense, useOpenLeagueId, useRepairPhases } from '@/lib/league'
```

Dentro `LeagueSections` (riga 149), **prima** del `if (openId === null) return …`, che è
un'uscita anticipata e sotto la quale un hook girerebbe solo in alcune render:

```tsx
  /**
   * The repair is not a fixed section: it appears once the season has a window,
   * in every phase, and it stays after the repair is over.
   *
   * In `done` too, where there is nothing left to do, and after gesture 10: the
   * screen is where the releases made are listed together, and its strip says
   * where the season stands and where to go. An entry that vanished the moment
   * the work was finished would take that record away with the gesture.
   *
   * From the list already in cache, the same one that decides whether the bar
   * retracts.
   */
  const repairPhases = useRepairPhases()
  const inRepair = openId !== null && repairPhases.has(openId)
```

e, subito dopo il `SECTIONS.map(...)` dentro il frammento che `LeagueSections` ritorna (cioè fra
la parentesi che chiude il `.map` e il `</>`):

```tsx
      {inRepair && <Entry to={`/lega/${openId}/riparazione`} label="Riparazione" end />}
```

- [ ] **Passo 16: La porta — i gesti 2 e 3 nel piede del resoconto**

È il passo che rende la fase raggiungibile. Senza, tutto quello che sta sopra esiste e nessuno ci
arriva: `repair.get` risponde `null` per sempre, e la schermata del Passo 13 rimanda a un bottone
che non c'è.

Il file è `src/renderer/src/features/report/ReportView.tsx`, di un'altra fase, e si tocca in
sette regioni: (1) la riga 3; (2) l'import di `RulesPanel`; (3) la query `repair.get`; (4) il
docblock della guardia e le due guardie; (5) la chiamata a `Report`, la sua destrutturazione e la
sua firma; (6) `navigate`, `opening` e `openRepair` accanto a `busy`; (7) il piede, e il pannello
sotto. La fascia delle statistiche e il blocco delle rose **non si toccano**: sono del Task 14.

**(a) Gli import.** La riga 3 diventa, **una volta sola**:

```ts
import { Link, useNavigate, useParams } from 'react-router-dom'
```

`Link` serve al piede (f), `useNavigate` a `openRepair` (e). E fra gli import da `@/`, subito dopo
quello di `@/lib/format`, una riga nuova:

```ts
import RulesPanel, { type RepairRules } from '@/features/repair/RulesPanel'
```

**(b) La query `repair.get`.** Nel componente `ReportView`, dopo la `useQuery` di `league`
(quella su `['auction.state', id]`):

```tsx
  /**
   * C'è già una riparazione su questa annata?
   *
   * Serve a una cosa sola: nel piede, al posto di «Apri la riparazione di
   * gennaio», il link «Vai alla riparazione» quando la risposta è non-null. Il
   * servizio rifiuterebbe comunque con `REPAIR_ALREADY_EXISTS`, ma un bottone che
   * offre un gesto già fatto è un bottone che mente, e qui la risposta si sa
   * prima di premerlo.
   *
   * Stessa chiave della schermata della riparazione, `['repair.get', id]`: le
   * due leggono la stessa voce di cache, quindi aprire la finestra da qui la
   * lascia già scritta di là.
   */
  const repair = useQuery({
    queryKey: ['repair.get', id],
    queryFn: () => call('repair.get', { leagueId: id }),
    enabled: Number.isInteger(id),
  })
```

**(c) Le due guardie.** La riga della guardia di attesa diventa:

```tsx
  if (versions.isPending || detail.isPending || league.isPending || repair.isPending)
    return <Frame>{null}</Frame>
```

e quella dell'errore:

```tsx
  if (versions.isError || detail.isError || repair.isError) {
    const e = versions.error ?? detail.error ?? repair.error
```

Il docblock da toccare è quello che sta **sopra la guardia**, non quello sopra la query `league`:
spiega già perché `league` è nella guardia d'attesa — «finché quella query non risponde `falso`
vuol dire *non lo so ancora*» — e vale identico qui: un piede che mostrasse «Apri la riparazione di
gennaio» mentre `repair.get` sta ancora rispondendo farebbe lampeggiare un bottone che poi
sparisce. Due sostituzioni con lo strumento `Edit`, che rifiuta una stringa assente — mai
`perl -pi`: «con le altre due» → «con le altre tre»; e «Le tre partono insieme», che **va a capo**
fra «Le» e «tre», → «Le quattro partono insieme». Poi, in coda allo stesso docblock, **non** «nelle
stesse due guardie» — `league` sta solo in quella d'attesa — ma:

```
   *
   * Da questa fase anche `repair.get` sta nella guardia d'attesa, per la stessa
   * ragione di `league` — il piede offre o non offre l'apertura della
   * riparazione, e «non lo so ancora» non è nessuna delle due — e in quella
   * d'errore con `versions` e `detail`.
```

**(d) Le due prop nuove su `Report`.** Nella chiamata, dentro il `return` finale di `ReportView`:

```tsx
    <Report
      leagueId={id}
      detail={detail.data}
      versions={versions.data}
      crystallised={league.data?.league.status === 'closed'}
      annataMinBid={league.data.league.minBid}
      hasRepair={repair.data !== null}
      chosen={chosen}
      onChoose={setChosen}
    />
```

`league.data.league.minBid` senza `?.`: più sopra il `if (!league.data)` ha già restituito,
quindi qui il compilatore sa che c'è.

**`hasRepair` e non `repairOpen`**: una finestra in `done` non è aperta, e resta «riparazione
esistente» per sempre — una seconda apertura rifiuta con `REPAIR_ALREADY_EXISTS`. E tutte e due le
prop vanno **anche nella destrutturazione** della firma, `{ leagueId, detail, versions,
crystallised, annataMinBid, hasRepair, chosen, onChoose }`: senza, il typecheck si ferma.

E nella firma di `Report`, dopo `crystallised`:

```tsx
  /**
   * Il minimo dell'annata, che precompila la puntata minima della riparazione
   * (spec §6 gesto 3). **Non è lo stesso numero**: l'invariante 16 congela
   * quello dell'annata da `auction` in poi, e la riparazione ne ha uno suo che
   * vive sulla finestra. Questo è solo il valore da cui il campo parte.
   */
  annataMinBid: number
  /** Vero se una riparazione su questa annata esiste già, in qualunque fase. */
  hasRepair: boolean
```

**(e) Lo stato e la chiamata, dentro `Report`.** Accanto a `const [busy, setBusy] = useState(false)`:

```tsx
  const navigate = useNavigate()
  const [opening, setOpening] = useState(false)

  /**
   * Il gesto 3, spec §6: le tre domande, e poi la finestra.
   *
   * Naviga sulla schermata degli svincoli invece di restare qui: da questo
   * momento il posto dove si lavora è quello, e il resoconto che si sta
   * guardando è diventato «com'era prima» — che è precisamente la frase che il
   * pannello ha appena promesso.
   *
   * Niente `finally { setBusy(false) }`: la strada che riesce naviga via e il
   * componente si smonta. La strada che fallisce lo rimette a mano, come fa
   * `cancelWindow` nella schermata degli svincoli.
   */
  async function openRepair(rules: RepairRules): Promise<void> {
    setBusy(true)
    setRefusal(null)
    try {
      await call('repair.open', { leagueId, ...rules })
      await queryClient.invalidateQueries()
      navigate(`/lega/${leagueId}/riparazione`)
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setBusy(false)
    }
  }
```

**(f) Il piede.** Il `<footer>` esistente finisce con il ternario su `crystallised` e la riga del
rifiuto. Il ternario si avvolge, insieme al blocco nuovo, in **un contenitore solo** con `ml-auto`,
e `ml-auto` si **toglie** dai due rami — il bottone «Riapri per modifiche» e il `<p>` «L’annata è
aperta in revisione…». Il blocco nuovo va **dopo** il ternario, dentro il contenitore. Messo prima
del ternario, con `ml-auto` sui due rami, il bottone restava dall'altra parte del piede, a 355px;
messo dopo senza contenitore, il piede è `flex-wrap`, e un piede che va a capo può mandarci due
fratelli uno per volta. Il contenitore resta **per costruzione**, non per una misura: in Chrome
headless, stesse classi e carattere di ripiego, succedeva in 4 casi su 12; nell'app, coi caratteri
veri, mai — zero casi a 1440, a 1100×700 e a 1200×700 con 61 lunghezze della sonda «Salvato in…», e
il verso rotto (contenitore tolto, `ml-auto` rimesso sui due rami) non l'ha preso nessuna misura. Il
ternario diventa:

```tsx
        <div className="ml-auto flex items-center gap-3">
          {crystallised ? (
            <button
              className="rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg disabled:opacity-40"
              disabled={busy}
              onClick={() => void reopen()}
            >
              Riapri per modifiche
            </button>
          ) : (
            <p className="text-sm text-fg-muted">
              L’annata è aperta in revisione: questo è il resoconto di com’era.
            </p>
          )}
          {/*
            Il gesto 2 della spec §6: «Apri la riparazione di gennaio», accanto a
            «Riapri per modifiche».

            **Non sta dentro il ternario di `crystallised`, ed è voluto.** Il §6
            gesto 2 dice «visibile con almeno una versione cristallizzata, in
            `closed` o in `review`», e `crystallised` qui vuol dire soltanto
            `status === 'closed'`: legandolo a quello, il gesto sparirebbe su
            un'annata riaperta, che è uno dei due punti da cui la finestra si apre
            — `repair_window.opened_from` ha due valori proprio per questo, e serve
            all'annullamento, che deve rimettere lo stato esatto di prima.
            La condizione «almeno una versione cristallizzata» questa schermata la
            garantisce già da sé: `Report` si rende solo quando `snapshot.get` ha
            risposto non-null. Il rifiuto `REPAIR_NEEDS_SNAPSHOT` resta la guardia
            vera, nel servizio.

            Ternario e bottone stanno in un contenitore solo con `ml-auto`, e non
            `ml-auto` sui due rami: il piede va a capo, e due elementi fratelli
            possono andarci uno per volta.
          */}
          {hasRepair ? (
            <Link
              to={`/lega/${leagueId}/riparazione`}
              className="text-sm underline underline-offset-2 text-fg-muted hover:text-fg"
            >
              Vai alla riparazione
            </Link>
          ) : (
            <button
              className="rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg disabled:opacity-40"
              disabled={busy}
              onClick={() => setOpening((open) => !open)}
            >
              Apri la riparazione di gennaio
            </button>
          )}
        </div>
```

e **sotto** il `</footer>`, come ultimo figlio del `<div className="flex h-screen min-h-0
flex-col">`:

```tsx
      {opening && (
        <RulesPanel
          purpose={{ kind: 'open', reportVersion: versions[0].version }}
          initial={{
            // Le tre risposte di partenza: il minimo dell'annata, e «metà» per
            // tutte e due le politiche. Non è un default nascosto — il contratto
            // di `repair.open` le pretende tutte e tre — è la posizione da cui il
            // dialogo parte, e la spec §6 gesto 3 precompila solo il minimo.
            minBid: annataMinBid,
            refundStillInSerieA: 'half',
            refundGoneFromSerieA: 'half',
          }}
          // Il prezzo più alto della versione che si sta guardando — l'ultima, a
          // meno che il selettore dica altro — che è la cifra che la spec chiede
          // per l'esempio: `snapshotReport` lo calcola già, ed è la stessa cifra
          // che la statistica «giocatore più pagato» stampa qui sopra.
          topPricePaid={report.topPurchase?.price ?? null}
          busy={busy}
          onSubmit={(rules) => void openRepair(rules)}
          onCancel={() => setOpening(false)}
        />
      )}
```

Il pannello sta **fuori** dal `<footer>` e non dentro: il piede è una riga di bottoni che manda a
capo, e tre domande con i loro esempi dentro un `flex-wrap` di bottoni si allineerebbero in
diagonale. Fuori, prende la larghezza intera sotto il piede, con il proprio `border-t`.

```bash
npm run typecheck && npm run lint
```

Esito atteso: verde. Se il typecheck si lamenta di `versions[0]`, guarda che il `<footer>` lo
usava già alla riga «La prossima cristallizzazione creerà la versione {versions[0].version + 1}»:
è lo stesso accesso, e sta in piedi perché una lega senza versioni non arriva a `Report`.

- [ ] **Passo 17: Il totale dei test**

```bash
npm test 2>&1 | grep -E '^ *(Test Files|Tests) '
```

Esito atteso: **N+8**, con N il numero segnato al Passo 1, e un file di prova in più. Nessun
numero assoluto: i task prima di questo hanno aggiunto le loro prove e la base non è quella di
`main`. Se il totale è **più basso** di N, un file non compila e Vitest l'ha scartato — è quello
il guasto, non un test rosso.

- [ ] **Passo 18: Guardala nell'app, sul fissato di questa fase**

Serve un'annata con una versione cristallizzata e **nessuna** riparazione: è esattamente ciò che
il fissato del **Task 4** semina. «Lega di gennaio», dieci squadre, rose piene, 250 acquisti, il
prezzo più alto **145** — che è dispari, quindi «metà di 145 fa 73» mostra l'arrotondamento — e
sette giocatori in rosa già fuori dal listone, di cui due su «Gambe Grosse» (El Aynaoui e Ratkov).

**`run.sh dev` e `npm run dev` non vanno bene qui**, e non è una preferenza: non prendono
`--user-data-dir` e aprono `~/.config/Fanta Help (dev)`, cioè il database di sviluppo intatto,
dove questa lega non esiste. Ogni misura presa lì sarebbe plausibile e riferita a un altro mondo.
Si usano le righe che il Task 4 stampa a fine esecuzione:

```bash
npm run fixture:riparazione
```

```bash
npm run build
```

Prima di lanciare, la porta: `lsof -nP -iTCP:9222 -sTCP:LISTEN` deve uscire **1**. Se la tiene un
processo che non hai lanciato tu **non chiuderlo**: dillo. Poi l'app, **in background** — in primo
piano terrebbe il terminale fino alla chiusura — e col log in una cartella temporanea creata **nello
stesso comando**. Non in un comando prima: il tool Bash non conserva le variabili fra una chiamata e
l'altra, e con `SCRATCH` vuota la redirezione diventa `/app.log`, la shell risponde «Permesso negato»
e il job esce 1 — ma il `&` torna subito con 0, e l'unico sintomo è `lsof` che sulla 9222 non trova
niente, che si legge come un'app che non parte. Le chiamate successive, per leggere il log, usano il
percorso **stampato**, non la variabile:

```bash
SCRATCH=$(mktemp -d); echo "$SCRATCH"
env -u ELECTRON_RUN_AS_NODE nohup node_modules/electron/dist/$(cat node_modules/electron/path.txt) . \
  --user-data-dir="/tmp/fanta-help-riparazione" --remote-debugging-port=9222 > "$SCRATCH/app.log" 2>&1 &
```

**`$!` non è Electron**: è il wrapper della shell del tool. Il PID di Electron lo dice `lsof -nP
-iTCP:9222 -sTCP:LISTEN` dopo il lancio. Si chiude per PID — `pkill -P <electron>; pkill -P
<wrapper>; kill <electron> <wrapper>` — e poi `lsof` di nuovo, che deve uscire 1. Mai `pkill -f`.
**Ogni rilancio dopo un cambio di codice vuole `npm run build`.**

`--user-data-dir` vuole il percorso **senza** ` (dev)`: il suffisso lo aggiunge il main. Se la
Home mostra le quattro leghe di sempre e nessuna «Lega di gennaio», l'app è partita sul database
di sviluppo. Se è **vuota**, la copia è finita nella cartella sbagliata. Guardare quale delle due
è, prima di guardare qualunque altra cosa.

Poi, con gli strumenti `mcp__electron-devtools__*` sulla 9222. Le trappole di casa valgono tutte,
e cinque mordono proprio qui:

- **Dì che stai guidando** prima di toccare qualcosa, e leggi lo stato **prima e dopo** ogni
  gesto: la finestra è una sola, e una battuta dell'utente in mezzo alle tue sembra un difetto
  dell'app.
- **Ogni espressione dentro una IIFE**, o il secondo giro muore su `Identifier … has already been
  declared` — che si legge come un errore di sintassi nell'espressione appena scritta.
- **`className.split(' ').includes(…)`** e mai `includes` sulla stringa: `bg-surface-raised`
  combacia dentro `hover:bg-surface-raised`, e «quale voce del commutatore è scelta» risponderebbe
  «tutte e due».
- **Il ponte rende l'involucro, non il dato.** `window.api.invoke(channel, payload)` risponde
  `{ ok: true, data }` o `{ ok: false, error: { code, message } }`, e solo `lib/ipc.ts` lo scarta:
  quindi `r.data.id`, mai `r.id`, e `r.ok` controllato a ogni chiamata.

  ```js
  async () => {
    const r = await window.api.invoke('league.list', undefined)
    if (!r.ok) throw new Error(r.error.code + ' ' + r.error.message)
    return r.data.find((l) => l.name === 'Lega di gennaio')
  }
  ```
- **Dopo ogni chiamata che scrive dal ponte, `location.reload()` prima di leggere uno schermo**: la
  cache del renderer è in memoria con `staleTime: Infinity`, e il ponte non invalida niente — dopo
  un `repair.open` dal ponte la home restava «cristallizzata».

Dieci cose da guardare, in quest'ordine. Le ultime due **bruciano il fissato** — le fasi vanno solo
avanti — quindi vengono per ultime; per rifare una delle prime dopo, si riparte da una copia nuova
(`npm run fixture:riparazione`, che riscrive la destinazione).

1. **La porta.** Vai al resoconto di «Lega di gennaio» (`#/lega/<id>/resoconto`, con l'id letto dal
   ponte). Nel piede deve esserci «Apri la riparazione di gennaio» **accanto** a «Riapri per
   modifiche»: con `getBoundingClientRect`, **12px** fra i due e lo stesso `top`, alla finestra
   predefinita e sotto `emulate` con `viewport: "1100x700x1"` (non `resize_page`). Poi di nuovo con
   un `<p>` sonda «Salvato in /home/…/Lega di gennaio v1.json» inserito col DOM nel piede, che a
   1100×700 lo manda a capo — **senza premere «Scarica»**, che apre un dialogo nativo e appende la
   sessione. Togli la sonda e l'`emulate`. Premi il bottone: si apre il pannello delle tre domande,
   con l'esempio che dice **pagato 145 · recupera 73** su «metà» e **recupera 145** su «tutto», il
   minimo precompilato, e sotto la riga «Il resoconto attuale resta la versione 1. Dopo la
   riparazione ne cristallizzerai un’altra, la 2.». Se l'esempio non c'è, `report.topPurchase` è
   nullo e la lega è quella sbagliata.
2. **L'apertura.** Scegli «metà» / «tutto», minimo 1, premi «Apri la riparazione»: la finestra
   nasce e l'app naviga su `#/lega/<id>/riparazione`. Torna al resoconto: il piede dice «L’annata è
   aperta in revisione: questo è il resoconto di com’era.» e accanto il link «Vai alla riparazione»
   (di nuovo 12px e stesso `top`). Nella barra laterale deve essere comparsa la voce
   **«Riparazione»**, dopo «Resoconto».
3. **Le carte.** Conta le carte: **dieci**, una per squadra, con la riga «svincolati 0 ·
   recuperati 0 · in mano N» **su tutte**, e in cima «nessuno svincolo · 0 crediti recuperati». Se
   una riga si accorcia, il ramo a zero è tornato.
4. **La cifra dell'altra ragione.** Premi «non è più in Serie A» su una riga che il listone
   **non** marca, e leggi la cifra della colonna «recupera» prima e dopo: deve cambiare secondo la
   politica dell'altra ragione. Poi rimettila e guarda che torni esatta.
5. **Uno svincolo, nelle due ragioni.** Su «Gambe Grosse» svincola una riga non marcata con «resta
   in Serie A»: compare fra gli svincolati **senza marchio**, con «recuperati», la squadra guadagna
   crediti, e il conteggio in cima passa a **«1 svincolo»**. «Annulla» e guarda che torni tutto,
   conteggio compreso. Poi svincola El Aynaoui con la ragione proposta: fra gli svincolati **col
   marchio** «non è più in Serie A». «Annulla» e torna tutto.
6. **Le regole.** A zero svincoli apri «Cambia le regole» e premi «Salva le regole» **senza
   cambiare niente**: il pannello si chiude, e `updatedAt` di «Lega di gennaio» letto dal ponte
   prima e dopo è **identico** — è una lettura, niente reload. Poi, con uno svincolo in piedi,
   «Cambia le regole» e «Annulla la riparazione» devono **sparire**; annulla lo svincolo.
7. **La riga di stato**: la home (`#/`) e la scheda dell'annata (`#/lega/<id>`) devono dire
   **«riparazione · svincoli»**; nella home, `getBoundingClientRect().height` dello span di «Lega
   di gennaio» uguale a quello di un'altra riga. **Non** Impostazioni → Dati: il pannello «Fuori
   dal listone» si monta solo subito dopo un import, e ogni import è rifiutato finché l'annata è in
   `review`, cioè per tutta la riparazione.
8. **Lo stato vuoto e la conferma.** Svincola **tutte** le righe col marchio «non è più in Serie
   A», contandole. Le righe si prendono come `li` coi figli diretti: anche la carta è un `li`, e
   contiene la riga marcata fra i discendenti. Quando l'ultima esce, sopra le carte compare
   esattamente «Nessun giocatore in rosa è fuori dal listone.» e **niente dopo**. Poi «Chiudi gli
   svincoli» **senza confermare**: «N svincoli, M crediti recuperati. Dopo si compra e basta.», con
   N e M quelli dell'intestazione. «Annulla».
9. **La fase `bidding`.** «Chiudi gli svincoli» e poi «Chiudi e apri l’asta»: l'app naviga sulla
   revisione. Sulla schermata della riparazione la banda dice «Gli svincoli sono chiusi: adesso si
   compra.» con «Vai all’asta di riparazione»; nessun «Svincola» né «Annulla»; le carte mostrano
   solo gli svincolati, col marchio. Home e scheda: «riparazione · asta».
10. **La fase `done`, nei due stati dell'annata.** Nessun bottone chiude ancora la riparazione — è
    il gesto 9, del Task 14 — quindi dal ponte: `repair.get` con `{ leagueId: <id> }`, poi
    `repair.close` con `{ windowId: r.data.id }`, controllando `ok` di tutte e due, poi
    `location.reload()`. Banda «La riparazione è chiusa: adesso si correggono i prezzi e si
    cristallizza il resoconto.» con «Vai alla revisione»; home «riparazione chiusa». Poi in
    revisione **due clic**: «Cristallizza il resoconto» apre la conferma con le anomalie — le rose
    svincolate sono incomplete — e il bottone diventa «Cristallizza lo stesso». Riuscita, l'app
    naviga sul resoconto: selettore con due versioni, link «Vai alla riparazione», voce
    «Riparazione» ancora nella barra. Sulla schermata della riparazione: «La riparazione è chiusa e
    il resoconto è cristallizzato.» con «Vai al resoconto»; home «cristallizzata». Infine «Riapri
    per modifiche» dal resoconto: il piede dice «L’annata è aperta in revisione…» con il link
    accanto (12px e stesso `top`, alla finestra predefinita e a 1100×700); la banda torna quella
    della revisione; home «riparazione chiusa».

**Non osservabili sul fissato, e vanno detti nel rapporto con la ragione**: la variante a zero
svincoli di `NO_LISTONE_PROPOSALS` (il fissato ha proposte dal primo giorno); «Nessun giocatore in
rosa.» (rose piene); la riga di stato in Impostazioni → Dati (il pannello si monta solo dopo un
import, che l'annata in `review` rifiuta); un «Salvato in…» vero (dialogo nativo). Si leggono sul
codice.

Un rilievo che nasce da qui va **verificato eseguendo**, e la toppa **rieseguita**: una correzione
scritta su un rilievo non è una correzione provata.

- [ ] **Passo 19: Il commit**

```bash
git add src/renderer/src/features/repair/labels.ts src/renderer/src/features/repair/RulesPanel.tsx src/renderer/src/features/repair/TeamReleases.tsx src/renderer/src/features/repair/RepairView.tsx src/renderer/src/features/report/ReportView.tsx src/renderer/src/App.tsx src/renderer/src/components/AppShell.tsx
```

```bash
git status
```

Guardalo davvero: un `git add` a cui il permesso è stato negato non ha eseguito niente, nemmeno
le parti prima della `&&`, e il commit dopo prenderebbe l'indice vecchio — sembra riuscito e gli
mancano i file. I percorsi sono espliciti apposta, e non la cartella: se il giro nell'app del Passo
18 ha fatto correggere un altro file, lo si aggiunge leggendolo da `git status`, non ricordandolo.

```bash
git commit -m "$(cat <<'EOF'
La schermata degli svincoli, e il bottone del resoconto che la fa esistere

Il piede del resoconto apre la riparazione di gennaio con le tre domande della
spec, e senza quel bottone tutto il resto era irraggiungibile: il servizio della
finestra c'era, registrato e provato, e nessun gesto dell'applicazione lo
chiamava. Le tre domande sono un pannello solo per i due gesti che le fanno —
aprire la finestra e cambiarne le regole — perché scritte due volte le due
sarebbero andate per conto loro, e quella che deriva è quella che nessuno guarda.

Ogni rosa con il prezzo pagato e quanto tornerebbe indietro, con la stessa
`refundOf` che il main poi scriverà. Le righe che il listone marca portano il
proprio marchio, che non è il commutatore: quello dice cosa hai scelto tu, e sono
due fatti che si separano appena si preme «resta in Serie A» su una riga marcata.

L'intestazione di squadra mette l'etichetta prima della cifra e stampa gli stessi
tre campi anche a zero, così nessuna parola concorda con un numero e due rose si
confrontano riga per riga. La board si rende in tutte e tre le fasi con i gesti
solo nella prima: finché il resoconto che segue la riparazione non è
cristallizzato, gli svincoli scritti si leggono solo qui. A riparazione chiusa la
banda sceglie sullo stato dell'annata e non sulla finestra, che resta in `done`
per sempre: in revisione manda a correggere i prezzi, a annata chiusa al resoconto.

«Salva le regole» senza modifiche non chiama `repair.update`, che accetterebbe
l'aggiornamento vuoto e aggiornerebbe comunque `league.updatedAt` e una riga di
registro che non dice niente; quando chiama, invalida `league.list` come fa uno
svincolo, perché è `league.updatedAt` a ordinare il selettore della barra laterale.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 14: L'asta di riparazione, la chiusura, il resoconto e i documenti

I gesti 8, 9, 10 e 11 della spec — l'asta che si fa dopo gli svincoli, **il gesto che chiude la
riparazione**, la seconda cristallizzazione, il resoconto che distingue i crediti recuperati — più
i documenti, che dopo tredici task dicono ancora che i canali sono 63 e che le invarianti sono
venti.

**Il gesto 9 è la chiave, e senza di lui gli altri due sono chiusi a chiave dentro.** «Chiudi la
riparazione» è l'unico modo di portare la finestra a `phase: 'done'`; l'invariante 32 rifiuta
`snapshot.create` finché non ci arriva; quindi senza quel bottone non nasce la versione 2 del
resoconto (gesto 10), e con lei non nasce nemmeno il resoconto di gennaio (gesto 11). Il canale
`repair.close` esiste, è registrato e implementato — e **nessuno lo chiama**. Questo task lo chiama.

Il gesto 8 **non è una schermata nuova**: è `ReviewView` con dentro `AssignPanel`, cioè un
componente riusato da un'altra fase. È la trappola che ha colpito T16, e qui è armata più che là:
`AssignPanel` prende **quattro** decisioni su `status === 'review'` più una quinta implicita
(`selectable = !owners.has(p.id)`, `AssignPanel.tsx:144` — un posseduto non è attenuato, è **non
selezionabile**). Il Passo 8 le censisce tutte e cinque prima di toccarne una.

**Files:**
- Modifica: `src/shared/errors.ts` — `freePlayers`, accanto a `pairings` (che finisce a `:193`), e tre voci dentro `notices` (che va da `:616` a `:881`)
- Modifica: `src/shared/errors.test.ts` — un `describe` nuovo in fondo
- Modifica: `src/shared/snapshot.ts` — `SnapshotReport` (`:237-242`) e la coda di `snapshotReport` (`:310-318`)
- Modifica: `src/shared/snapshot.test.ts` — tre `it` in fondo al `describe('i numeri del resoconto, documento 2 §4.11', …)`
- Modifica: `src/shared/contracts.ts` — dentro `playerRow` (che comincia a `:91`), il campo `arrived`
- Modifica: `src/main/ipc/handlers.ts` — dentro `'player.list'` (`:304-405`): la `select`, la soglia, il `map` finale
- Modifica: `src/renderer/src/features/auction/AssignPanel.tsx` — il docblock del modulo (`:12-35`), il tipo `RepairContext` e la prop (`:42-79`), l'indice (`:113`), il selettore delle squadre (`:174-178`), `aggiunta` (`:189`), il pavimento della coppia (attorno a `const violation`), il segnaposto (`:526`), la banda sopra l'`h2` (`:393`), e `Results` (`:751-839`)
- Modifica: `src/renderer/src/features/auction/AuctionView.tsx` — la prop `repair={null}` dove monta `AssignPanel` (`:465`)
- Modifica: `src/renderer/src/features/review/ReviewView.tsx` — gli import (`:1-27`), il contesto della riparazione dentro `Table`, l'intestazione (`:324`), le righe (`:438-449`), il montaggio del pannello (`:461-475`), il piede (`:477-510`)
- Modifica: `src/renderer/src/features/review/Row.tsx` — le due prop nuove, il campo prezzo (`:264-277`), il selettore di squadra (`:239-256`), la cella del menu (`:284-306`) e **una frase in coda** al commento sopra quella cella (`:280-283`), che il **task dell'annulla** — l'invariante 35, che passa prima di questo — ha già riscritto: non dichiara più il contrario, e qui si allunga di una riga
- Modifica: `src/renderer/src/features/report/ReportView.tsx` — il memo degli svincoli sopra il `return` di `Report`, le statistiche (`:274-290`), l'intestazione di squadra (`:320-323`), la riga dei reparti (`:343-347`), e un blocco nuovo dopo la lista degli acquisti (`:350-370`). **Il piede (`:376-414`) non si tocca**: là ci va il bottone «Apri la riparazione di gennaio» del Task 13, che passa prima di questo task. Tutti gli ancoraggi di questo file sono **testuali**, non numeri di riga, per questa ragione.
- **Non tocca** `src/renderer/src/components/Reference.tsx`, e **non tocca il §6** di `docs/02-flussi-e-schermate.md`. La riga `Ctrl/Cmd+Z` vive in tutti e due, ed è del **task dell'annulla**, che passa prima di questo: è lui a riscrivere la colonna «Dove» del §6, ed è lui a decidere — per iscritto — che `SHORTCUTS` resta identica, perché la sua voce non ha una colonna «dove» e resta vera parola per parola. Il Passo 15 li **verifica** invece di rifarli. Il file `docs/02` si tocca lo stesso, ma in altre sezioni.
- Modifica: `docs/01-scope-e-modello-dati.md` §3 (le due entità e `arrived_at`), §4 (il DDL, sia in «Dati di riferimento» sia in «Dati utente»), §5 (le invarianti 21-35), §7 (le quattro chiavi dell'impronta)
- Modifica: `docs/02-flussi-e-schermate.md` §3 (la mappa), §4.10, §4.11, §4.15 (nuova), §7 (le righe nuove), §8 (due righe)
- Modifica: `docs/03-architettura.md` — il numero (`:275`), l'elenco (`:281-302`), più un capoverso di prosa
- Modifica: `docs/05-roadmap-claude-code.md` — la Fase 10 riscritta e la riga sullo stato del progetto
- Modifica: `docs/06-testing.md` §5 (come si prova un servizio con una finestra e tre fasi)
- Modifica: `CLAUDE.md` — tre righe nuove nella tabella delle trappole
- Test: nessun file nuovo. Le prove di questo task sono **due** casi in `errors.test.ts`, **tre** in `snapshot.test.ts`, e le misure nell'app in esecuzione del Passo 21 — perché il resto è interfaccia, e il `CLAUDE.md` dice «niente test sull'interfaccia in v1».

*(I numeri di riga sono quelli di `main` prima di questa fase. I task che ti precedono hanno già
allungato alcuni di questi file: ancorati al **contenuto** citato, non alla riga, e se non combacia
cerca la stringa invece di contare.)*

**Interfaces:**

*Consumes*

- Da `src/shared/domain.ts`, scritte dai task dell'aritmetica e della popolazione comprabile:
  - `inSerieAInRepair(delisted: boolean, released: ReleaseReason | null): boolean` — l'invariante 29 come funzione pura. **Questo task non la scrive**: la importa e la chiama in un posto solo, dove costruisce il contesto della riparazione.
  - `bidBounds(minBid: number, paidByThisTeam: number | null): BidBounds`, con
    `BidBounds = { floor: number; reserve: number; floorFrom: 'league' | 'repurchase' }`.
  - `checkPurchase(r: RosterState, role: ClassicRole, price: number, bid: BidBounds, severity: 'blocking' | 'advisory'): Violation[]` — la firma nuova, a cinque argomenti.
  - `REPAIR_PHASES`, `type RepairPhase = 'release' | 'bidding' | 'done'`, `type ReleaseReason = 'still_in_serie_a' | 'gone_from_serie_a'`.
  - `refundOf`, `sunkOf`, `creditsOf`: questo task **non li chiama**, li **cita** nei documenti.
- Da `src/shared/errors.ts`: `errorMessages.REPAIR_NOT_CLOSED()`,
  `errorMessages.PURCHASE_LOCKED_BY_REPAIR({ phase })` (due rami, `release` e `bidding`),
  `errorMessages.PURCHASE_FROM_BEFORE_REPAIR()`,
  `errorMessages.REPAIR_BIDDING_NOT_OPEN()` → «Gli svincoli sono ancora aperti: chiudili prima di comprare.»
- Da `src/shared/snapshot.ts`: su `TeamReport` i campi `released: number`, `refunded: number`,
  `sunk: number` e `byRole[r].sunk`; su `SnapshotContent`/`SnapshotFile` la quarta chiave
  `repair?: { baseVersion; minBid; refundStillInSerieA; refundGoneFromSerieA; releases }`, dove ogni
  svincolo porta `uuid`, `teamUuid`, `playerIdentityKey`, `playerName`, `playerTeam`,
  `purchaseUuid`, `sequence`, `pricePaid`, `refund`, `slotRole`, `reason`.
- Da `src/shared/snapshot.test.ts`, i fissati che il task dello snapshot ha lasciato in cima al
  file: `content` (senza finestra), `conFinestraVuota` (finestra e zero svincoli) e `conSvincoli`
  (finestra con due svincoli, Politano di `bb02` rimborsato 28 e Zaccagni di `aa01` rimborsato 23).
- Su `auction.state` (contratto `auctionState` in `src/shared/contracts.ts`):
  - `bidMinimum: number` — il minimo in vigore, quello della finestra finché è aperta.
  - `severity: 'blocking' | 'advisory'` — l'invariante 31, calcolata dal main.
  - `repair: { id: number; phase: RepairPhase; baseSequence: number; releases: readonly { playerId: number; fantaTeamId: number; teamName: string; pricePaid: number; reason: ReleaseReason }[] } | null`
    — la finestra con i suoi svincoli, **e le righe portano la squadra**: `teamName` è quello che
    serve a scrivere «svincolato da Gambe Grosse per 47», e `fantaTeamId` è quello che serve a
    sapere se **questa** squadra è quella che l'aveva.
  - Su ogni `auctionTeam`: `released` (quanti giocatori ha svincolato), `refunded` (quanti crediti
    gli sono tornati) e `sunk` (quanti se n'è mangiati la politica di rimborso). **Questo task è il
    loro lettore, ed è l'unico**: li stampa la banda della riparazione del Passo 9, per la squadra
    scelta nel pannello, e i tre valori vengono da lì e non si ricalcolano — sommare i rimborsi
    delle righe di `repair.releases` darebbe una seconda risposta alla stessa domanda, e `sunk` non
    si ricava affatto senza la politica. Non vengono nemmeno da `TeamReport`, che è il resoconto
    cristallizzato del Passo 17 e non esiste finché la riparazione è aperta. Se il contratto non li
    porta, fermati: li scrive il task del bruciato, e riempirli qui vorrebbe dire due sottrazioni
    sullo stesso `left`.
- Il canale `repair.close` (`{ windowId: number }` → `RepairWindow`).
- Da `src/renderer/src/features/leagues/labels.ts`: `REPAIR_STATUS_LABELS: Record<RepairPhase, string>`
  — `release` → «riparazione · svincoli», `bidding` → «riparazione · asta», `done` → «riparazione
  chiusa». **Questo nome e non `REPAIR_PHASE_LABELS`**: è quello che il task della schermata degli
  svincoli esporta.
- Dal fissato: lo script `npm run fixture:riparazione`, che semina «Lega di gennaio» — dieci
  squadre, rose piene, 250 acquisti, prezzi da 1 a 145 tutti diversi dentro ogni squadra, una
  versione cristallizzata — in una copia di `userData`, e stampa a fine esecuzione la riga di
  lancio con `--user-data-dir`.
- **Dal task dell'annulla — l'invariante 35 — che passa prima di questo e scrive nello stesso
  componente.** Non è un aggancio come gli altri cinque: gli altri gli lasciano un campo o una
  funzione da chiamare, questo gli lascia **codice già scritto dentro `Table`**, in
  `src/renderer/src/features/review/ReviewView.tsx`. Quello che c'è, e che questo task **non
  riscrive**:
  - `const repair = useQuery({ queryKey: ['repair.get', state.league.id], … })` e il booleano
    `const bidding = repair.data?.phase === 'bidding'`. **Il nome `repair` in quello scope è
    occupato**: il contesto che questo task costruisce per il pannello si chiama `repairContext`
    (Passo 12), e la prop del pannello resta `repair`.
  - `absorb`, che è **già una `useCallback`** con `[queryClient, state.league.id]` fra le
    dipendenze. Non è più una `function`, quindi un passo che dicesse «sostituisci la `function
    absorb` esistente» cercherebbe una cosa che non c'è più.
  - `const undo = useCallback(…)`, che nel `catch` fa **anche** `setRefusalToken((n) => n + 1)`.
    Quella riga non è decorativa: `refusalToken` è la `key` che rimonta la lista a ogni rifiuto
    (`ReviewView.tsx:434`), cioè il rimedio alla trappola del «campo che consegna al blur» del
    `CLAUDE.md`. Una `undo` riscritta senza di lei lascia il campo a mostrare proprio il valore che
    il messaggio d'errore appena stampato ha respinto, e non fallisce niente.
  - Il `useEffect` con `window.addEventListener('keydown', …)` per `Ctrl/Cmd+Z`, registrato solo
    quando `bidding` è vero. **È il primo e l'unico ascoltatore di tastiera della revisione, e
    questo task non ne apre un secondo**: due ascoltatori sullo stesso tasto fanno due
    `auction.undo` per una pressione sola, e il rifiuto del secondo si legge come se il primo non
    fosse riuscito.
  - Gli import che tutto ciò richiede: `useCallback` nella riga 1 e `import { isMod } from '@/lib/keys'`.
  - Fuori da quel file: il capoverso del docblock del modulo che dichiarava «niente scorciatoie»,
    il commento di `Row.tsx:280-283`, la riga 454 e la colonna «Dove» della riga 469 di
    `docs/02-flussi-e-schermate.md` §6, e la decisione — scritta, non omessa — che `SHORTCUTS` in
    `Reference.tsx` non si tocca.

*Produces*

- `freePlayers(n: number): string` in `src/shared/errors.ts`, e le due voci di `notices`:
  `RELEASED_FROM({ team, price })` e `ARRIVED_AFTER()`.
- `SnapshotReport.topRefunded: TeamReport | null` in `src/shared/snapshot.ts` — la quarta
  statistica del §4.11, quella che esiste solo a gennaio.
- `arrived: boolean` dentro `playerRow` in `src/shared/contracts.ts`, riempito da `player.list` in
  `src/main/ipc/handlers.ts`. **Nessun altro task della fase lo produce**: il task degli arrivi
  riempie la colonna `player.arrived_at` e allarga `listoneDiffShape`, che vive il tempo di
  un'anteprima; il viaggio fino alla lista dei giocatori è di questo task.
- `type RepairContext` esportato da `src/renderer/src/features/auction/AssignPanel.tsx`, e la prop
  `repair: RepairContext | null` del pannello.
- Il gesto 9 reso: il bottone «Chiudi la riparazione» nel piede di `ReviewView.tsx`, con la sua
  conferma in due clic e la voce `notices.CLOSING_REPAIR()`.
- I documenti allineati: 72 canali nel documento 3 (elenco **e** numero), 35 invarianti e le due
  tabelle nuove nel documento 1, il §4.15 del documento 2, la Fase 10 del documento 5 riscritta,
  tre righe nuove nella tabella delle trappole del `CLAUDE.md`.

---

- [ ] **Passo 1: Da dove si parte, e il numero che serve dopo**

L'albero è quello che il task della schermata degli svincoli ha lasciato. Guardalo, e **prendi nota
del totale dei test**:

```bash
git status --porcelain
npm test 2>&1 | grep -E '^ *Test Files |^ *Tests '
```

Scrivi quel numero su un foglio e chiamalo **N**. Non è un numero assoluto e non va confrontato con
nessuna cifra scritta qui: i task precedenti di questa fase hanno aggiunto prove, quindi N è più
alto di qualunque base misurata su `main`. Quello che conta è **una cosa sola**: al Passo 20 il
totale deve dire **N+5**, e non deve mai scendere sotto N.

Serve per una ragione precisa del `CLAUDE.md`: **un file di test che non compila mostra *meno*
test, non test che falliscono**. Se alla fine il totale è calato invece di essere cresciuto, un file
non è stato eseguito e il verde non vuol dire niente.

- [ ] **Passo 2: I sette agganci di questo task, misurati e non presunti**

Questo task è l'ultimo della fase e legge cose che hanno scritto altri. Nessuna si presume: si
guardano tutte adesso, prima di scrivere una riga.

```bash
# 1. auction.state porta il minimo, la severità e la finestra?
grep -n 'bidMinimum\|severity\|repair' src/shared/contracts.ts | head -30

# 2. il renderer ha già smesso di decidere da sé?
grep -rn "league.minBid\|bidMinimum\|state.severity" src/renderer/src

# 3. la funzione pura dell'invariante 29 c'è?
grep -n 'export function inSerieAInRepair' src/shared/domain.ts

# 4. il resoconto sa di svincoli?
grep -n 'refunded\|sunk\|released' src/shared/snapshot.ts | head -20

# 5. le etichette delle tre fasi, e i tre codici che questo task stampa
grep -rn 'REPAIR_STATUS_LABELS' src/renderer/src/features/leagues/labels.ts
grep -n 'REPAIR_NOT_CLOSED\|PURCHASE_LOCKED_BY_REPAIR\|PURCHASE_FROM_BEFORE_REPAIR\|REPAIR_BIDDING_NOT_OPEN' src/shared/errors.ts

# 6. i fissati dello snapshot con la finestra
grep -n 'conSvincoli\|conFinestraVuota' src/shared/snapshot.test.ts

# 7. cosa il task dell'annulla ha gia' lasciato dentro la vista che questo task riapre
grep -n "queryKey: \['repair.get'\|const bidding\|const absorb = useCallback\|const undo = useCallback\|addEventListener('keydown'\|from '@/lib/keys'" \
  src/renderer/src/features/review/ReviewView.tsx
grep -c "addEventListener('keydown'" src/renderer/src/features/review/ReviewView.tsx
```

Cosa fare di ogni risposta:

1. **`bidMinimum`, `severity` e `repair` devono esserci tutti e tre su `auctionState`.** Sono il §8
   della spec, l'invariante 31 e l'invariante 30. Senza `bidMinimum` la board stamperebbe
   `30 · max 27` mentre il servizio rifiuta a 15; senza `repair` questo task non ha da dove
   ricavare il pavimento della coppia. Se ne manca uno, **fermati e dillo**: non calcolarli qui, e
   non aggiungere il campo al contratto — è del task della popolazione comprabile, che tocca il
   servizio e non solo lo schema.
   Guarda anche **la forma delle righe di svincolo dentro `repair`**: devono portare `playerId`,
   `fantaTeamId`, `teamName`, `pricePaid` e `reason`. Se `teamName` non c'è, fermati: la
   provenienza «svincolato da Gambe Grosse per 47» ha bisogno del nome, e prenderlo con una query
   in più da `repair.board` è la seconda strada per la stessa domanda.
2. **Il secondo `grep` deve rispondere `state.bidMinimum` in `AssignPanel.tsx`, `Controls.tsx` e
   `ReviewView.tsx`**, e `state.severity` in `AssignPanel.tsx`. Sono già state fatte, e **questo
   task non le rifà**. Le tre occorrenze di `league.minBid` che restano — in `Wizard.tsx`,
   `LeagueView.tsx` e `PlayersView.tsx` — sono legittime: lì `minBid` è la regola dell'annata che
   si sta impostando, non un prezzo da giudicare. Se invece `AssignPanel.tsx` ha ancora il ternario
   `state.league.status === 'review' ? 'advisory' : 'blocking'`, fermati: quel lavoro è del task
   della popolazione comprabile e rifarlo qui lo scriverebbe due volte.
3. **`inSerieAInRepair` deve esserci.** Se manca, fermati e dillo: la scrive il task della
   popolazione comprabile insieme a `requireBuyableInWindow`, e riscriverla qui darebbe due
   definizioni della stessa popolazione — che è precisamente il difetto che quella funzione esiste
   per togliere.
4. **`refunded`, `sunk` e `released` devono esserci su `TeamReport`.** Se mancano, fermati e dillo:
   **non aggiungerli qui**. Sono la spesa del §7 punto 3 della spec, e scritti due volte darebbero
   due sottrazioni sullo stesso `left`.
5. Se le etichette si chiamano in un altro modo, cambia **la riga di import** del Passo 13 e
   nient'altro; e se il `grep` tace, riaprilo con `grep -rn 'RepairPhase, string' src/renderer/src`,
   perché il silenzio di un `grep` non prova un'assenza ma solo che il pattern non combacia. I
   quattro codici invece devono esserci tutti: le loro frasi sono quelle che l'interfaccia stampa
   accanto ai bottoni spenti, e riscriverle a mano è il modo in cui due testi per lo stesso rifiuto
   prendono strade diverse.
6. Se `conSvincoli` e `conFinestraVuota` non ci sono, fermati: li scrive il task della quarta
   chiave dell'impronta, e inventarne qui una copia più gentile dell'originale è la trappola del
   doppione scritto da chi poi lo guarda.
7. **Tutte e sei le righe della sonda 7 devono uscire, e l'ultimo `grep -c` deve dire `1`.** Sono il
   task dell'annulla, che ha già scritto dentro lo stesso `Table` che questo task riapre: la query
   su `['repair.get', …]` **chiamata `repair`**, il booleano `bidding`, `absorb` e `undo` come
   `useCallback`, l'ascoltatore di `keydown` su `window` e l'import di `isMod`. Questo task **ci si
   aggancia e non le riscrive**: il contesto che costruisce per il pannello si chiama
   `repairContext` (Passo 12), e il Passo 15 verifica l'ascoltatore invece di aprirne un secondo.
   Se le righe **mancano**, il task dell'annulla non è passato: fermati e dillo, invece di
   scriverle qui — `undo` senza `setRefusalToken` nel `catch` lascia la lista a mostrare il nome
   che il rifiuto ha appena respinto, e un secondo `addEventListener` sullo stesso tasto fa due
   annulli per una pressione. Se il `grep -c` dice **2**, qualcuno l'ha già aperto: è quel secondo
   ascoltatore ad andare via, non questo passo.

- [ ] **Passo 3: «Non c'era nel listone precedente» deve arrivare fino al renderer**

La colonna `player.arrived_at` esiste dalla `0005` e il task degli arrivi la riempie. Qui le si dà
il viaggio fino alla lista dei giocatori, che è l'unico posto da cui il pannello d'asta può
leggerla.

In `src/shared/contracts.ts`, dentro `playerRow`, subito sotto il campo `delisted` e il suo
commento:

```ts
  /**
   * Arrivato con un listone successivo a quello che ha fondato la stagione: la
   * popolazione (c) del §0 della spec, quella che l'asta di riparazione compra
   * senza che nessuno l'abbia mai svincolata.
   *
   * Falso per tutti finché un secondo listone della stessa stagione non entra:
   * la `0005` riempie `arrived_at` a `0` su ogni riga esistente, quindi subito
   * dopo la migrazione «nuovo a gennaio» è l'insieme vuoto. Non è un difetto, è
   * la data d'ingresso che comincia a essere registrata da lì in poi.
   */
  arrived: z.boolean(),
```

In `src/main/ipc/handlers.ts`, dentro `'player.list'`, aggiungi alla `select` la riga
`arrivedAt: player.arrivedAt,` subito dopo `delistedAt: player.delistedAt,`; poi, subito dopo la
`.all()` che chiude quella query e prima del docblock che comincia con «Every season of history»,
la soglia:

```ts
    /**
     * Il minimo della stagione, non uno zero scritto a mano.
     *
     * «Nuovo» è relativo al listone che ha fondato la stagione, e quello vale
     * `0` solo finché la `0005` è l'ultima cosa che ha toccato queste righe: un
     * database seminato dopo, o un import di una stagione nata dopo la
     * migrazione, ha una base diversa da zero e il confronto con lo zero direbbe
     * che sono nuovi tutti.
     *
     * `Infinity` su una stagione senza righe non arriva a nessuno: il `map` qui
     * sotto gira sullo stesso array vuoto.
     */
    const arrivedFloor = rows.reduce((min, r) => (r.arrivedAt < min ? r.arrivedAt : min), Infinity)
```

e nel `map` finale, subito dopo `delisted: row.delistedAt !== null,`:

```ts
        arrived: row.arrivedAt > arrivedFloor,
```

```bash
npm run typecheck
```

Esito atteso: verde. Se `player.arrivedAt` non esiste nello schema Drizzle, il typecheck lo dice
per nome — e allora la colonna manca ed è del task della migrazione, non di questo.

- [ ] **Passo 4: La prova che fallisce — la frase che conta i giocatori liberi**

In `src/shared/errors.test.ts`, in fondo al file, dopo l'ultimo `describe`:

```ts
describe('freePlayers', () => {
  it('conta fino a uno', () => {
    expect(freePlayers(1)).toBe('1 giocatore libero')
  })

  it('e oltre', () => {
    expect(freePlayers(34)).toBe('34 giocatori liberi')
  })
})
```

Aggiungi `freePlayers` all'import da `./errors` in testa al file, che oggi è
`import { errorMessages, notices, openAnnate, pairings, teamsLeaving, unpairedTeams } from './errors'`
— in ordine alfabetico, quindi fra `errorMessages` e `notices`.

```bash
npm test -- errors
```

Deve fallire perché la funzione non esiste. È un fallimento di **tipo**, non un test rosso: leggilo
e vai avanti.

- [ ] **Passo 5: La frase, e le due provenienze**

In `src/shared/errors.ts`, subito dopo `pairings` (che finisce alla riga 193) e prima di
`export const errorMessages`:

```ts
/**
 * Quanti giocatori l'asta di riparazione ha davanti, nella banda del §6 gesto 8.
 *
 * Qui accanto agli altri frammenti che contano, e non in linea nel pannello: è
 * la sola definizione della popolazione comprabile che l'utente vede, e «1
 * giocatori liberi» sotto un titolo che dice «riparazione» è la prima cosa che
 * legge chi apre quella schermata.
 *
 * Nessun ramo per lo zero, e non per distrazione. Il conteggio è il listone
 * intero meno le rose, e il listone 2026-27 porta **524 giocatori** installato
 * da `tools/dataset/input` o **531** da `fanta-help-dati` — le due cartelle
 * hanno gli stessi otto nomi di file e contenuti diversi, quindi il numero va
 * scritto con la cartella accanto. Contro, i **300** slot della lega più grande
 * del database di sviluppo: dodici squadre per venticinque caselle. Uno zero
 * vorrebbe dire un listone più piccolo delle rose, che è la lega su cui
 * `coherenceWarnings` avvisa già alla creazione; e se arrivasse, «0 giocatori
 * liberi» è italiano corretto, mentre «1 giocatori liberi» non lo è — che è il
 * ramo che questa funzione esiste per avere.
 */
export function freePlayers(n: number): string {
  return n === 1 ? '1 giocatore libero' : `${n} giocatori liberi`
}
```

Poi dentro `notices`, subito prima di `PICK_A_TEAM` (oggi `:698`):

```ts
  /**
   * La provenienza di una riga dei risultati, durante l'asta di riparazione.
   *
   * La cifra è **informazione, non il pavimento**: il pavimento dipende dalla
   * coppia (giocatore × squadra) — solo chi l'aveva paga la cifra intera, §2
   * risposta 5 — e la squadra si sceglie dopo. Il pavimento compare da un'altra
   * parte, come segnaposto del campo prezzo, quando la squadra c'è.
   *
   * Il numero è nudo come in `PLAYER_ALREADY_OWNED` due schermate sopra, che è
   * la riga gemella di questa lista: «Già a Bomber Team per 34». Con `credits()`
   * le due righe dello stesso elenco direbbero la stessa cosa in due modi.
   *
   * Minuscola, perché è una didascalia sotto un nome e non una frase: la stessa
   * scelta di `anomalyMessage`, che il pannello controlli scrive sotto il nome
   * della squadra.
   */
  RELEASED_FROM: (p: { team: string; price: number }) =>
    `svincolato da ${p.team} per ${p.price}`,
  /**
   * L'altra provenienza: la popolazione (c) del §0 della spec, chi nel listone
   * di gennaio c'è e in quello di prima non c'era.
   *
   * Non «ad agosto» e non «nel listone di agosto»: il mese non è un dato che
   * l'app abbia, e il §6 gesto 1 lo dice per la frase gemella dell'anteprima
   * d'import. Quella è al plurale e conta, questa è singolare e non conta:
   * riguarda una riga sola, quella sotto cui è scritta, quindi non ha nessun
   * numero con cui concordare.
   *
   * Chi era rimasto invenduto non porta niente, ed è il terzo caso: le
   * provenienze sono due e le righe senza provenienza sono la maggioranza.
   */
  ARRIVED_AFTER: () => 'non c’era nel listone precedente',
  /**
   * La conferma del gesto 9, «Chiudi la riparazione».
   *
   * Un fatto e una domanda, come `CLOSE_WITH_FREE_SLOTS`, e il fatto dice quello
   * che si **guadagna** e non solo quello che si perde: da lì in poi si
   * correggono anche gli acquisti di settembre, che la risposta 9 aveva
   * rimandato. È l'unica cosa che rende quel passo desiderabile, ed è la ragione
   * per cui la frase non si limita a dire che non si torna indietro.
   *
   * Nessun numero: gli svincoli li ha già contati la conferma del gesto 7, e
   * quanti acquisti abbia fatto la riparazione non cambia niente di questa
   * decisione.
   */
  CLOSING_REPAIR: () =>
    'La riparazione non si riapre, e da qui in poi si correggono anche gli acquisti di prima. Chiudere?',
```

```bash
npm test -- errors
```

Verde, e **due prove in più** rispetto a quante ne dava il file al Passo 1.

- [ ] **Passo 6: Le tre prove che falliscono — la quarta statistica**

Il §6 gesto 11: «in cima, una quarta statistica che compare solo qui: più crediti recuperati». Tre
casi e non due, per la stessa ragione per cui l'impronta ne ha tre: «nessuna finestra» e «finestra
senza svincoli» sono due stati diversi che devono dare la stessa risposta — nessuno — e con due
sole prove il caso di mezzo non si distingue da nessuno dei due estremi.

In `src/shared/snapshot.test.ts`, in fondo al `describe('i numeri del resoconto, documento 2 §4.11', …)`:

```ts
  it('senza riparazione non nomina nessuno: la domanda non è stata posta', () => {
    expect(snapshotReport(content).topRefunded).toBe(null)
  })

  it('con una finestra e zero svincoli nemmeno, e non è lo stesso stato di prima', () => {
    // Il gesto 7 dichiara legittima una riparazione in cui nessuno ha svincolato
    // nessuno: la finestra c'è, porta il suo minimo e le sue due politiche, e
    // «Real Fanta 0» sarebbe una risposta finta a una domanda senza risposta.
    expect(snapshotReport(conFinestraVuota).topRefunded).toBe(null)
  })

  it('nomina chi ha recuperato di più, con la cifra recuperata', () => {
    // I due svincoli del fissato hanno rimborsi **diversi** — 28 a `bb02`,
    // 23 ad `aa01` — quindi uno scambio fra le due squadre si vede. Con due
    // cifre uguali questa prova sarebbe passata anche col codice che nomina
    // l'altra.
    const top = snapshotReport(conSvincoli).topRefunded
    expect(top?.name).toBe('Bomber Team')
    expect(top?.refunded).toBe(28)
  })
```

```bash
npm test -- snapshot
```

Devono fallire tutte e tre: `topRefunded` non esiste. Guarda il **totale** del file, non solo i
falliti — se è sceso invece di salire, il file non compila e i tre rossi che vedi sono un'altra
cosa.

- [ ] **Passo 7: La quarta statistica, e il totale che sale di tre**

In `src/shared/snapshot.ts`, dentro il tipo `SnapshotReport`, dopo `richest`:

```ts
  /**
   * Chi ha recuperato più crediti svincolando, e `null` senza una riparazione.
   *
   * La quarta statistica del §4.11, e l'unica delle quattro che non esiste su
   * ogni resoconto: un'annata senza finestra non ha svincoli, quindi la domanda
   * non ha una risposta e «Real Fanta 0» ne sarebbe una finta — lo stesso
   * argomento con cui `topAttack` tace quando nessuno ha comprato un attaccante.
   */
  topRefunded: TeamReport | null
```

e la coda di `snapshotReport`, cioè le righe da `const topAttack = best(…)` fino alla graffa che
chiude la funzione:

```ts
  const topAttack = best((t) => t.byRole.A.spent)
  const topRefunded = best((t) => t.refunded)
  return {
    teams,
    topPurchase,
    // Nessuno ha comprato un attaccante: la domanda non ha una risposta, e
    // «Real Fanta, 0 crediti» ne sarebbe una finta.
    topAttack: topAttack && topAttack.byRole.A.spent > 0 ? topAttack : null,
    richest: best((t) => t.left),
    // A zero è null, e i due modi di arrivarci si equivalgono: nessuna finestra,
    // oppure una finestra in cui nessuno ha svincolato — che il §6 gesto 7
    // dichiara legittima. In tutti e due i casi non c'è nessuno da nominare, e
    // sono i due casi che le due prove qui accanto tengono distinti.
    topRefunded: topRefunded && topRefunded.refunded > 0 ? topRefunded : null,
  }
```

```bash
npm test -- snapshot
```

Verde, e **tre prove in più** rispetto al Passo 6. Se il totale del file è calato, non compila.

- [ ] **Passo 8: Il censimento delle cinque decisioni, scritto prima di toccarle**

`AssignPanel` è il componente che il §12 della spec elenca fra le trappole armate: riusato in
riparazione, si porterebbe dietro le regole della revisione. Prima di cambiarlo, **scrivi cosa
decide**. In cima al file, in coda al docblock del modulo (`AssignPanel.tsx:12-35`, subito prima
della riga che lo chiude):

```
 * ## Lo stesso pannello in tre schermate, e cosa decide da sé
 *
 * Monta in tre posti — l'asta, la revisione, e da questa fase l'asta di
 * riparazione, che vive dentro la revisione — e ognuna delle sue decisioni è un
 * ramo che qualcuna delle tre prende al contrario delle altre. Elencate, perché
 * il modo di sbagliarle è ereditarle senza saperlo:
 *
 *   1. **Chi sta nel selettore delle squadre.** In asta le rose complete
 *      spariscono (§7); in revisione no, perché il §4.10 chiede l'opposto —
 *      capita di dover aggiungere una riga proprio alla squadra piena. Non si
 *      decide più sullo stato ma sulla severità che il main manda: dove le
 *      violazioni di merito bloccano, una rosa piena non può comprare.
 *   2. **Come si chiamano il titolo e il bottone.** «Aggiungi un acquisto» è la
 *      riga dimenticata del §4.10; l'asta di riparazione assegna, come l'asta.
 *   3. **Se il campo squadra nasce precompilato.** In asta con la squadra di
 *      turno; in revisione mai, perché `closeAuction` non azzera il turno e
 *      quello rimasto è la squadra di un turno che non esiste più. In
 *      riparazione mai, per la stessa ragione e una in più: il giro di chiamata
 *      non è montato qui, e un turno che nessuno vede non può precompilare
 *      niente.
 *   4. **Quali violazioni bloccano, e sotto quale pavimento.** La severità è
 *      `state.severity`, che il main calcola una volta sola (invariante 31); il
 *      pavimento è `bidBounds`, e dipende dalla **coppia** (giocatore ×
 *      squadra), non dalla finestra.
 *   5. **Chi è selezionabile.** Un posseduto non è attenuato, è **non
 *      selezionabile** (`selectable`, e `nextSelectable` che ci salta sopra).
 *      Questa è l'unica delle cinque che non guarda lo stato, e per questo è la
 *      più facile da dimenticare. Dentro la finestra si aggiunge un secondo
 *      insieme di esclusi, ma per un'altra strada: chi non è in Serie A a
 *      gennaio non è «non selezionabile», **non compare affatto** — è tolto
 *      dall'indice della ricerca, quindi non è nemmeno un risultato.
```

Poi, **sopra** la dichiarazione del componente e sotto `export type AssignInput`, il tipo del
contesto:

```ts
/**
 * Quello che l'asta di riparazione aggiunge al pannello, e `null` fuori da una
 * finestra.
 *
 * Costruito dalla vista e non chiesto qui dentro: il pannello non fa query — è
 * la stessa ragione per cui `pastPrices` arriva già pronta — e la vista è il
 * solo posto che sa se questa annata ha una finestra.
 *
 * Resta pieno anche a finestra `done`, ed è voluto: l'invariante 21 ammette una
 * finestra sola per annata e la sua riga non sparisce quando la riparazione
 * finisce. Quindi ogni **restrizione** qui dentro si lega alla *fase* e non
 * all'esistenza — vedi `buying` — mentre i **fatti** (la provenienza di una
 * riga) restano veri e si continuano a mostrare.
 */
export type RepairContext = {
  /** Per `repair.close`: il gesto 9 vuole l'id della finestra, non della lega. */
  id: number
  /** La fase, che decide se qui si compra e se `Ctrl/Cmd+Z` vive. */
  phase: RepairPhase
  /** La sequenza dell'ultimo acquisto di prima: sopra di lei è roba di gennaio. */
  baseSequence: number
  /** Chi ha svincolato chi, e per quanto. La chiave è il giocatore. */
  releasedBy: ReadonlyMap<number, { teamId: number; teamName: string; pricePaid: number }>
  /** Chi non c'era nel listone precedente: la popolazione (c). */
  arrived: ReadonlySet<number>
  /** Chi l'invariante 29 esclude: non compare nei risultati e non si conta. */
  outOfSerieA: ReadonlySet<number>
}
```

e la prop, in coda a quelle esistenti, dopo `onAssign`:

```ts
  /** La riparazione in corso, o null: vedi il punto 1 del docblock del modulo. */
  repair: RepairContext | null
```

ricordandoti di aggiungere `repair,` alla destrutturazione in cima al componente, accanto a
`onAssign,`.

Aggiungi `type RepairPhase` all'import da `@shared/domain`, che dopo il task della popolazione
comprabile è
`import { bidBounds, checkPurchase, normalizeName, spelledOut, type ClassicRole } from '@shared/domain'`.

Non compilerà finché il Passo 12 non passa la prop dai due siti di montaggio: è voluto, ed è il
compilatore che li nomina.

- [ ] **Passo 9: La banda, che dice quale insieme conta — e con che soldi compra chi compra**

Il §6 gesto 8: «Riparazione di gennaio · minimo 1 · 34 giocatori liberi». Il conteggio è la sola
definizione della popolazione che l'utente vede, quindi la banda deve dire **quale** insieme conta
— quello dell'invariante 29, non «svincolati più arrivi», che è un altro insieme e più piccolo.

**E porta una cosa in più delle tre che il gesto 8 elenca**: quando una squadra è scelta, i suoi
`released`, `refunded` e `sunk`. È una deviazione voluta dal testo della spec, e la ragione non è
estetica. Quei tre campi sono **obbligatori** su `auctionTeam`, il main li calcola a ogni rendering
dell'asta, e questa è la sola riga dell'applicazione che li legge: senza di lei sarebbero tre
numeri che nessuno stampa, cioè la trappola del token dichiarato e mai usato applicata a un
contratto — dove una cifra sbagliata è indistinguibile da una giusta perché non la guarda nessuno.
Ed è anche la domanda che uno si fa proprio lì, mentre assegna: questa squadra, con che soldi sta
comprando. Il §4.15 che il Passo 22 scrive deve dirlo, o il documento e la banda raccontano due
schermate diverse.

Nel corpo del componente, subito sopra `const index = useMemo(…)` (oggi `:113`):

```ts
  /**
   * La finestra è aperta *e* qui si sta comprando dentro di lei.
   *
   * `done` non vieta niente — la riparazione è finita e questa è di nuovo una
   * revisione normale, che è precisamente il gesto 9, e `editablePhase` nel main
   * dice la stessa cosa con le stesse parole. La riga della finestra però resta,
   * perché l'invariante 21 ne ammette una sola per annata: quindi tutto quello
   * che **restringe** guarda questo booleano, non `repair !== null`.
   */
  const buying = repair !== null && repair.phase !== 'done'

  /**
   * Chi si può comprare adesso, e chi non compare affatto.
   *
   * Il filtro sta **sull'indice della ricerca** e non sui risultati: uscito di
   * qui, un giocatore fuori dalla Serie A di gennaio non è un risultato
   * attenuato — non è un risultato. È la differenza fra le due righe del §7,
   * «già acquistato» (compare, non selezionabile) e «non è più in Serie A» (non
   * compare), e messo sui risultati avrebbe accorciato la lista di otto a numeri
   * arbitrari senza dire perché.
   */
  const buyable = useMemo(
    () => (repair === null || !buying ? players : players.filter((p) => !repair.outOfSerieA.has(p.id))),
    [players, repair, buying],
  )

  /**
   * Il numero della banda: in Serie A a gennaio **e** di nessuno.
   *
   * Sulla stessa lista che alimenta la ricerca, non su una seconda passata con
   * una condizione riscritta: il conteggio e la lista sono due letture della
   * stessa risposta, come già `matches.length` e `results` qui sotto.
   */
  const free = useMemo(
    () => buyable.reduce((n, p) => (owners.has(p.id) ? n : n + 1), 0),
    [buyable, owners],
  )
```

**L'ordine di dichiarazione va rifatto**, perché `free` legge `owners`, che oggi è dichiarata più
in basso (`:133-141`). Dopo questo passo le righe fra `const chosen` e `const selectable` stanno in
quest'ordine, e non in un altro: `byId`, `chosen`, `chosenSpelled`, `past`, `owners`, `buying`,
`buyable`, `index`, `free`, `selectable`. `index` cambia anche sorgente:

```ts
  const index = useMemo(() => haystack(buyable), [buyable])
```

`byId` resta su `players` e **non** su `buyable`: una bozza può nominare un giocatore che nel
frattempo è uscito dall'insieme,
e allora il pannello deve poterlo ancora leggere per dire di no — con `buyable` diventerebbe
`null`, cioè «nessun giocatore scelto», e il campo prezzo si spegnerebbe da solo senza una riga che
lo spieghi.

Poi la banda, subito sopra l'`h2` che dice «Assegna» (`:393`):

```tsx
      {buying && repair !== null && (
        <div className="flex flex-wrap items-baseline gap-x-2 rounded-md border border-line bg-surface-raised px-2 py-1">
          <span className="label text-micro text-fg-muted">Riparazione di gennaio</span>
          {/* `animate={false}`: il minimo della finestra non cambia mai mentre
              questa banda è a schermo — `repair.update` è rifiutato dal primo
              svincolo in poi e in fase `bidding` non esiste. Una cifra che conta
              annuncerebbe un cambiamento che non può avvenire. */}
          <span className="text-base text-fg-muted">
            · minimo <Figure value={state.bidMinimum} kind="money" animate={false} />
          </span>
          {/* Il conteggio **non** è una `Figure`: non è denaro, e l'ambra è dei
              crediti soltanto. E il sostantivo sta dentro `freePlayers`, quindi
              concorda per costruzione con la cifra che gli sta davanti. */}
          <span className="text-base text-fg-muted">· {freePlayers(free)}</span>
          {/*
            I tre campi che il task del bruciato ha messo su ogni `auctionTeam`,
            e questa è la riga che li legge — l'unica dell'applicazione. Senza un
            lettore sarebbero tre campi **obbligatori** su un contratto che
            attraversa ogni rendering dell'asta e che nessuno stampa, cioè la
            trappola del token dichiarato e mai usato applicata a un contratto:
            indistinguibile da tre campi rotti, perché una cifra sbagliata non la
            vede nessuno.

            Non si ricalcolano qui. Sommare i rimborsi di `repair.releasedBy`
            darebbe una seconda risposta alla stessa domanda — e `sunk` non si
            ricava affatto senza la politica della finestra, che questo pannello
            non legge. Vengono dallo stato, come i crediti.

            Per la squadra **scelta**, non per tutte: la banda è alta una riga e
            dieci squadre non ci stanno; e mentre si assegna la domanda è una
            sola — questa squadra, con che soldi sta comprando. La riga della
            squadra non c'è finché la squadra non c'è.

            Anche a zero, tutti e tre. Una squadra che non ha svincolato nessuno
            dice «svincolati 0 · recuperati 0 · bruciati 0», e non tace: un
            gruppo che sparisce si legge come «non lo so», mentre lo zero è la
            risposta; e la banda cambierebbe larghezza a ogni squadra scritta.

            `animate={false}` su tutte e due le cifre. In fase `bidding` gli
            svincoli sono chiusi, quindi i tre numeri non cambiano mai mentre
            questa banda è a schermo: quello che cambia è **quale squadra** stai
            guardando, e animare quel salto racconterebbe crediti che salgono
            mentre l'unica cosa successa è che hai scritto un altro nome.

            «svincolati» conta giocatori e resta testo nudo, l'ambra è dei
            crediti soltanto — la stessa riga del conteggio qui sopra. E le tre
            etichette stanno **prima** delle cifre, come nell'intestazione di
            squadra del resoconto: così nessuna parola concorda con un numero, ed
            è la ragione per cui «bruciati» va bene anche quando vale 1.
          */}
          {team !== null && (
            <span className="text-base text-fg-muted">
              · {team.name}: svincolati {team.released} · recuperati{' '}
              <Figure value={team.refunded} kind="money" animate={false} /> · bruciati{' '}
              <Figure value={team.sunk} kind="money" animate={false} />
            </span>
          )}
        </div>
      )}
```

Aggiungi `freePlayers` all'import da `@shared/errors`, che oggi è
`import { errorMessages, notices, violationMessage } from '@shared/errors'`.

- [ ] **Passo 10: La provenienza, sotto ogni riga dei risultati**

Nel corpo del componente, subito dopo `owners`:

```ts
  /**
   * Da dove viene ogni riga, per il §6 gesto 8.
   *
   * Tre casi e due frasi: svincolato da qualcuno, arrivato col listone nuovo, e
   * — la maggioranza — rimasto invenduto, che non porta niente. Il silenzio è la
   * terza risposta e non un caso non gestito: scrivere «era libero» sotto quasi
   * ogni riga sarebbe rumore su una lista che si legge in pochi secondi, ed è lo
   * stesso argomento con cui `NEVER_BOUGHT_BEFORE` resta fuori da questo
   * pannello e vive nel dettaglio giocatore.
   *
   * Su `repair` e non su `buying`: a finestra chiusa questi restano fatti veri —
   * il giocatore è libero *perché* qualcuno l'ha svincolato — e sono l'unica
   * spiegazione che una riga senza padrone abbia.
   *
   * Lo svincolo vince sull'arrivo quando un giocatore è tutti e due — è
   * possibile: uno svincolato a gennaio può essere entrato con lo stesso listone
   * che lo ha portato — perché nomina una squadra e una cifra, mentre l'altra
   * dice solo che è nuovo.
   */
  const provenance = useMemo(() => {
    const map = new Map<number, string>()
    if (repair === null) return map
    for (const [playerId, from] of repair.releasedBy) {
      map.set(playerId, notices.RELEASED_FROM({ team: from.teamName, price: from.pricePaid }))
    }
    for (const id of repair.arrived) if (!map.has(id)) map.set(id, notices.ARRIVED_AFTER())
    return map
  }, [repair])
```

Passala a `Results` là dove è montato (`:430-438`) come `provenance={provenance}`, dichiarala fra
le sue prop, dopo `owners`:

```ts
  /** Da dove viene la riga, durante l'asta di riparazione. Vuota fuori. */
  provenance: ReadonlyMap<number, string>
```

e disegnala dentro `Results`, **dopo** il blocco `{owner && …}` che stampa `PLAYER_ALREADY_OWNED`
(`:824-828`) e prima della graffa che chiude il `<li>`:

```tsx
            {/*
              Sotto la riga e non in linea: la riga è già un nome, un ruolo, una
              squadra e una quotazione, e il §4.8 la vuole leggibile in pochi
              secondi. La stessa forma della riga di `PLAYER_ALREADY_OWNED` qui
              sopra, con il colore che dice la differenza: quella è un rifiuto e
              sta in `text-blocking`, questa è un fatto e sta in `text-fg-muted`.
            */}
            {owner === undefined && provenance.get(p.id) !== undefined && (
              <p className="px-2 pb-1 text-sm text-fg-muted">{provenance.get(p.id)}</p>
            )}
```

`owner === undefined` prima: un giocatore di qualcuno non ha una provenienza da mostrare — se
l'hanno ricomprato dentro la finestra, la riga che conta è «Già a Real Fanta per 61», che è quella
di adesso.

- [ ] **Passo 11: Il pavimento della coppia, il segnaposto, il selettore e il titolo**

Quattro modifiche nello stesso giro, perché sono la stessa cosa vista in quattro punti.

**Uno.** Sopra `const violation`, e al posto dell'ultimo capoverso del docblock che gli sta sopra —
quello che comincia con «Il pavimento invece è quello di lega e non quello di riacquisto» e finisce
con «che arriva con la schermata di riparazione». Quel capoverso descriveva un buco, e da qui il
buco è chiuso: lasciarlo sarebbe un commento che dichiara il contrario del codice sotto. Al suo
posto:

```
   * Il pavimento invece dipende dalla **coppia**: `paidByThisTeam` è la cifra
   * che *questa* squadra aveva pagato per *questo* giocatore, o `null` per
   * chiunque altro — §2 risposta 5. È la ragione per cui il pavimento non può
   * stare sulla finestra né sul giocatore, e per cui non può viaggiare al posto
   * del vecchio quarto argomento di `checkPurchase`: quello faceva anche da
   * riserva dentro `maxBid`, e passargli il pavimento del riacquisto avrebbe
   * spostato in silenzio il tetto di ogni squadra con più di uno slot libero —
   * misurato al §8 della spec, a rosa vuota con 500 crediti un prezzo di 24
   * passa con minimo 1 e diventa `EXCEEDS_MAX_BID {max: 0}` con minimo 24.
```

e sopra la `const violation`, i tre valori che il pavimento richiede:

```ts
  /**
   * Lo svincolo di **questo** giocatore, se c'è.
   *
   * Serve due volte e per due mestieri diversi: qui sotto per il pavimento — che
   * vale solo per la squadra che l'aveva — e nel segnaposto del campo prezzo. La
   * riga della lista invece porta la cifra come informazione, e non è la stessa
   * domanda: là la squadra non è ancora scelta.
   */
  const released =
    chosen === null || repair === null || !buying ? null : repair.releasedBy.get(chosen.id) ?? null

  /**
   * Quanto ha pagato **questa** squadra per **questo** giocatore, o null.
   *
   * Chiunque altro paga il minimo della finestra: è la risposta 5 del §2 della
   * spec. Le due condizioni vanno insieme — lo svincolo giusto e la squadra
   * giusta — e tenerne una sola darebbe due pavimenti sbagliati in due versi
   * opposti.
   */
  const paidByThisTeam =
    released !== null && team !== null && released.teamId === team.id ? released.pricePaid : null

  /**
   * Pavimento e riserva, separati, e calcolati una volta sola.
   *
   * Letto da due posti — la violazione qui sotto e il segnaposto del campo
   * prezzo — e sono due letture della stessa risposta: scritti due volte, il
   * segnaposto potrebbe promettere una cifra che la violazione non pretende.
   */
  const bounds = useMemo(
    () => bidBounds(state.bidMinimum, paidByThisTeam),
    [state.bidMinimum, paidByThisTeam],
  )
```

e nella `const violation` il quarto argomento diventa `bounds`:

```ts
  const violation =
    chosen && team && priceValue !== null
      ? checkPurchase(
          { credits: team.credits, filled: team.filled, slots: state.slots },
          chosen.roleClassic as ClassicRole,
          priceValue,
          bounds,
          state.severity,
        ).find((v) => v.blocking) ?? null
      : null
```

**Due.** Il segnaposto del campo prezzo (`:526`), che oggi dice `String(state.bidMinimum)`:

```tsx
          /* Il pavimento della coppia, che compare **quando la squadra è
             scelta**: prima di allora non esiste, perché dipende da chi compra.
             Fuori dalla riparazione `bidBounds(minimo, null)` dà il minimo
             dell'annata, che è esattamente quello che c'era scritto prima. */
          placeholder={String(bounds.floor)}
```

**Tre.** Il selettore delle squadre (`:174-178`), che smette di guardare lo stato — docblock
compreso, che oggi dice «ma in revisione no» e da adesso ha un terzo caso:

```ts
  /**
   * «Rosa completa → la squadra sparisce dal selettore», documento 2 §7 — e in
   * revisione no, ma nell'asta di riparazione sì.
   *
   * Sulla severità e non sullo stato, perché è la stessa domanda: dove il tetto
   * per ruolo blocca, una rosa piena non può comprare e offrirla sarebbe
   * garantire un rifiuto; dove è un avviso — l'invariante 11, la revisione del
   * §4.10 — bisogna poter aggiungere una riga proprio alla squadra piena.
   * Guardando `status === 'review'` la riparazione avrebbe ereditato la
   * revisione, che è la trappola del componente riusato.
   */
  const teams = useMemo(
    () => (state.severity === 'advisory' ? state.teams : state.teams.filter((t) => !t.complete)),
    [state.teams, state.severity],
  )
```

**Quattro.** `aggiunta` (`:189`), che nella finestra torna a essere un'assegnazione:

```ts
  /**
   * Lo stesso pannello, con un altro nome sopra.
   *
   * In asta si assegna un giocatore appena chiamato; in revisione si aggiunge
   * una riga dimenticata, e il §4.10 quel controllo lo chiama «+ Aggiungi un
   * acquisto». L'asta di riparazione **assegna**: è un'asta, con un tavolo e
   * delle chiamate, e chiamarla «aggiungi» sotto una banda che dice
   * «Riparazione di gennaio» direbbe che si sta correggendo qualcosa.
   *
   * A finestra `done` torna «Aggiungi un acquisto», e va bene così: la
   * riparazione è finita e quella è di nuovo la revisione del §4.10.
   */
  const aggiunta = state.league.status === 'review' && !buying
```

```bash
npm run typecheck
```

Fallisce sui due siti di montaggio, che non passano `repair`. È il Passo 12.

- [ ] **Passo 12: Il contesto della riparazione, costruito una volta sola**

In `src/renderer/src/features/auction/AuctionView.tsx`, dove monta `AssignPanel` (`:465`), aggiungi
la prop con la ragione accanto, dopo `onAssign={assign}`:

```tsx
              {/* Mai qui: la finestra vive in `review` (§3 della spec), e questa
                  vista è montata su `/lega/:id/asta`. Esplicito e non
                  predefinito, perché un valore predefinito vorrebbe dire che il
                  sito che se ne dimentica non fallisce — la stessa ragione per
                  cui `pastPrices` è obbligatoria. */}
              repair={null}
```

In `ReviewView.tsx`, dentro `Table`, **sotto** la query `repair` e il booleano `bidding` che il task
dell'annulla ha già lasciato lì (la sonda 7 del Passo 2):

```tsx
  /**
   * La finestra di riparazione di quest'annata, tradotta in ciò che il pannello
   * legge.
   *
   * **Si chiama `repairContext` e non `repair` perché `repair` è già preso.** Il
   * task dell'annulla ha messo qui sopra `const repair = useQuery({ queryKey:
   * ['repair.get', …] })`, che è la finestra nuda e serve a una domanda sola:
   * `Ctrl/Cmd+Z` vive adesso? Due `const` con lo stesso nome nello stesso scope
   * sono `TS2451` e il compilatore lo direbbe subito — il modo silenzioso di
   * sbagliare è l'altro, cioè rinominare *quella* e lasciare l'ascoltatore a
   * leggere un oggetto che ha sei campi invece dei suoi.
   *
   * Sono due letture della **stessa** riga per due domande diverse, e restano
   * d'accordo perché `closeRepair` qui sotto invalida tutte e due le chiavi —
   * `repair.get` e `auction.state` — nello stesso gesto. La sorgente di questo
   * memo è `auction.state` e non la query, e non è una preferenza: `repair.get`
   * risponde la finestra e basta, mentre qui servono anche gli **svincoli con il
   * nome della squadra**, che solo `auction.state` porta (§11 della spec).
   * Prenderne metà da una e metà dall'altra darebbe un oggetto solo con dentro
   * due risposte.
   *
   * A parte quelle due chiavi, questa è **l'unica conversione, in un solo
   * posto**: se la forma spedita dal main cambia, cambia questo `useMemo` e
   * nient'altro — nessun'altra riga di questa vista o del pannello legge
   * `state.repair`.
   *
   * `inSerieAInRepair` e non due condizioni scritte a mano: l'invariante 29 ha
   * tre lettori — il filtro dei risultati, il conteggio della banda e
   * `requireBuyableInWindow` nel servizio, che è quello che rifiuta davvero — e
   * tre risposte scritte a mano sarebbero tre popolazioni.
   */
  const repairContext = useMemo<RepairContext | null>(() => {
    const open = state.repair
    if (open === null) return null
    const releasedBy = new Map<number, { teamId: number; teamName: string; pricePaid: number }>()
    const outOfSerieA = new Set<number>()
    for (const r of open.releases) {
      releasedBy.set(r.playerId, {
        teamId: r.fantaTeamId,
        teamName: r.teamName,
        pricePaid: r.pricePaid,
      })
      // Primo argomento a `false`, e non `p.delisted`: per uno svincolato il
      // listone non ha voce in capitolo — la conferma vince in tutti e due i
      // versi — e passargli la colonna darebbe la risposta giusta per caso,
      // facendo credere il contrario a chi legge.
      if (!inSerieAInRepair(false, r.reason)) outOfSerieA.add(r.playerId)
    }
    const rows = players.data?.players ?? []
    for (const p of rows) {
      if (releasedBy.has(p.id)) continue
      if (!inSerieAInRepair(p.delisted, null)) outOfSerieA.add(p.id)
    }
    return {
      id: open.id,
      phase: open.phase,
      baseSequence: open.baseSequence,
      releasedBy,
      arrived: new Set(rows.filter((p) => p.arrived).map((p) => p.id)),
      outOfSerieA,
    }
  }, [state.repair, players.data])
```

Poi passa la prop al pannello, dove è montato: `repair={repairContext}`. **La prop resta `repair`**:
è il nome che `AssignPanel` dichiara al Passo 8 e che `AuctionView` riempie con `repair={null}`. A
cambiare è la variabile di questa vista, non l'interfaccia del pannello — e da qui in avanti ogni
passo che nomina la finestra dentro `ReviewView` scrive `repairContext`.

Import da aggiungere in cima al file: `inSerieAInRepair` nella lista da `@shared/domain` (in ordine
alfabetico, fra `CLASSIC_ROLES` e `normalizeName`), e `type RepairContext` accanto ad `AssignInput`
nell'import da `@/features/auction/AssignPanel`. `useCallback` e `isMod` invece **ci sono già**: li
ha messi il task dell'annulla, e riscriverli darebbe un identificatore dichiarato due volte, che è
un errore del compilatore e non un doppione innocuo.

```bash
npm run typecheck
```

Esito atteso: verde.

- [ ] **Passo 13: L'intestazione, e la fase in cui non si compra**

Due righe della stessa vista, e la seconda è quella che un pannello riusato non prenderebbe mai da
sé.

**L'intestazione** (`:324`) smette di dire «revisione» quando non è quello che sta succedendo:

```tsx
        <span className="shrink-0 text-base text-fg-muted">
          {repairContext === null ? 'revisione' : REPAIR_STATUS_LABELS[repairContext.phase]}
        </span>
```

Non è `statusLabel`: quello lo leggono le tre schermate del §6 gesto 4, dove serve anche lo stato
della lega; qui lo stato è `review` per costruzione — `ReviewView` non rende `Table` altrimenti — e
la parola che manca è solo la fase. Questa stringa era scritta a mano qui dentro da T16 e sarebbe
rimasta a dire «revisione» sopra un'asta.

Aggiungi in cima al file `import { REPAIR_STATUS_LABELS } from '@/features/leagues/labels'`.

**La fase `release`**: qui non si compra (invariante 25), e un pannello che rifiuta ogni Invio è
peggio di un pannello assente. Al posto del blocco che monta `AssignPanel` (`:461-475`):

```tsx
          {/* «+ Aggiungi un acquisto in fondo, per le righe dimenticate durante
              l'asta.» §4.10. Alla lettera: è quel pannello, non una sua copia —
              e da questa fase è anche l'asta di riparazione, che è la ragione
              per cui il pannello ha imparato a leggere una finestra.

              In fase `release` non c'è: l'invariante 25 rifiuta ogni acquisto
              finché gli svincoli sono aperti, e tre Invio che finiscono in un
              rifiuto sono la definizione di un bottone morto. La frase è quella
              che il servizio risponderebbe — `REPAIR_BIDDING_NOT_OPEN` — e non
              una scritta a mano: spegnere per cortesia non autorizza a dire la
              stessa cosa con altre parole. Dove si chiudono gli svincoli lo dice
              la voce «Riparazione» della barra laterale, che in quella fase c'è. */}
          <div className="border-t border-line">
            {repairContext !== null && repairContext.phase === 'release' ? (
              <p className="px-4 py-3 text-base text-fg-muted">
                {errorMessages.REPAIR_BIDDING_NOT_OPEN()}
              </p>
            ) : (
              <AssignPanel
                state={state}
                players={players.data?.players ?? []}
                playersError={players.isError ? errorMessages.IPC_UNAVAILABLE() : null}
                pastPrices={pastPrices}
                refusal={addRefusal}
                focusToken={0}
                onEdit={() => setAddRefusal(null)}
                onAssign={add}
                repair={repairContext}
              />
            )}
          </div>
```

- [ ] **Passo 14: La tabella durante la finestra, e i due rifiuti che la coprono**

La risposta 9 del §2: dentro la finestra non si corregge e non si cancella, e la correzione aspetta
la fine della riparazione. Sono **due codici e non uno** perché dicono due cose diverse, e
l'interfaccia li deve distinguere allo stesso modo: `purchase.delete` è chiuso per **tutte** le
righe finché la finestra è aperta, `purchase.update` solo per le righe **di prima**.

In `ReviewView.tsx`, subito sopra il `return` del componente `Table`:

```tsx
  /**
   * Perché una riga non si tocca, o null.
   *
   * Le due frasi vengono da `errors.ts` e sono le stesse che il servizio
   * rifiuta: l'interfaccia spegne per cortesia e il servizio rivalida, ma le
   * parole devono essere quelle — un bottone spento con accanto una frase
   * scritta a mano è il modo in cui due testi per lo stesso rifiuto prendono
   * strade diverse.
   *
   * `deleteWhy` non dipende dalla riga: dentro la finestra un acquisto si toglie
   * svincolando, non cancellando, e vale anche per quelli nati stasera — quelli
   * li toglie `Ctrl/Cmd+Z`, che è l'invariante 35 e non passa da qui.
   */
  const deleteWhy =
    repairContext === null || repairContext.phase === 'done'
      ? null
      : errorMessages.PURCHASE_LOCKED_BY_REPAIR({ phase: repairContext.phase })
```

e dentro il `map` delle righe, sulla `<Row>`, dopo `onDelete`:

```tsx
                      {/* Solo gli acquisti nati dentro la finestra si
                          correggono: sulla sequenza e non sul tempo, come
                          l'invariante 35 — `sequence` è l'ordine di
                          registrazione dell'annata, e un orario direbbe la
                          stessa cosa solo finché nessuno importa una sessione. */}
                      frozenWhy={
                        repairContext === null ||
                        repairContext.phase === 'done' ||
                        line.sequence > repairContext.baseSequence
                          ? null
                          : errorMessages.PURCHASE_FROM_BEFORE_REPAIR()
                      }
                      deleteWhy={deleteWhy}
```

In `Row.tsx`, le due prop nuove, dichiarate dopo `owners` e destrutturate accanto ad essa:

```ts
  /** Perché questa riga non si corregge, o null. Spegne prezzo e squadra. */
  frozenWhy: string | null
  /** Perché nessuna riga si toglie, o null. Sostituisce la voce del menu. */
  deleteWhy: string | null
```

Il selettore di squadra e il campo prezzo prendono `disabled={frozenWhy !== null}`. Il bottone che
apre la ricerca del giocatore prende `disabled={frozenWhy !== null}` anche lui: sostituire un
giocatore è una `purchase.update` come le altre due, e lasciarlo vivo aprirebbe una ricerca che
finisce in un rifiuto.

**Le due ragioni stanno tutte e due nel menu, e non sotto i campi.** La colonna del prezzo è larga
72px — misurata in T22, `w-14` più il padding — e una frase di quindici parole lì dentro è la
trappola del `truncate` che non tronca, presa dal lato opposto: non si accorcia, allarga la
colonna e spinge fuori le altre. Il menu invece ha già il suo `max-w-64` e già un mestiere, che è
dire cosa si può fare con questa riga. Quindi la cella del menu (`:284-306`) diventa:

```tsx
        {menu && (
          <div className="absolute right-2 top-8 z-20 max-w-64 rounded-lg border border-line bg-surface-panel shadow-overlay">
            {/* Perché i campi della riga sono spenti. Sopra la voce di
                cancellazione perché è l'altra domanda, e perché correggere è il
                gesto che si prova per primo: si clicca sul prezzo, non succede
                niente, e il `⋯` accanto è il posto dove si va a chiedere. */}
            {frozenWhy !== null && (
              <p className="px-3 py-1.5 text-sm text-fg-muted">{frozenWhy}</p>
            )}
            {deleteWhy === null ? (
              <button
                className="w-full whitespace-nowrap px-3 py-1.5 text-left text-base text-blocking hover:bg-surface-panel"
                onClick={() => {
                  setMenu(false)
                  onDelete()
                }}
              >
                Togli l’acquisto
              </button>
            ) : (
              // La frase al posto del bottone, non il bottone spento con la
              // frase sotto: un menu con dentro una voce grigia si legge come
              // «non adesso», e questa è invece una via che esiste ed è un'altra
              // — si svincola.
              <p className="px-3 py-1.5 text-sm text-fg-muted">{deleteWhy}</p>
            )}
          </div>
        )}
```

E il commento sopra quella cella (`Row.tsx:280-283`), che **il task dell'annulla ha già riscritto**:
non dichiara più che un annulla lì non c'è, perché l'invariante 35 gliel'ha tolto di bocca. Qui si
allunga di una riga sola, quella sulla cancellazione, che è la metà che questo task rende vera.

Se invece il commento dice ancora «eliminare una riga in revisione non ha un annulla» **e basta**,
senza nominare la finestra, il task dell'annulla non è passato: fermati e dillo, come al Passo 2.

```tsx
      {/* Il menu del §4.10, e il menu *è* la cautela: eliminare una riga in
          revisione non ha un annulla — `auction.undo` toglie l'ultimo acquisto,
          non una riga qualunque — quindi la protezione è che ci vogliano due
          gesti, non una domanda in mezzo allo schermo.

          L'eccezione è l'asta di riparazione, e non allarga la cautela: in fase
          `bidding` `Ctrl/Cmd+Z` esiste (invariante 35), ma arriva solo fino
          all'**ultimo** acquisto nato dentro la finestra. Una riga qualunque
          della tabella non ha un annulla nemmeno lì, e nessuna riga si elimina
          dal menu finché la riparazione è aperta — di gennaio come di agosto:
          `purchase.delete` rifiuta con `PURCHASE_LOCKED_BY_REPAIR` qualunque
          sia la sua fase, e qui sotto il menu porta la frase al posto del
          bottone. Per una riga di gennaio l'unica via che resta è
          `Ctrl/Cmd+Z`, e solo dall'ultima. */}
```

- [ ] **Passo 15: `Ctrl/Cmd+Z` c'è già — si verifica, non si riscrive**

L'invariante 35 dal lato del renderer **è del task dell'annulla**, che passa prima di questo e
scrive dentro lo stesso componente: `Table`, in `ReviewView.tsx`. Ha già messo lì `absorb` come
`useCallback`, `undo` come `useCallback`, e il `useEffect` che registra `keydown` su `window`
mentre `bidding` è vero. Questo passo non ne scrive nessuno: li **guarda**, perché sono la cosa che
il Passo 12 e il Passo 16 danno per fatta.

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -n "const absorb = useCallback\|const undo = useCallback\|setRefusalToken((n) => n + 1)\|addEventListener('keydown'\|removeEventListener('keydown'\|from '@/lib/keys'" \
  src/renderer/src/features/review/ReviewView.tsx
grep -c "addEventListener('keydown'" src/renderer/src/features/review/ReviewView.tsx
```

Cosa deve dire, e cosa fare se non lo dice:

- `const absorb = useCallback` e `const undo = useCallback` **ci sono già, e non si riscrivono**. In
  particolare `undo` fa `setRefusalToken((n) => n + 1)` dentro il `catch`, e quella riga non è
  decorativa: `refusalToken` è la `key` che rimonta la lista a ogni rifiuto
  (`ReviewView.tsx:434`), cioè il rimedio alla trappola del «campo che consegna al blur» del
  `CLAUDE.md`. Una `undo` riscritta senza di lei lascia il campo a mostrare proprio il valore che
  il messaggio d'errore appena stampato ha respinto — typecheck verde, test verdi, e non se ne
  accorge nessuno.
- Il secondo `grep` deve stampare **1**. È l'unico ascoltatore di tastiera della revisione. **Non
  aprirne un secondo**: due ascoltatori sullo stesso tasto fanno due `auction.undo` per una
  pressione sola, e il rifiuto del secondo compare sopra la tabella come se il primo non fosse
  riuscito. Se dice **2**, è quel secondo ad andare via.
- Se **nessuna** delle righe esce, il task dell'annulla non è passato: fermati e dillo. Senza di
  lui `Ctrl/Cmd+Z` in revisione non esiste — e non è un buco che si tappa da qui, perché la metà
  che conta sta nel servizio: senza il filtro sulla sequenza il primo annulla di gennaio si
  mangerebbe l'ultimo acquisto di settembre.

**E i due posti che elencano le scorciatoie non si toccano.** La riga `Ctrl/Cmd+Z` non è nuova:
guadagna un luogo, e a scriverlo è il task dell'annulla, in tutti e due i posti e in due modi
diversi.

- In `docs/02-flussi-e-schermate.md` §6 la colonna «Dove» diventa `asta, asta di riparazione`, e il
  §5 guadagna la frase sul confine della finestra. Le scrive lui.
- In `src/renderer/src/components/Reference.tsx` `SHORTCUTS` resta **identica**, ed è una decisione
  scritta di quel task e non una dimenticanza: la sua voce dice «annulla l'ultimo acquisto» e **non
  ha una colonna «dove»**, quindi è vera parola per parola anche a gennaio. Cambiarla qui vorrebbe
  dire riaprire una decisione già presa da un altro task, sullo stesso file, per la stessa riga.

Il conto resta **14 righe** nel §6 contro **13** in `SHORTCUTS`, con la sola differenza voluta e
commentata a `Reference.tsx:263-278` (`Ctrl/Cmd+F`).

```bash
grep -n "Ctrl/Cmd+Z" docs/02-flussi-e-schermate.md src/renderer/src/components/Reference.tsx
grep -c "^  \['" src/renderer/src/components/Reference.tsx
```

Atteso: la riga del §6 porta già «asta, asta di riparazione» nella terza colonna, la prosa del §5
la frase sugli acquisti nati nella finestra, `Reference.tsx` la sua riga invariata, e il conteggio
**13**. Se il documento dice ancora soltanto «asta», è di nuovo il segnale che il task dell'annulla
non è passato — e allora manca anche l'ascoltatore, che è la metà che si vede.

- [ ] **Passo 16: Il gesto 9 — «Chiudi la riparazione» — e la cristallizzazione che si sblocca**

**È il passo che rende raggiungibile tutto il resto della fase.** `repair.close` è dichiarato,
registrato e implementato, e finora nessuna riga del renderer lo chiama: senza questo bottone la
finestra non arriva mai a `done`, l'invariante 32 rifiuta `snapshot.create` per sempre, e i gesti
10 e 11 — la versione 2 del resoconto e il resoconto di gennaio, che sono di questo stesso task —
restano irraggiungibili dall'applicazione.

In `ReviewView.tsx`, dentro `Table`, accanto alle altre funzioni di scrittura:

```tsx
  /**
   * Il gesto 9: la finestra passa a `done` e l'annata torna una revisione
   * normale — «adesso si correggono i prezzi di prima e si sistemano le sviste,
   * che la risposta 9 aveva rimandato».
   *
   * Le chiavi invalidate sono quattro e sono nominate, invece di un
   * `invalidateQueries()` nudo: quello rifarebbe anche `player.list`, che sono
   * cinquecentoventiquattro righe, e `series.priceHistory`, per una risposta che
   * non è cambiata. `crystallise` qui sotto lo fa perché **naviga via**; questa
   * vista resta dov'è.
   *
   * `auction.state` porta la finestra, la severità e il minimo, e li cambia
   * tutti e tre; `repair.get` è quello che legge la schermata degli svincoli, che
   * può essere aperta in un'altra scheda della stessa finestra; `league.list`
   * porta la fase, che la barra laterale e la Home stampano; `auction.history` la
   * riga di registro che `repair.close` scrive.
   */
  const [closing, setClosing] = useState(false)

  async function closeRepair(windowId: number): Promise<void> {
    setRefusal(null)
    setClosing(false)
    try {
      await call('repair.close', { windowId })
      void queryClient.invalidateQueries({ queryKey: ['auction.state', state.league.id] })
      void queryClient.invalidateQueries({ queryKey: ['repair.get', state.league.id] })
      void queryClient.invalidateQueries({ queryKey: ['league.list'] })
      void queryClient.invalidateQueries({ queryKey: ['auction.history', state.league.id] })
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    }
  }
```

e nel piede (`:477-510`), dentro il `<div className="flex items-center gap-3">` e **prima** del
bottone «Cristallizza», il gesto e la sua conferma:

```tsx
              {/*
                Il gesto 9, e la sua conferma in due clic invece di una modale:
                il §1 le vieta, e il precedente è «Chiudi l'asta», che è l'altra
                porta di questa applicazione che non si riapre. Le fasi vanno
                solo avanti (invariante 23), quindi un click solo qui vorrebbe
                dire che una mano storta chiude l'asta di gennaio mentre qualcuno
                sta ancora chiamando.

                Solo in `bidding`: in `release` il passo che tocca è un altro —
                «Chiudi gli svincoli», che vive nella schermata degli svincoli —
                e in `done` non c'è più niente da chiudere.
              */}
              {repairContext !== null && repairContext.phase === 'bidding' &&
                (closing ? (
                  <>
                    <span className="text-sm text-fg-muted">{notices.CLOSING_REPAIR()}</span>
                    <button
                      className="rounded-md border border-line px-3 py-1 text-base"
                      onClick={() => void closeRepair(repairContext.id)}
                    >
                      Chiudi
                    </button>
                    <button
                      className="rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg"
                      onClick={() => setClosing(false)}
                    >
                      Annulla
                    </button>
                  </>
                ) : (
                  <button
                    className="rounded-md border border-line bg-surface-raised px-4 py-1.5 text-base"
                    onClick={() => setClosing(true)}
                  >
                    Chiudi la riparazione
                  </button>
                ))}
```

Poi il bottone «Cristallizza», che smette di promettere quello che il servizio rifiuterebbe —
l'invariante 32:

```tsx
              <button
                className="mx-auto rounded-md border border-line bg-surface-raised px-4 py-1.5 text-base disabled:opacity-40"
                disabled={repairContext !== null && repairContext.phase !== 'done'}
                onClick={() => void crystallise()}
              >
                {asking ? 'Cristallizza lo stesso' : 'Cristallizza il resoconto'}
              </button>
              {/* La frase accanto al bottone spento, e presa da `errors.ts`: è
                  quella che il servizio rifiuterebbe, quindi spegnere il bottone
                  non nasconde niente — dice la stessa cosa prima. Un bottone
                  spento senza la sua ragione è la cosa che il §8 chiama «manda a
                  cercare il guasto dalla parte sbagliata», e la ragione qui
                  nomina il gesto che sblocca, che è il bottone lì accanto. */}
              {repairContext !== null && repairContext.phase !== 'done' && (
                <p className="text-sm text-fg-muted">{errorMessages.REPAIR_NOT_CLOSED()}</p>
              )}
```

Aggiungi `notices` all'import da `@shared/errors` se non c'è già — in questa vista c'è (`:24`).

```bash
npm run typecheck
```

Esito atteso: verde.

- [ ] **Passo 17: Il resoconto di gennaio**

`ReportView.tsx`, cinque modifiche, e tutte condizionate a `file.repair !== undefined` perché **un
resoconto di settembre deve restare identico a com'era**: è la stessa proprietà che il §9 della
spec chiede all'impronta, letta dal lato dello schermo.

**Ancorati al contenuto, non ai numeri di riga.** Il task della schermata degli svincoli passa
prima di questo e aggiunge al **piede** di questo stesso file il bottone «Apri la riparazione di
gennaio», quindi tutto ciò che sta sotto la riga 374 si è spostato. Le cinque modifiche qui sotto
stanno tutte **sopra** il `<footer>` e si trovano per il testo che le circonda.

**Uno.** Sopra il `return` di `Report`, accanto al `useMemo` di `byTeam`:

```tsx
  /**
   * Gli svincoli di gennaio, per squadra.
   *
   * Come `byTeam` qui sopra e per la stessa ragione: il file li porta in una
   * lista sola, e la schermata li mostra sotto la rosa di chi li ha fatti.
   */
  const releasedByTeam = useMemo(() => {
    const map = new Map<string, NonNullable<SnapshotFile['repair']>['releases']>()
    for (const r of file.repair?.releases ?? []) {
      map.set(r.teamUuid, [...(map.get(r.teamUuid) ?? []), r])
    }
    return map
  }, [file])
```

**Due.** La quarta statistica, in coda alle tre — dentro l'`<ul className="flex flex-wrap gap-x-8 gap-y-2 pb-4">`,
dopo lo `<Stat label="più crediti in mano" …/>`:

```tsx
          {/* Solo quando c'è, e i due modi di non esserci sono entrambi
              legittimi: nessuna riparazione, o una in cui nessuno ha svincolato
              (§6 gesto 7). Un'etichetta con «nessuno» sotto direbbe che la
              statistica c'è ed è vuota, mentre qui la domanda non è stata
              nemmeno posta. */}
          {report.topRefunded !== null && (
            <Stat
              label="più crediti recuperati"
              name={report.topRefunded.name}
              figure={report.topRefunded.refunded}
            />
          )}
```

**Tre.** I numeri dell'intestazione di squadra — lo `<span className="ml-auto text-base text-fg-muted">`
che oggi dice «spesi … · in mano …»:

```tsx
                {/*
                  «spesi 415 · bruciati 23 · in mano 62», §6 gesto 11 — e i tre
                  sommano al budget. Il **rimborso non è un addendo**: è la parte
                  della spesa che si annulla, e messo in fila con gli altri tre
                  darebbe due somme diverse, nessuna delle quali è il budget. Sta
                  sotto, nel blocco degli svincoli, dove è il dettaglio di un
                  gesto e non un pezzo del bilancio.

                  Il bruciato compare solo dove esiste: un resoconto senza
                  riparazione tiene i suoi due numeri, esattamente com'erano.

                  L'etichetta prima della cifra, come già facevano gli altri due:
                  così nessuna parola deve concordare con un numero, ed è la
                  ragione per cui «bruciati» va bene anche quando vale 1.
                */}
                <span className="ml-auto text-base text-fg-muted">
                  spesi <Figure value={team.spent} kind="money" />
                  {file.repair !== undefined && (
                    <>
                      {' · bruciati '}
                      <Figure value={team.sunk} kind="money" />
                    </>
                  )}
                  {' · in mano '}
                  <Figure value={team.left} kind="money" />
                </span>
```

**Quattro.** Il bruciato per reparto, dentro il `CLASSIC_ROLES.map`:

```tsx
                {CLASSIC_ROLES.map((role) => (
                  <li key={role}>
                    {ROLE_LABELS[role]} <Figure value={team.byRole[role].spent} kind="money" />
                    {/* Solo dove c'è stato uno svincolo. `byRole[r].sunk` esiste
                        perché P+D+C+A di `spent` continui a sommare `spent`
                        (§7 punto 3 della spec): senza un lettore sarebbe un
                        campo dichiarato e mai usato, cioè indistinguibile da un
                        campo rotto. */}
                    {team.byRole[role].sunk > 0 && (
                      <>
                        {' · bruciati '}
                        <Figure value={team.byRole[role].sunk} kind="money" />
                      </>
                    )}
                  </li>
                ))}
```

**Cinque.** Il blocco degli svincoli, subito dopo l'`<ul className="px-3 py-1">` degli acquisti
(quello che chiude con «Nessun acquisto.») e **dentro** lo stesso `<li>` della squadra:

```tsx
              {(releasedByTeam.get(team.uuid) ?? []).length > 0 && (
                <div className="border-t border-line px-3 py-1">
                  <h3 className="label pb-0.5 text-micro text-fg-muted">svincolati a gennaio</h3>
                  <ul>
                    {(releasedByTeam.get(team.uuid) ?? []).map((r) => (
                      <li key={r.uuid} className="flex items-baseline gap-2 py-0.5 text-base">
                        <span className="w-4 shrink-0 text-fg-muted">{r.slotRole}</span>
                        <span className="min-w-0 flex-1 truncate">{r.playerName}</span>
                        {/* «non è più in Serie A» è il marchio, e l'altra
                            ragione non ne porta nessuno: §10 della spec, dove
                            `still_in_serie_a` si legge «svincolato» e basta —
                            che è già quello che dice l'intestazione del blocco. */}
                        {r.reason === 'gone_from_serie_a' && (
                          <span className="label shrink-0 text-micro text-fg-muted">
                            non è più in Serie A
                          </span>
                        )}
                        <span className="shrink-0 text-fg-muted">
                          pagati <Figure value={r.pricePaid} kind="money" /> · recuperati{' '}
                          <Figure value={r.refund} kind="money" />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
```

«recuperati» e non «rientrati»: il §10 della spec dice perché, ed è una collisione dentro lo stesso
flusso — «rientrati» è già stampato da `Comparison.tsx:57` e nomina i **giocatori** tornati nel
listone, cioè la popolazione del gesto 1, due schermate prima.

```bash
npm run typecheck
```

- [ ] **Passo 18: I due hook, su cinque file, prima di guardare l'app**

```bash
for f in src/shared/errors.ts \
         src/renderer/src/features/auction/AssignPanel.tsx \
         src/renderer/src/features/review/ReviewView.tsx \
         src/renderer/src/features/review/Row.tsx \
         src/renderer/src/features/report/ReportView.tsx; do
  for h in palette copy; do
    echo "--- $h $f"
    jq -n --arg f "$f" --arg c "$(cat "$f")" '{tool_input:{file_path:$f, content:$c}}' \
      | bash .claude/hooks/$h.sh
  done
done
```

Si invocano col **contenuto** e non col solo percorso: gli hook leggono le righe aggiunte dal
payload, e col solo `file_path` escono in silenzio dopo tre righe — un silenzio indistinguibile da
«nessun rilievo».

`palette` avviserà sull'ambra: le cifre nuove sono tutte crediti — pagati, recuperati, bruciati,
minimo — quindi è corretta e frequente. L'unico caso da guardare è il conteggio della banda, che
**non** è denaro e infatti non passa da `Figure`. `copy` guarda i testi italiani, e l'unica cosa
che deve dire è che i numeri delle frasi sanno contare fino a uno.

- [ ] **Passo 19: Il typecheck e i test, prima delle misure**

```bash
npm run typecheck
npm run lint
npm test 2>&1 | grep -E '^ *Test Files |^ *Tests '
```

Il totale è **N+5**: due di `freePlayers`, tre di `topRefunded`. Se è calato rispetto a N, un file
di test non compila e il verde è di **meno prove**, non di prove passate.

- [ ] **Passo 20: Le sei misure che nessun test può fare**

L'app in esecuzione, **sul fissato di questa fase e non sul database di sviluppo**. `run.sh dev` e
`npm run dev` non prendono `--user-data-dir` e aprono `~/.config/Fanta Help (dev)`, dove «Lega di
gennaio» non esiste: ogni misura presa lì sarebbe plausibile e riferita a un altro mondo.

```bash
npm run fixture:riparazione
npm run build
env -u ELECTRON_RUN_AS_NODE node_modules/electron/dist/$(cat node_modules/electron/path.txt) . \
  --user-data-dir="/tmp/fanta-help-riparazione" --remote-debugging-port=9222
```

`--user-data-dir` vuole il percorso **senza** il « (dev)»: il suffisso lo aggiunge il main, e
passandogli la cartella col suffisso l'app apre un database nuovo e vuoto, la Home è vuota, e
sembra che la copia non sia riuscita. Se lo script stampa un percorso diverso, usa quello: la riga
autorevole è quella che stampa lui, non questa.

**Poi porta la finestra dove serve, con i gesti e non con una `INSERT`.** Il fissato lascia
l'annata `closed` con una versione cristallizzata: dal resoconto, «Apri la riparazione di gennaio»
e le tre domande; dalla schermata degli svincoli, svincola due o tre giocatori con ragioni
**diverse** — almeno uno «non è più in Serie A», o l'insieme escluso è vuoto e il punto 1 qui sotto
non prova niente — e poi «Chiudi gli svincoli». Adesso la fase è `bidding`.

Sei letture, dal protocollo DevTools. **Dichiarale prima di farle** se l'utente sta usando l'app:
la finestra è una sola e il DOM non dice chi ha premuto.

1. **La banda.** In fondo alla revisione deve dire tre cose, e la terza è un numero:
   `Riparazione di gennaio · minimo N · M giocatori liberi`. Verifica `M` contro la **definizione**
   e non contro l'occhio: dal contesto della pagina, i giocatori della stagione meno i posseduti
   meno gli esclusi. Se `M` è «svincolati più arrivi» invece che «tutti i liberi in Serie A», il
   filtro è finito sui risultati invece che sull'indice.
   Poi **scegli una squadra** e guarda la quarta: `· <squadra>: svincolati R · recuperati X ·
   bruciati Y`. È l'unico posto dell'applicazione che legge `released`, `refunded` e `sunk` da
   `auction.state`, quindi qui una cifra sbagliata non la prende nessun altro. Verificale contro lo
   stato e non contro la memoria — dal contesto della pagina, la squadra dentro `auction.state` —
   e su **due** squadre con svincoli diversi: tre campi che valgono tutti la stessa cifra
   renderebbero uno scambio fra loro invisibile per costruzione. Su una squadra che non ha
   svincolato nessuno devono comparire lo stesso, a zero. E cambiando squadra le cifre **saltano
   senza animarsi**: è `animate={false}`, perché a muoversi è la domanda e non il denaro.
2. **La provenienza.** Cerca uno degli svincolati: sotto la riga, `svincolato da <squadra> per <cifra>`.
   Cerca un invenduto qualunque: **niente**. E cerca chi hai svincolato come «non è più in Serie A»:
   non deve comparire affatto — nessuna riga, non una riga attenuata. Le tre risposte sono tre casi
   diversi e un test non le distingue.
   `non c’era nel listone precedente` si vede solo dopo il reimport del listone che semina gli
   arrivi: se `arrived` è falso per tutti perché il secondo listone non è ancora entrato, dillo
   invece di dichiarare la riga rotta — è lo stato che il commento di `playerRow` descrive.
3. **Il segnaposto del prezzo.** Scegli un giocatore svincolato e lascia vuota la squadra: il
   segnaposto è il minimo della finestra. Scrivi la squadra che l'aveva: diventa la cifra pagata.
   Scrivi un'altra squadra: torna al minimo. È il pavimento della coppia, ed è l'unica cosa in
   questa schermata che dipende da due scelte insieme.
   Guidando da DevTools, `el.focus()` **prima** di scrivere e un `focusout` emesso a mano: con la
   finestra non a fuoco un `blur()` non fa scattare niente e il modello non riceve il testo — ha già
   finto due bug che non c'erano.
4. **`Ctrl/Cmd+Z`.** Emetti il `keydown` su **uno** dei due fra `document` e `window`, non su tutti
   e due: un evento con `bubbles` emesso su `document` risale a `window`, e il gestore registrato lì
   girerebbe due volte. Il listener di questa vista sta su `window`. Leggi il numero di acquisti
   prima e dopo, non solo dopo.
5. **La tabella irrigidita, e la larghezza che una frase può rompere.** Apri il `⋯` su una riga di
   settembre: due frasi, «Questo acquisto è di prima della riparazione…» e «Gli svincoli sono
   chiusi. Le correzioni…», e i suoi campi prezzo e squadra spenti. Apri il `⋯` su una riga nata
   stasera: una frase sola, e i campi vivi. Poi **misura la colonna del prezzo** con
   `getBoundingClientRect()` prima e dopo aver aperto il menu: deve restare quella di prima. Una
   frase lunga dentro una cella stretta non si accorcia, allarga — ed è il modo in cui questa
   modifica romperebbe la tabella senza che niente fallisca.
6. **Il gesto 9 e i due che sblocca.** Prima di premerlo: «Cristallizza il resoconto» è **spento** e
   accanto c'è «Chiudi la riparazione prima di cristallizzare la versione 2.» Premi «Chiudi la
   riparazione», leggi la conferma, conferma. Dopo: l'intestazione dice «riparazione chiusa», la
   banda è sparita, il titolo del pannello è tornato «Aggiungi un acquisto», e «Cristallizza» è
   acceso. Cristallizza, e guarda il resoconto — che è il gesto 10 e il gesto 11 insieme:
   - il **selettore di versione** mostra per la prima volta due righe (`versions.length > 1`, un
     ramo che nessun dato vero aveva mai reso), la più recente per prima, ognuna con la sua data e
     la sua impronta corta; il piede dice «creerà la versione 3»;
   - in cima, la **quarta statistica** «più crediti recuperati»;
   - per ogni squadra che ha svincolato, tre numeri invece di due, e **i tre sommano al budget** —
     verificalo su una squadra, a mano;
   - sotto la sua rosa, il blocco «svincolati a gennaio» con il marchio solo su chi non è più in
     Serie A;
   - e passando dalla versione 2 alla 1, solo le cifre cambiate si muovono, perché `Figure` con
     `money` anima 200ms e quelle ferme restano ferme.

Scrivi i numeri misurati accanto alle righe che li reggono, come fa il resto della repo: una misura
giusta invecchia, e senza «da cosa dipende» il prossimo lettore non sa quando è scaduta.

- [ ] **Passo 21: `docs/01` — le due entità, il DDL, quindici invarianti, e una frase diventata falsa**

**Il §4 è una decisione di questo task.** La tabella del §15 della spec elenca `docs/01` §3, §5 e
§7 e **non** il §4, che è la sezione dello schema: lasciarlo com'è vorrebbe dire un documento che
descrive per esteso ogni tabella del database tranne le due che questa fase aggiunge, e una colonna
di `player` che non esiste. È l'affermazione di completezza applicata a una sezione intera. Il §4 si
aggiorna, e questa riga dice che è una scelta e non una svista della spec.

**Il §3**, dopo la voce `**Purchase**` dell'elenco delle entità:

```markdown
**RepairWindow** — l'asta di riparazione di gennaio, come riga figlia dell'annata: la fase in cui si trova, da quale stato è stata aperta, la puntata minima della riparazione e le due politiche di rimborso. Ce n'è **al più una per annata** (invariante 21), e la sua riga **non sparisce** quando la riparazione finisce: la fase diventa `done` e resta lì, che è ciò che rende il resoconto di gennaio rileggibile. Non è un sesto valore di `league.status`: la finestra vive dentro `review`, che è già scrivibile, e allargare il CHECK di quella colonna avrebbe voluto dire un rebuild di tabella — misurato, `DROP TABLE league` con sette tabelle svuotate in cascata e `migrate: ok` in uscita.

**PlayerRelease** — uno svincolo, con **congelato dentro** tutto quello che serve a disfarlo: uuid, sequenza, prezzo, data d'acquisto, ruolo di slot e la ragione confermata. Non è una `purchase` con una data di fine: la riga `purchase` viene cancellata per davvero, perché l'indice unico su `(league_id, player_id)` è quello che rende il riacquisto possibile. È anche il motivo per cui i sei campi sono copiati e non riletti: `player.role_classic` lo riscrive il listone di gennaio, `player.delisted_at` si azzera al reimport successivo, e uno svincolo riletto a marzo direbbe che si è liberato uno slot diverso da quello che si è liberato.
```

E alla voce `**Player**`, in coda al capoverso esistente:

```markdown
`arrived_at` è la data d'ingresso nel listone della stagione — `0` per tutte le righe che c'erano prima della `0005`, più alta per chi arriva con un listone successivo. È la sola cosa che distingue la popolazione «nuovo a gennaio», e **non sta nell'oggetto `columns` dei due import**, che è insieme i valori da inserire e il `set` dell'upsert: messa lì si riscriverebbe a ogni reimport e «nuovo» diventerebbe «tutti».
```

**Il §4.** Nella sottosezione `### Dati di riferimento`, dentro `CREATE TABLE player`, subito dopo
la riga di `delisted_at` e prima di `UNIQUE (season_id, source_id)`:

```sql
  arrived_at           INTEGER NOT NULL DEFAULT 0,   -- entrato con un listone successivo
```

Nella sottosezione `### Dati utente`, dopo i tre indici di `purchase` e prima di
`CREATE TABLE auction_log`:

```sql
CREATE TABLE repair_window (
  id                       INTEGER PRIMARY KEY,
  uuid                     TEXT NOT NULL UNIQUE,
  league_id                INTEGER NOT NULL REFERENCES league(id) ON DELETE CASCADE,
  phase                    TEXT NOT NULL DEFAULT 'release'
                             CHECK (phase IN ('release','bidding','done')),
  opened_from              TEXT NOT NULL CHECK (opened_from IN ('closed','review')),
  base_version             INTEGER NOT NULL,
  base_sequence            INTEGER NOT NULL,
  min_bid                  INTEGER NOT NULL CHECK (min_bid >= 1),
  refund_still_in_serie_a  TEXT NOT NULL CHECK (refund_still_in_serie_a IN ('all','half')),
  refund_gone_from_serie_a TEXT NOT NULL CHECK (refund_gone_from_serie_a IN ('all','half')),
  opened_at                INTEGER NOT NULL,
  releases_closed_at       INTEGER,
  closed_at                INTEGER,
  CHECK (
       (phase = 'release' AND releases_closed_at IS NULL     AND closed_at IS NULL)
    OR (phase = 'bidding' AND releases_closed_at IS NOT NULL AND closed_at IS NULL)
    OR (phase = 'done'    AND releases_closed_at IS NOT NULL AND closed_at IS NOT NULL)
  )
);

-- un'annata ha al più una finestra: invariante 21
CREATE UNIQUE INDEX idx_repair_league ON repair_window (league_id);

CREATE TABLE player_release (
  id            INTEGER PRIMARY KEY,
  uuid          TEXT NOT NULL UNIQUE,
  window_id     INTEGER NOT NULL REFERENCES repair_window(id) ON DELETE CASCADE,
  fanta_team_id INTEGER NOT NULL REFERENCES fanta_team(id) ON DELETE CASCADE,
  player_id     INTEGER NOT NULL REFERENCES player(id),
  purchase_uuid TEXT NOT NULL,
  price_paid    INTEGER NOT NULL CHECK (price_paid >= 0),
  refund        INTEGER NOT NULL CHECK (refund >= 0 AND refund <= price_paid),
  slot_role     TEXT NOT NULL CHECK (slot_role IN ('P','D','C','A')),
  reason        TEXT NOT NULL CHECK (reason IN ('still_in_serie_a','gone_from_serie_a')),
  sequence      INTEGER NOT NULL,
  bought_at     INTEGER NOT NULL,
  created_at    INTEGER NOT NULL
);

-- un giocatore si svincola al più una volta per finestra: invariante 26
CREATE UNIQUE INDEX idx_release_player ON player_release (window_id, player_id);
CREATE INDEX idx_release_team ON player_release (fanta_team_id);
```

**Prima di scriverlo, riapri lo schema Drizzle e confrontalo colonna per colonna.** Questo blocco
descrive quello che la `0005` ha applicato davvero, non quello che ci si ricorda:

```bash
grep -n "repairWindow\|playerRelease" -A 30 src/main/db/schema.ts | head -80
grep -c CONSTRAINT drizzle/0005_repair_window.sql
```

Il secondo comando deve dire **10**, che è il numero di CHECK del blocco qui sopra contando i due
`CHECK` di colonna di `repair_window` (`phase`, `opened_from`, `min_bid`, e i due dei rimborsi), il
`CHECK` di riga che lega fase e timbri, e i quattro di `player_release` (`price_paid`, `refund`,
`slot_role`, `reason`). Se dice un altro numero, ha ragione il file `.sql` e va corretto questo
documento.

Poi, sotto il blocco, accanto alla sottosezione `### Due trappole nello schema`:

```markdown
**I primi due CHECK che legano due colonne della stessa riga.** Prima della `0005` ogni CHECK dello schema ne guardava una sola. L'ultimo di `repair_window` lega fase e timbri, e `player_release.refund <= price_paid` vieta di inventare crediti. Sono immediati e non differibili: fase e timbro devono viaggiare nello **stesso** `UPDATE`, o la transazione muore a metà. E il secondo è una rete, non la regola — la regola è `refundOf`, e un rifiuto che passasse dal CHECK arriverebbe al renderer come `UNKNOWN`.
```

**Il §5**, dopo l'invariante 20:

```markdown
21. Un'annata ha **al più una finestra di riparazione**, e una finestra appartiene a un'annata sola. *(indice unico `idx_repair_league`, più la guardia gemella in `repair.open`)*
22. La finestra si apre solo su un'annata con **almeno una versione cristallizzata**, e solo da `closed` o `review`; aprendola da `closed` la riporta in `review` nella stessa transazione, riusando la scrittura di `snapshot.reopen`.
23. Le fasi vanno **solo avanti**: `release → bidding → done`. Lo dicono `REPAIR_TRANSITIONS` e `canRepairStep` in `domain.ts`, gemelle di `LEAGUE_TRANSITIONS`; la coerenza fra fase e timbri la ridice il CHECK, che però non vede la riga di prima.
24. Una finestra **si annulla solo in fase `release` e con zero svincoli**, e allora rimette lo stato da cui era stata aperta. Funziona perché in `release` non si scrive nient'altro: con zero svincoli l'annata è identica all'istante dell'apertura.
25. **In fase `release` non si compra e non si corregge. In fase `bidding` non si svincola**, `purchase.delete` resta rifiutato, e `purchase.update` vale solo su un acquisto nato dentro la finestra. Una finestra `done` non vieta niente.
26. Uno svincolo cancella la riga `purchase` e ne **congela** prezzo, ruolo di slot, sequenza, uuid, data d'acquisto e ragione, in una transazione sola. Un giocatore si svincola al più una volta per finestra.
27. **Il rimborso lo calcola il servizio** con la politica in vigore, non lo porta la richiesta, e non si ricalcola mai. Le due politiche e il minimo si cambiano solo finché non c'è nessuno svincolo **e** la fase è `release`.
28. I crediti residui di una rosa hanno **una sola implementazione**, `creditsOf`, ed è `budget − spesi − bruciati`. `snapshotReport` scala il residuo un acquisto e uno svincolo per volta, e `planTotals` risponde a un'altra domanda: entrambi lo dicono nel proprio docblock.
29. **Nella finestra si compra chi è in Serie A a gennaio e non è di nessuno.** «In Serie A» è la **ragione confermata** dove esiste, e `player.delisted_at IS NULL` altrove: la conferma vince in tutti e due i versi. La parte pura è `inSerieAInRepair` in `domain.ts`.
30. Il pavimento del prezzo ha **una sola implementazione**, `bidBounds`, e dipende dalla **coppia** (giocatore × squadra): chi svincola paga la cifra intera per riprendersi il suo, chiunque altro il minimo della finestra.
31. In fase `bidding` le invarianti di merito **tornano bloccanti**, e la severità la calcola il main una volta sola e la spedisce dentro `auction.state`.
32. `snapshot.create` è **rifiutato finché la finestra non è `done`**.
33. L'impronta di uno snapshot copre **anche gli svincoli**, e un'annata senza finestra produce l'impronta di prima **carattere per carattere**: la quarta chiave è omessa, non messa a `null`.
34. Il prezzo pagato per un giocatore in un'annata **non si perde quando lo si svincola**: la storia dei prezzi legge acquisti **∪** svincoli.
35. In fase `bidding` `auction.undo` è ammesso, e toglie **solo** l'ultimo acquisto nato dentro la finestra — cercato sulla `sequence` maggiore di `base_sequence`, non sul tempo. Fuori dalla finestra resta rifiutato com'è oggi.
```

E in coda alla sezione:

```markdown
**La 29 è una correzione, non un'aggiunta.** Prima di lei l'unica cosa che decideva chi si può comprare era `delisted_at`, e su quello la conferma dell'utente avrebbe spostato i **crediti** e non la **disponibilità**. Il divieto che presupponeva non esisteva affatto: misurato il 5 settembre 2026 sul database di sviluppo, un giocatore marcato `delisted_at` è stato comprato il giorno dopo, perché `assign` non filtrava quella colonna da nessuna parte — mentre due commenti del confine dichiaravano il contrario.

**La 28 e la 30 sono la stessa forma di regola, e per lo stesso motivo.** Sono aritmetica su crediti e slot, quindi funzioni pure in `domain.ts` provate con Vitest, chiamate dal servizio dentro la transazione e dal pannello per spegnere il bottone. Il §12 del documento 2 lo dice al negativo: senza il minimo della finestra spedito dentro `auction.state`, la board stamperebbe una puntata massima che il servizio rifiuta.
```

**Il §7**, la frase sull'impronta:

```bash
python3 - <<'PY'
import io
p = 'docs/01-scope-e-modello-dati.md'
s = io.open(p, encoding='utf-8').read()
vecchio = "**`contentHash` copre solo `league`, `teams` e `purchases`**, non i metadati di produzione."
nuovo = ("**`contentHash` copre `league`, `teams`, `purchases` e — da gennaio — `repair`**, non i metadati "
         "di produzione. La quarta chiave è **omessa** e non messa a `null` per un'annata senza riparazione, "
         "così un file di settembre produce l'impronta di prima carattere per carattere; una finestra con "
         "zero svincoli scrive invece `releases: []`, che è un'impronta diversa e un caso legittimo. "
         "`formatVersion` sale a **2** per questa aggiunta, contro la regola generale, e il motivo è che "
         "`snapshotFile` non è `.strict()`: senza il salto un'app vecchia accetterebbe un file di gennaio, "
         "ne butterebbe via `repair` in silenzio e gli riappiccicherebbe accanto l'impronta originale, che "
         "a quel punto non descrive più il suo contenuto.")
assert s.count(vecchio) == 1, s.count(vecchio)
io.open(p, 'w', encoding='utf-8').write(s.replace(vecchio, nuovo))
PY
```

Lo stesso commento vive anche in `src/shared/snapshot.ts` e cita il documento alla lettera. Se il
task della quarta chiave non l'ha già riscritto, riscrivilo qui: una frase falsa in un documento
**e** in un commento è la trappola dell'affermazione di completezza, contata due volte.

```bash
grep -rn 'copre solo' src/shared/snapshot.ts docs/01-scope-e-modello-dati.md
```

Deve tacere. E se tace perché il pattern è sbagliato invece che per assenza, **apri i due punti e
guardali**: il silenzio di un `grep` non prova un'assenza.

- [ ] **Passo 22: `docs/02` — la mappa, due schermate, i casi limite, gli stati vuoti**

Prima la mappa del §3, dentro il blocco della Lega:

```bash
python3 - <<'PY'
import io
p = 'docs/02-flussi-e-schermate.md'
s = io.open(p, encoding='utf-8').read()
vecchio = " ├─ Revisione         (a asta finita: correzione libera, poi cristallizzazione)\n"
nuovo = (" ├─ Revisione         (a asta finita: correzione libera, poi cristallizzazione)\n"
         " ├─ Riparazione       (solo mentre l'annata ne ha una: svincoli, poi asta di riparazione)\n")
assert s.count(vecchio) == 1, s.count(vecchio)
io.open(p, 'w', encoding='utf-8').write(s.replace(vecchio, nuovo))
PY
grep -n 'path="/lega/:id' src/renderer/src/App.tsx
grep -n 'riparazione' src/renderer/src/components/AppShell.tsx
```

Le due righe dopo il `python3` sono il controllo, ed è il codice a vincere: la voce «Riparazione»
compare nella barra laterale **solo mentre l'annata ha una finestra**, in tutte e tre le fasi, e la
riga della mappa lo dice invece di promettere una stanza che la maggior parte delle annate non ha.
Se `App.tsx` non registra `/lega/:id/riparazione`, correggi la mappa e segnalalo.

Poi il §4.10, in coda, la sola cosa che cambia della revisione:

```markdown
**Durante la riparazione la tabella si irrigidisce, e in due modi diversi.** Nessuna riga si **toglie**, in nessuna delle due fasi: dentro la finestra un acquisto si toglie svincolando, non cancellando — se `purchase.delete` restasse aperto restituirebbe il 100% dei crediti senza lasciare traccia, cioè due clic per aggirare la politica «metà». E si **corregge** solo quello che è nato dentro la finestra: gli acquisti di settembre aspettano la fine della riparazione, perché correggerne il prezzo mentre qualcuno se lo ricompra vorrebbe dire spostare il pavimento sotto un'asta in corso. Sono due rifiuti e non uno, e la tabella li dice in due posti diversi: il menu della riga porta la frase al posto del bottone, i campi delle righe vecchie sono spenti con la ragione sotto. **Il piede intanto porta un bottone in più**, «Chiudi la riparazione», e «Cristallizza il resoconto» resta spento finché non è stato premuto.
```

Poi il §4.11, in coda alla riga sui numeri che si guardano sempre:

```markdown
**Il resoconto di gennaio dice una cosa in più, e la dice in tre posti.** Ogni squadra ha **tre** numeri invece di due — «spesi 415 · bruciati 23 · in mano 62» — e i tre sommano al budget: il bruciato è quello che lo svincolo si è mangiato, cioè la differenza fra quanto era stato pagato e quanto è tornato indietro. I crediti **recuperati** non sono un quarto numero in fila: non sono un addendo del budget, sono la parte della spesa che si annulla, e stanno nel blocco «svincolati a gennaio» sotto la rosa, accanto al nome, alla cifra pagata e alla ragione. In cima compare una quarta statistica che negli altri resoconti non esiste, «più crediti recuperati» — e non esiste nemmeno qui se nessuno ha svincolato nessuno, che il §4.15 dichiara legittimo.
```

Poi la sezione nuova, dopo il §4.14 e prima del `---` che apre il §5:

```markdown
### 4.15 Riparazione di gennaio

Una sola per annata, e **in due tempi**: prima tutti svincolano, poi si compra. Il confine fra i due è un gesto esplicito, «Chiudi gli svincoli», e non un momento che l'app deduce.

Si apre dal resoconto, accanto a «Riapri per modifiche», e solo su un'annata che ha almeno una versione cristallizzata: la riparazione nasce **da** un resoconto, e alla fine ne produce un secondo. Il dialogo fa tre domande — quanto torna indietro a chi resta in Serie A, quanto a chi non c'è più, e la puntata minima della riparazione — e sotto ogni coppia mostra l'esempio **sul prezzo più alto pagato nell'annata**, perché su un'asta dove tutti hanno pagato 1 «metà di 1 fa 1» non mostra niente.

**Prima il listone.** Il listone di gennaio si importa **prima** di aprire qualunque finestra, e non è una preferenza d'ordine: l'invariante 17 blocca l'import quando una lega **di quella stagione** è in `auction` o in `review`, e aprire una finestra porta l'annata in `review`. Aperta la prima, l'import è chiuso per tutte le annate della stessa stagione.

**Gli svincoli.** Ogni rosa, ogni riga col prezzo pagato e quanto tornerebbe indietro — calcolato dal main con la stessa funzione che poi scriverà, così la cifra letta prima di confermare è quella scritta. Chi il listone di gennaio non ce l'ha più porta il marchio «non è più in Serie A» e nasce con quella ragione già scelta; su ogni riga la ragione è un commutatore a due voci che si oppongono, «resta in Serie A» e «non è più in Serie A», perché **confermare comprende dire di no**. L'intestazione di squadra mette l'etichetta prima della cifra, come il resoconto: «Gambe Grosse · svincolati 3 · recuperati 24 · in mano 62», e con zero svincoli mostra gli stessi campi con lo zero scritto. «Annulla» su una riga rimette l'acquisto com'era — stesso uuid, stesso prezzo, stessa sequenza — e vale solo finché gli svincoli sono aperti.

Finché nessuno ha svincolato niente, «Cambia le regole» riapre il dialogo e «Annulla la riparazione» rimette l'annata dov'era. Al primo svincolo spariscono tutti e due, e il servizio rifiuta comunque.

**L'asta.** Non è una schermata nuova: è la revisione, con lo stesso pannello d'assegnazione e una banda in cima — `Riparazione di gennaio · minimo 1 · 34 giocatori liberi`. Quel conteggio è la sola definizione della popolazione comprabile che si veda, quindi la banda deve dire **quale** insieme conta: chiunque sia in Serie A a gennaio e non sia di nessuno — gli svincolati di stasera, chi era rimasto invenduto ad agosto, e chi nel listone di gennaio c'è e in quello di prima non c'era. Non «svincolati più arrivi», che è un insieme più piccolo.

Ogni riga dei risultati porta la sua provenienza: «svincolato da Gambe Grosse per 47», «non c’era nel listone precedente», e niente per chi era rimasto libero, che è la maggioranza. La cifra sulla riga è **informazione, non il pavimento**: il pavimento dipende dalla coppia — solo la squadra che l'aveva paga la cifra intera per riprenderselo — e la squadra si sceglie dopo, quindi compare come segnaposto del campo prezzo appena la squadra è scelta. Chi non è in Serie A a gennaio non compare affatto.

`Ctrl/Cmd+Z` funziona, e **solo sugli acquisti nati nella finestra**: quelli di settembre non si annullano, si correggono quando la riparazione è chiusa.

**La chiusura.** «Chiudi la riparazione», nel piede della revisione, riporta l'annata a essere una revisione normale — adesso si sistemano le sviste di settembre — e sblocca «Cristallizza», che fino a quel momento è spento e dice perché. Chiede conferma in due clic e non con una finestra in mezzo allo schermo, come «Chiudi l'asta»: è l'altra porta che non si riapre.
```

Le righe nuove dei casi limite del §7, in coda alla tabella:

```markdown
| Riparazione aperta su un'annata senza resoconto | Bloccata | "Cristallizza il resoconto prima di aprire la riparazione." |
| Seconda riparazione sulla stessa annata | Bloccata | "Questa annata ha già avuto la sua riparazione." |
| Annullare la riparazione con degli svincoli fatti | Bloccata | "Ci sono già 3 svincoli: la riparazione non si annulla più." · al singolare "C’è già 1 svincolo: …" |
| Cambiare le regole dopo il primo svincolo | Bloccata | "C’è già 1 svincolo: le regole non si cambiano più." |
| Stesso giocatore svincolato due volte | Bloccata | "È già svincolato." |
| Svincolare a svincoli chiusi | Bloccata | "Gli svincoli sono chiusi: adesso si compra." |
| Comprare mentre gli svincoli sono aperti | Bloccato, e il pannello non c'è affatto | "Gli svincoli sono ancora aperti: chiudili prima di comprare." |
| Riprendersi il proprio svincolato sotto la cifra pagata | Bloccata | "Gambe Grosse lo aveva pagato 47 crediti: per riprenderlo serve la stessa cifra" |
| Comprare chi non è più in Serie A | Bloccato, e non compare nemmeno nei risultati | "Non è più in Serie A: durante la riparazione non si compra." |
| Togliere un acquisto durante la riparazione | Bloccato, con la via che esiste | in `release`: "Mentre gli svincoli sono aperti un acquisto si toglie svincolando, non cancellando." · in `bidding`: "Durante la riparazione un acquisto non si cancella. Se è stato fatto nella riparazione si può correggere; gli altri, a riparazione chiusa." |
| Correggere un acquisto di settembre durante la riparazione | Bloccata | "Questo acquisto è di prima della riparazione: si corregge quando la riparazione è chiusa." |
| Cristallizzare a riparazione aperta | Bloccata, e il bottone è spento con la ragione accanto | "Chiudi la riparazione prima di cristallizzare la versione 2." |
| Import del listone con un'altra annata della stessa stagione in riparazione | Bloccato, e nomina una lega che può non essere quella | "Fanta fotta è in revisione su questa stagione. Aggiorna il listone quando il resoconto è cristallizzato." |
```

L'ultima riga è scomoda e va scritta lo stesso: il rifiuto nomina **una lega qualsiasi** della
stagione, non quella che stai riparando, perché il filtro è per stagione e non per lega. È la
ragione per cui il listone si importa prima di aprire qualunque finestra.

E gli stati vuoti del §8, due righe in coda alla tabella:

```markdown
| Svincoli, nessuno fuori dal listone e nessuno svincolato a mano | "Nessun giocatore in rosa è fuori dal listone. Se il listone di gennaio non è ancora importato, annulla la riparazione, importalo e riaprila." |
| Svincoli, nessuno fuori dal listone ma qualche svincolo già fatto | "Nessun giocatore in rosa è fuori dal listone. Il listone di gennaio si importa prima di aprire la riparazione, e adesso la finestra non si annulla più." |
```

Due righe e non una perché le due condizioni sono indipendenti: la proposta del listone può essere
vuota mentre degli svincoli a mano esistono già, e il consiglio della prima — annulla e riapri —
nella seconda sarebbe un invito a un gesto che non c'è più.

- [ ] **Passo 23: `docs/03` — nove canali, e un numero che si conta**

L'elenco (`docs/03-architettura.md:281-302`), in coda al gruppo `snapshot.*` e prima di `update.*`:

```
repair.open             repair.get              repair.update           repair.cancel
repair.board            repair.release          repair.undoRelease      repair.closeReleases
repair.close
```

Il numero sta alla riga **275** («63, raggruppati per prefisso») e passa a **72**. Non contarlo a
mano e non contarlo col `grep` che quella riga cita: il numero autorevole è l'espressione che usa
`coverage.test.ts`.

```bash
npx tsx -e "import {contracts} from './src/shared/contracts'; console.log(Object.keys(contracts).length)"
```

`npx tsx` e non `node --experimental-strip-types`: `contracts.ts` importa `./snapshot` e `./domain`
**senza estensione**, che il caricatore ESM di Node non risolve, e il fallimento in mezzo a un `||`
si legge come un conteggio riuscito.

Poi il verso che il conteggio da solo non copre — due errori opposti si annullano, e il numero è il
modo peggiore di accorgersene:

```bash
npx tsx -e "
import {contracts} from './src/shared/contracts'
import {readFileSync} from 'node:fs'
const doc = new Set(readFileSync('docs/03-architettura.md','utf8')
  .split('### I canali')[1].split('\`\`\`')[1].split(/\s+/).filter(Boolean))
const code = new Set(Object.keys(contracts))
console.log('nel documento e non nel codice:', [...doc].filter(c => !code.has(c)))
console.log('nel codice e non nel documento:', [...code].filter(c => !doc.has(c)))
"
```

Le due liste devono essere **vuote**. Provalo piantando un nome inventato nel blocco del documento:
se l'harness non parla, non è l'elenco a essere giusto — è l'harness. Poi togli il nome inventato e
rilancia.

Infine il capoverso, dopo quello sugli otto canali della lega multi-annata:

```markdown
**I nove canali della riparazione sono quattro coppie e una lettura.** `repair.open`/`repair.cancel` e `repair.release`/`repair.undoRelease` sono gesti rifattibili, e lo sono per la stessa ragione dei confronti: si sbaglia a scriverli, non a leggerli. `repair.closeReleases` e `repair.close` invece **non hanno inverso**, ed è la risposta 7 fatta canale — le fasi vanno solo avanti, come gli stati della lega. `repair.update` cambia le regole finché nessuno ha svincolato niente, e `repair.get`/`repair.board` leggono. Quattro canali esistenti cambiano forma: `auction.state` porta il minimo della finestra, la severità e la finestra stessa con i suoi svincoli; `auction.undo` smette di pretendere un'asta aperta e accetta anche una revisione con una finestra in `bidding`; `league.list` porta la fase della riparazione, perché lo stato è davvero `review` e la parola «in revisione» da sola direbbe una cosa vera e inutile; `snapshot.report` porta per squadra i crediti recuperati e bruciati.
```

- [ ] **Passo 24: `docs/05` — la Fase 10 come è andata davvero**

I cinque ostacoli erano previsioni fatte prima di guardare. Due sono caduti, tre erano veri e più
grandi di così, e tre che nell'elenco non c'erano sono i più costosi. Sostituisci la sezione
`### Cinque ostacoli che la fase eredita` — dal suo titolo fino al `---` che la chiude, cioè
compresa la riga «Il ragionamento completo su questi cinque sta nel §7 di …» — con:

```markdown
### I cinque ostacoli, come sono risultati

Erano previsioni scritte il 5 settembre 2026, prima di aprire il codice. Verificate una per una durante la progettazione dell'8 settembre: **due si sono smontati, tre erano veri e più grandi di come erano scritti**, e ne sono usciti **tre che nell'elenco non c'erano** e che sono costati di più.

| Ostacolo previsto | Come è andata |
|---|---|
| Un giocatore non può essere comprato due volte | **Vero, e va bene così.** `idx_purchase_player` resta, e lo svincolo cancella la riga `purchase` per davvero — che è la ragione scritta accanto all'indice fin dal primo giorno: «un soft delete romperebbe questo indice e il giocatore annullato non sarebbe più riacquistabile». Il problema non era il vincolo, era l'**ordine** delle due scritture |
| `delisted_at` non distingue i due casi | **Vero, e peggio.** Non è solo che non distingue: **si azzera da solo** a ogni reimport, perché sta nell'oggetto `columns` che è insieme i valori e il `set` dell'upsert, in due file. La memoria della ragione vive in `player_release.reason`, congelata e mai riletta |
| I crediti residui non sono una colonna | **Vero, e il conto è toccato in sei punti, non in uno.** Tre scrivono la sottrazione, uno la scala a rate, e due ne consumano il risultato senza sottrarre. Il conteggio è cresciuto tre volte durante la progettazione: uno, poi tre, poi sei |
| L'invariante 16 congela le regole | **Smontato**, ed era già scritta la via d'uscita: le regole della riparazione stanno sulla **finestra** e non su `league`, quindi l'invariante resta vera parola per parola. `min_bid` della finestra non è `league.min_bid`, che viaggia dentro lo snapshot e non può cambiare senza rendere illegali gli acquisti di settembre |
| Il precedente di `delisted` che decide | **Smontato, e non era il punto.** Il divieto che quel precedente sembrava anticipare — «nessuno può comprare un delistato» — **non esisteva affatto**: misurato, un giocatore marcato è stato comprato il giorno dopo, e due commenti del confine dichiaravano il contrario. Va scritto da zero, ed è l'invariante 29 |

### I tre che nessuno aveva previsto

| Ostacolo | Dove |
|---|---|
| L'invariante 17 filtra per **stagione** e non per lega | Basta un'altra annata della stessa stagione in `auction` o `review` per rifiutare l'import a tutte, nominando una lega che non c'entra. Da qui l'ordine dei gesti: **il listone di gennaio si importa una volta sola, prima di aprire qualunque finestra** |
| La storia dei prezzi legge la tabella `purchase` **viva** | Cancellando la riga, il prezzo di settembre di ogni svincolato sparisce dallo storico pluriennale che la Fase 9 aveva appena costruito: numeri plausibili, niente che fallisca, e un errore di fattore quindici sulla cifra che guida le puntate. La query diventa acquisti ∪ svincoli — invariante 34 |
| Un sesto stato di `league` sarebbe stato una migrazione distruttiva | La migrazione che allarga il CHECK di `league_status` fa `DROP TABLE league` dentro una transazione dove `PRAGMA foreign_keys = OFF` è un no-op, svuota sette tabelle in cascata e stampa `migrate: ok`, uscita 0. È la stessa trappola che aveva fatto scartare lo split della Fase 9, ritrovata su un'altra colonna |

Il ragionamento completo sta in `docs/superpowers/specs/2026-09-08-asta-di-riparazione-design.md`; il piano che l'ha eseguito, in `docs/superpowers/plans/`.
```

E la riga sullo stato del progetto, nel §4, che diceva «Resta **una fase prevista e non ancora
iniziata**, la 10 qui sopra»: la Fase 10 è fatta, e non resta nessuna fase prevista. Nella tabella
dei documenti in fondo, la riga del documento 1 dice «20 invarianti»: sono **35**.

```bash
grep -n 'una fase prevista e non ancora iniziata\|20 invarianti' docs/05-roadmap-claude-code.md
```

Deve rispondere due righe prima e **nessuna** dopo.

- [ ] **Passo 25: `docs/06` — provare un servizio che ha una finestra e tre fasi**

In coda al §5, dopo il capoverso che finisce con «la strada pulita è uno script separato eseguito
sotto Electron, non Vitest. Va tenuto fuori dal ciclo veloce dei test, che deve restare istantaneo
per essere usato.»:

```markdown
### Un servizio con una finestra e tre fasi

`repair.ts` è il primo servizio di questa repo il cui rifiuto dipende da **dove si trova una riga di stato** e non dai soli argomenti della chiamata: la stessa `repair.release` riesce in fase `release` e risponde `REPAIR_RELEASES_CLOSED` in `bidding`. Cambia il modo di provarlo, in quattro punti.

**Il fissato viene prima del gesto.** Non basta una lega: serve un'annata con una versione cristallizzata (o l'invariante 22 non lascia aprire niente), rose piene, e **prezzi a due e tre cifre tutti diversi fra loro** — con ogni prezzo a 1 l'arrotondamento di «metà» non è osservabile, e con ogni valore a zero non lo è la larghezza delle colonne. È la trappola del fissato in cui ogni valore è zero, applicata due volte. Lo semina `npm run fixture:riparazione`, che scrive una copia di `userData` e stampa la riga di lancio: `run.sh dev` non la vede, perché non prende `--user-data-dir`.

**Ogni prova va eseguita nei due versi, e il verso che conta è quello rotto.** Un harness che stampa i numeri giusti li stamperebbe identici col codice rotto: l'invariante 34 si prova **togliendo** la union da `readSeriesPurchases` e guardando sparire il prezzo dell'annata, non guardandolo comparire.

**Le fasi si attraversano una volta sola.** `release → bidding → done` va solo avanti, come `league.status`: un harness che porta la finestra in `bidding` per guardarla non la riporta indietro. Si lavora su una copia di `userData` — tutti e tre i file, `.db`, `-wal` e `-shm`, o `node:sqlite` risponde `database disk image is malformed` — e la copia va messa in `<dir> (dev)`, perché il main fa `app.setPath('userData', … + ' (dev)')`.

**E `repair.ts` dichiara cosa legge da `ctx` prima di essere provato.** Un servizio chiamato con un contesto finto non fallisce dicendo «mi manca il contesto»: la funzione che non c'è lancia, il servizio converte l'eccezione nel proprio rifiuto, e il messaggio parla d'altro. `repair.ts` legge `ctx.db` e `ctx.instance.uuid`, e nient'altro.
```

- [ ] **Passo 26: `CLAUDE.md` — tre righe che nessuno ha ancora pagato due volte**

In coda alla tabella delle trappole. **Conta prima e dopo**, invece di crederci:

```bash
awk '/^\| Trappola \| Cosa fare \|/,0' CLAUDE.md | tail -n +3 | grep -c '^| '
```

Misurato l'8 settembre 2026 su `main` a `24fc400`: **102**. Nessun altro task di questa fase tocca
`CLAUDE.md`, quindi qui deve rispondere ancora 102 prima e **105** dopo. Se prima dice un altro
numero, prendi quello e verifica che dopo sia quello più tre.

```markdown
| L'oggetto `columns` di un upsert, letto dai due lati | In `listone-import.ts` e `dataset-import.ts` quell'oggetto è **insieme** i valori da inserire e il `set` dell'`onConflictDoUpdate`, e le due letture si sbagliano in direzioni opposte. Dentro: `delisted_at: null` ci sta, ed è il motivo per cui la marcatura si azzera da sola a ogni reimport — misurato, un reimport identico della 2026-27 riporta a `null` tutti e ventiquattro i delistati. Fuori: tenere `arrived_at` nei soli `values` lascia indietro i **rientrati**, che per definizione prendono il ramo del `DO UPDATE` e conservano lo zero della migrazione, quindi non risultano mai «nuovi» mentre l'anteprima li elenca. La forma giusta è nei `values` **più un ciclo a parte** sui rientrati, simmetrico a quello che marca chi esce — e la definizione dell'insieme va scritta in tutti e due i posti, o le due prove tornano a divergere al primo che ne cambia una sola |
| `INTEGER PRIMARY KEY` in SQLite non fa rispettare il `NOT NULL` | È un alias del rowid: la colonna omessa viene **auto-assegnata**, quindi `team_id integer PRIMARY KEY NOT NULL` accetta un insert che non la nomina. E la chiave esterna non salva, perché il rowid inventato è quasi sempre un id che esiste davvero. Una riga figlia che deve avere un genitore vuole un `id` autoincrementale **più** la colonna del genitore `NOT NULL` con il suo indice, non la chiave esterna promossa a chiave primaria |
| Un canale dichiarato, registrato, implementato e mai chiamato | `repair.close` è arrivato a fine fase con il servizio scritto e nessuna riga del renderer che lo invocasse, e il difetto non si vede da nessuna delle due parti: `coverage.test.ts` confronta i contratti con gli **handler**, non con i chiamanti, quindi era verde; e il task che disegnava il bottone spento a valle («Cristallizza», con accanto «Chiudi la riparazione prima di…») aveva scritto la porta chiusa e non la chiave. Il conto si fa dal lato del renderer — `grep -o "call('[a-z]*\.[a-zA-Z]*'" -r src/renderer/src \| sed "s/.*call('//;s/'//" \| sort -u` contro `Object.keys(contracts)` — **e la lista che ne esce è corta di cinque, misurato**: `update.check`, `update.download` e `update.install` passano da una variabile (`UpdatesSection.tsx:57`), `snapshot.exportJson` e `snapshot.exportXlsx` da un ternario dentro la `call` (`ReportView.tsx:189`). Quindi è una lista di **sospetti**, non di morti, e ognuno si apre prima di crederci; la differenza la dice la spec, dove un canale nella tabella dei gesti **deve** avere un gesto che lo chiama |
```

Poi l'hook che guarda quella tabella, provato **nei due versi** — su un file che viola e su uno che
no, perché un fissato che non viola dà lo stesso silenzio di una guardia rotta:

```bash
jq -n --arg f CLAUDE.md --arg c "$(cat CLAUDE.md)" '{tool_input:{file_path:$f, content:$c}}' \
  | bash .claude/hooks/tabella.sh
```

- [ ] **Passo 27: L'ultimo giro, e il commit**

```bash
npm run typecheck
npm run lint
npm test 2>&1 | grep -E '^ *Test Files |^ *Tests '
git status --porcelain
```

Il totale dei test è **N+5**, con N quello del Passo 1. Se è calato, un file di test non compila e
il verde è di meno prove, non di prove passate.

`git status` va guardato perché il `git add` nomina i percorsi per esteso, e non `-A`: un commit
deve contenere i file che il task nomina, non quelli che si trovano lì nel frattempo. E se una
chiamata a Bash viene negata, **non è stato eseguito niente**, nemmeno le parti prima della `&&`:
`add` e `commit` restano due chiamate separate.

```bash
git add src/shared/errors.ts src/shared/errors.test.ts \
        src/shared/snapshot.ts src/shared/snapshot.test.ts \
        src/shared/contracts.ts src/main/ipc/handlers.ts \
        src/renderer/src/features/auction/AssignPanel.tsx \
        src/renderer/src/features/auction/AuctionView.tsx \
        src/renderer/src/features/review/ReviewView.tsx \
        src/renderer/src/features/review/Row.tsx \
        src/renderer/src/features/report/ReportView.tsx \
        docs/01-scope-e-modello-dati.md docs/02-flussi-e-schermate.md docs/03-architettura.md \
        docs/05-roadmap-claude-code.md docs/06-testing.md CLAUDE.md
```

```bash
git commit -m "$(cat <<'EOF'
A gennaio si compra chi è in Serie A e non è di nessuno, e la riparazione adesso si chiude

Il canale che porta la finestra a «done» era scritto, registrato e implementato, e
nessuno lo chiamava: senza quel bottone l'invariante 32 rifiutava per sempre la
cristallizzazione, quindi la versione 2 del resoconto e il resoconto di gennaio
erano irraggiungibili dall'applicazione. Adesso «Chiudi la riparazione» sta nel
piede della revisione, con la conferma in due clic di «Chiudi l'asta», che è
l'altra porta che non si riapre.

L'asta di riparazione è lo stesso pannello dell'asta, e riusarlo voleva dire
ereditarne le regole: prendeva quattro decisioni su «siamo in revisione» più una
quinta implicita, e tutte e cinque avrebbero risposto per la revisione dove
serviva la risposta dell'asta. Adesso le decidono la severità che manda il main e
la fase della finestra, e una finestra chiusa non vieta più niente.

La banda in cima dice quale insieme conta, perché quel numero è la sola
definizione della popolazione comprabile che si veda: chiunque sia in Serie A a
gennaio e non sia di nessuno, dove «in Serie A» è la ragione confermata dove
esiste e il listone altrove. Sotto ogni riga la provenienza, e la cifra è
informazione: il pavimento dipende dalla coppia giocatore-squadra e compare come
segnaposto del prezzo quando la squadra c'è.

Il resoconto di gennaio dà tre numeri che sommano al budget invece di due, e i
recuperati non sono il terzo — non sono un addendo, sono la parte della spesa che
si annulla, e stanno accanto agli svincoli che li hanno prodotti.

I documenti dicevano ancora 63 canali e venti invarianti. Il numero dei canali è
contato con l'espressione di coverage.test.ts e gli insiemi confrontati nei due
versi, non con un grep che ne conta 65. Il documento 1 guadagna anche il DDL delle
due tabelle nuove, che la tabella della spec non elencava: senza, la sezione dello
schema descriverebbe ogni tabella tranne quelle di questa fase.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Il trailer `Release:` sta **accanto** a `Co-Authored-By:`, senza righe vuote in mezzo: git considera
trailer solo l'ultimo blocco contiguo del messaggio, e staccato farebbe dire a
`npm run release:bump -- --spiega` che nessun commit dichiara un salto — mentre il salto verrebbe
applicato lo stesso, perché le due metà di `bump.ts` lo leggono in due modi diversi.

---

