import { seasonFromFilename } from './listone'

/**
 * Which files in a folder are listoni, and which season each one is.
 *
 * Pure, and it decides from the NAME alone. That is a proposal, not a verdict:
 * a file called `Quotazioni_…` whose sheet turns out to be statistics is caught
 * downstream by `collectRows`, which reports the columns it could not find —
 * and `XLSX_MISSING_COLUMNS` already says the sentence that case needs, because
 * the two files sit in the same download folder and getting them the wrong way
 * round is the likeliest mistake there is.
 *
 * Deciding by content instead would mean opening every file in the folder
 * before saying anything, which is the one thing a preview should not do.
 */
export type FolderKind = 'quotazioni' | 'statistiche'

export type FolderFile = { file: string; kind: FolderKind; seasonId: string }

export type FolderScan = {
  files: FolderFile[]
  seasons: string[]
  /** The season that will be installed: the most recent one that has a listone. */
  current: string | null
  /** Named rather than dropped: a folder that looks wrong should say why. */
  ignored: string[]
}

/** `2026-27` sorts correctly as a string because it opens with the four-digit year. */
const byString = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

function kindOf(name: string): FolderKind | null {
  const lower = name.toLowerCase()
  if (!lower.endsWith('.xlsx')) return null
  if (lower.includes('quotazioni')) return 'quotazioni'
  if (lower.includes('statistiche')) return 'statistiche'
  return null
}

export function scanFolder(names: string[]): FolderScan {
  const files: FolderFile[] = []
  const ignored: string[] = []

  for (const file of names) {
    const kind = kindOf(file)
    const seasonId = seasonFromFilename(file)
    // Both, or neither: a `.xlsx` with no season in its name is as unusable as a
    // `.txt`, and `seasonFromFilename` already refuses a timestamp that looks
    // like one.
    if (kind !== null && seasonId !== null) files.push({ file, kind, seasonId })
    else ignored.push(file)
  }

  // Sorted, and never by `localeCompare`: the picker promises no order, and an
  // answer that depended on it would install a different season on the two
  // machines this project is developed on.
  //
  // Three keys and not two, because the first two tie: `Quotazioni_…_2026_27
  // (1).xlsx` beside `Quotazioni_…_2026_27.xlsx` is the same season and the same
  // kind, `sort` is stable, and what decided between them was the order
  // `readdirSync` happened to hand over. That pair is not hypothetical — it is
  // the case `folder-import.ts` names when it keeps the first row for each
  // player, and the one the screen writes «si installa il primo» about.
  files.sort(
    (a, b) =>
      byString(a.seasonId, b.seasonId) || byString(a.kind, b.kind) || byString(a.file, b.file),
  )
  ignored.sort(byString)

  const seasons = [...new Set(files.map((f) => f.seasonId))].sort(byString)
  const conListone = files.filter((f) => f.kind === 'quotazioni').map((f) => f.seasonId)

  return {
    files,
    seasons,
    current: conListone.length === 0 ? null : conListone.sort(byString)[conListone.length - 1],
    ignored,
  }
}
