import { describe, expect, it } from 'vitest'
import { collectRows, quotazione, QUOTAZIONI_COLUMNS, seasonFromFilename, statistica, STATISTICHE_COLUMNS } from './listone'
import type { Sheet } from './sheet'

/**
 * The season guess, and the one thing `collectRows` decides on its own.
 *
 * `seasonFromFilename` only ever proposes — document 4 §6 says the file "non lo
 * dice in modo affidabile", so the import always asks for confirmation. That is
 * exactly why a wrong guess is dangerous rather than harmless: it arrives
 * pre-filled in a dialog, and a confirmed wrong season files a whole listone
 * under a year that is not its own, with an auction's purchases hanging off it.
 */
describe('seasonFromFilename', () => {
  it.each([
    ['Quotazioni_Fantacalcio_Stagione_2026_27.xlsx', '2026-27'],
    ['Statistiche_Fantacalcio_Stagione_2023_24.xlsx', '2023-24'],
    ['listone 2025 26.xlsx', '2025-26'],
    ['listone-2024-25.xlsx', '2024-25'],
    // The century rolls over and the arithmetic has to roll with it.
    ['listone_1999_00.xlsx', '1999-00'],
  ])('reads %s as %s', (name, expected) => {
    expect(seasonFromFilename(name)).toBe(expected)
  })

  it.each([
    ['nothing that looks like a year', 'listone.xlsx'],
    // Two numbers next to each other are not a season.
    ['a pair that does not follow on', 'export_2026_31.xlsx'],
    // A timestamp is the likeliest false positive: it is all digits and it has
    // a four-digit year in front.
    ['an export timestamp', 'listone_20260901_12.xlsx'],
    ['a four-digit year alone', 'listone_2026.xlsx'],
  ])('refuses to guess from %s', (_label, name) => {
    expect(seasonFromFilename(name)).toBeNull()
  })
})

const sheet = (headers: string[], rows: Array<Record<string, unknown>>): Sheet => ({
  headers,
  headerRow: 3,
  rows: rows as Sheet['rows'],
})

const row = (id: number): Record<string, unknown> => ({
  id,
  r: 'A',
  rm: 'Pc',
  nome: `Tizio ${id}`,
  squadra: 'Inter',
  'qt.a': 20,
  'qt.i': 19,
  'qt.a m': 21,
  'qt.i m': 20,
  fvm: 80,
  'fvm m': 82,
})

describe('collectRows', () => {
  /**
   * With a column missing every row fails for the same reason. Parsing them
   * anyway would produce five hundred identical complaints and bury the one line
   * that says what is actually wrong with the file.
   */
  it('names the missing column and does not parse a single row', () => {
    const outcome = collectRows(
      sheet(QUOTAZIONI_COLUMNS.filter((c) => c !== 'FVM M'), [row(1)]),
      quotazione,
      QUOTAZIONI_COLUMNS,
    )
    expect(outcome.missing).toEqual(['FVM M'])
    expect(outcome.rejected).toEqual([])
    expect(outcome.rows).toEqual([])
  })

  it('numbers a rejected row the way the file numbers it', () => {
    const outcome = collectRows(
      sheet(QUOTAZIONI_COLUMNS, [row(1), { ...row(2), 'qt.a': 'non un numero' }]),
      quotazione,
      QUOTAZIONI_COLUMNS,
    )
    expect(outcome.rows).toHaveLength(1)
    // headerRow 3, so the second data row is line 5 of the file — not "row 2".
    expect(outcome.rejected[0]).toMatch(/^riga 5:/)
  })

  it('reports a repeated Id, which would break UNIQUE (season_id, source_id)', () => {
    const outcome = collectRows(
      sheet(QUOTAZIONI_COLUMNS, [row(7), row(7), row(9)]),
      quotazione,
      QUOTAZIONI_COLUMNS,
    )
    expect(outcome.duplicates).toEqual([7])
  })
})

/**
 * `player_mantra_role` is PRIMARY KEY (player_id, role_code), and a listone cell
 * reading `Dd;Dd` is the one shape that reaches SQLite as a violation thrown from
 * inside the import transaction — arriving at the renderer as UNKNOWN, after a
 * preview that had already called the file importable.
 */
describe('rolesMantra', () => {
  const parse = (rm: string): string[] => quotazione.parse({ ...row(1), rm }).rolesMantra

  it('drops a repeated role instead of carrying it to the database', () => {
    expect(parse('Dd;Dd')).toEqual(['Dd'])
    expect(parse('Dd;Dc;Dd')).toEqual(['Dd', 'Dc'])
  })

  it('keeps distinct roles, and their order', () => {
    expect(parse('Dd;Dc;B')).toEqual(['Dd', 'Dc', 'B'])
  })

  /** Deduplication must not become a way to smuggle in a fourth role. */
  it('still refuses more than three distinct roles', () => {
    expect(() => parse('Dd;Dc;B;E')).toThrow()
  })

  it('still refuses a role that is not a role', () => {
    expect(() => parse('Dd;Zz')).toThrow()
  })
})

const STATISTICHE_HEADERS = [
  'Id', 'R', 'Rm', 'Nome', 'Squadra', 'Pv', 'Mv', 'Fm',
  'Gf', 'Gs', 'Rp', 'Rc', 'R+', 'R-', 'Ass', 'Amm', 'Esp', 'Au',
]

function statRow(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 1, r: 'A', rm: 'Pc', nome: 'Tizio', squadra: 'Inter',
    pv: 3, mv: 6, fm: 7, gf: 2, gs: 0, rp: 0, rc: 1, 'r+': 1, 'r-': 0,
    ass: 1, amm: 2, esp: 0, au: 0, ...over,
  }
}

describe('lo schema delle statistiche', () => {
  /**
   * The header the real files carry has eighteen columns; the schema asks for
   * seventeen. `Rm` — the Mantra role — is in the file and unused here, and
   * `collectRows` has to let it pass rather than treat the sheet as unknown.
   * Measured: all four Statistiche files carry it, in third position.
   */
  it('ignora la colonna Rm, che il file ha e lo schema non chiede', () => {
    const out = collectRows(sheet(STATISTICHE_HEADERS, [statRow()]), statistica, STATISTICHE_COLUMNS)
    expect(out.missing).toEqual([])
    expect(out.rejected).toEqual([])
    expect(out.rows[0]).toMatchObject({ sourceId: 1, name: 'Tizio', assists: 1, yellowCards: 2 })
  })

  /**
   * The likeliest wrong file: the two sit in the same download folder, and the
   * quotazioni sheet has no `Pv`. The app shows this in the preview rather than
   * refusing silently, so the list of missing names has to be right.
   */
  it('su un foglio di quotazioni elenca le colonne che mancano', () => {
    const out = collectRows(
      sheet(['Id', 'R', 'Nome', 'Squadra'], [{ id: 1, r: 'A', nome: 'Tizio', squadra: 'Inter' }]),
      statistica,
      STATISTICHE_COLUMNS,
    )
    expect(out.missing).toContain('Pv')
    expect(out.missing).toContain('Fm')
    expect(out.rows).toEqual([])
  })

  it('rifiuta una riga con un ruolo che non esiste, e dice quale riga', () => {
    const out = collectRows(
      sheet(STATISTICHE_HEADERS, [statRow(), statRow({ id: 2, r: 'Z' })]),
      statistica,
      STATISTICHE_COLUMNS,
    )
    expect(out.rows).toHaveLength(1)
    expect(out.rejected).toHaveLength(1)
    expect(out.rejected[0]).toContain('riga')
  })

  /**
   * `Rc` is what the penalty-taker guess reads, and a decimal comma in an
   * Italian export is the way a whole number stops being one.
   */
  it('legge i numeri scritti con la virgola', () => {
    const out = collectRows(
      sheet(STATISTICHE_HEADERS, [statRow({ mv: '6,5', fm: '7,25' })]),
      statistica,
      STATISTICHE_COLUMNS,
    )
    expect(out.rows[0]).toMatchObject({ avgVote: 6.5, fantaAvg: 7.25 })
  })

  /**
   * A golden value, not a spot check. The default fixture has three groups of
   * columns sharing a value (`gs`/`rp`/`r-`/`esp`/`au` all 0, `rc`/`r+`/`ass`
   * all 1, `gf`/`amm` both 2), so a test that only asserts a couple of fields
   * cannot tell a swap inside a group from a correct mapping — the two read
   * identically. Every numeric column here gets a value no other column has,
   * and the assertion names all seventeen output fields with `toEqual`, not
   * `toMatchObject`: the fields left unnamed are exactly the ones a swap would
   * hide.
   */
  it('mappa ogni colonna al campo giusto, con un numero diverso per colonna', () => {
    const parsed = statistica.parse(
      statRow({
        pv: 10,
        mv: 6.5,
        fm: 7.5,
        gf: 11,
        gs: 12,
        rp: 13,
        rc: 14,
        'r+': 15,
        'r-': 16,
        ass: 17,
        amm: 18,
        esp: 19,
        au: 20,
      }),
    )
    expect(parsed).toEqual({
      sourceId: 1,
      name: 'Tizio',
      team: 'Inter',
      roleClassic: 'A',
      matchesRated: 10,
      avgVote: 6.5,
      fantaAvg: 7.5,
      goals: 11,
      goalsConceded: 12,
      penaltiesSaved: 13,
      penaltiesTaken: 14,
      penaltiesScored: 15,
      penaltiesMissed: 16,
      assists: 17,
      yellowCards: 18,
      redCards: 19,
      ownGoals: 20,
    })
  })
})
