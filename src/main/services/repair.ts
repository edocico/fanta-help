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
 * Esatto e non approssimato: in fase `release` non si scrive nient'altro, quindi
 * con zero svincoli l'annata è identica all'istante dell'apertura e rimettere
 * `opened_from` la riporta lì davvero. È anche l'uscita dal vicolo cieco
 * dell'import — una finestra aperta da `closed` la riporta a `closed`, e da lì
 * il listone di gennaio si importa — mentre una aperta da `review` non lo apre:
 * l'annata torna in `review` e `DATASET_LOCKED` resta.
 *
 * **Vero nello stato finale, non ancora oggi.** «Non si scrive nient'altro» è
 * lo stato che questa fase disegna, e a renderlo vero è una guardia che qui non
 * esiste ancora: `PURCHASE_LOCKED_BY_REPAIR`, che il Task 9 scrive per rifiutare
 * le modifiche agli acquisti mentre la finestra è aperta. Finché quel codice non
 * arriva, un acquisto di settembre modificato durante la fase `release` non
 * viene impedito da questo file, e l'esattezza qui sopra vale solo a patto che
 * nessuno lo faccia.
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
