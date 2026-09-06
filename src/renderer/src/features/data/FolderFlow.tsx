import { Fragment, useState } from 'react'
import Figure from '@/components/Figure'
import Comparison from './Comparison'
import { basename } from '@/lib/format'
import { call, IpcError } from '@/lib/ipc'
import { errorMessages, teams } from '@shared/errors'
import type { Output } from '@shared/contracts'

/**
 * The folder import flow: pick, preview, confirm, read the report.
 *
 * Twin of `ImportFlow`, and deliberately unframed for the same reason: whoever
 * mounts it decides the frame. Only one place does today — the Dati section of
 * document 2 §4.12 — but the two flows sit next to each other there, and a
 * component that carried its own `max-w-*` would be the one of the pair that
 * refuses to line up.
 *
 * The shape of the preview is the difference, and it comes from the shape of
 * what is being read: `listone.preview` describes one file and asks which season
 * to put it on, so its comparison hangs off the season that gets typed in.
 * `folder.preview` reads a whole folder, works out the season itself — the most
 * recent one that has a listone — and therefore has exactly one answer to give.
 * There is no field to fill in here, which is why this flow is shorter despite
 * showing more.
 *
 * It does not reset itself after an import: `DataSection` remounts it with a
 * `key` when "Fatto" is clicked.
 */

type Preview = Output<'folder.preview'>
type Report = Output<'folder.import'>
type FileRow = Preview['files'][number]

/**
 * How many ignored names the panel spells out before it starts counting.
 *
 * `listDir` is `readdirSync`, so `ignored` is everything in the folder that is
 * not a listone: subfolders, half-finished downloads, and the whole of Downloads
 * if that is what got picked. Eight names say what kind of folder this is; two
 * hundred would bury the panel that has to be read.
 */
const MAX_IGNORED_SHOWN = 8

function message(e: unknown): string {
  return e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE()
}

/**
 * The files grouped by season, in the order the preview lists them.
 *
 * `scanFolder` sorts oldest first and puts `quotazioni` before `statistiche`
 * within a season, so a `Map` keyed in insertion order reproduces that grouping
 * without sorting anything again — and, more to the point, the numbered order
 * shown here is the order the service reads them in, which is what makes "il
 * primo" below a thing the reader can actually point at.
 */
function bySeason(files: FileRow[]): [string, FileRow[]][] {
  const groups = new Map<string, FileRow[]>()
  for (const f of files) groups.set(f.seasonId, [...(groups.get(f.seasonId) ?? []), f])
  return [...groups]
}

export default function FolderFlow({
  doneLabel,
  onDone,
  onImported,
}: {
  doneLabel: string
  onDone: (report: Report) => void
  /** Fires the moment the import succeeds, before the button is touched. */
  onImported?: (report: Report) => void
}): JSX.Element {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [dir, setDir] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<Report | null>(null)

  async function pick(): Promise<void> {
    setError(null)
    try {
      const chosen = await call('folder.pick')
      if (!chosen) return // cancelled: not an error, and not worth a message
      setBusy(true)
      // Cleared before the read, not after a failure: if `folder.preview`
      // throws, leaving the old panel up would show the new error sitting on
      // top of a description of a different folder.
      setDir(null)
      setPreview(null)
      const read = await call('folder.preview', { dir: chosen.dir })
      setDir(chosen.dir)
      setPreview(read)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  async function confirm(): Promise<void> {
    if (!dir) return
    setBusy(true)
    setError(null)
    try {
      // The directory and nothing else: `folder.import` re-reads the folder
      // rather than trusting the numbers this screen is showing.
      const done = await call('folder.import', { dir })
      setReport(done)
      onImported?.(done)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  // `locked` turns the button off out of courtesy; the service checks again.
  const canImport = preview !== null && preview.refusal === null && preview.locked === null

  if (report) {
    // The seasons of history, without the one being installed: a folder that
    // carries only the current season writes its statistics too, and listing
    // 2026-27 under "storico da" next to "con storico 0" would look like a
    // contradiction. It is not one — those rows are this year's, and this year
    // is not history yet.
    const past = report.seasons.filter((s) => s !== report.seasonId)

    return (
      <div>
        <h2 className="text-title font-medium">Cartella importata</h2>
        <p className="mt-2 text-base text-fg-muted">
          {/* The season by its id, not its label, for the reason `ImportFlow`
              writes out: `DataSection` names the same season by `seasonId` in
              the section above. */}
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

        {/* Labels and figures, not a sentence: "1 righe" and "1 stagioni" are
            the same branch, and this route counts four things at once. */}
        <dl className="mt-4 grid grid-cols-2 gap-3 text-base sm:grid-cols-4">
          <div>
            <dt className="label text-micro text-fg-muted">storico da</dt>
            <dd>{past.join(', ') || '—'}</dd>
          </div>
          <div>
            <dt className="label text-micro text-fg-muted">righe di statistica</dt>
            <dd>
              <Figure value={report.statRows} />
            </dd>
          </div>
          <div>
            <dt className="label text-micro text-fg-muted">con storico</dt>
            <dd>
              <Figure value={report.withHistory} />
            </dd>
          </div>
        </dl>

        {/* A statistiche file that could not be read costs a season of history
            and does not stop the import — the preview named it and the person
            said go ahead. Which means the report is where it has to be said
            again: nothing else on screen would show the gap. */}
        {report.skipped.length > 0 && (
          <div className="mt-4">
            <p className="text-base text-fg">
              {report.skipped.length === 1
                ? 'Un file di statistiche non si è letto, e le sue righe non ci sono:'
                : `${report.skipped.length} file di statistiche non si sono letti, e le loro righe non ci sono:`}
            </p>
            <ul className="mt-1 space-y-0.5">
              {report.skipped.map((s) => (
                <li key={s.file} className="text-base text-fg-muted">
                  <span className="break-all">{s.file}</span> — {s.problem.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Not the full path: ninety characters that cannot be clicked help
            nobody. */}
        <p className="mt-4 text-base text-fg-muted">
          Backup del database: {basename(report.backup)}, nella cartella backups dei dati
          dell’app.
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
        {preview ? 'Scegli un’altra cartella' : 'Scegli una cartella'}
      </button>

      {error && <p className="mt-4 text-base text-blocking">{error}</p>}

      {preview && (
        <div className="mt-6 rounded-md border border-line bg-surface-panel p-4">
          {/* The folder's own name, not the path that leads to it: the dialog
              that chose it closed a second ago, and the rest is the same ninety
              characters the backup line refuses to print. */}
          <h3 className="text-title font-medium">{basename(preview.dir)}</h3>

          {preview.refusal && (
            <p className="mt-2 text-base text-blocking">{preview.refusal.message}</p>
          )}

          {preview.files.length > 0 && (
            <div className="mt-4 grid grid-cols-[1fr_auto] items-baseline gap-x-6 gap-y-1 text-base">
              {/* The unit sits in a column heading and not beside each number:
                  "1 righe" would otherwise be reachable on any file, and there
                  is one number per file. */}
              <span className="label text-micro text-fg-muted">file</span>
              <span className="label text-micro text-right text-fg-muted">righe</span>

              {bySeason(preview.files).map(([seasonId, files]) => {
                const quotazioni = files.filter((f) => f.kind === 'quotazioni').length
                const statistiche = files.filter((f) => f.kind === 'statistiche').length
                return (
                  <Fragment key={seasonId}>
                    <span className="label text-micro col-span-2 mt-3 text-fg-muted">
                      {seasonId}
                    </span>
                    {files.map((f) => (
                      <Fragment key={f.file}>
                        <span className="min-w-0 break-all">{f.file}</span>
                        <span className="text-right">
                          <Figure value={f.rows} />
                        </span>
                        {f.problem && (
                          <span className="col-span-2 text-blocking">{f.problem.message}</span>
                        )}
                      </Fragment>
                    ))}
                    {/* Two downloads of the same sheet is not a broken folder
                        and does not stop anything — `Statistiche_… (1).xlsx` is
                        a second statistiche file to a scan that decides by
                        name, and the import keeps the first row it sees for
                        each player. Said here because the two line up above
                        with their row counts, and nothing else would tell the
                        reader that the second count is not added to the first. */}
                    {statistiche > 1 && (
                      <span className="col-span-2 text-fg">
                        Più file di statistiche per questa stagione: di ogni giocatore vale il
                        primo che lo nomina.
                      </span>
                    )}
                    {quotazioni > 1 && seasonId === preview.current && (
                      <span className="col-span-2 text-fg">
                        Più file di quotazioni per questa stagione: si installa il primo.
                      </span>
                    )}
                  </Fragment>
                )
              })}
            </div>
          )}

          {/* Of a past season only the statistics are read: its quotazioni sit
              in the list with a row count like every other file, and without
              this line that count looks like something about to be installed. */}
          {preview.current !== null &&
            preview.files.some((f) => f.kind === 'quotazioni' && f.seasonId !== preview.current) && (
              <p className="mt-3 text-base text-fg-muted">
                Delle stagioni passate si leggono solo le statistiche: le quotazioni di allora
                non servono più.
              </p>
            )}

          {preview.ignored.length > 0 && (
            <div className="mt-4">
              <span className="label text-micro text-fg-muted">ignorati</span>
              <p className="mt-1 text-base text-fg-muted">
                {preview.ignored.slice(0, MAX_IGNORED_SHOWN).join(', ')}
                {/* The singular branch: the ninth name makes the rest exactly
                    one, and "e altri 1" is the defect that has come out of
                    three different codes in three tasks in a row here. */}
                {preview.ignored.length === MAX_IGNORED_SHOWN + 1 && ', e un altro'}
                {preview.ignored.length > MAX_IGNORED_SHOWN + 1 &&
                  `, e altri ${preview.ignored.length - MAX_IGNORED_SHOWN}`}
                {'.'}
              </p>
              <p className="mt-1 text-base text-fg-muted">
                Un listone si riconosce dal nome: «Quotazioni» o «Statistiche», la stagione, e
                l’estensione .xlsx.
              </p>
            </div>
          )}

          {preview.refusal === null && (
            <div className="mt-5 border-t border-line pt-4">
              {/* Labels and figures again, and here they carry the whole
                  answer: six numbers, every one of them reachable at one — a
                  folder with a single season, a listone with a single player
                  without history. */}
              <dl className="grid grid-cols-2 gap-3 text-base sm:grid-cols-3">
                <div>
                  <dt className="label text-micro text-fg-muted">si installa</dt>
                  <dd>{preview.current ?? '—'}</dd>
                </div>
                <div>
                  <dt className="label text-micro text-fg-muted">giocatori</dt>
                  <dd>
                    <Figure value={preview.players} />
                  </dd>
                </div>
                <div>
                  <dt className="label text-micro text-fg-muted">storico da</dt>
                  <dd>{pastSeasons(preview).join(', ') || '—'}</dd>
                </div>
                <div>
                  <dt className="label text-micro text-fg-muted">righe di statistica</dt>
                  <dd>
                    <Figure value={preview.statRows} />
                  </dd>
                </div>
                <div>
                  <dt className="label text-micro text-fg-muted">con storico</dt>
                  <dd>
                    <Figure value={preview.withHistory} />
                  </dd>
                </div>
                <div>
                  <dt className="label text-micro text-fg-muted">senza storico</dt>
                  <dd>
                    <Figure value={preview.withoutHistory} />
                  </dd>
                </div>
              </dl>

              {/* The sentence document 4 §5 asks for, and the one place in this
                  app where a name is looked at across seasons. It counts and it
                  says; it decides nothing, and the link stays on the Id. Zero
                  on both real folders — which is why it is a branch and not a
                  line that is always there. */}
              {preview.renamedSuspects > 0 && (
                <p className="mt-3 text-base text-fg">
                  {/* It names the noun instead of leaning on "di questi": the
                      figure it refers to is the last cell of a grid that
                      reflows at `sm:`, and a sentence whose subject is
                      whatever happens to sit above it is one column count away
                      from pointing at the wrong number. */}
                  {preview.renamedSuspects === 1
                    ? 'Un giocatore senza storico porta un nome che una stagione passata elencava con un altro Id.'
                    : `${preview.renamedSuspects} giocatori senza storico portano un nome che una stagione passata elencava con un altro Id.`}{' '}
                  Lo storico si aggancia per Id, quindi resta staccato.
                </p>
              )}

              <Comparison diff={preview.diff} />

              {/* The one thing this route takes away, said before it takes it.
                  `has_fbref` goes false and the four FBref columns of every row
                  it rewrites come back null: deliberate, because a
                  Fantacalcio.it sheet has none to put back, and invisible
                  otherwise — those columns just stop being drawn in the Players
                  view. Zero today, because that stage has never run. */}
              {preview.fbrefLost > 0 && (
                <p className="mt-3 text-base text-fg">
                  {preview.fbrefLost === 1
                    ? 'Una riga di storico ha minuti giocati e titolarità, e li perde:'
                    : `${preview.fbrefLost} righe di storico hanno minuti giocati e titolarità, e li perdono:`}{' '}
                  un file scaricato da Fantacalcio.it non porta quelle colonne. Per riaverle serve
                  un dataset compilato.
                </p>
              )}

              {preview.locked && (
                <p className="mt-3 text-base text-blocking">{preview.locked.message}</p>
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
 * The seasons whose statistics would be attached, without the one being
 * installed — the same list the report prints afterwards, worked out from the
 * same rule so the two screens cannot disagree.
 *
 * A file with a `problem` contributes nothing: `collectStats` reads its rows
 * from an array the reader left empty. So the condition here is the reader's
 * condition, not "every season the folder names".
 */
function pastSeasons(preview: Preview): string[] {
  return [
    ...new Set(
      preview.files
        .filter(
          (f) => f.kind === 'statistiche' && f.problem === null && f.seasonId !== preview.current,
        )
        .map((f) => f.seasonId),
    ),
  ]
}

const PRIMARY =
  'mt-4 rounded-md bg-surface-raised px-3 py-1.5 text-base text-fg hover:bg-line disabled:opacity-40'
