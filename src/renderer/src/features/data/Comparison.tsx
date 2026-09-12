import Figure from '@/components/Figure'
import type { Output } from '@shared/contracts'

/**
 * What would change, before it happens.
 *
 * Labels and figures in a `dl`, not a sentence: "9 nuovi" and "1 nuovi" are
 * the same branch, and a noun next to a counting figure disagrees at one and
 * at zero — the defect that has come out of three different codes in three
 * tasks in a row in this repo. Where the adjective is not needed, the short
 * way out is to drop it, and a lowercase column of values drops it by
 * construction here.
 *
 * `delisted` is the total and `leaving` is truncated; `arrived` is the total
 * and `entering` is truncated. When one of the two pairs differs, the line
 * below says so. It is the difference between an ordinary January and a
 * renumbered listone — and with a renumbered one both lines fill up at once,
 * which is the shape of that accident on the screen.
 *
 * No fifth figure for `arrived`: it is `nuovi` plus `rientrati`, both already
 * in the list above, and a figure that is the sum of two others beside them is
 * a number to keep in agreement for nothing.
 *
 * ## It takes the diff, not the row that carries it
 *
 * It lived inside `ImportFlow` and took a `Preview['seasons'][number]`, of
 * which it read `season.diff` and nothing else. The two previews hang the same
 * `listoneDiffShape` in two different places on purpose — `listone.preview`
 * once per season, because the season is typed into a field after the preview
 * is read, and `folder.preview` once at the root, because the folder names its
 * own season — so a prop shaped like either one of them would have been
 * readable by one screen only, and the second would have grown a copy of this
 * that drifts.
 */
type Diff = NonNullable<Output<'folder.preview'>['diff']>

export default function Comparison({ diff }: { diff: Diff | null }): JSX.Element | null {
  if (!diff) return null
  const hidden = diff.delisted - diff.leaving.length
  const hiddenEntering = diff.arrived - diff.entering.length

  return (
    <div className="mt-4 rounded-md border border-line p-3">
      <dl className="grid grid-cols-4 gap-2 text-base">
        <div>
          <dt className="label text-micro text-fg-muted">nuovi</dt>
          <dd>
            <Figure value={diff.added} />
          </dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">aggiornati</dt>
          <dd>
            <Figure value={diff.updated} />
          </dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">in uscita</dt>
          <dd>
            <Figure value={diff.delisted} />
          </dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">rientrati</dt>
          <dd>
            <Figure value={diff.restored} />
          </dd>
        </div>
      </dl>

      {diff.leaving.length > 0 && (
        <p className="mt-3 text-base text-fg-muted">
          {/* Agrees with `delisted`, the total who left, not `leaving.length`,
              the printed slice: below MAX_NAMES_SHOWN the two coincide and the
              branch never shows on screen, but the subject of the sentence is
              the whole population, not just the names before "e altri N". */}
          Non {diff.delisted === 1 ? 'sarà' : 'saranno'} più nel listone:{' '}
          {diff.leaving.map((p) => p.name).join(', ')}
          {/* The singular branch: with 41 leaving and MAX_NAMES_SHOWN at 40 the
              rest is exactly one, and "e altri 1" is the defect that has come
              out of three different codes in three tasks in a row in this
              repo. */}
          {hidden === 1 && ', e un altro'}
          {hidden > 1 && `, e altri ${hidden}`}.
        </p>
      )}

      {diff.entering.length > 0 && (
        <p className="mt-3 text-base text-fg-muted">
          {/* "nel listone precedente" and not "ad agosto": the app does not know
              what month it is, and never names one. */}
          {/* Agrees with `arrived`, the total who entered, not
              `entering.length`, the printed slice — same reason as the
              `leaving` paragraph above. */}
          Non {diff.arrived === 1 ? 'c’era' : 'c’erano'} nel listone precedente:{' '}
          {diff.entering.map((p) => p.name).join(', ')}
          {hiddenEntering === 1 && ', e un altro'}
          {hiddenEntering > 1 && `, e altri ${hiddenEntering}`}.
        </p>
      )}
    </div>
  )
}
