import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

/**
 * The multi-season fixture, which the development database does not have.
 *
 * Measured on 2026-09-08: four leagues, all four on 2026-27, so **zero**
 * purchases in an earlier season of the same league. Comparisons 2 and 3 of the
 * spec have nothing to show, and neither has any test of this phase. This script
 * builds that missing world.
 *
 * What it writes, into a **copy** of userData — never the real one, because
 * league statuses only move forward and opening an auction to look at it burns
 * the league:
 *
 *   Lega pluriennale        (league_series)
 *     ├─ 2024-25, auction, never crystallised — 7 teams, no purchases
 *     ├─ 2025-26, closed, 6 teams, 30 purchases
 *     └─ 2026-27, closed, 6 teams, 30 purchases
 *
 * with 5 threads across 2025-26→2026-27 (one team that retires — gone in
 * 2026-27 — one that joins with no ancestor at all, and one carried team that
 * changed its name, so nobody can be tempted to pair by name) plus 6 more
 * across 2024-25→2025-26, and 24 players bought in **both** 2025-26 and
 * 2026-27, which is comparison 2's whole case.
 *
 * **Task 12 added 2024-25.** Two states the two-season fixture never produced,
 * because both of its leagues end up `closed`:
 *
 * - Comparisons 1 and 2 render an uncrystallised annata with `kind: 'open'`
 *   cells and a caption above the table (`openAnnate` for the first, «in
 *   corso» headers for the second). With only closed annate on screen that
 *   branch is rendered code nobody has looked at.
 * - The pairing screen has a `retiring` section — an ancestor nobody claims —
 *   that a turnover this even (one out, one in, at the 2025-26→2026-27
 *   boundary) never reaches: the last joiner (`Nuova Leva`) always claims the
 *   last leftover (`Fuori Rosa`) in the same instant, so `unclaimed` is empty
 *   exactly when `retiring` would read it.
 *
 * 2024-25 supplies both. It is left `auction`, never crystallised — that is
 * comparisons 1 and 2's open column. And of its seven teams, six carry into
 * the six 2025-26 teams (`Fuori Rosa` included: its own thread now starts one
 * year earlier) while the seventh, `Squadra Sciolta`, has no descendant. Once
 * every 2025-26 team has an ancestor, `unpaired` on *that* pairing screen — the
 * one comparing 2025-26 against 2024-25, not 2026-27 against 2025-26 — is zero
 * and `Squadra Sciolta` is the one leftover: `retiring`, reachable at last. Do
 * not crystallise 2024-25 while checking any of this on screen: doing so
 * collapses exactly the state this addition exists to show.
 *
 * Where the copy goes, and why the name looks wrong: `src/main/index.ts:28` does
 * `app.setPath('userData', app.getPath('userData') + ' (dev)')`. So an app
 * launched with `--user-data-dir=<dir>` reads `<dir> (dev)`, and a copy put in
 * `<dir>` starts the app on a brand new, empty database — `league.list` answers
 * `[]` and the copy looks like it failed. This script writes into
 * `<dir> (dev)` and prints the launch line that matches.
 *
 * And the launch line is not a courtesy. `run.sh dev` and `npm run dev` take no
 * --user-data-dir: they open `~/.config/Fanta Help (dev)`, the untouched
 * development database. Running this script and then launching the app the usual
 * way shows the four single-season leagues, which answer every question of this
 * phase plausibly and wrongly. Tasks 8, 10, 11 and 12 read the printed line.
 *
 * Three things it deliberately does NOT do:
 *
 * - It does not write `league_snapshot` rows for 2025-26 and 2026-27.
 *   Comparison 1 reads a snapshot, not the database, so the fixture is short of
 *   exactly that — but a snapshot forged here would be a gentler double than
 *   the thing it imitates (`crystallise` computes a canonical content and its
 *   hash, and a hand-made one would agree with whatever the reader expects).
 *   The real ones are two clicks away and the script says so at the end. And it
 *   must never write one for 2024-25 at all: that column exists to be open.
 * - It does not give 2024-25 any purchases. Comparison 1's `open` cell shows a
 *   team name and no figures regardless of what the database holds — that is
 *   the point of `kind: 'open'` — so purchases there would test nothing that
 *   an empty roster does not already test, and comparison 2's «in corso» column
 *   is legitimately empty (`—` in every row) until someone plays that year for
 *   real.
 * - It does not touch `player`, `season` or any reference data: the purchases
 *   point at the real players of the real listoni, so invariant 7 — «the player
 *   of a purchase belongs to the league's season» — holds by construction.
 *
 * Usage:
 *   npm run fixture:multi-annata
 *   npm run fixture:multi-annata -- --dest ~/prove/pluriennale --from "~/.config/Fanta Help (dev)"
 *
 * It runs on plain Node through `tsx`, so it uses `node:sqlite` and not
 * better-sqlite3, which is compiled for Electron's ABI.
 */

/* ------------------------------------------------------------------ layout */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const MIGRATION_TAG = '0004_league_series'

const EARLY_SEASON = '2024-25'
const PAST_SEASON = '2025-26'
const CURRENT_SEASON = '2026-27'

/** Same name on both rows on purpose: it is what makes the sidebar selector
 *  print two identical entries until it learns to add the season. */
const LEAGUE_NAME = 'Lega pluriennale'
const SERIES_NAME = 'Lega pluriennale'

const SLOTS = { P: 3, D: 8, C: 8, A: 6 } as const
const ROLES = ['P', 'D', 'C', 'A'] as const
type Role = (typeof ROLES)[number]

/**
 * The two rosters, aligned by index: `PAST[i]` is the ancestor of `CURRENT[i]`
 * for i < 5. `Fuori Rosa` retires (no descendant) and `Nuova Leva` joins (no
 * ancestor) — the two cases the user named first — and `Dinamo Divano` comes
 * back as `Divano Dinamo`, so a pairing deduced from the name would miss it.
 */
const PAST_TEAMS = [
  { name: 'Bar dello Sport', manager: 'Ugo', mine: false },
  { name: 'Cavalli Storti', manager: 'Bea', mine: false },
  { name: 'Dinamo Divano', manager: 'Carlo', mine: false },
  { name: 'Eleven Friends', manager: 'Dina', mine: false },
  { name: 'Gambe Grosse', manager: 'Edo', mine: true },
  { name: 'Fuori Rosa', manager: 'Fausto', mine: false },
]
const CURRENT_TEAMS = [
  { name: 'Bar dello Sport', manager: 'Ugo', mine: false, carriedFrom: 'Bar dello Sport' },
  { name: 'Cavalli Storti', manager: 'Bea', mine: false, carriedFrom: 'Cavalli Storti' },
  { name: 'Divano Dinamo', manager: 'Carlo', mine: false, carriedFrom: 'Dinamo Divano' },
  { name: 'Eleven Friends', manager: 'Dina', mine: false, carriedFrom: 'Eleven Friends' },
  { name: 'Gambe Grosse', manager: 'Edo', mine: true, carriedFrom: 'Gambe Grosse' },
  { name: 'Nuova Leva', manager: 'Gino', mine: false, carriedFrom: null },
]

/**
 * The earliest annata, added by Task 12 — left `auction`, never crystallised.
 *
 * Six of its seven teams carry into `PAST_TEAMS`, aligned by index — `into`
 * names the 2025-26 team, not a lineage row directly, because insertion order
 * only fixes ids after both leagues exist. The seventh, `Squadra Sciolta`, has
 * `into: null`: nobody continues it, and once the other six make every
 * 2025-26 team's ancestor known, it is the one name left in `retiring` on
 * 2025-26's own pairing screen (against 2024-25, the only annata earlier than
 * it). `Fuori Rosa` gets an ancestor here too — its thread now starts a year
 * earlier and still stops at 2025-26, unchanged as the spec §6 case.
 */
const EARLY_TEAMS = [
  { name: 'Radici Sportive', manager: 'Ugo', mine: false, into: 'Bar dello Sport' },
  { name: 'Cavalli Lenti', manager: 'Bea', mine: false, into: 'Cavalli Storti' },
  { name: 'Divano Antico', manager: 'Carlo', mine: false, into: 'Dinamo Divano' },
  { name: 'Amici in Dieci', manager: 'Dina', mine: false, into: 'Eleven Friends' },
  { name: 'Gambe Magre', manager: 'Edo', mine: true, into: 'Gambe Grosse' },
  { name: 'Rosa al Completo', manager: 'Fausto', mine: false, into: 'Fuori Rosa' },
  { name: 'Squadra Sciolta', manager: 'Gianna', mine: false, into: null },
]

/** Prices, chosen so the same player costs more the second year: comparison 3
 *  shows a number that moved, not a number repeated. */
const BASE_PRICE: Record<Role, number> = { P: 12, D: 24, C: 38, A: 70 }
const CURRENT_MARKUP = 7
const EXTRA_BASE = 8

/**
 * Which team buys, the second year, the player that team `i` bought the first
 * year. 0 means «the same team keeps him», so a lineage-aware reader has a case
 * where the thread and the player agree, and a case where they do not.
 */
const REBUY_SHIFT: Record<Role, number> = { P: 0, D: 1, C: 2, A: 0 }

/* -------------------------------------------------------------- arguments */

type Args = { dest: string; from: string }

function parseArgs(argv: string[]): Args {
  let dest = join(tmpdir(), 'fanta-help-fixture')
  let from = join(homedir(), '.config', 'Fanta Help (dev)')
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dest' && argv[i + 1]) dest = expandHome(argv[(i += 1)])
    else if (argv[i] === '--from' && argv[i + 1]) from = expandHome(argv[(i += 1)])
  }
  return { dest: resolve(dest), from: resolve(from) }
}

function expandHome(p: string): string {
  return p.startsWith('~') ? join(homedir(), p.slice(1)) : p
}

/* ------------------------------------------------------------------- copy */

/**
 * The WAL is not an optimisation to skip. Copying only the `.db` leaves the live
 * content behind and `node:sqlite` answers `database disk image is malformed`,
 * which reads as corruption and is not.
 */
function copyUserData(from: string, to: string): string {
  const source = join(from, 'fanta-help.db')
  if (!existsSync(source)) {
    throw new Error(`Non trovo ${source}. Passa la cartella giusta con --from.`)
  }
  if (resolve(to) === resolve(from)) {
    throw new Error('La destinazione coincide con la sorgente: rifiuto di scrivere sul database vero.')
  }
  rmSync(to, { recursive: true, force: true })
  mkdirSync(to, { recursive: true })
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${source}${suffix}`
    if (existsSync(file)) copyFileSync(file, join(to, `fanta-help.db${suffix}`))
  }
  return join(to, 'fanta-help.db')
}

/* -------------------------------------------------------------- migration */

/**
 * Applies 0004 to the copy when it is not there yet, and writes its row in
 * `__drizzle_migrations` with the `when` of the journal — which is the only
 * field Drizzle's migrator compares, so without it the app would apply the
 * migration a second time and fail on the tables that already exist.
 */
function ensureMigration(db: DatabaseSync): boolean {
  const present = db
    .prepare(`select name from sqlite_master where type='table' and name='league_series'`)
    .get()
  if (present) return false

  const file = join(ROOT, 'drizzle', `${MIGRATION_TAG}.sql`)
  if (!existsSync(file)) {
    throw new Error(`Manca ${file}: la migrazione 0004 è del task 2, e questo fissato le sta dopo.`)
  }
  const sql = readFileSync(file, 'utf8')
  const journal = JSON.parse(readFileSync(join(ROOT, 'drizzle', 'meta', '_journal.json'), 'utf8')) as {
    entries: { when: number; tag: string }[]
  }
  const entry = journal.entries.find((e) => e.tag === MIGRATION_TAG)
  if (!entry) throw new Error(`_journal.json non ha la voce ${MIGRATION_TAG}.`)

  // One statement per prepare(), like the migrator: a multi-statement string is
  // what better-sqlite3 refuses, and applying the file with exec() would hide it.
  for (const statement of sql.split('--> statement-breakpoint')) {
    const trimmed = statement.trim()
    if (trimmed) db.prepare(trimmed).run()
  }
  db.prepare('insert into __drizzle_migrations (hash, created_at) values (?, ?)').run(
    createHash('sha256').update(sql).digest('hex'),
    entry.when,
  )
  return true
}

/* ------------------------------------------------------------------ query */

type PlayerRow = { id: number; identity_key: string; name: string; role_classic: string }

function playersOf(db: DatabaseSync, seasonId: string, role: Role): PlayerRow[] {
  return db
    .prepare(
      `select id, identity_key, name, role_classic
         from player
        where season_id = ? and role_classic = ? and delisted_at is null
        order by coalesce(qt_classic_initial, -1) desc, source_id asc`,
    )
    .all<PlayerRow>(seasonId, role)
}

/* ----------------------------------------------------------------- insert */

type TeamRow = { id: number; name: string }

function insertLeague(
  db: DatabaseSync,
  seriesId: number,
  seasonId: string,
  teams: { name: string; manager: string; mine: boolean }[],
  now: number,
  // 'closed' by default: the two seasons Task 4 wrote. Task 12's 2024-25 passes
  // 'auction' — never crystallised, which is the whole point of adding it.
  status: string = 'closed',
): { leagueId: number; teams: TeamRow[] } {
  const leagueId = Number(
    db
      .prepare(
        `insert into league
           (uuid, name, season_id, mode, auction_format, budget, min_bid, defense_modifier,
            scoring_weights, instance_role, status, current_turn_team_id, series_id,
            created_at, updated_at)
         values (?, ?, ?, 'classic', 'call', 500, 1, 0, null, 'admin', ?, null, ?, ?, ?)`,
      )
      .run(randomUUID(), LEAGUE_NAME, seasonId, status, seriesId, now, now).lastInsertRowid,
  )
  for (const role of ROLES) {
    db.prepare('insert into league_slot (league_id, role_code, slots) values (?, ?, ?)').run(
      leagueId,
      role,
      SLOTS[role],
    )
  }
  const rows = teams.map((t, index) => {
    const id = Number(
      db
        .prepare(
          `insert into fanta_team (uuid, league_id, name, manager, is_mine, order_index, color)
           values (?, ?, ?, ?, ?, ?, null)`,
        )
        .run(randomUUID(), leagueId, t.name, t.manager, t.mine ? 1 : 0, index).lastInsertRowid,
    )
    return { id, name: t.name }
  })
  return { leagueId, teams: rows }
}

function insertPurchase(
  db: DatabaseSync,
  leagueId: number,
  teamId: number,
  playerId: number,
  price: number,
  role: Role,
  sequence: number,
  now: number,
): void {
  db.prepare(
    `insert into purchase
       (uuid, league_id, fanta_team_id, player_id, price, slot_role, sequence, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(randomUUID(), leagueId, teamId, playerId, price, role, sequence, now, now)
}

/* ------------------------------------------------------------------- main */

function main(): void {
  const { dest, from } = parseArgs(process.argv.slice(2))
  // The name is not a typo: the app appends ' (dev)' to whatever
  // --user-data-dir says, so this is the folder it will actually open.
  const userData = `${dest} (dev)`
  const dbPath = copyUserData(from, userData)

  const db = new DatabaseSync(dbPath)
  db.exec('pragma journal_mode = WAL')
  db.exec('pragma foreign_keys = ON')
  db.exec('pragma wal_checkpoint(TRUNCATE)')

  const migrated = ensureMigration(db)

  for (const seasonId of [EARLY_SEASON, PAST_SEASON, CURRENT_SEASON]) {
    const found = db.prepare('select id from season where id = ?').get(seasonId)
    if (!found) throw new Error(`Il listone ${seasonId} non è installato in ${from}.`)
  }

  const now = Date.now()
  let pastPurchases = 0
  let currentPurchases = 0

  db.exec('begin')
  try {
    const seriesId = Number(
      db
        .prepare('insert into league_series (uuid, name, created_at, updated_at) values (?, ?, ?, ?)')
        .run(randomUUID(), SERIES_NAME, now, now).lastInsertRowid,
    )

    const early = insertLeague(
      db,
      seriesId,
      EARLY_SEASON,
      EARLY_TEAMS.map((t) => ({ name: t.name, manager: t.manager, mine: t.mine })),
      now,
      'auction',
    )
    const past = insertLeague(db, seriesId, PAST_SEASON, PAST_TEAMS, now)
    const current = insertLeague(db, seriesId, CURRENT_SEASON, CURRENT_TEAMS, now)

    // The threads. Deleting this block is the second run of the two-way check:
    // `threadsIntoCurrent`, `retired` and `joined` below must change, and the
    // repeated players must not.
    for (const [index, team] of CURRENT_TEAMS.entries()) {
      if (!team.carriedFrom) continue
      const ancestor = past.teams.find((t) => t.name === team.carriedFrom)
      if (!ancestor) throw new Error(`L'antenata ${team.carriedFrom} non esiste nell'annata ${PAST_SEASON}.`)
      db.prepare(
        'insert into team_lineage (team_id, carried_from_team_id, created_at) values (?, ?, ?)',
      ).run(current.teams[index].id, ancestor.id, now)
    }

    // The threads one year earlier still, Task 12. `Squadra Sciolta` (`into:
    // null`) gets none — it is the leftover that makes `retiring` reachable on
    // 2025-26's own pairing screen, once every other 2025-26 team has an
    // ancestor here.
    for (const [index, team] of EARLY_TEAMS.entries()) {
      if (!team.into) continue
      const descendant = past.teams.find((t) => t.name === team.into)
      if (!descendant) throw new Error(`La discendente ${team.into} non esiste nell'annata ${PAST_SEASON}.`)
      db.prepare(
        'insert into team_lineage (team_id, carried_from_team_id, created_at) values (?, ?, ?)',
      ).run(descendant.id, early.teams[index].id, now)
    }

    // The shared spine: six identities per role that both listoni carry, so the
    // same man can be bought twice. `identity_key` is the same in every season —
    // crossing seasons is the point here, and the only place in the app where it is.
    for (const role of ROLES) {
      const currentPool = playersOf(db, CURRENT_SEASON, role)
      const pastPool = playersOf(db, PAST_SEASON, role)
      const pastByKey = new Map(pastPool.map((p) => [p.identity_key, p]))
      const shared = currentPool.filter((p) => pastByKey.has(p.identity_key)).slice(0, PAST_TEAMS.length)
      if (shared.length < PAST_TEAMS.length) {
        throw new Error(`Solo ${shared.length} ${role} in comune fra le due stagioni: ne servono ${PAST_TEAMS.length}.`)
      }

      shared.forEach((currentPlayer, i) => {
        const pastPlayer = pastByKey.get(currentPlayer.identity_key)
        if (!pastPlayer) return
        insertPurchase(db, past.leagueId, past.teams[i].id, pastPlayer.id, BASE_PRICE[role] + i * 2, role, ++pastPurchases, now)

        const buyer = (i + REBUY_SHIFT[role]) % CURRENT_TEAMS.length
        insertPurchase(db, current.leagueId, current.teams[buyer].id, currentPlayer.id, BASE_PRICE[role] + i * 2 + CURRENT_MARKUP, role, ++currentPurchases, now)
      })
    }

    // One player per team that only one of the two years has, or comparison 2's
    // «only those in ≥2 seasons» would have nothing to drop and would look right
    // while filtering nothing.
    const sharedKeys = new Set(
      db
        .prepare(`select identity_key from player where id in (select player_id from purchase where league_id in (?, ?))`)
        .all<{ identity_key: string }>(past.leagueId, current.leagueId)
        .map((r) => r.identity_key),
    )
    const currentExtras = playersOf(db, CURRENT_SEASON, 'D')
      .filter((p) => !sharedKeys.has(p.identity_key))
      .slice(0, CURRENT_TEAMS.length)
    const takenKeys = new Set([...sharedKeys, ...currentExtras.map((p) => p.identity_key)])
    const pastExtras = playersOf(db, PAST_SEASON, 'D')
      .filter((p) => !takenKeys.has(p.identity_key))
      .slice(0, PAST_TEAMS.length)
    if (currentExtras.length < CURRENT_TEAMS.length || pastExtras.length < PAST_TEAMS.length) {
      throw new Error('Non ci sono abbastanza difensori fuori dalla spina dorsale condivisa.')
    }
    pastExtras.forEach((p, i) =>
      insertPurchase(db, past.leagueId, past.teams[i].id, p.id, EXTRA_BASE + i, 'D', ++pastPurchases, now),
    )
    currentExtras.forEach((p, i) =>
      insertPurchase(db, current.leagueId, current.teams[i].id, p.id, EXTRA_BASE + i, 'D', ++currentPurchases, now),
    )

    db.exec('commit')
  } catch (e) {
    db.exec('rollback')
    db.close()
    throw e
  }

  /* ---- what was written, read back from the database and not from the code */

  const scalar = <T>(sql: string, ...params: (string | number)[]): T =>
    db.prepare(sql).get<{ n: T }>(...params)!.n

  const annate = db
    .prepare(
      `select l.season_id as season_id, l.status as status,
              (select count(*) from fanta_team t where t.league_id = l.id) as teams,
              (select count(*) from purchase p where p.league_id = l.id) as purchases
         from league l
         join league_series s on s.id = l.series_id
        where s.name = ?
        order by l.season_id`,
    )
    .all<{ season_id: string; status: string; teams: number; purchases: number }>(SERIES_NAME)

  const threadsIntoCurrent = scalar<number>(
    `select count(*) as n from team_lineage tl
       join fanta_team t on t.id = tl.team_id
       join league l on l.id = t.league_id
      where l.season_id = ?`,
    CURRENT_SEASON,
  )
  const threadsIntoPast = scalar<number>(
    `select count(*) as n from team_lineage tl
       join fanta_team t on t.id = tl.team_id
       join league l on l.id = t.league_id
      where l.season_id = ?`,
    PAST_SEASON,
  )
  const retired = scalar<number>(
    `select count(*) as n from fanta_team t
       join league l on l.id = t.league_id
       join league_series s on s.id = l.series_id
      where s.name = ? and l.season_id = ?
        and t.id not in (select carried_from_team_id from team_lineage)`,
    SERIES_NAME,
    PAST_SEASON,
  )
  const joined = scalar<number>(
    `select count(*) as n from fanta_team t
       join league l on l.id = t.league_id
       join league_series s on s.id = l.series_id
      where s.name = ? and l.season_id = ?
        and t.id not in (select team_id from team_lineage)`,
    SERIES_NAME,
    CURRENT_SEASON,
  )
  // Task 12: the leftover ancestor at the earlier boundary — `Squadra Sciolta`,
  // which every other 2025-26 team's new lineage row leaves unclaimed. This is
  // the count that makes `retiring` non-empty on 2025-26's own pairing screen.
  const retiredEarly = scalar<number>(
    `select count(*) as n from fanta_team t
       join league l on l.id = t.league_id
       join league_series s on s.id = l.series_id
      where s.name = ? and l.season_id = ?
        and t.id not in (select carried_from_team_id from team_lineage)`,
    SERIES_NAME,
    EARLY_SEASON,
  )
  const bothYears = scalar<number>(
    `select count(*) as n from (
        select pl.identity_key
          from purchase pu
          join player pl on pl.id = pu.player_id
          join league l on l.id = pu.league_id
          join league_series s on s.id = l.series_id
         where s.name = ?
         group by pl.identity_key
        having count(distinct l.season_id) > 1)`,
    SERIES_NAME,
  )
  const integrity = db.prepare('pragma integrity_check').get<{ integrity_check: string }>()
  const orphans = db.prepare('pragma foreign_key_check').all().length
  db.close()

  const plural = (n: number, singular: string, many: string) =>
    `${n} ${n === 1 ? singular : many}`

  console.log(`\nScritto in ${userData}`)
  if (migrated) console.log(`  migrazione ${MIGRATION_TAG} applicata alla copia`)
  console.log(`\nLega «${SERIES_NAME}» — ${plural(annate.length, 'annata', 'annate')}`)
  for (const a of annate) {
    console.log(
      `  ${a.season_id}  ${a.status}  ${plural(a.teams, 'squadra', 'squadre')}, ${plural(a.purchases, 'acquisto', 'acquisti')}`,
    )
  }
  console.log(`\n  appaiamenti ${EARLY_SEASON}→${PAST_SEASON}    ${threadsIntoPast}`)
  console.log(`  appaiamenti ${PAST_SEASON}→${CURRENT_SEASON}    ${threadsIntoCurrent}`)
  console.log(`  squadre ritirate a ${PAST_SEASON} (Fuori Rosa)      ${retired}`)
  console.log(`  squadre ritirate a ${EARLY_SEASON} (Squadra Sciolta) ${retiredEarly}  ← retiring`)
  console.log(`  squadre entrate a ${CURRENT_SEASON} (Nuova Leva)     ${joined}`)
  console.log(`  comprati in ${PAST_SEASON} e ${CURRENT_SEASON}       ${bothYears}`)
  console.log(`\n  integrity_check ${integrity?.integrity_check}, righe orfane ${orphans}`)

  // The launch line, with the path already in it. `run.sh dev` and `npm run dev`
  // take no --user-data-dir: launched that way the app opens the untouched
  // development database, where this league does not exist — and every measure
  // taken there is plausible and about another world.
  console.log(`\nPer aprirla — «run.sh dev» e «npm run dev» NON la vedono: non prendono`)
  console.log(`--user-data-dir e aprono ~/.config/Fanta Help (dev), che di leghe`)
  console.log(`pluriennali non ne ha. Copia queste due righe:\n`)
  console.log(`  npm run build`)
  console.log(
    `  env -u ELECTRON_RUN_AS_NODE node_modules/electron/dist/$(cat node_modules/electron/path.txt) . \\\n    --user-data-dir="${dest}" --remote-debugging-port=9222`,
  )
  console.log(
    `\n  --user-data-dir vuole «${dest}», senza il « (dev)»: il suffisso lo aggiunge\n` +
      `  il main. Passando «${userData}» l'app apre un database nuovo e vuoto, la Home\n` +
      `  è vuota, e sembra che la copia non sia riuscita.`,
  )
  console.log(
    `\nGli snapshot sono 0, ed è voluto: il confronto 1 li legge, e uno scritto qui\n` +
      `sarebbe più gentile di quelli veri. Per averne su ${PAST_SEASON} e ${CURRENT_SEASON},\n` +
      `dalla vista Lega di ognuna: «Riapri per modifiche», poi «Cristallizza» — che passa\n` +
      `da crystallise() e scrive il contenuto canonico con la sua impronta.\n`,
  )
  console.log(
    `\nNON cristallizzare ${EARLY_SEASON}: è la colonna aperta apposta, «ancora aperta»\n` +
      `nella spesa per reparto e «in corso» nei ricomprati. Cristallizzarla toglierebbe\n` +
      `esattamente lo stato che questa aggiunta serve a mostrare.\n`,
  )
}

// Confronto di URL risolti, non `endsWith` su una stringa: un file che finisce
// per 'multi-annata.ts' non è per forza questo.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (e) {
    console.error(`\n${e instanceof Error ? e.message : String(e)}\n`)
    process.exitCode = 1
  }
}
