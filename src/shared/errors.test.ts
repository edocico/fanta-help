import { describe, expect, it } from 'vitest'
import { notices, pairings } from './errors'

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
