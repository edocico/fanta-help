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
    const problem =
      outcome.missing.length > 0
        ? appError('XLSX_MISSING_COLUMNS', { columns: outcome.missing.join(', ') })
        : outcome.duplicates.length > 0
          ? appError('XLSX_DUPLICATE_IDS', { ids: outcome.duplicates.join(', ') })
          : outcome.rejected.length > MAX_REJECTED_ROWS
            ? appError('XLSX_TOO_MANY_BAD_ROWS', {
                n: outcome.rejected.length,
                total: found.sheet.rows.length,
              })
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
 * Never raises for a bad folder, with one exception: a folder with no listone in
 * it at all is not a folder whose contents can be shown — there is nothing to
 * show. Everything else travels as data, per document 4 §6.
 */
export async function previewFolder(
  input: { dir: string },
  ctx: FolderContext,
): Promise<FolderPreview> {
  const { scan, read } = await readFolder(input.dir, ctx)

  const current = scan.current
  const listone = read.find((r) => r.entry.kind === 'quotazioni' && r.entry.seasonId === current)
  const arriving = listone?.quotazioni ?? []

  // Statistics count only for players the listone names: the file carries the
  // `Ceduti` sheet too, and history for someone who is not buyable is history
  // nobody can read. Measured: 1151 rows dropped for this reason on the real
  // folder, against 1417 kept.
  const inListone = new Set(arriving.map((q) => q.sourceId))
  const statRows = read
    .filter((r) => r.entry.kind === 'statistiche')
    .flatMap((r) => r.statistiche.map((s) => ({ ...s, seasonId: r.entry.seasonId })))
    .filter((s) => inListone.has(s.sourceId))

  const conStorico = new Set(
    statRows.filter((s) => s.seasonId !== current).map((s) => s.sourceId),
  )

  // Names normalised the same way the search does, so an accent or a
  // capital does not read as a different person: measured on the real
  // folder, 24 of 882 joins differ only in spelling.
  const nomiPassati = new Set(
    read
      .filter((r) => r.entry.kind === 'statistiche' && r.entry.seasonId !== current)
      .flatMap((r) => r.statistiche)
      .filter((s) => !inListone.has(s.sourceId))
      .map((s) => normalizeName(s.name)),
  )
  const renamedSuspects = arriving.filter(
    (q) => !conStorico.has(q.sourceId) && nomiPassati.has(normalizeName(q.name)),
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
    withHistory: conStorico.size,
    withoutHistory: arriving.length - conStorico.size,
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
