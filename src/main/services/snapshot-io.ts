import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { and, eq, inArray, ne, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import type { Input, Output } from '@shared/contracts'
import { canCarryFrom, type ClassicRole } from '@shared/domain'
import { appError, DomainError, raise } from '@shared/errors'
import { snapshotFile, SNAPSHOT_FORMAT_VERSION, type SnapshotFile } from '@shared/snapshot'
import type { CellValue } from '@shared/sheet'
import { workbookSheets } from '@shared/workbook'
import type { Db } from '../db/client'
import { log } from './log'
import { readSnapshot } from './snapshot'
import {
  fantaTeam,
  league,
  leagueSeries,
  leagueSlot,
  leagueSnapshot,
  player,
  playerRelease,
  purchase,
  repairWindow,
  season,
  teamLineage,
} from '../db/schema'

/**
 * Export e import di una sessione, documento 2 §4.11 e documento 1 §2.
 *
 * Niente `electron` e niente `exceljs`: i dialoghi e la scrittura della cartella
 * di lavoro arrivano dal contesto. È la regola del contesto di `handlers.ts`, un
 * passo più in là, e non una necessità del test di copertura dei canali: con
 * exceljs resta verde, e `electron` lo fa cadere solo con l'installazione del
 * workflow di Release (le misure stanno nei commenti di `handlers.ts`).
 */

export type SnapshotIoContext = {
  db: Db
  /** Chi sta importando: `auction_log.actor_uuid` è l'uuid dell'istanza. */
  instanceUuid: string
  backup: () => Promise<string>
  /** Dove salvare. Null se il dialogo è stato annullato. */
  chooseSaveTo: (name: string) => Promise<string | null>
  /** Il file da importare. Null se annullato. */
  chooseSnapshot: () => Promise<string | null>
  /** L'altra metà del lettore XLSX: apre la cartella e la scrive. */
  writeGrid: (file: string, sheets: { name: string; rows: CellValue[][] }[]) => Promise<void>
}

/**
 * Il nome proposto nel dialogo di salvataggio.
 *
 * Porta lega, versione ed estensione perché di questi file se ne accumulano —
 * uno per versione e per formato — e in una cartella dei download «resoconto
 * (3).json» non dice più di quale lega sia. Gli spazi e i caratteri che i
 * filesystem non amano diventano trattini, e non è pignoleria: su Windows un
 * nome con `:` non si salva e il dialogo lo respinge senza spiegarsi.
 */
export function fileNameFor(leagueName: string, version: number, extension: string): string {
  const slug =
    leagueName
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase()
      .slice(0, 40) || 'annata'
  return `${slug}-v${version}.${extension}`
}

function requireSnapshot(ctx: SnapshotIoContext, leagueId: number, version?: number) {
  const found = readSnapshot(ctx.db, leagueId, version)
  if (!found) raise('SNAPSHOT_MISSING')
  return found
}

export async function exportJson(
  input: Input<'snapshot.exportJson'>,
  ctx: SnapshotIoContext,
): Promise<Output<'snapshot.exportJson'>> {
  const found = requireSnapshot(ctx, input.leagueId, input.version)
  const path = await ctx.chooseSaveTo(fileNameFor(found.file.league.name, found.version, 'json'))
  if (path === null) return null

  /**
   * Il file come è stato scritto allora, riletto e reindentato — non ricostruito
   * dal database di adesso.
   *
   * `readSnapshot` legge la colonna `content`, che è la copia congelata. Se la
   * lega nel frattempo è stata riaperta e cambiata, questo file continua a dire
   * quello che diceva, e la sua impronta continua a tornare. È l'unica cosa che
   * rende confrontabili due export fatti da due macchine.
   */
  await writeFile(path, `${JSON.stringify(found.file, null, 2)}\n`, 'utf8')
  return { path }
}

export async function exportXlsx(
  input: Input<'snapshot.exportXlsx'>,
  ctx: SnapshotIoContext,
): Promise<Output<'snapshot.exportXlsx'>> {
  const found = requireSnapshot(ctx, input.leagueId, input.version)
  const path = await ctx.chooseSaveTo(fileNameFor(found.file.league.name, found.version, 'xlsx'))
  if (path === null) return null

  await ctx.writeGrid(path, workbookSheets(found.file))
  return { path }
}

/* ---------------------------------------------------------------- import */

/** Quanti nomi si scrivono per esteso prima di contarli e basta. */
const NAMES_SHOWN = 5

/** L'elenco troncato, in un posto solo: due tronchi diversi sono due liste. */
function names(all: readonly string[]): string {
  return all.slice(0, NAMES_SHOWN).join(', ') + (all.length > NAMES_SHOWN ? '…' : '')
}

async function readSnapshotFile(filePath: string): Promise<SnapshotFile> {
  let text: string
  try {
    text = await readFile(filePath, 'utf8')
  } catch {
    raise('SNAPSHOT_UNREADABLE')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    raise('SNAPSHOT_UNREADABLE')
  }

  /**
   * La versione del formato si guarda **prima** dello schema.
   *
   * Un file più nuovo fallirebbe la validazione su un campo che questa app non
   * conosce, e direbbe «non ha la forma di un resoconto» a un file che ce l'ha
   * benissimo — solo più avanti. Il documento 4 §4 fissa la regola nell'altro
   * verso: un campo aggiunto è additivo e il lettore lo tratta come opzionale,
   * quindi `formatVersion` sale solo quando qualcosa di obbligatorio cambia, ed
   * è esattamente il caso in cui non si può leggere.
   */
  const declared = (parsed as { formatVersion?: unknown })?.formatVersion
  if (typeof declared === 'number' && declared > SNAPSHOT_FORMAT_VERSION) {
    raise('SNAPSHOT_FORMAT_TOO_NEW', { found: declared, known: SNAPSHOT_FORMAT_VERSION })
  }

  const check = snapshotFile.safeParse(parsed)
  if (!check.success) raise('SNAPSHOT_INVALID')
  return check.data
}

/**
 * I vincoli che lo schema zod non sa esprimere e le tabelle sì.
 *
 * La convenzione «Errori» del `CLAUDE.md` in una riga: «se una tabella ha un
 * `UNIQUE`, lo schema che la alimenta deve averlo». `fanta_team` è unica su
 * `(league_id, name)` e su `(league_id, order_index)`, `purchase` su
 * `(league_id, player_id)`, `player_release` su `(window_id, player_id)`: un
 * file che li viola passa la validazione, arriva fino a dentro la transazione,
 * e torna al renderer come `UNKNOWN` — «Qualcosa non ha funzionato» — dopo che
 * l'anteprima aveva detto di sì.
 *
 * Lo stesso vale per gli uuid: `purchase.uuid` e `player_release.uuid` sono
 * UNIQUE su tutto il database, e un file con due acquisti o due svincoli con lo
 * stesso uuid è altrettanto rotto. Ma **il controllo qui è solo dentro il
 * file**, come già per gli uuid delle squadre qui sopra: un uuid che
 * collide con un'altra lega del database resta fuori da questa funzione, e va
 * detto qui perché senza dichiararlo il prossimo lettore la crederebbe
 * completa.
 *
 * Non è un caso di scuola per il fatto che l'app non produce file simili: un
 * import esiste per leggere file che non ha scritto lui.
 */
function incoherent(file: SnapshotFile): ReturnType<typeof appError> | null {
  const names = new Set<string>()
  const orders = new Set<number>()
  const uuids = new Set<string>()
  for (const team of file.teams) {
    if (names.has(team.name) || orders.has(team.orderIndex) || uuids.has(team.uuid)) {
      return appError('SNAPSHOT_DUPLICATE_TEAM', { name: team.name })
    }
    names.add(team.name)
    orders.add(team.orderIndex)
    uuids.add(team.uuid)
  }

  const bought = new Set<string>()
  const purchaseUuids = new Set<string>()
  for (const purchased of file.purchases) {
    if (!uuids.has(purchased.teamUuid)) {
      return appError('SNAPSHOT_UNKNOWN_TEAM', { what: 'purchase' })
    }
    if (bought.has(purchased.playerIdentityKey)) {
      return appError('SNAPSHOT_DUPLICATE_PLAYER', { name: purchased.playerName })
    }
    // Il gemello di `purchase.uuid` UNIQUE, da T18: nessun codice suo, perché
    // un acquisto ripetuto per uuid non ha un'azione dall'altra parte più di
    // quanto ne abbia un rimborso più grande del prezzo qui sotto.
    if (purchaseUuids.has(purchased.uuid)) return appError('SNAPSHOT_INVALID')
    bought.add(purchased.playerIdentityKey)
    purchaseUuids.add(purchased.uuid)
  }

  /**
   * Gli svincoli, con i vincoli che stanno nelle tabelle e non nello zod.
   *
   * `idx_release_player` è UNIQUE su `(window_id, player_id)` e in un file c'è
   * al più una finestra, quindi il gemello è «nessun giocatore svincolato due
   * volte» — ed è per questo che l'insieme è **suo**, e non quello degli
   * acquisti qui sopra: un giocatore può stare in tutte e due le liste, e non è
   * un file rotto. È la fotografia di un riacquisto nella finestra, o di
   * un'assegnazione in revisione a finestra chiusa — i due casi che il
   * commento di `SNAPSHOT_DUPLICATE_RELEASE` in `errors.ts` nomina — e questo
   * codice non li guarda.
   *
   * I tre numeri sono i CHECK di `player_release_refund`,
   * `player_release_price_paid` e `repair_window_min_bid`. Non hanno un codice
   * loro: le altre frasi di questa famiglia dicono cosa fare — importa l'altro
   * listone, chiedi il file giusto — mentre «il rimborso è più grande del
   * prezzo» non ha nessuna azione dall'altra parte. È un file rotto, e
   * `SNAPSHOT_INVALID` è la frase che lo dice. Senza questa guardia arriverebbe
   * da dentro la transazione come `UNKNOWN`, dopo che l'anteprima aveva detto
   * di sì.
   */
  if (file.repair !== undefined) {
    if (file.repair.minBid < 1) return appError('SNAPSHOT_INVALID')
    const released = new Set<string>()
    const releaseUuids = new Set<string>()
    for (const release of file.repair.releases) {
      if (!uuids.has(release.teamUuid)) {
        return appError('SNAPSHOT_UNKNOWN_TEAM', { what: 'release' })
      }
      if (release.pricePaid < 0 || release.refund < 0 || release.refund > release.pricePaid) {
        return appError('SNAPSHOT_INVALID')
      }
      if (released.has(release.playerIdentityKey)) {
        return appError('SNAPSHOT_DUPLICATE_RELEASE', { name: release.playerName })
      }
      // Il gemello di `idx_release_player` dal lato dell'uuid: due svincoli con
      // lo stesso uuid e giocatori diversi passerebbero il controllo qui sopra
      // e morirebbero nella transazione come `UNKNOWN`.
      if (releaseUuids.has(release.uuid)) return appError('SNAPSHOT_INVALID')
      released.add(release.playerIdentityKey)
      releaseUuids.add(release.uuid)
    }
  }

  return null
}

/**
 * Cosa l'import troverebbe, senza scrivere niente.
 *
 * Le due domande che decidono tutto — il listone c'è? i giocatori ci sono? — si
 * fanno qui e nell'import con la stessa funzione, così la schermata non può
 * promettere un import che poi fallisce.
 */
function inspect(
  file: SnapshotFile,
  db: Pick<Db, 'select'>,
): { ids: Map<string, number>; missing: string[]; refusal: ReturnType<typeof appError> | null } {
  const ids = new Map<string, number>()
  const missing: string[] = []

  const broken = incoherent(file)
  if (broken) return { ids, missing, refusal: broken }

  const installed = db.select().from(season).where(eq(season.id, file.league.seasonId)).get()
  if (!installed) {
    return {
      ids,
      missing,
      refusal: appError('SNAPSHOT_SEASON_MISSING', { seasonId: file.league.seasonId }),
    }
  }

  /**
   * Dentro la stagione della lega, e non per sola chiave d'identità.
   *
   * `identity_key` è `fc-<sourceId>`, cioè **la stessa chiave per lo stesso
   * giocatore in ogni stagione** — è tutto il punto della riconciliazione del
   * documento 4 §5 — e più listoni convivono nello stesso database. Senza il
   * filtro, la ricerca torna una riga per stagione e la mappa tiene l'ultima:
   * l'acquisto finirebbe agganciato al giocatore di un altro anno, con l'altro
   * club e magari l'altro ruolo. Cadrebbero l'invariante 7 e la 6 insieme, in
   * silenzio, e ricristallizzando uscirebbe un'impronta diversa da quella del
   * file — cioè il contrario di ciò per cui l'export esiste.
   *
   * E si vede provandolo, al contrario di quel che questa riga ha detto fino
   * all'8 settembre 2026: il database di sviluppo ha **quattro** stagioni
   * (2023-24 → 2026-27), 2186 righe `player` e 595 `identity_key` presenti in
   * più di una — quindi senza il filtro la mappa qui sotto terrebbe davvero la
   * riga dell'anno sbagliato. Si rimisura senza `sqlite3`, che qui non è
   * installato: `node:sqlite` sulla copia di `~/.config/Fanta Help (dev)/`,
   * portandosi dietro anche `-wal` e `-shm` o il file si dichiara corrotto.
   */
  /**
   * Le chiavi degli acquisti **e degli svincoli**.
   *
   * Uno svincolato per costruzione non sta fra gli acquisti — lo svincolo
   * cancella la riga — quindi guardando i soli acquisti l'anteprima direbbe
   * «nessun giocatore mancante» su un file che nomina gente che il listone
   * locale non ha, e l'import lo scoprirebbe solo dentro la transazione, dove la
   * guardia degli svincoli risponde `SNAPSHOT_INVALID`: la frase sbagliata, su un
   * file ben formato, dopo un sì.
   */
  const named = [...file.purchases, ...(file.repair?.releases ?? [])]
  const keys = [...new Set(named.map((p) => p.playerIdentityKey))]
  const roles = new Map<string, string>()
  if (keys.length > 0) {
    for (const row of db
      .select({ id: player.id, key: player.identityKey, role: player.roleClassic })
      .from(player)
      .where(and(inArray(player.identityKey, keys), eq(player.seasonId, file.league.seasonId)))
      .all()) {
      ids.set(row.key, row.id)
      roles.set(row.key, row.role)
    }
  }

  const changedRole: string[] = []
  for (const bought of file.purchases) {
    if (!ids.has(bought.playerIdentityKey)) {
      missing.push(bought.playerName)
      continue
    }
    // Invariante 6: `slot_role` deve coincidere col ruolo del giocatore, e qui
    // il ruolo arriva dal file mentre il giocatore è quello locale. Se il
    // listone nel frattempo ha cambiato ruolo a qualcuno, le due cose non
    // possono stare insieme: tenere il file romperebbe l'invariante, tenere il
    // listone darebbe una lega che non corrisponde più all'impronta del file.
    if (roles.get(bought.playerIdentityKey) !== bought.slotRole) {
      changedRole.push(`${bought.playerName} (${bought.slotRole} → ${roles.get(bought.playerIdentityKey)})`)
    }
  }

  /**
   * Gli svincoli cercano il giocatore e **non** il suo ruolo.
   *
   * L'invariante 6 lega `purchase.slot_role` al ruolo del giocatore, e il ciclo
   * qui sopra la difende. Per uno svincolo quella regola non esiste, ed è
   * deliberato: `player_release.slot_role` è congelato apposta perché l'upsert
   * del listone riscrive `player.role_classic`, e uno svincolo riletto a marzo
   * deve continuare a dire quale slot si era liberato allora. Confrontarlo col
   * listone di adesso rifiuterebbe un file corretto — che è il difetto opposto,
   * e più difficile da vedere, di quello che il ciclo sopra previene.
   */
  const purchasedKeys = new Set(file.purchases.map((p) => p.playerIdentityKey))
  for (const released of file.repair?.releases ?? []) {
    // Un giocatore ricomprato, o assegnato in revisione dopo lo svincolo, sta in
    // tutte e due le liste con la stessa chiave: il ciclo degli acquisti qui sopra
    // l'ha già contato una volta, se manca, e ricontarlo qui direbbe «2 giocatori»
    // per uno solo.
    if (purchasedKeys.has(released.playerIdentityKey)) continue
    if (!ids.has(released.playerIdentityKey)) missing.push(released.playerName)
  }

  if (missing.length === 0 && changedRole.length > 0) {
    return {
      ids,
      missing,
      refusal: appError('SNAPSHOT_ROLE_CHANGED', {
        n: changedRole.length,
        seasonId: file.league.seasonId,
        names: names(changedRole),
      }),
    }
  }

  return {
    ids,
    missing,
    refusal:
      missing.length === 0
        ? null
        : appError('SNAPSHOT_PLAYERS_MISSING', {
            n: missing.length,
            seasonId: file.league.seasonId,
            names: names(missing),
          }),
  }
}

/* ------------------------------------------------------- i fili fra annate */

/**
 * Un filo di appaiamento visto dalle due estremità, con l'annata di ciascuna.
 *
 * Per **uuid** e non per id, ed è tutto il punto: `importSnapshot` cancella la
 * riga `league` e la ricrea, quindi le squadre della lega sostituita prendono
 * id nuovi. `fanta_team.uuid` è uno dei quattro campi che lo snapshot porta
 * (`snapshotTeam` in `shared/snapshot.ts`), è stabile fra le due macchine, ed è
 * il solo ponte fra la squadra di prima e quella di dopo.
 *
 * Le due annate viaggiano insieme al filo perché l'invariante 19 le confronta,
 * e rileggerle una per filo sarebbe una query dentro un ciclo per un dato che
 * la join ha già in mano.
 */
type Thread = {
  teamId: number
  teamUuid: string
  teamLeagueId: number
  teamSeriesId: number | null
  teamSeasonId: string
  ancestorId: number
  ancestorUuid: string
  ancestorLeagueId: number
  ancestorSeriesId: number | null
  ancestorSeasonId: string
  createdAt: number
}

// `team_lineage` è una tabella che punta due volte a `fanta_team`, e ognuna
// delle due porta con sé la sua `league`: senza alias la stessa tabella
// comparirebbe quattro volte nella FROM con lo stesso nome.
const heir = alias(fantaTeam, 'heir')
const forebear = alias(fantaTeam, 'forebear')
const heirLeague = alias(league, 'heir_league')
const forebearLeague = alias(league, 'forebear_league')

/**
 * I fili che toccano le squadre di questa annata, da un lato o dall'altro.
 *
 * Tutti e due i lati, e non solo quelli in entrata: `team_lineage` ha
 * `ON DELETE cascade` su `team_id` **e** su `carried_from_team_id`, quindi
 * cancellare questa lega si porta via anche il filo di un'annata successiva che
 * a una sua squadra ci puntava. È la metà che si dimentica, perché la riga che
 * sparisce non appartiene alla lega che stai sostituendo.
 */
function threadsTouching(db: Pick<Db, 'select'>, leagueId: number): Thread[] {
  return db
    .select({
      teamId: heir.id,
      teamUuid: heir.uuid,
      teamLeagueId: heir.leagueId,
      teamSeriesId: heirLeague.seriesId,
      teamSeasonId: heirLeague.seasonId,
      ancestorId: forebear.id,
      ancestorUuid: forebear.uuid,
      ancestorLeagueId: forebear.leagueId,
      ancestorSeriesId: forebearLeague.seriesId,
      ancestorSeasonId: forebearLeague.seasonId,
      createdAt: teamLineage.createdAt,
    })
    .from(teamLineage)
    .innerJoin(heir, eq(heir.id, teamLineage.teamId))
    .innerJoin(forebear, eq(forebear.id, teamLineage.carriedFromTeamId))
    .innerJoin(heirLeague, eq(heirLeague.id, heir.leagueId))
    .innerJoin(forebearLeague, eq(forebearLeague.id, forebear.leagueId))
    .where(or(eq(heir.leagueId, leagueId), eq(forebear.leagueId, leagueId)))
    .all()
}

/**
 * L'annata sostituita **come sarà dopo l'import**: l'unica cosa che i fili
 * guardano.
 *
 * `leagueId` è il vecchio id nell'anteprima e il nuovo nell'import, e la
 * differenza non cambia nessuna risposta: `canCarryFrom` lo usa solo per
 * confrontare le due estremità **fra loro**, e ciascuna delle due letture è
 * coerente con sé stessa. `oldLeagueId` invece resta quello di prima, perché
 * serve a riconoscere quale estremità del filo sta nella lega che sparisce.
 *
 * `seasonId` viene dal **file**, non dalla riga locale: un file con lo stesso
 * uuid può portare un'altra stagione, ed è proprio il caso in cui un filo
 * legittimo smette di esserlo.
 */
type Rebuilt = {
  leagueId: number
  oldLeagueId: number
  seriesId: number | null
  seasonId: string
  /** Gli uuid delle squadre che il file riporta: chi non c'è, non torna. */
  uuids: Set<string>
}

function rebuilt(
  replaced: { id: number; seriesId: number | null },
  file: SnapshotFile,
  newLeagueId: number,
): Rebuilt {
  return {
    leagueId: newLeagueId,
    oldLeagueId: replaced.id,
    seriesId: replaced.seriesId,
    seasonId: file.league.seasonId,
    uuids: new Set(file.teams.map((t) => t.uuid)),
  }
}

/**
 * Il filo regge la sostituzione?
 *
 * Due modi di non reggere, contati insieme perché a schermo sono la stessa
 * frase. Il primo: l'estremità che sta nella lega sostituita non è fra le
 * squadre del file, quindi dopo l'import quella squadra non esiste più — è il
 * caso della squadra sciolta o rinominata via export. Il secondo: la squadra
 * torna, ma il file porta un'altra stagione per l'annata, e allora l'antenata
 * può non essere più precedente. La seconda regola non è scritta qui: la decide
 * `canCarryFrom` in `domain.ts`, che è l'invariante 19 e ha i suoi test.
 */
function threadHolds(thread: Thread, after: Rebuilt): boolean {
  const side = (
    leagueId: number,
    uuid: string,
    seriesId: number | null,
    seasonId: string,
  ): { leagueId: number; seriesId: number | null; seasonId: string } | null => {
    if (leagueId !== after.oldLeagueId) return { leagueId, seriesId, seasonId }
    if (!after.uuids.has(uuid)) return null
    return { leagueId: after.leagueId, seriesId: after.seriesId, seasonId: after.seasonId }
  }

  const team = side(thread.teamLeagueId, thread.teamUuid, thread.teamSeriesId, thread.teamSeasonId)
  const ancestor = side(
    thread.ancestorLeagueId,
    thread.ancestorUuid,
    thread.ancestorSeriesId,
    thread.ancestorSeasonId,
  )
  if (team === null || ancestor === null) return false
  return canCarryFrom(team, ancestor).ok
}

/**
 * I due numeri che l'anteprima stampa, con la stessa funzione che l'import
 * esegue.
 *
 * Come `inspect` per i giocatori: due conti scritti separatamente sono due
 * conti, e la schermata prometterebbe un numero che l'import poi non rispetta.
 */
function threadCount(
  replaced: { id: number; seriesId: number | null; threads: readonly Thread[] },
  file: SnapshotFile,
  newLeagueId: number,
): { pairings: number; pairingsBroken: number } {
  const after = rebuilt(replaced, file, newLeagueId)
  return {
    pairings: replaced.threads.length,
    pairingsBroken: replaced.threads.filter((t) => !threadHolds(t, after)).length,
  }
}

/**
 * L'annata che il file porta entra in una lega che ha già quella stagione?
 *
 * `idx_series_season` è UNIQUE su `(series_id, season_id)`, e il file può
 * portare una stagione diversa da quella della riga che sostituisce: l'uuid è
 * lo stesso, la stagione no. Non è un caso di scuola per il fatto che l'app non
 * produce file simili — un import esiste per leggere file che non ha scritto
 * lui, ed è la stessa ragione che ha fatto nascere `incoherent` qui sopra.
 *
 * Senza questa guardia il vincolo scatterebbe da **dentro** la transazione,
 * come `UNIQUE constraint failed`, e arriverebbe al renderer come `UNKNOWN` —
 * «Qualcosa non ha funzionato» — dopo che l'anteprima aveva dichiarato il file
 * buono. È la convenzione «Errori» del CLAUDE.md parola per parola: se una
 * tabella ha un UNIQUE, lo schema che la alimenta deve averlo.
 *
 * **Torna il rifiuto, non lo lancia**, e vale per tutti e due i suoi rami.
 * La chiama anche `previewSnapshot`, che di mestiere *mostra* perché un file
 * non entrerebbe e non fallisce mai: un `raise` qui ucciderebbe l'anteprima
 * con un'eccezione proprio nel caso per cui il codice esiste. Il ramo
 * `SERIES_MISSING` è quello stretto — la serie cancellata fra la lettura di
 * `existing` e questa, che `ON DELETE set null` rende impossibile da lasciare
 * scritta ma non da vedere a metà — e lanciarlo dall'anteprima sarebbe l'unico
 * modo che quel caso ha di arrivare al renderer come `UNKNOWN`. Chi scrive
 * — `importSnapshot` — lo rilancia lui come `DomainError`, che è già la sua
 * forma per il rifiuto di `inspect`.
 */
function seriesConflict(
  db: Pick<Db, 'select'>,
  replaced: { id: number; seriesId: number | null },
  file: SnapshotFile,
): ReturnType<typeof appError> | null {
  if (replaced.seriesId === null) return null

  const clash = db
    .select({ id: league.id })
    .from(league)
    .where(
      and(
        eq(league.seriesId, replaced.seriesId),
        eq(league.seasonId, file.league.seasonId),
        ne(league.id, replaced.id),
      ),
    )
    .get()
  if (!clash) return null

  const series = db
    .select({ name: leagueSeries.name })
    .from(leagueSeries)
    .where(eq(leagueSeries.id, replaced.seriesId))
    .get()
  if (!series) return appError('SERIES_MISSING')

  return appError('SEASON_TAKEN_IN_SERIES', {
    seasonId: file.league.seasonId,
    name: series.name,
  })
}

/** La lega locale che questo file sostituirebbe, se c'è. */
type Replaced = {
  id: number
  name: string
  seriesId: number | null
  purchases: number
  versions: number
  threads: Thread[]
}

function existing(db: Pick<Db, 'select'>, uuid: string): Replaced | null {
  const row = db
    .select({ id: league.id, name: league.name, seriesId: league.seriesId })
    .from(league)
    .where(eq(league.uuid, uuid))
    .get()
  if (!row) return null

  const purchases = db.select().from(purchase).where(eq(purchase.leagueId, row.id)).all().length
  const versions = db
    .select()
    .from(leagueSnapshot)
    .where(eq(leagueSnapshot.leagueId, row.id))
    .all().length
  return {
    id: row.id,
    name: row.name,
    seriesId: row.seriesId,
    purchases,
    versions,
    threads: threadsTouching(db, row.id),
  }
}

export async function previewSnapshot(
  input: Input<'snapshot.preview'>,
  ctx: SnapshotIoContext,
): Promise<Output<'snapshot.preview'>> {
  const file = await readSnapshotFile(input.filePath)
  const { missing, refusal } = inspect(file, ctx.db)
  const replaced = existing(ctx.db, file.league.uuid)

  // L'id nuovo qui non esiste — non si sta inserendo niente — e il vecchio dà
  // le stesse risposte: `threadHolds` lo usa solo per confrontare le due
  // estremità fra loro.
  const replaces =
    replaced === null
      ? null
      : {
          name: replaced.name,
          purchases: replaced.purchases,
          versions: replaced.versions,
          ...threadCount(replaced, file, replaced.id),
        }

  return {
    file: input.filePath,
    leagueName: file.league.name,
    seasonId: file.league.seasonId,
    version: file.snapshot.version,
    contentHash: file.snapshot.contentHash,
    createdAt: file.snapshot.createdAt,
    producedBy: file.producedBy.label,
    teams: file.teams.length,
    purchases: file.purchases.length,
    missing: missing.slice(0, NAMES_SHOWN),
    missingTotal: missing.length,
    replaces,
    // I rifiuti di `inspect` per primi: parlano del file, e un file illeggibile
    // rende irrilevante dove finirebbe. `seriesConflict` torna un rifiuto e non
    // lo lancia mai, che è ciò che permette a questa riga di esistere: una
    // anteprima risponde, anche quando la risposta è un no.
    refusal: refusal ?? (replaced === null ? null : seriesConflict(ctx.db, replaced, file)),
  }
}

/**
 * La sessione entra, intera.
 *
 * La lega atterra **cristallizzata**, con la riga di `league_snapshot` scritta
 * dal file: versione, data e impronta originali. Le due macchine restano
 * d'accordo su cosa sia «la versione 3», che è tutto il motivo per cui
 * l'impronta esiste — e riprendere il lavoro è la riapertura del §4.11, che
 * esiste già. Una lega importata in `review` avrebbe perso proprio quel numero.
 *
 * Il backup viene prima, ed è quello con la rotazione a dieci che usa l'import
 * del listone: sostituire una lega cancella acquisti e versioni locali, e
 * l'unica rete sotto è quella.
 *
 * **La cancellazione tocca più di quello che questo file scrive.** La cascata
 * porta via squadre, acquisti, obiettivi, piani e snapshot — e da quando esiste
 * la lega pluriennale anche il `series_id` dell'annata e ogni riga di
 * `team_lineage` che tocchi una sua squadra, in entrata *o* in uscita, perché
 * `ON DELETE cascade` sta su tutti e due i lati. Quelle due cose il file non le
 * porta: non sono nel formato. Si leggono qui prima della cancellazione, per
 * uuid, e si riscrivono dopo l'inserimento — quelle che ancora reggono. Le altre
 * l'anteprima le ha già contate.
 *
 * La stessa cascata porta via la finestra di riparazione e i suoi svincoli, per
 * `repair_window.league_id` e poi per `player_release.window_id`: per questo gli
 * uuid degli svincoli del file non collidono con quelli della lega sostituita,
 * che muore in questa stessa transazione.
 */
export async function importSnapshot(
  input: Input<'snapshot.import'>,
  ctx: SnapshotIoContext,
): Promise<Output<'snapshot.import'>> {
  const file = await readSnapshotFile(input.filePath)
  const { ids, refusal } = inspect(file, ctx.db)
  if (refusal) throw new DomainError(refusal)

  const backup = await ctx.backup()

  return ctx.db.transaction((tx) => {
    const replaced = existing(tx, file.league.uuid)

    /**
     * Rivalidata qui e non solo nell'anteprima.
     *
     * Fra le due c'è `ctx.backup()`, che è un `await`, e `ipcMain.handle` non
     * serializza le invoke: una guardia separata dalla sua scrittura da
     * un'attesa protegge il passato. È la convenzione «Scrittura» del
     * CLAUDE.md, e qui il passato è una lega che nel frattempo può essere stata
     * attaccata a una serie da un'altra finestra.
     *
     * `seriesConflict` torna il rifiuto perché l'anteprima lo mostra; qui, dove
     * si scrive, va lanciato — è la stessa forma che la riga sopra dà al
     * rifiuto di `inspect`.
     */
    if (replaced) {
      const clash = seriesConflict(tx, replaced, file)
      if (clash) throw new DomainError(clash)
    }

    // Letti **prima** della cancellazione: dopo non esistono più.
    const threads = replaced ? replaced.threads : []
    const seriesId = replaced ? replaced.seriesId : null
    const oldLeagueId = replaced ? replaced.id : 0

    if (replaced) tx.delete(league).where(eq(league.id, replaced.id)).run()

    const now = Date.now()
    const leagueId = tx
      .insert(league)
      .values({
        uuid: file.league.uuid,
        name: file.league.name,
        seasonId: file.league.seasonId,
        /**
         * La serie torna dov'era, e nell'INSERT invece che in un UPDATE dopo.
         *
         * Siamo dentro la transazione, quindi le due strade sono la stessa cosa
         * per chiunque guardi da fuori; una scrittura sola però non lascia una
         * riga che per un istante non appartiene a nessuna lega, e non c'è un
         * secondo statement che un domani qualcuno possa spostare fuori.
         *
         * `idx_series_season` non può scattare qui: la riga omonima è stata
         * cancellata in questa stessa transazione, e l'altra annata della
         * stessa serie sulla stessa stagione l'ha già rifiutata
         * `seriesConflict` col proprio codice.
         */
        seriesId,
        mode: file.league.mode,
        auctionFormat: file.league.auctionFormat,
        budget: file.league.budget,
        minBid: file.league.minBid,
        defenseModifier: file.league.defenseModifier ? 1 : 0,
        /**
         * `admin` e non il ruolo del file. `producedBy.role` dice chi ha
         * prodotto *quello snapshot*, che è un fatto di quel file; il ruolo
         * della lega dice cosa può fare questa installazione, ed è un fatto di
         * questa macchina. Importare una sessione prodotta da un partecipante
         * non degrada chi la importa.
         */
        instanceRole: 'admin',
        status: 'closed',
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: league.id })
      .get().id

    for (const role of ['P', 'D', 'C', 'A'] as ClassicRole[]) {
      tx.insert(leagueSlot).values({ leagueId, roleCode: role, slots: file.league.slots[role] }).run()
    }

    const teamIds = new Map<string, number>()
    for (const team of file.teams) {
      const id = tx
        .insert(fantaTeam)
        .values({
          uuid: team.uuid,
          leagueId,
          name: team.name,
          manager: team.manager,
          isMine: 0,
          orderIndex: team.orderIndex,
        })
        .returning({ id: fantaTeam.id })
        .get().id
      teamIds.set(team.uuid, id)
    }

    /**
     * I fili ricuciti, dopo che le squadre hanno ripreso un id.
     *
     * `createdAt` è quello originale e non `now`: l'appaiamento è stato deciso
     * quel giorno, e un import non è una decisione nuova.
     */
    let rewired = 0
    for (const thread of threads) {
      if (!threadHolds(thread, rebuilt({ id: oldLeagueId, seriesId }, file, leagueId))) continue
      const teamId =
        thread.teamLeagueId === oldLeagueId ? teamIds.get(thread.teamUuid) : thread.teamId
      const carriedFromTeamId =
        thread.ancestorLeagueId === oldLeagueId
          ? teamIds.get(thread.ancestorUuid)
          : thread.ancestorId
      // Nessuno dei due può mancare: `threadHolds` ha già preteso che l'uuid
      // dell'estremità sostituita sia fra le squadre del file, e ogni squadra
      // del file è appena stata inserita qui sopra.
      if (teamId === undefined || carriedFromTeamId === undefined) raise('SNAPSHOT_INVALID')
      tx.insert(teamLineage).values({ teamId, carriedFromTeamId, createdAt: thread.createdAt }).run()
      rewired += 1
    }

    let sequence = 0
    for (const bought of file.purchases) {
      const teamId = teamIds.get(bought.teamUuid)
      const playerId = ids.get(bought.playerIdentityKey)
      // Nessuno dei due può mancare: `inspect` ha già rifiutato per i giocatori,
      // e una squadra che il file nomina senza elencarla renderebbe il file
      // incoerente con sé stesso.
      if (teamId === undefined || playerId === undefined) raise('SNAPSHOT_INVALID')
      sequence += 1
      tx.insert(purchase)
        .values({
          uuid: bought.uuid,
          leagueId,
          fantaTeamId: teamId,
          playerId,
          price: bought.price,
          slotRole: bought.slotRole,
          sequence,
          createdAt: now,
          updatedAt: now,
        })
        .run()
    }

    /**
     * La riparazione, dopo le squadre e dopo gli acquisti.
     *
     * Dopo perché entrambe le chiavi esterne di `player_release` guardano lì —
     * `fanta_team_id` e, per il tramite della finestra, la lega — e perché
     * `base_sequence` si legge dal ciclo appena finito.
     *
     * **`phase: 'done'`** e non altro: il file è una fotografia
     * cristallizzata, e una finestra che atterrasse in `release` o in `bidding`
     * prometterebbe uno svincolo o un acquisto dentro una lega che entra
     * `closed`. `opened_from: 'closed'` per la stessa ragione, ed è l'unica
     * risposta che non mente: da `done` non si annulla più niente, quindi quel
     * campo qui è memoria e non un'uscita.
     *
     * **L'uuid della finestra nasce qui.** Non sta nel file — `snapshotRepair`
     * porta le regole e gli svincoli, non l'identità della riga — e non serve
     * che le due macchine siano d'accordo: quell'uuid non entra nell'impronta,
     * al contrario di quelli degli svincoli, che il file porta e che
     * `canonicalize` ordina.
     *
     * **I tre timbri sono `snapshot.createdAt`**, che sta nella busta e non nel
     * contenuto: l'orario vero non è nel file perché nessun timestamp entra
     * nell'impronta — con `closedAt` dentro, due macchine che registrano la
     * stessa riparazione darebbero due `contentHash` diversi. Uguali fra loro
     * soddisfano `repair_window_phase_times`, che a fase `done` pretende
     * entrambi non nulli, ed è un CHECK immediato: fase e timbri devono
     * viaggiare nello stesso INSERT.
     */
    if (file.repair !== undefined) {
      const stamp = file.snapshot.createdAt
      const windowId = tx
        .insert(repairWindow)
        .values({
          uuid: randomUUID(),
          leagueId,
          phase: 'done',
          openedFrom: 'closed',
          baseVersion: file.repair.baseVersion,
          /**
           * La sequenza più alta fra gli acquisti appena scritti, che è
           * `sequence` perché il ciclo li ha rinumerati da 1: al termine vale
           * esattamente quanti ne sono entrati. Con zero acquisti vale 0, ed è
           * giusto — non c'è niente che preceda la finestra. **Non è un
           * confine**: un giocatore può stare sia fra gli svincoli sia fra gli
           * acquisti di questo stesso file — il riacquisto nella finestra è
           * legittimo — quindi un acquisto di gennaio può stare fra quelli
           * appena rinumerati, e a fase `done` nessuno lo usa per separare un
           * acquisto di gennaio da uno di settembre — `openRepairWindowOf`
           * scarta le finestre `done`, e `closeWindow` da `done` rifiuta. Il
           * valore resta quello della spec §9, `max(sequence)` degli acquisti
           * importati.
           */
          baseSequence: sequence,
          minBid: file.repair.minBid,
          refundStillInSerieA: file.repair.refundStillInSerieA,
          refundGoneFromSerieA: file.repair.refundGoneFromSerieA,
          openedAt: stamp,
          releasesClosedAt: stamp,
          closedAt: stamp,
        })
        .returning({ id: repairWindow.id })
        .get().id

      for (const released of file.repair.releases) {
        const teamId = teamIds.get(released.teamUuid)
        const playerId = ids.get(released.playerIdentityKey)
        // Nessuno dei due può mancare: `inspect` risolve anche le chiavi degli
        // svincoli e rifiuta prima della transazione, e `incoherent` ha già
        // preteso che la squadra sia fra quelle elencate.
        if (teamId === undefined || playerId === undefined) raise('SNAPSHOT_INVALID')
        tx.insert(playerRelease)
          .values({
            uuid: released.uuid,
            windowId,
            fantaTeamId: teamId,
            playerId,
            purchaseUuid: released.purchaseUuid,
            pricePaid: released.pricePaid,
            refund: released.refund,
            slotRole: released.slotRole,
            reason: released.reason,
            /**
             * **La sequenza non si rinumera**, al contrario di quella degli
             * acquisti qui sopra, e la ragione è l'impronta.
             *
             * `sequence` è uno degli undici campi di `snapshotRelease`,
             * lo svincolo entra intero in `canonicalize`, e `buildContent` la
             * rilegge da `player_release.sequence`: rinumerarla darebbe a
             * quest'annata, ricristallizzata, un `contentHash` diverso da quello
             * del file. Il prezzo è che da qui acquisti e svincoli non
             * condividono più una numerazione, quindi l'ordine fra un riacquisto
             * e il suo svincolo non si ricava confrontando le due sequenze: lo
             * decide `orderSeriesRows`, che `readSeriesPurchases` chiama.
             */
            sequence: released.sequence,
            // La stessa divisione dei timbri della finestra: `bought_at` è
            // contenuto che il file non porta e si ancora alla fotografia,
            // `created_at` è quando questa riga è nata su questa macchina, come
            // per gli acquisti qui sopra.
            boughtAt: stamp,
            createdAt: now,
          })
          .run()
      }
    }

    tx.insert(leagueSnapshot)
      .values({
        // L'uuid dello snapshot viaggia col file, come quelli delle squadre e
        // degli acquisti: è l'identità che le due macchine condividono, ed è
        // ciò che rende «la versione 3» la stessa cosa di qua e di là.
        // `league_snapshot.uuid` è UNIQUE su tutto il database e non collide,
        // perché la lega omonima viene cancellata in questa stessa transazione.
        uuid: file.snapshot.uuid,
        leagueId,
        version: file.snapshot.version,
        content: JSON.stringify(file),
        contentHash: file.snapshot.contentHash,
        producedBy: file.producedBy.label ?? file.producedBy.instanceUuid,
        producedRole: file.producedBy.role,
        note: null,
        createdAt: file.snapshot.createdAt,
      })
      .run()

    log(
      tx,
      leagueId,
      'review',
      'snapshot.import',
      {
        version: file.snapshot.version,
        contentHash: file.snapshot.contentHash,
        purchases: file.purchases.length,
        // Nel registro, per la stessa ragione degli appaiamenti: «quanti
        // svincoli portava quel file» è una domanda che ci si fa mesi dopo.
        releases: file.repair?.releases.length ?? 0,
        replaced: replaced !== null,
        // Nel registro e non nel report: il renderer naviga via subito dopo, e
        // «quanti appaiamenti ha sciolto quell'import di settembre» è una
        // domanda che si fa mesi dopo, guardando la cronologia.
        pairings: rewired,
        pairingsBroken: threads.length - rewired,
      },
      // L'istanza che sta importando, non un uuid fabbricato qui: su un progetto
      // che esiste per spostare sessioni fra due macchine, «quale macchina ha
      // importato questa sessione» è la domanda che il registro deve saper
      // ripetere, e un uuid nuovo a ogni import non corrisponde a nessuna riga
      // di `app_instance`.
      ctx.instanceUuid,
    )

    return {
      leagueId,
      leagueName: file.league.name,
      version: file.snapshot.version,
      teams: file.teams.length,
      purchases: file.purchases.length,
      replaced: replaced !== null,
      backup,
    }
  })
}
