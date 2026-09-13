import { z } from 'zod'
import { snapshotFile } from './snapshot'
import {
  CLASSIC_ROLES,
  LEAGUE_STATUSES,
  REFUND_POLICIES,
  RELEASE_REASONS,
  REPAIR_PHASES,
} from './domain'

/**
 * The single map of channel → input/output schema, per document 3 §3.
 *
 * Not tRPC: forty request/response channels and no complex subscriptions do not
 * justify two layers of abstraction. What matters — shared types, runtime
 * validation, uniform errors — a typed map gives in fifty lines.
 *
 * Types are derived from the schemas, never rewritten alongside them.
 */

type Contract = { input: z.ZodType; output: z.ZodType }
export type ContractMap = Record<string, Contract>

const ROLE = z.enum(CLASSIC_ROLES)

/** Identity of this installation plus where it keeps its data. */
const appInstance = z.object({
  uuid: z.string(),
  label: z.string().nullable(),
  version: z.string(),
  databasePath: z.string(),
  foreignKeys: z.boolean(),
})

/** How many slots a role has. Zero is legal: a league can decide to skip a role. */
const SLOT_COUNT = z.number().int().min(0)

/**
 * Slots per role, and the shape `league_slot` is read and written as.
 *
 * The four keys are spelled out rather than built from `CLASSIC_ROLES`, so the
 * inferred type is `{ P: number; D: number; ... }` and a caller that forgets one
 * fails to compile — a `z.record` would infer a partial map and hand back
 * `undefined` at runtime for the role nobody set.
 */
const slots = z.object({ P: SLOT_COUNT, D: SLOT_COUNT, C: SLOT_COUNT, A: SLOT_COUNT })

/** One imported season. `dataset.list` answers with these. */
const seasonSummary = z.object({
  id: z.string(),
  label: z.string(),
  datasetVersion: z.string(),
  source: z.string(),
  hasFbref: z.boolean(),
  importedAt: z.number().int(),
  /**
   * Players per role still in the listone, which is the right-hand side of the
   * first coherence check of document 2 §4.3 — "squadre × slot totali contro i
   * giocatori disponibili per ruolo".
   *
   * Here rather than on `player.list`, which the wizard would otherwise have to
   * call to count four numbers: this channel is already loaded by the home and
   * by the onboarding, and four integers cost nothing beside the season's own
   * row. Delisted players are excluded, because the question this count answers is how
   * many players the listone still offers. It is *not* a rule about buying, and it
   * used to say it was: outside a repair window `assign` never looks at
   * `delisted_at` — measured, a player marked on the 5th of September was bought
   * on the 6th — and invariant 10 keeps him in the table precisely so that his
   * August purchase outlives him. The only place where being out of the listone
   * stops a purchase is invariant 29, inside the January repair window.
   */
  playersByRole: slots,
})

/**
 * One row of the players view of document 2 §4.4.
 *
 * The whole season arrives in one call and the renderer does the rest: document
 * 2 §4.4 asks for fuzzy search "mentre digiti, senza pulsante e senza attesa"
 * over a virtualised table, and a round trip per keystroke cannot answer that.
 * Six hundred rows of this are a few hundred kilobytes.
 *
 * The derived metrics of document 1 §6 are **not** here. They are pure functions
 * of these numbers, they live in shared/domain.ts, and sending them too would
 * mean two places that could disagree about what `FM − MV` is.
 */
const seasonStats = z.object({
  matchesRated: z.number().int().nullable(),
  avgVote: z.number().nullable(),
  fantaAvg: z.number().nullable(),
  goalsConceded: z.number().int().nullable(),
  yellowCards: z.number().int().nullable(),
  redCards: z.number().int().nullable(),
  ownGoals: z.number().int().nullable(),
  // The four FBref columns, null unless the optional stage ran.
  matchesPlayed: z.number().int().nullable(),
  starts: z.number().int().nullable(),
  minutes: z.number().int().nullable(),
  cleanSheets: z.number().int().nullable(),
})

const playerRow = z.object({
  id: z.number().int(),
  /** As the listone writes it: a surname, plus an initial where two share one. */
  name: z.string(),
  /**
   * The name he is called by, from FBref through the optional stage of T6.
   *
   * Null for anyone that stage did not reach, and null for everyone until it
   * runs, so nothing may depend on it being there. It travels because the search
   * of document 2 §4.4 lives in the renderer over the whole listone in memory
   * (document 3 §5) — a name that stops at the database is a name nobody can
   * type. It is *searched*, not shown in place of `name`: the Giocatori column is
   * scanned and sorted by surname, and a list where some rows read `Lautaro
   * Martínez` and others `Zortea` sorts the same player under two letters.
   */
  fullName: z.string().nullable(),
  roleClassic: ROLE,
  /** Badges under the name, per document 2 §4.4: never a column of their own. */
  rolesMantra: z.array(z.string()),
  teamName: z.string(),
  teamCode: z.string().nullable(),
  qtClassicCurrent: z.number().nullable(),
  qtClassicInitial: z.number().nullable(),
  fvmClassic: z.number().nullable(),
  penaltyTaker: z.boolean(),
  /** Gone from the listone but still in the database — invariant 10. */
  delisted: z.boolean(),
  /**
   * Came in with a later listone than the one that founded the season: the
   * population (c) of spec §0, which the repair auction can buy without anyone
   * having released it — when nobody owns it. It does not look at rosters: a
   * player who left a listone and came back is `arrived` too, and may be on a
   * team.
   *
   * "Later than the founding listone", not "absent from the previous one": the
   * two agree while a season has two listoni, which is this league's normal
   * case (August and January). A third import in between — a price update in
   * October — leaves a player who entered then still marked in January, while
   * `ARRIVED_AFTER` says he was not in the previous listone. The limit is
   * written down rather than fixed, by the user's decision of 13 September 2026.
   *
   * False for everyone until a second listone of the season comes in.
   */
  arrived: z.boolean(),
  /**
   * His whole history, keyed by season. Empty for a débutant, or for a player
   * the reconciliation could not hang a past on.
   *
   * All of it travels, rather than the one season the table happens to show,
   * so the season selector switches columns without a round trip — the same
   * reason the whole listone arrives at once. It is 1400 rows for a full
   * dataset, a few hundred kilobytes.
   */
  stats: z.record(z.string(), seasonStats),
})

/**
 * Un acquisto di un'annata precedente della **stessa lega**, riferito al
 * giocatore com'è oggi.
 *
 * `playerId` è l'id nel listone **della lega chiamante**, non quello dell'annata
 * in cui l'acquisto è avvenuto: l'attraversamento delle stagioni lo fa il main
 * (`services/price-history.ts`), e il renderer riceve un id che sa già
 * confrontare con quelli di `player.list`. Mandare la chiave d'identità invece
 * dell'id vorrebbe dire insegnare al renderer un concetto che oggi non conosce,
 * e la regola 1 dice che il database vive solo nel main.
 *
 * Niente `seasonLabel`: la riga a schermo dice «2025-26 → 120 a Gambe Grosse»,
 * cioè l'id, e un campo che nessuno rende è indistinguibile da un campo rotto.
 */
const pastPrice = z.object({
  playerId: z.number().int(),
  seasonId: z.string(),
  price: z.number().int(),
  teamName: z.string(),
})

/**
 * What an import did, per document 4 §6. `upToDate` is the answer to step 2 —
 * `latest` already installed — and when it is true every count below is zero and
 * no backup was taken.
 */
const importReport = z.object({
  seasonId: z.string(),
  version: z.string(),
  upToDate: z.boolean(),
  added: z.number().int(),
  updated: z.number().int(),
  /** Marked with `delisted_at`, never removed: invariant 10. */
  delisted: z.number().int(),
  restored: z.number().int(),
  teams: z.number().int(),
  stats: z.number().int(),
  backup: z.string().nullable(),
  hasFbref: z.boolean(),
  hasExternalIds: z.boolean(),
})

/**
 * An AppError travelling as *data* rather than as a refusal.
 *
 * Only the XLSX preview needs this: it succeeds while reporting that the file it
 * read cannot be imported. `code` is typed as a plain string here because the
 * authoritative list is `ErrorCode` in shared/errors.ts and this end only ever
 * echoes what the main process built there — validating the spelling of a string
 * the main process just produced would be theatre.
 */
const appErrorShape = z.object({
  code: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
})

/**
 * What installing a listone would change against what a season already has.
 *
 * Extracted because `folderPreview` needs the same comparison at its root and
 * `listonePreview` needs it once per season: one definition, so the two
 * channels cannot describe the comparison differently.
 */
const listoneDiffShape = z.object({
  added: z.number().int(),
  updated: z.number().int(),
  delisted: z.number().int(),
  restored: z.number().int(),
  /** Truncated to `MAX_NAMES_SHOWN`; `delisted` stays the total. */
  leaving: z.array(z.object({ sourceId: z.number().int(), name: z.string() })),
  /**
   * `added` plus whoever was marked and is back: who was not in the previous
   * listone, which is the population the January auction buys from and the one
   * `player.arrived_at` marks. Truncated to `MAX_NAMES_SHOWN`; `arrived` stays
   * the total.
   */
  entering: z.array(z.object({ sourceId: z.number().int(), name: z.string() })),
  arrived: z.number().int(),
})

/** What an .xlsx would do if imported, per document 2 §4.1 and document 4 §6. */
const listonePreview = z.object({
  file: z.string(),
  /** Only ever a proposal: the file does not say its season reliably. */
  seasonGuess: z.string().nullable(),
  /**
   * Every season already installed, with what would happen to it.
   *
   * The comparison lives here and not at the root because the season is
   * chosen by whoever imports, in a field, after seeing the preview: a
   * single answer would hold for the season guessed from the file name and
   * would lie the moment that field changes.
   */
  seasons: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      /** History rows this season already has. An XLSX import leaves them alone. */
      stats: z.number().int(),
      /**
       * What installing this file on this season would change.
       *
       * Null when the file cannot be imported: with zero rows read the
       * comparison would say the whole championship is leaving, which is
       * true and useless.
       */
      diff: listoneDiffShape.nullable(),
      /**
       * Why importing onto this season would be refused, as data.
       *
       * Same shape as `refusal`: an `AppError` that travels instead of
       * being thrown, so the interface can grey out the button with the
       * reason written beside it. The service checks again regardless —
       * rule 2.
       */
      locked: appErrorShape.nullable(),
    }),
  ),
  headerRow: z.number().int().nullable(),
  recognised: z.array(z.string()),
  /** Columns the file has and the app ignores: how a changed file announces itself. */
  unrecognised: z.array(z.string()),
  missing: z.array(z.string()),
  validRows: z.number().int(),
  rejected: z.array(z.string()),
  rejectedTotal: z.number().int(),
  duplicates: z.array(z.number().int()),
  /** Null when the file can be imported as it stands. */
  refusal: appErrorShape.nullable(),
})

/**
 * What a folder of Fantacalcio.it files would do, before it does it.
 *
 * Same shape of promise as `listonePreview`: everything the screen needs to let
 * someone say yes, and the refusal as DATA rather than as a rejection — a
 * preview that threw would leave the screen with a message and no way to see
 * what it read.
 */
const folderPreview = z.object({
  dir: z.string(),
  /** Ordered oldest first; `quotazioni` before `statistiche` within a season. */
  files: z.array(
    z.object({
      file: z.string(),
      kind: z.enum(['quotazioni', 'statistiche']),
      seasonId: z.string(),
      /** Null exactly when `problem` is not null: the two never disagree. */
      rows: z.number().int().nullable(),
      problem: appErrorShape.nullable(),
    }),
  ),
  /** Names in the folder that are not listoni. Said, not dropped. */
  ignored: z.array(z.string()),
  /** The season that would be installed. Null means there is no listone here. */
  current: z.string().nullable(),
  /** Every season the folder names. */
  seasons: z.array(z.string()),
  /** Players in the season that would be installed. */
  players: z.number().int(),
  /**
   * Rows of `player_season_stat` that would be written — **every** season the
   * folder carries, the one being installed included.
   *
   * It is not "how much history": a folder whose only statistiche file is this
   * year's writes rows and gives nobody a past season, and on
   * `tools/dataset/input` 524 of the 1417 belong to the season being installed —
   * on the user's own `fanta-help-dati` it is 531 of 1413, which is the other
   * folder and not a contradiction. `withHistory` below
   * is the one that counts past seasons, and the screen has to keep the two
   * apart or the reader hands this figure to the three years listed beside it.
   */
  statRows: z.number().int(),
  /**
   * The seasons those rows cover, oldest first.
   *
   * Worked out from the rows themselves, and by the same rule the report's
   * `seasons` uses, so the two screens cannot disagree about which seasons the
   * import leaves behind. `seasons` above is every season the folder *names*;
   * this is every season it would *write*. They differ when a statistiche file
   * opens fine and contributes nothing — every Id outside the arriving listone —
   * which is a case `XLSX_NO_ROWS` deliberately does not refuse, since it only
   * applies to quotazioni.
   */
  statSeasons: z.array(z.string()),
  /** Players who would get at least one row from a season BEFORE `current`. */
  withHistory: z.number().int(),
  withoutHistory: z.number().int(),
  /**
   * Of `withoutHistory`, how many carry a name that a past season already used
   * under another id. Counted and reported, never matched on: the ban in
   * CLAUDE.md is on resolving identity by name, and this resolves nothing.
   *
   * Zero today — measured on the user's own `fanta-help-dati`, 0 ids changed out
   * of 582 comparable; `tools/dataset/input` holds the same eight names with
   * different files in them and answers 0 out of 589, which is the figure
   * `verify-ids.ts` carries. Both true, two populations — and zero either way,
   * which is exactly why it has to be visible the day it is not.
   */
  renamedSuspects: z.number().int(),
  /**
   * History rows that carry FBref data today and would stop showing it.
   *
   * Not "rows this import rewrites", which is the narrower half. Two mechanisms
   * land on the same reader: the rows this route restates come back with
   * `matches_played`, `starts`, `minutes` and `clean_sheets` null, because a
   * Fantacalcio.it sheet has no FBref column to put back; and `has_fbref` goes
   * false on the season being installed, which `PlayersView` uses as the outer
   * gate for every season in its selector — so the rows of a season the folder
   * does not carry keep their numbers and stop being drawn beside them. This
   * counts both, which is what makes it the number the sentence beside it can
   * honestly claim. `listone-import.ts` avoids the whole question by not
   * touching the statistics at all.
   *
   * Zero today, and measured rather than assumed: the optional FBref stage has
   * never run, so no row in this database carries any. Which is the point — the
   * screen says it the day it becomes true and stays quiet until then, instead
   * of carrying a warning nobody has ever needed.
   */
  fbrefLost: z.number().int(),
  /** Against the listone already installed for `current`, when there is one. */
  diff: listoneDiffShape.nullable(),
  /** A league of that season is bidding or reviewing: invariant 17. */
  locked: appErrorShape.nullable(),
  /** Null when the folder can be imported as it stands. */
  refusal: appErrorShape.nullable(),
})

/**
 * What importing a folder did.
 *
 * The counters are `listoneDiff`'s own, the same ones `folderPreview` showed:
 * recounting them here would be two numbers that drift apart the day only one of
 * them changes.
 */
const folderReport = z.object({
  seasonId: z.string(),
  label: z.string(),
  seasonCreated: z.boolean(),
  added: z.number().int(),
  updated: z.number().int(),
  /** Marked with `delisted_at`, never removed: invariant 10. */
  delisted: z.number().int(),
  restored: z.number().int(),
  teams: z.number().int(),
  /**
   * Seasons of statistics written, oldest first — the season just installed
   * included, not the past ones alone. The same rule `folderPreview.statSeasons`
   * states above, and the same correction: on the user's folder these are all
   * four seasons, and 531 of the 1413 rows beside them belong to 2026-27.
   * `withHistory` is the field that counts a past.
   */
  seasons: z.array(z.string()),
  /** Rows of statistics written, and how many players got some from a past season. */
  statRows: z.number().int(),
  withHistory: z.number().int(),
  backup: z.string(),
  /**
   * Files that were skipped, with the reason.
   *
   * Only ever `statistiche` files: an unreadable one costs a season of history
   * and the import goes on, because the preview named the file and said what it
   * costs and the person said go ahead. An unreadable `quotazioni` for the
   * season being installed refuses instead — there would be nothing to install.
   */
  skipped: z.array(z.object({ file: z.string(), problem: appErrorShape })),
})

/* ------------------------------------------------------------------ league */

const LEAGUE_STATUS = z.enum(LEAGUE_STATUSES)
const MODE = z.enum(['classic', 'mantra'])
const AUCTION_FORMAT = z.enum(['call', 'draft'])
const INSTANCE_ROLE = z.enum(['admin', 'participant'])

/* le due politiche, le tre fasi e le due ragioni di uno svincolo — la riparazione di gennaio, Fase 10 */
const REFUND_POLICY = z.enum(REFUND_POLICIES)
const REPAIR_PHASE = z.enum(REPAIR_PHASES)
/**
 * `RELEASE_REASON` sta qui, accanto alle sue due sorelle, e non in linea nei
 * **quattro** punti che la usano: un `z.enum` ripetuto sarebbe un elenco chiuso
 * scritto quattro volte. Sta sopra il suo primo uso, `auctionState`, perché un
 * `const` di modulo letto prima della sua riga è un `ReferenceError` all'import,
 * non un avviso del compilatore.
 */
const RELEASE_REASON = z.enum(RELEASE_REASONS)

/** A hex colour from the palette of document 2 §4.3, or none chosen yet. */
const COLOR = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'non è un colore')
const TEAM_NAME = z.string().trim().min(1).max(60)
const MANAGER = z.string().trim().max(60).nullable()

const teamRow = z.object({
  id: z.number().int(),
  /** The identity that travels in an export, per document 1 §3. */
  uuid: z.string(),
  name: z.string(),
  manager: z.string().nullable(),
  color: z.string().nullable(),
  isMine: z.boolean(),
  /** The turn, per document 1 §3. Contiguous from 0, and unique in the league. */
  orderIndex: z.number().int(),
  /**
   * The team this one carries on from, in an earlier season of the same league —
   * `team_lineage`, invariants 19 and 20. Null when nobody has paired it yet.
   *
   * Here rather than on a channel of its own because `team.pair` answers with a
   * `leagueDetail` like every other mutation of T11: without this field the
   * answer would be byte-identical before and after the pairing, and the screen
   * that just made one would have nothing to redraw.
   *
   * Not on `teamDraft`: the wizard writes teams that do not exist yet, and an
   * ancestor is chosen later — document 2, "un passo in più, dopo".
   */
  carriedFromTeamId: z.number().int().nullable(),
})

/**
 * One row of the home, document 2 §4.2: "nome, stagione, modalità, numero di
 * squadre, stato, e una barra di avanzamento degli slot assegnati se l'asta è in
 * corso".
 *
 * The progress bar is two numbers rather than a percentage, because a bar is not
 * the only reader: "18 slot su 250" is what the row says when the auction has
 * barely started, and a percentage rounded to zero would say nothing.
 */
const leagueSummary = z.object({
  id: z.number().int(),
  uuid: z.string(),
  name: z.string(),
  seasonId: z.string(),
  seasonLabel: z.string(),
  mode: MODE,
  auctionFormat: AUCTION_FORMAT,
  status: LEAGUE_STATUS,
  budget: z.number().int(),
  minBid: z.number().int(),
  teamCount: z.number().int(),
  /** `teamCount × slot totali`: what the auction has to fill. */
  slotsTotal: z.number().int(),
  /** Purchases registered so far. Zero until T13 writes the first one. */
  slotsFilled: z.number().int(),
  updatedAt: z.number().int(),
  /**
   * La fase della riparazione di gennaio, o null per un'annata che non ne ha
   * nessuna — che sono quasi tutte.
   *
   * Qui e non derivato da `status`, perché da `status` non si deriva: la finestra
   * vive **dentro** `review`, quindi per tutta la riparazione lo stato resta
   * `review` e la riga della Home direbbe «in revisione» dal primo svincolo
   * all'ultimo acquisto — una cosa vera e inutile. Le tre schermate che stampano
   * lo stato leggono questo accanto a quello.
   *
   * Non opzionale: un campo che può mancare lascerebbe le tre schermate a
   * indovinare fra «non c'è nessuna riparazione» e «questa risposta è vecchia».
   */
  repairPhase: REPAIR_PHASE.nullable(),
})

/* le forme dei due confronti fra annate — spec §7 */

/**
 * Una colonna della matrice: un'annata della lega.
 *
 * `version` è la cristallizzazione da cui vengono le cifre, e **null vuol dire
 * annata mai cristallizzata**. Non è ridondante con `status`: una lega riaperta
 * è tornata in `review` e ha comunque uno snapshot da cui leggere, e resta una
 * colonna piena — è `version` a dire da dove viene il numero, che è la domanda a
 * cui la colonna deve rispondere.
 */
const annataColumn = z.object({
  leagueId: z.number().int(),
  seasonId: z.string(),
  seasonLabel: z.string(),
  status: LEAGUE_STATUS,
  version: z.number().int().positive().nullable(),
})

const unpairedTeam = z.object({
  teamId: z.number().int(),
  leagueId: z.number().int(),
  seasonLabel: z.string(),
  teamName: z.string(),
})

/**
 * Una cella della spesa per reparto, e tre casi che non sono lo stesso.
 *
 * `absent` è «il filo non aveva una squadra in quell'annata» — la squadra
 * ritirata della spec §6, le cui annate passate restano in tabella. `open` è
 * «l'annata non è cristallizzata»: la squadra c'è, le cifre no, e **non sono
 * zero**. Un'unione discriminata e non un nullable perché null li
 * confonderebbe, che è precisamente ciò che la spec §6 vieta.
 */
const spendingCell = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('spent'),
    teamId: z.number().int(),
    teamName: z.string(),
    spent: z.number().int(),
    byRole: z.object({
      P: z.number().int(),
      D: z.number().int(),
      C: z.number().int(),
      A: z.number().int(),
    }),
  }),
  z.object({ kind: z.literal('open'), teamId: z.number().int(), teamName: z.string() }),
  z.object({ kind: z.literal('absent') }),
])

const rebuyCell = z.object({
  teamId: z.number().int(),
  teamName: z.string(),
  /**
   * L'indice del filo in `series.spending`, o null se quella squadra non è
   * appaiata. Serve a una cosa sola: dire se a ricomprarlo è stata **la stessa**
   * squadra. L'acquirente viene nominato comunque — tacerlo perché non è
   * appaiato sarebbe una bugia, non una omissione.
   */
  threadIndex: z.number().int().nullable(),
  price: z.number().int(),
  slotRole: z.enum(CLASSIC_ROLES),
})

/**
 * A league with everything the league views need, teams included.
 *
 * Every mutation of this task answers with one of these rather than with what it
 * changed. A reorder moves nine rows, adding a team renumbers nothing but
 * changes what the coherence check says, and a renderer stitching partial
 * answers together would hold an order the database does not have. One shape,
 * one query key, no reconciliation.
 */
const leagueDetail = leagueSummary.extend({
  /** Stored as 0/1 — document 1 §4 — and a flag on both sides of the boundary. */
  defenseModifier: z.boolean(),
  instanceRole: INSTANCE_ROLE,
  slots,
  teams: z.array(teamRow),
  createdAt: z.number().int(),
})

/**
 * Una lega pluriennale: il contenitore, e le annate che ci stanno dentro.
 *
 * `annate` è in italiano dentro un file che vuole gli identificatori in inglese,
 * ed è una deroga voluta: la parola inglese sarebbe `season`, che in
 * quest'applicazione significa già un'altra cosa — il listone, `season.id`,
 * `2026-27`. La spec §8 chiude la questione così: il contenitore è la «lega», il
 * figlio è l'«annata», e la tabella resta `league_series` in inglese perché non
 * compare mai a schermo. Un `seasons` qui accanto a `seasonId` sarebbe la
 * confusione che quel paragrafo esiste per evitare.
 *
 * Le annate arrivano in ordine di stagione crescente, non di `updated_at`: sono
 * una cronologia, e ordinarle per l'ultima volta che sono state toccate le
 * mescolerebbe ogni volta che si apre la vecchia per guardarci dentro.
 */
const seriesSummary = z.object({
  id: z.number().int(),
  uuid: z.string(),
  name: z.string(),
  annate: z.array(
    z.object({
      leagueId: z.number().int(),
      seasonId: z.string(),
      seasonLabel: z.string(),
      status: LEAGUE_STATUS,
      teamCount: z.number().int(),
    }),
  ),
  updatedAt: z.number().int(),
})

/**
 * A team as the wizard has it before there is a league to hang it on.
 *
 * No id and no uuid: both are the database's to give. The wizard collects rows
 * and `league.create` writes them in the one transaction that creates the league
 * — document 2 §4.3 ends with "un riepilogo finale", and a summary you can still
 * back out of cannot have been written already.
 */
const teamDraft = z.object({
  name: TEAM_NAME,
  manager: MANAGER,
  color: COLOR.nullable(),
  isMine: z.boolean(),
})

/* ------------------------------------------------- objectives and plans */

const TIER = z.number().int().min(1).max(5)
const RATING = z.number().int().min(1).max(5)
const PRICE = z.number().int().min(0)

/**
 * One tile of the board of document 2 §4.6: "nome, squadra, prezzo massimo e
 * rating".
 *
 * The player's own columns travel with the target rather than being looked up in
 * the cached listone. The board belongs to a league and the listone to a season,
 * and a screen that joined the two in the renderer would draw an empty tile for
 * every target whose player has not been fetched yet — including the whole board
 * on a cold start, where nobody has opened Giocatori at all.
 */
const targetRow = z.object({
  playerId: z.number().int(),
  name: z.string(),
  teamName: z.string(),
  teamCode: z.string().nullable(),
  roleClassic: ROLE,
  qtClassicCurrent: z.number().nullable(),
  /** Null is the row of document 2 §4.6 that the star fills: marked, not placed. */
  tier: TIER.nullable(),
  maxPrice: PRICE.nullable(),
  rating: RATING.nullable(),
  note: z.string().nullable(),
  /** Order inside a cell, in the order they were added. */
  priority: z.number().int(),
})

/**
 * One cell of the grid of document 2 §4.7.
 *
 * `slotRole` and nothing else: `plan_item` carries the role the slot belongs to,
 * and the service sets it from the player's own `role_classic` rather than from
 * the request — document 1 §3, "la composizione della rosa resta governata dai
 * ruoli Classic". Sending the player's role alongside it would be two fields
 * that must agree, which is one more than can be kept true.
 */
const planItemRow = z.object({
  playerId: z.number().int(),
  name: z.string(),
  teamName: z.string(),
  teamCode: z.string().nullable(),
  slotRole: ROLE,
  estPrice: PRICE,
  qtClassicCurrent: z.number().nullable(),
})

const planDetail = z.object({
  id: z.number().int(),
  leagueId: z.number().int(),
  name: z.string(),
  createdAt: z.number().int(),
  items: z.array(planItemRow),
})

/* --------------------------------------------------------- the auction */

/**
 * One team as the rose grid of document 2 §4.8 draws it: "crediti residui e
 * puntata massima in ambra, pallini pieni per slot occupati, vuoti per liberi".
 *
 * `maxBid` and `complete` are computed in the main process and travel, rather
 * than being recomputed here from credits and slots. They are invariant 5, and
 * two implementations of an invariant is exactly what document 6 warns about —
 * the screen and the service would agree until the evening they did not.
 */
const auctionTeam = z.object({
  id: z.number().int(),
  uuid: z.string(),
  name: z.string(),
  color: z.string().nullable(),
  isMine: z.boolean(),
  orderIndex: z.number().int(),
  /**
   * Quello che la squadra ha davvero speso in acquisti vivi.
   *
   * Somma vera e non `budget − credits`: dalla riparazione i crediti sono
   * `budget − spesi − bruciati` (invariante 28), quindi la differenza varrebbe
   * «spesi più bruciati» e li chiamerebbe «spesi». I tre numeri che sommano al
   * budget sono `spent`, `sunk` e `credits`; `refunded` non è un quarto addendo,
   * è la parte della spesa che si è annullata, e si stampa come dettaglio degli
   * svincoli.
   */
  spent: z.number().int(),
  /** Quanti giocatori questa squadra ha svincolato nella riparazione. Zero senza finestra. */
  released: z.number().int(),
  /** I crediti tornati indietro. Zero senza finestra. */
  refunded: z.number().int(),
  /** I crediti bruciati: `price_paid − refund`, sommato. Zero senza finestra. */
  sunk: z.number().int(),
  credits: z.number().int(),
  maxBid: z.number().int(),
  filled: slots,
  /** No free slots left: document 2 §7, "la squadra sparisce dal selettore". */
  complete: z.boolean(),
  /** Expanded under the row on click, per §4.8. */
  roster: z.array(
    z.object({
      purchaseId: z.number().int(),
      playerId: z.number().int(),
      name: z.string(),
      teamCode: z.string(),
      slotRole: ROLE,
      price: z.number().int(),
      sequence: z.number().int(),
      /**
       * Gone from a later listone — invariant 10 — and still in the roster.
       *
       * Document 2 §7: "giocatore sparito dal nuovo listone ma già acquistato →
       * resta in rosa, marcato". The mark needs the flag to travel, and the
       * expanded roster is the only place in the auction where "in rosa" is
       * something you can look at.
       */
      delisted: z.boolean(),
    }),
  ),
})

const auctionState = z.object({
  league: z.object({
    id: z.number().int(),
    name: z.string(),
    seasonId: z.string(),
    mode: MODE,
    auctionFormat: AUCTION_FORMAT,
    budget: z.number().int(),
    minBid: z.number().int(),
    status: LEAGUE_STATUS,
  }),
  /**
   * La puntata minima in vigore: quella della finestra di riparazione se ce n'è
   * una aperta, quella dell'annata altrimenti.
   *
   * Accanto a `league.minBid` e non al posto suo, perché sono due numeri diversi
   * e tutti e due veri: quello dell'annata è congelato dall'invariante 16 e
   * viaggia dentro lo snapshot, questo è la regola dell'asta che si sta giocando
   * adesso. Ogni schermata che giudica un prezzo — il pannello d'assegnazione, il
   * segnaposto del campo, le anomalie della revisione — legge questo.
   */
  bidMinimum: z.number().int(),
  /**
   * Se le invarianti di merito rifiutano o avvisano — invariante 31.
   *
   * Calcolata dal main una volta sola e spedita, invece di essere dedotta dallo
   * stato in ogni componente che ne ha bisogno. Nel main la stessa domanda è
   * un'unione chiusa e il typecheck parla quando nasce un caso nuovo; nel
   * renderer era un ternario su `status === 'review'` che **taceva** e cadeva su
   * `blocking`, e con l'asta di riparazione — che vive dentro `review` e rifiuta
   * come un'asta — sarebbe caduto dalla parte sbagliata senza che niente
   * fallisse.
   */
  severity: z.enum(['blocking', 'advisory']),
  /**
   * La finestra di riparazione **aperta**, con i suoi svincoli, o `null`.
   *
   * `null` anche quando la finestra esiste ed è `done`: a riparazione chiusa
   * l'annata è di nuovo una revisione normale, e una schermata che credesse il
   * contrario spegnerebbe bottoni che il servizio accetta.
   *
   * Tre campi e una lista, e ognuno risponde a una domanda che la schermata
   * dell'asta di gennaio non può porre a nessun altro: `phase` dice se si sta
   * ancora svincolando o si sta già comprando; `baseSequence` separa gli acquisti
   * di gennaio da quelli di agosto senza guardare nessun orologio; ogni riga di
   * `releases` porta il `pricePaid` **della squadra che ha svincolato**, che è
   * l'unico modo che il pannello ha di chiamare `bidBounds` col pavimento vero
   * invece che col minimo, e la `reason`, che è la metà dell'invariante 29 che il
   * listone non sa.
   *
   * `teamName` viaggia accanto a `fantaTeamId` perché la frase che l'utente legge
   * è «svincolato da Gambe Grosse per 47» e la lista delle squadre di questo
   * stesso oggetto non basta a comporla senza una ricerca a ogni riga.
   *
   * Non c'è il rimborso: chi lo mostra è la lavagna degli svincoli, che ha il suo
   * canale. Qui c'è quello che serve a giudicare un acquisto.
   */
  repair: z
    .object({
      id: z.number().int(),
      phase: REPAIR_PHASE,
      baseSequence: z.number().int(),
      releases: z.array(
        z.object({
          playerId: z.number().int(),
          fantaTeamId: z.number().int(),
          teamName: z.string(),
          pricePaid: z.number().int(),
          reason: RELEASE_REASON,
        }),
      ),
    })
    .nullable(),
  slots,
  /** Shown and, in the call format, moved by hand — document 2 §9. */
  currentTurnTeamId: z.number().int().nullable(),
  slotsTotal: z.number().int(),
  assigned: z.number().int(),
  teams: z.array(auctionTeam),
  /**
   * "I tuoi target ancora non assegnati", §4.8. Whoever has been bought is gone
   * from the list — by anyone, not only by you: that is the point of the panel.
   */
  targetsFree: z.array(
    z.object({
      playerId: z.number().int(),
      name: z.string(),
      roleClassic: ROLE,
      teamCode: z.string(),
      tier: TIER.nullable(),
      rating: RATING.nullable(),
      maxPrice: PRICE.nullable(),
    }),
  ),
  /** What the toast of document 2 §5 names, and what Ctrl+Z would undo. */
  lastPurchase: z
    .object({
      purchaseId: z.number().int(),
      playerId: z.number().int(),
      name: z.string(),
      fantaTeamId: z.number().int(),
      teamName: z.string(),
      price: z.number().int(),
    })
    .nullable(),
})

/** One line of the append-only register of document 1 §3. */
const logEntry = z.object({
  id: z.number().int(),
  phase: z.enum(['auction', 'review']),
  action: z.string(),
  /** JSON as written: the renderer shows it, nothing reads it back as truth. */
  payload: z.string(),
  createdAt: z.number().int(),
})

const listoneReport = z.object({
  seasonId: z.string(),
  label: z.string(),
  seasonCreated: z.boolean(),
  added: z.number().int(),
  updated: z.number().int(),
  delisted: z.number().int(),
  restored: z.number().int(),
  teams: z.number().int(),
  backup: z.string(),
  /** Left untouched: the quotazioni file has no statistics in it. */
  statsUntouched: z.number().int(),
})

/**
 * Una versione cristallizzata, senza il suo contenuto: quello che serve alla
 * barra del §4.11 e al selettore delle versioni.
 *
 * `producedBy` è l'etichetta dell'istanza — «PC di Edoardo» — e non il suo
 * uuid: la barra la scrive per esteso, «firmato da PC di Edoardo».
 */
const snapshotSummary = z.object({
  uuid: z.string(),
  version: z.number().int().positive(),
  contentHash: z.string(),
  producedBy: z.string(),
  producedRole: INSTANCE_ROLE,
  note: z.string().nullable(),
  createdAt: z.number().int(),
})

/**
 * Cosa succederebbe importando questo file, prima di importarlo.
 *
 * La forma è quella di `listonePreview`, `refusal` compreso: la chiamata riesce
 * anche quando il file non si può importare, perché la schermata deve **dire
 * perché** invece di limitarsi a fallire. Il codice del rifiuto è lo stesso che
 * l'import solleverebbe, così le due frasi non possono divergere.
 */
const snapshotImportPreview = z.object({
  file: z.string(),
  leagueName: z.string(),
  seasonId: z.string(),
  version: z.number().int().positive(),
  contentHash: z.string(),
  createdAt: z.number().int(),
  /**
   * Il **nome** dell'istanza che ha prodotto il file, o null.
   *
   * Non il ripiego sull'uuid che la colonna `league_snapshot.produced_by` fa:
   * quello è l'identità giusta in un file e una firma illeggibile a schermo, e
   * la barra del resoconto per la stessa ragione la omette. Finché le
   * impostazioni di T21 non danno un nome all'installazione, è sempre null.
   */
  producedBy: z.string().nullable(),
  teams: z.number().int(),
  purchases: z.number().int(),
  /** I nomi che il listone locale non ha: i primi, non tutti. */
  missing: z.array(z.string()),
  missingTotal: z.number().int(),
  /**
   * La lega che questo file sostituirebbe, quando una con lo stesso uuid è già
   * qui. `versions` sono le cristallizzazioni locali che se ne andrebbero con
   * lei: il file ne porta una sola, ed è l'unica cosa che l'import non può
   * restituire.
   */
  replaces: z
    .object({
      name: z.string(),
      purchases: z.number().int(),
      versions: z.number().int(),
      /**
       * Gli appaiamenti fra squadre che toccano questa annata — quelli che
       * arrivano dalle annate prima e quelli che partono verso le annate dopo —
       * e quanti di quelli la sostituzione non riesce a ricucire.
       *
       * Sono l'unica cosa che l'import toglie **fuori** dalla lega sostituita:
       * l'altra estremità del filo sta in una squadra di un'altra annata, che
       * il file non nomina e che l'import non tocca. `importSnapshot` cancella
       * la riga `league` e la ricrea, e `team_lineage` cascata da tutti e due i
       * lati: senza questi due numeri l'anteprima direbbe cosa se ne va dalla
       * lega sostituita e tacerebbe su cosa se ne va dalle altre.
       *
       * `pairings` è il totale toccato, `pairingsBroken` quanti se ne vanno per
       * sempre. Il caso normale è `pairingsBroken === 0`: le squadre tornano
       * con lo stesso uuid e i fili si ricuciono.
       */
      pairings: z.number().int(),
      pairingsBroken: z.number().int(),
    })
    .nullable(),
  refusal: appErrorShape.nullable(),
})

const snapshotImportReport = z.object({
  leagueId: z.number().int(),
  leagueName: z.string(),
  version: z.number().int().positive(),
  teams: z.number().int(),
  purchases: z.number().int(),
  replaced: z.boolean(),
  backup: z.string(),
})

/** La stessa, col file del documento 1 §7 dentro, già letto. */
const snapshotDetail = snapshotSummary.extend({ file: snapshotFile })

/* ------------------------------------------- l'asta di riparazione, Fase 10 */

/**
 * La finestra di riparazione di gennaio, spec §4.
 *
 * Tredici campi e nessuno derivato: è la riga `repair_window` così com'è, e le
 * cose che si calcolano — quanti svincoli, quanti crediti recuperati — stanno
 * sulla lavagna, che è un'altra risposta.
 *
 * `minBid` **non** è `league.min_bid` e i due non vanno confusi: l'invariante 16
 * congela quello dell'annata da `auction` in poi, e cambiarlo renderebbe
 * illegali gli acquisti di agosto. Questo è il minimo della riparazione, vive
 * qui e viaggia dentro lo snapshot di gennaio.
 *
 * `openedFrom` è due valori e non i cinque di `LEAGUE_STATUS`, perché la
 * finestra si apre solo da lì: serve all'annullamento, che deve rimettere
 * **esattamente** lo stato di prima e non uno stato plausibile.
 */
const repairWindow = z.object({
  id: z.number().int(),
  uuid: z.string(),
  leagueId: z.number().int(),
  phase: REPAIR_PHASE,
  openedFrom: z.enum(['closed', 'review']),
  baseVersion: z.number().int(),
  baseSequence: z.number().int(),
  minBid: z.number().int().min(1),
  refundStillInSerieA: REFUND_POLICY,
  refundGoneFromSerieA: REFUND_POLICY,
  openedAt: z.number().int(),
  releasesClosedAt: z.number().int().nullable(),
  closedAt: z.number().int().nullable(),
})

/**
 * One purchase a team could still release, and what releasing it would give back.
 *
 * `refundIfReleased` is computed by the main process with the very same
 * `refundOf` that the release will write — document §6 gesture 5 asks for that in
 * one line, "così la cifra letta prima di confermare è quella scritta". A
 * renderer that did the arithmetic itself would be a second implementation of
 * rounding, and the day the policy changed only one of the two would follow.
 *
 * `proposedReason` is the listone's proposal, never the answer: `player.delisted_at`
 * is not null means "gone from Serie A". The person running the repair confirms
 * or flips it, per answer 3 — and confirming includes saying no. Flipping it in
 * the panel changes the figure, and the panel recomputes it with the same pure
 * `refundOf`: both policies travel on `ReleaseBoard.window`, which is why the
 * window is part of the board and not a separate fetch.
 */
const releasableRow = z.object({
  purchaseId: z.number().int(),
  playerId: z.number().int(),
  playerName: z.string(),
  pricePaid: z.number().int(),
  slotRole: ROLE,
  proposedReason: RELEASE_REASON,
  refundIfReleased: z.number().int(),
})

/**
 * One release already made: the frozen row, not a join back to the player.
 *
 * `slotRole` and `reason` come from `player_release` and never from `player`,
 * and that is the whole point of the table — a later listone rewrites
 * `role_classic` of every player it carries, and `delisted_at` moves with it:
 * set when the player drops out, back to `null` only if he comes back, through
 * the `columns` of the upsert in `importListone`. `pricePaid` has nowhere else
 * left to come from: the purchase row was deleted.
 *
 * `playerName` is the one field read live, because a name is what a person
 * recognises and `player.name` is not rewritten into something else — the upsert
 * overwrites it with the same surname. It is the surname: the listone names by
 * surname, with an initial when ambiguous.
 */
const releasedRow = z.object({
  id: z.number().int(),
  uuid: z.string(),
  playerId: z.number().int(),
  playerName: z.string(),
  pricePaid: z.number().int(),
  refund: z.number().int(),
  slotRole: ROLE,
  reason: RELEASE_REASON,
})

/**
 * One team on the release board: what it can still let go, what it has let go,
 * and the three numbers its header prints.
 *
 * The header of §6 gesture 5 is the team name and, beside it, "svincolati 3 ·
 * recuperati 24 · in mano 62", with the label before the figure so no word has
 * to agree with a number, and with the zeroes spelled out rather than the row
 * disappearing.
 * `releasedCount` is `released.length` and travels anyway, beside `refunded` and
 * `credits`, which the renderer could not compute at all: `credits` needs the
 * league budget, and the budget is not on this board.
 *
 * `credits` is `creditsOf(budget, spent, sunk)` — invariant 28, the app's single
 * subtraction. `sunk` is not a field here because it never appears alone on this
 * screen: it is the January report that prints "spesi · bruciati · in mano".
 */
const releaseBoardTeam = z.object({
  teamId: z.number().int(),
  name: z.string(),
  color: z.string().nullable(),
  releasable: z.array(releasableRow),
  released: z.array(releasedRow),
  releasedCount: z.number().int(),
  refunded: z.number().int(),
  credits: z.number().int(),
})

/**
 * The whole release screen in one answer, like `auctionState` for the auction.
 *
 * The window travels with it because three things on the screen depend on it and
 * none of them is derivable from the teams: which phase we are in (the buttons),
 * the two refund policies (the figure under a flipped toggle) and the minimum bid
 * of the repair. A second fetch for those would let the board and the window
 * disagree for one render — and the field they would disagree on is money.
 */
const releaseBoard = z.object({
  window: repairWindow,
  teams: z.array(releaseBoardTeam),
})

/**
 * I sette stati dell'aggiornamento, documento 3 §8, parola per parola.
 *
 * Un'unione discriminata e non una stringa più dei campi facoltativi: `version`
 * esiste in tre stati su otto — `available`, `ready`, `manual` — e `percent` in
 * uno solo, e con un oggetto
 * piatto ogni lettore dovrebbe controllarli a mano — cioè dimenticarsene. È la
 * stessa ragione per cui `Violation` in `domain.ts` è discriminata.
 *
 * Otto voci, e le stesse otto del §8: `idle` compreso. «I sette stati» è la
 * riga della roadmap, non del documento che questo blocco copia, e chi conta
 * qui contro il §8 trova pari. Il §4.12 del documento 2 ne disegna sei, e non
 * disegna né `idle` né `checking`, che durano quanto una richiesta di rete.
 *
 * `notes` è **HTML**, non testo: per il provider GitHub electron-updater le
 * prende dal feed Atom della Release. Chi le stampa lo sappia — inserirle in
 * un `dangerouslySetInnerHTML` per farle «vedere bene» aprirebbe la porta a
 * quello che qualcuno scrive nel corpo di una Release.
 */
const updateStatus = z.discriminatedUnion('state', [
  z.object({ state: z.literal('idle') }),
  z.object({ state: z.literal('checking') }),
  z.object({
    state: z.literal('available'),
    version: z.string(),
    notes: z.string().optional(),
  }),
  z.object({ state: z.literal('downloading'), percent: z.number() }),
  z.object({ state: z.literal('ready'), version: z.string() }),
  z.object({ state: z.literal('none') }),
  /** Solo macOS non firmato: il bottone apre la pagina invece di scaricare. */
  z.object({ state: z.literal('manual'), version: z.string(), url: z.string() }),
  z.object({ state: z.literal('error'), message: z.string() }),
])

export type UpdateStatus = z.infer<typeof updateStatus>

export const contracts = {
  'app.instance': {
    input: z.void(),
    output: appInstance,
  },

  'dataset.list': {
    input: z.void(),
    output: z.array(seasonSummary),
  },

  /**
   * Opens the directory picker in the main process. Null if cancelled.
   *
   * Twin of `listone.pick`, and for the same reason: the renderer never names a
   * path of its own, asks for the dialog and receives the one that was actually
   * chosen. A directory, not a file, because `dataset.import` wants the one
   * containing `manifest.json`, which the download of T7b will replace with the
   * fixed URL of document 4 §9.
   */
  'dataset.pick': {
    input: z.void(),
    output: z.object({ dir: z.string() }).nullable(),
  },

  /**
   * The folder of `.xlsx` downloaded from Fantacalcio.it, quotazioni and
   * statistiche together. A different dialog title from `dataset.pick`, which
   * points at the output of the offline pipeline — the two folders look nothing
   * alike and naming the wrong one is the mistake this whole route exists to
   * stop being possible.
   */
  'folder.pick': {
    input: z.void(),
    output: z.object({ dir: z.string() }).nullable(),
  },

  'folder.preview': {
    input: z.object({ dir: z.string() }),
    output: folderPreview,
  },

  /**
   * The same folder the preview just read, imported.
   *
   * It takes only the directory, and re-reads it: the preview's numbers are for
   * the screen, and passing them back would let the renderer decide what gets
   * written. Rule 2 — the service works it out again, from the files.
   */
  'folder.import': {
    input: z.object({ dir: z.string() }),
    output: folderReport,
  },

  /**
   * `dir` is the folder holding `manifest.json`, which the download of T7b will
   * replace with the fixed URL of document 4 §9. Until then it is the only way to
   * point the app at a dataset, and it is why this channel takes a path at all.
   */
  'dataset.import': {
    input: z.object({
      dir: z.string(),
      seasonId: z.string().optional(),
      /**
       * Rewrites even a version identical to the one installed.
       *
       * Exists because a section called "regenerate" must be able to redo the
       * import after a restore or after a doubt: without it, the only possible
       * answer to "redo it" is "it's already up to date". It skips no guard and
       * no backup — it only skips the version comparison.
       */
      force: z.boolean().optional(),
    }),
    output: importReport,
  },

  /**
   * Who dropped off a season's list, and which rosters hold them.
   *
   * Exists for the report of an import: `delisted_at` is a fact about the
   * player, and the question that matters after a January re-import is whose
   * roster it lands in. The signal already reaches the screen in six views,
   * but one cell at a time.
   *
   * Read-only and no consequence: release, refund and re-purchase are other
   * work. Here we only look.
   */
  'dataset.affected': {
    input: z.object({ seasonId: z.string() }),
    output: z.object({
      /** How many players of the season carry a `delisted_at`, in total. */
      delisted: z.number().int(),
      leagues: z.array(
        z.object({
          leagueId: z.number().int(),
          leagueName: z.string(),
          status: LEAGUE_STATUS,
          teams: z.array(
            z.object({
              teamId: z.number().int(),
              teamName: z.string(),
              players: z.array(
                z.object({
                  playerId: z.number().int(),
                  name: z.string(),
                  /**
                   * The price paid, the only thing besides the name this
                   * report prints. The slot's role is absent: nobody reads
                   * it, and a field nobody reads is indistinguishable from a
                   * broken one.
                   */
                  price: z.number().int(),
                }),
              ),
            }),
          ),
        }),
      ),
    }),
  },

  /** Opens the native file dialog in the main process. Null if it was cancelled. */
  'listone.pick': {
    input: z.void(),
    output: z.object({ filePath: z.string() }).nullable(),
  },

  'listone.preview': {
    input: z.object({ filePath: z.string() }),
    output: listonePreview,
  },

  'listone.import': {
    input: z.object({
      filePath: z.string(),
      // Refused here, before the service is ever called: `season.id` is a primary
      // key that `league` and `player` reference and that nothing in the app
      // deletes, so a typo confirmed once stays for good. The service checks
      // again — this is the outer of the two, not the only one.
      seasonId: z.string().regex(/^\d{4}-\d{2}$/, "non è una stagione nella forma '2026-27'"),
    }),
    output: listoneReport,
  },

  /**
   * The whole season, once. Filtering, sorting and the fuzzy search happen in the
   * renderer — see `playerRow`.
   *
   * The T4 version took `role`, `search` and friends and filtered with SQL
   * `LIKE`. Two reasons it could not stay. A round trip per keystroke cannot
   * answer "senza attesa percepibile", and `LIKE` does not tolerate a typo:
   * `%dimarko%` matches nothing, while the fuzzy search finds Dimarco. Keeping
   * both would have meant two searches that disagree about the same listone.
   */
  /**
   * The leagues, newest first: document 2 §4.2 lists them as rows and says
   * nothing about their order, and "the one I was working on" is nearly always
   * the last one touched.
   */
  'league.list': {
    input: z.void(),
    output: z.array(leagueSummary),
  },

  /** Null when the id names nothing: a route left open on a deleted league. */
  'league.get': {
    input: z.object({ id: z.number().int() }),
    output: leagueDetail.nullable(),
  },

  /**
   * The whole wizard in one transaction: rules, teams and slots.
   *
   * Nothing here is a domain rule. "Almeno due squadre", the names that must
   * differ, the season that has to exist and the single team that may be yours
   * are all checked by the service, which has a message for each — refusing them
   * here would answer the person who typed a duplicate name with "Richiesta non
   * valida". What the schema does check is shape: a colour that is a colour, a
   * season written the way seasons are written, integers that are integers.
   *
   * `minBid` is at least 1 and `budget` may be anything from 0 up. That is not
   * an oversight: a puntata minima of zero would make invariant 5's maximum bid
   * meaningless, while a budget too small for the roster is a coherence *warning*
   * of document 2 §4.3 — "lo dice subito, senza bloccare" — and a schema that
   * refused it would be blocking what the document asks to be told.
   */
  'league.create': {
    input: z.object({
      name: z.string().trim().min(1).max(60),
      seasonId: z.string().regex(/^\d{4}-\d{2}$/, "non è una stagione nella forma '2026-27'"),
      mode: MODE,
      auctionFormat: AUCTION_FORMAT,
      budget: z.number().int().min(0),
      minBid: z.number().int().min(1),
      slots,
      teams: z.array(teamDraft),
    }),
    output: leagueDetail,
  },

  /**
   * The rules, and only in `setup` and `pre_auction` — invariant 16. Every field
   * is optional and only what arrives is written, so the defence modifier and the
   * admin/participant role can be flipped without resending a budget.
   */
  'league.update': {
    input: z.object({
      id: z.number().int(),
      name: z.string().trim().min(1).max(60).optional(),
      mode: MODE.optional(),
      auctionFormat: AUCTION_FORMAT.optional(),
      budget: z.number().int().min(0).optional(),
      minBid: z.number().int().min(1).optional(),
      defenseModifier: z.boolean().optional(),
      instanceRole: INSTANCE_ROLE.optional(),
      slots: slots.optional(),
    }),
    output: leagueDetail,
  },

  /**
   * Removing a league removes its teams, purchases, targets, plans and snapshots
   * with it, by cascade.
   *
   * Refused on a crystallised league — invariant 13 — and on one that has
   * purchases in it, which is invariant 9 read one level up: what that invariant
   * protects is not a state but the purchases the cascade would take away. So the
   * question is about the purchases and not about the status, and a league started
   * by mistake and never bid on stays removable whatever state it is in.
   */
  'league.delete': {
    input: z.object({ id: z.number().int() }),
    output: z.void(),
  },

  /* ------------------------------------------------ la lega pluriennale */

  /** Le leghe pluriennali, l'ultima toccata per prima, come `league.list`. */
  'series.list': {
    input: z.void(),
    output: z.array(seriesSummary),
  },

  /**
   * Il contenitore, e — con `adopt` — l'annata che ci finisce dentro subito.
   *
   * `adopt` è il gesto «questa lega diventa pluriennale» della spec §6: chi ha
   * una lega sola e vuole continuarla l'anno prossimo non deve prima creare un
   * contenitore vuoto e poi ricordarsi di metterci dentro quello che ha già. Le
   * due scritture stanno in una transazione sola, perché un contenitore vuoto
   * lasciato in giro da un secondo passo che non è avvenuto è una riga della
   * Home che non vuol dire niente.
   */
  'series.create': {
    input: z.object({
      name: z.string().trim().min(1).max(60),
      adopt: z.number().int().optional(),
    }),
    output: seriesSummary,
  },

  'series.rename': {
    input: z.object({ id: z.number().int(), name: z.string().trim().min(1).max(60) }),
    output: seriesSummary,
  },

  /**
   * Toglie il raggruppamento e **non** le annate: `league.series_id` è
   * `ON DELETE set null`. Quello che sparisce davvero sono i fili fra le
   * squadre, che senza una lega comune non possono più esistere — il servizio li
   * scioglie nella stessa transazione, invariante 19.
   */
  'series.delete': {
    input: z.object({ id: z.number().int() }),
    output: z.void(),
  },

  'series.attach': {
    input: z.object({ seriesId: z.number().int(), leagueId: z.number().int() }),
    output: seriesSummary,
  },

  /**
   * Null quando non è rimasta nessuna lega da mostrare: o l'annata non stava in
   * nessuna — e allora il gesto era già avvenuto — o era l'ultima, e il
   * contenitore rimasto vuoto se ne va con lei.
   */
  'series.detach': {
    input: z.object({ leagueId: z.number().int() }),
    output: seriesSummary.nullable(),
  },

  'team.create': {
    input: z.object({
      leagueId: z.number().int(),
      name: TEAM_NAME,
      manager: MANAGER,
      color: COLOR.nullable(),
      isMine: z.boolean(),
    }),
    output: leagueDetail,
  },

  /** Only what arrives is written. `isMine: true` moves it off whoever had it. */
  'team.update': {
    input: z.object({
      id: z.number().int(),
      name: TEAM_NAME.optional(),
      manager: MANAGER.optional(),
      color: COLOR.nullable().optional(),
      isMine: z.boolean().optional(),
    }),
    output: leagueDetail,
  },

  'team.delete': {
    input: z.object({ id: z.number().int() }),
    output: leagueDetail,
  },

  /**
   * The whole order, not a pair of indices.
   *
   * A move sends where every team ended up, so the service can check the list is
   * exactly the league's teams before touching a row — and so two windows cannot
   * apply "move 3 up" to different starting orders. The rewrite itself passes
   * through negative indices inside the transaction: `UNIQUE (league_id,
   * order_index)` is immediate, and CLAUDE.md says not to touch it.
   */
  'team.reorder': {
    input: z.object({ leagueId: z.number().int(), teamIds: z.array(z.number().int()) }),
    output: leagueDetail,
  },

  /**
   * Says that this team carries on from that one, in an earlier season of the
   * same league — invariant 19. Repeatable: pairing a team that already has an
   * ancestor moves the thread, it does not refuse, because document 2 promises
   * the pairing screen is "rifattibile".
   *
   * Answers with the whole league like every other mutation here, and works on a
   * `closed` one: invariant 13 names `purchase`, `fanta_team` and `league_slot`,
   * and this writes none of the three. That is the entire reason `team_lineage`
   * is a table of its own instead of a column on `fanta_team`.
   */
  'team.pair': {
    input: z.object({ teamId: z.number().int(), carriedFromTeamId: z.number().int() }),
    output: leagueDetail,
  },

  /** The inverse. On a team that has no ancestor it is a no-op, not a refusal. */
  'team.unpair': {
    input: z.object({ teamId: z.number().int() }),
    output: leagueDetail,
  },

  'target.list': {
    input: z.object({ leagueId: z.number().int() }),
    output: z.array(targetRow),
  },

  /**
   * Creates or edits, which is what makes the star of document 2 §4.4 a single
   * gesture: it does not have to know whether the player is already marked.
   *
   * Every editable field is `.nullable().optional()`, and the two are not the
   * same answer. Absent means "leave it as it is" — the star sends nothing but
   * the player and must not wipe the maximum price typed in the detail panel.
   * Null means "clear it", which is the only way back from a tier once given.
   */
  'target.upsert': {
    input: z.object({
      leagueId: z.number().int(),
      playerId: z.number().int(),
      tier: TIER.nullable().optional(),
      maxPrice: PRICE.nullable().optional(),
      rating: RATING.nullable().optional(),
      note: z.string().max(500).nullable().optional(),
    }),
    output: z.array(targetRow),
  },

  'target.delete': {
    input: z.object({ leagueId: z.number().int(), playerId: z.number().int() }),
    output: z.array(targetRow),
  },

  /**
   * Every plan of the league, items included.
   *
   * Whole rather than by id because document 2 §4.7 ends with "due piani si
   * possono affiancare per confronto": a comparison needs both at once, and a
   * plan is at most one roster — twenty-five rows of five fields.
   */
  'plan.list': {
    input: z.object({ leagueId: z.number().int() }),
    output: z.array(planDetail),
  },

  'plan.create': {
    input: z.object({ leagueId: z.number().int(), name: z.string().trim().min(1).max(60) }),
    output: z.array(planDetail),
  },

  'plan.delete': {
    input: z.object({ id: z.number().int() }),
    output: z.array(planDetail),
  },

  /**
   * `slotRole` is not an input: the service reads it from the player. A renderer
   * that could choose which role a player occupies would be able to park a
   * goalkeeper in a defender's cell, and no constraint in the schema says
   * otherwise — `plan_item.slot_role` is a free column with a CHECK on its four
   * letters and nothing tying it to the player it names.
   */
  'plan.addItem': {
    input: z.object({
      planId: z.number().int(),
      playerId: z.number().int(),
      estPrice: PRICE,
    }),
    output: z.array(planDetail),
  },

  /**
   * The estimated price of a cell already filled.
   *
   * Not in the sketch of channels in document 3 §3, which lists `plan.addItem`
   * and `plan.removeItem` and stops. It is added because without it the only way
   * to answer "and if he goes for sixty?" — which is the entire point of a plan —
   * is to empty the cell and fill it again, and a plan is re-priced far more
   * often than it is re-populated.
   */
  'plan.updateItem': {
    input: z.object({
      planId: z.number().int(),
      playerId: z.number().int(),
      estPrice: PRICE,
    }),
    output: z.array(planDetail),
  },

  'plan.removeItem': {
    input: z.object({ planId: z.number().int(), playerId: z.number().int() }),
    output: z.array(planDetail),
  },

  /**
   * The state of the auction, and the answer of every mutation that touches it.
   *
   * Null when the league is gone, like `league.get`. All of it at once because
   * one purchase changes the rose grid for the buying team, the count in the
   * header, the turn if the format is a draft, and the list of free objectives:
   * four pieces of the same photograph, and stitching them together in the
   * renderer would mean holding one of them stale.
   */
  'auction.state': {
    input: z.object({ leagueId: z.number().int() }),
    output: auctionState.nullable(),
  },

  /** Invariant 8. From here on the rules and the listone import are locked. */
  'auction.start': {
    input: z.object({ leagueId: z.number().int() }),
    output: auctionState,
  },

  /**
   * `slotRole` is not an input: the player's role decides it.
   *
   * That is invariant 6 made impossible rather than checked. The price is judged
   * by invariants 2, 4 and 5 in the service and not here: a schema that refused
   * a price too high would answer "Richiesta non valida" where the sentence has
   * to be "Real Fanta può arrivare a 205".
   */
  'auction.assign': {
    input: z.object({
      leagueId: z.number().int(),
      playerId: z.number().int(),
      fantaTeamId: z.number().int(),
      price: z.number().int().min(0),
    }),
    output: auctionState,
  },

  /** `Ctrl/Cmd+Z`: the last purchase, deleted for real. */
  'auction.undo': {
    input: z.object({ leagueId: z.number().int() }),
    output: auctionState,
  },

  /** The arrow of the call format. Null takes the turn away from everyone. */
  'auction.setTurn': {
    input: z.object({
      leagueId: z.number().int(),
      fantaTeamId: z.number().int().nullable(),
    }),
    output: auctionState,
  },

  /** Moves the league into revision. Incomplete rosters do not stop it. */
  'auction.close': {
    input: z.object({ leagueId: z.number().int() }),
    output: auctionState,
  },

  'auction.history': {
    input: z.object({ leagueId: z.number().int() }),
    output: z.array(logEntry),
  },

  /**
   * La revisione del documento 2 §4.10: prezzo e squadra modificabili in linea,
   * il giocatore sostituibile dalla cella.
   *
   * I tre campi sono facoltativi perché la tabella cambia una cella alla volta,
   * e stanno nello stesso canale perché cambiano lo stesso acquisto: separarli
   * darebbe tre transazioni dove l'invariante 12 ne vuole una — il giocatore
   * nuovo decide `slot_role`, e per un istante fra due chiamate il ruolo sarebbe
   * quello di prima.
   *
   * `slotRole` non è un ingresso, esattamente come in `auction.assign`: lo
   * decide il ruolo del giocatore, e un campo in più qui sarebbe un modo di
   * scriverci sopra.
   */
  'purchase.update': {
    input: z.object({
      leagueId: z.number().int(),
      purchaseId: z.number().int(),
      price: z.number().int().min(0).optional(),
      fantaTeamId: z.number().int().optional(),
      playerId: z.number().int().optional(),
    }),
    output: auctionState,
  },

  /** «Ogni riga ha un menu per eliminarla», §4.10. */
  'purchase.delete': {
    input: z.object({ leagueId: z.number().int(), purchaseId: z.number().int() }),
    output: auctionState,
  },


  /* la cristallizzazione — T17, invarianti 13, 14 e 15 */

  'snapshot.list': {
    input: z.object({ leagueId: z.number().int() }),
    output: z.array(snapshotSummary),
  },

  /** Senza `version` risponde l'ultima. Null se non ce n'è ancora nessuna. */
  'snapshot.get': {
    input: z.object({
      leagueId: z.number().int(),
      version: z.number().int().positive().optional(),
    }),
    output: snapshotDetail.nullable(),
  },

  /**
   * Cristallizza: produce lo snapshot, porta la lega in `closed`, apre il
   * resoconto.
   *
   * Le anomalie non sono un ingresso e non sono un controllo: §4.10 le fa
   * elencare dalla conferma dell'interfaccia e non le impone, perché «chi gioca
   * sa se una rosa da 24 è un errore o un accordo tra amici».
   */
  'snapshot.create': {
    input: z.object({
      leagueId: z.number().int(),
      note: z.string().trim().max(200).optional(),
    }),
    output: snapshotDetail,
  },

  /** «Riapri per modifiche», §4.11. L'unica transizione che l'invariante 13 lascia. */
  'snapshot.reopen': {
    input: z.object({ leagueId: z.number().int() }),
    output: z.void(),
  },


  /**
   * Export, documento 2 §4.11: «Il XLSX è per gli amici, il JSON è per l'app».
   *
   * Il percorso non è un ingresso: il renderer chiede, il main apre il dialogo e
   * scrive dove la persona ha davvero indicato. Null quando il dialogo è stato
   * annullato, che non è un errore.
   */
  'snapshot.exportJson': {
    input: z.object({ leagueId: z.number().int(), version: z.number().int().positive().optional() }),
    output: z.object({ path: z.string() }).nullable(),
  },

  'snapshot.exportXlsx': {
    input: z.object({ leagueId: z.number().int(), version: z.number().int().positive().optional() }),
    output: z.object({ path: z.string() }).nullable(),
  },

  /** Il dialogo di apertura, come `listone.pick`. */
  'snapshot.pick': {
    input: z.void(),
    output: z.object({ filePath: z.string() }).nullable(),
  },

  'snapshot.preview': {
    input: z.object({ filePath: z.string() }),
    output: snapshotImportPreview,
  },

  /**
   * «Import JSON per riprendere o spostare una sessione», documento 1 §2.
   *
   * Non una fusione: il §2 mette la riconciliazione fra versioni di partecipanti
   * diversi fuori dalla v1. Il file entra intero o non entra.
   */
  'snapshot.import': {
    input: z.object({ filePath: z.string() }),
    output: snapshotImportReport,
  },

  /* --------------------------------------- l'asta di riparazione, Fase 10 */

  /**
   * Apre la riparazione di gennaio, spec §6 gesto 3.
   *
   * Le tre regole arrivano tutte insieme e nessuna è facoltativa: sono le tre
   * domande del dialogo, e una finestra aperta a metà delle sue regole sarebbe
   * una finestra le cui righe di svincolo non si sanno leggere. Il minimo è
   * precompilato col minimo dell'annata dal renderer, non da qui: un default nel
   * contratto sarebbe una quarta regola che nessuno ha scelto.
   */
  'repair.open': {
    input: z.object({
      leagueId: z.number().int(),
      minBid: z.number().int().min(1),
      refundStillInSerieA: REFUND_POLICY,
      refundGoneFromSerieA: REFUND_POLICY,
    }),
    output: repairWindow,
  },

  /** Null per un'annata che non ha nessuna riparazione, che sono quasi tutte. */
  'repair.get': {
    input: z.object({ leagueId: z.number().int() }),
    output: repairWindow.nullable(),
  },

  /**
   * «Cambia le regole», finché non c'è nessuno svincolo.
   *
   * I tre campi sono facoltativi e arriva solo quello che cambia, come
   * `league.update`: il dialogo li rende tutti e tre, ma un canale che
   * pretendesse l'oggetto intero riscriverebbe anche quello che nessuno ha
   * toccato, e la riga di registro direbbe che sono cambiate tre cose ogni volta.
   */
  'repair.update': {
    input: z.object({
      windowId: z.number().int(),
      minBid: z.number().int().min(1).optional(),
      refundStillInSerieA: REFUND_POLICY.optional(),
      refundGoneFromSerieA: REFUND_POLICY.optional(),
    }),
    output: repairWindow,
  },

  /**
   * «Annulla la riparazione»: la finestra sparisce e l'annata torna dov'era.
   *
   * `void` e non la finestra, che non esiste più. Chi ha chiamato ricarica
   * l'annata, che è l'unica cosa rimasta da guardare — e il suo stato può essere
   * cambiato, perché una finestra aperta da `closed` ce la riporta. Il precedente
   * della firma è `snapshot.reopen` in questo stesso file, che risponde `void`
   * per la stessa ragione.
   */
  'repair.cancel': {
    input: z.object({ windowId: z.number().int() }),
    output: z.void(),
  },

  /** «Chiudi gli svincoli», spec §6 gesto 7: da qui in poi si compra e basta. */
  'repair.closeReleases': {
    input: z.object({ windowId: z.number().int() }),
    output: repairWindow,
  },

  /**
   * «Chiudi la riparazione», spec §6 gesto 9.
   *
   * L'annata torna una revisione normale: adesso si correggono i prezzi di
   * settembre e si sistemano le sviste, che la risposta 9 aveva rimandato. E
   * solo adesso si può cristallizzare la versione nuova, invariante 32.
   */
  'repair.close': {
    input: z.object({ windowId: z.number().int() }),
    output: repairWindow,
  },

  /**
   * The release board, read-only. Every roster, every price paid, and what each
   * release would give back — document §6 gesture 5.
   */
  'repair.board': {
    input: z.object({ windowId: z.number().int() }),
    output: releaseBoard,
  },

  /**
   * One release: the purchase row is deleted and a `player_release` written in its
   * place, in one transaction — invariant 26.
   *
   * `reason` is an input because it is the *confirmed* one (answer 3): the board
   * proposes what the listone says, and this channel carries what the person
   * decided. The refund is **not** an input and never will be: it is invariant 27,
   * and a refund that travelled in the request would be a policy the renderer
   * could rewrite.
   *
   * Answers with the whole board, like every mutation of T11 and T13: one release
   * changes the roster it left, the credits in that team's header, and the count
   * at the top of the screen.
   */
  'repair.release': {
    input: z.object({
      windowId: z.number().int(),
      purchaseId: z.number().int(),
      reason: RELEASE_REASON,
    }),
    output: releaseBoard,
  },

  /**
   * The exact inverse — same uuid, same price, same sequence, same date. Only in
   * phase `release`: once the bidding is open, a purchase put back would be a
   * player possibly already bought by somebody else.
   */
  'repair.undoRelease': {
    input: z.object({ releaseId: z.number().int() }),
    output: releaseBoard,
  },

  /* i confronti fra annate — spec §7 */

  /**
   * Confronto 1: una riga per filo di squadra, una colonna per annata, P/D/C/A
   * e totale.
   *
   * Parte da uno **snapshot** e non dal database, e la spec §7 lo sceglie
   * apposta: «confrontare un'asta a metà con una finita è un paragone che
   * inganna». Le annate mai cristallizzate hanno `version: null` e celle `open`,
   * e la vista lo scrive con `openAnnate`.
   */
  'series.spending': {
    input: z.object({ seriesId: z.number().int() }),
    output: z.object({
      seriesName: z.string(),
      annate: z.array(annataColumn),
      rows: z.array(
        z.object({
          /** Il nome della squadra nell'annata più recente del filo. */
          label: z.string(),
          teamIds: z.array(z.number().int()),
          cells: z.array(spendingCell),
        }),
      ),
      unpaired: z.array(unpairedTeam),
    }),
  },

  /**
   * Confronto 2: i giocatori comprati in almeno due annate della stessa lega.
   *
   * Legge il **database** attraverso il giunto, non gli snapshot: qui l'annata
   * in corso ha senso — «chi ce l'aveva l'anno scorso» è una domanda che si fa
   * mentre l'asta è aperta — e la colonna aperta si nomina «in corso» invece di
   * restare vuota. È la differenza voluta col canale qui sopra.
   */
  'series.rebuys': {
    input: z.object({ seriesId: z.number().int() }),
    output: z.object({
      seriesName: z.string(),
      annate: z.array(annataColumn),
      rows: z.array(
        z.object({
          identityKey: z.string(),
          name: z.string(),
          annateCount: z.number().int(),
          cells: z.array(rebuyCell.nullable()),
        }),
      ),
      unpaired: z.array(unpairedTeam),
    }),
  },

  'player.list': {
    input: z.object({ seasonId: z.string() }),
    output: z.object({
      seasonId: z.string(),
      /** Drives the FBref columns, per document 2 §4.4 and document 1 §6. */
      hasFbref: z.boolean(),
      /** Seasons with statistics, oldest first: what the selector offers. */
      statsSeasons: z.array(z.string()),
      /**
       * The last **completed** season, which is what the table shows until the
       * reader picks another. An auction is prepared in August, when the season
       * on screen has two matchdays in it: its FM and MV would say nothing, and
       * the "Pv ≥ 25 su 38" chip of document 2 §4.4 would select nobody.
       */
      defaultStatsSeason: z.string().nullable(),
      players: z.array(playerRow),
    }),
  },

  /**
   * Il confronto 3 della spec: «in questa lega: 2026-27 → 120 a Gambe Grosse».
   *
   * Una chiamata sola per tutta la lega, non una per giocatore, ed è la stessa
   * ragione che `player.list` scrive per sé: questo dato si legge **dentro il
   * pannello d'asta**, dove il documento 2 §1 non lascia rallentare niente, e un
   * viaggio per battuta non può rispondere a quella richiesta. Il tetto della
   * risposta è (annate precedenti × squadre × slot) righe da quattro campi —
   * qualche centinaio per annata, cioè decine di kilobyte.
   *
   * `annate` è l'elenco degli id di stagione delle annate precedenti di questa
   * lega, dalla più recente. Serve **da solo**, e non è ricavabile da `prices`:
   * distingue «questa lega non ha un passato» — e allora il blocco non si
   * disegna — da «il passato c'è e nessuno l'ha mai preso», che è una frase da
   * dire. `prices` vuoto e `annate` vuoto sono due stati diversi.
   *
   * Vuoto e non un rifiuto quando la lega non sta in nessuna lega pluriennale:
   * una lega che vive un anno solo resta legittima (§4 della spec), e chiedere
   * il suo passato è una domanda sensata con una risposta corta.
   */
  'series.priceHistory': {
    input: z.object({ leagueId: z.number().int() }),
    output: z.object({
      annate: z.array(z.string()),
      prices: z.array(pastPrice),
    }),
  },

  /**
   * I tre canali d'azione del documento 3 §8, più uno di sola lettura.
   *
   * `update.state` è la deviazione, ed è dichiarata: `emit` non conserva
   * l'ultimo payload — trasmette e dimentica (`index.ts`) — quindi una vista
   * montata dopo che lo stato è cambiato non lo saprebbe, e il controllo parte
   * all'avvio, cioè quasi sempre prima che Impostazioni esista. Con il solo
   * topic il pallino resterebbe spento proprio nel caso per cui esiste.
   * Legge e basta: nessuna rete, nessun effetto.
   */
  'update.state': {
    input: z.void(),
    output: updateStatus,
  },

  /** Interroga il feed. Risponde con lo stato d'arrivo; i passaggi vanno sul topic. */
  'update.check': {
    input: z.void(),
    output: updateStatus,
  },

  /**
   * Scarica, e solo se qualcuno l'ha chiesto: il documento lo ripete due volte
   * («Il download non è mai automatico»). I due interruttori che lo garantiscono
   * stanno nel servizio, non qui.
   */
  'update.download': {
    input: z.void(),
    output: updateStatus,
  },

  /**
   * Riavvia e installa. Rifiuta se una lega è in `auction`: installare chiude
   * l'app, e chiuderla in mezzo a un'asta dal vivo è il danno che questo task
   * ha il dovere di non fare.
   */
  'update.install': {
    input: z.void(),
    output: z.void(),
  },
} as const satisfies ContractMap

export type Channel = keyof typeof contracts
export type Input<C extends Channel> = z.infer<(typeof contracts)[C]['input']>
export type Output<C extends Channel> = z.infer<(typeof contracts)[C]['output']>

/**
 * Topics the main process pushes without being asked. Parallel to the channels
 * and typed the same way.
 *
 * Due. `dataset.progress` is emitted by the import service of T7, five times per
 * run. `update.status` arrived with T20 and carries the union declared above,
 * shared with the three channels that return it: one shape, so a state the
 * channel can answer is a state the topic can push.
 *
 * Neither is replayed. `emit` broadcasts to the open windows and keeps nothing,
 * which is why `update.state` exists next door — a subscriber that arrives late
 * has missed everything, and for updates that is the normal case.
 */
export type EventMap = Record<string, z.ZodType>

export const events = {
  'dataset.progress': z.object({
    done: z.number().int(),
    total: z.number().int(),
    label: z.string(),
  }),
  'update.status': updateStatus,
} as const satisfies EventMap

export type EventTopic = keyof typeof events
export type EventPayload<T extends EventTopic> = z.infer<(typeof events)[T]>
