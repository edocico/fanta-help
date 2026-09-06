import { describe, expect, it } from 'vitest'
import { scanFolder } from './folder'

/** I nomi veri, come Fantacalcio.it li consegna. */
const OTTO = [
  'Quotazioni_Fantacalcio_Stagione_2023_24.xlsx',
  'Quotazioni_Fantacalcio_Stagione_2024_25.xlsx',
  'Quotazioni_Fantacalcio_Stagione_2025_26.xlsx',
  'Quotazioni_Fantacalcio_Stagione_2026_27.xlsx',
  'Statistiche_Fantacalcio_Stagione_2023_24.xlsx',
  'Statistiche_Fantacalcio_Stagione_2024_25.xlsx',
  'Statistiche_Fantacalcio_Stagione_2025_26.xlsx',
  'Statistiche_Fantacalcio_Stagione_2026_27.xlsx',
]

describe('scanFolder', () => {
  it('riconosce gli otto file veri e sceglie la stagione corrente', () => {
    const out = scanFolder(OTTO)
    expect(out.files).toHaveLength(8)
    expect(out.seasons).toEqual(['2023-24', '2024-25', '2025-26', '2026-27'])
    expect(out.current).toBe('2026-27')
    expect(out.ignored).toEqual([])
  })

  /**
   * The whole point of the second year: two files land on top of four seasons
   * already installed, and the scan has to read them as a season of their own
   * rather than as an incomplete version of the folder it saw last time.
   */
  it('due soli file sono una cartella valida', () => {
    const out = scanFolder([
      'Quotazioni_Fantacalcio_Stagione_2027_28.xlsx',
      'Statistiche_Fantacalcio_Stagione_2027_28.xlsx',
    ])
    expect(out.seasons).toEqual(['2027-28'])
    expect(out.current).toBe('2027-28')
  })

  /**
   * `current` is the season that gets installed, so it must come from a
   * quotazioni file: a folder of statistics alone has history and no listone,
   * and installing a season out of it would create one with no players.
   */
  it('senza quotazioni non c\'è nessuna stagione corrente', () => {
    const out = scanFolder(['Statistiche_Fantacalcio_Stagione_2026_27.xlsx'])
    expect(out.current).toBeNull()
    expect(out.seasons).toEqual(['2026-27'])
  })

  it('la stagione corrente è la più recente CON le quotazioni, non la più recente in assoluto', () => {
    const out = scanFolder([
      'Quotazioni_Fantacalcio_Stagione_2025_26.xlsx',
      'Statistiche_Fantacalcio_Stagione_2026_27.xlsx',
    ])
    expect(out.current).toBe('2025-26')
  })

  it('elenca ciò che ha ignorato, invece di tacerlo', () => {
    const out = scanFolder([...OTTO, 'appunti.txt', 'manifest.json', 'export_2026_31.xlsx'])
    expect(out.files).toHaveLength(8)
    expect(out.ignored).toEqual(['appunti.txt', 'export_2026_31.xlsx', 'manifest.json'])
  })

  /**
   * Neither the OS nor the picker promises an order, and a scan whose answer
   * depends on the order it was handed would install a different season on two
   * machines from the same folder. Sorted with a plain string compare, never
   * `localeCompare`: this project lives on Fedora and macOS.
   */
  it('non dipende dall\'ordine in cui i nomi arrivano', () => {
    const dritto = scanFolder(OTTO)
    const storto = scanFolder([...OTTO].reverse())
    expect(storto).toEqual(dritto)
  })

  /**
   * The half the test above cannot see: `OTTO` has no duplicates, so season and
   * kind decide every pair in it and the comparator is never asked a third
   * question. Two downloads of one sheet tie on both keys, `sort` is stable, and
   * without a third key what survives is the order `readdirSync` gave — which
   * is exactly the dependency the sort exists to remove, and it decides which
   * file «si installa il primo» points at.
   */
  it('due copie della stessa stagione non dipendono dall\'ordine in cui arrivano', () => {
    const doppioni = [
      'Quotazioni_Fantacalcio_Stagione_2026_27 (1).xlsx',
      'Quotazioni_Fantacalcio_Stagione_2026_27.xlsx',
      'Statistiche_Fantacalcio_Stagione_2026_27 (1).xlsx',
      'Statistiche_Fantacalcio_Stagione_2026_27.xlsx',
    ]
    const dritto = scanFolder(doppioni)
    const storto = scanFolder([...doppioni].reverse())
    expect(storto).toEqual(dritto)
    // And the golden value, for the same reason the test below spells one out:
    // two calls agreeing prove determinism, not which file comes first.
    expect(dritto.files.map((f) => f.file)).toEqual([
      'Quotazioni_Fantacalcio_Stagione_2026_27 (1).xlsx',
      'Quotazioni_Fantacalcio_Stagione_2026_27.xlsx',
      'Statistiche_Fantacalcio_Stagione_2026_27 (1).xlsx',
      'Statistiche_Fantacalcio_Stagione_2026_27.xlsx',
    ])
  })

  /**
   * `files` is the order the preview shows the user, and task 5 and 6 read it
   * as-is: a swap here never throws, it just puts the wrong row on screen.
   * Comparing two calls of `scanFolder` against each other (as the test above
   * does) only proves the function is deterministic — any fixed order would
   * pass that check. This is the golden value that says which order: fed the
   * folder reversed, so an implementation that left the input untouched could
   * not pass by accident.
   */
  it('files è ordinato per stagione crescente, quotazioni prima', () => {
    const out = scanFolder([...OTTO].reverse())
    expect(out.files).toEqual([
      { file: 'Quotazioni_Fantacalcio_Stagione_2023_24.xlsx', kind: 'quotazioni', seasonId: '2023-24' },
      { file: 'Statistiche_Fantacalcio_Stagione_2023_24.xlsx', kind: 'statistiche', seasonId: '2023-24' },
      { file: 'Quotazioni_Fantacalcio_Stagione_2024_25.xlsx', kind: 'quotazioni', seasonId: '2024-25' },
      { file: 'Statistiche_Fantacalcio_Stagione_2024_25.xlsx', kind: 'statistiche', seasonId: '2024-25' },
      { file: 'Quotazioni_Fantacalcio_Stagione_2025_26.xlsx', kind: 'quotazioni', seasonId: '2025-26' },
      { file: 'Statistiche_Fantacalcio_Stagione_2025_26.xlsx', kind: 'statistiche', seasonId: '2025-26' },
      { file: 'Quotazioni_Fantacalcio_Stagione_2026_27.xlsx', kind: 'quotazioni', seasonId: '2026-27' },
      { file: 'Statistiche_Fantacalcio_Stagione_2026_27.xlsx', kind: 'statistiche', seasonId: '2026-27' },
    ])
  })

  it('una cartella senza nessun listone non ha stagioni', () => {
    const out = scanFolder(['manifest.json', 'v1.json.gz'])
    expect(out.seasons).toEqual([])
    expect(out.current).toBeNull()
    expect(out.ignored).toEqual(['manifest.json', 'v1.json.gz'])
  })

  /**
   * The right word and the right extension are not enough on their own: the
   * season still has to parse. `2026_2027` is the final year spelled with four
   * digits instead of two — two characters away from a real listone name, and
   * exactly what a human would wave through at a glance — and a bare
   * `Quotazioni_Fantacalcio.xlsx` has no digits at all. Without the second
   * check on `seasonId`, `kindOf` alone would already call both of these a
   * listone, and they would land in `files` with `seasonId: null` — a `string`
   * field silently holding a value its own type forbids, because nothing here
   * runs through a type checker at runtime.
   */
  it('quotazioni con il nome giusto ma senza una stagione leggibile va ignorato', () => {
    const out = scanFolder([
      'Quotazioni_Fantacalcio_Stagione_2026_2027.xlsx',
      'Quotazioni_Fantacalcio.xlsx',
    ])
    expect(out.files).toEqual([])
    expect(out.seasons).toEqual([])
    expect(out.current).toBeNull()
    expect(out.ignored).toEqual([
      'Quotazioni_Fantacalcio.xlsx',
      'Quotazioni_Fantacalcio_Stagione_2026_2027.xlsx',
    ])
  })
})
