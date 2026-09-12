import { join } from 'node:path'
import { and, eq, isNotNull, or } from 'drizzle-orm'
import type { Output } from '@shared/contracts'
import { listoneDiff, normalizeName } from '@shared/domain'
import { appError, DomainError, raise, type AppError } from '@shared/errors'
import { scanFolder, type FolderFile } from '@shared/folder'
import {
  collectRows,
  LISTONE_MARKERS,
  MAX_NAMES_SHOWN,
  MAX_REJECTED_ROWS,
  quotazione,
  QUOTAZIONI_COLUMNS,
  seasonLabel,
  statistica,
  STATISTICHE_COLUMNS,
  type Quotazione,
  type Statistica,
} from '@shared/listone'
import { findSheet, type CellValue } from '@shared/sheet'
import type { Db } from '../db/client'
import { player, playerSeasonStat, season } from '../db/schema'
import { frozenBy, refuseIfFrozen, writeSeason } from './dataset-import'

export type FolderPreview = Output<'folder.preview'>
export type FolderReport = Output<'folder.import'>

export type FolderContext = {
  db: Db
  /** Injected: opening a workbook needs exceljs, which handlers.ts must not import. */
  readGrid: (file: string) => Promise<CellValue[][]>
  /** Injected: the service names files, it does not list directories itself. */
  listDir: (dir: string) => string[]
  backup: () => Promise<string>
}

/** One file, read and validated, or the reason it could not be. */
type ReadFile = {
  entry: FolderFile
  quotazioni: Quotazione[]
  statistiche: Statistica[]
  rows: number | null
  problem: AppError | null
}

/**
 * Reads every listone in the folder. Shared by the preview and the import, so
 * the numbers shown before and the rows written after cannot come apart — the
 * same reason `listoneDiff` exists.
 */
export async function readFolder(
  dir: string,
  ctx: FolderContext,
): Promise<{
  scan: ReturnType<typeof scanFolder>
  read: ReadFile[]
}> {
  // `listDir` is `readdirSync`, and a directory that has gone throws a bare
  // ENOENT — which `toResult` turns into UNKNOWN, replacing a sentence that says
  // what to do with «Qualcosa non ha funzionato». The two sibling routes both
  // name what they could not read (`DATASET_MANIFEST_UNREADABLE`,
  // `XLSX_UNREADABLE`); this one had nothing of its own. Caught here rather than
  // in each caller because the import reads the directory twice, once on each
  // side of the backup, and the window is open for both.
  let names: string[]
  try {
    names = ctx.listDir(dir)
  } catch {
    raise('FOLDER_UNREADABLE')
  }

  const scan = scanFolder(names)
  const read: ReadFile[] = []

  for (const entry of scan.files) {
    const empty = { entry, quotazioni: [], statistiche: [], rows: null }
    let grid: CellValue[][]
    try {
      grid = await ctx.readGrid(join(dir, entry.file))
    } catch {
      read.push({ ...empty, problem: appError('XLSX_UNREADABLE') })
      continue
    }

    const found = findSheet(grid, LISTONE_MARKERS)
    if (!found.found) {
      read.push({
        ...empty,
        problem:
          found.reason === 'duplicate-column'
            ? appError('XLSX_DUPLICATE_COLUMN', { column: found.column })
            : appError('XLSX_NO_HEADER', { columns: LISTONE_MARKERS.join(', ') }),
      })
      continue
    }

    const outcome =
      entry.kind === 'quotazioni'
        ? collectRows(found.sheet, quotazione, QUOTAZIONI_COLUMNS)
        : collectRows(found.sheet, statistica, STATISTICHE_COLUMNS)

    // The name proposed a kind and the columns decide it. Getting the two files
    // the wrong way round is the likeliest mistake there is — they sit in the
    // same download folder — and `XLSX_MISSING_COLUMNS` already says so.
    //
    // Same order `listone-import.ts` checks in, so a file with two problems at
    // once cannot name a different cause depending on which of the two callers
    // read it. `XLSX_NO_ROWS` applies only to a quotazioni file: zero rows there
    // means a season with nobody to buy, which is exactly the empty-database
    // case that file already refuses. Zero rows in a statistiche file is not the
    // same kind of wrong — it only means this file contributes no history, and
    // `statRows`/`withHistory` already say that honestly without a refusal.
    const problem =
      outcome.missing.length > 0
        ? appError('XLSX_MISSING_COLUMNS', { columns: outcome.missing.join(', ') })
        : entry.kind === 'quotazioni' && outcome.rows.length === 0
          ? appError('XLSX_NO_ROWS')
          : outcome.rejected.length > MAX_REJECTED_ROWS
            ? appError('XLSX_TOO_MANY_BAD_ROWS', {
                n: outcome.rejected.length,
                total: found.sheet.rows.length,
              })
            : outcome.duplicates.length > 0
              ? appError('XLSX_DUPLICATE_IDS', { ids: outcome.duplicates.join(', ') })
              : null

    read.push({
      entry,
      quotazioni:
        entry.kind === 'quotazioni' && problem === null ? (outcome.rows as Quotazione[]) : [],
      statistiche:
        entry.kind === 'statistiche' && problem === null ? (outcome.rows as Statistica[]) : [],
      rows: problem === null ? outcome.rows.length : null,
      problem,
    })
  }

  return { scan, read }
}

/** A history row with the two things `player_season_stat` is keyed by. */
type StatRow = Statistica & { seasonId: string; identityKey: string }

/**
 * The history the folder contributes, for the players the current listone has.
 *
 * A row whose Id is not in that listone is either one of the past seasons in
 * full, or a player this year's listone no longer carries — either way, history
 * for an Id nobody can buy today is history nobody reads. Measured on the user's
 * folder, `fanta-help-dati`: 1413 rows kept out of 2599 read, 1186 dropped for
 * this reason. The folder is named because there are two: `tools/dataset/input`
 * holds the same eight file names with two different files in it, and answers
 * 1417 kept out of 2568, 1151 dropped. See CLAUDE.md.
 *
 * Shared by the preview and the import for the same reason `readFolder` is: a
 * count shown beforehand and a set of rows written afterwards that were worked
 * out in two places drift apart the day only one of them changes.
 */
function collectStats(read: ReadFile[], inListone: ReadonlySet<number>): StatRow[] {
  const rows = read
    .filter((r) => r.entry.kind === 'statistiche')
    .flatMap((r) =>
      // `statistiche` is empty when the file had a problem, so a skipped file
      // contributes nothing here without needing to be filtered out again.
      r.statistiche.map((s) => ({
        ...s,
        seasonId: r.entry.seasonId,
        identityKey: `fc-${s.sourceId}`,
      })),
    )
    .filter((s) => inListone.has(s.sourceId))

  // `player_season_stat` is UNIQUE (identity_key, season_id), and a downloads
  // folder reaches two files for one season more easily than it sounds:
  // `Statistiche_…_2026_27 (1).xlsx` is a second statistiche file to
  // `scanFolder`, which decides by name and has no reason to refuse it —
  // measured, four such names all land in `files` with nothing in `ignored`.
  // Left in, the second row would break the constraint from inside the import's
  // transaction and reach the renderer as UNKNOWN, after a preview that had
  // declared the folder fine. CLAUDE.md: if a table has a UNIQUE, the schema
  // that feeds it must have it too.
  //
  // The first one wins. Which copy of a season is kept is arbitrary — they are
  // the same download twice; that the choice is made here and not by SQLite is
  // not.
  const seen = new Set<string>()
  return rows.filter((s) => {
    const key = `${s.identityKey}\u0000${s.seasonId}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Says what the folder would do, and writes nothing.
 *
 * Every refusal ABOUT the folder — a file that will not open, columns that do
 * not match, a folder with no listone at all — travels as data in `refusal`, per
 * document 4 §6, because each of them still has a folder to describe around it.
 * The no-listone case is the odd one of the three: it is not about any single
 * entry in `files`, it is the only refusal this function produces itself rather
 * than reading off a file's `problem`.
 *
 * The one thing it raises is `FOLDER_UNREADABLE`, from `readFolder`: a directory
 * that cannot be listed leaves nothing to put a panel around. `FolderFlow`
 * clears the old panel before this call and renders the message under the
 * picker, which is the branch it keeps for exactly this — an error with no panel
 * to sit beside.
 */
export async function previewFolder(
  input: { dir: string },
  ctx: FolderContext,
): Promise<FolderPreview> {
  const { scan, read } = await readFolder(input.dir, ctx)

  const current = scan.current
  const listone = read.find((r) => r.entry.kind === 'quotazioni' && r.entry.seasonId === current)
  const arriving = listone?.quotazioni ?? []

  // The same rows the import will write, from the same function.
  const inListone = new Set(arriving.map((q) => q.sourceId))
  const statRows = collectStats(read, inListone)

  const withHistoryIds = new Set(
    statRows.filter((s) => s.seasonId !== current).map((s) => s.sourceId),
  )

  // Names normalised the same way the search does, so an accent or a capital
  // difference does not read as a different person.
  const pastNames = new Set(
    read
      .filter((r) => r.entry.kind === 'statistiche' && r.entry.seasonId !== current)
      .flatMap((r) => r.statistiche)
      .filter((s) => !inListone.has(s.sourceId))
      .map((s) => normalizeName(s.name)),
  )
  const renamedSuspects = arriving.filter(
    (q) => !withHistoryIds.has(q.sourceId) && pastNames.has(normalizeName(q.name)),
  ).length

  const known =
    current === null
      ? []
      : ctx.db
          .select({
            sourceId: player.sourceId,
            name: player.name,
            delistedAt: player.delistedAt,
          })
          .from(player)
          .where(eq(player.seasonId, current))
          .all()

  // What this import would take away without being asked, counted so the screen
  // can say it.
  //
  // Two mechanisms, one effect on the reader. `writeSeason` deletes and rewrites
  // every (identity, season) pair this folder covers, and a Fantacalcio.it sheet
  // has no FBref column to put back, so the four columns of those rows come back
  // null. And it writes `has_fbref` false on the season it installs, which
  // `player.list` hands to `PlayersView` as the OUTER gate of the whole
  // stats-season selector: the rows of a season this folder does not carry keep
  // their numbers in the table and stop being drawn beside them.
  //
  // One number and not two, because the two halves differ only inside the table.
  // Measured rather than reasoned: `fanta-help-dati` installed, minutes seeded
  // on 2025-26 and 2026-27, then a folder holding the 2026-27 pair alone —
  // 531 rows rewritten empty, 362 left whole that nothing draws any more, 893
  // gone from the screen. The old count filtered to the seasons being rewritten
  // and announced the 531. Nothing the reader could do differs between the two
  // halves — a compiled dataset import is what puts both back, and that is what
  // the sentence beside this number already says — and from every screen in this
  // app a nulled row and a hidden one look the same, since `season.has_fbref` is
  // the only door those four columns come through.
  //
  // Keyed off the flag and not off `statSeasons`, which is where the difference
  // shows: a folder holding a listone and no statistiche file rewrites nothing
  // at all, and still blanks the columns. Measured on the same database with
  // only `Quotazioni_…_2026_27.xlsx` in the folder: `statSeasons` empty, not one
  // row rewritten, 1413 left whole and unreadable — where the count that
  // short-circuited on an empty `statSeasons` answered 0.
  //
  // The identities are the ones the Players view of this season will hold after
  // the write: the arriving listone, plus whoever is in it already, because
  // invariant 10 marks a leaver and never removes him. Not the identities this
  // folder's statistiche happen to name — a listone player whose history the
  // folder says nothing about is precisely the row that survives and goes dark.
  //
  // Zero on this database today, because the optional FBref stage of the
  // pipeline has never run and no row carries any. That is why it is a count and
  // not a standing sentence: the warning appears the day it is true.
  //
  // `statSeasons` is sorted because it is also what the answer carries: the
  // order means nothing to a query and something to the screen and the report.
  const statSeasons = [...new Set(statRows.map((s) => s.seasonId))].sort()
  const onScreen = new Set([
    ...known.map((k) => `fc-${k.sourceId}`),
    ...arriving.map((q) => `fc-${q.sourceId}`),
  ])
  const fbrefLost =
    current === null
      ? 0
      : ctx.db
          .select({ identityKey: playerSeasonStat.identityKey })
          .from(playerSeasonStat)
          // Any of the four, not `minutes` alone: `clean_sheets` is a
          // goalkeeper's column and the day a stage fills one and not the
          // others, a count that watched one column would say nothing was lost
          // while a screen went blank.
          .where(
            or(
              isNotNull(playerSeasonStat.matchesPlayed),
              isNotNull(playerSeasonStat.starts),
              isNotNull(playerSeasonStat.minutes),
              isNotNull(playerSeasonStat.cleanSheets),
            ),
          )
          .all()
          .filter((r) => onScreen.has(r.identityKey)).length

  const full = known.length === 0 || arriving.length === 0 ? null : listoneDiff(known, arriving)
  const busy = current === null ? null : frozenBy(ctx.db, current)

  return {
    dir: input.dir,
    files: read.map((r) => ({
      file: r.entry.file,
      kind: r.entry.kind,
      seasonId: r.entry.seasonId,
      rows: r.rows,
      problem: r.problem,
    })),
    ignored: scan.ignored,
    current,
    seasons: scan.seasons,
    players: arriving.length,
    statRows: statRows.length,
    // The seasons the rows themselves cover, by the same rule the report builds
    // its `seasons` with — not the seasons of the FILES, which is what the screen
    // used to derive on its own. A statistiche file that opens and contributes
    // nothing named a season in the preview that the report would then not name,
    // with `skipped` empty and nothing to explain the difference.
    statSeasons,
    withHistory: withHistoryIds.size,
    withoutHistory: arriving.length - withHistoryIds.size,
    renamedSuspects,
    fbrefLost,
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
    locked: busy === null ? null : appError('DATASET_LOCKED', busy),
    refusal: current === null ? appError('FOLDER_NO_LISTONE') : (listone?.problem ?? null),
  }
}

/**
 * Installs the folder: the newest season that has a listone, with every season
 * of history the folder carries beside it.
 *
 * The write itself is `writeSeason`, the same function `importDataset` calls.
 * This is the third program that installs a listone and it does not own a third
 * copy of that block — least of all the `delete` of `player_season_stat`, which
 * is scoped to (identity, season) precisely so that a folder carrying one season
 * cannot wipe the other three.
 */
export async function importFolder(
  input: { dir: string },
  ctx: FolderContext,
): Promise<FolderReport> {
  // Read twice on purpose, and for the reason document 1 §5 gives: between the
  // read and the write there is an `await` on the backup, `ipcMain.handle` does
  // not serialise invokes, and a guard separated from the write it protects by a
  // wait protects the past.
  //
  // Everything this read can already answer is refused HERE, before the backup:
  // refusing after having copied the database aside would be rude for no reason,
  // which is the same sentence `dataset-import.ts` writes over `frozenBy` and
  // the same thing `listone-import.ts` does. That covers all three refusals this
  // function can raise, so an import that cannot start no longer leaves a backup
  // file behind — and it is also what earns this first read its keep: it opens
  // and parses every workbook in the folder, and until the listone check moved
  // up here it threw all of that away to keep one field of `scan`.
  const first = await readFolder(input.dir, ctx)
  if (first.scan.current === null) raise('FOLDER_NO_LISTONE')
  refuseIfFrozen(ctx.db, first.scan.current)

  const firstListone = first.read.find(
    (r) => r.entry.kind === 'quotazioni' && r.entry.seasonId === first.scan.current,
  )
  if (firstListone?.problem) throw new DomainError(firstListone.problem)

  const backup = await ctx.backup()

  // Read again rather than reused, and every check above is made again below:
  // the files are on disk, the backup took time, and what the first read found
  // is a statement about the past by now. The pass above is in addition to this
  // one, never in place of it — it only decides whether to bother.
  const { scan, read } = await readFolder(input.dir, ctx)
  const current = scan.current
  if (current === null) raise('FOLDER_NO_LISTONE')

  const listone = read.find((r) => r.entry.kind === 'quotazioni' && r.entry.seasonId === current)
  // `current` is by construction the newest season that HAS a quotazioni file,
  // so this only happens if the folder changed between the two reads.
  if (listone === undefined) raise('FOLDER_NO_LISTONE')

  // A broken quotazioni file stops everything: it is the season being installed.
  // Asked again after the backup, because the file could have been replaced
  // while it was being taken; the pass before the backup is what keeps the usual
  // case from copying the database first.
  //
  // Thrown as a DomainError carrying the AppError the preview already showed — a
  // plain Error would arrive at the renderer as UNKNOWN and replace a message
  // that names the missing column with "Qualcosa non ha funzionato".
  if (listone.problem) throw new DomainError(listone.problem)

  // A broken statistiche file does not. The pipeline can afford "clean or
  // nothing" because a person is watching the terminal; here the preview said
  // which file and what it costs, and the person said go ahead.
  const skipped = read
    .filter((r) => r.entry.kind === 'statistiche' && r.problem !== null)
    .map((r) => ({ file: r.entry.file, problem: r.problem as AppError }))

  const arriving = listone.quotazioni
  const inListone = new Set(arriving.map((q) => q.sourceId))
  const stats = collectStats(read, inListone)
  const withHistoryIds = new Set(
    stats.filter((s) => s.seasonId !== current).map((s) => s.sourceId),
  )

  const now = Date.now()

  const written = ctx.db.transaction((tx) => {
    // The second of the two, and the one that counts: this reading and the
    // writes below cannot be separated by anything, so an auction started while
    // the backup was being taken is seen.
    refuseIfFrozen(tx, current)

    // Read inside the transaction, not before the backup: the same await that
    // makes the invariant-17 check need repeating would let a season appear
    // between "does it exist" and "insert it", and the branch would pick wrong.
    const existing = tx.select().from(season).where(eq(season.id, current)).get()
    const label = existing?.label ?? seasonLabel(current)

    const known = tx
      .select({ sourceId: player.sourceId, name: player.name, delistedAt: player.delistedAt })
      .from(player)
      .where(eq(player.seasonId, current))
      .all()

    // The same function the preview called. Counted once, in one place: two
    // counts written in two places drift apart the day only one of them changes.
    const diff = listoneDiff(known, arriving)

    writeSeason(
      tx,
      {
        seasonId: current,
        label,
        source: 'xlsx-folder',
        // No manifest was involved, and saying 'v1' would claim otherwise — the
        // same reason `listone-import.ts` writes 'xlsx' in this column.
        datasetVersion: 'xlsx-folder',
        // A statistiche file has no FBref column in it, and this route replaces
        // the history of every season it carries: after it, the four FBref
        // columns of what it wrote are empty, and saying otherwise would have
        // the Data screen promise columns that are not there. This is the one
        // place the folder route parts company with `listone-import.ts`, which
        // leaves `has_fbref` alone — but that one does not touch the statistics
        // at all, so it has nothing to say about them.
        hasFbref: false,
        // Eleven columns per player and no club codes: `full_name`, the birth
        // fields, the penalty flag and the external ids are absent from these
        // files, not empty in them, and must survive the import untouched.
        detail: 'listone',
        // Sorted, so a club met for the first time gets its id in an order that
        // does not depend on how the directory happened to be listed.
        teams: [...new Set(arriving.map((q) => q.team))]
          .sort()
          .map((name) => ({ name, code: null })),
        players: arriving.map((q) => ({ ...q, identityKey: `fc-${q.sourceId}` })),
        stats,
      },
      now,
    )

    // Invariant 10, here and not in `writeSeason`: purchases, targets and plans
    // point at these rows, so whoever left the listone is marked and never
    // removed. `leaving` is already filtered to those not yet marked —
    // re-marking them would move an old fact's date to today.
    for (const gone of diff.leaving) {
      tx.update(player)
        .set({ delistedAt: now })
        .where(and(eq(player.seasonId, current), eq(player.sourceId, gone.sourceId)))
        .run()
    }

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

    return { diff, seasonCreated: existing === undefined, label }
  })

  return {
    seasonId: current,
    label: written.label,
    seasonCreated: written.seasonCreated,
    added: written.diff.added,
    updated: written.diff.updated,
    delisted: written.diff.delisted,
    restored: written.diff.restored,
    teams: new Set(arriving.map((q) => q.team)).size,
    // The seasons history was actually written for, not every season the folder
    // names: a statistiche file that could not be read leaves its season out of
    // this list, and `skipped` says which one and why. Naming it here anyway
    // would be a promise the rows do not keep.
    seasons: [...new Set(stats.map((s) => s.seasonId))].sort(),
    statRows: stats.length,
    withHistory: withHistoryIds.size,
    backup,
    skipped,
  }
}
