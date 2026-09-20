import { describe, expect, it } from 'vitest'
import { sheetName, workbookSheets } from './workbook'
import { SNAPSHOT_FORMAT, SNAPSHOT_FORMAT_VERSION, type SnapshotFile } from './snapshot'

/**
 * Il foglio del documento 2 §4.11, provato senza aprire exceljs.
 *
 * Vale la pena perché è l'unico artefatto dell'app che finisce **in mano ad
 * altri**, e nessuno lo riaprirà per controllare: se una colonna è sbagliata, la
 * scopre chi lo riceve, quando non c'è più niente da fare.
 */

const file: SnapshotFile = {
  format: SNAPSHOT_FORMAT,
  formatVersion: SNAPSHOT_FORMAT_VERSION,
  producedBy: { instanceUuid: '9f2c', label: 'PC di Edoardo', role: 'admin' },
  snapshot: { uuid: '4b81', version: 1, createdAt: 1725100000000, contentHash: 'sha256:a91f' },
  league: {
    uuid: '1d47',
    name: 'Lega degli Amici',
    seasonId: '2026-27',
    mode: 'classic',
    auctionFormat: 'call',
    budget: 500,
    minBid: 1,
    defenseModifier: false,
    slots: { P: 3, D: 8, C: 8, A: 6 },
  },
  teams: [
    { uuid: 'aa01', name: 'Real Fanta', manager: 'Edoardo', orderIndex: 0 },
    { uuid: 'bb02', name: 'Bomber Team', manager: null, orderIndex: 1 },
  ],
  purchases: [
    {
      uuid: 'cc19',
      teamUuid: 'aa01',
      playerIdentityKey: 'fc-2170',
      playerName: 'Martinez L.',
      playerTeam: 'Inter',
      price: 47,
      slotRole: 'A',
    },
    {
      uuid: 'dd20',
      teamUuid: 'aa01',
      playerIdentityKey: 'fc-2431',
      playerName: 'Dimarco',
      playerTeam: 'Inter',
      price: 31,
      slotRole: 'D',
    },
    {
      uuid: 'ee21',
      teamUuid: 'bb02',
      playerIdentityKey: 'fc-9',
      playerName: 'Svilar',
      playerTeam: 'Roma',
      price: 12,
      slotRole: 'P',
    },
  ],
}

describe('il nome di un foglio, i limiti che Excel non spiega', () => {
  it('tiene il nome della squadra quando si può', () => {
    expect(sheetName('Real Fanta', [])).toBe('Real Fanta')
  })

  /** `/` in un nome di squadra è plausibile e rompe il file senza dire perché. */
  it('toglie i caratteri che Excel rifiuta', () => {
    expect(sheetName('Real/Fanta', [])).toBe('Real Fanta')
    expect(sheetName('A:B\\C?D*E[F]G', [])).toBe('A B C D E F G')
  })

  it('sta nei trentuno caratteri', () => {
    const lungo = 'Squadra con un nome davvero interminabile'
    expect(sheetName(lungo, []).length).toBe(31)
  })

  /**
   * Il caso vero: i nomi delle squadre sono unici dentro la lega, ma due nomi
   * che differiscono dopo il trentunesimo carattere diventano lo stesso foglio,
   * e due fogli omonimi sono un file che non si apre.
   */
  it('non ripete un nome già preso, nemmeno dopo il troncamento', () => {
    const a = 'Gli Invincibili del Fantacalcio 2026'
    const b = 'Gli Invincibili del Fantacalcio 2027'
    const primo = sheetName(a, ['Riepilogo'])
    const secondo = sheetName(b, ['Riepilogo', primo])
    // I due nomi sono diversi solo dal trentaduesimo carattere, quindi troncati
    // sono identici: è la collisione che il file non tollera.
    expect(a.slice(0, 31)).toBe(b.slice(0, 31))
    expect(secondo).not.toBe(primo)
    expect(secondo.length).toBeLessThanOrEqual(31)
    expect(secondo.endsWith(' (2)')).toBe(true)
  })

  it('confronta senza distinguere le maiuscole, come fa Excel', () => {
    expect(sheetName('real fanta', ['Real Fanta'])).toBe('real fanta (2)')
  })

  it('una squadra chiamata solo con caratteri vietati ha comunque un foglio', () => {
    expect(sheetName('///', [])).toBe('Squadra')
  })
})

describe('i fogli dell’export, documento 2 §4.11', () => {
  const sheets = workbookSheets(file)

  it('è un riepilogo più una scheda per squadra, in quest’ordine', () => {
    expect(sheets.map((s) => s.name)).toEqual(['Riepilogo', 'Real Fanta', 'Bomber Team'])
  })

  it('il riepilogo porta spesa, crediti rimasti e spesa per reparto', () => {
    expect(sheets[0].rows[0]).toEqual([
      'squadra',
      'allenatore',
      'giocatori',
      'spesa',
      'in mano',
      'spesa portieri',
      'spesa difensori',
      'spesa centrocampisti',
      'spesa attaccanti',
    ])
    expect(sheets[0].rows[1]).toEqual(['Real Fanta', 'Edoardo', 2, 78, 422, 0, 31, 0, 47])
    // Senza allenatore la cella è vuota, non la stringa «null».
    expect(sheets[0].rows[2][1]).toBeNull()
  })

  it('la scheda di una squadra elenca la rosa per reparto e chiude con i totali', () => {
    const rosa = sheets[1].rows
    expect(rosa[0]).toEqual(['ruolo', 'giocatore', 'club', 'prezzo'])
    expect(rosa[1]).toEqual(['D', 'Dimarco', 'Inter', 31])
    expect(rosa[2]).toEqual(['A', 'Martinez L.', 'Inter', 47])
    expect(rosa.at(-2)).toEqual(['totale', null, null, 78])
    expect(rosa.at(-1)).toEqual(['in mano', null, null, 422])
  })

  it('i prezzi sono numeri, non testo: chi riceve il file li somma', () => {
    for (const sheet of sheets.filter((s) => s.name !== 'Svincoli').slice(1)) {
      for (const row of sheet.rows.slice(1)) {
        if (row.length > 0 && row[0] !== 'totale' && row[0] !== 'in mano') {
          expect(typeof row[3]).toBe('number')
        }
      }
    }
  })

  it('una squadra senza acquisti ha comunque la sua scheda', () => {
    const sola = workbookSheets({ ...file, purchases: [] })
    expect(sola.map((s) => s.name)).toEqual(['Riepilogo', 'Real Fanta', 'Bomber Team'])
    expect(sola[1].rows.at(-2)).toEqual(['totale', null, null, 0])
  })
})

/**
 * Lo stesso file, ma di gennaio: la finestra di riparazione dentro.
 *
 * I due svincolati **non sono fra gli acquisti**, ed è la forma vera e non una
 * comodità del fissato: uno svincolo cancella la riga `purchase`, e qui nessuno
 * dei due è stato ricomprato.
 *
 * I tre numeri della prima riga — 23 pagati, 12 recuperati, 11 bruciati — sono
 * tutti **diversi fra loro** apposta. Due campi di un fissato con lo stesso
 * valore rendono invisibile uno scambio fra le due colonne, e qui le colonne
 * confinano. La seconda riga ha `refund === pricePaid` perché quella *è* la
 * politica «tutto», e serve a mostrare che il bruciato può essere zero senza che
 * la colonna sparisca.
 */
const riparazione: NonNullable<SnapshotFile['repair']> = {
  baseVersion: 1,
  minBid: 1,
  refundStillInSerieA: 'half',
  refundGoneFromSerieA: 'all',
  releases: [
    {
      uuid: 'ff30',
      teamUuid: 'aa01',
      playerIdentityKey: 'fc-3001',
      playerName: 'Zaccagni',
      playerTeam: 'Lazio',
      purchaseUuid: 'a7c1',
      sequence: 7,
      pricePaid: 23,
      refund: 12,
      slotRole: 'C',
      reason: 'still_in_serie_a',
    },
    {
      uuid: 'ab32',
      teamUuid: 'bb02',
      playerIdentityKey: 'fc-3002',
      playerName: 'Perin',
      playerTeam: 'Juventus',
      purchaseUuid: 'b3d9',
      sequence: 3,
      pricePaid: 9,
      refund: 9,
      slotRole: 'P',
      reason: 'gone_from_serie_a',
    },
  ],
}

const conRiparazione: SnapshotFile = { ...file, formatVersion: 2, repair: riparazione }

describe('il foglio degli svincoli, spec della fase 10 §9', () => {
  const sheets = workbookSheets(conRiparazione)

  /**
   * Subito dopo il riepilogo e prima delle schede, per la stessa ragione per
   * cui il riepilogo è primo: è l'unico foglio che attraversa tutte le squadre,
   * e una cartella di lavoro si legge dall'alto.
   */
  it('sta fra il riepilogo e le schede', () => {
    expect(sheets.map((s) => s.name)).toEqual(['Riepilogo', 'Svincoli', 'Real Fanta', 'Bomber Team'])
  })

  it('porta prezzo pagato, recuperati, bruciati e il motivo, per esteso', () => {
    expect(sheets[1].rows[0]).toEqual([
      'squadra',
      'ruolo',
      'giocatore',
      'club',
      'prezzo pagato',
      'recuperati',
      'bruciati',
      'motivo',
    ])
    // In ordine di lega, e i tre numeri sono distinti: uno scambio si vede.
    expect(sheets[1].rows[1]).toEqual([
      'Real Fanta',
      'C',
      'Zaccagni',
      'Lazio',
      23,
      12,
      11,
      'svincolato',
    ])
    expect(sheets[1].rows[2]).toEqual([
      'Bomber Team',
      'P',
      'Perin',
      'Juventus',
      9,
      9,
      0,
      'non è più in Serie A',
    ])
  })

  /**
   * L'identità che regge tutta la fase: `budget = spesi + bruciati + in mano`.
   *
   * Senza la colonna «bruciati» il foglio dà due numeri che non chiudono, e chi
   * riceve il file cerca l'errore dove non c'è. Il rimborso **non** è un
   * addendo: è la parte della spesa che si annulla, e sta nel foglio degli
   * svincoli.
   */
  it('il riepilogo guadagna i bruciati, e i tre numeri sommano al budget', () => {
    expect(sheets[0].rows[0]).toEqual([
      'squadra',
      'allenatore',
      'giocatori',
      'spesa',
      'bruciati',
      'in mano',
      'spesa portieri',
      'spesa difensori',
      'spesa centrocampisti',
      'spesa attaccanti',
    ])
    expect(sheets[0].rows[1]).toEqual(['Real Fanta', 'Edoardo', 2, 78, 11, 411, 0, 31, 0, 47])
    expect(sheets[0].rows[2]).toEqual(['Bomber Team', null, 1, 12, 0, 488, 12, 0, 0, 0])
    for (const row of sheets[0].rows.slice(1)) {
      expect((row[3] as number) + (row[4] as number) + (row[5] as number)).toBe(500)
    }
  })

  it('la scheda di una squadra chiude con totale, bruciati e in mano', () => {
    const rosa = sheets[2].rows
    expect(rosa.at(-3)).toEqual(['totale', null, null, 78])
    expect(rosa.at(-2)).toEqual(['bruciati', null, null, 11])
    expect(rosa.at(-1)).toEqual(['in mano', null, null, 411])
  })

  /**
   * Il caso che il gesto 7 dichiara legittimo: la finestra c'è, gli svincoli no.
   * Il foglio resta, con la sola intestazione, perché «nessuno ha svincolato» e
   * «non c'è stata nessuna riparazione» sono due fatti diversi, e un foglio
   * assente li confonderebbe.
   */
  it('con la finestra e zero svincoli il foglio c’è, vuoto', () => {
    const vuoto = workbookSheets({ ...conRiparazione, repair: { ...riparazione, releases: [] } })
    expect(vuoto.map((s) => s.name)).toEqual(['Riepilogo', 'Svincoli', 'Real Fanta', 'Bomber Team'])
    expect(vuoto[1].rows).toHaveLength(1)
    expect(vuoto[0].rows[1]).toEqual(['Real Fanta', 'Edoardo', 2, 78, 0, 422, 0, 31, 0, 47])
  })

  /**
   * Senza `repair` il foglio non nasce **e la colonna nemmeno**: un file di
   * settembre resta identico a sé stesso, che è la stessa regola con cui la
   * quarta chiave dell'impronta viene omessa invece che messa a `null`.
   */
  it('senza riparazione non c’è nulla di nuovo', () => {
    const agosto = workbookSheets(file)
    expect(agosto.map((s) => s.name)).toEqual(['Riepilogo', 'Real Fanta', 'Bomber Team'])
    expect(agosto[0].rows[0]).not.toContain('bruciati')
    expect(agosto[0].rows[1]).toEqual(['Real Fanta', 'Edoardo', 2, 78, 422, 0, 31, 0, 47])
  })

  /**
   * «Svincoli» è un nome di squadra plausibile, e due fogli omonimi sono un file
   * che Excel rifiuta di aprire. Non serve un ramo: il foglio nasce prima delle
   * schede, quindi il suo nome è già fra i `taken` che `sheetName` guarda.
   */
  it('una squadra che si chiama Svincoli non collide col foglio', () => {
    const collisione = workbookSheets({
      ...conRiparazione,
      teams: [conRiparazione.teams[0], { ...conRiparazione.teams[1], name: 'Svincoli' }],
    })
    expect(collisione.map((s) => s.name)).toEqual([
      'Riepilogo',
      'Svincoli',
      'Real Fanta',
      'Svincoli (2)',
    ])
  })
})
