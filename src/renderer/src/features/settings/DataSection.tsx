import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Figure from '@/components/Figure'
import ImportFlow from '@/features/data/ImportFlow'
import { call, IpcError } from '@/lib/ipc'
import { errorMessages } from '@shared/errors'
import { LEAGUE_STATUSES } from '@shared/domain'
import type { Output } from '@shared/contracts'

const PRIMARY =
  'rounded-md bg-surface-raised px-3 py-1.5 text-base text-fg hover:bg-line disabled:opacity-40'

/**
 * The five league statuses in Italian, for the report row.
 *
 * The key comes from `LEAGUE_STATUSES`, the canonical list in `domain.ts`,
 * not from an IPC output: that way adding a status breaks the typecheck here
 * instead of leaving a row without a label.
 */
const LEAGUE_STATE: Record<(typeof LEAGUE_STATUSES)[number], string> = {
  setup: '· in preparazione',
  pre_auction: '· pronta per l’asta',
  auction: '· asta in corso',
  review: '· in revisione',
  closed: '· chiusa',
}

/**
 * Settings → Data, document 2 §4.12:331: "Installed listone version, date,
 * player count. […] Below, the button to import an XLSX."
 *
 * This is the door that was missing. As long as import lived only inside
 * onboarding — rendered only when `dataset.list` answers with zero
 * seasons — "regenerable at any time" was impossible by construction, and
 * there was no service line left to change to get it.
 *
 * What §4.12 asks for and does not exist yet: the manifest's note about a
 * newer version, which arrives with T7b alongside the download; and the API
 * key with its quota, which is T19.
 */
export default function DataSection(): JSX.Element {
  const qc = useQueryClient()
  const seasons = useQuery({ queryKey: ['dataset.list'], queryFn: () => call('dataset.list') })
  // Remounts `ImportFlow` from scratch after an import: it keeps its state in
  // `useState`, and without this it would stay on the previous report.
  const [round, setRound] = useState(0)

  const installed = seasons.data ?? []
  // The last one, the way onboarding and the Players view do: `dataset.list`
  // orders by season, not by rowid.
  const current = installed.at(-1) ?? null

  // The per-team report lives HERE and not inside "Listone installato": the
  // §3.2 spec assigns it to an import's report, which is the moment the news
  // is born, not to a standing view of roster state — that is work item B,
  // together with release, refund and re-purchase. Mounting it at rest would
  // build half of B without saying so.
  const [justImported, setJustImported] = useState<string | null>(null)

  // Bare, like `ImportSession.tsx`, `ReportView.tsx` and `ReviewView.tsx`: a
  // listone import is more global than any mutation those three answer for —
  // it can rewrite `name`, `teamName`, `teamCode` and `qtClassicCurrent` on
  // every player, and those four columns also travel on `target.list` and
  // `plan.list` rows (`contracts.ts`), which a narrower list here would keep
  // missing exactly as it did before. Listing channels one by one is a bet
  // that nobody adds a fifth cache that reads the listone; the bare call
  // never loses that bet.
  const invalidateAfterImport = (): void => {
    void qc.invalidateQueries()
  }

  const afterImport = (seasonId: string): void => {
    invalidateAfterImport()
    setJustImported(seasonId)
    setRound((n) => n + 1)
  }

  return (
    <div className="space-y-8">
      <section>
        <h2 className="text-title font-medium">Listone installato</h2>
        {current === null ? (
          <p className="mt-2 text-base text-fg-muted">
            Nessuna stagione installata. Importa un listone per cominciare.
          </p>
        ) : (
          <Installed season={current} />
        )}
      </section>

      <section>
        <h2 className="text-title font-medium">Importa un listone XLSX</h2>
        <p className="mt-1 text-base text-fg-muted">
          Le quotazioni scaricate da Fantacalcio.it. Aggiorna quotazioni, ruoli e squadre, e
          lascia lo storico dov’è.
        </p>
        <ImportFlow
          key={round}
          doneLabel="Fatto"
          // Invalidates as soon as the import succeeds, not only once "Fatto"
          // is clicked: `Installed` above reads `dataset.list` and
          // `dataset.affected`, and between success and that click it would
          // otherwise still show the version, date and count from before —
          // stale, sitting right above a report that already says otherwise.
          // `afterImport` also remounts `ImportFlow` via `round`, which would
          // wipe the very report this callback fires from; only the
          // invalidation belongs here.
          onImported={invalidateAfterImport}
          onDone={(report) => afterImport(report.seasonId)}
        />
      </section>

      <section>
        <h2 className="text-title font-medium">Importa un dataset completo</h2>
        <p className="mt-1 text-base text-fg-muted">
          La cartella prodotta da <code>npm run dataset:build</code>, che porta anche lo storico
          delle statistiche e gli identificativi esterni.
        </p>
        <ImportDataset onDone={afterImport} />
      </section>

      {/* Only after an import, naming the season that just changed. */}
      {justImported !== null && <Delisted seasonId={justImported} />}
    </div>
  )
}

function Installed({ season }: { season: Output<'dataset.list'>[number] }): JSX.Element {
  const affected = useQuery({
    queryKey: ['dataset.affected', season.id],
    queryFn: () => call('dataset.affected', { seasonId: season.id }),
  })
  const listoneCount =
    season.playersByRole.P + season.playersByRole.D + season.playersByRole.C + season.playersByRole.A

  return (
    <>
      {/* Labels and figures, not a sentence: "1 giocatori" is the defect
          that in this repo has come out of three different pieces of code
          in three tasks running, and a column of lowercase values removes
          it by construction. */}
      <dl className="mt-3 grid grid-cols-2 gap-3 text-base sm:grid-cols-4">
        <div>
          <dt className="label text-micro text-fg-muted">stagione</dt>
          <dd>{season.label}</dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">versione</dt>
          <dd>{season.datasetVersion}</dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">importato</dt>
          <dd>{new Date(season.importedAt).toLocaleDateString('it-IT')}</dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">nel listone</dt>
          <dd><Figure value={listoneCount} /></dd>
        </div>
        {/* At rest the count is all that is said: who dropped off and into
            which rosters is an import's report, not the standing state. */}
        <div>
          <dt className="label text-micro text-fg-muted">fuori dal listone</dt>
          <dd><Figure value={affected.data?.delisted ?? 0} /></dd>
        </div>
      </dl>

    </>
  )
}

/**
 * Who is no longer in the listone, and which rosters hold them. An import's
 * report, not a standing view: the §3.2 spec keeps that boundary, because
 * roster state against the current listone — and every consequence:
 * release, refund, re-purchase — is work item B.
 */
function Delisted({ seasonId }: { seasonId: string }): JSX.Element | null {
  const affected = useQuery({
    queryKey: ['dataset.affected', seasonId],
    queryFn: () => call('dataset.affected', { seasonId }),
  })
  if (!affected.data || affected.data.delisted === 0) return null
  const info = affected.data

  return (
    <section className="rounded-md border border-line bg-surface-panel p-4">
      <h2 className="text-title font-medium">
        Fuori dal listone <Figure value={info.delisted} />
      </h2>

      {info.leagues.length === 0 ? (
        <p className="mt-2 text-base text-fg-muted">
          {info.delisted === 1
            ? 'Non è in nessuna rosa.'
            : 'Nessuno di loro è in una rosa.'}
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {info.leagues.map((league) => (
            <li key={league.leagueId}>
              {/* League status is not decoration: if the auction is still
                  ongoing this loss can still be fixed now, if it is closed
                  it cannot. A list that doesn't say so makes the two cases
                  look the same. */}
              <p className="text-base font-medium">
                {league.leagueName}{' '}
                <span className="text-fg-muted">{LEAGUE_STATE[league.status]}</span>
              </p>
              <ul className="mt-1 space-y-0.5">
                {league.teams.map((team) => (
                  <li key={team.teamId} className="text-base text-fg-muted">
                    {team.teamName}:{' '}
                    {team.players.map((player, i) => (
                      <span key={player.playerId}>
                        {i > 0 && ', '}
                        {player.name}{' '}
                        {/* The price paid is money, and in this app every
                            credit goes through Figure: amber is money and
                            nothing else (document 7 §15). Inside a template
                            string it would be neither amber nor aligned. */}
                        <Figure value={player.price} kind="money" />
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function ImportDataset({ onDone }: { onDone: (seasonId: string) => void }): JSX.Element {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<Output<'dataset.import'> | null>(null)

  async function run(force: boolean): Promise<void> {
    setError(null)
    try {
      const chosen = await call('dataset.pick')
      if (!chosen) return // cancelled: not an error
      setBusy(true)
      // Cleared once a real import is starting, not before the cancel check:
      // otherwise a second run left the first report on screen for the whole
      // "Importo…" wait, looking like it belonged to the run in progress.
      setReport(null)
      const result = await call('dataset.import', { dir: chosen.dir, force })
      setReport(result)
      // Not when `upToDate`: nothing was written, and calling `onDone` anyway
      // invalidated caches and popped "Fuori dal listone" with rosters, as if
      // an import had actually happened.
      if (!result.upToDate) onDone(result.seasonId)
    } catch (e) {
      setError(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="mt-4 flex gap-2">
        <button className={PRIMARY} onClick={() => void run(false)} disabled={busy}>
          {busy ? 'Importo…' : 'Scegli la cartella'}
        </button>
        {/* The second button exists because a section called "regenerate"
            must be able to rewrite even an identical version: without it,
            the only possible answer to "do it again" is "it's already up
            to date". */}
        <button className={PRIMARY} onClick={() => void run(true)} disabled={busy}>
          Reimporta comunque
        </button>
      </div>
      {/* No `title` attribute: document 7 forbids it in §10 and again in
          §15, "not for anything else either", and the app had just finished
          removing its last one (see the comment on RosterGrid.tsx:290). Not
          even shadcn's Tooltip, which is the abbreviation mechanism and §10
          turns it off during the auction: here there is room, and "where
          there is room, don't abbreviate". */}
      <p className="mt-1 text-base text-fg-muted">
        «Reimporta comunque» riscrive anche se la versione è la stessa.
      </p>

      {error && <p className="mt-3 text-base text-blocking">{error}</p>}

      {report &&
        (report.upToDate ? (
          <p className="mt-3 text-base text-fg-muted">
            {report.seasonId} è già alla versione {report.version}.
          </p>
        ) : (
          <>
            <p className="mt-3 text-base text-fg-muted">
              {report.seasonId} aggiornata alla versione {report.version}.
            </p>
            {/* Labels and figures, not a sentence, for the same reason as the
                other two times in this file. And all four of `added`,
                `updated`, `delisted` and `restored`, not the two-figure
                summary this used to stop at: `dataset.import` marks
                `delisted_at` with the same arithmetic, on the same
                `source_id`s, from the same Fantacalcio.it files as the XLSX
                path — a renumbered listone is exactly as dangerous here, and
                this report is the only net this route has, since it writes
                with no preview and no diff shown first. If `delisted` comes
                back high, it has to be sitting right here to be seen at all. */}
            <dl className="mt-2 grid grid-cols-2 gap-3 text-base sm:grid-cols-4">
              <div>
                <dt className="label text-micro text-fg-muted">nuovi</dt>
                <dd><Figure value={report.added} /></dd>
              </div>
              <div>
                <dt className="label text-micro text-fg-muted">aggiornati</dt>
                <dd><Figure value={report.updated} /></dd>
              </div>
              <div>
                <dt className="label text-micro text-fg-muted">in uscita</dt>
                <dd><Figure value={report.delisted} /></dd>
              </div>
              <div>
                <dt className="label text-micro text-fg-muted">rientrati</dt>
                <dd><Figure value={report.restored} /></dd>
              </div>
              <div>
                <dt className="label text-micro text-fg-muted">storico</dt>
                <dd><Figure value={report.stats} /></dd>
              </div>
            </dl>
          </>
        ))}
    </div>
  )
}
