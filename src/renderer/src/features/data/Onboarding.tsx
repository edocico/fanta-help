import { useState } from 'react'
import ImportFlow from './ImportFlow'

/**
 * Onboarding dati, document 2 §4.1: one screen, two possibilities, no suggested
 * preference.
 *
 * The download half belongs to T7b — the manifest lives in a private repo behind
 * a build-injected token, and until that exists there is no URL to point at. It
 * is shown anyway, and says so: document 4 §9 already treats the XLSX as a
 * complete alternative route rather than a fallback, so a screen offering only
 * one of the two would be describing the app wrongly rather than describing it
 * early.
 *
 * The import flow no longer lives here: it is `ImportFlow`, which the Dati
 * section of §4.12 also mounts. This screen is just the frame and the two
 * proposals.
 */
export default function Onboarding({ onDone }: { onDone: () => void }): JSX.Element {
  const [imported, setImported] = useState(false)

  return (
    <div className="min-h-screen bg-surface text-fg">
      <div className="mx-auto max-w-3xl px-6 py-12">
        {/* No title once imported: `ImportFlow` below renders its own
            "Listone importato" heading the moment `report` is set, and a
            second copy of the same phrase stacked right above it is the seam
            of this component having been split out of `Onboarding`, not two
            separate facts worth saying twice. */}
        {!imported && (
          <h1 className="font-display text-heading font-medium">Servono i giocatori</h1>
        )}

        {/* The two proposals disappear once the import succeeds: offering an
            unavailable download above a report that says the players are
            already here would describe an app that does not exist. */}
        {!imported && (
          <>
            <p className="mt-2 text-base text-fg-muted">
              Fanta Help parte da un listone di Serie A. Puoi scaricarlo o importarlo da un file.
            </p>

            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {/* Present and honest about itself, rather than absent. T7b turns it on. */}
              <section className="rounded-md border border-line bg-surface-panel p-4">
                <h2 className="text-title font-medium text-fg-muted">Scarica il listone</h2>
                <p className="mt-1 text-base text-fg-muted">
                  Non ancora disponibile: arriva col collegamento alla repo del listone. Intanto usa
                  il file XLSX di Fantacalcio.it.
                </p>
                <button
                  className="mt-4 rounded-md border border-line px-3 py-1.5 text-base text-fg-muted disabled:opacity-40"
                  disabled
                >
                  Scarica
                </button>
              </section>

              <section className="rounded-md border border-line bg-surface-panel p-4">
                <h2 className="text-title font-medium">Importa un file</h2>
                <p className="mt-1 text-base text-fg-muted">
                  Le quotazioni scaricate da Fantacalcio.it, in formato XLSX. Il bottone è
                  qui sotto.
                </p>
              </section>
            </div>
          </>
        )}

        {/* Sibling of the grid above, not a child of it: the preview has a
            two-column `dl` and a four-figure grid, and at half width they
            become unreadable. Measured as a rule, not estimated: the
            container is `max-w-3xl`, i.e. 768px minus 48 of padding. */}
        <div className="mt-6">
          <ImportFlow
            doneLabel="Continua"
            onDone={() => onDone()}
            onImported={() => setImported(true)}
          />
        </div>
      </div>
    </div>
  )
}
