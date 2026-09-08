import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { call } from '@/lib/ipc'
import type { LeagueSeries } from '@shared/types'

/**
 * La lega pluriennale di un'annata, per i due confronti della spec §7.
 *
 * La rotta porta l'id di un'**annata**, non della lega: è l'annata che si sta
 * guardando, e le due viste risalgono da lì alla lega pluriennale. `series.list`
 * è già in cache — la Home e il selettore la chiedono — quindi non è una
 * chiamata in più, è la stessa.
 *
 * Un gancio a sé e non JSX dentro `frame.tsx`: quel file esporta solo
 * componenti apposta, per `react-refresh/only-export-components` — la stessa
 * ragione per cui `useUpdateStatus` sta nel proprio file in `features/settings`.
 */
export function useSeriesOf(leagueId: number): {
  isPending: boolean
  isError: boolean
  series: LeagueSeries | null
} {
  const q = useQuery({
    queryKey: ['series.list'],
    queryFn: () => call('series.list'),
    enabled: Number.isInteger(leagueId),
  })
  const series = useMemo(
    () => q.data?.find((s) => s.annate.some((a) => a.leagueId === leagueId)) ?? null,
    [q.data, leagueId],
  )
  return { isPending: q.isPending, isError: q.isError, series }
}
