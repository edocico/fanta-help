import { describe, expect, it } from 'vitest'
import type { ReleasableRow, ReleaseBoard, ReleaseBoardTeam, RepairWindow } from '@shared/types'
import { policyOf, refundPreview, releaseSummary } from './board'

/**
 * The fixture carries **two different policies**, and that is not a detail.
 *
 * CLAUDE.md says it for fixtures where two fields hold the same value: a swap
 * between them is invisible by construction, because there is nothing to
 * compare. With `refundStillInSerieA` and `refundGoneFromSerieA` both set to
 * `half`, `policyOf` could read the wrong column and every test would still pass.
 */
const win: RepairWindow = {
  id: 7,
  uuid: 'w-000',
  leagueId: 4,
  phase: 'release',
  openedFrom: 'closed',
  baseVersion: 1,
  baseSequence: 34,
  minBid: 1,
  refundStillInSerieA: 'half',
  refundGoneFromSerieA: 'all',
  openedAt: 1_700_000_000_000,
  releasesClosedAt: null,
  closedAt: null,
}

function row(over: Partial<ReleasableRow> = {}): ReleasableRow {
  return {
    purchaseId: 1,
    playerId: 100,
    playerName: 'Martinez L.',
    pricePaid: 47,
    slotRole: 'A',
    proposedReason: 'still_in_serie_a',
    refundIfReleased: 24,
    ...over,
  }
}

function team(over: Partial<ReleaseBoardTeam> = {}): ReleaseBoardTeam {
  return {
    teamId: 1,
    name: 'Gambe Grosse',
    color: '#c67dbd',
    releasable: [],
    released: [],
    releasedCount: 0,
    refunded: 0,
    credits: 62,
    ...over,
  }
}

describe('policyOf', () => {
  it('legge la politica della ragione, e le due sono indipendenti', () => {
    expect(policyOf(win, 'still_in_serie_a')).toBe('half')
    expect(policyOf(win, 'gone_from_serie_a')).toBe('all')
  })
})

describe('refundPreview', () => {
  /**
   * The golden value here is **unreachable from `refundOf`**: 99 is neither 47
   * nor 24. It names who answered — for the proposed reason the main process
   * did, with the same `refundOf` it will later write, and the screen prints
   * that figure instead of recomputing it. With a consistent value both paths
   * would agree and the test would distinguish nothing.
   */
  it('per la ragione proposta usa la cifra che il main ha mandato', () => {
    const r = row({ proposedReason: 'gone_from_serie_a', refundIfReleased: 99 })
    expect(refundPreview(win, r, 'gone_from_serie_a')).toBe(99)
  })

  it('per l’altra ragione ricalcola con la stessa `refundOf`', () => {
    const r = row({ proposedReason: 'gone_from_serie_a', refundIfReleased: 99 })
    // `still_in_serie_a` → `half` → metà di 47 al più vicino, cioè 24.
    expect(refundPreview(win, r, 'still_in_serie_a')).toBe(24)
  })

  it('metà di 45 fa 23, il secondo esempio della risposta 4', () => {
    const r = row({ pricePaid: 45, proposedReason: 'gone_from_serie_a', refundIfReleased: 45 })
    expect(refundPreview(win, r, 'still_in_serie_a')).toBe(23)
  })

  it('con la politica «tutto» torna il prezzo intero', () => {
    const r = row({ pricePaid: 47, proposedReason: 'still_in_serie_a', refundIfReleased: 24 })
    expect(refundPreview(win, r, 'gone_from_serie_a')).toBe(47)
  })
})

describe('releaseSummary', () => {
  /** Every field a different number: a swap between two of them shows. */
  it('somma svincoli e recuperati di tutte le squadre', () => {
    const board: ReleaseBoard = {
      window: win,
      teams: [
        team({ teamId: 1, releasedCount: 3, refunded: 24, credits: 62 }),
        team({ teamId: 2, name: 'Notte Fonda', releasedCount: 5, refunded: 118, credits: 7 }),
      ],
    }
    expect(releaseSummary(board)).toEqual({
      released: 8,
      refunded: 142,
      proposed: 0,
      topPricePaid: null,
    })
  })

  it('conta come proposte solo le righe che il listone marca', () => {
    const board: ReleaseBoard = {
      window: win,
      teams: [
        team({
          releasable: [
            row({ purchaseId: 1, pricePaid: 11, proposedReason: 'still_in_serie_a' }),
            row({ purchaseId: 2, pricePaid: 93, proposedReason: 'gone_from_serie_a' }),
            row({ purchaseId: 3, pricePaid: 40, proposedReason: 'gone_from_serie_a' }),
          ],
        }),
      ],
    }
    const summary = releaseSummary(board)
    expect(summary.proposed).toBe(2)
    expect(summary.topPricePaid).toBe(93)
  })

  it('senza nessuna riga in rosa non inventa un prezzo più alto', () => {
    expect(releaseSummary({ window: win, teams: [] }).topPricePaid).toBeNull()
  })
})
