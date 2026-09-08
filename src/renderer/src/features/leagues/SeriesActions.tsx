import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { call, IpcError } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import { dissolvedPairings } from '@shared/domain'
import { errorMessages, notices } from '@shared/errors'
import type { LeagueSeries, LeagueSummary } from '@shared/types'

/**
 * The gestures that undo, spec §6: "rifattibile — quindi servono anche i gesti
 * inversi".
 *
 * Four channels and two confirmations, all of them from the series service. The
 * confirmations are the point: `series.detach` and `series.delete` dissolve the
 * threads between teams in the same transaction rather than refusing, so the
 * only defence left is saying so first, and saying it with the right number.
 */

/**
 * How many threads would go, read from the annate of the league.
 *
 * No channel counts them — spec §9 closes the list at eight, and `series.list`
 * carries annate and not teams — so the confirmation counts them itself out of
 * the `league.get` rows, whose `carriedFromTeamId` the Task 6 put there. The key
 * is `['league.get', id]`, the very one `LeagueView` uses, so an annata opened a
 * moment ago costs nothing to read again.
 *
 * `enabled` and not an `if`: the question is only asked while a confirmation is
 * open, and four `league.get` per row of the home would be four queries nobody
 * looks at.
 *
 * Three answers, not two. `'loading'` keeps the confirm button disabled and the
 * row at "Conto gli appaiamenti…" — a confirmation that counted zero because it
 * had not finished counting would be the worst of the three. `'error'` is the
 * branch that used to be missing: a failed `league.get` left `data` `undefined`
 * forever, so the row stayed on "Conto…" for good and the button never came
 * back — indistinguishable from a slow count. A plain `number` is the third.
 *
 * `when=false` short-circuits straight to `0` rather than waiting on queries
 * nobody reads: that covers the menu being closed, but also `SeriesMenu` on a
 * series with fewer than two annate, where `DELETE_SERIES` never reads
 * `pairings` — a thread needs two ends in two annate of the same league, so
 * there is nothing to count, and a single failed `league.get` used to make
 * that row un-deletable for a count its own confirmation text never shows.
 */
function usePairings(
  series: LeagueSeries,
  when: boolean,
  touching: number | null,
): number | 'loading' | 'error' {
  const details = useQueries({
    queries: series.annate.map((a) => ({
      queryKey: ['league.get', a.leagueId],
      queryFn: () => call('league.get', { id: a.leagueId }),
      enabled: when,
    })),
  })

  if (!when) return 0
  if (details.some((d) => d.isError)) return 'error'
  if (details.some((d) => d.data === undefined)) return 'loading'

  return dissolvedPairings(
    details.flatMap((d) => (d.data ? [{ leagueId: d.data.id, teams: d.data.teams }] : [])),
    touching,
  )
}

/**
 * The trigger and, under the row, its items.
 *
 * `⋯` is a character and not a new icon set: the shell already labels a link
 * with a bare `+` and an `aria-label`, `AppShell.tsx:141`. The label names the
 * row, so two menus in the same list are two different names to a screen
 * reader rather than eleven identical "Azioni".
 *
 * Closing resets whatever half-open confirmation was inside: reopening a menu
 * that still says "sparisce come lega" would be a question nobody asked twice.
 */
function Menu({
  name,
  className,
  onClose,
  children,
}: {
  name: string
  className?: string
  onClose: () => void
  children: ReactNode
}): JSX.Element {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        className={cn(
          'shrink-0 px-2 py-2.5 text-base leading-none text-fg-muted hover:text-fg',
          className,
        )}
        aria-expanded={open}
        aria-label={`Azioni di ${name}`}
        onClick={() => {
          if (open) onClose()
          setOpen(!open)
        }}
      >
        ⋯
      </button>
      {open && <div className="basis-full px-2 pb-3 pl-6 text-base">{children}</div>}
    </>
  )
}

/** The refusal of a service, in the panel that asked for it. */
function refusalOf(error: unknown): string {
  return error instanceof IpcError ? error.message : errorMessages.UNKNOWN()
}

/**
 * The menu of one annata: take it out of its league, or put it into one.
 *
 * `series` is the league it is in right now, or null for a single row. Both
 * items exist for both cases — moving an annata from one league to another is a
 * detach plus an attach, and `link()` does exactly that in one transaction — but
 * the wording changes, because "metti in una lega" said to a row that is already
 * in one would be a lie.
 */
export function AnnataMenu({
  league,
  series,
  others,
}: {
  league: LeagueSummary
  series: LeagueSeries | null
  others: readonly LeagueSeries[]
}): JSX.Element {
  const queryClient = useQueryClient()
  const [asked, setAsked] = useState<'none' | 'detach' | 'attach'>('none')
  const [target, setTarget] = useState('')
  const [refusal, setRefusal] = useState<string | null>(null)

  // Courtesy, not the rule: a league that already has this season would refuse
  // with `SEASON_TAKEN_IN_SERIES` — invariant 18 — and offering it would be
  // offering a refusal. The service checks again inside the transaction.
  const targets = others.filter((s) => !s.annate.some((a) => a.seasonId === league.seasonId))

  const pairings = usePairings(
    series ?? { id: -1, uuid: '', name: '', annate: [], updatedAt: 0 },
    asked === 'detach' && series !== null,
    league.id,
  )

  const done = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['league.list'] })
    void queryClient.invalidateQueries({ queryKey: ['series.list'] })
    // The threads are gone, so every cached detail of this league is stale on
    // `carriedFromTeamId` — including the ones this very confirmation read.
    void queryClient.invalidateQueries({ queryKey: ['league.get'] })
    setAsked('none')
    setRefusal(null)
  }

  const detach = useMutation({
    mutationFn: () => call('series.detach', { leagueId: league.id }),
    onSuccess: done,
    onError: (e) => setRefusal(refusalOf(e)),
  })

  const attach = useMutation({
    mutationFn: (seriesId: number) => call('series.attach', { seriesId, leagueId: league.id }),
    onSuccess: done,
    onError: (e) => setRefusal(refusalOf(e)),
  })

  const cancel = (): void => {
    setAsked('none')
    setRefusal(null)
  }

  return (
    <Menu name={league.name} onClose={cancel}>
      {asked === 'none' && (
        <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {series && (
            <button
              type="button"
              className="underline underline-offset-2"
              onClick={() => setAsked('detach')}
            >
              Togli dalla lega
            </button>
          )}
          {targets.length > 0 && (
            <button
              type="button"
              className="underline underline-offset-2"
              onClick={() => {
                setTarget(String(targets[0].id))
                setAsked('attach')
              }}
            >
              {series ? 'Sposta in un’altra lega' : 'Metti in una lega'}
            </button>
          )}
          {!series && targets.length === 0 && (
            <span className="text-fg-muted">
              Non c’è ancora nessuna lega dove metterla: la prima nasce da «Continua l’anno
              prossimo».
            </span>
          )}
        </span>
      )}

      {asked === 'detach' && series && (
        <span>
          {pairings === 'loading' && 'Conto gli appaiamenti…'}
          {pairings === 'error' && (
            <span className="text-blocking">{errorMessages.IPC_UNAVAILABLE()}</span>
          )}
          {typeof pairings === 'number' &&
            notices.DETACH_ANNATA({
              season: league.seasonId,
              name: series.name,
              pairings,
            })}{' '}
          <button
            type="button"
            className="text-blocking underline underline-offset-2 disabled:opacity-40"
            disabled={typeof pairings !== 'number' || detach.isPending}
            onClick={() => detach.mutate()}
          >
            {detach.isPending ? 'Tolgo…' : 'Togli'}
          </button>{' '}
          <button type="button" className="underline underline-offset-2" onClick={cancel}>
            Annulla
          </button>
        </span>
      )}

      {asked === 'attach' && (
        <span className="flex flex-wrap items-baseline gap-2">
          <label htmlFor={`attach-${league.id}`}>Metti l’annata {league.seasonId} in</label>
          <select
            id={`attach-${league.id}`}
            className="rounded-md border border-line bg-surface px-2 py-1 text-base"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            {targets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="underline underline-offset-2 disabled:opacity-40"
            disabled={attach.isPending || target === ''}
            onClick={() => attach.mutate(Number(target))}
          >
            {attach.isPending ? 'Metto…' : 'Metti'}
          </button>
          <button type="button" className="underline underline-offset-2" onClick={cancel}>
            Annulla
          </button>
        </span>
      )}

      {refusal && <span className="mt-1 block text-blocking">{refusal}</span>}
    </Menu>
  )
}

/**
 * The menu of a league: rename it, or take it apart.
 *
 * `annate` is the count the group *drew*, not `series.annate.length`: between
 * the two queries there can be an annata `league.list` no longer has, and a
 * confirmation must count what the reader has in front of them.
 *
 * The name field hands its value over on every keystroke and not on blur. That
 * is the trap of the CLAUDE.md read from both ends: a blur-delivering field
 * leaves the button disabled at the moment of the click, and on a refusal it
 * keeps showing the very name the message above has just rejected. There is
 * nothing to save here, so there is nothing to defer.
 */
export function SeriesMenu({
  series,
  annate,
  className,
}: {
  series: LeagueSeries
  annate: number
  className?: string
}): JSX.Element {
  const queryClient = useQueryClient()
  const [asked, setAsked] = useState<'none' | 'rename' | 'delete'>('none')
  const [name, setName] = useState(series.name)
  const [refusal, setRefusal] = useState<string | null>(null)

  // `annate >= 2`: below that, `DELETE_SERIES` never reads `pairings` — a
  // thread needs two ends in two annate of the same league — so a series with
  // fewer than two waits on nothing, and a failed `league.get` cannot make an
  // otherwise-deletable row stuck.
  const pairings = usePairings(series, asked === 'delete' && annate >= 2, null)

  const cancel = (): void => {
    setAsked('none')
    setName(series.name)
    setRefusal(null)
  }

  const rename = useMutation({
    mutationFn: () => call('series.rename', { id: series.id, name }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['series.list'] })
      setAsked('none')
      setRefusal(null)
    },
    onError: (e) => setRefusal(refusalOf(e)),
  })

  const remove = useMutation({
    mutationFn: () => call('series.delete', { id: series.id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['league.list'] })
      void queryClient.invalidateQueries({ queryKey: ['series.list'] })
      void queryClient.invalidateQueries({ queryKey: ['league.get'] })
      setAsked('none')
      setRefusal(null)
    },
    onError: (e) => setRefusal(refusalOf(e)),
  })

  return (
    <Menu name={series.name} className={className} onClose={cancel}>
      {asked === 'none' && (
        <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => setAsked('rename')}
          >
            Rinomina
          </button>
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => setAsked('delete')}
          >
            Cancella la lega
          </button>
        </span>
      )}

      {asked === 'rename' && (
        <span className="flex flex-wrap items-baseline gap-2">
          <input
            className="rounded-md border border-line bg-surface px-2 py-1 text-base"
            value={name}
            maxLength={60}
            aria-label="nome della lega"
            onChange={(e) => setName(e.target.value)}
          />
          <button
            type="button"
            className="underline underline-offset-2 disabled:opacity-40"
            disabled={rename.isPending || name.trim() === ''}
            onClick={() => rename.mutate()}
          >
            {rename.isPending ? 'Rinomino…' : 'Rinomina'}
          </button>
          <button type="button" className="underline underline-offset-2" onClick={cancel}>
            Annulla
          </button>
        </span>
      )}

      {asked === 'delete' && (
        <span>
          {pairings === 'loading' && 'Conto gli appaiamenti…'}
          {pairings === 'error' && (
            <span className="text-blocking">{errorMessages.IPC_UNAVAILABLE()}</span>
          )}
          {typeof pairings === 'number' &&
            notices.DELETE_SERIES({ name: series.name, annate, pairings })}{' '}
          <button
            type="button"
            className="text-blocking underline underline-offset-2 disabled:opacity-40"
            disabled={typeof pairings !== 'number' || remove.isPending}
            onClick={() => remove.mutate()}
          >
            {remove.isPending ? 'Cancello…' : 'Cancella'}
          </button>{' '}
          <button type="button" className="underline underline-offset-2" onClick={cancel}>
            Annulla
          </button>
        </span>
      )}

      {refusal && <span className="mt-1 block text-blocking">{refusal}</span>}
    </Menu>
  )
}
