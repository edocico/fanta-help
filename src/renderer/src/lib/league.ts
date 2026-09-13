import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocation, useParams } from 'react-router-dom'
import { call } from '@/lib/ipc'
import { useLeagueStore } from '@/stores/league'
import type { RepairPhase } from '@shared/domain'

/**
 * The league in the URL is the one the sidebar follows, and the store carries it
 * to the screens that have no league in theirs — the players view, per document
 * 2 §9. Reading the route rather than a copy of it means the back button and the
 * selector can never disagree about which league is open.
 */
export function useOpenLeagueId(): number | null {
  const params = useParams()
  const stored = useLeagueStore((s) => s.activeLeagueId)
  const fromRoute = Number(params.id)
  return Number.isInteger(fromRoute) && fromRoute > 0 ? fromRoute : stored
}

/**
 * Whether the screen is in the dense half of document 7 §5 — that is, an auction
 * actually in progress, not merely a league that will have one.
 *
 * Extracted from `AppShell`, which computed it as a local const to decide how
 * wide the sidebar is. It had exactly one reader, and §10 gives it a second: the
 * abbreviation popover "goes dark in the auction", because during the auction
 * the visible abbreviations are only the role letters and the club codes, of
 * little value, and a board of 250 cells must not light popovers up as the
 * pointer crosses it.
 *
 * The route and the status are both required, and neither alone is the answer: a
 * league in `auction` seen from its own summary page is being *prepared* for the
 * evening, and the auction screen of a league not yet opened does not exist.
 *
 * Same query key as everywhere else, so this costs no call — TanStack serves it
 * from the cache the shell already filled.
 */
export function useDense(): boolean {
  const leagues = useQuery({ queryKey: ['league.list'], queryFn: () => call('league.list') })
  const openId = useOpenLeagueId()
  const location = useLocation()
  return (
    location.pathname.endsWith('/asta') &&
    leagues.data?.find((l) => l.id === openId)?.status === 'auction'
  )
}

/**
 * The repair phase of every season that has one, by id.
 *
 * Same query key as `useDense` and the sidebar, so it costs no call: TanStack
 * serves it from the cache the shell has already filled. Two callers, and
 * neither has a season row carrying the phase. The sidebar knows only the open
 * id. The out-of-listone panel reads `dataset.affected`, whose league rows are
 * `leagueId`, `leagueName`, `status` and `teams` — and there the phase never
 * wins today: the panel mounts only right after an import, and `frozenBy`
 * refuses every import while a season is in `review`, which is where a repair
 * lives. It is passed anyway, because `statusLabel` is the only door to the
 * label, and widening that contract for a label was the short road not taken.
 *
 * The league summary does not call this: `league.get` answers a `leagueDetail`,
 * which extends `leagueSummary` and so carries `repairPhase` already.
 *
 * A Map and not the array: both callers ask "the phase of this id".
 */
export function useRepairPhases(): Map<number, RepairPhase> {
  const leagues = useQuery({ queryKey: ['league.list'], queryFn: () => call('league.list') })
  return useMemo(() => {
    const map = new Map<number, RepairPhase>()
    for (const l of leagues.data ?? []) {
      if (l.repairPhase !== null) map.set(l.id, l.repairPhase)
    }
    return map
  }, [leagues.data])
}
