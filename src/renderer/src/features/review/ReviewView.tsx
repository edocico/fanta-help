import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { call, IpcError } from '@/lib/ipc'
import { isMod, isTypingTarget } from '@/lib/keys'
import Abbr from '@/components/Abbr'
import {
  DataTable,
  DataTableBody,
  DataTableHead,
  DataTableHeadCell,
  DataTableHeadRow,
} from '@/components/DataTable'
import { useAuctionStore } from '@/stores/auction'
import { useLeagueStore } from '@/stores/league'
import { haystack } from '@/features/players/search'
import AssignPanel, { type AssignInput, type RepairContext } from '@/features/auction/AssignPanel'
import { REPAIR_STATUS_LABELS } from '@/features/leagues/labels'
import {
  byPlayerNewestFirst,
  CLASSIC_ROLES,
  inSerieAInRepair,
  normalizeName,
  rosterAnomalies,
  type ClassicRole,
} from '@shared/domain'
import { anomalies, anomalyMessage, errorMessages, notices, purchases } from '@shared/errors'
import type { AuctionState } from '@shared/types'
import Controls, { type Focus } from './Controls'
import Row, { type Line, type Patch } from './Row'

/**
 * Revisione, documento 2 §4.10.
 *
 * «Va progettata con la logica opposta a quella dell'asta: lì contava la
 * velocità, qui conta poter mettere le mani ovunque.» Da cui tutto il resto:
 * niente scorciatoie, niente fuoco che salta da un campo all'altro, ogni cella
 * modificabile con un click, e le anomalie che si vedono tutte insieme senza
 * impedire niente — l'invariante 11.
 *
 * **Una sola scorciatoia, e solo a gennaio.** «Niente scorciatoie» resta la
 * regola della revisione, ma dentro l'asta di riparazione la revisione compra, e
 * lì `Ctrl/Cmd+Z` è la promessa del §6 — l'invariante 35. È l'unico ascoltatore
 * di tastiera che **questo file** registra, legato alla fase `bidding` della
 * finestra: `Ctrl/Cmd+K` e `/` li ascolta `AssignPanel`, montato qui sotto fuori
 * dalla fase degli svincoli, e `?` il riferimento della shell — tutti tasti
 * diversi da Z.
 *
 * Una query sola, come l'asta: `auction.state` porta le rose, i crediti e gli
 * slot, e ogni scrittura risponde con lo stato intero, che va nella cache al
 * posto di invalidarla.
 *
 * **Nessun virtualizzatore.** Qualche centinaio di righe stanno nel DOM senza
 * che nessuno se ne accorga, e la riga fantasma che `@tanstack/react-virtual`
 * mette in cima è già costata tempo altrove. La vista Giocatori ne ha
 * cinquecentoventiquattro e un altro motivo per averlo.
 */

/**
 * Se il bersaglio del tasto è un campo, e quel campo ha del testo dentro.
 *
 * `isTypingTarget` dice solo *che tipo* di elemento è: un `input` appena
 * svuotato lo soddisfa uguale a uno pieno, e qui la differenza è proprio quella
 * che conta (decisione dell'utente, giro 1 del Task 10). Il bersaglio può non
 * essere un campo affatto — `value` non esiste su ogni `EventTarget` — e un
 * bersaglio senza non conta come «campo con testo», non lancia.
 */
function hasTypedText(target: EventTarget | null): boolean {
  if (!isTypingTarget(target) || !(target instanceof HTMLElement)) return false
  return 'value' in target && typeof target.value === 'string' && target.value.length > 0
}

export default function ReviewView(): JSX.Element {
  const params = useParams()
  const id = window.Number(params.id)
  const setActive = useLeagueStore((s) => s.setActiveLeague)

  const state = useQuery({
    queryKey: ['auction.state', id],
    queryFn: () => call('auction.state', { leagueId: id }),
    enabled: Number.isInteger(id),
  })

  useEffect(() => {
    if (Number.isInteger(id)) setActive(id)
  }, [id, setActive])

  if (state.isPending) return <Frame>{null}</Frame>

  if (state.isError) {
    return (
      <Frame>
        <p className="text-base text-blocking">
          {state.error instanceof IpcError ? state.error.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </Frame>
    )
  }

  if (state.data === null) {
    return (
      <Frame>
        <p className="text-base text-fg-muted">{errorMessages.LEAGUE_MISSING()}</p>
      </Frame>
    )
  }

  if (state.data.league.status !== 'review') return <NotYet state={state.data} />

  return <Table state={state.data} />
}

function Frame({ children }: { children: React.ReactNode }): JSX.Element {
  return <div className="flex h-full flex-col p-4">{children}</div>
}

/**
 * La revisione esiste solo fra la chiusura dell'asta e la cristallizzazione.
 *
 * Dice dove si è invece di mostrare una tabella vuota: prima dell'asta non c'è
 * niente da correggere, dopo la cristallizzazione la lega è di sola lettura e la
 * frase è quella dell'invariante 13, la stessa che rifiuterebbe la scrittura.
 */
function NotYet({ state }: { state: AuctionState }): JSX.Element {
  return (
    <Frame>
      <h1 className="pb-1 font-display text-heading font-medium">{state.league.name}</h1>
      <p className="text-base text-fg-muted">revisione</p>
      <p className="max-w-xl pt-2 text-base text-fg-muted">
        {state.league.status === 'closed'
          ? notices.CRYSTALLISED()
          : state.league.status === 'auction'
            ? 'L’asta è ancora aperta. La revisione si apre chiudendola.'
            : 'La revisione arriva dopo l’asta: qui si correggono gli acquisti registrati.'}
      </p>
    </Frame>
  )
}

const TUTTE = 'tutte'
const TUTTI = 'tutti'

function Table({ state }: { state: AuctionState }): JSX.Element {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const openDraft = useAuctionStore((s) => s.open)

  const players = useQuery({
    queryKey: ['player.list', { seasonId: state.league.seasonId }],
    queryFn: () => call('player.list', { seasonId: state.league.seasonId }),
  })

  /**
   * Lo stesso dato dell'asta, e per lo stesso pannello: qui la revisione
   * «Aggiungi un acquisto» è la sola strada per rimettere a posto un prezzo
   * sbagliato, ed è il momento in cui sapere quanto costava l'anno prima serve
   * di più che durante l'asta. La chiave della cache è la stessa, quindi
   * passando dall'asta alla revisione della stessa lega non c'è un secondo
   * viaggio. Il commento in `AuctionView.tsx` porta i numeri misurati.
   */
  const priceHistory = useQuery({
    queryKey: ['series.priceHistory', state.league.id],
    queryFn: () => call('series.priceHistory', { leagueId: state.league.id }),
  })
  const pastPrices = useMemo(
    () => byPlayerNewestFirst(priceHistory.data?.prices ?? []),
    [priceHistory.data],
  )

  /**
   * La finestra di riparazione di quest'annata, in **ogni** fase, per due
   * lettori di questa vista: il tasto qui sotto — gennaio sta comprando? — e la
   * parola dell'intestazione, che a riparazione chiusa dice «riparazione chiusa».
   *
   * Una query e non un campo di `auction.state`: quello porta la finestra solo
   * finché è aperta, e a `done` risponde `null`. La risposta è la stessa riga
   * che la schermata degli svincoli legge, sulla stessa chiave, quindi passando
   * fra le due non c'è un secondo viaggio.
   *
   * Se la finestra si chiude senza che questa chiave venga invalidata, il tasto
   * resta acceso e il servizio rifiuta: è la regola 2 del CLAUDE.md nel verso
   * giusto, e il rifiuto ha già dove essere stampato.
   */
  const repair = useQuery({
    queryKey: ['repair.get', state.league.id],
    queryFn: () => call('repair.get', { leagueId: state.league.id }),
  })
  const bidding = repair.data?.phase === 'bidding'

  /**
   * La finestra di riparazione di quest'annata, tradotta in ciò che il pannello
   * legge.
   *
   * **Si chiama `repairContext` e non `repair` perché `repair` è già preso.** Il
   * task dell'annulla ha messo qui sopra `const repair = useQuery({ queryKey:
   * ['repair.get', …] })`, che è la finestra nuda, in ogni fase, e la leggono il
   * tasto `Ctrl/Cmd+Z` e l'intestazione. Due `const` con lo stesso nome nello
   * stesso scope sono `TS2451` e il compilatore lo direbbe subito — il modo
   * silenzioso di sbagliare è l'altro, cioè rinominare *quella* e lasciare
   * l'ascoltatore a leggere un oggetto che ha sei campi invece dei suoi.
   *
   * Sono due letture della stessa riga che rispondono diverso **per disegno**:
   * `repair.get` la rende in ogni fase, `auction.state.repair` solo finché è
   * aperta — a `done` è `null` (`openRepairWindowOf`), perché a riparazione
   * chiusa l'annata è di nuovo una revisione normale e niente qui deve più
   * restringere. Quindi questo memo è `null` a finestra chiusa, e i rami qui
   * sotto non guardano la fase `done`. La sorgente resta `auction.state` e non
   * la query, e non è una preferenza: `repair.get` risponde la finestra e basta,
   * mentre qui servono anche gli **svincoli con il nome della squadra**, che solo
   * `auction.state` porta (§11 della spec). `closeRepair` invalida tutte e due le
   * chiavi nello stesso gesto.
   *
   * A parte quelle due chiavi, questa è **l'unica conversione, in un solo
   * posto**: se la forma spedita dal main cambia, cambia questo `useMemo` e
   * nient'altro — nessun'altra riga di questa vista o del pannello legge
   * `state.repair`.
   *
   * `inSerieAInRepair` e non due condizioni scritte a mano: l'invariante 29 ha
   * tre lettori — il filtro dei risultati, il conteggio della banda e
   * `requireBuyableInWindow` nel servizio, che è quello che rifiuta davvero — e
   * tre risposte scritte a mano sarebbero tre popolazioni.
   */
  const repairContext = useMemo<RepairContext | null>(() => {
    const open = state.repair
    if (open === null) return null
    const releasedBy = new Map<number, { teamId: number; teamName: string; pricePaid: number }>()
    const outOfSerieA = new Set<number>()
    for (const r of open.releases) {
      releasedBy.set(r.playerId, {
        teamId: r.fantaTeamId,
        teamName: r.teamName,
        pricePaid: r.pricePaid,
      })
      // Primo argomento a `false`, e non `p.delisted`: per uno svincolato il
      // listone non ha voce in capitolo — la conferma vince in tutti e due i
      // versi — e passargli la colonna darebbe la risposta giusta per caso,
      // facendo credere il contrario a chi legge.
      if (!inSerieAInRepair(false, r.reason)) outOfSerieA.add(r.playerId)
    }
    const rows = players.data?.players ?? []
    for (const p of rows) {
      if (releasedBy.has(p.id)) continue
      if (!inSerieAInRepair(p.delisted, null)) outOfSerieA.add(p.id)
    }
    return {
      id: open.id,
      phase: open.phase,
      baseSequence: open.baseSequence,
      releasedBy,
      arrived: new Set(rows.filter((p) => p.arrived).map((p) => p.id)),
      outOfSerieA,
    }
  }, [state.repair, players.data])

  const [refusal, setRefusal] = useState<string | null>(null)
  const [addRefusal, setAddRefusal] = useState<string | null>(null)
  /**
   * Cambia a ogni rifiuto e rimonta il corpo della tabella.
   *
   * Una cella tiene il testo digitato e lo consegna al blur: quando la scrittura
   * viene rifiutata, dall'alto torna il valore di prima, React non vede niente
   * da cambiare, e il campo resta a mostrare la cifra che il messaggio d'errore
   * ha appena respinto. Il rimontaggio è il modo più corto per farlo tornare
   * d'accordo con il database.
   */
  const [refusalToken, setRefusalToken] = useState(0)

  const [team, setTeam] = useState<number | typeof TUTTE>(TUTTE)
  const [role, setRole] = useState<ClassicRole | typeof TUTTI>(TUTTI)
  const [query, setQuery] = useState('')

  // Butta via una bozza digitata per l'asta di un'altra lega, come fa la vista
  // d'asta: il pannello qui sotto legge lo stesso store.
  useEffect(() => openDraft(state.league.id), [openDraft, state.league.id])

  /**
   * L'indice della ricerca «Sostituisci il giocatore» di ogni riga, filtrato
   * come quello del pannello (`buyable` in `AssignPanel.tsx`): dentro una
   * riparazione chi non è più in Serie A non compare, perché il servizio lo
   * rifiuterebbe (`requireBuyableInWindow`) e offrirlo qui vorrebbe dire
   * proporre ciò che poi si respinge. Fuori da una riparazione, e a finestra
   * `done`, `repairContext` è `null` e l'indice è il listone intero.
   */
  const index = useMemo(() => {
    const rows = players.data?.players ?? []
    return haystack(
      repairContext === null ? rows : rows.filter((p) => !repairContext.outOfSerieA.has(p.id)),
    )
  }, [players.data, repairContext])

  /**
   * «Tabella unica di tutti gli acquisti»: le rose delle squadre, riaperte in
   * una lista sola e rimesse nell'ordine in cui sono state registrate. È
   * l'ordine della serata, ed è quello con cui si va a cercare l'errore — «il
   * terzo o quarto giocatore, quando ancora non avevamo il ritmo».
   */
  const lines = useMemo<Line[]>(
    () =>
      state.teams
        .flatMap((t) => t.roster.map((r) => ({ ...r, teamId: t.id })))
        .sort((a, b) => a.sequence - b.sequence),
    [state.teams],
  )

  const shown = useMemo(() => {
    const needle = normalizeName(query)
    return lines.filter(
      (l) =>
        (team === TUTTE || l.teamId === team) &&
        (role === TUTTI || l.slotRole === role) &&
        (needle === '' || normalizeName(l.name).includes(needle)),
    )
  }, [lines, team, role, query])

  /**
   * Chi ha già chi, costruita una volta per tutte le righe.
   *
   * La stessa mappa che il pannello d'asta ricava da `state.teams`: ogni
   * scrittura risponde con la board intera, quindi il dato è già qui e non serve
   * chiederlo al main. Duecento righe che se la costruissero da sole sarebbero
   * duecento passate sulle rose a ogni battuta.
   */
  const owners = useMemo(() => {
    const map = new Map<number, { team: string; price: number }>()
    for (const t of state.teams) {
      for (const bought of t.roster) map.set(bought.playerId, { team: t.name, price: bought.price })
    }
    return map
  }, [state.teams])

  /**
   * Le anomalie in fila, squadra per squadra.
   *
   * Una lista sola per due lettori: il conteggio dell'intestazione e la conferma
   * della cristallizzazione, che secondo il §4.10 «chiede conferma elencandole».
   * Il pannello a destra le raggruppa per conto suo — lì servono i gruppi, qui
   * l'elenco — ma la funzione che le calcola è la stessa, e un secondo conteggio
   * scritto a parte è il modo in cui l'intestazione direbbe quattro e la
   * conferma ne elencherebbe tre.
   */
  const anomalyLines = useMemo(
    () =>
      state.teams.flatMap((t) =>
        rosterAnomalies(
          { credits: t.credits, filled: t.filled, slots: state.slots },
          state.bidMinimum,
        ).map((a) => `${t.name} · ${anomalyMessage(a)}`),
      ),
    [state.teams, state.slots, state.bidMinimum],
  )
  const anomalyCount = anomalyLines.length

  const absorb = useCallback(
    (next: AuctionState): void => {
      queryClient.setQueryData(['auction.state', state.league.id], next)
      void queryClient.invalidateQueries({ queryKey: ['league.list'] })
      void queryClient.invalidateQueries({ queryKey: ['auction.history', state.league.id] })
    },
    [queryClient, state.league.id],
  )

  async function update(purchaseId: number, patch: Patch): Promise<void> {
    setRefusal(null)
    try {
      absorb(await call('purchase.update', { leagueId: state.league.id, purchaseId, ...patch }))
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setRefusalToken((n) => n + 1)
    }
  }

  async function remove(purchaseId: number): Promise<void> {
    setRefusal(null)
    try {
      absorb(await call('purchase.delete', { leagueId: state.league.id, purchaseId }))
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setRefusalToken((n) => n + 1)
    }
  }

  async function add(input: AssignInput): Promise<boolean> {
    setAddRefusal(null)
    try {
      absorb(await call('auction.assign', { leagueId: state.league.id, ...input }))
      return true
    } catch (e) {
      setAddRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      return false
    }
  }

  /**
   * `Ctrl/Cmd+Z` in revisione, e solo mentre gennaio compra. Invariante 35.
   *
   * La stessa chiamata dell'asta, con la stessa promessa del §6 — «in qualsiasi
   * momento» — e un confine in più che il servizio fa rispettare da solo: toglie
   * l'ultimo acquisto **nato dentro la finestra**, e quando non ce n'è nessuno
   * lo dice invece di mangiarsi l'ultima riga di agosto.
   */
  const undo = useCallback(async (): Promise<void> => {
    setRefusal(null)
    try {
      absorb(await call('auction.undo', { leagueId: state.league.id }))
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setRefusalToken((n) => n + 1)
    }
  }, [absorb, state.league.id])

  /**
   * L'unico ascoltatore di tastiera che questo file registra; `Ctrl/Cmd+K` e
   * `/` li ascolta `AssignPanel`, montato qui sotto fuori dalla fase degli
   * svincoli, e `?` il riferimento della shell — tutti tasti diversi da Z.
   *
   * **La guardia è sul contenuto del campo, non sul tipo di campo.** Quando il
   * fuoco è in un campo che contiene del testo, il tasto non tocca gli
   * acquisti: resta l'annulla del testo del browser, perché toglierlo di sotto
   * a chi sta scrivendo sarebbe peggio del tasto che tace. Quando il campo è
   * vuoto — il caso per cui l'annulla degli acquisti serve davvero: dopo un
   * acquisto il pannello rimette il fuoco nella ricerca, appena svuotata — il
   * tasto funziona come su qualunque altro punto dello schermo.
   *
   * Registrato solo in fase `bidding`. Durante gli svincoli non c'è né questo
   * listener né `AssignPanel`, che in quella fase non è montato: `Ctrl/Cmd+K` e
   * `/` in revisione tacciono finché non si compra, e resta `?` della shell.
   */
  useEffect(() => {
    if (!bidding) return
    function onKey(e: KeyboardEvent): void {
      if (!isMod(e) || e.key.toLowerCase() !== 'z') return
      if (hasTypedText(e.target)) return
      e.preventDefault()
      void undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [bidding, undo])

  /**
   * «Se ci sono anomalie il bottone chiede conferma elencandole, ma non le
   * impone. Chi gioca sa se una rosa da 24 è un errore o un accordo tra
   * amici.» §4.10.
   *
   * Quindi la conferma compare **solo** quando c'è qualcosa da elencare: senza
   * anomalie non c'è niente da mostrare, e una domanda a vuoto sarebbe la
   * finestra di conferma che il §1 non vuole. E cristallizzare non è
   * irreversibile: «Riapri per modifiche» esiste, e la versione precedente
   * resta.
   */
  const [confirming, setConfirming] = useState(false)

  /**
   * La conferma è aperta **e** c'è ancora qualcosa da confermare.
   *
   * Una derivata e non uno stato, perché la tabella resta modificabile mentre la
   * striscia è aperta — non è una modale, il §1 non le vuole — e correggere
   * l'ultima anomalia da lì lasciava la conferma a chiedere ragione di niente:
   * «nessuna anomalia aperte:» sopra un elenco vuoto. Con la derivata quello
   * stato non è rappresentabile.
   */
  const asking = confirming && anomalyCount > 0

  async function crystallise(): Promise<void> {
    if (anomalyCount > 0 && !asking) {
      setConfirming(true)
      return
    }
    setRefusal(null)
    try {
      const made = await call('snapshot.create', { leagueId: state.league.id })
      await queryClient.invalidateQueries()
      navigate(`/lega/${state.league.id}/resoconto`)
      return void made
    } catch (e) {
      setConfirming(false)
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    }
  }

  // La conferma del gesto 9 è aperta.
  const [closing, setClosing] = useState(false)

  /**
   * Il gesto 9: la finestra passa a `done` e l'annata torna una revisione
   * normale — «adesso si correggono i prezzi di prima e si sistemano le sviste,
   * che la risposta 9 aveva rimandato».
   *
   * Sei chiavi, nominate, invece di un `invalidateQueries()` nudo: quello rifarebbe
   * anche `player.list` e `series.priceHistory` per una risposta che non è
   * cambiata. `crystallise` qui sopra lo fa perché **naviga via**; questa vista
   * resta dov'è.
   *
   * `auction.state` porta la finestra, la severità e il minimo, e li cambia tutti
   * e tre; `repair.get` lo leggono l'intestazione e il tasto di questa vista, e il
   * resoconto; `repair.board` è da dove la schermata degli svincoli prende la fase
   * — senza, direbbe ancora «Gli svincoli sono chiusi: adesso si compra.»;
   * `league.list` e `league.get` portano la fase della riparazione, che la Home,
   * Impostazioni → Dati e la scheda dell'annata stampano, e `league.list` dà anche
   * lo stato su cui la schermata degli svincoli sceglie la frase a riparazione
   * chiusa; `auction.history` perché `repair.close` scrive una riga di registro —
   * oggi nessuna schermata raggiungibile da una revisione la mostra, e la chiave
   * c'è per la stessa ragione per cui c'è in `absorb`. La cache è
   * `staleTime: Infinity`: una chiave dimenticata qui resta vecchia finché
   * qualcos'altro non la tocca.
   */
  async function closeRepair(windowId: number): Promise<void> {
    setRefusal(null)
    setClosing(false)
    try {
      await call('repair.close', { windowId })
      void queryClient.invalidateQueries({ queryKey: ['auction.state', state.league.id] })
      void queryClient.invalidateQueries({ queryKey: ['repair.get', state.league.id] })
      void queryClient.invalidateQueries({ queryKey: ['repair.board', windowId] })
      void queryClient.invalidateQueries({ queryKey: ['league.list'] })
      void queryClient.invalidateQueries({ queryKey: ['league.get', state.league.id] })
      void queryClient.invalidateQueries({ queryKey: ['auction.history', state.league.id] })
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    }
  }

  function focus(f: Focus): void {
    setTeam(f.teamId)
    setRole(f.role ?? TUTTI)
    setQuery('')
  }

  /**
   * Cosa dice il menu `⋯` di una riga, e se prezzo e squadra si toccano.
   *
   * Le frasi vengono da `errors.ts` e sono quelle che il servizio rifiuta:
   * l'interfaccia spegne per cortesia e il servizio rivalida, ma le parole
   * devono essere quelle.
   *
   * Finché la finestra è aperta nessuna riga si toglie (`editablePhase`,
   * invariante 25), quindi il menu porta sempre la frase di
   * `PURCHASE_LOCKED_BY_REPAIR` al posto di «Togli l’acquisto», e la frase nomina
   * da sé la strada che resta: in `release` si svincola, in `bidding` si corregge
   * un acquisto nato nella finestra — e l'ultimo si toglie con `Ctrl/Cmd+Z`, che è
   * l'invariante 35 e non passa da qui.
   *
   * Si correggono solo gli acquisti nati dentro la finestra: sulla sequenza e non
   * sul tempo, come l'invariante 35, perché `sequence` è l'ordine di registrazione
   * dell'annata e un orario direbbe la stessa cosa solo finché nessuno importa una
   * sessione. In `release` ogni riga è di prima, e il menu dice anche perché i
   * campi sono spenti; in `bidding` no, perché la frase della cancellazione dice
   * già che gli altri si correggono a riparazione chiusa — due frasi con la stessa
   * promessa, una sotto l'altra, erano la ripetizione che l'utente ha tolto il 13
   * settembre 2026.
   */
  function rowLock(sequence: number): { frozen: boolean; menuWhy: readonly string[] } {
    if (repairContext === null) return { frozen: false, menuWhy: [] }
    const deleteWhy = errorMessages.PURCHASE_LOCKED_BY_REPAIR({ phase: repairContext.phase })
    const frozen = sequence <= repairContext.baseSequence
    return {
      frozen,
      menuWhy:
        frozen && repairContext.phase === 'release'
          ? [errorMessages.PURCHASE_FROM_BEFORE_REPAIR(), deleteWhy]
          : [deleteWhy],
    }
  }

  return (
    <div className="flex h-screen min-h-0 flex-col">
      <header className="flex items-baseline gap-3 border-b border-line px-4 py-2">
        <h1 className="min-w-0 truncate font-display text-heading font-medium">
          {state.league.name}
        </h1>
        {/* Fuori dall'h1, e senza il `·`. Dentro era una coda muta in fondo a un
            titolo — a 13px passava, a 24px è la «parola sola evidenziata» che il
            §4 vieta, letta al rovescio. E il `·` il §4 lo ammette nella barra di
            stato «per unire al massimo tre fatti dello stesso tipo»: il nome
            della vista non è dello stesso tipo dei due conteggi qui accanto. */}
        {/* `repair.data` e non `repairContext`: a finestra `done` il contesto è
            null, e la parola sarebbe tornata «revisione» proprio a riparazione
            chiusa. */}
        <span className="shrink-0 text-base text-fg-muted">
          {repair.data ? REPAIR_STATUS_LABELS[repair.data.phase] : 'revisione'}
        </span>
        <span className="ml-auto shrink-0 text-base text-fg-muted">
          {purchases(lines.length)} · {anomalies(anomalyCount)}
        </span>
      </header>

      <div className="flex min-h-0 flex-1">
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
            <select
              className="rounded-md border border-line bg-surface-panel px-2 py-1 text-base"
              value={team}
              onChange={(e) =>
                setTeam(e.target.value === TUTTE ? TUTTE : window.Number(e.target.value))
              }
            >
              <option value={TUTTE}>Tutte le squadre</option>
              {state.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>

            <select
              className="rounded-md border border-line bg-surface-panel px-2 py-1 text-base"
              value={role}
              onChange={(e) => setRole(e.target.value as ClassicRole | typeof TUTTI)}
            >
              <option value={TUTTI}>Tutti i ruoli</option>
              {CLASSIC_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            <input
              className="min-w-0 flex-1 rounded-md border border-line bg-surface-panel px-2 py-1 text-base"
              placeholder="Cerca un giocatore fra gli acquisti"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {refusal !== null && (
            <p className="border-b border-line px-4 py-1.5 text-base text-blocking">{refusal}</p>
          )}

          <div className="min-h-0 flex-1 overflow-auto">
            {lines.length === 0 ? (
              <p className="px-4 py-4 text-base text-fg-muted">
                Nessun acquisto registrato. Aggiungine uno qui sotto.
              </p>
            ) : (
              <DataTable>
                {/*
                  `w-full` sulla sola colonna del giocatore: in una tabella
                  automatica è così che una colonna si prende tutto lo spazio che
                  le altre non usano, e il nome è la colonna che conta.
                  Misurato nell'app in esecuzione, alla finestra come si apriva
                  allora — 900×620, che T24 ha portato a 1440×900 con un minimo
                  di 1100, quindi al nome tocca oggi almeno altrettanto e la
                  misura resta il caso peggiore — con la barra laterale
                  dell'applicazione e il pannello
                  controlli già tolti: la sezione della tabella è 468px, le altre
                  cinque colonne ne occupano 295 (26 + 40 + 120 + 72 + 37) e al
                  nome ne restano 172. La versione precedente, con `px-3` ovunque
                  e nessun `w-full`, gliene dava 96 — meno che alla colonna del
                  ruolo più quella del prezzo insieme — e nessuna rilettura del
                  codice se n'era accorta.

                  `ruo` come nella vista Giocatori: un troncamento minuscolo,
                  non un acronimo. `squadra` per esteso perché quella colonna è
                  larga per il selettore comunque, e abbreviare non le farebbe
                  guadagnare un pixel.

                  Quelle misure sono di prima del §10: l'intestazione le aveva
                  prese con `label` senza taglia, cioè ai 16px del browser, e
                  ora `DataTableHeadCell` la porta agli 11 che il documento
                  chiede. Ne muove due sole, però, e i numeri sopra dicono
                  quali: `squadra` la tiene il `min-w-[6.5rem]` del selettore
                  (104 + 16 di padding = 120), `prezzo` il `w-14` del campo
                  (56 + 16 = 72) e l'ultima il bottone `⋯` sotto un'intestazione
                  vuota (21 + 16 = 37) — tre larghezze che l'intestazione non
                  ha mai deciso. Restano `#`, che si stringe, e `ruo`, che va
                  nell'altro verso: la cella porta ora un badge da 18px al
                  posto di una lettera. Niente di questo è stato rimisurato:
                  il numero vero si prende con `getBoundingClientRect()`
                  nell'app in esecuzione.

                  `#` e `ruo` sono due delle diciassette voci del glossario e
                  qui sono *definite*, che è l'unico posto dove il §10 vuole
                  che si spieghino. `giocatore`, `squadra` e `prezzo` no: una
                  parola per esteso non ha niente da espandere.
                */}
                <DataTableHead>
                  <DataTableHeadRow>
                    <DataTableHeadCell numeric>
                      <Abbr name="#" />
                    </DataTableHeadCell>
                    <DataTableHeadCell className="w-full">giocatore</DataTableHeadCell>
                    <DataTableHeadCell>
                      <Abbr name="ruo" />
                    </DataTableHeadCell>
                    <DataTableHeadCell>squadra</DataTableHeadCell>
                    <DataTableHeadCell numeric>prezzo</DataTableHeadCell>
                    <DataTableHeadCell />
                  </DataTableHeadRow>
                </DataTableHead>
                <DataTableBody key={refusalToken}>
                  {/* `position` e non `index`: la riga ha già una prop con quel
                      nome — l'indice della ricerca — e la zebra del §10 vuole
                      l'indice logico della riga, che è questo. */}
                  {shown.map((line, position) => (
                    <Row
                      key={line.purchaseId}
                      line={line}
                      position={position}
                      teams={state.teams}
                      index={index}
                      owners={owners}
                      onUpdate={(patch) => void update(line.purchaseId, patch)}
                      onDelete={() => void remove(line.purchaseId)}
                      {...rowLock(line.sequence)}
                    />
                  ))}
                </DataTableBody>
              </DataTable>
            )}

            {lines.length > 0 && shown.length === 0 && (
              <p className="px-4 py-4 text-base text-fg-muted">
                Nessun acquisto con questi filtri. Togline uno per allargare la ricerca.
              </p>
            )}
          </div>

          {/* «+ Aggiungi un acquisto in fondo, per le righe dimenticate durante
              l'asta. Stesso flusso di inserimento della schermata d'asta, senza
              fretta.» §4.10. Alla lettera: è quel pannello, non una sua copia —
              e da questa fase è anche l'asta di riparazione, che è la ragione
              per cui il pannello ha imparato a leggere una finestra.

              In fase `release` non c'è: l'invariante 25 rifiuta ogni acquisto
              finché gli svincoli sono aperti, e tre Invio che finiscono in un
              rifiuto sono la definizione di un bottone morto. La frase è quella
              che il servizio risponderebbe — `REPAIR_BIDDING_NOT_OPEN` — e non
              una scritta a mano: spegnere per cortesia non autorizza a dire la
              stessa cosa con altre parole. Dove si chiudono gli svincoli lo dice
              la voce «Riparazione» della barra laterale, che in quella fase c'è. */}
          <div className="border-t border-line">
            {repairContext !== null && repairContext.phase === 'release' ? (
              <p className="px-4 py-3 text-base text-fg-muted">
                {errorMessages.REPAIR_BIDDING_NOT_OPEN()}
              </p>
            ) : (
              <AssignPanel
                state={state}
                players={players.data?.players ?? []}
                playersError={players.isError ? errorMessages.IPC_UNAVAILABLE() : null}
                pastPrices={pastPrices}
                refusal={addRefusal}
                focusToken={0}
                onEdit={() => setAddRefusal(null)}
                onAssign={add}
                repair={repairContext}
              />
            )}
          </div>

          {/* Il piede del disegno del §4.10, sotto «Aggiungi un acquisto». */}
          <div className="border-t border-line px-4 py-2">
            {asking && (
              <div className="pb-2">
                <p className="pb-1 text-base text-fg-muted">
                  {notices.ANOMALIES_OPEN({ n: anomalyCount })}
                </p>
                <ul className="max-h-24 overflow-y-auto text-base text-fg-muted">
                  {anomalyLines.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
            {closing && <p className="pb-2 text-base text-fg-muted">{notices.CLOSING_REPAIR()}</p>}
            <div className="flex items-center gap-3">
              {asking && (
                // «Annulla» e non «Torna a sistemarle»: con una sola anomalia il
                // clitico plurale mente, ed è l'etichetta che la conferma di
                // chiusura asta usa già per il suo secondo bottone.
                <button
                  className="rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg"
                  onClick={() => setConfirming(false)}
                >
                  Annulla
                </button>
              )}
              {/*
                Il gesto 9, e la sua conferma in due clic invece di una modale:
                il §1 le vieta, e il precedente è «Chiudi gli svincoli», che
                chiede sempre conferma per la stessa ragione: le fasi vanno solo
                avanti (invariante 23). Un clic solo vorrebbe dire che una mano
                storta chiude l'asta di gennaio mentre qualcuno sta ancora
                chiamando.

                Solo in `bidding`: in `release` il passo che tocca è un altro —
                «Chiudi gli svincoli», che vive nella schermata degli svincoli —
                e in `done` non c'è più niente da chiudere.
              */}
              {repairContext !== null &&
                repairContext.phase === 'bidding' &&
                (closing ? (
                  <>
                    <button
                      className="whitespace-nowrap rounded-md border border-line px-3 py-1 text-base"
                      onClick={() => void closeRepair(repairContext.id)}
                    >
                      Chiudi
                    </button>
                    <button
                      className="whitespace-nowrap rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg"
                      onClick={() => setClosing(false)}
                    >
                      Annulla
                    </button>
                  </>
                ) : (
                  <button
                    className="whitespace-nowrap rounded-md border border-line bg-surface-raised px-4 py-1.5 text-base"
                    onClick={() => setClosing(true)}
                  >
                    Chiudi la riparazione
                  </button>
                ))}
              <button
                className="mx-auto whitespace-nowrap rounded-md border border-line bg-surface-raised px-4 py-1.5 text-base disabled:opacity-40"
                disabled={repairContext !== null}
                onClick={() => void crystallise()}
              >
                {asking ? 'Cristallizza lo stesso' : 'Cristallizza il resoconto'}
              </button>
              {/* La frase accanto al bottone spento, presa da `errors.ts`: è
                  quella che il servizio rifiuterebbe, quindi spegnere il bottone
                  non nasconde niente — dice la stessa cosa prima. In `bidding` il
                  gesto che la scioglie è «Chiudi la riparazione», qui accanto; in
                  `release` ne manca uno in più, «Chiudi gli svincoli», che vive
                  nella schermata della riparazione. */}
              {repairContext !== null && (
                <p className="text-sm text-fg-muted">{errorMessages.REPAIR_NOT_CLOSED()}</p>
              )}
            </div>
          </div>
        </section>

        <Controls state={state} onFocus={focus} />
      </div>
    </div>
  )
}
