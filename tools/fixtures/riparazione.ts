import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { refundOf } from '@shared/domain'
import {
  SNAPSHOT_FORMAT,
  SNAPSHOT_FORMAT_VERSION,
  hashOf,
  snapshotFile as snapshotFileSchema,
  type SnapshotContent,
  type SnapshotFile,
} from '@shared/snapshot'

/**
 * The annata the repair window can actually be opened on, which no database has.
 *
 * Phase 10 needs one league and it needs it to be a particular shape. Measured
 * on the development database on 2026-09-08, neither of the two candidates is:
 *
 * - «Prova del giro» has ten-plus teams and 34 purchases, but every purchase
 *   costs **1 credit** and the league is in `auction` with **no crystallised
 *   version**. Invariant 22 refuses to open a window on it at all, so it is not
 *   even a candidate; and if it were, «metà di 1 fa 1» shows nothing about the
 *   rounding of answer 4 and `1 · max 1` shows nothing about column widths.
 * - «Fanta fotta» is `closed` with a version, which is the right status — but it
 *   has **three teams and one purchase of 100**. Every per-role count is
 *   degenerate: eight defender slots, zero defenders.
 *
 * So this script builds the missing annata:
 *
 *   Lega di gennaio  ·  2026-27  ·  closed, one crystallised version
 *     10 teams, rosters full (P3 D8 C8 A6 = 25 each), 250 purchases
 *     prices 1..145, all 25 distinct **inside each team**
 *     spent 465..474 per team, credits 35..26 — three digits and two digits
 *     7 rostered players the current listone has already dropped
 *
 * **What «all different» can and cannot mean here, measured.** The design note
 * of the spec §13 asks for prices «tutti diversi fra loro». Two hundred and
 * fifty pairwise distinct positive integers sum to at least 31 375, and ten
 * teams on a 500-credit budget have 5 000 to spend: globally distinct prices are
 * not a fixture that was not written, they are arithmetically impossible at this
 * budget. What the trap is actually about — a swap between two rows being
 * invisible — is a *within-team* property, because a team's roster and the
 * release board's team block are what a reader compares. So: 25 distinct prices
 * inside every team, ten distinct three-digit «star» prices (109..145, one per
 * team, all of them odd, so `refundOf(_, 'half')` always lands on a half; the
 * even side is exercised by the two-digit prices),
 * and a unique maximum. Across the whole annata that is **53** distinct values
 * over 250 purchases, and the script prints the number instead of claiming it.
 *
 * **Why the budget stays 500.** It is not inertia: the spec's own worked example
 * at §6 gesto 11 is «spesi 415 · bruciati 23 · in mano 62», which sums to 500.
 * Raising the budget to make more prices distinct would move every figure the
 * copy of this phase was written against.
 *
 * **It applies no migration, and that is the point.** The migrator compares only
 * the timestamp of the **last** row of `__drizzle_migrations`. The development
 * database is at 0003 (four rows, the last one `0003_team_colours`), so writing
 * a row for 0005 by hand would make 0004 look already applied and it would be
 * skipped forever, silently, on a database that has none of its tables. Nothing
 * this script writes needs 0004 or 0005 — `league.series_id` is nullable and
 * `player.arrived_at` is not read here — so the app applies both at first
 * launch, in order, with the real migrator. The report says how many are queued.
 *
 * **The arrivals are not seeded here.** Population (c) of the spec §0 — whoever
 * is in the January listone and was not in the previous one — cannot be written
 * with an INSERT: `player.arrived_at` is filled to `0` on every existing row by
 * the 0005, so right after the migration «new in January» is the empty set. It
 * gets values from a **re-import**, which is the same gesture the column exists
 * to serve. The script prints that gesture and `--check` measures its outcome.
 *
 * **It unlocks the season, in the copy.** `frozenBy` filters by **season and not
 * by league**, so one other annata of 2026-27 in `auction` or `review` refuses
 * the import to all of them — and «Prova del giro» is in `auction`. The copy is
 * disposable, so the script moves every 2026-27 league out of those two statuses
 * and says which ones it moved. `--keep-locked` leaves them alone for whoever
 * wants to read `DATASET_LOCKED` on screen instead.
 *
 * **The crystallised version is not forged by hand.** Invariant 22 will not open
 * a window without one, so the fixture has to carry one, and a snapshot invented
 * here would be the gentler double the CLAUDE.md warns about. The canonical form
 * and the fingerprint therefore come from the **production** functions —
 * `canonicalize` and `hashOf` from `src/shared/snapshot.ts`, which run on plain
 * Node — the file is validated against the **production** zod schema before it
 * is written, and the report re-reads the stored JSON and re-hashes it. Only the
 * SELECT that gathers the content is written twice, and there is a two-way check
 * for that too: reopen the annata in the app and crystallise again, and version
 * 2 must carry the **same** `contentHash` as version 1, because nothing changed
 * in between. A different hash means this SELECT and `buildContent` disagree.
 *
 * Where the copy goes, and why the name looks wrong: `src/main/index.ts` does
 * `app.setPath('userData', app.getPath('userData') + ' (dev)')`. So an app
 * launched with `--user-data-dir=<dir>` reads `<dir> (dev)`, and a copy put in
 * `<dir>` starts the app on a brand new, empty database — `league.list` answers
 * `[]` and the copy looks like it failed. This script writes into `<dir> (dev)`
 * and prints the launch line that matches.
 *
 * And the launch line is not a courtesy. `run.sh dev` and `npm run dev` take no
 * --user-data-dir: they open `~/.config/Fanta Help (dev)`, the untouched
 * development database, where this league does not exist and where every measure
 * is plausible and about another world.
 *
 * Usage:
 *   npm run fixture:riparazione
 *   npm run fixture:riparazione -- --dest ~/prove/gennaio --keep-locked
 *   npm run fixture:riparazione -- --check          (read-only, after the re-import)
 *
 * It runs on plain Node through `tsx`, so it uses `node:sqlite` and not
 * better-sqlite3, which is compiled for Electron's ABI.
 */

/* ------------------------------------------------------------------ layout */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const SEASON = '2026-27'
const LEAGUE_NAME = 'Lega di gennaio'
const BUDGET = 500
const MIN_BID = 1

const SLOTS = { P: 3, D: 8, C: 8, A: 6 } as const
const ROLES = ['P', 'D', 'C', 'A'] as const
type Role = (typeof ROLES)[number]

/**
 * Ten teams, one colour each from `TEAM_COLORS` in document 7 §3, in its order.
 *
 * The initials run A · B · C · D · E · F · G · H · I · L, the Italian alphabet
 * without J and K, so a reader tells a team's position in the call order without
 * counting rows — the same trick «Prova del giro» uses. `Gambe Grosse` is mine
 * and is the seventh, which is also the name the spec's own copy examples use.
 */
const TEAMS = [
  { name: 'Astri Storti', manager: 'Ada', color: '#E89A3C' },
  { name: 'Bar dello Sport', manager: 'Bruno', color: '#6FC3EC' },
  { name: 'Cavalli Lenti', manager: 'Carla', color: '#3FAE83' },
  { name: 'Divano Dinamo', manager: 'Dario', color: '#7E9DE8' },
  { name: 'Eleven Friends', manager: 'Elsa', color: '#E8735A' },
  { name: 'Fuori Rosa', manager: 'Fausto', color: '#D48FB5' },
  { name: 'Gambe Grosse', manager: 'Edo', color: '#A9C34A' },
  { name: 'Hotel Panchina', manager: 'Ivo', color: '#B78FE0' },
  { name: 'Idea Fissa', manager: 'Lia', color: '#C79B6B' },
  { name: 'Lupi di Gennaio', manager: 'Marta', color: '#C67DBD' },
]
const MINE = 6

/**
 * The price of one slot, and the whole design of the fixture is in here.
 *
 * Team `t` pays `145 − 4t` for its first attacker, so the ten stars are
 * 145, 141, … 109: ten distinct three-digit numbers, one per team, every one of
 * them odd. Odd matters: `refundOf(145, 'half')` is `Math.round(72.5)` = 73,
 * which is the «al più vicino» of answer 4 landing on a half — the case the
 * dialog of gesto 3 shows, and the case a fixture of round numbers never
 * reaches. The five two-digit values shift by `+t`, the nineteen one-digit and
 * teen values are the same everywhere: at a 500-credit budget with 25 filled
 * slots there is no room for anything else (see the docblock).
 *
 * The sums this produces, all of them read back from the database by `verify`:
 * spent `465 + t`, credits `35 − t`, and per role for team 0
 * A 244 · C 114 · D 91 · P 16.
 */
function priceOf(t: number, role: Role, slot: number): number {
  if (role === 'A') return [145 - 4 * t, 34 + t, 29 + t, 19, 12, 5][slot]
  if (role === 'C') return [25 + t, 22 + t, 18, 16, 13, 10, 7, 3][slot]
  if (role === 'D') return [20 + t, 17, 15, 14, 11, 8, 4, 2][slot]
  return [9, 6, 1][slot]
}

/**
 * Where a player the listone has already dropped sits in the rosters.
 *
 * Hand-picked and not derived, because each position answers a different
 * question of the release screen:
 *
 *   team 0, A slot 0 → 145, the highest price of the annata, so the proposal
 *                      «non è più in Serie A» and the biggest refund coincide
 *   team 2, P slot 2 →   1, the lowest, where «metà di 1 fa 1» and the two
 *                      policies give the same number on purpose
 *   team 3, C slot 1 →  25
 *   team 5, D slot 0 →  25, the same price on another team and another role
 *   team 6, A slot 1 →  40, on my team
 *   team 6, C slot 0 →  31, my team again — two on one team, so «svincolati 2»
 *                      has a neighbour that says «svincolati 1» and one «0»
 *   team 8, A slot 2 →  37
 *
 * Seven rows over six teams. Available in the database: 2 P, 7 D, 6 C, 9 A
 * delisted in 2026-27, so the four counts are all within reach.
 */
const GONE_SLOTS: { team: number; role: Role; slot: number }[] = [
  { team: 0, role: 'A', slot: 0 },
  { team: 2, role: 'P', slot: 2 },
  { team: 3, role: 'C', slot: 1 },
  { team: 5, role: 'D', slot: 0 },
  { team: 6, role: 'A', slot: 1 },
  { team: 6, role: 'C', slot: 0 },
  { team: 8, role: 'A', slot: 2 },
]

/* -------------------------------------------------------------- arguments */

type Args = { dest: string; from: string; keepLocked: boolean; check: boolean }

// An unrecognised argument used to be ignored, and the fall-through was
// destructive: `--chek` (typo) took the seed path and `rmSync`s the fixture,
// with no message — right after the manual GUI re-import of Passo 8, that
// silently destroys the state being inspected. Every branch throws by name now,
// `--dest`/`--from` included when they are missing the value they require.
function parseArgs(argv: string[]): Args {
  let dest = join(tmpdir(), 'fanta-help-riparazione')
  let from = join(homedir(), '.config', 'Fanta Help (dev)')
  let keepLocked = false
  let check = false
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dest') {
      if (argv[i + 1] === undefined) throw new Error('--dest vuole un percorso dopo di sé.')
      dest = expandHome(argv[(i += 1)])
    } else if (argv[i] === '--from') {
      if (argv[i + 1] === undefined) throw new Error('--from vuole un percorso dopo di sé.')
      from = expandHome(argv[(i += 1)])
    } else if (argv[i] === '--keep-locked') {
      keepLocked = true
    } else if (argv[i] === '--check') {
      check = true
    } else {
      throw new Error(`Argomento non riconosciuto: ${argv[i]}. Attesi --dest, --from, --keep-locked, --check.`)
    }
  }
  return { dest: resolve(dest), from: resolve(from), keepLocked, check }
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

/** How many journal entries the app will still have to apply to this copy. */
function pending(db: DatabaseSync): string[] {
  const last =
    db
      .prepare('select max(created_at) as n from __drizzle_migrations')
      .get<{ n: number | null }>()?.n ?? 0
  const journal = JSON.parse(readFileSync(join(ROOT, 'drizzle', 'meta', '_journal.json'), 'utf8')) as {
    entries: { when: number; tag: string }[]
  }
  return journal.entries.filter((e) => e.when > last).map((e) => e.tag)
}

/* ------------------------------------------------------------------ query */

type PlayerRow = { id: number; name: string }

function playersOf(db: DatabaseSync, role: Role, delisted: boolean, limit: number): PlayerRow[] {
  return db
    .prepare(
      `select p.id, p.name
         from player p
        where p.season_id = ? and p.role_classic = ?
          and p.delisted_at is ${delisted ? 'not null' : 'null'}
        order by coalesce(p.qt_classic_initial, -1) desc, p.source_id asc
        limit ?`,
    )
    .all<PlayerRow>(SEASON, role, limit)
}

/* ------------------------------------------------------------------- seed */

function seed(db: DatabaseSync, keepLocked: boolean): { leagueId: number; unlocked: string[] } {
  const now = Date.now()
  const unlocked: string[] = []

  db.exec('begin')
  try {
    // Invariant 17 filters by season, not by league: one other 2026-27 annata in
    // `auction` or `review` refuses the January listone to every league of the
    // season, naming a league that has nothing to do with the one being
    // repaired. In a copy that is a status column to move, not a rule to bend.
    if (!keepLocked) {
      for (const l of db
        .prepare(`select id, name from league where season_id = ? and status in ('auction','review')`)
        .all<{ id: number; name: string }>(SEASON)) {
        db.prepare('update league set status = ?, updated_at = ? where id = ?').run('closed', now, l.id)
        unlocked.push(l.name)
      }
    }

    const leagueUuid = randomUUID()
    const leagueId = Number(
      db
        .prepare(
          `insert into league
             (uuid, name, season_id, mode, auction_format, budget, min_bid, defense_modifier,
              scoring_weights, instance_role, status, current_turn_team_id, created_at, updated_at)
           values (?, ?, ?, 'classic', 'call', ?, ?, 0, null, 'admin', 'review', null, ?, ?)`,
        )
        .run(leagueUuid, LEAGUE_NAME, SEASON, BUDGET, MIN_BID, now, now).lastInsertRowid,
    )
    for (const role of ROLES) {
      db.prepare('insert into league_slot (league_id, role_code, slots) values (?, ?, ?)').run(
        leagueId,
        role,
        SLOTS[role],
      )
    }

    const teams = TEAMS.map((t, i) => {
      const uuid = randomUUID()
      const id = Number(
        db
          .prepare(
            `insert into fanta_team (uuid, league_id, name, manager, is_mine, order_index, color)
             values (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(uuid, leagueId, t.name, t.manager, i === MINE ? 1 : 0, i, t.color).lastInsertRowid,
      )
      return { id, uuid, name: t.name, manager: t.manager, orderIndex: i }
    })

    // Two pools per role: the ones the listone has already dropped, which the
    // release board must propose, and the live ones that fill everything else.
    const gone: Record<Role, PlayerRow[]> = { P: [], D: [], C: [], A: [] }
    const alive: Record<Role, PlayerRow[]> = { P: [], D: [], C: [], A: [] }
    for (const role of ROLES) {
      const wantGone = GONE_SLOTS.filter((g) => g.role === role).length
      const wantAlive = SLOTS[role] * TEAMS.length - wantGone
      gone[role] = playersOf(db, role, true, wantGone)
      alive[role] = playersOf(db, role, false, wantAlive)
      if (gone[role].length < wantGone) {
        throw new Error(
          `Solo ${gone[role].length} ${role} fuori dal listone ${SEASON}: ne ${wantGone === 1 ? 'serve' : 'servono'} ${wantGone}. ` +
            'Il fissato ha bisogno di giocatori con delisted_at in rosa: senza, la schermata degli svincoli non propone niente.',
        )
      }
      if (alive[role].length < wantAlive) {
        throw new Error(
          `Solo ${alive[role].length} ${role} vivi nel listone ${SEASON}: ne ${wantAlive === 1 ? 'serve' : 'servono'} ${wantAlive}.`,
        )
      }
    }

    const forced = new Map<string, PlayerRow>()
    for (const [i, g] of GONE_SLOTS.entries()) {
      const used = GONE_SLOTS.slice(0, i).filter((x) => x.role === g.role).length
      forced.set(`${g.team}:${g.role}:${g.slot}`, gone[g.role][used])
    }
    // Two rows of `GONE_SLOTS` sharing a team:role:slot key collapse into one
    // `Map` entry here, silently: `wantAlive` below still sizes its pool for
    // the array's nominal count, one player short of what the assignment loop
    // below will actually ask for, and that shortfall is what turns into
    // `Cannot read properties of undefined (reading 'id')` — a crash that
    // names no slot and reads as this script's own bug, not the data's.
    // Caught here, before that loop runs, with a message that names the gap.
    if (forced.size !== GONE_SLOTS.length) {
      throw new Error(
        `GONE_SLOTS ha ${GONE_SLOTS.length} righe ma solo ${forced.size} team:role:slot distinti: ` +
          'due righe puntano alla stessa casella e una si perde in silenzio.',
      )
    }

    const cursor: Record<Role, number> = { P: 0, D: 0, C: 0, A: 0 }
    let sequence = 0
    for (const role of ROLES) {
      for (let slot = 0; slot < SLOTS[role]; slot += 1) {
        for (let t = 0; t < TEAMS.length; t += 1) {
          const player = forced.get(`${t}:${role}:${slot}`) ?? alive[role][cursor[role]++]
          sequence += 1
          db.prepare(
            `insert into purchase
               (uuid, league_id, fanta_team_id, player_id, price, slot_role, sequence, created_at, updated_at)
             values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            randomUUID(),
            leagueId,
            teams[t].id,
            player.id,
            priceOf(t, role, slot),
            role,
            sequence,
            now,
            now,
          )
        }
      }
    }

    /* -- the crystallised version, with the production canonical form and hash */

    const content: SnapshotContent = {
      league: {
        uuid: leagueUuid,
        name: LEAGUE_NAME,
        seasonId: SEASON,
        mode: 'classic',
        auctionFormat: 'call',
        budget: BUDGET,
        minBid: MIN_BID,
        defenseModifier: false,
        slots: { ...SLOTS },
      },
      teams: teams.map((t) => ({
        uuid: t.uuid,
        name: t.name,
        manager: t.manager,
        orderIndex: t.orderIndex,
      })),
      // The same seven columns `buildContent` selects, in the same order, with
      // the same LEFT JOIN on the club — left and not inner, because with the
      // foreign keys off a broken club reference would make the purchase
      // disappear from the snapshot instead of arriving with `playerTeam` null.
      purchases: db
        .prepare(
          `select pu.uuid as uuid, ft.uuid as teamUuid, pl.identity_key as playerIdentityKey,
                  pl.name as playerName, sat.name as playerTeam, pu.price as price,
                  pu.slot_role as slotRole
             from purchase pu
             join fanta_team ft on ft.id = pu.fanta_team_id
             join player pl on pl.id = pu.player_id
             left join serie_a_team sat on sat.id = pl.serie_a_team_id
            where pu.league_id = ?
            order by pu.sequence asc`,
        )
        .all<SnapshotContent['purchases'][number]>(leagueId),
    }

    const hash = hashOf(content, (canonical) =>
      createHash('sha256').update(canonical, 'utf8').digest('hex'),
    )
    const instance = db
      .prepare('select uuid, label from app_instance where id = 1')
      .get<{ uuid: string; label: string | null }>()
    const snapshotUuid = randomUUID()
    const file: SnapshotFile = {
      format: SNAPSHOT_FORMAT,
      formatVersion: SNAPSHOT_FORMAT_VERSION,
      producedBy: {
        instanceUuid: instance?.uuid ?? randomUUID(),
        label: instance?.label ?? null,
        role: 'admin',
      },
      snapshot: { uuid: snapshotUuid, version: 1, createdAt: now, contentHash: hash },
      ...content,
    }
    // The production schema, not a hand check: a shape this rejects is a shape
    // the app would reject when it reads the version back.
    snapshotFileSchema.parse(file)

    db.prepare(
      `insert into league_snapshot
         (uuid, league_id, version, content, content_hash, produced_by, produced_role, note, created_at)
       values (?, ?, 1, ?, ?, ?, 'admin', null, ?)`,
    ).run(
      snapshotUuid,
      leagueId,
      JSON.stringify(file),
      hash,
      file.producedBy.label ?? file.producedBy.instanceUuid,
      now,
    )
    // What `crystallise` does last: the annata is closed by the version, not
    // before it.
    db.prepare('update league set status = ?, updated_at = ? where id = ?').run('closed', now, leagueId)

    db.exec('commit')
    return { leagueId, unlocked }
  } catch (e) {
    db.exec('rollback')
    throw e
  }
}

/* ----------------------------------------------------------------- verify */

type TeamLine = { orderIndex: number; name: string; buys: number; spent: number; distinct: number }

type Report = {
  teams: TeamLine[]
  buys: number
  distinctPrices: number
  max: number
  goneInRoster: number
  integrity: string
  orphans: number
  hash: string
}

/**
 * Everything read back from the database, and every claim of the docblock
 * refused if it does not hold.
 *
 * The refusals are the point. A fixture script that only printed numbers would
 * print them just as happily with the design broken — all prices at 1, no
 * delisted player in any roster — and those are exactly the two ways the
 * existing leagues are useless. Here the script stops.
 */
function verify(db: DatabaseSync, leagueId: number): Report {
  const teams = db
    .prepare(
      `select ft.order_index as orderIndex, ft.name as name, count(*) as buys,
              sum(pu.price) as spent, count(distinct pu.price) as distinct_
         from purchase pu join fanta_team ft on ft.id = pu.fanta_team_id
        where pu.league_id = ?
        group by ft.id
        order by ft.order_index`,
    )
    .all<{ orderIndex: number; name: string; buys: number; spent: number; distinct_: number }>(leagueId)
    .map((r) => ({ orderIndex: r.orderIndex, name: r.name, buys: r.buys, spent: r.spent, distinct: r.distinct_ }))

  if (teams.length !== TEAMS.length) {
    throw new Error(`${teams.length} squadre invece di ${TEAMS.length}: la board non cede alla lista di ripiego sotto le dieci.`)
  }

  /*
    I prezzi prima delle rose, e l'ordine è deliberato.

    «Ogni prezzo vale 1» rompe tutte e cinque le condizioni insieme, e quella che
    parla è la prima che si controlla. Il rifiuto utile è quello sulle due
    politiche — è la malattia di «Prova del giro», ed è la ragione per cui questo
    fissato esiste — mentre «due righe con la stessa cifra» descrive lo stesso
    guasto da più lontano. Messo dopo, il primo non scatterebbe mai: venticinque
    prezzi distinti hanno per forza un massimo ≥ 25, e `refundOf(25, …)` dà 25 e
    13. Sarebbe la guardia irraggiungibile per costruzione del `CLAUDE.md`.
  */
  const prices = db
    .prepare('select price from purchase where league_id = ?')
    .all<{ price: number }>(leagueId)
    .map((r) => r.price)
  const max = Math.max(...prices)
  if (refundOf(max, 'all') === refundOf(max, 'half')) {
    throw new Error(
      `refundOf(${max}, 'all') e refundOf(${max}, 'half') danno lo stesso numero: ` +
        'uno scambio fra le due politiche sarebbe invisibile, ed è la cifra che il dialogo del gesto 3 mostra come esempio.',
    )
  }
  if (max % 2 === 0) {
    throw new Error(
      `Il prezzo più alto è ${max}, pari: metà di un numero pari è una divisione esatta, e ` +
        "l'arrotondamento «al più vicino» della risposta 4 non si vede su nessuna schermata.",
    )
  }
  // The docblock promises «a unique maximum» (line 51): a second team paying the
  // same top price would still pass every check above it, refundOf included.
  const maxOccurrences = prices.filter((p) => p === max).length
  if (maxOccurrences !== 1) {
    throw new Error(
      `Il prezzo più alto ${max} compare ${maxOccurrences} volte, non una sola: non è più un massimo unico.`,
    )
  }
  if (!prices.some((p) => p >= 100)) throw new Error('Nessun prezzo a tre cifre: le larghezze delle colonne non sono osservabili.')
  if (!prices.some((p) => p >= 10 && p < 100)) throw new Error('Nessun prezzo a due cifre.')

  const slotsTotal = ROLES.reduce((n, r) => n + SLOTS[r], 0)
  for (const t of teams) {
    if (t.buys !== slotsTotal) throw new Error(`${t.name} ha ${t.buys} acquisti invece di ${slotsTotal}: la rosa non è piena.`)
    if (t.distinct !== t.buys) {
      throw new Error(
        `${t.name} ha ${t.distinct} prezzi distinti su ${t.buys}: due righe con la stessa cifra e uno scambio fra loro è invisibile.`,
      )
    }
    if (t.spent > BUDGET) throw new Error(`${t.name} ha speso ${t.spent} su un budget di ${BUDGET}.`)
  }

  const goneInRoster =
    db
      .prepare(
        `select count(*) as n from purchase pu join player pl on pl.id = pu.player_id
          where pu.league_id = ? and pl.delisted_at is not null`,
      )
      .get<{ n: number }>(leagueId)?.n ?? 0
  if (goneInRoster === 0) {
    throw new Error('Nessun giocatore in rosa è fuori dal listone: la schermata degli svincoli non propone niente.')
  }
  // Stricter than the check above: non-zero is not the same as exactly the
  // seven forced rows of `GONE_SLOTS`. A forced assignment that silently
  // missed its slot, or a delisted player that slipped into the `alive` pool,
  // would still pass the `=== 0` guard above and be caught only here.
  if (goneInRoster !== GONE_SLOTS.length) {
    throw new Error(
      `${goneInRoster} in rosa fuori dal listone contro ${GONE_SLOTS.length} righe in GONE_SLOTS: ` +
        'non tutte le righe forzate sono arrivate in una rosa, o ne è arrivata una in più.',
    )
  }

  // The stored file re-hashed. If this disagrees, what was written is not what
  // the app will read back.
  const stored = db
    .prepare('select content, content_hash as hash from league_snapshot where league_id = ? and version = 1')
    .get<{ content: string; hash: string }>(leagueId)
  if (!stored) throw new Error("L'annata non ha la versione 1: senza, l'invariante 22 non lascia aprire la riparazione.")
  const parsed = snapshotFileSchema.parse(JSON.parse(stored.content))
  const again = hashOf(
    { league: parsed.league, teams: parsed.teams, purchases: parsed.purchases },
    (canonical) => createHash('sha256').update(canonical, 'utf8').digest('hex'),
  )
  if (again !== stored.hash) throw new Error(`L'impronta salvata è ${stored.hash} e il contenuto salvato dà ${again}.`)

  return {
    teams,
    buys: prices.length,
    distinctPrices: new Set(prices).size,
    max,
    goneInRoster,
    integrity: db.prepare('pragma integrity_check').get<{ integrity_check: string }>()?.integrity_check ?? '?',
    orphans: db.prepare('pragma foreign_key_check').all().length,
    hash: stored.hash,
  }
}

/* ------------------------------------------------------------------ check */

/**
 * Read-only, for after the re-import of the January listone.
 *
 * Nothing in Vitest can look at this: the guardrail keeps the database out of
 * the tests. So the two questions the spec §13 asks by hand are asked here.
 */
function check(db: DatabaseSync): void {
  const hasArrived = db
    .prepare("select count(*) as n from pragma_table_info('player') where name = 'arrived_at'")
    .get<{ n: number }>()?.n
  const players = db
    .prepare(
      `select count(*) as total,
              sum(case when delisted_at is null then 1 else 0 end) as alive,
              sum(case when delisted_at is not null then 1 else 0 end) as gone
         from player where season_id = ?`,
    )
    .get<{ total: number; alive: number; gone: number }>(SEASON)
  const league = db
    .prepare('select id from league where name = ? and season_id = ?')
    .get<{ id: number }>(LEAGUE_NAME, SEASON)
  if (!league) throw new Error(`In questa copia non c'è nessuna «${LEAGUE_NAME}»: lancia lo script senza --check, prima.`)
  const goneInRoster =
    db
      .prepare(
        `select count(*) as n from purchase pu join player pl on pl.id = pu.player_id
          where pu.league_id = ? and pl.delisted_at is not null`,
      )
      .get<{ n: number }>(league.id)?.n ?? 0

  console.log(`\nListone ${SEASON}: ${players?.total} righe, ${players?.alive} vive, ${players?.gone} fuori`)
  if (!hasArrived) {
    console.log('  arrived_at: la colonna non c\'è ancora — la 0005 la applica l\'app al primo avvio')
  } else {
    const arrivals =
      db
        .prepare('select count(*) as n from player where season_id = ? and arrived_at > 0')
        .get<{ n: number }>(SEASON)?.n ?? 0
    console.log(`  arrivi (arrived_at > 0): ${arrivals}`)
    if (arrivals === 0) {
      console.log(
        '  ZERO. Se il listone di gennaio è stato importato, due cause possibili: la colonna non è\n' +
          '  ancora scritta da nessuna parte, oppure è il difetto del §4 — `arrivedAt` messo nei soli\n' +
          '  `values` lascia fuori i rientrati, e su questo listone i rientrati sono tutti.',
      )
    }
  }
  console.log(`  in rosa e fuori dal listone: ${goneInRoster}`)
}

/* ------------------------------------------------------------------- main */

function main(): void {
  const { dest, from, keepLocked, check: checkOnly } = parseArgs(process.argv.slice(2))
  // The name is not a typo: the app appends ' (dev)' to whatever
  // --user-data-dir says, so this is the folder it will actually open.
  const userData = `${dest} (dev)`

  if (checkOnly) {
    const db = new DatabaseSync(join(userData, 'fanta-help.db'), { readOnly: true })
    try {
      check(db)
    } finally {
      db.close()
    }
    console.log('')
    return
  }

  const dbPath = copyUserData(from, userData)
  const db = new DatabaseSync(dbPath)
  db.exec('pragma journal_mode = WAL')
  db.exec('pragma foreign_keys = ON')
  db.exec('pragma wal_checkpoint(TRUNCATE)')

  if (!db.prepare('select id from season where id = ?').get(SEASON)) {
    db.close()
    throw new Error(`Il listone ${SEASON} non è installato in ${from}.`)
  }

  let report: Report
  let leagueId: number
  let unlocked: string[]
  let queued: string[]
  try {
    const seeded = seed(db, keepLocked)
    leagueId = seeded.leagueId
    unlocked = seeded.unlocked
    report = verify(db, leagueId)
    queued = pending(db)
  } finally {
    db.close()
  }

  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

  console.log(`\nScritto in ${userData}`)
  console.log(`\nLega «${LEAGUE_NAME}» — ${SEASON}, closed, versione 1 cristallizzata (id ${leagueId})`)
  for (const t of report.teams) {
    console.log(
      `  ${t.orderIndex}  ${t.name.padEnd(16)} ${t.buys} acquisti · spesi ${t.spent} · in mano ${BUDGET - t.spent} · prezzi distinti ${t.distinct}`,
    )
  }
  console.log(`\n  acquisti ${report.buys}, prezzi distinti ${report.distinctPrices}, il più alto ${report.max}`)
  console.log(
    `  metà di ${report.max} fa ${refundOf(report.max, 'half')}, tutto fa ${refundOf(report.max, 'all')}`,
  )
  console.log(`  ${plural(report.goneInRoster, 'giocatore in rosa è', 'giocatori in rosa sono')} fuori dal listone`)
  console.log(`  impronta ${report.hash}`)
  console.log(`\n  integrity_check ${report.integrity}, righe orfane ${report.orphans}`)
  if (unlocked.length) {
    console.log(
      `\n  Portate a «closed» nella copia, per sbloccare l'import del listone:\n    ${unlocked.join(', ')}\n` +
        "  Nella copia e non nel database vero. Con --keep-locked restano dov'erano e l'import\n" +
        '  risponde DATASET_LOCKED nominandole, che è il rifiuto del gesto 1.',
    )
  }
  if (queued.length) console.log(`\n  Migrazioni che l'app applicherà al primo avvio: ${queued.join(', ')}`)

  console.log(`\nPer aprirla — «run.sh dev» e «npm run dev» NON la vedono: non prendono`)
  console.log(`--user-data-dir e aprono ~/.config/Fanta Help (dev), dove questa lega`)
  console.log(`non esiste. Copia queste due righe:\n`)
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
    `\nGli arrivi non ci sono ancora, ed è voluto: nascono da un gesto, non da una INSERT.\n` +
      `Nell'app aperta sulla copia — Impostazioni → Dati → importa un listone, scegli\n` +
      `  tools/dataset/input/Quotazioni_Fantacalcio_Stagione_2026_27.xlsx\n` +
      `e conferma la stagione ${SEASON}. Misurato su questa copia: 0 aggiunti, 24 rientrati,\n` +
      `31 usciti, di cui 14 in rosa. Poi:\n\n  npm run fixture:riparazione -- --check\n`,
  )
}

// Confronto di URL risolti, non `endsWith` su una stringa: un file che finisce
// per 'riparazione.ts' non è per forza questo.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (e) {
    console.error(`\n${e instanceof Error ? e.message : String(e)}\n`)
    process.exitCode = 1
  }
}
