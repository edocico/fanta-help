import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useUpdateStatus } from '@/features/settings/useUpdateStatus'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { call } from '@/lib/ipc'
import { useDense, useOpenLeagueId, useRepairPhases } from '@/lib/league'
import Reference from '@/components/Reference'
import { useLeagueStore } from '@/stores/league'
import type { LeagueSummary } from '@shared/types'

/**
 * The frame of document 2 §3: "barra laterale stretta a sinistra con le sezioni
 * della lega attiva, selettore lega in alto".
 *
 * The sections that are not built yet are listed and inert rather than hidden.
 * The map of views is the shape of the app, and a sidebar that grows an entry per
 * task would make each one look like a new idea instead of a room that was
 * always there. They say what they are, the way the download half of the
 * onboarding does.
 *
 * "Durante l'asta la barra si ritrae e la vista occupa tutto", §3, is the one
 * behaviour of this file that is conditional. It retracts to a rail rather than
 * disappearing — that is what the sentence says, and a bar that vanished would
 * leave the auction with no way out of itself on the one evening nobody has time
 * to look for one.
 *
 * The condition is the *state* of the league and not only the route: the same
 * URL shows "Apri l'asta" before it starts and the board afterwards, and
 * retracting for the first would hide the navigation from a screen with a single
 * button on it. The status is read off `league.list`, which is already loaded
 * here — no second call, and it is marked stale by every auction mutation.
 */

type Section = { path: string; label: string; ready: boolean }

const SECTIONS: Section[] = [
  { path: '', label: 'Squadre', ready: true },
  { path: 'obiettivi', label: 'Obiettivi', ready: true },
  { path: 'piani', label: 'Piani', ready: true },
  { path: 'asta', label: 'Asta', ready: true },
  { path: 'revisione', label: 'Revisione', ready: true },
  { path: 'resoconto', label: 'Resoconto', ready: true },
]

export default function AppShell(): JSX.Element {
  const leagues = useQuery({ queryKey: ['league.list'], queryFn: () => call('league.list') })
  const activeLeagueId = useLeagueStore((s) => s.activeLeagueId)
  const setActive = useLeagueStore((s) => s.setActiveLeague)

  /**
   * With no league in the route and none chosen yet, the active one is the first
   * in the list — which `league.list` orders by last touched, so it is the league
   * being prepared. Without this the selector would *show* that league (a select
   * with no matching value falls back to its first option) while the sections
   * under it stayed empty, which is a picker disagreeing with itself.
   */
  useEffect(() => {
    const first = leagues.data?.[0]
    if (activeLeagueId === null && first) setActive(first.id)
  }, [leagues.data, activeLeagueId, setActive])

  const openId = useOpenLeagueId()
  const running = useDense()

  return (
    <div className="flex h-screen bg-surface text-fg">
      {running ? (
        <nav className="flex w-10 shrink-0 flex-col items-center border-r border-line bg-surface-panel py-3">
          <NavLink
            to={`/lega/${openId}`}
            className="rounded-md border border-line px-2 py-1 text-base leading-none text-fg-muted hover:text-fg"
            aria-label="torna all’annata"
          >
            ←
          </NavLink>
        </nav>
      ) : (
        <nav className="flex w-52 shrink-0 flex-col gap-1 border-r border-line bg-surface-panel p-3">
          <LeaguePicker leagues={leagues.data ?? []} />
          <LeagueSections />
          <hr className="my-2 border-line" />
          <Entry to="/giocatori" label="Giocatori" />
          <SettingsEntry />
        </nav>
      )}

      <main className="min-w-0 flex-1 overflow-auto">
        <Outlet />
      </main>

      {/* `?` from document 2 §6, which says "ovunque" — so it hangs off the frame
          and not off any one view. */}
      <Reference />
    </div>
  )
}


/**
 * Two words on purpose, and the split is the vocabulary of the phase.
 *
 * The list holds *annate* — one row per `league`, drawn as
 * «Fanta fotta · 2026-27» — so the picker and its placeholder say
 * «annata». The `+` beside it opens the wizard, which creates a *lega*:
 * that gesture keeps the container word.
 */
function LeaguePicker({ leagues }: { leagues: LeagueSummary[] }): JSX.Element {
  const navigate = useNavigate()
  const setActive = useLeagueStore((s) => s.setActiveLeague)
  const openId = useOpenLeagueId()

  return (
    <div className="flex items-center gap-1">
      <select
        className="min-w-0 flex-1 truncate rounded-md border border-line bg-surface px-2 py-1.5 text-base"
        value={openId ?? ''}
        disabled={leagues.length === 0}
        onChange={(e) => {
          const id = Number(e.target.value)
          setActive(id)
          navigate(`/lega/${id}`)
        }}
        aria-label="annata attiva"
      >
        {leagues.length === 0 && <option value="">nessuna annata</option>}
        {/* Nome e annata, sempre. Dalla fase multi-annata due righe di
            `league.list` possono avere lo stesso nome — sono due anni della
            stessa lega — e senza l'anno il menu offrirebbe due voci identiche.
            `seasonId` e non `seasonLabel`: la barra è larga `w-52` e il `select`
            tronca, quindi «Serie A 2026/27» si mangerebbe il nome. */}
        {leagues.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name} · {l.seasonId}
          </option>
        ))}
      </select>

      <NavLink
        to="/lega/nuova"
        className="rounded-md border border-line px-2 py-1.5 text-base leading-none text-fg-muted hover:text-fg"
        aria-label="Nuova lega"
      >
        +
      </NavLink>
    </div>
  )
}

function LeagueSections(): JSX.Element {
  const openId = useOpenLeagueId()

  /**
   * The repair is not a fixed section: it appears once the season has a window,
   * in every phase, and it stays after the repair is over.
   *
   * In `done` too, where there is nothing left to do, and after gesture 10: the
   * screen is where the releases made are listed together, and its strip says
   * where the season stands and where to go. An entry that vanished the moment
   * the work was finished would take that record away with the gesture.
   *
   * From the list already in cache, the same one that decides whether the bar
   * retracts.
   */
  const repairPhases = useRepairPhases()
  const inRepair = openId !== null && repairPhases.has(openId)

  if (openId === null) {
    return (
      <p className="px-2 py-3 text-base text-fg-muted">
        Crea una lega per preparare l’asta.
      </p>
    )
  }

  return (
    <>
      {SECTIONS.map((section) =>
        section.ready ? (
          <Entry
            key={section.label}
            to={`/lega/${openId}${section.path ? `/${section.path}` : ''}`}
            label={section.label}
            end
          />
        ) : (
          <span
            key={section.label}
            className="px-2 py-1.5 text-base text-fg-disabled"
            aria-disabled="true"
          >
            {section.label}
            {/* La ragione, non il tooltip nativo che il §15 vieta: `aria-disabled`
                dice che e' spenta e non perche'. Uno `sr-only` la dice a chi non
                vede il colore attenuato, che e' l'unico altro segnale. */}
            <span className="sr-only"> — non ancora disponibile</span>
          </span>
        ),
      )}
      {inRepair && <Entry to={`/lega/${openId}/riparazione`} label="Riparazione" end />}
    </>
  )
}

/**
 * Impostazioni, e il pallino del documento 2 §4.12.
 *
 * «Quando c'è un aggiornamento pronto, nella barra laterale compare un pallino
 * accanto a Impostazioni. Nient'altro: niente banner in cima, niente finestra
 * che si apre da sola, niente puntino rosso lampeggiante.» Quindi il pallino
 * compare al solo stato `ready` — non a `available`, che è una notizia e non
 * una cosa da fare: scaricare lo decide chi legge, e un segnale che si accende
 * appena esiste una versione nuova interrompe per una cosa su cui non c'è
 * niente da premere.
 *
 * Il colore è `bg-fg`, cioè nessun colore. Il §2 del documento 7 chiude i
 * significati cromatici a due e il §15 riserva l'ambra al denaro; il verde-acqua
 * di `TargetedDot` significa già «è un tuo obiettivo» e prestarlo qui gli darebbe
 * due sensi; e il rosso lampeggiante lo vieta il §4.12 parola per parola.
 *
 * Lo spazio in testa allo `sr-only` non è una svista rimasta: senza, il nome
 * accessibile esce «Impostazioni— un aggiornamento è pronto», perché il calcolo
 * concatena i nodi di testo dei discendenti in linea senza separatori e il
 * pallino in mezzo è vuoto. I tre `sr-only` che si appendono a un testo in
 * questa repo cominciano tutti con uno spazio, e uno sta in questo file.
 *
 * Non `aria-hidden`, al contrario di `TargetedDot`: là il pallino ripete una
 * colonna che la riga porta già scritta, qui è l'unico segnale che esista.
 */
function SettingsEntry(): JSX.Element {
  const status = useUpdateStatus()

  return (
    <NavLink
      to="/impostazioni"
      className={({ isActive }) =>
        `flex items-center gap-1.5 rounded-md px-2 py-1.5 text-base ${
          isActive ? 'bg-surface-raised text-fg' : 'text-fg-muted hover:text-fg'
        }`
      }
    >
      Impostazioni
      {status.state === 'ready' && (
        <>
          <span className="inline-block size-1.5 shrink-0 rounded-full bg-fg" />
          <span className="sr-only"> — un aggiornamento è pronto</span>
        </>
      )}
    </NavLink>
  )
}

function Entry({ to, label, end }: { to: string; label: string; end?: boolean }): JSX.Element {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `rounded-md px-2 py-1.5 text-base ${
          isActive ? 'bg-surface-raised text-fg' : 'text-fg-muted hover:text-fg'
        }`
      }
    >
      {label}
    </NavLink>
  )
}
