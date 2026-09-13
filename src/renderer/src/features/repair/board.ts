import { refundOf, type RefundPolicy, type ReleaseReason } from '@shared/domain'
import type { ReleasableRow, ReleaseBoard, RepairWindow } from '@shared/types'

/**
 * What the release screen computes, outside the component.
 *
 * It lives here and not in `shared/domain.ts` for the reason `pairing.ts` and
 * `search.ts` do: it derives from DTOs that arrive over IPC, and no main-process
 * service calls it. But it is pure, and pure means Vitest exercises it without
 * mounting anything — the guardrail's rule is who calls it, not how pure it is.
 *
 * **No import from `@/`**: `vitest.config.ts` aliases `@shared` and nothing
 * else, so a renderer import in here would make the test file fail with an error
 * about paths rather than about this rule.
 */

/**
 * The policy in force for one reason.
 *
 * The two are independent settings of the window — answer 6 of the spec, and §4
 * keeps them in two separate columns on purpose — so on this side of the
 * boundary this function is the only place that chooses between them; the main
 * process has its twin, `policyFor` in `services/repair.ts`. Written inline
 * twice, the second one sooner or later reads the other reason's column, and
 * the wrong number is plausible: it is a refund either way.
 */
export function policyOf(repair: RepairWindow, reason: ReleaseReason): RefundPolicy {
  return reason === 'gone_from_serie_a' ? repair.refundGoneFromSerieA : repair.refundStillInSerieA
}

/**
 * How much comes back for releasing this row with this reason.
 *
 * **Asymmetric on purpose.** For the reason the main process proposed, the
 * figure is the one it sent (`refundIfReleased`), computed there with the same
 * `refundOf` it will later write: that is the spec's line "so the figure read
 * before confirming is the figure written", and using it instead of recomputing
 * is also what keeps that contract field read by somebody — a field nobody reads
 * is indistinguishable from a field that is broken.
 *
 * For the other reason the main process was never asked, because the request
 * never posed that case: there we recompute, with the **same** pure function and
 * the window's policies. It is not a second implementation: it is the same one,
 * called from this side of the boundary.
 */
export function refundPreview(
  repair: RepairWindow,
  row: ReleasableRow,
  reason: ReleaseReason,
): number {
  return reason === row.proposedReason
    ? row.refundIfReleased
    : refundOf(row.pricePaid, policyOf(repair, reason))
}

export type ReleaseSummary = {
  /** Releases already written across the whole window. */
  released: number
  /** Credits recovered across the whole window. */
  refunded: number
  /** Rows still on a roster that the listone marks as gone from Serie A. */
  proposed: number
  /**
   * The highest price still on a roster, for the rules panel's example.
   *
   * "Still on a roster" and not "of the season", and the two are the same thing
   * **as long as** the panel is visible: the rules only change with zero
   * releases (invariant 27), and with zero releases no purchase has been taken
   * away. Said here because outside that condition the name would lie — and the
   * report screen, which mounts the same panel to *open* the window, passes the
   * highest price of the version on screen — the latest, unless the selector says
   * otherwise — from the snapshot instead.
   */
  topPricePaid: number | null
}

/**
 * The four numbers the screen looks at, in one pass.
 *
 * The release count comes from `releasedCount` and not from `released.length`:
 * it is the number the main process declares, and it is the one its refusals
 * count.
 */
export function releaseSummary(board: ReleaseBoard): ReleaseSummary {
  let released = 0
  let refunded = 0
  let proposed = 0
  let topPricePaid: number | null = null
  for (const team of board.teams) {
    released += team.releasedCount
    refunded += team.refunded
    for (const row of team.releasable) {
      if (row.proposedReason === 'gone_from_serie_a') proposed += 1
      if (topPricePaid === null || row.pricePaid > topPricePaid) topPricePaid = row.pricePaid
    }
  }
  return { released, refunded, proposed, topPricePaid }
}
