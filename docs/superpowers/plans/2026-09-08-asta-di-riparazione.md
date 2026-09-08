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

**Base:** `main` a `3ec049d` (0.4.0, la Fase 9 fusa), **464 test verdi**, 63 canali, 68 codici
d'errore, 20 invarianti nel documento 1, ultima migrazione `0004`.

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

| File | Responsabilità | Task |
|---|---|---|
| `src/shared/domain.ts` | `refundOf`, `sunkOf`, `creditsOf`, `bidBounds`, `REPAIR_TRANSITIONS`, la quinta `Violation` | 1, 2 |
| `drizzle/0005_repair_window.sql` | La migrazione additiva: due tabelle, una colonna, quattro indici, dieci CHECK | 3 |
| `drizzle/meta/_journal.json` | La voce della 0005, con `when` maggiore dell'ultima | 3 |
| `src/main/db/schema.ts` | Le definizioni Drizzle di `repairWindow` e `playerRelease`, e `player.arrivedAt` | 3 |
| `tools/fixtures/riparazione.ts` | **Nuovo.** Dieci squadre, rose piene, prezzi larghi, una versione cristallizzata | 4 |
| `src/main/services/repair.ts` | **Nuovo.** La finestra e lo svincolo | 5, 6 |
| `src/main/services/auction.ts` | I crediti al netto del bruciato, la popolazione, il pavimento, l'annulla | 7, 8, 9 |
| `src/shared/snapshot.ts` | `snapshotRepair`, la quarta chiave di `canonicalize`, `formatVersion` 2 | 11 |
| `src/main/services/snapshot-io.ts` | La riparazione attraversa export e import | 12 |
| `src/main/services/price-history.ts` | Acquisti **∪** svincoli, o il prezzo di agosto sparisce | 7 |
| `src/main/services/comparison.ts` | `spent + sunk`, e la versione dichiarata in intestazione | 7 |
| `src/main/services/listone-import.ts` · `dataset-import.ts` | `arrived_at` nei `values` e il ciclo dei rientrati | 10 |
| `src/shared/contracts.ts` · `src/main/ipc/handlers.ts` · `src/shared/types.ts` | I nove canali | 5, 6 |
| `src/shared/errors.ts` | I tredici codici, e le parole | 2, 5, 6, 13 |
| `src/renderer/src/features/repair/RepairView.tsx` | **Nuovo.** La schermata degli svincoli | 13 |
| `src/renderer/src/features/auction/AssignPanel.tsx` | La banda, la provenienza, il segnaposto del pavimento | 8, 14 |
| `src/renderer/src/features/report/ReportView.tsx` | Tre numeri che sommano al budget, e il blocco degli svincoli | 14 |
| `docs/01` · `docs/02` · `docs/03` · `docs/05` · `docs/06` · `CLAUDE.md` | I documenti | 14 |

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

- [ ] **Passo 1: i test di `bidBounds`, prima della funzione**

Aggiungi i due nomi al blocco di import in testa a `src/shared/domain.test.ts`. `bidBounds` va fra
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
  // il minimo è almeno 1 — `z.number().int().min(1)` in `contracts.ts:1084` e
  // `:1103`, e il CHECK `repair_window_min_bid` per la finestra — e il pavimento
  // del riacquisto nasce solo **sopra** il minimo, quindi `n` è almeno 2. Non è
  // un ramo in più: è la funzione di casa chiamata dove si contano crediti.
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

Atteso: **19 file, 475 test**. Erano 464 su `24fc400` (misurato lanciando `npm test` prima di
cominciare), e questo task ne aggiunge **undici**: quattro su `bidBounds`, cinque su `checkPurchase`
e due in `errors.test.ts`, di cui uno è la garanzia dei `ViolationCode`. Nessun file di test nuovo,
quindi il conto dei file resta 19. Un totale **più basso** vuol dire che un file non compila e
Vitest l'ha scartato: non è una prova andata bene, è una prova non eseguita.

- [ ] **Passo 10: la garanzia dei tipi, provata nei due versi**

`satisfies` non fa fallire nessun test, perché Vitest cancella i tipi. Prima di credergli va rotto
apposta, come si fa con un hook nuovo. Due versi, e nessuno dei due si committa:

```bash
perl -0pi -e "s/  BELOW_REPURCHASE_FLOOR: 'BELOW_REPURCHASE_FLOOR',\n//" src/shared/errors.test.ts
npm run typecheck:node 2>&1 | grep "errors.test"
git checkout src/shared/errors.test.ts
```

Atteso: un `TS2741`/`TS2345` che nomina `BELOW_REPURCHASE_FLOOR` come proprietà mancante. È il verso
«una variante senza il suo posto».

```bash
perl -0pi -e "s/  EXCEEDS_MAX_BID: 'EXCEEDS_MAX_BID',/  EXCEEDS_MAX_BID: 'EXCEEDS_MAX_BIDD',/" src/shared/errors.test.ts
npm run typecheck:node 2>&1 | grep "errors.test"
git checkout src/shared/errors.test.ts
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

- [ ] **Passo 1: `arrivedAt` dentro `player`**

Una riga sola, subito sotto `delistedAt` (`src/main/db/schema.ts:117`), col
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
oltre — `grep -c "check('repair_window\|check('player_release" src/main/db/schema.ts`
deve dare `10`.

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

Attesi verdi e **464 test in 19 file** — misurato su `main` a `3ec049d` prima e
dopo aver applicato queste modifiche a `schema.ts`. Il numero conta quanto il
colore: un file di test che non compila mostra *meno* test, non test rossi.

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
 * team, all of them odd or even by design so `refundOf` is exercised both ways),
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
        "  ZERO. Se il listone di gennaio è stato importato, è il difetto del §4: `arrivedAt` messo\n" +
          '  nei soli `values` lascia fuori i rientrati, e su questo listone i rientrati sono tutti.',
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
| in rosa e fuori dal listone | **7** su cinque squadre | la schermata degli svincoli ha qualcosa da proporre, e «Gambe Grosse» ne ha **due**, così accanto a «svincolati 2» ci sono un «1» e otto «0» |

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
  ZERO. Se il listone di gennaio è stato importato, è il difetto del §4: `arrivedAt` messo
  nei soli `values` lascia fuori i rientrati, e su questo listone i rientrati sono tutti.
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
lavagna degli svincoli, `repair.release`, `repair.undoRelease` — arriva col task che
viene dopo e si appoggia a quello che qui viene esposto.

Il punto delicato non è nessuna delle cinque funzioni: è **l'apertura**. La spec §1 ha
misurato che la porta era già aperta — `snapshot.reopen` porta `closed → review` e in
`review` le scritture su `purchase` sono già ammesse — quindi aprire la finestra su
un'annata cristallizzata vuol dire fare, nella stessa transazione, quello che «Riapri per
modifiche» fa da solo. Scriverlo una seconda volta sarebbe la maniera più facile di
perdere una riga di registro: la riga `league.reopen` è ciò che dice *quando* gli
acquisti sono tornati scrivibili, e l'invariante 13 la pretende. Per questo il passo 4
estrae da `reopen` la sua scrittura e la fa chiamare a tutti e due, invece di copiarla.

**File:**
- Crea: `src/main/services/repair.ts`
- Modifica: `src/shared/errors.ts:52` (l'aiutante che conta gli svincoli, dopo `calls`), `src/shared/errors.ts:497` (i sette codici, in fondo a `errorMessages`, prima del `} as const`)
- Modifica: `src/shared/contracts.ts:852` (lo schema `repairWindow`, subito dopo `snapshotDetail`), `src/shared/contracts.ts:1512` (i sei canali, fra `snapshot.import` e il commento `/* i confronti fra annate — spec §7 */` della riga 1514)
- Modifica: `src/shared/types.ts:74` (in fondo al file)
- Modifica: `src/main/services/snapshot.ts:37` (il tipo `Writer`), `src/main/services/snapshot.ts:216-217` (l'invariante 32 accanto ai due controlli che ci sono già), `src/main/services/snapshot.ts:306-330` (`reopen` si spacca in due, e la metà che scrive diventa esportata)
- Modifica: `src/main/ipc/handlers.ts:47` (l'import, dopo il blocco `from '../services/series'`), `src/main/ipc/handlers.ts:298` (le sei registrazioni, dopo `'snapshot.import'`)
- Modifica: `src/shared/errors.test.ts` (in fondo: i due codici che contano fino a uno)
- Test: `src/shared/errors.test.ts` (Vitest) · `src/main/ipc/coverage.test.ts` (esistente, deve restare verde e salire da 63 a 69 canali) · harness usa-e-getta di `/prova-servizio`

**Interfacce:**

- *Consuma, dal Task 1 (`src/shared/domain.ts`)*: `REFUND_POLICIES` (`['all','half']`), `RefundPolicy`, `REPAIR_PHASES` (`['release','bidding','done']`), `RepairPhase`, `REPAIR_TRANSITIONS: Readonly<Record<RepairPhase, readonly RepairPhase[]>>`, `canRepairStep(from: RepairPhase, to: RepairPhase): boolean`.
- *Consuma, dal Task 3 (`src/main/db/schema.ts` + `drizzle/0005_repair_window.sql`)*: la tabella `repairWindow` con le colonne `id`, `uuid`, `leagueId`, `phase`, `openedFrom`, `baseVersion`, `baseSequence`, `minBid`, `refundStillInSerieA`, `refundGoneFromSerieA`, `openedAt`, `releasesClosedAt`, `closedAt`; la tabella `playerRelease` con `id`, `uuid`, `windowId`, `fantaTeamId`, `playerId`, `purchaseUuid`, `pricePaid`, `refund`, `slotRole`, `reason`, `sequence`, `boughtAt`, `createdAt`; l'indice `idx_repair_league UNIQUE (repair_window.league_id)` e il CHECK `repair_window_phase_times`.
- *Consuma, dal codice di oggi*: `raise` da `@shared/errors` · `type Input` da `@shared/contracts` · `type Db` da `../db/client` · `league`, `leagueSnapshot`, `purchase` da `../db/schema` · `log(on, leagueId, phase, action, payload, actorUuid)` da `./log` · la coppia `Reader`/`Writer` nella forma di `src/main/services/series.ts:39-43`.
- *Produce, per i task successivi*:
  - `openWindow(input: Input<'repair.open'>, db: Db, actorUuid: string): RepairWindow`
  - `getWindow(on: Reader, leagueId: number): RepairWindow | null`
  - `updateWindow(input: Input<'repair.update'>, db: Db, actorUuid: string): RepairWindow`
  - `cancelWindow(input: Input<'repair.cancel'>, db: Db, actorUuid: string): void`
  - `closeReleases(input: Input<'repair.closeReleases'>, db: Db, actorUuid: string): RepairWindow`
  - `closeWindow(input: Input<'repair.close'>, db: Db, actorUuid: string): RepairWindow`
  - `windowOf(on: Reader, leagueId: number): RepairWindow | null` e `requireWindow(on: Reader, windowId: number): RepairWindow` — gli aiutanti che il task della lavagna riusa invece di riscrivere: `repair.release` e `repair.undoRelease` ricevono anche loro un `windowId` e devono rifiutarlo con lo stesso codice.
  - `releaseTotals(on: Reader, windowId: number): { n: number; refunded: number }` — il conteggio degli svincoli e la somma dei rimborsi, che serve alla conferma del gesto 7 e alla lavagna.
  - `reopenInto(on: Writer, leagueId: number, actorUuid: string, now: number): void` in `src/main/services/snapshot.ts` — la scrittura di «Riapri per modifiche» senza la sua transazione e senza la sua guardia.
  - In `src/shared/errors.ts`: l'aiutante `releases(n: number): string` («1 svincolo» / «21 svincoli») e i codici `REPAIR_MISSING`, `REPAIR_ALREADY_EXISTS`, `REPAIR_NEEDS_SNAPSHOT`, `REPAIR_PHASE_CLOSED`, `REPAIR_HAS_RELEASES` (`{ n: number }`), `REPAIR_RULES_LOCKED` (`{ n: number }`), `REPAIR_NOT_CLOSED`.
  - In `src/shared/contracts.ts`: lo schema zod `repairWindow` (non esportato, come `snapshotDetail`) e le due costanti `REFUND_POLICY` e `REPAIR_PHASE`. Il task della lavagna ci costruisce sopra `releaseBoard` — `window: repairWindow` è un suo campo — e aggiunge i propri tre canali **nello stesso blocco**, subito sotto `'repair.close'`.
  - In `src/shared/types.ts`: `RepairWindow`.

**Cosa questo task aggiunge oltre l'elenco della fase, e perché.** Un codice: `REPAIR_MISSING`.
I tredici codici della fase coprono i rifiuti *di merito*, e nessuno di loro risponde alla
domanda «e se quel `windowId` non nomina niente?» — che è una schermata rimasta aperta su una
finestra che nel frattempo è stata annullata, cioè esattamente il caso di `PURCHASE_MISSING`,
`PLAN_MISSING` e `SERIES_MISSING`. Senza, il servizio dovrebbe o mentire con un codice di fase
o lasciar passare un `undefined`. Quindi i codici passano da 68 a **75** con questo task, e a
82 quando gli altri due task dei servizi avranno messo i loro sette.

**Cosa questo task NON aggiunge.** Gli altri sette codici della fase — `PURCHASE_LOCKED_BY_REPAIR`,
`PURCHASE_FROM_BEFORE_REPAIR`, `REPAIR_RELEASES_CLOSED`, `REPAIR_BIDDING_NOT_OPEN`,
`PLAYER_ALREADY_RELEASED`, `PLAYER_GONE_FROM_SERIE_A`, `NOTHING_TO_UNDO_IN_REPAIR` — non li
solleva nessuna delle sei funzioni qui: arrivano coi due task che scrivono la lavagna e le
guardie dell'asta. Il docblock di `notices` in `errors.ts:461-478` dà la regola per esteso,
«aggiungere un codice che niente solleva metterebbe un ramo irraggiungibile nel file che
promette che ogni codice è un rifiuto vero». Stessa ragione per le due guardie condivise
`requireBuyableInWindow` e `requireReleasePhase`, che la spec §5 mette in questo file: qui non
esiste ancora nessun chiamante, e le scrive chi le chiama. E **il documento 3 non si tocca**:
la spec §15 assegna il ricalcolo dei canali al task dei documenti, che conta l'insieme una
volta sola invece che due volte a metà.

**Cosa `repair.ts` legge da `ctx`.** Due cose e nient'altro: `ctx.db` e `ctx.instance.uuid`.
Non `readGrid`, non `backup`, non `chooseSnapshot`, non `emit`. È scritto qui perché serve
prima di provarlo: la trappola del `CLAUDE.md` su `/prova-servizio` — «un servizio provato con
`ctx as any`» — morde quando una funzione del contesto resta `undefined` e il servizio
converte l'esplosione nel proprio rifiuto, che poi si legge come un difetto dell'app. Qui non
può succedere, e la ragione è che questo servizio non riceve funzioni.

---

- [ ] **Passo 1: l'aiutante che conta gli svincoli, e i sette codici**

In `src/shared/errors.ts`, l'aiutante va **dopo `calls`**, cioè dopo la riga 52 e prima del
docblock di `teamsWithFreeSlots`:

```ts
/**
 * «1 svincolo» / «N svincoli».
 *
 * Qui accanto a `credits` e `calls` perché è la stessa famiglia: un conteggio
 * che finisce dentro una frase. I lettori sono già quattro e stanno in due
 * processi — i due rifiuti qui sotto, la conferma di «Chiudi gli svincoli» e
 * l'intestazione di squadra della lavagna — e scritti a mano il primo che si
 * dimentica il ramo è indistinguibile dagli altri finché non lo si legge a
 * schermo.
 *
 * Nessun ramo per lo zero, e non per distrazione: «Nessuno svincolo» non è
 * questo sostantivo con un numero diverso davanti, è **un'altra frase** — la
 * spec §6 gesto 7 la scrive per esteso, «Nessuno svincolo. Apro lo stesso
 * l'asta di riparazione?» — e chi la compone la sceglie prima di arrivare qui.
 */
export function releases(n: number): string {
  return n === 1 ? '1 svincolo' : `${n} svincoli`
}
```

I sette codici vanno in fondo a `errorMessages`, subito **prima** del `} as const` della
riga 497:

```ts

  /* l'asta di riparazione — Fase 10, invarianti 21, 22, 23, 24, 27 e 32 */
  /**
   * La finestra non c'è: una schermata rimasta aperta su una riparazione che nel
   * frattempo è stata annullata. Come `PURCHASE_MISSING` e `PLAN_MISSING`,
   * constata e basta.
   *
   * Non è fra i tredici codici che la spec §11 elenca, e il motivo è che quelli
   * sono i rifiuti di merito. Questo è l'altro genere, ed è obbligatorio lo
   * stesso: senza, un `windowId` che non nomina niente uscirebbe da qui o come
   * un codice di fase che dice il falso, o come `UNKNOWN` dopo un accesso a
   * `undefined`.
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
   * l'annullamento riesce.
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
regola di scrittura della spec §10:

```bash
grep -n "REPAIR_HAS_RELEASES\|REPAIR_RULES_LOCKED" -A3 src/shared/errors.ts | grep -c "C'è\|C'era"
```

Deve stampare `0`. Poi:

```bash
npm run typecheck
```

---

- [ ] **Passo 2: la forma sul confine — lo schema `repairWindow` e i sei canali**

In `src/shared/contracts.ts`, prima l'import: la riga 3 diventa

```ts
import { CLASSIC_ROLES, LEAGUE_STATUSES, REFUND_POLICIES, REPAIR_PHASES } from './domain'
```

Poi, subito dopo `snapshotDetail` (riga 852) e prima del docblock di `updateStatus`:

```ts
/* ------------------------------------------- l'asta di riparazione, Fase 10 */

const REFUND_POLICY = z.enum(REFUND_POLICIES)
const REPAIR_PHASE = z.enum(REPAIR_PHASES)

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

E i sei canali fra `'snapshot.import'` (che finisce alla riga 1512) e il commento
`/* i confronti fra annate — spec §7 */` della riga 1514:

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
   * `team.update`: il dialogo li rende tutti e tre, ma un canale che pretendesse
   * l'oggetto intero riscriverebbe anche quello che nessuno ha toccato, e la
   * riga di registro direbbe che sono cambiate tre cose ogni volta.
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
   * cambiato, perché una finestra aperta da `closed` ce la riporta.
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
node --experimental-strip-types -e "import('./src/shared/contracts.ts').then(m => console.log(Object.keys(m.contracts).length))" 2>/dev/null \
  || grep -cE "^\s{2}'[a-zA-Z]+\.[a-zA-Z]+': \{" src/shared/contracts.ts
```

Il numero autorevole è `Object.keys(contracts).length`, cioè l'espressione di
`coverage.test.ts`; il `grep` è l'ultima spiaggia e ne conta due che canali non sono.
Deve dire **69** (63 prima di questa fase, più i sei di qui). Se dice 72 hai contato con
i tre canali della lavagna già dentro, e quelli sono di un altro task.

---

- [ ] **Passo 3: il tipo, derivato e non riscritto**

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

---

- [ ] **Passo 4: la scrittura di `reopen`, estratta invece che copiata**

Questa è la ragione per cui il task esiste in questa forma. `repair.open` deve portare
`closed → review` e non può chiamare `reopen`, che apre una transazione sua e rifiuta
tutto ciò che non è `closed`: `openWindow` accetta anche `review`, e una transazione
dentro l'altra è un `BEGIN` dentro un `BEGIN`. Copiare le tre righe funzionerebbe **e
farebbe sparire dal registro la riga `league.reopen`** il giorno che una delle due copie
cambia: quella riga è l'unica memoria di quando gli acquisti di quell'annata sono tornati
scrivibili, e l'invariante 13 la pretende.

In `src/main/services/snapshot.ts`, accanto al `type Reader` della riga 37:

```ts
type Reader = Pick<Db, 'select'>

/** Quel che serve a scrivere una riapertura: la riga della lega, e il registro. */
type Writer = Pick<Db, 'select' | 'insert' | 'update'>
```

Poi `reopen` (righe 306-330) si spacca in due. Sostituisci la funzione intera con:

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
npm run typecheck && npm test
```

Il totale dei test non deve cambiare: qui non ne nasce nessuno, e se **cala** è un file
che non compila più, non un test che fallisce. Annota il numero.

---

- [ ] **Passo 5: `src/main/services/repair.ts`, la metà della finestra**

Crea il file per intero:

```ts
import { randomUUID } from 'node:crypto'
import { and, count, eq, gt, sql } from 'drizzle-orm'
import type { Input } from '@shared/contracts'
import { canRepairStep, type RefundPolicy, type RepairPhase } from '@shared/domain'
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

/* -------------------------------------------------------------- reading */

/**
 * La riga com'è, mappata sul tipo del confine.
 *
 * I quattro `as` non sono una scorciatoia: un `enum` di Drizzle tipizza in
 * TypeScript ed emette zero SQL — il vincolo vero sono i CHECK della `0005` — e
 * questa funzione deve leggere una riga che quei CHECK hanno già filtrato,
 * comunque la colonna sia stata dichiarata dal lato TypeScript.
 */
function toWindow(row: {
  id: number
  uuid: string
  leagueId: number
  phase: string
  openedFrom: string
  baseVersion: number
  baseSequence: number
  minBid: number
  refundStillInSerieA: string
  refundGoneFromSerieA: string
  openedAt: number
  releasesClosedAt: number | null
  closedAt: number | null
}): RepairWindow {
  return {
    id: row.id,
    uuid: row.uuid,
    leagueId: row.leagueId,
    phase: row.phase as RepairPhase,
    openedFrom: row.openedFrom as 'closed' | 'review',
    baseVersion: row.baseVersion,
    baseSequence: row.baseSequence,
    minBid: row.minBid,
    refundStillInSerieA: row.refundStillInSerieA as RefundPolicy,
    refundGoneFromSerieA: row.refundGoneFromSerieA as RefundPolicy,
    openedAt: row.openedAt,
    releasesClosedAt: row.releasesClosedAt,
    closedAt: row.closedAt,
  }
}

/** La finestra di quest'annata, o null: quasi tutte non ne hanno nessuna. */
export function windowOf(on: Reader, leagueId: number): RepairWindow | null {
  const row = on.select().from(repairWindow).where(eq(repairWindow.leagueId, leagueId)).get()
  return row ? toWindow(row) : null
}

/**
 * La finestra per id, o il rifiuto.
 *
 * Cinque canali su nove ricevono un `windowId` e non un `leagueId`, perché è la
 * finestra la cosa su cui si agisce. Il caso «non c'è più» è vero: la si annulla
 * da una schermata che qualcun altro può avere ancora aperta.
 */
export function requireWindow(on: Reader, windowId: number): RepairWindow {
  const row = on.select().from(repairWindow).where(eq(repairWindow.id, windowId)).get()
  if (!row) raise('REPAIR_MISSING')
  return toWindow(row)
}

/** Quello che `repair.get` risponde. */
export function getWindow(on: Reader, leagueId: number): RepairWindow | null {
  return windowOf(on, leagueId)
}

/**
 * Quanti svincoli, e quanti crediti sono tornati indietro.
 *
 * Una `select` sola per due numeri che quattro chiamanti chiedono insieme: le
 * due guardie di questo file, la conferma del gesto 7 e l'intestazione di
 * squadra della lavagna. La somma passa da `sql` invece che da `sum()` di
 * Drizzle perché quest'ultima risponde una stringa, e il numero che esce di qui
 * finisce dentro una frase che conta.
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
export function openWindow(
  input: Input<'repair.open'>,
  db: Db,
  actorUuid: string,
): RepairWindow {
  const now = Date.now()

  return db.transaction((tx) => {
    const row = tx
      .select({ status: league.status })
      .from(league)
      .where(eq(league.id, input.leagueId))
      .get()
    if (!row) raise('LEAGUE_MISSING')

    // Invariante 21, prima che ci pensi `idx_repair_league`.
    const already = tx
      .select({ id: repairWindow.id })
      .from(repairWindow)
      .where(eq(repairWindow.leagueId, input.leagueId))
      .get()
    if (already) raise('REPAIR_ALREADY_EXISTS')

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
      `review → auction`, quindi un'annata con almeno una versione è per forza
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

    tx.insert(repairWindow)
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
      .run()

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

    return windowOf(tx, input.leagueId) as RepairWindow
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

    return requireWindow(tx, win.id)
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

    return requireWindow(tx, win.id)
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
        .where(
          and(eq(purchase.leagueId, win.leagueId), gt(purchase.sequence, win.baseSequence)),
        )
        .get()?.n ?? 0

    tx.update(repairWindow)
      .set({ phase: 'done', closedAt: now })
      .where(eq(repairWindow.id, win.id))
      .run()
    tx.update(league).set({ updatedAt: now }).where(eq(league.id, win.leagueId)).run()

    log(tx, win.leagueId, 'review', 'repair.close', { bought }, actorUuid)

    return requireWindow(tx, win.id)
  })
}
```

```bash
npm run typecheck
```

Se `tx.update(repairWindow).set({ phase: 'bidding', … })` non compila, la colonna è stata
dichiarata senza l'opzione `enum` nel Task 3: la mappatura `toWindow` regge lo stesso, ma
qui serve `phase: 'bidding' as const`. **Non aggiungere un `as any`**: quello nasconderebbe
anche un nome di colonna sbagliato.

---

- [ ] **Passo 6: l'invariante 32, accanto ai due controlli che `crystallise` aveva già**

In `src/main/services/snapshot.ts`, l'import della riga 16-24 guadagna `repairWindow`:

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

E dentro `crystallise`, subito dopo la riga 217, prima di `const content = buildContent(…)`:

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
npm run typecheck && npm test
```

---

- [ ] **Passo 7: i sei handler**

In `src/main/ipc/handlers.ts`, l'import subito dopo il blocco che finisce con
`} from '../services/series'` (riga 47):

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

`coverage.test.ts` è la prova che i sei canali e i sei handler coincidono nei due versi:
dichiararne uno e non registrarlo fa fallire il primo `it`, il contrario il secondo.

---

- [ ] **Passo 8: le due frasi che contano fino a uno**

In fondo a `src/shared/errors.test.ts` — che **esiste già** dalla Fase 9: aggiungi in
fondo, non ricrearlo. E l'import della riga 3 guadagna `releases`:

```ts
import { errorMessages, notices, openAnnate, pairings, releases, teamsLeaving, unpairedTeams } from './errors'
```

In fondo al file:

```ts

/**
 * I due rifiuti della Fase 10 che portano un conteggio dentro, spec §6 gesti 3 e 5.
 *
 * Le due frasi cambiano **anche il verbo** — «C’è già» contro «Ci sono già» — e
 * un ramo che coprisse il solo sostantivo lascerebbe fuori proprio la parola che
 * discorda. Il valore d'oro è scritto per intero e non con un `toContain`: il
 * contratto è la frase, apostrofo tipografico compreso, ed è quello che dieci
 * persone leggono a schermo.
 */
describe('releases', () => {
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
```

Il totale deve **salire di sei** rispetto al numero annotato al passo 4, non solo restare
verde: un file di test che non compila mostra *meno* test, non test che falliscono.

---

- [ ] **Passo 9: `/prova-servizio`, nei due versi**

I test girano su Node e non possono toccare il database: le sei invarianti di questo file
vivono su indici veri, CHECK veri e righe vere, e si guardano solo qui. E l'harness va
eseguito **nei due versi** — col codice giusto e col codice rotto — perché i numeri
giusti li stampa anche una prova che non prova niente.

```bash
SCRATCH=/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/<sessione>/scratchpad
cp .claude/skills/prova-servizio/harness.ts "$SCRATCH/repair.ts"
```

Sostituisci il blocco `/* ------ le prove */` in fondo con questo. Gli import stanno al
primo livello (li issa esbuild) e i percorsi sono assoluti di proposito: il file vive
fuori dal progetto e gli alias `@shared/…` non lo raggiungono.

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

// Prezzi diversi fra loro e a due e tre cifre, non tutti 1: un fissato in cui
// ogni valore è uguale nasconde gli scambi fra campi e le larghezze.
const annata = lega('Fanta fotta 2026')
const vergine = lega('Mai cristallizzata')

const mia = (conn.prepare('select id from fanta_team where league_id = ? order by order_index').all(annata) as any[])[0].id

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
  scrive un altro task, e le due guardie che contano — l'invariante 24 e la
  metà dell'invariante 27 che sta qui — non si possono guardare senza almeno una
  riga in `player_release`.
*/
const svincolo = conn.prepare(
  'insert into player_release (uuid,window_id,fanta_team_id,player_id,purchase_uuid,price_paid,refund,slot_role,reason,sequence,bought_at,created_at)' +
    " values ('r-1',?,?,?,'p-1',47,24,'P','still_in_serie_a',1,1,1)",
)
svincolo.run(win, mia, P)

// Le due frasi, lette per intero: «C'è già 1 svincolo…», non il codice.
prova('update con uno svincolo dentro — invariante 27', () =>
  updateWindow({ windowId: win, minBid: 9 }, db, ME),
)
prova('cancel con uno svincolo dentro — invariante 24', () =>
  cancelWindow({ windowId: win }, db, ME),
)

conn.prepare('delete from player_release where window_id = ?').run(win)
prova('cancel a zero svincoli', () => {
  cancelWindow({ windowId: win }, db, ME)
  return `finestre rimaste: ${(conn.prepare('select count(*) as n from repair_window').get() as any).n}`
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
prova('cristallizzare a riparazione chiusa', () => `versione ${crystallise({ leagueId: annata }, db, ME).version}`)

prova('un windowId che non esiste', () => closeWindow({ windowId: 9999 }, db, ME))
console.log(`registro finale: ${azioni(annata)}`)
```

Lancia:

```bash
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/repair.ts"
```

Quello che deve uscire, letto riga per riga:

- `stato dopo la cristallizzazione: closed`
- `RIF open su un’annata mai cristallizzata -> REPAIR_NEEDS_SNAPSHOT :: Cristallizza il resoconto prima di aprire la riparazione.`
- `OK open sull’annata cristallizzata  fase release, da closed, base v1, base seq 2, minimo 5`
- `stato dopo l’apertura: review` e il registro con **tutte e due** `league.reopen` e `repair.open`
- `RIF open due volte -> REPAIR_ALREADY_EXISTS`
- `RIF cristallizzare con la riparazione aperta -> REPAIR_NOT_CLOSED`
- `RIF update con uno svincolo dentro -> REPAIR_RULES_LOCKED :: C’è già 1 svincolo: le regole non si cambiano più.`
- `RIF cancel con uno svincolo dentro -> REPAIR_HAS_RELEASES :: C’è già 1 svincolo: la riparazione non si annulla più.`
- `stato dopo l’annullamento: closed`
- le tre porte in `bidding` tutte `REPAIR_PHASE_CLOSED`
- `OK cristallizzare a riparazione chiusa  versione 2`
- `RIF un windowId che non esiste -> REPAIR_MISSING`

**Un codice `UNKNOWN` in una qualunque di queste righe è la cosa che questo harness esiste
per trovare**: vuol dire che un CHECK o un `UNIQUE` è scattato prima della guardia, e il
messaggio giusto è sparito.

**Poi i tre versi rotti, che sono quelli che valgono.**

1. In `openWindow`, commenta la riga `reopenInto(tx, input.leagueId, actorUuid, now)` e
   rilancia. `stato dopo l’apertura` deve passare da `review` a `closed`, e dal registro
   deve sparire `league.reopen`. Se resta `review` in tutti e due i casi, la prova sta
   guardando altrove. Rimetti la riga e rilancia una terza volta.
2. Nel `crystallise` di `snapshot.ts`, commenta le due righe dell'invariante 32 e
   rilancia: `cristallizzare con la riparazione aperta` deve passare da
   `RIF REPAIR_NOT_CLOSED` a `OK`. Rimetti e rilancia.
3. In `cancelWindow`, commenta `if (n > 0) raise('REPAIR_HAS_RELEASES', { n })` e
   rilancia: `cancel con uno svincolo dentro` deve passare a `OK`, e — questa è la metà
   che si dimentica — la riga `player_release` deve restare orfana o sparire in cascata.
   Guarda quale delle due:
   `select count(*) from player_release` dopo l'annullamento. Rimetti la riga.

Il verso rotto numero 3 è quello che dice **perché** l'invariante 24 esiste: la finestra
se ne va con `ON DELETE cascade` e si porta dietro gli svincoli, cioè i crediti che erano
tornati indietro, senza rimettere nessun acquisto.

---

- [ ] **Passo 10: il commit, in due comandi**

```bash
git add src/main/services/repair.ts src/main/services/snapshot.ts src/shared/errors.ts src/shared/errors.test.ts src/shared/contracts.ts src/shared/types.ts src/main/ipc/handlers.ts
```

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
immediato e non differibile. I due rifiuti che contano lo fanno fino a uno col
verbo dentro il ramo, «C'è già 1 svincolo» contro «Ci sono già 3 svincoli».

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
  funzioni `releaseBoard`, `releasePlayer`, `undoRelease` più due aiutanti privati
  (`policyFor`, `roleOrder`)
- Modifica: `src/shared/contracts.ts` — quattro schemi zod (`releasableRow`, `releasedRow`,
  `releaseBoardTeam`, `releaseBoard`) accanto a `repairWindow` del Task 5, e i tre canali in
  fondo al blocco `/* la riparazione di gennaio — fase 10 */`
- Modifica: `src/shared/types.ts` — i quattro alias derivati, sotto quelli della riparazione
  del Task 5
- Modifica: `src/shared/errors.ts` — **due codici della famiglia `*_MISSING`** (`REPAIR_MISSING`,
  `RELEASE_MISSING`) se il Task 4 non li ha già scritti, e il controllo che
  `PLAYER_ALREADY_RELEASED` e `REPAIR_RELEASES_CLOSED` ci siano
- Modifica: `src/main/ipc/handlers.ts` — l'import da `../services/repair` e i tre handler
- Test: **nessun file di test nuovo.** `src/main/ipc/coverage.test.ts` copre i tre canali da
  sé (è esaustivo per costruzione: `HandlerMap` è `{ [C in Channel]: … }`, quindi un canale
  senza handler non compila). L'aritmetica pura — `refundOf`, `sunkOf`, `creditsOf` — ha già
  i suoi test dai Task 1 e 2. La prova vera è l'harness del Passo 10, eseguito **nei due
  versi** al Passo 11: i test girano su Node e non possono toccare il database.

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
  - Lo schema zod `repairWindow` e il tipo `RepairWindow` (Task 4/5), che questo task incastona
    dentro `releaseBoard` senza ridefinirli.
  - Da `repair.ts` del Task 5: l'aiutante che legge una riga `repair_window` e quello che la
    trasforma in `RepairWindow`. Il Passo 1 dice come trovarli e cosa fare se non ci sono.
- *Dal codice esistente:* `raise<C extends ErrorCode>(code: C, ...args: ErrorParams<C>): never`
  (`src/shared/errors.ts:942`) · `log(on, leagueId, phase: 'auction' | 'review', action,
  payload, actorUuid)` (`src/main/services/log.ts:20`) · le tabelle `league`, `fantaTeam`,
  `purchase`, `player` · i codici già esistenti `PURCHASE_MISSING` (`errors.ts:359`),
  `LEAGUE_MISSING`, `PLAYER_ALREADY_OWNED` (`errors.ts:203`).
- *Produce, per i task dopo:*
  - `releaseBoard(on: Reader, windowId: number): ReleaseBoard` — la lettura, riusabile **dentro
    una transazione**, perché è quello che i due gesti restituiscono.
  - `releasePlayer(input: Input<'repair.release'>, db: Db, actorUuid: string): ReleaseBoard`
  - `undoRelease(input: Input<'repair.undoRelease'>, db: Db, actorUuid: string): ReleaseBoard`
  - `requireReleasePhase(win: WindowRow): void`, esportata: è la guardia dell'invariante 25 dal
    lato degli svincoli, e la useranno anche `updateWindow` e `cancelWindow` se il Task 5 non
    l'ha già scritta.
  - I tipi `ReleaseBoard`, `ReleaseBoardTeam`, `ReleasableRow`, `ReleasedRow` in
    `src/shared/types.ts`, che sono **tutto** quello che la schermata degli svincoli (§6 gesto
    5) consumerà.
  - I tre canali `repair.board`, `repair.release`, `repair.undoRelease`. Con i sei del Task 5 i
    canali passano da 63 a **72**.

---

- [ ] **Passo 1: Leggi cosa il Task 5 ha lasciato dentro `repair.ts`**

Chi esegue questo task non ha visto scrivere il precedente, e `repair.ts` **esiste già**: la
prima metà del servizio ci vive. Tre aiutanti privati servono anche a te, e riscriverne un
secondo con lo stesso ruolo è il modo in cui un campo aggiunto domani a `RepairWindow`
raggiunge un canale e non l'altro.

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -n "^type \|^function \|^export function \|^const " src/main/services/repair.ts
grep -n "requireReleasePhase\|RepairWindow\|Reader" src/main/services/repair.ts
```

Cosa cercare, e cosa fare:

| Se nel file c'è… | Fai |
|---|---|
| un `type Reader = Pick<Db, 'select'>` | riusalo, non ridichiararlo |
| una funzione che legge una riga `repair_window` per id e rifiuta se non c'è | riusala col suo nome; sotto la chiamo `requireWindow` |
| una funzione che trasforma la riga in `RepairWindow` (il DTO del canale `repair.get`) | riusala col suo nome; sotto la chiamo `toWindow` |
| `requireReleasePhase` già scritta | **non riscriverla**: verifica solo che rifiuti come dice il Passo 5 e vai avanti |

Se uno dei primi tre manca, lo scrivi tu al Passo 5 con il nome che uso qui. Se c'è con un
altro nome, **usa il suo**: i nomi che il contratto fissa sono i tre esportati
(`releaseBoard`, `releasePlayer`, `undoRelease`) più `requireReleasePhase`, non gli aiutanti
privati.

Annota anche il tipo della riga. Sotto lo chiamo:

```ts
type WindowRow = typeof repairWindow.$inferSelect
```

Se il Task 5 ne ha già uno equivalente, usa quello.

---

- [ ] **Passo 2: Guarda con i tuoi occhi perché si congela invece di rileggere**

Questo passo non scrive niente: stabilisce il fatto su cui poggia tutto il resto del task. Se
lo salti, al Passo 6 il congelamento di sei colonne sembrerà zelo.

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

`columns` è **insieme** i valori da inserire e il `set` dell'`onConflictDoUpdate`. Quindi a
ogni reimport del listone dentro la stessa stagione — che è esattamente il gesto 1 di questa
fase, il listone di gennaio — succedono due cose:

1. **`role_classic` viene riscritto** con quello del listone nuovo. Un difensore diventato
   centrocampista a gennaio è un caso normale, non un errore.
2. **`delisted_at` torna a `null`** per tutti. Misurato nella spec §4: un reimport identico
   della 2026-27 riporta a `null` tutti e ventiquattro i delistati.

E la stessa forma vive in un secondo file, `src/main/services/dataset-import.ts:381`.

Ne segue, per lo svincolo:

- **`slot_role` si congela**, o uno svincolo riletto a marzo direbbe che si è liberato uno
  slot che non si è liberato. È lo stesso motivo per cui `purchase.slot_role` esiste già come
  colonna copiata dal giocatore (`auction.ts:402`, «invariant 6 made impossible to break»):
  qui si copia dalla copia.
- **`reason` si congela**, perché la sola sorgente da cui la si potrebbe ridurre —
  `player.delisted_at` — si azzera da sola, e perché la risposta 3 dice che «il listone
  propone, **l'utente conferma**»: la conferma non sta nel listone da nessuna parte.
- E il resto — `price_paid`, `purchase_uuid`, `sequence`, `bought_at` — si congela perché la
  riga `purchase` da cui verrebbe **non esisterà più**.

---

- [ ] **Passo 3: I codici di rifiuto, controllando prima chi c'è già**

Quattro codici servono a questo task. Due li ha scritti il Task 4 fra i tredici della spec, e
due sono della famiglia `*_MISSING`, che i tredici non contengono perché la spec elenca le
invarianti e non le righe cancellate da un'altra finestra.

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -n "PLAYER_ALREADY_RELEASED\|REPAIR_RELEASES_CLOSED\|REPAIR_PHASE_CLOSED\|REPAIR_MISSING\|RELEASE_MISSING" src/shared/errors.ts
```

**Se i primi tre non ci sono**, il Task 4 non è stato eseguito: fermati e dillo, non scriverli
qui — sono di quel task e duplicare una chiave dentro `errorMessages` è un errore di
compilazione, non un merge.

**I due `*_MISSING`**: se il `grep` non li nomina, aggiungili dentro `errorMessages`, subito
dopo il blocco della riparazione del Task 4 e prima di `/* export e import di una sessione —
T18 */`:

```ts
  /**
   * Le due righe della riparazione che una schermata può ancora mostrare quando
   * non ci sono più, come `PURCHASE_MISSING` e `SNAPSHOT_MISSING`.
   *
   * Non sono fra i tredici codici della spec §5, e non è una svista di quella
   * lista: là si elencano i rifiuti delle invarianti, qui si constata che una
   * riga è sparita. `repair.cancel` cancella la finestra per davvero e
   * `repair.undoRelease` cancella lo svincolo per davvero — nessuno dei due
   * lascia un segnaposto — quindi una lavagna aperta da qualche minuto può
   * chiedere di svincolare dentro una finestra annullata, o di annullare uno
   * svincolo già annullato. Senza questi due il `.get()` tornerebbe `undefined`
   * e la riga dopo leggerebbe una proprietà di `undefined`: un `TypeError` che
   * attraversa il confine come UNKNOWN, cioè «Qualcosa non ha funzionato».
   */
  REPAIR_MISSING: () => 'Questa riparazione non c’è più.',
  RELEASE_MISSING: () => 'Questo svincolo non c’è più.',
```

L'apostrofo è quello tipografico ’ (U+2019), come tutto il file.

---

- [ ] **Passo 4: I quattro schemi zod e i tre canali in `src/shared/contracts.ts`**

Prima, l'import in cima al file. Oggi è:

```ts
import { CLASSIC_ROLES, LEAGUE_STATUSES } from './domain'
```

Il Task 4 o 5 ci ha già aggiunto `REFUND_POLICIES`. Serve anche `RELEASE_REASONS`:

```ts
import { CLASSIC_ROLES, LEAGUE_STATUSES, REFUND_POLICIES, RELEASE_REASONS } from './domain'
```

Poi, **accanto allo schema `repairWindow` del Task 5** (cercalo con
`grep -n "const repairWindow" src/shared/contracts.ts`), subito sotto:

```ts
/**
 * `RELEASE_REASON` sta qui e non in linea nei tre punti che lo usano, come `ROLE`
 * sopra: un `z.enum` ripetuto è un elenco chiuso scritto tre volte.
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

Poi i tre canali, **in fondo al blocco della riparazione**, dopo `'repair.cancel'` e prima di
`'repair.closeReleases'` se il Task 5 li ha messi in quest'ordine (altrimenti in fondo al
blocco):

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

- [ ] **Passo 6: `releaseBoard`, la lettura**

In fondo a `src/main/services/repair.ts`. Prima gli import: aggiungi a quelli che il Task 5 ha
già lasciato ciò che manca — `randomUUID`, `and`/`asc`/`eq` da drizzle, le tre funzioni pure,
le tabelle.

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
import type { ReleaseBoard, ReleaseBoardTeam } from '@shared/types'
import type { Db } from '../db/client'
import { log } from './log'
import { fantaTeam, league, player, playerRelease, purchase, repairWindow } from '../db/schema'
```

Poi, se il Passo 1 non li ha trovati, i due aiutanti privati (**salta quelli che ci sono già**):

```ts
type Reader = Pick<Db, 'select'>
type WindowRow = typeof repairWindow.$inferSelect

/**
 * The window a gesture names, read inside the transaction that will write.
 *
 * A window that names nothing is not an impossible input: `repair.cancel` deletes
 * the row for real, so a board left open on screen can ask to release into a
 * repair that was called off. Without this the `.get()` would answer `undefined`
 * and the next line would read a property of it — a TypeError, which crosses the
 * boundary as UNKNOWN.
 */
function requireWindow(on: Reader, windowId: number): WindowRow {
  const row = on.select().from(repairWindow).where(eq(repairWindow.id, windowId)).get()
  if (!row) raise('REPAIR_MISSING')
  return row
}

/** La riga come la vede il renderer. Un solo posto che la traduce. */
function toWindow(row: WindowRow): ReleaseBoard['window'] {
  return {
    id: row.id,
    uuid: row.uuid,
    leagueId: row.leagueId,
    phase: row.phase as RepairPhase,
    openedFrom: row.openedFrom as 'closed' | 'review',
    baseVersion: row.baseVersion,
    baseSequence: row.baseSequence,
    minBid: row.minBid,
    refundStillInSerieA: row.refundStillInSerieA as RefundPolicy,
    refundGoneFromSerieA: row.refundGoneFromSerieA as RefundPolicy,
    openedAt: row.openedAt,
    releasesClosedAt: row.releasesClosedAt,
    closedAt: row.closedAt,
  }
}
```

*(Se scrivi tu `toWindow`, serve anche `type RepairPhase` nell'import da `@shared/domain`. Se
l'ha scritto il Task 5, non toccarlo.)*

Poi i due aiutanti che sono di questo task, e la guardia di fase:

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
 * stops compiling here instead of falling through to "allowed".
 */
export function requireReleasePhase(win: WindowRow): void {
  switch (win.phase as RepairPhase) {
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
function policyFor(win: WindowRow, reason: ReleaseReason): RefundPolicy {
  return reason === 'gone_from_serie_a'
    ? (win.refundGoneFromSerieA as RefundPolicy)
    : (win.refundStillInSerieA as RefundPolicy)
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
            slotRole: p.slotRole as ClassicRole,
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
        slotRole: r.slotRole as ClassicRole,
        reason: r.reason as ReleaseReason,
      })),
      releasedCount: gone.length,
      refunded,
      credits: creditsOf(annata.budget, spent, sunk),
    }
  })

  return { window: toWindow(win), teams: rows }
}
```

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
 * `dataset-import.ts:381`), and the purchase itself will not exist to be read.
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
     * Scoped by the window's league and not by id alone, like `purchaseOf` in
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
     * Reachable in the ordinary way, not only by racing: the board carries a
     * button per row, and two clicks on the same row before the answer comes back
     * are two invokes — `ipcMain.handle` does not serialise them.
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
aggiungi le tre funzioni:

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
nuovi in ordine alfabetico.)*

E dentro `handlers`, nel blocco della riparazione, dopo `'repair.cancel'`:

```ts
  // Nessuna logica qui: le tre funzioni ricevono `db` e le invarianti 25, 26 e 27
  // stanno dentro di loro — regola 2. `repair.board` è una lettura e prende `db`
  // e l'id, come `snapshot.list`; le due mutazioni prendono l'input intero e
  // l'uuid dell'istanza, che finisce in `auction_log.actor_uuid`.
  'repair.board': (input, ctx) => releaseBoard(ctx.db, input.windowId),
  'repair.release': (input, ctx) => releasePlayer(input, ctx.db, ctx.instance.uuid),
  'repair.undoRelease': (input, ctx) => undoRelease(input, ctx.db, ctx.instance.uuid),
```

---

- [ ] **Passo 10: Typecheck, test, e il conteggio dei canali**

```bash
cd /home/edoardocicognani/Code/fanta-help
npm run typecheck && npm test
```

Poi il conteggio, con l'espressione che usa `coverage.test.ts` e non un `grep` che assomiglia
alla forma di un canale — misurato nella spec §11: il `grep` ne conta 65, e due di quelli
canali non sono.

```bash
cd /home/edoardocicognani/Code/fanta-help
npx tsx -e "import {contracts} from './src/shared/contracts'; console.log(Object.keys(contracts).length)"
```

Deve dire **72**: 63 su `main` a `24fc400`, più i sei del Task 5 e i tre di questo. Se dice 66,
i sei del Task 5 non ci sono e questo task è partito troppo presto: fermati e dillo. Se dice 69,
manca uno dei tre di qui.

`npm test` deve dire **464 passed** più i test che i Task 1-2 hanno aggiunto sulle funzioni pure.
Guarda il **totale**, non solo i falliti: un file di test che non compila mostra *meno* test, non
test rossi.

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
aiutanti `player()` e `prova()`.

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
// `created_at` prima e dopo.
const COMPRATO_IL = 1_757_000_000_000
let seq = 0
function compra(team: number, playerId: number, prezzo: number, ruolo: string): void {
  seq += 1
  conn
    .prepare(
      'insert into purchase (uuid,league_id,fanta_team_id,player_id,price,slot_role,sequence,created_at,updated_at)' +
        ' values (?,?,?,?,?,?,?,?,?)',
    )
    .run(`p-${seq}`, lega.id, team, playerId, prezzo, ruolo, seq, COMPRATO_IL, COMPRATO_IL)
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
  const nf = squadra(b, 'Notte Fonda')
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
  const b = releasePlayer({ windowId: W, purchaseId: primaSommer.id, reason: 'still_in_serie_a' }, db, ME)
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
  const vivo = conn.prepare('select role_classic, delisted_at from player where id=?').get(SOMMER) as any
  return `svincolo ${r.slotRole}/${r.reason} · player ${vivo.role_classic}/${vivo.delisted_at} (deve divergere)`
})

/* 4 — la guardia gemella di idx_release_player */
prova('svincolare di nuovo lo stesso -> PLAYER_ALREADY_RELEASED col nome', () =>
  releasePlayer({ windowId: W, purchaseId: primaSommer.id, reason: 'still_in_serie_a' }, db, ME),
)
console.log(`dopo il rifiuto: acquisti ${acquisti()} svincoli ${svincoli()} (devono essere 4 e 1)`)

/* 5 — la ragione confermata sceglie la politica, e le due politiche differiscono */
const pPaleari = conn.prepare('select * from purchase where player_id=?').get(PALEARI) as any
prova('Paleari svincolato come gone (all) -> 12', () => {
  const nf = squadra(releasePlayer({ windowId: W, purchaseId: pPaleari.id, reason: 'gone_from_serie_a' }, db, ME), 'Notte Fonda')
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

/* 6 — l'inverso esatto */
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
prova('annullarlo di nuovo -> RELEASE_MISSING', () => undoRelease({ releaseId: congelato.id }, db, ME))

/* 7 — le porte di fase */
conn.prepare("update repair_window set phase='bidding', releases_closed_at=? where id=?").run(Date.now(), W)
const pDimarco = conn.prepare('select * from purchase where player_id=?').get(DIMARCO) as any
prova('svincolo in bidding -> REPAIR_RELEASES_CLOSED', () =>
  releasePlayer({ windowId: W, purchaseId: pDimarco.id, reason: 'still_in_serie_a' }, db, ME),
)
const svPaleari2 = conn.prepare('select id from player_release where player_id=?').get(PALEARI) as any
prova('annulla in bidding -> REPAIR_RELEASES_CLOSED', () =>
  undoRelease({ releaseId: svPaleari2.id }, db, ME),
)
console.log(`la lavagna si legge lo stesso in bidding: ${releaseBoard(db, W).window.phase}`)

conn.prepare("update repair_window set phase='done', closed_at=? where id=?").run(Date.now(), W)
prova('svincolo a riparazione chiusa -> REPAIR_PHASE_CLOSED', () =>
  releasePlayer({ windowId: W, purchaseId: pDimarco.id, reason: 'still_in_serie_a' }, db, ME),
)
prova('finestra inesistente -> REPAIR_MISSING', () => releaseBoard(db, 9999))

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
4. `RIF … PLAYER_ALREADY_RELEASED :: Gambe Grosse l’ha già svincolato.` — il **codice**, non
   `UNKNOWN`, e il nome dentro la frase. Sotto, `acquisti 4 svincoli 1`: il rifiuto non ha
   lasciato niente a metà.
5. `recuperati 12` e poi `recuperati 6` sullo stesso giocatore e sullo stesso prezzo: è la
   ragione confermata a scegliere la politica.
6. L'inverso: cinque `true` di fila e `slot P` (non `C`, che è quello che il listone ha scritto
   nel frattempo), `credits` di nuovo `307`. Poi `RIF … RELEASE_MISSING`.
7. Due `RIF … REPAIR_RELEASES_CLOSED`, la lavagna che si legge lo stesso in `bidding` — è una
   lettura, non un gesto — un `RIF … REPAIR_PHASE_CLOSED` in `done`, e
   `RIF … REPAIR_MISSING` per la finestra che non c'è.

---

- [ ] **Passo 12: I due versi rotti**

Un harness eseguito in un verso solo stampa i numeri giusti anche col codice rotto. Due
guardie di questo task vanno provate rompendole.

**Primo: la guardia gemella dell'indice.**

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -c "PLAYER_ALREADY_RELEASED" src/main/services/repair.ts   # deve dire 1
perl -0pi -e "s/if \(already\) raise\('PLAYER_ALREADY_RELEASED', \{ team: already\.team \}\)/\/\/ GUARDIA TOLTA APPOSTA/g" src/main/services/repair.ts
grep -c "PLAYER_ALREADY_RELEASED" src/main/services/repair.ts   # deve dire 0, o la mutazione non è avvenuta
bash .claude/skills/prova-servizio/run.sh /tmp/fanta-repair/svincolo.ts
```

La prova 4 deve dire ora
`UNKNOWN :: UNIQUE constraint failed: player_release.window_id, player_release.player_id`. È
quello che l'utente leggerebbe come «Qualcosa non ha funzionato»: la guardia non è decorativa,
traduce l'indice in una frase con dentro il nome della squadra. Il `/g` c'è perché senza,
`perl -0pi` sostituisce **solo la prima occorrenza**, e in questa repo la prima è quasi sempre
dentro un commento — qui il commento sopra la guardia nomina `PLAYER_ALREADY_OWNED`, non
questo codice, ma il conteggio con `grep -c` prima e dopo è ciò che lo stabilisce invece di
sperarlo.

Rimetti la guardia **senza `git`**: `repair.ts` a questo punto ha modifiche non committate del
Task 5 e di questo, e un `git checkout --` le porterebbe via tutte.

```bash
cd /home/edoardocicognani/Code/fanta-help
perl -0pi -e "s|// GUARDIA TOLTA APPOSTA|if (already) raise('PLAYER_ALREADY_RELEASED', { team: already.team })|g" src/main/services/repair.ts
grep -c "GUARDIA TOLTA APPOSTA" src/main/services/repair.ts    # deve dire 0
grep -c "PLAYER_ALREADY_RELEASED" src/main/services/repair.ts  # deve tornare a dire 1
```

**Secondo: che la ragione confermata scelga davvero la politica.** È la mutazione che
`policyFor` esiste per rendere possibile: leggere una delle due politiche direttamente al
punto di chiamata compila, passa i tipi, e su una lega che le ha impostate uguali è
indistinguibile.

```bash
cd /home/edoardocicognani/Code/fanta-help
perl -0pi -e "s/refundOf\(bought\.price, policyFor\(win, input\.reason\)\)/refundOf(bought.price, win.refundStillInSerieA as RefundPolicy)/g" src/main/services/repair.ts
grep -n "win.refundStillInSerieA as RefundPolicy" src/main/services/repair.ts   # deve trovarla
bash .claude/skills/prova-servizio/run.sh /tmp/fanta-repair/svincolo.ts
```

La prova 5 deve dire ora `recuperati 6` dove diceva `recuperati 12`: Paleari confermato «non è
più in Serie A» prende la politica dell'altra ragione, e sei crediti su dodici spariscono senza
che niente fallisca. Rimetti:

```bash
cd /home/edoardocicognani/Code/fanta-help
perl -0pi -e "s/refundOf\(bought\.price, win\.refundStillInSerieA as RefundPolicy\)/refundOf(bought.price, policyFor(win, input.reason))/g" src/main/services/repair.ts
bash .claude/skills/prova-servizio/run.sh /tmp/fanta-repair/svincolo.ts
npm run typecheck && npm test
```

L'ultimo giro dell'harness deve tornare a dire `recuperati 12` **e** `PLAYER_ALREADY_RELEASED`.
Finché non lo dice tutt'e due, il file è ancora mutato e non va committato.

---

- [ ] **Passo 13: Commit**

```bash
cd /home/edoardocicognani/Code/fanta-help
git add src/main/services/repair.ts src/main/ipc/handlers.ts src/shared/contracts.ts src/shared/types.ts src/shared/errors.ts
```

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
togliendo la guardia gemella di idx_release_player il rifiuto torna
UNKNOWN, e leggendo una politica al posto dell'altra Paleari recupera 6
invece di 12 senza che niente fallisca.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 7: Il bruciato attraversa sei punti, e tre non sono sottrazioni

I crediti bruciati da uno svincolo — `price_paid − refund` — devono uscire dal budget di una
squadra ovunque quel budget venga speso, letto, fotografato o confrontato. La spec §7 elenca i
**sei** punti in cui il conto dei crediti è toccato, e la cosa che rende questo task pericoloso è
che **non sono sei sottrazioni**: tre scrivono la sottrazione, uno la scala a rate un acquisto per
volta, e due consumano il risultato senza sottrarre niente. Chi li cercasse tutti e sei come
`budget - spent` ne troverebbe tre, aggiusterebbe quelli, e lascerebbe vivi il quinto e il sesto —
che sono i due che sbagliano in silenzio: una matrice pluriennale che sotto-conta, e uno storico
dei prezzi da cui il prezzo di agosto **sparisce** il giorno che qualcuno svincola.

Il sesto è anche il difetto più grave dell'intera Fase 10, e non riguarda gennaio: riguarda
l'asta di **agosto dell'anno prossimo**, dove `series.priceHistory` stampa «l'anno scorso 47 a
Gambe Grosse» accanto al giocatore che si sta chiamando. Cancellando la riga `purchase` lo
svincolo porta via quel 47 dallo storico che la Fase 9 ha appena costruito, con numeri plausibili
e niente che fallisca.

Il quarto punto è l'unico che **non si tocca**, e il task scrive nel suo docblock perché: chi
arrivasse lì cercando «la quinta sottrazione» la aggiusterebbe, e `planTotals` risponde a un'altra
domanda.

**File:**
- Modifica: `src/main/services/auction.ts:66-100` (`rosterState`: una `select` in più e il tipo di
  ritorno), `:111-160` (`auctionState`: `spent` smette di essere un derivato, nascono `released`,
  `refunded`, `sunk`), e l'import di testa `:1-29`
- Modifica: `src/shared/contracts.ts:657-690` (`auctionTeam` guadagna tre campi)
- Modifica: `src/shared/snapshot.ts:220-231` (`TeamReport`), `:261-292` (`snapshotReport`), e
  l'import di riga 2
- Modifica: `src/shared/domain.ts:1262-1268` (il docblock di `planTotals`, **nessuna riga di
  codice**) e `src/shared/domain.ts:2132-2147` (il docblock di `groupRebuys`, che dichiara un
  doppione impossibile che dopo questo task diventa possibile)
- Modifica: `src/main/services/comparison.ts:196-206` (la lettura dello snapshot per annata) e
  `:230-247` (la cella `spent`)
- Modifica: `src/main/services/price-history.ts:52-88` (il docblock e `readSeriesPurchases`, che
  diventa acquisti ∪ svincoli) e l'import di riga 7
- Modifica: `src/renderer/src/components/PastPrices.tsx:36-37` (il docblock che dichiara «al più
  un acquisto per annata») e `:46` (la `key` della riga)
- Test: `src/shared/snapshot.test.ts` — in fondo al `describe` «i numeri del resoconto», più un
  fissato `releases` accanto agli altri tre in cima al file. Vitest è l'unico posto in cui
  l'aritmetica di questo task si prova: `rosterState`, `auctionState`, `seriesSpending` e
  `readSeriesPurchases` toccano il database, e il guardrail li tiene fuori. Per quelli l'harness
  di `/prova-servizio`, **eseguito nei due versi** ai Passi 12 e 15.

**Interfacce:**

*Consuma*, dai task precedenti di questa fase:
- `src/shared/domain.ts`: `export function sunkOf(pricePaid: number, refund: number): number` e
  `export function creditsOf(budget: number, spent: number, sunk: number): number` — le due
  funzioni pure dell'aritmetica, già scritte e già provate. Questo task **non le riscrive e non
  le duplica**: le importa. `refundOf` non serve qui — il rimborso lo calcola e lo congela
  `repair.release`, e da questo momento in poi è un dato, non una formula.
- `src/main/db/schema.ts`: le tabelle Drizzle `playerRelease` (`player_release`) e `repairWindow`
  (`repair_window`) della migrazione `0005`, con i campi `id`, `uuid`, `windowId`, `fantaTeamId`,
  `playerId`, `purchaseUuid`, `pricePaid`, `refund`, `slotRole`, `reason`, `sequence`, `boughtAt`,
  `createdAt` sulla prima e `leagueId`, `phase`, `minBid`, `baseVersion`, `baseSequence` sulla
  seconda. `playerRelease.slotRole` è attesa tipizzata come `purchase.slotRole`
  (`text('slot_role', { enum: ROLES })`, `schema.ts:401`): se arriva come `text` nuda il
  compilatore lo dice al Passo 4, e la riparazione è un `as ClassicRole` con accanto il perché.
- `src/shared/snapshot.ts`: la quarta chiave `repair` dentro `snapshotContent`, opzionale, con
  `releases: { uuid, teamUuid, playerIdentityKey, playerName, playerTeam, purchaseUuid, sequence,
  pricePaid, refund, slotRole, reason }[]`. **È una precondizione dura** e il Passo 1 la verifica
  prima di ogni altra cosa: senza quel campo il punto 3 non compila.

*Consuma*, dal codice che c'era già:
- `RosterState = { credits, filled, slots }` e `maxBid(r: RosterState, minBid: number): number` da
  `@shared/domain` — **nessuno dei due cambia**, ed è il punto: il tipo di ritorno di `rosterState`
  si allarga per intersezione, quindi ogni chiamante che oggi passa `state` a `maxBid`, a
  `checkPurchase` o a `rosterAnomalies` continua a compilare senza una riga toccata.
- `snapshotReport(content: SnapshotContent): SnapshotReport` e `TeamReport` da `@shared/snapshot`,
  letti da tre posti: `ReportView.tsx:165`, `workbook.ts:65`, `comparison.ts:204`.
- `readSnapshot(on, leagueId, version?)` e `listSnapshots(on, leagueId)` da
  `src/main/services/snapshot.ts`.
- `CarriedPurchase` (sette campi) e `readSeriesPurchases(on: Reader, seriesId: number)` da
  `src/main/services/price-history.ts`, con i suoi due consumatori: `priceHistory` nello stesso
  file e `seriesRebuys` in `comparison.ts:281`.

*Produce*, per i task che vengono dopo:
- `src/main/services/auction.ts`:
  ```ts
  function rosterState(
    on: Reader, teamId: number, budget: number,
    slots: Record<ClassicRole, number>, except?: number,
  ): RosterState & { spent: number; sunk: number }
  ```
  — non esportata (resta interna al servizio d'asta), ma la **forma del ritorno** è il contratto
  che i task dell'asta di riparazione consumano: `state.credits` è già al netto del bruciato,
  quindi `maxBid`, `checkPurchase` e `rosterAnomalies` diventano giusti senza cambiare una riga.
- `src/shared/contracts.ts`, dentro `auctionTeam`, tre campi nuovi obbligatori:
  `released: z.number().int()`, `refunded: z.number().int()`, `sunk: z.number().int()`, e `spent`
  che smette di essere `budget − credits`. Chi disegna la schermata degli svincoli e il resoconto
  di gennaio legge questi.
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
  Il resoconto di gennaio (§6 gesto 11) e il foglio «Svincoli» dell'XLSX leggono i tre campi nuovi.
- `src/main/services/price-history.ts`: `readSeriesPurchases` torna **acquisti ∪ svincoli**, con
  `CarriedPurchase` fermo a sette campi. È l'invariante 34.

---

- [ ] **Passo 1: le tre precondizioni, misurate invece che ricordate**

Questo task si aggancia a tre cose scritte da altri, e ognuna ha un modo silenzioso di non
esserci. Verificale tutte e tre **prima** di scrivere una riga:

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -n "export function sunkOf\|export function creditsOf" src/shared/domain.ts
grep -n "repair" src/shared/snapshot.ts | head
grep -n "export const playerRelease\|export const repairWindow" src/main/db/schema.ts
```

Atteso: una riga per `sunkOf` e una per `creditsOf`; dentro `snapshot.ts` la chiave
`repair: snapshotRepair.optional()` dentro `snapshotContent`; due righe di `schema.ts`.

Se manca `repair` in `snapshot.ts`, **fermati e dillo**: i Passi 6-9 non compilano, e scriverne
una versione propria vorrebbe dire due definizioni della stessa cosa, che è la regola 3 di casa.
Il resto del task (punti 1, 2, 4, 5, 6) è indipendente e si può fare lo stesso.

Poi la linea di partenza dei test, che serve al Passo 8 per distinguere «guardia inerte» da «file
scartato»:

```bash
npm test 2>&1 | tail -4
```

Atteso oggi: `Test Files  19 passed (19)` · `Tests  464 passed (464)`.

- [ ] **Passo 2: punto 1 — `rosterState` impara a leggere gli svincoli**

Apri `src/main/services/auction.ts` e guarda le righe 66-100 prima di cambiarle: la funzione fa una
`select` sugli acquisti, conta gli slot pieni, somma i prezzi, e chiude con
`return { credits: budget - spent, filled, slots }` alla riga 99. È la prima delle tre sottrazioni.

In cima al file, nell'import da `@shared/domain` (riga 4-15, lista alfabetica), aggiungi
`creditsOf` fra `checkPurchase` e `freeSlots`, e `sunkOf` fra `maxBid` e `totalSlots`. Nell'import
da `../db/schema` (righe 21-30, anch'esso alfabetico) aggiungi `playerRelease` fra `player` e
`purchase`, e `repairWindow` fra `purchase` e `serieATeam`.

Poi sostituisci il corpo della funzione. Il docblock del parametro `except` **resta com'è**, parola
per parola: dice una cosa vera che questo task non cambia.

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

Questo è il punto che nessuno aveva elencato, e il modo in cui sbaglia è il peggiore. Riga 153:

```ts
      spent: row.budget - state.credits,
```

È la stessa sottrazione **girata**. Finché `credits` era `budget − spent` quel campo valeva
davvero «spesi»; dal Passo 2 vale «spesi + bruciati», il typecheck tace, il campo continua a
esistere, e nessuno se ne accorge. Misurato adesso, prima di toccarlo: `auctionTeam.spent` ha
**zero lettori nel renderer**. I soli `.spent` che l'interfaccia legge sono `cell.spent` in
`SpendingView.tsx:145`, `team.spent` e `team.byRole[role].spent` in `ReportView.tsx:321` e `:345`,
e `totals.spent` in `PlansView.tsx:270` — nessuno dei quattro viene da `auction.state`. Un campo
sbagliato che nessuno legge è precisamente quello che resta sbagliato per un anno.

Prima il contratto. In `src/shared/contracts.ts`, dentro `auctionTeam` (riga 657 in poi), sostituisci
la riga `spent: z.number().int(),` con:

```ts
  /**
   * Quello che la squadra ha davvero speso in acquisti vivi.
   *
   * Somma vera e non `budget − credits`: dalla Fase 10 i crediti sono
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

Poi il servizio. In `auctionState`, dopo la `select` degli acquisti (`const bought = …`, righe
118-140) e prima di `const rosters = teams.map(…)`, aggiungi:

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

e dentro `teams.map((team) => { … })`, subito dopo `const state = rosterState(…)`:

```ts
    const gone = releases.filter((r) => r.fantaTeamId === team.id)
```

Infine, nell'oggetto reso, sostituisci la riga 153 e le due che la circondano con:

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

Atteso: **verde**. Se `playerRelease.slotRole` non fosse tipizzata con `{ enum: ROLES }` il
compilatore lo direbbe al Passo 10, non qui — questo passo prova solo che i tre campi nuovi del
contratto sono riempiti e che nessun chiamante di `rosterState` si è rotto per l'intersezione.

Se il typecheck nomina `AssignPanel.tsx`, `ReviewView.tsx` o `Controls.tsx`, **non aggiustarli
qui**: leggilo come il segnale che stai calpestando il task del pavimento del prezzo, e fermati.
Questo task non tocca `checkPurchase` e non tocca il renderer dell'asta.

- [ ] **Passo 5: guarda cosa hai appena cambiato nel renderer senza toccarlo**

Non è un passo decorativo: è la ragione per cui i punti 1 e 2 bastano da soli.

```bash
grep -n "rosterAnomalies(" -A 4 src/renderer/src/features/review/ReviewView.tsx \
  src/renderer/src/features/review/Controls.tsx
```

Atteso: due siti che costruiscono un `RosterState` a mano con `{ credits: t.credits, filled:
t.filled, slots: state.slots }`. Da adesso quel `credits` è al netto del bruciato, quindi
`OVER_BUDGET` scatta su una squadra che ha bruciato più di quanto le restava — senza che nessuno
abbia scritto una riga nel renderer. Annotalo: è il caso da guardare a mano quando l'app girerà.

- [ ] **Passo 6: punto 3 — il test rosso del resoconto, con valori d'oro**

TDD, e valori d'oro invece di confronti fra due uscite della stessa funzione: il `CLAUDE.md` lo
elenca fra i cinque modi in cui la prova mente.

In `src/shared/snapshot.test.ts`, sotto il fissato `purchases` (riga 76-98) e prima di
`const content: SnapshotContent = { league, teams, purchases }`, aggiungi il quarto fissato:

```ts
/**
 * Una riparazione con due svincoli, uno per politica.
 *
 * I due `refund` sono diversi apposta, e non per varietà: con la stessa cifra
 * uno scambio fra le due politiche sarebbe invisibile per costruzione — è la
 * trappola dei due campi di un fissato con lo stesso valore. `47 → 24` è la
 * risposta 4 della spec (metà, al più vicino), `31 → 31` è «tutto».
 *
 * `Martinez L.` è svincolato da Real Fanta, che l'aveva pagato 47: dopo lo
 * svincolo la sua riga d'acquisto non esiste più, ed è per questo che `spent`
 * non lo conta e `players` nemmeno. È quello che succede nel database, non una
 * semplificazione del fissato.
 */
const releases: NonNullable<SnapshotContent['repair']>['releases'] = [
  {
    uuid: 'ff31',
    teamUuid: 'aa01',
    playerIdentityKey: 'fc-2170',
    playerName: 'Martinez L.',
    playerTeam: 'Inter',
    purchaseUuid: 'cc19',
    sequence: 1,
    pricePaid: 47,
    refund: 24,
    slotRole: 'A',
    reason: 'still_in_serie_a',
  },
  {
    uuid: 'gg32',
    teamUuid: 'bb02',
    playerIdentityKey: 'fc-2431',
    playerName: 'Dimarco',
    playerTeam: 'Inter',
    purchaseUuid: 'dd20',
    sequence: 2,
    pricePaid: 31,
    refund: 31,
    slotRole: 'D',
    reason: 'gone_from_serie_a',
  },
]

/** La stessa lega dopo la riparazione: i due acquisti sono spariti, gli svincoli restano. */
const riparata: SnapshotContent = {
  league,
  teams,
  purchases: [],
  repair: {
    baseVersion: 1,
    minBid: 1,
    refundStillInSerieA: 'half',
    refundGoneFromSerieA: 'all',
    releases,
  },
}
```

Poi, in fondo al `describe('i numeri del resoconto, documento 2 §4.11', …)` — dopo il test
dell'acquisto orfano, riga 322 — aggiungi:

```ts
  /**
   * L'identità che regge tutto: `budget = spesi + bruciati + in mano`.
   *
   * Il rimborso **non è un addendo**: è la parte della spesa che si annulla. Real
   * Fanta ha pagato 47 e ne ha ripresi 24, quindi ne ha bruciati 23 e ne ha in
   * mano 477. Bomber Team ha ripreso tutto: zero bruciati, 500 in mano, e i suoi
   * numeri sono la prova che la politica «tutto» non lascia residui.
   */
  it('scala i crediti bruciati da un’annata con una riparazione', () => {
    const r = snapshotReport(riparata)
    expect(r.teams.map((t) => [t.name, t.players, t.spent, t.released, t.refunded, t.sunk, t.left])).toEqual([
      ['Real Fanta', 0, 0, 1, 24, 23, 477],
      ['Bomber Team', 0, 0, 1, 31, 0, 500],
    ])
    expect(r.teams[0].byRole.A).toEqual({ spent: 0, players: 0, sunk: 23 })
    expect(r.teams[1].byRole.D).toEqual({ spent: 0, players: 0, sunk: 0 })
  })

  /**
   * La scomposizione per reparto non litiga col totale, ed è il motivo per cui
   * `sunk` è un campo suo dentro `byRole` invece di finire dentro `spent`:
   * P+D+C+A di `spent` continua a sommare `spent`, e chi vuole «i crediti usciti
   * dal reparto» somma le due colonne.
   */
  it('tiene il bruciato fuori da `spent`, per reparto e in totale', () => {
    // Real Fanta ha bruciato 23 in attacco e ha ancora un portiere da 12 in
    // rosa: senza una spesa viva accanto al bruciato la somma per reparto
    // farebbe zero uguale a zero, che è vero per qualunque implementazione.
    const mista: SnapshotContent = {
      ...riparata,
      purchases: [
        {
          uuid: 'ee21',
          teamUuid: 'aa01',
          playerIdentityKey: 'fc-2500',
          playerName: 'Sommer',
          playerTeam: 'Inter',
          price: 12,
          slotRole: 'P',
        },
      ],
    }
    const [reale] = snapshotReport(mista).teams
    const perReparto = (['P', 'D', 'C', 'A'] as const).reduce((n, role) => n + reale.byRole[role].spent, 0)
    expect([reale.spent, perReparto, reale.sunk, reale.left]).toEqual([12, 12, 23, 465])
    expect(reale.byRole.A).toEqual({ spent: 0, players: 0, sunk: 23 })
  })

  /**
   * «Chi ha chiuso con più crediti in mano» legge `left`, e dopo una
   * riparazione `left` non è più `budget − spent`: senza il bruciato la
   * classifica premierebbe chi ha svincolato di più.
   */
  it('nomina il più ricco al netto del bruciato', () => {
    expect(snapshotReport(riparata).richest?.name).toBe('Bomber Team')
  })

  /** Un'annata senza riparazione: i tre campi nuovi sono zero, non `undefined`. */
  it('senza riparazione i tre campi nuovi valgono zero', () => {
    const r = snapshotReport(content)
    expect(r.teams.map((t) => [t.released, t.refunded, t.sunk])).toEqual([
      [0, 0, 0],
      [0, 0, 0],
    ])
    expect(r.teams[0].byRole.A.sunk).toBe(0)
  })

  /** Uno svincolo che nomina una squadra che non c'è, come già l'acquisto orfano. */
  it('scarta uno svincolo orfano invece di sommarlo a nessuno', () => {
    const orfano: SnapshotContent = {
      ...riparata,
      repair: {
        baseVersion: 1,
        minBid: 1,
        refundStillInSerieA: 'half',
        refundGoneFromSerieA: 'all',
        releases: [...releases, { ...releases[0], uuid: 'hh33', teamUuid: 'zz99' }],
      },
    }
    expect(snapshotReport(orfano).teams.reduce((n, t) => n + t.sunk, 0)).toBe(23)
  })
```

- [ ] **Passo 7: eseguilo e guarda che fallisca**

```bash
npm test -- snapshot.test.ts 2>&1 | tail -20
```

Atteso: **rosso**, e leggi *come*. Se il file non compila — `Property 'released' does not exist on
type 'TeamReport'` — Vitest lo scarta e il totale **cala** da 24: è una prova non eseguita, non una
guardia inerte, ed è il caso normale qui perché i test citano campi che ancora non esistono.
Guarda il totale, non solo i falliti.

- [ ] **Passo 8: punto 3 — `snapshotReport` scala il bruciato a rate**

In `src/shared/snapshot.ts`, riga 2, l'import da `./domain` diventa:

```ts
import { CLASSIC_ROLES, sunkOf, type ClassicRole } from './domain'
```

Poi `TeamReport` (riga 220). Il docblock esistente dice che `left` è `budget − spent`: **è la
frase da correggere**, non solo i campi.

```ts
/**
 * Quanto ha speso una squadra, per ruolo e in tutto.
 *
 * `left` sono i crediti rimasti in mano, e dalla Fase 10 sono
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

Dentro `snapshotReport`, l'inizializzazione (righe 266-274) guadagna i tre campi e il `sunk` per
reparto:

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

e subito **dopo** il ciclo sugli acquisti (dopo la riga `role.players += 1` e la sua graffa, riga
289), prima di `const teams = [...byUuid.values()]…`:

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
   * diversi per l'impronta e lo stesso caso per questo conto.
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
npm test -- snapshot.test.ts 2>&1 | tail -6
```

Atteso: `Tests  29 passed (29)` — i 24 di prima più i cinque nuovi.

- [ ] **Passo 9: rompi le due guardie nuove e verifica che i test se ne accorgano**

Il `CLAUDE.md` lo impone, e qui la posta è alta: uno scambio fra `refund` e `pricePaid` produce
numeri plausibili in tutte e due le direzioni.

Scrivi le mutazioni in un TSV nella cartella temporanea della sessione:

```
il bruciato non scala i crediti rimasti	s/    team\.left -= sunk\n//
bruciato e rimborso scambiati	s/const sunk = sunkOf\(gone\.pricePaid, gone\.refund\)/const sunk = sunkOf(gone.refund, gone.pricePaid)/
il bruciato finisce dentro la spesa del reparto	s/team\.byRole\[gone\.slotRole\]\.sunk \+= sunk/team.byRole[gone.slotRole].spent += sunk/
gli svincoli orfani si sommano lo stesso	s/    if \(!team\) continue\n    const sunk = sunkOf/    const sunk = sunkOf/
```

Attenzione alla terza riga: l'espressione è ancorata alla riga del dato e non al valore nudo,
perché `sunk` compare cinque volte in quel blocco e `perl -0pi -e 's///'` senza `/g` sostituisce la
**prima**. Contale prima di lanciare:

```bash
grep -c "sunk" src/shared/snapshot.ts
bash .claude/skills/muta/muta.sh src/shared/snapshot.ts /tmp/…/mutazioni.tsv src/shared/snapshot.test.ts
```

Atteso: quattro `uccisa (N falliti)`. Una `SOPRAVVISSUTA` va capita prima di andare avanti; un
`FILE SCARTATO` vuol dire che la mutazione ha rotto la sintassi e non è mai stata eseguita — il
totale cala da 29 e non è una guardia inerte.

- [ ] **Passo 10: commit dei primi tre punti**

```bash
git add src/main/services/auction.ts src/shared/contracts.ts src/shared/snapshot.ts src/shared/snapshot.test.ts
```

```bash
git commit -m "$(cat <<'EOF'
I crediti bruciati escono dal budget nei primi tre punti che li attraversano

`rosterState` legge gli svincoli e chiude con `creditsOf`, e da lì il numero
netto arriva a `maxBid`, `checkPurchase` e `rosterAnomalies` senza che nessuno
dei tre cambi una riga. `auctionState` smette di girare la sottrazione: `spent`
era `budget − credits`, e appena i crediti perdono il bruciato quel campo vale
«spesi piu' bruciati» senza che niente fallisca — misurato, non lo legge nessun
componente, che e' il modo in cui sarebbe rimasto sbagliato per un anno. Il
resoconto scala `left` una rata per volta, un acquisto o uno svincolo, e tiene
il bruciato fuori da `spent` cosi' i quattro reparti continuano a sommare il
totale.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Se il permesso su `git add` viene negato, **non è stato eseguito niente**: guarda `git status`
prima di rilanciare, o il commit successivo prende l'indice vecchio e sembra riuscito senza i file.

- [ ] **Passo 11: punto 4 — misura il 290% invece di citarlo**

`planTotals` è la quinta sottrazione **che non è la stessa domanda**, e il docblock deve dirlo con
un numero misurato, non con un aggettivo. Calcolalo:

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
console.log('griglia', planTotals(items, DEFAULT_SLOTS, 500).slotsTotal)
console.log('col budget  ', planTotals(items, DEFAULT_SLOTS, 500).byRole.C.budgetShare)
console.log('coi residui ', planTotals(items, DEFAULT_SLOTS, 50).byRole.C.budgetShare)
"
```

Atteso, verificato: `griglia 25` · `col budget 0.29` · `coi residui 2.9`. Cioè il 29% diventa il
**290%** passando i crediti residui al posto del budget — un piano da 145 crediti di centrocampo
confrontato con i 50 rimasti in mano.

Ora scrivi il docblock. Va **sopra** `export function planTotals` (riga 1269), sotto il tipo
`PlanTotals`, e non cambia una riga di codice:

```ts
/**
 * I totali del piano, e la sottrazione che **non** è quella dei crediti.
 *
 * `budget − spent` è scritto qui e resta scritto qui: non diventa `creditsOf` e
 * non impara cosa sia uno svincolo. Le ragioni sono due, e la prima da sola non
 * basterebbe.
 *
 * Un piano non ha una squadra. `plan` non ha nessun `fanta_team_id`, e il suo
 * unico chiamante passa il budget della lega (`PlansView.tsx:246`,
 * `planTotals(items, slots, league.budget)`): non c'è nessuna rosa da cui
 * leggere né una spesa né un bruciato.
 *
 * E `slotsTotal` è `totalSlots(slots)`, cioè la griglia **intera** da 25 caselle,
 * non gli slot ancora liberi. Passare qui i crediti residui confronterebbe i
 * soldi di tre slot col costo di venticinque: misurato su un piano da 500
 * crediti con 145 di centrocampo, `byRole.C.budgetShare` passa da 0,29 a **2,9**,
 * cioè un centrocampo al 290% del budget in una barra che disegna percentuali.
 *
 * Chi arriva qui cercando «la quinta sottrazione dei crediti» ha trovato la
 * funzione sbagliata: quella è `creditsOf`, e i suoi consumatori stanno in
 * `auction.ts` e in `snapshot.ts`.
 */
```

- [ ] **Passo 12: punto 5 — la matrice pluriennale, e l'intestazione che diceva già la verità**

Apri `src/main/services/comparison.ts:196-206`. Prima di cambiare qualcosa, **verifica il fatto
che la spec dà per da fare**:

```bash
sed -n '43,58p' src/renderer/src/features/comparison/frame.tsx
grep -n "listSnapshots(on, a.leagueId)\[0\]?.version" src/main/services/comparison.ts
```

Atteso: `AnnataHead` stampa già `versione ${annata.version}` sotto ogni colonna (`frame.tsx:54`,
montata da `SpendingView.tsx:103` e da `RebuysView.tsx:104`), e `frameOf` calcola quel `version`
come `listSnapshots(…)[0]?.version`, cioè la più alta. **L'intestazione che la spec §7 punto 5
chiede esiste già**, ed è arrivata con la Fase 9. Ma esiste come *accordo*: due letture
indipendenti che dicono «l'ultima» e che oggi coincidono. Rendila un'identità — una riga sola:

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

Poi la cella, righe 236-246:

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
         * I quattro reparti la seguono perché la vista li disegna sotto il
         * totale nella stessa colonna (`SpendingView.tsx:127-150`): sommando
         * `spent` in alto e `spent + sunk` in basso, P+D+C+A non farebbe il
         * totale sotto gli occhi di chi guarda.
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
npm run typecheck && npm test 2>&1 | tail -4
```

Atteso: verde, `Tests  469 passed (469)`.

- [ ] **Passo 13: punto 6 — l'harness che mostra il difetto, prima di aggiustarlo**

È il verso rotto, e va eseguito **adesso**, con la union ancora da scrivere: un harness che stampa
i numeri giusti li stamperebbe identici col codice rotto.

```bash
cp .claude/skills/prova-servizio/harness.ts /tmp/…/scratchpad/h34.ts
```

In fondo al file, al posto del `console.log` finale, scrivi:

```ts
import { priceHistory, readSeriesPurchases } from '/home/edoardocicognani/Code/fanta-help/src/main/services/price-history'

/*
  Due annate della stessa lega pluriennale, lo stesso giocatore in tutte e due i
  listoni con la stessa `identity_key` — che è il perno del giunto — e in quella
  vecchia una riparazione che se l'è portato via.

  Le righe si seminano con SQL grezzo e non con i servizi: qui non si prova
  nessuna scrittura, si prova una lettura, e passare da `repair.release` legherebbe
  questa misura a un altro task.
*/
conn.exec(`
  insert into league_series (id,uuid,name,created_at) values (1,'s1','Lega degli amici',1);

  insert into league (id,uuid,series_id,season_id,name,mode,auction_format,budget,min_bid,defense_modifier,status,created_at,updated_at)
  values (1,'l1',1,'2025-26','Annata vecchia','classic','call',500,1,0,'closed',1,1),
         (2,'l2',1,'2026-27','Annata nuova','classic','call',500,1,0,'auction',1,1);

  insert into fanta_team (id,uuid,league_id,name,manager,color,is_mine,order_index,created_at,updated_at)
  values (1,'t1',1,'Gambe Grosse',null,null,1,0,1,1),
         (2,'t2',1,'Notte Fonda',null,null,0,1,1,1);

  insert into player (id,season_id,serie_a_team_id,identity_key,source_id,name,name_normalized,role_classic,penalty_taker)
  values (900,'2025-26',2,'fc-900','900','Dimarco','dimarco','D',0),
         (901,'2026-27',1,'fc-900','900','Dimarco','dimarco','D',0);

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

```bash
bash .claude/skills/prova-servizio/run.sh /tmp/…/scratchpad/h34.ts
```

Atteso **adesso**, ed è il difetto:

```
--- acquisti ∪ svincoli, come li vede il giunto
--- lo storico che l'asta di agosto stampa accanto al giocatore
OK   priceHistory sull’annata nuova  []
```

Zero righe: il giocatore è stato pagato 47 crediti nel 2025-26, la lega lo ricorda in
`player_release`, e la colonna «l'anno scorso» è **vuota**. Nessun errore, nessun rifiuto, nessun
test rosso. Scrivi l'uscita da qualche parte: è il verso rotto, e il Passo 15 la confronta.

- [ ] **Passo 14: punto 6 — il giunto diventa acquisti ∪ svincoli**

In `src/main/services/price-history.ts`, riga 7, l'import da `../db/schema` diventa:

```ts
import { fantaTeam, league, player, playerRelease, purchase, repairWindow } from '../db/schema'
```

Poi il docblock di `readSeriesPurchases` (righe 52-69). La frase da correggere è quella che
dichiara «Un giocatore ha al più un acquisto per annata»: dopo la Fase 10 ne ha al più uno **vivo**.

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
 * gennaio viene dopo l'acquisto di agosto invece che a caso. `sequence` ordina e
 * basta: fuori da qui non serve a nessuno dei due consumatori, e aggiungerla a
 * `CarriedPurchase` la farebbe passare per un dato.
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

L'ordinamento è in memoria e non più in SQL, e le due `orderBy` spariscono: un `ORDER BY` per
query non ordina l'unione, e due liste ordinate concatenate non sono una lista ordinata.

- [ ] **Passo 15: rilancia l'harness, nel verso giusto**

```bash
bash .claude/skills/prova-servizio/run.sh /tmp/…/scratchpad/h34.ts
```

Atteso adesso:

```
--- acquisti ∪ svincoli, come li vede il giunto
  2025-26  Dimarco  47  Gambe Grosse
--- lo storico che l'asta di agosto stampa accanto al giocatore
OK   priceHistory sull’annata nuova  [{"playerId":901,"seasonId":"2025-26","price":47,"teamName":"Gambe Grosse"}]
```

Il 47 è tornato. **La differenza fra questa uscita e quella del Passo 13 è la prova**: i numeri di
adesso, presi da soli, sarebbero identici a quelli di un codice che non ha mai perso niente.

Poi il caso del doppione, che il Passo 16 documenta. Aggiungi in fondo all'harness un acquisto di
gennaio nella **stessa** annata, fatto da un'altra squadra, con una sequenza più alta:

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

Atteso, **in quest'ordine**:

```
  2025-26  Dimarco  47  Gambe Grosse
  2025-26  Dimarco  90  Notte Fonda
```

Agosto prima, gennaio dopo, perché la sequenza congelata dello svincolo è più bassa di quella
dell'acquisto nuovo. Due righe per la stessa annata: è il fatto che il Passo 16 va a scrivere nei
tre docblock che dichiarano il contrario.

- [ ] **Passo 16: i tre docblock che dichiarano un doppione impossibile**

La spec ne nomina due. Cercandoli si trova che sono **tre**, e il terzo è quello che decide
davvero qualcosa.

*Primo*, già riscritto al Passo 14 (`price-history.ts`).

*Secondo*, `src/shared/domain.ts:2132-2147`, il docblock di `groupRebuys`. Dice per esteso: «at
most one purchase per cell … There is no branch for the duplicate because there is no duplicate».
Il ramo continua a non esserci — `cells[at] = buy` sovrascrive — ma adesso il doppione esiste, e
quale delle due righe sopravviva dipende dall'ordine in cui arrivano. Sostituisci il secondo
capoverso con:

```
 * One cell per annata, and **the last row wins** when an annata holds two.
 *
 * Until phase 10 there could not be two: `player` is unique on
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

*Terzo*, `src/renderer/src/components/PastPrices.tsx`. La spec lo dà a riga 32; sul checkout è la
**37**, dentro il docblock che va da 4 a 42 — aprilo e guarda, non contare. La riga dice:
«`key={r.seasonId}`: unico perché l'invariante 18 dà un'annata per stagione per lega e
`idx_purchase_player` un acquisto per giocatore per annata». Da adesso è falsa, e non è una nota:
è la chiave di React di una lista che può avere due righe uguali. Sostituisci quelle due righe con:

```
 * `key`: la stagione non basta più. Un giocatore ha al più un acquisto **vivo**
 * per annata, ma un'annata con una riparazione ne porta due righe — quella di
 * agosto congelata nello svincolo, quella di gennaio di chi se l'è ripreso — e
 * le due possono coincidere in tutto: il pavimento di chi ricompra un giocatore
 * che aveva già è esattamente la cifra che aveva pagato, quindi stessa
 * stagione, stessa squadra, stesso prezzo. Nemmeno i tre campi insieme sarebbero
 * unici; la posizione lo è, e questa lista non viene mai riordinata sul posto —
 * `byPlayerNewestFirst` la ricostruisce a ogni giocatore. Le due righe escono
 * nell'ordine in cui i fatti sono successi, agosto prima.
```

e la riga 46:

```tsx
      {rows.map((r, i) => (
        <li key={`${r.seasonId}·${i}`} className="text-base text-fg-muted">
```

```bash
npm run typecheck && npm run lint && npm test 2>&1 | tail -4
```

Atteso: verde, `Tests  469 passed (469)`.

- [ ] **Passo 17: rileggi la tua modifica come se fosse di un altro**

Tre controlli che costano un minuto e prendono i difetti che il typecheck non vede.

Uno: nessuna delle sei sedi è rimasta indietro.

```bash
grep -n "budget - spent\|budget - state.credits\|row.budget -" src/main/services/auction.ts
grep -rn "found.spent" src/main/services/comparison.ts
```

Atteso: **nessuna riga** dal primo comando (`creditsOf` ha preso il posto della sottrazione e
`spent` non è più un derivato); dal secondo, solo la riga `found.spent + found.sunk`.

Due: la parola «bruciati» non è ancora arrivata a schermo, e va bene così — questo task calcola,
non disegna. Verifica che non ci sia finita per sbaglio del testo inglese:

```bash
grep -rn "sunk\|released\|refunded" src/renderer/src --include=*.tsx
```

Atteso: **niente**. I lettori di quei tre campi nascono nei task delle schermate.

Tre: i giudizi di quantità. Rileggi i docblock che hai scritto cercando ogni frase che dice
«sempre», «mai», «al più uno», «nessuno»: ognuna è un numero travestito da aggettivo. Le due di
questo task sono misurate — «zero lettori di `auctionTeam.spent`» al Passo 3 e il 290% al Passo 11
— e le altre sono citazioni di indici che si possono aprire in `schema.ts`.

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
fallisse. Adesso legge acquisti unione svincoli, ordinati per la sequenza che lo
svincolo tiene congelata, quindi dentro un'annata agosto viene prima di gennaio.
Tre docblock dichiaravano che un doppione per annata non puo' esistere — il
giunto, `groupRebuys` e la lista dei prezzi passati, che ci appoggiava sopra la
chiave di React — e adesso dicono quale delle due righe vince e perche'.

La matrice della spesa somma i bruciati al totale e ai quattro reparti, o le
righe non farebbero piu' la somma sotto gli occhi di chi guarda, e legge la
versione che la sua intestazione dichiara invece di richiedere «l'ultima».
`planTotals` resta la sottrazione che non e' quella dei crediti, e il suo
docblock adesso lo dice col numero misurato: passandogli i residui, il
centrocampo uscirebbe al 290% del budget.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

**Criterio di fine.** `npm run typecheck` e `npm run lint` verdi, `npm test` a 469, l'harness del
Passo 15 che stampa il 47 dove il Passo 13 stampava `[]`, e i sei punti del §7 tutti visitati: tre
cambiati, uno documentato apposta per non essere cambiato, e i due che consumavano il risultato
senza sottrarre riportati a dire la verità.

---

### Task 8: Chi si può comprare a gennaio, e a che prezzo minimo

Fin qui la finestra esiste, si apre, congela gli svincoli e li chiude. Ma l'asta
di gennaio è ancora l'asta di agosto: `assign` compra chiunque a qualunque
prezzo sopra il minimo dell'annata, `purchase.delete` restituisce il 100% dei
crediti con due clic, e il pannello calcola da sé se una violazione blocca. Sono
tre invarianti che mancano — la **29** (chi si può comprare), la **30** (a che
prezzo minimo) e la **31** (chi rifiuta e chi avvisa) — più la **25**, che chiude
la porta di servizio della risposta 9.

E una di queste è una **correzione**, non un'aggiunta. `handlers.ts:168` e
`contracts.ts:59` dichiarano oggi che un giocatore uscito dal listone «nobody can
buy one»: è falso e misurato — Paleari è stato marcato `delisted_at` il 5
settembre 2026 alle 21:18Z e comprato il giorno dopo alle 12:59Z. `assign` non
guarda `delistedAt` da nessuna parte (`auction.ts:419-425`). Chi progettasse
leggendo `contracts.ts`, che è il documento del confine, concluderebbe il
contrario di quello che il codice fa. I due commenti vanno riscritti qui, nello
stesso task che scrive per la prima volta un divieto vero.

**File:**
- Modifica: `src/main/services/repair.ts` — `requireBuyableInWindow`, se i task
  precedenti non l'hanno già lasciata (Passo 1 lo accerta)
- Modifica: `src/main/services/auction.ts:2` (import di drizzle), `:4-15`
  (import da `@shared/domain`), `:17` (import da `@shared/types`), `:20-29`
  (import dello schema e del servizio), `:111-116` (`auctionState`, la testa),
  `:146` (`maxBid` della board), `:217-228` (l'oggetto di risposta),
  `:295-318` (le guardie), `:405-449` (`assign`), `:609-625` (`purchaseOf`),
  `:645-696` (`updatePurchase`), `:740-745` (`deletePurchase`)
- Modifica: `src/shared/errors.ts:497` (i quattro codici, in fondo a
  `errorMessages`, prima del `} as const`)
- Modifica: `src/shared/contracts.ts:59` (il commento che mente),
  `src/shared/contracts.ts:702` (i due campi nuovi di `auctionState`)
- Modifica: `src/main/ipc/handlers.ts:165-169` (l'altra metà dello stesso
  commento)
- Modifica: `src/renderer/src/features/auction/AssignPanel.tsx:8` (import),
  `:252-286` (il ternario che sparisce), `:526` (il segnaposto del prezzo)
- Modifica: `src/renderer/src/features/review/Controls.tsx:36`
- Modifica: `src/renderer/src/features/review/ReviewView.tsx:222` e `:225`
- Test: nessun `*.test.ts` nuovo — le funzioni pure di questo task non esistono
  (l'aritmetica è già in `bidBounds`, che ha i suoi test dal Task 2), e quello
  che qui si può sbagliare vive tutto dentro una transazione. Restano verdi
  `src/main/ipc/coverage.test.ts` (nessun canale nuovo: **72 restano 72**) e
  `src/shared/domain.test.ts`. La prova vera è l'harness di `/prova-servizio` del
  Passo 13, scritto **nei due versi**.

**Interfacce:**

*Consuma, dai task precedenti:*
- Da `@shared/domain`: `bidBounds(minBid: number, paidByThisTeam: number | null): BidBounds`,
  il tipo `BidBounds = { floor: number; reserve: number; floorFrom: 'league' | 'repurchase' }`,
  la firma nuova `checkPurchase(r: RosterState, role: ClassicRole, price: number, bid: BidBounds, severity: 'blocking' | 'advisory'): Violation[]`,
  il tipo `RepairPhase` e la costante `REPAIR_PHASES`.
- Da `@shared/types`: `RepairWindow` (i tredici campi della finestra:
  `id, uuid, leagueId, phase, openedFrom, baseVersion, baseSequence, minBid,
  refundStillInSerieA, refundGoneFromSerieA, openedAt, releasesClosedAt, closedAt`).
- Da `../db/schema`: le tabelle `repairWindow` e `playerRelease` della migrazione
  `0005`, con le colonne `repairWindow.leagueId`, `repairWindow.phase`,
  `repairWindow.minBid`, `repairWindow.baseSequence`, `playerRelease.windowId`,
  `playerRelease.playerId`, `playerRelease.fantaTeamId`, `playerRelease.pricePaid`,
  `playerRelease.reason`.
- Da `@shared/errors`: `raise`, e il messaggio `BELOW_REPURCHASE_FLOOR` con il suo
  ramo dentro `violationMessage` (li porta il task che ha scritto la quinta
  variante di `Violation`).
- Dal codice di oggi: `frozen`, `maxBid`, `checkPurchase` da `@shared/domain`;
  `and`, `eq`, `ne`, `desc`, `sql` da `drizzle-orm`; `Reader`/`Writer` come li
  scrive `auction.ts:46-47`.

*Produce, per i task successivi:*
- `auction.state` guadagna due campi: **`bidMinimum: number`** — il minimo in
  vigore, quello della finestra finché è aperta e quello dell'annata altrimenti —
  e **`severity: 'blocking' | 'advisory'`**, l'invariante 31. Da qui in avanti
  **nessun componente del renderer legge più `state.league.minBid`** per
  giudicare un prezzo, e nessuno decide da sé la severità.
- In `src/main/services/repair.ts`: `requireBuyableInWindow(on: Reader, win: RepairWindow | null, leagueId: number, playerId: number): void`,
  che è l'invariante 29 in una funzione sola.
- In `src/main/services/auction.ts`, interni al file e non esportati:
  `repairWindowOf(on, leagueId)`, `bidMinimumOf(leagueMinBid, win)`,
  `paidByThisTeam(on, win, teamId, playerId)`, `requirePurchaseFromWindow(win, sequence)`,
  e le due firme cambiate `editablePhase(row, win, doing)` e
  `severityOf(status, win)`.
- I quattro codici `PLAYER_GONE_FROM_SERIE_A`, `PURCHASE_LOCKED_BY_REPAIR`,
  `PURCHASE_FROM_BEFORE_REPAIR`, `REPAIR_BIDDING_NOT_OPEN`.

**Cosa questo task NON fa, e perché.**

- **Non aggiunge `repair` a `auction.state`.** Il §11 della spec lo prevede — la
  finestra con i suoi svincoli, perché il pannello possa chiamare `bidBounds` col
  prezzo vero e spegnere il bottone *prima* dell'Invio. Qui il pannello chiama
  `bidBounds(state.bidMinimum, null)`, cioè conosce il pavimento di lega e non
  quello di riacquisto: fuori dalla finestra è esatto, dentro è **permissivo**, e
  il servizio rifiuta per davvero con la frase giusta. È la regola 2 nel verso che
  tollera — l'interfaccia spegne il bottone per cortesia, il servizio è l'unico a
  decidere — e il campo che chiude il buco arriva col task della schermata di
  riparazione, additivo su un contratto che questo task lascia pronto.
- **Non tocca `rosterState`.** I crediti restano `budget − spesi`: il
  «bruciato» dell'invariante 28 è del task degli svincoli, e sommarcelo qui
  scriverebbe la stessa sottrazione in due posti.
- **Non tocca `undo`.** L'invariante 35 (`Ctrl/Cmd+Z` sugli acquisti nati nella
  finestra) è di un altro task: qui `undo` continua a passare da
  `requireOpenAuction` e in `review` risponde `AUCTION_NOT_OPEN`.
- **Non tocca i documenti.** Le invarianti 25 e 29-31 entrano nel `docs/01` §5
  col task dei documenti, in un colpo solo e con la numerazione contata lì.

---

- [ ] **Passo 1: la ricognizione, cioè cosa i task prima hanno davvero lasciato**

Chi esegue questo task non ha visto gli altri. Tre cose devono già esserci, e se
mancano le scrive questo task: leggile prima di aggiungere una riga.

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -n "export function bidBounds\|export type BidBounds\|BELOW_REPURCHASE_FLOOR" src/shared/domain.ts src/shared/errors.ts
grep -n "bid: BidBounds\|minBid: number," src/shared/domain.ts | head
grep -n "checkPurchase(" src/main/services/auction.ts src/renderer/src/features/auction/AssignPanel.tsx
grep -n "requireBuyableInWindow\|requireReleasePhase" src/main/services/repair.ts
grep -n "PLAYER_GONE_FROM_SERIE_A\|PURCHASE_LOCKED_BY_REPAIR\|PURCHASE_FROM_BEFORE_REPAIR\|REPAIR_BIDDING_NOT_OPEN" src/shared/errors.ts
```

Cosa fare con le risposte:

1. **`bidBounds` e `BidBounds` devono esistere in `domain.ts`**, e `checkPurchase`
   deve avere `bid: BidBounds` come quarto parametro. Se il quarto parametro è
   ancora `minBid: number`, il task che doveva sdoppiarlo non è atterrato:
   **fermati e dillo**, perché cambiarlo qui vuol dire anche riscrivere tredici
   siti di `domain.test.ts`, che è lavoro di quel task e non di questo.
2. **I tre chiamanti di produzione** (`auction.ts:447`, `auction.ts:695`,
   `AssignPanel.tsx:279`) sono già stati adattati da quel task, quasi certamente
   nella forma minima `bidBounds(row.minBid, null)`. Va bene: questo task
   sostituisce quel `null` col prezzo vero e quel `row.minBid` col minimo della
   finestra. Se invece li trovi ancora a `row.minBid` nudo, il file non compila e
   il typecheck te l'ha già detto.
3. **`requireBuyableInWindow` in `repair.ts`**: se c'è già, confronta il corpo con
   quello del Passo 3 e **fai vincere questo**, perché l'invariante 29 è di questo
   task e ha una forma precisa che tutte e tre le proposte della progettazione
   avevano sbagliato (filtravano su `delisted_at` e basta). Se non c'è, il Passo 3
   la scrive.
4. **I quattro codici d'errore**: quelli che ci sono già si lasciano stare — ma
   **rileggi le frasi** contro il Passo 2, perché sono citate parola per parola
   dal §6 della spec. Quelli che mancano si aggiungono.

Infine, guarda se `repair.ts` importa da `auction.ts`:

```bash
grep -n "^import\|from '\./auction'" src/main/services/repair.ts
```

Se lo importa, da questo task in poi il ciclo esiste nei due versi
(`auction.ts` importerà `requireBuyableInWindow` da `repair.ts`). Non è un
problema per il bundle — sono dichiarazioni di funzione, issate, e nessuno dei
due file ha effetti al primo livello — ma è la ragione per cui il Passo 13
importa **tutti e due** i servizi nello stesso harness: un ciclo che si rompe si
rompe all'esecuzione, non al typecheck.

---

- [ ] **Passo 2: i quattro codici d'errore**

In `src/shared/errors.ts`, in fondo a `errorMessages`, subito **prima** del
`} as const` della riga 497. Salta le voci che il Passo 1 ha trovato già scritte.

Prima, l'import in cima al file guadagna un tipo — `RepairPhase` viene da
`./domain`, che questo file già importa (riga 14-21):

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

Poi i quattro:

```ts
  /* l'asta di riparazione — Fase 10, invarianti 25 e 29 */
  /**
   * Invariante 29: a gennaio si compra chi è in Serie A a gennaio.
   *
   * Il codice nasce perché il divieto **non esisteva**: `assign` non ha mai
   * guardato `delisted_at`, e sul database di sviluppo un giocatore marcato il 5
   * settembre è stato comprato il 6. Fuori da una finestra di riparazione resta
   * così, ed è voluto — l'invariante 10 tiene il delistato in tabella proprio
   * perché il suo acquisto di agosto deve sopravvivergli.
   *
   * Constata e basta, come `PLAYER_ALREADY_OWNED`: non c'è niente da fare, e
   * l'unica azione possibile — reimportare il listone — è di due schermate e di
   * un mese fa.
   */
  PLAYER_GONE_FROM_SERIE_A: () => 'Non è più in Serie A: a gennaio non si compra.',
  /**
   * Invariante 25, la risposta 9: dentro la finestra gli acquisti non si tolgono
   * e non si correggono.
   *
   * Due rami e non tre, come `DATASET_LOCKED` qui sopra, e per la stessa
   * ragione: dicono due cose diverse a chi ha in mano due gesti diversi. In
   * `release` la strada c'è ed è un'altra — si svincola, e il rimborso segue la
   * politica che la lega ha deciso; in `bidding` la strada non c'è ancora e
   * bisogna aspettare.
   *
   * Il terzo valore di `RepairPhase` non ha un ramo perché non arriva mai qui:
   * `editablePhase` solleva questo codice solo mentre la finestra è aperta, e
   * una finestra `done` non vieta più niente. Una frase in più sarebbe un ramo
   * irraggiungibile in un file che promette che ogni codice è un rifiuto vero.
   */
  PURCHASE_LOCKED_BY_REPAIR: (p: { phase: RepairPhase }) =>
    p.phase === 'release'
      ? 'Mentre gli svincoli sono aperti un acquisto si toglie svincolando, non cancellando.'
      : 'Gli svincoli sono chiusi. Le correzioni agli acquisti aspettano la fine della riparazione.',
  /**
   * L'altra metà dell'invariante 25, e sono due codici e non uno perché dicono
   * due cose diverse: quello sopra parla del **gesto**, questo dell'**acquisto**.
   *
   * In `bidding` correggere si può — sugli acquisti nati dentro la finestra. Su
   * quelli di agosto no: cambiarne il prezzo mentre la riparazione è in corso
   * sposterebbe i crediti che l'asta di gennaio sta spendendo, e la risposta 9
   * dice che quella correzione aspetta.
   */
  PURCHASE_FROM_BEFORE_REPAIR: () =>
    'Questo acquisto è di prima della riparazione: si corregge quando la riparazione è chiusa.',
  /**
   * Il gemello di `REPAIR_RELEASES_CLOSED`, dal lato opposto del confine della
   * risposta 7.
   *
   * Quello dice «gli svincoli sono chiusi: adesso si compra» a chi svincola
   * troppo tardi; questo dice a chi compra troppo presto che manca un passo, e
   * lo nomina. Senza, un `assign` in fase `release` cadrebbe su `AUCTION_NOT_OPEN`
   * — che in revisione è falso, l'asta non è «non aperta», è un'altra.
   */
  REPAIR_BIDDING_NOT_OPEN: () =>
    'Gli svincoli sono ancora aperti: chiudili prima di comprare.',
```

Controlla che i codici siano quelli e che nessuno sia doppio:

```bash
node --input-type=module -e "
const src = (await import('node:fs')).readFileSync('src/shared/errors.ts','utf8')
const codes = [...src.matchAll(/^  ([A-Z][A-Z0-9_]+): \(/gm)].map(m => m[1])
console.log('codici:', codes.length, ' doppi:', codes.filter((c,i)=>codes.indexOf(c)!==i))
"
```

Il conteggio dei codici sale di quattro rispetto a quello che c'era prima di
questo passo. Non scriverlo come numero assoluto da nessuna parte: gli altri
task della fase ne aggiungono altri nove, e il totale della fase lo conta il task
dei documenti.

---

- [ ] **Passo 3: `requireBuyableInWindow`, cioè l'invariante 29 in una funzione**

In `src/main/services/repair.ts`, accanto all'altra guardia condivisa
(`requireReleasePhase`). Se il file la contiene già in forma diversa, **questa
sostituisce quella**: la regola è la correzione che la progettazione ha fatto a
tutte e tre le proposte.

```ts
/**
 * Chi si può comprare dentro la finestra — invariante 29.
 *
 * «In Serie A a gennaio» è la **ragione confermata** dove esiste, e
 * `player.delisted_at IS NULL` dove non c'è nessuno svincolo. Nell'ordine
 * conta: la conferma vince, il listone decide solo dove nessuno ha confermato
 * niente.
 *
 * Tutte e tre le proposte della progettazione filtravano su `delisted_at` e
 * basta, e su quello la conferma dell'utente avrebbe spostato i **crediti** e
 * non la **disponibilità**: un giocatore confermato «non c'è più» sarebbe
 * rimasto comprabile se il listone di gennaio è in ritardo, e uno confermato «c'è
 * ancora» sarebbe sparito se il listone lo ha già tolto. Il gesto 5 chiede
 * all'utente di confermare proprio perché il listone può sbagliarsi: qui è dove
 * quella conferma serve a qualcosa.
 *
 * Fuori dalla finestra non dice niente. È voluto: l'invariante 10 tiene in
 * tabella il delistato perché l'acquisto di agosto gli sopravviva, e in
 * revisione normale spostare un delistato da una squadra all'altra è
 * esattamente quello che il §4.10 esiste per fare.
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
    if (released.reason === 'gone_from_serie_a') raise('PLAYER_GONE_FROM_SERIE_A')
    return
  }

  const row = on
    .select({ delistedAt: player.delistedAt })
    .from(player)
    .where(eq(player.id, playerId))
    .get()
  if (row && row.delistedAt !== null) raise('PLAYER_GONE_FROM_SERIE_A')
}
```

Se `repair.ts` non ha ancora il tipo `Reader`, prendilo come lo scrive
`auction.ts:46` — `type Reader = Pick<Db, 'select'>` — e non inventarne un
altro. Gli import che questa funzione richiede: `and`, `eq` da `drizzle-orm`;
`fantaTeam`, `player`, `playerRelease` da `../db/schema`; `raise` da
`@shared/errors`; `type RepairWindow` da `@shared/types`.

Il `row &&` non è difensivo per abitudine: un `playerId` che non esiste lo
rifiuta già l'invariante 7 in `assign`, prima di arrivare qui, e questa guardia
non deve dare una seconda risposta alla domanda di un'altra.

---

- [ ] **Passo 4: le tre letture della finestra dentro `auction.ts`**

Prima gli import. In cima a `src/main/services/auction.ts`:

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
import { requireBuyableInWindow } from './repair'
import {
  auctionLog,
  fantaTeam,
  league,
  leagueSlot,
  player,
  playerRelease,
  purchase,
  repairWindow,
  serieATeam,
  target,
} from '../db/schema'
```

Poi le tre letture, in fondo alla sezione `/* ---- reading */`, subito dopo
`rosterState` (che finisce alla riga 100) e prima del docblock di
`auctionState`:

```ts
/**
 * La finestra di riparazione di questa annata, o `null`.
 *
 * `idx_repair_league` è UNIQUE su `league_id`, quindi la domanda ha sempre al
 * più una risposta e non serve nessun ordinamento — invariante 21.
 *
 * Letta dentro ogni transazione che scrive e non passata dall'alto: fra il
 * momento in cui il renderer ha chiesto lo stato e quello in cui preme Invio,
 * la finestra può essere stata chiusa da un altro gesto, e `ipcMain.handle` non
 * serializza le invoke.
 */
function repairWindowOf(on: Reader, leagueId: number): RepairWindow | null {
  return (
    on.select().from(repairWindow).where(eq(repairWindow.leagueId, leagueId)).get() ?? null
  )
}

/**
 * Il minimo in vigore: quello della finestra finché la riparazione è aperta,
 * quello dell'annata altrimenti.
 *
 * Sono due numeri diversi di proposito. `league.min_bid` è congelato
 * dall'invariante 16 da `auction` in poi, e cambiarlo renderebbe illegali gli
 * acquisti di agosto — per giunta viaggia dentro lo snapshot, quindi due
 * fotografie della stessa annata con minimi diversi non sarebbero nemmeno
 * rappresentabili. Il minimo della riparazione vive sulla finestra e vale
 * finché la finestra vale.
 *
 * `done` torna al minimo dell'annata perché a riparazione chiusa l'annata è di
 * nuovo una revisione normale, e le correzioni che la risposta 9 aveva
 * rimandato si fanno alle regole di sempre.
 */
function bidMinimumOf(
  leagueMinBid: number,
  win: Pick<RepairWindow, 'phase' | 'minBid'> | null,
): number {
  return win !== null && win.phase !== 'done' ? win.minBid : leagueMinBid
}

/**
 * Quanto **questa** squadra aveva pagato il giocatore che sta ricomprando, o
 * `null` se non l'ha svincolato lei.
 *
 * È la risposta 5 dell'utente, e la parola che conta è «questa»: chi svincola
 * può ricomprarsi il suo giocatore, ma paga la cifra intera; chiunque altro
 * paga il minimo della finestra come per ogni altro. `idx_release_player` è
 * UNIQUE su `(window_id, player_id)`, quindi il filtro sulla squadra non taglia
 * fra più righe — decide se la riga che esiste è la sua.
 *
 * La condizione sulla fase è la stessa di `bidMinimumOf`, ed è una sola regola
 * scritta due volte perché i due numeri viaggiano separati dentro `BidBounds`:
 * il pavimento e la riserva. In fase `release` non ci arriva nessuno —
 * l'invariante 25 rifiuta prima — quindi le due condizioni si comportano uguale
 * anche dove sembrano dire cose diverse.
 */
function paidByThisTeam(
  on: Reader,
  win: RepairWindow | null,
  teamId: number,
  playerId: number,
): number | null {
  if (win === null || win.phase === 'done') return null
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

Se il typecheck si lamenta che `repairWindowOf` torna un oggetto con
`phase: string` invece di `RepairPhase`, il difetto è nello schema e non qui: la
colonna va dichiarata `text('phase', { enum: REPAIR_PHASES })` come fa `league.status`
(`schema.ts:278`). Non metterci un cast — un cast qui spegnerebbe l'unica cosa che
distingue la colonna dell'app da una colonna di testo qualunque.

---

- [ ] **Passo 5: `editablePhase` impara a leggere la finestra, `severityOf` anche**

Sostituisci per intero il blocco delle due guardie, `auction.ts:297-318` — cioè
dal docblock di `editablePhase` alla fine di `severityOf`:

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
 * - **cancellare** è chiuso in tutte e due le fasi, ed è la risposta 9 del
 *   modello: se `purchase.delete` restasse aperto restituirebbe il 100% dei
 *   crediti senza lasciare traccia, cioè due clic per aggirare la politica
 *   «metà» che la lega ha deciso — e `bidBounds` non troverebbe nessuno
 *   svincolo, quindi anche il pavimento del riacquisto tornerebbe a 1. Due clic
 *   contro due regole.
 * - **comprare** è chiuso finché gli svincoli sono aperti: è il confine della
 *   risposta 7, e il passo che lo apre è esplicito.
 * - **correggere** non è deciso qui, perché dipende da *quale* acquisto: lo
 *   dice `requirePurchaseFromWindow`, dopo che il chiamante ha letto la riga.
 *
 * Una finestra `done` non vieta niente: la riparazione è finita e l'annata è di
 * nuovo una revisione normale, che è precisamente il gesto 9.
 */
function editablePhase(row: LeagueRow, win: RepairWindow | null, doing: Writing): 'auction' | 'review' {
  if (frozen(row.status)) raise('LEAGUE_FROZEN')
  if (row.status !== 'auction' && row.status !== 'review') raise('AUCTION_NOT_OPEN')

  if (win !== null && win.phase !== 'done') {
    if (doing === 'delete') raise('PURCHASE_LOCKED_BY_REPAIR', { phase: win.phase })
    if (doing === 'assign' && win.phase === 'release') raise('REPAIR_BIDDING_NOT_OPEN')
  }

  return row.status
}

/**
 * L'altra metà dell'invariante 25: si corregge solo quello che è nato dentro la
 * finestra.
 *
 * La prova è sulla **sequenza** e non sul tempo, e non è un dettaglio: `sequence`
 * è l'ordine con cui gli acquisti sono stati scritti, `base_sequence` è quanto
 * valeva il massimo all'apertura della finestra, e fra i due numeri non c'è
 * nessun orologio da sincronizzare. In fase `release` questo rifiuta **tutto**,
 * ed è giusto: nessun acquisto può essere nato in una finestra che non ha ancora
 * aperto la sua asta, quindi la regola è una sola e vale in tutte e due le fasi.
 */
function requirePurchaseFromWindow(win: RepairWindow | null, sequence: number): void {
  if (win === null || win.phase === 'done') return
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
  win: Pick<RepairWindow, 'phase'> | null,
): 'blocking' | 'advisory' {
  if (status === 'auction') return 'blocking'
  if (win !== null && win.phase === 'bidding') return 'blocking'
  return status === 'review' ? 'advisory' : 'blocking'
}
```

---

- [ ] **Passo 6: `assign` — la popolazione e il pavimento**

Tre modifiche dentro `assign` (`auction.ts:405-449`).

La prima, alla riga 415, dove oggi c'è `const phase = editablePhase(row)`:

```ts
    const win = repairWindowOf(tx, input.leagueId)
    const phase = editablePhase(row, win, 'assign')
```

La seconda, **subito dopo** il controllo dell'invariante 7 alla riga 425 e
**prima** di quello dell'invariante 1 alla riga 435:

```ts
    if (!chosen) raise('PLAYER_WRONG_SEASON', { season: row.seasonId })

    /**
     * Invariante 29, in mezzo alle due strutturali e non a caso.
     *
     * Dopo la 7 perché «non è più in Serie A» ha senso solo di un giocatore che
     * è di questo listone: su uno dell'anno scorso la frase giusta è l'altra.
     * Prima della 1 perché «è già di Gambe Grosse» risponde a una domanda che
     * qui non si pone — dentro la finestra chi è di qualcuno non è comprabile
     * comunque, e chi non c'è più in Serie A non lo è nemmeno se è libero.
     */
    requireBuyableInWindow(tx, win, input.leagueId, input.playerId)
```

La terza, alla riga 447, dove oggi c'è la chiamata a `checkPurchase`:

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
     * pannello chiama per spegnere il bottone.
     */
    const bid = bidBounds(
      bidMinimumOf(row.minBid, win),
      paidByThisTeam(tx, win, team.id, input.playerId),
    )
    const violations = checkPurchase(state, role, input.price, bid, severityOf(row.status, win))
```

Il resto di `assign` non cambia: `blocking`, `refuse`, l'insert, il log, il turno
del draft.

---

- [ ] **Passo 7: `updatePurchase` — la stessa coppia, più l'acquisto di prima**

Prima `purchaseOf` (`auction.ts:609-625`) impara a rendere la sequenza, che è
quello su cui l'invariante 25 decide:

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

Poi dentro `updatePurchase`, alle righe 651-653:

```ts
    const row = requireLeague(tx, input.leagueId)
    const win = repairWindowOf(tx, input.leagueId)
    const phase = editablePhase(row, win, 'update')
    const current = purchaseOf(tx, input.leagueId, input.purchaseId)
    requirePurchaseFromWindow(win, current.sequence)
```

Poi la guardia della popolazione, **subito dopo** l'invariante 7 alla riga 667 e
prima della 1 alla riga 676 — con `playerId`, che qui può essere quello nuovo:

```ts
    if (!chosen) raise('PLAYER_WRONG_SEASON', { season: row.seasonId })

    // Invariante 29, come in `assign`: correggere un acquisto cambiandogli il
    // giocatore è comprarne uno, e passa dalla stessa porta.
    requireBuyableInWindow(tx, win, input.leagueId, playerId)
```

E la chiamata della riga 695:

```ts
    const bid = bidBounds(bidMinimumOf(row.minBid, win), paidByThisTeam(tx, win, team.id, playerId))
    const violations = checkPurchase(state, role, price, bid, severityOf(row.status, win))
```

Il pavimento si calcola sulla squadra **di destinazione** (`team.id`, che viene da
`fantaTeamId`, che è quello nuovo se la correzione lo cambia) e sul giocatore di
destinazione: spostare su un'altra squadra un giocatore che io avevo svincolato
non è un mio riacquisto, e il pavimento non deve seguirlo.

---

- [ ] **Passo 8: `deletePurchase` — la porta che la risposta 9 chiude**

Alle righe 742-744:

```ts
    const row = requireLeague(tx, input.leagueId)
    const win = repairWindowOf(tx, input.leagueId)
    const phase = editablePhase(row, win, 'delete')
    const current = purchaseOf(tx, input.leagueId, input.purchaseId)
```

E basta: il rifiuto lo solleva `editablePhase`, che è dove sta scritto perché.
Il docblock di `deletePurchase` guadagna un capoverso in fondo, dopo quello che
spiega perché il turno non si tocca:

```
 * Dentro una finestra di riparazione questo gesto non c'è — invariante 25, la
 * risposta 9 del modello. Non è una restrizione di comodo: cancellare
 * restituisce il prezzo intero e non lascia nessuna riga, cioè fa a mano e
 * meglio quello che lo svincolo fa a metà e per iscritto.
```

---

- [ ] **Passo 9: `auction.state` porta il minimo e la severità**

Nel servizio, dentro `auctionState` (`auction.ts:111-116`), subito dopo
`const slots = slotsOf(on, leagueId)`:

```ts
  const win = repairWindowOf(on, leagueId)
  /**
   * Il minimo che tutta la schermata deve usare — invariante 30, seconda metà.
   *
   * Senza questo campo la board stamperebbe `30 · max 27` calcolando col minimo
   * dell'annata mentre il servizio rifiuta a 15: è il difetto che tutti e tre i
   * giudici della progettazione hanno trovato su tutte e tre le proposte. Da qui
   * in avanti `state.league.minBid` resta nel contratto perché *è* il minimo
   * dell'annata e il resoconto lo mostra, ma nessuno lo usa più per giudicare un
   * prezzo.
   */
  const bidMinimum = bidMinimumOf(row.minBid, win)
```

Poi la puntata massima della board, riga 146, che deve tenere da parte la
**stessa** riserva che il servizio userà:

```ts
      maxBid: maxBid(state, bidMinimum),
```

E i due campi nell'oggetto di risposta, subito dopo la chiusura dell'oggetto
`league` (riga 227) e prima di `slots,`:

```ts
    bidMinimum,
    severity: severityOf(row.status, win),
    slots,
```

Nel contratto, `src/shared/contracts.ts`, dentro `auctionState` subito dopo la
chiusura dell'oggetto `league` (riga 702) e prima di `slots,`:

```ts
  /**
   * La puntata minima in vigore: quella della finestra di riparazione se ce n'è
   * una aperta, quella dell'annata altrimenti.
   *
   * Accanto a `league.minBid` e non al posto suo, perché sono due numeri diversi
   * e tutti e due veri: quello dell'annata è congelato dall'invariante 16 e
   * viaggia dentro lo snapshot, questo è la regola dell'asta che si sta
   * giocando adesso. Ogni schermata che giudica un prezzo — il pannello
   * d'assegnazione, il segnaposto del campo, le anomalie della revisione —
   * legge questo.
   */
  bidMinimum: z.number().int(),
  /**
   * Se le invarianti di merito rifiutano o avvisano — invariante 31.
   *
   * Calcolata dal main una volta sola e spedita, invece di essere dedotta dallo
   * stato in ogni componente che ne ha bisogno. Nel main è un'unione chiusa e il
   * typecheck parla quando nasce un caso nuovo; nel renderer era un ternario su
   * `status === 'review'` che **taceva** e cadeva su `blocking`, e con l'asta di
   * riparazione — che vive dentro `review` e rifiuta come un'asta — sarebbe
   * caduto dalla parte sbagliata senza che niente fallisse.
   */
  severity: z.enum(['blocking', 'advisory']),
```

`AuctionState` in `@shared/types` è `NonNullable<Output<'auction.state'>>`: i due
campi arrivano da soli, e ogni lettore che non li usa continua a compilare.

---

- [ ] **Passo 10: i due commenti che dicevano il falso**

`src/shared/contracts.ts`, il docblock di `playersByRole` dentro `seasonSummary`
(righe 49-61). L'ultima frase — «Delisted players are excluded — invariant 10
keeps them in the table with a `delisted_at`, and nobody can buy one.» — diventa:

```
   * Delisted players are excluded, because the question this count answers is
   * how many players the listone still offers. It is *not* a rule about buying,
   * and it used to say it was: outside a repair window `assign` never looks at
   * `delisted_at` — measured, a player marked on the 5th of September was bought
   * on the 6th — and invariant 10 keeps him in the table precisely so that his
   * August purchase outlives him. The only place where being out of the listone
   * stops a purchase is invariant 29, inside the January repair window.
```

`src/main/ipc/handlers.ts`, il docblock di `dataset.list` (righe 163-169). La
frase «Delisted players are left out — invariant 10 keeps them in the table and
nobody can buy one.» diventa:

```
     * Players per role and per season, in one grouped query rather than one per
     * season: the right-hand side of the first coherence check of document 2
     * §4.3. Delisted players are left out because they are no longer on offer,
     * which is what the check is comparing the slots against — not because they
     * cannot be bought. Whether they can is invariant 29, and only inside a
     * repair window; see the same note on `seasonSummary.playersByRole` in
     * contracts.ts.
```

Poi verifica che la frase falsa non sopravviva da nessuna parte — e leggi il
risultato invece di contare le righe, perché un `grep` che trova **altro** si
legge come conferma:

```bash
grep -rn "nobody can buy\|cannot be bought" src/ docs/
```

---

- [ ] **Passo 11: il renderer smette di decidere**

Quattro file, cinque letture. Tutte sostituiscono `state.league.minBid` con
`state.bidMinimum`, e una toglie un ternario.

**`AssignPanel.tsx`**, l'import della riga 8:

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
   * svincolato questo giocatore», e dentro la finestra la cortesia è quindi
   * permissiva — il bottone resta acceso e il servizio risponde «Gambe Grosse lo
   * aveva pagato 47 crediti: per riprenderlo serve la stessa cifra». È la regola
   * 2 nel verso che tollera: l'interfaccia spegne il bottone per cortesia, il
   * servizio è l'unico a decidere. Il campo che chiude il buco è `repair` su
   * `auction.state`, che arriva con la schermata di riparazione.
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

**`ReviewView.tsx`**, righe 222 e 225 — la chiamata e la dipendenza del `useMemo`,
che vanno cambiate insieme o l'elenco delle anomalie si ricalcola col numero
vecchio:

```tsx
        rosterAnomalies(
          { credits: t.credits, filled: t.filled, slots: state.slots },
          state.bidMinimum,
        ).map((a) => `${t.name} · ${anomalyMessage(a)}`),
      ),
    [state.teams, state.slots, state.bidMinimum],
```

Infine controlla che non ne sia rimasta nessuna — e guarda il risultato, perché
le tre occorrenze che restano in `Wizard.tsx` e `LeagueView.tsx` sono legittime:
lì `minBid` è la **regola dell'annata** che si sta impostando, non un prezzo da
giudicare.

```bash
grep -rn "league.minBid\|bidMinimum" src/renderer/src
```

Attese: `PlayersView.tsx:342` e `LeagueView.tsx:154/280/283` e `Wizard.tsx` con
`league.minBid` (l'annata), e `bidMinimum` nei quattro file di questo passo.

---

- [ ] **Passo 12: il typecheck e i test**

```bash
npm run typecheck && npm test
```

Attese: typecheck pulito; i test verdi con lo **stesso totale** di prima del task
— nessun file di test è cambiato, quindi un totale più basso vuol dire un file
scartato per un errore di sintassi, non una prova in meno. `coverage.test.ts`
deve restare verde da sola: questo task non aggiunge nessun canale, e se si
lamenta è perché un import ha tirato dentro `electron` passando per `repair.ts`.

---

- [ ] **Passo 13: l'harness, e poi lo stesso harness col codice rotto**

Copia il modello:

```bash
SCRATCH=/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/2772f9bb-2d4b-4d3c-a8b7-d5e7ca4208da/scratchpad
cp .claude/skills/prova-servizio/harness.ts "$SCRATCH/riparazione.ts"
```

Scrivi in fondo, al posto delle righe segnaposto:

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
// Importato anche se non lo chiamo direttamente: se `repair.ts` e `auction.ts`
// si importano a vicenda, il ciclo si rompe qui e non al typecheck.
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

// Quattro attaccanti e due difensori: servono giocatori liberi su cui provare la
// popolazione, non solo quello svincolato.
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
// cristallizzata (invariante 22): qui la finestra è il fissato, non la cosa da
// provare, e i suoi timbri devono soddisfare `repair_window_phase_times`.
function apriFinestra(fase: 'release' | 'bidding' | 'done', minBid: number): number {
  const seq = (
    conn.prepare('select coalesce(max(sequence),0) as n from purchase where league_id = ?').get(lega.id) as any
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

/** Quello che farà `repair.release`: congela la riga e cancella l'acquisto. */
function svincola(windowId: number, playerId: number, reason: string): void {
  const p = conn
    .prepare('select id, uuid, fanta_team_id, price, slot_role, sequence, created_at from purchase where league_id = ? and player_id = ?')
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

// Invariante 30, i due versi della coppia.
prova('chi lo aveva svincolato lo ricompra sotto la cifra intera', () =>
  assign({ leagueId: lega.id, playerId: BOMBER, fantaTeamId: MIA, price: 20 }, db, ME),
)
prova('e sotto il minimo di lega dà comunque la frase del riacquisto', () =>
  assign({ leagueId: lega.id, playerId: BOMBER, fantaTeamId: MIA, price: 3 }, db, ME),
)
prova('un altro lo prende al minimo della finestra', () =>
  assign({ leagueId: lega.id, playerId: BOMBER, fantaTeamId: ALTRA, price: 15 }, db, ME).teams[1].roster.length,
)
prova('ma non sotto: è il minimo della finestra, non quello dell’annata', () =>
  assign({ leagueId: lega.id, playerId: LIBERO, fantaTeamId: ALTRA, price: 14 }, db, ME),
)

// Invariante 29, nei due versi che la trappola richiede.
prova('confermato «non c’è più»: rifiutato anche se nel listone c’è', () =>
  assign({ leagueId: lega.id, playerId: SPARITO, fantaTeamId: ALTRA, price: 20 }, db, ME),
)
prova('confermato «resta in Serie A»: comprabile anche se delistato', () =>
  assign({ leagueId: lega.id, playerId: TORNATO, fantaTeamId: ALTRA, price: 20 }, db, ME).teams[1].roster.length,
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
prova('correggere un acquisto nato nella finestra', () =>
  updatePurchase({ leagueId: lega.id, purchaseId: nuovo, price: 16 }, db, ME).teams[1].roster[0].price,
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
console.log(`a riparazione chiusa — bidMinimum: ${chiusa.bidMinimum} (1), severity: ${chiusa.severity} (advisory)`)
prova('a riparazione chiusa si cancella di nuovo', () => {
  deletePurchase({ leagueId: lega.id, purchaseId: vecchio }, db, ME)
  return 'cancellato'
})
```

Lancia:

```bash
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/riparazione.ts"
```

Attese, riga per riga: `bidMinimum: 15`, `severity: blocking`; il riacquisto a 20
e a 3 rifiutati tutti e due con **`BELOW_REPURCHASE_FLOOR`** e la frase «Gambe
Grosse lo aveva pagato 47 crediti: per riprenderlo serve la stessa cifra» — mai
`BELOW_MIN_BID`, che sarebbe due minimi in gara sullo stesso rifiuto; l'altra
squadra che lo prende a 15 e viene respinta a 14 con `BELOW_MIN_BID` «La puntata
minima è 15»; `PLAYER_GONE_FROM_SERIE_A` sul confermato e sul delistato,
**acquisto riuscito** sul delistato che l'utente ha confermato in Serie A;
`PURCHASE_LOCKED_BY_REPAIR` con le due frasi diverse nelle due fasi;
`PURCHASE_FROM_BEFORE_REPAIR` sull'acquisto di agosto e correzione riuscita su
quello di gennaio; e alla fine `bidMinimum: 1`, `severity: advisory`,
cancellazione riuscita.

**Poi il verso rotto, che è quello che vale.** Un harness eseguito in un verso
solo stampa i numeri giusti anche col codice rotto, e qui ci sono tre cose
indipendenti da rompere:

1. Commenta la riga `requireBuyableInWindow(tx, win, input.leagueId, input.playerId)`
   dentro `assign` e rilancia: le due righe `PLAYER_GONE_FROM_SERIE_A` devono
   diventare acquisti riusciti. Se restano rifiuti, sta rifiutando qualcos'altro
   — quasi certamente gli slot pieni. Rimetti la riga.
2. Sostituisci `paidByThisTeam(tx, win, team.id, input.playerId)` con `null` e
   rilancia: il riacquisto a 20 deve **passare**. Se resta rifiutato, il
   pavimento non è quello che credi. Rimetti.
3. Nel corpo di `bidMinimumOf`, torna `leagueMinBid` sempre e rilancia: la prova
   «respinto a 14» deve passare, e `bidMinimum` deve stampare 1 invece di 15.
   Rimetti.

Ogni volta rilancia una terza volta col codice rimesso, e guarda che l'uscita
torni quella di partenza.

---

- [ ] **Passo 14: il commit, in due comandi**

```bash
git add src/main/services/auction.ts src/main/services/repair.ts src/shared/errors.ts src/shared/contracts.ts src/main/ipc/handlers.ts src/renderer/src/features/auction/AssignPanel.tsx src/renderer/src/features/review/Controls.tsx src/renderer/src/features/review/ReviewView.tsx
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
del gesto 5 deve spostare la disponibilità e non solo i crediti: senza, un
giocatore confermato «non c'è più» resterebbe comprabile con un listone in
ritardo, e uno confermato «c'è ancora» sparirebbe perché il listone lo ha già
tolto.

Il pavimento è bidBounds e nient'altro: assign e updatePurchase leggono
price_paid dalla riga di svincolo di quella squadra, quindi chi svincola può
riprendersi il suo giocatore ma paga la cifra intera, mentre chiunque altro paga
il minimo della finestra. Pavimento e riserva viaggiano separati perché non sono
lo stesso numero: il quarto parametro di ieri decideva anche il tetto, misurato.

auction.state porta bidMinimum e severity. Senza il primo la board stamperebbe un
massimo calcolato col minimo dell'annata mentre il servizio rifiuta con quello
della finestra; senza il secondo il ternario del pannello cadrebbe su advisory
proprio mentre l'asta di riparazione rifiuta, e cadrebbe in silenzio, perché un
ternario non ha un caso in più da coprire.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 9: L'annulla torna vivo a gennaio, e solo su quello che gennaio ha comprato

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

**Interfaces:**

*Consumes*

- Dallo schema Drizzle: `repairWindow` da `../db/schema`, con le colonne `id`, `leagueId`, `phase`, `baseSequence`. `idx_repair_league` è UNIQUE su `league_id`, quindi una `.get()` è la risposta intera e non la prima di molte.
- Da `@shared/domain`: `type RepairPhase`, cioè `'release' | 'bidding' | 'done'`.
- Da `@shared/errors`: `raise`, già importata qui, e il codice `NOTHING_TO_UNDO_IN_REPAIR` — che questo task scrive se nessun altro l'ha ancora scritto (Passo 1 e 2).
- Dal contratto: `'repair.get'`, in `{ leagueId: number }`, out `RepairWindow | null`. È l'unico canale `repair.*` che questo task chiama.
- Da `@/lib/keys`: `isMod(e: { ctrlKey: boolean; metaKey: boolean }): boolean`. **Non** `isTypingTarget` — il Passo 9 dice perché.

*Produces*

- `repairWindowOf(on: Reader, leagueId: number): { id: number; phase: RepairPhase; baseSequence: number } | null` in `src/main/services/auction.ts`, privato al modulo. È il lettore che serve a `undo` e ad `assign`, e se il task dell'invariante 25 — quello che insegna a `editablePhase` a leggere la finestra — ne ha già scritto uno, **quello vale e questo non si duplica**: vedi il Passo 3.
- `requireUndoable(on: Reader, row: LeagueRow): { id, phase, baseSequence } | null` in `src/main/services/auction.ts`, privato al modulo. Torna la finestra quando l'annulla è quello di gennaio, `null` quando è quello dell'asta vera. `requireOpenAuction` **resta**, con `setTurn` come unico chiamante.
- In `errors.ts`: `NOTHING_TO_UNDO_IN_REPAIR`, senza parametri.
- Nel renderer: `ReviewView` guadagna una query su `['repair.get', leagueId]` e il primo `window.addEventListener('keydown')` della revisione. Chi aggiunge un'altra scorciatoia lì la aggancia a quell'ascoltatore invece di aprirne un secondo.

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
import { isMod } from '@/lib/keys'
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
   * Il primo ascoltatore di tastiera della revisione, e l'unico.
   *
   * **Senza la guardia di `isTypingTarget`, come nell'asta.** In revisione ogni
   * cella è un campo, quindi la tentazione è di lasciare l'annulla nativo del
   * testo a chi sta scrivendo — e sarebbe il modo di ottenere un tasto che
   * risponde col silenzio proprio dove serve: dopo un acquisto il pannello
   * rimette il fuoco nella ricerca, che è un `input`, e `Ctrl/Cmd+Z` non farebbe
   * più niente esattamente nell'istante in cui uno lo preme. Il campo prezzo
   * della riga ha già la sua uscita — `Esc` rimette la cifra del database — e la
   * ricerca si svuota da sola: nessuno dei due ha bisogno dell'annulla del
   * browser.
   *
   * Registrato solo in fase `bidding`, quindi durante gli svincoli il tasto non
   * esiste e non intercetta niente. Fuori dalla finestra la revisione resta senza
   * scorciatoie, com'era.
   */
  useEffect(() => {
    if (!bidding) return
    function onKey(e: KeyboardEvent): void {
      if (!isMod(e) || e.key.toLowerCase() !== 'z') return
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
 * lì `Ctrl/Cmd+Z` è la promessa del §6 — l'invariante 35. Registrata sotto,
 * legata alla fase `bidding` della finestra: fuori da quella fase questa
 * schermata non ascolta nessun tasto.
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
          della tabella non ha un annulla nemmeno lì, e le righe di settembre
          non si eliminano affatto — `purchase.delete` è chiuso finché la
          riparazione è aperta. */}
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

### Task 10: Chi arriva a gennaio, e i due modi opposti di sbagliarlo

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
    // Le righe in arrivo sono `Quotazione`, con quindici campi dentro: prezzi,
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
  // fifteen fields in them, and these lists travel to a contract and to a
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
    // branch instead and kept the date he had. `entering` in the preview and
    // these rows are the same set.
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
          Non saranno più nel listone: {diff.leaving.map((p) => p.name).join(', ')}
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
          Non c’erano nel listone precedente: {diff.entering.map((p) => p.name).join(', ')}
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

### Task 11: La quarta chiave dell'impronta, e le tre stringhe d'oro

Lo snapshot è l'unica cosa che questa applicazione produce e non può più correggere, e la sua impronta esiste per una cosa sola: due persone che hanno registrato la stessa asta devono ottenere lo stesso `contentHash`. Da questo task in poi una lega può avere anche una riparazione, e la riparazione è **contenuto** — chi ha svincolato chi, per quanto, con quale politica — non un metadato di produzione. Se non entra nell'impronta, due annate che differiscono per otto svincoli si dichiarano identiche.

Entra come **quarta chiave di primo livello**, `repair`, facoltativa. E il modo in cui è facoltativa è la metà delicata del task: **omessa**, mai a `null`, perché un'annata senza riparazione deve produrre la stringa di prima *carattere per carattere* — è l'invariante 33, e la prova che la regge è la stringa d'oro che sta già nel file e che questo task **non tocca**.

Tre casi, non due. «Nessuna finestra», «finestra aperta e zero svincoli» e «finestra con svincoli» sono tre contenuti diversi e devono dare tre impronte diverse: una finestra con zero svincoli è uno stato legittimo — il gesto della chiusura degli svincoli lo benedice — e porta con sé `minBid` e le due politiche, che nel file non stanno da nessun'altra parte. Con due sole prove il caso di mezzo non si distinguerebbe da nessuno dei due estremi.

**File:**
- Modifica: `src/shared/snapshot.ts` — i due schemi nuovi inseriti prima di `snapshotContent` (oggi a `:82-86`), il docblock che li precede (`:73-81`), i tipi esportati (`:104-108`), il docblock e il valore di `SNAPSHOT_FORMAT_VERSION` (`:112-122`), il docblock e il corpo di `canonicalize` (`:166-191`)
- Modifica: `src/shared/snapshot.test.ts` — il blocco di import (`:1-11`), i fissati nuovi dopo `const content` (`:68`), un `describe` nuovo fra la riga 211 e la riga 214
- Test: `src/shared/snapshot.test.ts`
- Temporaneo, non committato: il TSV delle mutazioni sotto `$(mktemp -d)`

**Interfacce:**

- Consuma, dai task precedenti che hanno scritto `src/shared/domain.ts`:
  - `export const REFUND_POLICIES = ['all', 'half'] as const` e `export type RefundPolicy = (typeof REFUND_POLICIES)[number]`
  - `export const RELEASE_REASONS = ['still_in_serie_a', 'gone_from_serie_a'] as const` e `export type ReleaseReason = (typeof RELEASE_REASONS)[number]`
  - Dal codice di oggi, e già importato in testa a `src/shared/snapshot.ts`: `CLASSIC_ROLES` da `./domain`. L'import esistente è `import { CLASSIC_ROLES, type ClassicRole } from './domain'` e questo task ci aggiunge due nomi.
  - Se `REFUND_POLICIES` o `RELEASE_REASONS` non esistono ancora, `npm run typecheck` lo dice subito e per nome: sono l'unica dipendenza esterna del task.

- Produce, e i task successivi importano da `@shared/snapshot`:
  - `export const snapshotRelease` — lo schema zod di uno svincolo dentro il file: `{ uuid, teamUuid, playerIdentityKey, playerName, playerTeam, purchaseUuid, sequence, pricePaid, refund, slotRole, reason }`
  - `export const snapshotRepair` — `{ baseVersion, minBid, refundStillInSerieA, refundGoneFromSerieA, releases }`
  - `export type SnapshotRelease = z.infer<typeof snapshotRelease>` e `export type SnapshotRepair = z.infer<typeof snapshotRepair>`
  - `snapshotContent` guadagna `repair: snapshotRepair.optional()`, quindi `SnapshotContent` guadagna `repair?: SnapshotRepair` — e con lui `snapshotFile`, che è un `.extend()` di `snapshotContent`, e `snapshotDetail` in `contracts.ts:852`, che estende `snapshotSummary` con `file: snapshotFile`. Nessuno dei due va toccato: la chiave arriva da sé.
  - `SNAPSHOT_FORMAT_VERSION = 2`
  - `canonicalize(content: SnapshotContent): string` — stessa firma, quarta chiave dentro

- **Non tocca**, e chi legge questo task non deve mettercisi:
  - `buildContent` in `src/main/services/snapshot.ts:50-118`, che è il **produttore** della quarta chiave e legge il database. La sua regola è scritta qui sotto, nel docblock di `snapshotRepair`, perché è lì che chi la scriverà andrà a leggerla; il codice che interroga `repair_window` e `player_release` sta nel task del servizio.
  - `snapshotReport` in `src/shared/snapshot.ts:261-319`, che l'invariante 28 farà scalare anche i crediti bruciati. Finché quel task non c'è, `left` ignora gli svincoli: è un conto incompleto, non un conto sbagliato da questo task, e i suoi nove test restano verdi perché nessuno dei loro fissati ha una finestra.
  - `src/main/services/snapshot-io.ts`, dove `repair` dovrà viaggiare in import ed export. Il controllo di versione (`:141-143`) è già scritto nel verso giusto — `declared > SNAPSHOT_FORMAT_VERSION` — quindi con la 2 i file di settembre continuano a entrare e i file di gennaio muoiono su un'app vecchia con `SNAPSHOT_FORMAT_TOO_NEW`, che è l'unico messaggio dell'app che dice «Aggiorna Fanta Help».
  - `docs/01` §7, dove la frase «`contentHash` copre solo `league`, `teams` e `purchases`» (riga 638) diventa falsa. Il **commento gemello** dentro `src/shared/snapshot.ts:76` invece sì, perché sta nel file che questo task modifica e citarlo alla lettera dopo la modifica sarebbe una affermazione di completezza falsa dentro un commento.

---

- [ ] **Passo 1: aprire il file per intero e prendere la misura di partenza**

Prima di scrivere, leggi `src/shared/snapshot.ts` dalla riga 1 alla 319. Serve davvero: la divisione fra questo file e il main — qui la stringa, là `sha256` — è la ragione per cui i test possono guardare l'impronta senza Node, e la si perde riscrivendo a memoria.

```bash
npm test -- src/shared/snapshot.test.ts
```

Atteso oggi: `Tests  24 passed (24)`. Segna il numero: il giro delle mutazioni lo rileggerà, e un totale che cala vuol dire un file scartato da Vitest, non una guardia inerte.

```bash
npm test
```

Atteso: `Tests  464 passed (464)` sul `main` di partenza. Se i task precedenti della fase hanno già aggiunto prove, il numero è più alto: quello che conta è che sia **verde** e che dopo questo task cresca di nove.

Guarda anche chi dipende dalla versione del formato, perché nessun test la fissa a un numero e potresti crederla libera quando non lo è:

```bash
grep -rn "SNAPSHOT_FORMAT_VERSION" src/ | grep -v node_modules
```

Atteso: cinque righe — la dichiarazione, l'uso in `snapshot-io.ts:7/142/143`, quello in `snapshot.ts:9/243`, e i due test che la usano **come simbolo** (`snapshot.test.ts:128`, `workbook.test.ts:15`). Nessuno scrive `1`. Il salto a 2 non rompe niente per costruzione, ed è questa la ragione, non la fiducia.

- [ ] **Passo 2: i fissati della finestra, nel file di test**

In `src/shared/snapshot.test.ts`, subito dopo `const content: SnapshotContent = { league, teams, purchases }` (riga 68), aggiungi:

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
 * diversi apposta, e confonderli è precisamente l'errore che il §4 della spec
 * vieta — le sequenze sono 9 e 17, e i prezzi 28 e 45 non compaiono altrove nel
 * file.
 *
 * Le due politiche valgono **diverso** per la stessa ragione: con `half` e `half`
 * uno scambio fra `refundStillInSerieA` e `refundGoneFromSerieA` non cambierebbe
 * una virgola della stringa.
 *
 * Resta una sola uguaglianza, ed è voluta: sulla riga di Politano `refund` e
 * `pricePaid` valgono tutti e due 28, perché la politica `all` rimborsa per
 * definizione l'intero. Uno scambio fra quei due campi **su quella riga** questa
 * prova non lo vede; lo vede sulla riga di Zaccagni, dove 45 e 23 sono la metà
 * arrotondata al più vicino che la risposta 4 fissa — metà di 45 è 23.
 *
 * Gli svincoli sono scritti **al rovescio** rispetto all'ordine di `uuid`:
 * `f2a8` prima di `e9c4`. Con l'array già ordinato, riordinarlo sul posto non lo
 * cambia e la mutazione che toglie la copia sopravvive — è lo stesso motivo per
 * cui il fissato degli acquisti, più in basso, viene rovesciato a mano.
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

E aggiungi i nomi al blocco di import in testa al file, `snapshotFile` prima di `snapshotReport` e i due tipi in fondo alla lista dei `type`:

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

- [ ] **Passo 3: i nove test, prima del codice**

Sempre in `src/shared/snapshot.test.ts`, **fra la riga 211** — la chiusura del `describe` della serializzazione canonica — e la riga 214, dove comincia `describe('l'impronta, invariante 15', …)`. Cioè: il blocco nuovo sta in mezzo ai due, con una riga vuota sopra e una sotto.

```ts
describe('la quarta chiave, la riparazione di gennaio', () => {
  /**
   * L'invariante 33 in due metà, e la seconda è quella che si dimentica.
   *
   * «L'impronta di uno snapshot copre anche gli svincoli, e un'annata senza
   * finestra produce l'impronta di prima **byte per byte**.» La prima metà la
   * provano le due stringhe d'oro qui sotto; la seconda la prova la stringa
   * d'oro che sta **già** nel file, a `:181-193`, e che questo blocco non
   * riscrive. Un test d'oro riscritto è il modo esatto in cui la proprietà che
   * doveva difendere si perde: la nuova stringa combacia sempre con sé stessa.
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
   * restare la stessa stringa: `buildContent` può benissimo scrivere la chiave a
   * `undefined` invece di ometterla, ed è un dettaglio di scrittura, non un
   * contenuto diverso.
   */
  it('una chiave repair indefinita dà la stringa di un’annata senza riparazione', () => {
    expect(canonicalize({ ...content, repair: undefined })).toBe(canonicalize(content))
  })

  /**
   * La forma esatta di una finestra a zero svincoli, scritta per intero.
   *
   * Stessa ragione della stringa d'oro di `:181` — un'uguaglianza fra due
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

  /** `sort` muta, e il chiamante ci scrive dentro il file che poi pubblica. */
  it('non riordina l’array degli svincoli che gli passi', () => {
    const comeErano = [...releases]
    canonicalize(conSvincoli)
    expect(releases).toEqual(comeErano)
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
   * La seconda riga misura proprio quella potatura, che è il fatto su cui la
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
npm test -- src/shared/snapshot.test.ts
```

Atteso: `Tests  6 failed | 27 passed (33)`. Il totale **33** è la prima cosa da leggere: se dice 24, il file nuovo non è stato caricato; se dice meno di 33, Vitest l'ha scartato per un errore di sintassi e nessuna di queste prove è stata eseguita.

I sei falliti, uno per uno, e per quale motivo:

1. `nessuna finestra, finestra vuota e finestra con svincoli sono tre stringhe diverse` — oggi `canonicalize` ricostruisce tre chiavi e la quarta non la guarda, quindi le tre stringhe sono **una sola**: `Set` di dimensione 1.
2. `una finestra a zero svincoli ha esattamente questa forma` — manca il pezzo `"repair":{…}`.
3. `una finestra con svincoli ha esattamente questa forma` — idem.
4. `un rimborso cambiato di un credito cambia la stringa` — due stringhe identiche, perché nessuna delle due porta il rimborso.
5. `un file senza repair resta valido, e uno con repair a null no` — la prima metà passa, la seconda no: `repair` è oggi una chiave sconosciuta, e uno schema non `.strict()` la scarta invece di rifiutarla, quindi `success` è `true` dove il test vuole `false`. È lo stesso comportamento che il test 9 misura, letto qui dal lato che fa danno.
6. `il formato è alla versione 2…` — la costante vale ancora 1.

E **due passano per la ragione sbagliata**, il che va detto adesso e non scoperto dopo: `gli svincoli in ordine diverso nell'array danno la stessa stringa` e `non riordina l'array degli svincoli che gli passi` sono verdi perché in questo momento nessuno guarda gli svincoli. Diventano prove vere al passo 7, e il giro delle mutazioni è il posto dove si verifica che lo siano diventate.

Il typecheck a questo punto **fallisce** — `SnapshotRelease` e `SnapshotRepair` non esistono, e `repair` non è una proprietà di `SnapshotContent`. È previsto: Vitest transpila senza controllare i tipi. Non eseguirlo qui, si esegue al passo 8.

- [ ] **Passo 5: i due schemi nuovi, in `src/shared/snapshot.ts`**

Aggiungi l'import dei due elenchi in testa al file, riga 2:

```ts
import { CLASSIC_ROLES, REFUND_POLICIES, RELEASE_REASONS, type ClassicRole } from './domain'
```

Poi, **subito prima** del docblock di `snapshotContent` (oggi a `:73`), i due schemi:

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
 * prossimo import.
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
 * nel file chi importa non ha da dove prenderla. Provato su un database di
 * scorta — l'insert senza risponde `NOT NULL constraint failed:
 * repair_window.base_version`.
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
 * politiche, che nel file non stanno da nessun'altra parte.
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

Il docblock a `:73-81` cita il documento 1 §7 alla lettera — «`contentHash` copre solo `league`, `teams` e `purchases`» — e da questo task quella frase è falsa in un documento e in un commento insieme. Sostituisci il blocco intero, docblock e schema:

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

E i tipi esportati, a `:104-108`, che diventano sette. Aggiungi le due righe **prima** di `SnapshotContent`, che ora li usa:

```ts
export type SnapshotLeague = z.infer<typeof snapshotLeague>
export type SnapshotTeam = z.infer<typeof snapshotTeam>
export type SnapshotPurchase = z.infer<typeof snapshotPurchase>
export type SnapshotRelease = z.infer<typeof snapshotRelease>
export type SnapshotRepair = z.infer<typeof snapshotRepair>
export type SnapshotContent = z.infer<typeof snapshotContent>
export type SnapshotFile = z.infer<typeof snapshotFile>
```

`snapshotFile` non si tocca: è un `.extend()` di `snapshotContent` e la chiave gli arriva da sé. Vale anche per `snapshotDetail` in `contracts.ts:852`, che lo trasporta sull'IPC.

- [ ] **Passo 7: la versione del formato, e perché un'aggiunta la alza**

Sostituisci il docblock e il valore a `:112-122`:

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

Sostituisci il docblock e il corpo a `:166-191`:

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
    // dare la stringa di prima, carattere per carattere. È l'invariante 33, e la
    // prova che la regge è la stringa d'oro che sta nel file di test da prima di
    // questo campo.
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

Lo spread condizionale dentro l'oggetto passato a `canonicalJson` compila sotto la configurazione stretta di questo progetto — verificato applicando la modifica e lanciando `npm run typecheck`, verde su tutt'e due i progetti — perché il ramo vuoto è `{}` e non `{ repair: undefined }`, che sarebbe una proprietà opzionale non assegnabile a `Json`.

- [ ] **Passo 9: verde, tipi, e la stringa d'oro che non si è mossa**

```bash
npm test -- src/shared/snapshot.test.ts && npm run typecheck
```

Atteso: `Tests  33 passed (33)` e typecheck silenzioso su `typecheck:node` e `typecheck:web`.

Poi la suite intera, perché questo file è importato da `workbook.ts` e da `contracts.ts`:

```bash
npm test
```

Atteso: nove test in più del numero letto al passo 1, tutti verdi. Nessuno degli altri file cambia comportamento: `workbook.test.ts` costruisce il suo `SnapshotFile` senza `repair`, e con una chiave facoltativa continua a validare.

E la verifica che vale più di tutte, perché è l'unica che dice che l'invariante 33 tiene davvero:

```bash
git diff -U0 -- src/shared/snapshot.test.ts | grep '^-' | grep -v '^---'
```

Atteso: **soltanto** le righe del blocco di import che hai sostituito. Se compare una riga che comincia per `-` e contiene `"league":{"auctionFormat"`, hai riscritto la stringa d'oro esistente: rimettila com'era e rifai le aggiunte accanto. Riscriverla è precisamente il modo in cui la proprietà «un'annata senza finestra dà l'impronta di prima» si perde — la stringa nuova combacerebbe sempre con sé stessa, e non direbbe più niente su ciò che l'app produceva ieri.

- [ ] **Passo 10: contare le occorrenze, prima di mutare**

Le mutazioni si ancorano alla riga del dato, e `perl -0pi -e 's///'` senza `/g` colpisce la **prima** occorrenza — che in questa repo è quasi sempre dentro un commento, perché i docblock citano i valori che spiegano. Qui il rischio è reale due volte: il comparatore per `uuid` compare **anche** dentro `snapshotReport`, dove scioglie i pari fra due acquisti, e una mutazione che lo colpisse là morirebbe grazie a un test che non c'entra niente — cioè dichiarerebbe coperta una guardia che nessuno tocca.

```bash
grep -c 'const byUuid = <T extends { uuid: string }>(items: readonly T\[\]): T\[\] =>' src/shared/snapshot.ts
grep -c '\[\.\.\.items\]\.sort' src/shared/snapshot.ts
grep -c 'a\.uuid < b\.uuid ? -1 : a\.uuid > b\.uuid ? 1 : 0' src/shared/snapshot.ts
grep -c '\.\.\.(content\.repair === undefined' src/shared/snapshot.ts
grep -c '      ? {}' src/shared/snapshot.ts
grep -c 'releases: byUuid(content\.repair\.releases)' src/shared/snapshot.ts
grep -c 'repair: snapshotRepair\.optional()' src/shared/snapshot.ts
grep -c 'export const SNAPSHOT_FORMAT_VERSION = 2' src/shared/snapshot.ts
```

Attesi, nell'ordine: `1 1 2 1 1 1 1 1`. Il **2** della terza riga è quello previsto e spiegato sopra, ed è la ragione per cui la mutazione sul verso dell'ordinamento è ancorata alle due righe di `byUuid` insieme e non al solo comparatore. Ogni altra riga che risponda diverso da 1 va sistemata prima di procedere: allunga l'espressione finché non è unica, o la skill risponderà `SOPRAVVISSUTA` per la ragione sbagliata.

- [ ] **Passo 11: il giro delle mutazioni**

Sette mutazioni, ognuna una modifica che un lettore distratto potrebbe fare davvero. Il TSV vuole una tabulazione vera fra descrizione ed espressione, quindi si scrive con `printf`.

```bash
TSV="$(mktemp -d)/mutazioni-snapshot.tsv"
printf '%s\t%s\n' \
  "la quarta chiave non entra mai (guardia invertita)" 's/\.\.\.\(content\.repair === undefined/...(content.repair !== undefined/' \
  "chiave a null invece che omessa" 's/      \? \{\}/      ? { repair: null as unknown as Json }/' \
  "gli svincoli non si riordinano" 's/releases: byUuid\(content\.repair\.releases\)/releases: content.repair.releases/' \
  "verso dell ordinamento per uuid invertito" 's/const byUuid = <T extends \{ uuid: string \}>\(items: readonly T\[\]\): T\[\] =>\n    \[\.\.\.items\]\.sort\(\(a, b\) => \(a\.uuid < b\.uuid \? -1 : a\.uuid > b\.uuid \? 1 : 0\)\)/const byUuid = <T extends { uuid: string }>(items: readonly T[]): T[] =>\n    [...items].sort((a, b) => (a.uuid > b.uuid ? -1 : a.uuid < b.uuid ? 1 : 0))/' \
  "la copia sparisce: sort muta l array del chiamante" 's/\[\.\.\.items\]\.sort/(items as T[]).sort/' \
  "repair obbligatoria invece che facoltativa" 's/repair: snapshotRepair\.optional\(\)/repair: snapshotRepair/' \
  "il salto di versione tolto" 's/export const SNAPSHOT_FORMAT_VERSION = 2/export const SNAPSHOT_FORMAT_VERSION = 1/' \
  > "$TSV"
cat -A "$TSV" | head -3   # deve mostrare un ^I fra le due colonne
bash .claude/skills/muta/muta.sh src/shared/snapshot.ts "$TSV" src/shared/snapshot.test.ts
```

Atteso: `base: 33 test` e sette `uccisa`, poi `tutte uccise, e il totale non si è mosso`.

Cosa uccide cosa, perché un verde è una prova solo se sai quale test è caduto:

1. **guardia invertita** — con una finestra la chiave sparisce e le due stringhe d'oro nuove falliscono; **senza** finestra il ramo esegue `content.repair.releases` su `undefined` e la stringa d'oro **vecchia** muore con un `TypeError`. È la mutazione che dimostra che le due metà dell'invariante 33 sono difese da due prove diverse.
2. **chiave a null** — cade la stringa d'oro **esistente**, quella che nessuno ha toccato: la sua uscita guadagna `"repair":null`. Se questa sopravvivesse, vorrebbe dire che il test d'oro è stato riscritto.
3. **svincoli non riordinati** — cadono `gli svincoli in ordine diverso…` e la stringa d'oro con svincoli, perché il fissato è scritto al rovescio. È la prova che quei due test, verdi già al passo 4 per la ragione sbagliata, ora guardano qualcosa.
4. **verso invertito** — cadono tutte e tre le stringhe d'oro insieme, la vecchia compresa.
5. **copia sparita** — cade `non riordina l'array degli svincoli che gli passi`, e con lui il gemello sugli acquisti.
6. **repair obbligatoria** — cade `un file senza repair resta valido…`: un file di settembre smetterebbe di validare, che è il modo peggiore di rompere l'import, perché il rifiuto direbbe «non ha la forma di un resoconto» a un file che ce l'ha.
7. **versione tolta** — cade `il formato è alla versione 2…`.

- [ ] **Passo 12: riportare i sopravvissuti invece di archiviarli**

Scrivi l'esito nel messaggio finale del task, mutazione per mutazione. Una `SOPRAVVISSUTA` qui ha tre letture possibili, in ordine di frequenza:

1. **il fissato non raggiunge il caso** — quasi sempre perché l'array degli svincoli è capitato già in ordine di `uuid`, e allora riordinarlo non lo cambia. Si controlla che nel fissato `f2a8` stia **prima** di `e9c4`.
2. **la mutazione ha colpito la prosa** — il file è cambiato, i test passano, e il codice è intatto: si torna al passo 10 e si allunga l'espressione. `ESPRESSIONE NON APPLICATA` invece dice il contrario, che il `perl` non ha combaciato affatto.
3. **il totale è calato** — `FILE SCARTATO`: la mutazione ha rotto la sintassi e Vitest ha buttato via il file. Non è una guardia inerte, è una prova non eseguita.

Se una sopravvive e la si copre con un test nuovo, si rilancia il giro intero: il TSV è già lì.

- [ ] **Passo 13: il commit, in due comandi separati**

```bash
git add src/shared/snapshot.ts src/shared/snapshot.test.ts
```

```bash
git commit -m "$(cat <<'EOF'
L'impronta di uno snapshot copre anche la riparazione, e la versione del formato sale

`repair` entra come quarta chiave di primo livello: la finestra con `baseVersion`,
il suo minimo e le due politiche, più gli svincoli con prezzo pagato, rimborso,
ruolo di slot e ragione confermata. Sono contenuto — cosa è successo, non chi lo
ha scritto — e senza di loro due annate che differiscono per otto svincoli si
dichiarerebbero identiche.

Nessun orario dentro: `closedAt` è tagliato apposta, perché due macchine che
registrano la stessa riparazione devono ottenere la stessa impronta, che è l'unica
cosa per cui `contentHash` esiste.

`canonicalize` guadagna la chiave per spread condizionale, **omessa** e non a
`null`: un'annata senza finestra continua a dare la stringa di prima carattere per
carattere, e a dirlo è la stringa d'oro che c'era già e che non è stata toccata.
Accanto ne stanno due nuove, letterali — finestra a zero svincoli e finestra con
svincoli — perché con due sole prove il caso di mezzo, che è legittimo, non si
distinguerebbe da nessuno dei due estremi.

`SNAPSHOT_FORMAT_VERSION` sale a 2 per un'aggiunta, contro la regola di casa, e il
docblock dice perché: `snapshotFile` non è `.strict()`, quindi senza il salto
un'app vecchia accetterebbe un file di gennaio, ne butterebbe via la riparazione in
silenzio e le appiccicherebbe accanto l'impronta originale. Le fotografie in
archivio non si muovono: il numero sta nella busta, non nel contenuto che si hascia.

Sette mutazioni con /muta, tutte uccise.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Nessun trailer `Release:`: questo passo non aggiunge niente che l'utente possa vedere, quindi pesa `patch`, che è il pavimento e non un default nascosto. Il `minor` della fase arriva col commit dei gesti.

---

### Task 12: La riparazione attraversa l'export e l'import

Uno svincolo è l'unica riga di questa fase che **non** sta in `purchase`, e i due
posti che leggono un'annata per intero — il file JSON che si sposta fra le due
macchine e il foglio Excel che finisce in mano agli amici — la conoscono
entrambi per la stessa strada: gli acquisti. Finché non imparano anche l'altra,
`inspect` dichiara «nessun giocatore mancante» su un file che nomina gente che il
listone locale non ha (gli svincolati non sono fra gli acquisti, per costruzione),
e la chiave esterna di `player_release.player_id` fallisce **da dentro** la
transazione, cioè come `UNKNOWN` — «Qualcosa non ha funzionato» — dopo che
l'anteprima aveva detto di sì. E il foglio dice meno dello schermo che l'ha
prodotto: la spesa e i crediti in mano non sommano più al budget, senza una
colonna che spieghi il buco.

**File:**

- Modifica: `src/shared/errors.ts` — dentro `errorMessages`, accanto a
  `SNAPSHOT_DUPLICATE_PLAYER` e `SNAPSHOT_UNKNOWN_TEAM` (su `main` sono `:404` e
  `:406`, ma i tredici codici della fase 10 li spostano: **cercali per nome**, non
  per riga)
- Modifica: `src/shared/workbook.ts:1-3` (import), `:57-138` (`workbookSheets`),
  più un blocco nuovo sopra la funzione
- Modifica: `src/main/services/snapshot-io.ts:1-23` (import), `:164-187`
  (`incoherent`), `:196-288` (`inspect`), `:585-807` (`importSnapshot`, docblock
  compreso). Le righe sono contate su `main` a `3ec049d`, e questo è **l'unico
  task della fase che tocca quel file**: se non combaciano, qualcun altro ci è
  passato e va capito perché prima di scrivere
- Test: `src/shared/workbook.test.ts` — un blocco nuovo in fondo, più **una riga
  sola** di un test esistente (passo 2, ed è motivata lì)
- Test: `src/shared/errors.test.ts` — un `describe` nuovo per la firma a due rami
- Test: `src/shared/snapshot.test.ts` — **non si tocca**. È il valore d'oro
  dell'impronta e questo task non ha nessun motivo di sfiorarlo: il formato lo
  ha già cambiato chi ha scritto `snapshotRepair`
- Harness usa-e-getta: `$SCRATCH/h-repair-io.ts`, copiato da
  `.claude/skills/prova-servizio/harness.ts`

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

- `git status --short` **vuoto**. Il passo 13 fa un `git checkout --` su
  `src/shared/snapshot.ts` per rimettere a posto due mutazioni: se quel file ha
  già modifiche non committate, quel comando se le porta via. Se non è vuoto,
  fermati e capisci di chi sono.
- `SNAPSHOT_FORMAT_VERSION = 2`. Se dice `1`, lo schema dello snapshot non è
  ancora della fase 10 e metà di questo task non ha su cosa appoggiarsi.
- `repair:` presente dentro `snapshotContent`, `sunkOf` esportata da `domain.ts`,
  `repairWindow` e `playerRelease` esportate da `schema.ts`, e `sunk` fra i campi
  di `TeamReport`.
- **Annota il totale dei test.** Serve al passo 5 e al passo 10: un file di test
  che non compila mostra *meno* test, non test che falliscono, e `21 passed (21)`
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
`handlers.ts`.

- [ ] **Passo 2: il test del foglio «Svincoli», che deve fallire**

In fondo a `src/shared/workbook.test.ts`, dopo il `describe` che c'è, aggiungi:

```ts
/**
 * Lo stesso file, ma di gennaio: la finestra di riparazione dentro.
 *
 * I due svincolati **non sono fra gli acquisti**, ed è la forma vera e non una
 * comodità del fissato: uno svincolo cancella la riga `purchase`, quindi in una
 * fotografia coerente un giocatore compare al più una volta, di qua o di là.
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
```

Deve fallire, e i falliti devono essere **sei su sette**, non «il file non
compila»: l'unico verde è «senza riparazione non c'è nulla di nuovo», che
asserisce il comportamento di oggi ed è la rete che il passo 4 non deve
strappare.
`conRiparazione` usa `repair`, che il tipo `SnapshotFile` conosce già dal task
dello schema: se qui esce un errore di tipo su quella chiave, torna al passo 1 —
il terreno non c'è.

- [ ] **Passo 4: `workbook.ts` impara gli svincoli**

Sostituisci la prima riga di `src/shared/workbook.ts`:

```ts
import { CLASSIC_ROLES, ROLE_LABELS, sunkOf, type ReleaseReason } from './domain'
```

Poi, **sopra** `export function workbookSheets`, subito dopo la funzione
`sheetName`, inserisci:

```ts
/**
 * Le due parole della ragione congelata, spec della fase 10 §10.
 *
 * `still_in_serie_a` è «svincolato» e non «resta in Serie A»: nel foglio la
 * colonna si chiama «motivo» e le due voci devono essere due motivi, non due
 * stati. A schermo il commutatore dice le altre due parole perché lì la domanda
 * è opposta — si sta scegliendo, non leggendo.
 *
 * Sta qui e non in `domain.ts` perché è l'unico posto che le stampa; il giorno
 * che la schermata degli svincoli ne vuole una tabella condivisa, questo mucchio
 * la consuma invece di raddoppiarla.
 */
const REASON_LABEL: Readonly<Record<ReleaseReason, string>> = {
  still_in_serie_a: 'svincolato',
  gone_from_serie_a: 'non è più in Serie A',
}
```

Poi riscrivi `workbookSheets` per intero — è la funzione dalla riga 57 alla fine
del file:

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
  // Il gemello di `idx_release_player`, che è UNIQUE su (window_id, player_id),
  // più la metà che nessun indice può dire: `purchase` e `player_release` sono
  // due tabelle, quindi il database accetterebbe benissimo un giocatore insieme
  // in rosa e svincolato. In una fotografia coerente non esiste — uno svincolo
  // cancella la riga dell'acquisto — e importarlo darebbe una squadra che ha
  // speso e bruciato per lo stesso giocatore.
  SNAPSHOT_DUPLICATE_RELEASE: (p: { name: string }) =>
    `Nel file ${p.name} compare due volte: un giocatore ha al più un acquisto o uno svincolo per annata.`,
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

`errorMessages` è già importato lì in cima (`import { errorMessages, notices,
openAnnate, pairings, teamsLeaving, unpairedTeams } from './errors'`): non serve
toccare l'import.

- [ ] **Passo 7: `incoherent` guadagna il gemello di `idx_release_player`**

In `src/main/services/snapshot-io.ts`, sostituisci il secondo ciclo di
`incoherent` (quello sugli acquisti) e aggiungi il terzo blocco:

```ts
  const bought = new Set<string>()
  for (const purchased of file.purchases) {
    if (!uuids.has(purchased.teamUuid)) {
      return appError('SNAPSHOT_UNKNOWN_TEAM', { what: 'purchase' })
    }
    if (bought.has(purchased.playerIdentityKey)) {
      return appError('SNAPSHOT_DUPLICATE_PLAYER', { name: purchased.playerName })
    }
    bought.add(purchased.playerIdentityKey)
  }

  /**
   * Gli svincoli, con i vincoli che stanno nelle tabelle e non nello zod.
   *
   * `idx_release_player` è UNIQUE su `(window_id, player_id)` e in un file c'è
   * al più una finestra, quindi il gemello è «nessun giocatore svincolato due
   * volte». Ma il set è **lo stesso** degli acquisti, e non per risparmiare una
   * riga: la regola vera è che in un'annata un giocatore ha al più un acquisto
   * *o* uno svincolo, e quella metà nessun indice la dice — `purchase` e
   * `player_release` sono due tabelle e il database le accetterebbe entrambe.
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
    for (const released of file.repair.releases) {
      if (!uuids.has(released.teamUuid)) {
        return appError('SNAPSHOT_UNKNOWN_TEAM', { what: 'release' })
      }
      if (released.pricePaid < 0 || released.refund < 0 || released.refund > released.pricePaid) {
        return appError('SNAPSHOT_INVALID')
      }
      if (bought.has(released.playerIdentityKey)) {
        return appError('SNAPSHOT_DUPLICATE_RELEASE', { name: released.playerName })
      }
      bought.add(released.playerIdentityKey)
    }
  }

  return null
}
```

Aggiorna anche il docblock di `incoherent`, che oggi elenca le tabelle con un
UNIQUE: dopo `«purchase` su `(league_id, player_id)`» aggiungi «`player_release`
su `(window_id, player_id)`». È la stessa frase, con una tabella in più.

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
   * locale non ha, e `player_release.player_id` fallirebbe la chiave esterna da
   * dentro la transazione: `UNKNOWN` al renderer, dopo un sì.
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
  for (const released of file.repair?.releases ?? []) {
    if (!ids.has(released.playerIdentityKey)) missing.push(released.playerName)
  }
```

L'ordine conta: `SNAPSHOT_ROLE_CHANGED` esce solo `if (missing.length === 0)`, e
un nome mancante fra gli svincoli deve poter vincere su un ruolo cambiato fra gli
acquisti — «questo giocatore non c'è» è più urgente di «questo giocatore è
cambiato». Se metti il ciclo dopo quel controllo, il file col ruolo cambiato
nasconde quello col giocatore mancante.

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

Poi, nel docblock di `importSnapshot`, dopo la frase «La cascata porta via
squadre, acquisti, obiettivi, piani e snapshot», aggiungi una riga: «— e, da
questa fase, la finestra di riparazione con i suoi svincoli, che cascatano su
`repair_window.league_id` e poi su `player_release.window_id`. È il motivo per
cui gli uuid degli svincoli del file non collidono col `UNIQUE` globale: la lega
omonima muore in questa stessa transazione.»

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
           * giusto — non c'è niente che preceda la finestra. È la sola risposta
           * coerente per una finestra già chiusa: `base_sequence` serve a
           * distinguere un acquisto di gennaio da uno di settembre, e qui sono
           * tutti di prima.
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
             * acquisti tre righe più su.
             *
             * Quella di un acquisto nomina sé stesso, e riscriverla da 1 in poi
             * lo lascia coerente. Questa nomina un acquisto **che non esiste
             * più** — l'ha cancellato lo svincolo — e rinumerarla la farebbe
             * puntare al posto occupato oggi da qualcun altro. Serve a
             * rimettere l'acquisto al suo posto se un giorno lo svincolo viene
             * annullato, e a dire cosa veniva prima e cosa dopo nella serata di
             * agosto: due domande a cui un numero inventato risponde male e
             * senza fallire.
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

- [ ] **Passo 10: typecheck e test**

```bash
cd /home/edoardocicognani/Code/fanta-help
npm run typecheck
npm test 2>&1 | tail -5
```

Il totale dei test deve essere quello annotato al passo 1 **più** i sette del
foglio e i due della firma a due rami. Un totale più basso vuol dire un file che
non compila, non un test che passa.

- [ ] **Passo 11: `/prova-servizio`, il verso che deve reggere**

```bash
cd /home/edoardocicognani/Code/fanta-help
cp .claude/skills/prova-servizio/harness.ts "$SCRATCH/h-repair-io.ts"
```

In fondo a `$SCRATCH/h-repair-io.ts`, dopo il blocco delle prove del modello:

```ts
import { writeFileSync, readFileSync } from 'node:fs'
import {
  previewSnapshot,
  importSnapshot,
  exportJson,
  exportXlsx,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/snapshot-io'

const TMP = '/tmp'

// Due giocatori che non sono fra gli acquisti: e' la forma vera di uno
// svincolato, non una comodita' del fissato.
const ZACCAGNI = player('2026-27', 1, 'Zaccagni', 'C')
const PERIN = player('2026-27', 1, 'Perin', 'P')

/** Il timbro della fotografia: e' anche quello che i tre campi della finestra prendono. */
const CREATO = 1725100000000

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
    purchases: [
      { uuid: 'acq-1', teamUuid: 'sq-a', playerIdentityKey: `fc-${D}`, playerName: 'Dimarco', playerTeam: 'Inter', price: 31, slotRole: 'D' },
      { uuid: 'acq-2', teamUuid: 'sq-b', playerIdentityKey: `fc-${A}`, playerName: 'Lautaro', playerTeam: 'Inter', price: 84, slotRole: 'A' },
    ],
    ...(repair === undefined ? {} : { repair }),
    ...extra,
  }
}

const ZAC = {
  uuid: 'sv-zac',
  teamUuid: 'sq-a',
  playerIdentityKey: `fc-${ZACCAGNI}`,
  playerName: 'Zaccagni',
  playerTeam: 'Lazio',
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
  playerTeam: 'Juventus',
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
const inRosaEsvincolato = `${TMP}/snap-in-rosa.json`
const rimborsoAssurdo = `${TMP}/snap-rimborso.json`
const troppoNuovo = `${TMP}/snap-v3.json`
const giro = `${TMP}/snap-giro.json`

writeFileSync(gennaio, JSON.stringify(fileFor(REPAIR)))
writeFileSync(agosto, JSON.stringify(fileFor(undefined)))
writeFileSync(
  fantasma,
  JSON.stringify(fileFor({ ...REPAIR, releases: [{ ...ZAC, playerIdentityKey: 'fc-99999', playerName: 'Fantasma' }] })),
)
writeFileSync(doppio, JSON.stringify(fileFor({ ...REPAIR, releases: [ZAC, { ...ZAC, uuid: 'sv-zac-2' }] })))
writeFileSync(
  inRosaEsvincolato,
  JSON.stringify(fileFor({ ...REPAIR, releases: [{ ...ZAC, playerIdentityKey: `fc-${D}`, playerName: 'Dimarco' }] })),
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
})

void (async () => {
  // --- 1. il file che nomina un giocatore che il listone non ha ---
  await provaAsync('anteprima, svincolato fantasma: lo deve VEDERE', async () => {
    const p = await previewSnapshot({ filePath: fantasma }, ctx)
    return { missing: p.missing, totale: p.missingTotal, rifiuto: p.refusal?.code }
  })
  await provaAsync('import, svincolato fantasma', () => importSnapshot({ filePath: fantasma }, ctx))

  // --- 2. i tre file incoerenti ---
  await provaAsync('import, stesso giocatore svincolato due volte', () =>
    importSnapshot({ filePath: doppio }, ctx),
  )
  await provaAsync('import, in rosa e svincolato insieme', () =>
    importSnapshot({ filePath: inRosaEsvincolato }, ctx),
  )
  await provaAsync('import, rimborso piu grande del prezzo', () =>
    importSnapshot({ filePath: rimborsoAssurdo }, ctx),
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
  const dove = conn.prepare("select id from league where uuid='lega-2026'").get() as any
  await provaAsync('export JSON della lega importata', () => exportJson({ leagueId: dove.id }, ctx))
  await provaAsync('export XLSX della lega importata', () => exportXlsx({ leagueId: dove.id }, ctx))
  const riletto = JSON.parse(readFileSync(`${TMP}/fanta-fotta-v2.json`, 'utf8'))
  console.log('     nel file riesportato:', JSON.stringify(riletto.repair?.releases?.length))
  writeFileSync(giro, JSON.stringify(riletto))
  await provaAsync('reimport del file riesportato', () => importSnapshot({ filePath: giro }, ctx))
  console.log('dopo il giro:', JSON.stringify(stato()))

  // --- 5. la sostituzione con un file senza riparazione ---
  await provaAsync('import del file di agosto, stessa lega', () =>
    importSnapshot({ filePath: agosto }, ctx),
  )
  console.log('dopo agosto:', JSON.stringify(stato()))
})()
```

```bash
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
3. **`stesso giocatore svincolato due volte`** → `RIF … SNAPSHOT_DUPLICATE_RELEASE`.
4. **`in rosa e svincolato insieme`** → lo **stesso** codice: è la metà che
   nessun indice dice, e la frase la copre («compare due volte»).
5. **`rimborso piu grande del prezzo`** → `RIF … SNAPSHOT_INVALID`, non un CHECK
   di SQLite.
6. **`file di una versione piu nuova`** → `RIF … SNAPSHOT_FORMAT_TOO_NEW ::
   Questo file è nella versione 3 del formato e questa app arriva alla 2.
   Aggiorna Fanta Help.`
7. **`prima:`** → `{"finestre":[],"svincoli":[]}`. Nessuno dei sei rifiuti ha
   scritto niente.
8. **`import del file di gennaio`** → `OK`, e lo stato dopo deve dire:
   - una finestra sola, `phase: 'done'`, `da: 'closed'`, `bv: 1`, `mb: 1`,
     `still: 'half'`, `gone: 'all'`, e `ap`, `chiusi`, `fine` **tutti e tre**
     `1725100000000`;
   - `bs: 2`, cioè i due acquisti importati. Non 0 e non 7;
   - due svincoli, con `seq` **7** e **3** — le sequenze del file, non 1 e 2;
   - `comprato: 1725100000000` per entrambi, e `nato` un numero **di oggi**, che
     la riga `adesso e:` stampa accanto per confronto. Se coincidono, `created_at`
     sta prendendo il timbro della fotografia invece dell'adesso.
9. **`export XLSX`** → la riga `XLSX fanta-fotta-v2.xlsx -> Riepilogo | Svincoli
   | Real Fanta | Bomber Team`, e la riga sotto
   `["Real Fanta","C","Zaccagni","Lazio",23,12,11,"svincolato"]`. È il foglio
   provato sotto Vitest, questa volta uscito dal servizio vero.
10. **`nel file riesportato: 2`**, e il reimport riesce: il giro
    export → import → export non perde gli svincoli, e gli uuid `sv-zac` e
    `sv-per`, che sono UNIQUE su tutto il database, non collidono perché la lega
    omonima muore nella stessa transazione. Lo stato dopo il giro deve essere di
    nuovo **una** finestra e **due** svincoli, non due finestre e quattro.
11. **`dopo agosto`** → `{"finestre":[],"svincoli":[]}`. La cascata funziona:
    sostituendo l'annata con una fotografia senza riparazione, finestra e
    svincoli se ne vanno con la lega.

- [ ] **Passo 12: lo stesso harness nel verso rotto**

Un harness eseguito in un verso solo stampa i numeri giusti anche col codice che
non protegge niente. La riga da rompere è quella del passo 8, e prima si conta:

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -c 'const named = \[\.\.\.file.purchases' src/main/services/snapshot-io.ts
sed -i 's/const named = \[\.\.\.file\.purchases, \.\.\.(file\.repair?\.releases ?? \[\])\]/const named = [...file.purchases]/' src/main/services/snapshot-io.ts
grep -n 'const named =' src/main/services/snapshot-io.ts
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-repair-io.ts"
```

Il `grep -c` deve dire **1** prima di sostituire: una sostituzione che colpisce
la prima di tre occorrenze — e in questa repo la prima è quasi sempre dentro un
commento — non muta niente e si legge come una guardia inerte.

Con la riga rotta l'harness deve stampare, e sono due righe diverse dalla stessa
causa:

- `anteprima, svincolato fantasma` → `{"missing":[],"totale":0,"rifiuto":null}`,
  cioè **l'anteprima dice di sì** a un file che non entra;
- `import, svincolato fantasma` → `RIF … SqliteError :: FOREIGN KEY constraint
  failed`, cioè il `UNKNOWN` che il renderer stamperebbe come «Qualcosa non ha
  funzionato», dopo il sì.

Se le due esecuzioni stampano la stessa cosa, la prova non prova niente: guarda
perché prima di andare avanti.

Poi rimetti la riga, **con il `sed` invertito e non con `git checkout --`**: qui
il file ha addosso tutto il lavoro dei passi 7-9 e non è ancora committato, e un
`checkout` se lo porterebbe via per intero. È il rovescio del passo 13, dove
`git checkout --` è invece la via giusta perché quel file non l'hai toccato.

```bash
cd /home/edoardocicognani/Code/fanta-help
sed -i 's/const named = \[\.\.\.file\.purchases\]$/const named = [...file.purchases, ...(file.repair?.releases ?? [])]/' src/main/services/snapshot-io.ts
grep -n 'const named =' src/main/services/snapshot-io.ts
npm run typecheck
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-repair-io.ts"
```

L'ultima esecuzione deve tornare identica a quella del passo 11.

- [ ] **Passo 13: un file v2 letto da un lettore v1 muore rumorosamente**

È la domanda che decide se il salto di `formatVersion` serviva a qualcosa, e ha
due metà: che il rifiuto scatti, e che **senza** il rifiuto la perdita sia
davvero silenziosa. Le due si guardano mutando una riga per volta e rimettendola.

Questo task **non tocca** `src/shared/snapshot.ts`, quindi `git checkout --` su
quel file è esatto e non porta via niente di tuo. Se `git status` lo mostra
modificato prima di cominciare, fermati.

*Prima metà: il rifiuto scatta.* Riporta la costante a 1 — cioè fingi un lettore
di settembre — e ridài in pasto il file di gennaio, che è v2:

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -c 'SNAPSHOT_FORMAT_VERSION = 2' src/shared/snapshot.ts
sed -i 's/SNAPSHOT_FORMAT_VERSION = 2/SNAPSHOT_FORMAT_VERSION = 1/' src/shared/snapshot.ts
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-repair-io.ts"
```

Il `grep -c` deve dire **1**. L'esecuzione deve rifiutare **ogni** file di
gennaio con `SNAPSHOT_FORMAT_TOO_NEW :: Questo file è nella versione 2 del
formato e questa app arriva alla 1. Aggiorna Fanta Help.` — compresi quelli che
al passo 11 uscivano con altri codici, perché la versione si guarda **prima**
dello schema.

*Seconda metà: senza il rifiuto la perdita è muta.* Tieni la costante a 1 e
neutralizza la guardia in `snapshot-io.ts`:

```bash
grep -c 'declared > SNAPSHOT_FORMAT_VERSION' src/main/services/snapshot-io.ts
sed -i 's/declared > SNAPSHOT_FORMAT_VERSION/false \&\& declared > SNAPSHOT_FORMAT_VERSION/' src/main/services/snapshot-io.ts
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-repair-io.ts"
```

Adesso `import del file di gennaio` deve dire **`OK`** e lo stato dopo deve
essere `{"finestre":[],"svincoli":[]}`: `snapshotFile` è uno `z.object` senza
`.strict()`, quindi il lettore vecchio **accetta** il file, butta via `repair` in
silenzio, e scrive nel database una fotografia potata con accanto la
`contentHash` originale — un'impronta che non descrive più il suo contenuto, in
un sistema che non la ricontrolla mai. È la ragione per cui `formatVersion` sale
per un'aggiunta, scritta come numero invece che come opinione.

Poi rimetti a posto tutte e due, e verifica che non sia rimasto niente:

```bash
cd /home/edoardocicognani/Code/fanta-help
git checkout -- src/shared/snapshot.ts
sed -i 's/false \&\& declared > SNAPSHOT_FORMAT_VERSION/declared > SNAPSHOT_FORMAT_VERSION/' src/main/services/snapshot-io.ts
git diff --exit-code -- src/shared/snapshot.ts && echo 'snapshot.ts intatto'
grep -n 'declared > SNAPSHOT_FORMAT_VERSION' src/main/services/snapshot-io.ts
npm run typecheck
npm test 2>&1 | tail -5
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-repair-io.ts"
```

`git diff --exit-code` deve uscire 0 e stampare «snapshot.ts intatto», il `grep`
deve mostrare la riga senza `false &&`, e l'ultima esecuzione dell'harness deve
tornare identica a quella del passo 11.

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
`src/shared/contracts.ts` non sono di questo task.

```bash
cd /home/edoardocicognani/Code/fanta-help && git commit -m "$(cat <<'EOF'
L'import diceva di si' a un file che non poteva entrare, e l'XLSX taceva

Uno svincolato per costruzione non sta fra gli acquisti: lo svincolo cancella
la riga purchase. Quindi inspect, che risolveva le playerIdentityKey guardando
i soli acquisti, rispondeva «nessun giocatore mancante» su un file che nomina
gente che il listone locale non ha, e la chiave esterna di
player_release.player_id falliva da dentro la transazione — UNKNOWN al
renderer, «Qualcosa non ha funzionato», dopo che l'anteprima aveva detto di
si'. Ora la lista dei nomi da cercare comprende gli svincoli; il ruolo no, ed
e' voluto: player_release.slot_role e' congelato apposta perche' l'upsert del
listone riscrive player.role_classic, e confrontarlo con il listone di adesso
rifiuterebbe un file corretto.

incoherent guadagna il gemello di idx_release_player, e con lo stesso insieme
degli acquisti, perche' la regola vera e' che in un'annata un giocatore ha al
piu' un acquisto o uno svincolo — e quella meta' nessun indice la dice, dato
che purchase e player_release sono due tabelle. Accanto, i tre CHECK che lo
zod non porta: il rimborso non piu' grande del prezzo, il prezzo non negativo,
il minimo della finestra almeno 1. SNAPSHOT_UNKNOWN_TEAM prende due rami come
DATASET_LOCKED: senza, la frase diceva «un acquisto» davanti a uno svincolo.

L'import scrive la finestra dopo le squadre e gli acquisti, in fase done e
opened_from closed — una fotografia cristallizzata non atterra in una fase da
cui si svincola — con base_sequence pari al numero di acquisti importati e i
tre timbri uguali a snapshot.createdAt, che sta nella busta e fuori
dall'impronta. Le sequenze degli svincoli non si rinumerano: nominano un
acquisto che non esiste piu', e rinumerarle le farebbe nominare quello di
qualcun altro.

E workbookSheets guadagna il foglio Svincoli piu' la colonna «bruciati», o il
file per gli amici dava due numeri che non chiudono: budget = spesi +
bruciati + in mano, e i recuperati non sono un addendo. Tutte e due nascono
sulla finestra e non sugli svincoli, come la quarta chiave dell'impronta: un
file di settembre esce identico a prima, colonna per colonna.

Provato con /prova-servizio nei due versi: con inspect cieco agli svincoli
l'anteprima dice zero mancanti e l'import muore con FOREIGN KEY constraint
failed. E il salto di formatVersion misurato allo stesso modo — con la
costante riportata a 1 il file di gennaio muore su SNAPSHOT_FORMAT_TOO_NEW, e
togliendo anche quella guardia entra, perde repair in silenzio e si porta
dietro la contentHash di prima.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 13: La schermata degli svincoli

Il gesto 5 della spec, che è la sola schermata nuova di questa fase. Ogni rosa, ogni riga col
prezzo pagato e quanto tornerebbe indietro, un commutatore a due voci per la ragione, e in fondo
il passo che chiude gli svincoli e apre l'asta. Insieme al gesto 7 e alla riga di stato del gesto
4, che vive in **tre** schermate e non in una.

**Files:**
- Crea: `src/renderer/src/features/repair/board.ts`
- Crea: `src/renderer/src/features/repair/board.test.ts`
- Crea: `src/renderer/src/features/repair/labels.ts`
- Crea: `src/renderer/src/features/repair/RulesPanel.tsx`
- Crea: `src/renderer/src/features/repair/TeamReleases.tsx`
- Crea: `src/renderer/src/features/repair/RepairView.tsx`
- Modifica: `src/shared/errors.ts:193` (dopo `pairings`, prima di `export const errorMessages`) e
  `:881` (in fondo a `notices`, prima del `} as const`)
- Modifica: `src/renderer/src/features/leagues/labels.ts:17-23` (`STATUS_LABELS` smette di essere
  esportata, nasce `statusLabel`)
- Modifica: `src/renderer/src/lib/league.ts:1` (import) e in fondo (`useRepairPhases`)
- Modifica: `src/renderer/src/features/leagues/Home.tsx:8` (import) e `:257-259` (la cella)
- Modifica: `src/renderer/src/features/leagues/LeagueView.tsx:23` (import) e `:174`
- Modifica: `src/renderer/src/features/settings/DataSection.tsx:6` (import) e `:290`
- Modifica: `src/renderer/src/App.tsx:6` (import) e `:64` (la rotta, subito dopo `/revisione`)
- Modifica: `src/renderer/src/components/AppShell.tsx:149-185` (`LeagueSections`)
- Test: `src/renderer/src/features/repair/board.test.ts`

**Interfaces:**

*Consumes*
- Da `@shared/domain`: `refundOf(pricePaid: number, policy: RefundPolicy): number`,
  i tipi `RefundPolicy`, `ReleaseReason`, `RepairPhase`, e le costanti `REFUND_POLICIES`,
  `RELEASE_REASONS`.
- Da `@shared/types`: `RepairWindow`, `ReleaseBoard`, `ReleaseBoardTeam`, `ReleasableRow`,
  `ReleasedRow`, `LeagueSummary` — quest'ultima con il campo nuovo
  `repairPhase: RepairPhase | null` che `league.list` guadagna in questa fase.
- I canali `repair.get` (`{ leagueId }` → `RepairWindow | null`), `repair.board`
  (`{ windowId }` → `ReleaseBoard`), `repair.release` (`{ windowId, purchaseId, reason }` →
  `ReleaseBoard`), `repair.undoRelease` (`{ releaseId }` → `ReleaseBoard`), `repair.update`
  (`{ windowId, minBid?, refundStillInSerieA?, refundGoneFromSerieA? }` → `RepairWindow`),
  `repair.cancel` (`{ windowId }` → `void`), `repair.closeReleases` (`{ windowId }` →
  `RepairWindow`).
- Da `@shared/errors`: `errorMessages`, `notices`, `credits(n)`, e il codice
  `REPAIR_RELEASES_CLOSED` (senza parametri) per la banda della fase `bidding`.
- Da `@/lib/ipc`: `call`, `IpcError`. Da `@/components/Figure`: `Figure`. Da
  `@/components/RoleBadge`: `RoleBadge`. Da `@/stores/league`: `useLeagueStore`.

*Produces*
- `src/renderer/src/features/repair/board.ts`, puro e **senza import da `@/`** (`vitest.config.ts`
  aliasa `@shared` e non `@`):
  - `policyOf(window: RepairWindow, reason: ReleaseReason): RefundPolicy`
  - `refundPreview(window: RepairWindow, row: ReleasableRow, reason: ReleaseReason): number`
  - `type ReleaseSummary = { released: number; refunded: number; proposed: number; topPricePaid: number | null }`
  - `releaseSummary(board: ReleaseBoard): ReleaseSummary`
- `src/renderer/src/features/repair/labels.ts`:
  `REFUND_POLICY_LABELS: Record<RefundPolicy, string>`, `REASON_LABELS: Record<ReleaseReason, string>`.
- In `src/shared/errors.ts`: i due frammenti che contano da soli `releases(n)` e `creditsBack(n)`,
  e in `notices` le due voci `NO_LISTONE_PROPOSALS` e `CLOSING_RELEASES`.
- In `src/renderer/src/features/leagues/labels.ts`:
  `REPAIR_STATUS_LABELS: Record<RepairPhase, string>` e
  `statusLabel(status: LeagueDetail['status'], repairPhase: RepairPhase | null): string`.
  **`STATUS_LABELS` smette di essere esportata**: da qui in avanti l'etichetta si prende solo
  passando anche la fase.
- In `src/renderer/src/lib/league.ts`: `useRepairPhases(): Map<number, RepairPhase>`.
- La rotta `/lega/:id/riparazione` e la voce «Riparazione» nella barra laterale.

---

- [ ] **Passo 1: Guarda se i due frammenti esistono già**

`releases(n)` e `creditsBack(n)` sono frammenti di conteggio, non codici d'errore, ma il task dei
tredici codici potrebbe averne scritto uno per comporre `REPAIR_HAS_RELEASES` e
`REPAIR_RULES_LOCKED`, che contano gli svincoli anche loro.

```bash
grep -n "export function releases\|export function creditsBack" src/shared/errors.ts
```

Esito atteso: **nessuna riga**. Se una c'è, **non riscriverla**: aprila, leggi i suoi rami, e nel
Passo 2 salta la dichiarazione corrispondente usando quella che c'è. Due funzioni con lo stesso
mestiere e due rami singolari scritti separatamente sono il difetto che `teamsWithFreeSlots`
documenta nel proprio docblock.

- [ ] **Passo 2: I due frammenti, in `errors.ts`**

In `src/shared/errors.ts`, subito dopo `pairings` (oggi finisce alla riga 193) e prima di
`export const errorMessages`:

```ts
/**
 * «1 svincolo» / «21 svincoli», e lo zero a parole.
 *
 * Qui accanto a `credits`, `purchases` e `teams` per la ragione che il CLAUDE.md
 * ripete: un messaggio che conta sa contare fino a uno e a zero. Gli svincoli
 * sono contati in quattro posti — l'intestazione della schermata, la conferma
 * del gesto 7, e i due rifiuti `REPAIR_HAS_RELEASES` e `REPAIR_RULES_LOCKED` —
 * e il primo che si dimentica il ramo è indistinguibile dagli altri finché non
 * lo si legge a schermo.
 *
 * Il ramo dello zero serve a **uno** solo dei quattro, l'intestazione: la
 * conferma del gesto 7 a zero svincoli cambia frase intera («Nessuno svincolo.
 * Apro lo stesso l'asta di riparazione?»), perché lì cambia anche la domanda, e
 * i due rifiuti non esistono a zero — è precisamente lo stato in cui non
 * rifiutano.
 */
export function releases(n: number): string {
  return n === 0 ? 'nessuno svincolo' : n === 1 ? '1 svincolo' : `${n} svincoli`
}

/**
 * «1 credito recuperato» / «512 crediti recuperati».
 *
 * Non `credits(n)` con la parola accanto: «1 credito recuperati» è lo stesso
 * difetto che il CLAUDE.md racconta per «1 versione cristallizzate» — il ramo
 * singolare c'era per il sostantivo e la concordanza stava scritta fuori. Qui il
 * participio sta dentro il ramo, quindi concorda per costruzione.
 *
 * Nessun ramo per lo zero, e non è una dimenticanza: zero cade nel ramo plurale
 * e «0 crediti recuperati» è italiano corretto. Lo zero è raggiungibile —
 * `purchase_price >= 0` in revisione, e metà di 0 fa 0 — quindi la frase deve
 * reggerlo, non evitarlo.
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

- [ ] **Passo 3: Le due frasi in `notices`**

In `src/shared/errors.ts`, in fondo a `notices`, subito prima del `} as const` che oggi è la riga
881:

```ts
  /**
   * Lo stato vuoto della schermata degli svincoli, spec §6 gesto 5.
   *
   * **Due varianti, e la condizione che le sceglie non è quella che sembra.** La
   * frase parla della *proposta del listone* — nessun giocatore in rosa è fuori
   * dal listone — mentre il ramo si sceglie sul *numero di svincoli già fatti*,
   * che è un'altra cosa e varia per conto suo: si può avere zero proposte e tre
   * svincoli a mano, o tre proposte e zero svincoli. Le due condizioni sono
   * indipendenti, e la seconda decide solo se il consiglio in coda è ancora
   * eseguibile: al primo svincolo la finestra non si annulla più (invariante 24),
   * quindi «annulla la riparazione, importalo e riaprila» diventerebbe un
   * consiglio che il servizio rifiuta.
   *
   * Non è un ramo di concordanza e non va «semplificato» in uno: non c'è nessuna
   * parola che concordi con `released`, e la cifra non compare nella frase.
   */
  NO_LISTONE_PROPOSALS: (p: { released: number }) =>
    p.released === 0
      ? 'Nessun giocatore in rosa è fuori dal listone. Se il listone di gennaio non è ancora importato, annulla la riparazione, importalo e riaprila.'
      : 'Nessun giocatore in rosa è fuori dal listone. Il listone di gennaio si importa prima di aprire la riparazione, e adesso la finestra non si annulla più.',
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

Poi:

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
 * Il fissato ha **due politiche diverse**, e non è un dettaglio.
 *
 * Il CLAUDE.md lo dice per i fissati in cui due campi hanno lo stesso valore: uno
 * scambio fra loro è invisibile per costruzione, perché non c'è niente da
 * confrontare. Con `refundStillInSerieA` e `refundGoneFromSerieA` entrambe a
 * `half`, `policyOf` potrebbe leggere il campo sbagliato e ogni prova passerebbe.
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
   * Il valore d'oro qui è **irraggiungibile da `refundOf`**: 99 non è né 47 né
   * 24. Serve a nominare chi ha risposto — per la ragione proposta risponde il
   * main, con la stessa `refundOf` che poi scriverà, e la schermata la stampa
   * invece di rifarne il conto. Con un valore coerente le due strade darebbero
   * lo stesso numero e la prova non distinguerebbe niente.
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

  it('arrotonda al più vicino nell’altro verso: metà di 45 fa 23', () => {
    const r = row({ pricePaid: 45, proposedReason: 'gone_from_serie_a', refundIfReleased: 45 })
    expect(refundPreview(win, r, 'still_in_serie_a')).toBe(23)
  })

  it('con la politica «tutto» torna il prezzo intero', () => {
    const r = row({ pricePaid: 47, proposedReason: 'still_in_serie_a', refundIfReleased: 24 })
    expect(refundPreview(win, r, 'gone_from_serie_a')).toBe(47)
  })
})

describe('releaseSummary', () => {
  /** Ogni campo un numero diverso da tutti gli altri: uno scambio si vede. */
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
 * Quello che la schermata degli svincoli calcola, fuori dal componente.
 *
 * Sta qui e non in `shared/domain.ts` per la ragione di `pairing.ts` e di
 * `search.ts`: è una derivazione su DTO che arrivano dall'IPC, e nessun servizio
 * del main la chiama. Ma è pura, e pura vuol dire che Vitest la esercita senza
 * montare niente — la regola del guardrail è chi la chiama, non quanto è pura.
 *
 * **Nessun import da `@/`**: `vitest.config.ts` aliasa `@shared` e basta, quindi
 * un import dal renderer qui dentro farebbe fallire il file di prova con un
 * errore che parla di percorsi e non di questa regola.
 */

/**
 * La politica in vigore per una ragione.
 *
 * Le due sono impostazioni indipendenti della finestra — è la risposta 6 della
 * spec, e il §4 le tiene in due colonne separate apposta — quindi questa
 * funzione è l'unico posto che sceglie fra loro. Scritta in linea due volte,
 * la seconda prima o poi legge la colonna dell'altra ragione, e il numero
 * sbagliato è plausibile: è pur sempre un rimborso.
 */
export function policyOf(window: RepairWindow, reason: ReleaseReason): RefundPolicy {
  return reason === 'gone_from_serie_a' ? window.refundGoneFromSerieA : window.refundStillInSerieA
}

/**
 * Quanto torna indietro svincolando questa riga con questa ragione.
 *
 * **Asimmetrica di proposito.** Per la ragione che il main ha proposto la cifra
 * è quella che il main ha mandato (`refundIfReleased`), calcolata là con la
 * stessa `refundOf` che poi scriverà: è la riga della spec «così la cifra letta
 * prima di confermare è quella scritta», e usarla invece di rifare il conto è
 * anche ciò che tiene quel campo del contratto letto da qualcuno — un campo che
 * nessuno legge è indistinguibile da un campo rotto.
 *
 * Per l'altra ragione il main non è stato interrogato, perché la richiesta non
 * gli ha mai chiesto quel caso: lì si ricalcola, con la **stessa** funzione pura
 * e le politiche della finestra. Non è una seconda implementazione: è la stessa,
 * chiamata da questo lato del confine.
 */
export function refundPreview(
  window: RepairWindow,
  row: ReleasableRow,
  reason: ReleaseReason,
): number {
  return reason === row.proposedReason
    ? row.refundIfReleased
    : refundOf(row.pricePaid, policyOf(window, reason))
}

export type ReleaseSummary = {
  /** Svincoli già scritti in tutta la finestra. */
  released: number
  /** Crediti recuperati in tutta la finestra. */
  refunded: number
  /** Righe ancora in rosa che il listone marca «non è più in Serie A». */
  proposed: number
  /**
   * Il prezzo più alto ancora in rosa, per l'esempio del pannello delle regole.
   *
   * «Ancora in rosa» e non «dell'annata», ed è la stessa cosa **finché** il
   * pannello si vede: le regole si cambiano solo con zero svincoli
   * (invariante 27), e con zero svincoli nessun acquisto è stato tolto. Detto
   * qui perché fuori da quella condizione il nome mentirebbe.
   */
  topPricePaid: number | null
}

/**
 * I quattro numeri che la schermata guarda, in una passata sola.
 *
 * Il conteggio degli svincoli viene da `releasedCount` e non da
 * `released.length`: è il numero che il main dichiara, ed è quello che i suoi
 * rifiuti contano.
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

Tre mutazioni a mano, una per volta, ognuna rimessa a posto prima della successiva. Ancora
l'espressione al contesto e non al valore nudo: `half` e `all` compaiono anche nei commenti.

1. In `policyOf`, scambia i due rami:
   `reason === 'gone_from_serie_a' ? window.refundStillInSerieA : window.refundGoneFromSerieA`.
   Atteso: **muore** il test di `policyOf` e i due di `refundPreview` sull'altra ragione.
2. In `refundPreview`, togli l'asimmetria: `return refundOf(row.pricePaid, policyOf(window, reason))`.
   Atteso: **muore** «per la ragione proposta usa la cifra che il main ha mandato» (99 contro 47).
   È l'unica prova che distingue le due sorgenti.
3. In `releaseSummary`, `released += team.released.length` al posto di `releasedCount`.
   Atteso: **muore** «somma svincoli e recuperati di tutte le squadre» (0 contro 8), perché il
   fissato dà `releasedCount` senza la lista.

Se una mutazione **sopravvive**, il test non c'è: aggiungilo prima di andare avanti.

```bash
git add src/shared/errors.ts src/renderer/src/features/repair/board.ts src/renderer/src/features/repair/board.test.ts
```

```bash
git commit -m "$(cat <<'EOF'
Il rimborso che la schermata mostra è quello che il main scriverà, e per l'altra ragione lo stesso conto

Il commutatore della ragione fa due domande, e il main ne ha ricevuta una sola:
per la ragione proposta la cifra è la sua, per l'altra si ricalcola con la stessa
`refundOf`. `policyOf` è l'unico posto che sceglie fra le due politiche, che sono
impostazioni indipendenti e leggere quella sbagliata darebbe un numero plausibile.

I due frammenti che contano stanno accanto a `credits` e `purchases`: gli svincoli
si contano in quattro posti, e la cifra dei recuperati non porta un sostantivo
animato accanto.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

- [ ] **Passo 7: L'etichetta di stato smette di poter essere presa da sola**

`STATUS_LABELS` ha **tre** lettori — `Home.tsx:258`, `LeagueView.tsx:174`, `DataSection.tsx:290` —
e il gesto 4 della spec vuole tre valori nuovi. La trappola della scorciatoia aggiunta in un posto
solo dice come va storta: si cambia il posto che si sta guardando e gli altri due restano a dire
«in revisione».

Il rimedio non è ricordarsi di toccarli tutti e tre: è **togliere la porta**. `STATUS_LABELS`
smette di essere esportata, e l'unico modo di ottenere un'etichetta diventa passare anche la fase.

In `src/renderer/src/features/leagues/labels.ts`, sostituisci le righe 17-23:

```ts
import type { RepairPhase } from '@shared/domain'
import type { LeagueDetail } from '@shared/types'

/* … il docblock del modulo resta com'è … */

/**
 * **Non esportata, e non è una svista.** L'etichetta di stato si prende solo da
 * `statusLabel`, che pretende anche la fase della riparazione.
 *
 * Aveva tre lettori indipendenti — la home, la scheda della lega e il riquadro
 * dei fuori-listone nelle impostazioni — e la Fase 10 aggiunge tre valori che
 * nessuno di quei tre saprebbe da solo. Lasciando la tabella aperta, il modo
 * normale di sbagliare sarebbe stato aggiornarne uno: gli altri due avrebbero
 * detto «in revisione» su un'annata in riparazione, che è vero e inutile. Chiusa,
 * quel modo non esiste — il typecheck nomina i tre siti da solo.
 */
const STATUS_LABELS: Record<LeagueDetail['status'], string> = {
  setup: 'in preparazione',
  pre_auction: 'pronta per l’asta',
  auction: 'asta in corso',
  review: 'in revisione',
  closed: 'cristallizzata',
}

/** Le tre parole della spec §6 gesto 4, una per fase della finestra. */
export const REPAIR_STATUS_LABELS: Record<RepairPhase, string> = {
  release: 'riparazione · svincoli',
  bidding: 'riparazione · asta',
  done: 'riparazione chiusa',
}

/**
 * Lo stato di un'annata, con la riparazione quando ce n'è una.
 *
 * **La fase vince solo dentro `review`**, e le due metà di questa riga tirano in
 * direzioni opposte. Da un lato la riparazione vive dentro la revisione — lo
 * stato è davvero `review`, e «in revisione» da solo non direbbe che ci sono
 * svincoli aperti. Dall'altro la finestra **resta** in `done` dopo che il gesto
 * 10 ha cristallizzato la versione 2: da quel momento l'annata è chiusa, e
 * «riparazione chiusa» al posto di «cristallizzata» descriverebbe il passo
 * precedente invece di quello attuale.
 *
 * Tutte e tre le fasi restano raggiungibili sotto `review`: `done` è lo stato fra
 * il gesto 9 e il gesto 10, cioè una revisione che aspetta di essere
 * cristallizzata — ed è esattamente ciò che quella parola dice.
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

`MODE_LABELS`, `FORMAT_LABELS` e `INSTANCE_ROLE_LABELS` restano esportate e intatte.

- [ ] **Passo 8: Da dove i tre lettori prendono la fase**

La fase viaggia su `league.list`, che questa fase arricchisce di `repairPhase`. Due dei tre lettori
non hanno quella riga sottomano: `LeagueView` legge `league.get`, e `DataSection` legge
`dataset.affected`, che porta lo `status` di ogni lega e non la fase.

Nessuno dei due canali va allargato: `league.list` è **già in cache**, perché `AppShell` lo monta
per la barra laterale e `useDense` lo rilegge dalla stessa chiave senza costare una chiamata.

In fondo a `src/renderer/src/lib/league.ts`, e cambia la prima riga in
`import { useMemo } from 'react'` seguita dall'import esistente di `useQuery`:

```ts
/**
 * La fase di riparazione di ogni annata che ne ha una.
 *
 * Stessa chiave di `useDense` e della barra laterale, quindi non costa nessuna
 * chiamata: TanStack la serve dalla cache che la shell ha già riempito. Esiste
 * perché due dei tre lettori di `statusLabel` non hanno la riga di `league.list`
 * sottomano — la scheda della lega legge `league.get`, il riquadro dei
 * fuori-listone legge `dataset.affected` — e la strada corta sarebbe stata
 * allargare quei due contratti per un'etichetta.
 *
 * `?? null` e non `!== null` sul campo: regge sia un `repairPhase: RepairPhase |
 * null` sia un campo facoltativo, e un confronto con `undefined` su un tipo che
 * non lo comprende è un errore del compilatore, non una difesa.
 */
export function useRepairPhases(): Map<number, RepairPhase> {
  const leagues = useQuery({ queryKey: ['league.list'], queryFn: () => call('league.list') })
  return useMemo(() => {
    const map = new Map<number, RepairPhase>()
    for (const l of leagues.data ?? []) {
      const phase = l.repairPhase ?? null
      if (phase !== null) map.set(l.id, phase)
    }
    return map
  }, [leagues.data])
}
```

E in cima al file, accanto agli import esistenti: `import type { RepairPhase } from '@shared/domain'`.

- [ ] **Passo 9: I tre lettori**

`Home.tsx` — riga 8, l'import diventa:

```ts
import { FORMAT_LABELS, MODE_LABELS, statusLabel } from './labels'
```

e la cella (righe 257-259):

```tsx
          <span className="w-32 text-right text-base text-fg-muted">
            {/* La riga della home ha già la fase addosso: `league.list` la porta,
                e questa è l'unica delle tre schermate che non deve andarla a
                cercare. */}
            {statusLabel(league.status, league.repairPhase)}
          </span>
```

`LeagueView.tsx` — riga 23:

```ts
import { FORMAT_LABELS, INSTANCE_ROLE_LABELS, MODE_LABELS, statusLabel } from './labels'
```

aggiungi `useRepairPhases` all'import da `@/lib/league` (se il file non ne importa ancora niente,
`import { useRepairPhases } from '@/lib/league'`), dentro il componente che rende l'intestazione:

```tsx
  const repairPhases = useRepairPhases()
```

e la riga 174:

```tsx
        <span className="ml-auto text-base text-fg-muted">
          {statusLabel(league.status, repairPhases.get(league.id) ?? null)}
        </span>
```

`DataSection.tsx` — riga 6:

```ts
import { statusLabel } from '@/features/leagues/labels'
```

`useRepairPhases` va chiamato nel componente che rende la lista (quello che contiene la riga 290),
in cima con gli altri hook, e la riga diventa:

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

Esito atteso: verde. Se il typecheck nomina un quarto lettore di `STATUS_LABELS`, è un posto che
il conteggio della spec non aveva: aggiornalo allo stesso modo e **dillo**, perché il numero «tre»
sta anche nella spec §6 gesto 4.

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
`done` anche dopo la cristallizzazione della versione 2 e lì la parola giusta
torna a essere «cristallizzata».

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

- [ ] **Passo 10: Le parole della riparazione**

Crea `src/renderer/src/features/repair/labels.ts`:

```ts
import type { RefundPolicy, ReleaseReason } from '@shared/domain'

/**
 * Le parole dei due enum della riparazione, in un posto solo.
 *
 * Stessa ragione di `features/leagues/labels.ts`: il pannello delle regole, la
 * riga che le riassume e il commutatore di ogni riga dicono le stesse cose, e
 * testo sparso fra i componenti è testo che finisce scritto diverso in ognuno.
 */

/** Le due risposte alla domanda «quanto torna indietro?». */
export const REFUND_POLICY_LABELS: Record<RefundPolicy, string> = {
  all: 'tutto',
  half: 'metà',
}

/**
 * Le due voci del commutatore, e **si oppongono**: la spec §6 gesto 5 le vuole
 * così perché confermare comprende dire di no. «svincolato» / «non è più in
 * Serie A» sarebbero due cose che non stanno sullo stesso asse — la prima
 * descrive il gesto, la seconda il giocatore — e chi le legge non saprebbe che
 * sta scegliendo fra due.
 *
 * Il vocabolario della spec §10 dà «svincolato (nessun marchio)» per
 * `still_in_serie_a`: quello è il **marchio** sulla riga, cioè la sua assenza.
 * Qui siamo dentro un commutatore, dove la voce non scelta deve dire cosa
 * succederebbe scegliendola.
 */
export const REASON_LABELS: Record<ReleaseReason, string> = {
  still_in_serie_a: 'resta in Serie A',
  gone_from_serie_a: 'non è più in Serie A',
}
```

- [ ] **Passo 11: Il pannello delle regole**

Crea `src/renderer/src/features/repair/RulesPanel.tsx`:

```tsx
import { useState } from 'react'
import Figure from '@/components/Figure'
import { REFUND_POLICIES, refundOf, type RefundPolicy } from '@shared/domain'
import type { RepairWindow } from '@shared/types'
import { REFUND_POLICY_LABELS } from './labels'

/**
 * «Cambia le regole», spec §6 gesto 5: le tre domande del gesto 3 riaperte
 * finché non c'è nessuno svincolo.
 *
 * Un pannello in linea e non una finestra modale: il §1 del documento 2 non le
 * vuole, e la revisione ha già il precedente — la conferma della
 * cristallizzazione è una striscia dentro la pagina.
 *
 * **Non è il dialogo del gesto 3, ed è voluto.** Quello apre la finestra
 * (`repair.open`, che prende una lega e non esiste ancora una finestra da
 * nominare) e chiude con una frase sul resoconto — «Il resoconto attuale resta
 * la versione 1» — che qui direbbe una cosa già successa. Le due mani scrivono
 * le stesse tre domande su due verbi diversi.
 *
 * **Nessun campo che consegna al blur.** Il minimo è tenuto in una bozza locale
 * aggiornata a ogni battuta, e il bottone non dipende dal suo valore: un campo
 * che consegnasse al blur davanti a un bottone spento finché il valore non
 * arriva lascerebbe il click a cadere nel vuoto, che è la trappola che il
 * CLAUDE.md racconta per intero.
 */
export default function RulesPanel({
  repair,
  topPricePaid,
  busy,
  onSave,
  onCancel,
}: {
  repair: RepairWindow
  /** Il prezzo più alto ancora in rosa, per l'esempio. Null su un'annata senza acquisti. */
  topPricePaid: number | null
  busy: boolean
  onSave: (next: {
    minBid: number
    refundStillInSerieA: RefundPolicy
    refundGoneFromSerieA: RefundPolicy
  }) => void
  onCancel: () => void
}): JSX.Element {
  const [still, setStill] = useState<RefundPolicy>(repair.refundStillInSerieA)
  const [gone, setGone] = useState<RefundPolicy>(repair.refundGoneFromSerieA)
  const [minBid, setMinBid] = useState(repair.minBid)

  return (
    <div className="border-b border-line px-4 py-3">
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
            Il minimo della riparazione e **non** quello dell'annata:
            l'invariante 16 congela il secondo da `auction` in poi, e cambiarlo
            renderebbe illegali gli acquisti di agosto. Sono due colonne diverse
            di proposito, e questa etichetta lo dice per esteso.
          */}
          <span>Puntata minima della riparazione</span>
          <input
            type="number"
            min={1}
            className="w-16 rounded-md border border-line bg-surface-panel px-2 py-1 text-base"
            value={minBid}
            onChange={(e) => {
              const parsed = window.Number(e.target.value)
              // Troncato e mai sotto 1, come i gemelli del wizard: `type="number"`
              // accetta `1.5`, e questo campo alimenta uno `z.number().int()`.
              // Un campo svuotato non vuol dire zero: il valore resta dov'era.
              if (Number.isFinite(parsed) && e.target.value !== '') {
                setMinBid(Math.max(1, Math.trunc(parsed)))
              }
            }}
          />
        </label>
      </div>

      <div className="flex items-center gap-3 pt-3">
        <button
          className="rounded-md border border-line bg-surface-raised px-3 py-1 text-base disabled:opacity-40"
          disabled={busy}
          onClick={() =>
            onSave({ minBid, refundStillInSerieA: still, refundGoneFromSerieA: gone })
          }
        >
          Salva le regole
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
 * Una delle due domande, col suo esempio.
 *
 * L'esempio sta **sul prezzo più alto pagato nell'annata**, spec §6 gesto 3:
 * l'arrotondamento della risposta 4 si vede solo su una cifra vera, e su un
 * fissato dove tutti i prezzi valgono 1 «metà di 1 fa 1» non mostra niente.
 *
 * **L'etichetta prima della cifra, e nessun verbo.** «di 47 tornano indietro 24»
 * concorda col secondo numero e cade a uno; «pagato 47 · recupera 24» è la
 * coppia etichetta-cifra che il resoconto usa già, e non ha niente da
 * accordare. Senza acquisti in rosa l'esempio non si stampa: non c'è nessun
 * prezzo di cui sia l'esempio, e inventarne uno sarebbe una risposta finta a
 * una domanda senza risposta.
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
 * Una rosa nella schermata degli svincoli, spec §6 gesto 5.
 *
 * **L'intestazione mette l'etichetta prima della cifra**, come fa già il
 * resoconto (`ReportView.tsx:301-304`) e per lo stesso motivo: così nessuna
 * parola deve concordare con un numero. «svincolati 3» non ha niente da
 * accordare, «3 svincolati» sì, e con un solo svincolo la riga leggerebbe «1
 * svincolati» — che è il difetto che il CLAUDE.md dice uscito da tre codici
 * diversi in tre task di fila.
 *
 * E i tre campi si stampano **sempre**, con lo zero scritto: «svincolati 0 ·
 * recuperati 0 · in mano 62». Una squadra che non ha svincolato nessuno e una
 * che ha svincolato tre giocatori devono avere la stessa riga con numeri
 * diversi, o il confronto fra due rose diventa un confronto fra due layout.
 *
 * **`repair` e non `window`** come nome della prop: `window` è il globale del
 * browser, che questo file usa davvero (`window.Number`), e ombreggiarlo dentro
 * un componente è il genere di cosa che compila e poi fa altro.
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
  /** Solo in fase `release`. Fuori, la carta è il registro di quello che è successo. */
  editable: boolean
  busy: boolean
  /** La ragione scelta a mano, per acquisto. Assente vuol dire «quella che propone il listone». */
  reasons: ReadonlyMap<number, ReleaseReason>
  onReason: (purchaseId: number, reason: ReleaseReason) => void
  onRelease: (purchaseId: number, reason: ReleaseReason) => void
  onUndo: (releaseId: number) => void
}): JSX.Element {
  return (
    <li className="border-b border-line pb-2">
      <header className="flex flex-wrap items-baseline gap-x-3 border-b border-line px-3 py-1.5">
        {/* La barra del colore squadra, come nella board d'asta: `aria-hidden`
            perché il nome le sta accanto scritto, e il colore da solo non è mai
            un'informazione (documento 7 §12). */}
        <span
          aria-hidden="true"
          className="h-3 w-1 shrink-0 rounded-sm"
          style={{ backgroundColor: team.color }}
        />
        <h2 className="min-w-0 truncate text-base">{team.name}</h2>
        <span className="ml-auto text-base text-fg-muted">
          svincolati <Figure value={team.releasedCount} /> · recuperati{' '}
          {/* `money`, quindi ambra e conteggio in 200ms: è denaro, e l'etichetta
              davanti gli toglie il sostantivo che l'animazione farebbe discordare. */}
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
            Nell'ordine in cui il main le manda, senza riordinare. Un ordine
            deciso qui e uno deciso là darebbero due elenchi diversi della stessa
            rosa, e la riga che il listone propone si trova dal marchio, non dalla
            posizione.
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

/** Una riga ancora in rosa: si può svincolare. */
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
        Il marchio del listone, e **non** è un doppione del commutatore qui
        accanto. Il commutatore dice cosa hai scelto tu; questo dice che il
        listone di gennaio quel giocatore non ce l'ha più. Le due cose si
        separano appena si preme «resta in Serie A» su una riga marcata, che è
        esattamente il gesto che la spec chiama «confermare comprende dire di no».
        Il colore è `--unavailable`, che nel documento 7 §3 significa già «non più
        disponibile» e qui non ha bisogno di significare altro.
      */}
      {row.proposedReason === 'gone_from_serie_a' && (
        <span className="label shrink-0 text-micro text-unavailable">non è più in Serie A</span>
      )}

      <span className="shrink-0 text-fg-muted">
        pagato <Figure value={row.pricePaid} kind="money" /> · recupera{' '}
        {/* Il verbo al presente e non il participio: qui non è ancora successo
            niente. La riga già svincolata qui sotto dice «recuperati», che è un
            fatto. Nessuna delle due concorda con una cifra. */}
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
            {/* Duecento righe con lo stesso nome accessibile sono duecento
                bottoni indistinguibili per chi non vede lo schermo. Lo spazio in
                testa non è una svista: senza, il nome esce attaccato alla parola
                precedente. */}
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

/** Una riga già svincolata: si può solo annullare, e solo in fase `release`. */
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
      <span className="label shrink-0 text-micro">
        {/* La ragione **confermata**, che è quella congelata nella riga di
            svincolo e non si rilegge mai dal listone: `delisted_at` si azzera al
            prossimo import, questa no. Spec §4. */}
        {REASON_LABELS[row.reason]}
      </span>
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
import type { RefundPolicy, ReleaseReason } from '@shared/domain'
import type { ReleaseBoard } from '@shared/types'
import { releaseSummary } from './board'
import { REFUND_POLICY_LABELS } from './labels'
import RulesPanel from './RulesPanel'
import TeamReleases from './TeamReleases'

/**
 * La schermata degli svincoli, spec §6 gesto 5, più il gesto 7 nel piede.
 *
 * Vive dentro la revisione: la finestra di riparazione non è un sesto stato
 * della lega, è una riga figlia con tre fasi sue, e l'annata resta in `review`
 * per tutta la sua durata.
 *
 * **La board si rende in tutte e tre le fasi, con gesti solo in `release`.** In
 * `bidding` e in `done` gli svincoli fatti sono l'unico posto dove leggerli
 * finché la versione 2 del resoconto non esiste, e una schermata che dicesse
 * solo «vai altrove» butterebbe via l'unico registro che c'è. Le righe ancora in
 * rosa invece spariscono: mostrarle senza il bottone sarebbe offrire una cosa
 * che non si può più fare.
 *
 * Il nome della lega non sta in `ReleaseBoard`, che porta la finestra e le rose:
 * si legge da `league.list`, che la barra laterale ha già in cache sulla stessa
 * chiave e che quindi non costa nessuna chiamata.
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

  if (win.isPending) return <Frame>{null}</Frame>

  if (win.isError) {
    return (
      <Frame>
        <p className="text-base text-blocking">
          {win.error instanceof IpcError ? win.error.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </Frame>
    )
  }

  /**
   * Nessuna finestra: non è un errore, è un'annata che non è in riparazione — la
   * gran parte delle annate, per sempre. L'invito nomina il gesto con la parola
   * che sta sul bottone che lo fa, e manda dove quel bottone si trova.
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
      leagueName={leagues.data?.find((l) => l.id === id)?.name ?? ''}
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
  board,
}: {
  leagueId: number
  leagueName: string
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
   * La ragione scelta a mano, per acquisto, e sta qui e non dentro la carta di
   * una squadra.
   *
   * Dentro la carta si sarebbe azzerata a ogni svincolo — la carta si rimonta —
   * portandosi via anche i commutatori girati sulle *altre* righe di quella
   * rosa, che è una perdita silenziosa. Qui sopravvive alle scritture, e le
   * chiavi di righe ormai svincolate restano inerti: nessuno le legge più.
   */
  const [reasons, setReasons] = useState<ReadonlyMap<number, ReleaseReason>>(new Map())

  function absorb(next: ReleaseBoard): void {
    queryClient.setQueryData(['repair.board', repair.id], next)
    queryClient.setQueryData(['repair.get', leagueId], next.window)
    // Uno svincolo cancella un acquisto e cambia crediti e slot: chi legge
    // `auction.state` — la revisione, il pannello di assegnazione, la board —
    // sta guardando una rosa che non esiste più.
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

  async function saveRules(next: {
    minBid: number
    refundStillInSerieA: RefundPolicy
    refundGoneFromSerieA: RefundPolicy
  }): Promise<void> {
    setBusy(true)
    setRefusal(null)
    try {
      const updated = await call('repair.update', { windowId: repair.id, ...next })
      queryClient.setQueryData(['repair.get', leagueId], updated)
      // Le due politiche decidono `refundIfReleased` riga per riga, e il minimo
      // decide il pavimento del pannello d'asta: la board si richiede, non si
      // aggiusta a mano.
      await queryClient.invalidateQueries({ queryKey: ['repair.board', repair.id] })
      void queryClient.invalidateQueries({ queryKey: ['auction.state', leagueId] })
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
      // L'annata torna dov'era, e dov'era lo sa il resoconto: è di là che la
      // riparazione si apre, ed è di là che va riaperta dopo aver importato il
      // listone di gennaio.
      navigate(`/lega/${leagueId}/resoconto`)
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setBusy(false)
    }
  }

  /**
   * Il gesto 7, e chiede sempre conferma.
   *
   * Non come la cristallizzazione, che chiede solo quando c'è qualcosa da
   * elencare: là il passo si disfa («Riapri per modifiche»), qui le fasi vanno
   * solo avanti — `release → bidding → done`, invariante 23 — e dopo non si
   * svincola più nessuno.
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
      // Dove si compra: il pannello di assegnazione è montato nella revisione.
      navigate(`/lega/${leagueId}/revisione`)
    } catch (e) {
      setConfirming(false)
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setBusy(false)
    }
  }

  return (
    <div className="flex h-screen min-h-0 flex-col">
      <header className="flex items-baseline gap-3 border-b border-line px-4 py-2">
        <h1 className="min-w-0 truncate font-display text-heading font-medium">{leagueName}</h1>
        <span className="shrink-0 text-base text-fg-muted">riparazione</span>
        <span className="ml-auto shrink-0 text-base text-fg-muted">
          {/* Due frasi che contano da sole, come l'intestazione della revisione:
              «nessuno svincolo · 0 crediti recuperati» il primo giorno. Testo e
              non `Figure`, quindi niente ambra e niente conteggio — qui i
              sostantivi ci sono, e un numero che si anima accanto a un
              sostantivo scelto sul valore d'arrivo li fa discordare a metà
              animazione. */}
          {releases(summary.released)} · {creditsBack(summary.refunded)}
        </span>
      </header>

      {!editable && (
        <p className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-1.5 text-base text-fg-muted">
          {/*
            La stessa frase del rifiuto, non una sua copia: è lo stesso fatto
            detto alla stessa persona, e scritto due volte le due prendono
            strade diverse. Il precedente è `notices.CRYSTALLISED()` nella
            revisione, che descrive uno stato con le parole con cui la scrittura
            verrebbe respinta.
          */}
          {repair.phase === 'bidding'
            ? errorMessages.REPAIR_RELEASES_CLOSED()
            : 'La riparazione è chiusa: adesso si correggono i prezzi e si cristallizza la versione 2.'}
          <Link
            to={`/lega/${leagueId}/${repair.phase === 'bidding' ? 'revisione' : 'resoconto'}`}
            className="underline underline-offset-2 hover:text-fg"
          >
            {repair.phase === 'bidding' ? 'Vai all’asta di riparazione' : 'Vai al resoconto'}
          </Link>
        </p>
      )}

      {editable && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2 text-base">
          {/* Le regole in vigore, sempre a schermo e non solo mentre si cambiano:
              dopo il primo svincolo non si toccano più (invariante 27) e restano
              l'unica cosa che spiega le cifre della colonna «recupera». */}
          <span className="text-fg-muted">
            resta in Serie A: {REFUND_POLICY_LABELS[repair.refundStillInSerieA]} · non è più in
            Serie A: {REFUND_POLICY_LABELS[repair.refundGoneFromSerieA]} · puntata minima{' '}
            {repair.minBid}
          </span>
          {/*
            I due gesti che l'invariante 27 e la 24 chiudono al primo svincolo
            spariscono insieme, ed è l'unica cosa che l'interfaccia decide qui: i
            servizi rifiutano comunque, con `REPAIR_RULES_LOCKED` e
            `REPAIR_HAS_RELEASES`, che nominano il conteggio.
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
          repair={repair}
          topPricePaid={summary.topPricePaid}
          busy={busy}
          onSave={(next) => void saveRules(next)}
          onCancel={() => setRulesOpen(false)}
        />
      )}

      {refusal !== null && (
        <p className="border-b border-line px-4 py-1.5 text-base text-blocking">{refusal}</p>
      )}

      <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
        {/*
          Lo stato vuoto, e riguarda la **proposta del listone**, non le rose: le
          righe in rosa ci sono, semplicemente nessuna è fuori dal listone di
          gennaio. Per questo sta qui sopra le squadre e non dentro una carta —
          la condizione è di tutta la board — e per questo si vede anche mentre
          l'elenco sotto è pieno.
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
              {/* La seconda etichetta è la stessa nei due rami della conferma,
                  perché il gesto è lo stesso: quello che cambia è la frase
                  sopra, che a zero svincoli fa una domanda invece di riassumere. */}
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
                  dentro `review`: l'annata non cambia stato per averla aperta.
                  Rotta a tre segmenti come le altre, quindi non contende niente
                  a `/lega/nuova/:seriesId`. */}
              <Route path="/lega/:id/riparazione" element={<RepairView />} />
```

- [ ] **Passo 15: La voce nella barra laterale**

Senza, la schermata si raggiunge solo dal resoconto e non si torna. Ma non è una sezione fissa
come le altre sei: esiste solo mentre esiste una finestra.

In `src/renderer/src/components/AppShell.tsx`, dentro `LeagueSections`, dopo `const openId =
useOpenLeagueId()`:

```tsx
  /**
   * La riparazione non è una sezione fissa: compare solo mentre l'annata ne ha
   * una, in tutte e tre le fasi.
   *
   * Anche in `done`, dove non c'è più niente da fare: fino alla versione 2 del
   * resoconto gli svincoli scritti si leggono solo di là, e una voce che sparisce
   * appena il lavoro finisce si porta via il registro insieme al gesto.
   *
   * Dalla lista già in cache, la stessa che decide se la barra si ritrae.
   */
  const repairPhases = useRepairPhases()
  const inRepair = openId !== null && repairPhases.has(openId)
```

e, subito dopo il `SECTIONS.map(...)` dentro il frammento che `LeagueSections` ritorna:

```tsx
      {inRepair && <Entry to={`/lega/${openId}/riparazione`} label="Riparazione" end />}
```

Aggiungi `useRepairPhases` all'import da `@/lib/league` (riga 6), che oggi è
`import { useDense, useOpenLeagueId } from '@/lib/league'`.

```bash
npm run typecheck && npm run lint && npm test
```

Esito atteso: typecheck e lint verdi, e il totale dei test a **472** — i 464 di `main` più gli 8
di `board.test.ts`. Se ne conta meno di 472, un file di prova non compila: guarda il totale, non
solo i falliti.

- [ ] **Passo 16: Guardala nell'app**

Serve un'annata con una finestra in fase `release`: la semina il fissato di questa fase. Se non
c'è ancora, aprila dal resoconto col gesto 2.

```bash
bash .claude/skills/prova-pacchetto/run.sh dev
```

Poi, con gli strumenti `mcp__electron-devtools__*` sulla 9222. Le trappole di casa valgono tutte,
e due mordono proprio qui:

- **Dì che stai guidando** prima di toccare qualcosa, e leggi lo stato **prima e dopo** ogni
  gesto: la finestra è una sola, e una battuta dell'utente in mezzo alle tue sembra un difetto
  dell'app.
- **Ogni espressione dentro una IIFE**, o il secondo giro muore su `Identifier … has already been
  declared` — che si legge come un errore di sintassi nell'espressione appena scritta.
- **`className.split(' ').includes(…)`** e mai `includes` sulla stringa: `bg-surface-raised`
  combacia dentro `hover:bg-surface-raised`, e «quale voce del commutatore è scelta» risponderebbe
  «tutte e due».

Cinque cose da guardare, e la quinta è quella che nessuna rilettura del codice trova:

1. Naviga a `#/lega/<id>/riparazione` e conta le carte: una per squadra, con la riga
   «svincolati 0 · recuperati 0 · in mano N» **su tutte**, compresa una squadra che non ha
   svincolato nessuno. Se una riga si accorcia, il ramo a zero è tornato.
2. Premi «non è più in Serie A» su una riga che il listone **non** marca, e leggi la cifra della
   colonna «recupera» prima e dopo: deve cambiare secondo la politica dell'altra ragione. Poi
   rimettila e guarda che torni esatta.
3. Svincola una riga. La carta deve mostrare la riga fra le svincolate, la squadra guadagnare
   crediti, e il conteggio in cima passare a «1 svincolo». Poi «Annulla» e guarda che torni tutto.
4. Con almeno uno svincolo, «Cambia le regole» e «Annulla la riparazione» devono **sparire**.
5. La riga di stato in **tutte e tre** le schermate: la home (`#/`), la scheda dell'annata
   (`#/lega/<id>`) e Impostazioni → Dati, se quella lega ha giocatori fuori dal listone. Devono
   dire tutte e tre «riparazione · svincoli». Leggile davvero: una delle tre che dicesse ancora
   «in revisione» è vera, e per questo non si nota.

Un rilievo che nasce da qui va **verificato eseguendo**, e la toppa **rieseguita**: una correzione
scritta su un rilievo non è una correzione provata.

- [ ] **Passo 17: Il commit**

```bash
git add src/renderer/src/features/repair src/renderer/src/App.tsx src/renderer/src/components/AppShell.tsx
```

```bash
git commit -m "$(cat <<'EOF'
La schermata degli svincoli, dove il listone propone e l'utente conferma dicendo anche di no

Ogni rosa con il prezzo pagato e quanto tornerebbe indietro, calcolato dal main
con la stessa `refundOf` che poi scriverà. Le righe che il listone marca portano
il proprio marchio, che non è il commutatore: quello dice cosa hai scelto tu, e
sono due fatti che si separano appena si preme «resta in Serie A» su una riga
marcata.

L'intestazione di squadra mette l'etichetta prima della cifra e stampa gli stessi
tre campi anche a zero, così nessuna parola concorda con un numero e due rose si
confrontano riga per riga. La conferma del passo che chiude gli svincoli si compone
di due frammenti che contano da soli, perché i due numeri variano per conto loro.

La board si rende in tutte e tre le fasi con i gesti solo nella prima: finché la
versione 2 del resoconto non esiste, gli svincoli scritti si leggono solo qui.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 14: L'asta di riparazione, il resoconto, e i documenti

I gesti 8, 10 e 11 della spec — l'asta che si fa dopo gli svincoli, la seconda cristallizzazione, il
resoconto che distingue i crediti recuperati — più i documenti, che dopo tredici task dicono ancora
che i canali sono 63 e che le invarianti sono venti.

Il gesto 8 **non è una schermata nuova**: è `ReviewView` con dentro `AssignPanel`, cioè un
componente riusato da un'altra fase. È la trappola che ha colpito T16, e qui è armata più che là:
`AssignPanel` prende **quattro** decisioni su `status === 'review'` più una quinta implicita
(`selectable = !owners.has(p.id)`, `AssignPanel.tsx:144` — un posseduto non è attenuato, è **non
selezionabile**). Il Passo 8 le censisce tutte e cinque prima di toccarne una.

**File:**
- Modifica: `src/shared/domain.ts` — una funzione pura nuova, `inSerieAInRepair`, accanto a `checkPurchase`
- Modifica: `src/shared/domain.test.ts` — le sue quattro prove
- Modifica: `src/shared/errors.ts:191` (accanto a `pairings`, il frammento che conta) e dentro `notices` (`:616-878`)
- Modifica: `src/shared/errors.test.ts` — i due rami di `freePlayers`
- Modifica: `src/shared/snapshot.ts:237-241` (`SnapshotReport`) e `:310-318` (la coda di `snapshotReport`)
- Modifica: `src/shared/snapshot.test.ts` — la prova di `topRefunded`
- Modifica: `src/renderer/src/features/auction/AssignPanel.tsx` — `:42-79` (le prop), `:113` (l'indice), `:174-178` (le squadre), `:189` (`aggiunta`), `:277-286` (la violazione), `:391-395` (la banda), `:526` (il segnaposto), `:751-839` (`Results`)
- Modifica: `src/renderer/src/features/review/ReviewView.tsx` — `:1` (gli import), `:117-233` (il contesto), `:217-226` (le anomalie), `:313-328` (l'intestazione), `:434-450` (le righe), `:461-475` (il pannello), `:478-510` (il piede)
- Modifica: `src/renderer/src/features/review/Row.tsx` — le prop, la cella del prezzo, il selettore di squadra, e il commento `:280-283` che oggi dichiara il contrario dell'invariante 35
- Modifica: `src/renderer/src/features/review/Controls.tsx:36` (`state.league.minBid` → `state.bidMinimum`)
- Modifica: `src/renderer/src/features/report/ReportView.tsx` — `:274-290` (le statistiche), `:292-373` (le squadre)
- Modifica: `src/renderer/src/components/Reference.tsx:255` (la riga `Ctrl/Cmd+Z` di `SHORTCUTS`)
- Modifica (solo se il Passo 2 lo chiede): `src/shared/contracts.ts` (`playerRow`) e `src/main/ipc/handlers.ts:304-403` (`player.list`)
- Modifica: `docs/01-scope-e-modello-dati.md` §3 (le due entità), §4 (il DDL dei dati utente), §5 (le invarianti 21-35), §7 (le quattro chiavi dell'impronta)
- Modifica: `docs/02-flussi-e-schermate.md` §3 (la mappa), §4.10, §4.11, §4.15 (nuova), §6 (una riga), §7 (le righe nuove), §8 (gli stati vuoti)
- Modifica: `docs/03-architettura.md:277` (il numero) e `:283-303` (l'elenco), più un capoverso di prosa
- Modifica: `docs/05-roadmap-claude-code.md` §Fase 10 (riscritta) e `:492` (lo stato del progetto)
- Modifica: `docs/06-testing.md` §5 (come si prova un servizio con una finestra e tre fasi)
- Modifica: `CLAUDE.md` — tre righe nuove nella tabella delle trappole
- Test: nessun file nuovo. Le prove di questo task sono quattro casi in `domain.test.ts`, due in `errors.test.ts`, una in `snapshot.test.ts`, e una misura nell'app in esecuzione — perché il resto è interfaccia, e il `CLAUDE.md` dice «niente test sull'interfaccia in v1».

**Interfacce:**

- *Consuma, dai task precedenti:*
  - `refundOf(pricePaid: number, policy: RefundPolicy): number` · `sunkOf(pricePaid: number, refund: number): number` · `creditsOf(budget: number, spent: number, sunk: number): number` da `src/shared/domain.ts` — questo task non li chiama, li **cita** nei documenti.
  - `bidBounds(minBid: number, paidByThisTeam: number | null): BidBounds` con `BidBounds = { floor: number; reserve: number; floorFrom: 'league' | 'repurchase' }`, e la firma nuova `checkPurchase(r: RosterState, role: ClassicRole, price: number, bid: BidBounds, severity: 'blocking' | 'advisory'): Violation[]`.
  - `REPAIR_PHASES`, `type RepairPhase = 'release' | 'bidding' | 'done'`, `RELEASE_REASONS`, `type ReleaseReason`.
  - La quinta variante di `Violation`, `{ code: 'BELOW_REPURCHASE_FLOOR'; blocking: boolean; detail: { n: number } }`, e il suo ramo in `violationMessage(v, team, role)`.
  - `type RepairWindow`, `type ReleasedRow`, `type ReleaseBoard` da `src/shared/types.ts`.
  - I canali `repair.get` (`{ leagueId }` → `RepairWindow | null`) e `repair.board` (`{ windowId }` → `ReleaseBoard`).
  - `errorMessages.REPAIR_NOT_CLOSED`, `errorMessages.PURCHASE_LOCKED_BY_REPAIR({ phase })`, `errorMessages.PURCHASE_FROM_BEFORE_REPAIR` da `src/shared/errors.ts`.
  - Su `auction.state`: `bidMinimum: number` (§8 della spec), `severity: 'blocking' | 'advisory'` (invariante 31), `repair` (invariante 30). **Le tre forme si misurano al Passo 2 e non si presumono**: il Passo 2 dice cosa fare per ognuna delle due forme possibili di `repair`.
  - Su `TeamReport` (`src/shared/snapshot.ts`): `released: number`, `refunded: number`, `sunk: number`, e `byRole[r].sunk`. Su `SnapshotContent`: `repair?: { baseVersion: number; minBid: number; refundStillInSerieA: RefundPolicy; refundGoneFromSerieA: RefundPolicy; releases: SnapshotRelease[] }`, dove ogni svincolo porta `uuid`, `teamUuid`, `playerName`, `pricePaid`, `refund`, `slotRole`, `reason`.
  - `REPAIR_PHASE_LABELS: Record<RepairPhase, string>` da `src/renderer/src/features/leagues/labels.ts` (gesto 4).
- *Produce, per chi verrà dopo:*
  - `inSerieAInRepair(delisted: boolean, released: ReleaseReason | null): boolean` in `src/shared/domain.ts` — l'invariante 29 come funzione pura, la sola definizione di «è in Serie A a gennaio» che il renderer e il servizio possono condividere.
  - `freePlayers(n: number): string` in `src/shared/errors.ts`, e le due voci di `notices`: `RELEASED_FROM({ team, price })`, `ARRIVED_AFTER()`.
  - `SnapshotReport.topRefunded: TeamReport | null` in `src/shared/snapshot.ts`.
  - `type RepairContext` esportato da `src/renderer/src/features/auction/AssignPanel.tsx`, e la prop `repair: RepairContext | null` del pannello.
  - I documenti allineati: 72 canali nel documento 3 (elenco **e** numero), 35 invarianti nel documento 1, il §4.15 del documento 2, la Fase 10 del documento 5 riscritta, tre righe nuove nella tabella delle trappole.

---

- [ ] **Passo 1: Da dove si parte, e il numero che serve dopo**

L'albero è quello che il Task 13 ha lasciato. Guardalo, e prendi nota del totale dei test:

```bash
git status --porcelain
npm test 2>&1 | tail -5
```

Scrivi il totale su un foglio. Serve ai Passi 5, 7 e 17 per una ragione precisa del `CLAUDE.md`: **un file di test che non compila mostra *meno* test, non test che falliscono**. Se al Passo 17 il totale è calato invece di essere cresciuto, il file nuovo non è stato eseguito e il verde non vuol dire niente.

Prima del Task 1 di questa fase erano **464 in 19 file** (misurato l'8 settembre 2026 su `main`, commit `24fc400`): i task da 1 a 13 ne hanno aggiunti, quindi il numero di oggi è più alto e la sola cosa che conta è che questo task lo faccia salire di sette.

- [ ] **Passo 2: I cinque agganci di questo task, misurati e non presunti**

Questo task è l'ultimo della fase e legge cose che hanno scritto altri. Nessuna delle cinque si presume: si guardano tutte adesso, prima di scrivere una riga, perché ognuna decide una forma diversa del codice più sotto.

```bash
# 1. auction.state porta il minimo della finestra e la severità?
grep -n 'bidMinimum\|severity' src/shared/contracts.ts

# 2. auction.state porta la finestra, e con dentro cosa?
grep -n 'repair' src/shared/contracts.ts | head -30

# 3. il resoconto sa di svincoli?
grep -n 'refunded\|sunk\|released' src/shared/snapshot.ts | head -20

# 4. le etichette delle tre fasi esistono, e come si chiamano?
grep -rn 'REPAIR_PHASE' src/renderer/src/features/leagues/labels.ts

# 5. il listone dice chi è arrivato dopo?
grep -n 'arrived' src/shared/contracts.ts src/main/ipc/handlers.ts
```

Cosa fare di ogni risposta:

1. **`bidMinimum` e `severity` devono esserci.** Sono il §8 della spec e l'invariante 31, e senza di loro la board stamperebbe `30 · max 27` mentre il servizio rifiuta a 15. Se mancano, fermati e dillo: non calcolarli nel renderer — l'invariante 31 dice per esteso che la severità «la calcola il main una volta sola e la spedisce», e il ternario di `AssignPanel.tsx:284` deve **sparire**, non diventare falso.
2. **`repair` su `auction.state` ha due forme possibili**, e il Passo 12 le copre tutte e due. Se le righe di svincolo che porta hanno accanto la squadra (un `fantaTeamId` o un `teamName`), il contesto si costruisce da lì. Se portano solo `ReleasedRow` — che nel contratto è `{ id, uuid, playerId, playerName, pricePaid, refund, slotRole, reason }`, cioè **senza squadra**, perché nella board la squadra è il nodo che le contiene — allora la provenienza «svincolato da Gambe Grosse per 47» da lì non si può scrivere, e il Passo 12 aggiunge la query `repair.board`, che la squadra ce l'ha.
3. **`refunded`, `sunk` e `released` devono esserci su `TeamReport`.** Se mancano, fermati e dillo: **non aggiungerli qui**. Sono la spesa del §7 punto 3 della spec, e scritti due volte darebbero due sottrazioni sullo stesso `left`.
4. Se le etichette si chiamano in un altro modo, cambia **la riga di import** del Passo 13 e nient'altro.
5. Se `arrived` non arriva al renderer, lo aggiunge il Passo 3. È tre righe, e senza di lui il gesto 8 perde una delle sue tre provenienze.

- [ ] **Passo 3: «Non c'era nel listone precedente» deve arrivare fino al renderer**

Da fare **solo se il punto 5 del Passo 2 non ha trovato niente.** La colonna `player.arrived_at` esiste dalla `0005`; qui le si dà il viaggio fino alla lista dei giocatori.

In `src/shared/contracts.ts`, dentro `playerRow`, sotto `delisted`:

```ts
  /**
   * Arrivato con un listone successivo a quello che ha fondato la stagione: la
   * popolazione (c) del §0 della spec, quella che l'asta di riparazione compra
   * senza che nessuno l'abbia mai svincolata.
   *
   * Falso per tutti finché un secondo listone della stessa stagione non entra:
   * la `0005` riempie `arrived_at` a `0` su ogni riga esistente, quindi subito
   * dopo la migrazione «nuovo a gennaio» è l'insieme vuoto. Non è un difetto,
   * è la data d'ingresso che comincia a essere registrata da lì in poi.
   */
  arrived: z.boolean(),
```

In `src/main/ipc/handlers.ts`, dentro `player.list`: aggiungi `arrivedAt: player.arrivedAt,` alla `select` (accanto a `delistedAt: player.delistedAt,`), e sotto la `.all()` la soglia:

```ts
    /**
     * Il minimo della stagione, non uno zero scritto a mano.
     *
     * «Nuovo» è relativo al listone che ha fondato la stagione, e quello vale
     * `0` solo finché la `0005` è l'ultima cosa che ha toccato queste righe: un
     * database seminato dopo, o un import di una stagione nata dopo la
     * migrazione, ha una base diversa da zero e il confronto con lo zero
     * direbbe che sono nuovi tutti.
     */
    const arrivedFloor = rows.reduce((min, r) => (r.arrivedAt < min ? r.arrivedAt : min), Infinity)
```

e nel `map` finale, accanto a `delisted`, la riga `arrived: row.arrivedAt > arrivedFloor,`.

```bash
npm run typecheck
```

- [ ] **Passo 4: La prova che fallisce — l'invariante 29 come funzione pura**

L'invariante 29 dice quale insieme si compra dentro la finestra: **chiunque sia in Serie A a gennaio e non sia di nessuno**, dove «in Serie A» è la **ragione confermata** dove esiste e `player.delisted_at IS NULL` altrove. Ha tre lettori — il filtro dei risultati, il conteggio della banda, e `requireBuyableInWindow` nel servizio — quindi è una funzione pura, o le tre risposte divergeranno il giorno che qualcuno cambia una delle tre.

In `src/shared/domain.test.ts`, in coda al blocco delle prove di `checkPurchase`:

```ts
describe('inSerieAInRepair', () => {
  // I quattro casi sono 2×2 e non tre: la conferma vince in tutti e due i
  // versi, ed è il punto dell'invariante 29. Con un solo verso provato, la
  // metà che il §5 della spec chiama «correzione e non aggiunta» resterebbe
  // scoperta — un confermato `still_in_serie_a` che il listone ha già tolto.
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

Aggiungi `inSerieAInRepair` all'import da `./domain` in cima al file.

```bash
npm test -- domain
```

Deve fallire perché la funzione non esiste. Un fallimento di *tipo*, non un test rosso: leggilo e vai avanti.

- [ ] **Passo 5: La funzione, e il totale che sale di quattro**

In `src/shared/domain.ts`, subito dopo `checkPurchase`:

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
 * Era il difetto comune alle tre proposte del §3 della spec: filtravano tutte su
 * `delisted_at`, e su quello la conferma dell'utente avrebbe spostato i
 * **crediti** e non la **disponibilità**.
 *
 * Qui e non nel servizio perché i lettori sono tre: il filtro dei risultati del
 * pannello, il conteggio della banda che gli sta sopra — che è la sola
 * definizione di questa popolazione che l'utente legge — e
 * `requireBuyableInWindow`, che è quello che rifiuta davvero. Tre risposte
 * scritte a mano sarebbero tre popolazioni.
 */
export function inSerieAInRepair(delisted: boolean, released: ReleaseReason | null): boolean {
  return released === null ? !delisted : released === 'still_in_serie_a'
}
```

```bash
npm test
```

Verde, e il totale è salito di **quattro**. Se è salito di meno, o è calato, il file di test non ha compilato: guarda il totale, non solo i falliti.

- [ ] **Passo 6: Rompila apposta**

```
/muta src/shared/domain.ts
```

La mutazione da guardare è quella che rovescia la ragione (`=== 'still_in_serie_a'` → `!==`) e quella che toglie la conferma (`released === null ? !delisted : !delisted`). Devono morire tutte e due. Se una sopravvive, il caso che le manca è il verso che il Passo 4 chiama «la conferma vince anche contro il listone».

- [ ] **Passo 7: Le tre frasi, e il ramo a uno**

In `src/shared/errors.ts`, dopo `pairings` (`:191-193`):

```ts
/**
 * Quanti giocatori l'asta di riparazione ha davanti, nella banda del §6 gesto 8.
 *
 * Qui accanto agli altri frammenti che contano, e non in linea nel pannello: è
 * la sola definizione della popolazione comprabile che l'utente vede, e «1
 * giocatori liberi» sotto un titolo che dice «riparazione» è la prima cosa che
 * legge chi apre quella schermata.
 *
 * Nessun ramo per lo zero. Il conteggio è il listone intero meno le rose, e il
 * database di sviluppo dà **531 giocatori vivi nel 2026-27 contro i 300 slot
 * della lega più grande** — dodici squadre per venticinque caselle. Uno zero
 * vorrebbe dire un listone più piccolo delle rose, che è la lega su cui
 * `coherenceWarnings` avvisa già alla creazione; e se arrivasse, «0 giocatori
 * liberi» è italiano, mentre «1 giocatori liberi» non lo è.
 */
export function freePlayers(n: number): string {
  return n === 1 ? '1 giocatore libero' : `${n} giocatori liberi`
}
```

Dentro `notices`, prima di `PICK_A_TEAM`:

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
   * riguarda una riga sola, quella sotto cui è scritta.
   *
   * Chi era rimasto invenduto non porta niente, ed è il terzo caso: le
   * provenienze sono due e le righe senza provenienza sono la maggioranza.
   */
  ARRIVED_AFTER: () => 'non c’era nel listone precedente',
```

In `src/shared/errors.test.ts`, accanto alle altre prove dei frammenti:

```ts
describe('freePlayers', () => {
  it('sa contare fino a uno', () => {
    expect(freePlayers(1)).toBe('1 giocatore libero')
    expect(freePlayers(34)).toBe('34 giocatori liberi')
  })
})
```

```bash
npm test -- errors
```

Verde, due prove in più.

- [ ] **Passo 8: Il censimento delle cinque decisioni, scritto prima di toccarle**

`AssignPanel` è il componente che il §12 della spec elenca fra le trappole armate: riusato in riparazione, si porterebbe dietro le regole della revisione. Prima di cambiarlo, scrivi cosa decide. In cima al file, in coda al docblock del modulo (`AssignPanel.tsx:12-35`):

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
 *   4. **Quali violazioni bloccano.** Non è più un ternario: è
 *      `state.severity`, che il main calcola una volta sola (invariante 31). In
 *      revisione `advisory`, in riparazione `blocking` — le invarianti di merito
 *      tornano vere mentre si compra.
 *   5. **Chi è selezionabile.** Un posseduto non è attenuato, è **non
 *      selezionabile** (`selectable`, e `nextSelectable` che ci salta sopra).
 *      Questa è l'unica delle cinque che non guarda lo stato, e per questo è la
 *      più facile da dimenticare. Dentro la finestra si aggiunge un secondo
 *      insieme di esclusi, ma per un'altra strada: chi non è in Serie A a
 *      gennaio non è «non selezionabile», **non compare affatto** — è tolto
 *      dall'indice della ricerca, quindi non è nemmeno un risultato.
```

Poi la prop, in coda a quelle esistenti (`AssignPanel.tsx:78`), con il tipo esportato sopra il componente:

```ts
/**
 * Quello che l'asta di riparazione aggiunge al pannello, e `null` fuori da una
 * finestra aperta.
 *
 * Costruito dalla vista e non chiesto qui dentro: il pannello non fa query — è
 * la stessa ragione per cui `pastPrices` arriva già pronta — e la vista è il
 * solo posto che sa se questa lega ha una finestra.
 */
export type RepairContext = {
  /** La fase, che decide se questo pannello è montato e se `Ctrl/Cmd+Z` vive. */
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

e la prop:

```ts
  /** La riparazione in corso, o null: vedi il punto 1 del docblock del modulo. */
  repair: RepairContext | null
```

Aggiungi `RepairPhase` all'import da `@shared/domain`. Non compilerà finché il Passo 12 non passa la prop dai due siti di montaggio: è voluto, ed è il compilatore che li nomina.

- [ ] **Passo 9: La banda, che dice quale insieme conta**

Il §6 gesto 8: «Riparazione di gennaio · minimo 1 · 34 giocatori liberi». Il conteggio è la sola definizione della popolazione che l'utente vede, quindi la banda deve dire **quale** insieme conta — quello dell'invariante 29, non «svincolati più arrivi», che è un altro insieme e più piccolo.

Sopra il `return`, accanto agli altri `useMemo`:

```ts
  /**
   * Chi si può comprare adesso, e chi non compare affatto.
   *
   * Il filtro sta **sull'indice della ricerca** e non sui risultati: uscito di
   * qui, un giocatore fuori dalla Serie A di gennaio non è un risultato
   * attenuato — non è un risultato. È la differenza fra le due righe del §7,
   * «già acquistato» (compare, non selezionabile) e «non è più in Serie A»
   * (non compare), e messo sui risultati avrebbe accorciato la lista di otto a
   * numeri arbitrari senza dire perché.
   */
  const buyable = useMemo(
    () => (repair === null ? players : players.filter((p) => !repair.outOfSerieA.has(p.id))),
    [players, repair],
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

e `const index = useMemo(() => haystack(buyable), [buyable])` al posto della riga 113.

`byId` resta su `players` e non su `buyable`: una bozza può nominare un giocatore che nel frattempo è uscito dall'insieme, e allora il pannello deve poterlo ancora leggere per dire di no — con `buyable` diventerebbe `null`, cioè «nessun giocatore scelto», e il campo prezzo si spegnerebbe da solo senza una riga che lo spieghi.

Poi la banda, sopra l'`h2` di `:393`:

```tsx
      {repair !== null && (
        <div className="flex flex-wrap items-baseline gap-x-2 rounded-md border border-line bg-surface-raised px-2 py-1">
          <span className="label text-micro text-fg-muted">Riparazione di gennaio</span>
          {/* `animate={false}`: il minimo della finestra non cambia mai mentre
              questa banda è a schermo — `repair.update` è rifiutato dal primo
              svincolo in poi e in fase `bidding` non esiste (§14). Una cifra che
              conta annuncerebbe un cambiamento che non può avvenire. */}
          <span className="text-base text-fg-muted">
            · minimo <Figure value={state.bidMinimum} kind="money" animate={false} />
          </span>
          <span className="text-base text-fg-muted">· {freePlayers(free)}</span>
        </div>
      )}
```

Aggiungi `freePlayers` all'import da `@shared/errors`.

- [ ] **Passo 10: La provenienza, sotto ogni riga dei risultati**

Nel corpo del componente, accanto a `owners`:

```ts
  /**
   * Da dove viene ogni riga, per il §6 gesto 8.
   *
   * Tre casi e due frasi: svincolato da qualcuno, arrivato col listone nuovo, e
   * — la maggioranza — rimasto invenduto ad agosto, che non porta niente. Il
   * silenzio è la terza risposta e non un caso non gestito: scrivere «era
   * libero» sotto quasi ogni riga sarebbe rumore su una lista che si legge in
   * pochi secondi, ed è lo stesso argomento con cui `NEVER_BOUGHT_BEFORE` resta
   * fuori da questo pannello e vive nel dettaglio giocatore.
   *
   * Lo svincolo vince sull'arrivo quando un giocatore è tutti e due — è
   * possibile: uno svincolato a gennaio può essere entrato con lo stesso
   * listone che lo ha portato — perché nomina una squadra e una cifra, mentre
   * l'altra dice solo che è nuovo.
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

Passala a `Results` (`:431-437`) come `provenance={provenance}`, dichiarala fra le sue prop —

```ts
  /** Da dove viene la riga, durante l'asta di riparazione. Vuota fuori. */
  provenance: ReadonlyMap<number, string>
```

— e disegnala dentro `Results`, **dopo** il blocco `{owner && …}` (`:824-828`):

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

`owner === undefined` prima: un giocatore di qualcuno non ha una provenienza da mostrare — se l'hanno ricomprato dentro la finestra, la riga che conta è «Già a Real Fanta per 61», che è quella di adesso.

- [ ] **Passo 11: Il pavimento della coppia, il segnaposto, e il ternario che sparisce**

Tre modifiche nello stesso giro, perché sono la stessa cosa vista in tre punti.

Al posto del blocco `violation` (`:277-286`), e sopra di lui:

```ts
  /**
   * Lo svincolo di **questo** giocatore, se c'è.
   *
   * Serve due volte e per due mestieri diversi: qui sotto per il pavimento —
   * che vale solo per la squadra che l'aveva, §2 risposta 5 — e nel segnaposto
   * del campo prezzo. La riga della lista invece porta la cifra come
   * informazione, e non è la stessa domanda: là la squadra non è ancora scelta.
   */
  const released = chosen === null || repair === null ? null : repair.releasedBy.get(chosen.id) ?? null

  /**
   * Quanto ha pagato **questa** squadra per **questo** giocatore, o null.
   *
   * Chiunque altro paga il minimo della finestra: è la risposta 5 del §2 della
   * spec, e la ragione per cui il pavimento non può stare sulla finestra o sul
   * giocatore. Dipende dalla coppia.
   */
  const paidByThisTeam =
    released !== null && team !== null && released.teamId === team.id ? released.pricePaid : null

  /**
   * Pavimento e riserva, separati.
   *
   * Il quarto argomento di `checkPurchase` faceva due mestieri — pavimento e
   * riserva dentro `maxBid` — e passargli il pavimento del riacquisto avrebbe
   * spostato in silenzio anche il tetto di ogni squadra con più di uno slot
   * libero: misurato al §8 della spec, a rosa vuota con 500 crediti un prezzo
   * di 24 passa con minimo 1 e diventa `EXCEEDS_MAX_BID {max: 0}` con minimo 24.
   */
  const bounds = useMemo(
    () => bidBounds(state.bidMinimum, paidByThisTeam),
    [state.bidMinimum, paidByThisTeam],
  )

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

Il docblock che stava sopra il ternario (`:261-276`) va riscritto, non cancellato: dice una cosa vera e ne prometteva una che adesso è falsa.

```
  /**
   * La severità viene dal main, e in revisione **niente blocca**.
   *
   * Era un ternario su `status === 'review'`, e il §12 della spec lo elenca fra
   * le trappole: nel main `editablePhase` e `severityOf` sono un'unione chiusa e
   * il typecheck parla, qui un ternario **taceva** e cadeva su `blocking`.
   * Dentro la finestra di riparazione sarebbe caduto dalla parte sbagliata due
   * volte — la revisione non blocca, la riparazione sì, e sono lo stesso stato.
   *
   * Il resto dell'argomento originale resta vero e vale ancora per la revisione
   * fuori dalla finestra: il §4.10 chiede l'opposto dell'asta, «mentre sposti un
   * giocatore da una squadra all'altra la seconda è per forza sforata per un
   * istante», e i crediti di una squadra sforata sono negativi, quindi
   * `INSUFFICIENT_CREDITS` direbbe «Real Fanta ha -4 crediti». Il pannello
   * controlli lo dice meglio a due dita di distanza.
   */
```

Il selettore delle squadre (`:174-178`), che smette di guardare lo stato:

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

`aggiunta` (`:189`), che nella finestra torna a essere un'assegnazione:

```ts
  /**
   * Lo stesso pannello, con un altro nome sopra.
   *
   * In asta si assegna un giocatore appena chiamato; in revisione si aggiunge
   * una riga dimenticata, e il §4.10 quel controllo lo chiama «+ Aggiungi un
   * acquisto». L'asta di riparazione **assegna**: è un'asta, con un tavolo e
   * delle chiamate, e chiamarla «aggiungi» sotto una banda che dice
   * «Riparazione di gennaio» direbbe che si sta correggendo qualcosa.
   */
  const aggiunta = state.league.status === 'review' && repair === null
```

E il segnaposto del prezzo (`:526`):

```tsx
          /* Il pavimento della coppia, che compare **quando la squadra è
             scelta**: prima di allora non esiste, perché dipende da chi compra.
             Fuori dalla riparazione `bidBounds(minimo, null)` dà il minimo
             dell'annata, che è esattamente quello che c'era scritto prima. */
          placeholder={String(bounds.floor)}
```

Aggiungi `bidBounds` all'import da `@shared/domain`.

```bash
npm run typecheck
```

Fallisce sui due siti di montaggio, che non passano `repair`. È il Passo 12.

- [ ] **Passo 12: Il contesto della riparazione, costruito una volta sola**

In `src/renderer/src/features/auction/AuctionView.tsx`, dove monta `AssignPanel`, passa `repair={null}` con la ragione accanto:

```tsx
            {/* Mai qui: la finestra vive in `review` (§3 della spec), e questa
                vista è montata su `/lega/:id/asta`. Esplicito e non predefinito,
                perché un valore predefinito vorrebbe dire che il sito che se ne
                dimentica non fallisce — la stessa ragione per cui `pastPrices`
                è obbligatoria. */}
            repair={null}
```

In `ReviewView.tsx`, dentro `Table`, dopo la query `priceHistory`:

```tsx
  /**
   * La finestra di riparazione di quest'annata, se c'è.
   *
   * `auction.state` la porta già (§11 della spec) e questa è la sua traduzione
   * in ciò che il pannello legge: **una sola conversione, in un solo posto**. Se
   * la forma spedita dal main cambia, cambia questo `useMemo` e nient'altro —
   * nessun'altra riga di questa vista o del pannello legge `state.repair`.
   */
  const repair = useMemo<RepairContext | null>(() => {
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
      if (!inSerieAInRepair(false, r.reason)) outOfSerieA.add(r.playerId)
    }
    for (const p of players.data?.players ?? []) {
      if (releasedBy.has(p.id)) continue
      if (!inSerieAInRepair(p.delisted, null)) outOfSerieA.add(p.id)
    }
    return {
      phase: open.phase,
      baseSequence: open.baseSequence,
      releasedBy,
      arrived: new Set((players.data?.players ?? []).filter((p) => p.arrived).map((p) => p.id)),
      outOfSerieA,
    }
  }, [state.repair, players.data])
```

`inSerieAInRepair(false, r.reason)` col primo argomento a `false`: per uno svincolato il listone non ha voce in capitolo, e passargli `p.delisted` avrebbe dato la risposta giusta per caso — la funzione ignora il primo argomento quando il secondo c'è, ma scriverlo così fa credere il contrario a chi legge.

**Se il Passo 2 ha trovato che `state.repair` non porta la squadra su ogni svincolo**, la mappa si costruisce dalla board, che ce l'ha: aggiungi accanto alle altre query

```tsx
  /**
   * La board degli svincoli, per la sola provenienza.
   *
   * `state.repair` porta le righe ma non la squadra — nella board la squadra è
   * il nodo che le contiene — e «svincolato da Gambe Grosse per 47» ha bisogno
   * del nome. Una query in più su una schermata che non ha fretta: la revisione
   * è la vista che il §4.10 disegna con «la logica opposta a quella dell'asta».
   */
  const board = useQuery({
    queryKey: ['repair.board', state.repair?.id ?? null],
    queryFn: () => call('repair.board', { windowId: state.repair?.id as number }),
    enabled: state.repair !== null,
  })
```

e nel `useMemo` il ciclo diventa

```tsx
    for (const t of board.data?.teams ?? []) {
      for (const r of t.released) {
        releasedBy.set(r.playerId, { teamId: t.teamId, teamName: t.name, pricePaid: r.pricePaid })
        if (!inSerieAInRepair(false, r.reason)) outOfSerieA.add(r.playerId)
      }
    }
```

con `board.data` fra le dipendenze.

Poi passa la prop al pannello (`:465-474`): `repair={repair}`.

Import da aggiungere in cima: `inSerieAInRepair` da `@shared/domain`, `type RepairContext` da `@/features/auction/AssignPanel`.

```bash
npm run typecheck
```

- [ ] **Passo 13: L'intestazione, le anomalie, e la fase in cui non si compra**

Tre righe della stessa vista, e la terza è quella che un pannello riusato non prenderebbe mai da sé.

**L'intestazione** (`:324`) smette di dire «revisione» quando non è quello che sta succedendo:

```tsx
        <span className="shrink-0 text-base text-fg-muted">
          {repair === null ? 'revisione' : REPAIR_PHASE_LABELS[repair.phase]}
        </span>
```

Non è `STATUS_LABELS`: quello lo leggono le tre schermate del §6 gesto 4, questa parola è scritta a mano qui dentro da T16 e sarebbe rimasta a dire «revisione» sopra un'asta.

**Le anomalie** (`:217-226`) e il pannello controlli (`Controls.tsx:36`) passano al minimo della finestra:

```ts
        rosterAnomalies(
          { credits: t.credits, filled: t.filled, slots: state.slots },
          state.bidMinimum,
        )
```

La completabilità si misura sul minimo che vale **adesso**: con la finestra aperta a minimo 5, una squadra con 4 crediti e uno slot libero non è a posto, e con `league.minBid` il pannello direbbe di sì mentre il servizio dice di no.

**La fase `release`**: qui non si compra (invariante 25), e un pannello che rifiuta ogni Invio è peggio di un pannello assente. Al posto del blocco che monta `AssignPanel` (`:461-475`):

```tsx
          {/* «+ Aggiungi un acquisto in fondo, per le righe dimenticate durante
              l'asta.» §4.10. Alla lettera: è quel pannello, non una sua copia —
              e da questa fase è anche l'asta di riparazione, che è la ragione
              per cui il pannello ha imparato a leggere una finestra.

              In fase `release` non c'è: l'invariante 25 rifiuta ogni acquisto
              finché gli svincoli sono aperti, e tre Invio che finiscono in un
              rifiuto sono la definizione di un bottone morto. */}
          <div className="border-t border-line">
            {repair !== null && repair.phase === 'release' ? (
              <p className="px-4 py-3 text-base text-fg-muted">
                Gli svincoli sono aperti: qui si compra quando li chiudi.
              </p>
            ) : (
              <AssignPanel …le prop di prima, più repair={repair} />
            )}
          </div>
```

- [ ] **Passo 14: La tabella durante la finestra, e i due rifiuti che la coprono**

La risposta 9 del §2: dentro la finestra non si corregge e non si cancella, e la correzione aspetta la fine della riparazione. Sono **due codici e non uno** perché dicono due cose diverse, e l'interfaccia li deve distinguere allo stesso modo: `purchase.delete` è chiuso per **tutte** le righe finché la finestra è aperta, `purchase.update` solo per le righe **di prima**.

In `ReviewView.tsx`, sopra il `map` delle righe:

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
    repair === null || repair.phase === 'done'
      ? null
      : errorMessages.PURCHASE_LOCKED_BY_REPAIR({ phase: repair.phase })
```

e dentro il `map`, per riga:

```tsx
                    {/* Solo gli acquisti nati dentro la finestra si correggono:
                        sulla sequenza e non sul tempo, come l'invariante 35 —
                        `sequence` è l'ordine di registrazione dell'annata, e un
                        orario direbbe la stessa cosa solo finché nessuno
                        importa una sessione. */}
                    frozenWhy={
                      repair === null || repair.phase === 'done' || line.sequence > repair.baseSequence
                        ? null
                        : errorMessages.PURCHASE_FROM_BEFORE_REPAIR()
                    }
                    deleteWhy={deleteWhy}
```

In `Row.tsx`, le due prop nuove:

```ts
  /** Perché questa riga non si corregge, o null. Spegne prezzo e squadra. */
  frozenWhy: string | null
  /** Perché nessuna riga si toglie, o null. Sostituisce la voce del menu. */
  deleteWhy: string | null
```

Il campo prezzo e il selettore di squadra prendono `disabled={frozenWhy !== null}`, e la cella del menu diventa:

```tsx
        {menu && (
          <div className="absolute right-2 top-8 z-20 rounded-lg border border-line bg-surface-panel shadow-overlay">
            {deleteWhy === null ? (
              <button
                className="whitespace-nowrap px-3 py-1.5 text-base text-blocking hover:bg-surface-panel"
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
              // «non adesso», e questa è invece una via che esiste ed è
              // un'altra — si svincola.
              <p className="max-w-64 px-3 py-1.5 text-sm text-fg-muted">{deleteWhy}</p>
            )}
          </div>
        )}
```

E il commento sopra quella cella (`Row.tsx:280-283`), che oggi dichiara il contrario di quello che questa fase rende vero:

```tsx
      {/* Il menu del §4.10, e il menu *è* la cautela: eliminare una riga in
          revisione non ha un annulla — `auction.undo` toglie l'ultimo acquisto
          registrato, non una riga qualunque — quindi la protezione è che ci
          vogliano due gesti, non una domanda in mezzo allo schermo.
          L'eccezione è la finestra di riparazione: lì `undo` è ammesso
          (invariante 35) e toglie solo l'ultimo acquisto **nato dentro la
          finestra**, e la cancellazione di una riga qualunque non lo è affatto —
          il menu porta la frase al posto del bottone. */}
```

- [ ] **Passo 15: `Ctrl/Cmd+Z` dove non c'è mai stato, e i due posti che lo dicono**

L'invariante 35, dal lato del renderer. Oggi il gestore di tastiera vive in `AuctionView.tsx:375`, che in `review` **non è montato**: senza questa parte il servizio saprebbe annullare e nessuno potrebbe chiederglielo.

In `ReviewView.tsx`, `absorb` e un `undo` stabili, perché un effetto che si riscrive a ogni render riaggancia il listener a ogni battuta:

```tsx
  const absorb = useCallback(
    (next: AuctionState): void => {
      queryClient.setQueryData(['auction.state', state.league.id], next)
      void queryClient.invalidateQueries({ queryKey: ['league.list'] })
      void queryClient.invalidateQueries({ queryKey: ['auction.history', state.league.id] })
    },
    [queryClient, state.league.id],
  )

  const undo = useCallback(async (): Promise<void> => {
    setRefusal(null)
    try {
      absorb(await call('auction.undo', { leagueId: state.league.id }))
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    }
  }, [absorb, state.league.id])

  /**
   * `Ctrl/Cmd+Z`, e **solo** dentro un'asta di riparazione aperta.
   *
   * Fuori dalla finestra il servizio risponde `AUCTION_NOT_OPEN`, e una
   * scorciatoia che rifiuta sempre è indistinguibile da una scorciatoia rotta:
   * il §12 della spec la chiama «stato con un lettore solo», e qui il lettore
   * sarebbe un rifiuto. Registrato solo in `bidding`, così il tasto o annulla o
   * non c'è.
   *
   * Su `window` e non su un campo, come in `AuctionView`: il §6 dà a
   * `Ctrl/Cmd+Z` come ambito «asta», non «assegnazione», e in revisione il fuoco
   * sta quasi sempre in una cella della tabella.
   */
  useEffect(() => {
    if (repair === null || repair.phase !== 'bidding') return
    function onKey(e: KeyboardEvent): void {
      if (!isMod(e) || e.key.toLowerCase() !== 'z') return
      e.preventDefault()
      void undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [repair, undo])
```

Import: `useCallback` da `react`, `isMod` da `@/lib/keys`.

Poi i **due posti** che elencano le scorciatoie. Non se ne aggiunge una: `Ctrl/Cmd+Z` ne guadagna un luogo, e il conto resta 14 righe nel documento contro 13 in `SHORTCUTS`, con la differenza voluta e commentata a `Reference.tsx:263-278`. Ma la colonna «dove» cambia in tutti e due, o uno dei due promette meno di quello che il tasto fa.

In `src/renderer/src/components/Reference.tsx:255`:

```ts
  ['Ctrl/Cmd+Z', 'annulla l’ultimo acquisto, in asta e nell’asta di riparazione'],
```

In `docs/02-flussi-e-schermate.md` §6:

```bash
python3 - <<'PY'
import io
p = 'docs/02-flussi-e-schermate.md'
s = io.open(p, encoding='utf-8').read()
vecchio = "| `Ctrl/Cmd+Z` | Annulla l'ultimo acquisto | asta |"
nuovo = "| `Ctrl/Cmd+Z` | Annulla l'ultimo acquisto | asta, e asta di riparazione (solo gli acquisti nati nella finestra) |"
assert s.count(vecchio) == 1, s.count(vecchio)
io.open(p, 'w', encoding='utf-8').write(s.replace(vecchio, nuovo))
PY
```

- [ ] **Passo 16: Cristallizzare durante la riparazione**

L'invariante 32: `snapshot.create` è rifiutato finché la finestra non è `done`. Il rifiuto esiste già nel servizio; qui il bottone smette di prometterlo.

Nel piede della revisione (`:503-508`):

```tsx
              <button
                className="mx-auto rounded-md border border-line bg-surface-raised px-4 py-1.5 text-base disabled:opacity-40"
                disabled={repair !== null && repair.phase !== 'done'}
                onClick={() => void crystallise()}
              >
                {asking ? 'Cristallizza lo stesso' : 'Cristallizza il resoconto'}
              </button>
              {/* La frase accanto al bottone spento, e presa da `errors.ts`:
                  è quella che il servizio rifiuterebbe, quindi spegnere il
                  bottone non nasconde niente — dice la stessa cosa prima. Un
                  bottone spento senza la sua ragione è la cosa che il §8 chiama
                  «manda a cercare il guasto dalla parte sbagliata». */}
              {repair !== null && repair.phase !== 'done' && (
                <p className="text-sm text-fg-muted">{errorMessages.REPAIR_NOT_CLOSED()}</p>
              )}
```

- [ ] **Passo 17: La quarta statistica, che esiste solo a gennaio**

Il §6 gesto 11: «in cima, una quarta statistica che compare solo qui: più crediti recuperati».

Prima la prova, in `src/shared/snapshot.test.ts`, accanto a quelle di `snapshotReport`:

```ts
  it('nomina chi ha recuperato di più, e nessuno quando non c’è una riparazione', () => {
    // Il fissato senza `repair` è quello che il file usa già: la statistica non
    // esiste, e la sua assenza è la differenza fra il resoconto di settembre e
    // quello di gennaio.
    expect(snapshotReport(content).topRefunded).toBe(null)
  })
```

più il caso pieno, sul fissato con la riparazione che il task dello snapshot ha lasciato in questo file — se non c'è, costruiscilo qui con due squadre e due svincoli **di cifre diverse**, perché due valori uguali rendono invisibile uno scambio fra le due squadre.

In `src/shared/snapshot.ts`, `SnapshotReport` guadagna un campo:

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

e la coda di `snapshotReport`:

```ts
  const topRefunded = best((t) => t.refunded)
  return {
    teams,
    topPurchase,
    topAttack: topAttack && topAttack.byRole.A.spent > 0 ? topAttack : null,
    richest: best((t) => t.left),
    // A zero è null, e i due modi di arrivarci si equivalgono: nessuna finestra,
    // oppure una finestra in cui nessuno ha svincolato — che il §6 gesto 7
    // dichiara legittima. In tutti e due i casi non c'è nessuno da nominare.
    topRefunded: topRefunded && topRefunded.refunded > 0 ? topRefunded : null,
  }
```

```bash
npm test
```

Il totale è salito di uno o due secondo quante prove hai scritto. Se è calato, il file non compila.

- [ ] **Passo 18: Il resoconto di gennaio**

`ReportView.tsx`, quattro modifiche, e tutte condizionate a `file.repair !== undefined` perché **un resoconto di settembre deve restare identico a com'era**: è la stessa proprietà che il §9 della spec chiede all'impronta, letta dal lato dello schermo.

Sopra il `return` di `Report`:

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

**Uno.** La quarta statistica, in coda alle tre (`:290`):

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

**Due.** I tre numeri che sommano al budget, nell'intestazione di squadra (`:320-323`):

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

**Tre.** Il bruciato per reparto, nella riga delle quattro spese (`:343-347`):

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

**Quattro.** Il blocco degli svincoli, dopo la lista degli acquisti (`:370`) e dentro lo stesso `li` della squadra:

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

«recuperati» e non «rientrati»: il §10 della spec dice perché, ed è una collisione dentro lo stesso flusso — «rientrati» è già stampato da `Comparison.tsx:57` e nomina i **giocatori** tornati nel listone, cioè la popolazione del gesto 1, due schermate prima.

```bash
npm run typecheck && npm test
```

- [ ] **Passo 19: I tre hook, prima di guardare l'app**

```bash
for f in src/shared/errors.ts src/renderer/src/features/auction/AssignPanel.tsx \
         src/renderer/src/features/review/ReviewView.tsx \
         src/renderer/src/features/report/ReportView.tsx; do
  for h in palette copy; do
    jq -n --arg f "$f" --arg c "$(cat "$f")" '{tool_input:{file_path:$f, content:$c}}' \
      | bash .claude/hooks/$h.sh
  done
done
```

Si invocano col contenuto e non col solo percorso: gli hook leggono le **righe aggiunte** dal payload, e col solo `file_path` escono in silenzio dopo tre righe — un silenzio indistinguibile da «nessun rilievo».

`palette` avviserà sull'ambra: le cifre nuove sono tutte crediti, quindi è corretta e frequente. `copy` guarda i testi italiani, e l'unica cosa che deve dire è che i numeri delle frasi sanno contare fino a uno.

- [ ] **Passo 20: Le due misure che nessun test può fare**

L'app in esecuzione, sul fissato del §13 (dieci squadre, rose piene, prezzi a due e tre cifre tutti diversi, una versione cristallizzata, una finestra in `bidding`):

```bash
bash .claude/skills/prova-pacchetto/run.sh dev
```

Poi, dal protocollo DevTools, cinque letture. Dichiarale prima di farle, se l'utente sta usando l'app: la finestra è una sola e il DOM non dice chi ha premuto.

1. **La banda.** Deve dire tre cose e la terza è un numero: `Riparazione di gennaio · minimo N · M giocatori liberi`. Verifica `M` contro la definizione, non contro l'occhio — dal contesto della pagina, `player.list` meno i posseduti meno gli esclusi. Se `M` è «svincolati più arrivi» invece che «tutti i liberi in Serie A», il filtro è finito sui risultati invece che sull'indice.
2. **La provenienza.** Cerca un giocatore svincolato: sotto la riga, `svincolato da <squadra> per <cifra>`. Cerca un arrivo: `non c’era nel listone precedente`. Cerca un invenduto qualunque: **niente**. Le tre righe sono tre casi diversi e un test non le distingue.
3. **Il segnaposto del prezzo.** Scegli un giocatore svincolato, lascia vuota la squadra: il segnaposto è il minimo della finestra. Scrivi la squadra che l'aveva: diventa la cifra pagata. Scrivi un'altra squadra: torna al minimo. È il pavimento della coppia, ed è l'unica cosa in questa schermata che dipende da due scelte insieme.
   Guidando da DevTools, `el.focus()` **prima** di scrivere e un `focusout` emesso a mano: con la finestra non a fuoco, un `blur()` non fa scattare niente e il modello non riceve il testo — ha già finto due bug che non c'erano.
4. **`Ctrl/Cmd+Z`.** Emetti il `keydown` su **uno** dei due fra `document` e `window`, non su tutti e due: un evento con `bubbles` emesso su `document` risale a `window`, e il gestore registrato lì girerebbe due volte. Il listener di questa vista sta su `window`. Leggi il numero di acquisti prima e dopo.
5. **Il selettore di versione, con due righe.** È il §6 gesto 10, ed è un ramo (`versions.length > 1`, `ReportView.tsx:243`) che **nessun dato vero ha mai reso**. Cristallizza la seconda versione e guarda: due opzioni, la più recente per prima — `listSnapshots` ordina `desc(version)` e la barra sceglie `versions[0]` — ognuna con la sua data e la sua impronta corta; il piede che dice «creerà la versione 3»; e passando dalla 2 alla 1 solo le cifre cambiate che contano, perché `Figure` con `money` anima 200ms e quelle ferme restano ferme.

Scrivi i numeri misurati accanto alle righe che li reggono, come fa il resto della repo: una misura giusta invecchia, e senza «da cosa dipende» il prossimo lettore non sa quando è scaduta.

- [ ] **Passo 21: `docs/01` — le due tabelle, il DDL, quindici invarianti, e una frase che è diventata falsa**

Il §3, dopo la voce `**Purchase**` dell'elenco delle entità:

```markdown
**RepairWindow** — l'asta di riparazione di gennaio, come riga figlia dell'annata: la fase in cui si trova, da quale stato è stata aperta, la puntata minima della riparazione e le due politiche di rimborso. Ce n'è **al più una per annata** (invariante 21). Non è un sesto valore di `league.status`: la finestra vive dentro `review`, che è già scrivibile, e allargare il CHECK di quella colonna avrebbe voluto dire un rebuild di tabella — misurato, `DROP TABLE league` con sette tabelle svuotate in cascata e `migrate: ok` in uscita.

**PlayerRelease** — uno svincolo, con **congelato dentro** tutto quello che serve a disfarlo: uuid, sequenza, prezzo, data d'acquisto, ruolo di slot e la ragione confermata. Non è una `purchase` con una data di fine: la riga `purchase` viene cancellata per davvero, perché l'indice unico su `(league_id, player_id)` è quello che rende il riacquisto possibile. È anche il motivo per cui i sei campi sono copiati e non riletti: `player.role_classic` lo riscrive il listone di gennaio, `player.delisted_at` si azzera al reimport successivo, e uno svincolo riletto a marzo direbbe che si è liberato uno slot diverso da quello che si è liberato.
```

E alla voce `**Player**`, in coda: `arrived_at` è la data d'ingresso nel listone della stagione — `0` per tutte le righe che c'erano prima della `0005`, più alta per chi arriva con un listone successivo. È la sola cosa che distingue la popolazione «nuovo a gennaio», e **non sta nell'oggetto `columns` dei due import**, che è insieme i valori da inserire e il `set` dell'upsert: messa lì si riscriverebbe a ogni reimport e «nuovo» diventerebbe «tutti».

Il §4, `### Dati utente`, dopo `CREATE TABLE purchase` e i suoi indici:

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

più, su `player`, la colonna `arrived_at INTEGER NOT NULL DEFAULT 0`.

Sotto il blocco, accanto alla frase sull'antenata che lo schema non può dire:

```markdown
**I primi due CHECK che legano due colonne della stessa riga.** Prima della `0005` ogni CHECK dello schema ne guardava una sola. `repair_window`'s ultimo lega fase e timbri, e `player_release.refund <= price_paid` vieta di inventare crediti. Sono immediati e non differibili: fase e timbro devono viaggiare nello **stesso** `UPDATE`, o la transazione muore a metà. E il secondo è una rete, non la regola — la regola è `refundOf`, e un rifiuto che passasse dal CHECK arriverebbe al renderer come `UNKNOWN`.
```

Il §5, dopo la 20:

```markdown
21. Un'annata ha **al più una finestra di riparazione**, e una finestra appartiene a un'annata sola. *(indice unico `idx_repair_league`, più la guardia gemella in `repair.open`)*
22. La finestra si apre solo su un'annata con **almeno una versione cristallizzata**, e solo da `closed` o `review`; aprendola da `closed` la riporta in `review` nella stessa transazione, riusando la scrittura di `snapshot.reopen`.
23. Le fasi vanno **solo avanti**: `release → bidding → done`. Lo dicono `REPAIR_TRANSITIONS` e `canRepairStep` in `domain.ts`, gemelle di `LEAGUE_TRANSITIONS`; la coerenza fra fase e timbri la ridice il CHECK, che però non vede la riga di prima.
24. Una finestra **si annulla solo in fase `release` e con zero svincoli**, e allora rimette lo stato da cui era stata aperta. Funziona perché in `release` non si scrive nient'altro: con zero svincoli l'annata è identica all'istante dell'apertura.
25. **In fase `release` non si compra e non si corregge. In fase `bidding` non si svincola**, `purchase.delete` resta rifiutato, e `purchase.update` vale solo su un acquisto nato dentro la finestra.
26. Uno svincolo cancella la riga `purchase` e ne **congela** prezzo, ruolo di slot, sequenza, uuid, data d'acquisto e ragione, in una transazione sola. Un giocatore si svincola al più una volta per finestra.
27. **Il rimborso lo calcola il servizio** con la politica in vigore, non lo porta la richiesta, e non si ricalcola mai. Le due politiche e il minimo si cambiano solo finché non c'è nessuno svincolo **e** la fase è `release`.
28. I crediti residui di una rosa hanno **una sola implementazione**, `creditsOf`, ed è `budget − spesi − bruciati`. `snapshotReport` scala il residuo un acquisto e uno svincolo per volta, e `planTotals` risponde a un'altra domanda: entrambi lo dicono nel proprio docblock.
29. **Nella finestra si compra chi è in Serie A a gennaio e non è di nessuno.** «In Serie A» è la **ragione confermata** dove esiste, e `player.delisted_at IS NULL` altrove: la conferma vince in tutti e due i versi. La parte pura è `inSerieAInRepair` in `domain.ts`.
30. Il pavimento del prezzo ha **una sola implementazione**, `bidBounds`, e dipende dalla **coppia** (giocatore × squadra): chi svincola paga la cifra intera per riprendersi il suo, chiunque altro il minimo della finestra.
31. In fase `bidding` le invarianti di merito **tornano bloccanti**, e la severità la calcola il main una volta sola e la spedisce dentro `auction.state`.
32. `snapshot.create` è **rifiutato finché la finestra non è `done`**.
33. L'impronta di uno snapshot copre **anche gli svincoli**, e un'annata senza finestra produce l'impronta di prima **byte per byte**: la quarta chiave è omessa, non messa a `null`.
34. Il prezzo pagato per un giocatore in un'annata **non si perde quando lo si svincola**: la storia dei prezzi legge acquisti **∪** svincoli.
35. In fase `bidding` `auction.undo` è ammesso, e toglie **solo** l'ultimo acquisto nato dentro la finestra — cercato sulla `sequence` maggiore di `base_sequence`, non sul tempo. Fuori dalla finestra resta rifiutato com'è oggi.
```

E in coda alla sezione:

```markdown
**La 29 è una correzione, non un'aggiunta.** Prima di lei l'unica cosa che decideva chi si può comprare era `delisted_at`, e su quello la conferma dell'utente avrebbe spostato i **crediti** e non la **disponibilità**. Il divieto che presupponeva non esisteva affatto: misurato il 5 settembre 2026 sul database di sviluppo, un giocatore marcato `delisted_at` è stato comprato il giorno dopo, perché `assign` non filtrava quella colonna da nessuna parte — mentre due commenti del confine dichiaravano il contrario.

**La 28 e la 30 sono la stessa forma di regola, e per lo stesso motivo.** Sono aritmetica su crediti e slot, quindi funzioni pure in `domain.ts` provate con Vitest, chiamate dal servizio dentro la transazione e dal pannello per spegnere il bottone. Il §12 del documento 2 lo dice al negativo: senza il minimo della finestra spedito dentro `auction.state`, la board stamperebbe una puntata massima che il servizio rifiuta.
```

Il §7, la frase sull'impronta:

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

Lo stesso commento vive anche in `src/shared/snapshot.ts:74-78` e cita il documento alla lettera. Se il task dello snapshot non l'ha già riscritto, riscrivilo qui: una frase falsa in un documento **e** in un commento è la trappola dell'affermazione di completezza, contata due volte.

```bash
grep -n 'copre solo' src/shared/snapshot.ts docs/01-scope-e-modello-dati.md
```

Deve tacere. E se tace perché il pattern è sbagliato invece che per assenza, apri i due punti e guardali: il silenzio di un `grep` non prova un'assenza.

- [ ] **Passo 22: `docs/02` — la mappa, due schermate, i casi limite, gli stati vuoti**

Prima la mappa del §3, dentro il blocco della Lega:

```bash
python3 - <<'PY'
import io
p = 'docs/02-flussi-e-schermate.md'
s = io.open(p, encoding='utf-8').read()
vecchio = " ├─ Revisione         (a asta finita: correzione libera, poi cristallizzazione)\n"
nuovo = (" ├─ Revisione         (a asta finita: correzione libera, poi cristallizzazione)\n"
         " ├─ Riparazione      (a gennaio: prima gli svincoli, poi l'asta di riparazione)\n")
assert s.count(vecchio) == 1, s.count(vecchio)
io.open(p, 'w', encoding='utf-8').write(s.replace(vecchio, nuovo))
PY
grep -n 'path="/lega/:id' src/renderer/src/App.tsx
```

La seconda riga è il controllo: **vince il codice, si corregge il documento.** Se la schermata degli svincoli ha una rotta, scrivila accanto come fanno le tre viste del confronto; se sta dentro `/lega/:id/revisione`, la riga della mappa lo dice invece di promettere una stanza che non c'è.

Poi il §4.10, in coda, la sola cosa che cambia della revisione:

```markdown
**Durante la riparazione la tabella si irrigidisce, e in due modi diversi.** Nessuna riga si **toglie**, in nessuna delle due fasi: dentro la finestra un acquisto si toglie svincolando, non cancellando — se `purchase.delete` restasse aperto restituirebbe il 100% dei crediti senza lasciare traccia, cioè due clic per aggirare la politica «metà». E si **corregge** solo quello che è nato dentro la finestra: gli acquisti di settembre aspettano la fine della riparazione, perché correggerne il prezzo mentre qualcuno se lo ricompra vorrebbe dire spostare il pavimento sotto un'asta in corso. Sono due rifiuti e non uno, e la tabella li dice in due posti diversi: il menu della riga porta la frase al posto del bottone, i campi delle righe vecchie sono spenti.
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

**L'asta.** Lo stesso pannello dell'asta, con una banda in cima: `Riparazione di gennaio · minimo 1 · 34 giocatori liberi`. Quel conteggio è la sola definizione della popolazione comprabile che si veda, quindi la banda deve dire **quale** insieme conta: chiunque sia in Serie A a gennaio e non sia di nessuno — gli svincolati di stasera, chi era rimasto invenduto ad agosto, e chi nel listone di gennaio c'è e in quello di prima non c'era. Non «svincolati più arrivi», che è un insieme più piccolo.

Ogni riga dei risultati porta la sua provenienza: «svincolato da Gambe Grosse per 47», «non c'era nel listone precedente», e niente per chi era rimasto libero, che è la maggioranza. La cifra sulla riga è **informazione, non il pavimento**: il pavimento dipende dalla coppia — solo la squadra che l'aveva paga la cifra intera per riprenderselo — e la squadra si sceglie dopo, quindi compare come segnaposto del campo prezzo appena la squadra è scelta. Chi non è in Serie A a gennaio non compare affatto.

`Ctrl/Cmd+Z` funziona, e **solo sugli acquisti nati nella finestra**: quelli di settembre non si annullano, si correggono quando la riparazione è chiusa.

**La chiusura.** «Chiudi la riparazione» riporta l'annata a essere una revisione normale — adesso si sistemano le sviste di settembre — e poi si cristallizza la versione 2. Prima di allora «Cristallizza» è spento e dice perché.
```

Le righe nuove dei casi limite del §7, in coda alla tabella:

```markdown
| Riparazione aperta su un'annata senza resoconto | Bloccata | "Cristallizza il resoconto prima di aprire la riparazione." |
| Seconda riparazione sulla stessa annata | Bloccata | "Questa annata ha già avuto la sua riparazione." |
| Annullare la riparazione con degli svincoli fatti | Bloccata | "Ci sono già 3 svincoli: la riparazione non si annulla più." · al singolare "C'è già 1 svincolo: …" |
| Cambiare le regole dopo il primo svincolo | Bloccata | "C'è già 1 svincolo: le regole non si cambiano più." |
| Stesso giocatore svincolato due volte | Bloccata | "È già svincolato." |
| Svincolare a svincoli chiusi | Bloccata | "Gli svincoli sono chiusi: adesso si compra." |
| Comprare mentre gli svincoli sono aperti | Bloccato | "L'asta di riparazione non è ancora aperta." |
| Riprendersi il proprio svincolato sotto la cifra pagata | Bloccata | "Gambe Grosse lo aveva pagato 47 crediti: per riprenderlo serve la stessa cifra" |
| Comprare chi non è più in Serie A | Bloccato, e non compare nemmeno nei risultati | "Non è più in Serie A: a gennaio non si compra." |
| Togliere un acquisto durante la riparazione | Bloccato, con la via che esiste | in `release`: "Mentre gli svincoli sono aperti un acquisto si toglie svincolando, non cancellando." · in `bidding`: "Gli svincoli sono chiusi. Le correzioni agli acquisti aspettano la fine della riparazione." |
| Correggere un acquisto di settembre durante la riparazione | Bloccata | "Questo acquisto è di prima della riparazione: si corregge quando la riparazione è chiusa." |
| Cristallizzare a riparazione aperta | Bloccata | "Chiudi la riparazione prima di cristallizzare la versione 2." |
| Import del listone con un'altra annata della stessa stagione in riparazione | Bloccato, e nomina una lega che può non essere quella | "Fanta fotta è in revisione su questa stagione. Aggiorna il listone quando il resoconto è cristallizzato." |
```

L'ultima riga è scomoda e va scritta lo stesso: il rifiuto nomina **una lega qualsiasi** della stagione, non quella che stai riparando, perché il filtro è per stagione e non per lega. È la ragione per cui il listone si importa prima di aprire qualunque finestra.

E gli stati vuoti del §8, due righe:

```markdown
| Svincoli, nessuno fuori dal listone e nessuno svincolato a mano | "Nessun giocatore in rosa è fuori dal listone. Se il listone di gennaio non è ancora importato, annulla la riparazione, importalo e riaprila." |
| Svincoli, nessuno fuori dal listone ma qualche svincolo già fatto | "Nessun giocatore in rosa è fuori dal listone. Il listone di gennaio si importa prima di aprire la riparazione, e adesso la finestra non si annulla più." |
```

Due righe e non una perché le due condizioni sono indipendenti: la proposta del listone può essere vuota mentre degli svincoli a mano esistono già, e il consiglio della prima — annulla e riapri — nella seconda sarebbe un invito a un gesto che non c'è più.

- [ ] **Passo 23: `docs/03` — nove canali, e un numero che si conta**

L'elenco, in coda al gruppo `snapshot.*` e prima di `update.*`:

```
repair.open             repair.get              repair.update           repair.cancel
repair.board            repair.release          repair.undoRelease      repair.closeReleases
repair.close
```

Il numero (`docs/03-architettura.md:277`) passa da **63** a **72**. Non contarlo a mano e non contarlo col `grep` che la riga cita: quel comando ne conta 65 su una repo dove i canali sono 63, e due di quelli canali non sono. Il numero autorevole è l'espressione che usa `coverage.test.ts`:

```bash
npx tsx -e "import {contracts} from './src/shared/contracts.ts'; console.log(Object.keys(contracts).length)"
```

Poi il verso che il conteggio da solo non copre — due errori opposti si annullano, e il numero è il modo peggiore di accorgersene:

```bash
npx tsx -e "
import {contracts} from './src/shared/contracts.ts'
import {readFileSync} from 'node:fs'
const doc = new Set(readFileSync('docs/03-architettura.md','utf8')
  .split('### I canali')[1].split('\`\`\`')[1].split(/\s+/).filter(Boolean))
const code = new Set(Object.keys(contracts))
console.log('nel documento e non nel codice:', [...doc].filter(c => !code.has(c)))
console.log('nel codice e non nel documento:', [...code].filter(c => !doc.has(c)))
"
```

Le due liste devono essere vuote. Provalo piantando un nome inventato nel blocco del documento: se l'harness non parla, non è l'elenco a essere giusto.

Infine il capoverso, dopo quello sugli otto canali della lega multi-annata:

```markdown
**I nove canali della riparazione sono quattro coppie e una lettura.** `repair.open`/`repair.cancel` e `repair.release`/`repair.undoRelease` sono gesti rifattibili, e lo sono per la stessa ragione dei confronti: si sbaglia a scriverli, non a leggerli. `repair.closeReleases` e `repair.close` invece **non hanno inverso**, ed è la risposta 7 fatta canale — le fasi vanno solo avanti, come gli stati della lega. `repair.update` cambia le regole finché nessuno ha svincolato niente, e `repair.get`/`repair.board` leggono. Quattro canali esistenti cambiano forma: `auction.state` porta il minimo della finestra, la severità e la finestra stessa; `auction.undo` smette di pretendere un'asta aperta e accetta anche una revisione con una finestra in `bidding`; `league.list` porta la fase della riparazione, perché lo stato è davvero `review` e la parola «in revisione» da sola direbbe una cosa vera e inutile; `snapshot.report` porta per squadra i crediti recuperati e bruciati.
```

- [ ] **Passo 24: `docs/05` — la Fase 10 come è andata davvero**

I cinque ostacoli erano previsioni fatte prima di guardare. Due sono caduti, tre erano veri e più grandi di così, e tre che nell'elenco non c'erano sono i più costosi. Sostituisci la sezione «Cinque ostacoli che la fase eredita» con:

```markdown
### I cinque ostacoli, come sono risultati

Erano previsioni scritte il 5 settembre 2026, prima di aprire il codice. Verificate una per una durante la progettazione dell'8 settembre: **due si sono smontati, tre erano veri e più grandi di come erano scritti**, e ne sono usciti **tre che nell'elenco non c'erano** e che sono costati di più.

| Ostacolo previsto | Come è andata |
|---|---|
| Un giocatore non può essere comprato due volte | **Vero, e va bene così.** `idx_purchase_player` resta, e lo svincolo cancella la riga `purchase` per davvero — che è la ragione scritta accanto all'indice fin dal primo giorno: «un soft delete romperebbe questo indice e il giocatore annullato non sarebbe più riacquistabile». Il problema non era il vincolo, era l'**ordine** delle due scritture |
| `delisted_at` non distingue i due casi | **Vero, e peggio.** Non è solo che non distingue: **si azzera da solo** a ogni reimport, perché sta nell'oggetto `columns` che è insieme i valori e il `set` dell'upsert, in due file. E decide in cinque punti su tre strati. La memoria della ragione vive in `player_release.reason`, congelata e mai riletta |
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

E la riga sullo stato del progetto (`:492`), che diceva «resta una fase prevista e non ancora iniziata»: la Fase 10 è fatta, e non resta nessuna fase prevista. La tabella dei documenti in fondo dice «20 invarianti»: sono **35**.

- [ ] **Passo 25: `docs/06` — provare un servizio che ha una finestra e tre fasi**

In coda al §5, dopo «la strada pulita è uno script separato eseguito sotto Electron, non Vitest»:

```markdown
### Un servizio con una finestra e tre fasi

`repair.ts` è il primo servizio di questa repo il cui rifiuto dipende da **dove si trova una riga di stato** e non dai soli argomenti della chiamata: la stessa `repair.release` riesce in fase `release` e risponde `REPAIR_RELEASES_CLOSED` in `bidding`. Cambia il modo di provarlo, in tre punti.

**Il fissato viene prima del gesto.** Non basta una lega: serve un'annata con una versione cristallizzata (o l'invariante 22 non lascia aprire niente), rose piene, e **prezzi a due e tre cifre tutti diversi fra loro** — con ogni prezzo a 1 l'arrotondamento di «metà» non è osservabile, e con ogni valore a zero non lo è la larghezza delle colonne. È la trappola del fissato in cui ogni valore è zero, applicata due volte.

**Ogni prova va eseguita nei due versi, e il verso che conta è quello rotto.** Un harness che stampa i numeri giusti li stamperebbe identici col codice rotto: l'invariante 34 si prova **togliendo** la union da `readSeriesPurchases` e guardando sparire il prezzo dell'annata, non guardandolo comparire.

**Le fasi si attraversano una volta sola.** `release → bidding → done` va solo avanti, come `league.status`: un harness che porta la finestra in `bidding` per guardarla non la riporta indietro. Si lavora su una copia di `userData` — tutti e tre i file, `.db`, `-wal` e `-shm`, o `node:sqlite` risponde `database disk image is malformed` — e la copia va messa in `<dir> (dev)`, perché il main fa `app.setPath('userData', … + ' (dev)')`.

**E `repair.ts` dichiara cosa legge da `ctx` prima di essere provato.** Un servizio chiamato con un contesto finto non fallisce dicendo «mi manca il contesto»: la funzione che non c'è lancia, il servizio converte l'eccezione nel proprio rifiuto, e il messaggio parla d'altro.
```

- [ ] **Passo 26: `CLAUDE.md` — tre righe che nessuno ha ancora pagato due volte**

In coda alla tabella delle trappole. Conta prima e dopo, invece di crederci:

```bash
awk '/^\| Trappola \| Cosa fare \|/,0' CLAUDE.md | tail -n +3 | grep -c '^| '
```

Oggi risponde **99**; dopo questo passo deve rispondere **102**.

```markdown
| L'oggetto `columns` di un upsert, letto dai due lati | In `listone-import.ts` e `dataset-import.ts` quell'oggetto è **insieme** i valori da inserire e il `set` dell'`onConflictDoUpdate`, e le due letture si sbagliano in direzioni opposte. Dentro: `delisted_at: null` ci sta, ed è il motivo per cui la marcatura si azzera da sola a ogni reimport — misurato, un reimport identico della 2026-27 riporta a `null` tutti e ventiquattro i delistati. Fuori: tenere `arrived_at` nei soli `values` lascia indietro i **rientrati**, che per definizione prendono il ramo del `DO UPDATE` e conservano lo zero della migrazione, quindi non risultano mai «nuovi» mentre l'anteprima li elenca. La forma giusta è nei `values` **più un ciclo a parte** sui rientrati, simmetrico a quello che marca chi esce — e la definizione dell'insieme va scritta in tutti e due i posti, o le due prove tornano a divergere al primo che ne cambia una sola |
| `INTEGER PRIMARY KEY` in SQLite non fa rispettare il `NOT NULL` | È un alias del rowid: la colonna omessa viene **auto-assegnata**, quindi `team_id integer PRIMARY KEY NOT NULL` accetta un insert che non la nomina. E la chiave esterna non salva, perché il rowid inventato è quasi sempre un id che esiste davvero. Una riga figlia che deve avere un genitore vuole un `id` autoincrementale **più** la colonna del genitore `NOT NULL` con il suo indice, non la chiave esterna promossa a chiave primaria |
| `boundaries.sh` non copre `src/main/services/*` | L'hook che tiene il database fuori dal renderer non ha **nessun ramo** per i servizi: un servizio che importasse `electron` — o una libreria che lo importa, come `electron-updater` — non viene bloccato mentre lo scrivi. Lo prende `coverage.test.ts`, che importa `handlers.ts` e quindi tutta la catena dei servizi, ma non con il `NODE_MODULE_VERSION mismatch` che è l'errore di better-sqlite3: `electron` sotto Vitest fallisce in un altro modo, e il messaggio parla comunque d'altro. La via di casa è l'iniezione: il servizio dichiara una porta e `index.ts` gliela passa dentro `HandlerContext` |
```

Poi l'hook che guarda quella tabella, provato **nei due versi** — su un file che viola e su uno che no, perché un fissato che non viola dà lo stesso silenzio di una guardia rotta:

```bash
jq -n --arg f CLAUDE.md --arg c "$(cat CLAUDE.md)" '{tool_input:{file_path:$f, content:$c}}' \
  | bash .claude/hooks/tabella.sh
```

- [ ] **Passo 27: L'ultimo giro, e il commit**

```bash
npm run typecheck
npm test 2>&1 | tail -5
git status --porcelain
```

Il totale dei test è quello del Passo 1 più **sette**: quattro di `inSerieAInRepair`, due di `freePlayers`, una o due di `topRefunded`. Se è calato, un file di test non compila e il verde è di meno prove, non di prove passate.

`git status` va guardato perché il `git add` nomina i percorsi per esteso, e non `-A`: un commit deve contenere i file che il task nomina, non quelli che si trovano lì nel frattempo. E se una chiamata a Bash viene negata, **non è stato eseguito niente**, nemmeno le parti prima della `&&`: `add` e `commit` restano due chiamate separate.

```bash
git add src/shared/domain.ts src/shared/domain.test.ts src/shared/errors.ts src/shared/errors.test.ts \
        src/shared/snapshot.ts src/shared/snapshot.test.ts \
        src/renderer/src/features/auction/AssignPanel.tsx \
        src/renderer/src/features/auction/AuctionView.tsx \
        src/renderer/src/features/review/ReviewView.tsx \
        src/renderer/src/features/review/Row.tsx \
        src/renderer/src/features/review/Controls.tsx \
        src/renderer/src/features/report/ReportView.tsx \
        src/renderer/src/components/Reference.tsx \
        docs/01-scope-e-modello-dati.md docs/02-flussi-e-schermate.md docs/03-architettura.md \
        docs/05-roadmap-claude-code.md docs/06-testing.md CLAUDE.md
```

più `src/shared/contracts.ts` e `src/main/ipc/handlers.ts` se il Passo 3 li ha toccati.

```bash
git commit -m "$(cat <<'EOF'
A gennaio si compra chi è in Serie A e non è di nessuno, e il resoconto dice quanto si è bruciato

L'asta di riparazione è lo stesso pannello dell'asta, e riusarlo voleva dire
ereditarne le regole: prendeva quattro decisioni su «siamo in revisione» più una
quinta implicita, e tutte e cinque avrebbero risposto per la revisione dove
serviva la risposta dell'asta. Adesso le decide la severità che manda il main,
che è la stessa cosa vista da un solo posto.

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
versi, non con un grep che ne conta 65.

Release: minor

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Il trailer `Release:` sta **accanto** a `Co-Authored-By:`, senza righe vuote in mezzo: git considera trailer solo l'ultimo blocco contiguo del messaggio, e staccato farebbe dire a `npm run release:bump -- --spiega` che nessun commit dichiara un salto — mentre il salto verrebbe applicato lo stesso, perché le due metà di `bump.ts` lo leggono in due modi diversi.

---

