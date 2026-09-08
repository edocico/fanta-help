import { useEffect, useState } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { call, IpcError } from '@/lib/ipc'
import { useLeagueStore } from '@/stores/league'
import { errorMessages, notices } from '@shared/errors'
import type { LeagueDetail } from '@shared/types'
import {
  earlierAnnate,
  pairingScreen,
  seriesOf,
  type Candidate,
  type PairingAnnata,
  type PairingRow,
} from './pairing'

/**
 * «Appaia le squadre»: la schermata separata e facoltativa della spec §6.
 *
 * **Non riusa `TeamRows`**, ed è una scelta, non una dimenticanza. Quel
 * componente serve già due montaggi — il wizard in memoria e la scheda della
 * lega via IPC — e un componente riusato porta con sé le sue *regole*, non solo
 * il suo aspetto: `locked` e `frozen` derivati da `league.status`, e
 * `team.create` / `team.reorder` che passano `leagueId`. Qui non si modificano
 * squadre e serve che funzioni proprio dove `frozen` è vero, perché l'utente ha
 * chiesto di poter appaiare **anche ad asta finita**: l'invariante 13 nomina tre
 * tabelle e `team_lineage` non è fra loro. Un `TeamRows` con un terzo montaggio
 * avrebbe spento i controlli su una lega `closed` con il typecheck verde.
 *
 * **Non è nella barra laterale.** Le sezioni di `AppShell` sono le stanze che
 * ogni lega ha; questa esiste solo per un'annata che ne ha una alle spalle, e
 * una voce spenta per tutte le altre prometterebbe una stanza che per la
 * maggior parte delle leghe non c'è. Il varco è nella scheda della lega, dove
 * la condizione si può leggere.
 */
export default function PairingView(): JSX.Element {
  const params = useParams()
  const id = window.Number(params.id)
  const setActive = useLeagueStore((s) => s.setActiveLeague)

  const league = useQuery({
    queryKey: ['league.get', id],
    queryFn: () => call('league.get', { id }),
    enabled: Number.isInteger(id),
  })

  useEffect(() => {
    if (Number.isInteger(id)) setActive(id)
  }, [id, setActive])

  if (league.isPending) return <Frame>{null}</Frame>

  if (league.isError) {
    return (
      <Frame>
        <p className="text-base text-blocking">
          {league.error instanceof IpcError ? league.error.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </Frame>
    )
  }

  if (league.data === null) {
    return (
      <Frame>
        <p className="text-base text-fg-muted">{errorMessages.LEAGUE_MISSING()}</p>
      </Frame>
    )
  }

  return <Loaded league={league.data} />
}

function Loaded({ league }: { league: LeagueDetail }): JSX.Element {
  const queryClient = useQueryClient()
  const series = useQuery({ queryKey: ['series.list'], queryFn: () => call('series.list') })

  const earlier = earlierAnnate(seriesOf(series.data ?? [], league.id), league)

  // Una query per annata precedente, sulla **stessa** chiave che la scheda della
  // lega usa: aprire un'annata dopo averla vista qui non ricarica niente.
  const details = useQueries({
    queries: earlier.map((annata) => ({
      queryKey: ['league.get', annata.leagueId],
      queryFn: () => call('league.get', { id: annata.leagueId }),
    })),
  })

  const [refusal, setRefusal] = useState<string | null>(null)

  /**
   * Rimonta l'elenco dopo un rifiuto, come fa `LeagueView` con le righe squadra
   * — e qui c'è una ragione in più, che riguarda i `<select>`. Il valore di ogni
   * campo viene dalla cache, quindi un rifiuto normalmente lo riporta al posto
   * suo alla prima resa. Ma due rifiuti identici di fila non cambiano lo stato,
   * React salta la resa, e il DOM resta a mostrare l'opzione che il servizio ha
   * appena respinto — con l'errore stampato sopra.
   */
  const [resync, setResync] = useState(0)

  async function run(work: () => Promise<LeagueDetail>): Promise<void> {
    setRefusal(null)
    try {
      const next = await work()
      // Le mutazioni rispondono con l'annata intera: si scrive la cache invece
      // di invalidarla, così l'elenco non sfarfalla fra risposta e refetch.
      queryClient.setQueryData(['league.get', next.id], next)
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setResync((n) => n + 1)
    }
  }

  const header = (
    <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h1 className="font-display text-heading font-medium">Appaia le squadre</h1>
      <span className="text-base text-fg-muted">
        {league.name} · {league.seasonLabel}
      </span>
      <Link
        to={`/lega/${league.id}`}
        className="ml-auto text-base text-fg-muted underline underline-offset-2 hover:text-fg"
      >
        Torna all’annata
      </Link>
    </header>
  )

  if (series.isPending || details.some((d) => d.isPending)) return <Frame>{header}</Frame>

  if (series.isError || details.some((d) => d.isError)) {
    return (
      <Frame>
        {header}
        <p className="mt-4 text-base text-blocking">{errorMessages.IPC_UNAVAILABLE()}</p>
      </Frame>
    )
  }

  if (earlier.length === 0) {
    return (
      <Frame>
        {header}
        <p className="mt-6 text-base text-fg-muted">{notices.PAIRING_FIRST_YEAR()}</p>
      </Frame>
    )
  }

  // Un'annata cancellata mentre la schermata era aperta risponde null: si toglie
  // dall'elenco invece di far cadere la resa. Le sue squadre spariscono dalle
  // candidate, che è quello che è successo davvero.
  const loaded = details
    .map((d) => d.data)
    .filter((d): d is LeagueDetail => d !== null && d !== undefined)
    .map(toAnnata)

  const screen = pairingScreen(toAnnata(league), loaded)

  return (
    <Frame>
      {header}

      <p className="mt-2 max-w-prose text-base text-fg-muted">
        Per ogni squadra scegli l’antenata: la stessa squadra in un’annata precedente. Si rifà
        quando vuoi, anche ad asta finita.
      </p>

      {refusal && <p className="mt-4 text-base text-blocking">{refusal}</p>}

      <section className="mt-8">
        <h2 className="text-title font-medium">Squadre di quest’annata</h2>
        <p className="mt-1 text-base text-fg-muted">
          {notices.PAIRING_UNPAIRED({ n: screen.unpaired })}
        </p>

        <ul key={resync} className="mt-3 divide-y divide-line border-y border-line">
          {screen.rows.map((row) => (
            <Row
              key={row.team.id}
              row={row}
              candidates={screen.candidates}
              onPick={(carriedFromTeamId) =>
                void run(() =>
                  carriedFromTeamId === null
                    ? call('team.unpair', { teamId: row.team.id })
                    : call('team.pair', { teamId: row.team.id, carriedFromTeamId }),
                )
              }
            />
          ))}
        </ul>
      </section>

      {/* Le due sezioni sono disgiunte per costruzione — vedi `pairingScreen` —
          e sono la distinzione che la spec §6 chiede: una squadra che si ritira
          è un filo finito, una su cui nessuno ha deciso è lavoro che manca. */}
      {screen.retiring.length > 0 && (
        <section className="mt-10">
          <h2 className="text-title font-medium">Squadre che si ritirano</h2>
          <p className="mt-1 text-base text-fg-muted">
            {notices.PAIRING_RETIRING({ n: screen.retiring.length })}
          </p>
          <PastList teams={screen.retiring} />
        </section>
      )}

      {screen.undecided.length > 0 && (
        <section className="mt-10">
          <h2 className="text-title font-medium">Squadre in attesa di una decisione</h2>
          <p className="mt-1 text-base text-fg-muted">
            {notices.PAIRING_UNDECIDED({ n: screen.undecided.length })}
          </p>
          <PastList teams={screen.undecided} />
        </section>
      )}
    </Frame>
  )
}

/**
 * Una riga: la squadra, il selettore dell'antenata, e lo stato in chiaro.
 *
 * Lo stato è scritto oltre che disegnato. Il pallino pieno contro il pallino
 * vuoto è l'unico segnale visivo, e il documento 7 chiude i significati
 * cromatici a due — l'ambra al denaro, il verde-acqua agli obiettivi — quindi
 * qui non c'è colore da prendere in prestito, e un pallino solo direbbe
 * qualcosa a chi lo vede e niente a tutti gli altri.
 */
function Row({
  row,
  candidates,
  onPick,
}: {
  row: PairingRow
  candidates: readonly Candidate[]
  onPick: (carriedFromTeamId: number | null) => void
}): JSX.Element {
  const chosen = row.team.carriedFromTeamId

  return (
    <li className="flex h-10 items-center gap-3 px-2">
      <span
        className="size-3 shrink-0 rounded-sm border border-line"
        style={{ backgroundColor: row.team.color ?? 'transparent' }}
        aria-hidden="true"
      />
      {/* `min-w-0` sul contenitore flex, o `truncate` non tronca: dentro una
          catena di elementi flex nessuno costringe la larghezza e il nome tiene
          la sua misura intrinseca, spingendo il selettore fuori dalla riga. */}
      <span className="w-44 min-w-0 truncate">{row.team.name}</span>

      <select
        className="min-w-0 flex-1 truncate rounded-md border border-line bg-surface px-2 py-1 text-base"
        value={chosen ?? ''}
        aria-label={`Antenata di ${row.team.name}`}
        onChange={(e) => onPick(e.target.value === '' ? null : window.Number(e.target.value))}
      >
        <option value="">— da decidere —</option>
        {candidates.map((c) => {
          // Cortesia, non la regola: il servizio rifiuta comunque con
          // CARRY_ANCESTOR_TAKEN. La sua è ancora scegliibile, o cambiare idea
          // su un'altra riga passerebbe da un'opzione spenta.
          const taken = c.takenBy !== null && c.teamId !== chosen
          return (
            <option key={c.teamId} value={c.teamId} disabled={taken}>
              {c.name} · {c.seasonLabel}
              {taken ? ` — già continuata da ${c.takenBy}` : ''}
            </option>
          )
        })}
      </select>

      <span className="flex w-32 shrink-0 items-center justify-end gap-1.5 text-base text-fg-muted">
        <span
          className={`size-1.5 rounded-full ${chosen === null ? 'border border-fg-muted' : 'bg-fg-muted'}`}
          aria-hidden="true"
        />
        {chosen === null ? 'da decidere' : 'appaiata'}
      </span>
    </li>
  )
}

function PastList({ teams }: { teams: readonly { teamId: number; name: string; color: string | null; seasonLabel: string }[] }): JSX.Element {
  return (
    <ul className="mt-3 divide-y divide-line border-y border-line">
      {teams.map((team) => (
        <li key={team.teamId} className="flex h-9 items-center gap-3 px-2">
          <span
            className="size-3 shrink-0 rounded-sm border border-line"
            style={{ backgroundColor: team.color ?? 'transparent' }}
            aria-hidden="true"
          />
          <span className="w-44 min-w-0 truncate">{team.name}</span>
          <span className="text-base text-fg-muted">{team.seasonLabel}</span>
        </li>
      ))}
    </ul>
  )
}

/** Da DTO dell'IPC alla forma stretta che la derivazione pura vuole. */
function toAnnata(league: LeagueDetail): PairingAnnata {
  return {
    leagueId: league.id,
    seasonId: league.seasonId,
    seasonLabel: league.seasonLabel,
    teams: league.teams.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      carriedFromTeamId: t.carriedFromTeamId,
    })),
  }
}

function Frame({ children }: { children: React.ReactNode }): JSX.Element {
  return <div className="mx-auto max-w-4xl px-6 py-8">{children}</div>
}
