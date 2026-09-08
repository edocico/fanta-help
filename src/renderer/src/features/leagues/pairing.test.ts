import { describe, expect, it } from 'vitest'
import { earlierAnnate, pairingScreen, seriesOf, type PairingAnnata } from './pairing'
import type { LeagueSeries } from '@shared/types'

/**
 * Il fissato è la forma che la spec §0 nomina per prima: una lega a tre squadre
 * nel 2025-26 che l'anno dopo ne ha due, perché una si ritira. Non inventato per
 * comodità — è il caso su cui l'utente ha chiesto la flessibilità.
 */
const past: PairingAnnata = {
  leagueId: 3,
  seasonId: '2025-26',
  seasonLabel: 'Serie A 2025/26',
  teams: [
    { id: 30, name: 'Gambe Grosse', color: '#C67DBD', carriedFromTeamId: null },
    { id: 31, name: 'Notte Fonda', color: '#7DA7C6', carriedFromTeamId: null },
    { id: 32, name: 'Anonima Sequestri', color: '#C6A87D', carriedFromTeamId: null },
  ],
}

const current = (pairs: Record<number, number | null>): PairingAnnata => ({
  leagueId: 4,
  seasonId: '2026-27',
  seasonLabel: 'Serie A 2026/27',
  teams: [
    { id: 40, name: 'Gambe Grosse', color: '#C67DBD', carriedFromTeamId: pairs[40] ?? null },
    { id: 41, name: 'Notte Fonda', color: '#7DA7C6', carriedFromTeamId: pairs[41] ?? null },
  ],
})

describe('pairingScreen', () => {
  it('risolve l’antenata scelta con il suo nome e la sua annata', () => {
    const screen = pairingScreen(current({ 40: 30 }), [past])
    expect(screen.rows[0].ancestor).toEqual({
      teamId: 30,
      name: 'Gambe Grosse',
      color: '#C67DBD',
      seasonLabel: 'Serie A 2025/26',
    })
    expect(screen.rows[1].ancestor).toBeNull()
  })

  it('nomina chi porta già un’antenata, e lascia libere le altre', () => {
    const screen = pairingScreen(current({ 40: 30 }), [past])
    expect(screen.candidates.map((c) => [c.teamId, c.takenBy])).toEqual([
      [30, 'Gambe Grosse'],
      [31, null],
      [32, null],
    ])
  })

  // Le due metà della distinzione della spec §6, provate nei due versi: una sola
  // delle due passerebbe anche con la condizione rovesciata.
  it('finché una squadra è senza antenata, chi resta fuori è «non deciso»', () => {
    const screen = pairingScreen(current({ 40: 30 }), [past])
    expect(screen.unpaired).toBe(1)
    expect(screen.undecided.map((a) => a.name)).toEqual(['Notte Fonda', 'Anonima Sequestri'])
    expect(screen.retiring).toEqual([])
  })

  it('quando non resta niente da decidere, chi resta fuori si ritira', () => {
    const screen = pairingScreen(current({ 40: 30, 41: 31 }), [past])
    expect(screen.unpaired).toBe(0)
    expect(screen.retiring.map((a) => a.name)).toEqual(['Anonima Sequestri'])
    expect(screen.undecided).toEqual([])
  })

  it('un’antenata presa da un’altra annata della lega non è libera qui', () => {
    const older: PairingAnnata = {
      leagueId: 2,
      seasonId: '2024-25',
      seasonLabel: 'Serie A 2024/25',
      teams: [{ id: 20, name: 'Gambe Grosse', color: null, carriedFromTeamId: null }],
    }
    const middle: PairingAnnata = { ...past, teams: [{ ...past.teams[0], carriedFromTeamId: 20 }, past.teams[1], past.teams[2]] }
    const screen = pairingScreen(current({}), [middle, older])
    expect(screen.candidates.find((c) => c.teamId === 20)?.takenBy).toBe('Gambe Grosse')
    expect(screen.undecided.map((a) => a.teamId)).toEqual([30, 31, 32])
  })

  it('elenca le candidate dall’annata più recente', () => {
    const older: PairingAnnata = {
      leagueId: 2,
      seasonId: '2024-25',
      seasonLabel: 'Serie A 2024/25',
      teams: [{ id: 20, name: 'Vecchia Guardia', color: null, carriedFromTeamId: null }],
    }
    // Passate nell'ordine sbagliato apposta: è la funzione a ordinarle.
    const screen = pairingScreen(current({}), [older, past])
    expect(screen.candidates.map((c) => c.seasonLabel)).toEqual([
      'Serie A 2025/26',
      'Serie A 2025/26',
      'Serie A 2025/26',
      'Serie A 2024/25',
    ])
  })
})

const SERIES: LeagueSeries[] = [
  {
    id: 1,
    uuid: 'aa',
    name: 'Fanta fotta',
    annate: [
      { leagueId: 2, seasonId: '2024-25', seasonLabel: 'Serie A 2024/25', status: 'closed', teamCount: 1 },
      { leagueId: 3, seasonId: '2025-26', seasonLabel: 'Serie A 2025/26', status: 'closed', teamCount: 3 },
      { leagueId: 4, seasonId: '2026-27', seasonLabel: 'Serie A 2026/27', status: 'auction', teamCount: 2 },
    ],
    updatedAt: 0,
  },
]

describe('earlierAnnate', () => {
  it('tiene le annate precedenti della stessa lega, e non quella corrente', () => {
    const found = earlierAnnate(seriesOf(SERIES, 4), { id: 4, seasonId: '2026-27' })
    expect(found.map((a) => a.leagueId)).toEqual([2, 3])
  })

  it('la prima annata non ne ha nessuna', () => {
    expect(earlierAnnate(seriesOf(SERIES, 2), { id: 2, seasonId: '2024-25' })).toEqual([])
  })

  it('una lega fuori serie non ne ha nessuna', () => {
    expect(earlierAnnate(seriesOf(SERIES, 99), { id: 99, seasonId: '2026-27' })).toEqual([])
  })
})
