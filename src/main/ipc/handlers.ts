import { count, eq, isNull } from 'drizzle-orm'
import type { Channel, EventPayload, EventTopic, Input, Output } from '@shared/contracts'
import type { ClassicRole } from '@shared/domain'
import type { CellValue } from '@shared/sheet'
import type { AppInstance, SeasonStats } from '@shared/types'
import type { Db } from '../db/client'
import {
  assign,
  auctionHistory,
  auctionState,
  closeAuction,
  deletePurchase,
  setTurn,
  startAuction,
  undo,
  updatePurchase,
} from '../services/auction'
import { importDataset } from '../services/dataset-import'
import { affectedByDelisting } from '../services/delisted'
import type { UpdateService } from '../services/update'
import type { SnapshotIoContext } from '../services/snapshot-io'
import { crystallise, listSnapshots, readSnapshot, reopen } from '../services/snapshot'
import {
  exportJson,
  exportXlsx,
  importSnapshot,
  previewSnapshot,
} from '../services/snapshot-io'
import {
  createLeague,
  createTeam,
  deleteLeague,
  deleteTeam,
  listLeagues,
  readLeague,
  reorderTeams,
  updateLeague,
  updateTeam,
} from '../services/league'
import { pairTeam, unpairTeam } from '../services/lineage'
import {
  attachToSeries,
  createSeries,
  deleteSeries,
  detachFromSeries,
  listSeries,
  renameSeries,
} from '../services/series'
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
import { importFolder, previewFolder } from '../services/folder-import'
import { importListone, previewListone } from '../services/listone-import'
import {
  addPlanItem,
  createPlan,
  deletePlan,
  deleteTarget,
  listPlans,
  listTargets,
  removePlanItem,
  updatePlanItem,
  upsertTarget,
} from '../services/prep'
import { priceHistory } from '../services/price-history'
import { seriesRebuys, seriesSpending } from '../services/comparison'
import { player, playerMantraRole, playerSeasonStat, season, serieATeam } from '../db/schema'

/**
 * The channel → function map, and **nothing that imports `electron`**.
 *
 * That constraint is the whole reason this file is separate from register.ts:
 * coverage.test.ts imports this map to compare it with the contracts, and Vitest
 * runs on plain Node. Everything the handlers need arrives through the context
 * instead.
 *
 * What enforces it depends on how `node_modules` was installed, measured on
 * copies of this file. On a full install, nothing: a bare `import 'electron'`
 * here, and an import of `../db/client` — which imports `electron` and
 * better-sqlite3 — both leave coverage.test.ts green, 11 out of 11, because on
 * Node `app` is just `undefined` and better-sqlite3 loads its native binary only
 * at `new Database()`. There the test dies only when something runs at module
 * load: `app.getName()` at the top level fails with a `TypeError` about reading
 * `getName`, which does not name the import. The release workflow installs with
 * `npm ci --ignore-scripts`, so `electron` has no `path.txt`, and on that install
 * the same two imports fail the file with "Electron failed to install
 * correctly": a check that runs in the release workflow, not while you write.
 * And `.claude/hooks/boundaries.sh` has no branch for `src/main/`. The context
 * is the way in because it is the rule, not because a test would catch the
 * other way in time.
 *
 * `Db` is imported as a type only, so it is erased and drags nothing in.
 */

export type HandlerContext = {
  db: Db
  /** Resolved once at startup by the main process, which is allowed to use electron. */
  instance: AppInstance
  /**
   * The two things a service needs and may not do for itself, both supplied from
   * index.ts. They arrive as functions for the same reason `instance` does: their
   * implementations use `electron` and `app.getPath`, which this file does not
   * import. Not because a test would stop you while you write — the comment above
   * this type says none does, and that only the release workflow would — but
   * because the context is the way in.
   */
  backup: () => Promise<string>
  emit: <T extends EventTopic>(topic: T, payload: EventPayload<T>) => void
  /**
   * L'aggiornamento dell'app, T20. Costruito una volta in `index.ts` e non a
   * ogni chiamata: tiene l'ultimo stato e resta in ascolto dell'updater per
   * tutta la vita del processo.
   *
   * Solo il tipo attraversa questo file: `electron-updater` lo importa soltanto
   * `index.ts`, che ne fa la porta del servizio. È la regola del contesto, non
   * una necessità della prova: misurato su una copia, un `import
   * 'electron-updater'` qui lascia `coverage.test.ts` verde, 11 su 11, anche
   * con l'installazione del workflow di Release, perché la libreria chiede
   * `electron` solo dentro le sue funzioni. La fa cadere toccare `autoUpdater`
   * al caricamento del modulo: a installazione piena con un `TypeError` su
   * `getVersion`, con quella del workflow con «Electron failed to install
   * correctly», e in nessuno dei due casi l'errore nomina l'import.
   */
  update: UpdateService
  /** The native file dialog. Null when it was cancelled. */
  chooseXlsx: () => Promise<string | null>
  /** The directory picker, with the dialog title. Null if cancelled. */
  chooseDir: (title: string) => Promise<string | null>
  /**
   * Opening a workbook needs exceljs, 22 MB of it. Injected rather than imported,
   * like `backup` and `emit`: the context is the way in. Not for
   * coverage.test.ts, which would load it — measured on a copy, `import
   * 'exceljs'` at the top of this file leaves it green, 11 out of 11, on a full
   * install and on the release workflow's, and adds about 90 ms to its import.
   * That is the `import` column of Vitest's Duration line with this test run
   * alone (`npm test -- src/main/ipc/coverage.test.ts`): 494-517 → 585-593 ms,
   * four runs each on Fedora, 2026-09-19, at `35dd0e8`. Both grow with this
   * file's runtime graph, and in the full suite the same column sums every
   * file, about 3.4 s, so that is not the number to compare.
   */
  readGrid: (file: string) => Promise<CellValue[][]>
  /**
   * Names of a directory's entries, for `folder.preview`. Injected by the same
   * rule as `readGrid`: the service names files, it does not import `node:fs`
   * itself. Not for coverage.test.ts either: `node:fs` loads on any Node, and
   * this file's runtime graph already has it, through `dataset-import.ts`.
   */
  listDir: (dir: string) => string[]
  /** Il dialogo di salvataggio, col nome proposto. Null se annullato. */
  chooseSaveTo: (name: string) => Promise<string | null>
  /** Il dialogo di apertura per un export JSON. Null se annullato. */
  chooseSnapshot: () => Promise<string | null>
  /**
   * L'altra metà di `readGrid`, e iniettata per la stessa regola: il contesto è
   * la via d'ingresso. Non per `coverage.test.ts`, che caricherebbe anche
   * exceljs: la misura sta nel docblock di `readGrid`.
   */
  writeGrid: (file: string, sheets: { name: string; rows: CellValue[][] }[]) => Promise<void>
}

/**
 * Il sottoinsieme del contesto che l'export e l'import usano.
 *
 * Passare `ctx` intero funzionerebbe e direbbe meno: questi due non toccano né
 * `emit` né `instance`, e un servizio che riceve tutto è un servizio di cui non
 * si sa cosa fa senza leggerlo.
 */
function io(ctx: HandlerContext): SnapshotIoContext {
  return {
    db: ctx.db,
    instanceUuid: ctx.instance.uuid,
    backup: ctx.backup,
    chooseSaveTo: ctx.chooseSaveTo,
    chooseSnapshot: ctx.chooseSnapshot,
    writeGrid: ctx.writeGrid,
  }
}

type Handler<C extends Channel> = (
  input: Input<C>,
  ctx: HandlerContext,
) => Output<C> | Promise<Output<C>>

export type HandlerMap = { [C in Channel]: Handler<C> }

export const handlers: HandlerMap = {
  'app.instance': (_input, ctx) => ctx.instance,

  /* ------------------------------------------------- aggiornamento, T20 */
  // Quattro righe e nessuna logica: il servizio è uno solo e vive nel contesto,
  // quindi qui non c'è niente da comporre. Il rifiuto «asta in corso» sta
  // dentro `install`, non qui, perché è un'invariante e le invarianti stanno
  // nei servizi — regola 2.
  'update.state': (_input, ctx) => ctx.update.state(),
  'update.check': (_input, ctx) => ctx.update.check(),
  'update.download': (_input, ctx) => ctx.update.download(),
  'update.install': (_input, ctx) => ctx.update.install(),

  'dataset.list': (_input, ctx) => {
    /**
     * Players per role and per season, in one grouped query rather than one per
     * season: the right-hand side of the first coherence check of document 2
     * §4.3. Delisted players are left out because they are no longer on offer,
     * which is what the check is comparing the slots against — not because they
     * cannot be bought. Whether they can is invariant 29, and only inside a repair
     * window; see the same note on `seasonSummary.playersByRole` in contracts.ts.
     */
    const counts = new Map<string, Record<ClassicRole, number>>()
    for (const row of ctx.db
      .select({ seasonId: player.seasonId, role: player.roleClassic, n: count() })
      .from(player)
      .where(isNull(player.delistedAt))
      .groupBy(player.seasonId, player.roleClassic)
      .all()) {
      const forSeason = counts.get(row.seasonId) ?? { P: 0, D: 0, C: 0, A: 0 }
      forSeason[row.role as ClassicRole] = row.n
      counts.set(row.seasonId, forSeason)
    }

    return ctx.db
      .select()
      .from(season)
      // By season, not by rowid. Callers take the last one as "the most recent"
      // — document 2 §4.4 for the players view, the onboarding for its proposal
      // — and insertion order would answer with whichever was imported last,
      // which is 2023-24 for anyone who filled in a past season afterwards.
      .orderBy(season.id)
      .all()
      .map((s) => ({
        id: s.id,
        label: s.label,
        datasetVersion: s.datasetVersion,
        source: s.source,
        hasFbref: s.hasFbref === 1,
        importedAt: s.importedAt,
        playersByRole: counts.get(s.id) ?? { P: 0, D: 0, C: 0, A: 0 },
      }))
  },

  /* --------------------------------------------------------------- league */

  'league.list': (_input, ctx) => listLeagues(ctx.db),
  'league.get': (input, ctx) => readLeague(ctx.db, input.id),
  'league.create': (input, ctx) => createLeague(input, ctx.db),
  'league.update': (input, ctx) => updateLeague(input, ctx.db),
  'league.delete': (input, ctx) => deleteLeague(input, ctx.db),

  /* ------------------------------------------------ la lega pluriennale */
  // Nessuna logica qui: le sei funzioni ricevono `db` e basta, e le invarianti
  // 18 e 19 stanno dentro di loro — regola 2. Il servizio non importa
  // `electron`, e mentre scrivi nessuno lo fa rispettare: a installazione piena
  // `coverage.test.ts` resta verde anche con l'import, e muore solo se qualcosa
  // gira al caricamento del modulo; lo prende soltanto il workflow di Release
  // (vedi il commento in cima al file). La via resta la porta in `HandlerContext`.
  'series.list': (_input, ctx) => listSeries(ctx.db),
  'series.create': (input, ctx) => createSeries(input, ctx.db),
  'series.rename': (input, ctx) => renameSeries(input, ctx.db),
  'series.delete': (input, ctx) => deleteSeries(input, ctx.db),
  'series.attach': (input, ctx) => attachToSeries(input, ctx.db),
  'series.detach': (input, ctx) => detachFromSeries(input, ctx.db),

  'team.create': (input, ctx) => createTeam(input, ctx.db),
  'team.update': (input, ctx) => updateTeam(input, ctx.db),
  'team.delete': (input, ctx) => deleteTeam(input, ctx.db),
  'team.reorder': (input, ctx) => reorderTeams(input, ctx.db),
  'team.pair': (input, ctx) => pairTeam(input, ctx.db),
  'team.unpair': (input, ctx) => unpairTeam(input, ctx.db),

  'dataset.pick': async (_input, ctx) => {
    const dir = await ctx.chooseDir('Scegli la cartella del dataset')
    return dir === null ? null : { dir }
  },

  'folder.pick': async (_input, ctx) => {
    const dir = await ctx.chooseDir('Scegli la cartella dei listoni')
    return dir === null ? null : { dir }
  },

  'folder.preview': (input, ctx) =>
    previewFolder(input, { db: ctx.db, readGrid: ctx.readGrid, listDir: ctx.listDir, backup: ctx.backup }),

  'folder.import': (input, ctx) =>
    importFolder(input, { db: ctx.db, readGrid: ctx.readGrid, listDir: ctx.listDir, backup: ctx.backup }),

  'dataset.import': (input, ctx) =>
    importDataset(input, {
      db: ctx.db,
      backup: ctx.backup,
      emit: (progress) => ctx.emit('dataset.progress', progress),
    }),

  'dataset.affected': (input, ctx) => affectedByDelisting(input, ctx.db),

  'listone.pick': async (_input, ctx) => {
    const filePath = await ctx.chooseXlsx()
    return filePath === null ? null : { filePath }
  },

  'listone.preview': (input, ctx) =>
    previewListone(input, { db: ctx.db, readGrid: ctx.readGrid, backup: ctx.backup }),

  'listone.import': (input, ctx) =>
    importListone(input, { db: ctx.db, readGrid: ctx.readGrid, backup: ctx.backup }),

  'target.list': (input, ctx) => listTargets(ctx.db, input.leagueId),
  'target.upsert': (input, ctx) => upsertTarget(input, ctx.db),
  'target.delete': (input, ctx) => deleteTarget(input, ctx.db),

  'plan.list': (input, ctx) => listPlans(ctx.db, input.leagueId),
  'plan.create': (input, ctx) => createPlan(input, ctx.db),
  'plan.delete': (input, ctx) => deletePlan(input, ctx.db),
  'plan.addItem': (input, ctx) => addPlanItem(input, ctx.db),
  'plan.updateItem': (input, ctx) => updatePlanItem(input, ctx.db),
  'plan.removeItem': (input, ctx) => removePlanItem(input, ctx.db),

  /* -------------------------------------------------------------- auction */

  'auction.state': (input, ctx) => auctionState(ctx.db, input.leagueId),
  'auction.start': (input, ctx) => startAuction(input, ctx.db, ctx.instance.uuid),
  'auction.assign': (input, ctx) => assign(input, ctx.db, ctx.instance.uuid),
  'auction.undo': (input, ctx) => undo(input, ctx.db, ctx.instance.uuid),
  'auction.setTurn': (input, ctx) => setTurn(input, ctx.db, ctx.instance.uuid),
  'auction.close': (input, ctx) => closeAuction(input, ctx.db, ctx.instance.uuid),
  'auction.history': (input, ctx) => auctionHistory(ctx.db, input.leagueId),
  'purchase.update': (input, ctx) => updatePurchase(input, ctx.db, ctx.instance.uuid),
  'purchase.delete': (input, ctx) => deletePurchase(input, ctx.db, ctx.instance.uuid),
  'snapshot.list': (input, ctx) => listSnapshots(ctx.db, input.leagueId),
  'snapshot.get': (input, ctx) => readSnapshot(ctx.db, input.leagueId, input.version),
  'snapshot.create': (input, ctx) => crystallise(input, ctx.db, ctx.instance.uuid),
  'snapshot.reopen': (input, ctx) => reopen(input, ctx.db, ctx.instance.uuid),
  'snapshot.exportJson': (input, ctx) => exportJson(input, io(ctx)),
  'snapshot.exportXlsx': (input, ctx) => exportXlsx(input, io(ctx)),
  'snapshot.pick': async (_input, ctx) => {
    const filePath = await ctx.chooseSnapshot()
    return filePath === null ? null : { filePath }
  },
  'snapshot.preview': (input, ctx) => previewSnapshot(input, io(ctx)),
  'snapshot.import': (input, ctx) => importSnapshot(input, io(ctx)),

  /* --------------------------------------- l'asta di riparazione, Fase 10 */
  // Come per le leghe pluriennali: qui non c'è nessuna logica, le invarianti 21,
  // 22, 23, 24 e 27 stanno dentro le sei funzioni — regola 2. `repair.ts` legge
  // dal contesto solo `db` e `instance.uuid`, e non importa `electron`. Mentre
  // scrivi nessuno lo fa rispettare: a installazione piena `coverage.test.ts`
  // resta verde anche con l'import, salvo codice eseguito al caricamento del
  // modulo, e lo prende soltanto il workflow di Release (vedi il commento in cima
  // al file); `boundaries.sh` non ha nessun ramo per `src/main/services/*`. La
  // via resta la porta iniettata in `HandlerContext`.
  'repair.open': (input, ctx) => openWindow(input, ctx.db, ctx.instance.uuid),
  'repair.get': (input, ctx) => getWindow(ctx.db, input.leagueId),
  'repair.update': (input, ctx) => updateWindow(input, ctx.db, ctx.instance.uuid),
  'repair.cancel': (input, ctx) => cancelWindow(input, ctx.db, ctx.instance.uuid),
  'repair.closeReleases': (input, ctx) => closeReleases(input, ctx.db, ctx.instance.uuid),
  'repair.close': (input, ctx) => closeWindow(input, ctx.db, ctx.instance.uuid),
  // Nessuna logica qui: le tre funzioni ricevono `db` e le invarianti 25, 26 e 27
  // stanno dentro di loro — regola 2. `repair.board` è una lettura e prende `db`
  // e l'id, come `snapshot.list`; le due mutazioni prendono l'input intero e
  // l'uuid dell'istanza, che finisce in `auction_log.actor_uuid`.
  'repair.board': (input, ctx) => releaseBoard(ctx.db, input.windowId),
  'repair.release': (input, ctx) => releasePlayer(input, ctx.db, ctx.instance.uuid),
  'repair.undoRelease': (input, ctx) => undoRelease(input, ctx.db, ctx.instance.uuid),

  'series.spending': (input, ctx) => seriesSpending(input, ctx.db),
  'series.rebuys': (input, ctx) => seriesRebuys(input, ctx.db),
  'series.priceHistory': (input, ctx) => priceHistory(input, ctx.db),

  'player.list': (input, ctx) => {
    const info = ctx.db
      .select({ hasFbref: season.hasFbref })
      .from(season)
      .where(eq(season.id, input.seasonId))
      .get()

    const rows = ctx.db
      .select({
        id: player.id,
        identityKey: player.identityKey,
        name: player.name,
        fullName: player.fullName,
        roleClassic: player.roleClassic,
        teamName: serieATeam.name,
        teamCode: serieATeam.code,
        qtClassicCurrent: player.qtClassicCurrent,
        qtClassicInitial: player.qtClassicInitial,
        fvmClassic: player.fvmClassic,
        penaltyTaker: player.penaltyTaker,
        delistedAt: player.delistedAt,
        arrivedAt: player.arrivedAt,
      })
      .from(player)
      .innerJoin(serieATeam, eq(player.serieATeamId, serieATeam.id))
      .where(eq(player.seasonId, input.seasonId))
      .all()

    /**
     * The season's minimum, not a hand-written zero.
     *
     * "Arrived" is relative to the listone that founded the season. Rows that
     * existed before migration 0005 carry 0; every import stamps `now` on the
     * rows it inserts and on the ones it restores (a separate loop in each of
     * the three import services), so a season founded after the migration
     * starts from its first import's instant, and comparing with zero would
     * call every player new.
     *
     * `Infinity` on a season with no rows reaches nobody: the `map` below runs
     * over the same empty array.
     */
    const arrivedFloor = rows.reduce((min, r) => (r.arrivedAt < min ? r.arrivedAt : min), Infinity)

    /**
     * Every season of history, in one query, grouped by identity here.
     *
     * `player_season_stat` is keyed by `identity_key` and not by `player.id`,
     * deliberately: it covers seasons that have no row in `season` at all, which
     * is why it has no foreign key. So the join happens on the key, and a player
     * carries the past of whoever the reconciliation decided he is.
     */
    const keys = new Set(rows.map((r) => r.identityKey))
    const history = new Map<string, Record<string, SeasonStats>>()
    const seasons = new Set<string>()

    for (const stat of ctx.db.select().from(playerSeasonStat).all()) {
      if (!keys.has(stat.identityKey)) continue
      seasons.add(stat.seasonId)
      const forPlayer: Record<string, SeasonStats> = history.get(stat.identityKey) ?? {}
      forPlayer[stat.seasonId] = {
        matchesRated: stat.matchesRated,
        avgVote: stat.avgVote,
        fantaAvg: stat.fantaAvg,
        goalsConceded: stat.goalsConceded,
        yellowCards: stat.yellowCards,
        redCards: stat.redCards,
        ownGoals: stat.ownGoals,
        matchesPlayed: stat.matchesPlayed,
        starts: stat.starts,
        minutes: stat.minutes,
        cleanSheets: stat.cleanSheets,
      }
      history.set(stat.identityKey, forPlayer)
    }

    const statsSeasons = [...seasons].sort()
    // The last one strictly before the season being viewed. Falls back to the
    // most recent there is, so a database holding only the current season still
    // shows numbers rather than an empty table.
    const completed = statsSeasons.filter((id) => id < input.seasonId)
    const defaultStatsSeason = completed.at(-1) ?? statsSeasons.at(-1) ?? null

    // One query for the badges rather than one per player, grouped here.
    const mantra = new Map<number, string[]>()
    for (const row of ctx.db
      .select({ playerId: playerMantraRole.playerId, roleCode: playerMantraRole.roleCode })
      .from(playerMantraRole)
      .innerJoin(player, eq(player.id, playerMantraRole.playerId))
      .where(eq(player.seasonId, input.seasonId))
      .orderBy(playerMantraRole.position)
      .all()) {
      const roles = mantra.get(row.playerId)
      if (roles) roles.push(row.roleCode)
      else mantra.set(row.playerId, [row.roleCode])
    }

    return {
      seasonId: input.seasonId,
      hasFbref: info?.hasFbref === 1,
      statsSeasons,
      defaultStatsSeason,
      players: rows.map((row) => ({
        id: row.id,
        name: row.name,
        fullName: row.fullName,
        roleClassic: row.roleClassic,
        rolesMantra: mantra.get(row.id) ?? [],
        teamName: row.teamName,
        teamCode: row.teamCode,
        qtClassicCurrent: row.qtClassicCurrent,
        qtClassicInitial: row.qtClassicInitial,
        fvmClassic: row.fvmClassic,
        penaltyTaker: row.penaltyTaker === 1,
        delisted: row.delistedAt !== null,
        arrived: row.arrivedAt > arrivedFloor,
        stats: history.get(row.identityKey) ?? {},
      })),
    }
  },
}
