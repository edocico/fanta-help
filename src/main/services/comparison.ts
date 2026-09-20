import { asc, eq, inArray } from 'drizzle-orm'
import type { Input } from '@shared/contracts'
import { groupRebuys, lineageThreads, type LineageEdge, type SeriesBuy } from '@shared/domain'
import { raise } from '@shared/errors'
import { snapshotReport, type TeamReport } from '@shared/snapshot'
import type { AnnataColumn, SeriesRebuys, SeriesSpending, UnpairedTeam } from '@shared/types'
import type { Db } from '../db/client'
import { fantaTeam, league, leagueSeries, season, teamLineage } from '../db/schema'
import { readSeriesPurchases } from './price-history'
import { listSnapshots, readSnapshot } from './snapshot'

/**
 * I due confronti fra annate della spec §7.
 *
 * Sola lettura: qui dentro non c'è nessuna scrittura, quindi nessuna
 * transazione. Le due funzioni pure che fanno il lavoro stanno in `domain.ts` e
 * si provano con Vitest; questo file legge le righe che le alimentano.
 *
 * **Il confronto 1 parte da uno snapshot, il 2 dal database**, e la differenza è
 * una scelta della spec, non una svista: la spesa per reparto di un'asta a metà
 * confrontata con una finita è un paragone che inganna, mentre «chi ce l'aveva
 * l'anno scorso» serve proprio durante l'asta.
 *
 * Il giunto di `readSeriesPurchases` sta in `price-history.ts` (Task 11) ed è
 * condiviso dai due confronti — non c'è più nessun campo tenuto da parte per
 * l'uno o per l'altro. `CarriedPurchase` ha oggi **sette** campi (`seasonId`,
 * `teamId`, `teamName`, `identityKey`, `playerName`, `price`, `slotRole`):
 * questo file li rilegge **tutti e sette** nella mappa qui sotto per costruire
 * `SeriesBuy`, mentre il confronto 3 (`priceHistory`) ne legge **quattro**
 * degli stessi sette (`seasonId`, `identityKey`, `price`, `teamName`). Sono
 * due proiezioni indipendenti sulla stessa riga condivisa, non un giunto largo
 * con un «resto» riservato a chi consuma dopo — quel resto (`leagueId`,
 * `seasonLabel`, `playerTeam`) non esiste più: nessuno dei due confronti lo
 * leggeva, ed è stato tolto insieme ai due join che lo alimentavano da soli.
 */

type Reader = Pick<Db, 'select'>

type SeriesTeam = {
  id: number
  uuid: string
  leagueId: number
  name: string
  orderIndex: number
}

type Frame = {
  seriesName: string
  annate: AnnataColumn[]
  /** leagueId → indice della colonna. */
  column: Record<number, number>
  byId: Record<number, SeriesTeam>
  /** I fili lunghi almeno due: le righe delle due viste. */
  rows: number[][]
  unpaired: UnpairedTeam[]
}

/**
 * Tutto ciò che le due viste hanno in comune: le colonne, i fili, chi resta
 * fuori.
 *
 * L'elenco piatto delle squadre resta **dentro** questa funzione e non esce nel
 * `Frame`: nessuno dei due canali lo consuma, e un campo che nessuno legge è
 * indistinguibile da un campo che nessuno ha finito di collegare. Quel che serve
 * fuori è l'indice `byId`, che i fili attraversano.
 *
 * Gli indici sono oggetti semplici e non `Map` di proposito: senza
 * `noUncheckedIndexedAccess` un accesso per chiave a un `Record` è tipizzato
 * pieno, e questo file resta senza un solo `!` e senza ripieghi che nascondono
 * un caso vero. Dove l'assenza è un caso vero il tipo la dichiara — `| undefined`
 * — e allora il ramo si vede.
 */
function frameOf(on: Reader, seriesId: number): Frame {
  const row = on
    .select({ name: leagueSeries.name })
    .from(leagueSeries)
    .where(eq(leagueSeries.id, seriesId))
    .get()
  if (!row) raise('SERIES_MISSING')

  const annate: AnnataColumn[] = on
    .select({
      leagueId: league.id,
      seasonId: league.seasonId,
      seasonLabel: season.label,
      status: league.status,
    })
    .from(league)
    .innerJoin(season, eq(league.seasonId, season.id))
    .where(eq(league.seriesId, seriesId))
    // Dalla più vecchia alla più recente: si legge da sinistra a destra come
    // passa il tempo, e `groupRebuys` prende il nome dall'ultima colonna piena.
    .orderBy(asc(league.seasonId))
    .all()
    .map((a) => ({ ...a, version: listSnapshots(on, a.leagueId)[0]?.version ?? null }))

  const column: Record<number, number> = {}
  annate.forEach((a, i) => {
    column[a.leagueId] = i
  })
  const leagueIds = annate.map((a) => a.leagueId)

  // Una serie senza annate esiste: `series.detach` toglie l'ultima. `inArray`
  // con una lista vuota non è una query valida, quindi la domanda non si fa.
  const teams: SeriesTeam[] =
    leagueIds.length === 0
      ? []
      : on
          .select({
            id: fantaTeam.id,
            uuid: fantaTeam.uuid,
            leagueId: fantaTeam.leagueId,
            name: fantaTeam.name,
            orderIndex: fantaTeam.orderIndex,
          })
          .from(fantaTeam)
          .where(inArray(fantaTeam.leagueId, leagueIds))
          .all()
          .sort(
            (a, b) =>
              column[a.leagueId] - column[b.leagueId] || a.orderIndex - b.orderIndex,
          )

  const byId: Record<number, SeriesTeam> = {}
  for (const team of teams) byId[team.id] = team

  /*
    Per `team_id` e non per entrambi gli estremi.

    Le righe di `team_lineage` che partono dalle squadre di questa lega sono
    tutte quelle che la riguardano; se un'antenata sta in un'annata che nel
    frattempo è stata staccata, la riga c'è ancora e `lineageThreads` la scarta.
    Filtrare qui anche l'antenata renderebbe quella guardia irraggiungibile —
    cioè una riga che nessun test può provare.
  */
  const edges: LineageEdge[] =
    teams.length === 0
      ? []
      : on
          .select({
            teamId: teamLineage.teamId,
            carriedFromTeamId: teamLineage.carriedFromTeamId,
          })
          .from(teamLineage)
          .where(
            inArray(
              teamLineage.teamId,
              teams.map((t) => t.id),
            ),
          )
          .all()

  const threads = lineageThreads(
    teams.map((t) => t.id),
    edges,
  )

  /*
    Le righe: i fili lunghi almeno due.

    L'ordine è l'annata più recente in cui il filo compare — così i fili vivi
    stanno in cima e quelli che si sono fermati scendono — e a parità il turno di
    chiamata di quell'annata, che è l'ordine che la lega usa dappertutto. Il
    terzo spareggio sull'id non serve a niente se non a rendere la stessa lega
    letta due volte la stessa tabella, che è esattamente a cosa serve.
  */
  const rows = threads
    .filter((thread) => thread.length >= 2)
    .map((thread) => {
      const newest = byId[thread[thread.length - 1]]
      return { thread, at: column[newest.leagueId], order: newest.orderIndex, id: newest.id }
    })
    .sort((a, b) => b.at - a.at || a.order - b.order || a.id - b.id)
    .map((r) => r.thread)

  const paired = new Set(rows.flat())
  const unpaired: UnpairedTeam[] = teams
    .filter((t) => !paired.has(t.id))
    .map((t) => ({
      teamId: t.id,
      leagueId: t.leagueId,
      seasonLabel: annate[column[t.leagueId]].seasonLabel,
      teamName: t.name,
    }))

  return { seriesName: row.name, annate, column, byId, rows, unpaired }
}

/**
 * Confronto 1, spec §7: «una riga per filo di squadra, una colonna per annata,
 * P/D/C/A e totale. La matrice è una chiamata per annata».
 */
export function seriesSpending(input: Input<'series.spending'>, db: Db): SeriesSpending {
  const frame = frameOf(db, input.seriesId)

  // Una chiamata a `snapshotReport` per annata cristallizzata, e null per le
  // altre. `readSnapshot` senza versione risponde l'ultima, che è quella che il
  // resoconto mostra di suo.
  const reports: (Record<string, TeamReport | undefined> | null)[] = frame.annate.map((a) => {
    if (a.version === null) return null
    // La colonna dichiara `versione N` nella sua intestazione (`frame.tsx:54`):
    // qui si legge **quella**, non «l'ultima». Erano due letture indipendenti
    // che rispondevano entrambe «la più alta» e coincidevano per accordo;
    // passando la versione si accordano per costruzione, e il giorno che una
    // riparazione produce la versione 2 l'intestazione non può nominarne una e
    // la cella venire dall'altra.
    const detail = readSnapshot(db, a.leagueId, a.version)
    if (!detail) return null
    const byUuid: Record<string, TeamReport | undefined> = {}
    for (const team of snapshotReport(detail.file).teams) byUuid[team.uuid] = team
    return byUuid
  })

  const rows = frame.rows.map((thread) => {
    const inColumn: Record<number, SeriesTeam | undefined> = {}
    for (const id of thread) {
      const team = frame.byId[id]
      inColumn[frame.column[team.leagueId]] = team
    }

    const cells = frame.annate.map((_, i): SeriesSpending['rows'][number]['cells'][number] => {
      const team = inColumn[i]
      // Il filo non aveva una squadra in quell'annata: si era ritirata, o non
      // era ancora nata. Spec §6: «le colonne degli anni in cui non c'era
      // lasciate vuote».
      if (!team) return { kind: 'absent' }

      const report = reports[i]
      // L'annata non è mai stata cristallizzata. La squadra c'è e ha un nome; le
      // cifre no, e zero sarebbe una risposta finta a una domanda senza
      // risposta.
      if (!report) return { kind: 'open', teamId: team.id, teamName: team.name }

      const found = report[team.uuid]
      // Lo snapshot è la fotografia di quel momento: una squadra che dentro
      // quella fotografia non c'è vale «non c'era», perché è ciò che la
      // fotografia dice. Dire zero sarebbe inventare una rosa vuota.
      if (!found) return { kind: 'absent' }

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
    })

    return {
      label: frame.byId[thread[thread.length - 1]].name,
      teamIds: [...thread],
      cells,
    }
  })

  return {
    seriesName: frame.seriesName,
    annate: frame.annate,
    rows,
    unpaired: frame.unpaired,
  }
}

/**
 * Confronto 2, spec §7: «giocatore, e per ogni annata chi l'ha preso e a
 * quanto. Solo chi compare in ≥2 annate».
 *
 * Il giunto risolve il giocatore per `identity_key` **attraverso** le stagioni,
 * ed è il permesso scritto in testa a `price-history.ts`: la trappola del
 * `CLAUDE.md` resta vera dove vale — una ricerca che deve agganciare *un*
 * giocatore di *una* stagione filtra anche per stagione — e qui la domanda è
 * un'altra.
 */
export function seriesRebuys(input: Input<'series.rebuys'>, db: Db): SeriesRebuys {
  const frame = frameOf(db, input.seriesId)

  const threadOf: Record<number, number | undefined> = {}
  frame.rows.forEach((thread, i) => {
    for (const id of thread) threadOf[id] = i
  })

  const buys: SeriesBuy[] = readSeriesPurchases(db, input.seriesId).map((p) => ({
    seasonId: p.seasonId,
    identityKey: p.identityKey,
    name: p.playerName,
    teamId: p.teamId,
    teamName: p.teamName,
    price: p.price,
    slotRole: p.slotRole,
  }))

  const rows = groupRebuys(
    buys,
    frame.annate.map((a) => a.seasonId),
  ).map((group) => ({
    identityKey: group.identityKey,
    name: group.name,
    annateCount: group.annateCount,
    cells: group.cells.map((cell) =>
      cell === null
        ? null
        : {
            teamId: cell.teamId,
            teamName: cell.teamName,
            threadIndex: threadOf[cell.teamId] ?? null,
            price: cell.price,
            slotRole: cell.slotRole,
          },
    ),
  }))

  return {
    seriesName: frame.seriesName,
    annate: frame.annate,
    rows,
    unpaired: frame.unpaired,
  }
}
