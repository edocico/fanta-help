import { useState } from 'react'
import FolderFlow from './FolderFlow'
import ImportFlow from './ImportFlow'

/**
 * Onboarding dati, document 2 §4.1: one screen and the ways in.
 *
 * ## Three ways, and one of them is the point of this screen
 *
 * §4.1 was written when there were two — download and a single XLSX — and said
 * "no suggested preference". That was right while both gave the same thing.
 * The folder route does not: it installs the newest listone AND attaches the
 * history of every season beside it, which is what somebody starting from
 * nothing actually wants. The spec of this work opens on exactly this screen —
 * "Il primo avvio e l'anno prossimo sono lo stesso gesto ripetuto. Oggi il primo
 * non esiste" — so leaving the folder reachable only from Settings would have
 * meant a first launch that has to import a single file first, get a season
 * with no history, and only then find the road that was built for it.
 *
 * So: the folder first, the single file second, the download last and honest
 * about being off. Same order as the Dati section, which is not a coincidence —
 * a person who meets these three here meets them again there.
 *
 * The download half belongs to T7b — the manifest lives in a private repo behind
 * a build-injected token, and until that exists there is no URL to point at. It
 * is shown anyway, and says so: document 4 §9 treats the XLSX as a complete
 * alternative route rather than a fallback, so a screen offering only what works
 * would be describing the app wrongly rather than describing it early.
 *
 * ## What `imported` is for
 *
 * The title, the three proposals and the two headings all become false the
 * moment an import succeeds: "Servono i giocatori" above a report that says the
 * players are here, and an offer to import a second time next to it. It is why
 * `onImported` exists on both flows. It holds WHICH route won and not just that
 * one did, because the loser has to go away too — a "Scegli una cartella"
 * sitting under the report of a file import invites doing it again, and the
 * remaining flow keeps its own "Listone importato"/"Cartella importata" heading.
 *
 * The flows are full width on purpose: both previews carry a two-column `dl`
 * and a four-figure grid, and the folder's file list is wider still. Measured as
 * a rule, not estimated — the container is `max-w-3xl`, 768px minus 48 of
 * padding.
 */
export default function Onboarding({ onDone }: { onDone: () => void }): JSX.Element {
  const [imported, setImported] = useState<'folder' | 'file' | null>(null)
  const fresh = imported === null

  return (
    <div className="min-h-screen bg-surface text-fg">
      <div className="mx-auto max-w-3xl px-6 py-12">
        {fresh && (
          <>
            <h1 className="font-display text-heading font-medium">Servono i giocatori</h1>
            <p className="mt-2 text-base text-fg-muted">
              Fanta Help parte da un listone di Serie A: i file che Fantacalcio.it pubblica ogni
              estate.
            </p>
          </>
        )}

        {(fresh || imported === 'folder') && (
          <section className={fresh ? 'mt-8' : ''}>
            {fresh && (
              <>
                <h2 className="text-title font-medium">Importa una cartella di listoni</h2>
                <p className="mt-1 text-base text-fg-muted">
                  Quotazioni e statistiche insieme, quante stagioni vuoi. Installa il listone più
                  recente e aggancia lo storico di tutte le altre.
                </p>
              </>
            )}
            <FolderFlow
              doneLabel="Continua"
              onDone={() => onDone()}
              onImported={() => setImported('folder')}
            />
          </section>
        )}

        {(fresh || imported === 'file') && (
          <section className={fresh ? 'mt-8 border-t border-line pt-6' : ''}>
            {fresh && (
              <>
                <h2 className="text-title font-medium">Importa un listone XLSX</h2>
                <p className="mt-1 text-base text-fg-muted">
                  Un solo file di quotazioni. Si comincia senza storico: le colonne di rendimento
                  restano vuote finché non importi una cartella.
                </p>
              </>
            )}
            <ImportFlow
              doneLabel="Continua"
              onDone={() => onDone()}
              onImported={() => setImported('file')}
            />
          </section>
        )}

        {/* Present and honest about itself, rather than absent. T7b turns it on. */}
        {fresh && (
          <section className="mt-8 border-t border-line pt-6">
            <h2 className="text-title font-medium text-fg-muted">Scarica il listone</h2>
            <p className="mt-1 text-base text-fg-muted">
              Non ancora disponibile: arriva col collegamento alla repo del listone. Intanto usa i
              file di Fantacalcio.it.
            </p>
            <button
              className="mt-4 rounded-md border border-line px-3 py-1.5 text-base text-fg-muted disabled:opacity-40"
              disabled
            >
              Scarica
            </button>
          </section>
        )}
      </div>
    </div>
  )
}
