import { describe, expect, it } from 'vitest'
import { CLASSIC_ROLES, ROLE_LABELS, ROLE_LABELS_ONE } from './domain'
import { errorMessages, notices, pairings, teamsLeaving } from './errors'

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
