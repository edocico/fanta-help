import { useEffect, useMemo, useRef, useState } from 'react'
import Abbr from '@/components/Abbr'
import Figure from '@/components/Figure'
import PastPrices from '@/components/PastPrices'
import { haystack, search as fuzzy } from '@/features/players/search'
import { isMod, isTypingTarget } from '@/lib/keys'
import { useAuctionStore } from '@/stores/auction'
import {
  bidBounds,
  checkPurchase,
  normalizeName,
  spelledOut,
  type ClassicRole,
  type RepairPhase,
} from '@shared/domain'
import { errorMessages, freePlayers, notices, violationMessage } from '@shared/errors'
import type { AuctionState, AuctionTeam, PastPrice, PlayerRow } from '@shared/types'

/**
 * The assignment panel of document 2 §4.8, and the flow of §5 — which is the one
 * interaction that document says must be "progettata al tasto".
 *
 *   1. il fuoco è già nel campo di ricerca
 *   2. digiti due o tre lettere, il primo risultato è preselezionato
 *   3. ↓ ↑ per cambiare, Invio per scegliere → il fuoco passa al prezzo
 *   4. digiti il prezzo, Invio → il fuoco passa alla squadra, precompilata
 *   5. Invio conferma, il fuoco torna alla ricerca, il campo è vuoto
 *
 * Three Enters and a name. Everything here exists to keep that true: no modal
 * (§1), no field that only delivers on blur (the trap CLAUDE.md records, which
 * would leave the button disabled at the moment of the click), and no confirm
 * step — the purchase is written immediately and the toast offers the undo.
 *
 * The refusals are shown before the Enter and *not decided* here. `checkPurchase`
 * is the same pure function the service runs inside its transaction, and
 * `violationMessage` the same sentence: rule 2 of CLAUDE.md, the interface greys
 * the button out as a courtesy and the service refuses for real.
 *
 * The draft lives in the store of document 3 §4, not in this component, so a
 * refused assignment leaves it intact — "puoi correggere il prezzo senza
 * ridigitare il nome".
 *
 * ## One panel on three screens, and what it decides by itself
 *
 * It mounts in three places — the auction, the review, and from phase 10 the
 * repair auction, which lives inside the review — and each of its decisions is
 * a branch one of the three takes the opposite way from the others. Listed,
 * because the way to get them wrong is to inherit them without knowing:
 *
 *   1. **Which teams the selector offers.** In the auction a full roster
 *      disappears (document 2 §7); in the review it does not, because §4.10
 *      asks the opposite — a forgotten row sometimes belongs to the full team.
 *      Decided on the severity the main process sends, not on the status:
 *      where merit violations block, a full roster cannot buy.
 *   2. **What the title and the button are called.** "Aggiungi un acquisto" is
 *      the forgotten row of §4.10; the repair auction assigns, like the auction.
 *   3. **Whether the team field starts filled in.** In the auction with the team
 *      on turn; in the review never, because `closeAuction` does not reset the
 *      turn and the one left over belongs to a round that no longer exists. In
 *      the repair auction never, for the same reason and one more: the call
 *      order is not mounted there, and a turn nobody sees cannot prefill anything.
 *   4. **Which violations block, and above which floor.** The severity is
 *      `state.severity`, computed once by the main process (invariant 31); the
 *      floor is `bidBounds`, and it depends on the **pair** (player × team), not
 *      on the window.
 *   5. **Who can be selected.** An owned player is not merely dimmed, he is
 *      **not selectable** (`selectable`, and `nextSelectable` skipping over
 *      him). It is the only one of the five that depends on nothing the main
 *      process sends about the phase — neither the status, nor the severity,
 *      nor the window — and so the easiest to forget. Inside a window a second set is
 *      left out, another way: whoever is not in Serie A in January is not
 *      "unselectable", he **does not appear at all** — he is taken out of the
 *      search index, so he is not even a result, owned or not.
 */

/** Enough to choose from without becoming a list to read. */
const MAX_RESULTS = 8

export type AssignInput = { playerId: number; fantaTeamId: number; price: number }

/**
 * Quello che l'asta di riparazione aggiunge al pannello, e `null` fuori da una
 * finestra **aperta** — anche a finestra `done`.
 *
 * Costruito dalla vista e non chiesto qui dentro: il pannello non fa query — è
 * la stessa ragione per cui `pastPrices` arriva già pronta — e la vista è il
 * solo posto che sa se questa annata ha una finestra.
 *
 * Il `null` a `done` non lo decide questo tipo: è `auction.state.repair`, che il
 * main spedisce solo per una finestra aperta (`openRepairWindowOf`), perché a
 * riparazione chiusa l'annata è di nuovo una revisione normale. E in fase
 * `release` la vista il pannello non lo monta. Quindi qui dentro «c'è un
 * contesto» e «si compra dentro la finestra» sono la stessa domanda, e nessun
 * ramo guarda la fase. Chi deve sapere che la riparazione è chiusa —
 * l'intestazione della revisione — legge `repair.get`.
 */
export type RepairContext = {
  /** Per `repair.close`: il gesto 9 vuole l'id della finestra, non della lega. */
  id: number
  /** `release` o `bidding`, mai `done`. La legge la vista, che in `release` non monta il pannello; `Ctrl/Cmd+Z` guarda la query `repair.get`, non questo campo. */
  phase: RepairPhase
  /** La sequenza dell'ultimo acquisto di prima: sopra di lei è roba di gennaio. */
  baseSequence: number
  /** Chi ha svincolato chi, e per quanto. La chiave è il giocatore. */
  releasedBy: ReadonlyMap<number, { teamId: number; teamName: string; pricePaid: number }>
  /** Chi è entrato con un listone successivo a quello che ha fondato la stagione: la popolazione (c). Con due listoni coincide con «non c'era nel precedente»: vedi `arrived` in `playerRow` per il limite. */
  arrived: ReadonlySet<number>
  /** Chi l'invariante 29 esclude: non compare nei risultati e non si conta. */
  outOfSerieA: ReadonlySet<number>
}

export default function AssignPanel({
  state,
  players,
  playersError,
  pastPrices,
  refusal,
  focusToken,
  onEdit,
  onAssign,
  repair,
}: {
  state: AuctionState
  players: readonly PlayerRow[]
  /** The listone failed to load: the search cannot mean anything until it does. */
  playersError: string | null
  /**
   * Quanto è costato nelle annate precedenti di questa lega, per id di
   * giocatore. Vuota quando la lega non ne ha — che è il caso normale finché
   * qualcuno non la mette in una lega pluriennale.
   *
   * Una mappa già pronta e non una query qui dentro: il §1 non lascia
   * rallentare questa schermata, e la vista la carica una volta al montaggio.
   *
   * Obbligatoria e non opzionale, benché **i siti di montaggio siano due** —
   * l'asta e la revisione. Un valore predefinito qui vorrebbe dire che il sito
   * che se ne dimentica non fallisce: mostrerebbe un pannello muto, che è
   * indistinguibile da una lega senza passato. Il compilatore è l'unico che se
   * ne accorge, e solo se glielo si lascia fare.
   */
  pastPrices: ReadonlyMap<number, readonly PastPrice[]>
  /** What the main process refused, if the last attempt was refused. */
  refusal: string | null
  /** Bumped when something outside the panel wants the search box focused. */
  focusToken: number
  /** Called when the draft changes, so a stale refusal can be dropped. */
  onEdit: () => void
  /** Resolves true when the purchase was written: only then is the draft cleared. */
  onAssign: (input: AssignInput) => Promise<boolean>
  /** La riparazione in corso, o null: vedi i punti 2, 4 e 5 del docblock del modulo. */
  repair: RepairContext | null
}): JSX.Element {
  /**
   * The whole store, in one subscription rather than nine selectors: every field
   * of the draft is read by this component and most keystrokes touch two of
   * them, so a selector each would be nine comparisons to save a render that
   * happens anyway.
   */
  const {
    step,
    query,
    highlight,
    chosenPlayerId,
    price,
    teamDraft,
    teamHighlight,
    setQuery,
    setHighlight,
    choose: pick,
    setPrice,
    setTeam,
    setTeamHighlight,
    setStep,
    reset,
  } = useAuctionStore()

  /** In flight, not a draft: it belongs to this component and dies with it. */
  const [busy, setBusy] = useState(false)

  const searchRef = useRef<HTMLInputElement>(null)
  const priceRef = useRef<HTMLInputElement>(null)
  const teamRef = useRef<HTMLInputElement>(null)
  /** `max-h-24` shows about three teams; the arrows cycle through all of them. */
  const teamRow = useScrollIntoView<HTMLButtonElement>(teamHighlight)

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players])
  // Null when the id names nobody in this listone — an import between one
  // keystroke and the next, which nothing forbids.
  const chosen = chosenPlayerId === null ? null : byId.get(chosenPlayerId) ?? null
  // Computed once rather than three times inside the JSX below, so the line, its
  // tooltip and the condition that shows it cannot drift apart.
  const chosenSpelled = chosen === null ? null : spelledOut(chosen.name, chosen.fullName)
  // Letta una volta e non tre nel JSX, come `chosenSpelled` qui sopra: la
  // condizione che mostra il blocco e il blocco devono leggere la stessa cosa.
  const past = chosen === null ? [] : pastPrices.get(chosen.id) ?? []

  /**
   * Who already owns whom, and for how much — the left-hand side of the first
   * row of document 2 §7: "appare nei risultati ma non selezionabile, riga
   * attenuata, «Già a Bomber Team per 34»".
   *
   * Built from the state rather than asked of the main process, because the
   * state is where it already is: every mutation answers with the whole board.
   */
  const owners = useMemo(() => {
    const map = new Map<number, { team: string; price: number }>()
    for (const team of state.teams) {
      for (const bought of team.roster) {
        map.set(bought.playerId, { team: team.name, price: bought.price })
      }
    }
    return map
  }, [state.teams])

  /**
   * Da dove viene ogni riga, per il §6 gesto 8.
   *
   * Tre casi e due frasi: svincolato da qualcuno, arrivato con un listone
   * successivo, e rimasto invenduto, che non porta niente. Il silenzio è la
   * terza risposta e non un caso non gestito, ed è quella della gran parte
   * delle righe — sul fissato della riparazione, dopo il reimport del listone,
   * 17 dei 288 liberi sono arrivi: scrivere «era libero» sotto quasi ogni riga
   * sarebbe rumore su una lista che si legge in pochi secondi, ed è lo stesso
   * argomento con cui `NEVER_BOUGHT_BEFORE` resta fuori da questo pannello e
   * vive nel dettaglio giocatore.
   *
   * Su `repair`, che fuori da una finestra aperta è `null`: a riparazione chiusa
   * una riga non ha provenienza, perché l'annata è di nuovo una revisione normale.
   *
   * Lo svincolo vince sull'arrivo quando un giocatore è tutti e due — succede:
   * chi è uscito da un listone ed è rientrato con quello nuovo è marcato
   * arrivato, e se era in rosa può essere stato svincolato — perché nomina una
   * squadra e una cifra, mentre l'altra dice solo che è nuovo.
   *
   * Un arrivo che sta in una rosa non mostra la provenienza: `Results` la stampa
   * solo per chi non ha padrone, e per lui la riga che conta è «Già a …».
   */
  const provenance = useMemo(() => {
    const map = new Map<number, string>()
    if (repair === null) return map
    for (const [playerId, from] of repair.releasedBy) {
      map.set(playerId, notices.RELEASED_FROM({ team: from.teamName, price: from.pricePaid }))
    }
    for (const id of repair.arrived) if (!map.has(id)) map.set(id, notices.ARRIVED_AFTER())
    return map
  }, [repair])

  /**
   * Chi si può cercare adesso, e chi non compare affatto.
   *
   * Il filtro sta **sull'indice della ricerca** e non sui risultati: uscito di
   * qui, un giocatore fuori dalla Serie A di gennaio non è un risultato
   * attenuato — non è un risultato. È la differenza fra due righe del §7 del
   * documento 2, «già acquistato» (compare, non selezionabile) e «non è più in
   * Serie A» (non compare), e messo sui risultati avrebbe accorciato la lista di
   * otto a numeri arbitrari senza dire perché. Vale anche per chi è in rosa: un
   * posseduto fuori dalla Serie A non compare, e la sua riga «Già a …» con lui.
   */
  const buyable = useMemo(
    () => (repair === null ? players : players.filter((p) => !repair.outOfSerieA.has(p.id))),
    [players, repair],
  )

  const index = useMemo(() => haystack(buyable), [buyable])

  /**
   * Il numero della banda: in Serie A a gennaio **e** di nessuno.
   *
   * Sulla stessa lista che alimenta la ricerca, non su una seconda passata con
   * una condizione riscritta: il conteggio e la lista sono due letture della
   * stessa risposta, come già `matches.length` e `results` qui sotto.
   */
  const free = useMemo(
    () => buyable.reduce((n, p) => (owners.has(p.id) ? n : n + 1), 0),
    [buyable, owners],
  )

  /** The rows Enter may land on: everything but a player somebody already has. */
  const selectable = (p: PlayerRow): boolean => !owners.has(p.id)

  // Searched once per keystroke, not twice: the count under the list and the
  // list itself are two readings of the same answer.
  const matches = useMemo(() => (query.trim() === '' ? [] : fuzzy(index, query)), [index, query])
  const results = useMemo(() => matches.slice(0, MAX_RESULTS), [matches])

  /**
   * Where Enter would actually land.
   *
   * `highlight` goes back to 0 on every keystroke, and row 0 is quite often a
   * player somebody already bought — a fuzzy search ranks by name, not by
   * availability. Without this the preselection §5 promises ("il primo è
   * preselezionato") would sit on an unselectable row, and the first Enter of
   * the evening would do nothing.
   */
  const at =
    results[highlight] && selectable(results[highlight])
      ? highlight
      : results.findIndex(selectable)

  /**
   * «Rosa completa → la squadra sparisce dal selettore», documento 2 §7 — e in
   * revisione no, ma nell'asta di riparazione sì.
   *
   * Sulla severità e non sullo stato, perché è la stessa domanda: dove il tetto
   * per ruolo blocca, una rosa piena non può comprare e offrirla sarebbe
   * garantire un rifiuto; dove è un avviso — l'invariante 11, la revisione del
   * §4.10 — bisogna poter aggiungere una riga proprio alla squadra piena.
   * Guardando `status === 'review'` la riparazione avrebbe ereditato la
   * revisione, che è la trappola del componente riusato.
   */
  const teams = useMemo(
    () => (state.severity === 'advisory' ? state.teams : state.teams.filter((t) => !t.complete)),
    [state.teams, state.severity],
  )
  const turn = teams.find((t) => t.id === state.currentTurnTeamId) ?? null

  /**
   * Lo stesso pannello, con un altro nome sopra.
   *
   * In asta si assegna un giocatore appena chiamato; in revisione si aggiunge
   * una riga dimenticata, e il §4.10 quel controllo lo chiama «+ Aggiungi un
   * acquisto». L'asta di riparazione **assegna**: è un'asta, con un tavolo e
   * delle chiamate, e chiamarla «aggiungi» sotto una banda che dice
   * «Riparazione di gennaio» direbbe che si sta correggendo qualcosa.
   *
   * A riparazione chiusa il contesto è `null` e il titolo torna «Aggiungi un
   * acquisto»: l'annata è di nuovo la revisione del §4.10.
   */
  const aggiunta = state.league.status === 'review' && repair === null

  const teamMatches = useMemo(() => {
    const needle = normalizeName(teamDraft)
    if (needle === '') return teams
    const starts = teams.filter((t) => normalizeName(t.name).startsWith(needle))
    // Prefix first, then anything merely containing it: typing "real" should not
    // offer "Zona Reale" ahead of "Real Fanta".
    const rest = teams.filter((t) => !starts.includes(t) && normalizeName(t.name).includes(needle))
    return [...starts, ...rest]
  }, [teams, teamDraft])

  const teamAt = Math.min(teamHighlight, teamMatches.length - 1)

  /**
   * The buying team, and **null while the field is empty**.
   *
   * That guard is the whole of this line. `teamMatches` answers with every
   * incomplete team when the needle is empty, so without it `team` was
   * `teams[0]` — and since `blocked` below only asks `team !== null`, the third
   * Enter of §5 wrote a purchase for the first team in league order, silently,
   * for a team nobody had named.
   *
   * It was not a corner: `choose` prefills `turn?.name ?? ''`, and `turn` is
   * looked up among the *incomplete* teams, so the moment the team on turn fills
   * its roster — routine in the last rounds of a draft, where `stepTurn`
   * advances onto complete teams by design — every pick arrived with an empty
   * box. Refusing to guess is the only safe answer: §5 has the reader confirm
   * "se va bene, Invio", and Enter must never confirm something the field never
   * showed.
   */
  const team: AuctionTeam | null =
    teamDraft.trim() === '' ? null : teamMatches[teamAt] ?? null

  /**
   * Why the typed name matches nothing — the second half of the "rosa completa"
   * row of document 2 §7, whose first half is the team leaving the selector.
   *
   * Without it that row is only half implemented: the team disappears and the
   * field silently refuses to resolve, which reads as a broken search box rather
   * than as a roster that is full. The sentence is written here and not in
   * `errorMessages` because no service ever raises it — a complete roster reaches
   * the main process as `ROLE_SLOTS_FULL`, and adding a code nothing throws would
   * put an unreachable branch in the file that promises every code is a refusal.
   */
  const full =
    team === null && teamDraft.trim() !== ''
      ? state.teams.find(
          (t) => t.complete && normalizeName(t.name).includes(normalizeName(teamDraft)),
        ) ?? null
      : null

  /**
   * The price as an integer, or null while the field is empty.
   *
   * A digits-only text field rather than `type="number"`, which is what
   * PriceField uses and then has to truncate: there the value is edited in a
   * quiet screen, here `,`, `.`, `e` and `-` are four ways to lose a second
   * during the one interaction §1 says must never be slowed down. Nothing that
   * is not a digit ever reaches the store.
   */
  const priceValue = price === '' ? null : Number(price)

  /**
   * Lo svincolo di **questo** giocatore, se c'è.
   *
   * Serve al pavimento, che vale solo per la squadra che l'aveva — e attraverso
   * lui alla violazione e al segnaposto del campo prezzo. La riga della lista
   * invece porta la cifra come informazione, e non è la stessa domanda: là la
   * squadra non è ancora scelta.
   */
  const released =
    chosen === null || repair === null ? null : repair.releasedBy.get(chosen.id) ?? null

  /**
   * Quanto ha pagato **questa** squadra per **questo** giocatore, o null.
   *
   * Chiunque altro paga il minimo della finestra: è la risposta 5 del §2 della
   * spec. Le due condizioni vanno insieme — lo svincolo giusto e la squadra
   * giusta — e tenerne una sola darebbe due pavimenti sbagliati in due versi
   * opposti.
   */
  const paidByThisTeam =
    released !== null && team !== null && released.teamId === team.id ? released.pricePaid : null

  /**
   * Pavimento e riserva, separati, e calcolati una volta sola.
   *
   * Letto da due posti — la violazione qui sotto e il segnaposto del campo
   * prezzo — e sono due letture della stessa risposta: scritti due volte, il
   * segnaposto potrebbe promettere una cifra che la violazione non pretende.
   */
  const bounds = useMemo(
    () => bidBounds(state.bidMinimum, paidByThisTeam),
    [state.bidMinimum, paidByThisTeam],
  )

  /**
   * The refusal the service would raise, computed before the Enter.
   *
   * The first blocking violation and not all of them, which is what `assign`
   * does — `violations.find((v) => v.blocking)` — so the sentence on screen is
   * the sentence that would come back. §7 gives credits and maximum bid separate
   * rows for a reason `checkPurchase` documents: printed together, the precise
   * one makes an eighty-credit problem look like a thirteen-credit one.
   */
  /**
   * La severità arriva dal main, e questo componente non la deduce più.
   *
   * Era `state.league.status === 'review' ? 'advisory' : 'blocking'`, che era
   * giusto finché in `review` non si giocava nessuna asta. L'asta di riparazione
   * vive dentro `review` e rifiuta come un'asta — invariante 31 — quindi quel
   * ternario sarebbe caduto su `advisory` proprio mentre il servizio rifiutava:
   * bottone acceso, Invio, rifiuto. E sarebbe caduto in silenzio, perché un
   * ternario non ha un caso in più da coprire e il typecheck non ha niente da
   * dire. Nel main la stessa domanda è un'unione chiusa che parla.
   *
   * Quello che resta vero e che il campo porta con sé: in una revisione senza
   * finestra aperta niente blocca. `checkPurchase` in `advisory` non marca
   * nessuna violazione come `blocking`, la `find` qui sotto torna `null`, la
   * frase rossa non compare e il bottone resta acceso — che è quello che il
   * §4.10 chiede, «mentre sposti un giocatore da una squadra all'altra la
   * seconda è per forza sforata per un istante».
   *
   * Il pavimento invece dipende dalla **coppia**: `paidByThisTeam` è la cifra
   * che *questa* squadra aveva pagato per *questo* giocatore, o `null` per
   * chiunque altro — §2 risposta 5. È la ragione per cui il pavimento non può
   * stare sulla finestra né sul giocatore, e per cui non può viaggiare al posto
   * del vecchio quarto argomento di `checkPurchase`: quello faceva anche da
   * riserva dentro `maxBid`, e passargli il pavimento del riacquisto avrebbe
   * spostato in silenzio il tetto di ogni squadra con più di uno slot libero —
   * misurato al §8 della spec, a rosa vuota con 500 crediti un prezzo di 24
   * passa con minimo 1 e diventa `EXCEEDS_MAX_BID {max: 0}` con minimo 24.
   */
  const violation =
    chosen && team && priceValue !== null
      ? checkPurchase(
          { credits: team.credits, filled: team.filled, slots: state.slots },
          chosen.roleClassic as ClassicRole,
          priceValue,
          bounds,
          state.severity,
        ).find((v) => v.blocking) ?? null
      : null

  const blocked = chosen === null || team === null || priceValue === null || violation !== null || busy

  /** A player is chosen and nobody is named to buy him. */
  const needsTeam = chosen !== null && teamDraft.trim() === ''

  /** After a purchase: an empty search box with the focus already in it, §5. */
  function restart(): void {
    reset()
    searchRef.current?.focus()
  }

  /**
   * "Il campo di ricerca è sempre a fuoco quando la vista si apre", §4.8 — and
   * again whenever `Esc` restarts the entry from outside these three fields,
   * which the view signals by bumping the token.
   */
  useEffect(() => {
    searchRef.current?.focus()
  }, [focusToken])

  /**
   * The focus follows the step, in an effect rather than in the handler that
   * moved it.
   *
   * Two reasons, and the second is a trap. The price field is `disabled` until a
   * player is chosen and a disabled input cannot take the focus, so the hop has
   * to happen after React has committed the enabling render — an effect is
   * exactly that moment. The first version reached for `requestAnimationFrame`
   * instead, and CLAUDE.md records why that is wrong here: with the window
   * occluded rAF does not fire at all, so the focus stayed in the search box and
   * the digits of the price were typed into the player's name. Effects run on
   * the commit, occluded or not.
   */
  useEffect(() => {
    if (step === 'price') priceRef.current?.focus()
    if (step === 'team') {
      // Selected and not merely focused: §5 has the field arrive prefilled with
      // the team on turn, so the next keystroke must replace it whole.
      teamRef.current?.focus()
      teamRef.current?.select()
    }
  }, [step])

  /**
   * A refusal is about one (player, price, team), and stops being true the
   * moment any of the three moves.
   *
   * Without this the red sentence from a refused attempt survived Escape and
   * survived choosing another player, sitting under the panel — naming a team
   * and a figure — through the entire entry of the next purchase.
   */
  useEffect(() => {
    onEdit()
  }, [chosenPlayerId, price, teamDraft, onEdit])

  /**
   * `Ctrl/Cmd+K` and `/`, §6. The listener lives here and not in the view
   * because the field does — and the same pair is registered in the players
   * view, since §6 scopes both to "ovunque".
   */
  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      const toSearch =
        (isMod(e) && e.key.toLowerCase() === 'k') || (e.key === '/' && !isTypingTarget(e.target))
      if (!toSearch) return
      e.preventDefault()
      searchRef.current?.focus()
      searchRef.current?.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function choose(player: PlayerRow): void {
    /**
     * "Il fuoco passa alla squadra, già precompilata con quella di turno", §5.
     *
     * Unless the team on turn has no slots left, or nobody is on turn — which is
     * legal in the call format, where `auction.setTurn` accepts null. Prefilling
     * a completed team would guarantee a refusal on a field the reader was
     * invited to accept with one Enter.
     *
     * E in revisione mai. Il turno non viene azzerato dalla chiusura dell'asta —
     * `closeAuction` tocca solo lo stato — quindi qui dentro sarebbe quello
     * rimasto dall'ultima chiamata, cioè una squadra scelta da un turno che non
     * esiste più. Tre Invio e la riga dimenticata finisce a quella squadra. Il
     * campo vuoto ha già il suo comportamento: `PICK_A_TEAM` chiede di nominarla.
     */
    pick(player.id, state.league.status === 'review' ? '' : (turn?.name ?? ''))
  }

  async function submit(): Promise<void> {
    if (blocked || chosen === null || team === null || priceValue === null) return
    setBusy(true)
    try {
      if (await onAssign({ playerId: chosen.id, fantaTeamId: team.id, price: priceValue })) {
        restart()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex min-h-0 shrink-0 flex-col gap-2 border-b border-line p-3">
      {repair !== null && (
        <div className="flex flex-wrap items-baseline gap-x-2 rounded-md border border-line bg-surface-raised px-2 py-1">
          <span className="label text-micro text-fg-muted">Riparazione di gennaio</span>
          {/* `animate={false}`: il minimo della finestra non cambia mai mentre
              questa banda è a schermo — `repair.update` rifiuta fuori dalla fase
              `release` (`REPAIR_PHASE_CLOSED`), e in `release` il pannello non è
              montato: `ReviewView` al suo posto stampa `REPAIR_BIDDING_NOT_OPEN`.
              Una cifra che conta annuncerebbe un cambiamento che non può
              avvenire. */}
          <span className="text-base text-fg-muted">
            · minimo <Figure value={state.bidMinimum} kind="money" animate={false} />
          </span>
          {/* Il conteggio **non** è una `Figure`: il numero sta dentro
              `freePlayers`, che sceglie il sostantivo sul valore, e spezzarlo per
              avvolgere la cifra rimetterebbe la concordanza fuori dal frammento. */}
          {/* Solo con la lista caricata. `ReviewView` passa una lista vuota
              finché `player.list` non risponde — a ogni ricarica della
              revisione — e quando fallisce: il conto direbbe «0 giocatori
              liberi», che secondo `freePlayers` vorrebbe dire rose ed esclusi
              che coprono la stagione intera. Una stagione con una riparazione
              non ha mai il listone vuoto — la finestra nasce da un resoconto
              che ha dei giocatori — quindi qui una lista vuota vuol dire «non
              ancora caricata»; l'errore lo dice già `playersError`, più sotto. */}
          {players.length > 0 && (
            <span className="text-base text-fg-muted">· {freePlayers(free)}</span>
          )}
          {/*
            I tre campi che il task del bruciato ha messo su ogni `auctionTeam`,
            e questa è la riga che li legge — l'unica dell'applicazione. Senza un
            lettore sarebbero tre campi **obbligatori** su un contratto che
            attraversa ogni rendering dell'asta e che nessuno stampa, cioè la
            trappola del token dichiarato e mai usato applicata a un contratto:
            indistinguibile da tre campi rotti, perché una cifra sbagliata non la
            vede nessuno.

            Non si ricalcolano qui. Sommare i rimborsi di `repair.releasedBy`
            darebbe una seconda risposta alla stessa domanda — e `sunk` non si
            ricava affatto senza la politica della finestra, che questo pannello
            non legge. Vengono dallo stato, come i crediti.

            Per la squadra **scelta**, non per tutte: la banda è alta una riga e
            dieci squadre non ci stanno; e mentre si assegna la domanda è una
            sola — questa squadra, con che soldi sta comprando. La riga della
            squadra non c'è finché la squadra non c'è.

            Anche a zero, tutti e tre. Una squadra che non ha svincolato nessuno
            dice «svincolati 0 · recuperati 0 · bruciati 0», e non tace: un
            gruppo che sparisce si legge come «non lo so», mentre lo zero è la
            risposta; e la banda cambierebbe larghezza a ogni squadra scritta.
            In fase `bidding` una squadra che non ha svincolato arriva qui solo
            se ha già uno slot libero: le rose complete non sono nel selettore.

            `animate={false}` su tutte e due le cifre. In fase `bidding` gli
            svincoli sono chiusi, quindi i tre numeri non cambiano mai mentre
            questa banda è a schermo: quello che cambia è **quale squadra** stai
            guardando, e animare quel salto racconterebbe crediti che salgono
            mentre l'unica cosa successa è che hai scritto un altro nome.

            `svincolati` passa da `Figure` senza `kind`: conta giocatori, quindi
            niente ambra e niente animazione, come la stessa etichetta nella
            schermata degli svincoli. E le tre etichette stanno **prima** delle
            cifre, come nell'intestazione di squadra del resoconto: così nessuna
            parola concorda con un numero, ed è la ragione per cui «bruciati» va
            bene anche quando vale 1.
          */}
          {team !== null && (
            <span className="text-base text-fg-muted">
              · {team.name}: svincolati <Figure value={team.released} /> · recuperati{' '}
              <Figure value={team.refunded} kind="money" animate={false} /> · bruciati{' '}
              <Figure value={team.sunk} kind="money" animate={false} />
            </span>
          )}
        </div>
      )}
      <h2 className="label text-micro text-fg-muted">
        {aggiunta ? 'Aggiungi un acquisto' : 'Assegna'}
      </h2>

      <input
        ref={searchRef}
        value={query}
        aria-label="cerca un giocatore"
        placeholder="Cerca un giocatore"
        className="w-full rounded-md border border-line bg-surface px-2 py-1.5 text-base"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          // `Esc` is not here: §6 scopes it to the whole auction, not to the
          // assignment, so one window listener in the view owns it — and owns
          // the precedence against the history panel, which closes on it too.
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setHighlight(nextSelectable(results, at, e.key === 'ArrowDown' ? 1 : -1, selectable))
            return
          }
          if (e.key === 'Enter') {
            e.preventDefault()
            const player = results[at]
            if (player && selectable(player)) choose(player)
          }
        }}
      />

      {/*
        A broken `player.list` is not "no results". With `retry: false` and
        `staleTime: Infinity` the query never tries again, so the index stays
        empty for good and the search would answer "Prova con meno lettere" to
        every letter — the §7 line for "hai scritto troppo", said on the one
        screen with no time to investigate, while the channel is down.
      */}
      {playersError !== null && <p className="text-sm text-blocking">{playersError}</p>}

      {playersError === null && step === 'player' && query.trim() !== '' && (
        <Results
          results={results}
          matched={matches.length}
          highlight={at}
          owners={owners}
          provenance={provenance}
          onPick={choose}
        />
      )}

      {chosen && (
        <>
          {/* Both halves inline, and no `title`: §15 forbids the native attribute
              "per nient'altro", and T25 took the twenty-five of them out. What an
              ellipsis eats here is the end of the *second* name — the spelled-out
              one, which is the half a reader can reconstruct, while the listone
              name that stays is the one the auctioneer is not shouting. */}
          <p className="truncate pt-1 text-body text-fg">
            {chosen.name}{' '}
            {chosenSpelled !== null && (
              <span className="text-body text-fg-muted">· {chosenSpelled} </span>
            )}
            <span className="label text-micro text-fg-muted">
              {chosen.roleClassic} {chosen.teamCode ?? chosen.teamName}
              {/*
                The abbreviation and its figure in the same breath, which is what
                makes this a *definition* of `qt.` rather than one of the six
                hundred cells §10 refuses to gloss: the label is right here,
                beside the only value it names.

                The popover appears in review and not in the auction, and both
                are §10: this panel is mounted at `/lega/:id/revisione` too,
                where `useDense()` is false. During the auction `Abbr` goes
                quiet by design — the hidden expansion stays.

                `money`, because a quotazione is a price in credits — the
                glossary entry says so in as many words — and the amber is on the
                figure alone, never on the label: §15, "nemmeno una volta".

                `animate={false}`, because this figure never counts. It changes
                only when the *player* under it changes, and a count-up from the
                previous pick's quotazione would be a movement document 2 §2 does
                not list, announcing a change that did not happen.
              */}
              {chosen.qtClassicCurrent !== null && (
                <>
                  {' · '}
                  <Abbr name="qt." />{' '}
                  <Figure value={chosen.qtClassicCurrent} kind="money" animate={false} />
                </>
              )}
            </span>
          </p>
          {chosen.delisted && (
            <p className="text-sm text-fg-muted">{notices.DELISTED()}</p>
          )}
          {/*
            Il confronto 3, nel posto in cui serve: sopra il campo prezzo, che è
            dove si sta per decidere quanto offrire.

            Solo il caso positivo. La riga «nessuno l'ha mai preso» esiste
            (`notices.NEVER_BOUGHT_BEFORE`) e la stampa il dettaglio giocatore,
            che è una schermata ferma: qui comparirebbe sotto la grande
            maggioranza dei nomi — il tetto degli omonimi è il 74,6% del listone,
            la copertura vera degli *acquisti* è molto più bassa — e sarebbe
            rumore su tre ore di battute, senza dire niente su cui agire.
          */}
          {past.length > 0 && (
            <div className="pt-1">
              <span className="label text-micro text-fg-muted">in questa lega</span>
              <PastPrices rows={past} />
            </div>
          )}
          {/*
            The injury notice of §4.8 — "Infortunato · rientro previsto a novembre
            · dato di 2 giorni fa" — belongs here, above the price field, which is
            where that line puts it: "il pannello lo dice lì, prima del campo
            prezzo". It is absent rather than empty, because the live-data layer
            it reads is T19: nothing fills `player_availability` and no channel
            offers it. §7 rules on exactly this state — "dati infortuni non
            disponibili → colonna e avviso assenti, nessun errore" — so nothing
            is missing here, and when T19 lands the notice has its place.
          */}
        </>
      )}

      <div className="flex items-center gap-2 pt-1">
        <label className="label w-16 shrink-0 text-micro text-fg-muted" htmlFor="asta-prezzo">
          prezzo
        </label>
        <input
          id="asta-prezzo"
          ref={priceRef}
          value={price}
          inputMode="numeric"
          disabled={chosen === null}
          /* Il pavimento della coppia, che compare **quando la squadra è
             scelta**: prima di allora non esiste, perché dipende da chi compra.
             Fuori dalla riparazione `bidBounds(minimo, null)` dà il minimo
             dell'annata, che è esattamente quello che c'era scritto prima.
             Nel flusso del §5 — prezzo, poi squadra — il campo è già pieno
             quando la squadra arriva, e il segnaposto lo vede chi compila fuori
             ordine; chi scrive sotto il pavimento legge comunque
             `BELOW_REPURCHASE_FLOOR` in rosso, nel momento in cui conta. Scelta
             dell'utente, 13 settembre 2026. */
          placeholder={String(bounds.floor)}
          /* The one interactive element in the app that is allowed to be amber,
             §9: what is typed here *is* money. So the colour stays and only the
             family changes — `figure-column` rather than `Figure`, because a
             field is not a figure to wrap: its value is a string being edited,
             and it has to stay editable. */
          className="figure-column w-20 rounded-md border border-line bg-surface px-2 py-1 text-right text-base text-money disabled:opacity-40"
          onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (priceValue === null) return
              setStep('team')
            }
          }}
        />
      </div>

      <div className="flex items-center gap-2">
        <label className="label w-16 shrink-0 text-micro text-fg-muted" htmlFor="asta-squadra">
          squadra
        </label>
        <input
          id="asta-squadra"
          ref={teamRef}
          value={teamDraft}
          disabled={chosen === null}
          placeholder="Squadra acquirente"
          className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 text-base disabled:opacity-40"
          onChange={(e) => setTeam(e.target.value)}
          onKeyDown={(e) => {
            /**
             * "`1`–`9` scegli la squadra n-esima", §6.
             *
             * The number is the team's place in the league order — the order the
             * wizard settled by dragging, which is also the turn — and not its
             * place in whatever the field has filtered down to. Over three hours
             * that number becomes muscle memory, and one that moved every time a
             * roster filled up would be worse than none. A team that has
             * completed its roster leaves a hole, which is the truth.
             */
            if (/^[1-9]$/.test(e.key) && !isMod(e) && !e.altKey) {
              const wanted = state.teams[Number(e.key) - 1]
              if (wanted) {
                // Including one whose roster is full: the field then says so.
                // A key that did nothing would look like a key that is broken.
                e.preventDefault()
                setTeam(wanted.name)
                return
              }
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (teamMatches.length === 0) return
              const move = e.key === 'ArrowDown' ? 1 : -1
              /**
               * From an empty field an arrow *writes a name* rather than moving
               * a highlight.
               *
               * Because with the field empty there is no selection to move: the
               * team resolves to nobody by design, so a highlighted row would be
               * showing a choice that the field does not hold and the button
               * would refuse — which is the same disagreement between what is
               * shown and what is meant that the empty field itself caused.
               * Writing the name makes the field the single answer to "who is
               * buying", and every later arrow moves within the matches as usual.
               */
              if (needsTeam) {
                setTeam(teamMatches[move === 1 ? 0 : teamMatches.length - 1].name)
                return
              }
              setTeamHighlight((teamAt + move + teamMatches.length) % teamMatches.length)
              return
            }
            if (e.key === 'Enter') {
              e.preventDefault()
              void submit()
            }
          }}
        />
      </div>

      {step === 'team' && (teamMatches.length > 1 || needsTeam) && (
        <ul className="max-h-24 shrink-0 overflow-auto rounded-md border border-line">
          {teamMatches.map((t, i) => (
            <li key={t.id}>
              <button
                ref={i === teamAt && !needsTeam ? teamRow : undefined}
                type="button"
                className={`flex w-full items-center gap-2 px-2 py-1 text-left text-base ${
                  i === teamAt && !needsTeam ? 'bg-surface-raised' : ''
                }`}
                onClick={() => {
                  setTeam(t.name)
                  teamRef.current?.focus()
                }}
              >
                {/*
                  Not a `Figure`: this digit is the *key you press*, not a
                  quantity — which is why the tenth team onwards shows nothing
                  rather than a dash, there being no key past `9`. It keeps the
                  tabular column so the names line up under it.
                */}
                <span className="figure-column w-4 text-sm text-fg-muted">
                  {t.orderIndex < 9 ? t.orderIndex + 1 : ''}
                </span>
                <span className="min-w-0 flex-1 truncate">{t.name}</span>
                {/*
                  The render prop, because the row is already a button: the
                  default shape's `tabIndex={0}` span would be a second tab stop
                  inside it, the nesting `Abbr` exists to avoid. The trigger is a
                  plain span, so the button keeps the only tab stop and the
                  hidden expansion is read out as part of its name.

                  The amber moved off the word and onto the figure alone, §15 —
                  and the word then takes the `label text-fg-muted` that the
                  other six labels of this panel wear, and that the identical
                  `max` wears in `RosterGrid`. Left to inherit it would come out
                  at the brightness of the team name, louder than the figure it
                  names.

                  The count-up is `Figure`'s default for money, and a purchase
                  never runs it: `restart()` resets the step and unmounts this
                  list, so no mounted row sees its own `maxBid` change that way.
                  Left on rather than switched off because `Ctrl/Cmd+Z` does
                  change it under a standing list — undo absorbs new state and
                  touches neither the step nor the draft — and that is §7's one
                  animated figure.
                */}
                <span className="text-sm">
                  <Abbr name="max">
                    {(label, trigger) => (
                      <span className={`${trigger} label text-micro text-fg-muted`}>{label}</span>
                    )}
                  </Abbr>{' '}
                  <Figure value={t.maxBid} kind="money" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <button
        type="button"
        className="w-full rounded-md border border-line bg-surface-raised px-3 py-2 text-base disabled:opacity-40"
        disabled={blocked}
        onClick={() => void submit()}
      >
        {aggiunta ? 'Aggiungi' : 'Assegna'} <span className="text-fg-muted">⏎</span>
      </button>

      {/*
        One sentence at a time, and the live one first. A violation computed here
        and a refusal that came back from the service are two accounts of the
        same attempt; printed together they would disagree the moment the board
        moved between them, and §1 leaves no room for a paragraph.
      */}
      {violation !== null && chosen !== null && team !== null ? (
        <p className="text-sm text-blocking">
          {violationMessage(violation, team.name, chosen.roleClassic as ClassicRole)}
        </p>
      ) : full !== null ? (
        <p className="text-sm text-blocking">{notices.ROSTER_COMPLETE({ team: full.name })}</p>
      ) : refusal !== null ? (
        <p className="text-sm text-blocking">{refusal}</p>
      ) : (
        // Not `taken`: an empty box is not a refusal, it is the step the reader
        // is standing on. It exists because the field no longer guesses.
        needsTeam && <p className="text-sm text-fg-muted">{notices.PICK_A_TEAM()}</p>
      )}
    </section>
  )
}

/**
 * Keeps the highlighted row inside its scrolling box.
 *
 * The two lists are capped — `max-h-44` fits about six of eight results,
 * `max-h-24` about three teams — and the arrow handlers only move an index.
 * Without this, `↓ ↓ Invio` confirms a row that scrolled past the fold: §5 makes
 * Enter act on the highlighted row, so the flow buys a player the reader cannot
 * see. It is the same failure as a highlight resting on an unselectable row,
 * one layer down.
 *
 * `block: 'nearest'` so a row already visible does not jerk the list, and no
 * `behavior: 'smooth'`: document 2 §2 closes its list of movements with
 * "nient'altro si anima", and a smooth scroll is driven by the same frame loop
 * that stops when the window is occluded.
 */
function useScrollIntoView<T extends HTMLElement>(highlight: number): React.RefObject<T> {
  const ref = useRef<T>(null)
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' })
  }, [highlight])
  return ref
}

/**
 * The next row Enter may land on, skipping the ones somebody already owns.
 *
 * Skipping rather than stopping on them: §7 says an owned player is "non
 * selezionabile", and a highlight that could rest there would make Enter do
 * nothing on a row that looks chosen — the worst possible answer during the one
 * interaction that has to work without being watched. The row still shows who
 * has him and for how much; it just is not a destination.
 *
 * Returns the starting point unchanged when nothing is selectable, so a search
 * whose every hit is already sold leaves the highlight where it was instead of
 * looping.
 */
function nextSelectable(
  results: readonly PlayerRow[],
  from: number,
  step: 1 | -1,
  ok: (p: PlayerRow) => boolean,
): number {
  if (results.length === 0) return 0
  for (let n = 1; n <= results.length; n += 1) {
    const at = (from + step * n + results.length * n) % results.length
    if (ok(results[at])) return at
  }
  return from
}

function Results({
  results,
  matched,
  highlight,
  owners,
  provenance,
  onPick,
}: {
  results: readonly PlayerRow[]
  matched: number
  highlight: number
  owners: Map<number, { team: string; price: number }>
  /** Da dove viene la riga, durante l'asta di riparazione. Vuota fuori. */
  provenance: ReadonlyMap<number, string>
  onPick: (p: PlayerRow) => void
}): JSX.Element {
  const chosenRow = useScrollIntoView<HTMLDivElement>(highlight)

  if (results.length === 0) {
    return <p className="px-1 py-2 text-base text-fg-muted">{notices.NO_SEARCH_RESULTS()}</p>
  }

  return (
    <ul className="max-h-44 shrink-0 overflow-auto rounded-md border border-line">
      {results.map((p, i) => {
        const owner = owners.get(p.id)
        const spelled = spelledOut(p.name, p.fullName)
        return (
          <li key={p.id}>
            <div
              ref={i === highlight ? chosenRow : undefined}
              role="button"
              tabIndex={-1}
              aria-disabled={owner !== undefined}
              className={`flex items-baseline gap-2 px-2 py-1 text-base ${
                i === highlight ? 'bg-surface-raised' : ''
              } ${owner ? 'text-fg-disabled' : ''}`}
              onClick={() => {
                if (!owner) onPick(p)
              }}
            >
              {/*
                The name that matched, next to the name the listone prints.
                Inline and dimmed rather than on a second line: once the FBref
                stage has run almost every row has one, and a second line would
                halve how many fit in the max-h-44 list — the opposite of what
                §4.8 asks of a panel you drive in a few seconds.
              */}
              {/*
                The title carries both halves, and that is the point: measured in
                the running app, `Esposito F.P. · Francesco Pio Esposito` wants
                242px in a 199px cell, so what the ellipsis eats is the end of the
                *second* name. A tooltip repeating only the first would say back
                exactly the half that never gets cut.
              */}
              <span
                className="min-w-0 flex-1 truncate text-fg"
              >
                {p.name}
                {spelled !== null && <span className="pl-1.5 text-fg-muted">· {spelled}</span>}
              </span>
              <span className="label shrink-0 text-micro text-fg-muted">
                {p.roleClassic} {p.teamCode ?? p.teamName}
              </span>
              {/*
                No abbreviation here, and that is the rule rather than an
                omission: these are the cells under the label, and §10 explains a
                sigla only where it is defined. The dash for a missing quotazione
                is `Figure`'s own, so the `??` that used to write it is gone.
              */}
              <Figure
                value={p.qtClassicCurrent}
                kind="money"
                className="w-8 shrink-0 text-right text-sm"
              />
            </div>
            {owner && (
              <p className="px-2 pb-1 text-sm text-blocking">
                {errorMessages.PLAYER_ALREADY_OWNED({ team: owner.team, price: owner.price })}
              </p>
            )}
            {/*
              Sotto la riga e non in linea: la riga è già un nome, un ruolo, una
              squadra e una quotazione, e il §4.8 la vuole leggibile in pochi
              secondi. La stessa forma della riga di `PLAYER_ALREADY_OWNED` qui
              sopra, con il colore che dice la differenza: quella è un rifiuto e
              sta in `text-blocking`, questa è un fatto e sta in `text-fg-muted`.
            */}
            {owner === undefined && provenance.get(p.id) !== undefined && (
              <p className="px-2 pb-1 text-sm text-fg-muted">{provenance.get(p.id)}</p>
            )}
          </li>
        )
      })}
      {matched > results.length && (
        <li className="px-2 py-1 text-sm text-fg-muted">
          {notices.MORE_RESULTS({ n: matched - results.length })}
        </li>
      )}
    </ul>
  )
}
