import { describe, expect, it } from 'vitest'
import { CLASSIC_ROLES, ROLE_LABELS, ROLE_LABELS_ONE, type ViolationCode } from './domain'
import {
  errorMessages,
  freePlayers,
  notices,
  openAnnate,
  pairings,
  releases,
  teamsLeaving,
  unpairedTeams,
  violationMessage,
  type ErrorCode,
} from './errors'

/**
 * Le due conferme della Fase 9, provate su tutti i rami.
 *
 * Non è copertura per la copertura: è la famiglia di frasi che il CLAUDE.md dice
 * già uscita sbagliata tre volte, e i suoi difetti — «1 appaiamento si
 * sciolgono», «nessuna annata restano» — compilano benissimo e non fanno
 * fallire niente. Qui i rami sono cinque e due incrociano due conteggi: l'unico
 * modo di sapere che esistono tutti è scriverli.
 */
describe('pairings', () => {
  it('conta fino a uno', () => {
    expect(pairings(1)).toBe('1 appaiamento')
  })

  it('e oltre', () => {
    expect(pairings(3)).toBe('3 appaiamenti')
  })
})

describe('DETACH_ANNATA', () => {
  const p = { season: '2025-26', name: 'Fanta fotta' }

  it('a zero non promette nessuno scioglimento', () => {
    expect(notices.DETACH_ANNATA({ ...p, pairings: 0 })).toBe(
      'L’annata 2025-26 esce da Fanta fotta. Non c’è niente da sciogliere: le sue squadre non sono appaiate.',
    )
  })

  it('a uno concorda il verbo', () => {
    expect(notices.DETACH_ANNATA({ ...p, pairings: 1 })).toContain('si scioglie 1 appaiamento')
  })

  it('sopra a uno anche', () => {
    expect(notices.DETACH_ANNATA({ ...p, pairings: 4 })).toContain('si sciolgono 4 appaiamenti')
  })
})

describe('DELETE_SERIES', () => {
  const name = 'Fanta fotta'

  it('dice che le annate restano', () => {
    expect(notices.DELETE_SERIES({ name, annate: 3, pairings: 0 })).toBe(
      'Fanta fotta sparisce come lega e le sue 3 annate restano, separate.',
    )
  })

  it('a una annata sola non nomina appaiamenti, che non possono esistere', () => {
    expect(notices.DELETE_SERIES({ name, annate: 1, pairings: 0 })).toBe(
      'Fanta fotta sparisce come lega e la sua unica annata resta, da sola.',
    )
  })

  it('a zero annate non parla di annate', () => {
    expect(notices.DELETE_SERIES({ name, annate: 0, pairings: 0 })).toBe(
      'Fanta fotta non ha nessuna annata dentro: sparisce solo il raggruppamento.',
    )
  })

  it('conta gli appaiamenti a uno', () => {
    expect(notices.DELETE_SERIES({ name, annate: 2, pairings: 1 })).toContain(
      'si scioglie 1 appaiamento',
    )
  })

  it('e sopra a uno', () => {
    expect(notices.DELETE_SERIES({ name, annate: 2, pairings: 7 })).toContain(
      'si sciolgono 7 appaiamenti',
    )
  })
})

/**
 * The vocabulary of the multi-year phase, pinned to the exact sentence.
 *
 * Golden strings, not `toContain('annata')`: these two messages differ by one
 * word and by nothing else, so a check that only looks for a substring passes
 * with the two of them swapped — which is the single most likely way this file
 * ever goes wrong.
 */
describe('le parole: la lega è il contenitore, l’annata è la riga `league`', () => {
  it('nomina l’annata dove la rotta porta a una riga `league`', () => {
    expect(errorMessages.LEAGUE_MISSING()).toBe('Questa annata non esiste più.')
    expect(errorMessages.NOT_CRYSTALLISED()).toBe(
      'Questa annata non è cristallizzata: non c’è niente da riaprire.',
    )
    expect(errorMessages.LEAGUE_SEASON_MISSING({ seasonId: '2026-27' })).toBe(
      'La stagione 2026-27 non è installata. Importa il listone prima di creare l’annata.',
    )
    expect(errorMessages.PLAYER_WRONG_SEASON({ season: 'Serie A 2026/27' })).toBe(
      'Questo giocatore non è nel listone Serie A 2026/27 dell’annata',
    )
  })

  it('nomina la lega dove parla del contenitore', () => {
    expect(errorMessages.SERIES_MISSING()).toBe('Questa lega non esiste più.')
    expect(errorMessages.CARRY_OTHER_SERIES()).toBe('Le due annate non sono della stessa lega.')
  })
})

/**
 * The counting branches of the two messages this task rewrote.
 *
 * `LEAGUE_HAS_PURCHASES` has no zero branch on purpose: the service raises it
 * only when it counted something, and a branch no data can reach is a line that
 * pretends to be there.
 */
describe('i rami che contano, a uno e a zero', () => {
  it('conta gli acquisti fino a uno', () => {
    expect(errorMessages.LEAGUE_HAS_PURCHASES({ n: 1 })).toBe(
      'Questa annata ha un acquisto registrato: toglilo dalla revisione prima di cancellarla.',
    )
    expect(errorMessages.LEAGUE_HAS_PURCHASES({ n: 12 })).toBe(
      'Questa annata ha 12 acquisti: toglili dalla revisione prima di cancellarla.',
    )
  })

  it('conta gli slot fino a zero, senza articolo davanti al ruolo', () => {
    const zero = errorMessages.ROLE_SLOTS_FULL({
      team: 'Gambe Grosse',
      n: 0,
      one: ROLE_LABELS_ONE.A,
      many: ROLE_LABELS.A,
    })
    expect(zero).toBe('L’annata non ha slot da attaccante.')
    expect(
      errorMessages.ROLE_SLOTS_FULL({
        team: 'Gambe Grosse',
        n: 1,
        one: ROLE_LABELS_ONE.A,
        many: ROLE_LABELS.A,
      }),
    ).toBe('Gambe Grosse ha già un attaccante')
    expect(
      errorMessages.PLAN_ROLE_FULL({ n: 0, one: ROLE_LABELS_ONE.P, many: ROLE_LABELS.P }),
    ).toBe('L’annata non ha slot da portiere.')
    expect(
      errorMessages.PLAN_ROLE_FULL({ n: 1, one: ROLE_LABELS_ONE.P, many: ROLE_LABELS.P }),
    ).toBe('Il piano ha già un portiere: libera la casella o alza gli slot.')
  })

  /**
   * The guard that would have caught «per i attaccanti», on all four roles.
   *
   * Written as a shape and not as four more golden strings because what it
   * defends is a rule, not a sentence: no elided-article word may sit in front
   * of a vowel. `un` is deliberately out of the list — `un attaccante` is right.
   */
  it('nessun articolo che non elide, in nessuno dei quattro ruoli', () => {
    const badArticle = /\b(i|il|lo|la|gli|le|dei|degli|delle)\s+[aeiouAEIOU]/
    for (const role of CLASSIC_ROLES) {
      const args = { n: 0, one: ROLE_LABELS_ONE[role], many: ROLE_LABELS[role] }
      expect(errorMessages.PLAN_ROLE_FULL(args)).not.toMatch(badArticle)
      expect(errorMessages.ROLE_SLOTS_FULL({ team: 'X', ...args })).not.toMatch(badArticle)
    }
  })
})

/**
 * Giro di correzione 1 sul Task 13, rilievo 1 — `revisore-copy`.
 *
 * Il verbo precede il numero («Vanno via N squadre»), quindi il ramo singolare
 * deve concordare anche lui («Va via 1 squadra», non «Vanno via 1 squadra») e
 * non solo il sostantivo. Tre rami e non due: lo zero è raggiungibile, perché
 * `deleteTeam` non impone nessun minimo di squadre.
 */
describe('teamsLeaving', () => {
  it('conta fino a zero: deleteTeam non ha un minimo di squadre', () => {
    expect(teamsLeaving(0)).toBe('Non c’è nessuna squadra da portare via.')
  })

  it('a uno concorda anche il verbo, non solo il sostantivo', () => {
    expect(teamsLeaving(1)).toBe('Va via 1 squadra.')
  })

  it('sopra a uno il verbo torna plurale', () => {
    expect(teamsLeaving(3)).toBe('Vanno via 3 squadre.')
  })
})

/**
 * Giro di correzione 1 sul Task 13, rilievo 2 — `revisore-copy`.
 *
 * La frase non nomina «la lega»: è raggiungibile anche quando l'annata non ne
 * ha una (vedi `pairing.test.ts` e la sonda di `PairingView.tsx` per
 * `earlierAnnate(null, …)`), e in quel caso «la lega» non esisterebbe ancora.
 * Cita il gesto verbatim — «Continua l'anno prossimo» — com'è scritto sul
 * bottone, invece di parafrasarlo come un verbo con «la lega» per oggetto.
 */
describe('PAIRING_FIRST_YEAR', () => {
  it('cita il gesto verbatim e non presuppone un contenitore', () => {
    expect(notices.PAIRING_FIRST_YEAR()).toBe(
      'Questa è la prima annata: apri «Continua l’anno prossimo» e qui potrai appaiare le squadre.',
    )
  })
})

/**
 * Final-fix-report item 8: eight counting functions the fase 9 review found
 * with zero test occurrences, read by hand and found correct — which is
 * exactly why they still need golden values, per the CLAUDE.md rule that this
 * category of mistake has already slipped through three times.
 */

/**
 * `PAIRINGS_AT_RISK`, the replace-annata warning in `ImportSession`, spec
 * fase 9 §6. Six branches, not four: `total === 1` picks a different noun
 * form than `total > 1` on both the "all survive" and the "all break" side,
 * and "some break" has its own `broken === 1` branch for the verb. Golden
 * strings and not `toContain`, because three of the six share the words "gli
 * appaiamenti" and would still pass with two of them swapped.
 */
describe('PAIRINGS_AT_RISK', () => {
  it('nothing breaks, one thread total', () => {
    expect(notices.PAIRINGS_AT_RISK({ total: 1, broken: 0 })).toBe(
      'L’appaiamento con un’altra annata resta.',
    )
  })

  it('nothing breaks, several threads total', () => {
    expect(notices.PAIRINGS_AT_RISK({ total: 3, broken: 0 })).toBe(
      'Restano tutti e 3 gli appaiamenti con le altre annate.',
    )
  })

  it('everything breaks, one thread total', () => {
    expect(notices.PAIRINGS_AT_RISK({ total: 1, broken: 1 })).toBe(
      'Si scioglie l’appaiamento con un’altra annata: rifallo dopo l’import.',
    )
  })

  it('everything breaks, several threads total', () => {
    expect(notices.PAIRINGS_AT_RISK({ total: 3, broken: 3 })).toBe(
      'Si sciolgono tutti e 3 gli appaiamenti con le altre annate: rifalli dopo l’import.',
    )
  })

  it('one breaks out of several, singular verb', () => {
    expect(notices.PAIRINGS_AT_RISK({ total: 3, broken: 1 })).toBe(
      'Si scioglie 1 appaiamento su 3: rifallo dopo l’import.',
    )
  })

  it('more than one breaks out of more, plural verb and noun', () => {
    expect(notices.PAIRINGS_AT_RISK({ total: 3, broken: 2 })).toBe(
      'Si sciolgono 2 appaiamenti su 3: rifalli dopo l’import.',
    )
  })
})

/** `unpairedTeams`, the caption every comparison prints, spec §6. */
describe('unpairedTeams', () => {
  it('nobody left out', () => {
    expect(unpairedTeams([])).toBe('Tutte le squadre hanno un filo fra le annate.')
  })

  it('one team, named rather than counted', () => {
    expect(unpairedTeams(['Gambe Grosse'])).toBe(
      'Gambe Grosse non è appaiata: non compare nel confronto.',
    )
  })

  it('several teams, counted and listed', () => {
    expect(unpairedTeams(['Gambe Grosse', 'Notte Fonda'])).toBe(
      '2 squadre non sono appaiate e non compaiono nel confronto: Gambe Grosse, Notte Fonda.',
    )
  })
})

/** `openAnnate`, the caption over a spending comparison, spec §7. */
describe('openAnnate', () => {
  it('every annata is crystallised', () => {
    expect(openAnnate([])).toBe('Tutte le annate sono cristallizzate.')
  })

  it('one annata still open, singular verb and noun', () => {
    expect(openAnnate(['2025-26'])).toBe(
      '2025-26 è ancora aperta: la sua colonna resta vuota, perché la spesa per reparto si legge dal resoconto cristallizzato.',
    )
  })

  it('several annate still open, plural verb and possessive', () => {
    expect(openAnnate(['2025-26', '2024-25'])).toBe(
      '2025-26, 2024-25 sono ancora aperte: le loro colonne restano vuote, perché la spesa per reparto si legge dal resoconto cristallizzato.',
    )
  })
})

/**
 * `PAIRING_UNPAIRED`, atop the pairing screen. Zero is its own full sentence
 * — not "0 squadre aspettano" — because it is the one count that means every
 * team already has an ancestor.
 */
describe('PAIRING_UNPAIRED', () => {
  it('zero is a different sentence, not "0 squadre"', () => {
    expect(notices.PAIRING_UNPAIRED({ n: 0 })).toBe('Ogni squadra ha la sua antenata.')
  })

  it('one, verb agrees and not just the noun', () => {
    expect(notices.PAIRING_UNPAIRED({ n: 1 })).toBe('1 squadra aspetta ancora una decisione.')
  })

  it('several, verb turns plural too', () => {
    expect(notices.PAIRING_UNPAIRED({ n: 3 })).toBe('3 squadre aspettano ancora una decisione.')
  })
})

/**
 * `PAIRING_RETIRING`, the "thread of length one" — no zero branch, because
 * the caller only prints the section when the list has something in it.
 */
describe('PAIRING_RETIRING', () => {
  it('one, singular verb and possessive', () => {
    expect(notices.PAIRING_RETIRING({ n: 1 })).toBe(
      '1 squadra si ritira: le sue annate passate restano nei confronti.',
    )
  })

  it('several, verb and possessive both turn plural', () => {
    expect(notices.PAIRING_RETIRING({ n: 3 })).toBe(
      '3 squadre si ritirano: le loro annate passate restano nei confronti.',
    )
  })
})

/**
 * `PAIRING_UNDECIDED`, the same teams as `PAIRING_RETIRING` while a team of
 * this annata is still without an ancestor — also no zero branch.
 */
describe('PAIRING_UNDECIDED', () => {
  it('one', () => {
    expect(notices.PAIRING_UNDECIDED({ n: 1 })).toBe(
      '1 squadra delle annate precedenti non è ancora stata continuata, e nessuno ha detto che si ritira.',
    )
  })

  it('several, verb and participle both turn plural', () => {
    expect(notices.PAIRING_UNDECIDED({ n: 3 })).toBe(
      '3 squadre delle annate precedenti non sono ancora state continuate, e nessuno ha detto che si ritirano.',
    )
  })
})

/**
 * `NEVER_BOUGHT_BEFORE`, the player-detail caption for comparison 3 — no zero
 * branch, because the block itself is not drawn when there are no earlier
 * annate to speak of.
 */
describe('NEVER_BOUGHT_BEFORE', () => {
  it('one annata, the elided article and no number', () => {
    expect(notices.NEVER_BOUGHT_BEFORE({ n: 1 })).toBe(
      'Nessuno l’ha preso nell’annata precedente.',
    )
  })

  it('several annate, the number returns', () => {
    expect(notices.NEVER_BOUGHT_BEFORE({ n: 3 })).toBe(
      'Nessuno l’ha preso nelle 3 annate precedenti.',
    )
  })
})

/**
 * `NO_NEXT_SEASON`, an interface refusal no service raises — a league that
 * already has an annata for every installed listone. No counting branch: the
 * sentence never names a number.
 */
describe('NO_NEXT_SEASON', () => {
  it('names the league and nothing else', () => {
    expect(notices.NO_NEXT_SEASON({ name: 'Fanta fotta' })).toBe(
      'Fanta fotta ha già un’annata per ogni listone installato: importa il listone nuovo prima di continuare.',
    )
  })
})

/**
 * La garanzia che `ViolationCode` esiste per portare: ogni codice che
 * `checkPurchase` può produrre è anche un codice di `errorMessages`.
 *
 * Metà tipo e metà esecuzione, e le due metà cadono in momenti diversi. Il
 * `satisfies Record<ViolationCode, ErrorCode>` è **esaustivo sulle chiavi** — una
 * variante aggiunta a `Violation` e dimenticata qui non compila — e vincola ogni
 * valore a essere un `ErrorCode`; ma Vitest cancella i tipi prima di eseguire,
 * quindi quella metà la fa cadere soltanto `npm run typecheck`, mai `npm test`.
 * Il ciclo qui sotto è la metà che `npm test` vede: che il messaggio esista
 * davvero e sia una funzione.
 */
const VIOLATION_CODES = {
  BELOW_MIN_BID: 'BELOW_MIN_BID',
  BELOW_REPURCHASE_FLOOR: 'BELOW_REPURCHASE_FLOOR',
  ROLE_SLOTS_FULL: 'ROLE_SLOTS_FULL',
  INSUFFICIENT_CREDITS: 'INSUFFICIENT_CREDITS',
  EXCEEDS_MAX_BID: 'EXCEEDS_MAX_BID',
} as const satisfies Record<ViolationCode, ErrorCode>

describe('ogni ViolationCode è un ErrorCode', () => {
  it('e ognuno ha la sua frase', () => {
    for (const [key, code] of Object.entries(VIOLATION_CODES)) {
      expect(key).toBe(code)
      expect(typeof errorMessages[code]).toBe('function')
    }
  })
})

describe('BELOW_REPURCHASE_FLOOR', () => {
  /**
   * La frase del §6 gesto 8, parola per parola. La squadra nominata è quella che
   * sta comprando **ed è la stessa** che aveva svincolato: il pavimento del
   * riacquisto nasce soltanto su quella coppia, quindi «lo aveva pagato» parla di
   * chi sta puntando adesso e non di un terzo.
   */
  it('nomina la squadra e la cifra che aveva pagato', () => {
    expect(
      violationMessage(
        { code: 'BELOW_REPURCHASE_FLOOR', blocking: true, detail: { n: 47 } },
        'Gambe Grosse',
        'A',
      ),
    ).toBe('Gambe Grosse lo aveva pagato 47 crediti: per riprenderlo serve la stessa cifra')
  })
})

/**
 * I tre rami di `releases`, e i due rifiuti della Fase 10 che se la portano
 * dentro — spec §6 gesti 3 e 5.
 *
 * Lo zero è il ramo che vale la prova: senza, «0 svincoli» compila, esce, e lo
 * legge solo chi apre la schermata degli svincoli il primo giorno.
 *
 * Le due frasi dei rifiuti cambiano **anche il verbo** — «C’è già» contro «Ci
 * sono già» — e un ramo che coprisse il solo sostantivo lascerebbe fuori proprio
 * la parola che discorda. Il valore d'oro è scritto per intero e non con un
 * `toContain`: il contratto è la frase, apostrofo tipografico compreso, ed è
 * quello che dieci persone leggono a schermo.
 */
describe('releases', () => {
  it('a zero dice una parola, non una cifra', () => {
    expect(releases(0)).toBe('nessuno svincolo')
  })

  it('conta fino a uno', () => {
    expect(releases(1)).toBe('1 svincolo')
  })

  it('e oltre', () => {
    expect(releases(21)).toBe('21 svincoli')
  })
})

describe('REPAIR_HAS_RELEASES', () => {
  it('a uno concorda il verbo', () => {
    expect(errorMessages.REPAIR_HAS_RELEASES({ n: 1 })).toBe(
      'C’è già 1 svincolo: la riparazione non si annulla più.',
    )
  })

  it('sopra a uno anche', () => {
    expect(errorMessages.REPAIR_HAS_RELEASES({ n: 3 })).toBe(
      'Ci sono già 3 svincoli: la riparazione non si annulla più.',
    )
  })
})

describe('REPAIR_RULES_LOCKED', () => {
  it('a uno concorda il verbo', () => {
    expect(errorMessages.REPAIR_RULES_LOCKED({ n: 1 })).toBe(
      'C’è già 1 svincolo: le regole non si cambiano più.',
    )
  })

  it('sopra a uno anche', () => {
    expect(errorMessages.REPAIR_RULES_LOCKED({ n: 3 })).toBe(
      'Ci sono già 3 svincoli: le regole non si cambiano più.',
    )
  })
})

describe('SNAPSHOT_UNKNOWN_TEAM', () => {
  it('nomina l’acquisto quando è un acquisto', () => {
    expect(errorMessages.SNAPSHOT_UNKNOWN_TEAM({ what: 'purchase' })).toContain('un acquisto')
  })

  /**
   * Il ramo che serve: nei due versi, perché una firma a due rami sbagliata
   * stampa una frase vera per l'altro caso, e «acquisto» davanti a uno svincolo
   * non fallisce niente.
   */
  it('nomina lo svincolo quando è uno svincolo', () => {
    const frase = errorMessages.SNAPSHOT_UNKNOWN_TEAM({ what: 'release' })
    expect(frase).toContain('uno svincolo')
    expect(frase).not.toContain('acquisto')
  })
})

describe('freePlayers', () => {
  it('conta fino a uno', () => {
    expect(freePlayers(1)).toBe('1 giocatore libero')
  })

  it('e oltre', () => {
    expect(freePlayers(34)).toBe('34 giocatori liberi')
  })
})
