import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import Figure from '@/components/Figure'
import { call, IpcError } from '@/lib/ipc'
import { useLeagueStore } from '@/stores/league'
import { errorMessages, leagueYears } from '@shared/errors'
import type { RebuyLine } from '@shared/types'
import { AnnataHead, ComparisonFrame, TooFew, Unpaired } from './frame'
import { useSeriesOf } from './useSeriesOf'

/**
 * Confronto 2 della spec §7: i giocatori comprati in almeno due annate della
 * stessa lega, e chi li ha presi.
 *
 * A differenza della spesa per reparto, questa vista legge il **database** e non
 * gli snapshot, quindi l'annata in corso c'è. La sua colonna dice «in corso»,
 * perché una colonna che si riempie mentre la guardi non è una colonna finita.
 */
export default function RebuysView(): JSX.Element {
  const params = useParams()
  const id = window.Number(params.id)
  const setActive = useLeagueStore((s) => s.setActiveLeague)

  useEffect(() => {
    if (Number.isInteger(id)) setActive(id)
  }, [id, setActive])

  const { isPending: seriesPending, series } = useSeriesOf(id)
  const seriesId = series?.id ?? -1

  const data = useQuery({
    queryKey: ['series.rebuys', seriesId],
    queryFn: () => call('series.rebuys', { seriesId }),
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
      <ComparisonFrame
        name={series.name}
        subtitle="giocatori ricomprati"
        count={series.annate.length}
      >
        {null}
      </ComparisonFrame>
    )
  }

  if (data.isError) {
    return (
      <ComparisonFrame
        name={series.name}
        subtitle="giocatori ricomprati"
        count={series.annate.length}
      >
        <p className="text-base text-blocking">
          {data.error instanceof IpcError ? data.error.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </ComparisonFrame>
    )
  }

  const report = data.data

  return (
    <ComparisonFrame
      name={report.seriesName}
      subtitle="giocatori ricomprati"
      count={report.annate.length}
    >
      {report.annate.length < 2 ? (
        <TooFew count={report.annate.length} />
      ) : (
        <>
          {report.rows.length === 0 ? (
            <p className="text-base text-fg-muted">
              Nessun giocatore è stato comprato in più di un’annata. Il confronto
              si riempie da sé man mano che le aste si ripetono.
            </p>
          ) : (
            <table className="w-full border-collapse text-base">
              <thead>
                <tr className="border-b border-line">
                  <th scope="col" className="px-3 py-1 text-left align-bottom font-normal">
                    giocatore
                  </th>
                  {report.annate.map((a) => (
                    <AnnataHead key={a.leagueId} annata={a} openLabel="in corso" />
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <Row key={row.identityKey} row={row} columns={report.annate} />
                ))}
              </tbody>
            </table>
          )}

          <Unpaired teams={report.unpaired} />
        </>
      )}
    </ComparisonFrame>
  )
}

function Row({
  row,
  columns,
}: {
  row: RebuyLine
  columns: readonly { leagueId: number }[]
}): JSX.Element {
  /*
    «Stessa squadra» vuol dire lo stesso **filo**, non lo stesso nome: una
    squadra che cambia nome fra un anno e l'altro resta la stessa, ed è
    precisamente il caso per cui l'appaiamento esiste. Un filo nullo — una
    squadra non appaiata — non fa mai «stessa squadra», perché nessuno ha ancora
    detto che lo sia.
  */
  const threads = new Set(row.cells.flatMap((c) => (c === null ? [] : [c.threadIndex])))
  const sameTeam = threads.size === 1 && !threads.has(null)

  return (
    <tr className="border-b border-line">
      <th scope="row" className="px-3 py-1 text-left font-normal">
        <span className="block">{row.name}</span>
        <span className="block text-micro text-fg-muted">
          in {leagueYears(row.annateCount)}
          {sameTeam && ' · stessa squadra'}
        </span>
      </th>
      {row.cells.map((cell, i) => (
        <td key={columns[i].leagueId} className="px-3 py-1">
          {cell === null ? (
            <span className="text-fg-muted">
              —<span className="sr-only">non l’ha preso nessuno</span>
            </span>
          ) : (
            <span className="flex items-baseline gap-2">
              <span className="w-4 shrink-0 text-fg-muted">{cell.slotRole}</span>
              <span className="min-w-0 flex-1 truncate">{cell.teamName}</span>
              <Figure value={cell.price} kind="money" className="w-10 shrink-0 text-right" />
            </span>
          )}
        </td>
      ))}
    </tr>
  )
}
