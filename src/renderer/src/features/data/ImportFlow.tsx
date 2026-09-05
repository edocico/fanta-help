import { useState } from 'react'
import Figure from '@/components/Figure'
import { basename } from '@/lib/format'
import { call, IpcError } from '@/lib/ipc'
import { errorMessages, teams } from '@shared/errors'
import type { Output } from '@shared/contracts'

/**
 * The listone import flow: pick, preview, confirm, read the report.
 *
 * Deliberately unframed. Two places mount it — the full-screen onboarding of
 * document 2 §4.1, which shows up only while the database has no season at
 * all, and the Dati section of §4.12, which is always there. They were the
 * same flow, and keeping it in `Onboarding` would have made them two copies
 * that diverge at the first change.
 *
 * It does not reset itself after an import: whoever mounts it decides whether
 * to start over (a `key` that changes) or leave (the onboarding, which stops
 * existing).
 */

type Preview = Output<'listone.preview'>
type Report = Output<'listone.import'>
type SeasonRow = Preview['seasons'][number]

/** `2026-27`. Checked here for courtesy; the service builds the row regardless. */
const SEASON = /^\d{4}-\d{2}$/

function message(e: unknown): string {
  return e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE()
}

export default function ImportFlow({
  doneLabel,
  onDone,
  onImported,
}: {
  doneLabel: string
  onDone: (report: Report) => void
  /**
   * Called as soon as the import succeeds, before the button is even touched.
   *
   * Lets whoever frames this component stop saying something that is no
   * longer true: the onboarding has a title "Servono i giocatori" and a
   * "Scarica il listone" card that become false the moment an import
   * succeeds. Before, this component replaced the whole screen and the
   * problem did not exist; now it is framed, so the frame needs the warning.
   */
  onImported?: (report: Report) => void
}): JSX.Element {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [filePath, setFilePath] = useState<string | null>(null)
  const [seasonId, setSeasonId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<Report | null>(null)

  async function pick(): Promise<void> {
    setError(null)
    try {
      const chosen = await call('listone.pick')
      if (!chosen) return // cancelled: not an error, and not worth a message
      setBusy(true)
      // Cleared before the read, not after a failure: if `listone.preview`
      // throws, leaving the old file's panel up would show the new error
      // sitting on top of a description of a different file.
      setFilePath(null)
      setPreview(null)
      const read = await call('listone.preview', { filePath: chosen.filePath })
      setFilePath(chosen.filePath)
      setPreview(read)
      // The proposal of document 4 §6: what the file name says, else the most
      // recent season already installed. Never silently applied — it lands in a
      // field the person has to look at.
      setSeasonId(read.seasonGuess ?? read.seasons.at(-1)?.id ?? '')
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  async function confirm(): Promise<void> {
    if (!filePath) return
    setBusy(true)
    setError(null)
    try {
      const done = await call('listone.import', { filePath, seasonId })
      setReport(done)
      onImported?.(done)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  // Null also when the typed season is not installed, which is the case where
  // there is nothing to compare against and nothing that could be locked.
  const chosen: SeasonRow | null = preview?.seasons.find((s) => s.id === seasonId) ?? null
  const seasonWellFormed = SEASON.test(seasonId)
  // A well-formed season nobody has installed yet is not an error — `season.id`
  // gets minted the moment the import writes, exactly as invariant 17 in
  // document 1 §5 expects for the very first season. `chosen` stays null and
  // `canImport` below stays open for it: the loose `== null` lets `undefined`
  // (no matching row) through the same door as an explicit `locked: null`.
  const seasonUnknown = seasonWellFormed && chosen === null
  const canImport =
    preview !== null && preview.refusal === null && seasonWellFormed && chosen?.locked == null

  if (report) {
    return (
      <div>
        <h2 className="text-title font-medium">Listone importato</h2>
        <p className="mt-2 text-base text-fg-muted">
          {/* The season by its id, not its label: `DataSection` names the same
              season by `seasonId` two sections below, and the two screens
              disagreeing on "Serie A 2026/27" versus "2026-27" in the same
              settings page is worse than either alone. `dataset.import` has
              no label to offer, so the id is the one both sides can say. */}
          {report.seasonId} ·{' '}
          {report.added + report.updated === 1
            ? '1 giocatore'
            : `${report.added + report.updated} giocatori`}
          {', '}
          {teams(report.teams)}
          {'.'}
        </p>
        {report.seasonCreated && (
          <p className="mt-1 text-base text-fg-muted">È una stagione nuova.</p>
        )}
        {report.delisted > 0 && (
          <p className="mt-1 text-base text-fg-muted">
            {report.delisted === 1
              ? 'Un giocatore non è più nel listone e resta marcato.'
              : `${report.delisted} giocatori non sono più nel listone e restano marcati.`}
          </p>
        )}
        {/* The singular branch matters here: a season with a single history row
            would say "Le 1 righe". And the agreement has to be watched OUTSIDE
            the numeric fragment too — "Le … non sono state toccate" — which is
            how "1 anomalia aperte" slipped through in this repo. */}
        <p className="mt-1 text-base text-fg-muted">
          {report.statsUntouched === 0
            ? 'Non c’è storico per questa stagione: le colonne di rendimento restano vuote finché non importi un dataset completo.'
            : report.statsUntouched === 1
              ? 'L’unica riga di storico non è stata toccata: il file delle quotazioni non contiene statistiche.'
              : `Le ${report.statsUntouched} righe di storico non sono state toccate: il file delle quotazioni non contiene statistiche.`}
        </p>
        {/* Not the full path: ninety characters that cannot be clicked help
            nobody. The basename plus the folder said in words is enough to
            find it, and it is the only thing this route says about the
            backup that document 4 §6 requires before every import. */}
        <p className="mt-1 text-base text-fg-muted">
          Copia di sicurezza salvata: {basename(report.backup)}, nella cartella backups dei
          dati dell’app.
        </p>
        <button className={PRIMARY} onClick={() => onDone(report)}>
          {doneLabel}
        </button>
      </div>
    )
  }

  return (
    <div>
      <button className={PRIMARY} onClick={() => void pick()} disabled={busy}>
        {preview ? 'Scegli un altro file' : 'Scegli un file'}
      </button>

      {error && <p className="mt-4 text-base text-blocking">{error}</p>}

      {preview && (
        <div className="mt-6 rounded-md border border-line bg-surface-panel p-4">
          <h3 className="text-title font-medium">{preview.file}</h3>

          {preview.refusal ? (
            <p className="mt-2 text-base text-blocking">{preview.refusal.message}</p>
          ) : (
            <p className="mt-2 text-base text-fg-muted">
              {preview.validRows === 1 ? '1 giocatore' : `${preview.validRows} giocatori`}
              {', intestazione alla riga '}
              {preview.headerRow}
              {'.'}
            </p>
          )}

          <dl className="mt-4 grid gap-x-6 gap-y-2 text-base sm:grid-cols-[10rem_1fr]">
            {/* None of the three lists below is a figure, and they are text for
                two different reasons: `recognised` and `unrecognised` are the
                headers as the chosen file spells them, while `missing` are the
                names this app asks for and did not find —
                `QUOTAZIONI_COLUMNS` in `shared/listone.ts`. */}
            <dt className="label text-micro text-fg-muted">colonne riconosciute</dt>
            <dd>{preview.recognised.join(', ') || '—'}</dd>

            {preview.missing.length > 0 && (
              <>
                <dt className="label text-micro text-fg-muted">colonne mancanti</dt>
                <dd className="text-blocking">{preview.missing.join(', ')}</dd>
              </>
            )}

            {preview.unrecognised.length > 0 && (
              <>
                <dt className="label text-micro text-fg-muted">colonne ignorate</dt>
                <dd className="text-fg-muted">{preview.unrecognised.join(', ')}</dd>
              </>
            )}

            {preview.rejectedTotal > 0 && (
              <>
                <dt className="label text-micro text-fg-muted">righe scartate</dt>
                <dd className="text-fg-muted">
                  <Figure value={preview.rejectedTotal} />
                  <ul className="mt-1 space-y-0.5">
                    {preview.rejected.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </dd>
              </>
            )}
          </dl>

          {preview.refusal === null && (
            <div className="mt-5 border-t border-line pt-4">
              {/* Document 4 §6: the file does not say its season reliably, so the
                  import always asks — even when the guess looks obvious. */}
              <label className="label text-micro block text-fg-muted" htmlFor="season">
                stagione
              </label>
              <input
                id="season"
                className="mt-1 w-32 rounded-md border border-line bg-surface px-2 py-1 text-base"
                value={seasonId}
                onChange={(e) => setSeasonId(e.target.value.trim())}
                placeholder="2026-27"
              />
              {/* Document 2 §4.3: the button turns itself off with the reason
                  written next to it. `chosen?.locked` below already does this
                  for a season that exists and is busy; these three cover why
                  it is off before a season is even chosen — and the one case
                  where it stays ON but the choice is worth naming out loud. */}
              {seasonId === '' ? (
                <p className="mt-2 text-base text-fg-muted">
                  Scrivi la stagione, per esempio 2026-27.
                </p>
              ) : !seasonWellFormed ? (
                <p className="mt-2 text-base text-blocking">
                  {errorMessages.XLSX_SEASON_INVALID({ seasonId })}
                </p>
              ) : (
                seasonUnknown && (
                  <p className="mt-2 text-base text-fg-muted">
                    Non è fra le stagioni installate: l’import ne creerà una nuova.
                  </p>
                )
              )}
              {preview.seasons.length > 0 && (
                <p className="mt-2 text-base text-fg-muted">
                  già installate:{' '}
                  {preview.seasons.map((s) => (
                    <button
                      key={s.id}
                      className="mr-2 underline underline-offset-2"
                      onClick={() => setSeasonId(s.id)}
                    >
                      {s.id}
                    </button>
                  ))}
                </p>
              )}

              <Comparison season={chosen} />

              {/* Gated on `seasonWellFormed`, not on `chosen`: an empty or
                  malformed season names nothing for "questa stagione" to
                  point at, and the two branches above already cover those
                  cases. A well-formed but not-yet-installed season still has
                  `chosen === null` and still deserves the "no history yet"
                  branch below — it is a real, nameable season. */}
              {seasonWellFormed && (
                <p className="mt-3 text-base text-fg-muted">
                  {chosen && chosen.stats > 0
                    ? chosen.stats === 1
                      ? `L’unica riga di storico di ${chosen.label} resta com’è: questo file contiene solo quotazioni e ruoli.`
                      : `Le ${chosen.stats} righe di storico di ${chosen.label} restano come sono: questo file contiene solo quotazioni e ruoli.`
                    : 'Questa stagione non ha storico: le colonne di rendimento resteranno vuote finché non importi un dataset completo.'}
                </p>
              )}

              {chosen?.locked && (
                <p className="mt-3 text-base text-blocking">{chosen.locked.message}</p>
              )}

              <button
                className={PRIMARY}
                onClick={() => void confirm()}
                disabled={!canImport || busy}
              >
                {busy ? 'Importo…' : 'Importa'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * What would change, before it happens.
 *
 * Labels and figures in a `dl`, not a sentence: "9 nuovi" and "1 nuovi" are
 * the same branch, and a noun next to a counting figure disagrees at one and
 * at zero — the defect that has come out of three different codes in three
 * tasks in a row in this repo. Where the adjective is not needed, the short
 * way out is to drop it, and a lowercase column of values drops it by
 * construction here.
 *
 * `delisted` is the total and `leaving` is truncated: when they differ, the
 * line below says so. It is the difference between an ordinary January and a
 * renumbered listone.
 */
function Comparison({ season }: { season: Preview['seasons'][number] | null }): JSX.Element | null {
  if (!season?.diff) return null
  const d = season.diff
  const hidden = d.delisted - d.leaving.length

  return (
    <div className="mt-4 rounded-md border border-line p-3">
      <dl className="grid grid-cols-4 gap-2 text-base">
        <div>
          <dt className="label text-micro text-fg-muted">nuovi</dt>
          <dd>
            <Figure value={d.added} />
          </dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">aggiornati</dt>
          <dd>
            <Figure value={d.updated} />
          </dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">in uscita</dt>
          <dd>
            <Figure value={d.delisted} />
          </dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">rientrati</dt>
          <dd>
            <Figure value={d.restored} />
          </dd>
        </div>
      </dl>

      {d.leaving.length > 0 && (
        <p className="mt-3 text-base text-fg-muted">
          Non saranno più nel listone: {d.leaving.map((p) => p.name).join(', ')}
          {/* The singular branch: with 41 leaving and MAX_LEAVING_SHOWN at 40 the
              rest is exactly one, and "e altri 1" is the defect that has come
              out of three different codes in three tasks in a row in this
              repo. */}
          {hidden === 1 && ', e un altro'}
          {hidden > 1 && `, e altri ${hidden}`}.
        </p>
      )}
    </div>
  )
}

const PRIMARY =
  'mt-4 rounded-md bg-surface-raised px-3 py-1.5 text-base text-fg hover:bg-line disabled:opacity-40'
