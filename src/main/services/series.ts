import { randomUUID } from 'node:crypto'
import { and, count, eq, inArray, or, sql } from 'drizzle-orm'
import type { Input } from '@shared/contracts'
import { raise } from '@shared/errors'
import type { LeagueSeries, SeriesAnnata } from '@shared/types'
import type { Db } from '../db/client'
import { fantaTeam, league, leagueSeries, season, teamLineage } from '../db/schema'

/**
 * Multi-season leagues, phase 9.
 *
 * A `league` row is one *annata*; `league_series` is the container that holds
 * several of them. Nothing here renames anything: the design deliberately adds
 * rows instead of moving 414 lines of `leagueId` around, and the divergence
 * between the name in code and the word on screen is spelled out in §8 of the
 * spec and in the docblock of `LeagueSeries`.
 *
 * Two invariants live in this file and nowhere else.
 *
 * **18** — a league holds at most one annata per season. `idx_series_season`
 * enforces it, and that is exactly why `attachToSeries` checks it first: a
 * `UNIQUE constraint failed` raised from inside a transaction reaches the
 * renderer as `UNKNOWN`, after the interface has already said yes.
 *
 * **19** — a team's ancestor belongs to an *earlier annata of the same league*.
 * The pairing itself is written by `lineage.ts`, but two gestures here can make
 * that sentence false on rows that were written correctly: detaching an annata,
 * and deleting a container. Both dissolve what they would orphan, in the same
 * transaction, and report how many.
 *
 * **Invariant 13 does not apply.** It names three tables — `purchase`,
 * `fanta_team`, `league_slot` — and document 1 says it "non ne sottintende
 * altre". `league.series_id` is none of them, and the user asked for pairing to
 * work on a finished auction: a guard on `closed` here would forbid the very
 * case the phase exists for. It is the same reasoning §4 of the spec uses to put
 * the thread in a table of its own rather than in a column of `fanta_team`.
 */

/** Anything that can read: the database, or a transaction inside it. */
type Reader = Pick<Db, 'select'>

/** Anything that can read and write, which is what every mutation is handed. */
type Writer = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>

/* -------------------------------------------------------------- reading */

/**
 * The annate of these containers, keyed by container id.
 *
 * One query for all of them rather than one per container, the way
 * `listLeagues` does its counts: the home draws every league at once.
 */
function annateFor(on: Reader, seriesIds: readonly number[]): Map<number, SeriesAnnata[]> {
  const bySeries = new Map<number, SeriesAnnata[]>()
  if (seriesIds.length === 0) return bySeries

  const rows = on
    .select({
      seriesId: league.seriesId,
      leagueId: league.id,
      seasonId: league.seasonId,
      seasonLabel: season.label,
      status: league.status,
    })
    .from(league)
    .innerJoin(season, eq(league.seasonId, season.id))
    .where(inArray(league.seriesId, [...seriesIds]))
    // Chronology, not recency: see the docblock of `seriesSummary`.
    .orderBy(league.seasonId)
    .all()

  const counts = new Map<number, number>()
  if (rows.length > 0) {
    for (const row of on
      .select({ leagueId: fantaTeam.leagueId, n: count() })
      .from(fantaTeam)
      .where(
        inArray(
          fantaTeam.leagueId,
          rows.map((r) => r.leagueId),
        ),
      )
      .groupBy(fantaTeam.leagueId)
      .all()) {
      counts.set(row.leagueId, row.n)
    }
  }

  for (const row of rows) {
    // `series_id` is nullable in the column and never null in this result — the
    // `inArray` saw to that — but the type says otherwise and a cast would hide
    // the day somebody widens the query.
    if (row.seriesId === null) continue
    const list = bySeries.get(row.seriesId) ?? []
    list.push({
      leagueId: row.leagueId,
      seasonId: row.seasonId,
      seasonLabel: row.seasonLabel,
      status: row.status,
      teamCount: counts.get(row.leagueId) ?? 0,
    })
    bySeries.set(row.seriesId, list)
  }

  return bySeries
}

/** The container as every mutation here answers with it. */
function readSeries(on: Reader, id: number): LeagueSeries | null {
  const row = on.select().from(leagueSeries).where(eq(leagueSeries.id, id)).get()
  if (!row) return null

  return {
    id: row.id,
    uuid: row.uuid,
    name: row.name,
    annate: annateFor(on, [row.id]).get(row.id) ?? [],
    updatedAt: row.updatedAt,
  }
}

/** The home of the phase: every container, the one last touched first. */
export function listSeries(db: Db): LeagueSeries[] {
  const rows = db
    .select()
    .from(leagueSeries)
    .orderBy(sql`${leagueSeries.updatedAt} desc`)
    .all()

  const annate = annateFor(
    db,
    rows.map((r) => r.id),
  )

  return rows.map((r) => ({
    id: r.id,
    uuid: r.uuid,
    name: r.name,
    annate: annate.get(r.id) ?? [],
    updatedAt: r.updatedAt,
  }))
}

/* ------------------------------------------------------------ the threads */

/**
 * Every lineage row with one end — either end — among the teams of these annate.
 *
 * Read rather than deleted blindly, for two reasons. The count is what the
 * confirmation of §6 prints, and taking it from the driver's `changes` would
 * tie a sentence to how a driver counts rows. And a service that says *what* it
 * dissolved can be watched doing it in the harness, which is the only place
 * these two gestures can be watched at all.
 *
 * Both directions matter. A league leaving its container keeps no thread of its
 * own — `canCarryFrom` answers `no-series` for a season-less annata — and it may
 * not stay the *ancestor* of somebody else's team either, because that team's
 * check reads the ancestor's league too.
 */
function lineageOf(on: Reader, leagueIds: readonly number[]): number[] {
  if (leagueIds.length === 0) return []

  const teamIds = on
    .select({ id: fantaTeam.id })
    .from(fantaTeam)
    .where(inArray(fantaTeam.leagueId, [...leagueIds]))
    .all()
    .map((r) => r.id)
  if (teamIds.length === 0) return []

  return on
    .select({ teamId: teamLineage.teamId })
    .from(teamLineage)
    .where(
      or(inArray(teamLineage.teamId, teamIds), inArray(teamLineage.carriedFromTeamId, teamIds)),
    )
    .all()
    .map((r) => r.teamId)
}

/**
 * Dissolves those threads and says how many. Invariant 19, defended after the
 * fact rather than before it — this is the one direction from which that
 * sentence can be made false on rows nobody touched.
 *
 * Deleting by `team_id` alone is enough and is not a shortcut: `team_id` is the
 * primary key of `team_lineage`, so the list identifies exactly the rows read.
 */
function dissolveLineage(on: Writer, leagueIds: readonly number[]): number {
  const teamIds = lineageOf(on, leagueIds)
  if (teamIds.length === 0) return 0

  on.delete(teamLineage).where(inArray(teamLineage.teamId, teamIds)).run()
  return teamIds.length
}

/* -------------------------------------------------------------- writing */

/** Ids of the annate inside a container. */
function annataIdsOf(on: Reader, seriesId: number): number[] {
  return on
    .select({ id: league.id })
    .from(league)
    .where(eq(league.seriesId, seriesId))
    .all()
    .map((r) => r.id)
}

/**
 * Puts one annata inside one container, checking 18 and repairing 19.
 *
 * Shared by `createSeries({ adopt })` and `attachToSeries` so the two cannot
 * drift: on a container just created the season check is vacuous — there is
 * nothing in there to clash with — and keeping it makes the two paths one piece
 * of code instead of two that agree today.
 */
function link(on: Writer, series: { id: number; name: string }, leagueId: number, now: number): void {
  const target = on
    .select({ id: league.id, seriesId: league.seriesId, seasonId: league.seasonId })
    .from(league)
    .where(eq(league.id, leagueId))
    .get()
  if (!target) raise('LEAGUE_MISSING')

  // Already in place: not a refusal, and above all not a season clash with
  // itself — the check below would find this very row and refuse to attach an
  // annata to the container it is already in.
  if (target.seriesId === series.id) return

  // Invariant 18, before `idx_series_season` gets to it.
  const taken = on
    .select({ id: league.id })
    .from(league)
    .where(and(eq(league.seriesId, series.id), eq(league.seasonId, target.seasonId)))
    .get()
  if (taken) raise('SEASON_TAKEN_IN_SERIES', { seasonId: target.seasonId, name: series.name })

  const previous = target.seriesId
  if (previous !== null) {
    // Moving an annata from one league to another is a detach plus an attach,
    // and the detach half is the one that is easy to forget: the threads leaving
    // its teams belong to the *old* league, and leaving them would make
    // invariant 19 false on rows nobody edited.
    dissolveLineage(on, [target.id])
  }

  on.update(league).set({ seriesId: series.id, updatedAt: now }).where(eq(league.id, target.id)).run()

  if (previous !== null) dropIfEmpty(on, previous, now)
}

/**
 * Removes a container that has no annate left.
 *
 * A container with nothing inside is not a league, it is a row of the home that
 * says nothing — and the only way to reach one from the interface would be to
 * take the last annata out. `series.create` without `adopt` can still make one
 * on purpose, and that one stays: it was asked for.
 */
function dropIfEmpty(on: Writer, seriesId: number, now: number): boolean {
  const left = on
    .select({ n: count() })
    .from(league)
    .where(eq(league.seriesId, seriesId))
    .get()?.n ?? 0
  if (left > 0) {
    on.update(leagueSeries).set({ updatedAt: now }).where(eq(leagueSeries.id, seriesId)).run()
    return false
  }

  on.delete(leagueSeries).where(eq(leagueSeries.id, seriesId)).run()
  return true
}

/**
 * The container, and — with `adopt` — the annata that goes straight into it.
 *
 * One transaction, because it is one gesture: "this league becomes
 * multi-season". Two calls would leave, on the failure of the second, an empty
 * container on the home that nobody asked for.
 */
export function createSeries(input: Input<'series.create'>, db: Db): LeagueSeries {
  const now = Date.now()

  return db.transaction((tx) => {
    const created = tx
      .insert(leagueSeries)
      .values({ uuid: randomUUID(), name: input.name, createdAt: now, updatedAt: now })
      .returning({ id: leagueSeries.id })
      .get()

    if (input.adopt !== undefined) link(tx, { id: created.id, name: input.name }, input.adopt, now)

    return readSeries(tx, created.id)!
  })
}

export function renameSeries(input: Input<'series.rename'>, db: Db): LeagueSeries {
  return db.transaction((tx) => {
    const row = tx
      .select({ id: leagueSeries.id })
      .from(leagueSeries)
      .where(eq(leagueSeries.id, input.id))
      .get()
    if (!row) raise('SERIES_MISSING')

    tx.update(leagueSeries)
      .set({ name: input.name, updatedAt: Date.now() })
      .where(eq(leagueSeries.id, row.id))
      .run()

    return readSeries(tx, row.id)!
  })
}

/**
 * Removes the container and leaves the annate where they are.
 *
 * `league.series_id` is `ON DELETE set null`, so nothing of the user's data goes
 * anywhere — except the threads, which cannot survive: every annata comes out
 * league-less, and a league-less annata may carry nothing. They are read and
 * dissolved *before* the delete, because afterwards `series_id` is null and
 * there is no way left to name the annate that were in here.
 */
export function deleteSeries(input: Input<'series.delete'>, db: Db): void {
  const now = Date.now()

  db.transaction((tx) => {
    const row = tx
      .select({ id: leagueSeries.id })
      .from(leagueSeries)
      .where(eq(leagueSeries.id, input.id))
      .get()
    if (!row) raise('SERIES_MISSING')

    const annate = annataIdsOf(tx, row.id)
    dissolveLineage(tx, annate)

    tx.delete(leagueSeries).where(eq(leagueSeries.id, row.id)).run()

    // The home orders leagues by `updated_at`, and one that was just broken up
    // is the one being worked on.
    if (annate.length > 0) {
      tx.update(league).set({ updatedAt: now }).where(inArray(league.id, annate)).run()
    }
  })
}

export function attachToSeries(input: Input<'series.attach'>, db: Db): LeagueSeries {
  const now = Date.now()

  return db.transaction((tx) => {
    const series = tx
      .select({ id: leagueSeries.id, name: leagueSeries.name })
      .from(leagueSeries)
      .where(eq(leagueSeries.id, input.seriesId))
      .get()
    if (!series) raise('SERIES_MISSING')

    link(tx, series, input.leagueId, now)
    tx.update(leagueSeries).set({ updatedAt: now }).where(eq(leagueSeries.id, series.id)).run()

    return readSeries(tx, series.id)!
  })
}

/**
 * Takes one annata out of its league, dissolving the threads that touched it.
 *
 * No refusal when it was in none: the gesture has already happened, and the
 * answer is the same one the caller would get anyway — there is no league left
 * to show. That is the other half of the nullable output; the first half is the
 * container that was left empty and went with it.
 */
export function detachFromSeries(input: Input<'series.detach'>, db: Db): LeagueSeries | null {
  const now = Date.now()

  return db.transaction((tx) => {
    const current = tx
      .select({ id: league.id, seriesId: league.seriesId })
      .from(league)
      .where(eq(league.id, input.leagueId))
      .get()
    if (!current) raise('LEAGUE_MISSING')
    if (current.seriesId === null) return null

    const seriesId = current.seriesId
    dissolveLineage(tx, [current.id])
    tx.update(league).set({ seriesId: null, updatedAt: now }).where(eq(league.id, current.id)).run()

    return dropIfEmpty(tx, seriesId, now) ? null : readSeries(tx, seriesId)!
  })
}
