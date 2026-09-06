import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import type { Output } from '@shared/contracts'
import { listoneDiff, normalizeName } from '@shared/domain'
import { appError, type AppError } from '@shared/errors'
import { scanFolder, type FolderFile } from '@shared/folder'
import {
  collectRows,
  LISTONE_MARKERS,
  MAX_LEAVING_SHOWN,
  MAX_REJECTED_ROWS,
  quotazione,
  QUOTAZIONI_COLUMNS,
  statistica,
  STATISTICHE_COLUMNS,
  type Quotazione,
  type Statistica,
} from '@shared/listone'
import { findSheet, type CellValue } from '@shared/sheet'
import type { Db } from '../db/client'
import { player } from '../db/schema'
import { frozenBy } from './dataset-import'

export type FolderPreview = Output<'folder.preview'>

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
  const scan = scanFolder(ctx.listDir(dir))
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

/**
 * Says what the folder would do, and writes nothing.
 *
 * Never raises. Every refusal — a file that will not open, columns that do not
 * match, a folder with no listone at all — travels as data in `refusal`, per
 * document 4 §6. The no-listone case is the odd one of the three: it is not
 * about any single entry in `files`, it is the only refusal this function
 * produces itself rather than reading off a file's `problem`.
 */
export async function previewFolder(
  input: { dir: string },
  ctx: FolderContext,
): Promise<FolderPreview> {
  const { scan, read } = await readFolder(input.dir, ctx)

  const current = scan.current
  const listone = read.find((r) => r.entry.kind === 'quotazioni' && r.entry.seasonId === current)
  const arriving = listone?.quotazioni ?? []

  // Statistics count only for rows whose Id is in the current listone: a row
  // whose Id is not there is either one of the three past seasons in full, or a
  // player this year's listone no longer carries — either way, history for an
  // Id nobody can buy today is history nobody reads. Measured on the real
  // folder: 1413 rows kept out of 2599 read, 1186 dropped for this reason.
  const inListone = new Set(arriving.map((q) => q.sourceId))
  const statRows = read
    .filter((r) => r.entry.kind === 'statistiche')
    .flatMap((r) => r.statistiche.map((s) => ({ ...s, seasonId: r.entry.seasonId })))
    .filter((s) => inListone.has(s.sourceId))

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
    withHistory: withHistoryIds.size,
    withoutHistory: arriving.length - withHistoryIds.size,
    renamedSuspects,
    // Same shape `listonePreview` builds per season, and the same truncation:
    // `leaving` is readonly on `ListoneDiff`, and slicing it — even to its own
    // length when under MAX_LEAVING_SHOWN — is what turns it back into the
    // plain array the contract's shape wants.
    diff:
      full === null
        ? null
        : {
            added: full.added,
            updated: full.updated,
            delisted: full.delisted,
            restored: full.restored,
            leaving: full.leaving.slice(0, MAX_LEAVING_SHOWN),
          },
    locked: busy === null ? null : appError('DATASET_LOCKED', busy),
    refusal: current === null ? appError('FOLDER_NO_LISTONE') : (listone?.problem ?? null),
  }
}
