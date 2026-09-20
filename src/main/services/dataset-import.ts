import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { and, eq, inArray, sql } from 'drizzle-orm'
import {
  dataset as datasetSchema,
  manifest as manifestSchema,
  type Dataset,
  type ManifestVersion,
} from '@shared/dataset'
import type { Output } from '@shared/contracts'
import { listoneDiff, normalizeName } from '@shared/domain'
import { raise } from '@shared/errors'
import type { Db } from '../db/client'
import {
  league,
  player,
  playerExternalId,
  playerMantraRole,
  playerSeasonStat,
  season,
  serieATeam,
} from '../db/schema'

/**
 * The import of document 4 §6 minus the network — and, since T27, the writing
 * half that the other importers share.
 *
 * Three things live here, and only the first is named by the file:
 *
 * - `importDataset`, steps 1 to 5 of that section except the download itself:
 *   the manifest is read from a folder rather than fetched from the private
 *   dataset repo, and the file beside it is the one the sha256 is checked
 *   against. What is deferred, and what has to arrive with it, is written down
 *   under T7b in the roadmap — not left to be rediscovered.
 * - **`writeSeason`**, the season row, clubs, players, Mantra roles, external
 *   ids, history and search index — everything an install writes. Shared with
 *   `folder-import.ts`, so the two cannot drift apart. It is here rather than in
 *   a file of its own because this is where it was extracted from and where its
 *   history is: the `delete` of `player_season_stat` inside it has already been
 *   corrected once, and splitting it off would have hidden that.
 * - `frozenBy` / `refuseIfFrozen`, invariant 17, used by all three import
 *   routes and by the folder preview.
 *
 * The whole write is one transaction. Half an imported listone is worse than no
 * import: quotations from the new one and roles from the old would look like a
 * working database and price players wrong for a whole auction.
 */

/**
 * Derived from the contract, never rewritten beside it — the convention
 * shared/types.ts states. Written out by hand, a field added here and not there
 * would compile: register.ts does not parse the output, so the divergence would
 * only show up as a missing key on screen.
 */
export type ImportReport = Output<'dataset.import'>

export type ImportContext = {
  db: Db
  /** Takes the backup of document 4 §6 and returns where it landed. */
  backup: () => Promise<string>
  emit?: (progress: { done: number; total: number; label: string }) => void
}

const STEPS = 5

/**
 * SQLite compiled with the old default refuses a statement carrying more than
 * 999 bound parameters, and the failure names the statement rather than the
 * count. Nothing here is ever close on purpose.
 */
const CHUNK = 400

function chunked<T>(items: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** Reads and validates `<dir>/manifest.json`. */
function readManifest(dir: string): ReturnType<typeof manifestSchema.parse> {
  const file = join(dir, 'manifest.json')
  if (!existsSync(file)) raise('DATASET_MANIFEST_UNREADABLE')

  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    raise('DATASET_MANIFEST_UNREADABLE')
  }

  const parsed = manifestSchema.safeParse(raw)
  if (!parsed.success) raise('DATASET_MANIFEST_UNREADABLE')
  return parsed.data
}

/**
 * Reads the file the manifest points at and checks it against the digest the
 * manifest carries — step 3 of document 4 §6, "se non corrisponde, si ferma".
 *
 * The check happens before the bytes are decompressed, let alone parsed: a file
 * that fails it is not a dataset with a problem, it is an unknown file, and
 * unzipping it first would be reading something nobody vouched for.
 */
function readVerified(dir: string, entry: ManifestVersion): Dataset {
  const file = join(dir, entry.url)
  if (!existsSync(file)) raise('DATASET_FILE_MISSING', { file: entry.url })

  const bytes = readFileSync(file)
  if (sha256(bytes) !== entry.sha256) raise('DATASET_CHECKSUM_MISMATCH', { file: entry.url })

  let raw: unknown
  try {
    raw = JSON.parse(gunzipSync(bytes).toString('utf8'))
  } catch {
    raise('DATASET_INVALID')
  }

  const parsed = datasetSchema.safeParse(raw)
  if (!parsed.success) raise('DATASET_INVALID')
  return parsed.data
}

/**
 * Invariant 17, and both import paths call it twice on purpose.
 *
 * Once before the work, because it costs one query and refusing *after* having
 * copied a 100 MB database aside would be rude for no reason. Then again as the
 * first statement inside the transaction, because between the two there is an
 * `await` on the backup, `ipcMain.handle` does not serialise invokes, and
 * document 1 §5 is explicit that invariants are enforced "dentro una
 * transazione". A check separated from the write it guards by an await guards
 * the past.
 *
 * **Per season, and without `closed`.** Guarding the whole database made the
 * import impossible forever from the first closed auction on, which is the
 * normal state of every finished auction; and it blocked the 2025-26 listone
 * for a 2026-27 auction, which the invariant never intended. The motivation in
 * document 4 §6 names reconciling prices, i.e. `auction` and `review`.
 */
export function frozenBy(
  on: Pick<Db, 'select'>,
  seasonId: string,
): { league: string; phase: 'auction' | 'review' } | null {
  // Stops at the first: the message names a single league, so a count here
  // would be a number that no text prints.
  const busy = on
    .select({ name: league.name, status: league.status })
    .from(league)
    .where(and(eq(league.seasonId, seasonId), inArray(league.status, ['auction', 'review'])))
    .get()
  // The exact shape `DATASET_LOCKED` wants, so it passes straight through both
  // sides: whoever refuses hands it to `raise`, whoever reads hands it to `appError`.
  return busy ? { league: busy.name, phase: busy.status as 'auction' | 'review' } : null
}

/** The other half: the preview reads with `frozenBy`, whoever writes refuses with this. */
export function refuseIfFrozen(on: Pick<Db, 'select'>, seasonId: string): void {
  const busy = frozenBy(on, seasonId)
  if (busy) raise('DATASET_LOCKED', busy)
}

/* ------------------------------------------------------- writing a season */

/** The handle `db.transaction` hands its callback, named so `writeSeason` can take it. */
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * One player, as either source can describe him.
 *
 * The mandatory fields are the eleven columns a listone spreadsheet carries —
 * `QUOTAZIONI_COLUMNS`, counted, not remembered — plus `identityKey`, which no
 * file carries and the caller derives. The optional ones belong to the compiled
 * dataset alone, and are optional for that reason and not out of laxity: see
 * `detail` on `SeasonWrite` for what happens to them when they are absent.
 */
export type SeasonPlayerWrite = {
  sourceId: number
  /**
   * `fc-<sourceId>`, and stated by the caller rather than derived here.
   *
   * It is the key `player_season_stat` joins on and it is the same in every
   * season, which is the whole point of the reconciliation of document 4 §5 —
   * so whoever builds a write has to have thought about it once.
   */
  identityKey: string
  name: string
  team: string
  roleClassic: 'P' | 'D' | 'C' | 'A'
  rolesMantra: string[]
  qtClassicInitial: number | null
  qtClassicCurrent: number | null
  qtMantraInitial: number | null
  qtMantraCurrent: number | null
  fvmClassic: number | null
  fvmMantra: number | null
  fullName?: string | null
  birthDate?: string | null
  birthYear?: number | null
  penaltyTaker?: boolean
  penaltyTakerSource?: 'derived' | 'manual' | null
  externalIds?: { fbref?: string; apiFootball?: number }
}

/**
 * One season of history for one identity.
 *
 * The four FBref columns are optional because a listone spreadsheet has none of
 * them: absent means "this source cannot say", and it is written as null.
 */
export type SeasonStatWrite = {
  identityKey: string
  seasonId: string
  team: string
  roleClassic: string
  matchesRated: number
  avgVote: number | null
  fantaAvg: number | null
  goals: number
  goalsConceded: number
  assists: number
  penaltiesTaken: number
  penaltiesScored: number
  penaltiesMissed: number
  penaltiesSaved: number
  yellowCards: number
  redCards: number
  ownGoals: number
  matchesPlayed?: number | null
  starts?: number | null
  minutes?: number | null
  cleanSheets?: number | null
}

export type SeasonWrite = {
  seasonId: string
  label: string
  source: 'github' | 'xlsx' | 'xlsx-folder'
  datasetVersion: string
  hasFbref: boolean
  /**
   * How much of `player` this write speaks for, and the one field here that is a
   * decision rather than data.
   *
   * 'dataset' means every column plus the club codes and the external ids, so
   * they are all restated. 'listone' means the eleven columns a spreadsheet has,
   * and everything else is **left exactly as it was**: `full_name`, the birth
   * fields, the penalty flag, the club codes and `player_external_id` are absent
   * from that file, not empty in it. `listone-import.ts` says why in full at the
   * conflict branch of its own upsert, and the symptom is the reason it is worth
   * a field: erasing `full_name` shows up not as an empty column but as an
   * auction search that quietly stops finding `lauta`, and dropping the external
   * ids leaves a player with no way to ever learn he is injured again — document
   * 4 §7 hangs availability off them and forbids matching names at run time.
   *
   * Told apart here rather than guessed from `source`, because what changes is
   * not where a file came from but what is inside it.
   */
  detail: 'dataset' | 'listone'
  /** In the caller's own order: `serie_a_team.id` is handed out as they arrive. */
  teams: Array<{ name: string; code: string | null }>
  players: SeasonPlayerWrite[]
  /** Every season this write restates. What is not here is not touched. */
  stats: SeasonStatWrite[]
}

/**
 * The season row, the clubs, the players, the Mantra roles, the external ids,
 * the history and the search index — the whole write, in the caller's transaction.
 *
 * Extracted from `importDataset` rather than copied for the folder import: this
 * is the third program that installs a listone, and a third copy of these two
 * hundred lines would be a third place to fix the day one of them is wrong. The
 * `delete` of `player_season_stat` below is the reason it matters — it was
 * corrected once already, and a copy would not have inherited the correction.
 *
 * What it deliberately does **not** do is mark whoever left the listone. That is
 * the one thing the two callers do differently — one has the pre-image rows in
 * hand, the other has `listoneDiff.leaving` — and both need it after this
 * returns, not inside it.
 *
 * `refuseIfFrozen` is not here either: invariant 17 belongs to whoever opened the
 * transaction, and it has to be the first statement in it.
 */
export function writeSeason(
  tx: Tx,
  write: SeasonWrite,
  /** Shared with the caller's own writes, so one import stamps one instant. */
  now: number,
  /** Where the write changes gear, for the caller that draws a progress bar. */
  progress?: { players: () => void; search: () => void },
): void {
  const complete = write.detail === 'dataset'

  const seasonColumns = {
    label: write.label,
    datasetVersion: write.datasetVersion,
    source: write.source,
    hasFbref: write.hasFbref ? 1 : 0,
    importedAt: now,
  }

  tx.insert(season)
    .values({ id: write.seasonId, ...seasonColumns })
    .onConflictDoUpdate({ target: season.id, set: seasonColumns })
    .run()

  for (const team of write.teams) {
    const values = { seasonId: write.seasonId, name: team.name, code: team.code }
    // A listone names its clubs and nothing else about them, so a club that
    // already has a code keeps it: overwriting with the null this source has
    // would strip the codes a dataset import had put there.
    if (complete) {
      tx.insert(serieATeam)
        .values(values)
        .onConflictDoUpdate({
          target: [serieATeam.seasonId, serieATeam.name],
          set: { code: team.code },
        })
        .run()
    } else {
      tx.insert(serieATeam)
        .values(values)
        .onConflictDoNothing({ target: [serieATeam.seasonId, serieATeam.name] })
        .run()
    }
  }

  const teamId = new Map(
    tx
      .select({ id: serieATeam.id, name: serieATeam.name })
      .from(serieATeam)
      .where(eq(serieATeam.seasonId, write.seasonId))
      .all()
      .map((t) => [t.name, t.id]),
  )

  progress?.players()

  for (const p of write.players) {
    const carried = {
      seasonId: write.seasonId,
      sourceId: p.sourceId,
      identityKey: p.identityKey,
      name: p.name,
      nameNormalized: normalizeName(p.name),
      serieATeamId: teamId.get(p.team) as number,
      roleClassic: p.roleClassic,
      qtClassicInitial: p.qtClassicInitial,
      qtClassicCurrent: p.qtClassicCurrent,
      qtMantraInitial: p.qtMantraInitial,
      qtMantraCurrent: p.qtMantraCurrent,
      fvmClassic: p.fvmClassic,
      fvmMantra: p.fvmMantra,
      // Back in the listone: the mark goes away, and it must, or a returning
      // player would stay struck through for the rest of the season.
      delistedAt: null,
    }

    // Listed and not spread: what a partial write leaves out of `set` is exactly
    // what it must not erase, so the two shapes are written out where they can
    // be read side by side.
    const columns = complete
      ? {
          ...carried,
          fullName: p.fullName ?? null,
          birthDate: p.birthDate ?? null,
          birthYear: p.birthYear ?? null,
          penaltyTaker: p.penaltyTaker ? 1 : 0,
          penaltyTakerSource: p.penaltyTakerSource ?? null,
        }
      : carried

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
  }

  const idBySourceId = new Map(
    tx
      .select({ id: player.id, sourceId: player.sourceId })
      .from(player)
      .where(eq(player.seasonId, write.seasonId))
      .all()
      .map((p) => [p.sourceId, p.id]),
  )

  // Mantra roles and external ids are rewritten rather than merged: they belong
  // to the listone, and a role dropped between two versions has to disappear
  // instead of lingering.
  //
  // Scoped to the players this write carries, and **not** to the season: a
  // delisted player is not among them, so a season-wide delete would strip him
  // and nothing would put anything back. He would sit in someone's squad with no
  // Mantra role at all, and — since document 4 §7 hangs availability off
  // `player_external_id` and forbids matching names at run time — with no way to
  // ever learn he is injured again.
  //
  // The external ids only when this write can put them back: a listone
  // spreadsheet has none, so deleting them there would do exactly the damage the
  // paragraph above describes, to every player at once.
  const incomingIds = write.players.map((p) => idBySourceId.get(p.sourceId) as number)
  for (const batch of chunked(incomingIds)) {
    tx.delete(playerMantraRole).where(inArray(playerMantraRole.playerId, batch)).run()
    if (complete) {
      tx.delete(playerExternalId).where(inArray(playerExternalId.playerId, batch)).run()
    }
  }

  for (const p of write.players) {
    const id = idBySourceId.get(p.sourceId) as number

    p.rolesMantra.forEach((role, position) => {
      tx.insert(playerMantraRole)
        .values({ playerId: id, roleCode: role, position })
        .run()
    })

    if (p.externalIds?.fbref !== undefined) {
      tx.insert(playerExternalId)
        .values({ playerId: id, source: 'fbref', externalId: p.externalIds.fbref })
        .run()
    }
    if (p.externalIds?.apiFootball !== undefined) {
      tx.insert(playerExternalId)
        .values({
          playerId: id,
          source: 'apiFootball',
          externalId: String(p.externalIds.apiFootball),
        })
        .run()
    }
  }

  // "Le statistiche si sostituiscono per intero" — scoped to the identities this
  // write carries, and not to the whole table. `player_season_stat` has no
  // foreign key on `season_id` by design and holds rows for seasons that have no
  // listone; wiping it would let importing one season empty another one's
  // history, with nothing to notice.
  //
  // The other end of that choice, said out loud: a season this write does not
  // carry is never touched, whether or not the player it names is in it at all.
  // Nothing deletes it, and no later import can reach it unless that import
  // carries the same season. That is deliberate — it is what leaves a bought
  // player his history after he drops out of the listone.
  //
  // Scoped to the seasons this write covers, and not to the player alone.
  //
  // With the compiled dataset the two are the same set: it carries every season
  // of every player it names, so wiping the player and rewriting him whole is
  // exactly wiping each of his seasons. With a write that carries ONE season —
  // which is what the folder import produces, and what "next year just import
  // 2027-28" means — deleting by key alone would drop the four seasons the new
  // write says nothing about, in the same transaction, with a report that
  // declares success because it wrote every row it had.
  //
  // The pipeline cannot produce a partial file, so no test of the old path would
  // ever have caught this.
  //
  // Both conditions, and what they make is a **product**: every season this
  // write covers, for every identity it names. That is wider than the set of
  // (identity, season) pairs about to be rewritten, and the difference is
  // reachable — an identity this write names, but says nothing about for one of
  // the seasons it covers, loses the row it had there. So this is not "only what
  // is about to be restated", and the table does not only ever grow.
  //
  // Measured on the two real folders rather than left as a worry: importing
  // `fanta-help-dati` writes 227 rows for 2023-24, and importing
  // `tools/dataset/input` on top of it clears 219 of them and rewrites all 219 —
  // nothing lost. The other 8 belong to identities the second listone does not
  // name at all, and are never touched, which is the half that does hold in
  // every case.
  const statSeasons = [...new Set(write.stats.map((s) => s.seasonId))]
  const statKeys = [...new Set(write.stats.map((s) => s.identityKey))]
  for (const batch of chunked(statKeys)) {
    tx.delete(playerSeasonStat)
      .where(
        and(
          inArray(playerSeasonStat.identityKey, batch),
          inArray(playerSeasonStat.seasonId, statSeasons),
        ),
      )
      .run()
  }

  for (const s of write.stats) {
    tx.insert(playerSeasonStat)
      .values({
        identityKey: s.identityKey,
        seasonId: s.seasonId,
        teamName: s.team,
        roleClassic: s.roleClassic,
        matchesRated: s.matchesRated,
        avgVote: s.avgVote,
        fantaAvg: s.fantaAvg,
        goals: s.goals,
        goalsConceded: s.goalsConceded,
        assists: s.assists,
        penaltiesTaken: s.penaltiesTaken,
        penaltiesScored: s.penaltiesScored,
        penaltiesMissed: s.penaltiesMissed,
        penaltiesSaved: s.penaltiesSaved,
        yellowCards: s.yellowCards,
        redCards: s.redCards,
        ownGoals: s.ownGoals,
        // Absent, not empty: a listone spreadsheet has no FBref column at all.
        matchesPlayed: s.matchesPlayed ?? null,
        starts: s.starts ?? null,
        minutes: s.minutes ?? null,
        cleanSheets: s.cleanSheets ?? null,
      })
      .run()
  }

  progress?.search()

  // `player_fts` is contentless, so there is nothing to update in place and no
  // trigger keeping it in step: document 1 §4 rebuilds it at import, which is
  // the only moment reference data changes. 'delete-all' is the command an
  // external-content table understands; a plain DELETE would leave the index
  // pointing at rowids that no longer mean anything.
  tx.run(sql`insert into player_fts(player_fts) values('delete-all')`)

  const everyPlayer = tx
    .select({
      id: player.id,
      name: player.name,
      teamName: serieATeam.name,
    })
    .from(player)
    .innerJoin(serieATeam, eq(player.serieATeamId, serieATeam.id))
    .all()

  for (const row of everyPlayer) {
    tx.run(
      sql`insert into player_fts(rowid, name, team_name) values (${row.id}, ${row.name}, ${row.teamName})`,
    )
  }
}

export async function importDataset(
  input: { dir: string; seasonId?: string; force?: boolean },
  ctx: ImportContext,
): Promise<ImportReport> {
  const { db } = ctx
  const step = (done: number, label: string): void => ctx.emit?.({ done, total: STEPS, label })

  step(1, 'Lettura del manifest')
  const manifest = readManifest(input.dir)

  const wanted = input.seasonId
  const entrySeason = wanted
    ? manifest.seasons.find((s) => s.seasonId === wanted)
    : // Newest last: the manifest is written sorted by seasonId.
      manifest.seasons[manifest.seasons.length - 1]
  if (!entrySeason) raise('DATASET_SEASON_MISSING', { seasonId: wanted ?? '—' })

  const entry = entrySeason.versions.find((v) => v.version === entrySeason.latest)
  if (!entry) {
    raise('DATASET_VERSION_MISSING', {
      seasonId: entrySeason.seasonId,
      version: entrySeason.latest,
    })
  }

  // Here and not before the manifest: the season to protect is the one about
  // to be installed, and until the manifest is read there is no way to know
  // which one that is. The original intent survives — this still refuses well
  // before the backup.
  refuseIfFrozen(db, entrySeason.seasonId)

  // Step 2: compare `latest` with what is installed for that season.
  const installed = db
    .select({ version: season.datasetVersion })
    .from(season)
    .where(eq(season.id, entrySeason.seasonId))
    .get()

  // `force` only turns off this comparison: `refuseIfFrozen` above and the
  // backup below still run, so a forced re-import is neither unguarded nor
  // unrecoverable.
  if (installed?.version === entry.version && input.force !== true) {
    // Straight to the end: a progress bar wired to this topic would otherwise sit
    // at 1 of 5 forever on what is, most days, the only outcome.
    step(STEPS, 'Già aggiornato')
    return {
      seasonId: entrySeason.seasonId,
      version: entry.version,
      upToDate: true,
      added: 0,
      updated: 0,
      delisted: 0,
      restored: 0,
      teams: 0,
      stats: 0,
      backup: null,
      hasFbref: entry.hasFbref,
      hasExternalIds: entry.hasExternalIds,
    }
  }

  step(2, 'Verifica del file')
  const data = readVerified(input.dir, entry)

  // A manifest that disagrees with the file it points at is not a mismatch to
  // paper over: one of the two is stale, and guessing which would import a
  // season under another season's name.
  if (data.seasonId !== entrySeason.seasonId || data.version !== entry.version) {
    raise('DATASET_INVALID')
  }

  const teamsByName = new Map(data.serieATeams.map((t) => [t.name, t]))
  for (const p of data.players) {
    if (!teamsByName.has(p.team)) raise('DATASET_INVALID')
  }

  step(3, 'Backup del database')
  const backup = await ctx.backup()

  const now = Date.now()
  let added = 0
  let updated = 0
  let delisted = 0
  let restored = 0

  db.transaction((tx) => {
    // The one that counts: this reading and the writes below cannot be separated
    // by anything, so an auction started while the backup was being taken is seen.
    refuseIfFrozen(tx, entrySeason.seasonId)

    // Read before writing: after the upserts every incoming player is present and
    // undelisted, so who *was* here is no longer answerable from the table.
    const before = tx
      .select({
        sourceId: player.sourceId,
        id: player.id,
        name: player.name,
        delistedAt: player.delistedAt,
      })
      .from(player)
      .where(eq(player.seasonId, data.seasonId))
      .all()

    // The same numbers `listone-import.ts` shows in its preview and writes
    // for the XLSX route, from the same function: two counts written in two
    // places drift apart the day only one of them changes — the docblock on
    // `listoneDiff` says as much.
    const diff = listoneDiff(before, data.players)
    added = diff.added
    updated = diff.updated
    restored = diff.restored
    delisted = diff.delisted

    writeSeason(
      tx,
      {
        seasonId: data.seasonId,
        label: entrySeason.label,
        datasetVersion: data.version,
        // 'github' is the pipeline's own format, not the place the file sat: a
        // `.json.gz` in the dataset format came from the pipeline whether it
        // arrived over the network or from a folder. 'xlsx' belongs to T8, which
        // imports one listone spreadsheet, and 'xlsx-folder' to the folder route.
        source: 'github',
        hasFbref: data.hasFbref,
        detail: 'dataset',
        teams: data.serieATeams,
        players: data.players,
        stats: data.stats,
      },
      now,
      {
        players: () => step(4, 'Giocatori e statistiche'),
        search: () => step(5, 'Ricostruzione della ricerca'),
      },
    )

    // Invariant 10, and outside `writeSeason` because the two callers know who
    // left in two different ways. Nothing is deleted here, and nothing may be:
    // purchases, targets and plans point at these rows, and a player sold abroad
    // in September has to stay in the squad of whoever bought him in August.
    //
    // Only the write happens here — the count above already is this same set,
    // computed by `listoneDiff`. The guard against re-stamping someone already
    // marked stays, because that one protects the column, not the number.
    const incoming = new Set(data.players.map((p) => p.sourceId))
    for (const p of before) {
      if (incoming.has(p.sourceId) || p.delistedAt !== null) continue
      tx.update(player).set({ delistedAt: now }).where(eq(player.id, p.id)).run()
    }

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
  })

  return {
    seasonId: data.seasonId,
    version: data.version,
    upToDate: false,
    added,
    updated,
    delisted,
    restored,
    teams: data.serieATeams.length,
    stats: data.stats.length,
    backup,
    hasFbref: data.hasFbref,
    hasExternalIds: data.hasExternalIds,
  }
}
