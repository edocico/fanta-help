import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Figure from '@/components/Figure'
import FolderFlow from '@/features/data/FolderFlow'
import ImportFlow from '@/features/data/ImportFlow'
import { statusLabel } from '@/features/leagues/labels'
import { basename } from '@/lib/format'
import { call, IpcError, subscribe } from '@/lib/ipc'
import { useRepairPhases } from '@/lib/league'
import { errorMessages } from '@shared/errors'
import type { EventPayload, Output } from '@shared/contracts'

const PRIMARY =
  'rounded-md bg-surface-raised px-3 py-1.5 text-base text-fg hover:bg-line disabled:opacity-40'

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

  // The per-team report lives HERE and not inside "Listone installato": §3.2
  // of `docs/superpowers/specs/2026-09-05-sezione-dati-import-rigenerabile-design.md`
  // assigns it to an import's report, which is the moment the news is born,
  // not to a standing view of roster state — that is work item B, together
  // with release, refund and re-purchase. Mounting it at rest would build
  // half of B without saying so.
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

  // Fires as soon as the import succeeds, not on "Fatto": document 2 §3.2
  // puts the per-team panel next to the report itself, and the report is
  // what `ImportFlow`/`ImportDataset` render the moment they have a result —
  // before "Fatto" is even clicked. Waiting for that click used to mean the
  // panel was born in the very commit that unmounts the report beside it.
  const handleImported = (seasonId: string): void => {
    invalidateAfterImport()
    setJustImported(seasonId)
  }

  // The remount, on the other hand, belongs on "Fatto": it wipes the report
  // this callback fires from, and only leaving is a reason to do that.
  const handleDone = (): void => {
    setRound((n) => n + 1)
  }

  return (
    <div className="space-y-8">
      <section>
        <h2 className="text-title font-medium">Listone installato</h2>
        {/* Three branches, like `Home.tsx` and `PlansView.tsx`: a failing
            `dataset.list` is not "no seasons". `App.tsx`'s `Start` already
            refuses to read an error as zero seasons one level up — sending
            it to onboarding instead — and collapsing it back into the empty
            state here, the one route an error can still reach, would undo
            that on the next screen down. */}
        {seasons.isPending && (
          <p className="mt-2 text-base text-fg-muted">Carico…</p>
        )}
        {seasons.isError && (
          <p className="mt-2 text-base text-blocking">
            {seasons.error instanceof IpcError
              ? seasons.error.message
              : errorMessages.IPC_UNAVAILABLE()}
          </p>
        )}
        {!seasons.isPending && !seasons.isError && current === null && (
          <p className="mt-2 text-base text-fg-muted">
            Nessuna stagione installata. Importa un listone per cominciare.
          </p>
        )}
        {!seasons.isPending && !seasons.isError && current !== null && (
          <Installed season={current} />
        )}
      </section>

      {/* Three routes, and not equals. The folder is the first launch and every
          September; the single file is January, when the quotazioni move at
          mercato aperto and the history is already there. The compiled dataset
          is last and detached: it is the one that will bring the FBref columns
          the day that stage runs, and today it already brings two things the
          folder does not — the club codes and the penalty takers, neither of
          which comes from FBref. Spelled out over the paragraph fifty lines
          below, which said the opposite until it was measured. */}
      <section className="rounded-md border border-line bg-surface-panel p-4">
        <h2 className="text-title font-medium">Importa una cartella di listoni</h2>
        <p className="mt-1 text-base text-fg-muted">
          I file scaricati da Fantacalcio.it, quotazioni e statistiche insieme, quante stagioni
          vuoi. Installa il listone più recente e aggancia lo storico di tutte le altre. È la
          strada del primo avvio e di ogni inizio di stagione.
        </p>
        {/* The same `round` as the flow below, and not one counter each: a
            successful import makes the other flow's preview stale — its
            comparison was computed against the database as it stood before —
            so the one that finishes remounts both. */}
        <FolderFlow
          key={round}
          doneLabel="Fatto"
          onImported={(report) => handleImported(report.seasonId)}
          onDone={handleDone}
        />
      </section>

      <section className="rounded-md border border-line bg-surface-panel p-4">
        <h2 className="text-title font-medium">Importa un listone XLSX</h2>
        {/* Prices, roles AND clubs: at mercato aperto the club is the thing
            that changes most, and a paragraph that says only "prezzi" sends
            whoever wants to update the teams to the folder — the one route of
            the three that rewrites the history and turns `has_fbref` off. An
            omission that pushes towards the road that takes something away. */}
        <p className="mt-1 text-base text-fg-muted">
          Un solo file di quotazioni, per aggiornare prezzi, ruoli e squadre a mercato aperto
          senza toccare lo storico.
        </p>
        <ImportFlow
          key={round}
          doneLabel="Fatto"
          // Invalidates and reveals `Delisted` as soon as the import
          // succeeds, not only once "Fatto" is clicked: `Installed` above
          // reads `dataset.list` and `dataset.affected`, and between success
          // and that click it would otherwise still show the version, date
          // and count from before — stale, sitting right above a report that
          // already says otherwise. `handleDone` remounts `ImportFlow` via
          // `round`, which would wipe the very report this callback fires
          // from; only the remount belongs there.
          onImported={(report) => handleImported(report.seasonId)}
          onDone={handleDone}
        />
      </section>

      {/* Detached, and said for what it is rather than for what it is not. The
          old paragraph sent whoever had a folder of .xlsx to "Importa un
          listone XLSX", which took one file: from today that folder has its own
          route, and this one is left with the only thing it can claim on its
          own — the FBref columns, the day that stage runs. */}
      <section className="mt-8 border-t border-line pt-6">
        <h2 className="text-title font-medium text-fg-muted">Dataset compilato</h2>
        {/* Not "the same information as the folder", which was false and would
            have been read as "today you do not need this" exactly where it is
            needed. `build.ts:128` derives the club codes — `name.slice(0, 3)`,
            with no FBref stage anywhere near it — and `build.ts:606` derives the
            penalty takers from last season's `penaltiesTaken`. The folder route
            writes `code: null` and no penalty flag, so a database born only of
            folders shows the long club name in six views and finds nobody under
            the "rigoristi" filter.

            And no "stadio" on screen: nothing above names one, and in a fantasy
            football app the word reads as a football ground. The four columns
            are counted as four — `tit.`, `min` and `CS` are what the interface
            draws, plus the full name. */}
        <p className="mt-1 text-base text-fg-muted">
          La cartella prodotta da «npm run dataset:build». Porta anche le sigle delle squadre e i
          rigoristi, che i listoni da soli non danno. Il giorno che la pipeline aggancerà FBref,
          porterà anche il nome per esteso, la titolarità, i minuti a partita e i clean sheet.
        </p>
        <ImportDataset
          onDone={(seasonId) => {
            handleImported(seasonId)
            handleDone()
          }}
        />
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
          <dt className="label text-micro text-fg-muted">data</dt>
          <dd>{new Date(season.importedAt).toLocaleDateString('it-IT')}</dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">nel listone</dt>
          <dd><Figure value={listoneCount} /></dd>
        </div>
        {/* At rest the count is all that is said: who dropped off and into
            which rosters is an import's report, not the standing state. Null
            while pending or on error, not 0: `Figure` prints "—" for that,
            and a bare 0 here would be a fact nobody knows yet. */}
        <div>
          <dt className="label text-micro text-fg-muted">fuori dal listone</dt>
          <dd><Figure value={affected.data?.delisted ?? null} /></dd>
        </div>
      </dl>

    </>
  )
}

/**
 * Who is no longer in the listone, and which rosters hold them. An import's
 * report, not a standing view: §3.2 of
 * `docs/superpowers/specs/2026-09-05-sezione-dati-import-rigenerabile-design.md`
 * keeps that boundary, because roster state against the current listone —
 * and every consequence: release, refund, re-purchase — is work item B.
 */
function Delisted({ seasonId }: { seasonId: string }): JSX.Element | null {
  const affected = useQuery({
    queryKey: ['dataset.affected', seasonId],
    queryFn: () => call('dataset.affected', { seasonId }),
  })
  const repairPhases = useRepairPhases()
  if (!affected.data || affected.data.delisted === 0) return null
  const info = affected.data

  return (
    <section className="rounded-md border border-line bg-surface-panel p-4">
      <h2 className="text-title font-medium">
        Fuori dal listone <Figure value={info.delisted} />
      </h2>
      {/* The total for the season, not this import's effect: `dataset.affected`
          has no time filter and answers the same whether this run just
          delisted someone or delisted nobody at all. The report just above —
          "N giocatori non sono più nel listone", the "in uscita" figure —
          is the delta this import made; this heading is where they all
          stand today. */}
      <p className="mt-1 text-base text-fg-muted">
        In tutto, da quando la stagione è installata: non solo quelli usciti con questo import.
      </p>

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
                <span className="text-fg-muted">
                  · {statusLabel(league.status, repairPhases.get(league.leagueId) ?? null)}
                </span>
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
  const [progress, setProgress] = useState<EventPayload<'dataset.progress'> | null>(null)

  // The only one of the three import routes with no preview: reading the
  // manifest, checking the sha256, decompressing, writing the 524 players and
  // 1417 rows of history that the compiled dataset carries today, and
  // rebuilding the search index, can take seconds
  // with nothing else on screen — "Importo…" and nothing more. The five real
  // step names already travel on `dataset.progress` (`dataset-import.ts`);
  // this is the first place in the app that listens for them.
  useEffect(() => {
    return subscribe('dataset.progress', (next) => setProgress(next))
  }, [])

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
      setProgress(null)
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
      // Or the last step emitted — "Ricostruzione della ricerca" — would sit
      // on screen forever, looking like the import never finished.
      setProgress(null)
    }
  }

  return (
    <div>
      <div className="mt-4 flex gap-2">
        {/* "Importa", not "Scegli": the old label promised only a picker, but
            the click opens the folder dialog and, unlike the XLSX route's
            "Scegli un file", goes straight on to write with no preview and no
            confirmation in between — the two buttons that started with the
            same word meant two different things.
            "il dataset" and no longer "la cartella": both routes now open a
            directory dialog, and two buttons reading "Importa la cartella" on
            one screen would name the two folders the whole of this work exists
            to keep apart. */}
        <button className={PRIMARY} onClick={() => void run(false)} disabled={busy}>
          {busy ? 'Importo…' : 'Importa il dataset'}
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
        «Importa il dataset» scrive subito se trova una versione più recente, senza anteprima da
        confermare prima. «Reimporta comunque» riscrive anche se la versione è la stessa.
      </p>

      {/* The one line that says the import is alive rather than stuck: this
          route has no preview, so between the click and the report there is
          otherwise nothing on screen but the button's own "Importo…". */}
      {progress && (
        <p className="mt-2 text-base text-fg-muted">
          {progress.label} — passo {progress.done} di {progress.total}.
        </p>
      )}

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
            {/* `backup` is only ever null in the `upToDate` branch above,
                where nothing was written — this branch always has one, and
                the guard here is only for the type. Not the full path: ninety
                characters that cannot be clicked help nobody. */}
            {report.backup !== null && (
              <p className="mt-2 text-base text-fg-muted">
                Backup del database: {basename(report.backup)}, nella cartella backups dei dati
                dell’app.
              </p>
            )}
          </>
        ))}
    </div>
  )
}
