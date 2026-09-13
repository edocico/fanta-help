import type { RefundPolicy, ReleaseReason } from '@shared/domain'

/**
 * The words of the repair's two enums, in one place.
 *
 * Same reason as `features/leagues/labels.ts`: the rules panel, the line that
 * summarises them and every row's toggle say the same things, and text spread
 * across components is text that ends up worded differently in each.
 */

/** The two answers to "how much comes back?". */
export const REFUND_POLICY_LABELS: Record<RefundPolicy, string> = {
  all: 'tutto',
  half: 'metà',
}

/**
 * The two reasons in words, and they **oppose each other**: spec §6 gesture 5
 * wants them that way because confirming includes saying no. "svincolato" /
 * "non è più in Serie A" would be two things on different axes — the first
 * describes the gesture, the second the player — and whoever read them would not
 * know they were choosing between two.
 *
 * **Both entries serve the toggle**, where the entry not chosen has to say what
 * would happen if it were. Outside the toggle only `gone_from_serie_a` is ever
 * printed — the listone's mark on a row still on a roster, and the mark on a
 * released row — because the vocabulary of spec §10 gives "svincolato (nessun
 * marchio)" for `still_in_serie_a`: its mark is the absence of one.
 */
export const REASON_LABELS: Record<ReleaseReason, string> = {
  still_in_serie_a: 'resta in Serie A',
  gone_from_serie_a: 'non è più in Serie A',
}
