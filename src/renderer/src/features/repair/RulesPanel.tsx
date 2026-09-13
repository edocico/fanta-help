import { useState } from 'react'
import Figure from '@/components/Figure'
import { REFUND_POLICIES, refundOf, type RefundPolicy } from '@shared/domain'
import { notices } from '@shared/errors'
import { REFUND_POLICY_LABELS } from './labels'

/** The three rules a repair window carries, spec §6 gesture 3. */
export type RepairRules = {
  minBid: number
  refundStillInSerieA: RefundPolicy
  refundGoneFromSerieA: RefundPolicy
}

/**
 * Which of the two gestures is being served.
 *
 * A discriminated union and not two loose props: `open` cannot be built without
 * the version number its footnote names, and `update` cannot carry one. Written
 * as `{ kind: string; reportVersion?: number }` the compiler would allow both
 * mistakes.
 */
export type RulesPurpose =
  | { kind: 'open'; reportVersion: number }
  | { kind: 'update' }

/**
 * The three questions of spec §6 gesture 3, for both gestures that ask them.
 *
 * **Two callers, one panel.** The report screen mounts it to *open* the window
 * (`repair.open`); the release screen mounts it under "Cambia le regole" to
 * update one (`repair.update`), which invariant 27 allows only while no player
 * has been released. The questions are the same; writing them twice would let
 * the two drift, and the one that drifts is the one nobody is looking at.
 *
 * **What `purpose` decides, and it is the whole list**: the submit button's
 * label, and whether the line about the report versions appears underneath.
 * Nothing else branches. Anyone adding a third difference adds it here, so this
 * list stays the answer to "what does this component decide".
 *
 * A panel in the flow and not a modal dialog: document 2 §1 does not want them,
 * and the review already sets the precedent — the crystallisation confirmation
 * is a strip inside the page. "Il dialogo" in the spec names the moment, not a
 * window.
 *
 * **No field that hands over on blur.** The minimum is kept in a local draft
 * updated on every keystroke, and the button does not depend on its value: a
 * field that handed over on blur in front of a button disabled until the value
 * arrives would leave the click falling into nothing, which is the trap CLAUDE.md
 * spells out in full.
 */
export default function RulesPanel({
  purpose,
  initial,
  topPricePaid,
  busy,
  onSubmit,
  onCancel,
}: {
  purpose: RulesPurpose
  /** Where the three fields start: the season's minimum when opening, the window's when updating. */
  initial: RepairRules
  /** The highest price paid, for the example. Null when the source has no purchases. */
  topPricePaid: number | null
  busy: boolean
  onSubmit: (next: RepairRules) => void
  onCancel: () => void
}): JSX.Element {
  const [still, setStill] = useState<RefundPolicy>(initial.refundStillInSerieA)
  const [gone, setGone] = useState<RefundPolicy>(initial.refundGoneFromSerieA)
  const [minBid, setMinBid] = useState(initial.minBid)

  return (
    <div className="border-t border-line px-4 py-3">
      <div className="flex flex-col gap-3">
        <Question
          label="Chi svincola e resta in Serie A: quanto torna indietro?"
          value={still}
          onChange={setStill}
          topPricePaid={topPricePaid}
        />
        <Question
          label="Chi non c’è più in Serie A: quanto torna indietro?"
          value={gone}
          onChange={setGone}
          topPricePaid={topPricePaid}
        />
        <label className="flex items-center gap-2 text-base">
          {/*
            The repair's minimum and **not** the season's: invariant 16 freezes
            the second from `auction` onwards, and changing it would make
            August's purchases illegal. They are two different columns on
            purpose, and this label says so in full.
          */}
          <span>Puntata minima della riparazione</span>
          <input
            type="number"
            min={1}
            className="w-16 rounded-md border border-line bg-surface-panel px-2 py-1 text-base"
            value={minBid}
            onChange={(e) => {
              const parsed = window.Number(e.target.value)
              // Truncated and never below 1, like the wizard's twins:
              // `type="number"` accepts `1.5`, and this field feeds a
              // `z.number().int().min(1)`. An emptied field does not mean zero:
              // the value stays where it was.
              if (e.target.value !== '' && Number.isFinite(parsed)) {
                setMinBid(Math.max(1, Math.trunc(parsed)))
              }
            }}
          />
        </label>
      </div>

      {purpose.kind === 'open' && (
        <p className="pt-3 text-sm text-fg-muted">
          {/* "Il bottone dice cosa succede", spec §6 gesture 3. In `notices`
              because it counts — it names the current version and the next —
              and CLAUDE.md keeps sentences that count beside the code. */}
          {notices.REPAIR_OPENING({ version: purpose.reportVersion })}
        </p>
      )}

      <div className="flex items-center gap-3 pt-3">
        <button
          className="rounded-md border border-line bg-surface-raised px-3 py-1 text-base disabled:opacity-40"
          disabled={busy}
          onClick={() =>
            onSubmit({ minBid, refundStillInSerieA: still, refundGoneFromSerieA: gone })
          }
        >
          {purpose.kind === 'open' ? 'Apri la riparazione' : 'Salva le regole'}
        </button>
        <button
          className="rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg"
          onClick={onCancel}
        >
          Annulla
        </button>
      </div>
    </div>
  )
}

/**
 * One of the two questions, with its example.
 *
 * The example sits **on the highest price paid in the season**, spec §6 gesture
 * 3: the rounding of answer 4 shows only on a real figure, and on a fixture
 * where every price is 1, "half of 1 is 1" shows nothing.
 *
 * **The label before the figure, and no verb.** "di 47 tornano indietro 24"
 * agrees with the second number and breaks at one; "pagato 47 · recupera 24" is
 * the label-figure pair the report already uses, and has nothing to agree with.
 * With no purchases the example is not printed: there is no price for it to be
 * the example of, and inventing one would be a fake answer to a question that
 * has none.
 */
function Question({
  label,
  value,
  onChange,
  topPricePaid,
}: {
  label: string
  value: RefundPolicy
  onChange: (next: RefundPolicy) => void
  topPricePaid: number | null
}): JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="text-base">{label}</span>
      <div className="flex gap-1">
        {REFUND_POLICIES.map((policy) => (
          <button
            key={policy}
            className={`rounded-md border px-2.5 py-1 text-base ${
              policy === value
                ? 'border-line bg-surface-raised text-fg'
                : 'border-line text-fg-muted hover:text-fg'
            }`}
            aria-pressed={policy === value}
            onClick={() => onChange(policy)}
          >
            {REFUND_POLICY_LABELS[policy]}
            {/* Two questions, two identical pairs of buttons: without this the
                accessible name of four buttons is "tutto, metà, tutto, metà".
                The leading space is not an oversight — without it the name comes
                out glued to the word before. */}
            <span className="sr-only"> — {label}</span>
          </button>
        ))}
      </div>
      {topPricePaid !== null && (
        <span className="text-sm text-fg-muted">
          esempio · pagato <Figure value={topPricePaid} kind="money" /> · recupera{' '}
          <Figure value={refundOf(topPricePaid, value)} kind="money" />
        </span>
      )}
    </div>
  )
}
