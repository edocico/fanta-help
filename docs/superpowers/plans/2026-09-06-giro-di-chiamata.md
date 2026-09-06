# Il giro di chiamata — piano di implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un pannello nella schermata d'asta che dice fra quante chiamate tocca
alla tua squadra, nel reparto in corso e in quelli successivi, ricalcolato a ogni
acquisto.

**Architecture:** Una funzione pura in `src/shared/domain.ts` deduce il giro
dallo stato che il renderer già riceve — l'ordine fisso `order_index`, gli slot
della lega e gli acquisti con il loro `sequence` — e un pannello sovrapposto lo
disegna. Nessun canale IPC nuovo, nessuna colonna nuova, nessuna riga toccata nel
servizio d'asta.

**Tech Stack:** TypeScript, React 18, Tailwind v4, Vitest. Nessuna dipendenza
nuova.

**Spec:** `docs/superpowers/specs/2026-09-06-giro-di-chiamata-design.md`

## Global Constraints

- **Lingua.** Identificatori e codice in inglese. Testi rivolti all'utente in
  italiano. I commenti seguono il file: `domain.ts` li ha in inglese,
  `errors.ts` in italiano — non cambiare la convenzione locale di un file.
- **Il database vive solo nel main.** Niente Drizzle, niente `better-sqlite3`,
  niente `electron` in nulla di ciò che questo piano tocca.
- **Ogni tipo è definito una volta sola in `src/shared`.** `shared` non importa
  mai da `main` o `renderer`, e non dipende né da Node né dal DOM.
- **Il guardrail dei test.** I test girano su Node. Se un test avesse bisogno di
  `better-sqlite3`, `electron` o `src/main/db/`, la logica sta nel posto
  sbagliato.
- **Copy che conta.** Ogni frase con un numero deve sapere contare fino a **uno**
  e a **zero**. `1 chiamata`, non `1 chiamate`. `fra 0 chiamate` non si scrive
  mai.
- **Niente ambra.** L'ambra è riservata al denaro. Le chiamate non sono denaro.
- **Minuscolo** per i nomi dei reparti (già la forma di `ROLE_LABELS`), sentence
  case per il titolo del pannello.
- **`~` mai, «circa» solo dove la stima c'è**: sui reparti futuri sì, sul reparto
  in corso no.
- **Il pannello vale solo per il formato `call`** e **non compare in modo
  proiezione**.
- **L'ordine dei reparti è fisso**: `P → D → C → A`. Non configurabile.
- **Comandi**: `npm test` (tutti), `npm test -- <file>` (uno), `npm run
  typecheck`, `npm run lint`.
- **Commit**: soggetto in prosa italiana che spiega il perché, niente prefissi
  `feat:`/`fix:`. In fondo `Co-Authored-By: Claude Opus 5 (1M context)
  <noreply@anthropic.com>`; se serve un trailer `Release:` va **adiacente** a
  quella riga, senza riga vuota in mezzo.

---

## Struttura dei file

| File | Responsabilità |
|---|---|
| `src/shared/domain.ts` (modifica, in fondo, dopo `boardGrid`) | I tipi `CallRoundTeam`, `CallRoundPurchase`, `CallRoundRole`, `CallRound` e la funzione pura `callRound`. Tutta l'aritmetica del giro, e nient'altro |
| `src/shared/domain.test.ts` (modifica) | I fissati a dodici squadre e le prove del giro, comprese le due proprietà del §5 |
| `src/shared/errors.ts` (modifica, accanto a `credits`) | `calls(n)`, il frammento «1 chiamata / N chiamate» |
| `src/shared/errors.test.ts` o prova usa-e-getta | I tre rami di `calls` |
| `src/renderer/src/features/auction/CallOrder.tsx` (nuovo) | Il pannello. Riceve `AuctionState` e disegna; non calcola niente da sé oltre alla resa |
| `src/renderer/src/features/auction/AuctionView.tsx` (modifica) | Apertura e chiusura del pannello, `Ctrl/Cmd+G`, esclusione mutua con la Cronologia, i due divieti (proiezione, formato `draft`) |
| `docs/02-flussi-e-schermate.md` (modifica) | §4.8, §6, §9 |
| `.claude.local.md` (modifica) | Le due note d'ambiente invecchiate |

---

### Task 1: `callRound` — dedurre il reparto in corso e chi chiama

**Files:**
- Modify: `src/shared/domain.ts` (in fondo, dopo `boardGrid`)
- Test: `src/shared/domain.test.ts` (in fondo)

**Interfaces:**
- Consumes: `CLASSIC_ROLES`, `ClassicRole` da `domain.ts` (righe 17-18).
- Produces: i tipi `CallRoundTeam`, `CallRoundPurchase`, `CallRound` e la
  funzione `callRound(input: { teams, slots, purchases }): CallRound`. In questo
  task `roles` è un array vuoto: lo riempie il Task 2.

- [ ] **Step 1: Scrivi il test che fallisce**

In fondo a `src/shared/domain.test.ts`, aggiungi `callRound` agli import da
`./domain` e poi:

```ts
describe('il giro di chiamata, la deduzione', () => {
  /**
   * Dodici squadre come la lega «Prova del giro» del database di sviluppo, e
   * come le simulazioni del §5 della spec. L'indice è anche l'ordine di
   * chiamata: `t(0)` chiama per prima.
   */
  const teams = (mine = 6) =>
    Array.from({ length: 12 }, (_, i) => ({ id: i + 100, orderIndex: i, isMine: i === mine }))

  /** Un acquisto: chi ha comprato, di che ruolo, in che posizione della sequenza. */
  const buy = (teamIdx: number, role: ClassicRole, sequence: number) => ({
    teamId: teamIdx + 100,
    role,
    sequence,
  })

  it('senza acquisti il giro è ai portieri e chiama la prima dell’ordine', () => {
    const r = callRound({ teams: teams(), slots: DEFAULT_SLOTS, purchases: [] })
    expect(r.current?.role).toBe('P')
    expect(r.current?.caller).toBe(100)
    expect(r.current?.out).toEqual([])
    expect(r.current?.queue).toHaveLength(12)
    expect(r.mineId).toBe(106)
  })

  /**
   * Il caso che separa questo modello da quello sbagliato, e l'unico che lo fa.
   * Tre chiamate, tutte e tre vinte dalla squadra 5. Il puntatore avanza
   * sull'ORDINE — 0, 1, 2 hanno chiamato — quindi ora tocca alla 3. Un'
   * implementazione che facesse avanzare il turno sul compratore direbbe 6.
   */
  it('il puntatore segue l’ordine, non chi ha comprato', () => {
    const r = callRound({
      teams: teams(),
      slots: DEFAULT_SLOTS,
      purchases: [buy(5, 'P', 1), buy(5, 'P', 2), buy(5, 'P', 3)],
    })
    expect(r.current?.caller).toBe(103)
  })

  it('chi ha chiuso il reparto esce dal giro e viene saltato', () => {
    // La squadra 1 ha già i suoi 3 portieri; le chiamate fatte sono 4.
    const r = callRound({
      teams: teams(),
      slots: DEFAULT_SLOTS,
      purchases: [buy(1, 'P', 1), buy(1, 'P', 2), buy(1, 'P', 3), buy(0, 'P', 4)],
    })
    // Hanno chiamato 0, 1, 2, 3 → tocca alla 4. La 1 è fuori.
    expect(r.current?.caller).toBe(104)
    expect(r.current?.out).toEqual([101])
    expect(r.current?.queue).not.toContain(101)
    expect(r.current?.queue).toHaveLength(11)
  })

  it('la coda comincia da chi chiama e prosegue nell’ordine, avvolgendosi', () => {
    const r = callRound({
      teams: teams(),
      slots: DEFAULT_SLOTS,
      purchases: [buy(0, 'P', 1), buy(1, 'P', 2), buy(2, 'P', 3)],
    })
    expect(r.current?.caller).toBe(103)
    expect(r.current?.queue.slice(0, 3)).toEqual([103, 104, 105])
    expect(r.current?.queue.at(-1)).toBe(102)
  })
})
```

- [ ] **Step 2: Esegui il test e verifica che fallisca**

Comando: `npm test -- src/shared/domain.test.ts`

Atteso: **FALLISCE**. Il messaggio sarà un errore di importazione su
`callRound`, non un'asserzione. Guarda anche il **totale** dei test: se scende
invece di mostrare fallimenti, il file non compila e stai leggendo la cosa
sbagliata.

- [ ] **Step 3: Scrivi l'implementazione minima**

In fondo a `src/shared/domain.ts`:

```ts
/* ------------------------------------------------------ the call round */

/** One team, as the round reads it: an identity and a place in the order. */
export type CallRoundTeam = {
  id: number
  orderIndex: number
  isMine: boolean
}

/**
 * One purchase. `teamId` is the **buyer**, which in a call auction is very often
 * not the team that called: whoever calls opens the bidding, and anybody still
 * in the round can outbid them. The pointer never moves onto this id.
 */
export type CallRoundPurchase = {
  teamId: number
  role: ClassicRole
  sequence: number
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

  let startAt = 0
  let lastCaller: number | null = null
  let current: CallRound['current'] = null

  for (const role of CLASSIC_ROLES) {
    const cap = input.slots[role]
    // A reparto with no slots has no calls at all. Without this guard the
    // pointer would look forever for somebody to give the call to.
    if (cap === 0) continue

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

  return { current, roles: [], mineId }
}
```

Aggiungi anche il tipo `CallRoundRole`, che il Task 2 riempie ma che serve già
qui perché `CallRound` lo nomina:

```ts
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
  /** The same count, measured from this reparto's first call. */
  mineFromStart: number | null
}
```

- [ ] **Step 4: Esegui i test e verifica che passino**

Comando: `npm test -- src/shared/domain.test.ts`

Atteso: **PASSA**, e il totale dei test è **cresciuto** di 4 rispetto a prima.

Poi: `npm run typecheck` — deve passare.

- [ ] **Step 5: Commit**

```bash
git add src/shared/domain.ts src/shared/domain.test.ts
```

```bash
git commit -m "$(cat <<'MSG'
Il giro di chiamata non esisteva come cosa che il codice sa dire

stepTurn avanza di un posto lungo order_index e si avvolge su tutte le
squadre, senza sapere cosa sia un reparto. La regola vera e' che il giro
si svolge reparto per reparto e chi ha riempito quel reparto ne esce.

callRound la deduce, e tiene separate le due cose che rendono la
funzione corretta: il puntatore cammina sull'ordine fissato prima
dell'asta, l'acquisto accredita il compratore. In un'asta a chiamata chi
chiama e chi vince sono quasi sempre due squadre diverse, e far avanzare
il puntatore sul compratore darebbe numeri deterministici e sbagliati.
Il test che lo distingue e' l'unico che serve: tre chiamate vinte tutte
dalla stessa squadra.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
MSG
)"
```

---

### Task 2: `callRound` — i numeri, e la sola ipotesi

**Files:**
- Modify: `src/shared/domain.ts` (dentro `callRound`)
- Test: `src/shared/domain.test.ts`

**Interfaces:**
- Consumes: tutto il Task 1.
- Produces: `CallRound['roles']` riempito con quattro voci in ordine `P, D, C, A`,
  ciascuna `CallRoundRole`.

- [ ] **Step 1: Scrivi il test che fallisce**

```ts
describe('il giro di chiamata, i numeri', () => {
  const teams = (mine = 6) =>
    Array.from({ length: 12 }, (_, i) => ({ id: i + 100, orderIndex: i, isMine: i === mine }))
  const buy = (teamIdx: number, role: ClassicRole, sequence: number) => ({
    teamId: teamIdx + 100,
    role,
    sequence,
  })
  const of = (r: ReturnType<typeof callRound>, role: ClassicRole) =>
    r.roles.find((x) => x.role === role)!

  it('le chiamate che restano in un reparto sono i suoi slot liberi', () => {
    const r = callRound({ teams: teams(), slots: DEFAULT_SLOTS, purchases: [] })
    // 12 squadre × 3 portieri, × 8 difensori, × 8 centrocampisti, × 6 attaccanti.
    expect(of(r, 'P').callsLeft).toBe(36)
    expect(of(r, 'D').callsLeft).toBe(96)
    expect(of(r, 'C').callsLeft).toBe(96)
    expect(of(r, 'A').callsLeft).toBe(72)
  })

  it('un reparto comincia quando finiscono le chiamate di quelli prima', () => {
    const r = callRound({ teams: teams(), slots: DEFAULT_SLOTS, purchases: [] })
    expect(of(r, 'P').startsIn).toBe(0)
    expect(of(r, 'D').startsIn).toBe(36)
    expect(of(r, 'C').startsIn).toBe(36 + 96)
    expect(of(r, 'A').startsIn).toBe(36 + 96 + 96)
  })

  it('nel reparto in corso conta da zero, e zero vuol dire tocca a te', () => {
    // Sei chiamate fatte: hanno chiamato 0..5, tocca alla 6, che sono io.
    const r = callRound({
      teams: teams(6),
      slots: DEFAULT_SLOTS,
      purchases: [0, 1, 2, 3, 4, 5].map((i) => buy(i, 'P', i + 1)),
    })
    expect(r.current?.caller).toBe(106)
    expect(of(r, 'P').mineIn).toBe(0)
  })

  it('conta solo le squadre ancora nel giro, non tutte quelle davanti', () => {
    /**
     * Sei chiamate, tutte vinte da due sole squadre: la 3 si riempie alla
     * terza, la 4 alla sesta. I chiamanti sono quindi 0, 1, 2, poi **4** —
     * perché la 3 è uscita subito dopo aver vinto la sua terza — poi 5 e 6.
     * Il turno va alla 7, non alla 6: contare «sei chiamate quindi hanno
     * chiamato 0..5» è proprio l'errore che questo test esiste per prendere.
     */
    const r = callRound({
      teams: teams(8),
      slots: DEFAULT_SLOTS,
      purchases: [
        buy(3, 'P', 1), buy(3, 'P', 2), buy(3, 'P', 3),
        buy(4, 'P', 4), buy(4, 'P', 5), buy(4, 'P', 6),
      ],
    })
    expect(r.current?.caller).toBe(107)
    expect(r.current?.out).toEqual([103, 104])
    // Io sono la 8, e davanti a me resta solo la 7: la 3 e la 4 sono fuori.
    expect(of(r, 'P').mineIn).toBe(1)
  })

  it('se hai chiuso il reparto in corso non hai un numero, ma i successivi sì', () => {
    const r = callRound({
      teams: teams(2),
      slots: DEFAULT_SLOTS,
      purchases: [buy(2, 'P', 1), buy(2, 'P', 2), buy(2, 'P', 3)],
    })
    expect(of(r, 'P').mineIn).toBeNull()
    expect(of(r, 'D').mineIn).not.toBeNull()
  })

  it('senza una squadra mia non c’è nessun numero mio', () => {
    const noMine = Array.from({ length: 12 }, (_, i) => ({
      id: i + 100,
      orderIndex: i,
      isMine: false,
    }))
    const r = callRound({ teams: noMine, slots: DEFAULT_SLOTS, purchases: [] })
    expect(r.mineId).toBeNull()
    for (const role of CLASSIC_ROLES) expect(of(r, role).mineIn).toBeNull()
  })

  it('un reparto senza slot si salta e non consuma nessuna chiamata', () => {
    // Legale: league_slot ha solo CHECK(slots >= 0), nessun tetto e nessun
    // pavimento oltre lo zero. Senza la guardia il puntatore girerebbe a vuoto.
    const r = callRound({
      teams: teams(),
      slots: { P: 0, D: 8, C: 8, A: 6 },
      purchases: [],
    })
    expect(r.current?.role).toBe('D')
    expect(of(r, 'P').callsLeft).toBe(0)
    expect(of(r, 'D').startsIn).toBe(0)
  })

  it('una squadra sola chiama sempre lei e il giro finisce', () => {
    const one = [{ id: 100, orderIndex: 0, isMine: true }]
    const r = callRound({ teams: one, slots: DEFAULT_SLOTS, purchases: [] })
    expect(r.current?.caller).toBe(100)
    expect(r.current?.queue).toEqual([100])
    expect(of(r, 'P').callsLeft).toBe(3)
    expect(of(r, 'P').mineIn).toBe(0)
  })

  /**
   * Le due proprietà del §5, provate come proprietà e non a campione.
   */
  it('la somma delle chiamate di un reparto è la somma dei suoi slot liberi', () => {
    const purchases = [
      buy(0, 'P', 1), buy(1, 'P', 2), buy(2, 'A', 3), buy(3, 'P', 4),
    ]
    const r = callRound({ teams: teams(), slots: DEFAULT_SLOTS, purchases })
    // 36 portieri meno i 3 comprati; gli attaccanti 72 meno 1, anche se
    // quell'acquisto è avvenuto fuori dall'ordine dei reparti.
    expect(of(r, 'P').callsLeft).toBe(33)
    expect(of(r, 'A').callsLeft).toBe(71)
  })

  it('una squadra che si riempie prima di te accorcia la tua attesa', () => {
    /**
     * La proprietà del §5 — «non arriva mai in ritardo» — nella sua forma
     * concreta, con due valori esatti invece di una disuguaglianza con del
     * gioco dentro, che passerebbe anche contro un'implementazione rotta.
     *
     * Quattro chiamate in tutte e due i casi. Nel primo nessuno si riempie: i
     * chiamanti sono 0, 1, 2, 3 e tocca alla 4, quindi davanti a me — la 6 —
     * restano la 4 e la 5.
     */
    const intatto = callRound({
      teams: teams(6),
      slots: DEFAULT_SLOTS,
      purchases: [buy(0, 'P', 1), buy(1, 'P', 2), buy(2, 'P', 3), buy(3, 'P', 4)],
    })
    expect(intatto.current?.caller).toBe(104)
    expect(of(intatto, 'P').mineIn).toBe(2)

    // Le stesse quattro chiamate, ma le prime tre vinte dalla squadra 4, che
    // alla terza si riempie ed esce. I chiamanti sono 0, 1, 2, 3 e il turno
    // salta la 4: tocca alla 5, e davanti a me non resta più nessuno.
    const conUnaFuori = callRound({
      teams: teams(6),
      slots: DEFAULT_SLOTS,
      purchases: [buy(4, 'P', 1), buy(4, 'P', 2), buy(4, 'P', 3), buy(0, 'P', 4)],
    })
    expect(conUnaFuori.current?.caller).toBe(105)
    expect(of(conUnaFuori, 'P').mineIn).toBe(1)
  })

  it('il reparto dopo comincia dalla squadra successiva all’ultima che ha chiamato', () => {
    /**
     * I portieri chiusi con un giro pulito: tre giri completi in cui ogni
     * squadra chiama e compra il proprio. L'ultima a chiamare è la dodicesima
     * dell'ordine, quindi i difensori li apre la **prima**.
     *
     * È il test che distingue `(lastCaller + 1) % n` da `lastCaller % n`, che
     * senza di lui darebbe la dodicesima e sopravvivrebbe a tutto il resto.
     */
    const purchases = [0, 1, 2].flatMap((giro) =>
      Array.from({ length: 12 }, (_, i) => buy(i, 'P', giro * 12 + i + 1)),
    )
    const r = callRound({ teams: teams(), slots: DEFAULT_SLOTS, purchases })
    expect(r.current?.role).toBe('D')
    expect(r.current?.caller).toBe(100)
    expect(of(r, 'P').state).toBe('closed')
    expect(of(r, 'P').callsLeft).toBe(0)
    expect(of(r, 'D').startsIn).toBe(0)
  })

  it('a rose complete non c’è più nessun giro', () => {
    // Dodici squadre per venticinque slot: trecento acquisti, e l'asta è
    // finita. Il pannello deve poterlo dire invece di mostrare una coda vuota.
    let seq = 0
    const purchases = CLASSIC_ROLES.flatMap((role) =>
      Array.from({ length: DEFAULT_SLOTS[role] }, () =>
        Array.from({ length: 12 }, (_, i) => buy(i, role, ++seq)),
      ).flat(),
    )
    expect(purchases).toHaveLength(300)

    const r = callRound({ teams: teams(), slots: DEFAULT_SLOTS, purchases })
    expect(r.current).toBeNull()
    for (const role of CLASSIC_ROLES) {
      expect(of(r, role).state).toBe('closed')
      expect(of(r, role).callsLeft).toBe(0)
      expect(of(r, role).mineIn).toBeNull()
    }
  })

  it('distingue «hai chiuso» da «hai chiuso senza mai chiamare»', () => {
    /**
     * Due frasi diverse per due situazioni diverse, e la differenza non si
     * vede nei numeri: in tutt'e due i casi il reparto è chiuso per me e
     * `mineIn` è `null`. Il §5 misura il secondo caso allo 0,3% dei reparti di
     * portieri — raro, e reale.
     */

    // Sono la prima dell'ordine e vinco i miei tre portieri: la prima chiamata
    // l'ho fatta io, quindi la parola l'ho avuta.
    const chiamando = callRound({
      teams: teams(0),
      slots: DEFAULT_SLOTS,
      purchases: [buy(0, 'P', 1), buy(0, 'P', 2), buy(0, 'P', 3)],
    })
    expect(chiamando.current?.mineCalled).toBe(true)

    // Sono la decima, e i miei tre portieri li vinco sulle chiamate delle
    // prime tre squadre: il mio turno non è mai arrivato.
    const senzaChiamare = callRound({
      teams: teams(9),
      slots: DEFAULT_SLOTS,
      purchases: [buy(9, 'P', 1), buy(9, 'P', 2), buy(9, 'P', 3)],
    })
    expect(senzaChiamare.current?.mineCalled).toBe(false)
    expect(of(senzaChiamare, 'P').mineIn).toBeNull()
  })
})
```

- [ ] **Step 2: Esegui il test e verifica che fallisca**

Comando: `npm test -- src/shared/domain.test.ts`

Atteso: **FALLISCE** su `of(...)` che è `undefined`, perché `roles` è ancora un
array vuoto.

- [ ] **Step 3: Scrivi l'implementazione**

Dentro `callRound`, dopo il ciclo che deduce `current` e prima del `return`,
sostituisci `roles: []` con quanto segue. Serve anche `filled`, i conteggi finali
per ruolo, da calcolare subito dopo `byRole`:

```ts
  const filled = order.map(
    () => ({ P: 0, D: 0, C: 0, A: 0 }) as Record<ClassicRole, number>,
  )
  for (const role of CLASSIC_ROLES) {
    for (const p of byRole[role]) filled[at.get(p.teamId)!][role] += 1
  }
```

E in fondo, prima del `return`:

```ts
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
    const remaining = order.map((_, i) => Math.max(0, cap - filled[i][role]))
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
```

- [ ] **Step 4: Esegui i test e verifica che passino**

Comando: `npm test -- src/shared/domain.test.ts`

Atteso: **PASSA**, totale cresciuto di 10.

Poi `npm run typecheck` e `npm run lint`.

- [ ] **Step 5: Commit**

```bash
git add src/shared/domain.ts src/shared/domain.test.ts
```

```bash
git commit -m "$(cat <<'MSG'
Un numero del giro e' esatto, uno e' un massimo, uno e' una stima

Le chiamate che restano in un reparto sono la somma dei suoi slot
liberi, e il regolamento si blocca all'apertura dell'asta: quel numero
non cambiera' mai. Quando comincia un reparto successivo e' la stessa
somma sui reparti che lo precedono, quindi altrettanto esatto.

Il terzo -- a che chiamata tocca a te in un reparto futuro -- ha bisogno
di sapere chi chiudera' quello prima, che non e' noto. Serve un'ipotesi,
e ne basta una: ogni squadra chiama tante volte quanti slot le mancano.
E' neutra e come totale torna esatta. Applicata anche al reparto in
corso, tutti i numeri escono da un modello solo invece che da tre che
possono contraddirsi.

I conteggi contano da zero e non come ordinali, perche' zero e null sono
due risposte diverse -- tocca a te adesso, contro non tocca a te -- e un
ordinale le renderebbe indistinguibili.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
MSG
)"
```

---

### Task 3: `calls(n)`, il frammento che sa contare fino a uno

**Files:**
- Modify: `src/shared/errors.ts` (subito dopo `credits`, riga 39)
- Test: file usa-e-getta `src/shared/calls.test.ts`, poi cancellato

**Interfaces:**
- Produces: `export function calls(n: number): string`.

Perché in `errors.ts` e non nel componente: è dove stanno già `credits` e
`teamsWithFreeSlots`, ed è la famiglia di frasi che il `CLAUDE.md` dice essere
già uscita sbagliata tre volte. `errors.ts` importa `./domain` senza estensione,
quindi non si esegue con `node`: si prova con Vitest.

- [ ] **Step 1: Scrivi il test che fallisce**

In `src/shared/domain.test.ts`, e non in un file nuovo: `errors.ts` non ha una
suite propria, non ci sono test d'interfaccia in v1, e questo è l'unico posto
dove i tre casi resteranno eseguiti. Aggiungi `calls` all'import già presente da
`./errors`, poi in fondo al file:

```ts
describe('il frammento delle chiamate', () => {
  it('al singolare non dice «1 chiamate»', () => {
    expect(calls(1)).toBe('1 chiamata')
  })
  it('a zero resta al plurale', () => {
    expect(calls(0)).toBe('0 chiamate')
  })
  it('al plurale conta', () => {
    expect(calls(27)).toBe('27 chiamate')
  })
})
```

- [ ] **Step 2: Esegui il test e verifica che fallisca**

Comando: `npm test -- src/shared/domain.test.ts`

Atteso: **FALLISCE** su `calls` non esportato da `./errors`. Guarda il
**totale**: se cala invece di mostrare fallimenti, il file non compila.

- [ ] **Step 3: Scrivi l'implementazione**

In `src/shared/errors.ts`, subito dopo `credits`:

```ts
/**
 * «1 chiamata» / «N chiamate».
 *
 * Qui accanto a `credits` per la stessa ragione: conta, e questa è la famiglia
 * di frasi che il CLAUDE.md dice già uscita sbagliata tre volte. Lo zero c'è
 * perché il pannello del giro lo incontra davvero — un reparto appena chiuso ha
 * zero chiamate da fare — mentre «fra 0 chiamate» non si scrive mai: quello lo
 * decide chi compone la frase, e diventa «chiama ora».
 */
export function calls(n: number): string {
  return n === 1 ? '1 chiamata' : `${n} chiamate`
}
```

- [ ] **Step 4: Esegui i test e verifica che passino**

Comando: `npm test -- src/shared/domain.test.ts`

Atteso: **PASSA**, e il totale è cresciuto di **3**.

Poi rompi la guardia apposta, che è la regola del progetto: cambia il ramo in
`return n === 0 ? '1 chiamata' : …` e rilancia. Se i test restano verdi, il
ramo del singolare non è protetto e il test non c'è. Rimetti la riga.

- [ ] **Step 5: Commit**

```bash
git add src/shared/errors.ts src/shared/domain.test.ts
```

```bash
git commit -m "$(cat <<'MSG'
Il pannello del giro conta, e chi conta deve arrivare fino a uno

«1 chiamate» e' la stessa frase che il CLAUDE.md dice gia' uscita
sbagliata tre volte, e questo pannello ne stampa una per reparto piu'
una per squadra. Il frammento sta accanto a credits e
teamsWithFreeSlots, non nel componente, perche' e' li' che vive questa
famiglia.

Lo zero e' previsto: un reparto appena chiuso ha zero chiamate da fare.
«fra 0 chiamate» invece non si scrive mai, e non lo decide questo
frammento ma chi compone la frase, dove diventa «chiama ora».

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
MSG
)"
```

---

### Task 4: il pannello `CallOrder.tsx`

**Files:**
- Create: `src/renderer/src/features/auction/CallOrder.tsx`
- Test: nessuno. Il progetto non fa test d'interfaccia in v1 (`CLAUDE.md`,
  sezione Test). La verifica è il typecheck, il lint e la prova nell'app del
  Task 7.

**Interfaces:**
- Consumes: `callRound`, `CallRound`, `ROLE_LABELS` da `@shared/domain`;
  `calls` da `@shared/errors`; `AuctionState` da `@shared/types`.
- Produces: `export default function CallOrder({ state, onClose }): JSX.Element`.

- [ ] **Step 1: Scrivi il componente**

```tsx
import { callRound, ROLE_LABELS, type CallRoundRole } from '@shared/domain'
import { calls } from '@shared/errors'
import type { AuctionState } from '@shared/types'

/**
 * `Ctrl/Cmd+G`, «il giro»: fra quante chiamate tocca alla tua squadra.
 *
 * Sovrapposto a destra come la Cronologia e per la stessa ragione scritta lì:
 * al minimo della finestra, 1100, il binario più il pannello di assegnazione
 * più questo lascerebbero alle rose 356px. Sovrapporlo non costa niente e non
 * rallenta l'assegnazione, che è l'unica cosa che il §1 rifiuta di rallentare.
 *
 * Non calcola: chiama `callRound` e dispone. Tutta l'aritmetica sta in
 * `domain.ts`, dove i test la raggiungono.
 */
export default function CallOrder({
  state,
  onClose,
}: {
  state: AuctionState
  onClose: () => void
}): JSX.Element {
  const round = callRound({
    teams: state.teams.map((t) => ({
      id: t.id,
      orderIndex: t.orderIndex,
      isMine: t.isMine,
    })),
    slots: state.slots,
    purchases: state.teams.flatMap((t) =>
      t.roster.map((r) => ({ teamId: t.id, role: r.slotRole, sequence: r.sequence })),
    ),
  })

  const name = (id: number): string =>
    state.teams.find((t) => t.id === id)?.name ?? 'squadra sconosciuta'

  /**
   * La squadra segnata a mano con la freccia ▸ della barra. Quando è un'altra
   * da quella che il giro deduce, il pannello lo dice — una riga, e solo
   * allora. Nasconderlo lascerebbe due turni diversi sullo stesso schermo
   * senza che nessuno lo dichiari.
   */
  const marked =
    state.currentTurnTeamId !== null && round.current !== null &&
    state.currentTurnTeamId !== round.current.caller
      ? state.teams.find((t) => t.id === state.currentTurnTeamId) ?? null
      : null

  return (
    <aside className="flex w-96 max-w-full shrink-0 flex-col border-l border-line bg-surface-panel">
      <header className="flex items-center justify-between border-b border-line px-3 py-2">
        <h2 className="label text-micro text-fg-muted">Il giro</h2>
        <button className="label text-micro text-fg-muted hover:text-fg" onClick={onClose}>
          Chiudi ⎋
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-auto">
        {round.current === null ? (
          <p className="p-3 text-base text-fg-muted">
            Tutti i reparti sono chiusi: non resta nessuna chiamata.
          </p>
        ) : (
          <>
            {marked !== null && (
              <p className="border-b border-line px-3 py-2 text-sm text-fg-muted">
                La freccia segna {marked.name}. Secondo il giro chiama{' '}
                {name(round.current.caller)}.
              </p>
            )}

            {round.roles.map((r) => (
              <RoleRow
                key={r.role}
                row={r}
                current={round.current}
                mineId={round.mineId}
                name={name}
              />
            ))}
          </>
        )}
      </div>

      <footer className="border-t border-line px-3 py-2 text-sm text-fg-muted">
        Le stime dei reparti futuri cambiano quando cambia chi chiude quello prima.
      </footer>
    </aside>
  )
}

function RoleRow({
  row,
  current,
  mineId,
  name,
}: {
  row: CallRoundRole
  current: NonNullable<ReturnType<typeof callRound>['current']>
  mineId: number | null
  name: (id: number) => string
}): JSX.Element {
  const label = ROLE_LABELS[row.role]

  if (row.state === 'closed') {
    return (
      <section className="flex items-baseline justify-between border-b border-line px-3 py-2 text-base text-fg-muted">
        <span>{label}</span>
        <span className="text-sm">chiuso</span>
      </section>
    )
  }

  if (row.state === 'future') {
    return (
      <section className="border-b border-line px-3 py-2 text-base">
        <p>{label}</p>
        <p className="text-sm text-fg-muted">comincia fra {calls(row.startsIn)}</p>
        <p className="text-sm text-fg-muted">
          {row.mineFromStart === null
            ? 'i tuoi slot sono già pieni'
            : `tocca a te circa alla ${row.mineFromStart + 1}ª`}
        </p>
      </section>
    )
  }

  return (
    <section className="border-b border-line px-3 py-2">
      <p className="flex items-baseline justify-between text-base">
        <span>{label}</span>
        <span className="text-sm text-fg-muted">{calls(row.callsLeft)}</span>
      </p>

      <ul className="mt-2">
        {current.queue.map((id, i) => (
          <li
            key={id}
            className={`flex items-baseline justify-between py-0.5 text-base ${
              id === mineId ? 'font-medium' : ''
            }`}
          >
            <span className="min-w-0 truncate">
              {i === 0 ? '▸ ' : '  '}
              {name(id)}
            </span>
            <span className="shrink-0 pl-2 text-sm text-fg-muted">
              {i === 0 ? 'chiama ora' : id === mineId ? `fra ${calls(i)}` : ''}
            </span>
          </li>
        ))}
      </ul>

      {/* Il ramo che si scopre solo contando: 0,3% dei reparti di portieri
          nella simulazione del §5. Riempi i tuoi slot vincendo le chiamate
          altrui e il tuo turno non arriva mai — che non è «hai già chiuso»,
          perché la parola non l'hai mai avuta. */}
      {mineId !== null && !current.queue.includes(mineId) && (
        <p className="mt-2 text-sm text-fg-muted">
          {current.mineCalled
            ? `Hai chiuso i ${ROLE_LABELS[row.role]}.`
            : `Hai chiuso i ${ROLE_LABELS[row.role]} senza mai chiamare.`}
        </p>
      )}

      {current.out.length > 0 && (
        <>
          <p className="mt-3 text-sm text-fg-muted">fuori dal giro</p>
          <ul>
            {current.out.map((id) => (
              <li key={id} className="flex items-baseline justify-between py-0.5 text-base text-fg-muted">
                <span className="min-w-0 truncate">{name(id)}</span>
                <span className="shrink-0 pl-2 text-sm">reparto pieno</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
```

- [ ] **Step 2: Verifica che compili**

Comando: `npm run typecheck`

Atteso: **PASSA**. Se `JSX.Element` non risolve, guarda come lo importa
`History.tsx`, che è il vicino da cui questo pannello è copiato.

- [ ] **Step 3: Verifica il lint e la palette**

Comando: `npm run lint`

Poi, a mano, il hook della palette — che legge le **righe aggiunte**, non il
file, quindi il payload va costruito:

```bash
jq -n --arg f "src/renderer/src/features/auction/CallOrder.tsx" --arg c "$(cat src/renderer/src/features/auction/CallOrder.tsx)" '{tool_input:{file_path:$f, content:$c}}' > /tmp/payload.json
```

```bash
bash .claude/hooks/palette.sh < /tmp/payload.json
```

Atteso: **silenzio**. Se parla dell'ambra, hai messo un colore del denaro su un
numero di chiamate.

- [ ] **Step 4: Commit**

```bash
git add src/renderer/src/features/auction/CallOrder.tsx
```

```bash
git commit -m "$(cat <<'MSG'
Il giro adesso si vede: chi chiama, chi e' uscito, e quando tocca a te

Un pannello sovrapposto a destra come la Cronologia, per la stessa
ragione gia' scritta li': al minimo della finestra il binario piu' il
pannello di assegnazione piu' questo lascerebbero alle rose 356px.

Non calcola niente: chiama callRound e dispone. Il reparto in corso
porta il numero senza «circa», perche' li' non e' una stima; i futuri
con, perche' li' lo e'. La dichiarazione sta su una riga sempre
visibile e non in un tooltip: Abbr va muto durante l'asta via
useDense(), quindi una spiegazione appesa al mouse non esisterebbe
proprio nella schermata dove serve.

C'e' anche il ramo che si trova solo contando: chiudere un reparto senza
mai chiamare, vincendo le chiamate altrui. Raro -- 0,3% dei reparti di
portieri nella simulazione -- e diverso da «hai gia' chiuso», perche' la
parola non l'hai mai avuta.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
MSG
)"
```

---

### Task 5: l'innesto in `AuctionView`

**Files:**
- Modify: `src/renderer/src/features/auction/AuctionView.tsx`

**Interfaces:**
- Consumes: `CallOrder` dal Task 4.
- Produces: niente per i task successivi.

Quattro cose, e nessuna tocca il servizio: uno stato `roundOpen`, la scorciatoia
`Ctrl/Cmd+G`, l'esclusione mutua con la Cronologia, e i due divieti — fuori
proiezione, e solo formato `call`.

- [ ] **Step 1: Aggiungi lo stato e l'import**

Accanto a `const [historyOpen, setHistoryOpen] = useState(false)` (circa riga
184):

```tsx
  const [roundOpen, setRoundOpen] = useState(false)
```

E in cima, accanto a `import History from './History'`:

```tsx
import CallOrder from './CallOrder'
```

- [ ] **Step 2: Rendi i due pannelli mutuamente esclusivi**

Sono lo stesso spazio. Ovunque si apre uno, si chiude l'altro. Nel gestore
`Escape`, prima del ramo della cronologia:

```tsx
      if (e.key === 'Escape') {
        if (roundOpen) {
          setRoundOpen(false)
          return
        }
        if (historyOpen) {
          setHistoryOpen(false)
          return
        }
```

E nel ramo `h`, aggiungi la chiusura dell'altro:

```tsx
      if (key === 'h') {
        e.preventDefault()
        if (projected) leaveProjection()
        setRoundOpen(false)
        setHistoryOpen((open) => !open)
      }
```

- [ ] **Step 3: Aggiungi `Ctrl/Cmd+G`**

Nello stesso `useEffect`, dopo il ramo `h`:

```tsx
      /**
       * `Ctrl/Cmd+G`, «giro». Libera: le tredici scorciatoie del documento 2 §6
       * non usano la G, e nessun listener del renderer la ascoltava.
       *
       * Come la cronologia, porta fuori dalla proiezione invece di aprirsi
       * sopra la board: «fra quante chiamate tocca a te» è tuo, e il
       * televisore è del tavolo.
       *
       * E nel formato `draft` non fa niente, perché lì il turno avanza da solo
       * dopo ogni assegnazione e il campo scritto è già affidabile: dedurlo
       * darebbe una seconda risposta alla stessa domanda.
       */
      if (key === 'g' && state.league.auctionFormat === 'call') {
        e.preventDefault()
        if (projected) leaveProjection()
        setHistoryOpen(false)
        setRoundOpen((open) => !open)
      }
```

E aggiungi `state.league.auctionFormat` alle dipendenze dell'effetto:

```tsx
  }, [undo, historyOpen, roundOpen, projected, leaveProjection, toggleProjection, state.league.auctionFormat])
```

- [ ] **Step 4: Monta il pannello**

Accanto al blocco `{historyOpen && (…)}` (circa riga 431), **dentro** lo stesso
contenitore `relative`:

```tsx
        {roundOpen && !projected && (
          <div className="absolute inset-y-0 right-0 z-20 flex max-w-full">
            <CallOrder state={state} onClose={() => setRoundOpen(false)} />
          </div>
        )}
```

Il `!projected` non è ridondante con la scorciatoia: la proiezione si accende
anche dal bottone della barra, e senza questa guardia il pannello resterebbe
aperto sopra la board ingrandita.

- [ ] **Step 5: Aggiungi il bottone nella barra**

`TopBar` prende una prop nuova. Nella firma, accanto a `onHistory`:

```tsx
  onRound,
```

```tsx
  onRound: () => void
```

Nel montaggio di `TopBar` (circa riga 355), accanto a `onHistory`:

```tsx
        onRound={() => {
          setHistoryOpen(false)
          setRoundOpen((o) => !o)
        }}
```

E nella barra, accanto al bottone «Cronologia» — che è già dentro un ramo
`{!projected && …}` — il bottone nuovo, dentro lo stesso ramo e con il divieto
del formato:

```tsx
            {state.league.auctionFormat === 'call' && (
              <button className="label text-micro text-fg-muted hover:text-fg" onClick={onRound}>
                Giro
              </button>
            )}
```

- [ ] **Step 6: Verifica**

```bash
npm run typecheck
```

```bash
npm run lint
```

```bash
npm test
```

Atteso: tutti e tre passano, e il totale dei test è quello dei task precedenti —
questo task non ne aggiunge.

- [ ] **Step 7: Commit**

```bash
git add src/renderer/src/features/auction/AuctionView.tsx
```

```bash
git commit -m "$(cat <<'MSG'
Il pannello del giro si apre con Ctrl/Cmd+G, e chiude la Cronologia

Sono lo stesso spazio -- entrambi sovrapposti a destra, 384px -- quindi
aprirne uno chiude l'altro, e Esc ne chiude uno per volta con una
precedenza esplicita invece di lasciarli litigare.

La G era libera in tutti e due i sensi: non compare fra le tredici
scorciatoie del documento 2 §6 e nessun listener del renderer la
ascoltava. Verificato prima di prenderla.

Due divieti. Fuori dalla proiezione, che serve al tavolo mentre «fra
quante chiamate tocca a te» e' tuo -- e la guardia sta sul montaggio e
non solo sulla scorciatoia, perche' la proiezione si accende anche dal
bottone. E fuori dal formato draft, dove il turno avanza da solo e il
campo scritto e' gia' affidabile: dedurlo darebbe una seconda risposta
alla stessa domanda.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
MSG
)"
```

---

### Task 6: `/muta` — provare che le guardie scattino

**Files:** nessuna modifica prevista. Se una mutazione sopravvive, la modifica
esce da qui.

Il `CLAUDE.md` lo impone: una guardia che non scatta è indistinguibile da un
dato sempre pulito.

- [ ] **Step 1: Esegui `/muta` su `domain.ts`**

Invoca la skill `muta` sul file `src/shared/domain.ts`, limitandola alle righe
di `callRound`.

- [ ] **Step 2: Leggi il risultato con i cinque modi in cui mente**

Per ogni mutazione **SOPRAVVISSUTA**, decidi quale dei casi è:

1. **Il totale dei test è calato** invece di mostrare fallimenti → il file non
   compila, la prova non è stata eseguita. Non è una guardia inerte.
2. **La guardia è irraggiungibile per costruzione** → il rimedio non è un test
   più contorto, è togliere la riga. Candidata: `Math.max(0, cap - filled[...])`
   in `remaining`, che è non negativo se `ROLE_SLOTS_FULL` ha fatto il suo
   lavoro. Se sopravvive, o si toglie o si scrive il test con un dato che il
   servizio non produrrebbe mai — e allora va detto perché lo si tollera.
3. **Il caso non esiste nei dati** → la mutazione fallisce come deve e la prova
   sembra riuscita. Guarda in particolare `if (cap === 0) continue`: esiste una
   lega con zero slot in un ruolo?
4. **La sostituzione ha colpito l'occorrenza sbagliata** — `perl -0pi` senza
   `/g` prende la prima, che in questa repo è quasi sempre in un commento.
   Conta con `grep -c` prima di crederci.
5. **Il test confronta due uscite della stessa funzione** → non fissa niente.
   Nessuno di quelli scritti qui lo fa, ma controlla.

- [ ] **Step 3: Punti che devono morire**

Queste mutazioni **devono** far fallire un test. Se sopravvivono, manca una
prova e va scritta:

| Mutazione | Test che deve cadere |
|---|---|
| `done[at.get(p.teamId)!] += 1` → `done[pointer] += 1` | «il puntatore segue l'ordine, non chi ha comprato» |
| `nextAfter` con `k <= n` → `k < n` | «una squadra sola chiama sempre lei» |
| `(lastCaller + 1) % n` → `lastCaller % n` | «il reparto dopo comincia dalla squadra successiva all'ultima che ha chiamato» |
| `if (cap === 0) continue` tolto | «un reparto senza slot si salta» (in un ciclo infinito, quindi mettici un timeout) |
| `mineIn: sim.mineAt` → `mineIn: sim.mineAt ?? 0` | «se hai chiuso il reparto in corso non hai un numero» |

- [ ] **Step 4: Commit di quello che è cambiato**

Se `/muta` non ha trovato niente da correggere, **non c'è commit**: passa al
Task 7 e riportalo.

Se hai aggiunto test o tolto righe morte, il soggetto del commit nomina la cosa
trovata e il corpo dice quale mutazione è sopravvissuta e cosa la uccide adesso.
Il soggetto qui sotto è un esempio della forma, non un testo da copiare: se hai
trovato un'altra cosa, scrivi quella.

```bash
git add src/shared/domain.ts src/shared/domain.test.ts
```

```bash
git commit -m "$(cat <<'MSG'
Il Math.max(0, ...) del giro non serviva a niente

/muta lo ha lasciato sopravvivere, e la ragione non era un test
mancante: ROLE_SLOTS_FULL impedisce che una squadra superi i propri
slot, quindi la sottrazione non puo' essere negativa e la guardia era
irraggiungibile per costruzione. Il rimedio non e' un test piu'
contorto, e' togliere la riga.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
MSG
)"
```

---

### Task 7: guardarlo nell'app

**Files:** nessuna modifica prevista.

La lega esiste già: **`Prova del giro`, id 4**, dodici squadre, formato `call`,
slot `3/8/8/6`, stato `pre_auction`, seminata il 2026-09-06 nel database di
sviluppo. Le iniziali dei nomi vanno dalla A alla N nell'ordine di chiamata, la
mia è `Gambe Grosse`, la settima.

- [ ] **Step 1: Lancia l'app**

```bash
bash .claude/skills/prova-pacchetto/run.sh dev
```

Lo script porta dentro le trappole d'avvio — `env -u ELECTRON_RUN_AS_NODE`
soprattutto, che VS Code esporta a `1` e che fa morire il main con «Cannot read
properties of undefined (reading 'isPackaged')».

- [ ] **Step 2: Apri l'asta della lega 4**

Dall'app: Home → `Prova del giro` → apri l'asta. **Va fatto dall'app** e non
scritto nel database: gli stati della lega vanno solo avanti, e `startAuction`
è il codice che deve produrre lo stato, non io.

- [ ] **Step 3: Registra sei acquisti di portieri e guarda**

Sei acquisti bastano: hanno chiamato le squadre da `Anonima` a `Forza`, quindi
il pannello deve dire che chiama **`Gambe Grosse`**, cioè la tua — «chiama ora»,
non «fra 0 chiamate».

Apri il pannello con `Ctrl/Cmd+G` e verifica, uno per uno:

| Cosa | Atteso |
|---|---|
| chiamante | `Gambe Grosse`, con «chiama ora» |
| chiamate che restano nei portieri | 30 — cioè 36 meno 6 |
| i difensori | «comincia fra 30 chiamate» |
| i centrocampisti | «comincia fra 126 chiamate» — 30 + 96 |
| gli attaccanti | «comincia fra 222 chiamate» — 30 + 96 + 96 |
| singolare | porta le chiamate che restano a 1 e leggi «1 chiamata» |
| `Ctrl/Cmd+Z` | annulla un acquisto: il chiamante torna indietro **da solo** |
| Cronologia | `Ctrl/Cmd+H` chiude il giro, e viceversa |
| proiezione | `Ctrl/Cmd+P` con il giro aperto: il pannello sparisce |

- [ ] **Step 4: Guarda la riga della discordanza**

Premi la freccia `▸` nella barra una volta sola. La barra e il giro adesso
dicono due squadre diverse, e il pannello deve stampare la riga che lo dichiara.
Premila finché le due tornano a coincidere: la riga deve sparire.

- [ ] **Step 5: Misura invece di stimare**

Le taglie non si calcolano a mente. Se qualcosa sembra troppo fitto o troppo
largo, chiedi all'utente di lanciare `/misura-layout`, che è una delle quattro
skill che rifiutano l'invocazione del modello.

**Attenzione alla finestra occlusa**: quando il terminale prende il fuoco la
finestra va in `visibilityState: hidden` e non emette eventi `scroll`, quindi
una lista sembra congelata. E scrivendo in un input da DevTools serve `focus()`
prima, o l'evento non parte mai.

- [ ] **Step 6: Chiudi l'app per PID esplicito**

Mai `pkill -f <pattern>` né `pgrep -f <pattern> | while read p; do kill $p; done`
dal tool Bash: il pattern combacia con la shell che lo esegue, la uccide, e i
passi dopo non girano. Leggi il PID, stampalo, poi uccidilo.

- [ ] **Step 7: Commit di quello che la prova ha cambiato**

Se non ha cambiato niente, niente commit. Se ha trovato un difetto, il commit
lo nomina.

---

### Task 8: i documenti

**Files:**
- Modify: `docs/02-flussi-e-schermate.md` (§4.8, §6, §9)
- Modify: `.claude.local.md`

- [ ] **Step 1: §4.8, il pannello**

In `docs/02-flussi-e-schermate.md`, dopo il paragrafo «Obiettivi liberi (in basso
a sinistra)», aggiungi. Prima di scrivere, `grep -n '^## ' docs/02-flussi-e-schermate.md`
sul file intero: una sezione aggiunta a un documento letto a metà produce un
doppione che litiga con l'originale.

```markdown
**Il giro (`Ctrl/Cmd+G`).** Un pannello sovrapposto a destra, come la
cronologia e mutuamente esclusivo con lei. Dice fra quante chiamate tocca alla
tua squadra: nel reparto in corso con un numero, nei reparti successivi con
«circa», perché lì è una stima. Solo nel formato a chiamata, e non in
proiezione.

Il giro non è scritto da nessuna parte: si **deduce**. Il chiamante scorre
l'ordine fissato prima dell'asta e salta chi ha già riempito quel reparto; gli
acquisti servono solo a sapere quante chiamate sono avvenute e chi va saltato.
Chi chiama e chi compra sono quasi sempre due squadre diverse, e questo è il
motivo per cui il puntatore non segue il compratore.

Le chiamate che restano in un reparto sono la somma dei suoi slot liberi, quindi
un numero esatto che non cambierà: il regolamento si blocca all'avvio dell'asta.
La tua chiamata nei reparti successivi invece dipende da chi chiuderà quello
prima, che non è noto — misurato, il punto previsto è giusto circa una volta su
dodici con dodici squadre. Il pannello lo dichiara con «circa» e con una riga
sempre visibile in fondo.
```

- [ ] **Step 2: §6, la scorciatoia**

Nella tabella, dopo la riga di `Ctrl/Cmd+H`:

```markdown
| `Ctrl/Cmd+G` | Il giro di chiamata | asta |
```

- [ ] **Step 3: §9, la decisione**

In fondo all'elenco delle decisioni prese:

```markdown
- **Il giro di chiamata si deduce, non si impone.** L'app calcola e mostra: non
  rifiuta un acquisto fuori reparto, non muove il turno, e la freccia `▸` resta
  esattamente com'è. Quando il turno segnato a mano e quello dedotto discordano,
  il pannello lo dice in una riga invece di lasciare due verità sullo schermo.
```

- [ ] **Step 4: `.claude.local.md`, le note invecchiate**

Due cose, e vanno scritte con **come si verificano** accanto, non solo con cosa
c'è — una nota d'ambiente scade nella direzione comoda.

```markdown
- **Il database di sviluppo** sta in `~/.config/Fanta Help (dev)/fanta-help.db`.
  Le leghe sono quattro: `Lega degli amici` (id 1) e `Lega dell'ufficio` (id 2)
  con due squadre ciascuna in `pre_auction`, `Fanta fotta` (id 3) **chiusa** dal
  2026-09-05 — non ha più l'asta aperta, e nessuno dei backup ne contiene una —
  e `Prova del giro` (id 4), **dodici squadre** in `pre_auction`, seminata per
  guardare il giro di chiamata. Le iniziali dei suoi nomi vanno dalla A alla N
  nell'ordine di chiamata; la mia è `Gambe Grosse`, la settima.

  Si verifica senza `sqlite3`, che non è installato: Node ha `node:sqlite` di
  serie. **Il contenuto vivo sta nel WAL**, quindi si apre il file vero (con
  l'app spenta) o si copiano `.db`, `-wal` e `-shm` insieme — copiando il solo
  `.db` si ottiene `database disk image is malformed`, che sembra corruzione e
  non lo è.

  Dodici squadre bastano per la lista di ripiego della board; per vederla **in
  proiezione** ne servirebbero quattordici.
```

- [ ] **Step 5: Verifica il hook delle tabelle**

Hai toccato una tabella markdown in `docs/02`. Il hook `tabella.sh` è ristretto
al `CLAUDE.md` e non la guarda, quindi controllala a mano: ogni riga della
tabella delle scorciatoie ha **tre** pipe.

```bash
grep -n '^| `' docs/02-flussi-e-schermate.md | awk -F'|' 'NF != 5 {print}'
```

Atteso: nessuna riga.

- [ ] **Step 6: Commit**

```bash
git add docs/02-flussi-e-schermate.md .claude.local.md
```

```bash
git commit -m "$(cat <<'MSG'
I documenti non sapevano del giro, e due note d'ambiente erano scadute

Il documento 2 guadagna il pannello nel §4.8, la scorciatoia nel §6 e
una decisione presa nel §9 -- che il giro si deduce e non si impone, e
che la freccia resta dov'e'. Il documento 1 non cambia, e dirlo e' parte
del lavoro: nessuna colonna, nessuna invariante nuova.

Le note locali dicevano che Fanta fotta ha «l'asta gia' aperta»: e'
chiusa dal 5 settembre, e nessuno dei backup ne contiene una aperta. Ora
dicono anche come si verifica -- con node:sqlite, perche' il binario
sqlite3 non c'e', e copiando il WAL insieme al .db, perche' senza si
prende un «database disk image is malformed» che sembra corruzione.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
MSG
)"
```

---

## Chiusura

- [ ] `npm test` — tutti verdi, e il totale è **354**: i 334 misurati sul ramo
  appena creato più **20** (4 dal Task 1, 13 dal Task 2, 3 dal Task 3). Se il
  numero non torna, guarda se un file di test non compila: Vitest lo scarta e
  mostra *meno* test, non test che falliscono.
- [ ] `npm run typecheck` e `npm run lint` verdi.
- [ ] Revisione con l'agente `revisore-fase`, e **mentre gira non toccare i
  file**: rivede un albero che si muove e deve riverificare da capo ogni
  citazione.
- [ ] Revisione con `revisore-copy`, che guarda i soli testi italiani. Questo
  lavoro ne aggiunge una decina, quasi tutti con dentro un numero.
- [ ] Ogni rilievo va **verificato contro il codice** prima di essere accettato:
  in T1 sette su dieci erano plausibili e falsi. E una correzione scritta su un
  rilievo non è una correzione eseguita.
