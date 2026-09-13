/**
 * Pure domain functions: roles, calculations, constants. No Node, no DOM, no
 * database — compiled by both tsconfigs, usable from the main process, the
 * renderer and the offline pipeline in tools/.
 *
 * The auction invariants land here in T13, as document 6 §3 prescribes.
 */

/**
 * The four classic roles.
 *
 * Here and not beside each schema that constrains them: the IPC contracts and the
 * dataset format check the same four letters, and two copies drift the day a
 * fifth appears. `src/main/db/schema.ts` keeps its own list on purpose — it
 * declares itself a transcription of the DDL in document 1, and answers to that.
 */
export const CLASSIC_ROLES = ['P', 'D', 'C', 'A'] as const
export type ClassicRole = (typeof CLASSIC_ROLES)[number]

/**
 * The four roles as words, plural, because every sentence that names one names
 * several: "Real Fanta ha già 8 difensori", "servono 96 attaccanti".
 *
 * The only Italian in this file, and here rather than in a component because it
 * already has two callers that must not disagree — the `ROLE_SLOTS_FULL` message
 * of shared/errors.ts, which is handed the word rather than the letter, and the
 * coherence warnings of the wizard. The tables of document 2 §4.4 keep the bare
 * letter on purpose: a column heading is not a sentence.
 */
export const ROLE_LABELS: Readonly<Record<ClassicRole, string>> = {
  P: 'portieri',
  D: 'difensori',
  C: 'centrocampisti',
  A: 'attaccanti',
}

/**
 * The same four in the singular, for the sentences that can name exactly one.
 *
 * Not a nicety: a league with a single slot for a role produces "ha già 1
 * attaccanti", and a message that cannot count to one reads like a machine wrote
 * it — on the screen where someone is being told why the app said no.
 */
export const ROLE_LABELS_ONE: Readonly<Record<ClassicRole, string>> = {
  P: 'portiere',
  D: 'difensore',
  C: 'centrocampista',
  A: 'attaccante',
}

/**
 * The twelve Mantra roles, in the order Fantacalcio.it lists them: goalkeeper
 * first, then outwards from defence.
 *
 * The listone packs them into a single cell separated by ';', up to three per
 * player — 'Dd;Dc', 'E;W'. `B` (braccetto) is easy to miss: it appears in the
 * files and in no summary of the role set.
 */
export const MANTRA_ROLES = ['Por', 'Dd', 'Ds', 'Dc', 'B', 'E', 'M', 'C', 'W', 'T', 'A', 'Pc'] as const
export type MantraRole = (typeof MANTRA_ROLES)[number]

/**
 * The same twelve, spelled out.
 *
 * They live beside `ROLE_LABELS` rather than in the glossary of abbreviations,
 * and the reason is a collision: `C` and `A` belong to both role vocabularies at
 * once and mean different things. Measured on the 2026-27 dataset, Mantra `A` is
 * carried by 33 Classic attaccanti **and by 19 Classic centrocampisti** —
 * Zaccagni, Orsolini and Pulisic read `ruo C` with Mantra `W;A` on the same row.
 * A single object keyed on the drawn string cannot hold two `A`, so the two sets
 * stay two objects and the reference panel prints them under two headings.
 */
export const MANTRA_LABELS: Readonly<Record<MantraRole, string>> = {
  Por: 'portiere',
  Dd: 'difensore destro',
  Ds: 'difensore sinistro',
  Dc: 'difensore centrale',
  B: 'braccetto',
  E: 'esterno',
  M: 'mediano',
  C: 'centrocampista centrale',
  W: 'ala',
  T: 'trequartista',
  A: 'attaccante',
  Pc: 'punta centrale',
}

/**
 * The four steps of document 4: lowercase, NFD with diacritics removed,
 * apostrophes and punctuation removed, multiple spaces collapsed.
 *
 *   Vlahović → vlahovic · N'Dicka → ndicka · Sánchez → sanchez
 *
 * It lives here, and not next to whoever calls it, because two implementations
 * of this would diverge in silence: the pipeline writes `player.name_normalized`
 * with it and the app searches that column with it. If the two ever disagree,
 * searching for a name that exists returns nothing and no test fails.
 *
 * The four cases above are under test in domain.test.ts, per document 6 §7.
 */
export function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^\p{Letter}\p{Number}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The full name, but only when it says something the listone's name does not.
 *
 * The listone writes a surname and, where two players share it, a disambiguating
 * abbreviation: `Martinez L.`, `Pellegrini Lu.`, `Esposito F.P.`. FBref writes
 * given name and surname, for everybody. So the two agree **rarely**, not often:
 * 407 of the 524 names in the 2026-27 listone are a single word, and FBref puts
 * a given name in front of every one of them — `Zortea` against `Nadir Zortea`.
 * What is left is the mononym, the player known by one name and listed under it
 * by both sources, and there are a handful.
 *
 * That the rare case is the rare one still has to be said, because it is the one
 * that reads as a bug: `Bremer · Bremer` on a row, and a spelling repeated in
 * the search index.
 *
 * Compared through `normalizeName` and not by string equality, because the two
 * sources disagree about accents constantly: `Vlahovic` against `Vlahović` is
 * the same name written twice, and showing both would be noise dressed as
 * information.
 */
export function spelledOut(name: string, fullName: string | null): string | null {
  if (fullName === null) return null
  const spelled = normalizeName(fullName)
  if (spelled === '' || spelled === normalizeName(name)) return null
  return fullName
}


/**
 * Which backup files to delete so that at most `keep` survive, newest kept.
 *
 * Pure, and here rather than beside the code that unlinks files, for one reason:
 * it is the only part of the rotation of document 4 §6 that can be off by one,
 * and it cannot fire until an eleventh import — long after anyone is watching it.
 * The names carry a sortable timestamp (see db/backup.ts, which builds them), so
 * lexicographic order is chronological order and no date is ever parsed back.
 *
 * A negative `keep` is clamped to zero rather than refused: this decides how many
 * files to *delete*, and there is no reading of a bad argument that should end in
 * deleting more than everything.
 */
export function backupsToPrune(names: readonly string[], keep: number): string[] {
  const sorted = [...names].sort()
  return sorted.slice(0, Math.max(0, sorted.length - Math.max(0, keep)))
}

/**
 * Serie A plays 38 matchdays. Document 1 §6 asks for it by name rather than as a
 * number scattered through the code, because it is the denominator of
 * `reliability` and a league that changed size would otherwise need finding in
 * every file that divides by it.
 */
export const MATCHDAYS = 38

/**
 * The derived metrics of document 1 §6.
 *
 * Every one of them returns `null` rather than a number when it cannot be
 * computed, and that is the whole design. The alternatives are worse in a way
 * this project has already been bitten by: `0 / 0` is `NaN`, which formats as
 * "NaN" on screen and sorts unpredictably, while substituting zero says
 * something false — a goalkeeper with no rated match would show a malus rate of
 * zero and sort above one who actually played cleanly. The pipeline already
 * makes the same distinction for `Mv` with `Pv 0`: zero is not an average, it is
 * how a file spells "no data".
 *
 * Callers render `null` as an em dash. They must not coalesce it to zero.
 */

/** `null` unless both parts are known and the denominator can divide. */
function ratio(numerator: number | null, denominator: number | null): number | null {
  if (numerator === null || denominator === null) return null
  if (denominator === 0) return null
  return numerator / denominator
}

/** `FM − MV`: how much a player brings beyond the vote itself. */
export function bonusIndex(fantaAvg: number | null, avgVote: number | null): number | null {
  if (fantaAvg === null || avgVote === null) return null
  return fantaAvg - avgVote
}

/**
 * `Pv / 38`: in how many matchdays he actually turned up with a vote.
 *
 * Document 1 §6 names its own limitation, and T10 has to show it: this punishes
 * whoever arrived in January exactly as if he had been benched all autumn. The
 * number is honest, the reading of it is not automatic.
 */
export function reliability(matchesRated: number | null): number | null {
  return ratio(matchesRated, MATCHDAYS)
}

/** `(gialli + rossi×2 + autogol) / Pv`: how often he costs you rather than pays. */
export function malusRate(
  yellowCards: number | null,
  redCards: number | null,
  ownGoals: number | null,
  matchesRated: number | null,
): number | null {
  if (yellowCards === null || redCards === null || ownGoals === null) return null
  return ratio(yellowCards + redCards * 2 + ownGoals, matchesRated)
}

/** `Gs / Pv`: goalkeepers, and worth more with the defence modifier on. */
export function concededPerMatch(
  goalsConceded: number | null,
  matchesRated: number | null,
): number | null {
  return ratio(goalsConceded, matchesRated)
}

/** `Starts / MP`: a starter or someone who comes on. Needs the FBref stage. */
export function startShare(starts: number | null, matchesPlayed: number | null): number | null {
  return ratio(starts, matchesPlayed)
}

/** `Min / MP`: how long he stays on when he plays. Needs the FBref stage. */
export function minutesPerMatch(
  minutes: number | null,
  matchesPlayed: number | null,
): number | null {
  return ratio(minutes, matchesPlayed)
}

/** `CS / Starts`: goalkeepers. Needs the FBref stage. */
export function cleanSheetRate(cleanSheets: number | null, starts: number | null): number | null {
  return ratio(cleanSheets, starts)
}

/**
 * `score / quotazione`, with the guard on zero document 1 §6 asks for by name.
 *
 * A quotazione of zero is not hypothetical: the listone carries it for players
 * who left mid-season, and dividing by it would put them at the top of a column
 * meant to say "good value".
 */
export function convenience(score: number | null, quotazione: number | null): number | null {
  return ratio(score, quotazione)
}

/**
 * The window the empty history names, read from the seasons that are there.
 *
 * Document 2 §8 makes the absent history the one deliberate exception to "uno
 * stato vuoto è un invito ad agire": there is nothing to invite, because he did
 * not play. What the line owes the reader instead is the window it looked in —
 * and the document asks for it to come from the seasons present in
 * `player_season_stat` rather than written by hand, because a dataset that
 * gains or loses a season would otherwise leave the sentence lying.
 *
 * Season ids sort lexicographically because they are `YYYY-YY`: '2023-24' <
 * '2024-25' as strings and as years both.
 */
export function seasonWindow(seasons: readonly string[]): string | null {
  if (seasons.length === 0) return null
  const sorted = [...seasons].sort()
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  return first === last ? first : `${first} → ${last}`
}

/** One season's numbers, structurally: enough for the two rules below. */
type StatRow = Readonly<Record<string, number | null>>

/**
 * Whether there is a history at all — the boundary document 2 §9 draws between
 * absence and scarcity: "Lo storico si nasconde solo quando non c'è, mai perché
 * è poco."
 *
 * History means **past** seasons. The season the listone belongs to does not
 * count, and that is not a reading of the prose but of the two numbers the
 * documents give. §9 says the empty case is "108 giocatori su 524", and 108 is
 * exactly the count of players with no row outside the listone's own season —
 * every one of the 524 has a row for the current one, carrying zeroes rather
 * than nulls. §8 names the window `(2023-24 → 2025-26)` and leaves the current
 * season out of it. A guard that looked at every season would be true for all
 * 524 and the empty state would never appear.
 *
 * That does not hide this season's form: document 4 §4 says "a un'asta di
 * inizio settembre la forma attuale pesa quanto lo storico", so the current
 * season is shown — it just is not what makes a player have a past.
 *
 * `currentSeason` null means "no listone season to exclude": then any row is a
 * history, which is what a caller with nothing else to go on should assume.
 */
export function hasHistory(
  stats: Readonly<Record<string, StatRow>>,
  currentSeason: string | null,
): boolean {
  return Object.keys(stats).some((season) => season !== currentSeason)
}

/**
 * The shared scale of the FM/MV chart, document 2 §4.5.
 *
 * One scale for both series, not one each. Independent axes would draw an MV of
 * 5,9 and an FM of 9,1 at the same height, which is precisely the distance the
 * reader opened the panel to see.
 *
 * Missing seasons are skipped rather than read as zero: a false zero drags the
 * floor down and flattens both lines into the top of the box. And a player whose
 * numbers never moved still gets an interval, because a zero-height range would
 * divide by zero on every point.
 */
export function chartBounds(
  series: readonly (readonly (number | null)[])[],
): { min: number; max: number } | null {
  const values = series.flat().filter((v): v is number => v !== null && Number.isFinite(v))
  if (values.length === 0) return null
  const low = Math.min(...values)
  const high = Math.max(...values)
  if (low === high) return { min: low - 0.5, max: high + 0.5 }
  const pad = (high - low) * 0.08
  return { min: low - pad, max: high + pad }
}

/* ------------------------------------------------------------------ league */

/**
 * The life cycle of document 1 §3, as data rather than as a chain of `if`s
 * scattered through the services.
 *
 * Every arrow of that diagram is here and nothing else is: a state can only be
 * reached from the state the document draws an arrow from. `closed → review` is
 * the reopening, and it is the only arrow that goes backwards — an auction does
 * not return to `pre_auction`, because the purchases already exist.
 */
export const LEAGUE_STATUSES = ['setup', 'pre_auction', 'auction', 'review', 'closed'] as const
export type LeagueStatus = (typeof LEAGUE_STATUSES)[number]

export const LEAGUE_TRANSITIONS: Readonly<Record<LeagueStatus, readonly LeagueStatus[]>> = {
  setup: ['pre_auction'],
  pre_auction: ['auction'],
  auction: ['review'],
  review: ['closed'],
  closed: ['review'],
}

export function canTransition(from: LeagueStatus, to: LeagueStatus): boolean {
  return LEAGUE_TRANSITIONS[from].includes(to)
}

/**
 * Invariant 16: the rules are settled before the auction and read-only after it
 * starts, revision included. `budget`, `min_bid`, `auction_format`, `mode`,
 * `defense_modifier` and `league_slot`.
 *
 * Document 2 §9 gives the reason it is a rule and not a preference: taking the
 * possibility away "elimina una categoria intera di stati incoerenti" — a budget
 * lowered halfway through would make purchases already registered illegal.
 */
export function rulesEditable(status: LeagueStatus): boolean {
  return status === 'setup' || status === 'pre_auction'
}

/**
 * Invariant 9: a team can be removed only in `setup` and `pre_auction`, because
 * afterwards `ON DELETE CASCADE` would take its purchases with it in silence.
 *
 * Adding and reordering answer to the same predicate rather than to a laxer one.
 * The cascade is the documented reason for removal; for the other two it is the
 * arithmetic — `order_index` is the turn of a draft in progress, and a team that
 * appears after the auction starts owns a full budget nobody bid against.
 *
 * Deliberately a second function with the same body as `rulesEditable`. They
 * answer to two different invariants, and the day one of them moves — a rule
 * that stays editable in review, say — a shared predicate would move both.
 */
export function teamListEditable(status: LeagueStatus): boolean {
  return status === 'setup' || status === 'pre_auction'
}

/**
 * Invariant 13: in `closed` nothing is written to `purchase`, `fanta_team` or
 * `league_slot`. Renaming a team or changing its colour is harmless in every
 * other state — it carries no arithmetic — so this is the only thing standing
 * between the cosmetics of a team and the frozen report.
 */
export function frozen(status: LeagueStatus): boolean {
  return status === 'closed'
}

/** Document 2 §4.3, step 3: "precompilati a 3/8/8/6". */
export const DEFAULT_SLOTS: Readonly<Record<ClassicRole, number>> = { P: 3, D: 8, C: 8, A: 6 }

export function totalSlots(slots: Readonly<Record<ClassicRole, number>>): number {
  return CLASSIC_ROLES.reduce((sum, role) => sum + slots[role], 0)
}

/**
 * The ten hues of document 7 §3, replacing the walk around the wheel that
 * document 2 §4.3 asked for and T22 deliberately left alone.
 *
 * **The order is part of the system, not an arrangement of the list.** The
 * first six derive from Okabe-Ito, built to stay apart under colour vision
 * deficiency, lightened for a dark ground; §3 measures their floor at ΔE 14,7
 * under protanopia and deuteranopia. The last four are additions and §3 says
 * so: the seventh drops the floor to 7,4 and the eighth to 3,9, and no better
 * candidate exists because every one that maximises the margin comes back
 * yellow — which is the amber of money, and §2 does not lend it. So a league of
 * six teams or fewer gets a set that is verified, and past that the colour is
 * an accelerator rather than an identifier. That is the limit of the thing, and
 * it is why the two rules of §3 are not optional: a team colour is only ever a
 * **fill** (never a text or a number, which is amber's channel), and the name
 * is always adjacent to it with the board column in a fixed position.
 *
 * Reproduced rather than trusted, in CIE76 on simulated dichromat vision, which
 * is the metric that gives §3 its own figures back: 15,0 / 7,5 / 3,7 against
 * the 14,7 / 7,4 / 3,9 the document prints, on the same pairs it names. Each is
 * the floor across both simulations and not the friendlier of the two: the six
 * measure 15,8 under protanopia and 15,0 under deuteranopia, and 15,0 is the
 * one that means anything.
 *
 * **`--team-10` is not the grey the document printed**, and that is the debt §3
 * opened and sent here — "da risolvere quando la board esiste e si può
 * guardare". Looked at on the board, `#9AA69F` reads as a rule of the interface
 * rather than as a team: at ΔE 3,8 from `--chalk-400` in normal vision, 2,9
 * under protanopia, and 7,3 from its nearest sibling under deuteranopia.
 *
 * `#C67DBD` replaces it, chosen by measuring the whole gamut under three
 * constraints rather than by eye: at least 18 from the label grey in every
 * vision, at least 12 from the five colours that already mean something, and a
 * contrast on `--pitch-900` inside the band the other nine occupy (5,93 to
 * 9,02:1) — without that last one the search answers with the brightest tint
 * the gamut allows, and a tenth column that is the lightest thing on screen is
 * no more an identity than a grey one. What it buys, worst case across normal,
 * protanopia and deuteranopia:
 *
 *   #9AA69F   fratelli 7,3    etichette 3,8 / 2,9     contrasto 7,03:1
 *   #C67DBD   fratelli 14,4   etichette 52,5 / 20,8   contrasto 5,97:1
 *
 * `fratelli` is the worst case across the three visions. The label column gives
 * both, normal vision first, because the debt §3 opened was stated in normal
 * vision — and the guard in `domain.test.ts` measures it there for a reason it
 * writes out: under deuteranopia `--team-3` falls to 6,6 from the same grey, so
 * a floor on the worst case would reject one of the six verified tints.
 *
 * The runner-up was a mint `#85DFA7`, better separated still, and the board
 * itself rules it out: "reparto completo" draws `--confirmed` as an inset rule,
 * so moss is now a **fill** and §3's channel rule no longer holds it apart from
 * a team colour. The mint sits ΔE 15,4 from moss; the orchid, 48,7 from the
 * nearest of the five.
 *
 * What it costs, and it should be said rather than discovered: in normal vision
 * its nearest sibling is `--team-6` rosa at 15,2, so the palette gains a third
 * tint in the pink-violet arc. That is above the 14,7 floor §3 claims for the
 * verified six, and the tenth colour is assigned last in any case.
 *
 * The hex is what goes in `fanta_team.color`, not the name: a palette that
 * gains or loses a tint later must not repaint the teams of a league already
 * played. When it does have to — as here, where the two lists share no value —
 * it takes a migration, and `0003_team_colours.sql` is the one that did it.
 */
export const TEAM_COLORS = [
  { value: '#E89A3C', label: 'arancio' },
  { value: '#6FC3EC', label: 'celeste' },
  { value: '#3FAE83', label: 'verde' },
  { value: '#7E9DE8', label: 'blu' },
  { value: '#E8735A', label: 'vermiglio' },
  { value: '#D48FB5', label: 'rosa' },
  { value: '#A9C34A', label: 'lime' },
  { value: '#B78FE0', label: 'violetto' },
  { value: '#C79B6B', label: 'terra' },
  { value: '#C67DBD', label: 'orchidea' },
] as const

/**
 * One item moved inside a list, as a new list.
 *
 * Pure and shared because two very different places do the same move: the wizard,
 * where the teams are not in the database yet and the order is an array, and the
 * optimistic redraw of the teams view while the transaction of `team.reorder`
 * runs. Out-of-range indices return the list unchanged rather than throwing —
 * a drag that ends outside the list is a gesture that did nothing, not an error.
 */
export function move<T>(items: readonly T[], from: number, to: number): T[] {
  const copy = [...items]
  if (from < 0 || from >= copy.length || to < 0 || to >= copy.length || from === to) return copy
  const [item] = copy.splice(from, 1)
  copy.splice(to, 0, item)
  return copy
}

/**
 * `desired` if it is exactly `current` in another order, `null` otherwise.
 *
 * The guard `team.reorder` needs, and the reason it is here rather than inline in
 * the service: a reorder that quietly accepted a list missing an id would leave
 * that team with its old `order_index` and produce a duplicate the moment two
 * teams end up on the same number. `UNIQUE (league_id, order_index)` would catch
 * it — from inside a transaction, as `UNKNOWN`, which is the failure mode
 * CLAUDE.md names by hand.
 *
 * Compared as multisets — both sides sorted, then element by element — and not
 * as sets. Membership plus equal length looks like the same check and is not:
 * `[1,1,2]` against `[1,2,2]` has every member on both sides and is not a
 * reordering of it. Written the set way, the guard against that case turned out
 * to be unreachable through the only door callers use, which is the way a test
 * passes while proving nothing.
 */
export function permutationOf(
  current: readonly number[],
  desired: readonly number[],
): number[] | null {
  if (current.length !== desired.length) return null
  const a = [...current].sort((x, y) => x - y)
  const b = [...desired].sort((x, y) => x - y)
  return a.every((id, i) => id === b[i]) ? [...desired] : null
}

/**
 * The two coherence checks of document 2 §4.3, step 3, which "lo dice subito,
 * senza bloccare": `squadre × slot` against the players a role actually has, and
 * `budget` against `slot × puntata minima`.
 *
 * Warnings and not refusals. A league with more slots than players is a league
 * whose auction ends with empty benches — unusual, entirely legal, and none of
 * the app's business to forbid.
 *
 * `available` null means no listone is loaded for that season, and then only the
 * budget half runs: saying "0 attaccanti disponibili" when the truth is "nobody
 * has looked" would be a false alarm on the one screen that must not cry wolf.
 */
export type CoherenceWarning =
  | { code: 'NOT_ENOUGH_PLAYERS'; role: ClassicRole; needed: number; available: number }
  | { code: 'BUDGET_BELOW_SLOTS'; budget: number; needed: number }

export function coherenceWarnings(input: {
  teams: number
  slots: Readonly<Record<ClassicRole, number>>
  budget: number
  minBid: number
  available: Readonly<Record<ClassicRole, number>> | null
}): CoherenceWarning[] {
  const warnings: CoherenceWarning[] = []

  if (input.available !== null) {
    for (const role of CLASSIC_ROLES) {
      const needed = input.teams * input.slots[role]
      const available = input.available[role]
      if (needed > available) warnings.push({ code: 'NOT_ENOUGH_PLAYERS', role, needed, available })
    }
  }

  // Every slot has to be fillable at the minimum bid, or the roster cannot be
  // completed at any price — invariant 4 read before a single purchase exists.
  const needed = totalSlots(input.slots) * input.minBid
  if (needed > input.budget) {
    warnings.push({ code: 'BUDGET_BELOW_SLOTS', budget: input.budget, needed })
  }

  return warnings
}

/* ---------------------------------------------------------- the auction */

/**
 * What one team's roster is, arithmetically. Everything the invariants of
 * document 1 §5 need, and nothing else.
 *
 * This is the shape document 6 §3 prescribes, and the reason it exists: "le
 * invarianti che contano davvero — puntata massima, completabilità, slot pieni,
 * crediti residui — sono aritmetica su un oggetto piccolo. **Non hanno bisogno
 * di un database.**" The service reads three numbers out of SQLite and hands
 * them over; the rules live here, where a test on plain Node can reach them.
 */
export type RosterState = {
  /** Credits not yet spent. */
  credits: number
  /** Slots already taken, per role. */
  filled: Readonly<Record<ClassicRole, number>>
  /** Slots the league gives, per role. */
  slots: Readonly<Record<ClassicRole, number>>
}

export function freeSlots(r: RosterState): number {
  return CLASSIC_ROLES.reduce((n, role) => n + (r.slots[role] - r.filled[role]), 0)
}

/**
 * Invariant 5, the signature element of document 2 §2 — "la cifra più grande
 * sullo schermo dopo il nome del giocatore in asta".
 *
 * `crediti − (slot_liberi − 1) × min_bid`, with the guard the invariant names by
 * hand: at zero free slots it is zero, and without that line the formula would
 * return `credits + minBid` — forty credits becoming forty-one on precisely the
 * team that can no longer buy anything.
 *
 * The floor at zero covers the other end. A team cannot get there during an
 * auction, because invariant 4 refuses the purchase that would put it there —
 * but revision can, since invariant 11 lets those violations through as
 * warnings, and a negative maximum bid on screen would be nonsense.
 */
export function maxBid(r: RosterState, minBid: number): number {
  const free = freeSlots(r)
  if (free <= 0) return 0
  return Math.max(0, r.credits - (free - 1) * minBid)
}

/**
 * The two numbers a price is judged against, kept apart.
 *
 * `floor` is what the price may not go under. `reserve` is what `maxBid` keeps
 * back for the slots still empty. Until the repair window they were the same
 * number — the league minimum — and `checkPurchase` took it once and used it
 * twice.
 */
export type BidBounds = { floor: number; reserve: number; floorFrom: 'league' | 'repurchase' }

/**
 * Invariant 30: the floor of a price has one implementation, and this is it.
 * The service calls it inside the transaction; the assignment panel calls it to
 * grey the button out "per cortesia", rule 2 of CLAUDE.md.
 *
 * Two numbers and not one, and the reason is measured rather than argued. On the
 * `checkPurchase` of before this split, an empty roster with 500 credits accepts
 * a price of 24 with a minimum of 1 and answers `EXCEEDS_MAX_BID { max: 0, keep:
 * 576 }` with a minimum of 24; at 30 credits and two free slots, `{ max: 6, keep:
 * 24 }`. The two agree only when exactly one slot is free, because there `maxBid`
 * is `credits − 0 × minBid` and the minimum drops out of the arithmetic. So a
 * repurchase floor written over that one parameter would silently move the
 * ceiling — and the `keep` in the sentence — of every team with more than one
 * free slot.
 *
 * `paidByThisTeam` is what **this** team paid for **this** player before
 * releasing him, and `null` is the ordinary case. It is answer 5 of the spec:
 * whoever releases a player may take him back at the full price he cost;
 * everybody else pays the window's minimum. Which is why the floor is a fact
 * about a **pair**, player × team, and cannot be a column on either of them.
 *
 * `floorFrom` is not decoration: it is what tells the caller which of the two
 * refusals to word, and they are two different sentences. Deriving it again from
 * `floor > minBid` at the point of the message is the same rule written twice.
 */
export function bidBounds(minBid: number, paidByThisTeam: number | null): BidBounds {
  // Sotto il minimo non si scende: la revisione permette un acquisto a 0
  // (`purchase_price >= 0`), quindi un pavimento preso alla lettera potrebbe
  // nascere sotto il minimo legale. E `<=` e non `<`, perché a parità di cifra il
  // numero sarebbe lo stesso e cambierebbe soltanto la frase del rifiuto, che
  // direbbe «per riprenderlo serve la stessa cifra» dove la cifra è la puntata
  // minima di tutti.
  if (paidByThisTeam === null || paidByThisTeam <= minBid) {
    return { floor: minBid, reserve: minBid, floorFrom: 'league' }
  }
  return { floor: paidByThisTeam, reserve: minBid, floorFrom: 'repurchase' }
}

/**
 * The five codes an assignment can break. A subset of `ErrorCode` by hand,
 * because `shared/errors.ts` imports this file and the arrow cannot go both
 * ways: the service that raises them turns each into its message.
 *
 * That "subset" is checked and not promised: `errors.test.ts` keeps a
 * `satisfies Record<ViolationCode, ErrorCode>` whose keys are exhaustive, so a
 * sixth variant added here without its message is a compile error there.
 */
export type ViolationCode = Violation['code']

/**
 * A violation carries the numbers its message will need, and the union is
 * discriminated so the compiler knows *which* numbers.
 *
 * Not `detail: Record<string, number>`, which is what this was first: on that
 * type `detail.n` is a `number` even when there is no `n`, so renaming a key
 * here would leave the refusal saying "Alfa ha undefined crediti" with the
 * typecheck green and every test passing. The header of shared/errors.ts
 * promises that a missing parameter is a compile error; between the check and
 * the message that promise is only true if this union keeps it.
 */
export type Violation =
  | { code: 'BELOW_MIN_BID'; blocking: boolean; detail: { n: number } }
  | { code: 'BELOW_REPURCHASE_FLOOR'; blocking: boolean; detail: { n: number } }
  | { code: 'ROLE_SLOTS_FULL'; blocking: boolean; detail: { n: number } }
  | { code: 'INSUFFICIENT_CREDITS'; blocking: boolean; detail: { n: number } }
  | { code: 'EXCEEDS_MAX_BID'; blocking: boolean; detail: { max: number; keep: number } }

/**
 * Every rule of merit an assignment has to satisfy, in one function with the
 * severity as a parameter.
 *
 * One function and not two, and that is invariant 11 made testable: during the
 * auction these refuse, in revision they are computed and shown. Two
 * implementations would share the arithmetic on the first day and disagree on
 * some later one — and the one that runs a single evening a year is the one that
 * would be wrong.
 *
 * The fourth argument is a `BidBounds` and not a number, because the number was
 * doing two jobs: the floor of the price, and the reserve inside `maxBid` and
 * `keep`. They were the same number until the repair window gave a team its own
 * floor on a player it had released. Measured before the split: an empty roster
 * with 500 credits accepts 24 against a minimum of 1 and refuses it against a
 * minimum of 24, `{ max: 0, keep: 576 }`. Passing the repurchase floor in that
 * slot would have moved the ceiling of every team with more than one free slot.
 *
 * The floor is tested **once**, and `floorFrom` picks which of the two sentences
 * it is: two minimums racing on one refusal would print two rows about the same
 * price, which is exactly what invariants 2 and 4 are kept apart to avoid below.
 * It stays the first of the three checks, so the specific sentence wins over the
 * generic one.
 *
 * What is *not* here: invariants 1, 6 and 7 — the same player twice, the slot
 * that must match the role, the player from another season. Document 1 §5 calls
 * them structural and keeps them blocking even in revision, and they need the
 * database to answer, so they stay in the service beside the query that sees
 * them.
 */
export function checkPurchase(
  r: RosterState,
  role: ClassicRole,
  price: number,
  bid: BidBounds,
  severity: 'blocking' | 'advisory',
): Violation[] {
  const blocking = severity === 'blocking'
  const violations: Violation[] = []

  if (price < bid.floor) {
    violations.push(
      bid.floorFrom === 'repurchase'
        ? { code: 'BELOW_REPURCHASE_FLOOR', blocking, detail: { n: bid.floor } }
        : { code: 'BELOW_MIN_BID', blocking, detail: { n: bid.floor } },
    )
  }

  // Invariant 3.
  if (r.filled[role] >= r.slots[role]) {
    violations.push({ code: 'ROLE_SLOTS_FULL', blocking, detail: { n: r.filled[role] } })
  }

  /**
   * Invariants 2 and 4, and only one of the two ever speaks.
   *
   * They overlap: a price above the credits is also above the maximum bid, so
   * both would fire and the screen would carry two sentences about the same
   * money. Document 2 §7 gives them separate rows because they answer different
   * questions — "ha 218 crediti" is the blunt fact, "può arrivare a 205" is the
   * precise one — and printed together the precise one makes the problem look
   * like thirteen credits when it is eighty.
   *
   * Invariant 4 is not a third check. Completability says the credits left must
   * cover the free slots at the minimum bid; substitute it into the maximum bid
   * of invariant 5 and it is the same inequality. Writing them separately is how
   * they would come to disagree.
   */
  if (price > r.credits) {
    violations.push({ code: 'INSUFFICIENT_CREDITS', blocking, detail: { n: r.credits } })
  } else {
    const max = maxBid(r, bid.reserve)
    if (price > max) {
      violations.push({
        code: 'EXCEEDS_MAX_BID',
        blocking,
        detail: { max, keep: Math.max(0, freeSlots(r) - 1) * bid.reserve },
      })
    }
  }

  return violations
}

/**
 * Invariante 29: chi si può comprare dentro la finestra di riparazione.
 *
 * «In Serie A a gennaio» ha due fonti che possono dire il contrario l'una
 * dell'altra, e la conferma dell'utente vince **in tutti e due i versi**. Un
 * giocatore che qualcuno ha svincolato dichiarando «non è più in Serie A» non si
 * ricompra nemmeno se il listone di gennaio è in ritardo e lo porta ancora; uno
 * svincolato come «resta in Serie A» si ricompra anche se il listone lo ha già
 * tolto. Il listone decide solo dove nessuno ha svincolato niente.
 *
 * Era il difetto comune alle tre proposte della progettazione: filtravano tutte
 * su `delisted_at`, e su quello la conferma dell'utente avrebbe spostato i
 * **crediti** e non la **disponibilità**. Il gesto che chiede all'utente di
 * confermare esiste proprio perché il listone può sbagliarsi: qui è dove quella
 * conferma serve a qualcosa.
 *
 * Qui e non nel servizio perché i lettori sono più d'uno e stanno in due
 * processi. Il primo è `requireBuyableInWindow` in `src/main/services/repair.ts`,
 * che è quello che rifiuta davvero; gli altri stanno nel pannello
 * d'assegnazione, che deve filtrare i risultati e contare la banda sopra la
 * lista con la **stessa** popolazione, o mostrerebbe un giocatore che l'Invio
 * poi rifiuta.
 *
 * Il primo argomento è ignorato quando il secondo c'è, ed è voluto: chi chiama
 * per una riga di svincolo passa `false` e non il `delisted` vero, così chi
 * legge la chiamata non crede che il listone abbia voce in capitolo.
 */
export function inSerieAInRepair(delisted: boolean, released: ReleaseReason | null): boolean {
  return released === null ? !delisted : released === 'still_in_serie_a'
}

/**
 * The anomalies of a roster at rest, which the panel of document 2 §4.10 groups
 * by team and shows in full.
 *
 * A sibling of `checkPurchase` rather than a reuse of it, because the two answer
 * different questions on the same arithmetic. That one judges a purchase about
 * to happen; this one judges the state revision *finds* a team in. A purchase
 * that violates nothing can leave a team one goalkeeper short, and no violation
 * would ever say so.
 *
 * This is the second half of invariant 11: computed and shown, never blocking.
 * It is what makes the screen usable at all — §4.10, "mentre sposti un giocatore
 * da una squadra all'altra la seconda è per forza sforata per un istante".
 *
 * Discriminated like `Violation`, and for the reason written there: on a
 * `detail: Record<string, number>` every key reads as a `number` whether it is
 * there or not, and the panel would say "sforato di undefined crediti" with the
 * typecheck green.
 */
export type RosterAnomaly =
  | { code: 'OVER_BUDGET'; detail: { n: number } }
  | { code: 'NOT_COMPLETABLE'; detail: { credits: number; slots: number } }
  | { code: 'ROLE_OVER'; role: ClassicRole; detail: { have: number; slots: number } }
  | { code: 'ROLE_MISSING'; role: ClassicRole; detail: { n: number } }

export function rosterAnomalies(r: RosterState, minBid: number): RosterAnomaly[] {
  const anomalies: RosterAnomaly[] = []

  /**
   * Invariants 2 and 4, and only one of the two ever speaks — the same
   * arrangement `checkPurchase` makes for the same overlap. A team past its
   * budget cannot complete its roster either, and both lines together would put
   * two sentences about one problem in a panel whose whole claim is that every
   * line in it is worth reading.
   */
  if (r.credits < 0) {
    anomalies.push({ code: 'OVER_BUDGET', detail: { n: -r.credits } })
  } else {
    /**
     * Nessuna guardia su `free`, e non è una dimenticanza: qui i crediti sono
     * per forza ≥ 0, quindi con zero slot liberi — o meno di zero, che in
     * revisione capita a chi ha un ruolo di troppo — il confronto è già falso da
     * sé. La versione con `free > 0 &&` davanti è passata dal giro delle
     * mutazioni senza che un solo test se ne accorgesse: era una riga che
     * nessun dato poteva raggiungere.
     */
    const free = freeSlots(r)
    if (r.credits < free * minBid) {
      anomalies.push({ code: 'NOT_COMPLETABLE', detail: { credits: r.credits, slots: free } })
    }
  }

  /**
   * Invariant 3 and its mirror, in two passes so that every role over its limit
   * is listed before every role short of it — the order of the panel drawn in
   * §4.10, where "9 difensori su 8" sits above "1 portiere mancante".
   *
   * A role short of its slots is not an invariant at all: nothing forbids it,
   * and during the auction it is the normal state of every team. It is an
   * anomaly *here* because the auction is over and nobody is going to fill it
   * later, which is exactly the difference revision makes.
   */
  for (const role of CLASSIC_ROLES) {
    if (r.filled[role] > r.slots[role]) {
      anomalies.push({
        code: 'ROLE_OVER',
        role,
        detail: { have: r.filled[role], slots: r.slots[role] },
      })
    }
  }
  for (const role of CLASSIC_ROLES) {
    if (r.filled[role] < r.slots[role]) {
      anomalies.push({
        code: 'ROLE_MISSING',
        role,
        detail: { n: r.slots[role] - r.filled[role] },
      })
    }
  }

  return anomalies
}

/**
 * Invariant 8: an auction opens with at least two teams and the slots set.
 *
 * "Gli slot configurati" is read as at least one slot somewhere: a league whose
 * roster is entirely zeroes has nothing to auction, and the wizard cannot
 * produce one — but the rules stay editable until this moment, so somebody can.
 */
export function canStartAuction(input: {
  teams: number
  slots: Readonly<Record<ClassicRole, number>>
}): boolean {
  return input.teams >= 2 && totalSlots(input.slots) > 0
}

/* --------------------------------------- the score, document 1 §6 */

/**
 * How much each past season counts, most recent first.
 *
 * Three because the dataset carries three, and decreasing because a fantamedia
 * from two summers ago describes a different player. Normalised by the weights
 * actually used, not by their total: somebody with one past season gets that
 * season's average, not a third of it.
 */
export const RECENCY_WEIGHTS = [3, 2, 1] as const

/**
 * The counters a season of history carries, as the score reads them.
 *
 * A subset of `player_season_stat` written as nullable everywhere: FBref's four
 * columns are absent when the optional stage never ran, and Fantacalcio's own
 * are absent for a season the player did not play.
 */
export type SeasonCounters = {
  matchesRated: number | null
  avgVote: number | null
  fantaAvg: number | null
  yellowCards: number | null
  redCards: number | null
  ownGoals: number | null
  goalsConceded: number | null
  matchesPlayed: number | null
  starts: number | null
  minutes: number | null
  cleanSheets: number | null
}

const COUNTERS = [
  'matchesRated',
  'avgVote',
  'fantaAvg',
  'yellowCards',
  'redCards',
  'ownGoals',
  'goalsConceded',
  'matchesPlayed',
  'starts',
  'minutes',
  'cleanSheets',
] as const

/**
 * The recent past of a player, as one season.
 *
 * **Every term of the score reads this**, not the season being auctioned, and
 * the reason is a number: on the 2026-27 listone the current season's row is
 * not empty and is not zeros — it carries the **first two matchdays**, for 328
 * players out of 524. Scoring on it made a striker who had scored three goals in
 * his single appearance the best player in Italy by a factor of two, because his
 * `bonus_index` for those ninety minutes was 9.
 *
 * So the window is the same one `FM_attesa` uses: up to three past seasons,
 * weighted towards the recent, a season not played skipped. Averaging the
 * counters and then taking the ratios — rather than averaging the ratios —
 * keeps a season of two appearances from weighing as much as a season of
 * thirty-eight inside the same window.
 *
 * Each field is averaged over the seasons that **have** it, so FBref's columns
 * do not drag towards zero the years before the stage was ever run.
 */
export function pastWindow(
  stats: Readonly<Record<string, Partial<SeasonCounters>>>,
  currentSeasonId: string,
): SeasonCounters | null {
  const past = Object.entries(stats)
    .filter(
      ([id, s]) =>
        // `<` e non `!==`: una stagione **più recente** di quella scelta non è
        // passato. Con due listoni importati il selettore del §4.4 lascia
        // guardare il 2025-26, e `!==` dava alle due giornate del 2026-27 il
        // peso massimo — cioè il difetto appena chiuso, rientrato dalla porta
        // del selettore.
        id < currentSeasonId && (s.matchesRated ?? 0) > 0 && (s.fantaAvg ?? null) !== null,
    )
    // Season ids sort as strings the way they sort as years: '2025-26' > '2024-25'.
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .slice(0, RECENCY_WEIGHTS.length)

  if (past.length === 0) return null

  const window = {} as SeasonCounters
  for (const field of COUNTERS) {
    let weighted = 0
    let total = 0
    past.forEach(([, season], i) => {
      const value = season[field]
      if (value === null || value === undefined) return
      weighted += RECENCY_WEIGHTS[i] * value
      total += RECENCY_WEIGHTS[i]
    })
    window[field] = total === 0 ? null : weighted / total
  }
  return window
}

/**
 * `FM_attesa`, the first term of §6's formula — which §6 names and does not
 * define.
 *
 * There is no projection model and there will not be one: document 1 §2 puts
 * "previsioni con modelli statistici" outside the v1. So the expectation is the
 * past, weighted towards the recent, and a season the player did not play does
 * not count: `matchesRated` at zero is not a bad average, it is no average.
 *
 * The window `pastWindow` builds, read on one field. What that window excludes
 * and why is written there.
 */
export function expectedFantaAvg(
  stats: Readonly<Record<string, Partial<SeasonCounters>>>,
  currentSeasonId: string,
): number | null {
  return pastWindow(stats, currentSeasonId)?.fantaAvg ?? null
}

/**
 * The six weights of §6's formula, one set per role.
 *
 * Six and not five: §6 writes the formula with five terms and then says that for
 * goalkeepers, with the defence modifier on, `conceded_per_match` counts. It has
 * to enter somewhere, and a term whose weight is zero on every other role
 * changes nothing for them.
 */
export type ScoringWeights = {
  fantaAvg: number
  reliability: number
  bonus: number
  starts: number
  malus: number
  conceded: number
}

/**
 * The defaults, differentiated by role as §6 asks.
 *
 * `fantaAvg` is 1 everywhere on purpose: the score stays **on the scale of a
 * fantamedia**, roughly 5 to 11, so a number in that column can be read against
 * the FM beside it instead of being an index out of nowhere. Everything else
 * adjusts it by at most a couple of points.
 *
 * For goalkeepers the bonus weight is **minus one**, and that is §6's "conta la
 * MV pura" read literally: `FM − (FM − MV)` is the MV. The obvious-looking zero
 * is wrong, and wrong in a way that shows: a goalkeeper's fantamedia already
 * carries the goals he conceded — measured on this dataset, `FM − MV` averages
 * −1.05 across the 34 goalkeepers with a window and tracks `−Gs/Pv` almost
 * exactly — so with the defence modifier on, the sixth term subtracted them a
 * second time. The penalty hit whoever actually played twice and whoever never
 * left the bench not at all, and the column put the reserves on top: a third
 * keeper with one appearance and a quotazione of 1 came out as the most
 * expensive goalkeeper in the listone.
 *
 * Attackers weight the bonus most, which is the other half of §6's line.
 * `conceded` is non-zero only for goalkeepers, and `weightsFor` silences it
 * unless the league plays with the defence modifier.
 *
 * Goalkeepers also weight continuity at twice everyone else's rate, and the
 * number is measured rather than felt. Their scores live in a narrow band —
 * every keeper's fantamedia sits between 5 and 7 — so at 1.5 a good afternoon
 * outweighed a whole season: a third-choice keeper with one appearance, a
 * quotazione of 1 and a clean sheet came third in the listone. At 3 the top of
 * the column is Svilar, Carnesecchi, Maignan, Falcone, De Gea, which is five
 * starters; at 4 nothing improves further. For an outfielder a small sample is
 * a gamble, for a reserve keeper it is nothing at all.
 */
export const DEFAULT_WEIGHTS: Readonly<Record<ClassicRole, ScoringWeights>> = {
  P: { fantaAvg: 1, reliability: 3, bonus: -1, starts: 0.5, malus: 0.5, conceded: 1 },
  D: { fantaAvg: 1, reliability: 1.5, bonus: 0.8, starts: 0.5, malus: 1, conceded: 0 },
  C: { fantaAvg: 1, reliability: 1.5, bonus: 1, starts: 0.5, malus: 0.8, conceded: 0 },
  A: { fantaAvg: 1, reliability: 1.5, bonus: 1.5, starts: 0.5, malus: 0.5, conceded: 0 },
}

/**
 * The weights a league actually uses: its own if it has any, the defaults
 * otherwise, with `conceded` silenced unless the defence modifier is on.
 *
 * A league that overrides one role keeps the defaults for the other three,
 * because a partial override is the normal kind: whoever changes the attackers'
 * bonus weight has no opinion about goalkeepers.
 *
 * `custom` has no caller yet, and that is the deferral T12b's roadmap line
 * makes: its "Serve:" list asks for the defaults, and `league.scoring_weights`
 * — a JSON column that has existed since T11 with nothing reading it — stays
 * unread until something can edit it. The seam is here so that the day it can,
 * the formula does not move.
 */
export function weightsFor(
  role: ClassicRole,
  defenseModifier: boolean,
  custom?: Partial<Record<ClassicRole, Partial<ScoringWeights>>> | null,
): ScoringWeights {
  const base = { ...DEFAULT_WEIGHTS[role], ...(custom?.[role] ?? {}) }
  return defenseModifier ? base : { ...base, conceded: 0 }
}

export type ScoreInput = {
  expectedFantaAvg: number | null
  reliability: number | null
  bonusIndex: number | null
  startShare: number | null
  malusRate: number | null
  concededPerMatch: number | null
}

/**
 * §6's formula, with the sixth term.
 *
 * No expected fantamedia, no score: a player with nothing behind him has nothing
 * to be scored on, and a zero would put him below everyone instead of outside
 * the ranking. The column says so by being empty.
 *
 * Measured on 2026-27: 132 of the 524 have no score. Not 108, which is the
 * number of players with no past row at all — the other 24 have rows for seasons
 * they never played, and a season with no appearances is not a bad average, it
 * is no average.
 *
 * The other five terms contribute zero when they are missing rather than being
 * renormalised away. Renormalising would change the *scale* between a player
 * with FBref data and one without, and the two would stop being comparable in a
 * column sorted by that very number. FBref is all-or-nothing per season, so in
 * practice either everybody has those terms or nobody does.
 */
export function playerScore(input: ScoreInput, w: ScoringWeights): number | null {
  if (input.expectedFantaAvg === null) return null
  const term = (value: number | null, weight: number): number => (value === null ? 0 : value * weight)
  return (
    input.expectedFantaAvg * w.fantaAvg +
    term(input.reliability, w.reliability) +
    term(input.bonusIndex, w.bonus) +
    term(input.startShare, w.starts) -
    term(input.malusRate, w.malus) -
    term(input.concededPerMatch, w.conceded)
  )
}

export type PricedPlayer = {
  id: number
  role: ClassicRole
  score: number | null
  quotazione: number | null
}

export type PriceMarket = {
  budget: number
  teams: number
  slots: Readonly<Record<ClassicRole, number>>
  minBid: number
}

/**
 * `total` split across `weights` as whole numbers that still add up to `total`.
 *
 * Largest remainder: floor everything, then hand the leftovers to whoever lost
 * the most in the flooring. Rounding each share on its own loses or invents
 * credits — on this dataset the drift ran from −5 to +4 depending on how many
 * teams the league has — and a total that only sometimes adds up is worse than
 * one that never does, because it looks right until somebody checks.
 *
 * Ties go to the earlier index, so the same league split twice gives the same
 * numbers. Order is the caller's, and both callers here order by score.
 */
export function shareOut(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((n, w) => n + w, 0)
  if (sum <= 0) return weights.map(() => 0)

  const exact = weights.map((w) => (total * w) / sum)
  const out = exact.map((v) => Math.floor(v))
  let left = total - out.reduce((n, v) => n + v, 0)

  /**
   * A parità di resto vince l'indice più basso — e senza doverlo dire: l'array
   * è costruito in ordine di indice e `sort` in JavaScript è stabile per
   * specifica. Lo spareggio esplicito `|| a.i - b.i` c'era ed è passato dal
   * giro delle mutazioni senza che un test se ne accorgesse.
   */
  const byRemainder = exact
    .map((v, i) => ({ rest: v - Math.floor(v), i }))
    .sort((a, b) => b.rest - a.rest)

  for (const { i } of byRemainder) {
    if (left <= 0) break
    out[i] += 1
    left -= 1
  }
  return out
}

/**
 * The expected price of §6: the score normalised on the credits available per
 * role. «Non è una previsione, è un riferimento per costruire le fasce.»
 *
 * Three steps, and only the first is a decision. The credits in play are
 * `budget × squadre`. **How they split between roles is the listone's own
 * opinion**, not a table written here: the quotazioni already are what the
 * market thinks a role is worth, summed over the players who will actually be
 * bought — `slot × squadre` of them. A league with eight defenders and one
 * goalkeeper gets a different split from one with three goalkeepers, without
 * anybody choosing percentages.
 *
 * Inside a role, each player takes the share of the pool his score is worth.
 * Below the cut everyone is worth the minimum bid, which is true: those are the
 * players nobody raises for. Whoever has **no score** has no price either — the
 * price is derived from the score, and a confident `1` beside an empty column
 * would be the row claiming to know something it just said it does not.
 *
 * The credits are conserved, and by construction rather than by luck: both
 * splits go through `shareOut`. The only way out is the minimum bid lifting
 * somebody the arithmetic put below it, which adds credits that are not there —
 * rare, and visible, because the sum then exceeds the budget instead of missing
 * it.
 */
export function expectedPrices(
  players: readonly PricedPlayer[],
  market: PriceMarket,
): Map<number, number> {
  const prices = new Map<number, number>()
  const ranked = new Map<ClassicRole, PricedPlayer[]>()
  const quota = new Map<ClassicRole, number>()

  for (const role of CLASSIC_ROLES) {
    const inside = players
      .filter((p) => p.role === role && p.score !== null)
      .sort((a, b) => (b.score as number) - (a.score as number))
      .slice(0, market.slots[role] * market.teams)
    ranked.set(role, inside)
    quota.set(
      role,
      inside.reduce((n, p) => n + (p.quotazione ?? 0), 0),
    )
  }

  for (const player of players) {
    if (player.score !== null) prices.set(player.id, market.minBid)
  }

  const pools = shareOut(
    market.budget * market.teams,
    CLASSIC_ROLES.map((role) => quota.get(role) as number),
  )

  CLASSIC_ROLES.forEach((role, i) => {
    const inside = ranked.get(role) as PricedPlayer[]
    const shares = shareOut(
      pools[i],
      inside.map((p) => Math.max(0, p.score as number)),
    )
    inside.forEach((p, j) => prices.set(p.id, Math.max(market.minBid, shares[j])))
  })

  return prices
}

/* ------------------------------------------------- objectives and plans */

/**
 * The five tiers of `target.tier`, which the schema constrains with a
 * `CHECK (tier BETWEEN 1 AND 5)`.
 *
 * The column is nullable and the board of document 2 §4.6 has a row for that:
 * the star of §4.4 adds an objective in one gesture, and one gesture cannot also
 * ask which tier. `null` is "marked, not yet placed", and the drag between rows
 * is what turns it into a number.
 */
export const TIERS = [1, 2, 3, 4, 5] as const
export type Tier = (typeof TIERS)[number]

/** The rating of a target, a `CHECK (rating BETWEEN 1 AND 5)` in the schema. */
export const MAX_RATING = 5

/** What the header of a role column says, per document 2 §4.6. */
export type RoleTotals = {
  count: number
  /** Sum of the maximum prices that are set. A target without one adds nothing. */
  maxPriceTotal: number
  /** `maxPriceTotal / budget`, null when there is no budget to weigh against. */
  budgetShare: number | null
}

type TargetLike = { roleClassic: ClassicRole; tier: number | null; maxPrice: number | null }

export function targetTotals(
  targets: readonly TargetLike[],
  budget: number,
): Record<ClassicRole, RoleTotals> {
  const totals = {} as Record<ClassicRole, RoleTotals>
  for (const role of CLASSIC_ROLES) {
    const mine = targets.filter((t) => t.roleClassic === role)
    const maxPriceTotal = mine.reduce((sum, t) => sum + (t.maxPrice ?? 0), 0)
    totals[role] = {
      count: mine.length,
      maxPriceTotal,
      budgetShare: budget > 0 ? maxPriceTotal / budget : null,
    }
  }
  return totals
}

/**
 * The warning document 2 §4.6 asks for by name: "se la somma dei prezzi massimi
 * dei tuoi obiettivi di fascia 1 supera il budget, l'app lo dice, perché è
 * esattamente l'errore che si fa preparando l'asta".
 *
 * Across every role and not per role, which is what makes it the error it
 * describes: eight first-choice players are affordable one department at a time
 * and unaffordable together. Null when there is nothing to say.
 */
export function tierOneOverBudget(
  targets: readonly TargetLike[],
  budget: number,
): { total: number; budget: number } | null {
  const total = targets
    .filter((t) => t.tier === 1)
    .reduce((sum, t) => sum + (t.maxPrice ?? 0), 0)
  return total > budget ? { total, budget } : null
}

/**
 * What one role's row says beside its label in the grid of document 2 §4.7 —
 * the same two figures the board of §4.6 puts at the head of a column, beside a
 * count this grid has no use for, its cells being countable on sight.
 *
 * Grouped on `items` and not on the cells of `planCells`, so a player beyond his
 * role's slots counts here too. He occupies no cell, but his crediti are spent
 * all the same — `spent` below already includes him — and the two numbers end up
 * printed a few centimetres apart. Leaving him out would keep the grid right and
 * make the arithmetic wrong: the four roles would stop adding up to `spent`, and
 * neither figure would fail on its own to say so.
 *
 * Every item carries a `slotRole` out of `CLASSIC_ROLES`, so the four roles
 * partition the plan exactly. That is what makes the sum an invariant worth a
 * test rather than a coincidence worth a comment.
 */
export type PlanRoleTotals = {
  spent: number
  /**
   * `spent / budget`, null when there is no budget to weigh against.
   *
   * The same guard `targetTotals` puts on its own share, and not a dead branch:
   * `contracts.ts` takes `budget` from 0 up on purpose, "un budget troppo piccolo
   * per la rosa" being a coherence warning rather than a refusal.
   */
  budgetShare: number | null
}

/**
 * What the bar of document 2 §4.7 shows above a plan.
 *
 * `remaining` is `budget - spent` and stays that way. Invariant 28 gives the credits left to a
 * **roster** a single implementation, `creditsOf` at the foot of this file, and this is not it: a
 * plan weighs an intention against the whole grid — `slotsTotal` is `totalSlots(slots)`, all
 * twenty-five cells — while `creditsOf` weighs money already spent, and money burned by a release,
 * against one team. There is no team here to burn anything: `plan` carries no `fanta_team_id` at
 * all, and `PlansView.tsx:246` hands this function `league.budget`.
 *
 * Handing it the credits left after a January repair would compare the money of three slots with
 * the cost of twenty-five; the repair spec §7 point 4 measures the result, `byRole.C.budgetShare`
 * coming out at 290%. Written here because the mistake is not visible from the call site.
 */
export type PlanTotals = {
  spent: number
  remaining: number
  slotsTotal: number
  slotsFilled: number
  slotsLeft: number
  /**
   * `remaining / slotsLeft` — "media disponibile per slot rimanente, che è il
   * numero che dice se il piano regge".
   *
   * Null on a full roster rather than zero, and the guard is the same one
   * invariant 5 puts on the maximum bid: dividing by no slots at all is not a
   * small average, it is a question with no meaning. Callers show an em dash.
   */
  perSlot: number | null
  /** What each role costs and what share of the budget it takes. */
  byRole: Record<ClassicRole, PlanRoleTotals>
}

type PlanItemLike = { slotRole: ClassicRole; estPrice: number }

export function planTotals(
  items: readonly PlanItemLike[],
  slots: Readonly<Record<ClassicRole, number>>,
  budget: number,
): PlanTotals {
  const spent = items.reduce((sum, item) => sum + item.estPrice, 0)
  const remaining = budget - spent
  const slotsTotal = totalSlots(slots)
  // Counted against the grid, not against the list: an item beyond its role's
  // slots occupies no cell, so it must not consume one in the arithmetic either.
  const cells = planCells(items, slots)
  const slotsFilled = CLASSIC_ROLES.reduce((sum, role) => sum + cells[role].filled.length, 0)
  const slotsLeft = slotsTotal - slotsFilled
  const byRole = {} as Record<ClassicRole, PlanRoleTotals>
  for (const role of CLASSIC_ROLES) {
    const roleSpent = items
      .filter((item) => item.slotRole === role)
      .reduce((sum, item) => sum + item.estPrice, 0)
    byRole[role] = { spent: roleSpent, budgetShare: budget > 0 ? roleSpent / budget : null }
  }
  return {
    spent,
    remaining,
    slotsTotal,
    slotsFilled,
    slotsLeft,
    perSlot: slotsLeft > 0 ? remaining / slotsLeft : null,
    byRole,
  }
}

/**
 * The grid of document 2 §4.7, role by role: which cells are filled, how many
 * are empty, and who is left over.
 *
 * The overflow is not a defensive nicety. Invariant 16 lets the slots be edited
 * for as long as the league is in `setup` or `pre_auction`, so a plan built on
 * eight defenders survives the day someone sets defenders to six. Two items then
 * belong to no cell, and the alternatives are both worse than showing them: the
 * grid would drop two players without saying so, or `planTotals` would count a
 * roster as fuller than the grid can draw.
 *
 * Order inside a role is the order given, which is `priority` as the database
 * returns it — the plan reads the way it was built.
 */
export function planCells<T extends PlanItemLike>(
  items: readonly T[],
  slots: Readonly<Record<ClassicRole, number>>,
): Record<ClassicRole, { filled: T[]; empty: number; overflow: T[] }> {
  const cells = {} as Record<ClassicRole, { filled: T[]; empty: number; overflow: T[] }>
  for (const role of CLASSIC_ROLES) {
    const mine = items.filter((item) => item.slotRole === role)
    const filled = mine.slice(0, slots[role])
    cells[role] = {
      filled,
      // No guard against a negative: `filled` comes out of a slice on
      // `slots[role]`, so it can never be longer than the cap and the difference
      // never goes below zero. A `Math.max(0, …)` here would be a line no data
      // can reach — and no test would notice it was never reached.
      empty: slots[role] - filled.length,
      overflow: mine.slice(slots[role]),
    }
  }
  return cells
}

/** One band of rows in the board of document 7 §10, shared by every column. */
export type BoardGroup = {
  role: ClassicRole
  /** Rows drawn for this role, the same number in every column. */
  rows: number
  /**
   * How many of those rows sit past the league's own slots — zero in an auction,
   * and only ever positive because revision let a violation through.
   */
  beyond: number
}

export type BoardCell = { slotRole: ClassicRole; price: number }

/**
 * The board of document 7 §10 — "squadre in colonna, slot in riga, raggruppati
 * per ruolo" — as rows and cells, for a whole league at once.
 *
 * **One function and not two, deliberately.** Splitting it into "how many rows
 * per role" and "the cells of one column" gives the caller two results it can
 * disagree with itself about, and the disagreement has a worst case rather than
 * an awkward one: padding a column to a row count computed from a different set
 * of teams drops the players past it *silently*. That is the ninth defender of
 * invariant 11 — the anomaly §4.10 exists to show — vanishing from the screen.
 * Deriving both from the same argument makes it impossible instead of unlikely.
 *
 * **Rows are the maximum across the league, not the league's slots.** A team can
 * hold more than its slots for one role: the auction refuses it (invariant 3,
 * `ROLE_SLOTS_FULL` blocking), revision allows it as an advisory. When that
 * happens the whole band grows by a row and the other columns show an empty
 * cell there, because columns that do not line up are not a board. `Dots` had
 * the same rule before this and drew the excess in `taken`; `planCells` has the
 * opposite one and cuts it into an `overflow` list, which is right for a grid
 * that stands alone and wrong for one whose rows are shared.
 *
 * **A role with no rows at all is left out**, not drawn empty — §9 lets a league
 * decide it has no goalkeepers, and a "P" followed by nothing reads as a
 * rendering fault. `rows` is zero only when the league gave the role no slots
 * *and* nobody bought one.
 *
 * **Order inside a band is the price paid, descending**, which is the reading
 * the sketch in §10 prints (`Meret 14` over `Falcone 3`) and the one the
 * expanded roster already used: the question is who a team has up front, not in
 * what order it bought. Ties keep the order given — `Array.prototype.sort` is
 * stable, and the rosters arrive ordered by `purchase.sequence` — so two players
 * bought at the same price stay put instead of trading places on every redraw.
 *
 * **`complete` per role comes back with the cells**, and it is here rather than
 * in the component for the reason document 6 gives: it is arithmetic on slots,
 * so it is testable without a database — and the one way it goes wrong is a
 * comparison that reads true on a role the league does not have.
 *
 * Counted off the rosters and not off `team.filled`, though the two agree by
 * construction (`auctionState` builds them from one query). What has to match
 * here is the number of cells and the number of players *drawn in them*, and
 * that is a fact about this function, not an invariant of the main process.
 */
export function boardGrid<T extends BoardCell>(
  slots: Readonly<Record<ClassicRole, number>>,
  rosters: readonly (readonly T[])[],
): {
  groups: BoardGroup[]
  columns: { cells: Record<ClassicRole, (T | null)[]>; complete: Record<ClassicRole, boolean> }[]
} {
  const byRole = rosters.map((roster) => {
    const grouped = {} as Record<ClassicRole, T[]>
    for (const role of CLASSIC_ROLES) {
      grouped[role] = roster.filter((item) => item.slotRole === role).sort((a, b) => b.price - a.price)
    }
    return grouped
  })

  const groups: BoardGroup[] = []
  for (const role of CLASSIC_ROLES) {
    const rows = Math.max(slots[role], ...byRole.map((grouped) => grouped[role].length))
    if (rows > 0) groups.push({ role, rows, beyond: rows - slots[role] })
  }

  const columns = byRole.map((grouped) => {
    const cells = {} as Record<ClassicRole, (T | null)[]>
    const complete = {} as Record<ClassicRole, boolean>
    for (const role of CLASSIC_ROLES) {
      const rows = groups.find((group) => group.role === role)?.rows ?? 0
      cells[role] = Array.from({ length: rows }, (_, i) => grouped[role][i] ?? null)
      // `slots > 0` before the comparison, and it is not defensive padding:
      // `canStartAuction` only asks that the slots add up to something, so a
      // league with no goalkeepers at all is allowed and §9 says as much. There
      // `filled >= slots` is `0 >= 0` — true for every column — and the band,
      // which exists only because revision let a goalkeeper through, would
      // announce that all ten teams had completed it.
      complete[role] = slots[role] > 0 && grouped[role].length >= slots[role]
    }
    return { cells, complete }
  })

  return { groups, columns }
}

/* ------------------------------------------------ the listone import */

/** A row already in the database, with its delisting mark. */
export type ListoneKnown = { sourceId: number; name: string; delistedAt: number | null }

/** A row from the file about to be installed. */
export type ListoneIncoming = { sourceId: number; name: string }

export type ListoneDiff = {
  added: number
  updated: number
  /** Who was there, is not in the new file, and was not already marked. */
  delisted: number
  /** Who was marked and reappears: `delisted_at` goes back to null. */
  restored: number
  /**
   * The names of who is leaving, in full.
   *
   * A count says how many, and in January the question is *who*: they are the
   * players someone already has on their roster.
   */
  leaving: readonly ListoneIncoming[]
  /**
   * The rows behind `restored`, for the import rather than for the screen.
   *
   * A returning player is a row that already exists, so the upsert takes the
   * `DO UPDATE` branch and writes him no arrival date at all. Whoever installs
   * a listone stamps `player.arrived_at` on these separately, in a loop of its
   * own beside the one that marks `leaving` — and needs the rows, not a count,
   * to do it.
   */
  restoring: readonly ListoneIncoming[]
  /**
   * Who was not in the previous listone: `added` plus `restoring`, by name.
   *
   * **The same population `player.arrived_at` marks**, and that is the whole
   * reason it is one field and not two counts added up by each caller: the set
   * the preview lists and the set the import stamps have to be the same set, or
   * they come apart the day one of the two is changed alone.
   *
   * Someone who left in August and comes back in January is as new to the
   * January auction as someone who was never there — spec §6, gesture 1.
   */
  entering: readonly ListoneIncoming[]
  /** `entering.length`: the total beside the truncated list, as `delisted` is beside `leaving`. */
  arrived: number
}

/**
 * String comparison and not `localeCompare`: that depends on the system's ICU,
 * and this project is developed on two machines. An order that differs between
 * the two would fail the test on only one of them.
 *
 * One comparator for both lists, because they are read one under the other on
 * the same screen.
 */
const byName = (a: ListoneIncoming, b: ListoneIncoming): number =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0

/**
 * What would change by installing a listone on top of the one already there.
 *
 * Exists to be called twice, by the preview and by the import, so the numbers
 * shown beforehand and the ones written afterward are the same by construction
 * and not two counts written in two places.
 *
 * The case it was written for is the one nobody has ever measured: document
 * 5's Id stability check was run *between* seasons, and inside a single season
 * it doesn't exist. If Fantacalcio.it renumbered the players in January, the
 * upsert on `(season_id, source_id)` would not fail — it would insert an
 * entire listone and mark the other one. From here it comes out as
 * `added: 524, delisted: 524`.
 */
export function listoneDiff(
  known: readonly ListoneKnown[],
  incoming: readonly ListoneIncoming[],
): ListoneDiff {
  const before = new Map(known.map((k) => [k.sourceId, k]))
  const arriving = new Set(incoming.map((r) => r.sourceId))

  let updated = 0
  // Projected and not pushed whole: the incoming rows are `Quotazione`s
  // (eleven fields) or dataset players (eighteen) — `listoneDiff` takes
  // both — and either way these lists travel to a contract and to a screen
  // that want a name. `leaving` projects for the same reason.
  const added: ListoneIncoming[] = []
  const restoring: ListoneIncoming[] = []
  for (const row of incoming) {
    const was = before.get(row.sourceId)
    if (was === undefined) added.push({ sourceId: row.sourceId, name: row.name })
    else {
      updated += 1
      if (was.delistedAt !== null) restoring.push({ sourceId: row.sourceId, name: row.name })
    }
  }

  const leaving = known
    .filter((k) => !arriving.has(k.sourceId) && k.delistedAt === null)
    .map((k) => ({ sourceId: k.sourceId, name: k.name }))
    .sort(byName)

  const entering = [...added, ...restoring].sort(byName)

  return {
    added: added.length,
    updated,
    delisted: leaving.length,
    restored: restoring.length,
    leaving,
    restoring,
    entering,
    arrived: entering.length,
  }
}

/* ------------------------------------------------------ the call round */

/** One team, as the round reads it: an identity and a place in the order. */
export type CallRoundTeam = {
  id: number
  orderIndex: number
  isMine: boolean
}

/**
 * One purchase. `teamId` is the **buyer**, which in a call auction **can** be a
 * team other than the one that called: whoever calls opens the bidding, and
 * anybody still in the round can outbid them. The pointer never moves onto this
 * id.
 *
 * The possibility and not a frequency, because there is no number to give: the
 * app records who buys, not who calls, so nothing in the database can say how
 * often the two differ.
 */
export type CallRoundPurchase = {
  teamId: number
  role: ClassicRole
  sequence: number
}

export type CallRoundRole = {
  role: ClassicRole
  state: 'closed' | 'current' | 'future'
  /** Calls left in this reparto. Exact: the slots are frozen once the auction opens. */
  callsLeft: number
  /** Calls from now before this reparto opens. Zero for the one under way. */
  startsIn: number
  /**
   * Calls before mine, counted **from zero**: `0` means the call is mine now.
   * `null` means I do not call in this reparto — I have closed it, or no team
   * is mine. Zero and null are different answers, and an ordinal would make
   * them indistinguishable.
   */
  mineIn: number | null
  /**
   * The same count measured from this reparto's **own** first call, which is
   * what the ordinal of a future reparto needs.
   *
   * For the reparto under way it is `mineIn` itself, and deliberately so: its
   * first call is in the past, and counting from there would answer a question
   * nobody is asking.
   */
  mineFromStart: number | null
}

export type CallRound = {
  /**
   * Null when every reparto is closed — the auction is over — or when the
   * league has no teams at all.
   */
  current: {
    role: ClassicRole
    /** Team id, deduced. Nothing to do with `league.current_turn_team_id`. */
    caller: number
    /** Team ids still in the round, from the caller onwards, wrapping. */
    queue: number[]
    /** Team ids that have closed this reparto, in league order. */
    out: number[]
    /** Whether my team has called at least once in this reparto. */
    mineCalled: boolean
  } | null
  roles: CallRoundRole[]
  /** Null when no team is flagged `is_mine`, which the schema allows. */
  mineId: number | null
}

/**
 * The round of calls, deduced from the purchases.
 *
 * The rule, dictated by the user and written out in §2 of the design: the
 * reparti run P → D → C → A; a reparto ends only when *every* team has filled
 * its slots for it; a team that has filled them leaves the round and is skipped;
 * and the next reparto opens with the team after the last one to have called.
 *
 * Two things travel separately on purpose, and keeping them apart is the whole
 * correctness of this function. The **pointer** walks `order_index`, the order
 * settled before the auction, one place per call. The **purchase** credits the
 * buyer, who may be anyone still in the round. Advancing the pointer onto the
 * buyer would produce numbers that are deterministic, plausible and wrong.
 *
 * Filled slots are counted here from `purchases` rather than taken from
 * `auctionTeam.filled`, which carries the same numbers: two sources for one
 * truth is two things that can disagree, and only one of them can be right.
 */
export function callRound(input: {
  teams: readonly CallRoundTeam[]
  slots: Readonly<Record<ClassicRole, number>>
  purchases: readonly CallRoundPurchase[]
}): CallRound {
  const order = [...input.teams].sort((a, b) => a.orderIndex - b.orderIndex)
  const n = order.length
  if (n === 0) return { current: null, roles: [], mineId: null }

  const at = new Map(order.map((t, i) => [t.id, i]))
  const me = order.findIndex((t) => t.isMine)
  const mineId = me === -1 ? null : order[me].id

  /** The first index from `from` onwards, wrapping, for which `ok` holds. */
  function firstFrom(from: number, ok: (i: number) => boolean): number | null {
    for (let k = 0; k < n; k++) {
      const i = (from + k) % n
      if (ok(i)) return i
    }
    return null
  }

  /**
   * The first index strictly after `after`, wrapping. `k` runs to `n` and not to
   * `n - 1` so that a lone survivor is returned again: with one team left in the
   * round, the next caller is that same team.
   */
  function nextAfter(after: number, ok: (i: number) => boolean): number | null {
    for (let k = 1; k <= n; k++) {
      const i = (after + k) % n
      if (ok(i)) return i
    }
    return null
  }

  const byRole: Record<ClassicRole, CallRoundPurchase[]> = { P: [], D: [], C: [], A: [] }
  for (const p of [...input.purchases].sort((a, b) => a.sequence - b.sequence)) {
    if (at.has(p.teamId)) byRole[p.role].push(p)
  }

  const filled = order.map(
    () => ({ P: 0, D: 0, C: 0, A: 0 }) as Record<ClassicRole, number>,
  )
  for (const role of CLASSIC_ROLES) {
    for (const p of byRole[role]) filled[at.get(p.teamId)!][role] += 1
  }

  let startAt = 0
  let lastCaller: number | null = null
  let current: CallRound['current'] = null

  for (const role of CLASSIC_ROLES) {
    const cap = input.slots[role]
    // A reparto with no slots has no calls at all, but nothing special has to
    // say so: `done[i]` never goes negative, so `inRound` is false for every
    // team the moment `cap <= 0`, and `firstFrom` below returns `null` in
    // bounded time — the `if (pointer === null) continue` right after it
    // already produces the same `continue` a dedicated guard would. Verified
    // with /muta: removing an earlier, explicit `if (cap === 0) continue`
    // here left every test green, including the whole of `domain.test.ts`,
    // with no infinite loop.
    const done = order.map(() => 0)
    const inRound = (i: number): boolean => done[i] < cap

    let pointer = firstFrom(startAt, inRound)
    if (pointer === null) continue

    let mineCalled = false
    for (const p of byRole[role]) {
      if (pointer === me) mineCalled = true
      lastCaller = pointer
      done[at.get(p.teamId)!] += 1
      pointer = nextAfter(pointer, inRound)
      if (pointer === null) break
    }

    if (pointer === null) {
      // Reparto closed. The next one opens with the team after the last caller.
      if (lastCaller !== null) startAt = (lastCaller + 1) % n
      continue
    }

    const queue: number[] = []
    for (let k = 0; k < n; k++) {
      const i = (pointer + k) % n
      if (inRound(i)) queue.push(order[i].id)
    }
    current = {
      role,
      caller: order[pointer].id,
      queue,
      out: order.filter((_, i) => !inRound(i)).map((t) => t.id),
      mineCalled,
    }
    break
  }

  /**
   * One reparto played out under the single assumption §5 declares: **each team
   * will call as many more times as it has slots left**. It is the neutral one —
   * it favours nobody, and its total is exact, because the calls left in a
   * reparto are its free slots however they are distributed.
   *
   * Applied to the reparto under way it reproduces the direct count, so every
   * number in the panel comes out of one model instead of three that can
   * disagree. Applied to the ones after it, §5 measures it wrong about eleven
   * times in twelve — which is why the panel says «circa» there and not here.
   *
   * Terminates because every step decrements a strictly positive entry.
   */
  function play(
    remaining: readonly number[],
    from: number,
  ): { mineAt: number | null; last: number | null } {
    const rem = [...remaining]
    const alive = (i: number): boolean => rem[i] > 0
    let pointer = firstFrom(from, alive)
    let k = 0
    let mineAt: number | null = null
    let last: number | null = null
    while (pointer !== null) {
      if (pointer === me && mineAt === null) mineAt = k
      rem[pointer] -= 1
      last = pointer
      pointer = nextAfter(pointer, alive)
      k += 1
    }
    return { mineAt, last }
  }

  const roles: CallRoundRole[] = []
  let cumulative = 0
  let opensAt = 0
  let reached = false

  for (const role of CLASSIC_ROLES) {
    const cap = input.slots[role]
    // No floor at zero on this subtraction: `checkPurchase` makes
    // `ROLE_SLOTS_FULL` blocking during the auction (`severityOf('auction')` in
    // `services/auction.ts`), and this deduction only runs while a league is
    // `auction` — `CallOrder.tsx` is the only caller, mounted only in
    // `AuctionView`. So `filled` can never exceed the slot count here, and a
    // floor was dead code: /muta left it standing through the whole suite,
    // `domain.test.ts` included, with nothing to show for it.
    const remaining = order.map((_, i) => cap - filled[i][role])
    const callsLeft = remaining.reduce((a, b) => a + b, 0)

    if (current !== null && role === current.role) {
      reached = true
      const sim = play(remaining, at.get(current.caller)!)
      roles.push({
        role,
        state: 'current',
        callsLeft,
        startsIn: 0,
        mineIn: sim.mineAt,
        mineFromStart: sim.mineAt,
      })
      cumulative += callsLeft
      if (sim.last !== null) opensAt = (sim.last + 1) % n
      continue
    }

    if (!reached) {
      roles.push({
        role,
        state: 'closed',
        callsLeft,
        startsIn: 0,
        mineIn: null,
        mineFromStart: null,
      })
      continue
    }

    const sim = play(remaining, opensAt)
    roles.push({
      role,
      state: 'future',
      callsLeft,
      startsIn: cumulative,
      mineIn: sim.mineAt === null ? null : cumulative + sim.mineAt,
      mineFromStart: sim.mineAt,
    })
    cumulative += callsLeft
    if (sim.last !== null) opensAt = (sim.last + 1) % n
  }

  return { current, roles, mineId }
}

/* --------------------------------------- the multi-annata league, spec §5 */

/**
 * Whether a team may declare itself the continuation of another, and if not,
 * which of the four reasons applies.
 *
 * A discriminated union rather than a boolean because the four refusals are four
 * different sentences: `errors.ts` maps them onto `CARRY_SAME_LEAGUE`,
 * `CARRY_NO_SERIES`, `CARRY_OTHER_SERIES` and `CARRY_NOT_EARLIER`, and a caller
 * that could only say "no" would have to guess which.
 */
export type CarryCheck =
  | { ok: true }
  | { ok: false; reason: 'same-league' | 'no-series' | 'other-series' | 'not-earlier' }

/**
 * Invariant 19, the pure half: the ancestor of a team belongs to an **earlier
 * annata of the same league**.
 *
 * SQLite cannot express this — a `CHECK` admits no subquery — so it lives in
 * code, which means it can go silent. What the caller supplies is two rows'
 * worth of facts, read from `fanta_team` joined to `league`; the reading stays in
 * `services/lineage.ts` and happens **inside** the transaction, because a guard
 * separated from its write by an `await` protects the past.
 *
 * The order of the guards is part of the contract, not an accident:
 *
 * - `same-league` first, so two teams of the same annata are told they are the
 *   same annata rather than sent off to create a series they do not need.
 * - `no-series` before the comparison, because `null !== null` is **false**: two
 *   leagues that belong to no series at all would otherwise pass the series
 *   check and be treated as relatives. That is the one wrong answer here that
 *   would be a wrong answer in the permissive direction.
 * - `>=` and not `>` on the seasons: two annate of one league can never share a
 *   season (invariant 18, `idx_series_season`), and if one day they did — a
 *   series recomposed by hand — an ancestor from the same season is still not an
 *   ancestor.
 *
 * Season ids are compared as strings on purpose: `season_id` is fixed-width
 * `YYYY-YY` (document 4 §3), so lexicographic order **is** chronological order,
 * and `seasonWindow` above already relies on the same property.
 */
export function canCarryFrom(
  team: { leagueId: number; seriesId: number | null; seasonId: string },
  ancestor: { leagueId: number; seriesId: number | null; seasonId: string },
): CarryCheck {
  if (team.leagueId === ancestor.leagueId) return { ok: false, reason: 'same-league' }
  if (team.seriesId === null || ancestor.seriesId === null) return { ok: false, reason: 'no-series' }
  if (team.seriesId !== ancestor.seriesId) return { ok: false, reason: 'other-series' }
  if (ancestor.seasonId >= team.seasonId) return { ok: false, reason: 'not-earlier' }
  return { ok: true }
}

/**
 * The season "Continua l'anno prossimo" preselects: the most recent installed
 * listone this league does **not** already have, or `null` when there is none.
 *
 * Not "the most recent installed", which is the natural mistake and produces, in
 * the normal case, exactly the state invariant 18 forbids: when a 2026-27
 * auction ends the 2027-28 listone is not out yet, so the most recent installed
 * season is the very one being continued. A unique-index violation would reach
 * the renderer as `UNKNOWN`; `null` reaches it as `NO_NEXT_SEASON`, which says
 * what to do — import the listone first.
 *
 * It can hand back a season **earlier** than the one being continued, and that is
 * deliberate: `series.attach` puts an existing annata into a league, so filling a
 * hole backwards is a legitimate gesture. The only thing forbidden is repeating a
 * season the league already has.
 *
 * `installed` is expected ascending and is not sorted here. That is the contract
 * `dataset.list` already keeps — its own comment says "callers take the last one
 * as the most recent", and four call sites do — and a defensive `sort()` no test
 * could ever see fail would be a line that means nothing.
 */
export function nextSeasonFor(installed: readonly string[], taken: readonly string[]): string | null {
  for (let i = installed.length - 1; i >= 0; i -= 1) {
    const season = installed[i]
    if (!taken.includes(season)) return season
  }
  return null
}

/* ------------------------------------------------------------ home groups */

/**
 * One row of the Home: either a league outside any series, or a league with
 * its annate.
 *
 * `leagueIds` sits inside the group rather than a list of objects because the
 * Home already has `league.list` in hand: duplicating a league's columns here
 * would mean two copies of the same row that can drift apart between one query
 * and the next.
 */
export type HomeGroup =
  | { kind: 'league'; leagueId: number }
  | { kind: 'series'; seriesId: number; name: string; leagueIds: number[] }

/**
 * The Home's list, grouped by league.
 *
 * Four rules, and each is a choice:
 *
 * 1. **A league outside any series stays a single row**, at the position
 *    `league.list` gives it — that is, last-touched order. That is the spec
 *    §6 promise: "identical to today".
 * 2. **A group appears at the position of its most recently touched annata**,
 *    i.e. the minimum index among its annate. So the league someone is
 *    working on stays on top the way its one annata used to before this
 *    phase.
 * 3. **A group with no annate appears first**, ahead of every row. Not
 *    aesthetics: it is the one state where the user has something to do and
 *    no row reminding them of it, and at the bottom of the list they would
 *    only see it by scrolling. The negative `at` values are distinct from
 *    each other, so they preserve `series.list`'s own order.
 * 4. **Inside a group the annate run from most recent to oldest**, ordered on
 *    `seasonId`. The string comparison is enough and is not a lucky
 *    coincidence: the shape is fixed to `\d{4}-\d{2}` by `league.create`, so
 *    '2027-28' > '2026-27' lexicographically for every pair the app can ever
 *    write.
 *
 * An annata naming a league absent from `leagues` gets **dropped, and the
 * group survives**: the two queries settle at two different moments, and for
 * one frame after a `league.delete` the series still names the vanished
 * annata. Dropping the whole group would flash away a league that still
 * exists.
 */
export function groupHome(
  leagues: readonly { id: number }[],
  series: readonly {
    id: number
    name: string
    annate: readonly { leagueId: number; seasonId: string }[]
  }[],
): HomeGroup[] {
  const position = new Map<number, number>()
  leagues.forEach((l, i) => position.set(l.id, i))

  const placed: { at: number; group: HomeGroup }[] = []
  const grouped = new Set<number>()

  series.forEach((s, i) => {
    const annate = s.annate
      .filter((a) => position.has(a.leagueId))
      .slice()
      .sort((a, b) => (a.seasonId < b.seasonId ? 1 : a.seasonId > b.seasonId ? -1 : 0))

    for (const a of annate) grouped.add(a.leagueId)

    placed.push({
      at:
        annate.length === 0
          ? i - series.length // always negative, so ahead of every `leagues` index
          : Math.min(...annate.map((a) => position.get(a.leagueId)!)),
      group: {
        kind: 'series',
        seriesId: s.id,
        name: s.name,
        leagueIds: annate.map((a) => a.leagueId),
      },
    })
  })

  for (const l of leagues) {
    if (grouped.has(l.id)) continue
    placed.push({ at: position.get(l.id)!, group: { kind: 'league', leagueId: l.id } })
  }

  return placed.sort((a, b) => a.at - b.at).map((p) => p.group)
}

/**
 * How many threads dissolve when an annata leaves its league — or when the
 * whole league is deleted, which is the same count without the restriction.
 *
 * `touching` is the annata that is leaving, or `null` for "the whole league".
 * A thread is a row of `team_lineage`, i.e. **a team with an ancestor**, and
 * deletion happens by `team_id`, which is its primary key: so counting teams
 * whose `carriedFromTeamId` is not null counts exactly the rows that will
 * disappear, with no duplicates to discard.
 *
 * A thread touches an annata from two sides, and **the incoming one is the
 * half people forget**: the 2026-27 team descended from a 2025-26 one also
 * disappears when 2025-26 leaves, where it is not even written down. It is
 * the same pair of sides `lineageOf` queries with an `or`, and a count that
 * only looked at one would say "nothing to dissolve" on a league full of
 * threads.
 *
 * The arithmetic lives here and not in the component because it ends up
 * inside `DETACH_ANNATA` and `DELETE_SERIES`, which change sentence at zero
 * and at one: a wrong number there is not just a wrong number, it is a
 * confirmation that misdescribes what it is about to delete.
 */
export function dissolvedPairings(
  annate: readonly {
    leagueId: number
    teams: readonly { id: number; carriedFromTeamId: number | null }[]
  }[],
  touching: number | null,
): number {
  const inside = new Set<number>()
  if (touching !== null) {
    for (const a of annate) {
      if (a.leagueId !== touching) continue
      for (const t of a.teams) inside.add(t.id)
    }
  }

  let n = 0
  for (const a of annate) {
    for (const t of a.teams) {
      if (t.carriedFromTeamId === null) continue
      // Outgoing: the team sits in the annata that is leaving. Incoming: its
      // ancestor does. `touching === null` is the whole league, and then
      // every thread leaves regardless.
      if (touching === null || a.leagueId === touching || inside.has(t.carriedFromTeamId)) n += 1
    }
  }
  return n
}

/* -------------------------------------------------------- past prices, spec §7 */

/**
 * Rows grouped by player, from the most recent season to the oldest.
 *
 * Generic over the row instead of a named type: the row that actually shows
 * up here is `PastPrice`, which `shared/types.ts` derives from the contract,
 * and re-declaring its shape in this file would be the second definition
 * rule 3 forbids. The structural constraint only asks for the two fields this
 * function decides on.
 *
 * Season ids are compared as strings, and that is correct because they are
 * written `YYYY-YY` at fixed width: it is the same comparison `player.list`
 * already makes in `handlers.ts` to pick the last concluded season
 * (`statsSeasons.filter((id) => id < input.seasonId)`). Not a lucky
 * coincidence, a dependency: the day the id's format changes, this ordering
 * changes with it.
 *
 * A copy, never a `sort` in place: callers pass rows that come from TanStack
 * Query's cache, and reordering those would mean reordering someone else's
 * data under another component.
 */
export function byPlayerNewestFirst<T extends { playerId: number; seasonId: string }>(
  rows: readonly T[],
): Map<number, T[]> {
  const out = new Map<number, T[]>()
  for (const row of rows) {
    const forPlayer = out.get(row.playerId)
    if (forPlayer) forPlayer.push(row)
    else out.set(row.playerId, [row])
  }
  for (const list of out.values()) {
    list.sort((a, b) => (a.seasonId < b.seasonId ? 1 : a.seasonId > b.seasonId ? -1 : 0))
  }
  return out
}

/* ------------------------------------------- the multi-annata league, spec §7 */

/**
 * One row of `team_lineage`, read as a pair: this team comes from that one.
 */
export type LineageEdge = { teamId: number; carriedFromTeamId: number }

/**
 * The team threads of a multi-annata league, each one from oldest to most
 * recent.
 *
 * `teamIds` arrives **already ordered by annata and then by call-round turn**:
 * that order decides the order of the threads, and without it two reads of
 * the same database would give two different tables.
 *
 * Two things this function does that are not needless defences:
 *
 * - **It drops a thread edge that points outside `teamIds`.** The service
 *   reads `team_lineage` rows by `team_id`, not by both ends: an annata
 *   detached from the league leaves standing rows whose ancestor is no longer
 *   part of the series, and stitching it into the thread would drag into the
 *   table a team that no longer belongs to this league.
 * - **It never loops forever on a cycle.** The schema does not forbid one:
 *   `team_id` is the primary key and `carried_from_team_id` is unique, and the
 *   pair A→B, B→A satisfies both. Invariant 19 is what forbids it, and it
 *   lives in the service — which means it can go silent. A cycle here turns
 *   into a thread that closes on itself, not a hang of the application.
 */
export function lineageThreads(
  teamIds: readonly number[],
  edges: readonly LineageEdge[],
): number[][] {
  const known = new Set(teamIds)
  const child = new Map<number, number>()
  const ancestor = new Map<number, number>()
  for (const edge of edges) {
    if (!known.has(edge.teamId) || !known.has(edge.carriedFromTeamId)) continue
    child.set(edge.carriedFromTeamId, edge.teamId)
    ancestor.set(edge.teamId, edge.carriedFromTeamId)
  }

  const seen = new Set<number>()
  const walk = (start: number): number[] => {
    const thread: number[] = []
    let at: number | undefined = start
    while (at !== undefined && !seen.has(at)) {
      seen.add(at)
      thread.push(at)
      at = child.get(at)
    }
    return thread
  }

  const threads: number[][] = []
  // Roots first: whoever has no ancestor is the start of a thread.
  for (const start of teamIds) {
    if (ancestor.has(start) || seen.has(start)) continue
    threads.push(walk(start))
  }
  // Then what is left over, which by construction sits on a cycle: `walk`
  // stops at the first one already seen, so the cycle comes out as one thread.
  for (const rest of teamIds) {
    if (seen.has(rest)) continue
    threads.push(walk(rest))
  }
  return threads
}

/**
 * One purchase of one annata, carrying everything comparison 2 prints.
 *
 * `teamName` travels next to `teamId` instead of being resolved afterwards:
 * the join already has it in hand, and looking it up a second time would mean
 * a second chance to fail to find it.
 */
export type SeriesBuy = {
  seasonId: string
  identityKey: string
  name: string
  teamId: number
  teamName: string
  price: number
  slotRole: ClassicRole
}

export type RebuyGroup = {
  identityKey: string
  /** The most recent annata's name: the listone rewrites it year over year. */
  name: string
  annateCount: number
  /** Aligned to `seasonIds`, in the same order. */
  cells: (SeriesBuy | null)[]
}

/**
 * Players bought in at least two annate, spec §7 comparison 2.
 *
 * One cell per annata, and **the last row wins** when an annata holds two.
 *
 * Until the repair window there could not be two: `player` is unique on
 * `(season_id, source_id)`, `identity_key` is `fc-<source_id>`, and
 * `idx_purchase_player` is UNIQUE on `(league_id, player_id)`. A repair window
 * breaks the pair, not the index: a released player leaves a frozen row behind
 * and can be bought again inside the same annata, so `readSeriesPurchases`
 * hands over both — 47 to whoever had him, 90 to whoever took him back.
 *
 * The overwrite is the answer, not an accident, and it is deterministic because
 * the caller orders the rows with `orderSeriesRows`, which puts a rebuy after
 * its own release inside the annata: the last row is the January one, so the
 * cell names **who ended the annata with him**, which is the question
 * comparison 2 asks ("chi l'ha preso e a quanto"). Not by frozen `sequence`
 * alone, which a snapshot import breaks. The August price is not lost —
 * comparison 3 prints both rows.
 *
 * A purchase whose season is not among the columns gets dropped, and it does
 * happen for real: an annata detached from the league while the view was
 * open.
 *
 * The order is by annata count, then by name, then by key — the last one is
 * the tie-break that makes the same league read twice the same table.
 */
export function groupRebuys(
  buys: readonly SeriesBuy[],
  seasonIds: readonly string[],
): RebuyGroup[] {
  const column = new Map(seasonIds.map((id, i) => [id, i]))
  const rows = new Map<string, (SeriesBuy | null)[]>()

  for (const buy of buys) {
    const at = column.get(buy.seasonId)
    if (at === undefined) continue
    let cells = rows.get(buy.identityKey)
    if (!cells) {
      cells = seasonIds.map(() => null)
      rows.set(buy.identityKey, cells)
    }
    cells[at] = buy
  }

  const out: RebuyGroup[] = []
  for (const [identityKey, cells] of rows) {
    const present = cells.filter((c): c is SeriesBuy => c !== null)
    if (present.length < 2) continue
    out.push({
      identityKey,
      name: present[present.length - 1].name,
      annateCount: present.length,
      cells,
    })
  }

  return out.sort(
    (a, b) =>
      b.annateCount - a.annateCount ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
      (a.identityKey < b.identityKey ? -1 : a.identityKey > b.identityKey ? 1 : 0),
  )
}

/**
 * One row of the multi-annata join, reduced to what orders it.
 *
 * `released` tells a `player_release` row from a live `purchase`, and
 * `sequence` is that table's own column. After a snapshot import the two
 * tables no longer share a numbering: `importSnapshot` renumbers purchases
 * from 1, while a release keeps the sequence frozen in the file, because that
 * number is one of the eleven fields the fingerprint hashes.
 */
export type SeriesRowKey = {
  seasonId: string
  identityKey: string
  sequence: number
  released: boolean
}

/**
 * The order `readSeriesPurchases` hands to comparisons 2 and 3: annate from
 * the most recent, and inside an annata **a rebuy always after its release**.
 *
 * Both consumers depend on it without saying so. `groupRebuys` lets the last
 * row of an annata win its cell, and `byPlayerNewestFirst` sorts by season
 * only, with a stable sort, so the order inside an annata reaches the screen
 * exactly as it leaves here.
 *
 * Sorting by `sequence` alone was right in the database that ran the repair —
 * a January purchase gets `max(live, base_sequence) + 1`, above every frozen
 * release — and wrong one import later: a rebuy renumbered to 3 sorts before
 * its release frozen at 7, and the cell names whoever had the player in August.
 *
 * Three facts hold the answer up. Inside one annata a player has at most one
 * release row (`idx_release_player`, and `idx_repair_league` allows one window
 * per league) and at most one live purchase (`idx_purchase_player`); and a
 * release deletes the purchase it frees, while undoing a release deletes the
 * release. So a live purchase next to a release of the same player in the same
 * annata was written after that release. And the comparator that comes to mind
 * first — "same player: release first; otherwise by sequence" — is **not an
 * order**: it mixes two keys, closes cycles, and V8's sort gives three
 * different results for the six permutations of the same three rows (the
 * CLAUDE.md trap on comparators).
 *
 * So the key is lexicographic on attributes computed per row, which is an
 * order by construction: season descending, then an **epoch**, then sequence.
 * The epoch is 1 for a live purchase whose annata also holds a release of the
 * same player — by the three facts above that purchase came after the
 * release: the January rebuy, or an assignment made in review once the window
 * is closed — and 0 for every other row. Inside the epochs the auction order
 * is untouched.
 * The epoch looks at `(season, player)` and not at the player alone: a release
 * from last year does not turn this year's ordinary purchase into a rebuy.
 *
 * A copy, never a sort in place, like `byPlayerNewestFirst`.
 */
export function orderSeriesRows<T extends SeriesRowKey>(rows: readonly T[]): T[] {
  // Season ids are `YYYY-YY` and identity keys `fc-<n>`: neither holds a
  // space, so the pair cannot collide with another pair.
  const pair = (r: SeriesRowKey): string => r.seasonId + ' ' + r.identityKey
  const releasedIn = new Set(rows.filter((r) => r.released).map(pair))
  const epoch = (r: SeriesRowKey): number => (!r.released && releasedIn.has(pair(r)) ? 1 : 0)

  return [...rows].sort(
    (a, b) =>
      (a.seasonId < b.seasonId ? 1 : a.seasonId > b.seasonId ? -1 : 0) ||
      epoch(a) - epoch(b) ||
      a.sequence - b.sequence,
  )
}

/* ------------------------------ the January repair window, spec §7 */

/**
 * How much of the original price a release hands back. Two values and no third:
 * the user asked for "tutto o metà", twice — once for who is still in Serie A
 * and once for who is gone — and a percentage field would invite a 37% nobody
 * asked for and no screen knows how to round.
 *
 * These two strings are the contract, not a label: the same pair lives in the
 * `repair_window_refund_still` / `repair_window_refund_gone` CHECKs and in the
 * `z.enum` of the contracts and of the snapshot file.
 */
export const REFUND_POLICIES = ['all', 'half'] as const
export type RefundPolicy = (typeof REFUND_POLICIES)[number]

/**
 * Why a player was released, frozen on the row at the moment the user confirmed
 * it.
 *
 * The listone proposes and the user confirms (answer 3), and the confirmation is
 * what survives: `player.delisted_at` moves with every later listone — set when
 * the player drops out of one, and back to `null` only when one carries him
 * again, which is what sitting inside the `columns` object, both the values and
 * the `onConflictDoUpdate` set, does — so a reason re-read from there in March
 * could quietly become the opposite of what was decided in January.
 */
export const RELEASE_REASONS = ['still_in_serie_a', 'gone_from_serie_a'] as const
export type ReleaseReason = (typeof RELEASE_REASONS)[number]

export const REPAIR_PHASES = ['release', 'bidding', 'done'] as const
export type RepairPhase = (typeof REPAIR_PHASES)[number]

/**
 * What a release hands back, answer 4: "metà" is to the nearest whole credit.
 * Half of 47 is 24, of 45 is 23, of 1 is 1, of 0 is 0.
 *
 * `Math.round` here, while `shareOut` a thousand lines above exists precisely so
 * that a split is **not** rounded this way. They are not in disagreement: they
 * answer different questions. `shareOut` divides a `total` "across `weights` as
 * whole numbers that still add up to `total`", and takes the largest-remainder
 * route because "rounding each share on its own loses or invents credits — on
 * this dataset the drift ran from −5 to +4". Here there is one value and no
 * total to conserve: a refund is not a share of anything, no second figure has
 * to come out right beside it, and the half credit rounding adds is a half
 * credit the league decided to hand back. Nothing to reconcile.
 *
 * `Math.ceil` would answer the same on every input this function can be given,
 * and that is not an accident waiting to be fixed. `price_paid` is `>= 0`
 * (`purchase_price` in `schema.ts`), the only fraction `x / 2` can carry is
 * exactly .5, and JavaScript rounds .5 away from zero — so over the whole domain
 * the two are the same function (checked over 0..100000: zero disagreements).
 * `Math.round` is what is written because "al più vicino" is the sentence of
 * answer 4. `Math.floor` and `Math.trunc` are a different matter: they disagree
 * on every odd price, which is half of them, and the golden values catch them.
 */
export function refundOf(pricePaid: number, policy: RefundPolicy): number {
  return policy === 'all' ? pricePaid : Math.round(pricePaid / 2)
}

/**
 * The credits a release burned: paid once and never handed back. Zero under the
 * "all" policy.
 *
 * It takes the refund and not the policy, and that is the point. The refund is
 * computed once by the service with the rules in force at that moment and frozen
 * on `player_release` (invariant 27); a caller that passed the policy again
 * would be re-deciding an old release with today's rules, and would produce a
 * burn that does not match the row it is describing.
 */
export function sunkOf(pricePaid: number, refund: number): number {
  return pricePaid - refund
}

/**
 * Invariant 28: the one implementation of the credits a roster has left.
 * `budget` minus what it spent minus what its releases burned.
 *
 * The identity every screen of the repair rests on is
 * **budget = spesi + bruciati + in mano**. The refund is deliberately *not* a
 * fourth term — it is the part of the spending that gets cancelled — so it is
 * printed as a detail of the releases and never in line with the other three.
 * The first draft of the spec put it in line and produced two different sums,
 * neither of which was the budget.
 *
 * `sunk` is 0 for an annata without a repair window, so this is also the
 * arithmetic of every league that came before: `rosterState` in
 * `services/auction.ts` calls this instead of writing `budget - spent`, and gets
 * the same number it always got.
 *
 * No `Math.max(0, …)`. A roster can genuinely be in the red — document 2 §4.10
 * allows moving a player onto a team that is already over — and the figure has
 * to say so. The zero belongs to `maxBid` above, which answers the other
 * question: what may still be bid, where a negative has no meaning.
 *
 * Two neighbours that must not start calling this one: `planTotals`, whose
 * `remaining` weighs an intention against the whole grid (its docblock says
 * why), and `snapshotReport` in `shared/snapshot.ts`, which walks `left` down
 * one purchase and one release at a time because it is reproducing a frozen
 * report rather than measuring a live roster.
 */
export function creditsOf(budget: number, spent: number, sunk: number): number {
  return budget - spent - sunk
}

/**
 * The life cycle of a repair window, as data rather than as a chain of `if`s —
 * the twin of `LEAGUE_TRANSITIONS` above, and read the same way.
 *
 * Two arrows and nothing else: releases, then the bidding, then closed. `done`
 * is a terminus with an empty list, and the emptiness is the statement — a
 * window is not reopened. What comes after it is not a fourth phase but the
 * annata going back to being an ordinary `review`, where the corrections that
 * answer 9 postponed become possible again.
 *
 * The half SQLite can enforce on its own is the other one: the
 * `repair_window_phase_times` CHECK ties the phase to its two timestamps within
 * a single row. It cannot enforce this one, because a CHECK never sees the
 * previous row — which is also why the phase and its timestamp must travel in
 * the same `UPDATE`.
 */
export const REPAIR_TRANSITIONS: Readonly<Record<RepairPhase, readonly RepairPhase[]>> = {
  release: ['bidding'],
  bidding: ['done'],
  done: [],
}

export function canRepairStep(from: RepairPhase, to: RepairPhase): boolean {
  return REPAIR_TRANSITIONS[from].includes(to)
}
