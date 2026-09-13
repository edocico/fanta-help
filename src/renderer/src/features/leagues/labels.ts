import type { RepairPhase } from '@shared/domain'
import type { LeagueDetail } from '@shared/types'

/**
 * The words for the three enums a league carries.
 *
 * In one module and not inline in the three screens that show them: the home
 * writes the status in a row, the league writes it in a header and the wizard
 * writes the format in its summary, and CLAUDE.md's reason for keeping error
 * messages together holds for these too — text spread across components is text
 * that ends up worded differently in each.
 *
 * Lowercase, per document 2 §2: "intestazioni di colonna e valori in minuscolo".
 * These are values. `Classic` and `Mantra` keep their capital because they are
 * the names Fantacalcio.it gives the two games, not adjectives.
 */

/**
 * **Not exported, and that is not an oversight.** The status label is obtained
 * only through `statusLabel`, which also demands the repair phase.
 *
 * It had three independent readers — the home, the league summary and the
 * out-of-listone panel in the settings — and this phase adds three values none
 * of those three could work out on its own. Left open, the normal way to get it
 * wrong would have been to update the one being looked at: the other two would
 * have said "in revisione" on a season under repair, which is true and useless.
 * Closed, that way does not exist — the typechecker names the three sites itself.
 */
const STATUS_LABELS: Record<LeagueDetail['status'], string> = {
  setup: 'in preparazione',
  pre_auction: 'pronta per l’asta',
  auction: 'asta in corso',
  review: 'in revisione',
  closed: 'cristallizzata',
}

/** The three words of spec §6 gesture 4, one per phase of the window. */
export const REPAIR_STATUS_LABELS: Record<RepairPhase, string> = {
  release: 'riparazione · svincoli',
  bidding: 'riparazione · asta',
  done: 'riparazione chiusa',
}

/**
 * A season's status, with the repair when there is one.
 *
 * **The phase only wins inside `review`**, and the two halves of that line pull
 * in opposite directions. On one side the repair lives inside the review — the
 * status really is `review`, and "in revisione" alone would not say that
 * releases are open. On the other the window **stays** in `done` after gesture
 * 10 has crystallised the season: from that moment the season is closed, and
 * "riparazione chiusa" in place of "cristallizzata" would describe the previous
 * step instead of the current one.
 *
 * All three phases are reachable under `review`, and `done` twice over:
 * between gesture 9 and gesture 10, and again after "Riapri per modifiche" on a
 * season whose repair is over — `snapshot.reopen` looks at the status, not at
 * the window. Both are a review whose repair is closed, which is what the word
 * says.
 */
export function statusLabel(
  status: LeagueDetail['status'],
  repairPhase: RepairPhase | null,
): string {
  return status === 'review' && repairPhase !== null
    ? REPAIR_STATUS_LABELS[repairPhase]
    : STATUS_LABELS[status]
}

export const MODE_LABELS: Record<LeagueDetail['mode'], string> = {
  classic: 'Classic',
  mantra: 'Mantra',
}

export const FORMAT_LABELS: Record<LeagueDetail['auctionFormat'], string> = {
  call: 'a chiamata',
  draft: 'draft a turni',
}

export const INSTANCE_ROLE_LABELS: Record<LeagueDetail['instanceRole'], string> = {
  admin: 'sono io a bandire l’asta',
  participant: 'partecipo, bandisce un altro',
}
