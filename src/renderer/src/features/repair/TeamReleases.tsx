import Figure from '@/components/Figure'
import RoleBadge from '@/components/RoleBadge'
import { RELEASE_REASONS, type ReleaseReason } from '@shared/domain'
import type { ReleasableRow, ReleaseBoardTeam, ReleasedRow, RepairWindow } from '@shared/types'
import { refundPreview } from './board'
import { REASON_LABELS } from './labels'

/**
 * One roster on the release screen, spec §6 gesture 5.
 *
 * **The header puts the label before the figure**, as the report already does
 * and for the same reason: no word then has to agree with a number. "svincolati
 * 3" has nothing to agree with, "3 svincolati" does, and with a single release
 * the line would read "1 svincolati" — the defect CLAUDE.md says came out of
 * three different codes in three tasks running.
 *
 * And the three fields are printed **always**, with the zeroes spelled out:
 * "svincolati 0 · recuperati 0 · in mano 62". A team that has released nobody
 * and one that has released three must have the same line with different
 * numbers, or comparing two rosters becomes comparing two layouts.
 *
 * **`repair` and not `window`** as the prop name: `window` is the browser
 * global, and the sibling panel reads it (`window.Number` in `RulesPanel`):
 * shadowing it inside a component is the kind of thing that compiles and then
 * does something else — which is also why `board.ts` calls its parameter
 * `repair`.
 */
export default function TeamReleases({
  team,
  repair,
  editable,
  busy,
  reasons,
  onReason,
  onRelease,
  onUndo,
}: {
  team: ReleaseBoardTeam
  repair: RepairWindow
  /** Only in phase `release`. Outside it, the card is the record of what happened. */
  editable: boolean
  busy: boolean
  /** The reason chosen by hand, per purchase. Absent means "the one the listone proposes". */
  reasons: ReadonlyMap<number, ReleaseReason>
  onReason: (purchaseId: number, reason: ReleaseReason) => void
  onRelease: (purchaseId: number, reason: ReleaseReason) => void
  onUndo: (releaseId: number) => void
}): JSX.Element {
  return (
    <li className="border-b border-line pb-2">
      <header className="flex flex-wrap items-baseline gap-x-3 border-b border-line px-3 py-1.5">
        {/* The team colour, as a short mark beside the name (the auction board
            draws it as a full-width bar): `aria-hidden` because
            the name is written next to it, and colour alone is never information
            (document 7 §12). `?? 'var(--color-line)'` because `color` is
            nullable on the contract and a null there is a type error, not a
            transparent bar — the roster board does the same. */}
        <span
          aria-hidden="true"
          className="h-3 w-1 shrink-0 rounded-sm"
          style={{ backgroundColor: team.color ?? 'var(--color-line)' }}
        />
        <h2 className="min-w-0 truncate text-base">{team.name}</h2>
        <span className="ml-auto text-base text-fg-muted">
          svincolati <Figure value={team.releasedCount} /> · recuperati{' '}
          {/* `money`, so amber and counted over 200ms: it is money, and the
              label in front removes the noun the animation would make disagree. */}
          <Figure value={team.refunded} kind="money" /> · in mano{' '}
          <Figure value={team.credits} kind="money" />
        </span>
      </header>

      {team.released.length > 0 && (
        <ul className="px-3 py-1">
          {team.released.map((row) => (
            <Released key={row.id} row={row} editable={editable} busy={busy} onUndo={onUndo} />
          ))}
        </ul>
      )}

      {editable && (
        <ul className="px-3 py-1">
          {/*
            In the order the main process sends them, without reordering. An
            order decided here and one decided there would give two different
            lists of the same roster, and the row the listone proposes is found
            by its mark, not by its position.
          */}
          {team.releasable.map((row) => (
            <Releasable
              key={row.purchaseId}
              row={row}
              repair={repair}
              busy={busy}
              reason={reasons.get(row.purchaseId) ?? row.proposedReason}
              onReason={onReason}
              onRelease={onRelease}
            />
          ))}
          {team.releasable.length === 0 && (
            <li className="py-0.5 text-base text-fg-muted">Nessun giocatore in rosa.</li>
          )}
        </ul>
      )}
    </li>
  )
}

/** A row still on the roster: it can be released. */
function Releasable({
  row,
  repair,
  busy,
  reason,
  onReason,
  onRelease,
}: {
  row: ReleasableRow
  repair: RepairWindow
  busy: boolean
  reason: ReleaseReason
  onReason: (purchaseId: number, reason: ReleaseReason) => void
  onRelease: (purchaseId: number, reason: ReleaseReason) => void
}): JSX.Element {
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-0.5 text-base">
      <RoleBadge role={row.slotRole} />
      <span className="min-w-0 flex-1 truncate">{row.playerName}</span>

      {/*
        The listone's mark, and it is **not** a duplicate of the toggle beside
        it. The toggle says what you chose; this says the January listone no
        longer has that player. The two come apart the moment "resta in Serie A"
        is pressed on a marked row, which is exactly the gesture the spec calls
        "confirming includes saying no". The colour is `--unavailable`, which in
        document 7 §3 already means "no longer available" and here needs to mean
        nothing else. The words come from `REASON_LABELS`, the same entry the
        toggle prints: two sources for one phrase are what that module exists
        to avoid.
      */}
      {row.proposedReason === 'gone_from_serie_a' && (
        <span className="label shrink-0 text-micro text-unavailable">
          {REASON_LABELS.gone_from_serie_a}
        </span>
      )}

      <span className="shrink-0 text-fg-muted">
        pagato <Figure value={row.pricePaid} kind="money" /> · recupera{' '}
        {/* Present tense and not the participle: nothing has happened yet. The
            already-released row below says "recuperati", which is a fact.
            Neither of the two agrees with a figure. */}
        <Figure value={refundPreview(repair, row, reason)} kind="money" />
      </span>

      <span className="flex shrink-0 gap-1">
        {RELEASE_REASONS.map((r) => (
          <button
            key={r}
            className={`rounded-md border px-2 py-0.5 text-micro ${
              r === reason
                ? 'border-line bg-surface-raised text-fg'
                : 'border-line text-fg-muted hover:text-fg'
            }`}
            aria-pressed={r === reason}
            onClick={() => onReason(row.purchaseId, r)}
          >
            {REASON_LABELS[r]}
            {/* Two hundred rows with the same accessible name are two hundred
                buttons that are indistinguishable to anyone not looking at the
                screen. The leading space is not an oversight: without it the
                name comes out glued to the word before. */}
            <span className="sr-only"> per {row.playerName}</span>
          </button>
        ))}
      </span>

      <button
        className="shrink-0 rounded-md border border-line bg-surface-raised px-2 py-0.5 text-base disabled:opacity-40"
        disabled={busy}
        onClick={() => onRelease(row.purchaseId, reason)}
      >
        Svincola<span className="sr-only"> {row.playerName}</span>
      </button>
    </li>
  )
}

/** A row already released: it can only be undone, and only in phase `release`. */
function Released({
  row,
  editable,
  busy,
  onUndo,
}: {
  row: ReleasedRow
  editable: boolean
  busy: boolean
  onUndo: (releaseId: number) => void
}): JSX.Element {
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-0.5 text-base text-fg-muted">
      <RoleBadge role={row.slotRole} />
      <span className="min-w-0 flex-1 truncate">{row.playerName}</span>
      {/*
        The **confirmed** reason, the one frozen into the release row, never
        re-read from the listone: `delisted_at` moves with every later listone
        — set when the player drops out, back to null only if he comes back —
        and this does not. Spec §4. And only one of the two reasons carries a mark,
        spec §10: `still_in_serie_a` is "svincolato (nessun marchio)". Nothing is
        lost — the row already reads as released: `recuperati` instead of
        `recupera`, no toggle, `Annulla` instead of `Svincola`.
      */}
      {row.reason === 'gone_from_serie_a' && (
        <span className="label shrink-0 text-micro">{REASON_LABELS.gone_from_serie_a}</span>
      )}
      <span className="shrink-0">
        pagato <Figure value={row.pricePaid} kind="money" /> · recuperati{' '}
        <Figure value={row.refund} kind="money" />
      </span>
      {editable && (
        <button
          className="shrink-0 rounded-md border border-line px-2 py-0.5 text-base hover:text-fg disabled:opacity-40"
          disabled={busy}
          onClick={() => onUndo(row.id)}
        >
          Annulla<span className="sr-only"> lo svincolo di {row.playerName}</span>
        </button>
      )}
    </li>
  )
}
