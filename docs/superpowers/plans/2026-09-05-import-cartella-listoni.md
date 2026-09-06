# Import di una cartella di listoni — piano d'implementazione

> **Per chi esegue con un agente:** SOTTO-SKILL RICHIESTA: usa
> `superpowers:subagent-driven-development` (consigliata) oppure
> `superpowers:executing-plans` per eseguire questo piano task per task. I passi
> usano le caselle (`- [ ]`) per il tracciamento.

**Obiettivo:** far sì che l'app legga direttamente una cartella di file
`Quotazioni_*.xlsx` e `Statistiche_*.xlsx` scaricati da Fantacalcio.it —
quante stagioni ci sono — e installi il listone più recente con lo storico di
tutte le annate trovate, senza passare dalla pipeline offline.

**Architettura:** una rotta nuova accanto alle due esistenti. Lo schema zod del
foglio Statistiche si sposta in `src/shared`, dove già lo aspetta il `cell`
esportato apposta; un servizio del main scopre i file della cartella, li legge
con `readGrid` iniettato, e scrive con lo stesso blocco che usa l'import del
dataset. L'aggancio fra Quotazioni e Statistiche è per `Id`, cioè fra interi:
nessuna corrispondenza di nomi, mai.

**Stack:** Electron + electron-vite, better-sqlite3 + Drizzle nel main, zod nei
contratti e negli schemi di foglio, exceljs nell'adattatore XLSX, React +
TanStack Query nel renderer, Vitest.

**Spec:** `docs/superpowers/specs/2026-09-05-import-cartella-listoni-design.md`

## Vincoli globali

- **Il database vive solo nel main.** Il renderer non importa Drizzle e parla
  solo con l'API tipizzata via IPC.
- **Le invarianti stanno nei servizi del main, non nell'interfaccia.**
  L'interfaccia disabilita il bottone per cortesia; il servizio rivalida sempre.
- **Ogni tipo è definito una volta sola in `src/shared`**, che non importa mai da
  `main` o `renderer` e non dipende né da Node né dal DOM.
- **Codice, identificatori, commenti e nomi di file in inglese. Testi rivolti
  all'utente in italiano.**
- **Mai eccezioni attraverso il confine IPC**: si rifiuta con
  `raise('CODICE', {…})` da `shared/errors.ts`. I messaggi stanno lì, mai sparsi
  nei componenti.
- **Un messaggio che conta sa contare fino a uno e a zero**, e la concordanza va
  guardata anche fuori dal frammento numerico.
- **Non fare corrispondenze di nomi a runtime.** Questo lavoro non ne fa: aggancia
  per `Id`. Dove un nome viene toccato è solo per **contarlo e dirlo**.
- **Niente dipendenze nuove.** `exceljs` è già in `dependencies`.
- **`npm test`, mai `npx vitest`.** Baseline: **334 test in 16 file**. Un file di
  test che non compila viene *scartato* da Vitest e fa **calare** il totale invece
  di mostrare rossi: guarda il totale.
- **I test girano su Node** e non possono importare `better-sqlite3`, `electron`
  o `src/main/db/`. Quello che va provato contro il database si prova con
  `/prova-servizio`.
- **Due macchine** (Fedora x64, macOS arm64): niente percorsi cablati, niente
  `localeCompare`, `sed -E` e `grep -E`.

## I numeri misurati, che sono la specifica

Misurati sui file veri in `fanta-help-dati/` e `tools/dataset/input/`. Se un
task non li riproduce, è sbagliato anche se compila.

| | |
|---|---|
| colonne di un `Statistiche_*.xlsx` | 18, intestazione alla **riga 2**, `Id` in prima posizione |
| l'intestazione cambia fra stagioni? | **no**, identica in tutti e quattro i file |
| Id delle Quotazioni assenti dalle Statistiche | **0**, su tutte e quattro le stagioni |
| Id cambiati fra stagioni (`dataset:verify-ids`) | **0 su 582 confrontabili** |
| righe rifiutate dallo schema, sulle 2599 righe dei quattro file | **0** |
| il join per solo `Id` contro il dataset compilato | **1417 righe, 0 campi discordi** |
| sulla cartella dell'utente | 531 giocatori, **1413** righe, **407** con storico, 124 senza |

## Struttura dei file

| File | Responsabilità | Stato |
|---|---|---|
| `src/shared/listone.ts` | Lo schema `statistica` e `STATISTICHE_COLUMNS`, accanto a quello delle quotazioni | modificato |
| `src/shared/folder.ts` | Quali file di una cartella sono listoni, di che stagione, e quale è la corrente | **nuovo** |
| `src/main/services/folder-import.ts` | Anteprima e import di una cartella | **nuovo** |
| `src/main/services/dataset-import.ts` | Lo scope del `delete` delle statistiche | modificato |
| `tools/dataset/fantacalcio.ts` | Importa lo schema da `shared` invece di dichiararlo | modificato |
| `src/shared/contracts.ts` | Due canali nuovi | modificato |
| `src/main/ipc/handlers.ts` | I due handler; `chooseDir` prende il titolo | modificato |
| `src/main/index.ts` | `chooseDir(title)` | modificato |
| `src/renderer/src/features/settings/DataSection.tsx` | La sezione nuova, e le tre riordinate | modificato |
| `docs/02`, `docs/04` | La schermata e la regola | modificati |

---

### Task 1: Lo scope del `delete` delle statistiche

Prima di tutto il resto, perche' e' la fondazione su cui poggia l'additivita':
senza, importare due file l'anno prossimo cancella quattro anni di storico.

**File:**
- Modifica: `src/main/services/dataset-import.ts:415-425`

**Interfacce:**
- Consuma: niente.
- Produce: `importDataset` diventa additivo per stagione. Il task 6 ci si appoggia.

- [ ] **Step 1: Guarda cosa fa oggi**

```bash
sed -n '410,430p' src/main/services/dataset-import.ts
```

Cancella per sola `identityKey`, e il commento sopra dice «the table only ever
grows». Col dataset compilato e' vero: porta ogni stagione di ogni giocatore che
nomina, quindi cancellare il giocatore e riscriverlo intero e' la stessa cosa.
Con un file che porta **una stagione sola**, quel `delete` toglie anche le altre.

- [ ] **Step 2: Restringi il `delete` a due condizioni**

Sostituisci il blocco che va da `const statKeys` fino alla chiusura del `for`
che lo segue con:

```ts
    // Scoped to the seasons this file covers, and not to the player alone.
    //
    // With the compiled dataset the two are the same set: it carries every
    // season of every player it names, so wiping the player and rewriting him
    // whole is exactly wiping each of his seasons. With a file that carries ONE
    // season — which is what the folder import produces, and what "next year
    // just import 2027-28" means — deleting by key alone would drop the four
    // seasons the new file says nothing about, in the same transaction, with a
    // report that declares success because it wrote every row the file had.
    //
    // The pipeline cannot produce a partial file, so no test of the old path
    // would ever have caught this.
    //
    // Both conditions, not just the season: a player the file does not name
    // keeps the rows he has, even for a season the file covers. Only what this
    // import is about to restate gets cleared.
    const statSeasons = [...new Set(data.stats.map((s) => s.seasonId))]
    const statKeys = [...new Set(data.stats.map((s) => s.identityKey))]
    for (const batch of chunked(statKeys)) {
      tx.delete(playerSeasonStat)
        .where(
          and(
            inArray(playerSeasonStat.identityKey, batch),
            inArray(playerSeasonStat.seasonId, statSeasons),
          ),
        )
        .run()
    }
```

**`and` va aggiunto all'import da `drizzle-orm`** in cima al file, accanto a
`eq`, `inArray` e `sql`: il typecheck te lo dira'.

- [ ] **Step 3: Riscrivi il commento che questa modifica rende impreciso**

Il commento sopra il blocco dice che la tabella «only ever grows». Resta vero, ma
ora per una ragione diversa: cresce perche' nessuna stagione viene toccata
tranne quelle che il file nomina. Dillo cosi', invece di lasciare una frase
giusta per il motivo sbagliato.

- [ ] **Step 4: Typecheck e test**

```bash
npm run typecheck && npm test
```

Atteso: pulito, **334 test in 16 file**. Questo task non aggiunge test Vitest: la
logica e' una query, e il guardrail vieta a Vitest di toccare il database.

- [ ] **Step 5: Provalo dove si vede, con `/prova-servizio`**

E' l'unico posto in cui questa correzione si osserva. Copia il modello
(`cp .claude/skills/prova-servizio/harness.ts <scratchpad>/h.ts`) e leggi le
quattro trappole prima di scrivere una riga: niente `await` al primo livello
(esbuild impacchetta in CJS e muore con «Top-level await is currently not
supported with the "cjs" output format», che sembra un config rotto);
`prova()` del modello e' **sincrona** e leggerebbe un rifiuto async come
`OK … [object Promise]`; l'harness semina gia' le stagioni `2026-27` e `2025-26`;
le tabelle si scrivono `schema.playerSeasonStat`.

```ts
import { sql } from 'drizzle-orm'
import { importDataset } from '/home/edoardocicognani/Code/fanta-help/src/main/services/dataset-import'

const dctx = { db, backup: async () => '/tmp/finto.db' }
const DIR = `${ROOT}/tools/dataset/output`
const STAGIONI = ['2023-24', '2024-25', '2025-26', '2026-27']

function righe(seasonId: string): number {
  return db.get(sql`select count(*) as n from player_season_stat where season_id = ${seasonId}`).n
}
const quadro = (): string => STAGIONI.map((s) => `${s}=${righe(s)}`).join('  ')

void (async () => {
  await importDataset({ dir: DIR }, dctx)
  console.log('dopo il dataset completo: ', quadro())

  // IL GESTO CHE QUESTO TASK ESISTE PER PROTEGGERE, e va eseguito dal servizio
  // vero: un DELETE scritto qui a mano proverebbe che una query scritta a mano
  // e' scoperchiata, non che lo sia quella di importDataset — stamperebbe le
  // stesse due righe prima e dopo la correzione. Serve un dataset sintetico che
  // porti UNA stagione sola, cioe' esattamente cio' che la pipeline non produce
  // mai e che l'import di una cartella produrra'.
  const { gunzipSync, gzipSync } = await import('node:zlib')
  const { mkdirSync, readFileSync, writeFileSync } = await import('node:fs')
  const { createHash } = await import('node:crypto')

  const pieno = JSON.parse(gunzipSync(readFileSync(`${DIR}/2026-27/v1.json.gz`)).toString())
  const parziale = {
    ...pieno,
    version: 'v2',
    stats: pieno.stats.filter((s: any) => s.seasonId === '2026-27'),
  }
  const FINTO = '/tmp/fanta-parziale'
  mkdirSync(`${FINTO}/2026-27`, { recursive: true })
  const bytes = gzipSync(Buffer.from(JSON.stringify(parziale)))
  writeFileSync(`${FINTO}/2026-27/v2.json.gz`, bytes)
  writeFileSync(`${FINTO}/manifest.json`, JSON.stringify({
    format: 'fanta-help/manifest',
    formatVersion: 1,
    seasons: [{
      seasonId: '2026-27',
      label: 'Serie A 2026/27',
      latest: 'v2',
      versions: [{
        version: 'v2',
        publishedAt: '2026-09-06',
        playerCount: parziale.players.length,
        hasFbref: false,
        hasExternalIds: false,
        url: '2026-27/v2.json.gz',
        sha256: createHash('sha256').update(bytes).digest('hex'),
      }],
    }],
  }))

  console.log('il finto porta', parziale.stats.length, 'righe, tutte 2026-27')
  await importDataset({ dir: FINTO }, dctx)
  console.log('dopo un import di UNA stagione sola:', quadro())
})()
```

Lancia: `bash .claude/skills/prova-servizio/run.sh <scratchpad>/h.ts`

Atteso, e sono le tre righe che contano:

```
dopo il dataset completo:  2023-24=223  2024-25=297  2025-26=373  2026-27=524
il finto porta 524 righe, tutte 2026-27
dopo un import di UNA stagione sola: 2023-24=223  2024-25=297  2025-26=373  2026-27=524
```

**Le prime tre stagioni devono restare ferme.** Senza la correzione la stessa
riga direbbe `2023-24=0  2024-25=0  2025-26=0  2026-27=524`: l'import avrebbe
cancellato 893 righe di storico e restituito un rapporto che dichiara successo.

**Provalo nei due versi prima di crederci.** Rimetti a mano il `delete` vecchio
— la sola `inArray(playerSeasonStat.identityKey, batch)` — rilancia l'harness, e
guarda uscire i tre zeri. Poi rimetti la correzione. Un harness che stampa i
numeri giusti e li stamperebbe anche col codice rotto non prova niente, ed e'
esattamente il modo in cui questa prova era scritta prima: con un `DELETE` a
mano invece che con quello del servizio.

- [ ] **Step 6: Commit**

```bash
git add src/main/services/dataset-import.ts
```

```bash
git commit -m "Le statistiche si cancellano per stagione, non per giocatore

Il delete prima di riscrivere prendeva la sola identityKey. Col dataset
compilato e' corretto: porta ogni stagione di ogni giocatore che nomina,
quindi cancellare il giocatore e riscriverlo intero e' la stessa cosa.

Con un file che porta una stagione sola — quello che l'import di una
cartella produce, e che «l'anno prossimo bastera' importare 2027-28»
vuol dire — toglierebbe le stagioni di cui il file nuovo non dice
niente. Quattro anni di storico, nella stessa transazione, con un
resoconto che dichiara successo perche' ha scritto ogni riga del file.

La pipeline un file parziale non lo produce mai, quindi nessuna prova
della strada vecchia poteva accorgersene.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: Lo schema delle Statistiche si sposta in `shared`

Non si copia: si **sposta**. `src/shared/listone.ts` esporta gia' `cell` con un
docblock che dice perche' — «Exported so the statistiche schema, which only the
pipeline needs, coerces cells by the same rules. Duplicating them is how one file
starts accepting a decimal comma and the other stops». Quel commento va
aggiornato, perche' da questo task in poi non e' piu' vero che serve solo alla
pipeline.

**File:**
- Modifica: `src/shared/listone.ts` (aggiunge `statistica`, `Statistica`, `STATISTICHE_COLUMNS`)
- Modifica: `tools/dataset/fantacalcio.ts` (li importa invece di dichiararli)
- Modifica: `src/shared/listone.test.ts` (i test nuovi)
- Modifica: `tools/dataset/fantacalcio.test.ts` (i test che si spostano)

**Interfacce:**
- Consuma: `cell`, `collectRows`, `LISTONE_MARKERS` — gia' in `listone.ts`.
- Produce: `statistica` (uno `z.ZodType` che trasforma in `Statistica`),
  `STATISTICHE_COLUMNS` (17 stringhe), e il tipo `Statistica` con i campi
  `sourceId, name, team, roleClassic, matchesRated, avgVote, fantaAvg, goals,
  goalsConceded, penaltiesSaved, penaltiesTaken, penaltiesScored,
  penaltiesMissed, assists, yellowCards, redCards, ownGoals`. I task 5 e 6 li
  consumano.

- [ ] **Step 1: Sposta lo schema**

Taglia da `tools/dataset/fantacalcio.ts` il blocco `const statistica = z.object({…}).transform(…)`, `export type Statistica`, e `const STATISTICHE_COLUMNS`, e incollali in `src/shared/listone.ts` **sotto** `quotazione` e `QUOTAZIONI_COLUMNS`, esportando i tre. Il testo resta identico: e' codice che gira gia' e i suoi commenti spiegano cose misurate.

L'unico adattamento: in `listone.ts` i tre coercitori si chiamano gia' `decimal`, `whole`, `filled` nello scope del modulo, quindi la riga `const { decimal, whole, filled } = cell` non serve piu'.

**`CLASSIC_ROLES` va importato da `./domain`**, e `listone.ts` probabilmente lo importa gia': controlla prima di aggiungerlo.

- [ ] **Step 2: Fai importare alla pipeline quello che ha appena ceduto**

In `tools/dataset/fantacalcio.ts`, aggiungi `statistica`, `STATISTICHE_COLUMNS` e il tipo `Statistica` al blocco di import da `@shared/listone` che gia' c'e' alle righe 3-11. `readStatistiche` e l'export `schemas`/`columns` in fondo al file **non cambiano**: continuano a nominare gli stessi identificatori, che ora arrivano da un'altra parte.

- [ ] **Step 3: Aggiorna il docblock di `cell`, che questa modifica rende falso**

Dice «the statistiche schema, which only the pipeline needs». Da adesso lo usano tutti e due. Riscrivilo dicendo che i due schemi vivono accanto e condividono i coercitori — che e' la ragione vera, e vale ancora di piu' ora che i lettori sono due processi diversi.

- [ ] **Step 4: Typecheck**

```bash
npm run typecheck && npm test
```

Atteso: pulito, e **334 test in 16 file** — questo passo non aggiunge ne' toglie test, sposta del codice. Se il totale **cala**, un file di test non compila piu' ed e' stato scartato in silenzio.

- [ ] **Step 5: Scrivi i test che l'app aggiunge e la pipeline non aveva**

In `src/shared/listone.test.ts`. Il caso dello zero delle medie e' gia' coperto in `tools/dataset/fantacalcio.test.ts` e li' resta; questi sono i casi che nascono dal fatto che ora il file lo sceglie un utente invece di uno script.

```ts
const STATISTICHE_HEADERS = [
  'Id', 'R', 'Rm', 'Nome', 'Squadra', 'Pv', 'Mv', 'Fm',
  'Gf', 'Gs', 'Rp', 'Rc', 'R+', 'R-', 'Ass', 'Amm', 'Esp', 'Au',
]

function statRow(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 1, r: 'A', rm: 'Pc', nome: 'Tizio', squadra: 'Inter',
    pv: 3, mv: 6, fm: 7, gf: 2, gs: 0, rp: 0, rc: 1, 'r+': 1, 'r-': 0,
    ass: 1, amm: 2, esp: 0, au: 0, ...over,
  }
}

describe('lo schema delle statistiche', () => {
  /**
   * The header the real files carry has eighteen columns; the schema asks for
   * seventeen. `Rm` — the Mantra role — is in the file and unused here, and
   * `collectRows` has to let it pass rather than treat the sheet as unknown.
   * Measured: all four Statistiche files carry it, in third position.
   */
  it('ignora la colonna Rm, che il file ha e lo schema non chiede', () => {
    const out = collectRows(sheet(STATISTICHE_HEADERS, [statRow()]), statistica, STATISTICHE_COLUMNS)
    expect(out.missing).toEqual([])
    expect(out.rejected).toEqual([])
    expect(out.rows[0]).toMatchObject({ sourceId: 1, name: 'Tizio', assists: 1, yellowCards: 2 })
  })

  /**
   * The likeliest wrong file: the two sit in the same download folder, and the
   * quotazioni sheet has no `Pv`. The app shows this in the preview rather than
   * refusing silently, so the list of missing names has to be right.
   */
  it('su un foglio di quotazioni elenca le colonne che mancano', () => {
    const out = collectRows(
      sheet(['Id', 'R', 'Nome', 'Squadra'], [{ id: 1, r: 'A', nome: 'Tizio', squadra: 'Inter' }]),
      statistica,
      STATISTICHE_COLUMNS,
    )
    expect(out.missing).toContain('Pv')
    expect(out.missing).toContain('Fm')
    expect(out.rows).toEqual([])
  })

  it('rifiuta una riga con un ruolo che non esiste, e dice quale riga', () => {
    const out = collectRows(
      sheet(STATISTICHE_HEADERS, [statRow(), statRow({ id: 2, r: 'Z' })]),
      statistica,
      STATISTICHE_COLUMNS,
    )
    expect(out.rows).toHaveLength(1)
    expect(out.rejected).toHaveLength(1)
    expect(out.rejected[0]).toContain('riga')
  })

  /**
   * `Rc` is what the penalty-taker guess reads, and a decimal comma in an
   * Italian export is the way a whole number stops being one.
   */
  it('legge i numeri scritti con la virgola', () => {
    const out = collectRows(
      sheet(STATISTICHE_HEADERS, [statRow({ mv: '6,5', fm: '7,25' })]),
      statistica,
      STATISTICHE_COLUMNS,
    )
    expect(out.rows[0]).toMatchObject({ avgVote: 6.5, fantaAvg: 7.25 })
  })
})
```

`sheet` e' l'aiutante gia' presente a `src/shared/listone.test.ts:39`, e **la sua firma e' `sheet(headers, rows)` — le intestazioni per prime**. Attenzione: l'aiutante omonimo di `tools/dataset/fantacalcio.test.ts` prende gli argomenti nell'ordine opposto, quindi copiare da li' produce quattro test che falliscono per una ragione che non c'entra con quello che provano. `statistica`, `STATISTICHE_COLUMNS` e `collectRows` vanno aggiunti all'`import` in cima.

`CLASSIC_ROLES` invece **e' gia' importato** a `listone.ts:2`, quindi il passo 1 non deve aggiungerlo.

- [ ] **Step 6: Esegui**

```bash
npm test
```

Atteso: **338 test in 16 file** (334 + 4).

- [ ] **Step 7: Rompi le guardie apposta**

`muta.sh` vuole tre argomenti, e il secondo e' un TSV che scrivi tu — `descrizione`, una tabulazione, l'espressione per `perl -0pi -e`. Con **vere tabulazioni**:

```
lo zero delle medie diventa un numero	s/row\.pv === 0 \? null : row\.mv/row.mv/
lo zero della fantamedia diventa un numero	s/row\.pv === 0 \? null : row\.fm/row.fm/
i rigori calciati e segnati si scambiano	s/penaltiesTaken: row\.rc/penaltiesTaken: row['r+']/
il ruolo delle statistiche accetta qualunque stringa	s/(?<=const statistica = z)([\s\S]*?)r: z\.enum\(CLASSIC_ROLES\)/$1r: z.string()/
```

**Ancora ogni espressione al codice, non al valore nudo.** `perl -0pi -e` senza `/g` sostituisce la **prima** occorrenza, e in questa repo la prima e' quasi sempre in un commento: il docblock dello zero delle medie nomina `Mv`, `Fm` e lo zero per esteso. Conta prima con `grep -c`.

**Preso su questo file stesso, alla prima esecuzione.** `r: z.enum(CLASSIC_ROLES)` compare **due volte** in `listone.ts` dopo lo spostamento — una in `quotazione` e una in `statistica` — e la mutazione scritta sul valore nudo colpiva la prima, cioe' provava la guardia sbagliata. Moriva lo stesso, grazie a due prove preesistenti sulle quotazioni, quindi **sembrava** che la guardia delle statistiche fosse coperta. E' la forma peggiore: una mutazione che uccide per la ragione sbagliata dice che il test c'e' quando non c'e'. Verifica con `grep -c` **prima** di lanciarla: se il valore nudo lo conti due volte, l'espressione non e' ancorata abbastanza.

```bash
bash .claude/skills/muta/muta.sh src/shared/listone.ts <scratchpad>/mutazioni.tsv src/shared/listone.test.ts
```

Ogni mutazione deve far fallire almeno un test. **Attenzione al totale**: il terzo argomento fa girare il solo `listone.test.ts`, quindi il numero che leggi e' quello del file, non della suite.

- [ ] **Step 8: Misura sul dataset vero, che e' la prova che conta**

`listone.ts` e' puro, quindi si esegue senza Vitest e senza l'app. Ma **non con `node --experimental-strip-types`**: `listone.ts` importa `./domain` e `./sheet` senza estensione, che il caricatore ESM di Node non risolve — muore con `ERR_MODULE_NOT_FOUND` su un percorso che esiste. Usa `tsx`, che il progetto ha gia' e che la pipeline usa:

```bash
npx tsx -e "
import { collectRows, statistica, STATISTICHE_COLUMNS, LISTONE_MARKERS } from './src/shared/listone.ts'
import { findSheet } from './src/shared/sheet.ts'
import { readSheet } from './tools/dataset/xlsx.ts'
const g = await readSheet('fanta-help-dati/Statistiche_Fantacalcio_Stagione_2026_27.xlsx', LISTONE_MARKERS)
const out = collectRows(g, statistica, STATISTICHE_COLUMNS)
console.log('valide', out.rows.length, 'scartate', out.rejected.length, 'doppioni', out.duplicates.length)
"
```

Atteso: **`valide 593  scartate 0  doppioni 0`**. Il 593 e' misurato — e' il foglio `Tutti` del file 2026-27, che comprende i 62 ceduti oltre ai 531 del listone. Se scartate e' diverso da zero, lo schema spostato non e' identico all'originale.

- [ ] **Step 9: Commit**

```bash
git add src/shared/listone.ts src/shared/listone.test.ts tools/dataset/fantacalcio.ts tools/dataset/fantacalcio.test.ts
```

```bash
git commit -m "Lo schema delle statistiche si sposta dove lo aspettavano

listone.ts esportava gia' `cell` con un commento che diceva perche': «so
the statistiche schema, which only the pipeline needs, coerces cells by
the same rules». Da adesso non lo usa piu' solo la pipeline, e il
commento lo dice.

Spostato, non copiato: la pipeline importa da shared quello che
dichiarava. Una copia in meno, non una in piu'.

Quattro prove nuove per i casi che nascono dal fatto che ora il file lo
sceglie una persona: la colonna Rm che il file ha e lo schema no, un
foglio di quotazioni dato per sbaglio, un ruolo inesistente, e la
virgola decimale.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: Quali file di una cartella sono listoni

**File:**
- Crea: `src/shared/folder.ts`
- Crea: `src/shared/folder.test.ts`

**Interfacce:**
- Consuma: `seasonFromFilename` da `./listone`.
- Produce:
  ```ts
  export type FolderKind = 'quotazioni' | 'statistiche'
  export type FolderFile = { file: string; kind: FolderKind; seasonId: string }
  export type FolderScan = {
    files: FolderFile[]          // ordinati per stagione crescente, quotazioni prima
    seasons: string[]            // ogni stagione trovata, crescente
    current: string | null       // la piu' recente che ha un file di quotazioni
    ignored: string[]            // nomi che non sono listoni, per l'anteprima
  }
  export function scanFolder(names: string[]): FolderScan
  ```
  I task 5 e 6 lo consumano.

- [ ] **Step 1: Scrivi i test che falliscono**

In `src/shared/folder.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { scanFolder } from './folder'

/** I nomi veri, come Fantacalcio.it li consegna. */
const OTTO = [
  'Quotazioni_Fantacalcio_Stagione_2023_24.xlsx',
  'Quotazioni_Fantacalcio_Stagione_2024_25.xlsx',
  'Quotazioni_Fantacalcio_Stagione_2025_26.xlsx',
  'Quotazioni_Fantacalcio_Stagione_2026_27.xlsx',
  'Statistiche_Fantacalcio_Stagione_2023_24.xlsx',
  'Statistiche_Fantacalcio_Stagione_2024_25.xlsx',
  'Statistiche_Fantacalcio_Stagione_2025_26.xlsx',
  'Statistiche_Fantacalcio_Stagione_2026_27.xlsx',
]

describe('scanFolder', () => {
  it('riconosce gli otto file veri e sceglie la stagione corrente', () => {
    const out = scanFolder(OTTO)
    expect(out.files).toHaveLength(8)
    expect(out.seasons).toEqual(['2023-24', '2024-25', '2025-26', '2026-27'])
    expect(out.current).toBe('2026-27')
    expect(out.ignored).toEqual([])
  })

  /**
   * The whole point of the second year: two files land on top of four seasons
   * already installed, and the scan has to read them as a season of their own
   * rather than as an incomplete version of the folder it saw last time.
   */
  it('due soli file sono una cartella valida', () => {
    const out = scanFolder([
      'Quotazioni_Fantacalcio_Stagione_2027_28.xlsx',
      'Statistiche_Fantacalcio_Stagione_2027_28.xlsx',
    ])
    expect(out.seasons).toEqual(['2027-28'])
    expect(out.current).toBe('2027-28')
  })

  /**
   * `current` is the season that gets installed, so it must come from a
   * quotazioni file: a folder of statistics alone has history and no listone,
   * and installing a season out of it would create one with no players.
   */
  it('senza quotazioni non c\'e' nessuna stagione corrente', () => {
    const out = scanFolder(['Statistiche_Fantacalcio_Stagione_2026_27.xlsx'])
    expect(out.current).toBeNull()
    expect(out.seasons).toEqual(['2026-27'])
  })

  it('la stagione corrente e' la piu' recente CON le quotazioni, non la piu' recente in assoluto', () => {
    const out = scanFolder([
      'Quotazioni_Fantacalcio_Stagione_2025_26.xlsx',
      'Statistiche_Fantacalcio_Stagione_2026_27.xlsx',
    ])
    expect(out.current).toBe('2025-26')
  })

  it('elenca cio\' che ha ignorato, invece di tacerlo', () => {
    const out = scanFolder([...OTTO, 'appunti.txt', 'manifest.json', 'export_2026_31.xlsx'])
    expect(out.files).toHaveLength(8)
    expect(out.ignored).toEqual(['appunti.txt', 'export_2026_31.xlsx', 'manifest.json'])
  })

  /**
   * Neither the OS nor the picker promises an order, and a scan whose answer
   * depends on the order it was handed would install a different season on two
   * machines from the same folder. Sorted with a plain string compare, never
   * `localeCompare`: this project lives on Fedora and macOS.
   */
  it('non dipende dall\'ordine in cui i nomi arrivano', () => {
    const dritto = scanFolder(OTTO)
    const storto = scanFolder([...OTTO].reverse())
    expect(storto).toEqual(dritto)
  })

  it('una cartella senza nessun listone non ha stagioni', () => {
    const out = scanFolder(['manifest.json', 'v1.json.gz'])
    expect(out.seasons).toEqual([])
    expect(out.current).toBeNull()
    expect(out.ignored).toEqual(['manifest.json', 'v1.json.gz'])
  })
})
```

- [ ] **Step 2: Falli fallire**

```bash
npm test -- folder.test.ts
```

Atteso: FAIL, «Cannot find module './folder'».

- [ ] **Step 3: Scrivi `src/shared/folder.ts`**

```ts
import { seasonFromFilename } from './listone'

/**
 * Which files in a folder are listoni, and which season each one is.
 *
 * Pure, and it decides from the NAME alone. That is a proposal, not a verdict:
 * a file called `Quotazioni_…` whose sheet turns out to be statistics is caught
 * downstream by `collectRows`, which reports the columns it could not find —
 * and `XLSX_MISSING_COLUMNS` already says the sentence that case needs, because
 * the two files sit in the same download folder and getting them the wrong way
 * round is the likeliest mistake there is.
 *
 * Deciding by content instead would mean opening every file in the folder
 * before saying anything, which is the one thing a preview should not do.
 */
export type FolderKind = 'quotazioni' | 'statistiche'

export type FolderFile = { file: string; kind: FolderKind; seasonId: string }

export type FolderScan = {
  files: FolderFile[]
  seasons: string[]
  /** The season that will be installed: the most recent one that has a listone. */
  current: string | null
  /** Named rather than dropped: a folder that looks wrong should say why. */
  ignored: string[]
}

/** `2026-27` sorts correctly as a string because it opens with the four-digit year. */
const byString = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

function kindOf(name: string): FolderKind | null {
  const lower = name.toLowerCase()
  if (!lower.endsWith('.xlsx')) return null
  if (lower.includes('quotazioni')) return 'quotazioni'
  if (lower.includes('statistiche')) return 'statistiche'
  return null
}

export function scanFolder(names: string[]): FolderScan {
  const files: FolderFile[] = []
  const ignored: string[] = []

  for (const file of names) {
    const kind = kindOf(file)
    const seasonId = seasonFromFilename(file)
    // Both, or neither: a `.xlsx` with no season in its name is as unusable as a
    // `.txt`, and `seasonFromFilename` already refuses a timestamp that looks
    // like one.
    if (kind !== null && seasonId !== null) files.push({ file, kind, seasonId })
    else ignored.push(file)
  }

  // Sorted, and never by `localeCompare`: the picker promises no order, and an
  // answer that depended on it would install a different season on the two
  // machines this project is developed on.
  files.sort((a, b) => byString(a.seasonId, b.seasonId) || byString(a.kind, b.kind))
  ignored.sort(byString)

  const seasons = [...new Set(files.map((f) => f.seasonId))].sort(byString)
  const conListone = files.filter((f) => f.kind === 'quotazioni').map((f) => f.seasonId)

  return {
    files,
    seasons,
    current: conListone.length === 0 ? null : conListone.sort(byString)[conListone.length - 1],
    ignored,
  }
}
```

- [ ] **Step 4: Falli passare**

```bash
npm test -- folder.test.ts
```

Atteso: PASS, 7 test. Poi la suite intera:

```bash
npm run typecheck && npm test
```

Atteso: **345 test in 17 file** (338 + 7, e un file nuovo).

- [ ] **Step 5: Rompi le guardie apposta**

TSV, con vere tabulazioni:

```
la stagione corrente ignora le quotazioni	s/files\.filter\(\(f\) => f\.kind === 'quotazioni'\)/files/
prende la stagione piu' vecchia invece della piu' recente	s/conListone\[conListone\.length - 1\]/conListone[0]/
i file ignorati spariscono	s/else ignored\.push\(file\)//
basta il nome giusto, la stagione non serve	s/kind !== null && seasonId !== null/kind !== null/
```

```bash
bash .claude/skills/muta/muta.sh src/shared/folder.ts <scratchpad>/mutazioni-folder.tsv src/shared/folder.test.ts
```

Ogni mutazione deve uccidere almeno un test.

- [ ] **Step 6: Misura sulla cartella vera**

```bash
npx tsx -e "
import { readdirSync } from 'node:fs'
import { scanFolder } from './src/shared/folder.ts'
const out = scanFolder(readdirSync('fanta-help-dati'))
console.log('file', out.files.length, '| stagioni', out.seasons.join(','), '| corrente', out.current, '| ignorati', out.ignored.length)
"
```

Atteso: **`file 8 | stagioni 2023-24,2024-25,2025-26,2026-27 | corrente 2026-27 | ignorati 0`**

- [ ] **Step 7: Commit**

```bash
git add src/shared/folder.ts src/shared/folder.test.ts
```

```bash
git commit -m "Quali file di una cartella sono listoni, e di che stagione

Decide dal nome, e il nome e' una proposta: un file chiamato Quotazioni
il cui foglio contiene statistiche lo prende collectRows piu' avanti,
che dice quali colonne non ha trovato. Decidere dal contenuto vorrebbe
dire aprire tutti i file della cartella prima di poter dire qualunque
cosa, che e' l'unica cosa che un'anteprima non deve fare.

La stagione corrente e' la piu' recente CON un file di quotazioni: una
cartella di sole statistiche ha storico e nessun listone, e installarne
una stagione creerebbe un'annata senza giocatori.

Ordinato con un confronto di stringhe e mai con localeCompare: il
selettore non promette nessun ordine, e una risposta che ne dipendesse
installerebbe stagioni diverse sulle due macchine.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: Il selettore di cartella impara a dire cosa sta scegliendo

**File:**
- Modifica: `src/main/index.ts` (la funzione `chooseDir`)
- Modifica: `src/main/ipc/handlers.ts` (il tipo di `HandlerContext`, i due handler)
- Modifica: `src/shared/contracts.ts` (il canale `folder.pick`)

**Interfacce:**
- Consuma: niente.
- Produce: il canale `folder.pick`, con output `{ dir: string } | null`. Il task 7 lo chiama.

- [ ] **Step 1: Dai il titolo a `chooseDir`**

In `src/main/index.ts`, `chooseDir` apre oggi un dialogo intitolato «Scegli la
cartella del dataset». Davanti a una cartella di listoni quel titolo e' falso, ed
e' testo che l'utente legge. Fallo prendere come argomento:

```ts
  chooseDir: async (title: string) => {
    const chosen = await dialog.showOpenDialog({ title, properties: ['openDirectory'] })
    return chosen.canceled ? null : { dir: chosen.filePaths[0] }
  },
```

Il resto della funzione resta com'e'; se il corpo attuale e' diverso da questo,
**tieni il corpo attuale e aggiungi solo il parametro** — non riscriverlo a
memoria.

- [ ] **Step 2: Aggiorna il tipo e i due chiamanti**

In `src/main/ipc/handlers.ts`, `HandlerContext.chooseDir` diventa
`(title: string) => Promise<{ dir: string } | null>`, e l'handler esistente
`dataset.pick` passa il proprio titolo. **Le due stringhe restano nel main**: il
renderer non nomina mai testi di sistema.

```ts
  'dataset.pick': (_input, ctx) => ctx.chooseDir('Scegli la cartella del dataset'),
  'folder.pick': (_input, ctx) => ctx.chooseDir('Scegli la cartella dei listoni'),
```

- [ ] **Step 3: Dichiara il canale, e guarda `coverage.test.ts` fallire**

In `src/shared/contracts.ts`, accanto a `dataset.pick`:

```ts
  /**
   * The folder of `.xlsx` downloaded from Fantacalcio.it, quotazioni and
   * statistiche together. A different dialog title from `dataset.pick`, which
   * points at the output of the offline pipeline — the two folders look nothing
   * alike and naming the wrong one is the mistake this whole route exists to
   * stop being possible.
   */
  'folder.pick': {
    input: z.void(),
    output: z.object({ dir: z.string() }).nullable(),
  },
```

Se lo dichiari **prima** di registrare l'handler:

```bash
npm test -- coverage.test.ts
```

Atteso: FAIL, `expected [ 'folder.pick' ] to deeply equal []`. E' voluto — quel
test confronta le due liste nei due versi. Riportane l'output nel rapporto: e' la
prova che il test fa il suo lavoro.

- [ ] **Step 4: Verde**

```bash
npm run typecheck && npm test
```

Atteso: pulito, **345 test in 17 file** (invariato: questo task non aggiunge
test Vitest).

**Non provare a cliccare il dialogo**: `showOpenDialog` blocca il thread e da
DevTools non si chiude, appendendo la sessione.

- [ ] **Step 5: Commit**

```bash
git add src/main/index.ts src/main/ipc/handlers.ts src/shared/contracts.ts
```

```bash
git commit -m "Il selettore di cartella dice quale cartella sta chiedendo

chooseDir apriva un dialogo intitolato «Scegli la cartella del dataset».
Riusarlo per i listoni scaricati da Fantacalcio.it avrebbe mostrato quel
titolo su una cartella che non e' quella — e un titolo di dialogo e'
testo che l'utente legge.

Il titolo diventa un argomento e i due canali passano il proprio. La
funzione resta una, le stringhe restano nel main, e il renderer continua
a non nominare testi di sistema.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 5: L'anteprima della cartella

**File:**
- Crea: `src/main/services/folder-import.ts`
- Modifica: `src/shared/contracts.ts` (`folderPreview` e il canale `folder.preview`)
- Modifica: `src/main/ipc/handlers.ts`

**Interfacce:**
- Consuma: `scanFolder` (task 3), `statistica`/`STATISTICHE_COLUMNS` (task 2),
  `quotazione`/`QUOTAZIONI_COLUMNS`/`collectRows`/`LISTONE_MARKERS` (gia' presenti),
  `findSheet` da `@shared/sheet`, `listoneDiff` e `frozenBy` (gia' presenti).
- Produce: `previewFolder(input: { dir: string }, ctx: FolderContext): Promise<FolderPreview>`
  e il canale `folder.preview`. Il task 6 riusa `readFolder`, il task 7 disegna l'anteprima.

- [ ] **Step 1: Dichiara la forma dell'anteprima**

In `src/shared/contracts.ts`, sopra i canali:

```ts
/**
 * What a folder of Fantacalcio.it files would do, before it does it.
 *
 * Same shape of promise as `listonePreview`: everything the screen needs to let
 * someone say yes, and the refusal as DATA rather than as a rejection — a
 * preview that threw would leave the screen with a message and no way to see
 * what it read.
 */
const folderPreview = z.object({
  dir: z.string(),
  /** Ordered oldest first; `quotazioni` before `statistiche` within a season. */
  files: z.array(
    z.object({
      file: z.string(),
      kind: z.enum(['quotazioni', 'statistiche']),
      seasonId: z.string(),
      /** Null when the file could not be read or does not have the columns. */
      rows: z.number().int().nullable(),
      problem: appErrorShape.nullable(),
    }),
  ),
  /** Names in the folder that are not listoni. Said, not dropped. */
  ignored: z.array(z.string()),
  /** The season that would be installed. Null means there is no listone here. */
  current: z.string().nullable(),
  /** Every season whose statistics would be written. */
  seasons: z.array(z.string()),
  /** Players in the season that would be installed. */
  players: z.number().int(),
  /** Rows of history that would be attached, and how many players get some. */
  statRows: z.number().int(),
  withHistory: z.number().int(),
  withoutHistory: z.number().int(),
  /** Against the listone already installed for `current`, when there is one. */
  diff: listoneDiffShape.nullable(),
  /** A league of that season is bidding or reviewing: invariant 17. */
  locked: appErrorShape.nullable(),
  /** Null when the folder can be imported as it stands. */
  refusal: appErrorShape.nullable(),
})
```

`listoneDiffShape` e' la forma che il task 4 del lavoro precedente ha messo dentro
`listonePreview.seasons[].diff`: **estraila in una costante** se e' ancora scritta
in linea, cosi' i due canali non ne tengono due copie. `appErrorShape` esiste gia'.

E il canale:

```ts
  'folder.preview': {
    input: z.object({ dir: z.string() }),
    output: folderPreview,
  },
```

- [ ] **Step 2: Guarda `coverage.test.ts` fallire**

```bash
npm test -- coverage.test.ts
```

Atteso: FAIL con `[ 'folder.preview' ]`.

- [ ] **Step 3: Scrivi il servizio**

`src/main/services/folder-import.ts`. La parte che legge la cartella e' condivisa
col task 6, quindi nasce gia' come funzione a se':

```ts
import { basename, join } from 'node:path'
import { eq } from 'drizzle-orm'
import type { Output } from '@shared/contracts'
import { listoneDiff, normalizeName } from '@shared/domain'
import { appError, type AppError } from '@shared/errors'
import { scanFolder, type FolderFile } from '@shared/folder'
import {
  collectRows,
  LISTONE_MARKERS,
  MAX_REJECTED_ROWS,
  quotazione,
  QUOTAZIONI_COLUMNS,
  statistica,
  STATISTICHE_COLUMNS,
  type Quotazione,
  type Statistica,
} from '@shared/listone'
import { findSheet, type CellValue } from '@shared/sheet'
import type { Db } from '../db/client'
import { player } from '../db/schema'
import { frozenBy } from './dataset-import'

export type FolderPreview = Output<'folder.preview'>
export type FolderReport = Output<'folder.import'>

export type FolderContext = {
  db: Db
  /** Injected: opening a workbook needs exceljs, which handlers.ts must not import. */
  readGrid: (file: string) => Promise<CellValue[][]>
  /** Injected: the service names files, it does not list directories itself. */
  listDir: (dir: string) => string[]
  backup: () => Promise<string>
}

/** One file, read and validated, or the reason it could not be. */
type ReadFile = {
  entry: FolderFile
  quotazioni: Quotazione[]
  statistiche: Statistica[]
  rows: number | null
  problem: AppError | null
}

/**
 * Reads every listone in the folder. Shared by the preview and the import, so
 * the numbers shown before and the rows written after cannot come apart — the
 * same reason `listoneDiff` exists.
 */
export async function readFolder(dir: string, ctx: FolderContext): Promise<{
  scan: ReturnType<typeof scanFolder>
  read: ReadFile[]
}> {
  const scan = scanFolder(ctx.listDir(dir))
  const read: ReadFile[] = []

  for (const entry of scan.files) {
    const empty = { entry, quotazioni: [], statistiche: [], rows: null }
    let grid: CellValue[][]
    try {
      grid = await ctx.readGrid(join(dir, entry.file))
    } catch {
      read.push({ ...empty, problem: appError('XLSX_UNREADABLE') })
      continue
    }

    const found = findSheet(grid, LISTONE_MARKERS)
    if (!found.found) {
      read.push({
        ...empty,
        problem:
          found.reason === 'duplicate-column'
            ? appError('XLSX_DUPLICATE_COLUMN', { column: found.column })
            : appError('XLSX_NO_HEADER', { columns: LISTONE_MARKERS.join(', ') }),
      })
      continue
    }

    const outcome =
      entry.kind === 'quotazioni'
        ? collectRows(found.sheet, quotazione, QUOTAZIONI_COLUMNS)
        : collectRows(found.sheet, statistica, STATISTICHE_COLUMNS)

    // The name proposed a kind and the columns decide it. Getting the two files
    // the wrong way round is the likeliest mistake there is — they sit in the
    // same download folder — and `XLSX_MISSING_COLUMNS` already says so.
    const problem =
      outcome.missing.length > 0
        ? appError('XLSX_MISSING_COLUMNS', { columns: outcome.missing.join(', ') })
        : outcome.duplicates.length > 0
          ? appError('XLSX_DUPLICATE_IDS', { ids: outcome.duplicates.join(', ') })
          : outcome.rejected.length > MAX_REJECTED_ROWS
            ? appError('XLSX_TOO_MANY_BAD_ROWS', {
                n: outcome.rejected.length,
                total: found.sheet.rows.length,
              })
            : null

    read.push({
      entry,
      quotazioni: entry.kind === 'quotazioni' && problem === null ? (outcome.rows as Quotazione[]) : [],
      statistiche: entry.kind === 'statistiche' && problem === null ? (outcome.rows as Statistica[]) : [],
      rows: problem === null ? outcome.rows.length : null,
      problem,
    })
  }

  return { scan, read }
}

/**
 * Says what the folder would do, and writes nothing.
 *
 * Never raises for a bad folder, with one exception: a folder with no listone in
 * it at all is not a folder whose contents can be shown — there is nothing to
 * show. Everything else travels as data, per document 4 §6.
 */
export async function previewFolder(
  input: { dir: string },
  ctx: FolderContext,
): Promise<FolderPreview> {
  const { scan, read } = await readFolder(input.dir, ctx)

  const current = scan.current
  const listone = read.find((r) => r.entry.kind === 'quotazioni' && r.entry.seasonId === current)
  const arriving = listone?.quotazioni ?? []

  // Statistics count only for players the listone names: the file carries the
  // `Ceduti` sheet too, and history for someone who is not buyable is history
  // nobody can read. Measured: 1151 rows dropped for this reason on the real
  // folder, against 1417 kept.
  const inListone = new Set(arriving.map((q) => q.sourceId))
  const statRows = read
    .filter((r) => r.entry.kind === 'statistiche')
    .flatMap((r) => r.statistiche)
    .filter((s) => inListone.has(s.sourceId))

  const conStorico = new Set(
    statRows.filter((s) => s.seasonId !== current).map((s) => s.sourceId),
  )

  const known =
    current === null
      ? []
      : ctx.db
          .select({
            sourceId: player.sourceId,
            name: player.name,
            delistedAt: player.delistedAt,
          })
          .from(player)
          .where(eq(player.seasonId, current))
          .all()

  const busy = current === null ? null : frozenBy(ctx.db, current)

  return {
    dir: input.dir,
    files: read.map((r) => ({
      file: r.entry.file,
      kind: r.entry.kind,
      seasonId: r.entry.seasonId,
      rows: r.rows,
      problem: r.problem,
    })),
    ignored: scan.ignored,
    current,
    seasons: scan.seasons,
    players: arriving.length,
    statRows: statRows.length,
    withHistory: conStorico.size,
    withoutHistory: arriving.length - conStorico.size,
    diff: known.length === 0 || arriving.length === 0 ? null : listoneDiff(known, arriving),
    locked: busy === null ? null : appError('DATASET_LOCKED', busy),
    refusal:
      current === null
        ? appError('FOLDER_NO_LISTONE')
        : listone?.problem ?? null,
  }
}
```

**`seasonId` sulle righe di statistica**: lo schema `statistica` non lo porta —
viene dal **nome del file**, che e' l'unico posto in cui e' scritto. Non toccare
lo schema: `ReadFile.statistiche` resta `Statistica[]`, e la stagione si aggiunge
dove le righe si mettono insieme, con
`r.statistiche.map((s) => ({ ...s, seasonId: r.entry.seasonId }))`. Lo fanno sia
l'anteprima qui sia l'import del task 6, con la stessa riga.

**`FOLDER_NO_LISTONE` e' un codice nuovo** e va aggiunto a `src/shared/errors.ts`
accanto agli altri `XLSX_*`, in italiano e senza scusarsi:

```ts
  FOLDER_NO_LISTONE: () =>
    'In questa cartella non c\'e' nessun file di quotazioni. Serve almeno un Quotazioni_*.xlsx: le statistiche da sole non fanno un listone.',
```

- [ ] **Step 3b: Conta chi e' senza storico ma il nome si e' gia' visto**

La spec §4 lo chiede, ed e' **l'unico punto di tutto il lavoro in cui un nome
viene toccato**. Serve a *dire*, non a decidere: nessun aggancio, nessuna
scrittura, un numero nell'anteprima.

Perche' esiste: il giorno che Fantacalcio.it riassegna un `Id`, quel giocatore
appare come un esordiente e il suo storico resta orfano. Oggi non succede —
misurato, `0 Id cambiati su 582 confrontabili` — ma una strada senza uscita e'
indistinguibile da una strada rotta il giorno che scatta, e questo numero e'
l'unica cosa che direbbe «guarda che e' successo qualcosa».

Aggiungi al contratto, accanto a `withoutHistory`:

```ts
  /**
   * Of `withoutHistory`, how many carry a name that a past season already used
   * under another id. Counted and reported, never matched on: the ban in
   * CLAUDE.md is on resolving identity by name, and this resolves nothing.
   *
   * Zero today — measured, 0 ids changed out of 582 comparable — and that is
   * exactly why it has to be visible the day it is not.
   */
  renamedSuspects: z.number().int(),
```

E in `previewFolder`, dopo aver calcolato `conStorico`:

```ts
  // Names normalised the same way the search does, so an accent or a
  // capital does not read as a different person: measured on the real
  // folder, 24 of 882 joins differ only in spelling.
  const nomiPassati = new Set(
    read
      .filter((r) => r.entry.kind === 'statistiche' && r.entry.seasonId !== current)
      .flatMap((r) => r.statistiche)
      .filter((s) => !inListone.has(s.sourceId))
      .map((s) => normalizeName(s.name)),
  )
  const renamedSuspects = arriving.filter(
    (q) => !conStorico.has(q.sourceId) && nomiPassati.has(normalizeName(q.name)),
  ).length
```

`normalizeName` viene da `@shared/domain` ed e' gia' negli import.

**Atteso sulla cartella vera: `renamedSuspects` uguale a `0`.** Se e' diverso da
zero su questi file, il conteggio sta guardando la cosa sbagliata — non e' una
scoperta, e' un difetto: `dataset:verify-ids` sugli stessi file risponde «0 Id
cambiati».

- [ ] **Step 4: Registra l'handler**

```ts
  'folder.preview': (input, ctx) => previewFolder(input, ctx),
```

E `listDir` va aggiunto a `HandlerContext` e iniettato in `src/main/index.ts`
con `readdirSync`: `handlers.ts` non importa `node:fs` per la stessa ragione per
cui non importa `electron` — `coverage.test.ts` lo carica su Node puro e ogni
import nuovo in quella catena e' un rischio che parla d'altro quando cade.

- [ ] **Step 5: Verde**

```bash
npm run typecheck && npm test
```

Atteso: **345 test in 17 file**.

- [ ] **Step 6: Provalo sulla cartella vera con `/prova-servizio`**

Le quattro trappole dell'harness valgono anche qui — niente `await` al primo
livello, `prova()` sincrona, stagioni gia' seminate, `schema.*` per le tabelle.

```ts
import { readdirSync } from 'node:fs'
import { readGrid } from '/home/edoardocicognani/Code/fanta-help/src/main/services/xlsx-reader'
import { previewFolder } from '/home/edoardocicognani/Code/fanta-help/src/main/services/folder-import'

const fctx = {
  db,
  readGrid,
  listDir: (d: string) => readdirSync(d),
  backup: async () => '/tmp/finto.db',
}

void (async () => {
  const p = await previewFolder({ dir: `${ROOT}/fanta-help-dati` }, fctx)
  console.log(JSON.stringify({
    current: p.current, seasons: p.seasons, players: p.players,
    statRows: p.statRows, withHistory: p.withHistory, withoutHistory: p.withoutHistory,
    ignorati: p.ignored.length, problemi: p.files.filter((f) => f.problem).length,
    renamedSuspects: p.renamedSuspects,
    refusal: p.refusal?.code ?? null,
  }, null, 1))

  // La cartella sbagliata: quella del dataset compilato, che non ha listoni.
  const q = await previewFolder({ dir: `${ROOT}/tools/dataset/output` }, fctx)
  console.log('cartella del dataset ->', q.refusal?.code, '|', q.refusal?.message)
})()
```

Atteso, e **sono i numeri della specifica**:

```
{ "current": "2026-27", "seasons": ["2023-24","2024-25","2025-26","2026-27"],
  "players": 531, "statRows": 1413, "withHistory": 407, "withoutHistory": 124,
  "ignorati": 0, "problemi": 0, "renamedSuspects": 0, "refusal": null }
cartella del dataset -> FOLDER_NO_LISTONE | In questa cartella non c'e' nessun file di quotazioni...
```

Se `statRows` non e' **1413** o `withHistory` non e' **407**, il join non sta
facendo quello che la misura dice. Non aggiustare i numeri attesi: aggiusta il
codice, oppure rimisura e **di' che hai rimisurato**.

- [ ] **Step 7: Commit**

```bash
git add src/main/services/folder-import.ts src/shared/contracts.ts src/shared/errors.ts src/main/ipc/handlers.ts src/main/index.ts
```

```bash
git commit -m "L'anteprima di una cartella di listoni

Legge ogni file, aggancia le statistiche al listone per Id — interi, mai
nomi — e dice cosa scriverebbe: quante stagioni di storico, quanti
giocatori l'avranno e quanti no, e il confronto col listone gia'
installato.

La lettura sta in una funzione sua perche' la usa anche l'import: i
numeri mostrati prima e le righe scritte dopo devono venire dallo stesso
posto, che e' la ragione per cui listoneDiff esiste.

Le statistiche contano solo per i giocatori che il listone nomina: il
file porta anche il foglio Ceduti, e lo storico di chi non si puo'
comprare e' storico che nessuno legge. Misurato sulla cartella vera:
1413 righe tenute, 531 giocatori, 407 con storico.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 6: L'import scrive, e lo fa con il codice che scrive gia'

Il blocco che scrive giocatori, statistiche, ruoli Mantra e indice di ricerca
esiste dentro `importDataset`. **Non copiarlo**: estrailo e fallo usare a tutti e
due. Copiandolo nascerebbe il quarto sito che fa la stessa cosa — e questo
progetto ha appena passato un giro intero a togliere il terzo.

**File:**
- Modifica: `src/main/services/dataset-import.ts` (estrae `writeSeason`)
- Modifica: `src/main/services/folder-import.ts` (aggiunge `importFolder`)
- Modifica: `src/shared/contracts.ts` (`folderReport`, canale `folder.import`)
- Modifica: `src/main/ipc/handlers.ts`

**Interfacce:**
- Consuma: `readFolder` (task 5), il `delete` per stagione (task 1).
- Produce: `importFolder(input: { dir: string }, ctx: FolderContext): Promise<FolderReport>`
  e il canale `folder.import`. Il task 7 lo chiama.

- [ ] **Step 0: Il terzo valore di `season.source`**

`season.source` vale oggi `'github'` o `'xlsx'` (`src/main/db/schema.ts:44`, un
`enum` di Drizzle **senza `check()` accanto**, quindi tipizza in TypeScript ed
emette zero SQL: il valore nuovo non richiede nessuna migrazione). Non e' una
deduzione: il docblock dello schema lo scrive per esteso — «`season.source`
states its two values in a comment rather than a CHECK… **Nothing at the database
level stops a third value** — the import service of T7 has to validate it»
(`schema.ts:23-26`). Verificato anche sul DDL applicato: nessun `CHECK` sulla
tabella `season` in `drizzle/0000_initial_schema.sql`. Aggiungi
`'xlsx-folder'` li' e in `seasonSummary` dentro `src/shared/contracts.ts`, dove
il campo e' `z.string()` e quindi non cambia.

Serve perche' la schermata Dati deve poter dire «hai importato una cartella di
XLSX, ecco cosa non contiene» invece di lasciarlo scoprire — e perche' senza,
una stagione installata dalla cartella sarebbe indistinguibile da una installata
da un file solo, che ha lo storico vuoto.

- [ ] **Step 1: Estrai `writeSeason` senza cambiare cosa fa**

Dentro `dataset-import.ts`, il corpo della transazione fa sei cose: la riga
`season`, le squadre di Serie A, i giocatori in upsert, i ruoli Mantra, le
statistiche, l'indice FTS. Portale in una funzione esportata che prende la
transazione e i dati gia' letti, e falla chiamare da `importDataset` **al posto**
del codice che aveva.

La firma, e il task 5 ci si e' gia' allineato:

```ts
export type SeasonWrite = {
  seasonId: string
  label: string
  source: 'github' | 'xlsx' | 'xlsx-folder'
  datasetVersion: string
  hasFbref: boolean
  players: Array<{
    sourceId: number
    name: string
    team: string
    roleClassic: 'P' | 'D' | 'C' | 'A'
    rolesMantra: string[]
    qtClassicInitial: number | null
    qtClassicCurrent: number | null
    qtMantraInitial: number | null
    qtMantraCurrent: number | null
    fvmClassic: number | null
    fvmMantra: number | null
  }>
  /** Every season this write restates. What is not here is not touched. */
  stats: Array<{ identityKey: string; seasonId: string; [k: string]: unknown }>
}
```

**Questo passo non deve cambiare niente di osservabile.** E' il rischio del task:
un'estrazione che sposta un comportamento e' una regressione che nessun tipo
vede.

- [ ] **Step 2: Prova che l'estrazione non ha cambiato niente**

Prima di scrivere una riga di `importFolder`, rilancia l'harness del **task 1**,
identico:

```bash
bash .claude/skills/prova-servizio/run.sh <scratchpad>/h.ts
```

Atteso: **le stesse identiche righe di prima**, `2023-24=223  2024-25=297
2025-26=373  2026-27=524`. Un numero diverso vuol dire che l'estrazione ha
cambiato il comportamento, e va capito prima di andare avanti — non dopo.

- [ ] **Step 3: Dichiara il rapporto e il canale**

```ts
const folderReport = z.object({
  seasonId: z.string(),
  label: z.string(),
  seasonCreated: z.boolean(),
  added: z.number().int(),
  updated: z.number().int(),
  delisted: z.number().int(),
  restored: z.number().int(),
  teams: z.number().int(),
  /** Seasons of history written, oldest first. */
  seasons: z.array(z.string()),
  statRows: z.number().int(),
  withHistory: z.number().int(),
  backup: z.string(),
  /** Files that were skipped, with the reason: a statistiche file is not fatal. */
  skipped: z.array(z.object({ file: z.string(), problem: appErrorShape })),
})
```

```ts
  'folder.import': {
    input: z.object({ dir: z.string() }),
    output: folderReport,
  },
```

Poi `npm test -- coverage.test.ts`, che deve fallire con `[ 'folder.import' ]`.

- [ ] **Step 4: Scrivi `importFolder`**

In `folder-import.ts`. Rileggi la cartella con `readFolder`, poi:

```ts
export async function importFolder(
  input: { dir: string },
  ctx: FolderContext,
): Promise<FolderReport> {
  // Twice on purpose, and for the reason document 1 §5 gives: between the read
  // and the write there is an `await` on the backup, `ipcMain.handle` does not
  // serialise invokes, and a guard separated from the write it protects by a
  // wait protects the past.
  const before = await readFolder(input.dir, ctx)
  if (before.scan.current === null) raise('FOLDER_NO_LISTONE')
  refuseIfFrozen(ctx.db, before.scan.current)

  const backup = await ctx.backup()

  const { scan, read } = await readFolder(input.dir, ctx)
  const current = scan.current
  if (current === null) raise('FOLDER_NO_LISTONE')

  const listone = read.find((r) => r.entry.kind === 'quotazioni' && r.entry.seasonId === current)
  // A broken quotazioni file stops everything: it is the season being installed.
  if (listone?.problem) throw new DomainError(listone.problem)

  // A broken statistiche file does not. The pipeline can afford "clean or
  // nothing" because a person is watching the terminal; here the preview said
  // which file and what it costs, and the person said go ahead.
  const skipped = read
    .filter((r) => r.entry.kind === 'statistiche' && r.problem !== null)
    .map((r) => ({ file: r.entry.file, problem: r.problem as AppError }))

  const arriving = listone?.quotazioni ?? []
  const inListone = new Set(arriving.map((q) => q.sourceId))
  const stats = read
    .filter((r) => r.entry.kind === 'statistiche' && r.problem === null)
    .flatMap((r) => r.statistiche.map((s) => ({ ...s, seasonId: r.entry.seasonId })))
    .filter((s) => inListone.has(s.sourceId))

  const now = Date.now()
  let diff: ListoneDiff
  let seasonCreated = false
  let label = ''

  ctx.db.transaction((tx) => {
    // The second of the two, and the reason is document 1 §5: `ipcMain.handle`
    // does not serialise invokes, so a guard separated from its write by the
    // `await` on the backup above protects the past.
    refuseIfFrozen(tx, current)

    const existing = tx.select().from(season).where(eq(season.id, current)).get()
    seasonCreated = existing === undefined
    label = existing?.label ?? seasonLabel(current)

    const known = tx
      .select({ sourceId: player.sourceId, name: player.name, delistedAt: player.delistedAt })
      .from(player)
      .where(eq(player.seasonId, current))
      .all()

    // The same function the preview called. Counted once, in one place: two
    // counts written in two places drift apart the day only one of them changes.
    diff = listoneDiff(known, arriving)

    writeSeason(tx, {
      seasonId: current,
      label,
      source: 'xlsx-folder',
      datasetVersion: 'xlsx-folder',
      hasFbref: false,
      players: arriving,
      stats,
    })

    for (const gone of diff.leaving) {
      tx.update(player)
        .set({ delistedAt: now })
        .where(and(eq(player.seasonId, current), eq(player.sourceId, gone.sourceId)))
        .run()
    }
  })

  const conStorico = new Set(stats.filter((s) => s.seasonId !== current).map((s) => s.sourceId))

  return {
    seasonId: current,
    label,
    seasonCreated,
    added: diff!.added,
    updated: diff!.updated,
    delisted: diff!.delisted,
    restored: diff!.restored,
    teams: new Set(arriving.map((q) => q.team)).size,
    seasons: scan.seasons,
    statRows: stats.length,
    withHistory: conStorico.size,
    backup,
    skipped,
  }
}
```

**`writeSeason` non marca i delistati**: quel ciclo sta qui perche' e' l'unica
cosa che l'import della cartella fa e quello del dataset fa diversamente — il
dataset ha il proprio, gia' scritto. `season`, `player`, `seasonLabel`, `and`,
`eq` e `ListoneDiff` vanno aggiunti agli import; il typecheck te li elenca.

`raise`, `DomainError` e `AppError` vengono da `@shared/errors`;
`refuseIfFrozen` da `./dataset-import`.

- [ ] **Step 5: Verde**

```bash
npm run typecheck && npm test
```

Atteso: **345 test in 17 file**.

- [ ] **Step 6: La prova che vale per tutto il lavoro**

Nell'harness. Sono **tre** scenari, e il terzo e' quello per cui esiste il task 1.

```ts
import { importFolder } from '/home/edoardocicognani/Code/fanta-help/src/main/services/folder-import'

const STAGIONI = ['2023-24', '2024-25', '2025-26', '2026-27']
const quadro = (): string => STAGIONI.map((s) => `${s}=${righe(s)}`).join('  ')

void (async () => {
  // 1. La cartella intera, a freddo.
  const r = await importFolder({ dir: `${ROOT}/fanta-help-dati` }, fctx)
  console.log('1) rapporto:', JSON.stringify({
    seasonId: r.seasonId, added: r.added, updated: r.updated,
    statRows: r.statRows, withHistory: r.withHistory, seasons: r.seasons.length,
    saltati: r.skipped.length,
  }))
  console.log('1) righe per stagione:', quadro())

  // 2. La stessa cartella una seconda volta: deve aggiornare, non duplicare.
  const r2 = await importFolder({ dir: `${ROOT}/fanta-help-dati` }, fctx)
  console.log('2) added', r2.added, 'updated', r2.updated, '| righe:', quadro())

  // 3. ADDITIVITA'. Una cartella con la sola stagione corrente non deve
  //    toccare le altre tre. E' il gesto «l'anno prossimo bastera' importare
  //    quotazioni e statistiche 2027-28», e senza il task 1 qui si vedrebbero
  //    tre zeri.
  await importFolder({ dir: `${ROOT}/tools/dataset/input` }, fctx)  // ha le stesse 4
  console.log('3) prima:', quadro())
  // Una cartella finta con due soli file, fatta con dei link.
  console.log('3) dopo un import della sola corrente:', quadro())
})()
```

Per il terzo scenario costruisci una cartella con **due soli file** — la
`Quotazioni_*_2026_27.xlsx` e la `Statistiche_*_2026_27.xlsx` — con
`mkdirSync` e `symlinkSync` dentro l'harness, e importala.

Atteso:

```
1) rapporto: {"seasonId":"2026-27","added":531,"updated":0,"statRows":1413,"withHistory":407,"seasons":4,"saltati":0}
1) righe per stagione: 2023-24=…  2024-25=…  2025-26=…  2026-27=531
2) added 0 updated 531 | righe: (identiche alla riga sopra)
3) dopo un import della sola corrente: le prime TRE stagioni invariate
```

**La riga 3 e' il test dell'intero lavoro.** Se le prime tre stagioni vanno a
zero, il task 1 non e' stato applicato o e' stato disfatto.

E la riga 2 e' il secondo che conta: `added 0, updated 531` vuol dire che
l'upsert per `(season_id, source_id)` ha funzionato e nessun giocatore e' stato
duplicato.

- [ ] **Step 7: Commit**

```bash
git add src/main/services/dataset-import.ts src/main/services/folder-import.ts src/shared/contracts.ts src/main/ipc/handlers.ts
```

```bash
git commit -m "Importare la cartella scrive, con il codice che scriveva gia'

Il blocco che scrive giocatori, statistiche, ruoli Mantra e indice di
ricerca esisteva dentro importDataset. Estratto, non copiato: copiarlo
avrebbe fatto nascere il quarto sito che fa la stessa cosa, e questo
progetto ha appena passato un giro a togliere il terzo.

Una quotazioni illeggibile ferma tutto — e' la stagione che si sta
installando. Una statistiche no: la pipeline puo' permettersi «o e'
pulito o non esce» perche' la guarda una persona al terminale, qui
l'anteprima ha detto quale file e cosa costa, e la persona ha
confermato.

I contatori vengono da listoneDiff, gli stessi che l'anteprima ha
mostrato. Mai ricontati qui.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 7: La schermata

**File:**
- Crea: `src/renderer/src/features/data/FolderFlow.tsx`
- Modifica: `src/renderer/src/features/settings/DataSection.tsx`

**Interfacce:**
- Consuma: i canali `folder.pick`, `folder.preview`, `folder.import`.
- Produce: `<FolderFlow doneLabel onDone onImported? />`, con la stessa forma di
  prop di `ImportFlow` — cosi' i due si montano allo stesso modo.

- [ ] **Step 1: Scrivi `FolderFlow`**

Rileggi `src/renderer/src/features/data/ImportFlow.tsx` **prima di scrivere**:
questo componente e' il suo gemello e ne segue la forma — `pick → preview →
conferma → rapporto`, senza cornice propria (niente `min-h-screen`, niente
`max-w-*`, niente `mx-auto`), con `onDone` e `onImported`. Chi lo monta decide la
cornice.

Cosa mostra l'anteprima, e ogni riga viene da un campo di `folder.preview`:

- **i file trovati**, per stagione, con quante righe ognuno ha — e quelli con un
  problema col loro messaggio accanto;
- **i nomi ignorati**, se ce ne sono: una cartella che sembra sbagliata deve dire
  perche';
- **cosa verrebbe installato**: la stagione corrente, quanti giocatori;
- **quanto storico**: quante stagioni, quante righe, quanti giocatori l'avranno e
  quanti no;
- **il confronto** col listone gia' installato, se c'e', con lo stesso componente
  che `ImportFlow` usa gia' — estrailo se e' ancora scritto in linea li' dentro,
  invece di scriverne un secondo;
- **`locked`**, che spegne il bottone con la ragione scritta accanto.

Concordanza singolare e plurale su **ogni** cifra, e anche fuori dal frammento
numerico. I casi a uno sono tutti raggiungibili: una stagione sola, un file
solo, un giocatore senza storico, un file saltato. Dove non serve un sostantivo,
la via corta e' toglierlo: **etichette e cifre invece di una frase**, come fanno
gia' `Installato` e il confronto.

- [ ] **Step 2: Riordina la sezione Dati**

In `DataSection.tsx`, tre sezioni in quest'ordine, con la terza staccata:

```tsx
      <section className="rounded-md border border-line bg-surface-panel p-4">
        <h2 className="text-title font-medium">Importa una cartella di listoni</h2>
        <p className="mt-1 text-base text-fg-muted">
          I file scaricati da Fantacalcio.it, quotazioni e statistiche insieme, quante stagioni
          vuoi. Installa il listone più recente e aggancia lo storico di tutte le altre.
        </p>
        <FolderFlow doneLabel="Fatto" onDone={…} onImported={…} />
      </section>

      <section className="rounded-md border border-line bg-surface-panel p-4">
        <h2 className="text-title font-medium">Importa un listone XLSX</h2>
        <p className="mt-1 text-base text-fg-muted">
          Un file di quotazioni solo, per aggiornare i prezzi a mercato aperto senza toccare
          lo storico.
        </p>
        <ImportFlow key={round} doneLabel="Fatto" onDone={…} />
      </section>
```

E la terza, staccata da una riga e detta per quello che e':

```tsx
      <section className="mt-8 border-t border-line pt-6">
        <h2 className="text-title font-medium text-fg-muted">Dataset compilato</h2>
        <p className="mt-1 text-base text-fg-muted">
          La cartella prodotta da «npm run dataset:build». Porterà i dati FBref — nome per
          esteso, minuti giocati, titolarità — il giorno che quello stadio verrà eseguito.
          Oggi contiene le stesse informazioni della cartella dei listoni.
        </p>
        <ImportaDataset onDone={…} />
      </section>
```

**L'ultima frase e' misurata**, non una scusa: il dataset installato ha
`hasFbref: false`, zero nomi per esteso e zero id esterni. Dirla e' il modo in
cui il documento 4 §6 vuole che un limite si nomini invece di lasciarlo scoprire.

> **Corretto dopo — 6 settembre 2026, task 8.** «Oggi contiene le stesse
> informazioni della cartella dei listoni» è **falsa**, e lo è anche nel
> messaggio di commit qui sotto, che è stato usato così. La misura che la
> reggeva riguardava **FBref**, e da lì è stata generalizzata a tutto il
> dataset: il dataset compilato porta anche le **sigle delle squadre**
> (`build.ts:128-129`, `name.slice(0, 3).toUpperCase()`) e i **rigoristi
> designati** (`build.ts:577-582` e `606`, da `penaltiesTaken >= 3`), che non
> vengono da FBref e che la rotta cartella non produce — scrive `code: null` e
> lascia `penalty_taker` a zero. Il testo dell'app è stato riscritto dal commit
> `6010193`; il riquadro in fondo al §2 della spec dice tutto per esteso.

- [ ] **Step 3: Verde**

```bash
npm run typecheck && npm test && npm run lint
```

Atteso: tutti e tre puliti, **345 test in 17 file**.

- [ ] **Step 4: Guardala nell'app, su una copia**

`bash .claude/skills/prova-pacchetto/run.sh dev` porta dentro le trappole
d'avvio. **Lavora su una copia di `userData`**: ogni import fa un backup e ne
vengono tenuti dieci. La copia va in una cartella che finisce per « (dev)»,
perche' `src/main/index.ts:27` fa
`app.setPath('userData', ${app.getPath('userData')} + ' (dev)')` — **appende, non
discende**. Sbagliando, l'app parte su un database nuovo e vuoto e sembra che la
copia non sia riuscita: se la barra laterale non elenca nessuna lega, sei li'.

**Non cliccare i bottoni che aprono un dialogo nativo**: bloccano il thread e da
DevTools non si chiudono. Quello che puoi guardare senza cliccarli e' la
disposizione delle tre sezioni e i testi a riposo. Se non riesci a vedere il
resto, **dillo nel rapporto** invece di dichiararlo verificato.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src/features/data/FolderFlow.tsx src/renderer/src/features/settings/DataSection.tsx
```

```bash
git commit -m "Impostazioni → Dati: la cartella per prima, il dataset in fondo

Tre strade, e non pari. La cartella e' il primo avvio e ogni settembre;
il file singolo e' gennaio, quando si aggiornano le quotazioni e lo
storico non serve. Il dataset compilato resta, staccato, e dice cosa
sara' invece di cosa non e': portera' i dati FBref il giorno che quello
stadio verra' eseguito, e oggi contiene le stesse informazioni della
cartella.

Quell'ultima frase e' misurata: il dataset installato ha hasFbref false,
zero nomi per esteso, zero id esterni.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 8: I documenti

**File:**
- Modifica: `docs/01-scope-e-modello-dati.md` (invariante 17, se la nomina)
- Modifica: `docs/02-flussi-e-schermate.md` (§3 e §4.12)
- Modifica: `docs/03-architettura.md` (l'elenco dei canali)
- Modifica: `docs/04-pipeline-dati.md` (§6)

**Interfacce:** nessuna. Questo task non tocca codice.

- [ ] **Step 1: `docs/04-pipeline-dati.md` §6 — la strada nuova**

Il §6 si chiama «Import nell'app» e ha due sottosezioni, «Dal dataset scaricato»
e «Dal file XLSX». Ne serve una terza, **«Dalla cartella dei listoni»**, che dica:
cosa legge, che l'aggancio e' per `Id` e non per nome, che installa la stagione
piu' recente e appende lo storico di tutte, e cosa **non** porta — nome per
esteso, anno di nascita, minuti, titolarita', clean sheet, e gli id esterni.

E **la regola dell'upsert va aggiornata**: la riga «Le statistiche si
sostituiscono per intero» ora e' vera per stagione, non per giocatore. Dillo, con
la ragione: un file che porta una stagione sola non deve cancellare quelle di cui
non parla.

- [ ] **Step 2: `docs/02-flussi-e-schermate.md` §3 e §4.12**

Il §3 ha la mappa: la riga «Dati» dice oggi «due import: XLSX e dataset», e
diventano tre. Il §4.12 descrive la sezione: aggiungi la strada nuova, e
**correggi la promessa** che dice «l'anteprima confronta col listone installato
prima di scrivere» — ora ci sono due strade su tre che lo fanno, e va detto
quale non lo fa e cosa ha al suo posto.

- [ ] **Step 3: `docs/03-architettura.md` — i canali**

L'elenco dei canali IPC e' stato riportato a **49** e verificato nei due versi.
Questo lavoro ne aggiunge **tre** — `folder.pick`, `folder.preview`,
`folder.import` — quindi diventano **52**. Aggiungi i tre e **aggiorna il
numero**, che e' scritto in prosa poco sopra.

Verificalo nei due versi invece di crederci, come e' stato fatto l'ultima volta:

```bash
npx tsx -e "
import { contracts } from './src/shared/contracts.ts'
console.log(Object.keys(contracts).length, 'canali')
"
```

- [ ] **Step 4: `docs/01-scope-e-modello-dati.md`**

Cerca se l'invariante 17 o il §4 nominano le strade d'import per numero o per
nome. Se lo fanno, aggiornali; se non lo fanno, **non toccare il file** — e dillo
nel rapporto, che una modifica non fatta con la ragione e' informazione, una non
fatta in silenzio no.

- [ ] **Step 5: Verde**

```bash
npm test
```

Atteso: **348 test in 17 file**, invariato. Questo task non tocca codice: se il
totale cambia, hai toccato qualcosa che non dovevi.

> **345 era la previsione, 348 è il fatto.** Il piano ha scritto 345 in cinque
> punti prima di cominciare; i giri di correzione dei task 2 e 3 hanno aggiunto
> tre test, e i file sono rimasti 17. Le cinque previsioni restano scritte come
> erano — un piano è un registro — ma la riga qui sopra è un'istruzione e va
> corretta, o il task 8 comincerebbe cercando una regressione che non c'è.

- [ ] **Step 6: Commit — e questo porta il trailer della versione**

> **Non è più vero che nessuno dei precedenti dichiari un salto.** Il commit
> `7f197e4` del task 7 porta `Release: minor`, adiacente a `Co-Authored-By:`
> come la regola vuole, e `npm run release:bump -- --spiega` lo vede: risponde
> `minor 7f197e4` e chiude con `salto: minor`. L'intervallo pesa già quello che
> deve, quindi il trailer qui sotto è superfluo — vince il più alto, non la
> somma — e un commit di soli documenti che si dichiara `minor` direbbe una cosa
> che non ha fatto lui. Va aggiunto solo se `--spiega` dovesse rispondere
> altrimenti.

Nessuno dei sette commit precedenti dichiara un salto, quindi peserebbero tutti
`patch`. Ma questo lavoro aggiunge una strada d'import, tre canali IPC e uno
schema di foglio condiviso: e' una **minor**. Vince il piu' alto dell'intervallo,
quindi basta dichiararlo una volta, qui.

```bash
git add docs/01-scope-e-modello-dati.md docs/02-flussi-e-schermate.md docs/03-architettura.md docs/04-pipeline-dati.md
```

```bash
git commit -m "I documenti dicono che le strade d'import sono tre

Il §6 del documento 4 ne descriveva due. La terza legge la cartella dei
file di Fantacalcio.it, aggancia per Id e non per nome, installa la
stagione piu' recente e appende lo storico di tutte le altre.

E la regola dell'upsert cambia di scopo: «le statistiche si
sostituiscono per intero» ora vale per stagione e non per giocatore,
perche' un file che porta una stagione sola non deve cancellare quelle
di cui non parla.

L'elenco dei canali passa da 49 a 52, riverificato nei due versi.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
Release: minor"
```
