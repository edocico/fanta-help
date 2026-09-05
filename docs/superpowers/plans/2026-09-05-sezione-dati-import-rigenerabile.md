# Sezione Dati: import rigenerabile — piano d'implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rendere l'import del listone e del dataset raggiungibile e ripetibile da una sezione permanente `Impostazioni → Dati`, riparando le due guardie che oggi lo bloccherebbero comunque.

**Architecture:** I servizi d'import esistono, sono idempotenti e non si riscrivono. Si estrae in `shared/domain.ts` il confronto fra due listoni — oggi sepolto dentro la transazione dell'import e buttato via dopo — e lo si chiama due volte: dall'anteprima, che lo mostra prima di scrivere, e dall'import, che lo ricalcola dentro la transazione. La guardia dell'invariante 17 passa da globale a per-stagione. L'interfaccia estrae da `Onboarding` il flusso `pick → preview → conferma → report` in un componente che monta sia a tutto schermo sia dentro una sezione.

**Tech Stack:** Electron + electron-vite · React 18 + TypeScript · better-sqlite3 + Drizzle nel main · Tailwind v4 · Zustand + TanStack Query nel renderer · Vitest · zod nei contratti IPC.

**Spec:** `docs/superpowers/specs/2026-09-05-sezione-dati-import-rigenerabile-design.md`

## Global Constraints

Valgono per ogni task. Vengono dal `CLAUDE.md` del progetto e dalla spec.

- **Il database vive solo nel main.** Il renderer non importa Drizzle, non nomina un canale grezzo, non vede un `Result`: parla solo via `call()` di `src/renderer/src/lib/ipc.ts`, che lancia `IpcError`.
- **Ogni tipo è definito una volta sola in `src/shared`.** `shared` non importa mai da `main` o `renderer`, e non dipende né da Node né dal DOM.
- **Le invarianti stanno nei servizi, non nell'interfaccia.** L'interfaccia disabilita il bottone per cortesia; il servizio rivalida sempre.
- **Mai eccezioni attraverso il confine IPC.** Un servizio che rifiuta chiama `raise('CODICE', {…})` da `shared/errors.ts`. Un `throw new Error` qualsiasi arriva al renderer come `UNKNOWN`.
- **Lingua:** codice, identificatori, commenti e nomi di file in **inglese**; testi rivolti all'utente in **italiano**, e stanno in `src/shared/errors.ts` quando sono rifiuti.
- **Un messaggio che conta sa contare fino a uno e a zero.** `ROLE_LABELS` e `ROLE_LABELS_ONE` esistono per questo.
- **I test girano su Node e non possono importare `better-sqlite3`, `electron` o `src/main/db/`.** Se un test ne ha bisogno, la logica sta nel posto sbagliato e va spostata in `src/shared/domain.ts` come funzione pura.
- **Ogni scrittura che tocca più tabelle sta in una transazione**, e una guardia separata dalla sua scrittura da un `await` va ripetuta **dentro** la transazione.
- **Migrazioni:** questo piano non ne aggiunge nessuna. Se ne servisse una, va in un file **numerato nuovo** — modificare un `.sql` già applicato è un no-op silenzioso — e `drizzle/meta/_journal.json` va aggiornato a mano.
- **Niente dipendenze nuove.** In particolare niente axios: il main ha `fetch` nativo. `exceljs` c'è già ed è in `dependencies`, che è il posto giusto.
- **`npm test`, mai `npx vitest`.** `npx` con la dipendenza mancante scarica un pacchetto diverso da internet e muore con un errore che sembra un config rotto.
- **Due macchine.** Fedora x64 e macOS arm64. Niente piattaforma cablata; `sed -E` e `grep -E`, che funzionano su entrambe.

---

## Struttura dei file

| File | Responsabilità | Stato |
|---|---|---|
| `src/shared/domain.ts` | `listoneDiff` e i suoi tipi: il confronto fra due listoni, puro | modificato |
| `src/shared/domain.test.ts` | Le prove di `listoneDiff`, incluso il listone rinumerato | modificato |
| `src/shared/contracts.ts` | `diff` e `locked` dentro `listonePreview.seasons[]`; `dataset.pick`; `force` su `dataset.import` | modificato |
| `src/shared/errors.ts` | `DATASET_LOCKED` con la lega e la fase | modificato |
| `src/main/services/dataset-import.ts` | `refuseIfFrozen(on, seasonId)`; la chiamata spostata dopo il manifest; `force` | modificato |
| `src/main/services/listone-import.ts` | L'anteprima che confronta e che controlla la guardia; `datasetVersion` in conflitto; l'import che riusa `listoneDiff` | modificato |
| `src/main/ipc/handlers.ts` | `dataset.pick`, `dataset.affected`; `chooseDir` nel contesto | modificato |
| `src/main/index.ts` | L'iniezione di `chooseDir` | modificato |
| `src/renderer/src/features/data/ImportFlow.tsx` | Il flusso `pick → preview → conferma → report`, senza cornice | **nuovo** |
| `src/renderer/src/features/data/Onboarding.tsx` | Monta `ImportFlow` dentro la sua cornice a tutto schermo | modificato |
| `src/renderer/src/features/settings/DataSection.tsx` | La sezione Dati: stato installato, i due import, il rapporto per squadra | **nuovo** |
| `src/renderer/src/features/settings/SettingsView.tsx` | Guscio con sotto-navigazione e `<Outlet/>` | modificato |
| `src/renderer/src/App.tsx` | Le due sottorotte di `/impostazioni` | modificato |
| `docs/01-scope-e-modello-dati.md` | Invariante 17 | modificato |
| `docs/02-flussi-e-schermate.md` | §4.12, da progettato a fatto | modificato |
| `docs/04-pipeline-dati.md` | §6, la regola del blocco | modificato |
| `src/renderer/src/features/settings/UpdatesSection.tsx` | `Updates` e `Notes`, spostate intatte quando Impostazioni è diventata un guscio | **nuovo** |
| `src/main/services/delisted.ts` | Chi è uscito dal listone, per lega e per squadra | **nuovo** |
| `docs/03-architettura.md` | La tabella dei messaggi, che cita `DATASET_LOCKED` | modificato |
| `docs/dimostrazione.md` | Il rimedio che dopo il task 2 è sbagliato | modificato |

`src/main/ipc/coverage.test.ts` **non si modifica** e **fallirà** finché ogni canale nuovo non sta sia in `contracts` sia in `handlers`: confronta `Object.keys` delle due nei due versi. È il comportamento voluto.

---

### Task 1: Il confronto fra due listoni, come funzione pura

Oggi la logica del confronto vive dentro la transazione di `importListone` (`listone-import.ts:283-331`) come quattro contatori locali, e viene buttata via dopo il rapporto. L'anteprima non la ha. Estrarla in `domain.ts` la rende testabile su Node e chiamabile due volte.

**Files:**
- Modify: `src/shared/domain.ts` (in fondo, dopo `boardGrid`)
- Test: `src/shared/domain.test.ts`

**Interfaces:**
- Consumes: niente.
- Produces: `listoneDiff(known, incoming) → ListoneDiff`, più i tipi `ListoneKnown`, `ListoneIncoming`, `ListoneDiff`. I task 4 e 6 li usano.

- [ ] **Step 1: Scrivi il test che fallisce**

In fondo a `src/shared/domain.test.ts`, e aggiungi `listoneDiff` all'`import` in cima al file:

```ts
describe('il confronto fra due listoni, documento 4 §6', () => {
  const noto = (sourceId: number, name: string, delistedAt: number | null = null) => ({
    sourceId,
    name,
    delistedAt,
  })

  it('conta chi arriva, chi resta e chi se ne va', () => {
    const d = listoneDiff(
      [noto(1, 'Maignan'), noto(2, 'Bastoni'), noto(3, 'Zirkzee')],
      [
        { sourceId: 1, name: 'Maignan' },
        { sourceId: 2, name: 'Bastoni' },
        { sourceId: 9, name: 'Nuovo' },
      ],
    )
    expect(d.added).toBe(1)
    expect(d.updated).toBe(2)
    expect(d.delisted).toBe(1)
    expect(d.restored).toBe(0)
    expect(d.leaving).toEqual([{ sourceId: 3, name: 'Zirkzee' }])
  })

  it('un listone rinumerato si vede: tutti dentro e tutti fuori', () => {
    // Il caso che nessuno ha mai misurato. L'upsert su (season_id, source_id)
    // non fallirebbe: inserirebbe un listone intero e marcherebbe delisted_at
    // su quello vecchio. Questa è la sola forma in cui si può vedere prima.
    const d = listoneDiff(
      [noto(1, 'Maignan'), noto(2, 'Bastoni'), noto(3, 'Zirkzee')],
      [
        { sourceId: 101, name: 'Maignan' },
        { sourceId: 102, name: 'Bastoni' },
        { sourceId: 103, name: 'Zirkzee' },
      ],
    )
    expect(d.added).toBe(3)
    expect(d.updated).toBe(0)
    expect(d.delisted).toBe(3)
    expect(d.leaving.map((p) => p.name)).toEqual(['Bastoni', 'Maignan', 'Zirkzee'])
  })

  it('chi era marcato e ricompare conta come aggiornato e come ripristinato', () => {
    const d = listoneDiff([noto(1, 'Maignan', 1_700_000_000_000)], [{ sourceId: 1, name: 'Maignan' }])
    expect(d.updated).toBe(1)
    expect(d.restored).toBe(1)
    expect(d.added).toBe(0)
    expect(d.delisted).toBe(0)
  })

  it('chi era già marcato e resta fuori non si conta una seconda volta', () => {
    // Invariante 10: chi sparisce si marca e non si cancella. Al secondo import
    // è ancora nella tabella, ma non è una notizia nuova.
    const d = listoneDiff(
      [noto(1, 'Maignan'), noto(7, 'Partito', 1_700_000_000_000)],
      [{ sourceId: 1, name: 'Maignan' }],
    )
    expect(d.delisted).toBe(0)
    expect(d.leaving).toEqual([])
  })

  it('il primo import di una stagione non fa uscire nessuno', () => {
    const d = listoneDiff([], [{ sourceId: 1, name: 'Maignan' }])
    expect(d).toEqual({ added: 1, updated: 0, delisted: 0, restored: 0, leaving: [] })
  })

  it('ordina i nomi in modo indipendente dalla macchina', () => {
    // `localeCompare` dipende dall'ICU del sistema, e questo progetto si
    // sviluppa su Fedora e su macOS: un ordine che cambia fra le due farebbe
    // fallire questo test su una sola delle due, che è il modo peggiore.
    const d = listoneDiff(
      [noto(1, 'Zaccagni'), noto(2, 'Adli'), noto(3, 'Maignan')],
      [],
    )
    expect(d.leaving.map((p) => p.name)).toEqual(['Adli', 'Maignan', 'Zaccagni'])
  })
})
```

- [ ] **Step 2: Esegui e verifica che fallisca**

Esegui: `npm test -- domain.test.ts`

Atteso: FAIL. **Guarda il totale, non solo i falliti**: se il file non compila Vitest lo scarta e il totale *cala* invece di mostrare rossi. Con `listoneDiff` non ancora esportata, l'errore atteso è di risoluzione dell'import.

- [ ] **Step 3: Scrivi l'implementazione**

In fondo a `src/shared/domain.ts`:

```ts
/* ------------------------------------------------ l'import del listone */

/** Una riga già nel database, con la sua marcatura. */
export type ListoneKnown = { sourceId: number; name: string; delistedAt: number | null }

/** Una riga del file che si sta per installare. */
export type ListoneIncoming = { sourceId: number; name: string }

export type ListoneDiff = {
  added: number
  updated: number
  /** Chi c'era, non è nel file nuovo, e non era già marcato. */
  delisted: number
  /** Chi era marcato e ricompare: `delisted_at` torna a null. */
  restored: number
  /**
   * I nomi di chi sparisce, per esteso.
   *
   * Un conteggio dice quanti, e a gennaio la domanda è *chi*: sono i giocatori
   * che qualcuno ha in rosa.
   */
  leaving: readonly ListoneIncoming[]
}

/**
 * Cosa cambierebbe installando un listone sopra quello che c'è già.
 *
 * Esiste per essere chiamata due volte, dall'anteprima e dall'import, così i
 * numeri mostrati prima e quelli scritti dopo sono gli stessi per costruzione e
 * non due conteggi scritti in due posti.
 *
 * Il caso per cui è stata scritta è quello che nessuno ha mai misurato: la prova
 * di stabilità degli Id del documento 5 fu fatta *fra* stagioni, e dentro una
 * stagione non esiste. Se Fantacalcio.it rinumerasse i giocatori a gennaio,
 * l'upsert su `(season_id, source_id)` non fallirebbe — inserirebbe un listone
 * intero e marcherebbe l'altro. Da qui esce come `added: 524, delisted: 524`.
 */
export function listoneDiff(
  known: readonly ListoneKnown[],
  incoming: readonly ListoneIncoming[],
): ListoneDiff {
  const before = new Map(known.map((k) => [k.sourceId, k]))
  const arriving = new Set(incoming.map((r) => r.sourceId))

  let added = 0
  let updated = 0
  let restored = 0
  for (const row of incoming) {
    const was = before.get(row.sourceId)
    if (was === undefined) added += 1
    else {
      updated += 1
      if (was.delistedAt !== null) restored += 1
    }
  }

  const leaving = known
    .filter((k) => !arriving.has(k.sourceId) && k.delistedAt === null)
    .map((k) => ({ sourceId: k.sourceId, name: k.name }))
    // Confronto di stringhe e non `localeCompare`: quello dipende dall'ICU del
    // sistema, e questo progetto si sviluppa su due macchine. Un ordine che
    // cambia fra le due farebbe fallire il test su una sola.
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

  return { added, updated, delisted: leaving.length, restored, leaving }
}
```

- [ ] **Step 4: Esegui e verifica che passi**

Esegui: `npm test -- domain.test.ts`

Atteso: PASS, e il **totale dei test salito di sei** rispetto al passo 2.

- [ ] **Step 5: Rompi le guardie apposta**

`muta.sh` vuole **tre** argomenti, e il secondo è un TSV di mutazioni che scrivi tu: `descrizione`, una tabulazione, l'espressione per `perl -0pi -e`. Scrivilo nella cartella temporanea della sessione — **con vere tabulazioni**, non spazi:

```
chi arriva e sconosciuto non si conta	s/if \(was === undefined\) added \+= 1/if (false) added += 1/
il ripristino non si accorge della marcatura	s/if \(was\.delistedAt !== null\) restored \+= 1//
chi era gia marcato rientra fra gli uscenti	s/&& k\.delistedAt === null//
chi resta nel file esce lo stesso	s/!arriving\.has\(k\.sourceId\)/true/
l ordine dei nomi si inverte	s/a\.name < b\.name \? -1 : a\.name > b\.name \? 1 : 0/a.name > b.name ? -1 : a.name < b.name ? 1 : 0/
```

**Ancora ogni espressione al codice, mai al valore nudo.** `perl -0pi -e 's///'` senza `/g` sostituisce la **prima** occorrenza, e in questa repo la prima è quasi sempre in un commento: il docblock di `listoneDiff` nomina `added`, `updated`, `delisted`, `restored` e il numero 524. Una mutazione che colpisce la prosa non muta niente, il file compila, i test passano, e `/muta` la riporta come SOPRAVVISSUTA — indistinguibile da una guardia inerte, che è la cosa che quello strumento esiste per distinguere. Conta prima con `grep -c`.

Esegui: `bash .claude/skills/muta/muta.sh src/shared/domain.ts <scratchpad>/mutazioni.tsv src/shared/domain.test.ts`

Ogni mutazione deve far fallire almeno un test. Se una **sopravvive**, leggi quale: `delistedAt !== null` che sopravvive vuol dire che il caso del ripristino non è coperto; `!arriving.has(...)` che sopravvive vuol dire che il caso del rinumerato non lo è. Una mutazione sopravvissuta qui non è accettabile: è la funzione che regge l'unica rete di sicurezza del piano di gennaio.

- [ ] **Step 6: Misura sul dataset vero**

I numeri nei documenti sono specifiche eseguibili, e `domain.ts` è puro. Esegui:

```bash
node --experimental-strip-types -e "
import('./src/shared/domain.ts').then(async (d) => {
  const { gunzipSync } = await import('node:zlib')
  const { readFileSync } = await import('node:fs')
  const data = JSON.parse(gunzipSync(readFileSync('tools/dataset/output/2026-27/v1.json.gz')).toString())
  const rows = data.players.map((p) => ({ sourceId: p.sourceId, name: p.name }))
  const known = rows.map((r) => ({ ...r, delistedAt: null }))
  const uguale = d.listoneDiff(known, rows)
  process.stdout.write('stesso file: ' + JSON.stringify({ a: uguale.added, u: uguale.updated, d: uguale.delisted }) + '\n')
  const rinumerato = rows.map((r) => ({ sourceId: r.sourceId + 100000, name: r.name }))
  const rotto = d.listoneDiff(known, rinumerato)
  process.stdout.write('rinumerato: ' + JSON.stringify({ a: rotto.added, u: rotto.updated, d: rotto.delisted }) + '\n')
})
"
```

Atteso: `stesso file: {"a":0,"u":524,"d":0}` e `rinumerato: {"a":524,"u":0,"d":524}`. Se il primo non dà `u: 524`, la funzione o il dataset non sono quelli che credi. Usa `process.stdout.write` e non `console.log`.

- [ ] **Step 7: Commit**

```bash
git add src/shared/domain.ts src/shared/domain.test.ts
```

```bash
git commit -m "Il confronto fra due listoni esce dalla transazione e diventa dicibile

Era quattro contatori locali dentro importListone, riempiti durante la
scrittura e buttati via col rapporto: l'anteprima non poteva averlo, e
quindi non poteva dire cosa stava per succedere.

Come funzione pura la chiamano in due — l'anteprima prima di scrivere e
l'import dentro la transazione — quindi i numeri mostrati e quelli
scritti sono gli stessi per costruzione. E si prova su Node, dove il
caso che conta è quello che nessuno ha mai misurato: un listone
rinumerato non fa fallire l'upsert, ne inserisce uno intero e marca
l'altro. Da qui esce come 524 dentro e 524 fuori, che è la sola forma
in cui si può vedere prima che accada.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 2: La guardia dell'invariante 17, per stagione

`refuseIfFrozen` interroga oggi tutte le leghe del database senza filtrare, e include `closed` fra gli stati bloccanti. Dalla prima asta chiusa in poi, nessun import di nessuna stagione è più possibile. La motivazione scritta nel documento 4 §6 — «cambiare le quotazioni mentre si riconciliano i prezzi pagati» — copre `auction` e `review`, non `closed`.

**Files:**
- Modify: `src/main/services/dataset-import.ts:129-136` (la funzione), `:145` (la chiamata da spostare), `:219`
- Modify: `src/main/services/listone-import.ts:201`, `:228`
- Modify: `src/shared/errors.ts:125`

**Interfaces:**
- Consumes: niente dal task 1.
- Produces: `frozenBy(on, seasonId) → { league: string; phase: 'auction' | 'review' } | null` e `refuseIfFrozen(on, seasonId): void`. La forma di ritorno è esattamente quella che `DATASET_LOCKED` vuole. Il task 4 usa la prima nell'anteprima, la seconda resta di chi scrive.

- [ ] **Step 1: Cambia il messaggio d'errore**

In `src/shared/errors.ts`, sostituisci la riga 125:

```ts
  DATASET_LOCKED: () => 'Non puoi aggiornare il listone durante un’asta.',
```

con:

```ts
  /**
   * Invariante 17, ristretta a ciò che la sua motivazione dice davvero.
   *
   * Il documento 4 §6 la giustifica con «cambiare le quotazioni mentre si
   * riconciliano i prezzi pagati»: riconciliare è la revisione, battere è
   * l'asta. In `closed` non si riconcilia più niente e il resoconto è
   * cristallizzato in un file con la propria impronta, che un import non tocca.
   *
   * Nomina la lega, come `TEAM_NAME_TAKEN` e `INSUFFICIENT_CREDITS`: con più
   * leghe sulla stessa stagione, «c'è un'asta in corso» manda a cercare quale.
   * E distingue le due fasi, perché il vecchio testo diceva «durante un'asta»
   * anche in revisione, dove nessuna asta è in corso.
   */
  DATASET_LOCKED: (p: { league: string; phase: 'auction' | 'review' }) =>
    p.phase === 'auction'
      ? `«${p.league}» ha un’asta in corso su questa stagione. Aggiorna il listone quando ha finito.`
      : `«${p.league}» è in revisione su questa stagione. Aggiorna il listone quando il resoconto è chiuso.`,
```

- [ ] **Step 2: Esegui il typecheck per vedere chi si rompe**

Esegui: `npm run typecheck`

Atteso: FAIL su **un** sito solo, `dataset-import.ts:135`, cioè l'unico `raise('DATASET_LOCKED')` che esiste: `raise` è `raise<C extends ErrorCode>(code, ...args: ErrorParams<C>)`, quindi ora vuole un argomento — **un oggetto**, non due parametri.

Non quattro. Le quattro chiamate a `refuseIfFrozen(...)` non si rompono qui, perché la firma di quella funzione la cambia il passo 3: si romperanno lì. Se ne vedi quattro adesso, hai già fatto anche il passo 3.

- [ ] **Step 3: Riscrivi la guardia**

In `src/main/services/dataset-import.ts`, cambia l'import di drizzle alla riga 5 aggiungendo `and`:

```ts
import { and, eq, inArray, sql } from 'drizzle-orm'
```

e sostituisci la funzione (`:118-136`, docblock compreso) con:

```ts
/**
 * Invariante 17, e i due import la chiamano due volte a testa di proposito.
 *
 * Una prima del lavoro, perché costa una query e rifiutare *dopo* aver copiato
 * un database da 100 MB sarebbe scortese per niente. Poi di nuovo come primo
 * statement dentro la transazione, perché fra le due c'è un `await` sul backup,
 * `ipcMain.handle` non serializza le invoke, e il documento 1 §5 è esplicito
 * sul fatto che le invarianti si fanno rispettare «dentro una transazione».
 * Una guardia separata dalla sua scrittura da un'attesa protegge il passato.
 *
 * **Per stagione, e senza `closed`.** Guardare tutto il database rendeva
 * l'import impossibile per sempre dalla prima asta chiusa, che è lo stato
 * normale di ogni asta finita; e bloccava il listone del 2025-26 per un'asta
 * del 2026-27, che l'invariante non intendeva. La motivazione del documento 4
 * §6 nomina la riconciliazione dei prezzi, cioè `auction` e `review`.
 */
export function frozenBy(
  on: Pick<Db, 'select'>,
  seasonId: string,
): { league: string; phase: 'auction' | 'review' } | null {
  // Si ferma alla prima: il messaggio nomina una lega sola, quindi un conteggio
  // qui sarebbe un numero che nessun testo stampa.
  const busy = on
    .select({ name: league.name, status: league.status })
    .from(league)
    .where(and(eq(league.seasonId, seasonId), inArray(league.status, ['auction', 'review'])))
    .get()
  // La forma esatta che `DATASET_LOCKED` vuole, cosi' passa dritta da tutte e
  // due le parti: chi rifiuta la gira a `raise`, chi legge la gira a `appError`.
  return busy ? { league: busy.name, phase: busy.status as 'auction' | 'review' } : null
}

/** L'altra metà: l'anteprima legge con `frozenBy`, chi scrive rifiuta con questa. */
export function refuseIfFrozen(on: Pick<Db, 'select'>, seasonId: string): void {
  const busy = frozenBy(on, seasonId)
  if (busy) raise('DATASET_LOCKED', busy)
}
```

Due funzioni e una query sola, di proposito. L'anteprima deve **dire** che una
stagione e' bloccata senza che nessuno lanci — e' la stessa forma di `refusal`,
un `AppError` che viaggia come dato invece che come rifiuto. Scriverne una sola
obbligherebbe l'anteprima ad avvolgere un `raise` in un `try`, cioe' a usare il
flusso delle eccezioni per fare una domanda.

- [ ] **Step 4: Sposta la prima chiamata di `importDataset` dopo il manifest**

La stagione non si conosce finché il manifest non è letto: `importDataset` ne importa una sola, quella nominata da `seasonId` o l'ultima del manifest. In `src/main/services/dataset-import.ts`, **togli** la riga 145 (`refuseIfFrozen(db)`, subito dopo `const step = …`) e inseriscila dopo la risoluzione della stagione, cioè subito dopo il blocco che alza `DATASET_VERSION_MISSING`:

```ts
  const entry = entrySeason.versions.find((v) => v.version === entrySeason.latest)
  if (!entry) {
    raise('DATASET_VERSION_MISSING', {
      seasonId: entrySeason.seasonId,
      version: entrySeason.latest,
    })
  }

  // Qui e non prima del manifest: la stagione da proteggere è quella che si sta
  // per installare, e finché il manifest non è letto non si sa quale sia.
  // L'intenzione originale è salva — si rifiuta ancora molto prima del backup.
  refuseIfFrozen(db, entrySeason.seasonId)
```

E la seconda, dentro la transazione, diventa:

```ts
    refuseIfFrozen(tx, entrySeason.seasonId)
```

- [ ] **Step 5: Sistema i due siti di `listone-import.ts`**

La stagione è un argomento del canale e si conosce subito. Riga 201:

```ts
  refuseIfFrozen(db, input.seasonId)
```

Riga 228, dentro la transazione:

```ts
    refuseIfFrozen(tx, input.seasonId)
```

- [ ] **Step 6: Typecheck**

Esegui: `npm run typecheck`

Atteso: PASS. `npm test` deve restare verde e col **totale invariato**.

- [ ] **Step 7: Prova la guardia nei due versi, sul servizio vero**

Il verso che rifiuta esiste già; **il verso che accetta è quello nuovo, ed è quello che si dimentica di provare.**

Copia il modello — `cp .claude/skills/prova-servizio/harness.ts <scratchpad>/h.ts` — e aggiungi in fondo. Quattro cose del modello vanno sapute prima di scrivere una riga, e ognuna è costata un giro:

1. **Niente `await` al primo livello.** `run.sh` impacchetta in CJS con esbuild, che muore con «Top-level await is currently not supported with the "cjs" output format» — un errore del bundler che sembra un config rotto. Le prove vanno dentro `void (async () => { … })()`; gli `import` restano fuori, li issa esbuild.
2. **`prova()` del modello è sincrona** (`harness.ts:75-82`): il suo `try/catch` non vede il rifiuto di un servizio `async`, quindi un `DATASET_LOCKED` uscirebbe come `OK … [object Promise]`. Un rifiuto che si legge come successo è esattamente la guardia che non scatta. Serve una variante che aspetti.
3. **L'harness semina già le stagioni** `2026-27` e `2025-26` (`harness.ts:39-52`) e tre giocatori nel 2026-27 con `source_id` 1, 2 e 3. `season.id` è chiave primaria: reinserirla fa fallire l'insert e tutte le prove sotto non girano.
4. **Il modello importa `* as schema`**, quindi le tabelle si scrivono `schema.league`, non `league`.

```ts
import { randomUUID } from 'node:crypto'
import { readGrid } from '/home/edoardocicognani/Code/fanta-help/src/main/services/xlsx-reader'
import { importListone } from '/home/edoardocicognani/Code/fanta-help/src/main/services/listone-import'

const XLSX = `${ROOT}/tools/dataset/input/Quotazioni_Fantacalcio_Stagione_2026_27.xlsx`

// Cosa il servizio legge da `ctx`, elencato PRIMA di chiamarlo: `previewListone`
// usa `db` e `readGrid`, `importListone` anche `backup`. Un ctx incompleto li
// lascia `undefined`, `read()` converte l'eccezione in XLSX_UNREADABLE, e un
// listone valido viene dichiarato illeggibile — che si legge come un difetto
// dell'app e non dell'harness.
const ctx = { db, readGrid, backup: async () => '/tmp/finto.db' }

/** La variante che aspetta: vedi il punto 2 qui sopra. */
async function provaA(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    const out = await fn()
    console.log(`OK   ${label}  ${out === undefined ? '' : JSON.stringify(out)}`)
  } catch (e: any) {
    console.log(`RIF  ${label} -> ${e?.appError?.code ?? e?.constructor?.name} :: ${e?.message}`)
  }
}

function lega(name: string, seasonId: string, status: string): void {
  db.insert(schema.league)
    .values({
      uuid: randomUUID(), name, seasonId, mode: 'classic',
      auctionFormat: 'call', status, createdAt: 1, updatedAt: 1,
    })
    .run()
}

void (async () => {
  await provaA('senza leghe importa', () =>
    importListone({ filePath: XLSX, seasonId: '2026-27' }, ctx))

  // Il verso NUOVO. Prima della correzione qui usciva DATASET_LOCKED, ed era il
  // difetto: `closed` è lo stato normale di ogni asta finita.
  lega('Chiusa', '2026-27', 'closed')
  await provaA('con una lega chiusa importa lo stesso', () =>
    importListone({ filePath: XLSX, seasonId: '2026-27' }, ctx))

  lega('Fanta fotta', '2026-27', 'auction')
  await provaA('con un’asta in corso rifiuta', () =>
    importListone({ filePath: XLSX, seasonId: '2026-27' }, ctx))

  // Quell'asta non deve bloccare un'altra stagione.
  await provaA('un’altra stagione passa', () =>
    importListone({ filePath: XLSX, seasonId: '2025-26' }, ctx))
})()
```

Lancia: `bash .claude/skills/prova-servizio/run.sh <scratchpad>/h.ts`

Atteso, riga per riga:

```
OK   senza leghe importa  {"seasonId":"2026-27",…,"added":523,"updated":1,"delisted":2,…}
OK   con una lega chiusa importa lo stesso  {…,"added":0,"updated":524,"delisted":0,…}
RIF  con un’asta in corso rifiuta -> DATASET_LOCKED :: «Fanta fotta» ha un’asta in corso…
OK   un’altra stagione passa  {…}
```

**I numeri della prima riga sono misurati, non stimati, e dicono da cosa dipendono:** l'harness semina tre giocatori nel 2026-27 con `source_id` 1, 2 e 3, e il listone vero **contiene** il `source_id` 3 (il suo id più basso è proprio 3, verificato sul dataset). Quindi uno dei tre finti viene aggiornato e due escono: 523 + 1 + 2 = 526. Se l'harness cambia i suoi fissati, questi numeri cambiano con lui.

La riga 2 è quella che conta: `OK`, non `RIF`. La riga 3 deve nominare **«Fanta fotta»** — un `DATASET_LOCKED` senza il nome vuol dire che il parametro non arriva.

- [ ] **Step 8: Commit**

```bash
git add src/shared/errors.ts src/main/services/dataset-import.ts src/main/services/listone-import.ts
```

```bash
git commit -m "L'invariante 17 torna a dire quello che la sua motivazione dichiara

Bloccava l'import in auction, review e closed, su tutte le leghe del
database e per tutte le stagioni. Ma closed è lo stato normale di ogni
asta finita: dalla prima in poi nessun import era più possibile, per
sempre — e un'asta del 2026-27 bloccava anche il listone del 2025-26.

Il documento 4 §6 la giustifica con «cambiare le quotazioni mentre si
riconciliano i prezzi pagati». Riconciliare è la revisione, battere è
l'asta. In closed il resoconto è cristallizzato in un file con la
propria impronta e un import non lo tocca. Restringere non indebolisce:
riporta la guardia a ciò che dichiara.

Il messaggio nominava un'asta anche in revisione, dove non ce n'è una.
Ora nomina la lega e distingue le due fasi.

E la prima chiamata di importDataset si sposta dopo il manifest: la
stagione da proteggere è quella che si sta per installare, e prima di
leggere il manifest non si sa quale sia.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 3: Il no-op silenzioso fra le due strade

`listone-import.ts:247` scrive `datasetVersion: 'xlsx'` in inserimento, con il commento che lo precede alla 246 e spiega perché; il ramo `onConflictDoUpdate` accanto non lo aggiorna. Su una stagione già installata da dataset, dopo un import XLSX la colonna resta `'v1'`, e `dataset.import` risponde `upToDate: true` per sempre — dicendolo come se avesse funzionato.

**Files:**
- Modify: `src/main/services/listone-import.ts:252-255`
- Modify: `src/shared/contracts.ts` (l'input di `dataset.import`)
- Modify: `src/main/services/dataset-import.ts` (la firma e il ramo `upToDate`)

**Interfaces:**
- Consumes: `refuseIfFrozen(on, seasonId)` dal task 2.
- Produces: `dataset.import` accetta `{ dir, seasonId?, force? }`. Il task 8 passa `force`.

- [ ] **Step 1: Applica la ragione anche al ramo in conflitto**

In `src/main/services/listone-import.ts`, sostituisci il blocco `onConflictDoUpdate` di `season`:

```ts
      .onConflictDoUpdate({
        target: season.id,
        set: { source: 'xlsx', importedAt: now },
      })
```

con:

```ts
      .onConflictDoUpdate({
        target: season.id,
        // `datasetVersion` anche qui, e per la ragione scritta poche righe più
        // su, alla 246: nessun manifest è stato coinvolto, e lasciare 'v1' lo
        // dichiarerebbe. Lasciandolo, `dataset.import` confrontava 'v1' con
        // 'v1' e rispondeva «già aggiornato» per sempre, senza scrivere niente
        // e senza dirlo.
        set: { datasetVersion: 'xlsx', source: 'xlsx', importedAt: now },
      })
```

- [ ] **Step 2: Aggiungi la forzatura al contratto**

In `src/shared/contracts.ts`, l'input di `dataset.import`:

```ts
  'dataset.import': {
    input: z.object({
      dir: z.string(),
      seasonId: z.string().optional(),
      /**
       * Riscrive anche una versione identica a quella installata.
       *
       * Serve perché una sezione che si chiama «rigenera» deve poter rifare
       * l'import dopo un ripristino o dopo un dubbio: senza, l'unica risposta
       * possibile a «rifallo» è «è già aggiornato». Non salta nessuna guardia
       * e non salta il backup — salta solo il confronto di versione.
       */
      force: z.boolean().optional(),
    }),
    output: importReport,
  },
```

- [ ] **Step 3: Onora la forzatura nel servizio**

In `src/main/services/dataset-import.ts`, la firma:

```ts
export async function importDataset(
  input: { dir: string; seasonId?: string; force?: boolean },
  ctx: ImportContext,
): Promise<ImportReport> {
```

e la condizione del ritorno anticipato:

```ts
  if (installed?.version === entry.version && input.force !== true) {
```

- [ ] **Step 4: Typecheck e test**

Esegui: `npm run typecheck && npm test`

Atteso: PASS entrambi. Il totale dei test resta quello del task 1.

- [ ] **Step 5: Prova che il no-op sia sparito**

Nello stesso file dell'harness del task 2, dentro lo stesso `void (async () => { … })()`. Serve un secondo contesto, perché `importDataset` non legge `readGrid`:

```ts
import { eq } from 'drizzle-orm'
import { importDataset } from '/home/edoardocicognani/Code/fanta-help/src/main/services/dataset-import'

// `ImportContext` vuole db e backup; `emit` è facoltativo.
const dctx = { db, backup: async () => '/tmp/finto.db' }
const DIR = `${ROOT}/tools/dataset/output`

// ↓↓ QUESTE RIGHE VANNO DENTRO il `void (async () => { … })()` del task 2.
//    Al primo livello esbuild muore: «Top-level await … cjs output format».
// Il giro che prima si incastrava: dataset, poi XLSX, poi dataset di nuovo.
await provaA('dataset', () => importDataset({ dir: DIR }, dctx))
await provaA('poi xlsx', () => importListone({ filePath: XLSX, seasonId: '2026-27' }, ctx))

const dopo = db.select().from(schema.season).where(eq(schema.season.id, '2026-27')).get()
console.log('dataset_version dopo l’xlsx:', dopo.datasetVersion)

await provaA('e dataset ancora', () => importDataset({ dir: DIR }, dctx))
await provaA('e forzato', () => importDataset({ dir: DIR, force: true }, dctx))
```

Atteso:

```
dataset_version dopo l’xlsx: xlsx
OK   e dataset ancora  {…,"upToDate":false,…,"backup":"/tmp/finto.db"}
OK   e forzato         {…,"upToDate":false,…}
```

**`xlsx`, non `v1`**, ed è la correzione del passo 1. Il terzo import scrive davvero — `upToDate: false` con un `backup` non nullo — mentre prima tornava `upToDate: true`, zero righe e un rapporto che sembrava riuscito. L'ultima riga prova la forzatura: con la versione ormai identica, senza `force` risponderebbe `upToDate: true`.

- [ ] **Step 6: Commit**

```bash
git add src/main/services/listone-import.ts src/main/services/dataset-import.ts src/shared/contracts.ts
```

```bash
git commit -m "Un import XLSX smetteva di far esistere il dataset, in silenzio

La riga che scrive dataset_version: 'xlsx' porta accanto la ragione —
nessun manifest è stato coinvolto, e dire 'v1' lo dichiarerebbe. Ma
stava solo nel ramo di inserimento: su una stagione già installata da
dataset, l'upsert lasciava 'v1' e dataset.import confrontava 'v1' con
'v1', rispondeva «già aggiornato», scriveva zero righe e tornava un
rapporto che sembrava riuscito.

La ragione vale in tutti e due i rami; era applicata in uno.

E dataset.import prende una forzatura, perché una sezione che si chiama
«rigenera» deve poter riscrivere anche una versione identica. Non salta
guardie e non salta il backup: salta il confronto di versione.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 4: Il diff e il blocco dentro l'anteprima

È la decisione centrale della spec: il confronto va mostrato **prima** di scrivere, perché è la sola forma in cui un listone rinumerato si può vedere finché è ancora reversibile. L'anteprima calcola diff e blocco **per ogni stagione installata**, non solo per quella indovinata: la stagione la sceglie l'utente in un campo, e una risposta sola costringerebbe a una seconda chiamata a ogni cambio.

**Files:**
- Modify: `src/shared/listone.ts` (una costante)
- Modify: `src/shared/contracts.ts:167-190` (`listonePreview`)
- Modify: `src/main/services/listone-import.ts` (`installedSeasons`, `previewListone`, e l'import che riusa `listoneDiff`)

**Interfaces:**
- Consumes: `listoneDiff`, `ListoneIncoming` dal task 1; `frozenBy` dal task 2.
- Produces: `listonePreview.seasons[]` con `diff` e `locked`. Il task 6 li disegna.

- [ ] **Step 1: La costante di troncamento**

In `src/shared/listone.ts`, accanto a `MAX_REJECTED_ROWS`:

```ts
/**
 * Quanti nomi in uscita l'anteprima porta per esteso.
 *
 * Lo stesso motivo di `MAX_REJECTED_ROWS`: abbastanza per riconoscere un
 * gennaio vero — dove escono in dieci o venti — e non abbastanza da diventare
 * lo schermo quando il listone è rinumerato e ne escono cinquecento. Il totale
 * viaggia a parte, ed è quello che distingue i due casi.
 */
export const MAX_LEAVING_SHOWN = 40
```

- [ ] **Step 2: Estendi il contratto**

In `src/shared/contracts.ts`, dentro `listonePreview`, sostituisci il campo `seasons`:

```ts
  seasons: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      /** History rows this season already has. An XLSX import leaves them alone. */
      stats: z.number().int(),
    }),
  ),
```

con:

```ts
  /**
   * Ogni stagione già installata, con cosa le succederebbe.
   *
   * Il confronto sta qui e non alla radice perché la stagione la sceglie chi
   * importa, in un campo, dopo aver visto l'anteprima: una risposta sola
   * varrebbe per la stagione indovinata dal nome del file e mentirebbe appena
   * quel campo cambia.
   */
  seasons: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      /** History rows this season already has. An XLSX import leaves them alone. */
      stats: z.number().int(),
      /**
       * Cosa cambierebbe installando questo file su questa stagione.
       *
       * Null quando il file non è importabile: con zero righe lette il
       * confronto direbbe che esce il campionato intero, che è vero e inutile.
       */
      diff: z
        .object({
          added: z.number().int(),
          updated: z.number().int(),
          delisted: z.number().int(),
          restored: z.number().int(),
          /** Troncati a `MAX_LEAVING_SHOWN`; `delisted` resta il totale. */
          leaving: z.array(z.object({ sourceId: z.number().int(), name: z.string() })),
        })
        .nullable(),
      /**
       * Perché l'import su questa stagione sarebbe rifiutato, come dato.
       *
       * Stessa forma di `refusal`: un `AppError` che viaggia invece di essere
       * lanciato, così l'interfaccia può spegnere il bottone con la ragione
       * scritta accanto. Il servizio ricontrolla comunque — regola 2.
       */
      locked: appErrorShape.nullable(),
    }),
  ),
```

- [ ] **Step 3: Fai calcolare il confronto a `installedSeasons`**

In `src/main/services/listone-import.ts`, aggiorna gli import in cima:

```ts
import { listoneDiff, normalizeName, type ListoneIncoming } from '@shared/domain'
import { appError, DomainError, raise, type AppError } from '@shared/errors'
import {
  collectRows,
  LISTONE_MARKERS,
  MAX_LEAVING_SHOWN,
  MAX_REJECTED_ROWS,
  QUOTAZIONI_COLUMNS,
  quotazione,
  seasonFromFilename,
  seasonLabel,
  type Quotazione,
} from '@shared/listone'
import { frozenBy, refuseIfFrozen } from './dataset-import'
```

e sostituisci `installedSeasons` con:

```ts
/**
 * Le stagioni già installate, con quanto storico ciascuna terrebbe, cosa le
 * cambierebbe questo file, e se qualcuno sta battendo un'asta su di esse.
 *
 * `incoming` è null quando il file non è importabile: allora il confronto non
 * si fa, perché con zero righe lette direbbe che esce il campionato intero.
 */
function installedSeasons(
  db: Db,
  incoming: readonly ListoneIncoming[] | null,
): ListonePreview['seasons'] {
  return db
    .select()
    .from(season)
    // Ordered, because the onboarding proposes `.at(-1)` as "la stagione più
    // recente presente" (document 4 §6) and rowid order is insertion order: a
    // 2023-24 imported after a 2026-27 would come last and be proposed.
    .orderBy(season.id)
    .all()
    .map((s) => {
      const counted = db
        .select({ n: sql<number>`count(*)` })
        .from(playerSeasonStat)
        .where(
          inArray(
            playerSeasonStat.identityKey,
            db
              .select({ key: player.identityKey })
              .from(player)
              .where(eq(player.seasonId, s.id)),
          ),
        )
        .get()

      const known = db
        .select({
          sourceId: player.sourceId,
          name: player.name,
          delistedAt: player.delistedAt,
        })
        .from(player)
        .where(eq(player.seasonId, s.id))
        .all()

      const full = incoming === null ? null : listoneDiff(known, incoming)
      const busy = frozenBy(db, s.id)

      return {
        id: s.id,
        label: s.label,
        stats: counted?.n ?? 0,
        diff:
          full === null
            ? null
            : {
                added: full.added,
                updated: full.updated,
                delisted: full.delisted,
                restored: full.restored,
                leaving: full.leaving.slice(0, MAX_LEAVING_SHOWN),
              },
        locked: busy === null ? null : appError('DATASET_LOCKED', busy),
      }
    })
}
```

- [ ] **Step 4: Passa le righe lette all'anteprima**

Nella `previewListone`, sostituisci la riga

```ts
    seasons: installedSeasons(ctx.db),
```

con

```ts
    // Il confronto solo se il file si può installare: `refusal` non nullo vuol
    // dire zero righe valide o colonne mancanti, e un diff su zero righe
    // annuncerebbe l'uscita di tutti.
    seasons: installedSeasons(ctx.db, reading.refusal === null ? reading.rows : null),
```

- [ ] **Step 5: Fai riusare la stessa funzione all'import**

Dentro `importListone`, il ciclo che contava a mano diventa un calcolo solo.

**Il confine esatto, perché sbagliarlo di una riga lascia una graffa orfana e il file non compila:** sostituisci da `const before = tx` (`listone-import.ts:277`) fino alla **graffa di chiusura del ciclo**, cioè la riga `}` che segue `delisted += 1` — quindi `:277-331` compresa. Verifica prima con `sed -n '275,333p' src/main/services/listone-import.ts` che la 331 sia una `}` da sola, la 332 vuota, e la 333 riapra con `const idBySourceId`, che **resta** e serve ai ruoli Mantra più sotto.

Il blocco nuovo:

```ts
    const before = tx
      .select({
        sourceId: player.sourceId,
        id: player.id,
        name: player.name,
        delistedAt: player.delistedAt,
      })
      .from(player)
      .where(eq(player.seasonId, input.seasonId))
      .all()

    // Gli stessi numeri dell'anteprima, dalla stessa funzione: due conteggi
    // scritti in due posti divergono il giorno che uno dei due cambia.
    const diff = listoneDiff(before, reading.rows)
    added = diff.added
    updated = diff.updated
    restored = diff.restored
    delisted = diff.delisted

    for (const row of reading.rows) {
      const columns = {
        seasonId: input.seasonId,
        sourceId: row.sourceId,
        identityKey: `fc-${row.sourceId}`,
        name: row.name,
        nameNormalized: normalizeName(row.name),
        serieATeamId: teamId.get(row.team) as number,
        roleClassic: row.roleClassic,
        qtClassicInitial: row.qtClassicInitial,
        qtClassicCurrent: row.qtClassicCurrent,
        qtMantraInitial: row.qtMantraInitial,
        qtMantraCurrent: row.qtMantraCurrent,
        fvmClassic: row.fvmClassic,
        fvmMantra: row.fvmMantra,
        delistedAt: null,
      }

      tx.insert(player)
        .values(columns)
        .onConflictDoUpdate({
          target: [player.seasonId, player.sourceId],
          // `birth_date`, `birth_year`, `full_name`, `penalty_taker` and the
          // external ids are absent from this file, not empty in it. Listing only
          // what the listone carries is what keeps an XLSX import from erasing
          // them — and `full_name` is the one that would be missed, because the
          // symptom is not an empty column but an auction search that quietly
          // goes back to finding nothing for `lauta`.
          set: columns,
        })
        .run()
    }

    // Invariant 10, on this path too: purchases, targets and plans point at these
    // rows, so whoever left the listone is marked and never removed. `leaving` è
    // già filtrata su chi non era marcato: rimarcarlo sposterebbe la data di un
    // fatto vecchio a oggi.
    const byId = new Map(before.map((p) => [p.sourceId, p.id]))
    for (const gone of diff.leaving) {
      tx.update(player)
        .set({ delistedAt: now })
        .where(eq(player.id, byId.get(gone.sourceId) as number))
        .run()
    }
```

- [ ] **Step 6: Typecheck e test**

Esegui: `npm run typecheck && npm test`

Atteso: PASS entrambi, totale invariato rispetto al task 3.

- [ ] **Step 7: Prova che i due numeri coincidano, e il caso rinumerato sul servizio**

Sempre nello stesso harness, dentro lo stesso `void (async () => { … })()`. Il task 1 ha provato `listoneDiff` come funzione pura; qui si prova che **il servizio la usi davvero**, in tutti e due i posti.

```ts
import { previewListone } from '/home/edoardocicognani/Code/fanta-help/src/main/services/listone-import'
import { sql } from 'drizzle-orm'

// ↓↓ QUESTE RIGHE VANNO DENTRO il `void (async () => { … })()` del task 2.
//    Al primo livello esbuild muore: «Top-level await … cjs output format».
// (a) L'anteprima e l'import devono dire la stessa cosa. Se divergono, uno dei
//     due ha smesso di passare da listoneDiff e nessun test se ne accorge.
const ante = await previewListone({ filePath: XLSX }, ctx)
const prevista = ante.seasons.find((s) => s.id === '2026-27')
console.log('anteprima:', JSON.stringify(prevista?.diff))
const rapporto = await importListone({ filePath: XLSX, seasonId: '2026-27' }, ctx)
console.log('import:   ', JSON.stringify({
  added: rapporto.added, updated: rapporto.updated,
  delisted: rapporto.delisted, restored: rapporto.restored,
}))

// (b) Un import con giocatori mancanti: il ciclo di delisting riscritto dal
//     passo 5 non lo esercita nient'altro in tutto il piano.
db.run(sql`delete from player where season_id = '2026-27' and source_id > 100`)
const dopoTaglio = await previewListone({ filePath: XLSX }, ctx)
console.log('dopo il taglio:', JSON.stringify(dopoTaglio.seasons.find((s) => s.id === '2026-27')?.diff))

// (c) IL LISTONE RINUMERATO, sul servizio e non solo sulla funzione pura.
//     È il caso che nessuno ha mai misurato e che a gennaio non si potrà
//     provare in tempo. Qui si simula spostando gli id di quelli installati.
await importListone({ filePath: XLSX, seasonId: '2026-27' }, ctx)
db.run(sql`update player set source_id = source_id + 100000, identity_key = 'fc-' || (source_id + 100000) where season_id = '2026-27'`)
const rinumerato = await previewListone({ filePath: XLSX }, ctx)
const d = rinumerato.seasons.find((s) => s.id === '2026-27')?.diff
console.log('rinumerato:', JSON.stringify({ added: d?.added, updated: d?.updated, delisted: d?.delisted }))
console.log('nomi mostrati:', d?.leaving.length, 'su', d?.delisted)
```

Atteso:

```
anteprima: {"added":523,"updated":1,"delisted":2,…}
import:    {"added":523,"updated":1,"delisted":2,"restored":0}
dopo il taglio: {"added":…,"updated":…,"delisted":0,…}
rinumerato: {"added":524,"updated":0,"delisted":524}
nomi mostrati: 40 su 524
```

Le prime due righe devono essere **identiche nei quattro numeri**: è tutto ciò che questo passo prova.

La riga `rinumerato` è la ragione per cui esiste l'intero task: `524 / 0 / 524` è la faccia che un listone rinumerato mostrerebbe **prima** di scrivere. L'ultima riga verifica il troncamento a `MAX_LEAVING_SHOWN`: 40 nomi portati e 524 contati, cioè l'anteprima non diventa lo schermo e il totale resta vero.

- [ ] **Step 8: Commit**

```bash
git add src/shared/listone.ts src/shared/contracts.ts src/main/services/listone-import.ts
```

```bash
git commit -m "L'anteprima dice cosa cambierebbe, invece di scoprirlo dopo

Mostrava le colonne, le righe valide e gli scarti — cioè se il file si
legge — e non se il file è quello giusto. I contatori esistevano, ma
nascevano dentro la transazione e morivano col rapporto.

Ora l'anteprima e l'import chiamano la stessa funzione, quindi i numeri
mostrati prima e quelli scritti dopo sono gli stessi per costruzione.
Serve per un caso che nessuno può misurare prima di gennaio: un listone
rinumerato non fa fallire l'upsert, inserisce un campionato e ne marca
un altro. Letto in anteprima è 524 dentro e 524 fuori.

Il confronto è per stagione e non alla radice, perché la stagione la
sceglie chi importa dopo aver visto l'anteprima: una risposta sola
mentirebbe appena quel campo cambia. Con lui viaggia anche il blocco,
come dato e non come eccezione — l'anteprima deve poter chiedere se una
stagione è occupata senza che qualcuno lanci.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 5: Il selettore di cartella, e `dataset.pick`

`dataset.import` prende `dir`, la cartella che contiene `manifest.json`. Non esiste nessun canale che la faccia scegliere: `listone.pick` apre un dialogo filtrato su `extensions: ['xlsx']`. Senza questo, la sezione non può offrire l'import del dataset e resterebbe una cosa da DevTools.

**Files:**
- Modify: `src/shared/contracts.ts` (accanto a `dataset.import`)
- Modify: `src/main/ipc/handlers.ts` (il tipo del contesto e l'handler)
- Modify: `src/main/index.ts` (l'iniezione)

**Interfaces:**
- Consumes: niente.
- Produces: il canale `dataset.pick` con output `{ dir: string } | null`. Il task 8 lo chiama.

- [ ] **Step 1: Dichiara il canale**

In `src/shared/contracts.ts`, subito prima di `dataset.import`:

```ts
  /**
   * Apre il selettore di cartella nel main. Null se annullato.
   *
   * Gemello di `listone.pick`, e per la stessa ragione: il renderer non nomina
   * mai un percorso suo, chiede il dialogo e riceve quello che è stato scelto
   * davvero. Una cartella e non un file perché `dataset.import` vuole quella
   * che contiene `manifest.json`, che il download di T7b sostituirà con l'URL
   * fisso del documento 4 §9.
   */
  'dataset.pick': {
    input: z.void(),
    output: z.object({ dir: z.string() }).nullable(),
  },
```

- [ ] **Step 2: Esegui la prova di copertura e guardala fallire**

Esegui: `npm test -- coverage.test.ts`

Atteso: FAIL su `has a handler for every contract`, con `['dataset.pick']` nella differenza. È il test che esiste per questo.

- [ ] **Step 3: Aggiungi la funzione al contesto**

In `src/main/ipc/handlers.ts`, accanto a `chooseXlsx` nel tipo del contesto:

```ts
  /** The native file dialog. Null when it was cancelled. */
  chooseXlsx: () => Promise<string | null>
  /** Il selettore di cartella per un dataset. Null se annullato. */
  chooseDir: () => Promise<string | null>
```

e l'handler, accanto a `listone.pick`:

```ts
  'dataset.pick': async (_input, ctx) => {
    const dir = await ctx.chooseDir()
    return dir === null ? null : { dir }
  },
```

- [ ] **Step 4: Iniettala in `index.ts`**

In `src/main/index.ts`, dentro `registerAll({…})`, subito dopo il blocco `chooseXlsx`:

```ts
      /**
       * La cartella di un dataset, cioè quella che contiene `manifest.json`.
       *
       * `openDirectory` e non `openFile`: puntare al manifest e poi risalire
       * alla cartella funzionerebbe, ma chiederebbe a chi importa di sapere
       * come si chiama un file che il servizio trova da solo.
       */
      chooseDir: async () => {
        const chosen = await dialog.showOpenDialog({
          title: 'Scegli la cartella del dataset',
          properties: ['openDirectory'],
        })
        return chosen.canceled ? null : (chosen.filePaths[0] ?? null)
      },
```

- [ ] **Step 5: Typecheck e test**

Esegui: `npm run typecheck && npm test`

Atteso: PASS entrambi, e `coverage.test.ts` di nuovo verde.

- [ ] **Step 6: Commit**

```bash
git add src/shared/contracts.ts src/main/ipc/handlers.ts src/main/index.ts
```

```bash
git commit -m "Un canale per scegliere la cartella di un dataset

dataset.import prende la cartella che contiene il manifest, e non
esisteva nessun modo di sceglierla: listone.pick apre un dialogo
filtrato sugli .xlsx. Era il motivo per cui l'import del dataset restava
una cosa da DevTools anche volendo dargli un bottone.

Gemello di listone.pick e con la stessa regola: il renderer non nomina
mai un percorso suo, chiede il dialogo e riceve quello che è stato
scelto davvero.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 6: Il flusso d'import esce da `Onboarding`

`Onboarding` è l'unico proprietario del flusso `pick → preview → conferma → report`, e non è riusabile: rende il proprio `Frame` a tutto schermo con `min-h-screen` e chiude con un `onDone` che serve solo a rifare la query delle stagioni. Estrarlo è ciò che permette alla sezione Dati di montarlo senza copiarlo — e il progetto ha già due copie quasi identiche di questo flusso, `Onboarding` per il listone e `useImportSession` per lo snapshot. Questo task ne toglie una, non ne aggiunge una terza.

**Files:**
- Create: `src/renderer/src/features/data/ImportFlow.tsx`
- Modify: `src/renderer/src/features/data/Onboarding.tsx`

**Interfaces:**
- Consumes: `listonePreview.seasons[].diff` e `.locked` dal task 4.
- Produces: `<ImportFlow doneLabel={string} onDone={(report) => void} />`. Il task 8 lo monta.

- [ ] **Step 1: Crea `ImportFlow.tsx`**

```tsx
import { useState } from 'react'
import Figure from '@/components/Figure'
import { call, IpcError } from '@/lib/ipc'
import { errorMessages } from '@shared/errors'
import type { Output } from '@shared/contracts'

/**
 * Il flusso d'import del listone: scegli, guarda, conferma, leggi.
 *
 * Senza cornice, di proposito. Lo montano in due — l'onboarding a tutto schermo
 * del documento 2 §4.1, che compare solo quando il database non ha nessuna
 * stagione, e la sezione Dati del §4.12, che c'è sempre. Erano lo stesso flusso
 * e sarebbero diventati due copie che divergono al primo cambiamento.
 *
 * Non si resetta da solo dopo un import: chi lo monta decide se tornare a capo
 * (una `key` che cambia) o andarsene (l'onboarding, che smette di esistere).
 */

type Preview = Output<'listone.preview'>
type Report = Output<'listone.import'>
type SeasonRow = Preview['seasons'][number]

/** `2026-27`. Checked here for courtesy; the service builds the row regardless. */
const SEASON = /^\d{4}-\d{2}$/

function message(e: unknown): string {
  return e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE()
}

export default function ImportFlow({
  doneLabel,
  onDone,
  onImported,
}: {
  doneLabel: string
  onDone: (report: Report) => void
  /**
   * Chiamata appena l'import riesce, prima che si tocchi il bottone.
   *
   * Serve a chi ci sta intorno per smettere di dire un'altra cosa: l'onboarding
   * ha un titolo «Servono i giocatori» e una scheda «Scarica il listone» che
   * dopo un import riuscito sono falsi. Prima questo componente sostituiva
   * l'intera schermata e il problema non esisteva; ora e' incorniciato, quindi
   * la cornice va avvisata.
   */
  onImported?: (report: Report) => void
}): JSX.Element {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [filePath, setFilePath] = useState<string | null>(null)
  const [seasonId, setSeasonId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<Report | null>(null)

  async function pick(): Promise<void> {
    setError(null)
    try {
      const chosen = await call('listone.pick')
      if (!chosen) return // cancelled: not an error, and not worth a message
      setBusy(true)
      const read = await call('listone.preview', { filePath: chosen.filePath })
      setFilePath(chosen.filePath)
      setPreview(read)
      // The proposal of document 4 §6: what the file name says, else the most
      // recent season already installed. Never silently applied — it lands in a
      // field the person has to look at.
      setSeasonId(read.seasonGuess ?? read.seasons.at(-1)?.id ?? '')
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  async function confirm(): Promise<void> {
    if (!filePath) return
    setBusy(true)
    setError(null)
    try {
      const fatto = await call('listone.import', { filePath, seasonId })
      setReport(fatto)
      onImported?.(fatto)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  // Null anche quando la stagione digitata non è installata, che è il caso in
  // cui non c'è niente da confrontare e niente che possa essere occupato.
  const chosen: SeasonRow | null = preview?.seasons.find((s) => s.id === seasonId) ?? null
  const canImport =
    preview !== null &&
    preview.refusal === null &&
    SEASON.test(seasonId) &&
    chosen?.locked == null

  if (report) {
    return (
      <div>
        <h2 className="text-title font-medium">Listone importato</h2>
        <p className="mt-2 text-base text-fg-muted">
          {report.label} · {report.added + report.updated} giocatori, {report.teams} squadre.
        </p>
        {report.delisted > 0 && (
          <p className="mt-1 text-base text-fg-muted">
            {report.delisted === 1
              ? 'Un giocatore non è più nel listone e resta marcato.'
              : `${report.delisted} giocatori non sono più nel listone e restano marcati.`}
          </p>
        )}
        {/* Il ramo a uno serve davvero: una stagione con una riga di storico
            sola direbbe «Le 1 righe». E la concordanza sta anche FUORI dal
            frammento numerico — «Le … non sono state toccate» — che e' il modo
            in cui «1 anomalia aperte» e' passato in questa repo. */}
        <p className="mt-1 text-base text-fg-muted">
          {report.statsUntouched === 0
            ? 'Non c’è storico per questa stagione: le colonne di rendimento restano vuote finché non importi un dataset completo.'
            : report.statsUntouched === 1
              ? 'L’unica riga di storico non è stata toccata: il file delle quotazioni non contiene statistiche.'
              : `Le ${report.statsUntouched} righe di storico non sono state toccate: il file delle quotazioni non contiene statistiche.`}
        </p>
        <button className={PRIMARY} onClick={() => onDone(report)}>
          {doneLabel}
        </button>
      </div>
    )
  }

  return (
    <div>
      <button className={PRIMARY} onClick={() => void pick()} disabled={busy}>
        {preview ? 'Scegli un altro file' : 'Scegli un file'}
      </button>

      {error && <p className="mt-4 text-base text-blocking">{error}</p>}

      {preview && (
        <div className="mt-6 rounded-md border border-line bg-surface-panel p-4">
          <h3 className="text-title font-medium">{preview.file}</h3>

          {preview.refusal ? (
            <p className="mt-2 text-base text-blocking">{preview.refusal.message}</p>
          ) : (
            <p className="mt-2 text-base text-fg-muted">
              {preview.validRows} giocatori, intestazione alla riga {preview.headerRow}.
            </p>
          )}

          <dl className="mt-4 grid gap-x-6 gap-y-2 text-base sm:grid-cols-[10rem_1fr]">
            {/* Nessuna delle tre liste è una figura, e sono testo per due ragioni
                diverse: `recognised` e `unrecognised` sono le intestazioni come le
                scrive il file scelto, mentre `missing` sono i nomi che quest'app
                chiede e non ha trovato — `QUOTAZIONI_COLUMNS` in `shared/listone.ts`. */}
            <dt className="label text-micro text-fg-muted">colonne riconosciute</dt>
            <dd>{preview.recognised.join(', ') || '—'}</dd>

            {preview.missing.length > 0 && (
              <>
                <dt className="label text-micro text-fg-muted">colonne mancanti</dt>
                <dd className="text-blocking">{preview.missing.join(', ')}</dd>
              </>
            )}

            {preview.unrecognised.length > 0 && (
              <>
                <dt className="label text-micro text-fg-muted">colonne ignorate</dt>
                <dd className="text-fg-muted">{preview.unrecognised.join(', ')}</dd>
              </>
            )}

            {preview.rejectedTotal > 0 && (
              <>
                <dt className="label text-micro text-fg-muted">righe scartate</dt>
                <dd className="text-fg-muted">
                  <Figure value={preview.rejectedTotal} />
                  <ul className="mt-1 space-y-0.5">
                    {preview.rejected.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </dd>
              </>
            )}
          </dl>

          {preview.refusal === null && (
            <div className="mt-5 border-t border-line pt-4">
              {/* Document 4 §6: the file does not say its season reliably, so the
                  import always asks — even when the guess looks obvious. */}
              <label className="label text-micro block text-fg-muted" htmlFor="season">
                stagione
              </label>
              <input
                id="season"
                className="mt-1 w-32 rounded-md border border-line bg-surface px-2 py-1 text-base"
                value={seasonId}
                onChange={(e) => setSeasonId(e.target.value.trim())}
                placeholder="2026-27"
              />
              {preview.seasons.length > 0 && (
                <p className="mt-2 text-base text-fg-muted">
                  già installate:{' '}
                  {preview.seasons.map((s) => (
                    <button
                      key={s.id}
                      className="mr-2 underline underline-offset-2"
                      onClick={() => setSeasonId(s.id)}
                    >
                      {s.id}
                    </button>
                  ))}
                </p>
              )}

              <Confronto season={chosen} />

              <p className="mt-3 text-base text-fg-muted">
                {chosen && chosen.stats > 0
                  ? `Le ${chosen.stats} righe di storico di ${chosen.label} restano come sono: questo file contiene solo quotazioni e ruoli.`
                  : 'Questa stagione non ha storico: le colonne di rendimento resteranno vuote finché non importi un dataset completo.'}
              </p>

              {chosen?.locked && (
                <p className="mt-3 text-base text-blocking">{chosen.locked.message}</p>
              )}

              <button
                className={PRIMARY}
                onClick={() => void confirm()}
                disabled={!canImport || busy}
              >
                {busy ? 'Importo…' : 'Importa'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Cosa cambierebbe, prima di scriverlo.
 *
 * Etichette e cifre in una `dl`, non una frase: «9 nuovi» e «1 nuovi» sono lo
 * stesso ramo, e un sostantivo accanto a una cifra che conta discorda a uno e a
 * zero — è il difetto che in questa repo è uscito da tre codici diversi in tre
 * task di fila. Dove l'aggettivo non serve, la via corta è toglierlo, e qui una
 * colonna di valori in minuscolo lo toglie per costruzione.
 *
 * `delisted` è il totale e `leaving` è troncata: se sono diversi, la riga sotto
 * lo dice. È la differenza fra un gennaio normale e un listone rinumerato.
 */
function Confronto({ season }: { season: Preview['seasons'][number] | null }): JSX.Element | null {
  if (!season?.diff) return null
  const d = season.diff
  const nascosti = d.delisted - d.leaving.length

  return (
    <div className="mt-4 rounded-md border border-line p-3">
      <dl className="grid grid-cols-4 gap-2 text-base">
        <div>
          <dt className="label text-micro text-fg-muted">nuovi</dt>
          <dd><Figure value={d.added} /></dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">aggiornati</dt>
          <dd><Figure value={d.updated} /></dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">in uscita</dt>
          <dd><Figure value={d.delisted} /></dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">rientrati</dt>
          <dd><Figure value={d.restored} /></dd>
        </div>
      </dl>

      {d.leaving.length > 0 && (
        <p className="mt-3 text-base text-fg-muted">
          Non saranno più nel listone: {d.leaving.map((p) => p.name).join(', ')}
          {/* Il ramo a uno: con 41 in uscita e MAX_LEAVING_SHOWN a 40 il resto
              e' esattamente uno, e «e altri 1» e' il difetto che in questa repo
              e' uscito da tre codici diversi in tre task di fila. */}
          {nascosti === 1 && ', e un altro'}
          {nascosti > 1 && `, e altri ${nascosti}`}.
        </p>
      )}
    </div>
  )
}

const PRIMARY =
  'mt-4 rounded-md bg-surface-raised px-3 py-1.5 text-base text-fg hover:bg-line disabled:opacity-40'
```

- [ ] **Step 2: Fai montare `ImportFlow` a `Onboarding`**

Sostituisci **tutto** il corpo di `src/renderer/src/features/data/Onboarding.tsx` con il codice qui sotto.

**Due cose che il montaggio ingenuo sbaglia, e non se ne accorge nessuno perché il typecheck è verde.**

Primo, la **larghezza**. Oggi il pannello d'anteprima è un fratello della griglia a due colonne, quindi occupa tutti i ~720px del `max-w-3xl`. Montando `ImportFlow` *dentro* la cella destra di `sm:grid-cols-2`, anteprima e rapporto si stringono a ~290px: la `dl` a `sm:grid-cols-[10rem_1fr]` resterebbe con un centinaio di pixel per i valori, e la griglia del confronto a `grid-cols-4` con una settantina per colonna. Quindi le due schede restano schede — sono le due possibilità del §4.1 — e `ImportFlow` sta **sotto**, a tutta larghezza.

Secondo, il **titolo dopo l'import**. Prima `ImportFlow` sostituiva l'intera schermata; ora è incorniciato, quindi senza avviso la cornice continuerebbe a dire «Servono i giocatori» e a offrire «Scarica il listone — non ancora disponibile» sopra un rapporto che dice che i giocatori sono arrivati. È a questo che serve `onImported`.

```tsx
import { useState } from 'react'
import ImportFlow from './ImportFlow'

/**
 * Onboarding dati, document 2 §4.1: one screen, two possibilities, no suggested
 * preference.
 *
 * The download half belongs to T7b — the manifest lives in a private repo behind
 * a build-injected token, and until that exists there is no URL to point at. It
 * is shown anyway, and says so: document 4 §9 already treats the XLSX as a
 * complete alternative route rather than a fallback, so a screen offering only
 * one of the two would be describing the app wrongly rather than describing it
 * early.
 *
 * Il flusso d'import non vive piu' qui: e' `ImportFlow`, che monta anche la
 * sezione Dati del §4.12. Questa schermata e' la cornice e le due proposte.
 */
export default function Onboarding({ onDone }: { onDone: () => void }): JSX.Element {
  const [fatto, setFatto] = useState(false)

  return (
    <div className="min-h-screen bg-surface text-fg">
      <div className="mx-auto max-w-3xl px-6 py-12">
        <h1 className="font-display text-heading font-medium">
          {fatto ? 'Listone importato' : 'Servono i giocatori'}
        </h1>

        {/* Le due possibilita' spariscono a import riuscito: offrire un
            download non disponibile sopra un rapporto che dice che i giocatori
            ci sono gia' descriverebbe un'app che non esiste. */}
        {!fatto && (
          <>
            <p className="mt-2 text-base text-fg-muted">
              Fanta Help parte da un listone di Serie A. Puoi scaricarlo o importarlo da un file.
            </p>

            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {/* Present and honest about itself, rather than absent. T7b turns it on. */}
              <section className="rounded-md border border-line bg-surface-panel p-4">
                <h2 className="text-title font-medium text-fg-muted">Scarica il listone</h2>
                <p className="mt-1 text-base text-fg-muted">
                  Non ancora disponibile: arriva col collegamento alla repo del listone. Intanto usa
                  il file XLSX di Fantacalcio.it.
                </p>
                <button
                  className="mt-4 rounded-md border border-line px-3 py-1.5 text-base text-fg-muted disabled:opacity-40"
                  disabled
                >
                  Scarica
                </button>
              </section>

              <section className="rounded-md border border-line bg-surface-panel p-4">
                <h2 className="text-title font-medium">Importa un file</h2>
                <p className="mt-1 text-base text-fg-muted">
                  Le quotazioni scaricate da Fantacalcio.it, in formato XLSX. Il bottone e'
                  qui sotto.
                </p>
              </section>
            </div>
          </>
        )}

        {/* Fratello della griglia e non figlio: l'anteprima ha una `dl` a due
            colonne e una griglia di quattro cifre, e dentro mezza larghezza
            diventano illeggibili. Misurato come regola, non come stima: il
            contenitore e' `max-w-3xl`, cioe' 768px meno 48 di padding. */}
        <div className="mt-6">
          <ImportFlow doneLabel="Continua" onDone={() => onDone()} onImported={() => setFatto(true)} />
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 3: Typecheck**

Esegui: `npm run typecheck && npm test`

Atteso: PASS entrambi.

- [ ] **Step 4: Guardalo nell'app**

Esegui: `bash .claude/skills/prova-pacchetto/run.sh dev`

L'onboarding compare solo con zero stagioni, e il database di sviluppo ne ha una. Per vederlo, lavora su una **copia** di `userData` — `cp -R` in `<dir> (dev)`, poi `--user-data-dir`, come fa lo script — con il database svuotato. Il dialogo nativo blocca il thread e da DevTools non si chiude: qui si guarda solo che la schermata si disegni; il flusso vero è già provato dal task 4 sul servizio.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/features/data/ImportFlow.tsx src/renderer/src/features/data/Onboarding.tsx
```

```bash
git commit -m "Il flusso d'import smette di appartenere all'onboarding

Onboarding ne era l'unico proprietario e non era riusabile: cornice a
tutto schermo e un onDone che serviva solo a rifare una query. Finché
stava lì, «rigenerabile in qualunque momento» era impossibile per
costruzione — la schermata compare solo con zero stagioni.

Estratto senza cornice, lo montano in due: l'onboarding del documento 2
§4.1 e la sezione Dati del §4.12. Erano lo stesso flusso, e sarebbero
diventati due copie che divergono al primo cambiamento — di copie di
questo flusso ce n'erano già due, con useImportSession.

Il confronto si disegna come etichette e cifre e non come frase: «9
nuovi» e «1 nuovi» sono lo stesso ramo, e in questa repo il sostantivo
accanto a una cifra ha discordato da tre codici diversi in tre task di
fila.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 7: Chi è sparito, e quali squadre ce l'avevano

Il segnale `delisted` arriva già allo schermo in sei punti — `RosterGrid`, `RosterBoard`, `AssignPanel`, `review/Row`, `PlayersView`, `PlayerDetail` — ma **una cella per volta**. Nessuna vista risponde a «dopo questo import, chi ha perso chi». È la domanda di gennaio, ed è una join.

Il confine con B: qui è il **resoconto di un import**, il momento in cui la notizia nasce. La vista permanente dello stato delle rose, e ogni conseguenza — svincolo, rimborso, riacquisto — è B.

**Files:**
- Create: `src/main/services/delisted.ts`
- Modify: `src/shared/contracts.ts`
- Modify: `src/main/ipc/handlers.ts`

**Interfaces:**
- Consumes: niente.
- Produces: il canale `dataset.affected`, input `{ seasonId }`. Il task 8 lo chiama.

- [ ] **Step 1: Dichiara il canale**

In `src/shared/contracts.ts`, dopo `dataset.import`:

```ts
  /**
   * Chi è uscito dal listone di una stagione, e in che rose si trova.
   *
   * Esiste per il resoconto di un import: `delisted_at` è un fatto sul
   * giocatore, e la domanda che conta dopo un reimport di gennaio è di chi era.
   * Il segnale arriva già allo schermo in sei viste, ma una cella per volta.
   *
   * Sola lettura e nessuna conseguenza: svincolo, rimborso e riacquisto sono
   * un altro lavoro. Qui si guarda.
   */
  'dataset.affected': {
    input: z.object({ seasonId: z.string() }),
    output: z.object({
      /** Quanti giocatori della stagione portano un `delisted_at`, in tutto. */
      delisted: z.number().int(),
      leagues: z.array(
        z.object({
          leagueId: z.number().int(),
          leagueName: z.string(),
          status: LEAGUE_STATUS,
          teams: z.array(
            z.object({
              teamId: z.number().int(),
              teamName: z.string(),
              players: z.array(
                z.object({
                  playerId: z.number().int(),
                  name: z.string(),
                  /**
                   * Il prezzo pagato, che e' l'unica cosa oltre al nome che
                   * questo resoconto stampa. Il ruolo dello slot non c'e':
                   * nessuno lo legge, e un campo che nessuno legge e'
                   * indistinguibile da un campo rotto.
                   */
                  price: z.number().int(),
                }),
              ),
            }),
          ),
        }),
      ),
    }),
  },
```

`LEAGUE_STATUS` è già definito in questo file, a `contracts.ts:194`. Se questo blocco viene inserito **prima** di quella riga il typecheck fallisce con «usata prima della dichiarazione»: `dataset.affected` va dentro l'oggetto `contracts`, che comincia dopo.

- [ ] **Step 2: Esegui la prova di copertura e guardala fallire**

Esegui: `npm test -- coverage.test.ts`

Atteso: FAIL con `['dataset.affected']` nella differenza.

- [ ] **Step 3: Scrivi il servizio**

Crea `src/main/services/delisted.ts`:

```ts
import { and, eq, isNotNull, sql } from 'drizzle-orm'
import type { Input, Output } from '@shared/contracts'
import type { Db } from '../db/client'
import { fantaTeam, league, player, purchase } from '../db/schema'

/**
 * Chi è uscito dal listone di una stagione, raggruppato per lega e per squadra.
 *
 * Una query e un raggruppamento in memoria: le righe sono al massimo quante le
 * rose di quella stagione, cioè poche centinaia, e tre `group by` annidati in
 * SQL costerebbero più di quanto rendano.
 *
 * Il filtro sulla stagione sta sul **giocatore** e non sulla lega, ed è la
 * trappola di questo file: `identity_key` è `fc-<sourceId>` ed è la stessa in
 * ogni stagione, quindi una ricerca che non filtra per stagione aggancia
 * l'annata sbagliata appena ci sono due listoni installati. Qui si passa da
 * `player.season_id`, che è la colonna vera.
 */
export function affectedByDelisting(
  input: Input<'dataset.affected'>,
  db: Db,
): Output<'dataset.affected'> {
  const total = db
    .select({ n: sql<number>`count(*)` })
    .from(player)
    .where(and(eq(player.seasonId, input.seasonId), isNotNull(player.delistedAt)))
    .get()

  const rows = db
    .select({
      leagueId: league.id,
      leagueName: league.name,
      status: league.status,
      teamId: fantaTeam.id,
      teamName: fantaTeam.name,
      teamOrder: fantaTeam.orderIndex,
      playerId: player.id,
      name: player.name,
      price: purchase.price,
    })
    .from(purchase)
    .innerJoin(player, eq(purchase.playerId, player.id))
    .innerJoin(fantaTeam, eq(purchase.fantaTeamId, fantaTeam.id))
    .innerJoin(league, eq(purchase.leagueId, league.id))
    .where(and(eq(player.seasonId, input.seasonId), isNotNull(player.delistedAt)))
    .all()

  const leagues: Output<'dataset.affected'>['leagues'] = []
  for (const r of rows) {
    let l = leagues.find((x) => x.leagueId === r.leagueId)
    if (!l) {
      l = {
        leagueId: r.leagueId,
        leagueName: r.leagueName,
        status: r.status as Output<'dataset.affected'>['leagues'][number]['status'],
        teams: [],
      }
      leagues.push(l)
    }
    let t = l.teams.find((x) => x.teamId === r.teamId)
    if (!t) {
      t = { teamId: r.teamId, teamName: r.teamName, players: [] }
      l.teams.push(t)
    }
    t.players.push({ playerId: r.playerId, name: r.name, price: r.price })
  }

  // L'ordine delle squadre è quello della lega — `order_index`, l'ordine di
  // chiamata — e non quello in cui la join le ha incontrate, che è l'ordine
  // degli acquisti e non vuol dire niente per chi legge.
  const ordine = new Map(rows.map((r) => [r.teamId, r.teamOrder]))
  for (const l of leagues) {
    l.teams.sort((a, b) => (ordine.get(a.teamId) ?? 0) - (ordine.get(b.teamId) ?? 0))
    for (const t of l.teams) {
      t.players.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    }
  }
  leagues.sort((a, b) => a.leagueId - b.leagueId)

  return { delisted: total?.n ?? 0, leagues }
}
```

- [ ] **Step 4: Registra l'handler**

In `src/main/ipc/handlers.ts`, l'import in cima:

```ts
import { affectedByDelisting } from '../services/delisted'
```

e l'handler, accanto a `dataset.import`:

```ts
  'dataset.affected': (input, ctx) => affectedByDelisting(input, ctx.db),
```

- [ ] **Step 5: Typecheck e test**

Esegui: `npm run typecheck && npm test`

Atteso: PASS entrambi, `coverage.test.ts` verde.

Questo servizio importa solo `drizzle-orm` e lo schema, mai `electron`: `coverage.test.ts` carica `handlers.ts` su Node puro e tirerebbe dentro anche questo file. Se la suite muore con un errore che parla d'altro, è qui che ha toccato `electron`.

- [ ] **Step 6: Provalo su un database vero**

Nello stesso harness. **Il caso da guardare non esiste nei dati di sviluppo** — lì `delisted` è 0 su 524 — quindi una query sbagliata risponderebbe `[]` e sembrerebbe giusta: il fissato va costruito.

```ts
import { and, eq, sql } from 'drizzle-orm'
import { affectedByDelisting } from '/home/edoardocicognani/Code/fanta-help/src/main/services/delisted'

// ↓↓ QUESTE RIGHE VANNO DENTRO il `void (async () => { … })()` del task 2.
//    Al primo livello esbuild muore: «Top-level await … cjs output format».
await importListone({ filePath: XLSX, seasonId: '2026-27' }, ctx)

const l = db.insert(schema.league).values({
  uuid: randomUUID(), name: 'Fanta fotta', seasonId: '2026-27', mode: 'classic',
  auctionFormat: 'call', status: 'closed', createdAt: 1, updatedAt: 1,
}).returning({ id: schema.league.id }).get()

const sq = db.insert(schema.fantaTeam).values({
  uuid: randomUUID(), leagueId: l.id, name: 'I Rossoneri', orderIndex: 0, isMine: 1,
}).returning({ id: schema.fantaTeam.id }).get()

// Due giocatori veri del listone, comprati, e poi usciti dal listone.
const due = db.select({ id: schema.player.id, name: schema.player.name })
  .from(schema.player).where(eq(schema.player.seasonId, '2026-27')).limit(2).all()

due.forEach((g, i) => {
  db.insert(schema.purchase).values({
    uuid: randomUUID(), leagueId: l.id, fantaTeamId: sq.id, playerId: g.id,
    price: 47 + i, slotRole: 'A', sequence: i, createdAt: 1, updatedAt: 1,
  }).run()
})
db.run(sql`update player set delisted_at = 1 where id in (${due[0].id}, ${due[1].id})`)

console.log(JSON.stringify(affectedByDelisting({ seasonId: '2026-27' }, db), null, 1))

// E il caso che la trappola dell'identity_key nomina: la stessa chiave esiste
// in ogni stagione, quindi una query che non filtra per stagione aggancerebbe
// l'annata sbagliata. Con un solo listone installato non si vede.
console.log('altra stagione:', JSON.stringify(affectedByDelisting({ seasonId: '2025-26' }, db).delisted))
```

Atteso: `delisted: 2`, una lega «Fanta fotta», una squadra «I Rossoneri», due giocatori coi prezzi 47 e 48, ordinati per nome. E `altra stagione: 0`.

**Con `delisted: 0` e `leagues: []` la prova non ha provato niente**: il fissato non è stato applicato, e il silenzio di una query è indistinguibile da una query sbagliata.

- [ ] **Step 7: Commit**

```bash
git add src/main/services/delisted.ts src/shared/contracts.ts src/main/ipc/handlers.ts
```

```bash
git commit -m "Chi è uscito dal listone, e in che rose si trova

delisted arrivava già allo schermo in sei viste, ma una cella per volta:
nessuna rispondeva a «dopo questo import, chi ha perso chi», che è la
domanda di gennaio ed è una join.

Sola lettura e nessuna conseguenza: svincolo, rimborso e riacquisto sono
un altro lavoro. Qui è il resoconto di un import, il momento in cui la
notizia nasce.

Il filtro sulla stagione sta sul giocatore e non sulla lega: identity_key
è fc-<sourceId> ed è la stessa in ogni stagione, quindi una ricerca che
non filtra per stagione aggancia l'annata sbagliata appena ci sono due
listoni installati — e con una sola non si vede.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 8: `Impostazioni → Dati`, la porta che mancava

`SettingsView` è 228 righe con **una** sola `<section>` dentro un `max-w-4xl` scritto a mano: nessuna navigazione interna, nessun sotto-instradamento. Il documento 2 §3 le assegna quattro sottosezioni e il §4.12:331 descrive Dati parola per parola. Era progettata e non costruita.

**Files:**
- Create: `src/renderer/src/features/settings/UpdatesSection.tsx` (spostamento)
- Create: `src/renderer/src/features/settings/DataSection.tsx`
- Modify: `src/renderer/src/features/settings/SettingsView.tsx`
- Modify: `src/renderer/src/App.tsx`

**Interfaces:**
- Consumes: `<ImportFlow doneLabel onDone />` dal task 6; `dataset.pick` dal task 5; `force` su `dataset.import` dal task 3; `dataset.affected` dal task 7.
- Produces: le rotte `/impostazioni/dati` e `/impostazioni/aggiornamenti`.

- [ ] **Step 1: Sposta `Updates` e `Notes` in un file loro**

Crea `src/renderer/src/features/settings/UpdatesSection.tsx` e spostaci **verbatim** le due funzioni `Updates` e `Notes` da `SettingsView.tsx` (`:41-228`), più le costanti `PRIMARY` e `SECONDARY` e gli import che servono. Il componente esportato di default legge da sé quello che oggi riceve come prop:

```tsx
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { call, IpcError } from '@/lib/ipc'
import { errorMessages } from '@shared/errors'
import type { UpdateStatus } from '@shared/contracts'
import { useUpdateStatus } from './useUpdateStatus'

const PRIMARY =
  'rounded-md bg-surface-raised px-3 py-1.5 text-base text-fg hover:bg-line disabled:opacity-40'
const SECONDARY =
  'rounded-md border border-line px-3 py-1.5 text-base text-fg-muted hover:text-fg disabled:opacity-40'

/**
 * La sottosezione Aggiornamenti del §4.12 — T20, spostata qui intatta quando
 * Impostazioni ha smesso di essere una pagina sola.
 */
export default function UpdatesSection(): JSX.Element {
  const instance = useQuery({ queryKey: ['app.instance'], queryFn: () => call('app.instance') })
  const status = useUpdateStatus()

  return (
    <section>
      <h2 className="text-title font-medium">Aggiornamenti</h2>
      <Updates status={status} version={instance.data?.version ?? null} />
    </section>
  )
}
```

**Le due funzioni si spostano senza toccarne una riga.** Ogni riga di quel codice ha sopra un commento che dice cosa è stato misurato nell'app: `idle` che non dice «Non ho ancora controllato», la barra che è l'unica dell'app, il `—` che non entra in una frase corrente. Riscriverle mentre le si sposta è come si perde quel lavoro.

- [ ] **Step 2: Riduci `SettingsView` a un guscio**

Sostituisci **tutto** `src/renderer/src/features/settings/SettingsView.tsx` con:

```tsx
import { NavLink, Outlet } from 'react-router-dom'
import { useUpdateStatus } from './useUpdateStatus'

/**
 * Impostazioni, il guscio.
 *
 * Le sezioni sono quattro nel §3 — Dati, Aggiornamenti, Aspetto, Backup — e ne
 * esistono due. Aspetto e Backup restano annunciate e spente, come fa già la
 * barra laterale con le sezioni di lega: dirle assenti sarebbe falso, disegnarle
 * a metà direbbe che sono fatte.
 *
 * Della sezione Dati del §4.12 esiste la metà dell'import. L'altra metà — la
 * chiave API con la quota residua — è T19: non c'è nessun canale
 * `app.settings.*` e nessuna tabella di impostazioni dove mettere una chiave.
 *
 * Non ha una lega: come Giocatori, sta fuori dal gruppo di viste che una lega
 * possiede.
 */
export default function SettingsView(): JSX.Element {
  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <h1 className="font-display text-heading font-medium">Impostazioni</h1>

      <nav className="mt-4 flex gap-1 border-b border-line">
        <Tab to="dati" label="Dati" />
        <Tab to="aggiornamenti" label="Aggiornamenti" />
        <Spenta label="Aspetto" />
        <Spenta label="Backup" />
      </nav>

      <div className="mt-6">
        <Outlet />
      </div>
    </div>
  )
}

function Tab({ to, label }: { to: string; label: string }): JSX.Element {
  const status = useUpdateStatus()
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `-mb-px flex items-center gap-1.5 border-b-2 px-3 py-1.5 text-base ${
          isActive
            ? 'border-fg text-fg'
            : 'border-transparent text-fg-muted hover:text-fg'
        }`
      }
    >
      {label}
      {/* Lo stesso pallino della barra laterale, e per la stessa ragione: chi
          entra qui dal pallino deve vedere dove continuare. */}
      {label === 'Aggiornamenti' && status.state === 'ready' && (
        <>
          <span className="inline-block size-1.5 shrink-0 rounded-full bg-fg" />
          <span className="sr-only"> — un aggiornamento è pronto</span>
        </>
      )}
    </NavLink>
  )
}

/**
 * Annunciata e non attiva, come le sezioni di lega non pronte della barra.
 *
 * `aria-disabled` e non il solo colore: su uno `<span>` il colore è tutto il
 * segnale, e chi non lo vede non ha niente. `cursor-default` non serve — su uno
 * `<span>` è già il valore predefinito, e la regola del cursore a mano sta una
 * volta sola in `base.css` per ciò su cui si clicca.
 */
function Spenta({ label }: { label: string }): JSX.Element {
  return (
    <span
      aria-disabled="true"
      className="-mb-px border-b-2 border-transparent px-3 py-1.5 text-base text-fg-disabled"
    >
      {label}
      <span className="sr-only"> — non ancora disponibile</span>
    </span>
  )
}
```

- [ ] **Step 3: Scrivi la sezione Dati**

Crea `src/renderer/src/features/settings/DataSection.tsx`:

```tsx
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Figure from '@/components/Figure'
import ImportFlow from '@/features/data/ImportFlow'
import { call, IpcError } from '@/lib/ipc'
import { errorMessages } from '@shared/errors'
import { LEAGUE_STATUSES } from '@shared/domain'
import type { Output } from '@shared/contracts'

const PRIMARY =
  'rounded-md bg-surface-raised px-3 py-1.5 text-base text-fg hover:bg-line disabled:opacity-40'

/**
 * I cinque stati di lega in italiano, per la riga del resoconto.
 *
 * La chiave si prende da `LEAGUE_STATUSES`, che e' la lista canonica di
 * `domain.ts`, e non da un'uscita IPC: cosi' aggiungere uno stato rompe qui il
 * typecheck invece di lasciare una riga senza etichetta.
 */
const LEAGUE_STATE: Record<(typeof LEAGUE_STATUSES)[number], string> = {
  setup: '· in preparazione',
  pre_auction: '· pronta per l’asta',
  auction: '· asta in corso',
  review: '· in revisione',
  closed: '· chiusa',
}

/**
 * Impostazioni → Dati, documento 2 §4.12:331: «Versione del listone installata,
 * data, numero di giocatori. […] Sotto, il bottone per importare un XLSX».
 *
 * È la porta che mancava. Finché l'import viveva solo dentro l'onboarding —
 * reso solo quando `dataset.list` risponde con zero stagioni — «rigenerabile in
 * qualunque momento» era impossibile per costruzione, e nessuna riga di
 * servizio era da cambiare per ottenerlo.
 *
 * Quello che il §4.12 chiede e non c'è: la nota del manifest su una versione
 * più recente, che arriva con T7b insieme al download; e la chiave API con la
 * quota, che è T19.
 */
export default function DataSection(): JSX.Element {
  const qc = useQueryClient()
  const seasons = useQuery({ queryKey: ['dataset.list'], queryFn: () => call('dataset.list') })
  // Rimonta `ImportFlow` da capo dopo un import: tiene il suo stato in `useState`
  // e senza questo resterebbe sul rapporto precedente.
  const [round, setRound] = useState(0)

  const installed = seasons.data ?? []
  // L'ultima, come fanno l'onboarding e la vista Giocatori: `dataset.list`
  // ordina per stagione, non per rowid.
  const current = installed.at(-1) ?? null

  // Il resoconto per squadra vive QUI e non dentro «Listone installato»: la
  // spec §3.2 lo assegna al resoconto di un import, che e' il momento in cui la
  // notizia nasce, e non a una vista permanente dello stato delle rose — quella
  // e' il lavoro B, insieme a svincolo, rimborso e riacquisto. Montarlo a
  // riposo sarebbe costruire meta' di B senza dirlo.
  const [appenaImportata, setAppenaImportata] = useState<string | null>(null)

  const afterImport = (seasonId: string): void => {
    void qc.invalidateQueries({ queryKey: ['dataset.list'] })
    void qc.invalidateQueries({ queryKey: ['dataset.affected'] })
    void qc.invalidateQueries({ queryKey: ['player.list'] })
    void qc.invalidateQueries({ queryKey: ['league.list'] })
    setAppenaImportata(seasonId)
    setRound((n) => n + 1)
  }

  return (
    <div className="space-y-8">
      <section>
        <h2 className="text-title font-medium">Listone installato</h2>
        {current === null ? (
          <p className="mt-2 text-base text-fg-muted">
            Nessuna stagione installata. Importa un listone per cominciare.
          </p>
        ) : (
          <Installato season={current} />
        )}
      </section>

      <section>
        <h2 className="text-title font-medium">Importa un listone XLSX</h2>
        <p className="mt-1 text-base text-fg-muted">
          Le quotazioni scaricate da Fantacalcio.it. Aggiorna quotazioni, ruoli e squadre, e
          lascia lo storico dov’è.
        </p>
        <ImportFlow
          key={round}
          doneLabel="Fatto"
          onDone={(report) => afterImport(report.seasonId)}
        />
      </section>

      <section>
        <h2 className="text-title font-medium">Importa un dataset completo</h2>
        <p className="mt-1 text-base text-fg-muted">
          La cartella prodotta da <code>npm run dataset:build</code>, che porta anche lo storico
          delle statistiche e gli identificativi esterni.
        </p>
        <ImportaDataset onDone={afterImport} />
      </section>

      {/* Solo dopo un import, e nominando la stagione che e' appena cambiata. */}
      {appenaImportata !== null && <Usciti seasonId={appenaImportata} />}
    </div>
  )
}

function Installato({ season }: { season: Output<'dataset.list'>[number] }): JSX.Element {
  const affected = useQuery({
    queryKey: ['dataset.affected', season.id],
    queryFn: () => call('dataset.affected', { seasonId: season.id }),
  })
  const inListone =
    season.playersByRole.P + season.playersByRole.D + season.playersByRole.C + season.playersByRole.A

  return (
    <>
      {/* Etichette e cifre, non una frase: «1 giocatori» è il difetto che in
          questa repo è uscito da tre codici diversi in tre task di fila, e una
          colonna di valori in minuscolo lo toglie per costruzione. */}
      <dl className="mt-3 grid grid-cols-2 gap-3 text-base sm:grid-cols-4">
        <div>
          <dt className="label text-micro text-fg-muted">stagione</dt>
          <dd>{season.label}</dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">versione</dt>
          <dd>{season.datasetVersion}</dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">importato</dt>
          <dd>{new Date(season.importedAt).toLocaleDateString('it-IT')}</dd>
        </div>
        <div>
          <dt className="label text-micro text-fg-muted">nel listone</dt>
          <dd><Figure value={inListone} /></dd>
        </div>
        {/* A riposo il conteggio e' tutto cio' che si dice: chi sia uscito e in
            che rose e' il resoconto di un import, non lo stato permanente. */}
        <div>
          <dt className="label text-micro text-fg-muted">fuori dal listone</dt>
          <dd><Figure value={affected.data?.delisted ?? 0} /></dd>
        </div>
      </dl>

    </>
  )
}

/**
 * Chi non e' piu' nel listone, e in che rose si trova. Il resoconto di un
 * import, non una vista permanente: la spec §3.2 tiene quel confine, perche'
 * lo stato delle rose rispetto al listone corrente — e ogni conseguenza:
 * svincolo, rimborso, riacquisto — e' il lavoro B.
 */
function Usciti({ seasonId }: { seasonId: string }): JSX.Element | null {
  const affected = useQuery({
    queryKey: ['dataset.affected', seasonId],
    queryFn: () => call('dataset.affected', { seasonId }),
  })
  if (!affected.data || affected.data.delisted === 0) return null
  const d = affected.data

  return (
    <section className="rounded-md border border-line bg-surface-panel p-4">
      <h2 className="text-title font-medium">
        Fuori dal listone <Figure value={d.delisted} />
      </h2>

      {d.leagues.length === 0 ? (
        <p className="mt-2 text-base text-fg-muted">
          {d.delisted === 1
            ? 'Non e\u2019 in nessuna rosa.'
            : 'Nessuno di loro e\u2019 in una rosa.'}
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {d.leagues.map((l) => (
            <li key={l.leagueId}>
              {/* Lo stato della lega non e' decorazione: se l'asta e' ancora
                  in corso a questa perdita si puo' rimediare adesso, se e'
                  chiusa no. Un elenco che non lo dice fa sembrare i due casi
                  la stessa cosa. */}
              <p className="text-base font-medium">
                {l.leagueName}{' '}
                <span className="text-fg-muted">{LEAGUE_STATE[l.status]}</span>
              </p>
              <ul className="mt-1 space-y-0.5">
                {l.teams.map((sq) => (
                  <li key={sq.teamId} className="text-base text-fg-muted">
                    {sq.teamName}:{' '}
                    {sq.players.map((g, i) => (
                      <span key={g.playerId}>
                        {i > 0 && ', '}
                        {g.name}{' '}
                        {/* Il prezzo pagato e' denaro, e in quest'app ogni
                            credito passa da Figure: l'ambra e' il denaro e
                            nient'altro (documento 7 §15). Dentro una template
                            string non sarebbe ne' ambra ne' allineato. */}
                        <Figure value={g.price} kind="money" />
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function ImportaDataset({ onDone }: { onDone: (seasonId: string) => void }): JSX.Element {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<Output<'dataset.import'> | null>(null)

  async function run(force: boolean): Promise<void> {
    setError(null)
    try {
      const chosen = await call('dataset.pick')
      if (!chosen) return // annullato: non è un errore
      setBusy(true)
      const fatto = await call('dataset.import', { dir: chosen.dir, force })
      setReport(fatto)
      onDone(fatto.seasonId)
    } catch (e) {
      setError(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="mt-4 flex gap-2">
        <button className={PRIMARY} onClick={() => void run(false)} disabled={busy}>
          {busy ? 'Importo…' : 'Scegli la cartella'}
        </button>
        {/* Il secondo bottone esiste perché una sezione che si chiama «rigenera»
            deve poter riscrivere anche una versione identica: senza, l'unica
            risposta possibile a «rifallo» è «è già aggiornato». */}
        <button className={PRIMARY} onClick={() => void run(true)} disabled={busy}>
          Reimporta comunque
        </button>
      </div>
      {/* Niente attributo `title`: il documento 7 lo vieta in §10 e di nuovo in
          §15 «né per nient'altro», e l'app aveva appena finito di toglierne
          l'ultimo (vedi il commento a RosterGrid.tsx:290). Nemmeno il Tooltip
          di shadcn, che è il meccanismo delle sigle e §10 lo spegne in asta:
          qui lo spazio c'è, e «dove c'è spazio non si abbrevia». */}
      <p className="mt-1 text-base text-fg-muted">
        «Reimporta comunque» riscrive anche se la versione è la stessa.
      </p>

      {error && <p className="mt-3 text-base text-blocking">{error}</p>}

      {report &&
        (report.upToDate ? (
          <p className="mt-3 text-base text-fg-muted">
            {report.seasonId} è già alla versione {report.version}.
          </p>
        ) : (
          <>
            <p className="mt-3 text-base text-fg-muted">
              {report.seasonId} aggiornata alla versione {report.version}.
            </p>
            {/* Etichette e cifre, non una frase, per la stessa ragione delle
                altre due volte in questo file: qui le cifre sono DUE e
                indipendenti, quindi una frase avrebbe quattro combinazioni di
                concordanza e ne sbaglierebbe tre. «1 giocatori, 1 righe di
                storico» e' il difetto che in questa repo e' uscito da tre
                codici diversi in tre task di fila. */}
            <dl className="mt-2 grid grid-cols-2 gap-3 text-base sm:grid-cols-4">
              <div>
                <dt className="label text-micro text-fg-muted">giocatori</dt>
                <dd><Figure value={report.added + report.updated} /></dd>
              </div>
              <div>
                <dt className="label text-micro text-fg-muted">storico</dt>
                <dd><Figure value={report.stats} /></dd>
              </div>
            </dl>
          </>
        ))}
    </div>
  )
}
```

- [ ] **Step 4: Aggiungi le sottorotte**

In `src/renderer/src/App.tsx`, aggiungi agli import:

```ts
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import DataSection from './features/settings/DataSection'
import UpdatesSection from './features/settings/UpdatesSection'
```

e sostituisci la rotta di Impostazioni:

```tsx
              <Route path="/impostazioni" element={<SettingsView />}>
                {/* L'indice va agli Aggiornamenti e non ai Dati, benché il §3
                    elenchi Dati per primo: la voce della barra laterale porta un
                    pallino quando un aggiornamento è pronto, e atterrare altrove
                    prometterebbe una cosa e ne mostrerebbe un'altra. */}
                <Route index element={<Navigate to="aggiornamenti" replace />} />
                <Route path="dati" element={<DataSection />} />
                <Route path="aggiornamenti" element={<UpdatesSection />} />
              </Route>
```

- [ ] **Step 5: Typecheck e test**

Esegui: `npm run typecheck && npm test`

Atteso: PASS entrambi.

- [ ] **Step 6: Guardalo nell'app, su una copia**

`run.sh dev` non prende `--user-data-dir`: lancia sul database di sviluppo vero. Per lavorare su una copia si **parte da lui e si varia**, che è la regola del CLAUDE.md — riscrivere il lancio a mano perde in silenzio le trappole d'avvio (`env -u ELECTRON_RUN_AS_NODE` su tutte).

```bash
BASE=/tmp/prova-dati
# `index.ts:27` fa `app.setPath('userData', `${app.getPath('userData')} (dev)`)`,
# e `--user-data-dir=$BASE` rende `app.getPath('userData')` uguale a `$BASE`.
# Quindi il main scrive in «$BASE (dev)», che e' una cartella SORELLA di $BASE,
# non una figlia. La copia va li'. Sbagliando — per esempio copiando in
# "$BASE/Fanta Help (dev)" — l'app parte su un database NUOVO E VUOTO:
# `league.list` torna [] e sembra che la copia non sia riuscita.
rm -rf "$BASE" "$BASE (dev)"
cp -R ~/".config/Fanta Help (dev)" "$BASE (dev)"
npm run build
env -u ELECTRON_RUN_AS_NODE node_modules/electron/dist/$(cat node_modules/electron/path.txt) \
  . --user-data-dir="$BASE" --remote-debugging-port=9222
```

Verifica che la copia sia servita **prima** di guardare qualunque altra cosa: se la barra laterale non elenca nessuna lega, sei su un database vuoto e tutto quello che vedi dopo non vale niente.

Ogni import fa un backup e `BACKUPS_KEPT` vale 10 (`backup.ts:23`): dieci prove sul database vero porterebbero via ogni backup precedente, **quello dell'asta compreso**. È l'unica ragione per cui questa copia non è facoltativa.

Da guardare: che `/impostazioni` mandi agli Aggiornamenti; che la scheda Dati mostri la stagione, la versione e il conteggio; che «Reimporta comunque» ci sia. **Non cliccare i bottoni che aprono un dialogo nativo**: bloccano il thread e da DevTools non si chiudono. Il flusso dietro il dialogo è già provato dai task 4 e 7 sui servizi.

Se la lista sembra ferma o vuota mentre la finestra non è davanti, non è un difetto: a finestra occlusa non partono `requestAnimationFrame` né gli eventi `scroll`. Portala davanti prima di crederci.

- [ ] **Step 7: Commit**

```bash
git add src/renderer/src/features/settings/ src/renderer/src/App.tsx
```

```bash
git commit -m "Impostazioni → Dati esiste, due mesi dopo essere stata progettata

Il documento 2 §3 le assegna quattro sottosezioni e il §4.12:331
descrive Dati parola per parola: versione installata, data, numero di
giocatori, e sotto il bottone per importare un XLSX. SettingsView aveva
una sezione sola dentro un max-w-4xl scritto a mano.

È la porta che mancava, e non c'era nessuna riga di servizio da
cambiare per ottenerla: l'import viveva dentro l'onboarding, che è reso
solo quando dataset.list risponde con zero stagioni.

Updates e Notes si spostano in un file loro senza toccarne una riga:
ogni riga ha sopra un commento che dice cosa è stato misurato nell'app,
e riscriverle mentre le si sposta è come si perde quel lavoro.

L'indice va agli Aggiornamenti benché il §3 elenchi Dati per primo: la
voce della barra laterale porta un pallino quando un aggiornamento è
pronto, e atterrare altrove prometterebbe una cosa e ne mostrerebbe
un'altra.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>"
```

---

### Task 9: I documenti dicono quello che il codice fa

Tre righe delle specifiche descrivono ora un'app diversa da quella che c'è. Il `CLAUDE.md` tratta i documenti come sorgente di verità e un agente li rilegge all'inizio di ogni task: lasciarli indietro fa ripartire il prossimo da una specifica sbagliata.

**Files:**
- Modify: `docs/01-scope-e-modello-dati.md:488`
- Modify: `docs/04-pipeline-dati.md:376`
- Modify: `docs/02-flussi-e-schermate.md:331`
- Modify: `docs/03-architettura.md:251`
- Modify: `docs/dimostrazione.md:175`

**Interfaces:** nessuna.

- [ ] **Step 1: L'invariante 17**

In `docs/01-scope-e-modello-dati.md`, sostituisci la riga 488:

```
17. L'import di un dataset è bloccato negli stati `auction`, `review` e `closed`.
```

con:

```
17. L'import di un dataset è bloccato se **una lega di quella stagione** è in `auction` o `review`.
```

E, subito sotto il paragrafo che comincia con «La 13 nomina tre tabelle», aggiungi:

```
**La 17 diceva di più di quello che intendeva, e per questo non funzionava.**
Comprendeva `closed` e non filtrava per stagione, quindi dalla prima asta chiusa
in poi nessun import era più possibile — per nessuna stagione, per sempre — e
un'asta del 2026-27 bloccava anche il listone del 2025-26. La ragione che il
documento 4 §6 le dà nomina la riconciliazione dei prezzi pagati, che è la
revisione, e il battere, che è l'asta. In `closed` non si riconcilia più niente:
il resoconto è cristallizzato in un file con la propria impronta, che un import
non tocca. Restringerla non l'ha indebolita, l'ha riportata a ciò che dichiara.
```

- [ ] **Step 2: La regola del documento 4 §6**

In `docs/04-pipeline-dati.md`, sostituisci la riga 376:

```
**Bloccato negli stati `auction` e `review`, e solo per le leghe di quella stagione.** Cambiare le quotazioni mentre si riconciliano i prezzi pagati è sbagliato quanto farlo durante l'asta. In `closed` non si riconcilia più niente e il resoconto è già cristallizzato: un import non lo tocca, e bloccarlo lì rendeva l'aggiornamento del listone impossibile per sempre dalla prima asta finita — che è esattamente il caso di gennaio, dopo il mercato invernale.
```

- [ ] **Step 3: Il §4.12**

In `docs/02-flussi-e-schermate.md`, alla riga 331, sostituisci l'ultima frase — «Sotto, il bottone per importare un XLSX.» — con:

```
Sotto, l'import: il bottone per un XLSX di Fantacalcio.it e quello per una cartella di dataset completo. **L'anteprima confronta col listone installato prima di scrivere** — quanti nuovi, quanti aggiornati, chi esce, con i nomi — perché è la sola forma in cui un listone rinumerato si vede finché è ancora reversibile. Chi esce e si trova in una rosa viene nominato per squadra: è il resoconto dell'import, non una vista permanente. La nota del manifest su una versione più recente arriva con T7b, insieme al download; la chiave API con la quota è T19.
```

- [ ] **Step 4: I due posti che citano il messaggio vecchio**

Il testo di `DATASET_LOCKED` è cambiato nel task 2, e due documenti lo riportano per esteso. Trovali con `grep -rn "aggiornare il listone durante" docs/`.

In `docs/03-architettura.md:251`, la tabella dei messaggi. La riga

```
| `DATASET_LOCKED` | Non puoi aggiornare il listone durante un'asta. |
```

diventa — due frasi, perché il messaggio ora ha due rami e la tabella ne elenca uno per riga come già fa per gli altri codici con parametri:

```
| `DATASET_LOCKED` | «{league}» ha un'asta in corso su questa stagione. Aggiorna il listone quando ha finito. |
| `DATASET_LOCKED` (in revisione) | «{league}» è in revisione su questa stagione. Aggiorna il listone quando il resoconto è chiuso. |
```

In `docs/dimostrazione.md:175` non è solo il testo a essere invecchiato: è il **rimedio**. Il paragrafo dice «Con un'asta aperta l'import è rifiutato […] Quindi: prima i dati, poi si apre l'asta. Mai il contrario.» Dopo il task 2 quella regola non vale più — l'import è rifiutato solo mentre si batte o si corregge **quella stagione**, e a lega chiusa passa. Riscrivi il punto elenco:

```
- **Con un'asta in corso su quella stagione l'import è rifiutato.** Torna
  `{ ok: false, error: { code: 'DATASET_LOCKED', message: '«Fanta fotta» ha un'asta in corso su questa stagione. Aggiorna il listone quando ha finito.' } }`.
  A lega chiusa invece passa: il resoconto è già cristallizzato e un import non
  lo tocca. È quello che rende possibile il reimport di gennaio.
```

Questa è la trappola della **nota che invecchia nella direzione comoda**: chi legge `dimostrazione.md` continuerebbe a evitare una cosa che ormai funziona, e non fallisce niente.

- [ ] **Step 5: Controlla di non aver spezzato una tabella**

Esegui:

```bash
for f in docs/01-scope-e-modello-dati.md docs/02-flussi-e-schermate.md docs/04-pipeline-dati.md; do
  jq -n --arg f "$f" --arg c "$(cat "$f")" '{tool_input:{file_path:$f, content:$c}}' | bash .claude/hooks/tabella.sh
done
```

Silenzio atteso — quel hook guarda solo i `CLAUDE.md`, quindi il suo silenzio qui non dimostra niente e non deve essere letto come una conferma. Il controllo vero è rileggere le tre righe cambiate.

- [ ] **Step 6: Commit — ed è questo che porta il trailer della versione**

Nessuno degli otto commit precedenti dichiara un salto, quindi peserebbero tutti `patch`, che è il pavimento e non un default nascosto. Ma questo lavoro aggiunge una sezione dell'interfaccia, due canali IPC e un campo di contratto: è una **minor**. Vince il più alto dell'intervallo, quindi basta dichiararlo una volta, qui, sull'ultimo commit.

```bash
git add docs/01-scope-e-modello-dati.md docs/02-flussi-e-schermate.md docs/03-architettura.md docs/04-pipeline-dati.md docs/dimostrazione.md
```

```bash
git commit -m "I documenti dicono quello che il codice fa

L'invariante 17 diceva di più di quello che intendeva, ed è per questo
che non funzionava: comprendeva closed e non filtrava per stagione,
quindi dalla prima asta chiusa in poi nessun import era più possibile,
per nessuna stagione, per sempre.

Il §4.12 descriveva la sezione Dati da due mesi. Adesso esiste, e la
riga dice anche cosa fa in più: l'anteprima confronta prima di scrivere,
e chi esce dal listone viene nominato per squadra.

Un agente rilegge questi file all'inizio di ogni task. Lasciarli indietro
fa ripartire il prossimo da una specifica sbagliata.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
Release: minor"
```

---

## Alla fine, prima di chiudere

- [ ] **Revisione.** Il `CLAUDE.md` la impone prima di chiudere una fase: agente `revisore-fase`, più `revisore-copy` sui soli testi italiani — la categoria che in questa repo è sfuggita a tre task di fila, e questo lavoro aggiunge una decina di frasi nuove. **Mentre `revisore-fase` gira, non toccare i file:** rivede un albero che si muove e deve riverificare da capo ogni citazione.
- [ ] **Ogni rilievo va verificato contro il codice prima di crederci.** In T1 sette su dieci erano plausibili e falsi. E una toppa scritta su un rilievo non è una toppa provata: in T20 la guardia scritta subito su un difetto verificato non cambiava niente, e l'ha detto solo il rieseguire.
- [ ] **Il pacchetto.** Chiedilo all'utente: `/prova-pacchetto` e `/chiudi-fase` rifiutano l'invocazione del modello di proposito.

## Il piano è tracciato

Questo file e la sua spec stanno in git dal commit che li ha scritti, prima che il task 1 cominci. Non è pedanteria: `untracked-guard` avvisa a ogni commit finché un file nuovo resta fuori dall'indice, e un piano non tracciato produce nove commit di lavoro e nessun documento che li motivi — il `git diff` che una revisione legge non lo vedrebbe. Se `git status` lo mostra ancora come `??`, aggiungilo prima di cominciare.

## Cosa questo piano non fa

Registrato perché non venga scambiato per una dimenticanza.

- **Il download del listone.** Il bottone «Scarica» resta `disabled`: è T7b, e non esiste né URL, né token, né `fetch` nel main.
- **La chiave API con la quota.** T19. Non c'è nessun canale `app.settings.*` né una tabella dove metterla.
- **Aspetto e Backup.** Annunciate e spente nella sotto-navigazione.
- **Nessuna migrazione.** Nessuna colonna nuova, nessuna tabella nuova.
- **Nessuna conseguenza di uno svincolo.** Svincolo, rimborso e prezzo minimo di riacquisto sono il lavoro B; la lega multi-stagione è C.
- **Il rischio degli Id non si chiude.** Nessuno ha mai misurato un secondo listone della stessa stagione, e non esiste un file su cui farlo: la prova del documento 5 fu fatta *fra* stagioni. Il diff nell'anteprima non lo elimina — lo rende visibile prima di scrivere, che è tutto quello che si può fare prima di gennaio.
