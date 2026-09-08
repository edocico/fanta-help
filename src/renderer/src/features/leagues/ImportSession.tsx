import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { call, IpcError } from '@/lib/ipc'
import { errorMessages, notices, purchases, teams } from '@shared/errors'
import { shortHash, when } from '@/lib/format'
import type { Output } from '@shared/contracts'

type Preview = Output<'snapshot.preview'>

/**
 * «Import JSON per riprendere o spostare una sessione», documento 1 §2.
 *
 * Sta nella home e non nel resoconto perché il resoconto è una schermata *di
 * una lega*, e questo file una lega la porta con sé: la stessa che c'è già, o
 * una che qui non esiste ancora.
 *
 * Anteprima e conferma, come l'import del listone: la sostituzione cancella gli
 * acquisti e le versioni locali, ed è l'unica scrittura dell'app che toglie
 * qualcosa a una lega che non hai appena guardato. Il §1 non vuole finestre di
 * conferma per i gesti dell'asta, dove il rimedio è l'annulla; qui l'annulla non
 * c'è, e il rimedio sarebbe il backup — che esiste, ma è un file da ritrovare.
 */
/**
 * Un hook e non un componente, perché i suoi due pezzi vanno in due posti.
 *
 * Il bottone vive nell'intestazione, accanto a «Nuova lega»; l'anteprima è larga
 * quanto la pagina e va sotto. Resi insieme da un componente, la `section`
 * diventava il terzo elemento della riga flex dell'intestazione — incastrata fra
 * i due bottoni — e i suoi `mt-6` non mettevano niente sotto: allungavano la
 * riga. Una prop «dove mettere il pannello» non avrebbe risolto niente: una
 * funzione che torna JSX rende comunque dove viene chiamata.
 */
export function useImportSession(): { button: JSX.Element; panel: JSX.Element | null } {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function message(e: unknown): string {
    return e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE()
  }

  async function pick(): Promise<void> {
    setError(null)
    try {
      const chosen = await call('snapshot.pick')
      if (!chosen) return // annullato: non è un errore
      setBusy(true)
      setPreview(await call('snapshot.preview', { filePath: chosen.filePath }))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  async function confirm(): Promise<void> {
    if (!preview) return
    setBusy(true)
    setError(null)
    try {
      const report = await call('snapshot.import', { filePath: preview.file })
      await queryClient.invalidateQueries()
      setPreview(null)
      navigate(`/lega/${report.leagueId}/resoconto`)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  const button = (
    <button
      className="rounded-md border border-line px-3 py-1.5 text-base text-fg-muted hover:text-fg disabled:opacity-40"
      disabled={busy}
      onClick={() => void pick()}
    >
      Importa una sessione
    </button>
  )

  const panel =
    error !== null && preview === null ? (
      <p className="mt-4 text-base text-blocking">{error}</p>
    ) : preview === null ? null : (
      <section className="mt-6 rounded-md border border-line bg-surface-panel p-4">
          <h2 className="text-title">
            {preview.leagueName} <span className="text-fg-muted">· versione {preview.version}</span>
          </h2>
          {/*
            Data e impronta, che è la coppia con cui il §4.11 dice di riconoscere
            una versione — e qui serve più che altrove: la domanda, davanti a una
            lega che verrà sostituita, è «questo file è più recente di quello che
            ho?».

            La firma solo quando l'istanza ha un nome, come nella barra del
            resoconto: senza, `producedBy` ripiega sull'uuid, e «firmato da
            2ea2427e-a117-4962-…» non dice a nessuno chi ha chiuso l'asta.
          */}
          {/* Due righe da tre e non una da sei: il §4 dà al `·` un tetto di tre
              fatti «dello stesso tipo», e questi sono di due tipi — cosa c'è
              dentro il file, e da dove viene. Su una riga sola il separatore
              smetteva di essere struttura e diventava decorazione. */}
          <p className="pt-1 text-base text-fg-muted">
            {preview.seasonId} · {teams(preview.teams)} · {purchases(preview.purchases)}
          </p>
          <p className="text-base text-fg-muted">
            {when(preview.createdAt)} ·{' '}
            <span className="figure-column">{shortHash(preview.contentHash)}</span>
            {preview.producedBy !== null && ` · firmato da ${preview.producedBy}`}
          </p>

          {preview.replaces !== null && (
            /**
             * Cosa se ne va, detto prima e per intero.
             *
             * Le versioni sono la parte che non torna: il file ne porta una, e
             * quelle cristallizzate qui non stanno da nessun'altra parte.
             */
            <p className="pt-3 text-base text-fg-muted">{notices.REPLACING_LEAGUE(preview.replaces)}</p>
          )}

          {preview.replaces !== null && preview.replaces.pairings > 0 && (
            /**
             * La seconda cosa che se ne va, e sta **fuori** dalla lega
             * sostituita: il filo parte da una squadra di un'altra annata, che
             * il file non nomina e che l'import non tocca. È l'unica riga di
             * questa anteprima che parli di qualcosa che nel file non c'è.
             *
             * `pt-1` e non `pt-3`: è la continuazione della frase sopra, non un
             * fatto nuovo. E il colore cambia solo quando qualcosa si scioglie
             * davvero — `text-fg` sta un gradino sopra il muted della riga
             * precedente, e non è `text-blocking` perché non blocca niente: il
             * bottone resta acceso, il gesto è legittimo, e la persona deve
             * solo sapere cosa dovrà rifare.
             */
            <p
              className={
                preview.replaces.pairingsBroken > 0
                  ? 'pt-1 text-base text-fg'
                  : 'pt-1 text-base text-fg-muted'
              }
            >
              {notices.PAIRINGS_AT_RISK({
                total: preview.replaces.pairings,
                broken: preview.replaces.pairingsBroken,
              })}
            </p>
          )}

          {preview.refusal !== null && (
            <p className="pt-3 text-base text-blocking">{preview.refusal.message}</p>
          )}

          {error !== null && <p className="pt-3 text-base text-blocking">{error}</p>}

          <div className="flex gap-3 pt-4">
            <button
              className="rounded-md bg-surface-raised px-3 py-1.5 text-base disabled:opacity-40"
              disabled={busy || preview.refusal !== null}
              onClick={() => void confirm()}
            >
              {busy ? 'Importo…' : preview.replaces !== null ? 'Sostituisci l’annata' : 'Importa'}
            </button>
            <button
              className="rounded-md border border-line px-3 py-1.5 text-base text-fg-muted hover:text-fg"
              onClick={() => {
                setPreview(null)
                setError(null)
              }}
            >
              Annulla
            </button>
          </div>
      </section>
    )

  return { button, panel }
}
