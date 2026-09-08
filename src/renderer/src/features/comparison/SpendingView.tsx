import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import Figure from '@/components/Figure'
import { call, IpcError } from '@/lib/ipc'
import { useLeagueStore } from '@/stores/league'
import { CLASSIC_ROLES, ROLE_LABELS } from '@shared/domain'
import { errorMessages, openAnnate } from '@shared/errors'
import type { SpendingCell } from '@shared/types'
import { AnnataHead, ComparisonFrame, TooFew, Unpaired } from './frame'
import { useSeriesOf } from './useSeriesOf'

/**
 * Confronto 1 della spec §7: la spesa per reparto, un filo di squadra per riga
 * e un'annata per colonna.
 *
 * Le cifre vengono dagli **snapshot**, e la riga sotto l'intestazione lo dice
 * per nome: la spec §7 sceglie di elencare solo le annate cristallizzate, e una
 * scelta che non si legge a schermo è indistinguibile da un difetto.
 */
export default function SpendingView(): JSX.Element {
  const params = useParams()
  const id = window.Number(params.id)
  const setActive = useLeagueStore((s) => s.setActiveLeague)

  useEffect(() => {
    if (Number.isInteger(id)) setActive(id)
  }, [id, setActive])

  const { isPending: seriesPending, series } = useSeriesOf(id)
  // `enabled` tiene ferma la query finché la serie non c'è; il -1 non arriva mai
  // al canale, ed evita di dover rendere l'id nullable fin qui.
  const seriesId = series?.id ?? -1

  const data = useQuery({
    queryKey: ['series.spending', seriesId],
    queryFn: () => call('series.spending', { seriesId }),
    enabled: series !== null,
  })

  if (seriesPending) return <div className="p-4" />

  if (series === null) {
    return (
      <div className="p-4">
        <p className="text-base text-fg-muted">
          Questa annata non fa parte di nessuna lega.{' '}
          <Link className="underline underline-offset-2" to={`/lega/${id}`}>
            Apri l’annata
          </Link>
        </p>
      </div>
    )
  }

  if (data.isPending) {
    return (
      <ComparisonFrame name={series.name} subtitle="spesa per reparto" count={series.annate.length}>
        {null}
      </ComparisonFrame>
    )
  }

  if (data.isError) {
    return (
      <ComparisonFrame name={series.name} subtitle="spesa per reparto" count={series.annate.length}>
        <p className="text-base text-blocking">
          {data.error instanceof IpcError ? data.error.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </ComparisonFrame>
    )
  }

  const report = data.data
  const open = report.annate.filter((a) => a.version === null)

  return (
    <ComparisonFrame
      name={report.seriesName}
      subtitle="spesa per reparto"
      count={report.annate.length}
    >
      {report.annate.length < 2 ? (
        <TooFew count={report.annate.length} />
      ) : (
        <>
          <p className="mb-3 text-base text-fg-muted">{openAnnate(open.map((a) => a.seasonLabel))}</p>

          {report.rows.length === 0 ? (
            // Uno stato vuoto è un invito ad agire, non una constatazione.
            <p className="text-base text-fg-muted">
              Nessuna squadra è appaiata. Appaia le squadre per vedere chi ha
              speso cosa da un anno all’altro.
            </p>
          ) : (
            <table className="w-full border-collapse text-base">
              <thead>
                <tr className="border-b border-line">
                  <th scope="col" className="px-3 py-1 text-left align-bottom font-normal">
                    squadra
                  </th>
                  {report.annate.map((a) => (
                    <AnnataHead key={a.leagueId} annata={a} openLabel="ancora aperta" />
                  ))}
                </tr>
              </thead>

              {report.rows.map((row) => (
                <tbody key={row.teamIds.join('-')} className="border-b border-line">
                  <tr className="bg-surface-raised">
                    <th scope="row" className="px-3 py-1 text-left font-medium">
                      {row.label}
                    </th>
                    {row.cells.map((cell, i) => (
                      <td key={report.annate[i].leagueId} className="px-3 py-1 text-fg-muted">
                        <Name cell={cell} />
                      </td>
                    ))}
                  </tr>

                  {CLASSIC_ROLES.map((role) => (
                    <tr key={role}>
                      <th scope="row" className="px-3 py-0.5 text-left font-normal text-fg-muted">
                        {ROLE_LABELS[role]}
                      </th>
                      {row.cells.map((cell, i) => (
                        <td key={report.annate[i].leagueId} className="px-3 py-0.5">
                          {cell.kind === 'spent' ? (
                            <Figure value={cell.byRole[role]} kind="money" />
                          ) : (
                            <Empty kind={cell.kind} />
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}

                  <tr>
                    <th scope="row" className="px-3 py-1 text-left font-normal">
                      totale
                    </th>
                    {row.cells.map((cell, i) => (
                      <td key={report.annate[i].leagueId} className="px-3 py-1">
                        {cell.kind === 'spent' ? (
                          <Figure value={cell.spent} kind="money" />
                        ) : (
                          <Empty kind={cell.kind} />
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              ))}
            </table>
          )}

          <Unpaired teams={report.unpaired} />
        </>
      )}
    </ComparisonFrame>
  )
}

/** Il nome che il filo aveva in quell'annata: cambia di anno in anno, ed è metà
    del motivo per cui questa tabella si guarda. */
function Name({ cell }: { cell: SpendingCell }): JSX.Element {
  if (cell.kind === 'absent') return <Empty kind="absent" />
  return <span>{cell.teamName}</span>
}

/**
 * Le due assenze, che non sono la stessa cosa e non si disegnano uguali.
 *
 * `absent` porta un trattino, perché in quell'annata quella squadra non c'era.
 * `open` non porta niente: la squadra c'è, e un trattino direbbe il contrario —
 * a spiegare la colonna vuota è la sua intestazione, «ancora aperta». Per chi
 * non vede la colonna, `sr-only` dice quale delle due è.
 */
function Empty({ kind }: { kind: 'open' | 'absent' }): JSX.Element {
  return kind === 'absent' ? (
    <span className="text-fg-muted">
      —<span className="sr-only">non c’era</span>
    </span>
  ) : (
    <span className="sr-only">annata ancora aperta</span>
  )
}
