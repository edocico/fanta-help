import { describe, expect, it } from 'vitest'
import { anomalyMessage, calls, leagueYears } from './errors'
import {
  backupsToPrune,
  bidBounds,
  bonusIndex,
  byPlayerNewestFirst,
  callRound,
  canCarryFrom,
  canRepairStep,
  canStartAuction,
  canTransition,
  chartBounds,
  checkPurchase,
  creditsOf,
  dissolvedPairings,
  freeSlots,
  groupHome,
  groupRebuys,
  orderSeriesRows,
  type SeriesRowKey,
  inSerieAInRepair,
  lineageThreads,
  CLASSIC_ROLES,
  expectedPrices,
  pastWindow,
  playerScore,
  DEFAULT_WEIGHTS,
  weightsFor,
  expectedFantaAvg,
  maxBid,
  coherenceWarnings,
  DEFAULT_SLOTS,
  boardGrid,
  type BoardCell,
  frozen,
  hasHistory,
  LEAGUE_STATUSES,
  LEAGUE_TRANSITIONS,
  listoneDiff,
  move,
  nextSeasonFor,
  permutationOf,
  planCells,
  planTotals,
  rulesEditable,
  targetTotals,
  tierOneOverBudget,
  seasonWindow,
  shareOut,
  cleanSheetRate,
  concededPerMatch,
  convenience,
  malusRate,
  MATCHDAYS,
  minutesPerMatch,
  normalizeName,
  REFUND_POLICIES,
  refundOf,
  RELEASE_REASONS,
  reliability,
  REPAIR_PHASES,
  REPAIR_TRANSITIONS,
  rosterAnomalies,
  spelledOut,
  startShare,
  sunkOf,
  TEAM_COLORS,
  teamListEditable,
  totalSlots,
  type BidBounds,
  type CarryCheck,
  type ClassicRole,
  type PricedPlayer,
  type RefundPolicy,
  type ReleaseReason,
  type RepairPhase,
  type RosterAnomaly,
  type RosterState,
  type SeriesBuy,
  type Violation,
} from './domain'

/**
 * The four cases document 6 §7 assigns to T5, one per step of the pipeline
 * described in document 4 §5.
 *
 * They look trivial and they are not. `normalizeName` has two callers that never
 * meet: the offline pipeline writes `player.name_normalized` with it, and the app
 * searches that column with it. Nothing connects the two at compile time. If the
 * function ever changes shape — a stricter punctuation class, a different Unicode
 * form — the column and the query drift apart, searching for a name that exists
 * returns nothing, and no other test in this repo notices.
 *
 * That is also why the function lives in shared/ and not in tools/, where
 * document 6 §6 assumed it would: two implementations of this would diverge in
 * silence.
 */

const cases: Array<{ step: string; input: string; expected: string }> = [
  { step: 'lowercases', input: 'LAUTARO MARTINEZ', expected: 'lautaro martinez' },
  { step: 'strips diacritics', input: 'Vlahović', expected: 'vlahovic' },
  { step: 'drops apostrophes and punctuation', input: "N'Dicka", expected: 'ndicka' },
  { step: 'collapses runs of whitespace', input: '  Thuram   Marcus ', expected: 'thuram marcus' },
]

describe('normalizeName', () => {
  it.each(cases)('$step: "$input" → "$expected"', ({ input, expected }) => {
    expect(normalizeName(input)).toBe(expected)
  })

  /**
   * Reconciliation normalises the same string more than once — once when reading
   * the listone, again when comparing against a past season. A step that is not
   * idempotent would make the second pass disagree with the first, and the
   * mismatch would look like a missing player rather than a broken function.
   */
  it('is idempotent', () => {
    for (const { input } of cases) {
      const once = normalizeName(input)
      expect(normalizeName(once)).toBe(once)
    }
  })
})

/**
 * The one decision T14b makes about what the screen shows, in one function so it
 * cannot be made twice differently.
 *
 * Both callers depend on it saying no often: the auction result row would read
 * `Zortea · Zortea` on most of the listone, and the pipeline's report would claim
 * every linked player gained a name he can be found by.
 */
describe('spelledOut', () => {
  it('gives the full name when the listone hid it behind an abbreviation', () => {
    expect(spelledOut('Martinez L.', 'Lautaro Martínez')).toBe('Lautaro Martínez')
    expect(spelledOut('Esposito F.P.', 'Francesco Pio Esposito')).toBe('Francesco Pio Esposito')
  })

  it('says nothing when the optional stage never reached the player', () => {
    expect(spelledOut('Zortea', null)).toBeNull()
  })

  /**
   * The mononym, and it is worth naming which case this is. The obvious guess —
   * a one-word surname — is wrong: 407 of the 524 names in the 2026-27 listone
   * are one word, and FBref puts a given name in front of every one of them, so
   * `Zortea` gets `Nadir Zortea` and the two differ. What is genuinely spelled
   * the same by both is the player known by a single name. `Bremer` is one, and
   * he is really in this listone as `fc-2788`.
   */
  it('says nothing for a mononym, which both sources spell the same', () => {
    expect(spelledOut('Bremer', 'Bremer')).toBeNull()
  })

  /**
   * The accent case, which is the common one and the one a plain `!==` gets
   * wrong: FBref writes `Vlahović`, the listone writes `Vlahovic`, and they are
   * the same name. Showing both would be noise dressed as information.
   */
  it('says nothing when the two spellings differ only by accents', () => {
    expect(spelledOut('Vlahovic', 'Vlahović')).toBeNull()
    expect(spelledOut('Zapata D.', 'Zapata D')).toBeNull()
  })

  /**
   * A hyphen is *dropped*, not turned into a space, so `Milinkovic-Savic V.`
   * normalises to one word plus an initial. Written down because it is the kind
   * of thing that reads as a bug at the wrong moment: the two spellings here
   * genuinely differ — FBref adds the given name — and the pair is worth keeping
   * as the reminder of which half of the difference is real.
   */
  it('keeps a hyphenated surname as one word', () => {
    expect(normalizeName('Milinkovic-Savic V.')).toBe('milinkovicsavic v')
    expect(spelledOut('Milinkovic-Savic V.', 'Vanja Milinković-Savić')).toBe('Vanja Milinković-Savić')
  })

  /** A cell that normalises to nothing is a pipeline bug, not a name. */
  it('says nothing for a full name that is only punctuation', () => {
    expect(spelledOut('Bremer', '—')).toBeNull()
  })
})

/**
 * The rotation of document 4 §6, which keeps ten backups and deletes the rest.
 *
 * It is tested for one reason: it does nothing at all until an eleventh import,
 * and until then a broken rotation and a correct one are the same empty list.
 * The eleventh import happens months later, alone, on a database that by then
 * has an auction in it.
 */
describe('backupsToPrune', () => {
  // Zero-padded on purpose. Unpadded, the tenth name grows a digit and sorts
  // before the first — which is the very failure the sortable stamp prevents,
  // and it showed up here first.
  const name = (n: number): string =>
    `fanta-help-202609${String(n).padStart(2, '0')}T120000000.db`

  it('keeps the newest and returns exactly the overflow', () => {
    const twelve = Array.from({ length: 12 }, (_, i) => name(i))
    expect(backupsToPrune(twelve, 10)).toEqual([name(0), name(1)])
  })

  /** The off-by-one that matters: at the limit nothing is deleted yet. */
  it('deletes nothing when the folder holds exactly the limit', () => {
    const ten = Array.from({ length: 10 }, (_, i) => name(i))
    expect(backupsToPrune(ten, 10)).toEqual([])
  })

  /**
   * readdir does not promise an order, so the function sorts. Feeding it the
   * newest first must not make it delete the newest.
   */
  it('sorts by name instead of trusting the order it is given', () => {
    const shuffled = [name(3), name(0), name(2), name(1)]
    expect(backupsToPrune(shuffled, 2)).toEqual([name(0), name(1)])
  })
})

/**
 * The derived metrics of document 1 §6, and the one thing they all share: what
 * they do when they cannot answer.
 *
 * Six of the eight divide by a statistic that is legitimately zero — a player
 * with no rated match, a squad player with no start, a goalkeeper who never
 * started. `0 / 0` is `NaN`, which renders as "NaN" and sorts wherever it likes;
 * substituting zero is worse, because it is a *plausible* number that means the
 * opposite of the truth: a striker who never played would show the best malus
 * rate on the page and sort above everyone who actually played clean.
 */
describe('metriche derivate', () => {
  it('computes the document\'s own example', () => {
    // Lautaro in the mock of document 2 §4.4: FM 9,12 − MV 6,41 = +2,71
    expect(bonusIndex(9.12, 6.41)).toBeCloseTo(2.71, 2)
  })

  it('divides reliability by the named constant, not a literal', () => {
    expect(MATCHDAYS).toBe(38)
    expect(reliability(19)).toBeCloseTo(0.5, 10)
  })

  it('weighs a red card twice, and counts own goals', () => {
    // 2 gialli + 1 rosso×2 + 1 autogol = 5, su 10 partite a voto
    expect(malusRate(2, 1, 1, 10)).toBeCloseTo(0.5, 10)
  })

  it.each([
    ['bonusIndex senza FM', bonusIndex(null, 6.4)],
    ['bonusIndex senza MV', bonusIndex(9.1, null)],
    ['reliability senza Pv', reliability(null)],
    ['malusRate su zero partite a voto', malusRate(2, 0, 0, 0)],
    ['malusRate senza cartellini', malusRate(null, 0, 0, 10)],
    ['concededPerMatch su zero partite', concededPerMatch(12, 0)],
    ['startShare senza lo stadio FBref', startShare(null, null)],
    ['startShare su zero presenze', startShare(0, 0)],
    ['minutesPerMatch su zero presenze', minutesPerMatch(900, 0)],
    ['cleanSheetRate per chi non ha mai iniziato', cleanSheetRate(3, 0)],
    ['convenience su quotazione zero', convenience(80, 0)],
    ['convenience senza punteggio', convenience(null, 20)],
  ])('%s è null, non zero e non NaN', (_label, value) => {
    expect(value).toBeNull()
  })

  it('still answers when the numerator is legitimately zero', () => {
    // Nessun malus in dieci partite è un fatto, non un dato mancante.
    expect(malusRate(0, 0, 0, 10)).toBe(0)
    expect(cleanSheetRate(0, 12)).toBe(0)
  })
})

/**
 * Document 2 §8 and §9, the two rules the player panel of T10 rests on.
 *
 * They are here rather than in the component because both are arithmetic on
 * data, and because the §8 rule is the one deliberate exception to "uno stato
 * vuoto è un invito ad agire": it has to name the window it looked in, read
 * from the seasons that are actually present rather than written by hand.
 */
describe('lo storico del giocatore, documento 2 §8 e §9', () => {
  it('nomina la finestra leggendola dalle stagioni presenti', () => {
    expect(seasonWindow(['2023-24', '2024-25', '2025-26'])).toBe('2023-24 → 2025-26')
  })

  it('ordina le stagioni, comunque arrivino', () => {
    expect(seasonWindow(['2025-26', '2023-24', '2024-25'])).toBe('2023-24 → 2025-26')
  })

  it('non finge un intervallo quando la stagione è una sola', () => {
    expect(seasonWindow(['2025-26'])).toBe('2025-26')
  })

  it('senza stagioni non ha finestra da nominare', () => {
    expect(seasonWindow([])).toBeNull()
  })

  /**
   * §9: «Lo storico si nasconde solo quando non c'è, mai perché è poco», e «il
   * caso davvero vuoto riguarda 108 giocatori su 524».
   *
   * Quel numero è la specifica, ed è quello che dice dove passa il confine: 108
   * è il conteggio di chi non ha **nessuna stagione passata**, non di chi non ha
   * nessuna riga. Una riga per la stagione in corso ce l'hanno tutti e 524 —
   * verificato sul dataset costruito — quindi una guardia che guardasse «una
   * riga qualsiasi» sarebbe vera sempre e lo stato vuoto del §8 non comparirebbe
   * mai. La finestra che il §8 nomina, `(2023-24 → 2025-26)`, dice la stessa
   * cosa per un'altra via: lascia fuori la stagione del listone.
   *
   * La forma dei dati qui sotto è quella vera, presa dal dataset: la riga della
   * stagione in corso porta zeri, non null.
   */
  const CORRENTE = '2026-27'
  const rigaVuota = { matchesRated: 0, avgVote: null, fantaAvg: null, ownGoals: 0 }

  it('una stagione passata è storico', () => {
    expect(hasHistory({ '2024-25': { matchesRated: 4, avgVote: 6.8 } }, CORRENTE)).toBe(true)
  })

  it('quattro presenze sono storico, non "poco"', () => {
    expect(hasHistory({ '2025-26': { matchesRated: 4, avgVote: 6.8 } }, CORRENTE)).toBe(true)
  })

  /**
   * Il caso dei 108, nella forma in cui esiste davvero: la riga della stagione
   * in corso c'è e porta zeri. Il test di prima passava `{}`, una forma che nel
   * database non esiste per nessun giocatore — passava, e il caso reale le
   * sfuggiva.
   */
  it('la sola stagione in corso non è storico: è il caso dei 108 su 524', () => {
    expect(hasHistory({ [CORRENTE]: rigaVuota }, CORRENTE)).toBe(false)
  })

  it('nemmeno con qualche giornata già giocata quest\'anno', () => {
    expect(hasHistory({ [CORRENTE]: { matchesRated: 2, avgVote: 6 } }, CORRENTE)).toBe(false)
  })

  it('nessuna riga non è storico', () => {
    expect(hasHistory({}, CORRENTE)).toBe(false)
  })

  it('senza sapere qual è la stagione in corso, conta qualunque riga', () => {
    expect(hasHistory({ '2024-25': { matchesRated: 4 } }, null)).toBe(true)
  })
})

/**
 * La scala del grafico FM/MV. Una sola per le due serie, altrimenti il grafico
 * mente: due assi indipendenti fanno sembrare uguali una MV di 5,9 e una FM di
 * 9,1, che è esattamente la differenza che il lettore sta cercando.
 */
describe('la scala del grafico, documento 2 §4.5', () => {
  it('condivide una scala sola fra FM e MV', () => {
    const b = chartBounds([
      [6.0, 6.2],
      [9.1, 4.8],
    ])
    expect(b).not.toBeNull()
    expect(b!.min).toBeLessThanOrEqual(4.8)
    expect(b!.max).toBeGreaterThanOrEqual(9.1)
  })

  it('ignora i buchi invece di trattarli come zeri', () => {
    // Uno zero finto abbasserebbe il fondo della scala e schiaccerebbe le linee.
    expect(chartBounds([[6.0, null, 6.4]])!.min).toBeGreaterThan(0)
  })

  it('dà comunque un intervallo a una serie piatta, invece di dividere per zero', () => {
    const b = chartBounds([[6.5, 6.5, 6.5]])!
    expect(b.max).toBeGreaterThan(b.min)
  })

  it('senza niente da disegnare non inventa una scala', () => {
    expect(chartBounds([])).toBeNull()
    expect(chartBounds([[null, null]])).toBeNull()
  })
})

/**
 * T11. Il ciclo di vita del documento 1 §3 e le invarianti 9, 13 e 16.
 *
 * Sono qui e non in un test del servizio per la ragione del documento 6 §3: i
 * test girano su Node e il database è compilato per l'ABI di Electron. Una
 * guardia che vive dentro una query non è provabile; la stessa guardia come
 * funzione pura sì, e il servizio la chiama invece di riscriverla.
 */
describe('il ciclo di vita della lega, documento 1 §3', () => {
  it('percorre le frecce del diagramma', () => {
    expect(canTransition('setup', 'pre_auction')).toBe(true)
    expect(canTransition('pre_auction', 'auction')).toBe(true)
    expect(canTransition('auction', 'review')).toBe(true)
    expect(canTransition('review', 'closed')).toBe(true)
  })

  it('riapre un resoconto cristallizzato, e solo verso la revisione', () => {
    expect(canTransition('closed', 'review')).toBe(true)
    expect(canTransition('closed', 'auction')).toBe(false)
    expect(canTransition('closed', 'pre_auction')).toBe(false)
  })

  it('non torna indietro a mercato aperto: gli acquisti esistono già', () => {
    expect(canTransition('auction', 'pre_auction')).toBe(false)
    expect(canTransition('review', 'auction')).toBe(false)
  })

  it('non salta uno stato', () => {
    expect(canTransition('setup', 'auction')).toBe(false)
    expect(canTransition('pre_auction', 'review')).toBe(false)
    expect(canTransition('auction', 'closed')).toBe(false)
  })

  it('non resta fermo dicendo di essersi mosso', () => {
    for (const status of LEAGUE_STATUSES) expect(canTransition(status, status)).toBe(false)
  })

  /**
   * Il diagramma del documento 1 §3 ha cinque nodi e cinque frecce: le quattro in
   * avanti più la riapertura. Contarle è il solo modo di accorgersi di una
   * freccia aggiunta per comodità in un task futuro — i casi qui sopra dicono che
   * ogni freccia *attesa* c'è, non che non ce ne siano altre.
   */
  it('ha esattamente le cinque transizioni del diagramma', () => {
    const arrows = LEAGUE_STATUSES.flatMap((from) => LEAGUE_TRANSITIONS[from])
    expect(arrows).toHaveLength(5)
  })
})

describe('chi può scrivere cosa, invarianti 9, 13 e 16', () => {
  it('il regolamento si blocca quando parte l’asta, revisione compresa', () => {
    expect(rulesEditable('setup')).toBe(true)
    expect(rulesEditable('pre_auction')).toBe(true)
    expect(rulesEditable('auction')).toBe(false)
    expect(rulesEditable('review')).toBe(false)
    expect(rulesEditable('closed')).toBe(false)
  })

  it('le squadre si aggiungono e si tolgono solo prima dell’asta', () => {
    expect(teamListEditable('setup')).toBe(true)
    expect(teamListEditable('pre_auction')).toBe(true)
    expect(teamListEditable('auction')).toBe(false)
    expect(teamListEditable('review')).toBe(false)
    expect(teamListEditable('closed')).toBe(false)
  })

  it('cristallizzata vuol dire sola lettura, e solo quella', () => {
    expect(frozen('closed')).toBe(true)
    for (const status of ['setup', 'pre_auction', 'auction', 'review'] as const) {
      expect(frozen(status)).toBe(false)
    }
  })
})

describe('la rosa, documento 2 §4.3, e le tinte, documento 7 §3', () => {
  it('precompila 3/8/8/6, che fanno i 25 slot di una rosa', () => {
    expect(DEFAULT_SLOTS).toEqual({ P: 3, D: 8, C: 8, A: 6 })
    expect(totalSlots(DEFAULT_SLOTS)).toBe(25)
  })

  it('offre dieci tinte, tutte diverse fra loro', () => {
    expect(TEAM_COLORS).toHaveLength(10)
    expect(new Set(TEAM_COLORS.map((c) => c.value)).size).toBe(10)
  })

  /**
   * Le cinque tinte che significano già qualcosa: le tre del documento 2 §2 —
   * l’ambra del denaro, il rosso del già preso, il verde acqua dell’obiettivo —
   * più `--crimson` e `--moss`, che T22 ha aggiunto ai semantici per la
   * violazione bloccante e il reparto completo. La stessa tinta direbbe due cose
   * diverse nella stessa schermata.
   *
   * Da sola questa guardia non protegge granché, ed è giusto saperlo: è
   * un’uguaglianza esatta, e nessuna delle due tavolozze ha mai contenuto uno di
   * questi cinque valori alla lettera. Quello che protegge davvero i colori
   * squadra dai semantici non è la distanza — verde #3FAE83 sta a ΔE 11,1 da
   * `--moss` e vermiglio #E8735A a 12,4 da `--crimson`, sotto il pavimento che
   * il §3 dichiara — ma la **regola di canale**: un colore squadra è sempre e
   * solo un riempimento, l’ambra è sempre e solo testo. Una soglia di distanza
   * qui boccerebbe due tinte che il documento 7 §3 prescrive.
   */
  it('non riusa nessuno dei cinque colori che significano già qualcosa', () => {
    const reserved = ['#E8B33D', '#A8483E', '#4FB8A8', '#D26760', '#6FB584']
    // La lista è la parte che marcisce: un semantico aggiunto ai token e non
    // qui lascia la guardia verde mentre smette di guardare. Il ciclo sotto da
    // solo passerebbe anche con la lista vuota.
    expect(reserved).toHaveLength(5)
    for (const { value } of TEAM_COLORS) expect(reserved).not.toContain(value.toUpperCase())
  })

  /**
   * L’affermazione che il documento 7 §3 fa davvero, e che regge tutta la scelta
   * della tavolozza: «fino a 6 squadre, margine minimo ΔE 14,7, verificato».
   *
   * È il numero che decide perché le prime sei sono queste sei e in quest’ordine
   * — «l’ordine di assegnazione è parte del sistema» — quindi è il numero che va
   * eseguito, non creduto. Riprodotto qui in CIE76 su protanopia e deuteranopia
   * simulate, il pavimento esce 15,0: la soglia del test sta a 14 perché le
   * matrici di simulazione non sono una sola e il documento, con la sua, misura
   * 14,7 sulle stesse coppie.
   *
   * Vale per le prime sei e per nessun’altra, di proposito: il §3 dichiara che
   * dalla settima in poi il pavimento crolla a 7,4 e poi a 3,9, e che non esiste
   * una scelta migliore perché i candidati tornano tutti gialli. Un test che
   * chiedesse il pavimento a tutte e dieci starebbe chiedendo alla tavolozza una
   * cosa che il documento dichiara impossibile.
   */
  it('tiene il pavimento del §3 sulle prime sei, anche sotto deficienza cromatica', () => {
    const verified = TEAM_COLORS.slice(0, 6).map((c) => c.value)
    let floor = Infinity
    for (let i = 0; i < verified.length; i++)
      for (let j = i + 1; j < verified.length; j++)
        for (const vision of ['normale', 'protanopia', 'deuteranopia'] as const)
          floor = Math.min(floor, deltaE76(simulate(verified[i], vision), simulate(verified[j], vision)))

    expect(floor).toBeGreaterThan(14)
  })

  /**
   * Il debito che il §3 aveva aperto su `--team-10` e mandato a T24: una tinta
   * squadra vicina a `--chalk-400` non legge come identità di una squadra, legge
   * come una riga dell’interfaccia — le etichette di colonna sono di quel
   * colore. Il grigio `#9AA69F` ci stava a **ΔE 3,8**, guardato sulla board fa
   * esattamente quell’effetto, e `#C67DBD` lo sostituisce.
   *
   * La soglia è in visione normale e non nel caso peggiore, ed è una scelta, non
   * una scorciatoia: sotto deuteranopia il verde `--team-3` del documento cade a
   * 6,6 dallo stesso grigio, quindi un pavimento nel caso peggiore boccerebbe
   * una delle sei tinte verificate. Il debito riguardava la visione normale, ed
   * è lì che si misura. Pavimento vero della tavolozza: 33,7 (celeste e terra).
   */
  it('tiene ogni tinta lontana dal grigio delle etichette, che è il debito del §3', () => {
    const etichette = '#8FA096' // --chalk-400
    for (const { value, label } of TEAM_COLORS) {
      const distanza = deltaE76(simulate(value, 'normale'), simulate(etichette, 'normale'))
      expect(distanza, `${label} ${value}`).toBeGreaterThan(20)
    }
  })
})

describe('la board delle rose, documento 7 §10', () => {
  const SLOTS = { P: 3, D: 8, C: 8, A: 6 }
  // I nomi del bozzetto del §10, che sono tutti nel listone 2026-27 col ruolo
  // che il bozzetto gli dà — verificato sul dataset costruito, non a memoria.
  const cell = (slotRole: ClassicRole, price: number, name: string): BoardCell & { name: string } => ({
    slotRole,
    price,
    name,
  })

  it('dà a ogni ruolo tante righe quanti slot, quando nessuno sfora', () => {
    const { groups } = boardGrid(SLOTS, [[cell('P', 14, 'Meret')], [cell('D', 24, 'Bastoni')]])

    expect(groups.map((g) => [g.role, g.rows, g.beyond])).toEqual([
      ['P', 3, 0],
      ['D', 8, 0],
      ['C', 8, 0],
      ['A', 6, 0],
    ])
  })

  /**
   * §9 lascia a una lega il diritto di non avere portieri. Una fascia «P»
   * seguita da niente si legge come un guasto del disegno, non come una scelta.
   */
  it('salta il ruolo che non ha né slot né acquisti', () => {
    const { groups } = boardGrid({ P: 0, D: 8, C: 8, A: 6 }, [[cell('D', 31, 'Dimarco')]])

    expect(groups.map((g) => g.role)).toEqual(['D', 'C', 'A'])
  })

  it('lo disegna lo stesso se qualcuno ce l’ha comprato comunque', () => {
    const { groups, columns } = boardGrid({ P: 0, D: 8, C: 8, A: 6 }, [[cell('P', 9, 'Carnesecchi')]])

    expect(groups[0]).toEqual({ role: 'P', rows: 1, beyond: 1 })
    expect(columns[0].cells.P.map((c) => c?.name)).toEqual(['Carnesecchi'])
  })

  /**
   * L’ordine che il bozzetto del §10 stampa: `Meret 14` sopra `Falcone 3`. La
   * lettura è chi hai davanti, non in che ordine hai comprato.
   */
  it('ordina una fascia per prezzo pagato, dal più caro', () => {
    const { columns } = boardGrid(SLOTS, [
      [cell('P', 3, 'Falcone'), cell('P', 14, 'Meret'), cell('P', 2, 'Sportiello')],
    ])

    expect(columns[0].cells.P.map((c) => c?.name)).toEqual(['Meret', 'Falcone', 'Sportiello'])
  })

  /**
   * A parità di prezzo l’ordine dato resta, ed è `purchase.sequence` crescente
   * come lo consegna `auctionState`. Senza questo due giocatori pagati uguale si
   * scambierebbero di posto a ogni ridisegno — un movimento che il §7 non elenca
   * fra i quattro ammessi, in mezzo a un’asta dal vivo.
   */
  it('a parità di prezzo lascia le celle dove stavano', () => {
    const roster = [cell('D', 12, 'Gatti'), cell('D', 12, 'Bastoni'), cell('D', 12, 'Dimarco')]
    const { columns } = boardGrid(SLOTS, [roster])

    expect(columns[0].cells.D.slice(0, 3).map((c) => c?.name)).toEqual(['Gatti', 'Bastoni', 'Dimarco'])
  })

  it('riempie di celle vuote fino in fondo alla fascia', () => {
    const { columns } = boardGrid(SLOTS, [[cell('P', 14, 'Meret')]])

    expect(columns[0].cells.P).toHaveLength(3)
    expect(columns[0].cells.P.slice(1)).toEqual([null, null])
    expect(columns[0].cells.A).toEqual([null, null, null, null, null, null])
  })

  /**
   * L’invariante 11: la revisione lascia passare come avviso quello che l’asta
   * rifiuta come violazione. Il nono difensore deve **vedersi** — è l’anomalia
   * che il §4.10 esiste per mostrare — e la fascia cresce per tutte le colonne,
   * perché colonne che non si allineano non sono una board.
   */
  it('fa crescere la fascia per tutti quando una squadra sfora, e non perde nessuno', () => {
    const troppi = Array.from({ length: 9 }, (_, i) => cell('D', 30 - i, `difensore ${i + 1}`))
    const { groups, columns } = boardGrid(SLOTS, [troppi, [cell('D', 24, 'Bastoni')]])

    expect(groups.find((g) => g.role === 'D')).toEqual({ role: 'D', rows: 9, beyond: 1 })
    expect(columns[0].cells.D.filter(Boolean)).toHaveLength(9)
    expect(columns[1].cells.D).toHaveLength(9)
    expect(columns[1].cells.D.slice(1)).toEqual(Array(8).fill(null))
  })

  /**
   * Il ramo che nessuna mutazione poteva toccare finché stava nel componente:
   * `canStartAuction` chiede solo che il totale degli slot sia positivo, quindi
   * una lega senza portieri è ammessa. Lì `filled >= slots` diventa `0 >= 0`,
   * cioè vero per tutte e dieci le colonne, e la fascia — che esiste solo
   * perché la revisione ha lasciato passare un portiere — direbbe che ogni
   * squadra l'ha completata.
   */
  it('non dichiara completo un reparto che la lega non ha', () => {
    const { columns } = boardGrid({ P: 0, D: 8, C: 8, A: 6 }, [
      [cell('P', 9, 'Carnesecchi')],
      [cell('D', 24, 'Bastoni')],
    ])

    expect(columns[0].complete.P).toBe(false)
    expect(columns[1].complete.P).toBe(false)
  })

  it('dichiara completo il reparto pieno, e solo quello', () => {
    const pieni = Array.from({ length: 3 }, (_, i) => cell('P', 10 - i, `portiere ${i + 1}`))
    // Tre squadre sul filo del confronto: piena, **a uno dalla fine**, e a due.
    // Senza quella di mezzo `>= slots` e `>= slots - 1` si comportano uguale, e
    // la mutazione che sposta la soglia di uno sopravvive.
    const quasi = [cell('P', 9, 'Svilar'), cell('P', 4, 'Falcone')]
    const { columns } = boardGrid(SLOTS, [pieni, quasi, [cell('P', 14, 'Meret')]])

    expect(columns[0].complete).toEqual({ P: true, D: false, C: false, A: false })
    expect(columns[1].complete.P).toBe(false)
    expect(columns[2].complete.P).toBe(false)
  })

  it('regge una lega senza nemmeno un acquisto', () => {
    const { groups, columns } = boardGrid(SLOTS, [[], []])

    expect(groups.map((g) => g.rows)).toEqual([3, 8, 8, 6])
    expect(columns).toHaveLength(2)
    expect(columns[0].cells.P.every((c) => c === null)).toBe(true)
  })
})

/**
 * Il minimo di scienza del colore che serve a eseguire i numeri del documento 7
 * §3, invece di crederci.
 *
 * Sta nel file di test e non in `domain.ts` perché non è dominio: nessuna
 * schermata converte un colore in Lab: è uno strumento di verifica, e vive
 * accanto alla cosa che verifica. Non importa niente, quindi il guardrail del
 * documento 6 — i test girano su Node e non toccano il database — regge.
 */
type Vision = 'normale' | 'protanopia' | 'deuteranopia'

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const gamma = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)
const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

/** sRGB → XYZ (D65) → CIE Lab. */
function lab(rgb: readonly number[]): number[] {
  const [r, g, b] = rgb.map(linear)
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (841 / 108) * t + 4 / 29)
  const fx = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
  const fy = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const fz = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

function deltaE76(a: readonly number[], b: readonly number[]): number {
  const [la, lb] = [lab(a), lab(b)]
  return Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2])
}

/**
 * Protanopia e deuteranopia alla Viénot, in LMS (Hunt-Pointer-Estevez).
 * `normale` torna il colore com’è, così le tre visioni si scorrono in un ciclo
 * solo invece che con un ramo.
 */
const RGB_TO_LMS = [
  [0.31399022, 0.63951294, 0.04649755],
  [0.15537241, 0.75789446, 0.08670142],
  [0.01775239, 0.10944209, 0.87256922],
]
const LMS_TO_RGB = [
  [5.47221206, -4.6419601, 0.16963708],
  [-1.1252419, 2.29317094, -0.1678952],
  [0.02980165, -0.19318073, 1.16364789],
]
const COLLAPSE: Record<Exclude<Vision, 'normale'>, number[][]> = {
  protanopia: [[0, 1.05118294, -0.05116099], [0, 1, 0], [0, 0, 1]],
  deuteranopia: [[1, 0, 0], [0.9513092, 0, 0.04866992], [0, 0, 1]],
}
const apply = (m: number[][], v: readonly number[]): number[] =>
  m.map((row) => row.reduce((sum, k, i) => sum + k * v[i], 0))

function simulate(hex: string, vision: Vision): number[] {
  const rgb = channels(hex)
  if (vision === 'normale') return rgb
  const seen = apply(LMS_TO_RGB, apply(COLLAPSE[vision], apply(RGB_TO_LMS, rgb.map(linear))))
  return seen.map((c) => Math.min(1, Math.max(0, gamma(c))))
}

describe('lo spostamento di una squadra nell’ordine', () => {
  const teams = ['a', 'b', 'c', 'd']

  it('porta l’elemento dove è stato lasciato', () => {
    expect(move(teams, 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(move(teams, 3, 0)).toEqual(['d', 'a', 'b', 'c'])
  })

  it('non consuma né duplica nessuno', () => {
    expect(move(teams, 1, 3)).toHaveLength(teams.length)
    expect(new Set(move(teams, 1, 3)).size).toBe(teams.length)
  })

  it('lascia la lista com’è quando il gesto non ha spostato niente', () => {
    expect(move(teams, 2, 2)).toEqual(teams)
    expect(move(teams, 0, 9)).toEqual(teams)
    expect(move(teams, -1, 1)).toEqual(teams)
  })

  it('non tocca la lista che ha ricevuto', () => {
    const original = [...teams]
    move(teams, 0, 3)
    expect(teams).toEqual(original)
  })
})

/**
 * La guardia di `team.reorder`. Il vincolo `UNIQUE (league_id, order_index)` che
 * il CLAUDE.md dice di non togliere prenderebbe comunque un riordino monco — da
 * dentro la transazione, come `UNKNOWN`, che è esattamente il modo in cui un
 * rifiuto perde il proprio messaggio.
 */
describe('il riordino accetta solo un permutazione della lista vera', () => {
  it('accetta le stesse squadre in un altro ordine', () => {
    expect(permutationOf([1, 2, 3], [3, 1, 2])).toEqual([3, 1, 2])
  })

  it('rifiuta una squadra che non è di questa lega', () => {
    expect(permutationOf([1, 2, 3], [1, 2, 9])).toBeNull()
  })

  it('rifiuta una lista monca o gonfia', () => {
    expect(permutationOf([1, 2, 3], [1, 2])).toBeNull()
    expect(permutationOf([1, 2, 3], [1, 2, 3, 4])).toBeNull()
  })

  it('rifiuta un id ripetuto, che passerebbe un controllo di sola appartenenza', () => {
    expect(permutationOf([1, 2, 3], [1, 2, 2])).toBeNull()
    // Il caso che distingue davvero il multinsieme dall'insieme: qui ogni id di
    // una lista compare nell'altra, e nessuna delle due è un riordino dell'altra.
    expect(permutationOf([1, 1, 2], [1, 2, 2])).toBeNull()
  })
})

describe('i controlli di coerenza del wizard, documento 2 §4.3 passo 3', () => {
  const slots = DEFAULT_SLOTS

  /**
   * Il listone 2026-27, contato dall'app dopo l'import del file vero: 524
   * giocatori, che è il numero che il documento 2 §9 usa per il caso dello
   * storico vuoto. Inventarlo sarebbe l'errore che il CLAUDE.md descrive — un
   * fissato scelto a mano prova che la funzione guarda *qualcosa*, non che
   * guardi il caso vero. Qui la differenza si vede: i portieri sono 63, non i
   * 120 che verrebbero da immaginare "un quinto di 524".
   */
  const listone = { P: 63, D: 186, C: 187, A: 88 }

  it('tace su una lega normale: dieci squadre e la rosa predefinita', () => {
    expect(
      coherenceWarnings({ teams: 10, slots, budget: 500, minBid: 1, available: listone }),
    ).toEqual([])
  })

  it('dice quale ruolo non basta, con i due numeri', () => {
    // Quindici squadre da sei attaccanti sono 90 posti e il listone ne ha 88.
    // Non è un caso di scuola: è la lega a quindici che qualcuno propone ogni anno.
    const warnings = coherenceWarnings({
      teams: 15,
      slots,
      budget: 500,
      minBid: 1,
      available: listone,
    })
    expect(warnings).toContainEqual({
      code: 'NOT_ENOUGH_PLAYERS',
      role: 'A',
      needed: 90,
      available: 88,
    })
    // E solo quello: portieri, difensori e centrocampisti bastano ancora.
    expect(warnings.filter((w) => w.code === 'NOT_ENOUGH_PLAYERS')).toHaveLength(1)
  })

  it('sul filo non avvisa: esattamente quanti ne servono bastano', () => {
    // 21 squadre × 3 portieri sono 63, che è esattamente quanti ne ha il listone.
    const exact = coherenceWarnings({
      teams: 21,
      slots: { P: 3, D: 8, C: 8, A: 4 },
      budget: 5000,
      minBid: 1,
      available: listone,
    })
    expect(exact.filter((w) => w.code === 'NOT_ENOUGH_PLAYERS' && w.role === 'P')).toEqual([])
  })

  it('avvisa quando il budget non copre nemmeno gli slot alla puntata minima', () => {
    expect(
      coherenceWarnings({ teams: 10, slots, budget: 20, minBid: 1, available: listone }),
    ).toContainEqual({ code: 'BUDGET_BELOW_SLOTS', budget: 20, needed: 25 })
  })

  it('sul filo tace anche qui: 25 slot a 1 credito con 25 di budget si riempiono', () => {
    expect(
      coherenceWarnings({ teams: 10, slots, budget: 25, minBid: 1, available: listone }),
    ).toEqual([])
  })

  it('conta la puntata minima, non gli slot', () => {
    // 25 slot a 21 crediti sono 525: cinque più del budget predefinito.
    expect(
      coherenceWarnings({ teams: 10, slots, budget: 500, minBid: 21, available: listone }),
    ).toContainEqual({ code: 'BUDGET_BELOW_SLOTS', budget: 500, needed: 525 })
  })

  /**
   * Senza listone importato il controllo dei ruoli non ha dati, e tacere è
   * l’unica risposta onesta: «0 attaccanti disponibili» sarebbe un allarme falso
   * sulla schermata che meno se lo può permettere.
   */
  it('senza listone controlla solo il budget, e non inventa un ruolo vuoto', () => {
    const warnings = coherenceWarnings({
      teams: 10,
      slots,
      budget: 20,
      minBid: 1,
      available: null,
    })
    expect(warnings).toEqual([{ code: 'BUDGET_BELOW_SLOTS', budget: 20, needed: 25 }])
  })
})

/* T12. Gli obiettivi e i piani del documento 2 §4.6 e §4.7. */

describe('la fantamedia attesa, documento 1 §6', () => {
  const seasons = (fm: Record<string, [number, number] | null>) =>
    Object.fromEntries(
      Object.entries(fm).map(([id, v]) => [
        id,
        v === null
          ? { matchesRated: 0, fantaAvg: 0 }
          : { matchesRated: v[0], fantaAvg: v[1] },
      ]),
    )

  it('pesa le stagioni passate, la più recente di più', () => {
    const s = seasons({ '2023-24': [30, 5], '2024-25': [30, 6], '2025-26': [30, 7] })
    // (3·7 + 2·6 + 1·5) / 6
    expect(expectedFantaAvg(s, '2026-27')).toBeCloseTo(38 / 6, 10)
  })

  /**
   * Normalizzata sui pesi usati, non sul loro totale: con una stagione sola
   * esce quella stagione, non un terzo di essa.
   */
  it('con una stagione sola dà quella stagione', () => {
    expect(expectedFantaAvg(seasons({ '2025-26': [30, 7] }), '2026-27')).toBe(7)
  })

  /**
   * La riga della stagione in corso ce l'hanno **tutti** e porta zeri, non
   * null: senza l'esclusione tirerebbe giù la media di ogni giocatore del
   * listone, e il difetto sarebbe uniforme — cioè invisibile confrontando due
   * righe fra loro.
   */
  it('non conta la stagione in corso, che porta zeri', () => {
    const conZeri = seasons({ '2025-26': [30, 7], '2026-27': [0, 0] })
    expect(expectedFantaAvg(conZeri, '2026-27')).toBe(7)
  })

  it('e non la conta nemmeno quando è già cominciata', () => {
    const iniziata = seasons({ '2025-26': [30, 7], '2026-27': [3, 9] })
    expect(expectedFantaAvg(iniziata, '2026-27')).toBe(7)
  })

  it('salta una stagione non giocata', () => {
    const s = seasons({ '2024-25': [30, 6], '2025-26': [0, 0] })
    expect(expectedFantaAvg(s, '2026-27')).toBe(6)
  })

  it('senza storico non c’è attesa', () => {
    expect(expectedFantaAvg(seasons({ '2026-27': [0, 0] }), '2026-27')).toBeNull()
    expect(expectedFantaAvg({}, '2026-27')).toBeNull()
  })

  it('guarda al massimo tre stagioni indietro', () => {
    const quattro = seasons({
      '2022-23': [30, 1],
      '2023-24': [30, 5],
      '2024-25': [30, 6],
      '2025-26': [30, 7],
    })
    const tre = seasons({ '2023-24': [30, 5], '2024-25': [30, 6], '2025-26': [30, 7] })
    expect(expectedFantaAvg(quattro, '2026-27')).toBe(expectedFantaAvg(tre, '2026-27'))
  })
})

describe('la finestra sul passato recente, documento 1 §6', () => {
  /**
   * Il caso che ha prodotto il difetto, coi numeri veri del listone 2026-27:
   * la riga della stagione in corso **non è vuota e non è di zeri**, porta le
   * prime due giornate — 328 giocatori su 524 ne hanno almeno una. Un attaccante
   * con tre gol nella sua unica presenza aveva `bonus_index` 9, e col peso degli
   * attaccanti diventava il miglior giocatore d'Italia per un fattore due.
   */
  it('non guarda la stagione in corso, nemmeno quando ha già delle partite', () => {
    const w = pastWindow(
      {
        '2025-26': { matchesRated: 30, fantaAvg: 7, avgVote: 6.2 },
        '2026-27': { matchesRated: 1, fantaAvg: 17.5, avgVote: 8.5 },
      },
      '2026-27',
    )
    expect(w?.fantaAvg).toBe(7)
    expect(w?.avgVote).toBe(6.2)
  })

  it('media i contatori con i pesi della recenza', () => {
    const w = pastWindow(
      {
        '2024-25': { matchesRated: 10, fantaAvg: 6, yellowCards: 6 },
        '2025-26': { matchesRated: 30, fantaAvg: 7, yellowCards: 2 },
      },
      '2026-27',
    )
    // (3·30 + 2·10) / 5 e (3·2 + 2·6) / 5
    expect(w?.matchesRated).toBeCloseTo(110 / 5, 10)
    expect(w?.yellowCards).toBeCloseTo(18 / 5, 10)
  })

  /**
   * Ogni campo si media sulle stagioni che **ce l'hanno**. Le quattro colonne di
   * FBref non esistono per gli anni in cui lo stadio non era stato eseguito, e
   * contarle come zero direbbe «non è mai partito titolare» di chi lo era.
   */
  it('un campo assente in una stagione non tira giù le altre', () => {
    const w = pastWindow(
      {
        '2024-25': { matchesRated: 30, fantaAvg: 6, starts: null },
        '2025-26': { matchesRated: 30, fantaAvg: 7, starts: 28 },
      },
      '2026-27',
    )
    expect(w?.starts).toBe(28)
  })

  /**
   * Una stagione **più recente** di quella scelta non è passato.
   *
   * Il caso arriva dal selettore di stagione del §4.4: con due listoni
   * importati si può guardare il 2025-26, e allora il 2026-27 è un futuro che
   * l'ordinamento decrescente metterebbe al peso massimo. Escludere «tutto
   * tranne quella scelta» non basta: bisogna guardare solo indietro.
   */
  it('non guarda le stagioni più recenti di quella scelta', () => {
    const w = pastWindow(
      {
        '2024-25': { matchesRated: 30, fantaAvg: 6 },
        '2025-26': { matchesRated: 30, fantaAvg: 7 },
        '2026-27': { matchesRated: 2, fantaAvg: 15 },
      },
      '2025-26',
    )
    expect(w?.fantaAvg).toBe(6)
  })

  it('salta una stagione senza partite, e senza nessuna torna null', () => {
    expect(pastWindow({ '2025-26': { matchesRated: 0, fantaAvg: null } }, '2026-27')).toBeNull()
    expect(pastWindow({}, '2026-27')).toBeNull()
  })

  it('la fantamedia attesa è la finestra letta su un campo solo', () => {
    const stats = { '2024-25': { matchesRated: 30, fantaAvg: 6 }, '2025-26': { matchesRated: 30, fantaAvg: 7 } }
    expect(expectedFantaAvg(stats, '2026-27')).toBe(pastWindow(stats, '2026-27')?.fantaAvg)
  })
})

describe('i pesi del punteggio, documento 1 §6', () => {
  it('senza modificatore di difesa i gol subiti non pesano', () => {
    expect(weightsFor('P', false).conceded).toBe(0)
    expect(weightsFor('P', true).conceded).toBeGreaterThan(0)
  })

  it('e non pesano mai per gli altri ruoli, modificatore o no', () => {
    for (const role of ['D', 'C', 'A'] as ClassicRole[]) {
      expect(weightsFor(role, true).conceded).toBe(0)
    }
  })

  /**
   * «Per i portieri conta la MV pura», e si prova sulla formula invece che sul
   * peso: `FM − (FM − MV)` è la MV.
   *
   * Il peso ovvio — zero — è sbagliato, e sbagliato in un modo che si vede: la
   * fantamedia di un portiere contiene già i gol subiti, quindi col
   * modificatore acceso il sesto termine li toglieva una seconda volta, e in
   * cima alla colonna finivano le riserve che non ne avevano presi perché non
   * avevano giocato.
   */
  it('per i portieri il punteggio parte dalla MV, non dalla FM', () => {
    const portiere = {
      expectedFantaAvg: 5.4,
      reliability: null,
      bonusIndex: 5.4 - 6.3,
      startShare: null,
      malusRate: null,
      concededPerMatch: null,
    }
    expect(playerScore(portiere, weightsFor('P', false))).toBeCloseTo(6.3, 10)
  })

  it('e per gli attaccanti il bonus pesa più che per i difensori', () => {
    expect(weightsFor('A', false).bonus).toBeGreaterThan(weightsFor('D', false).bonus)
  })

  it('una lega può cambiare un ruolo solo e tenere gli altri', () => {
    const w = weightsFor('A', false, { A: { bonus: 9 } })
    expect(w.bonus).toBe(9)
    expect(w.reliability).toBe(DEFAULT_WEIGHTS.A.reliability)
    expect(weightsFor('D', false, { A: { bonus: 9 } })).toEqual({
      ...DEFAULT_WEIGHTS.D,
      conceded: 0,
    })
  })
})

describe('il punteggio sintetico, documento 1 §6', () => {
  const pieno = {
    expectedFantaAvg: 7,
    reliability: 0.5,
    bonusIndex: 2,
    startShare: 0.8,
    malusRate: 0.1,
    concededPerMatch: 1.2,
  }

  it('somma i termini con i loro segni', () => {
    const w = { fantaAvg: 1, reliability: 2, bonus: 1, starts: 1, malus: 1, conceded: 1 }
    // 7 + 1 + 2 + 0.8 − 0.1 − 1.2
    expect(playerScore(pieno, w)).toBeCloseTo(9.5, 10)
  })

  it('senza fantamedia attesa non c’è punteggio', () => {
    expect(playerScore({ ...pieno, expectedFantaAvg: null }, DEFAULT_WEIGHTS.A)).toBeNull()
  })

  /**
   * Un termine che manca vale zero e non riscala il resto: riscalando, il
   * punteggio di chi ha i dati FBref e di chi non li ha starebbero su due
   * scale diverse dentro la stessa colonna ordinabile.
   */
  it('un termine che manca vale zero, non riscala gli altri', () => {
    const senzaFbref = { ...pieno, startShare: null }
    const w = weightsFor('C', false)
    expect(playerScore(senzaFbref, w)).toBeCloseTo(
      (playerScore(pieno, w) as number) - 0.8 * w.starts,
      10,
    )
  })

  it('resta sulla scala di una fantamedia', () => {
    const forte = playerScore(pieno, weightsFor('A', false)) as number
    expect(forte).toBeGreaterThan(5)
    expect(forte).toBeLessThan(14)
  })
})

describe('la ripartizione a resti maggiori', () => {
  it('somma sempre al totale, qualunque siano i pesi', () => {
    for (const total of [0, 1, 7, 100, 4000]) {
      for (const weights of [[1], [1, 1, 1], [3, 1], [10, 3, 3, 3], [1, 2, 3, 4, 5]]) {
        expect(shareOut(total, weights).reduce((n, v) => n + v, 0)).toBe(total)
      }
    }
  })

  it('divide in proporzione', () => {
    expect(shareOut(100, [3, 1])).toEqual([75, 25])
  })

  /** I resti vanno a chi ha perso di più arrotondando, non al primo che capita. */
  it('il credito che avanza va a chi ci ha rimesso di più', () => {
    // 10 diviso [1,1,1] è 3.33 a testa: due ne prendono 3, uno 4.
    expect(shareOut(10, [1, 1, 1])).toEqual([4, 3, 3])
    // 7 diviso [5,2]: 5 e 2 esatti, nessun resto da assegnare.
    expect(shareOut(7, [5, 2])).toEqual([5, 2])
  })

  /**
   * Resti **diversi**, che è il caso che decide il verso dell'ordinamento.
   *
   * Con pesi uguali i resti sono uguali e l'ordine non conta: la mutazione che
   * dà l'avanzo a chi ha perso meno sopravviveva a tutti i fissati di sopra,
   * perché nessuno le dava un resto da confrontare.
   *
   * 10 diviso [1, 2, 4] fa 1,43 · 2,86 · 5,71: interi 1 · 2 · 5, ne avanzano 2,
   * e vanno ai resti più grossi — 0,86 e 0,71, cioè il secondo e il terzo.
   */
  it('l’avanzo va ai resti più grossi, non ai più piccoli', () => {
    expect(shareOut(10, [1, 2, 4])).toEqual([1, 3, 6])
  })

  it('a parità di resto sceglie sempre lo stesso, non «il primo che capita»', () => {
    expect(shareOut(10, [1, 1, 1])).toEqual(shareOut(10, [1, 1, 1]))
    expect(shareOut(5, [1, 1])).toEqual([3, 2])
  })

  it('senza pesi non distribuisce niente', () => {
    expect(shareOut(100, [0, 0, 0])).toEqual([0, 0, 0])
    expect(shareOut(100, [])).toEqual([])
  })
})

describe('il prezzo atteso, documento 1 §6', () => {
  const mercato = { budget: 500, teams: 8, slots: { P: 3, D: 8, C: 8, A: 6 }, minBid: 1 }

  /** Tanti giocatori quanti ne servono a riempire ogni ruolo, più una coda. */
  const listone = (): PricedPlayer[] => {
    const out: PricedPlayer[] = []
    let id = 0
    for (const [role, quota] of [
      ['P', 10],
      ['D', 30],
      ['C', 30],
      ['A', 25],
    ] as [ClassicRole, number][]) {
      for (let i = 0; i < quota + 40; i++) {
        id += 1
        out.push({ id, role, score: 10 - i * 0.1, quotazione: Math.max(1, quota - i) })
      }
    }
    return out
  }

  const dentroGliSlot = (players: PricedPlayer[]) =>
    CLASSIC_ROLES.flatMap((role) =>
      players
        .filter((p) => p.role === role)
        .sort((a, b) => (b.score as number) - (a.score as number))
        .slice(0, mercato.slots[role] * mercato.teams),
    )

  /**
   * Il criterio del task: la somma dei prezzi attesi sui giocatori che stanno
   * negli slot **è** i crediti della lega. Esatta, non vicina.
   *
   * La prima versione arrotondava ogni quota per conto suo e chiedeva uno
   * scarto «entro un credito a giocatore»: su duecento slot vuol dire il 5% del
   * monte, e gonfiando i crediti del 4% il test passava lo stesso. Lo scarto
   * vero era 1, ma era 1 per quella configurazione — a tre squadre faceva 1499
   * su 1500 e a dodici 6004 su 6000. Con la ripartizione a resti maggiori non è
   * più una coincidenza da tollerare.
   */
  it('la somma dei prezzi è i crediti della lega, esatti', () => {
    const players = listone()
    const prezzi = expectedPrices(players, mercato)
    const somma = dentroGliSlot(players).reduce((n, p) => n + (prezzi.get(p.id) as number), 0)
    expect(somma).toBe(mercato.budget * mercato.teams)
  })

  /** E per una lega qualunque, non per quella su cui il fissato è stato scritto. */
  it('con qualunque numero di squadre e qualunque budget', () => {
    const players = listone()
    for (const teams of [2, 3, 4, 8, 12]) {
      for (const budget of [200, 500, 1000]) {
        const suo = { ...mercato, teams, budget }
        const prezzi = expectedPrices(players, suo)
        const dentro = CLASSIC_ROLES.flatMap((role) =>
          players
            .filter((p) => p.role === role)
            .sort((a, b) => (b.score as number) - (a.score as number))
            .slice(0, suo.slots[role] * suo.teams),
        )
        const somma = dentro.reduce((n, p) => n + (prezzi.get(p.id) as number), 0)
        expect({ teams, budget, somma }).toEqual({ teams, budget, somma: budget * teams })
      }
    }
  })

  it('la fetta di un ruolo segue le quotazioni del listone, non una percentuale scritta', () => {
    const players = listone()
    const magri = players.map((p) => (p.role === 'P' ? { ...p, quotazione: 1 } : p))
    const conPortieriCari = expectedPrices(players, mercato)
    const conPortieriMagri = expectedPrices(magri, mercato)
    const primoPortiere = players.find((p) => p.role === 'P') as PricedPlayer
    expect(conPortieriMagri.get(primoPortiere.id)).toBeLessThan(
      conPortieriCari.get(primoPortiere.id) as number,
    )
  })

  it('chi sta sotto il taglio vale la puntata minima', () => {
    const players = listone()
    const prezzi = expectedPrices(players, mercato)
    const fuori = players
      .filter((p) => p.role === 'P')
      .sort((a, b) => (b.score as number) - (a.score as number))
      .at(-1) as PricedPlayer
    expect(prezzi.get(fuori.id)).toBe(mercato.minBid)
  })

  /**
   * Chi non ha punteggio non ha prezzo: il prezzo si ricava dal punteggio, e un
   * «1» sicuro accanto a una colonna vuota sarebbe la riga che afferma di
   * sapere una cosa che ha appena detto di non sapere.
   */
  it('ma chi non ha punteggio non ha nemmeno un prezzo', () => {
    const senza: PricedPlayer[] = [{ id: 99, role: 'A', score: null, quotazione: 200 }]
    expect(expectedPrices(senza, mercato).has(99)).toBe(false)
  })

  it('un prezzo non scende mai sotto la puntata minima', () => {
    const prezzi = expectedPrices(listone(), { ...mercato, minBid: 3 })
    for (const prezzo of prezzi.values()) expect(prezzo).toBeGreaterThanOrEqual(3)
  })

  it('senza quotazioni non c’è distribuzione, e vale tutto la minima', () => {
    const players = listone().map((p) => ({ ...p, quotazione: 0 }))
    const prezzi = expectedPrices(players, mercato)
    expect([...prezzi.values()].every((v) => v === mercato.minBid)).toBe(true)
  })
})

describe('le intestazioni della board obiettivi, documento 2 §4.6', () => {
  const targets = [
    { roleClassic: 'A' as const, tier: 1, maxPrice: 120 },
    { roleClassic: 'A' as const, tier: 2, maxPrice: 60 },
    { roleClassic: 'D' as const, tier: 1, maxPrice: 40 },
    // Segnato con la stella e mai prezzato: esiste, e non aggiunge crediti.
    { roleClassic: 'D' as const, tier: null, maxPrice: null },
  ]

  it('conta gli obiettivi di ogni ruolo, fascia o non fascia', () => {
    const totals = targetTotals(targets, 500)
    expect(totals.A.count).toBe(2)
    expect(totals.D.count).toBe(2)
    expect(totals.P.count).toBe(0)
  })

  it('somma i prezzi massimi che ci sono, e tratta i mancanti come mancanti', () => {
    const totals = targetTotals(targets, 500)
    expect(totals.A.maxPriceTotal).toBe(180)
    // 40 e non 40 più qualcosa: l'obiettivo senza prezzo non ne inventa uno.
    expect(totals.D.maxPriceTotal).toBe(40)
  })

  it('pesa la somma sul budget', () => {
    expect(targetTotals(targets, 500).A.budgetShare).toBeCloseTo(0.36)
  })

  it('senza budget non finge una percentuale', () => {
    expect(targetTotals(targets, 0).A.budgetShare).toBeNull()
  })
})

/**
 * «È esattamente l'errore che si fa preparando l'asta»: otto prime scelte sono
 * sostenibili un reparto alla volta e insostenibili insieme. Per questo la somma
 * attraversa i ruoli invece di fermarsi dentro ciascuno.
 */
describe('l’avviso sulla fascia 1, documento 2 §4.6', () => {
  const budget = 500

  it('somma la fascia 1 di tutti i ruoli, non di uno solo', () => {
    const targets = [
      { roleClassic: 'A' as const, tier: 1, maxPrice: 200 },
      { roleClassic: 'C' as const, tier: 1, maxPrice: 200 },
      { roleClassic: 'D' as const, tier: 1, maxPrice: 150 },
    ]
    expect(tierOneOverBudget(targets, budget)).toEqual({ total: 550, budget: 500 })
  })

  it('guarda solo la fascia 1', () => {
    const targets = [
      { roleClassic: 'A' as const, tier: 1, maxPrice: 300 },
      { roleClassic: 'C' as const, tier: 2, maxPrice: 300 },
      { roleClassic: 'D' as const, tier: null, maxPrice: 300 },
    ]
    expect(tierOneOverBudget(targets, budget)).toBeNull()
  })

  it('sul filo tace: spendere esattamente il budget non è sforare', () => {
    const targets = [{ roleClassic: 'A' as const, tier: 1, maxPrice: 500 }]
    expect(tierOneOverBudget(targets, budget)).toBeNull()
  })

  it('senza obiettivi non ha niente da dire', () => {
    expect(tierOneOverBudget([], budget)).toBeNull()
  })
})

describe('la barra del piano, documento 2 §4.7', () => {
  const slots = { P: 1, D: 2, C: 2, A: 1 }

  it('dice speso, residuo e media per slot rimanente', () => {
    const totals = planTotals(
      [
        { slotRole: 'A' as const, estPrice: 200 },
        { slotRole: 'D' as const, estPrice: 100 },
      ],
      slots,
      500,
    )
    expect(totals.spent).toBe(300)
    expect(totals.remaining).toBe(200)
    expect(totals.slotsFilled).toBe(2)
    expect(totals.slotsLeft).toBe(4)
    expect(totals.perSlot).toBe(50)
  })

  /** La stessa guardia che l'invariante 5 mette sulla puntata massima. */
  it('a rosa piena non divide per zero: la media non esiste', () => {
    const full = [
      { slotRole: 'P' as const, estPrice: 10 },
      { slotRole: 'D' as const, estPrice: 10 },
      { slotRole: 'D' as const, estPrice: 10 },
      { slotRole: 'C' as const, estPrice: 10 },
      { slotRole: 'C' as const, estPrice: 10 },
      { slotRole: 'A' as const, estPrice: 10 },
    ]
    expect(planTotals(full, slots, 500).perSlot).toBeNull()
  })

  it('un piano vuoto ha tutto il budget su tutti gli slot', () => {
    const totals = planTotals([], slots, 500)
    expect(totals.slotsLeft).toBe(6)
    expect(totals.perSlot).toBeCloseTo(500 / 6)
  })

  /**
   * Il caso che nasce da solo: l'invariante 16 lascia modificare gli slot in
   * `pre_auction`, quindi un piano da otto difensori sopravvive a chi porta i
   * difensori a sei. I due di troppo non occupano nessuna casella, e non devono
   * occuparne nemmeno nel conto — altrimenti la barra dichiara piena una rosa
   * che la griglia non riesce a disegnare.
   */
  it('non conta come riempito chi è oltre gli slot del suo ruolo', () => {
    const tooMany = [
      { slotRole: 'D' as const, estPrice: 10 },
      { slotRole: 'D' as const, estPrice: 10 },
      { slotRole: 'D' as const, estPrice: 10 },
    ]
    const totals = planTotals(tooMany, slots, 500)
    expect(totals.slotsFilled).toBe(2)
    expect(totals.slotsLeft).toBe(4)
    // Speso resta quello vero: i crediti del terzo difensore sono impegnati lo
    // stesso, ed è proprio quello che rende il piano da sistemare.
    expect(totals.spent).toBe(30)
  })
})

/**
 * Il peso di ogni reparto sul budget: la riga che la vista Piani scrive accanto
 * a ogni etichetta di ruolo, come la board del §4.6 la scrive in cima a ogni
 * colonna.
 */
describe('quanto pesa ogni reparto di un piano, documento 2 §4.7', () => {
  const slots = { P: 1, D: 2, C: 2, A: 1 }

  it('dà a ogni reparto quello che ha speso e la sua quota di budget', () => {
    const totals = planTotals(
      [
        { slotRole: 'P' as const, estPrice: 20 },
        { slotRole: 'D' as const, estPrice: 60 },
        { slotRole: 'C' as const, estPrice: 130 },
        { slotRole: 'A' as const, estPrice: 250 },
      ],
      slots,
      500,
    )
    expect(totals.byRole.P).toEqual({ spent: 20, budgetShare: 0.04 })
    expect(totals.byRole.D).toEqual({ spent: 60, budgetShare: 0.12 })
    expect(totals.byRole.C).toEqual({ spent: 130, budgetShare: 0.26 })
    expect(totals.byRole.A).toEqual({ spent: 250, budgetShare: 0.5 })
  })

  /**
   * L'invariante che tiene insieme i due numeri della schermata: la barra dice
   * «speso 500» e le quattro righe sotto dicono da dove vengono. Se non
   * tornassero sarebbero due cifre che si contraddicono a otto centimetri l'una
   * dall'altra, e nessuna delle due fallirebbe da sola.
   */
  it('la somma dei quattro reparti è lo speso', () => {
    const totals = planTotals(
      [
        { slotRole: 'P' as const, estPrice: 20 },
        { slotRole: 'D' as const, estPrice: 60 },
        { slotRole: 'D' as const, estPrice: 40 },
        { slotRole: 'D' as const, estPrice: 30 },
        { slotRole: 'C' as const, estPrice: 100 },
        { slotRole: 'A' as const, estPrice: 250 },
      ],
      slots,
      500,
    )
    const summed = CLASSIC_ROLES.reduce((sum, role) => sum + totals.byRole[role].spent, 0)
    expect(summed).toBe(totals.spent)
    expect(summed).toBe(500)
  })

  /**
   * Lo stesso motivo per cui `spent` li conta già, due casi più su: i crediti
   * del terzo difensore sono impegnati anche se la sua casella non esiste.
   * Escluderli terrebbe in piedi la griglia e farebbe cadere l'aritmetica.
   */
  it('conta anche chi è oltre gli slot del suo ruolo', () => {
    const totals = planTotals(
      [
        { slotRole: 'D' as const, estPrice: 60 },
        { slotRole: 'D' as const, estPrice: 40 },
        { slotRole: 'D' as const, estPrice: 30 },
      ],
      slots,
      500,
    )
    expect(totals.byRole.D.spent).toBe(130)
    expect(totals.byRole.D.budgetShare).toBe(0.26)
  })

  /**
   * La stessa guardia di `targetTotals`, e non è un ramo irraggiungibile:
   * `contracts.ts` accetta `budget` da 0 in su di proposito. Una quota su zero
   * budget non è piccola, non esiste.
   */
  it('senza budget non esiste nessuna quota', () => {
    const totals = planTotals([{ slotRole: 'A' as const, estPrice: 250 }], slots, 0)
    expect(totals.byRole.A.budgetShare).toBeNull()
    expect(totals.byRole.A.spent).toBe(250)
  })

  it('un reparto vuoto pesa zero, e lo dice invece di tacere', () => {
    const totals = planTotals([{ slotRole: 'A' as const, estPrice: 250 }], slots, 500)
    expect(totals.byRole.P).toEqual({ spent: 0, budgetShare: 0 })
  })
})

/**
 * T13. La tabella del documento 6 §4, riga per riga.
 *
 * Scritti prima del servizio, che è l'ordine che il §7 impone: «le funzioni pure
 * sono la definizione di cosa è corretto, e scrivere il servizio prima significa
 * scoprire le regole mentre si scrive il codice che le applica».
 *
 * Sono anche i test che il criterio di completamento di T13 nomina — «la puntata
 * massima a rosa quasi completa e la regola di completabilità» — e gli unici in
 * tutta la suite che riguardano la sera per cui l'app esiste.
 */
describe('la puntata massima, invariante 5', () => {
  /** Una rosa da 25 slot, con quanti ne ha già presi e quanti crediti restano. */
  const roster = (credits: number, filled: Partial<Record<ClassicRole, number>>): RosterState => ({
    credits,
    slots: DEFAULT_SLOTS,
    filled: { P: 0, D: 0, C: 0, A: 0, ...filled },
  })

  it('con un solo slot libero vale tutti i crediti', () => {
    // 24 slot su 25 occupati: non deve tenere niente da parte.
    expect(maxBid(roster(40, { P: 3, D: 8, C: 8, A: 5 }), 1)).toBe(40)
  })

  it('con cinque slot liberi tiene da parte i quattro che restano', () => {
    expect(maxBid(roster(40, { P: 3, D: 8, C: 6, A: 3 }), 1)).toBe(36)
  })

  /**
   * La riga in grassetto del documento 6 §4, e la ragione per cui la guardia
   * esiste: senza, la formula tornerebbe `crediti + min_bid` — quaranta crediti
   * diventerebbero quarantuno proprio sulla squadra che non può più comprare.
   */
  it('a rosa completa vale zero, non i crediti più la puntata minima', () => {
    expect(maxBid(roster(40, { P: 3, D: 8, C: 8, A: 6 }), 1)).toBe(0)
  })

  it('vale zero anche con una rosa più che completa', () => {
    // Non capita, ma se capitasse `free` sarebbe negativo e la formula
    // restituirebbe più dei crediti disponibili.
    expect(maxBid(roster(40, { P: 4, D: 8, C: 8, A: 6 }), 1)).toBe(0)
  })

  it('conta la puntata minima della lega, non uno', () => {
    // 5 slot liberi a puntata minima 3: 40 − 4×3 = 28.
    expect(maxBid(roster(40, { P: 3, D: 8, C: 6, A: 3 }), 3)).toBe(28)
  })

  it('non promette crediti che non ci sono', () => {
    expect(maxBid(roster(0, { P: 3, D: 8, C: 8, A: 5 }), 1)).toBe(0)
  })

  /**
   * Il pavimento a zero, e il caso che ci arriva davvero.
   *
   * Durante l'asta non capita: l'invariante 4 rifiuta l'acquisto che ci porta. Ma
   * la revisione ci arriva, perché l'invariante 11 lascia passare proprio quelle
   * violazioni come segnalazioni — e una puntata massima negativa a schermo non
   * vuol dire niente.
   */
  it('a crediti insufficienti per gli slot liberi resta a zero, non va sotto', () => {
    // 5 crediti, 10 slot liberi, puntata minima 1: la formula darebbe −4.
    expect(maxBid(roster(5, { P: 3, D: 8, C: 4, A: 0 }), 1)).toBe(0)
  })
})

/**
 * L'invariante 8. Non è aritmetica su una rosa ma sulla lega, e sta qui per la
 * stessa ragione: il servizio che apre l'asta deve poterla chiedere, e un test
 * su Node deve poterla verificare.
 */
describe('quando si può aprire l’asta, invariante 8', () => {
  it('vuole almeno due squadre', () => {
    expect(canStartAuction({ teams: 2, slots: DEFAULT_SLOTS })).toBe(true)
    expect(canStartAuction({ teams: 1, slots: DEFAULT_SLOTS })).toBe(false)
    expect(canStartAuction({ teams: 0, slots: DEFAULT_SLOTS })).toBe(false)
  })

  it('vuole degli slot: una rosa di soli zeri non ha niente da battere', () => {
    expect(canStartAuction({ teams: 10, slots: { P: 0, D: 0, C: 0, A: 0 } })).toBe(false)
    expect(canStartAuction({ teams: 10, slots: { P: 1, D: 0, C: 0, A: 0 } })).toBe(true)
  })
})

describe('gli slot liberi', () => {
  it('somma i quattro ruoli', () => {
    expect(
      freeSlots({ credits: 0, slots: DEFAULT_SLOTS, filled: { P: 1, D: 2, C: 0, A: 0 } }),
    ).toBe(22)
  })

  it('a rosa completa è zero', () => {
    expect(freeSlots({ credits: 0, slots: DEFAULT_SLOTS, filled: DEFAULT_SLOTS })).toBe(0)
  })
})

describe('il pavimento e la riserva di una puntata, spec §8', () => {
  /**
   * `bidBounds` esiste per separare due numeri che fino a oggi erano lo stesso:
   * il **pavimento**, sotto cui il prezzo non scende, e la **riserva**, che
   * `maxBid` tiene da parte per gli slot ancora vuoti.
   *
   * Il ramo `league` ha per costruzione `floor === reserve`, quindi uno scambio
   * fra i due campi lì dentro è invisibile — è la trappola dei due campi di un
   * fissato con lo stesso valore. È il ramo `repurchase` a dover portare due
   * numeri diversi, e li porta: 47 contro 1.
   */

  it('senza uno svincolo di quella squadra il pavimento è il minimo dell’annata', () => {
    expect(bidBounds(1, null)).toEqual({ floor: 1, reserve: 1, floorFrom: 'league' })
    expect(bidBounds(12, null)).toEqual({ floor: 12, reserve: 12, floorFrom: 'league' })
  })

  it('con uno svincolo di quella squadra il pavimento è la cifra pagata, e la riserva no', () => {
    // I due campi valgono numeri diversi apposta: qui uno scambio si vede.
    expect(bidBounds(1, 47)).toEqual({ floor: 47, reserve: 1, floorFrom: 'repurchase' })
  })

  it('una cifra pagata sotto il minimo non abbassa il pavimento', () => {
    // La revisione permette un acquisto a 0 — il CHECK dello schema si chiama
    // `purchase_price` e dice `price >= 0`, non `>= min_bid` — quindi un
    // pavimento preso alla lettera nascerebbe sotto il minimo legale.
    expect(bidBounds(5, 3)).toEqual({ floor: 5, reserve: 5, floorFrom: 'league' })
    expect(bidBounds(5, 0)).toEqual({ floor: 5, reserve: 5, floorFrom: 'league' })
  })

  it('una cifra pagata uguale al minimo non è un riacquisto', () => {
    // Il numero sarebbe lo stesso; a cambiare sarebbe soltanto la frase del
    // rifiuto, che direbbe «per riprenderlo serve la stessa cifra» dove la cifra
    // è la puntata minima di tutti. `<=` e non `<`.
    expect(bidBounds(5, 5)).toEqual({ floor: 5, reserve: 5, floorFrom: 'league' })
  })
})

describe('il controllo di un acquisto, documento 6 §4', () => {
  const roster = (credits: number, filled: Partial<Record<ClassicRole, number>>): RosterState => ({
    credits,
    slots: DEFAULT_SLOTS,
    filled: { P: 0, D: 0, C: 0, A: 0, ...filled },
  })
  const codes = (v: Violation[]): string[] => v.map((x) => x.code)

  /**
   * I due limiti scritti a mano e non prodotti da `bidBounds`.
   *
   * Di proposito: questi test fissano il contratto di `checkPurchase`, e
   * passargli l'uscita dell'altra funzione li farebbe dipendere da lei — una
   * mutazione a `bidBounds` li farebbe cadere qui invece che nel `describe` che
   * esiste per prenderla, e un difetto verrebbe segnalato due volte dal posto
   * sbagliato.
   */
  const leagueFloor = (minBid: number): BidBounds => ({
    floor: minBid,
    reserve: minBid,
    floorFrom: 'league',
  })
  const repurchaseFloor = (paid: number, minBid: number): BidBounds => ({
    floor: paid,
    reserve: minBid,
    floorFrom: 'repurchase',
  })

  it('lascia passare un acquisto sostenibile', () => {
    expect(checkPurchase(roster(500, {}), 'A', 47, leagueFloor(1), 'blocking')).toEqual([])
  })

  /**
   * Le due righe del documento 6 §4, con i suoi numeri: «20 crediti, 15 slot
   * liberi, prezzo 19 → violazione di completabilità» e «prezzo 5 → nessuna
   * violazione».
   *
   * Il fissato è costruito per avere esattamente quei quindici slot liberi, e non
   * per assomigliarci: la completabilità dell'invariante 4 e la puntata massima
   * della 5 sono la stessa aritmetica, 20 − 14×1 = 6, e quel 6 esiste solo con
   * quel numero di slot. Un commento che cita numeri diversi da quelli eseguiti è
   * una specifica che non è più tale.
   */
  it('rifiuta un prezzo che lascerebbe la rosa incompletabile', () => {
    const r = roster(20, { P: 3, D: 5, C: 2, A: 0 })
    expect(freeSlots(r)).toBe(15)
    expect(maxBid(r, 1)).toBe(6)
    expect(codes(checkPurchase(r, 'A', 19, leagueFloor(1), 'blocking'))).toEqual(['EXCEEDS_MAX_BID'])
  })

  it('e lascia passare il prezzo 5 della riga accanto', () => {
    expect(
      checkPurchase(roster(20, { P: 3, D: 5, C: 2, A: 0 }), 'A', 5, leagueFloor(1), 'blocking'),
    ).toEqual([])
  })

  // Cinque slot liberi invece di quindici: la massima sale a 16, ed è il confine
  // che il servizio ha poi confermato sul database vero.
  it('sul filo passa: la puntata massima esatta è ammessa', () => {
    const r = roster(20, { P: 3, D: 8, C: 8, A: 1 })
    expect(freeSlots(r)).toBe(5)
    expect(maxBid(r, 1)).toBe(16)
    expect(checkPurchase(r, 'A', 16, leagueFloor(1), 'blocking')).toEqual([])
    expect(codes(checkPurchase(r, 'A', 17, leagueFloor(1), 'blocking'))).toEqual(['EXCEEDS_MAX_BID'])
  })

  it('rifiuta un ruolo con gli slot pieni', () => {
    expect(codes(checkPurchase(roster(500, { A: 6 }), 'A', 10, leagueFloor(1), 'blocking'))).toContain(
      'ROLE_SLOTS_FULL',
    )
  })

  it('rifiuta un prezzo sotto la puntata minima', () => {
    expect(codes(checkPurchase(roster(500, {}), 'A', 0, leagueFloor(1), 'blocking'))).toContain('BELOW_MIN_BID')
  })

  /**
   * Prezzo oltre i crediti: due righe del documento 2 §7 si sovrappongono, e ne
   * esce una sola. «Real Fanta ha 218 crediti» dice la cosa più grossa; «può
   * arrivare a 205» sarebbe vero e più preciso, e messo accanto all'altro
   * sembrerebbe che il problema siano tredici crediti invece di ottanta.
   */
  it('dice i crediti quando il prezzo li supera, e non anche la puntata massima', () => {
    expect(codes(checkPurchase(roster(100, { A: 1 }), 'A', 300, leagueFloor(1), 'blocking'))).toEqual([
      'INSUFFICIENT_CREDITS',
    ])
  })

  it('porta i numeri che il messaggio dovrà scrivere', () => {
    const [violation] = checkPurchase(
      roster(20, { P: 3, D: 5, C: 2, A: 0 }),
      'A',
      19,
      leagueFloor(1),
      'blocking',
    )
    // «può arrivare a 6: deve tenere 14 crediti per gli slot rimasti»
    expect(violation.detail).toEqual({ max: 6, keep: 14 })
  })

  /**
   * L'ultima riga della tabella del §4, e quella che protegge l'invariante 11:
   * in revisione le violazioni di merito si segnalano e non bloccano. Deve essere
   * la stessa funzione con un parametro diverso — una seconda implementazione
   * userebbe la stessa aritmetica il primo giorno e un'altra il secondo.
   */
  it('in revisione le stesse violazioni ci sono ma non bloccano', () => {
    const r = roster(20, { P: 3, D: 5, C: 2, A: 0 })
    const blocking = checkPurchase(r, 'A', 19, leagueFloor(1), 'blocking')
    const advisory = checkPurchase(r, 'A', 19, leagueFloor(1), 'advisory')
    expect(codes(advisory)).toEqual(codes(blocking))
    expect(advisory.every((v) => v.blocking)).toBe(false)
    expect(blocking.every((v) => v.blocking)).toBe(true)
  })

  /**
   * L'invariante 11 declassa la 2, la 3 e la 4 — non la 1, la 6 e la 7, che sono
   * errori strutturali. La puntata minima non è fra quelle che declassa: un
   * prezzo sotto il minimo resta un errore di merito, e in revisione si segnala
   * come gli altri.
   */
  it('anche la puntata minima si declassa in revisione', () => {
    expect(checkPurchase(roster(500, {}), 'A', 0, leagueFloor(1), 'advisory')[0].blocking).toBe(false)
  })

  it('accumula più violazioni insieme', () => {
    // Ruolo pieno e prezzo sotto il minimo nello stesso acquisto.
    expect(codes(checkPurchase(roster(500, { A: 6 }), 'A', 0, leagueFloor(1), 'blocking')).sort()).toEqual(
      ['BELOW_MIN_BID', 'ROLE_SLOTS_FULL'].sort(),
    )
  })

  /**
   * Il pavimento del riacquisto, invariante 30, e la sua frase è un'altra.
   *
   * `BELOW_MIN_BID` direbbe «La puntata minima è 47», che è falso: la puntata
   * minima della finestra è un'altra e quel 47 vale solo per questa coppia. È la
   * ragione per cui la spec §14 esclude di riusare quel codice.
   */
  it('rifiuta un prezzo sotto il pavimento di chi lo aveva svincolato', () => {
    const violations = checkPurchase(roster(500, {}), 'A', 10, repurchaseFloor(47, 1), 'blocking')
    expect(violations).toEqual([
      { code: 'BELOW_REPURCHASE_FLOOR', blocking: true, detail: { n: 47 } },
    ])
  })

  it('e non mette mai i due minimi in gara sullo stesso rifiuto', () => {
    // Una prova sola sul pavimento: `floorFrom` sceglie la frase, non ne aggiunge
    // una seconda. Due righe sullo stesso prezzo sono il difetto che le invarianti
    // 2 e 4 sono tenute separate per evitare.
    expect(codes(checkPurchase(roster(500, {}), 'A', 10, repurchaseFloor(47, 1), 'blocking'))).toEqual(
      ['BELOW_REPURCHASE_FLOOR'],
    )
    expect(codes(checkPurchase(roster(500, {}), 'A', 0, leagueFloor(1), 'blocking'))).toEqual([
      'BELOW_MIN_BID',
    ])
  })

  it('sul filo del riacquisto passa: la cifra esatta è ammessa', () => {
    expect(checkPurchase(roster(500, {}), 'A', 47, repurchaseFloor(47, 1), 'blocking')).toEqual([])
  })

  /**
   * Le tre rose del §8, che sono la ragione per cui la firma è cambiata invece di
   * ricevere un opzionale.
   *
   * Col pavimento a 24 e la **riserva a 1** nessuna delle tre rifiuta: il
   * pavimento non tocca il tetto. Le stesse tre rose col pavimento **e** la
   * riserva a 24 — che è ciò che il quarto argomento faceva da solo prima di
   * questo task — danno i numeri misurati su `main` prima della modifica. Tre rose
   * e non una: con esattamente uno slot libero le due chiamate coincidono, perché
   * `maxBid` è `crediti − 0 × minBid` e il minimo esce dal conto, quindi un
   * fissato solo avrebbe potuto essere proprio quello che non distingue niente.
   */
  it('il pavimento non muove più il tetto, e la riserva sì', () => {
    const vuota = roster(500, {})
    const dueSlot = roster(30, { P: 3, D: 8, C: 8, A: 4 })
    const unoSlot = roster(30, { P: 3, D: 8, C: 8, A: 5 })
    expect([freeSlots(vuota), freeSlots(dueSlot), freeSlots(unoSlot)]).toEqual([25, 2, 1])

    const alto = repurchaseFloor(24, 1)
    expect(checkPurchase(vuota, 'A', 24, alto, 'blocking')).toEqual([])
    expect(checkPurchase(dueSlot, 'A', 24, alto, 'blocking')).toEqual([])
    expect(checkPurchase(unoSlot, 'A', 24, alto, 'blocking')).toEqual([])

    // I numeri di prima dello sdoppiamento, misurati col `checkPurchase` di
    // `main` su `24fc400`.
    expect(checkPurchase(vuota, 'A', 24, leagueFloor(24), 'blocking')).toEqual([
      { code: 'EXCEEDS_MAX_BID', blocking: true, detail: { max: 0, keep: 576 } },
    ])
    expect(checkPurchase(dueSlot, 'A', 24, leagueFloor(24), 'blocking')).toEqual([
      { code: 'EXCEEDS_MAX_BID', blocking: true, detail: { max: 6, keep: 24 } },
    ])
    expect(checkPurchase(unoSlot, 'A', 24, leagueFloor(24), 'blocking')).toEqual([])
  })

  it('il «keep» del messaggio si misura sulla riserva, non sul pavimento', () => {
    // Quindici slot liberi, riserva 1: `keep` è 14. Col pavimento a 24 al posto
    // della riserva sarebbe 336, cioè «deve tenere 336 crediti» su una squadra che
    // ne ha 20 — e nessun altro test lo vedrebbe, perché ovunque altrove pavimento
    // e riserva valgono lo stesso numero.
    const r = roster(20, { P: 3, D: 5, C: 2, A: 0 })
    const violations = checkPurchase(r, 'A', 19, repurchaseFloor(24, 1), 'blocking')
    expect(codes(violations)).toEqual(['BELOW_REPURCHASE_FLOOR', 'EXCEEDS_MAX_BID'])
    expect(violations[1].detail).toEqual({ max: 6, keep: 14 })
  })
})

describe('chi è in Serie A a gennaio, invariante 29', () => {
  /**
   * I quattro casi sono 2×2 e non tre: la conferma vince in tutti e due i versi,
   * ed è il punto dell'invariante. Con un verso solo provato, la metà che la
   * spec §5 chiama «una correzione e non un'aggiunta» resterebbe scoperta.
   */
  it('senza svincolo decide il listone', () => {
    expect(inSerieAInRepair(false, null)).toBe(true)
    expect(inSerieAInRepair(true, null)).toBe(false)
  })

  it('con uno svincolo decide la ragione confermata, anche contro il listone', () => {
    expect(inSerieAInRepair(true, 'still_in_serie_a')).toBe(true)
    expect(inSerieAInRepair(false, 'gone_from_serie_a')).toBe(false)
  })
})

describe('le anomalie di una rosa in revisione, documento 2 §4.10', () => {
  const roster = (credits: number, filled: Partial<Record<ClassicRole, number>>): RosterState => ({
    credits,
    slots: DEFAULT_SLOTS,
    filled: { P: 0, D: 0, C: 0, A: 0, ...filled },
  })
  const codes = (a: RosterAnomaly[]): string[] => a.map((x) => x.code)

  it('una rosa completa e in pari non ha niente da segnalare', () => {
    expect(rosterAnomalies(roster(0, DEFAULT_SLOTS), 1)).toEqual([])
  })

  it('dice di quanto una squadra ha sforato', () => {
    const [anomaly] = rosterAnomalies(roster(-4, DEFAULT_SLOTS), 1)
    expect(anomaly).toEqual({ code: 'OVER_BUDGET', detail: { n: 4 } })
    expect(anomalyMessage(anomaly)).toBe('sforato di 4 crediti')
  })

  /**
   * La stessa sovrapposizione che `checkPurchase` risolve fra la 2 e la 4: chi
   * ha sforato non può nemmeno completare, e le due righe insieme farebbero
   * sembrare due problemi quello che è uno.
   */
  it('chi ha sforato non si sente dire anche che non può completare', () => {
    // Cinque slot liberi e crediti sotto zero: senza l'esclusione parlerebbero
    // entrambe, perché a −4 crediti la rosa è incompletabile per definizione.
    const r = roster(-4, { P: 3, D: 8, C: 8, A: 1 })
    expect(freeSlots(r)).toBe(5)
    expect(codes(rosterAnomalies(r, 1))).toEqual(['OVER_BUDGET', 'ROLE_MISSING'])
  })

  it('segnala la rosa che non si riempie più alla puntata minima', () => {
    const r = roster(3, { P: 3, D: 8, C: 8, A: 1 })
    expect(freeSlots(r)).toBe(5)
    // Due righe e non una: i cinque slot liberi sono cinque attaccanti che
    // mancano, e §4.10 le vuole entrambe — «tutte vengono mostrate».
    expect(rosterAnomalies(r, 1)).toEqual([
      { code: 'NOT_COMPLETABLE', detail: { credits: 3, slots: 5 } },
      { code: 'ROLE_MISSING', role: 'A', detail: { n: 5 } },
    ])
  })

  it('e non la segnala a chi ha esattamente i crediti che servono', () => {
    // 5 crediti per 5 slot alla puntata minima di 1: sul filo, e il filo passa.
    expect(codes(rosterAnomalies(roster(5, { P: 3, D: 8, C: 8, A: 1 }), 1))).toEqual([
      'ROLE_MISSING',
    ])
    expect(codes(rosterAnomalies(roster(4, { P: 3, D: 8, C: 8, A: 1 }), 1))).toEqual([
      'NOT_COMPLETABLE',
      'ROLE_MISSING',
    ])
  })

  /**
   * Il pannello disegnato nel §4.10, parola per parola: «9 difensori su 8» e
   * sotto «1 portiere mancante». Il fissato è costruito per dare esattamente
   * quelle due righe in quell'ordine, che è il motivo per cui le due passate
   * sono due e non una.
   *
   * Zero slot liberi in totale — il difensore di troppo pareggia il portiere che
   * manca — quindi la completabilità tace, e resta un caso in cui l'unica cosa
   * che parla è il conteggio per ruolo.
   */
  it('con le parole del pannello disegnato nel documento', () => {
    const r = roster(0, { P: 2, D: 9, C: 8, A: 6 })
    expect(freeSlots(r)).toBe(0)
    expect(codes(rosterAnomalies(r, 1))).toEqual(['ROLE_OVER', 'ROLE_MISSING'])
    expect(rosterAnomalies(r, 1).map(anomalyMessage)).toEqual([
      '9 difensori su 8',
      '1 portiere mancante',
    ])
  })

  /**
   * Il CLAUDE.md: «Un messaggio che conta sa contare fino a uno e a zero.»
   * Quattro codici, quattro rami singolari, tutti su una schermata che ne mostra
   * decine insieme.
   */
  it('sa contare fino a uno', () => {
    expect(anomalyMessage({ code: 'OVER_BUDGET', detail: { n: 1 } })).toBe('sforato di 1 credito')
    expect(anomalyMessage({ code: 'ROLE_MISSING', role: 'P', detail: { n: 1 } })).toBe(
      '1 portiere mancante',
    )
    expect(anomalyMessage({ code: 'ROLE_MISSING', role: 'P', detail: { n: 2 } })).toBe(
      '2 portieri mancanti',
    )
    expect(anomalyMessage({ code: 'ROLE_OVER', role: 'D', detail: { have: 1, slots: 0 } })).toBe(
      '1 difensore su 0',
    )
    expect(anomalyMessage({ code: 'NOT_COMPLETABLE', detail: { credits: 1, slots: 2 } })).toBe(
      '1 credito per 2 slot da riempire',
    )
  })

  /** «Tutte vengono mostrate»: nessuna soglia, nessun troncamento. */
  it('elenca insieme tutti i ruoli che non tornano', () => {
    // 7 slot liberi in totale e 7 crediti: la completabilità tace e restano
    // soltanto i quattro conteggi per ruolo.
    const r = roster(7, { P: 0, D: 9, C: 9, A: 0 })
    expect(freeSlots(r)).toBe(7)
    expect(codes(rosterAnomalies(r, 1))).toEqual([
      'ROLE_OVER',
      'ROLE_OVER',
      'ROLE_MISSING',
      'ROLE_MISSING',
    ])
  })
})

describe('la griglia del piano, documento 2 §4.7', () => {
  const slots = { P: 1, D: 2, C: 2, A: 1 }

  it('riempie le caselle nell’ordine dato e conta quelle vuote', () => {
    const cells = planCells([{ slotRole: 'D' as const, estPrice: 30 }], slots)
    expect(cells.D.filled).toHaveLength(1)
    expect(cells.D.empty).toBe(1)
    expect(cells.P.empty).toBe(1)
    expect(cells.A.overflow).toEqual([])
  })

  it('mette da parte chi non ha più una casella, invece di lasciarlo cadere', () => {
    const cells = planCells(
      [
        { slotRole: 'D' as const, estPrice: 30 },
        { slotRole: 'D' as const, estPrice: 20 },
        { slotRole: 'D' as const, estPrice: 10 },
      ],
      slots,
    )
    expect(cells.D.filled).toHaveLength(2)
    expect(cells.D.empty).toBe(0)
    expect(cells.D.overflow).toEqual([{ slotRole: 'D', estPrice: 10 }])
  })

  it('con zero slot per un ruolo, tutto quel ruolo è di troppo', () => {
    const cells = planCells([{ slotRole: 'P' as const, estPrice: 5 }], { ...slots, P: 0 })
    expect(cells.P.filled).toEqual([])
    expect(cells.P.empty).toBe(0)
    expect(cells.P.overflow).toHaveLength(1)
  })
})

describe('il confronto fra due listoni, documento 4 §6', () => {
  const noto = (sourceId: number, name: string, delistedAt: number | null = null) => ({
    sourceId,
    name,
    delistedAt,
  })

  it('conta chi arriva, chi resta e chi se ne va', () => {
    const d = listoneDiff(
      [noto(1, 'Maignan'), noto(2, 'Bastoni'), noto(3, 'Zirkzee')],
      [
        { sourceId: 1, name: 'Maignan' },
        { sourceId: 2, name: 'Bastoni' },
        { sourceId: 9, name: 'Nuovo' },
      ],
    )
    expect(d.added).toBe(1)
    expect(d.updated).toBe(2)
    expect(d.delisted).toBe(1)
    expect(d.restored).toBe(0)
    expect(d.leaving).toEqual([{ sourceId: 3, name: 'Zirkzee' }])
    expect(d.entering).toEqual([{ sourceId: 9, name: 'Nuovo' }])
    expect(d.arrived).toBe(1)
  })

  it('un listone rinumerato si vede: tutti dentro e tutti fuori', () => {
    // The case nobody has ever measured. The upsert on (season_id, source_id)
    // would not fail: it would insert an entire listone and mark delisted_at
    // on the old one. This is the only form in which it can be seen beforehand.
    const d = listoneDiff(
      [noto(1, 'Maignan'), noto(2, 'Bastoni'), noto(3, 'Zirkzee')],
      [
        { sourceId: 101, name: 'Maignan' },
        { sourceId: 102, name: 'Bastoni' },
        { sourceId: 103, name: 'Zirkzee' },
      ],
    )
    expect(d.added).toBe(3)
    expect(d.updated).toBe(0)
    expect(d.delisted).toBe(3)
    expect(d.leaving.map((p) => p.name)).toEqual(['Bastoni', 'Maignan', 'Zirkzee'])
    // Le due liste dicono la stessa cosa da due lati, ed è il valore
    // diagnostico dell'intera anteprima: tre nomi che escono e tre uguali che
    // entrano sono una rinumerazione, non un mercato.
    expect(d.entering.map((p) => p.name)).toEqual(['Bastoni', 'Maignan', 'Zirkzee'])
    expect(d.arrived).toBe(3)
  })

  it('chi era marcato e ricompare conta come aggiornato, come ripristinato e come in entrata', () => {
    const d = listoneDiff([noto(1, 'Maignan', 1_700_000_000_000)], [{ sourceId: 1, name: 'Maignan' }])
    expect(d.updated).toBe(1)
    expect(d.restored).toBe(1)
    expect(d.added).toBe(0)
    expect(d.delisted).toBe(0)
    // Il caso per cui `restoring` esiste: un rientrato è una riga che esiste
    // già, quindi l'upsert prende il ramo del DO UPDATE e non gli scrive
    // nessuna data d'arrivo. È l'import a doverlo toccare a parte, e questa è
    // la lista da cui lo prende.
    expect(d.restoring).toEqual([{ sourceId: 1, name: 'Maignan' }])
    expect(d.entering).toEqual([{ sourceId: 1, name: 'Maignan' }])
    expect(d.arrived).toBe(1)
  })

  it('chi era già marcato e resta fuori non si conta una seconda volta', () => {
    // Invariant 10: whoever disappears gets marked, not deleted. By the second
    // import they are still in the table, but it isn't news anymore.
    const d = listoneDiff(
      [noto(1, 'Maignan'), noto(7, 'Partito', 1_700_000_000_000)],
      [{ sourceId: 1, name: 'Maignan' }],
    )
    expect(d.delisted).toBe(0)
    expect(d.leaving).toEqual([])
    // E non entra nessuno: Maignan c'era e c'è, Partito non è tornato. La
    // guardia sul `delistedAt` del *conosciuto* è quella che li distingue, e
    // rovesciandola sarebbe Maignan a risultare rientrato.
    expect(d.restoring).toEqual([])
    expect(d.entering).toEqual([])
    expect(d.arrived).toBe(0)
  })

  it('il primo import di una stagione non fa uscire nessuno', () => {
    const d = listoneDiff([], [{ sourceId: 1, name: 'Maignan' }])
    expect(d).toEqual({
      added: 1,
      updated: 0,
      delisted: 0,
      restored: 0,
      leaving: [],
      restoring: [],
      entering: [{ sourceId: 1, name: 'Maignan' }],
      arrived: 1,
    })
  })

  it('ordina i nomi in modo indipendente dalla macchina', () => {
    // `localeCompare` depends on the system's ICU, and this project is
    // developed on Fedora and on macOS: an order that differs between the two
    // would fail this test on only one of them, which is the worst way to fail.
    const d = listoneDiff(
      [noto(1, 'Zaccagni'), noto(2, 'Adli'), noto(3, 'Maignan')],
      [],
    )
    expect(d.leaving.map((p) => p.name)).toEqual(['Adli', 'Maignan', 'Zaccagni'])
  })

  it('il valore d’oro: cinque conteggi diversi fra loro, e le tre liste per esteso', () => {
    // Cinque numeri e nessuna coppia uguale — 3, 5, 2, 1, 4 — di proposito:
    // due campi di un fissato con lo stesso valore rendono invisibile uno
    // scambio fra loro, e qui gli scambi possibili sono proprio quelli che le
    // mutazioni del passo 14 provano a fare.
    const known = [
      noto(1, 'Maignan'),
      noto(2, 'Bastoni'),
      noto(3, 'Calhanoglu'),
      noto(4, 'Dimarco'),
      noto(5, 'Adli', 1_700_000_000_000),
      noto(6, 'Zirkzee'),
      noto(7, 'Vasquez'),
      noto(8, 'Partito', 1_700_000_000_000),
    ]
    // In ordine di listone, che NON è l'ordine alfabetico: i tre nuovi prima,
    // il rientrato per ultimo. Se `entering` non riordinasse, uscirebbe
    // Zalewski, Bonny, Palestra, Adli.
    const incoming = [
      { sourceId: 1, name: 'Maignan' },
      { sourceId: 2, name: 'Bastoni' },
      { sourceId: 91, name: 'Zalewski' },
      { sourceId: 3, name: 'Calhanoglu' },
      { sourceId: 92, name: 'Bonny' },
      { sourceId: 4, name: 'Dimarco' },
      { sourceId: 93, name: 'Palestra' },
      { sourceId: 5, name: 'Adli' },
    ]

    expect(listoneDiff(known, incoming)).toEqual({
      added: 3,
      updated: 5,
      delisted: 2,
      restored: 1,
      leaving: [
        { sourceId: 7, name: 'Vasquez' },
        { sourceId: 6, name: 'Zirkzee' },
      ],
      restoring: [{ sourceId: 5, name: 'Adli' }],
      entering: [
        { sourceId: 5, name: 'Adli' },
        { sourceId: 92, name: 'Bonny' },
        { sourceId: 93, name: 'Palestra' },
        { sourceId: 91, name: 'Zalewski' },
      ],
      arrived: 4,
    })
  })

  it('«in entrata» è la somma di chi non c’era e di chi torna, non una delle due', () => {
    // La riga che regge `player.arrived_at`: l'insieme che l'anteprima elenca
    // e quello che l'import timbra sono lo stesso, e tenerne fuori una metà è
    // il secondo dei due errori opposti — quello che non fallisce niente,
    // perché il rientrato c'è, ha una riga, e semplicemente non risulta nuovo.
    const d = listoneDiff(
      [noto(1, 'Maignan'), noto(2, 'Adli', 1_700_000_000_000)],
      [
        { sourceId: 1, name: 'Maignan' },
        { sourceId: 2, name: 'Adli' },
        { sourceId: 9, name: 'Bonny' },
      ],
    )
    expect(d.added).toBe(1)
    expect(d.restored).toBe(1)
    expect(d.entering.map((p) => p.name)).toEqual(['Adli', 'Bonny'])
    expect(d.arrived).toBe(2)
  })

  it('porta solo il nome e l’Id, non la riga del listone', () => {
    // Le righe in arrivo sono `Quotazione` (undici campi) o giocatori del
    // dataset (diciotto) — `listoneDiff` riceve entrambi i tipi. In tutti e
    // due i casi `entering` finisce in un contratto e su uno schermo che
    // vogliono un nome, quindi si proietta invece di inoltrare la riga —
    // come `leaving` fa già. `toEqual` fallisce su una chiave in più, che è
    // il punto di questa prova.
    const quotazione = {
      sourceId: 9,
      name: 'Bonny',
      team: 'Parma',
      roleClassic: 'A' as const,
      qtClassicCurrent: 12,
    }
    const d = listoneDiff([], [quotazione])
    expect(d.entering).toEqual([{ sourceId: 9, name: 'Bonny' }])
    expect(d.restoring).toEqual([])
  })
})

describe('il giro di chiamata, la deduzione', () => {
  /**
   * Dodici squadre come la lega «Prova del giro» del database di sviluppo, e
   * come le simulazioni del §5 della spec. L'indice è anche l'ordine di
   * chiamata: `t(0)` chiama per prima.
   */
  const teams = (mine = 6) =>
    Array.from({ length: 12 }, (_, i) => ({ id: i + 100, orderIndex: i, isMine: i === mine }))

  /** Un acquisto: chi ha comprato, di che ruolo, in che posizione della sequenza. */
  const buy = (teamIdx: number, role: ClassicRole, sequence: number) => ({
    teamId: teamIdx + 100,
    role,
    sequence,
  })

  it('senza acquisti il giro è ai portieri e chiama la prima dell’ordine', () => {
    const r = callRound({ teams: teams(), slots: DEFAULT_SLOTS, purchases: [] })
    expect(r.current?.role).toBe('P')
    expect(r.current?.caller).toBe(100)
    expect(r.current?.out).toEqual([])
    expect(r.current?.queue).toHaveLength(12)
    expect(r.mineId).toBe(106)
  })

  /**
   * Il caso che separa questo modello da quello sbagliato, e l'unico che lo fa.
   * Tre chiamate, tutte e tre vinte dalla squadra 5. Il puntatore avanza
   * sull'ORDINE — 0, 1, 2 hanno chiamato — quindi ora tocca alla 3. Un'
   * implementazione che facesse avanzare il turno sul compratore direbbe 6.
   */
  it('il puntatore segue l’ordine, non chi ha comprato', () => {
    const r = callRound({
      teams: teams(),
      slots: DEFAULT_SLOTS,
      purchases: [buy(5, 'P', 1), buy(5, 'P', 2), buy(5, 'P', 3)],
    })
    expect(r.current?.caller).toBe(103)
  })

  it('chi ha chiuso il reparto esce dal giro e viene saltato', () => {
    // La squadra 1 ha già i suoi 3 portieri; le chiamate fatte sono 4.
    const r = callRound({
      teams: teams(),
      slots: DEFAULT_SLOTS,
      purchases: [buy(1, 'P', 1), buy(1, 'P', 2), buy(1, 'P', 3), buy(0, 'P', 4)],
    })
    // Hanno chiamato 0, 1, 2, 3 → tocca alla 4. La 1 è fuori.
    expect(r.current?.caller).toBe(104)
    expect(r.current?.out).toEqual([101])
    expect(r.current?.queue).not.toContain(101)
    expect(r.current?.queue).toHaveLength(11)
  })

  it('la coda comincia da chi chiama e prosegue nell’ordine, avvolgendosi', () => {
    const r = callRound({
      teams: teams(),
      slots: DEFAULT_SLOTS,
      purchases: [buy(0, 'P', 1), buy(1, 'P', 2), buy(2, 'P', 3)],
    })
    expect(r.current?.caller).toBe(103)
    expect(r.current?.queue.slice(0, 3)).toEqual([103, 104, 105])
    expect(r.current?.queue.at(-1)).toBe(102)
  })

  /**
   * `/muta` l'ha lasciata sopravvivere togliendo il `.sort()`: `teams()`
   * costruisce già l'array in ordine di `orderIndex`, quindi nessun test
   * esistente distingueva «ordinato dalla funzione» da «arrivato già ordinato».
   * Qui l'array è capovolto ma gli `orderIndex` restano quelli veri: fidarsi
   * della posizione invece che del campo direbbe 111.
   */
  it('l’ordine di chiamata segue orderIndex, non la posizione nell’array in ingresso', () => {
    const r = callRound({
      teams: [...teams()].reverse(),
      slots: DEFAULT_SLOTS,
      purchases: [],
    })
    expect(r.current?.caller).toBe(100)
  })

  /**
   * `/muta` l'ha lasciata sopravvivere togliendo `if (at.has(p.teamId))`:
   * `CallOrder.tsx` costruisce sempre i `teamId` degli acquisti a partire dalle
   * stesse squadre che passa come `teams`, quindi con l'unico chiamante vero
   * questo caso non si presenta mai — ma la funzione è pubblica e i suoi due
   * parametri non sono legati dal tipo, quindi un acquisto orfano è un input
   * legittimo da testare. Senza il filtro, `at.get(999)` torna `undefined` e il
   * primo `filled[at.get(p.teamId)!][role] += 1` esplode leggendo `role` da
   * `undefined`, prima ancora di arrivare a `nextAfter` — un'eccezione, non un
   * turno sbagliato. Il test uccide la mutazione lo stesso (un'eccezione non
   * gestita fa fallire il test), e la guardia protegge la stessa cosa in
   * entrambi i casi: non fidarsi di un acquisto che nomina una squadra che non
   * è nell'elenco.
   */
  it('un acquisto di una squadra fuori dall’elenco non fa avanzare il turno', () => {
    const r = callRound({
      teams: teams(),
      slots: DEFAULT_SLOTS,
      purchases: [{ teamId: 999, role: 'P', sequence: 1 }],
    })
    expect(r.current?.caller).toBe(100)
  })
})

describe('il giro di chiamata, i numeri', () => {
  const teams = (mine = 6) =>
    Array.from({ length: 12 }, (_, i) => ({ id: i + 100, orderIndex: i, isMine: i === mine }))
  const buy = (teamIdx: number, role: ClassicRole, sequence: number) => ({
    teamId: teamIdx + 100,
    role,
    sequence,
  })
  const of = (r: ReturnType<typeof callRound>, role: ClassicRole) =>
    r.roles.find((x) => x.role === role)!

  it('le chiamate che restano in un reparto sono i suoi slot liberi', () => {
    const r = callRound({ teams: teams(), slots: DEFAULT_SLOTS, purchases: [] })
    // 12 squadre × 3 portieri, × 8 difensori, × 8 centrocampisti, × 6 attaccanti.
    expect(of(r, 'P').callsLeft).toBe(36)
    expect(of(r, 'D').callsLeft).toBe(96)
    expect(of(r, 'C').callsLeft).toBe(96)
    expect(of(r, 'A').callsLeft).toBe(72)
  })

  it('un reparto comincia quando finiscono le chiamate di quelli prima', () => {
    const r = callRound({ teams: teams(), slots: DEFAULT_SLOTS, purchases: [] })
    expect(of(r, 'P').startsIn).toBe(0)
    expect(of(r, 'D').startsIn).toBe(36)
    expect(of(r, 'C').startsIn).toBe(36 + 96)
    expect(of(r, 'A').startsIn).toBe(36 + 96 + 96)
  })

  it('nel reparto in corso conta da zero, e zero vuol dire tocca a te', () => {
    // Sei chiamate fatte: hanno chiamato 0..5, tocca alla 6, che sono io.
    const r = callRound({
      teams: teams(6),
      slots: DEFAULT_SLOTS,
      purchases: [0, 1, 2, 3, 4, 5].map((i) => buy(i, 'P', i + 1)),
    })
    expect(r.current?.caller).toBe(106)
    expect(of(r, 'P').mineIn).toBe(0)
  })

  it('conta solo le squadre ancora nel giro, non tutte quelle davanti', () => {
    /**
     * Sei chiamate, tutte vinte da due sole squadre: la 3 si riempie alla
     * terza, la 4 alla sesta. I chiamanti sono quindi 0, 1, 2, poi **4** —
     * perché la 3 è uscita subito dopo aver vinto la sua terza — poi 5 e 6.
     * Il turno va alla 7, non alla 6: contare «sei chiamate quindi hanno
     * chiamato 0..5» è proprio l'errore che questo test esiste per prendere.
     */
    const r = callRound({
      teams: teams(8),
      slots: DEFAULT_SLOTS,
      purchases: [
        buy(3, 'P', 1), buy(3, 'P', 2), buy(3, 'P', 3),
        buy(4, 'P', 4), buy(4, 'P', 5), buy(4, 'P', 6),
      ],
    })
    expect(r.current?.caller).toBe(107)
    expect(r.current?.out).toEqual([103, 104])
    // Io sono la 8, e davanti a me resta solo la 7: la 3 e la 4 sono fuori.
    expect(of(r, 'P').mineIn).toBe(1)
  })

  it('se hai chiuso il reparto in corso non hai un numero, ma i successivi sì', () => {
    const r = callRound({
      teams: teams(2),
      slots: DEFAULT_SLOTS,
      purchases: [buy(2, 'P', 1), buy(2, 'P', 2), buy(2, 'P', 3)],
    })
    expect(of(r, 'P').mineIn).toBeNull()
    expect(of(r, 'D').mineIn).not.toBeNull()
  })

  it('senza una squadra mia non c’è nessun numero mio', () => {
    const noMine = Array.from({ length: 12 }, (_, i) => ({
      id: i + 100,
      orderIndex: i,
      isMine: false,
    }))
    const r = callRound({ teams: noMine, slots: DEFAULT_SLOTS, purchases: [] })
    expect(r.mineId).toBeNull()
    for (const role of CLASSIC_ROLES) expect(of(r, role).mineIn).toBeNull()
  })

  it('un reparto senza slot si salta e non consuma nessuna chiamata', () => {
    // Legale: league_slot ha solo CHECK(slots >= 0), nessun tetto e nessun
    // pavimento oltre lo zero. Con zero slot nessuna squadra è nel giro,
    // quindi `firstFrom` torna `null` e il primo controllo dopo lo intercetta
    // senza toccare `startAt` — non serve una guardia esplicita apposta.
    const r = callRound({
      teams: teams(),
      slots: { P: 0, D: 8, C: 8, A: 6 },
      purchases: [],
    })
    expect(r.current?.role).toBe('D')
    expect(of(r, 'P').callsLeft).toBe(0)
    expect(of(r, 'D').startsIn).toBe(0)
  })

  it('una squadra sola chiama sempre lei e il giro finisce', () => {
    const one = [{ id: 100, orderIndex: 0, isMine: true }]
    const r = callRound({ teams: one, slots: DEFAULT_SLOTS, purchases: [] })
    expect(r.current?.caller).toBe(100)
    expect(r.current?.queue).toEqual([100])
    expect(of(r, 'P').callsLeft).toBe(3)
    expect(of(r, 'P').mineIn).toBe(0)
  })

  /**
   * `/muta` l'ha lasciata sopravvivere sostituendo il `k <= n` di `nextAfter`
   * con `k < n`: con dodici squadre la differenza si vede solo quando ne resta
   * una sola in un reparto già iniziato, e nessun test esistente arrivava
   * fino a un secondo passo di `nextAfter` con `n = 1` — il test qui sopra ha
   * `purchases: []`, quindi non consuma mai una chiamata. Con un solo
   * acquisto su tre, la squadra deve restare la chiamante: `nextAfter` deve
   * ritrovare sé stessa come «prossima» per la sola sopravvissuta del giro,
   * non fermarsi lì.
   */
  it('con una sola squadra il reparto resta aperto finché non ha comprato tutti i suoi slot', () => {
    const one = [{ id: 100, orderIndex: 0, isMine: true }]
    const r = callRound({
      teams: one,
      slots: DEFAULT_SLOTS,
      purchases: [{ teamId: 100, role: 'P', sequence: 1 }],
    })
    expect(r.current?.role).toBe('P')
    expect(r.current?.caller).toBe(100)
  })

  /**
   * Le due proprietà del §5 — il totale esatto di un reparto, e «il tuo turno
   * non arriva mai in ritardo» — una per `it`, ciascuna su un fissato scritto a
   * mano con i valori attesi per esteso.
   *
   * Sono esempi, non una prova su tutti gli stati: la forma universale l'ha
   * misurata la simulazione del §5, che gira fuori da qui.
   */
  it('la somma delle chiamate di un reparto è la somma dei suoi slot liberi', () => {
    const purchases = [
      buy(0, 'P', 1), buy(1, 'P', 2), buy(2, 'A', 3), buy(3, 'P', 4),
    ]
    const r = callRound({ teams: teams(), slots: DEFAULT_SLOTS, purchases })
    // 36 portieri meno i 3 comprati; gli attaccanti 72 meno 1, anche se
    // quell'acquisto è avvenuto fuori dall'ordine dei reparti.
    expect(of(r, 'P').callsLeft).toBe(33)
    expect(of(r, 'A').callsLeft).toBe(71)
  })

  it('una squadra che si riempie prima di te accorcia la tua attesa', () => {
    /**
     * La proprietà del §5 — «non arriva mai in ritardo» — nella sua forma
     * concreta, con due valori esatti invece di una disuguaglianza con del
     * gioco dentro, che passerebbe anche contro un'implementazione rotta.
     *
     * Quattro chiamate in tutte e due i casi. Nel primo nessuno si riempie: i
     * chiamanti sono 0, 1, 2, 3 e tocca alla 4, quindi davanti a me — la 6 —
     * restano la 4 e la 5.
     */
    const intatto = callRound({
      teams: teams(6),
      slots: DEFAULT_SLOTS,
      purchases: [buy(0, 'P', 1), buy(1, 'P', 2), buy(2, 'P', 3), buy(3, 'P', 4)],
    })
    expect(intatto.current?.caller).toBe(104)
    expect(of(intatto, 'P').mineIn).toBe(2)

    // Le stesse quattro chiamate, ma le prime tre vinte dalla squadra 4, che
    // alla terza si riempie ed esce. I chiamanti sono 0, 1, 2, 3 e il turno
    // salta la 4: tocca alla 5, e davanti a me non resta più nessuno.
    const conUnaFuori = callRound({
      teams: teams(6),
      slots: DEFAULT_SLOTS,
      purchases: [buy(4, 'P', 1), buy(4, 'P', 2), buy(4, 'P', 3), buy(0, 'P', 4)],
    })
    expect(conUnaFuori.current?.caller).toBe(105)
    expect(of(conUnaFuori, 'P').mineIn).toBe(1)
  })

  it('il reparto dopo comincia dalla squadra successiva all’ultima che ha chiamato', () => {
    /**
     * I portieri chiusi con un giro pulito: tre giri completi in cui ogni
     * squadra chiama e compra il proprio. L'ultima a chiamare è la dodicesima
     * dell'ordine, quindi i difensori li apre la **prima**.
     *
     * È il test che distingue `(lastCaller + 1) % n` da `lastCaller % n`, che
     * senza di lui darebbe la dodicesima e sopravvivrebbe a tutto il resto.
     */
    const purchases = [0, 1, 2].flatMap((giro) =>
      Array.from({ length: 12 }, (_, i) => buy(i, 'P', giro * 12 + i + 1)),
    )
    const r = callRound({ teams: teams(), slots: DEFAULT_SLOTS, purchases })
    expect(r.current?.role).toBe('D')
    expect(r.current?.caller).toBe(100)
    expect(of(r, 'P').state).toBe('closed')
    expect(of(r, 'P').callsLeft).toBe(0)
    expect(of(r, 'D').startsIn).toBe(0)
  })

  it('a rose complete non c’è più nessun giro', () => {
    // Dodici squadre per venticinque slot: trecento acquisti, e l'asta è
    // finita. Il pannello deve poterlo dire invece di mostrare una coda vuota.
    let seq = 0
    const purchases = CLASSIC_ROLES.flatMap((role) =>
      Array.from({ length: DEFAULT_SLOTS[role] }, () =>
        Array.from({ length: 12 }, (_, i) => buy(i, role, ++seq)),
      ).flat(),
    )
    expect(purchases).toHaveLength(300)

    const r = callRound({ teams: teams(), slots: DEFAULT_SLOTS, purchases })
    expect(r.current).toBeNull()
    for (const role of CLASSIC_ROLES) {
      expect(of(r, role).state).toBe('closed')
      expect(of(r, role).callsLeft).toBe(0)
      expect(of(r, role).mineIn).toBeNull()
    }
  })

  it('distingue «hai chiuso» da «hai chiuso senza mai chiamare»', () => {
    /**
     * Due frasi diverse per due situazioni diverse, e la differenza non si
     * vede nei numeri: in tutt'e due i casi il reparto è chiuso per me e
     * `mineIn` è `null`. Il §5 misura il secondo caso allo 0,3% dei reparti di
     * portieri — raro, e reale.
     */

    // Sono la prima dell'ordine e vinco i miei tre portieri: la prima chiamata
    // l'ho fatta io, quindi la parola l'ho avuta.
    const chiamando = callRound({
      teams: teams(0),
      slots: DEFAULT_SLOTS,
      purchases: [buy(0, 'P', 1), buy(0, 'P', 2), buy(0, 'P', 3)],
    })
    expect(chiamando.current?.mineCalled).toBe(true)

    // Sono la decima, e i miei tre portieri li vinco sulle chiamate delle
    // prime tre squadre: il mio turno non è mai arrivato.
    const senzaChiamare = callRound({
      teams: teams(9),
      slots: DEFAULT_SLOTS,
      purchases: [buy(9, 'P', 1), buy(9, 'P', 2), buy(9, 'P', 3)],
    })
    expect(senzaChiamare.current?.mineCalled).toBe(false)
    expect(of(senzaChiamare, 'P').mineIn).toBeNull()
  })
})

describe('il frammento delle chiamate', () => {
  it('al singolare non dice «1 chiamate»', () => {
    expect(calls(1)).toBe('1 chiamata')
  })
  it('a zero resta al plurale', () => {
    expect(calls(0)).toBe('0 chiamate')
  })
  it('al plurale conta', () => {
    expect(calls(27)).toBe('27 chiamate')
  })
})

describe('l’aggancio fra due annate, invariante 19', () => {
  /**
   * `canCarryFrom` is the pure half of invariant 19: "the ancestor of a team
   * belongs to an earlier annata of the same league". The rows it judges are
   * read by the service inside the transaction; nothing here touches a
   * database.
   *
   * Every case asserts the `reason`, not just `ok === false`. Four guards that
   * all answer "no" are indistinguishable from one guard that answers "no", and
   * the four reasons are four different sentences on the screen.
   */

  // 2026-27 e 2027-28 della stessa lega: due righe `league`, una serie sola.
  const corrente = { leagueId: 12, seriesId: 3, seasonId: '2027-28' }
  const passata = { leagueId: 7, seriesId: 3, seasonId: '2026-27' }

  it('accetta un’antenata dell’annata precedente della stessa lega', () => {
    expect(canCarryFrom(corrente, passata)).toEqual({ ok: true })
  })

  it('accetta un salto d’anno: 2025-26 → 2027-28', () => {
    // Il caso che l'utente ha nominato per primo: una squadra si ritira e più
    // tardi rientra, e si aggancia al suo ultimo anno, non a quello prima.
    // La spec §4 lo dice per esteso: `carried_from_team_id` può puntare a
    // qualsiasi annata precedente.
    const rientrata = { leagueId: 12, seriesId: 3, seasonId: '2027-28' }
    const ultimoAnnoGiocato = { leagueId: 5, seriesId: 3, seasonId: '2025-26' }
    expect(canCarryFrom(rientrata, ultimoAnnoGiocato)).toEqual({ ok: true })
  })

  it('rifiuta una squadra della stessa annata', () => {
    const sorella = { leagueId: 12, seriesId: 3, seasonId: '2027-28' }
    expect(canCarryFrom(corrente, sorella)).toEqual({ ok: false, reason: 'same-league' })
  })

  it('la stessa annata è «same-league» anche quando la lega non ha una serie', () => {
    // L'ordine delle guardie è parte del contratto: una squadra appaiata a una
    // sorella dice "sono la stessa annata", che è la frase utile, e non "non
    // sei in nessuna lega", che manda a creare una serie senza motivo.
    const sola = { leagueId: 4, seriesId: null, seasonId: '2026-27' }
    const sorella = { leagueId: 4, seriesId: null, seasonId: '2026-27' }
    expect(canCarryFrom(sola, sorella)).toEqual({ ok: false, reason: 'same-league' })
  })

  it('rifiuta quando l’annata corrente non è in nessuna lega', () => {
    const orfana = { leagueId: 12, seriesId: null, seasonId: '2027-28' }
    expect(canCarryFrom(orfana, passata)).toEqual({ ok: false, reason: 'no-series' })
  })

  it('rifiuta quando l’antenata non è in nessuna lega', () => {
    const orfana = { leagueId: 7, seriesId: null, seasonId: '2026-27' }
    expect(canCarryFrom(corrente, orfana)).toEqual({ ok: false, reason: 'no-series' })
  })

  it('rifiuta due annate che non sono in nessuna lega, e non le crede parenti', () => {
    // Il caso pericoloso: `null !== null` è falso, quindi senza la guardia
    // esplicita due leghe fuori serie passerebbero il confronto delle serie e
    // l'aggancio sarebbe lecito. Due leghe che non c'entrano niente
    // diventerebbero la stessa lega.
    const una = { leagueId: 1, seriesId: null, seasonId: '2027-28' }
    const altra = { leagueId: 2, seriesId: null, seasonId: '2026-27' }
    expect(canCarryFrom(una, altra)).toEqual({ ok: false, reason: 'no-series' })
  })

  it('rifiuta un’antenata di un’altra lega', () => {
    const estranea = { leagueId: 9, seriesId: 4, seasonId: '2026-27' }
    expect(canCarryFrom(corrente, estranea)).toEqual({ ok: false, reason: 'other-series' })
  })

  it('rifiuta un’antenata più recente', () => {
    expect(canCarryFrom(passata, corrente)).toEqual({ ok: false, reason: 'not-earlier' })
  })

  it('rifiuta due annate della stessa stagione', () => {
    // Lo stato che l'invariante 18 vieta con `idx_series_season`. L'indice può
    // essere caduto — o la serie può essere stata ricomposta a mano — e la
    // funzione deve dire di no lo stesso: è il confronto sul filo fra `>` e
    // `>=`.
    const gemella = { leagueId: 8, seriesId: 3, seasonId: '2027-28' }
    expect(canCarryFrom(corrente, gemella)).toEqual({ ok: false, reason: 'not-earlier' })
  })

  it('il ramo lecito si restringe a `ok: true` per il chiamante', () => {
    // Il servizio distingue i quattro rifiuti leggendo `reason`, che esiste
    // solo sul ramo negativo: se l'unione smettesse di essere discriminata,
    // `lineage.ts` non compilerebbe più e nessun test se ne accorgerebbe.
    const esito: CarryCheck = canCarryFrom(corrente, passata)
    expect(esito.ok ? 'lecito' : esito.reason).toBe('lecito')
  })
})

describe('la stagione da proporre all’annata nuova, spec §6', () => {
  /**
   * The mistake this function exists to prevent: preselecting "the most recent
   * installed listone", which in September is the very season the league is
   * finishing, and which invariant 18 forbids as a second annata of the same
   * league. An index violation would become a stack trace; here it becomes a
   * sentence.
   */

  it('propone il listone nuovo quando c’è', () => {
    const installed = ['2023-24', '2024-25', '2025-26', '2026-27', '2027-28']
    expect(nextSeasonFor(installed, ['2026-27'])).toBe('2027-28')
  })

  it('non propone la stagione che la lega sta già giocando', () => {
    // Il caso normale di settembre: il 2027-28 non è ancora uscito. La più
    // recente installata è la stessa che stai continuando, quindi la funzione
    // scende. Il 2025-26 non è un ripiego arbitrario: `series.attach` permette
    // di mettere in una lega un'annata passata, e riempire un buco all'indietro
    // è un gesto legittimo. La sola cosa vietata è ripetere una stagione.
    const installed = ['2023-24', '2024-25', '2025-26', '2026-27']
    expect(nextSeasonFor(installed, ['2026-27'])).toBe('2025-26')
  })

  it('salta le stagioni che la lega ha già, anche in mezzo', () => {
    const installed = ['2023-24', '2024-25', '2025-26', '2026-27']
    expect(nextSeasonFor(installed, ['2026-27', '2025-26'])).toBe('2024-25')
  })

  it('salta l’anno che manca al listone: 2025-26 → 2027-28', () => {
    // Tre listoni installati con un buco: il 2026-27 non è mai stato importato.
    // La lega ha giocato il 2025-26 e prosegue sul 2027-28.
    const installed = ['2023-24', '2025-26', '2027-28']
    expect(nextSeasonFor(installed, ['2025-26'])).toBe('2027-28')
  })

  it('con nessuna stagione presa propone la più recente installata', () => {
    expect(nextSeasonFor(['2023-24', '2024-25', '2025-26'], [])).toBe('2025-26')
  })

  it('senza listoni installati non propone niente', () => {
    expect(nextSeasonFor([], [])).toBeNull()
    expect(nextSeasonFor([], ['2026-27'])).toBeNull()
  })

  it('quando la lega ha già tutte le stagioni installate non propone niente', () => {
    const installed = ['2023-24', '2024-25', '2025-26', '2026-27']
    expect(nextSeasonFor(installed, [...installed])).toBeNull()
  })

  it('una stagione presa che non è installata non conta come installata', () => {
    // Una lega importata da un'altra macchina può portarsi dietro un'annata su
    // una stagione che qui non c'è. Non è una stagione da proporre né una da
    // scartare due volte.
    expect(nextSeasonFor(['2023-24', '2024-25'], ['2027-28'])).toBe('2024-25')
  })
})

describe('groupHome', () => {
  // `league.list` ordina per ultimo tocco: qui la 3 è la più recente.
  const leagues = [{ id: 3 }, { id: 1 }, { id: 2 }, { id: 4 }]

  it('lascia una lega senza serie dov era, in una riga singola', () => {
    expect(groupHome(leagues, [])).toEqual([
      { kind: 'league', leagueId: 3 },
      { kind: 'league', leagueId: 1 },
      { kind: 'league', leagueId: 2 },
      { kind: 'league', leagueId: 4 },
    ])
  })

  it('mette il gruppo dove sta la sua annata più recentemente toccata', () => {
    const groups = groupHome(leagues, [
      {
        id: 7,
        name: 'Fanta fotta',
        annate: [
          { leagueId: 2, seasonId: '2026-27' },
          { leagueId: 1, seasonId: '2027-28' },
        ],
      },
    ])
    // La 1 è all'indice 1, la 2 all'indice 2: il gruppo prende l'1, quindi
    // scavalca la riga singola della 2 che prima gli stava in mezzo.
    expect(groups).toEqual([
      { kind: 'league', leagueId: 3 },
      { kind: 'series', seriesId: 7, name: 'Fanta fotta', leagueIds: [1, 2] },
      { kind: 'league', leagueId: 4 },
    ])
  })

  it('ordina le annate dalla più recente alla più vecchia, non come arrivano', () => {
    const groups = groupHome([{ id: 1 }, { id: 2 }, { id: 3 }], [
      {
        id: 7,
        name: 'Fanta fotta',
        annate: [
          { leagueId: 1, seasonId: '2025-26' },
          { leagueId: 2, seasonId: '2027-28' },
          { leagueId: 3, seasonId: '2026-27' },
        ],
      },
    ])
    expect(groups).toEqual([
      { kind: 'series', seriesId: 7, name: 'Fanta fotta', leagueIds: [2, 3, 1] },
    ])
  })

  it('mette per primo un contenitore vuoto, e ne conserva l’ordine', () => {
    const groups = groupHome([{ id: 1 }], [
      { id: 7, name: 'Fanta fotta', annate: [] },
      { id: 8, name: 'Lega degli amici', annate: [] },
    ])
    expect(groups).toEqual([
      { kind: 'series', seriesId: 7, name: 'Fanta fotta', leagueIds: [] },
      { kind: 'series', seriesId: 8, name: 'Lega degli amici', leagueIds: [] },
      { kind: 'league', leagueId: 1 },
    ])
  })

  it('scarta l’annata che league.list non ha più e tiene in piedi il gruppo', () => {
    // Il fotogramma dopo un `league.delete`: `series.list` cita ancora la 99.
    const groups = groupHome([{ id: 1 }], [
      {
        id: 7,
        name: 'Prova del giro',
        annate: [
          { leagueId: 99, seasonId: '2027-28' },
          { leagueId: 1, seasonId: '2026-27' },
        ],
      },
    ])
    expect(groups).toEqual([
      { kind: 'series', seriesId: 7, name: 'Prova del giro', leagueIds: [1] },
    ])
  })
})

describe('dissolvedPairings', () => {
  // Due annate: la vecchia (10) con due squadre, la nuova (20) con tre. Due
  // fili la attraversano, la terza squadra del 20 è entrata quest'anno.
  const annate = [
    {
      leagueId: 10,
      teams: [
        { id: 1, carriedFromTeamId: null },
        { id: 2, carriedFromTeamId: null },
      ],
    },
    {
      leagueId: 20,
      teams: [
        { id: 3, carriedFromTeamId: 1 },
        { id: 4, carriedFromTeamId: 2 },
        { id: 5, carriedFromTeamId: null },
      ],
    },
  ]

  it('conta tutti i fili della lega quando la lega intera se ne va', () => {
    expect(dissolvedPairings(annate, null)).toBe(2)
  })

  it('conta i fili in uscita dall’annata che se ne va', () => {
    expect(dissolvedPairings(annate, 20)).toBe(2)
  })

  it('conta anche i fili in entrata, che nell’annata vecchia non sono scritti', () => {
    // La metà che si dimentica: nel 10 nessuna squadra ha un'antenata, e un
    // conteggio dei soli fili in uscita direbbe zero.
    expect(dissolvedPairings(annate, 10)).toBe(2)
  })

  it('conta fino a uno', () => {
    const uno = [annate[0], { leagueId: 20, teams: [{ id: 3, carriedFromTeamId: 1 }] }]
    expect(dissolvedPairings(uno, 10)).toBe(1)
  })

  it('conta fino a zero su una lega dove nessuno ha appaiato niente', () => {
    const nessuno = [annate[0], { leagueId: 20, teams: [{ id: 5, carriedFromTeamId: null }] }]
    expect(dissolvedPairings(nessuno, null)).toBe(0)
    expect(dissolvedPairings(nessuno, 10)).toBe(0)
  })
})

describe('leagueYears', () => {
  it('conta fino a uno e a zero', () => {
    expect(leagueYears(0)).toBe('nessuna annata')
    expect(leagueYears(1)).toBe('1 annata')
    expect(leagueYears(2)).toBe('2 annate')
  })
})

describe('byPlayerNewestFirst', () => {
  /**
   * Valori d'oro e non un confronto fra due uscite della stessa funzione: il
   * CLAUDE.md lo elenca fra i cinque modi in cui `/muta` mente — un'uguaglianza
   * prova che la funzione è deterministica, non *quale* forma produce, e la
   * forma qui è il contratto (la copy legge la prima riga come «l'anno scorso»).
   */
  const righe = [
    { playerId: 7, seasonId: '2024-25', price: 88, teamName: 'Notte Fonda' },
    { playerId: 9, seasonId: '2025-26', price: 12, teamName: 'Gambe Grosse' },
    { playerId: 7, seasonId: '2026-27', price: 120, teamName: 'Gambe Grosse' },
    { playerId: 7, seasonId: '2025-26', price: 101, teamName: 'Anonima Sequestri' },
  ]

  it('raggruppa per giocatore e mette davanti la stagione più recente', () => {
    const out = byPlayerNewestFirst(righe)
    expect([...out.keys()]).toEqual([7, 9])
    expect(out.get(7)).toEqual([
      { playerId: 7, seasonId: '2026-27', price: 120, teamName: 'Gambe Grosse' },
      { playerId: 7, seasonId: '2025-26', price: 101, teamName: 'Anonima Sequestri' },
      { playerId: 7, seasonId: '2024-25', price: 88, teamName: 'Notte Fonda' },
    ])
    expect(out.get(9)).toEqual([
      { playerId: 9, seasonId: '2025-26', price: 12, teamName: 'Gambe Grosse' },
    ])
  })

  it('non tocca l’array in ingresso', () => {
    const prima = righe.map((r) => r.seasonId)
    byPlayerNewestFirst(righe)
    expect(righe.map((r) => r.seasonId)).toEqual(prima)
  })

  it('su nessuna riga risponde con una mappa vuota', () => {
    expect(byPlayerNewestFirst([]).size).toBe(0)
  })
})

describe('lineageThreads', () => {
  const ids = [10, 11, 20, 21]

  it('cuce due annate in un filo solo, dalla più vecchia alla più recente', () => {
    expect(lineageThreads(ids, [{ teamId: 20, carriedFromTeamId: 10 }])).toEqual([
      [10, 20],
      [11],
      [21],
    ])
  })

  it('cuce tre annate di fila', () => {
    expect(
      lineageThreads([1, 2, 3], [
        { teamId: 2, carriedFromTeamId: 1 },
        { teamId: 3, carriedFromTeamId: 2 },
      ]),
    ).toEqual([[1, 2, 3]])
  })

  it('scarta un filo la cui antenata non è nell’elenco', () => {
    // L'annata dell'antenata è stata staccata dalla lega: la riga di
    // `team_lineage` c'è ancora, e non deve cucire niente.
    expect(lineageThreads([20], [{ teamId: 20, carriedFromTeamId: 99 }])).toEqual([[20]])
  })

  it('scartata l’antenata, la squadra resta una radice fra le altre — non slitta in coda', () => {
    // `/muta` lo trova: se lo scarto guardasse solo `edge.teamId`, `ancestor`
    // registrerebbe comunque 20→99 e la sua radice slitterebbe al secondo giro
    // («ciò che è rimasto»), dopo quella di 21 — stesso insieme di fili, ordine
    // diverso, e un `toEqual` sull'array se ne accorge dove uno sull'insieme no.
    expect(
      lineageThreads([20, 21], [{ teamId: 20, carriedFromTeamId: 99 }]),
    ).toEqual([[20], [21]])
  })

  it('non gira all’infinito su un ciclo, e lo rende come un filo solo', () => {
    expect(
      lineageThreads([1, 2], [
        { teamId: 1, carriedFromTeamId: 2 },
        { teamId: 2, carriedFromTeamId: 1 },
      ]),
    ).toEqual([[1, 2]])
  })
})

describe('groupRebuys', () => {
  const seasons = ['2025-26', '2026-27']
  const buy = (
    seasonId: string,
    identityKey: string,
    name: string,
    teamId: number,
    teamName: string,
    price: number,
  ): SeriesBuy => ({
    seasonId,
    identityKey,
    name,
    teamId,
    teamName,
    price,
    slotRole: 'A',
  })

  it('tiene solo chi compare in almeno due annate', () => {
    const rows = groupRebuys(
      [
        buy('2025-26', 'fc-1', 'Martinez L.', 10, 'Gambe Grosse', 120),
        buy('2026-27', 'fc-1', 'Martinez', 20, 'Gambe Grosse', 145),
        buy('2026-27', 'fc-2', 'Kean', 21, 'Notte Fonda', 60),
      ],
      seasons,
    )
    // Valore d'oro: l'oggetto intero, non un `toMatchObject`. Due campi con lo
    // stesso valore si scambiano senza che niente se ne accorga.
    expect(rows).toEqual([
      {
        identityKey: 'fc-1',
        // Il nome dell'annata più recente, non quello del primo listone.
        name: 'Martinez',
        annateCount: 2,
        cells: [
          buy('2025-26', 'fc-1', 'Martinez L.', 10, 'Gambe Grosse', 120),
          buy('2026-27', 'fc-1', 'Martinez', 20, 'Gambe Grosse', 145),
        ],
      },
    ])
  })

  it('scarta un acquisto di un’annata che non è fra le colonne', () => {
    const rows = groupRebuys(
      [
        buy('2024-25', 'fc-1', 'Martinez L.', 1, 'Fuori Serie', 90),
        buy('2025-26', 'fc-1', 'Martinez L.', 10, 'Gambe Grosse', 120),
        buy('2026-27', 'fc-1', 'Martinez', 20, 'Gambe Grosse', 145),
      ],
      seasons,
    )
    expect(rows[0].annateCount).toBe(2)
    expect(rows[0].cells).toHaveLength(2)
  })

  it('ordina per numero di annate, poi per nome', () => {
    const rows = groupRebuys(
      [
        buy('2025-26', 'fc-9', 'Zaccagni', 10, 'Gambe Grosse', 30),
        buy('2026-27', 'fc-9', 'Zaccagni', 20, 'Gambe Grosse', 35),
        buy('2025-26', 'fc-3', 'Bastoni', 11, 'Notte Fonda', 40),
        buy('2026-27', 'fc-3', 'Bastoni', 21, 'Notte Fonda', 44),
      ],
      seasons,
    )
    expect(rows.map((r) => r.name)).toEqual(['Bastoni', 'Zaccagni'])
  })

  it('non tiene chi è stato comprato una volta sola', () => {
    expect(groupRebuys([buy('2026-27', 'fc-2', 'Kean', 21, 'Notte Fonda', 60)], seasons)).toEqual([])
  })
})

describe('orderSeriesRows', () => {
  type Row = SeriesRowKey & { label: string }

  /**
   * Una riga nuova a ogni chiamata, e ogni prova si costruisce le sue. Un array
   * di modulo ordinato sul posto da una prova arriverebbe già ordinato alla
   * successiva, e l'asserzione passerebbe in tutti e due i mondi: è la trappola
   * del fissato condiviso per riferimento.
   */
  const row = (
    label: string,
    seasonId: string,
    identityKey: string,
    sequence: number,
    released: boolean,
  ): Row => ({ label, seasonId, identityKey, sequence, released })
  const labels = (rows: readonly Row[]): string[] => orderSeriesRows(rows).map((r) => r.label)

  /**
   * Il caso per cui la funzione esiste, coi numeri dell'harness dell'export:
   * dopo un import gli acquisti ripartono da 1, lo svincolo di Zaccagni resta a
   * 7 e il suo riacquisto diventa 3. Per sola sequenza il riacquisto verrebbe
   * prima, e `groupRebuys` nominerebbe chi lo aveva prima della riparazione.
   */
  it('dopo un import il riacquisto viene dopo il suo svincolo, anche con la sequenza più bassa', () => {
    expect(
      labels([
        row('Dimarco', '2026-27', 'fc-2', 1, false),
        row('Lautaro', '2026-27', 'fc-3', 2, false),
        row('Zaccagni ripreso', '2026-27', 'fc-5', 3, false),
        row('Perin svincolato', '2026-27', 'fc-6', 3, true),
        row('Zaccagni svincolato', '2026-27', 'fc-5', 7, true),
      ]),
    ).toEqual(['Dimarco', 'Lautaro', 'Perin svincolato', 'Zaccagni svincolato', 'Zaccagni ripreso'])
  })

  /**
   * Le tre righe della trappola del comparatore nel CLAUDE.md: col confronto
   * «a parità di giocatore lo svincolo prima, altrimenti per sequenza» si chiude
   * un ciclo, e il `sort` di V8 dà tre ordini diversi per le sei permutazioni.
   * Un ordine vero ne dà uno solo, qualunque sia l'ingresso.
   */
  it('è un ordine: le sei permutazioni delle stesse tre righe danno la stessa lista', () => {
    const permutazioni = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ]
    for (const p of permutazioni) {
      const tre = [
        row('Zaccagni ripreso', '2026-27', 'fc-5', 3, false),
        row('Zaccagni svincolato', '2026-27', 'fc-5', 7, true),
        row('Kean', '2026-27', 'fc-9', 5, false),
      ]
      expect(labels(p.map((i) => tre[i]))).toEqual(['Kean', 'Zaccagni svincolato', 'Zaccagni ripreso'])
    }
  })

  it('le annate dalla più recente, qualunque sia la sequenza', () => {
    expect(
      labels([
        row('Bastoni 2025-26', '2025-26', 'fc-3', 1, false),
        row('Kean 2026-27', '2026-27', 'fc-9', 40, false),
      ]),
    ).toEqual(['Kean 2026-27', 'Bastoni 2025-26'])
  })

  /**
   * Uno svincolo sposta il riacquisto della **sua** annata. Zaccagni svincolato
   * l'anno prima e comprato normalmente in questa non è un riacquisto, e resta
   * al suo posto d'asta: una chiave sul solo giocatore lo manderebbe in fondo.
   */
  it('uno svincolo di un’altra annata non sposta l’acquisto dello stesso giocatore', () => {
    expect(
      labels([
        row('Zaccagni svincolato 2025-26', '2025-26', 'fc-5', 4, true),
        row('Kean 2026-27', '2026-27', 'fc-9', 2, false),
        row('Zaccagni 2026-27', '2026-27', 'fc-5', 1, false),
      ]),
    ).toEqual(['Zaccagni 2026-27', 'Kean 2026-27', 'Zaccagni svincolato 2025-26'])
  })

  /**
   * Una copia, come `byPlayerNewestFirst`: chi chiama può passare righe che
   * appartengono a qualcun altro.
   */
  it('non riordina l’array che riceve', () => {
    const righe = [row('secondo', '2026-27', 'fc-2', 2, false), row('primo', '2026-27', 'fc-1', 1, false)]
    expect(labels(righe)).toEqual(['primo', 'secondo'])
    expect(righe.map((r) => r.label)).toEqual(['secondo', 'primo'])
  })
})

/**
 * Fase 10, l'aritmetica dei crediti della riparazione di gennaio, spec §7.
 *
 * **I numeri qui sono scritti a mano, e il perché è la metà del valore di questo file.** Il
 * fissato che la repo ha sotto mano non regge queste prove: misurato l'8 settembre 2026 su una
 * copia dei tre file di `~/.config/Fanta Help (dev)`, `purchase` ha 35 righe e **34 valgono 1
 * credito** — `select price, count(*) from purchase group by price` risponde `{1: 34}` e
 * `{100: 1}`. Su un credito solo `refundOf(1, 'all')` e `refundOf(1, 'half')` danno **entrambi 1**,
 * quindi una prova costruita sul prezzo che il database di sviluppo ha davvero passerebbe identica
 * con le due politiche scambiate — nel servizio, nel dialogo delle regole, nel resoconto di
 * gennaio. È la riga del CLAUDE.md sui due campi di un fissato con lo stesso valore, presa prima
 * che diventasse un difetto.
 *
 * I valori d'oro sono quelli della risposta 4 dell'utente: 47 → 24, 45 → 23, 1 → 1, 0 → 0. I primi
 * due sono quelli che l'utente ha nominato per decidere l'arrotondamento, e sono dispari apposta:
 * su un prezzo pari le tre funzioni di arrotondamento coincidono e non provano niente. Lo 0 non è
 * inventato — `purchase_price` è `>= 0` (`schema.ts:407`, DDL riga 211) e la spec §8 ricorda che la
 * revisione ammette un acquisto a zero — ma va detto per intero: **oggi nessuna riga vale 0**, e
 * questo è un caso legale mai visto, non un caso misurato.
 */
describe('i crediti della riparazione di gennaio, spec §7', () => {
  it('con la politica «tutto» torna indietro esattamente la cifra pagata', () => {
    expect(refundOf(47, 'all')).toBe(47)
    expect(refundOf(45, 'all')).toBe(45)
    expect(refundOf(1, 'all')).toBe(1)
    expect(refundOf(0, 'all')).toBe(0)
  })

  it('con la politica «metà» arrotonda al più vicino: i quattro valori della risposta 4', () => {
    // Valore d'oro, scritto per intero: è il contratto, non un campione. 23,5 → 24 e 22,5 → 23,
    // cioè il mezzo credito va sempre alla squadra che svincola.
    expect(refundOf(47, 'half')).toBe(24)
    expect(refundOf(45, 'half')).toBe(23)
    expect(refundOf(1, 'half')).toBe(1)
    expect(refundOf(0, 'half')).toBe(0)
  })

  it('le due politiche danno cifre diverse su un prezzo che le distingue', () => {
    // La prova che uno scambio fra `all` e `half` non è invisibile. Senza questa riga i due rami
    // del ternario potrebbero essere invertiti e tutto il resto resterebbe verde sul fissato vero.
    expect(refundOf(47, 'all')).not.toBe(refundOf(47, 'half'))
    expect(refundOf(100, 'all')).not.toBe(refundOf(100, 'half'))
  })

  it('su un credito solo le due politiche coincidono, ed è il fissato che non regge', () => {
    // Non è un difetto: è il fatto che rende inutilizzabili i 34 acquisti da 1 credito del
    // database di sviluppo. Scritto come prova perché il giorno che qualcuno costruisce un
    // fissato per la riparazione questa riga gli dice in faccia quale prezzo non deve scegliere.
    expect(refundOf(1, 'half')).toBe(refundOf(1, 'all'))
  })

  it('non inventa crediti: il rimborso sta fra zero e la cifra pagata', () => {
    // La rete che il CHECK `player_release_refund` mette nel database, provata qui dove la regola
    // vive davvero — un rifiuto che passasse dal CHECK arriverebbe al renderer come `UNKNOWN`.
    for (let price = 0; price <= 300; price += 1) {
      for (const policy of REFUND_POLICIES) {
        const refund = refundOf(price, policy)
        expect(refund).toBeGreaterThanOrEqual(0)
        expect(refund).toBeLessThanOrEqual(price)
      }
    }
  })

  it('le due politiche sono due, e sono queste', () => {
    // `REFUND_POLICIES` non è un'etichetta interna: le stesse due stringhe stanno nei CHECK di
    // `repair_window` e negli `z.enum` dei contratti e dello snapshot. Rinominarne una qui e non
    // là passerebbe il typecheck e romperebbe la scrittura.
    const policies: readonly RefundPolicy[] = REFUND_POLICIES
    const reasons: readonly ReleaseReason[] = RELEASE_REASONS
    expect(policies).toEqual(['all', 'half'])
    expect(reasons).toEqual(['still_in_serie_a', 'gone_from_serie_a'])
  })

  it('quello che lo svincolo brucia è la parte non tornata indietro', () => {
    expect(sunkOf(47, refundOf(47, 'all'))).toBe(0)
    expect(sunkOf(47, refundOf(47, 'half'))).toBe(23)
    expect(sunkOf(45, refundOf(45, 'half'))).toBe(22)
    expect(sunkOf(1, refundOf(1, 'half'))).toBe(0)
  })

  it('recuperati più bruciati fanno sempre la cifra pagata', () => {
    // L'identità su cui si appoggia il resoconto di gennaio: se questa cade, «recuperati» e
    // «bruciati» stampati a pochi centimetri l'uno dall'altro smettono di raccontare la stessa
    // storia, e nessuno dei due numeri fallisce da solo.
    for (let price = 0; price <= 300; price += 1) {
      for (const policy of REFUND_POLICIES) {
        const refund = refundOf(price, policy)
        expect(refund + sunkOf(price, refund)).toBe(price)
      }
    }
  })

  it('senza finestra i crediti sono la sottrazione di sempre', () => {
    // Il caso di ogni annata precedente alla Fase 10: `sunk` vale 0 e `creditsOf` deve dare
    // esattamente quello che `rosterState` dava prima, o il numero cambia sotto i piedi di leghe
    // già cristallizzate.
    expect(creditsOf(500, 415, 0)).toBe(85)
    expect(creditsOf(500, 0, 0)).toBe(500)
  })

  it('toglie anche i bruciati, e sono i tre numeri del resoconto di gennaio', () => {
    // «spesi 415 · bruciati 23 · in mano 62» del gesto 11, che somma al budget.
    expect(creditsOf(500, 415, 23)).toBe(62)
    expect(415 + 23 + 62).toBe(500)
  })

  it('l’identità budget = spesi + bruciati + in mano regge su qualunque terna', () => {
    for (const budget of [0, 1, 300, 500]) {
      for (const spent of [0, 1, 199, 415]) {
        for (const sunk of [0, 1, 23, 84]) {
          expect(spent + sunk + creditsOf(budget, spent, sunk)).toBe(budget)
        }
      }
    }
  })

  it('scende sotto zero invece di fingere, come fa oggi rosterState', () => {
    // Nessun `Math.max(0, …)` qui, e non per dimenticanza: il §4.10 del documento 2 permette di
    // spostare un giocatore su una squadra già sforata, quindi una rosa in rosso esiste davvero e
    // va **mostrata**. Lo zero lo impone `maxBid` (`domain.ts:608`), che risponde a un'altra
    // domanda — quanto si può offrire, che negativo non ha senso.
    expect(creditsOf(500, 520, 0)).toBe(-20)
    expect(creditsOf(500, 480, 40)).toBe(-20)
  })
})

/**
 * La macchina a stati della finestra, invariante 23.
 *
 * Gemella del ciclo di vita della lega qui sopra, e per la stessa ragione del documento 6 §3: la
 * transizione è una funzione pura, il servizio la chiama invece di riscriverla, e Vitest può
 * guardarla senza toccare il database. Il CHECK `repair_window_phase_times` copre la metà che
 * SQLite sa fare da solo — fase e timbri coerenti nella stessa riga — e non può coprire questa,
 * perché un CHECK non vede la riga di prima.
 */
describe('le fasi della riparazione, invariante 23', () => {
  it('percorre le due frecce, in avanti', () => {
    expect(canRepairStep('release', 'bidding')).toBe(true)
    expect(canRepairStep('bidding', 'done')).toBe(true)
  })

  it('non torna indietro: gli svincoli chiusi restano chiusi', () => {
    // Il gesto 7 è un confine, non un interruttore: riaprirlo rimetterebbe in gioco crediti già
    // rimborsati con l'asta in corso.
    expect(canRepairStep('bidding', 'release')).toBe(false)
    expect(canRepairStep('done', 'bidding')).toBe(false)
    expect(canRepairStep('done', 'release')).toBe(false)
  })

  it('non salta la fase degli svincoli', () => {
    // Saltare da `release` a `done` chiuderebbe una riparazione senza che l'asta sia mai stata
    // aperta, e il CHECK dei timbri non se ne accorgerebbe: `releases_closed_at` e `closed_at`
    // sarebbero entrambi valorizzati, che è esattamente la riga che `done` ammette.
    expect(canRepairStep('release', 'done')).toBe(false)
  })

  it('non resta fermo dicendo di essersi mosso', () => {
    const phases: readonly RepairPhase[] = REPAIR_PHASES
    for (const phase of phases) expect(canRepairStep(phase, phase)).toBe(false)
  })

  it('«chiusa» è un capolinea', () => {
    expect(REPAIR_TRANSITIONS.done).toEqual([])
  })

  /**
   * Le tre fasi hanno **due** frecce e nient'altro. Contarle è il solo modo di accorgersi di una
   * freccia aggiunta per comodità in un task futuro: i casi qui sopra dicono che ogni freccia
   * *attesa* c'è, non che non ce ne siano altre. È lo stesso test che il ciclo di vita della lega
   * ha per le sue cinque.
   */
  it('ha esattamente le due transizioni della spec §3', () => {
    const arrows = REPAIR_PHASES.flatMap((from) => REPAIR_TRANSITIONS[from])
    expect(arrows).toHaveLength(2)
  })

  it('le tre fasi sono tre, e sono queste', () => {
    // Le stesse tre stringhe del CHECK `repair_window_phase`.
    expect(REPAIR_PHASES).toEqual(['release', 'bidding', 'done'])
  })
})
