import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { call, IpcError } from '@/lib/ipc'
import { groupHome, type HomeGroup } from '@shared/domain'
import { errorMessages, leagueYears, teams } from '@shared/errors'
import type { LeagueSeries, LeagueSummary } from '@shared/types'
import { FORMAT_LABELS, MODE_LABELS, statusLabel } from './labels'
import { useImportSession } from './ImportSession'
import { AnnataMenu, SeriesMenu } from './SeriesActions'

/**
 * The home of document 2 §4.2: "elenco delle leghe come righe, non card".
 *
 * Rows because this is the app that replaces a spreadsheet — document 2 §2 —
 * and because six leagues in six cards is a page of decoration around twelve
 * words. The progress bar appears only with an auction under way, which is what
 * §4.2 asks for and also the only moment it means anything: before the first
 * purchase it would be an empty rail on every row.
 *
 * Since the multi-year phase the list is *grouped*: a league that spans years is
 * a header plus one row per year, and a league that does not have a series is
 * still exactly the row it was. The grouping itself is `groupHome` in
 * `domain.ts` — pure, and tested there — so this file only draws what it gets
 * back. Note the vocabulary: on screen the container is the "lega" and the child
 * is the "annata", while in code the child is still a `league` row. That
 * divergence is deliberate, spec §8.
 *
 * The gestures that undo — take an annata out, put one in, rename or delete the
 * league — live in `SeriesActions.tsx`, one file over. They are half of spec §6
 * and they are the reason the empty group has something to say at all.
 *
 * `series.list` failing does not take the page down with it: with no groups the
 * function returns exactly the flat list of before, which is the honest fallback
 * — the leagues are all still there, they are simply not shown as related.
 */

export default function Home(): JSX.Element {
  const leagues = useQuery({ queryKey: ['league.list'], queryFn: () => call('league.list') })
  const series = useQuery({ queryKey: ['series.list'], queryFn: () => call('series.list') })
  const importer = useImportSession()

  const rows = leagues.data ?? []
  const allSeries = series.data ?? []
  const byId = new Map(rows.map((l) => [l.id, l]))
  const seriesById = new Map(allSeries.map((s) => [s.id, s]))
  const groups = groupHome(rows, allSeries)

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-display text-heading font-medium">Leghe</h1>
        <div className="flex items-center gap-3">
          {/* L'import sta qui perché porta una lega: è l'altra metà di «Nuova
              lega», non un'azione dentro una lega che esiste già. Il suo
              pannello no: quello va sotto l'intestazione, fuori dalla riga. */}
          {importer.button}
          <Link
            to="/lega/nuova"
            className="rounded-md bg-surface-raised px-3 py-1.5 text-base text-fg hover:bg-line"
          >
            Nuova lega
          </Link>
        </div>
      </header>

      {importer.panel}

      {leagues.isError && (
        <p className="mt-6 text-base text-blocking">
          {leagues.error instanceof IpcError
            ? leagues.error.message
            : errorMessages.IPC_UNAVAILABLE()}
        </p>
      )}

      {/* Sui gruppi e non su `leagues.data.length`: una lega creata come
          contenitore e ancora senza annate è zero righe di `league.list` e non è
          uno stato vuoto — c'è qualcosa da guardare, ed è proprio la cosa da
          riempire. */}
      {leagues.data && groups.length === 0 && (
        // Document 2 §8, parola per parola.
        <p className="mt-6 text-base text-fg-muted">
          Nessuna lega. Creane una per iniziare a preparare l’asta.
        </p>
      )}

      {groups.length > 0 && (
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {groups.map((group) =>
            group.kind === 'league' ? (
              <Row
                key={`l${group.leagueId}`}
                league={byId.get(group.leagueId)!}
                inSeries={false}
                menu={
                  <AnnataMenu
                    league={byId.get(group.leagueId)!}
                    series={null}
                    others={allSeries}
                  />
                }
              />
            ) : (
              <Series
                key={`s${group.seriesId}`}
                group={group}
                byId={byId}
                series={seriesById.get(group.seriesId)!}
                others={allSeries.filter((s) => s.id !== group.seriesId)}
              />
            ),
          )}
        </ul>
      )}
    </div>
  )
}

/**
 * A league that spans years: its name, how many years, and one row each.
 *
 * A Fragment and not a nested `<ul>`: `divide-y` on the parent draws the rules
 * between direct children, and a nested list would put the years in a box of
 * their own — which is the card §4.2 refuses, drawn with borders instead of
 * shadows.
 *
 * `byId.get(...)!` is safe by construction: `groupHome` only ever returns ids it
 * found in the list it was given. `seriesById.get(...)!` likewise — every group
 * came from a row of `series.list`.
 */
function Series({
  group,
  byId,
  series,
  others,
}: {
  group: Extract<HomeGroup, { kind: 'series' }>
  byId: Map<number, LeagueSummary>
  series: LeagueSeries
  others: readonly LeagueSeries[]
}): JSX.Element {
  const annate = group.leagueIds.map((id) => byId.get(id)!)

  return (
    <>
      <li className="flex flex-wrap items-baseline gap-4 px-2 py-2.5">
        <span className="w-64 truncate font-medium">{group.name}</span>
        {/* `leagueYears()` conta in italiano — «nessuna annata» / «1 annata» —
            quindi il numero non esce mai dalla frase, e la riga sotto non lo
            ripete: dirlo due volte è la balbuzie che si prende leggendola. */}
        <span className="text-base text-fg-muted">{leagueYears(annate.length)}</span>
        {/* Il conteggio passato al menu è quello **reso**, non
            `series.annate.length`: fra le due query può esserci un'annata
            fantasma, e la conferma della cancellazione deve dire il numero che
            l'utente ha davanti. */}
        <SeriesMenu series={series} annate={annate.length} className="ml-auto" />
      </li>

      {annate.map((league) => (
        <Row
          key={league.id}
          league={league}
          inSeries
          menu={<AnnataMenu league={league} series={series} others={others} />}
        />
      ))}

      {/* Document 2 §8. Due stati distinti, non due sfumature dello stesso: a
          zero annate manca il contenuto, a una manca il *secondo termine* del
          confronto, e la frase nomina in tutti e due i casi il gesto che
          rimedia — e li nomina con le parole che quel gesto porta scritte
          sopra, «Metti in una lega» e «Continua l'anno prossimo». */}
      {annate.length === 0 && (
        <li className="px-2 py-2.5 pl-6 text-base text-fg-muted">
          Nessuna annata. Dal menu di un’annata, scegli «Metti in una lega».
        </li>
      )}
      {annate.length === 1 && (
        <li className="px-2 py-2.5 pl-6 text-base text-fg-muted">
          Il confronto comincia dalla seconda annata — la apre «Continua l’anno prossimo».
        </li>
      )}
    </>
  )
}

/**
 * Where a row goes — the fourth comparison of the spec, and the cheapest.
 *
 * "Arrivare alle rose di un'annata passata dalla Home" needs no view of its own,
 * because a crystallised league already opens. But `/lega/:id` opens Squadre,
 * which for a closed league is a list of teams nobody can reorder any more,
 * while the finished rosters with their prices are in the Resoconto — document 2
 * §4.11. So a closed year leads where there is something to read.
 */
function rowHref(league: LeagueSummary): string {
  return league.status === 'closed' ? `/lega/${league.id}/resoconto` : `/lega/${league.id}`
}

/**
 * One row, plus its menu.
 *
 * The menu button is a sibling of the `<Link>` and not inside it: a `<button>`
 * nested in an `<a>` is invalid HTML and the two clicks would fight. `flex-wrap`
 * on the `<li>` is what lets the open panel fall to a line of its own with a
 * `basis-full`, without a portal.
 *
 * `min-w-0` on the link is not decoration: `truncate` only cuts when an ancestor
 * constrains the width, and a flex item keeps `min-width: auto` by default — the
 * trap that put an auction bar 62px past the window in T14.
 */
function Row({
  league,
  inSeries,
  menu,
}: {
  league: LeagueSummary
  inSeries: boolean
  menu: ReactNode
}): JSX.Element {
  return (
    <li className="flex flex-wrap items-center">
      <Link
        to={rowHref(league)}
        className="flex min-w-0 flex-1 items-center gap-4 px-2 py-2.5 hover:bg-surface-panel"
      >
        {/* Dentro un gruppo la riga *è* un'annata, quindi la prima colonna porta
            l'anno invece del nome — che sta già nell'intestazione sopra e
            ripetuto a ogni riga sarebbe rumore. La colonna della stagione resta
            al suo posto, vuota, o le colonne dei gruppi e quelle delle righe
            singole non si allineerebbero più fra loro. */}
        {inSeries ? (
          <>
            <span className="w-64 truncate pl-4 font-medium">{league.seasonLabel}</span>
            <span className="w-20" />
          </>
        ) : (
          <>
            <span className="w-64 truncate font-medium">{league.name}</span>
            {/* No figure class at all: `season.label` renders "Serie A 2026/27" —
                read back from the dev database, not the bare year pair the name
                suggests. Two words and a slash carry no figure, so §4's column
                role would only set the words in Plex 500 beside two neighbouring
                columns at 400. And dropping `figures` drops Archivo at 12px,
                which §15 forbids. */}
            <span className="w-20 text-base text-fg-muted">{league.seasonLabel}</span>
          </>
        )}
        <span className="w-24 text-base text-fg-muted">{MODE_LABELS[league.mode]}</span>
        <span className="w-28 text-base text-fg-muted">{FORMAT_LABELS[league.auctionFormat]}</span>
        {/* `teams()` counts in Italian — "1 squadra" / "12 squadre" — so the
            number never leaves the sentence and only the class changes. */}
        <span className="figure-column w-20 text-base text-fg-muted">{teams(league.teamCount)}</span>
        <span className="ml-auto flex items-center gap-3">
          {league.status === 'auction' && <Progress league={league} />}
          <span className="w-32 text-right text-base text-fg-muted">
            {/* The home row carries the phase already: `league.list` has it,
                and `league.get` has it for the league summary. */}
            {statusLabel(league.status, league.repairPhase)}
          </span>
        </span>
      </Link>
      {menu}
    </li>
  )
}

/**
 * "Una barra di avanzamento degli slot assegnati", plus the two numbers it draws.
 *
 * The count is beside the bar rather than replaced by a percentage: at the start
 * of an auction "18 su 250" is a sentence and "7%" is a shrug. A league with no
 * slots at all — every role set to zero — would divide by zero, so it draws
 * nothing instead.
 */
function Progress({ league }: { league: LeagueSummary }): JSX.Element | null {
  if (league.slotsTotal === 0) return null
  const share = Math.min(1, league.slotsFilled / league.slotsTotal)

  return (
    <span className="flex items-center gap-2">
      {/* A sentence, per the note above, so §4's column role arrives as a class:
          two `Figure` halves around the "su" would be two elements where the
          reader sees one phrase. */}
      <span className="figure-column text-base text-fg-muted">
        {league.slotsFilled} su {league.slotsTotal}
      </span>
      <span className="block h-1 w-24 rounded-sm bg-surface-raised">
        <span className="block h-1 rounded-sm bg-fg-muted" style={{ width: `${share * 100}%` }} />
      </span>
    </span>
  )
}
