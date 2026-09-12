import { randomUUID } from 'node:crypto'
import { and, desc, eq, gt, ne, sql } from 'drizzle-orm'
import type { Input } from '@shared/contracts'
import {
  bidBounds,
  canStartAuction,
  canTransition,
  checkPurchase,
  creditsOf,
  freeSlots,
  frozen,
  maxBid,
  sunkOf,
  totalSlots,
  type ClassicRole,
  type RosterState,
  type Violation,
} from '@shared/domain'
import { DomainError, raise, violationMessage } from '@shared/errors'
import type { AuctionLogEntry, AuctionState, RepairWindow } from '@shared/types'
import type { Db } from '../db/client'
import { log } from './log'
import { requireBuyableInWindow, toWindow, windowOf } from './repair'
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

/**
 * The auction, T13. No interface: that is T14.
 *
 * This file decides no rule. The rules are the pure functions of
 * `shared/domain.ts` — `maxBid`, `checkPurchase`, `canStartAuction` — written
 * before it together with their tests, which is the order document 6 §7 imposes:
 * "scrivere il servizio prima significa scoprire le regole mentre si scrive il
 * codice che le applica, che è il modo più affidabile di scrivere regole
 * sbagliate". What is here is the I/O around them: read three numbers, ask,
 * write.
 *
 * The shape is the canonical one of document 3 §5. Every write is a transaction
 * and every check happens inside it rather than before: `ipcMain.handle` does not
 * serialise invokes, and two quick clicks on the same player interleave.
 */

type Reader = Pick<Db, 'select'>
type Writer = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>

/* -------------------------------------------------------------- reading */

function slotsOf(on: Reader, leagueId: number): Record<ClassicRole, number> {
  const slots: Record<ClassicRole, number> = { P: 0, D: 0, C: 0, A: 0 }
  for (const row of on.select().from(leagueSlot).where(eq(leagueSlot.leagueId, leagueId)).all()) {
    slots[row.roleCode as ClassicRole] = row.slots
  }
  return slots
}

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
  return win !== null && win.phase !== 'done' ? toWindow(win) : null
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

/**
 * Everything the screen of document 2 §4.8 draws, in one answer.
 *
 * Every mutation replies with this, as in T11 and T12: one purchase changes the
 * rose grid for the buying team *and* the count in the header *and* the turn in a
 * draft *and* the list of free objectives, and a renderer patching its own copy
 * would drift from the database on the first refusal. One row per purchase, so
 * at most as many as the roster has slots for, times however many teams the
 * league has.
 */
export function auctionState(on: Reader, leagueId: number): AuctionState | null {
  const row = on.select().from(league).where(eq(league.id, leagueId)).get()
  if (!row) return null

  const slots = slotsOf(on, leagueId)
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

  const teams = on
    .select()
    .from(fantaTeam)
    .where(eq(fantaTeam.leagueId, leagueId))
    .orderBy(fantaTeam.orderIndex)
    .all()

  const bought = on
    .select({
      id: purchase.id,
      fantaTeamId: purchase.fantaTeamId,
      playerId: purchase.playerId,
      price: purchase.price,
      slotRole: purchase.slotRole,
      sequence: purchase.sequence,
      name: player.name,
      delistedAt: player.delistedAt,
      teamCode: serieATeam.code,
      teamName: serieATeam.name,
    })
    .from(purchase)
    .innerJoin(player, eq(purchase.playerId, player.id))
    .innerJoin(serieATeam, eq(player.serieATeamId, serieATeam.id))
    .where(eq(purchase.leagueId, leagueId))
    .orderBy(purchase.sequence)
    .all()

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

  const rosters = teams.map((team) => {
    const mine = bought.filter((p) => p.fantaTeamId === team.id)
    const state = rosterState(on, team.id, row.budget, slots)
    const gone = releases.filter((r) => r.fantaTeamId === team.id)
    return {
      id: team.id,
      uuid: team.uuid,
      name: team.name,
      color: team.color,
      isMine: team.isMine === 1,
      orderIndex: team.orderIndex,
      spent: state.spent,
      released: gone.length,
      refunded: gone.reduce((n, r) => n + r.refund, 0),
      sunk: state.sunk,
      credits: state.credits,
      maxBid: maxBid(state, bidMinimum),
      filled: state.filled,
      /**
       * "Rosa completa → la squadra sparisce dal selettore", document 2 §7.
       *
       * Free slots at zero, and **not** maximum bid at zero: that is also zero
       * for a team with empty slots and no credits left, which is a team that is
       * stuck, not a team that is done. Dropping it from the selector for the
       * same reason would say something false at exactly the wrong moment.
       */
      complete: freeSlots(state) === 0,
      roster: mine.map((p) => ({
        purchaseId: p.id,
        playerId: p.playerId,
        name: p.name,
        teamCode: p.teamCode ?? p.teamName,
        slotRole: p.slotRole as ClassicRole,
        price: p.price,
        sequence: p.sequence,
        // Invariant 10: he left the listone, his purchase did not.
        delisted: p.delistedAt !== null,
      })),
    }
  })

  /**
   * "I tuoi target ancora non assegnati", document 2 §4.8: whoever has been
   * bought is gone from the list — by anyone, which is the point of the panel.
   * Ordered by tier and then rating, as the same line asks, with the ones nobody
   * placed at the bottom.
   */
  const taken = new Set(bought.map((p) => p.playerId))
  const targetsFree = on
    .select({
      playerId: target.playerId,
      name: player.name,
      roleClassic: player.roleClassic,
      teamCode: serieATeam.code,
      teamName: serieATeam.name,
      tier: target.tier,
      rating: target.rating,
      maxPrice: target.maxPrice,
    })
    .from(target)
    .innerJoin(player, eq(target.playerId, player.id))
    .innerJoin(serieATeam, eq(player.serieATeamId, serieATeam.id))
    .where(eq(target.leagueId, leagueId))
    .all()
    .filter((t) => !taken.has(t.playerId))
    .map((t) => ({
      playerId: t.playerId,
      name: t.name,
      roleClassic: t.roleClassic as ClassicRole,
      teamCode: t.teamCode ?? t.teamName,
      tier: t.tier,
      rating: t.rating,
      maxPrice: t.maxPrice,
    }))
    .sort((a, b) => (a.tier ?? 99) - (b.tier ?? 99) || (b.rating ?? 0) - (a.rating ?? 0))

  const last = bought.at(-1) ?? null

  return {
    league: {
      id: row.id,
      name: row.name,
      seasonId: row.seasonId,
      mode: row.mode,
      auctionFormat: row.auctionFormat,
      budget: row.budget,
      minBid: row.minBid,
      status: row.status,
    },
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
    currentTurnTeamId: row.currentTurnTeamId,
    slotsTotal: teams.length * totalSlots(slots),
    assigned: bought.length,
    teams: rosters,
    targetsFree,
    lastPurchase:
      last === null
        ? null
        : {
            purchaseId: last.id,
            playerId: last.playerId,
            name: last.name,
            fantaTeamId: last.fantaTeamId,
            teamName: teams.find((t) => t.id === last.fantaTeamId)?.name ?? '',
            price: last.price,
          },
  }
}

/** The register of document 1 §3: append-only, and not the source of truth. */
export function auctionHistory(on: Reader, leagueId: number): AuctionLogEntry[] {
  return on
    .select({
      id: auctionLog.id,
      phase: auctionLog.phase,
      action: auctionLog.action,
      payload: auctionLog.payload,
      createdAt: auctionLog.createdAt,
    })
    .from(auctionLog)
    .where(eq(auctionLog.leagueId, leagueId))
    .orderBy(desc(auctionLog.createdAt), desc(auctionLog.id))
    .all()
}

/* --------------------------------------------------------------- guards */

type LeagueRow = {
  id: number
  status: 'setup' | 'pre_auction' | 'auction' | 'review' | 'closed'
  seasonId: string
  budget: number
  minBid: number
  auctionFormat: 'call' | 'draft'
  currentTurnTeamId: number | null
}

function requireLeague(on: Reader, id: number): LeagueRow {
  const row = on
    .select({
      id: league.id,
      status: league.status,
      seasonId: league.seasonId,
      budget: league.budget,
      minBid: league.minBid,
      auctionFormat: league.auctionFormat,
      currentTurnTeamId: league.currentTurnTeamId,
    })
    .from(league)
    .where(eq(league.id, id))
    .get()
  if (!row) raise('LEAGUE_MISSING')
  return row
}

/** An open auction is what passing the turn presumes. */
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
 * confine della sequenza e la scelta del codice di rifiuto quando non c'è
 * niente da annullare. Rileggerla due volte è il modo in cui le due metà
 * finirebbero per rispondere a due finestre diverse.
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
function requireUndoable(on: Reader, row: LeagueRow): RepairWindow | null {
  if (frozen(row.status)) raise('LEAGUE_FROZEN')
  if (row.status === 'auction') return null
  const win = row.status === 'review' ? openRepairWindowOf(on, row.id) : null
  if (win === null || win.phase !== 'bidding') raise('AUCTION_NOT_OPEN')
  return win
}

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

function teamOf(on: Reader, leagueId: number, teamId: number): { id: number; name: string } {
  const row = on
    .select({ id: fantaTeam.id, name: fantaTeam.name })
    .from(fantaTeam)
    .where(and(eq(fantaTeam.id, teamId), eq(fantaTeam.leagueId, leagueId)))
    .get()
  if (!row) raise('TEAM_MISSING')
  return row
}

/**
 * From violation to refusal, with the numbers in the right places.
 *
 * The sentence itself is `violationMessage` in shared/errors.ts, because the
 * assignment panel of document 2 §4.8 needs the same one *before* the Enter —
 * rule 2 of CLAUDE.md: the interface greys the button out as a courtesy, the
 * service refuses for real. What stays here is the throw, which is the half a
 * renderer must not have.
 *
 * The code travels with it. `DomainError` carries an `AppError`, and losing the
 * code on the way out would leave the renderer unable to tell a bid too high
 * from a role that is full — the two behave differently in the panel.
 */
function refuse(violation: Violation, team: string, role: ClassicRole): never {
  throw new DomainError({
    code: violation.code,
    message: violationMessage(violation, team, role),
  })
}


/* --------------------------------------------------------------- writing */

/**
 * Invariant 8: an auction opens with at least two teams and the slots set.
 *
 * The turn starts on the first team in the order, which is the one the wizard
 * settled by dragging the rows. In the call format it stays there until somebody
 * moves it by hand (document 2 §9); in a draft it advances on every assignment.
 */
export function startAuction(
  input: Input<'auction.start'>,
  db: Db,
  actorUuid: string,
): AuctionState {
  return db.transaction((tx) => {
    const row = requireLeague(tx, input.leagueId)
    if (frozen(row.status)) raise('LEAGUE_FROZEN')
    if (!canTransition(row.status, 'auction')) raise('AUCTION_ALREADY_OPEN')

    const teams = tx
      .select({ id: fantaTeam.id })
      .from(fantaTeam)
      .where(eq(fantaTeam.leagueId, input.leagueId))
      .orderBy(fantaTeam.orderIndex)
      .all()
    const slots = slotsOf(tx, input.leagueId)

    if (teams.length < 2) raise('TOO_FEW_TEAMS')
    if (!canStartAuction({ teams: teams.length, slots })) raise('LEAGUE_SLOTS_EMPTY')

    tx.update(league)
      .set({
        status: 'auction',
        currentTurnTeamId: teams[0].id,
        updatedAt: Date.now(),
      })
      .where(eq(league.id, input.leagueId))
      .run()

    log(tx, input.leagueId, 'auction', 'auction.start', { teams: teams.length }, actorUuid)
    return auctionState(tx, input.leagueId) as AuctionState
  })
}

/**
 * The assignment: the canonical transaction of document 3 §5.
 *
 * The order of the checks is not incidental. First the structural invariants —
 * the league exists and its auction is open, the player belongs to this season
 * (7) and to nobody yet (1) — and then the ones of merit, which are the only
 * ones revision will ever downgrade. `slot_role` does not come from the request:
 * it is read off the player, which is invariant 6 made impossible to break
 * rather than checked.
 */
export function assign(input: Input<'auction.assign'>, db: Db, actorUuid: string): AuctionState {
  return db.transaction((tx) => {
    const row = requireLeague(tx, input.leagueId)
    /**
     * Anche in revisione, ed è il «+ Aggiungi un acquisto» del documento 2
     * §4.10: «stesso flusso di inserimento della schermata d'asta, senza
     * fretta». Un secondo canale che inserisce un acquisto avrebbe due copie
     * delle invarianti 1, 6 e 7 — e quella usata una sera l'anno sarebbe la
     * copia sbagliata.
     */
    const win = openRepairWindowOf(tx, input.leagueId)
    const phase = editablePhase(row, win, 'assign')

    const team = teamOf(tx, input.leagueId, input.fantaTeamId)

    // Invariant 7: the player belongs to this league's listone.
    const chosen = tx
      .select({ id: player.id, name: player.name, roleClassic: player.roleClassic })
      .from(player)
      .where(and(eq(player.id, input.playerId), eq(player.seasonId, row.seasonId)))
      .get()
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

    /**
     * Invariant 1, read inside the transaction rather than before it.
     *
     * The unique index `(league_id, player_id)` enforces it anyway, but from
     * inside a transaction it would reach the renderer as `UNKNOWN` — and the
     * name of whoever already has him and the price they paid, which is the
     * information the person running the auction needs, would be lost.
     */
    const owned = tx
      .select({ price: purchase.price, team: fantaTeam.name })
      .from(purchase)
      .innerJoin(fantaTeam, eq(purchase.fantaTeamId, fantaTeam.id))
      .where(and(eq(purchase.leagueId, input.leagueId), eq(purchase.playerId, input.playerId)))
      .get()
    if (owned) raise('PLAYER_ALREADY_OWNED', { team: owned.team, price: owned.price })

    const role = chosen.roleClassic as ClassicRole
    const slots = slotsOf(tx, input.leagueId)
    const state = rosterState(tx, team.id, row.budget, slots)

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
    const blocking = violations.find((v) => v.blocking)
    if (blocking) refuse(blocking, team.name, role)

    /**
     * La prossima sequenza, con un pavimento che c'è solo dentro la finestra.
     *
     * `max(sequence) + 1` da solo si rompe in riparazione, e si rompe in
     * silenzio: uno svincolo **cancella** la riga `purchase`, e se quella riga
     * era l'ultima dell'asta di agosto il massimo scende sotto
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
    const next =
      Math.max(
        tx
          .select({ n: sql<number | null>`max(${purchase.sequence})` })
          .from(purchase)
          .where(eq(purchase.leagueId, input.leagueId))
          .get()?.n ?? 0,
        win?.baseSequence ?? 0,
      ) + 1

    const now = Date.now()
    tx.insert(purchase)
      .values({
        uuid: randomUUID(),
        leagueId: input.leagueId,
        fantaTeamId: team.id,
        playerId: input.playerId,
        price: input.price,
        slotRole: role,
        sequence: next,
        createdAt: now,
        updatedAt: now,
      })
      .run()

    log(
      tx,
      input.leagueId,
      phase,
      'purchase.create',
      { player: chosen.name, team: team.name, price: input.price, sequence: next },
      actorUuid,
    )

    // "Nel draft a turni avanza automaticamente dopo ogni assegnazione",
    // document 2 §9. Not in the call format: there is an arrow, `auction.setTurn`.
    //
    // E non in revisione, dove il turno non esiste più: l'asta è finita, e una
    // riga dimenticata che si aggiunge dopo non è il turno di nessuno.
    if (phase === 'auction' && row.auctionFormat === 'draft') {
      stepTurn(tx, input.leagueId, row.currentTurnTeamId, 1)
    }

    tx.update(league).set({ updatedAt: now }).where(eq(league.id, input.leagueId)).run()
    return auctionState(tx, input.leagueId) as AuctionState
  })
}

/**
 * The turn, moved one place along the order and wrapping round.
 *
 * `step` is +1 to advance and −1 to put it back, and the two are the same
 * function on purpose: an undo has to be the exact inverse of the assignment
 * that advanced it, and two separate implementations of "the next one" and "the
 * previous one" would disagree at the ends of the list.
 */
function stepTurn(on: Writer, leagueId: number, current: number | null, step: 1 | -1): void {
  const teams = on
    .select({ id: fantaTeam.id })
    .from(fantaTeam)
    .where(eq(fantaTeam.leagueId, leagueId))
    .orderBy(fantaTeam.orderIndex)
    .all()
  if (teams.length === 0) return

  const at = teams.findIndex((t) => t.id === current)
  // Nobody's turn: advancing lands on the first, going back on the last.
  const from = at === -1 ? (step === 1 ? -1 : 0) : at
  const next = teams[(from + step + teams.length) % teams.length]
  on.update(league).set({ currentTurnTeamId: next.id }).where(eq(league.id, leagueId)).run()
}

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
 * Le quattro differenze fra i due annulli sono tutte qui sotto, e nessuna è un
 * caso particolare del ramo dell'asta: il filtro, il codice di rifiuto quando
 * non c'è niente da annullare, il turno che nella finestra non c'è, e la
 * parola che finisce nel registro.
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
      // l'ultima riga dell'asta di agosto — un acquisto che nessuno stava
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
    // risultato: è la stessa condizione `phase === 'auction'` che `assign`
    // legge dal ritorno di `editablePhase`, e le due devono restare leggibili
    // come la stessa frase. Nella finestra il turno non si muove **in nessuno
    // dei due versi**: un acquisto di gennaio non l'ha fatto avanzare, quindi
    // non c'è niente da riportare indietro, e farlo comunque sposterebbe
    // `current_turn_team_id`, che è l'unico turno che quella colonna ricorda —
    // quello di agosto.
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

/**
 * The arrow of document 2 §9: in the call format the turn is shown and does not
 * advance by itself, and this is how it is moved by hand.
 */
export function setTurn(input: Input<'auction.setTurn'>, db: Db, actorUuid: string): AuctionState {
  return db.transaction((tx) => {
    const row = requireLeague(tx, input.leagueId)
    requireOpenAuction(row)

    if (input.fantaTeamId !== null) teamOf(tx, input.leagueId, input.fantaTeamId)

    tx.update(league)
      .set({ currentTurnTeamId: input.fantaTeamId, updatedAt: Date.now() })
      .where(eq(league.id, input.leagueId))
      .run()

    log(tx, input.leagueId, 'auction', 'turn.set', { fantaTeamId: input.fantaTeamId }, actorUuid)
    return auctionState(tx, input.leagueId) as AuctionState
  })
}

/* ------------------------------------------------------------- revisione */

/**
 * The purchase being edited, or a refusal that says so.
 *
 * Scoped by league and not only by id: a route left open on another league would
 * otherwise let its table write into this one, and the unique index that catches
 * a duplicated player would not catch that.
 */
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

/**
 * Price, team and player of a purchase already made — document 2 §4.10.
 *
 * The three arrive together and are applied together, which is invariant 12:
 * "cambiare il giocatore di un acquisto in revisione ricalcola `slot_role` dal
 * nuovo `role_classic`, nella stessa transazione. Non è compito
 * dell'interfaccia." Here `slotRole` is not so much recalculated as rewritten
 * from the player on every update, including the ones that only touch the price:
 * the same line then repairs a row whose role disagrees with its player, and
 * there is no path left on which the two can drift.
 *
 * What stays blocking in revision is invariants 1, 6 and 7 — the same player
 * twice, the role that must match, the player from another season. Document 1 §5
 * calls them structural, and the difference is visible in what they would do:
 * a team over budget is a sentence in the right-hand panel, a player owned by
 * two teams is a database that no longer describes any auction.
 */
export function updatePurchase(
  input: Input<'purchase.update'>,
  db: Db,
  actorUuid: string,
): AuctionState {
  return db.transaction((tx) => {
    const row = requireLeague(tx, input.leagueId)
    const win = openRepairWindowOf(tx, input.leagueId)
    const phase = editablePhase(row, win, 'update')
    const current = purchaseOf(tx, input.leagueId, input.purchaseId)
    requirePurchaseFromWindow(win, current.sequence)

    const playerId = input.playerId ?? current.playerId
    const fantaTeamId = input.fantaTeamId ?? current.fantaTeamId
    const price = input.price ?? current.price

    const team = teamOf(tx, input.leagueId, fantaTeamId)

    // Invariant 7, as in `assign`: the player belongs to this league's listone.
    const chosen = tx
      .select({ id: player.id, name: player.name, roleClassic: player.roleClassic })
      .from(player)
      .where(and(eq(player.id, playerId), eq(player.seasonId, row.seasonId)))
      .get()
    if (!chosen) raise('PLAYER_WRONG_SEASON', { season: row.seasonId })

    // Invariante 29, come in `assign`: correggere un acquisto cambiandogli il
    // giocatore è comprarne uno, e passa dalla stessa porta.
    requireBuyableInWindow(tx, win, input.leagueId, playerId)

    /**
     * Invariant 1, with the row being edited left out of the question.
     *
     * Without `ne`, re-saving a purchase with its own player would find itself
     * and refuse with "Già a Real Fanta per 47" — naming the team that is
     * making the correction, about the purchase it is correcting.
     */
    const owned = tx
      .select({ price: purchase.price, team: fantaTeam.name })
      .from(purchase)
      .innerJoin(fantaTeam, eq(purchase.fantaTeamId, fantaTeam.id))
      .where(
        and(
          eq(purchase.leagueId, input.leagueId),
          eq(purchase.playerId, playerId),
          ne(purchase.id, current.id),
        ),
      )
      .get()
    if (owned) raise('PLAYER_ALREADY_OWNED', { team: owned.team, price: owned.price })

    // Invariant 12: the new player's role, never the old `slot_role`.
    const role = chosen.roleClassic as ClassicRole
    const slots = slotsOf(tx, input.leagueId)
    const state = rosterState(tx, team.id, row.budget, slots, current.id)

    // Invariante 30, come in `assign`. Il pavimento si calcola sulla squadra **di
    // destinazione** e sul giocatore di destinazione: spostare su un'altra
    // squadra un giocatore che io avevo svincolato non è un mio riacquisto, e il
    // pavimento non deve seguirlo.
    const bid = bidBounds(bidMinimumOf(row.minBid, win), paidByThisTeam(tx, win, team.id, playerId))
    const violations = checkPurchase(state, role, price, bid, severityOf(row.status, win))
    const blocking = violations.find((v) => v.blocking)
    if (blocking) refuse(blocking, team.name, role)

    tx.update(purchase)
      .set({ playerId, fantaTeamId: team.id, price, slotRole: role, updatedAt: Date.now() })
      .where(eq(purchase.id, current.id))
      .run()

    log(
      tx,
      input.leagueId,
      phase,
      'purchase.update',
      {
        player: chosen.name,
        team: team.name,
        price,
        was: { playerId: current.playerId, fantaTeamId: current.fantaTeamId, price: current.price },
      },
      actorUuid,
    )

    tx.update(league).set({ updatedAt: Date.now() }).where(eq(league.id, input.leagueId)).run()
    return auctionState(tx, input.leagueId) as AuctionState
  })
}

/**
 * One purchase removed — "ogni riga ha un menu per eliminarla", §4.10.
 *
 * Deleted for real, like the undo: a soft delete would keep the row under the
 * unique index of document 1 §4 and the player could never be bought again,
 * which in revision is precisely what somebody is trying to do when they delete
 * the row — put him on the right team.
 *
 * The turn is not touched, and that is the difference from `undo`. Undo is the
 * inverse of the last assignment and puts the arrow back; a row deleted in
 * revision is not the last of anything, and in review the arrow means nothing at
 * all.
 *
 * Dentro una finestra di riparazione aperta questo gesto non c'è — invariante 25.
 * Non è una restrizione di comodo: cancellare restituisce il prezzo intero e non
 * lascia nessuna riga, cioè fa a mano e meglio quello che lo svincolo fa a metà e
 * per iscritto.
 */
export function deletePurchase(
  input: Input<'purchase.delete'>,
  db: Db,
  actorUuid: string,
): AuctionState {
  return db.transaction((tx) => {
    const row = requireLeague(tx, input.leagueId)
    const win = openRepairWindowOf(tx, input.leagueId)
    const phase = editablePhase(row, win, 'delete')
    const current = purchaseOf(tx, input.leagueId, input.purchaseId)

    const named = tx
      .select({ player: player.name, team: fantaTeam.name })
      .from(purchase)
      .innerJoin(player, eq(purchase.playerId, player.id))
      .innerJoin(fantaTeam, eq(purchase.fantaTeamId, fantaTeam.id))
      .where(eq(purchase.id, current.id))
      .get()

    tx.delete(purchase).where(eq(purchase.id, current.id)).run()

    log(
      tx,
      input.leagueId,
      phase,
      'purchase.delete',
      { player: named?.player, team: named?.team, price: current.price },
      actorUuid,
    )

    tx.update(league).set({ updatedAt: Date.now() }).where(eq(league.id, input.leagueId)).run()
    return auctionState(tx, input.leagueId) as AuctionState
  })
}

/**
 * Closes the auction and opens the revision.
 *
 * It does not refuse incomplete rosters: document 2 §7 lists them among the
 * things that are "permesso, con avviso", and the warning is a confirmation the
 * interface asks for — with the numbers `auctionState` already gives it. There
 * is nothing to protect here: an incomplete roster corrupts nothing, and by the
 * end of the evening it happens.
 */
export function closeAuction(
  input: Input<'auction.close'>,
  db: Db,
  actorUuid: string,
): AuctionState {
  return db.transaction((tx) => {
    const row = requireLeague(tx, input.leagueId)
    if (frozen(row.status)) raise('LEAGUE_FROZEN')
    if (!canTransition(row.status, 'review')) raise('AUCTION_NOT_OPEN')

    // Counted for the register, not to refuse with.
    const teams = tx
      .select({ id: fantaTeam.id })
      .from(fantaTeam)
      .where(eq(fantaTeam.leagueId, input.leagueId))
      .all()
    const perTeam = totalSlots(slotsOf(tx, input.leagueId))
    const incomplete = teams.filter((t) => rosterFilled(tx, t.id) < perTeam).length

    tx.update(league)
      .set({ status: 'review', updatedAt: Date.now() })
      .where(eq(league.id, input.leagueId))
      .run()

    log(tx, input.leagueId, 'auction', 'auction.close', { incomplete }, actorUuid)
    return auctionState(tx, input.leagueId) as AuctionState
  })
}

function rosterFilled(on: Reader, teamId: number): number {
  return on.select({ id: purchase.id }).from(purchase).where(eq(purchase.fantaTeamId, teamId)).all()
    .length
}
