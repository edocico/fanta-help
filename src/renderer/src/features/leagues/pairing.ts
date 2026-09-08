import { canCarryFrom } from '@shared/domain'
import type { LeagueSeries } from '@shared/types'

/**
 * Cosa la schermata di appaiamento mostra, calcolato invece che disegnato.
 *
 * Sta qui e non dentro il componente per la ragione di `search.ts` e di
 * `objectives.ts`: è una derivazione su DTO che arrivano dall'IPC, quindi non
 * appartiene a `shared/domain.ts` — nessun servizio del main la chiama — ma è
 * pura, e pura vuol dire che Vitest la esercita senza montare niente. La regola
 * del guardrail è chi la chiama, non quanto è pura.
 *
 * **La distinzione che questo file esiste per fare.** Una squadra di un'annata
 * precedente che nessuno continua è, secondo la spec §6, un «filo di lunghezza
 * uno»: si è ritirata, e le sue annate passate restano nei confronti. Ma finché
 * una squadra di quest'annata è ancora senza antenata, quella stessa squadra
 * passata può ancora essere scelta — chiamarla «ritirata» sarebbe spacciare per
 * una decisione il fatto che nessuno ha deciso. Quindi le due liste sono
 * disgiunte e la stessa riga cade nell'una o nell'altra a seconda di
 * `unpaired`: `retiring` quando non resta niente da decidere, `undecided`
 * finché resta. Nessun campo nuovo nel database, e nessun giudizio inventato.
 */

export type PairingTeam = {
  id: number
  name: string
  color: string | null
  /** L'antenata scelta, o null: nessuno ha ancora deciso. */
  carriedFromTeamId: number | null
}

export type PairingAnnata = {
  leagueId: number
  seasonId: string
  seasonLabel: string
  teams: readonly PairingTeam[]
}

/** Una squadra di un'annata precedente, con l'annata da cui viene. */
export type Ancestor = {
  teamId: number
  name: string
  color: string | null
  seasonLabel: string
}

export type Candidate = Ancestor & {
  /**
   * Il nome della squadra che la porta già, o null se è libera. Invariante 20:
   * una squadra è antenata di al più una squadra — ma il conto qui si fa solo
   * su questa annata e sulle precedenti già caricate (`earlier`), non su tutte
   * le annate della lega: un'antenata già presa da una squadra di un'annata
   * **successiva** può comparire libera. È cortesia, non la regola — il
   * servizio rifiuta comunque con `CARRY_ANCESTOR_TAKEN`.
   */
  takenBy: string | null
}

export type PairingRow = {
  team: PairingTeam
  /** Risolta sull'elenco delle annate precedenti caricate, o null. */
  ancestor: Ancestor | null
}

export type PairingScreen = {
  rows: PairingRow[]
  /** Tutte le squadre delle annate precedenti, dalla più recente. */
  candidates: Candidate[]
  /** Chi nessuno continua, quando non resta niente da decidere. */
  retiring: Ancestor[]
  /** Gli stessi, finché una squadra di quest'annata è senza antenata. */
  undecided: Ancestor[]
  unpaired: number
}

/**
 * `earlier` deve contenere **ogni** annata precedente della lega già caricata,
 * non solo quelle che interessano: `takenBy` e `retiring` si calcolano per
 * differenza, e un'annata mancante farebbe apparire libera un'antenata che non
 * lo è. Il componente chiama questa funzione solo quando tutte le query sono
 * riuscite.
 */
export function pairingScreen(
  current: PairingAnnata,
  earlier: readonly PairingAnnata[],
): PairingScreen {
  // Dalla più recente: nel caso normale l'antenata è quella dell'anno scorso, e
  // un elenco che si apre sul 2023-24 mette la scelta comune in fondo.
  const past = [...earlier].sort((a, b) => b.seasonId.localeCompare(a.seasonId))

  const ancestors = new Map<number, Ancestor>()
  for (const annata of past) {
    for (const team of annata.teams) {
      ancestors.set(team.id, {
        teamId: team.id,
        name: team.name,
        color: team.color,
        seasonLabel: annata.seasonLabel,
      })
    }
  }

  // Chi porta chi, su tutte le annate: una squadra del 2024-25 già continuata
  // nel 2025-26 non è libera nemmeno per il 2026-27.
  const claimedBy = new Map<number, string>()
  for (const annata of [current, ...past]) {
    for (const team of annata.teams) {
      if (team.carriedFromTeamId !== null) claimedBy.set(team.carriedFromTeamId, team.name)
    }
  }

  const rows: PairingRow[] = current.teams.map((team) => ({
    team,
    ancestor:
      team.carriedFromTeamId === null ? null : (ancestors.get(team.carriedFromTeamId) ?? null),
  }))

  // Sul campo, non sulla riga risolta: un id che questa schermata non riesce a
  // risolvere è un caricamento incompleto, non una squadra su cui nessuno ha
  // deciso — e contarlo fra i non appaiati ribalterebbe `retiring`/`undecided`
  // per l'intera schermata.
  const unpaired = current.teams.filter((t) => t.carriedFromTeamId === null).length

  const unclaimed = [...ancestors.values()].filter((a) => !claimedBy.has(a.teamId))

  return {
    rows,
    candidates: [...ancestors.values()].map((a) => ({
      ...a,
      takenBy: claimedBy.get(a.teamId) ?? null,
    })),
    retiring: unpaired === 0 ? unclaimed : [],
    undecided: unpaired === 0 ? [] : unclaimed,
    unpaired,
  }
}

/** La serie a cui un'annata appartiene, o null se quella lega vive un anno solo. */
export function seriesOf(list: readonly LeagueSeries[], leagueId: number): LeagueSeries | null {
  return list.find((s) => s.annate.some((a) => a.leagueId === leagueId)) ?? null
}

/**
 * Le annate da cui questa può ereditare, filtrate con la **stessa** funzione che
 * il servizio userà per rifiutare: `canCarryFrom`. Due prove di «precedente»
 * scritte separatamente sono la premessa del difetto che il CLAUDE.md racconta
 * su `trim` contro `normalizeName` — qui l'interfaccia offrirebbe una scelta che
 * il servizio poi respinge.
 *
 * Generica sulla forma dell'annata perché due chiamanti ne vogliono due pezzi
 * diversi: la scheda della lega conta e basta, la schermata di appaiamento ha
 * bisogno anche di `seasonLabel`.
 */
export function earlierAnnate<A extends { leagueId: number; seasonId: string }>(
  series: { id: number; annate: readonly A[] } | null,
  league: { id: number; seasonId: string },
): A[] {
  if (series === null) return []
  return series.annate.filter(
    (a) =>
      canCarryFrom(
        { leagueId: league.id, seriesId: series.id, seasonId: league.seasonId },
        { leagueId: a.leagueId, seriesId: series.id, seasonId: a.seasonId },
      ).ok,
  )
}
