import type { Input, Output } from './contracts'

/**
 * DTOs, derived from the contract schemas and never rewritten beside them: if a
 * channel changes shape, TypeScript breaks on both sides at the same moment.
 *
 * Nothing here may depend on Node or the DOM — this file is compiled by both
 * tsconfig.node.json and tsconfig.web.json, which turns rule 3 into a compile
 * error rather than a promise.
 */

export type AppInstance = Output<'app.instance'>
export type SeasonSummary = Output<'dataset.list'>[number]
export type PlayerList = Output<'player.list'>
export type PlayerRow = PlayerList['players'][number]
/** One season of a player's history. `PlayerRow['stats']` is these, keyed by season. */
export type SeasonStats = PlayerRow['stats'][string]

/** One row of the home, document 2 §4.2. */
export type LeagueSummary = Output<'league.list'>[number]
/**
 * A league with its teams and slots. `league.get` answers with null for an id
 * that names nothing, and every screen here has already dealt with that case —
 * hence the NonNullable rather than a second nullable type travelling around.
 */
export type LeagueDetail = NonNullable<Output<'league.get'>>
export type FantaTeam = LeagueDetail['teams'][number]
export type SlotsByRole = LeagueDetail['slots']
/** A team the wizard is still collecting: no id, because nothing is written yet. */
export type TeamDraft = Input<'league.create'>['teams'][number]

/** One tile of the objectives board, document 2 §4.6. */
export type TargetRow = Output<'target.list'>[number]
/** A plan with its cells, document 2 §4.7. */
export type PlanDetail = Output<'plan.list'>[number]
export type PlanItemRow = PlanDetail['items'][number]

/** Everything the auction screen of document 2 §4.8 consumes. */
export type AuctionState = NonNullable<Output<'auction.state'>>
export type AuctionTeam = AuctionState['teams'][number]
export type AuctionLogEntry = Output<'auction.history'>[number]

/** Una versione cristallizzata nella barra del documento 2 §4.11. */
export type SnapshotSummary = Output<'snapshot.list'>[number]
/** La stessa col file dentro: `snapshot.get` risponde null per una lega che non ne ha. */
export type SnapshotDetail = NonNullable<Output<'snapshot.get'>>

/**
 * Una lega pluriennale e le sue annate, Fase 9.
 *
 * `LeagueSeries` è il contenitore — quello che a schermo si chiama «lega» — e
 * `SeriesAnnata` una delle righe `league` che ci stanno dentro, cioè quello che
 * a schermo si chiama «annata». La divergenza fra il nome in codice e la parola
 * a schermo è deliberata e la spiega la spec §8: rinominare 414 righe di
 * `leagueId` per un sinonimo costerebbe quanto lo split senza comprarne niente.
 */
export type LeagueSeries = Output<'series.list'>[number]
export type SeriesAnnata = LeagueSeries['annate'][number]

/** Il prezzo storico del confronto 3: le annate precedenti e cosa ci si è speso. */
export type PriceHistory = Output<'series.priceHistory'>
export type PastPrice = PriceHistory['prices'][number]

/** La matrice della spesa per reparto, spec §7 confronto 1. */
export type SeriesSpending = Output<'series.spending'>
export type AnnataColumn = SeriesSpending['annate'][number]
export type SpendingRow = SeriesSpending['rows'][number]
export type SpendingCell = SpendingRow['cells'][number]
/** Una squadra che non è estremo di nessun filo: la vista la nomina. */
export type UnpairedTeam = SeriesSpending['unpaired'][number]

/** I giocatori ricomprati, spec §7 confronto 2. */
export type SeriesRebuys = Output<'series.rebuys'>
export type RebuyLine = SeriesRebuys['rows'][number]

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
