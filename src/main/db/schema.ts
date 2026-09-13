import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core'

/**
 * Transcribed from document 1 §4. The DDL there is the source of truth: when the
 * two disagree, the document wins and this file is wrong.
 *
 * Enum lists and check() are deliberately both present. The enum types the column
 * in TypeScript and emits nothing; check() emits the SQL constraint. Rule 2 of
 * CLAUDE.md wants the database to defend itself, not just the compiler.
 *
 * One exception, and it is the document's: `season.source` states its values in a
 * comment rather than a CHECK, so there is no check() here either. Nothing at the
 * database level stops a fourth value — the import service of T7 has to validate
 * it. That is also why 'xlsx-folder' could be added without a migration: the
 * applied DDL says `source text NOT NULL` and nothing more.
 *
 * `player_fts` is not here: drizzle-kit cannot express a virtual table, so the
 * FTS5 index lives as raw SQL in the migration.
 *
 * Every `*_at` column is an INTEGER holding epoch **milliseconds**, i.e. exactly
 * what Date.now() returns. The document says INTEGER without fixing the unit;
 * this is the choice, and it has to stay the same everywhere.
 */

const ROLES = ['P', 'D', 'C', 'A'] as const

/* ---------------------------------------------------------------- reference */

export const season = sqliteTable('season', {
  id: text('id').primaryKey(), // '2026-27'
  label: text('label').notNull(),
  // Aligned with the manifest when the import came from GitHub; with no manifest
  // it repeats the source, 'xlsx' or 'xlsx-folder'. Document 1 §4 is the one
  // that says so, and this file transcribes it.
  datasetVersion: text('dataset_version').notNull(),
  // Origin of the LAST import. 'github' is the compiled dataset, 'xlsx' one
  // quotazioni file on its own, 'xlsx-folder' a folder of them with the
  // statistiche beside it — told apart because the Data screen has to be able to
  // say what a season is missing instead of letting it be discovered later, and
  // a folder install carries history where a single file leaves it untouched.
  source: text('source', { enum: ['github', 'xlsx', 'xlsx-folder'] }).notNull(),
  hasFbref: integer('has_fbref').notNull().default(0),
  importedAt: integer('imported_at').notNull(),
})

export const serieATeam = sqliteTable(
  'serie_a_team',
  {
    id: integer('id').primaryKey(),
    seasonId: text('season_id')
      .notNull()
      .references(() => season.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    code: text('code'),
  },
  (t) => [unique().on(t.seasonId, t.name)],
)

export const player = sqliteTable(
  'player',
  {
    id: integer('id').primaryKey(),
    seasonId: text('season_id')
      .notNull()
      .references(() => season.id, { onDelete: 'cascade' }),
    sourceId: integer('source_id').notNull(), // the listone's own 'Id' column
    identityKey: text('identity_key').notNull(), // 'fc-<source_id>'
    name: text('name').notNull(),
    // Written with normalizeName() from shared/domain.ts — the four steps of
    // document 4. Anything that searches this column must use the same function.
    nameNormalized: text('name_normalized').notNull(),
    // The name he is called by, which the listone does not carry: `name` is a
    // surname plus a disambiguating initial where two share one — `Martinez L.`.
    // Comes from FBref through the optional stage of T6, so it is null for a
    // player that stage did not reach, and null for every row until it runs.
    //
    // No `full_name_normalized` twin, deliberately: `name_normalized` exists for
    // an index and is never read back by a query, and the search this feeds lives
    // in the renderer with uFuzzy (document 3 §5), which normalises both ends
    // itself. A second column would be written by two importers and read by
    // nobody. Added in 0002_player_full_name.sql.
    fullName: text('full_name'),
    serieATeamId: integer('serie_a_team_id')
      .notNull()
      .references(() => serieATeam.id),
    roleClassic: text('role_classic', { enum: ROLES }).notNull(),
    qtClassicInitial: real('qt_classic_initial'),
    qtClassicCurrent: real('qt_classic_current'),
    qtMantraInitial: real('qt_mantra_initial'),
    qtMantraCurrent: real('qt_mantra_current'),
    fvmClassic: real('fvm_classic'),
    fvmMantra: real('fvm_mantra'),
    // Two columns, because the two sources answer different questions and one
    // column holding sometimes '1997' and sometimes '1997-08-22' would make every
    // reader measure a string before trusting it.
    //
    // `birth_date` is hand-written in overrides.json. `birth_year` is what FBref's
    // league tables actually carry — the full date lives only on each player's own
    // page, which the pipeline does not fetch. T7 added the second one in
    // 0001_player_birth_year.sql; it stays null until the optional stage runs.
    birthDate: text('birth_date'),
    birthYear: integer('birth_year'),
    penaltyTaker: integer('penalty_taker').notNull().default(0),
    penaltyTakerSource: text('penalty_taker_source', { enum: ['derived', 'manual'] }),
    delistedAt: integer('delisted_at'), // gone from a later listone
    // When this player first showed up in a listone of this season. The 0005
    // backfills every existing row with 0, so right after the migration
    // "arrived in January" is the empty set — by design, not by omission.
    //
    // It is deliberately absent from the `columns` object the two importers
    // build, because that object is *both* the values to insert and the `set` of
    // the onConflictDoUpdate: writing it there would restamp every row the
    // incoming listone carries on every reimport (and, across two reimports of
    // different folders, every row of the season), and "who is new" would become
    // "everybody". It is the same mechanism that resets `delisted_at`, read from
    // the other side.
    arrivedAt: integer('arrived_at').notNull().default(0),
  },
  (t) => [
    unique().on(t.seasonId, t.sourceId),
    check('player_role_classic', sql`${t.roleClassic} in ('P','D','C','A')`),
    check(
      'player_penalty_taker_source',
      sql`${t.penaltyTakerSource} is null or ${t.penaltyTakerSource} in ('derived','manual')`,
    ),
    index('idx_player_season_role').on(t.seasonId, t.roleClassic),
    index('idx_player_team').on(t.serieATeamId),
    index('idx_player_identity').on(t.identityKey),
    index('idx_player_name_norm').on(t.nameNormalized),
  ],
)

export const playerMantraRole = sqliteTable(
  'player_mantra_role',
  {
    playerId: integer('player_id')
      .notNull()
      .references(() => player.id, { onDelete: 'cascade' }),
    roleCode: text('role_code').notNull(), // Por Dd Ds Dc B E M C W T A Pc
    position: integer('position').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.roleCode] }),
    index('idx_mantra_role').on(t.roleCode),
  ],
)

export const playerExternalId = sqliteTable(
  'player_external_id',
  {
    playerId: integer('player_id')
      .notNull()
      .references(() => player.id, { onDelete: 'cascade' }),
    source: text('source', { enum: ['fbref', 'apiFootball'] }).notNull(),
    externalId: text('external_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.playerId, t.source] }),
    check('player_external_id_source', sql`${t.source} in ('fbref','apiFootball')`),
    // makes the lookup from an API response deterministic
    index('idx_ext_lookup').on(t.source, t.externalId),
  ],
)

export const playerSeasonStat = sqliteTable(
  'player_season_stat',
  {
    id: integer('id').primaryKey(),
    identityKey: text('identity_key').notNull(),
    // NO foreign key here, and none is to be added: the statistics cover seasons
    // that have no row in `season`, which only holds those with a listone.
    seasonId: text('season_id').notNull(),
    teamName: text('team_name'),
    roleClassic: text('role_classic'),

    // from Fantacalcio.it, always present
    matchesRated: integer('matches_rated'), // 'Pv' — matches WITH A VOTE, not appearances
    avgVote: real('avg_vote'), // 'Mv'
    fantaAvg: real('fanta_avg'), // 'Fm'
    goals: integer('goals'), // 'Gf'
    goalsConceded: integer('goals_conceded'), // 'Gs', goalkeepers
    assists: integer('assists'), // 'Ass'
    penaltiesTaken: integer('penalties_taken'), // 'Rc'
    penaltiesScored: integer('penalties_scored'), // 'R+'
    penaltiesMissed: integer('penalties_missed'), // 'R-'
    penaltiesSaved: integer('penalties_saved'), // 'Rp'
    yellowCards: integer('yellow_cards'), // 'Amm'
    redCards: integer('red_cards'), // 'Esp'
    ownGoals: integer('own_goals'), // 'Au'

    // from FBref, null when the optional stage did not run
    matchesPlayed: integer('matches_played'), // 'MP', total appearances
    starts: integer('starts'),
    minutes: integer('minutes'),
    cleanSheets: integer('clean_sheets'), // 'CS', goalkeepers
  },
  (t) => [
    unique().on(t.identityKey, t.seasonId),
    index('idx_stat_identity').on(t.identityKey),
  ],
)

/* --------------------------------------------------------------- live data */

/** A cache, not a source of truth: the interface always reads here, never the
 *  network, and always shows how old the value is. */
export const playerAvailability = sqliteTable(
  'player_availability',
  {
    playerId: integer('player_id')
      .primaryKey()
      .references(() => player.id, { onDelete: 'cascade' }),
    status: text('status', {
      enum: ['available', 'injured', 'suspended', 'doubtful'],
    }).notNull(),
    reason: text('reason'),
    expectedReturn: text('expected_return'), // a date or free text
    source: text('source').notNull(),
    fetchedAt: integer('fetched_at').notNull(),
  },
  (t) => [
    check(
      'player_availability_status',
      sql`${t.status} in ('available','injured','suspended','doubtful')`,
    ),
  ],
)

/* --------------------------------------------------------------- user data */

export const appInstance = sqliteTable(
  'app_instance',
  {
    id: integer('id').primaryKey(),
    uuid: text('uuid').notNull(),
    label: text('label'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [check('app_instance_single_row', sql`${t.id} = 1`)],
)

/**
 * The multi-year container: "Fanta fotta" is a series, and the `league` rows
 * under it are its years. Document 1 §3, added by the Fase 9 spec.
 *
 * The names diverge on purpose and this comment is the only place that says so:
 * on screen the container is called *la lega* and each `league` row *un'annata*,
 * because "stagione" is already taken by the listone (`season`) and "serie"
 * collides with Serie A, which this app names constantly. Renaming 414 lines of
 * `leagueId` for a synonym would cost as much as the split this spec rejected.
 */
export const leagueSeries = sqliteTable('league_series', {
  id: integer('id').primaryKey(),
  uuid: text('uuid').notNull().unique(),
  name: text('name').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
})

export const league = sqliteTable(
  'league',
  {
    id: integer('id').primaryKey(),
    uuid: text('uuid').notNull().unique(),
    name: text('name').notNull(),
    seasonId: text('season_id')
      .notNull()
      .references(() => season.id),
    mode: text('mode', { enum: ['classic', 'mantra'] }).notNull(),
    auctionFormat: text('auction_format', { enum: ['call', 'draft'] }).notNull(),
    budget: integer('budget').notNull().default(500),
    minBid: integer('min_bid').notNull().default(1),
    defenseModifier: integer('defense_modifier').notNull().default(0),
    scoringWeights: text('scoring_weights'), // JSON, weights of the synthetic score
    instanceRole: text('instance_role', { enum: ['admin', 'participant'] })
      .notNull()
      .default('admin'),
    status: text('status', {
      enum: ['setup', 'pre_auction', 'auction', 'review', 'closed'],
    })
      .notNull()
      .default('setup'),
    // Circular by design: fanta_team points back at league. SQLite resolves
    // foreign keys on write, not on create, so the cycle is only a TypeScript
    // problem — hence the explicit return type.
    currentTurnTeamId: integer('current_turn_team_id').references(
      (): AnySQLiteColumn => fantaTeam.id,
      { onDelete: 'set null' },
    ),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    // Nullable by design, not by laziness: a league that lives a single year is
    // legitimate, and the leagues that already exist do not migrate — 0004 adds
    // the column and runs no UPDATE on the user's data.
    seriesId: integer('series_id').references(() => leagueSeries.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [
    check('league_mode', sql`${t.mode} in ('classic','mantra')`),
    check('league_auction_format', sql`${t.auctionFormat} in ('call','draft')`),
    check('league_instance_role', sql`${t.instanceRole} in ('admin','participant')`),
    check(
      'league_status',
      sql`${t.status} in ('setup','pre_auction','auction','review','closed')`,
    ),
    // Invariant 18: a series holds at most one year per season. Bare, with no
    // `WHERE series_id IS NOT NULL`: SQLite already treats NULLs as distinct
    // inside a unique index, so the clause would be inert — and worse, a partial
    // index does not satisfy an ON CONFLICT clause, which this repo uses.
    uniqueIndex('idx_series_season').on(t.seriesId, t.seasonId),
  ],
)

export const leagueSlot = sqliteTable(
  'league_slot',
  {
    leagueId: integer('league_id')
      .notNull()
      .references(() => league.id, { onDelete: 'cascade' }),
    roleCode: text('role_code', { enum: ROLES }).notNull(),
    slots: integer('slots').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.leagueId, t.roleCode] }),
    check('league_slot_role_code', sql`${t.roleCode} in ('P','D','C','A')`),
    check('league_slot_slots', sql`${t.slots} >= 0`),
  ],
)

export const fantaTeam = sqliteTable(
  'fanta_team',
  {
    id: integer('id').primaryKey(),
    uuid: text('uuid').notNull().unique(),
    leagueId: integer('league_id')
      .notNull()
      .references(() => league.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    manager: text('manager'),
    isMine: integer('is_mine').notNull().default(0),
    orderIndex: integer('order_index').notNull(),
    color: text('color'),
  },
  (t) => [
    unique().on(t.leagueId, t.name),
    // Immediate, not deferrable. Reordering must rewrite every index inside one
    // transaction, passing through negative temporaries. Do not remove it.
    unique().on(t.leagueId, t.orderIndex),
    // only one team per league can be yours
    uniqueIndex('idx_one_mine').on(t.leagueId).where(sql`${t.isMine} = 1`),
  ],
)

/**
 * The thread between one year's team and the same team the year before, and it
 * is a table rather than a column on `fanta_team` for one reason: invariant 13
 * forbids any write to `purchase`, `fanta_team` and `league_slot` once a league
 * is `closed`, and pairing has to stay possible after the auction is over. The
 * invariant names three tables and document 1 says it implies no others.
 *
 * `team_id` is the primary key — a team has at most one ancestor — and
 * `idx_lineage_ancestor` says the opposite direction: a team is the ancestor of
 * at most one team (invariant 20). `carried_from_team_id` may point at any
 * earlier year, not only the one immediately before: a team that withdraws and
 * comes back later hooks straight onto its last season.
 *
 * What the database cannot say, and therefore lives in the service (invariant
 * 19): that the ancestor belongs to an *earlier year of the same league*.
 * SQLite allows no subquery inside a CHECK.
 */
export const teamLineage = sqliteTable(
  'team_lineage',
  {
    teamId: integer('team_id')
      .primaryKey()
      .references(() => fantaTeam.id, { onDelete: 'cascade' }),
    carriedFromTeamId: integer('carried_from_team_id')
      .notNull()
      .references(() => fantaTeam.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [uniqueIndex('idx_lineage_ancestor').on(t.carriedFromTeamId)],
)

export const purchase = sqliteTable(
  'purchase',
  {
    id: integer('id').primaryKey(),
    uuid: text('uuid').notNull().unique(),
    leagueId: integer('league_id')
      .notNull()
      .references(() => league.id, { onDelete: 'cascade' }),
    fantaTeamId: integer('fanta_team_id')
      .notNull()
      .references(() => fantaTeam.id, { onDelete: 'cascade' }),
    playerId: integer('player_id')
      .notNull()
      .references(() => player.id),
    price: integer('price').notNull(),
    slotRole: text('slot_role', { enum: ROLES }).notNull(),
    sequence: integer('sequence').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    check('purchase_price', sql`${t.price} >= 0`),
    check('purchase_slot_role', sql`${t.slotRole} in ('P','D','C','A')`),
    // Undo deletes the row for real. A soft delete would break this index and
    // the cancelled player could never be bought again.
    uniqueIndex('idx_purchase_player').on(t.leagueId, t.playerId),
    index('idx_purchase_team').on(t.fantaTeamId),
    index('idx_purchase_sequence').on(t.leagueId, t.sequence),
  ],
)

/**
 * The January repair window, one per year at most (`idx_repair_league`,
 * invariant 21). It hangs off `league` and lives *inside* `review`: document 1
 * keeps its five `league.status` values and its CHECK untouched, because
 * widening that CHECK is a table rebuild and the Fase 10 spec §3 measured what
 * that costs — `DROP TABLE league` inside a transaction where
 * `PRAGMA foreign_keys = OFF` is a no-op, seven tables emptied by cascade, and
 * `migrate: ok` on the way out.
 *
 * `id` is an autoincrementing key and `league_id` is a separate NOT NULL column
 * with a unique index on it. Do not fold the two into `league_id integer PRIMARY
 * KEY`: in SQLite an INTEGER PRIMARY KEY is an alias of the rowid, so the NOT
 * NULL is not enforced and an omitted value is invented rather than refused.
 * `team_lineage` above uses that shape — measured, an insert with no `team_id`
 * is accepted and gets `team_id = 1` — and it is a precedent to know about, not
 * one to copy.
 *
 * `min_bid` is NOT `league.min_bid`. Invariant 16 freezes that one from
 * `auction` onwards, and moving it would make August's purchases retroactively
 * illegal; it also travels inside the snapshot, so two photographs of the same
 * year with different minimums would not even be representable.
 *
 * `base_version` says which crystallised version the repair builds on, and
 * `base_sequence` holds the highest `purchase.sequence` at the moment the window
 * opened — that is how `auction.undo` tells a January purchase from a September
 * one (invariant 35), on the sequence and not on the clock.
 *
 * `repair_window_phase_times` is the piece of the state machine SQLite can hold
 * on its own, and it is the first CHECK in this schema that ties more than one
 * column of a row together. It is immediate, not deferrable: the phase and its
 * timestamp have to travel in the *same* UPDATE, or the transaction dies
 * halfway. What it cannot say — that phases only move forwards — lives in
 * `canRepairStep`, because a CHECK never sees the previous row.
 */
export const repairWindow = sqliteTable(
  'repair_window',
  {
    id: integer('id').primaryKey(),
    uuid: text('uuid').notNull().unique(),
    leagueId: integer('league_id')
      .notNull()
      .references(() => league.id, { onDelete: 'cascade' }),
    phase: text('phase', { enum: ['release', 'bidding', 'done'] })
      .notNull()
      .default('release'),
    openedFrom: text('opened_from', { enum: ['closed', 'review'] }).notNull(),
    baseVersion: integer('base_version').notNull(),
    baseSequence: integer('base_sequence').notNull(),
    minBid: integer('min_bid').notNull(),
    refundStillInSerieA: text('refund_still_in_serie_a', {
      enum: ['all', 'half'],
    }).notNull(),
    refundGoneFromSerieA: text('refund_gone_from_serie_a', {
      enum: ['all', 'half'],
    }).notNull(),
    openedAt: integer('opened_at').notNull(),
    releasesClosedAt: integer('releases_closed_at'),
    closedAt: integer('closed_at'),
  },
  (t) => [
    check('repair_window_phase', sql`${t.phase} in ('release','bidding','done')`),
    check('repair_window_opened_from', sql`${t.openedFrom} in ('closed','review')`),
    check('repair_window_min_bid', sql`${t.minBid} >= 1`),
    check('repair_window_refund_still', sql`${t.refundStillInSerieA} in ('all','half')`),
    check('repair_window_refund_gone', sql`${t.refundGoneFromSerieA} in ('all','half')`),
    check(
      'repair_window_phase_times',
      sql`(${t.phase} = 'release' and ${t.releasesClosedAt} is null and ${t.closedAt} is null)
        or (${t.phase} = 'bidding' and ${t.releasesClosedAt} is not null and ${t.closedAt} is null)
        or (${t.phase} = 'done' and ${t.releasesClosedAt} is not null and ${t.closedAt} is not null)`,
    ),
    // Invariant 21: one window per year. The service raises its own refusal
    // beside it, because a UNIQUE constraint escaping a transaction reaches the
    // renderer as UNKNOWN.
    uniqueIndex('idx_repair_league').on(t.leagueId),
  ],
)

/**
 * One released player, frozen. The `purchase` row is deleted for real — the same
 * reason `idx_purchase_player` gives for undo — so everything the undo of a
 * release needs to put back has to be copied here first: `purchase_uuid`,
 * `sequence` and `bought_at` make the restored purchase the *same* purchase, not
 * a new one with the same fields, which is what keeps it matching version 1 of
 * the snapshot.
 *
 * `slot_role` is copied and never re-derived, the same trick `purchase.slot_role`
 * plays: the January listone rewrites `player.role_classic`, so a release read
 * back in March would claim it freed a slot it never freed.
 *
 * `reason` is the user's confirmation and is never re-read from the listone.
 * `player.delisted_at` moves with every later listone: it is set when the player
 * drops out, and back to `null` only when a listone carries him again — it sits
 * inside the `columns` object that is both the insert and the `set` of the
 * upsert, and that object only touches the rows of the file — so it cannot be
 * the memory of anything.
 *
 * `player_release_refund` is a net and not the rule. The rule is `refundOf`; a
 * refusal arriving from here would reach the renderer as UNKNOWN.
 *
 * `player_id` does NOT cascade: a player row is never deleted by anything the
 * app does, and pointing at one that vanished should fail loudly rather than
 * take the release down with it.
 */
export const playerRelease = sqliteTable(
  'player_release',
  {
    id: integer('id').primaryKey(),
    uuid: text('uuid').notNull().unique(),
    windowId: integer('window_id')
      .notNull()
      .references(() => repairWindow.id, { onDelete: 'cascade' }),
    fantaTeamId: integer('fanta_team_id')
      .notNull()
      .references(() => fantaTeam.id, { onDelete: 'cascade' }),
    playerId: integer('player_id')
      .notNull()
      .references(() => player.id),
    purchaseUuid: text('purchase_uuid').notNull(),
    pricePaid: integer('price_paid').notNull(),
    refund: integer('refund').notNull(),
    slotRole: text('slot_role', { enum: ROLES }).notNull(),
    reason: text('reason', { enum: ['still_in_serie_a', 'gone_from_serie_a'] }).notNull(),
    sequence: integer('sequence').notNull(),
    boughtAt: integer('bought_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    check(
      'player_release_reason',
      sql`${t.reason} in ('still_in_serie_a','gone_from_serie_a')`,
    ),
    check('player_release_slot_role', sql`${t.slotRole} in ('P','D','C','A')`),
    check('player_release_price_paid', sql`${t.pricePaid} >= 0`),
    check(
      'player_release_refund',
      sql`${t.refund} >= 0 and ${t.refund} <= ${t.pricePaid}`,
    ),
    // Invariant 26, database half: a player is released at most once per window.
    uniqueIndex('idx_release_player').on(t.windowId, t.playerId),
    index('idx_release_team').on(t.fantaTeamId),
  ],
)

export const auctionLog = sqliteTable(
  'auction_log',
  {
    id: integer('id').primaryKey(),
    leagueId: integer('league_id')
      .notNull()
      .references(() => league.id, { onDelete: 'cascade' }),
    phase: text('phase', { enum: ['auction', 'review'] }).notNull(),
    action: text('action').notNull(),
    payload: text('payload').notNull(), // JSON
    actorUuid: text('actor_uuid').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    check('auction_log_phase', sql`${t.phase} in ('auction','review')`),
    index('idx_log_league').on(t.leagueId, t.createdAt),
  ],
)

export const leagueSnapshot = sqliteTable(
  'league_snapshot',
  {
    id: integer('id').primaryKey(),
    uuid: text('uuid').notNull().unique(),
    leagueId: integer('league_id')
      .notNull()
      .references(() => league.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    content: text('content').notNull(),
    contentHash: text('content_hash').notNull(),
    producedBy: text('produced_by').notNull(),
    producedRole: text('produced_role', { enum: ['admin', 'participant'] }).notNull(),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    unique().on(t.leagueId, t.version),
    check('league_snapshot_produced_role', sql`${t.producedRole} in ('admin','participant')`),
  ],
)

export const target = sqliteTable(
  'target',
  {
    id: integer('id').primaryKey(),
    leagueId: integer('league_id')
      .notNull()
      .references(() => league.id, { onDelete: 'cascade' }),
    playerId: integer('player_id')
      .notNull()
      .references(() => player.id),
    tier: integer('tier'),
    maxPrice: integer('max_price'),
    rating: integer('rating'),
    note: text('note'),
    priority: integer('priority').notNull().default(0),
  },
  (t) => [
    unique().on(t.leagueId, t.playerId),
    check('target_tier', sql`${t.tier} is null or ${t.tier} between 1 and 5`),
    check('target_max_price', sql`${t.maxPrice} is null or ${t.maxPrice} >= 0`),
    check('target_rating', sql`${t.rating} is null or ${t.rating} between 1 and 5`),
  ],
)

export const plan = sqliteTable('plan', {
  id: integer('id').primaryKey(),
  leagueId: integer('league_id')
    .notNull()
    .references(() => league.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  createdAt: integer('created_at').notNull(),
})

export const planItem = sqliteTable(
  'plan_item',
  {
    planId: integer('plan_id')
      .notNull()
      .references(() => plan.id, { onDelete: 'cascade' }),
    playerId: integer('player_id')
      .notNull()
      .references(() => player.id),
    estPrice: integer('est_price').notNull(),
    slotRole: text('slot_role', { enum: ROLES }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.planId, t.playerId] }),
    check('plan_item_est_price', sql`${t.estPrice} >= 0`),
    check('plan_item_slot_role', sql`${t.slotRole} in ('P','D','C','A')`),
  ],
)
