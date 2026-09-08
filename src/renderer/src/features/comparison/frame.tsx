import { leagueYears, unpairedTeams } from '@shared/errors'
import type { AnnataColumn, UnpairedTeam } from '@shared/types'

/**
 * Le parti che i due confronti della spec §7 hanno in comune — solo componenti:
 * il gancio `useSeriesOf` sta nel proprio file per la stessa ragione di
 * `useUpdateStatus` in `features/settings`, `react-refresh/only-export-components`.
 */
export function ComparisonFrame({
  name,
  subtitle,
  count,
  children,
}: {
  name: string
  subtitle: string
  count: number
  children: React.ReactNode
}): JSX.Element {
  return (
    <div className="flex h-full flex-col p-4">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="font-display text-heading font-medium">{name}</h1>
        <span className="text-base text-fg-muted">{subtitle}</span>
        <span className="text-base text-fg-muted">{leagueYears(count)}</span>
      </header>
      {/* La tabella scorre dentro il suo riquadro: con dieci squadre e quattro
          annate sfora in larghezza, e il corpo della pagina non deve scorrere
          di lato per lei. */}
      <div className="mt-4 min-h-0 flex-1 overflow-auto">{children}</div>
    </div>
  )
}

/**
 * L'intestazione di una colonna: la stagione, e da dove vengono le sue cifre.
 *
 * `openLabel` cambia fra le due viste apposta. Nella spesa per reparto
 * un'annata aperta **non ha cifre** — «ancora aperta» — mentre nei giocatori
 * ricomprati le ha, perché quella vista legge il database: «in corso», che dice
 * che la colonna è ancora incompleta senza promettere che sia vuota.
 */
export function AnnataHead({
  annata,
  openLabel,
}: {
  annata: AnnataColumn
  openLabel: string
}): JSX.Element {
  return (
    <th scope="col" className="px-3 py-1 text-left align-bottom font-normal">
      <span className="block text-base">{annata.seasonLabel}</span>
      <span className="block text-micro text-fg-muted">
        {annata.version === null ? openLabel : `versione ${annata.version}`}
      </span>
    </th>
  )
}

/**
 * Chi non compare, e perché — spec §6.
 *
 * Si stampa **sempre**, anche quando non manca nessuno: è la didascalia del
 * confronto e non un avviso, e un lettore che non la vede non sa se la tabella
 * è completa o se qualcuno è stato lasciato fuori in silenzio.
 */
export function Unpaired({ teams }: { teams: readonly UnpairedTeam[] }): JSX.Element {
  return (
    <p className="mt-4 border-t border-line pt-2 text-base text-fg-muted">
      {unpairedTeams(teams.map((t) => `${t.teamName} (${t.seasonLabel})`))}
    </p>
  )
}

/** Le due viste dicono la stessa cosa quando la lega non ne ha abbastanza. */
export function TooFew({ count }: { count: number }): JSX.Element {
  return (
    <p className="text-base text-fg-muted">
      Questa lega ha {leagueYears(count)}: il confronto comincia dalla seconda.
    </p>
  )
}
