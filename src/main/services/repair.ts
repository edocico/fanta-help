import { randomUUID } from 'node:crypto'
import { and, asc, count, eq, gt, sql } from 'drizzle-orm'
import type { Input } from '@shared/contracts'
import {
  canRepairStep,
  CLASSIC_ROLES,
  creditsOf,
  inSerieAInRepair,
  refundOf,
  sunkOf,
  type ClassicRole,
  type RefundPolicy,
  type ReleaseReason,
} from '@shared/domain'
import { raise } from '@shared/errors'
import type { ReleaseBoard, ReleaseBoardTeam, RepairWindow } from '@shared/types'
import type { Db } from '../db/client'
import { log } from './log'
import { reopenInto } from './snapshot'
import {
  fantaTeam,
  league,
  leagueSnapshot,
  player,
  playerRelease,
  purchase,
  repairWindow,
} from '../db/schema'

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
 * rimette lo stato di `opened_from`. Funziona perché in `release` sugli acquisti
 * scrivono solo gli svincoli e il loro annulla (le altre scritture le chiudono i
 * quattro codici che elenca `cancelWindow`, che dice anche perché l'import di una
 * sessione non conta): con zero svincoli rimasti le rose sono identiche
 * all'istante dell'apertura in tutto ciò che l'impronta legge, quindi su
 * acquisti e crediti il ritorno è esatto e non approssimato. Sul resto
 * dell'annata no, e lo dice `cancelWindow`.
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

    // `.returning()` e non una rilettura: è la forma di `createLeague` in
    // `league.ts`, che la usa per il solo id dopo l'insert della lega. Qui con
    // tutte le colonne, perché il chiamante vuole la finestra intera e non il
    // suo id.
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
 *
 * `rules` e `changed` non sono lo stesso oggetto **apposta**. `rules` è ciò che
 * l'`UPDATE` scrive: sempre tutti e tre i campi, perché la riga deve restare
 * coerente. `changed` è ciò che il registro racconta: solo i campi che sono
 * arrivati in `input`, perché il commento di `contracts.ts` sopra
 * `repair.update` lo dice per esteso — un canale che accetta l'oggetto intero
 * «riscriverebbe anche quello che nessuno ha toccato, e la riga di registro
 * direbbe che sono cambiate tre cose ogni volta». Passare `rules` al posto di
 * `changed` sarebbe esattamente quel difetto.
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

    const changed: Partial<typeof rules> = {}
    if (input.minBid !== undefined) changed.minBid = input.minBid
    if (input.refundStillInSerieA !== undefined) {
      changed.refundStillInSerieA = input.refundStillInSerieA
    }
    if (input.refundGoneFromSerieA !== undefined) {
      changed.refundGoneFromSerieA = input.refundGoneFromSerieA
    }
    log(tx, win.leagueId, 'review', 'repair.update', changed, actorUuid)

    return toWindow(requireWindow(tx, win.id))
  })
}

/**
 * «Annulla la riparazione», invariante 24: la finestra sparisce e l'annata torna
 * dov'era.
 *
 * Esatto e non approssimato sugli acquisti: in fase `release` li scrivono solo
 * gli svincoli e il loro annulla, quindi con zero svincoli rimasti le rose sono
 * identiche all'istante dell'apertura in tutto ciò che l'impronta legge, e
 * rimettere `opened_from` le riporta lì davvero. È anche l'uscita dal vicolo
 * cieco dell'import — una finestra aperta da `closed` la riporta a `closed`, e da
 * lì il listone di gennaio si importa — mentre una aperta da `review` non lo
 * apre: l'annata torna in `review` e `DATASET_LOCKED` resta.
 *
 * «Solo gli svincoli e il loro annulla» è vero perché in fase `release` le altre
 * scritture sugli acquisti sono chiuse da quattro codici, in `auction.ts`:
 * cancellare rifiuta con `PURCHASE_LOCKED_BY_REPAIR` (`editablePhase`), comprare
 * rifiuta con `REPAIR_BIDDING_NOT_OPEN` (`editablePhase`), correggere un
 * acquisto nato prima della finestra rifiuta con `PURCHASE_FROM_BEFORE_REPAIR`
 * (`requirePurchaseFromWindow`), annullare l'ultimo rifiuta con
 * `AUCTION_NOT_OPEN` (`requireUndoable`). L'import di una sessione non è una
 * scrittura dentro l'annata ma la sua sostituzione: cancella la lega, e la
 * cascata di `repair_window.league_id` porta via anche la finestra, quindi dopo
 * non c'è niente da annullare.
 *
 * «In tutto ciò che l'impronta legge» e non riga per riga: uno svincolo
 * annullato rimette uuid, squadra, giocatore, prezzo, ruolo di slot, sequenza e
 * data, ma non `id` né `updated_at`, come dice `undoRelease` — e l'acquisto
 * dell'impronta non porta nessuno dei due.
 *
 * Il resto dell'annata non è chiuso, e l'annullamento non lo rimette:
 * `team.update` — nome, manager, colore, «è la mia» — e `league.update` sul nome
 * e sul ruolo dell'istanza rifiutano solo a lega `closed`, e con la finestra
 * aperta l'annata è in `review`. Aperta da `closed`, una rinomina fatta durante
 * gli svincoli sopravvive all'annullamento: l'annata torna `closed` con nomi che
 * la sua ultima versione cristallizzata non ha, senza una versione nuova.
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

/* -------------------------------------------------------------- gli svincoli */

/**
 * `requireWindow` risponde la riga grezza, e la lavagna — come `repair.get` —
 * risponde col DTO del confine: un solo punto di traduzione per i tre gesti
 * sotto, invece di tre chiamate a `toWindow` che domani un campo nuovo potrebbe
 * raggiungere in due punti e dimenticare nel terzo.
 */
function windowFor(on: Reader, windowId: number): RepairWindow {
  return toWindow(requireWindow(on, windowId))
}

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
 * The switch is exhaustive on purpose, and the `default` clause is what makes
 * that true rather than aspirational. Neither tsconfig sets `noImplicitReturns`,
 * and the function returns `void`, so a bare `switch` with no `default` gets no
 * help from the compiler on an unreturned path: a fourth phase added to
 * `REPAIR_PHASES` would fall through this function silently and the guard would
 * allow it. `win.phase satisfies never` is what actually fails to compile that
 * day — verified by adding a fourth phase and watching `npm run typecheck` turn
 * red with TS1360, then removing it and watching it turn green again.
 *
 * The `return` in front of each `raise(...)` is not for the exhaustiveness
 * check above: `raise` is typed `: never`, so `noFallthroughCasesInSwitch`
 * would already be satisfied without it. It is for ESLint's `no-fallthrough`,
 * which does no type analysis and sees a `case` ending in a function call, not
 * in a `break`/`return`/`throw` — the trap this repo already hit once
 * (CLAUDE.md, "Un cancello che nessuno chiede"). Simplifying the `return` away
 * compiles clean and fails lint.
 */
function requireReleasePhase(win: RepairWindow): void {
  switch (win.phase) {
    case 'release':
      return
    case 'bidding':
      return raise('REPAIR_RELEASES_CLOSED')
    case 'done':
      return raise('REPAIR_PHASE_CLOSED')
    default:
      win.phase satisfies never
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
 * file does is the I/O around them — five selects (the one inside `windowFor`
 * included), one loop.
 */
export function releaseBoard(on: Reader, windowId: number): ReleaseBoard {
  const win = windowFor(on, windowId)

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
 * not caution: every later listone rewrites `player.role_classic` of the players
 * it carries and moves `player.delisted_at` — set when a player drops out, back
 * to `null` only when one carries him again, through the `columns` of the upsert
 * in `importListone` and in `writeSeason` — and the purchase itself will not
 * exist to be read.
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
    const win = windowFor(tx, input.windowId)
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
     * in `assign` (`auction.ts`).
     *
     * Unreachable today, and kept on purpose. Getting here needs a purchase of a
     * player whose release row in this window still stands, and the two only
     * coexist once the releases are closed — in `bidding`, when the repair
     * auction buys him back, or after the window is `done` — and in both phases
     * `requireReleasePhase` above has already refused. In `release` nothing puts
     * him back on a roster: `auction.ts` refuses buying with
     * `REPAIR_BIDDING_NOT_OPEN` (`editablePhase`) and correcting with
     * `PURCHASE_FROM_BEFORE_REPAIR` (`requirePurchaseFromWindow`), because no
     * purchase can have been born in a window whose auction has not opened, and
     * the undo below deletes the release row in the same transaction that puts
     * the purchase back. It stays as the twin of `idx_release_player` so that a
     * path added later is refused with the team's name instead of reaching the
     * renderer as UNKNOWN. Two clicks on the same row are *not* the case: the
     * first one deletes the purchase, so the second gets `PURCHASE_MISSING` above.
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

/**
 * "Annulla" on a released row — document §6 gesture 6. The purchase comes back
 * with the same uuid, price, sequence and date.
 *
 * The same uuid is the whole point and not a nicety: the repair is built on top of
 * version 1 of the crystallised report, which names purchases by uuid. A purchase
 * put back with a fresh one would be a new purchase that happens to look like the
 * old one — the same player, the same price, and no way to say they are the same
 * row.
 *
 * What comes back, exactly: the uuid, the team, the player, the price, the
 * sequence, the slot role frozen on the release, and `created_at` as `bought_at`.
 * Two things do not. `updated_at` is written as `bought_at` too, so the date of
 * a review correction made before the window is lost — nothing reads
 * `purchase.updated_at` today. And the `id` is whatever the insert gets: the
 * column is an `INTEGER PRIMARY KEY` without AUTOINCREMENT, so SQLite hands out
 * the highest rowid plus one, which is the old id only if the released purchase
 * held the highest one in the table and nothing was inserted since (measured
 * with node:sqlite on that column: deleting id 2 of 3 and inserting again gives
 * 4, deleting id 3 of 3 gives 3). No foreign key points at `purchase.id` and the
 * snapshot names purchases by uuid. A `purchaseId` still held by a screen
 * opened before the release is not a name for this row any more: after the undo
 * it may name this row, another purchase written since, or nothing. When it
 * names nothing, `purchase.update` refuses with `PURCHASE_MISSING` in all three
 * phases of the window, and `repair.release` does too while the releases are
 * open; after that it refuses before looking, with `REPAIR_RELEASES_CLOSED` in
 * `bidding` and `REPAIR_PHASE_CLOSED` in `done`. `purchase.delete` refuses before
 * looking, with `PURCHASE_LOCKED_BY_REPAIR`, while the window is open, and with
 * `PURCHASE_MISSING` once it is `done`. All of this is with the annata in
 * `review`, where the window keeps it until `done` — `crystallise` refuses
 * before then with `REPAIR_NOT_CLOSED`. Crystallised after `done` it is
 * `closed`, and `purchase.update` and `purchase.delete` refuse before looking,
 * with `LEAGUE_FROZEN`, until a reopen; `repair.release` still answers
 * `REPAIR_PHASE_CLOSED`.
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

    const win = windowFor(tx, row.windowId)
    requireReleasePhase(win)

    /**
     * Invariant 1, on the way back in.
     *
     * The twin of `idx_purchase_player`, and unreachable today. Apart from the
     * insert just below, a purchase of a player whose release row still stands
     * can only be written once the releases are closed — in `bidding`, when the
     * repair auction buys him back, or after the window is `done` — and in both
     * phases `requireReleasePhase` above has already refused. In `release`
     * `auction.ts` refuses buying with
     * `REPAIR_BIDDING_NOT_OPEN` (`editablePhase`) and correcting with
     * `PURCHASE_FROM_BEFORE_REPAIR` (`requirePurchaseFromWindow`), as
     * `cancelWindow` already explains. It stays so that a path added later, one
     * that gives him a second owner while the release can still be undone, is
     * refused with that owner's name: without it the unique index would refuse
     * from inside the transaction and the renderer would read UNKNOWN.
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

/**
 * Chi si può comprare dentro la finestra — invariante 29.
 *
 * La regola non è qui: è `inSerieAInRepair` in `shared/domain.ts`, e questa
 * funzione è la sua metà con l'I/O intorno. Il pannello d'assegnazione deve
 * dare la stessa risposta chiamando la stessa funzione sui dati che ha già in
 * memoria, e due implementazioni della stessa popolazione sono due
 * popolazioni: quella che decide cosa mostrare e quella che decide cosa
 * accettare divergerebbero al primo che ne cambia una.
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
