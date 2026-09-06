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

  // Whether the panel that carries the confirm button is on screen at all. It
  // decides where an error goes (beside the button that caused it) as well as
  // what the button does, so the two cannot drift apart.
  const canConfirm = preview !== null && preview.refusal === null
  // `locked` turns the button off out of courtesy; the service checks again.
  const canImport = canConfirm && preview.locked === null

  if (report) {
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
        {/* The other half of the same news, and it was missing: the preview
            shows "rientrati" beside "in uscita" and the report said only one of
            the two. On the real folder that silence was 24 players. */}
        {report.restored > 0 && (
          <p className="mt-1 text-base text-fg-muted">
            {report.restored === 1
              ? 'Un giocatore era fuori dal listone ed è tornato.'
              : `${report.restored} giocatori erano fuori dal listone e sono tornati.`}
          </p>
        )}

        {/* Labels and figures, not a sentence: "1 righe" and "1 stagioni" are
            the same branch, and there are three figures here — three cells and
            a three-column grid, which is the pair that came apart once already
            when the count changed and the class did not. The diff's own four
            are not all above either: `delisted` and `restored` get a sentence
            each, while `added` and `updated` never appear apart — their sum is
            the player count on the first line, which is what the season holds
            now. This block is about the history, which is what makes this route
            different from the other two. */}
        <dl className="mt-4 grid grid-cols-2 gap-3 text-base sm:grid-cols-3">
          <div>
            {/* Every season written, this year's included, because that is what
                the row count beside it covers. Keeping the two cells describing
                the same set is the whole point: the alternative — history-only
                seasons next to a total that is 37% this year's rows — invites
                the reader to hand those rows to the three years listed. */}
            <dt className="label text-micro text-fg-muted">stagioni di statistica</dt>
            <dd>{report.seasons.join(', ') || '—'}</dd>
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

      {/* Up here only while there is no confirm button to sit beside. The panel
          below runs to eight files, the ignored names, six figures, the
          comparison and up to forty names leaving: an error raised by "Importa"
          — a league that opened its auction between the preview and the click,
          which `refuseIfFrozen` catches inside the transaction — would land a
          screenful above the button that produced it. The two branches are
          exclusive on `canConfirm`, so the message is rendered exactly once and
          never nowhere. */}
      {error && !canConfirm && <p className="mt-4 text-base text-blocking">{error}</p>}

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
                // Only the ones that contribute: `problem` empties a file's rows,
                // so with two `Statistiche_…` of which the FIRST is broken, "vale
                // il primo" would point at the file that names nobody.
                const statistiche = files.filter(
                  (f) => f.kind === 'statistiche' && f.problem === null,
                ).length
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
                        primo che lo nomina, gli altri aggiungono solo chi manca.
                      </span>
                    )}
                    {/* And only when the first one opens: `previewFolder` takes
                        the first quotazioni of the season whether or not it
                        reads, so with a broken one the refusal above is the
                        answer and "si installa il primo" would promise an
                        install that is not going to happen. */}
                    {quotazioni > 1 && seasonId === preview.current && preview.refusal === null && (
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
                l’estensione .xlsx — come Quotazioni_Fantacalcio_Stagione_2026_27.xlsx.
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
                  {/* Every season the rows cover, this year's included, and from
                      `statSeasons` rather than from the file names: the two
                      cells have to describe the SAME set, or "storico da
                      2023-24, 2024-25, 2025-26 · 1.417 righe" hands the reader
                      524 rows of this season — 37% — as if they belonged to the
                      three years beside them. Which season is history and which
                      is not is said by the two cells below, on players. */}
                  <dt className="label text-micro text-fg-muted">stagioni di statistica</dt>
                  <dd>{preview.statSeasons.join(', ') || '—'}</dd>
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

              {/* The likeliest wrong folder of this route: the quotazioni
                  downloaded and the statistiche left behind. Three cells above
                  read "—", "0", "0" and nothing said why, while the twin has
                  the sentence for the same emptiness (`ImportFlow.tsx:292`).
                  An empty state is an invitation to act, and here there is
                  something to do — the files are one download away.

                  On "no statistiche file at all" and not on `statRows === 0`:
                  an unreadable one has already printed its own error above, and
                  "non c'è nessuna statistica" would be the wrong sentence for a
                  file that is sitting right there. */}
              {preview.files.every((f) => f.kind !== 'statistiche') && (
                <p className="mt-3 text-base text-fg">
                  In questa cartella non c’è nessun file di statistiche: si installa il listone e
                  le colonne di rendimento restano vuote. Scarica anche i file «Statistiche»,
                  mettili accanto alle quotazioni e riscegli la cartella.
                </p>
              )}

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
                  Two mechanisms and one number: the rows it rewrites come back
                  with the four FBref columns null, because a Fantacalcio.it
                  sheet has none to put back; and `has_fbref` goes false on the
                  season it installs, which is the outer gate for every season
                  in the stats selector — so the rows of a season this folder
                  never touched keep their numbers and stop being drawn beside
                  them. `fbrefLost` counts both, which is what lets one sentence
                  cover them. Zero today, because that stage has never run. */}
              {preview.fbrefLost > 0 && (
                <p className="mt-3 text-base text-fg">
                  {/* «non mostra più» and not «perde»: for the rows this import
                      rewrites the numbers really are gone, for the rows of a
                      season it does not carry they are still in the table and
                      only stop being drawn. Neither this screen nor the reader
                      can tell those apart, and the remedy on the next line is
                      the same for both — what is true of all of them is that
                      the numbers stop appearing.

                      What is LOST, not what the row carries: the count matches
                      any of the four columns, and `clean_sheets` is a
                      goalkeeper's — a row that has only that one would be told
                      it is losing minutes it never had, while the column that
                      actually disappears went unnamed. These are the three the
                      interface draws (`tit.`, `min`, `CS` in `glossary.ts`);
                      the fourth, `matches_played`, is the denominator of the
                      first two and has no column of its own. */}
                  {preview.fbrefLost === 1
                    ? 'Una riga di storico non mostra più titolarità, minuti a partita e clean sheet:'
                    : `${preview.fbrefLost} righe di storico non mostrano più titolarità, minuti a partita e clean sheet:`}{' '}
                  un file scaricato da Fantacalcio.it non porta quelle colonne. Le rimette solo un
                  dataset compilato.
                </p>
              )}

              {preview.locked && (
                <p className="mt-3 text-base text-blocking">{preview.locked.message}</p>
              )}

              {/* Down here, next to the button that produced it. Between the
                  preview and the click a league can open its auction, and
                  `refuseIfFrozen` refuses from inside the transaction — the
                  panel above is a screenful tall, so the same message rendered
                  at the top would be off screen at the moment it is read. */}
              {error && <p className="mt-3 text-base text-blocking">{error}</p>}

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

const PRIMARY =
  'mt-4 rounded-md bg-surface-raised px-3 py-1.5 text-base text-fg hover:bg-line disabled:opacity-40'
