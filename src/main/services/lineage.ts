import { eq } from 'drizzle-orm'
import type { Input } from '@shared/contracts'
import { canCarryFrom, type CarryCheck } from '@shared/domain'
import { raise } from '@shared/errors'
import type { LeagueDetail } from '@shared/types'
import type { Db } from '../db/client'
import { fantaTeam, league, teamLineage } from '../db/schema'
import { readLeague } from './league'

/**
 * The thread between a team and the team it carries on from, one season back —
 * `team_lineage`, invariants 19 and 20.
 *
 * **This is the file that has to work on a `closed` league.** Invariant 13 says
 * that in `closed` nothing writes `purchase`, `fanta_team` or `league_slot`, and
 * the user asked to be able to pair teams *after* the auction is over. Nothing
 * here touches any of the three — not even `league.updated_at`, which would only
 * reshuffle the home for a gesture that changed no league of its own.
 *
 * Invariant 19 — the ancestor belongs to an earlier season of the same league —
 * is the one thing the schema cannot express: SQLite takes no subquery in a
 * CHECK. So it is split in two. The judgement is `canCarryFrom` in domain.ts,
 * pure and covered by Vitest; the two reads that feed it are here, inside the
 * transaction, and are covered by `/prova-servizio`. This file decides *when* to
 * ask, never what the answer is.
 */

/** Anything that can read: the database, or a transaction inside it. */
type Reader = Pick<Db, 'select'>

/** One season of one league, which is what `canCarryFrom` compares. */
type Annata = { leagueId: number; seriesId: number | null; seasonId: string }

type CarryRefusal = Extract<CarryCheck, { ok: false }>['reason']

/**
 * One code per reason, spelled out.
 *
 * A switch rather than a lookup table so the compiler proves it exhaustive: a
 * fifth reason added to domain.ts stops compiling here instead of falling
 * through to a generic refusal nobody would notice. No `default`: a catch-all
 * branch is exactly what would swallow that fifth reason silently, which is
 * the failure mode exhaustiveness exists to rule out.
 *
 * Each case says `return raise(...)` rather than a bare call: `raise` returns
 * `never`, which is enough for TypeScript to see the switch has no fallthrough
 * — but ESLint's `no-fallthrough` does no type analysis, only sees that the
 * last statement in a case is a call and not a `break`/`return`/`throw`, and
 * flags all four. A `return` on a call already typed `never` costs nothing at
 * runtime and satisfies both readers.
 */
function refuseCarry(reason: CarryRefusal): never {
  switch (reason) {
    case 'same-league':
      return raise('CARRY_SAME_LEAGUE')
    case 'no-series':
      return raise('CARRY_NO_SERIES')
    case 'other-series':
      return raise('CARRY_OTHER_SERIES')
    case 'not-earlier':
      return raise('CARRY_NOT_EARLIER')
  }
}

/**
 * A team with the season it plays in and the league that season belongs to.
 *
 * Read inside the transaction, never before it: `ipcMain.handle` does not
 * serialise invokes, and a `series_id` read outside the transaction that
 * protects it describes the past — another window detaching the season between
 * the read and the write would leave a thread that invariant 19 forbids.
 */
function annataOfTeam(
  on: Reader,
  teamId: number,
): { id: number; name: string; annata: Annata } | null {
  const row = on
    .select({
      id: fantaTeam.id,
      name: fantaTeam.name,
      leagueId: league.id,
      seriesId: league.seriesId,
      seasonId: league.seasonId,
    })
    .from(fantaTeam)
    .innerJoin(league, eq(fantaTeam.leagueId, league.id))
    .where(eq(fantaTeam.id, teamId))
    .get()
  if (!row) return null

  return {
    id: row.id,
    name: row.name,
    annata: { leagueId: row.leagueId, seriesId: row.seriesId, seasonId: row.seasonId },
  }
}

/**
 * Pairs a team with the one it carries on from.
 *
 * Repeating it on a team that already has an ancestor rewrites the thread rather
 * than refusing — `team_id` is the primary key of `team_lineage`, and document 2
 * calls the pairing screen "rifattibile". Repeating it with the *same* ancestor
 * is the same write twice and stays a success, which is what a double click is.
 */
export function pairTeam(input: Input<'team.pair'>, db: Db): LeagueDetail {
  return db.transaction((tx) => {
    const team = annataOfTeam(tx, input.teamId)
    if (!team) raise('TEAM_MISSING')
    const ancestor = annataOfTeam(tx, input.carriedFromTeamId)
    if (!ancestor) raise('TEAM_MISSING')

    // A team pointed at itself is caught here too, as `same-league`: the two
    // sides then share a league row, which is exactly what that reason means.
    const check = canCarryFrom(team.annata, ancestor.annata)
    if (!check.ok) refuseCarry(check.reason)

    // Invariant 20 from the other side — `idx_lineage_ancestor` — refused by
    // name and not left to the index. A UNIQUE constraint raised from inside a
    // transaction reaches the renderer as UNKNOWN, and "Qualcosa non ha
    // funzionato" is the one answer that does not say which team took it.
    const taken = tx
      .select({ teamId: teamLineage.teamId, name: fantaTeam.name })
      .from(teamLineage)
      .innerJoin(fantaTeam, eq(fantaTeam.id, teamLineage.teamId))
      .where(eq(teamLineage.carriedFromTeamId, input.carriedFromTeamId))
      .get()
    if (taken && taken.teamId !== input.teamId) raise('CARRY_ANCESTOR_TAKEN', { name: taken.name })

    const now = Date.now()
    tx.insert(teamLineage)
      .values({ teamId: input.teamId, carriedFromTeamId: input.carriedFromTeamId, createdAt: now })
      // The target is the primary key, which is a full unique index: a partial
      // one would not satisfy ON CONFLICT at all — measured, and the reason the
      // indexes of this phase are bare (spec §4).
      .onConflictDoUpdate({
        target: teamLineage.teamId,
        set: { carriedFromTeamId: input.carriedFromTeamId, createdAt: now },
      })
      .run()

    return readLeague(tx, team.annata.leagueId)!
  })
}

/**
 * Undoes a pairing.
 *
 * A team with no ancestor is not a refusal: the gesture asks for a state, and
 * that state is already the one it is in. Refusing would make the button on an
 * unpaired row an error message instead of a no-op.
 */
export function unpairTeam(input: Input<'team.unpair'>, db: Db): LeagueDetail {
  return db.transaction((tx) => {
    const team = tx
      .select({ id: fantaTeam.id, leagueId: fantaTeam.leagueId })
      .from(fantaTeam)
      .where(eq(fantaTeam.id, input.teamId))
      .get()
    if (!team) raise('TEAM_MISSING')

    tx.delete(teamLineage).where(eq(teamLineage.teamId, input.teamId)).run()

    return readLeague(tx, team.leagueId)!
  })
}
