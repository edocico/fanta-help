import { and, eq, isNotNull, sql } from 'drizzle-orm'
import type { Input, Output } from '@shared/contracts'
import type { Db } from '../db/client'
import { fantaTeam, league, player, purchase } from '../db/schema'

/**
 * Who dropped off a season's list, grouped by league and by team.
 *
 * One query plus an in-memory grouping: the rows are at most as many as that
 * season's rosters, a few hundred at most, and three nested SQL `group by`s
 * would cost more than they earn.
 *
 * The filter on the season sits on the **player**, not on the league, and
 * that is this file's trap: `identity_key` is `fc-<sourceId>` and is the same
 * in every season, so a query that does not filter by season latches onto the
 * wrong year as soon as two listones are installed. Here it goes through
 * `player.season_id`, the real column.
 */
export function affectedByDelisting(
  input: Input<'dataset.affected'>,
  db: Db,
): Output<'dataset.affected'> {
  const total = db
    .select({ n: sql<number>`count(*)` })
    .from(player)
    .where(and(eq(player.seasonId, input.seasonId), isNotNull(player.delistedAt)))
    .get()

  const rows = db
    .select({
      leagueId: league.id,
      leagueName: league.name,
      status: league.status,
      teamId: fantaTeam.id,
      teamName: fantaTeam.name,
      teamOrder: fantaTeam.orderIndex,
      playerId: player.id,
      name: player.name,
      price: purchase.price,
    })
    .from(purchase)
    .innerJoin(player, eq(purchase.playerId, player.id))
    .innerJoin(fantaTeam, eq(purchase.fantaTeamId, fantaTeam.id))
    .innerJoin(league, eq(purchase.leagueId, league.id))
    .where(and(eq(player.seasonId, input.seasonId), isNotNull(player.delistedAt)))
    .all()

  const leagues: Output<'dataset.affected'>['leagues'] = []
  for (const r of rows) {
    let l = leagues.find((x) => x.leagueId === r.leagueId)
    if (!l) {
      l = {
        leagueId: r.leagueId,
        leagueName: r.leagueName,
        status: r.status as Output<'dataset.affected'>['leagues'][number]['status'],
        teams: [],
      }
      leagues.push(l)
    }
    let t = l.teams.find((x) => x.teamId === r.teamId)
    if (!t) {
      t = { teamId: r.teamId, teamName: r.teamName, players: [] }
      l.teams.push(t)
    }
    t.players.push({ playerId: r.playerId, name: r.name, price: r.price })
  }

  // Team order is the league's own — `order_index`, the call order — not the
  // order the join happened to meet them in, which is purchase order and
  // means nothing to a reader.
  const order = new Map(rows.map((r) => [r.teamId, r.teamOrder]))
  for (const l of leagues) {
    l.teams.sort((a, b) => (order.get(a.teamId) ?? 0) - (order.get(b.teamId) ?? 0))
    for (const t of l.teams) {
      t.players.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    }
  }
  leagues.sort((a, b) => a.leagueId - b.leagueId)

  return { delisted: total?.n ?? 0, leagues }
}
