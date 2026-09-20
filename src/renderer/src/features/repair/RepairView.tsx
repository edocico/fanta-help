import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { call, IpcError } from '@/lib/ipc'
import { useLeagueStore } from '@/stores/league'
import { creditsBack, errorMessages, notices, releases } from '@shared/errors'
import type { ReleaseReason } from '@shared/domain'
import type { LeagueSummary, ReleaseBoard } from '@shared/types'
import { releaseSummary } from './board'
import { REFUND_POLICY_LABELS } from './labels'
import RulesPanel, { type RepairRules } from './RulesPanel'
import TeamReleases from './TeamReleases'

/**
 * The release screen, spec §6 gesture 5, plus gesture 7 in the footer.
 *
 * It lives inside the review: the repair window is not a sixth league state, it
 * is a child row with three phases of its own, and the season stays in `review`
 * until the report that follows the repair is crystallised; after that it is
 * `closed`, and the window stays, in `done`.
 *
 * **The board renders in all three phases, with gestures only in `release`.** In
 * `bidding` and in `done` the releases already made are the only place to read
 * them until the report that follows the repair is crystallised, and a screen
 * that said only "go elsewhere" would throw away the only record there is. The
 * rows still on rosters do disappear: showing them without the button would be
 * offering something that can no longer be done.
 *
 * The league name is not on `ReleaseBoard`, which carries the window and the
 * rosters: the name and the status are read off `league.list`, which the sidebar
 * already has in cache on the same key and which therefore costs no call.
 */
export default function RepairView(): JSX.Element {
  const params = useParams()
  const id = window.Number(params.id)
  const setActive = useLeagueStore((s) => s.setActiveLeague)

  useEffect(() => {
    if (Number.isInteger(id)) setActive(id)
  }, [id, setActive])

  const win = useQuery({
    queryKey: ['repair.get', id],
    queryFn: () => call('repair.get', { leagueId: id }),
    enabled: Number.isInteger(id),
  })

  const windowId = win.data?.id ?? null

  const board = useQuery({
    queryKey: ['repair.board', windowId],
    queryFn: () => call('repair.board', { windowId: windowId as number }),
    enabled: windowId !== null,
  })

  const leagues = useQuery({ queryKey: ['league.list'], queryFn: () => call('league.list') })

  if (win.isPending || leagues.isPending) return <Frame>{null}</Frame>

  if (win.isError || leagues.isError) {
    const e = win.error ?? leagues.error
    return (
      <Frame>
        <p className="text-base text-blocking">
          {e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </Frame>
    )
  }

  const league = leagues.data.find((l) => l.id === id)
  if (!league) {
    return (
      <Frame>
        <p className="text-base text-fg-muted">{errorMessages.LEAGUE_MISSING()}</p>
      </Frame>
    )
  }

  /**
   * No window: not an error, a season that is not under repair — most seasons,
   * for ever. The invitation names the gesture with the word on the button that
   * performs it, and sends you where that button is.
   */
  if (win.data === null) {
    return (
      <Frame>
        <p className="max-w-xl text-base text-fg-muted">
          Questa annata non ha una riparazione aperta. Si apre dal resoconto, con «Apri la
          riparazione di gennaio».
        </p>
        <p className="pt-2">
          <Link
            to={`/lega/${id}/resoconto`}
            className="text-base underline underline-offset-2 hover:text-fg"
          >
            Vai al resoconto
          </Link>
        </p>
      </Frame>
    )
  }

  if (board.isPending) return <Frame>{null}</Frame>

  if (board.isError) {
    return (
      <Frame>
        <p className="text-base text-blocking">
          {board.error instanceof IpcError ? board.error.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </Frame>
    )
  }

  return (
    <Screen
      leagueId={id}
      leagueName={league.name}
      leagueStatus={league.status}
      board={board.data}
    />
  )
}

function Frame({ children }: { children: React.ReactNode }): JSX.Element {
  return <div className="flex h-full flex-col p-4">{children}</div>
}

function Screen({
  leagueId,
  leagueName,
  leagueStatus,
  board,
}: {
  leagueId: number
  leagueName: string
  leagueStatus: LeagueSummary['status']
  board: ReleaseBoard
}): JSX.Element {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const repair = board.window
  const editable = repair.phase === 'release'
  const summary = useMemo(() => releaseSummary(board), [board])

  const [refusal, setRefusal] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [rulesOpen, setRulesOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)

  /**
   * The reason chosen by hand, per purchase, and it lives here and not inside a
   * team's card.
   *
   * Inside the card it would have reset on every release — the card remounts —
   * taking with it the toggles flipped on the *other* rows of that roster, which
   * is a silent loss. Here it survives the writes, and the keys of rows now
   * released stay inert: nobody reads them any more.
   */
  const [reasons, setReasons] = useState<ReadonlyMap<number, ReleaseReason>>(new Map())

  function absorb(next: ReleaseBoard): void {
    queryClient.setQueryData(['repair.board', repair.id], next)
    queryClient.setQueryData(['repair.get', leagueId], next.window)
    // A release deletes a purchase and changes credits and slots: whoever reads
    // `auction.state` — the review, the assignment panel, the board — is looking
    // at a roster that no longer exists. `league.list` too: a release and its
    // undo bump `league.updatedAt`, which orders `league.list` and so the
    // sidebar selector. The phase does not change here.
    void queryClient.invalidateQueries({ queryKey: ['auction.state', leagueId] })
    void queryClient.invalidateQueries({ queryKey: ['auction.history', leagueId] })
    void queryClient.invalidateQueries({ queryKey: ['league.list'] })
  }

  async function release(purchaseId: number, reason: ReleaseReason): Promise<void> {
    setBusy(true)
    setRefusal(null)
    try {
      absorb(await call('repair.release', { windowId: repair.id, purchaseId, reason }))
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    } finally {
      setBusy(false)
    }
  }

  async function undoRelease(releaseId: number): Promise<void> {
    setBusy(true)
    setRefusal(null)
    try {
      absorb(await call('repair.undoRelease', { releaseId }))
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    } finally {
      setBusy(false)
    }
  }

  /**
   * "Cambia le regole", gesture 5.
   *
   * Only what changed travels: `repair.update` takes its three fields as
   * optional on purpose, "arriva solo quello che cambia", so that the log line
   * does not claim three rules changed every time. Building the object by
   * comparison and not by spreading is the only way that promise stays true.
   */
  async function saveRules(next: RepairRules): Promise<void> {
    const changed = {
      ...(next.minBid !== repair.minBid ? { minBid: next.minBid } : {}),
      ...(next.refundStillInSerieA !== repair.refundStillInSerieA
        ? { refundStillInSerieA: next.refundStillInSerieA }
        : {}),
      ...(next.refundGoneFromSerieA !== repair.refundGoneFromSerieA
        ? { refundGoneFromSerieA: next.refundGoneFromSerieA }
        : {}),
    }
    // Nothing changed, nothing sent. The service would accept an empty update
    // and still bump `league.updatedAt` — which moves the season to the top of
    // the sidebar selector — and log a `repair.update` that says nothing.
    if (Object.keys(changed).length === 0) {
      setRulesOpen(false)
      return
    }
    setBusy(true)
    setRefusal(null)
    try {
      const updated = await call('repair.update', { windowId: repair.id, ...changed })
      queryClient.setQueryData(['repair.get', leagueId], updated)
      // The two policies decide `refundIfReleased` row by row, and the minimum
      // decides the floor in the auction panel: the board is re-fetched, not
      // patched by hand.
      await queryClient.invalidateQueries({ queryKey: ['repair.board', repair.id] })
      void queryClient.invalidateQueries({ queryKey: ['auction.state', leagueId] })
      // `updateWindow` bumps `league.updatedAt` too, like a release.
      void queryClient.invalidateQueries({ queryKey: ['league.list'] })
      setRulesOpen(false)
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    } finally {
      setBusy(false)
    }
  }

  async function cancelWindow(): Promise<void> {
    setBusy(true)
    setRefusal(null)
    try {
      await call('repair.cancel', { windowId: repair.id })
      await queryClient.invalidateQueries()
      // The season goes back where it was, and where it was is known by the
      // report: that is where the repair is opened from, and where it has to be
      // reopened from after importing the January listone.
      navigate(`/lega/${leagueId}/resoconto`)
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setBusy(false)
    }
  }

  /**
   * Gesture 7, and it always asks for confirmation.
   *
   * Not like crystallisation, which only asks when there is something to list:
   * there the step undoes itself ("Riapri per modifiche"), here the phases only
   * go forward — `release → bidding → done`, invariant 23 — and afterwards
   * nobody releases anyone.
   */
  async function closeReleases(): Promise<void> {
    if (!confirming) {
      setConfirming(true)
      return
    }
    setBusy(true)
    setRefusal(null)
    try {
      await call('repair.closeReleases', { windowId: repair.id })
      await queryClient.invalidateQueries()
      // Where the buying happens: the assignment panel is mounted in the review.
      navigate(`/lega/${leagueId}/revisione`)
    } catch (e) {
      setConfirming(false)
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setBusy(false)
    }
  }

  /**
   * What the strip says outside `release`, and where it sends you.
   *
   * In `bidding` it is the refusal's own sentence, the same fact told to the
   * same person — the precedent is `notices.CRYSTALLISED()` in the review. In
   * `done` it depends on the season and not on the window, whose phase never
   * leaves `done`: in `review` the prices get corrected and the season
   * crystallised — «Cristallizza il resoconto» is at the bottom of the review —
   * and in `closed` that has already happened. Neither names a version number:
   * after a reopen the next one is not `baseVersion + 1`.
   */
  const band =
    repair.phase === 'bidding'
      ? { text: errorMessages.REPAIR_RELEASES_CLOSED(), to: 'revisione', link: 'Vai all’asta di riparazione' }
      : leagueStatus === 'closed'
        ? { text: 'La riparazione è chiusa e il resoconto è cristallizzato.', to: 'resoconto', link: 'Vai al resoconto' }
        : { text: 'La riparazione è chiusa: adesso si correggono i prezzi e si cristallizza il resoconto.', to: 'revisione', link: 'Vai alla revisione' }

  return (
    <div className="flex h-screen min-h-0 flex-col">
      <header className="flex items-baseline gap-3 border-b border-line px-4 py-2">
        <h1 className="min-w-0 truncate font-display text-heading font-medium">{leagueName}</h1>
        <span className="shrink-0 text-base text-fg-muted">riparazione</span>
        <span className="ml-auto shrink-0 text-base text-fg-muted">
          {/* Two fragments that count on their own, like the review's header:
              "nessuno svincolo · 0 crediti recuperati" on day one. Text and not
              `Figure`, so no amber and no count-up — here the nouns are present,
              and a number animating beside a noun chosen on the arrival value
              makes them disagree halfway through. */}
          {releases(summary.released)} · {creditsBack(summary.refunded)}
        </span>
      </header>

      {!editable && (
        <p className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-1.5 text-base text-fg-muted">
          {band.text}
          <Link
            to={`/lega/${leagueId}/${band.to}`}
            className="underline underline-offset-2 hover:text-fg"
          >
            {band.link}
          </Link>
        </p>
      )}

      {editable && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2 text-base">
          {/* The rules in force, on screen always and not only while they are
              being changed: after the first release they cannot be touched
              (invariant 27) and they stay the only thing that explains the
              figures in the "recupera" column. */}
          <span className="text-fg-muted">
            resta in Serie A: {REFUND_POLICY_LABELS[repair.refundStillInSerieA]} · non è più in
            Serie A: {REFUND_POLICY_LABELS[repair.refundGoneFromSerieA]} · puntata minima{' '}
            {repair.minBid}
          </span>
          {/*
            The two gestures that invariants 27 and 24 close at the first release
            disappear together, and it is the only thing the interface decides
            here: the services refuse anyway, with `REPAIR_RULES_LOCKED` and
            `REPAIR_HAS_RELEASES`, which name the count.
          */}
          {summary.released === 0 && (
            <>
              <button
                className="ml-auto rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg"
                onClick={() => setRulesOpen((open) => !open)}
              >
                Cambia le regole
              </button>
              <button
                className="rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg disabled:opacity-40"
                disabled={busy}
                onClick={() => void cancelWindow()}
              >
                Annulla la riparazione
              </button>
            </>
          )}
        </div>
      )}

      {editable && rulesOpen && (
        <RulesPanel
          purpose={{ kind: 'update' }}
          initial={{
            minBid: repair.minBid,
            refundStillInSerieA: repair.refundStillInSerieA,
            refundGoneFromSerieA: repair.refundGoneFromSerieA,
          }}
          topPricePaid={summary.topPricePaid}
          busy={busy}
          onSubmit={(next) => void saveRules(next)}
          onCancel={() => setRulesOpen(false)}
        />
      )}

      {refusal !== null && (
        <p className="border-b border-line px-4 py-1.5 text-base text-blocking">{refusal}</p>
      )}

      <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
        {/*
          The empty state, and it is about the **listone's proposal**, not about
          the rosters: the roster rows are there, simply none of them is outside
          the January listone. That is why it sits above the teams and not inside
          a card — the condition belongs to the whole board — and why it shows
          even while the list below is full.
        */}
        {editable && summary.proposed === 0 && (
          <p className="max-w-2xl pb-3 text-base text-fg-muted">
            {notices.NO_LISTONE_PROPOSALS({ released: summary.released })}
          </p>
        )}

        <ul className="flex flex-col gap-3">
          {board.teams.map((team) => (
            <TeamReleases
              key={team.teamId}
              team={team}
              repair={repair}
              editable={editable}
              busy={busy}
              reasons={reasons}
              onReason={(purchaseId, reason) =>
                setReasons((prev) => new Map(prev).set(purchaseId, reason))
              }
              onRelease={(purchaseId, reason) => void release(purchaseId, reason)}
              onUndo={(releaseId) => void undoRelease(releaseId)}
            />
          ))}
        </ul>
      </div>

      {editable && (
        <div className="border-t border-line px-4 py-2">
          {confirming && (
            <p className="pb-2 text-base text-fg-muted">
              {notices.CLOSING_RELEASES({ n: summary.released, refunded: summary.refunded })}
            </p>
          )}
          <div className="flex items-center gap-3">
            {confirming && (
              <button
                className="rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg"
                onClick={() => setConfirming(false)}
              >
                Annulla
              </button>
            )}
            <button
              className="mx-auto rounded-md border border-line bg-surface-raised px-4 py-1.5 text-base disabled:opacity-40"
              disabled={busy}
              onClick={() => void closeReleases()}
            >
              {/* The second label is the same in both branches of the
                  confirmation, because the gesture is the same: what changes is
                  the sentence above, which at zero releases asks a question
                  instead of summarising. */}
              {confirming ? 'Chiudi e apri l’asta' : 'Chiudi gli svincoli'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
