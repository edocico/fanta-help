# La lega multi-annata — piano d'implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** far durare una lega più annate, con squadre che entrano ed escono di anno in anno, e
poterle confrontare — senza toccare la chiave che lega quasi tutto il resto dell'app.

**Architecture:** additiva. `league` **resta l'annata**, con la sua stagione, il suo budget, le sue
squadre e il suo stato; sopra nasce `league_series`, il contenitore permanente, e accanto
`team_lineage`, che dice quale squadra continua quale. Nessuna delle 224 righe che oggi nominano
`leagueId` cambia, nessuna delle 17 invarianti esistenti viene riscritta, il formato dello snapshot
e la sua impronta restano fermi. La strada dello split — `league` che perde `season_id` — è stata
misurata e scartata: la sua migrazione cancella dati in silenzio, e non compra niente di ciò che
l'utente ha chiesto. Il §3 della spec porta la misura.

**Tech Stack:** Electron + electron-vite · React + TypeScript · better-sqlite3 + Drizzle nel main ·
Tailwind v4 + shadcn/ui · Zustand + TanStack Query nel renderer · Vitest · electron-builder.

**Spec:** [`docs/superpowers/specs/2026-09-08-lega-multi-annata-design.md`](../specs/2026-09-08-lega-multi-annata-design.md)

---

## Global Constraints

Valgono per **ogni** task, e non vengono ripetuti dentro i task.

**Le tre regole di casa.** Il database vive solo nel main — il renderer non importa Drizzle e parla
solo con l'API tipizzata via IPC. Le invarianti stanno nei servizi, non nell'interfaccia: il bottone
si disabilita per cortesia, il servizio rivalida sempre. Ogni tipo è definito una volta sola in
`src/shared`, che non importa mai da `main` o `renderer`.

**Lingua.** Codice, identificatori, commenti e nomi di file in **inglese**. Testi rivolti all'utente
in **italiano**. I messaggi d'errore stanno in `src/shared/errors.ts` accanto al codice, mai sparsi
nei componenti.

**Errori.** Mai eccezioni attraverso il confine IPC: sempre `Result<T>` con un codice. Un servizio
che rifiuta chiama `raise('CODICE', {…})`; un `throw new Error` qualsiasi arriva al renderer come
`UNKNOWN` e il messaggio giusto sparisce senza che niente fallisca. Se una tabella ha un `UNIQUE`,
il servizio che la alimenta deve rifiutare **prima** che l'indice lanci.

**Scrittura.** Ogni scrittura che tocca più tabelle sta in una transazione, e ogni guardia va
**dentro** la transazione che protegge: `ipcMain.handle` non serializza le invoke.

**Migrazioni.** Gli statement di un file `.sql` vanno separati da `--> statement-breakpoint`:
`migrate()` passa ogni pezzo a `prepare().run()`, che rifiuta una stringa con più di uno statement.
La voce nuova di `drizzle/meta/_journal.json` deve avere un `when` **maggiore di `1788540919607`**,
o su ogni database esistente la migrazione viene saltata in silenzio.

**Indici.** Gli indici unici di questa fase sono **nudi**, senza `WHERE … IS NOT NULL`: in SQLite i
`NULL` sono già distinti dentro un indice unico, quindi il `WHERE` sarebbe inerte — e un indice
parziale non soddisfa una clausola `ON CONFLICT`, che questa repo usa.

**Test.** I test girano su Node e **non possono toccare il database**: la logica pura va in
`src/shared/domain.ts` e si prova con Vitest, i servizi si provano con `/prova-servizio` — sempre
**nei due versi**, il caso che passa e il caso che deve fallire. Un harness eseguito in un verso
solo stampa i numeri giusti anche col codice rotto.

**Il fissato.** Il database di sviluppo ha **quattro leghe, tutte su `2026-27`**, quindi **zero**
acquisti in un'annata precedente: nessuna prova di questa fase è possibile su di lui. Il Task 4 ne
costruisce uno apposta, e va messo in `<userData> (dev)`, perché il main fa
`app.setPath('userData', … + ' (dev)')` e sbagliando l'app parte su un database nuovo e vuoto.

**Le parole.** Il contenitore è la «lega», il figlio è l'«annata». «stagione» resta il listone,
«serie» non compare mai a schermo (confligge con «Serie A») e vive solo come nome di tabella.
Un messaggio che conta sa contare fino a **uno e a zero**, e l'articolo deve concordare.

**Il giunto fra le stagioni.** I confronti 2 e 3 risolvono un giocatore per `identity_key`
**attraversando** le stagioni. È l'unico posto dell'app in cui è voluto: ovunque altrove la
trappola del `CLAUDE.md` impone di filtrare anche per stagione. Va scritto accanto al codice.

**Canali.** Oggi sono **52** in `contracts` (più 2 topic in `events`, che non sono canali). Questa
fase ne aggiunge otto più quelli di lettura dei confronti. Il conteggio di testa del documento 3
(`docs/03-architettura.md:275`) si rifà **contando l'insieme**, non sommando a mano, e si verifica
confrontando gli insiemi nei due versi.

---

## Struttura dei file

| File | Responsabilità | Task |
|---|---|---|
| `drizzle/0004_league_series.sql` | La migrazione additiva: due tabelle, una colonna, tre indici | 2 |
| `drizzle/meta/_journal.json` | La voce della 0004, con `when` maggiore dell'ultima | 2 |
| `src/main/db/schema.ts` | Le definizioni Drizzle di `leagueSeries` e `teamLineage`, e `league.seriesId` | 2 |
| `src/shared/domain.ts` | `canCarryFrom`, `nextSeasonFor` — le due decisioni pure della fase | 3 |
| `tools/fixtures/multi-annata.ts` | Il fissato pluriennale, che oggi non esiste | 4 |
| `src/main/services/series.ts` | **Nuovo.** Il contenitore: crea, elenca, rinomina, aggancia, stacca, cancella | 5 |
| `src/main/services/lineage.ts` | **Nuovo.** Il filo fra le squadre: appaia e disfa | 6 |
| `src/main/services/comparison.ts` | **Nuovo.** Le letture dei quattro confronti | 11, 12 |
| `src/main/services/snapshot-io.ts` | Conserva lega e fili attraverso il cancella-e-ricrea dell'import | 7 |
| `src/shared/contracts.ts` · `src/main/ipc/handlers.ts` · `src/shared/types.ts` | I canali nuovi | 5, 6, 11, 12 |
| `src/shared/errors.ts` | I codici nuovi, e le parole nuove | 5, 6, 9, 13 |
| `src/renderer/src/features/leagues/Home.tsx` | Raggruppa per lega | 8 |
| `src/renderer/src/components/AppShell.tsx` | Il selettore che dice l'annata | 8 |
| `src/renderer/src/features/leagues/Wizard.tsx` | Accetta una lega preimpostata | 9 |
| `src/renderer/src/features/leagues/Pairing.tsx` | **Nuovo.** L'appaiamento — non riusa `TeamRows` | 10 |
| `src/renderer/src/features/comparison/` | **Nuovo.** Le due viste di confronto | 12 |

---

### Task 1: La stagione predefinita, e due note che mentono

**File:**
- Modifica: `src/renderer/src/components/Reference.tsx:147-184` (il docblock di `useClubs` e la riga 168)
- Modifica: `src/main/services/snapshot-io.ts:216-217` (solo commento)
- Modifica: `CLAUDE.md:58` (la riga «`identity_key` è la stessa in ogni stagione» della tabella delle trappole)
- Test: **nessun file di test.** La prova è una sonda usa-e-getta contro l'app in esecuzione, eseguita **nei due versi** — il perché sta nel Passo 3.

**Interfacce:**
- Consuma: niente dai task precedenti — è il primo. Dal codice esistente: `call('dataset.list')` che torna `{ id: string; label: string; … }[]` **ordinato crescente** (`src/main/ipc/handlers.ts:171-179`, il commento dice «*callers take the last one as the most recent*»); `usePlayersStore((s) => s.seasonId): string | null`, dove `null` significa «nessun override».
- Produce: `Reference.tsx` allineato agli altri tre selettori (`Wizard.tsx:76`, `PlayersView.tsx:237`, `ImportFlow.tsx:76` prendono tutti `at(-1)`) — dopo questo task i posti che scelgono una stagione predefinita sono **quattro e concordi**, ed è la precondizione che la Fase 9 non ne aggiunga un quinto discorde. Produce inoltre un fatto che i Task 2-8 useranno per costruire i propri fissati: **il database di sviluppo ha quattro stagioni (2023-24 → 2026-27) e 595 `identity_key` in più di una**, scritto dove chi lavora lo legge.

---

- [ ] **Passo 1: Il ramo di lavoro**

Il repo è su `main` e l'albero è **pulito**: `git status --porcelain` non stampa niente, e `drizzle/` arriva a `0003_team_colours.sql`. Il `git add` del Passo 10 nomina lo stesso i tre percorsi per esteso invece di usare `-A`: un commit deve contenere i file che il task nomina, non quelli che si trovano lì nel frattempo — una nota locale, uno script usa-e-getta, il lavoro di un'altra sessione. `-A` è una scommessa sul fatto che l'albero resti pulito da adesso fino al Passo 10, e non c'è ragione di scommettere.

```bash
cd /home/edoardocicognani/Code/fanta-help
git status --porcelain    # atteso: nessuna riga
git rev-parse --abbrev-ref HEAD
# se stampa "main":
git switch -c fase9-lega-multi-annata
```

---

- [ ] **Passo 2: Misurare il fatto che regge tutto il task, prima di toccare niente**

Le tre correzioni poggiano su un'unica misura: quante stagioni ha il database di sviluppo e dove stanno le sigle di club. Va rifatta adesso, non creduta — è il numero che finirà scritto in due commenti.

`sqlite3` non è installato su questa macchina; Node ha `node:sqlite` di serie. **Il contenuto vivo può stare nel WAL**: copiando il solo `.db` senza `-wal` e `-shm`, `node:sqlite` risponde `database disk image is malformed`, che sembra corruzione e non lo è.

```bash
D=$(mktemp -d)
cp ~/.config/"Fanta Help (dev)"/fanta-help.db     "$D/"
cp ~/.config/"Fanta Help (dev)"/fanta-help.db-wal "$D/" 2>/dev/null
cp ~/.config/"Fanta Help (dev)"/fanta-help.db-shm "$D/" 2>/dev/null
node -e "
const { DatabaseSync } = require('node:sqlite')
const db = new DatabaseSync('$D/fanta-help.db')
console.log('stagioni:', db.prepare('select id from season order by id').all().map(s => s.id).join(' '))
console.log('sigle per stagione:', db.prepare(\"select season_id, count(*) teams, sum(case when code is not null and code <> '' then 1 else 0 end) withcode from serie_a_team group by season_id order by season_id\").all())
console.log('righe player:', db.prepare('select count(*) n from player').get().n)
console.log('identity_key in piu di una stagione:', db.prepare('select count(*) n from (select identity_key from player group by identity_key having count(distinct season_id) > 1)').get().n)
"
```

Atteso, misurato l'8 settembre 2026:

```
stagioni: 2023-24 2024-25 2025-26 2026-27
sigle per stagione: 2023-24 → 20 squadre, 0 con sigla
                    2024-25 → 20 squadre, 0 con sigla
                    2025-26 → 20 squadre, 0 con sigla
                    2026-27 → 20 squadre, 20 con sigla
righe player: 2186
identity_key in piu di una stagione: 595
```

Se i numeri non tornano, **fermarsi e ricontarli**: i due commenti del Passo 7 li citano, e un numero sbagliato scritto in un commento è una specifica sbagliata.

---

- [ ] **Passo 3: La sonda usa-e-getta, e perché è lei la prova**

**La scelta, e la ragione.** Le due strade offerte erano un test usa-e-getta sulla scelta della stagione, oppure guidare l'app. Prendo la seconda, per tre motivi misurabili:

1. **La funzione da testare non esiste.** La scelta è una riga dentro un hook del renderer. Per darle un test bisognerebbe estrarla in `domain.ts` — e ciò che si estrarrebbe è `array.at(-1)`, il cui test è una tautologia: chi lo scrive sceglie il verso giusto nell'asserzione perché ha appena scelto il verso giusto nel codice. È un test che confronta due uscite della stessa decisione, la quarta delle cinque bugie che il `CLAUDE.md` elenca.
2. **La proposizione vera è a schermo**, non in memoria: «la sezione Squadre del pannello `?` è vuota». Dipende dal DOM, dal contenuto del database di sviluppo e dall'ordinamento di `dataset.list` insieme — nessuna funzione pura le tiene tutte e tre.
3. **La sonda si può eseguire nei due versi**, e un harness eseguito in un verso solo non prova niente: la si lancia **prima** della correzione (deve dire «sezione Squadre assente») e **dopo** (deve dire «20 sigle»). Il numero che vale è quello del verso rotto.

Due trappole del `CLAUDE.md` sono già dentro lo script, e nessuna delle due si annuncia quando la si prende:

- **Lo stesso evento sintetico emesso due volte.** L'`addEventListener` di `Reference` sta su `window`, in fase di **cattura**. Un `KeyboardEvent` con `bubbles` emesso su `document` risale a `window`: emetterlo su tutti e due «per sicurezza» fa girare due volte un commutatore, il pannello si apre e si richiude, e si legge come «la scorciatoia non fa niente». Si emette su **uno** solo, e la sonda prima **legge se il pannello è già aperto** — così una seconda esecuzione non lo chiude.
- **`Runtime.evaluate` e il contesto globale.** Ogni espressione gira nel contesto globale della pagina, che sopravvive alla chiamata: un `const` al primo giro fa fallire il secondo con `Identifier … has already been declared`, che si legge come un errore di sintassi nell'espressione appena scritta. Ogni espressione sta dentro una IIFE.

E una terza da tenere a mente mentre si guarda l'uscita: **la finestra è una sola e il DOM non dice chi ha premuto**. Se qualcuno sta usando l'app mentre la sonda gira, le sue battute compaiono come difetti. La sonda stampa lo stato **prima e dopo** il gesto, non solo dopo.

Lo script è usa-e-getta e **non va in git**: sta in un file temporaneo.

```bash
PROBE=${TMPDIR:-/tmp}/reference-clubs.mjs
cat > "$PROBE" <<'EOF'
// Usa-e-getta: legge la sezione "Squadre" del pannello `?` nell'app in esecuzione.
// Modellato su .claude/skills/prova-pacchetto/probe.mjs — una variante non e una
// ripartenza: le trappole di aggancio stanno li dentro.
const PORT = process.env.PORT || '9222'

const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
const target = list.filter((t) => t.type === 'page')[0]
if (!target) {
  console.log(`NESSUN TARGET DEVTOOLS su :${PORT} — l'app non e in esecuzione.`)
  process.exit(1)
}
console.log('target:', target.title, '|', target.url)

const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve) => { ws.onopen = resolve })
const pending = new Map()
ws.onmessage = (e) => {
  const m = JSON.parse(e.data)
  if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
}
let seq = 0
const evaluate = (expression) =>
  new Promise((resolve) => {
    const id = ++seq
    pending.set(id, resolve)
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }))
  })
const value = (r) => r.result?.result?.value ?? JSON.stringify(r)

// Ogni espressione in una IIFE: il contesto globale della pagina sopravvive.
const READ = `(() => {
  const panel = [...document.querySelectorAll('h2')].find((h) => h.textContent === 'Riferimento')
  const titles = [...document.querySelectorAll('section h3')].map((h) => h.textContent)
  const squadre = [...document.querySelectorAll('section')]
    .find((s) => s.querySelector('h3')?.textContent === 'Squadre')
  const codes = squadre ? [...squadre.querySelectorAll('dt')].map((d) => d.textContent.trim()) : null
  return JSON.stringify({
    aperto: panel !== undefined,
    sezioni: titles,
    sigleTrovate: codes === null ? null : codes.length,
    sigle: codes === null ? null : codes.slice(0, 6),
  })
})()`

console.log('\n===== PRIMA DEL GESTO =====')
console.log(value(await evaluate(READ)))

// Un solo dispatch, su window, dove sta l'addEventListener in fase di cattura.
// Il blur() serve perche il gestore ignora il tasto quando il fuoco e in un campo
// di testo (isTypingTarget). E si apre solo se non e gia aperto: il tasto commuta.
console.log('\n===== GESTO: `?` =====')
console.log(value(await evaluate(`(() => {
  const gia = [...document.querySelectorAll('h2')].some((h) => h.textContent === 'Riferimento')
  if (gia) return 'gia aperto, nessun tasto emesso'
  document.activeElement?.blur()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }))
  return 'keydown ? emesso su window'
})()`))

// Le due query di useClubs partono solo a pannello aperto: dataset.list, poi player.list.
await new Promise((r) => setTimeout(r, 2500))

console.log('\n===== DOPO IL GESTO =====')
console.log(value(await evaluate(READ)))

ws.close()
EOF
node --check "$PROBE" && echo "sonda scritta in $PROBE"
```

---

- [ ] **Passo 4: Il verso rotto — eseguire la sonda prima di correggere**

`run.sh dev` porta dentro le trappole d'avvio (`ELECTRON_RUN_AS_NODE` esportata dai terminali di VS Code, la chiusura per PID e mai per pattern) e lascia l'app aperta sulla 9222.

```bash
bash .claude/skills/prova-pacchetto/run.sh dev
```

Poi, con l'app in piedi:

```bash
node "${TMPDIR:-/tmp}/reference-clubs.mjs"
```

Atteso **prima** della correzione — il verso che conta:

```
===== DOPO IL GESTO =====
{"aperto":true,"sezioni":["Scorciatoie","Sigle","Ruoli Classic","Ruoli Mantra"],"sigleTrovate":null,"sigle":null}
```

Quattro sezioni su cinque, `Squadre` **assente**: `clubs.length > 0` è falso perché `seasons.data[0]` è `2023-24`, e su quella stagione le venti squadre hanno `code` nullo. Se invece la sonda mostra già `sigleTrovate: 20`, **fermarsi**: vuol dire che l'override del negozio è impostato (la vista Giocatori è stata visitata e ha scelto una stagione a mano) e la prova sta guardando un caso che non è quello. Riavviare l'app e rifare.

---

- [ ] **Passo 5: La correzione (a) e (b), nello stesso `Edit`**

Le due metà si toccano: (b) è un docblock che descrive (a), e correggerne una sola lascia il file che si contraddice. In `src/renderer/src/components/Reference.tsx`, sostituire l'ultimo paragrafo del docblock di `useClubs` e la riga della scelta.

Vecchio (righe 156-168):

```tsx
 * Fetched only once the panel is open, and on the key the players view already
 * uses, so it is free whenever that view has been visited and one call when it
 * has not. The season is the same fallback the players view applies: the store
 * holds an override, and `null` there means "the most recent import".
 */
function useClubs(open: boolean): { code: string; name: string }[] {
  const override = usePlayersStore((s) => s.seasonId)
  const seasons = useQuery({
    queryKey: ['dataset.list'],
    queryFn: () => call('dataset.list'),
    enabled: open,
  })
  const seasonId = override ?? seasons.data?.[0]?.id ?? null
```

Nuovo:

```tsx
 * Fetched only once the panel is open, and on the key the players view already
 * uses, so it is free whenever that view has been visited and one call when it
 * has not.
 *
 * The season is the *last resort* of the chain the players view applies, and
 * only that: the store's override, then the most recent import. The middle link
 * of `PlayersView.tsx:237` — the open league's season — cannot exist here,
 * because this panel is mounted in the shell, where no league is open. The
 * earlier wording claimed "the same fallback the players view applies", which
 * was two things at once: not the same chain, and not even the same end of it.
 *
 * `at(-1)`, not `[0]`. `dataset.list` orders by season ascending and says so in
 * as many words (`handlers.ts:171-179`: "callers take the last one as the most
 * recent"), and the other three callers — `Wizard.tsx:76`, `PlayersView.tsx:237`,
 * `ImportFlow.tsx:76` — all take the last. This hook took the first, the oldest,
 * and the cost was not a wrong label: measured on the development database on 8
 * September 2026, club codes exist on 2026-27 for all twenty clubs and on none
 * of the other three seasons, so `clubs.length > 0` was false and the whole
 * "Squadre" section rendered nothing at all.
 */
function useClubs(open: boolean): { code: string; name: string }[] {
  const override = usePlayersStore((s) => s.seasonId)
  const seasons = useQuery({
    queryKey: ['dataset.list'],
    queryFn: () => call('dataset.list'),
    enabled: open,
  })
  const seasonId = override ?? seasons.data?.at(-1)?.id ?? null
```

---

- [ ] **Passo 6: Il verso giusto — rieseguire la sonda**

Il renderer va ricostruito: **l'errore più facile di tutto il giro** è misurare senza aver ricaricato il renderer, e produce misure plausibili e vecchie. `run.sh dev` fa `npm run build` prima di lanciare, quindi si rilancia lui, non si ricarica a mano.

```bash
bash .claude/skills/prova-pacchetto/run.sh dev
node "${TMPDIR:-/tmp}/reference-clubs.mjs"
```

Atteso **dopo**:

```
===== DOPO IL GESTO =====
{"aperto":true,"sezioni":["Scorciatoie","Sigle","Ruoli Classic","Ruoli Mantra","Squadre"],"sigleTrovate":20,"sigle":["ATA","BOL","CAG","COM","CRE","FIO"]}
```

Venti sigle, cioè le venti squadre del 2026-27. Chiudere l'app per PID, mai per pattern (`pkill -f` combacia con la shell che lo esegue e la uccide):

```bash
kill "$(cat .claude/skills/prova-pacchetto/.run/app.pid)"
rm -f "${TMPDIR:-/tmp}/reference-clubs.mjs"
```

---

- [ ] **Passo 7: (c) Le due note scadute**

Dicono entrambe che «il database di sviluppo ha una stagione sola». Ne ha quattro, e la bugia è **nella direzione comoda**: chi le legge crede di non poter riprodurre il difetto della chiave d'identità, e invece oggi lo riproduce. Un `grep` sull'intero albero (escluso `node_modules` e il worktree `.claude/worktrees/giro-di-chiamata`, che è già fuso e rimovibile) dà esattamente questi due posti.

**Non usare `perl -pi -e`.** In modalità riga `$_` contiene il newline: un pattern che finisce per `\n` cancella la riga intera e lascia la successiva attaccata alla precedente — compila, il typecheck tace, e il commento dice un'altra cosa. E `perl -0pi -e 's///'` senza `/g` sostituisce solo la **prima** occorrenza, che in questa repo è quasi sempre in un commento. Per un testo su più righe si usa `python3` con un `replace` su una stringa esatta e un `assert` sul conteggio prima.

```bash
python3 - <<'PY'
from pathlib import Path

# 1. snapshot-io.ts — il commento resta in italiano, come tutto il blocco che lo
#    contiene: una meta' inglese e una meta' italiana sarebbero peggio della nota
#    scaduta.
p = Path('src/main/services/snapshot-io.ts')
s = p.read_text(encoding='utf-8')
old = (
    "   * Non si vedeva provandolo: il database di sviluppo ha una stagione sola, e\n"
    "   * con una sola la query sbagliata dà la risposta giusta.\n"
)
new = (
    "   * E si vede provandolo, al contrario di quel che questa riga ha detto fino\n"
    "   * all'8 settembre 2026: il database di sviluppo ha **quattro** stagioni\n"
    "   * (2023-24 → 2026-27), 2186 righe `player` e 595 `identity_key` presenti in\n"
    "   * più di una — quindi senza il filtro la mappa qui sotto terrebbe davvero la\n"
    "   * riga dell'anno sbagliato. Si rimisura senza `sqlite3`, che qui non è\n"
    "   * installato: `node:sqlite` sulla copia di `~/.config/Fanta Help (dev)/`,\n"
    "   * portandosi dietro anche `-wal` e `-shm` o il file si dichiara corrotto.\n"
)
assert s.count(old) == 1, f'occorrenze in snapshot-io.ts: {s.count(old)}'
p.write_text(s.replace(old, new), encoding='utf-8')

# 2. CLAUDE.md — una riga sola di una tabella markdown: la sostituzione tocca la
#    coda della cella e non introduce nessuna pipe, quindi il conteggio dei
#    separatori resta quello (l'hook `tabella` guarda proprio quello).
p = Path('CLAUDE.md')
s = p.read_text(encoding='utf-8')
old = ("Non si vede provandolo: il database di sviluppo ha **una stagione sola**, "
       "e con una sola la query sbagliata dà la risposta giusta |")
new = ("E oggi si vede provandolo: **il database di sviluppo ha quattro stagioni** "
       "(2023-24 → 2026-27), 2186 righe `player` e **595 `identity_key` in più di "
       "una** — misurato l'8 settembre 2026. Fino a quel giorno questa riga diceva "
       "«una stagione sola», cioè scusava dal provarlo proprio chi poteva. Si "
       "rimisura senza `sqlite3`, che non è installato, con `node:sqlite` su una "
       "copia di `~/.config/Fanta Help (dev)/fanta-help.db` presa **insieme a "
       "`-wal` e `-shm`**, o il file si dichiara `malformed` |")
assert s.count(old) == 1, f'occorrenze in CLAUDE.md: {s.count(old)}'
p.write_text(s.replace(old, new), encoding='utf-8')
print('due note corrette')
PY
```

Verificare che il testo vecchio non sopravviva da nessuna parte fuori dal worktree già fuso — e ricordare che **il silenzio di un `grep` non prova un'assenza**, quindi si guarda anche il verso positivo:

```bash
grep -rn "una stagione sola" --include=*.ts --include=*.md . \
  | grep -v node_modules | grep -v '.claude/worktrees/'
# atteso: solo docs/04-pipeline-dati.md:378, docs/05-roadmap-claude-code.md:379 e
# src/shared/domain.test.ts:859,862 — quattro righe che parlano d'altro (un file
# che porta una stagione sola, la roadmap, un caso di test). Nessuna delle due
# note corrette.
grep -c "quattro stagioni" CLAUDE.md   # atteso: 1
grep -c "quattro\*\* stagioni" src/main/services/snapshot-io.ts   # atteso: 1
```

**Avviso al Task 14 — questo passo gli toglie due ancore da sotto i piedi.** Le due stringhe appena sostituite sono esattamente ciò che il Task 14 cerca con un `assert s.count(vecchio) == 1`: la riga del `CLAUDE.md` nel suo Passo 12, il commento di `snapshot-io.ts` nel suo Passo 13. Dopo questo task **non esistono più**. Il Passo 13 lo prevede — apre con un `grep`, e su zero righe tira dritto — il Passo 12 no, e il suo `assert` esploderebbe su un albero in cui questo task è già passato. Questo task arriva per primo e resta com'è: è il Task 14 che deve saltare la sostituzione, già fatta qui, e ancorare l'inserimento delle sue due righe di tabella al **testo nuovo** scritto sopra — la cella che comincia con «E oggi si vede provandolo».

---

- [ ] **Passo 8: Provare che `snapshot-io.ts` è davvero solo commento**

«Ho toccato solo commenti» si dimostra invece di leggerlo: `esbuild --minify` sulle due versioni e `sha256` sull'uscita. **Niente `--loader`**: su un file che ha già la sua estensione esbuild risponde «"loader" without extension only applies when reading from stdin» e, con lo stderr soppresso, lascia due file **vuoti con lo stesso sha256** — `e3b0c442…`, l'hash della stringa vuota, che sembra esattamente la prova che cercavi. Si guarda che l'uscita **non sia vuota**.

```bash
D=$(mktemp -d)
git show HEAD:src/main/services/snapshot-io.ts > "$D/prima.ts"
cp src/main/services/snapshot-io.ts "$D/dopo.ts"
node_modules/.bin/esbuild --minify "$D/prima.ts" > "$D/prima.js"
node_modules/.bin/esbuild --minify "$D/dopo.ts"  > "$D/dopo.js"
wc -c "$D/prima.js" "$D/dopo.js"     # nessuno dei due deve essere 0
sha256sum "$D/prima.js" "$D/dopo.js" # i due hash devono coincidere
```

Se gli hash divergono, la modifica ha toccato codice eseguibile: rileggere il diff prima di proseguire.

---

- [ ] **Passo 9: Typecheck e test**

Mai `npx vitest`: senza la dipendenza `npx` non fallisce, **scarica un pacchetto diverso da internet** e muore con `Cannot find module 'vitest/config'`, che sembra un config rotto e non un `node_modules` monco. Si passa dagli script.

```bash
npm run typecheck
npm test
```

Atteso: typecheck pulito e **372 test in 17 file**, tutti verdi — questo task non aggiunge né toglie test, quindi il **totale** deve restare 372. Un totale più basso non è «meno lavoro», è un file di test che non compila più.

---

- [ ] **Passo 10: Il commit**

`git add` e `git commit` in **due chiamate separate**: se il permesso viene negato su un `add && commit`, non è stato eseguito niente, l'indice resta intatto, e il commit successivo prende quello vecchio — sembra riuscito e gli mancano i file. I tre percorsi sono nominati per esteso, e non `-A`, per la ragione del Passo 1: il commit deve contenere i file che il task ha toccato e nient'altro che nel frattempo sia comparso nell'albero — la sonda usa-e-getta è già stata rimossa al Passo 6, ma un `git status` prima di aggiungere costa niente.

```bash
git add src/renderer/src/components/Reference.tsx src/main/services/snapshot-io.ts CLAUDE.md
```

```bash
git commit -m "$(cat <<'EOF'
Il pannello ? sceglieva la stagione più vecchia, e due note dicevano il falso

`useClubs` prendeva `seasons.data[0]` mentre `dataset.list` ordina crescente e
il suo commento dice di prendere l'ultima; gli altri tre selettori — Wizard,
PlayersView, ImportFlow — prendono già `at(-1)`. Non era un'etichetta storta:
le sigle di club esistono solo sul 2026-27 (20 su 20, zero sulle altre tre
stagioni installate), quindi `clubs.length > 0` era falso e la sezione
«Squadre» del pannello ? non veniva resa affatto. Misurato guidando l'app nei
due versi: quattro sezioni prima, cinque e venti sigle dopo.

Sopra c'era un docblock che dichiarava di applicare «the same fallback the
players view applies», ed era falso due volte: non la stessa catena, e nemmeno
lo stesso capo. Riscritto per dire cosa fa davvero e perché il mezzo anello
della vista Giocatori — la stagione della lega aperta — qui non può esistere.

E due note scadute che scusavano dal provare: la trappola dell'identity_key nel
CLAUDE.md e il commento gemello di snapshot-io dicevano che il database di
sviluppo ha una stagione sola. Ne ha quattro, con 595 identity_key condivise su
2186 righe player. Ora dicono il numero vero e come rimisurarlo.

Release: patch
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: La migrazione 0004 e lo schema Drizzle

**File:**
- Crea: `drizzle/0004_league_series.sql`
- Crea: `drizzle/meta/0004_snapshot.json` (lo emette `drizzle-kit`, non si scrive a mano)
- Modifica: `src/main/db/schema.ts:241` (nuova `leagueSeries` prima di `league`), `src/main/db/schema.ts:273` (`seriesId` in `league`), `src/main/db/schema.ts:281` (`idx_series_season` fra gli indici di `league`), `src/main/db/schema.ts:325` (nuova `teamLineage` fra `fantaTeam` e `purchase`)
- Modifica: `drizzle/meta/_journal.json:34` (la voce `idx: 4`)
- Test: **nessun file Vitest.** I test girano su Node e non toccano il database (guardrail del documento 6 §2): un indice unico e una cascata non sono provabili da lì. La prova è l'harness usa-e-getta del Passo 6, eseguito sotto l'ABI di Electron con `/prova-servizio`, e non entra in repo.

**Interfacce:**
- Consuma: niente codice del Task 1 — solo le sue correzioni di prosa (la trappola dell'`identity_key` nel `CLAUDE.md` e il commento di `snapshot-io.ts:216` che dicevano «una stagione sola» dove il database di sviluppo ne ha quattro). Dallo stato attuale consuma `league` (`src/main/db/schema.ts:242`) e `fantaTeam` (`:302`), e `runMigrations(db)` di `src/main/db/migrate.ts`, che non cambia.
- Produce, e i task successivi importano da `src/main/db/schema.ts`:
  - `export const leagueSeries` — colonne `id: integer`, `uuid: text` (unique), `name: text`, `createdAt: integer`, `updatedAt: integer`
  - `league.seriesId: integer | null` con `.references(() => leagueSeries.id, { onDelete: 'set null' })`
  - `export const teamLineage` — `teamId: integer` (primary key, FK `fanta_team` cascade), `carriedFromTeamId: integer` (not null, FK `fanta_team` cascade), `createdAt: integer`
  - due indici unici a schema applicato: `idx_series_season` su `(league.series_id, league.season_id)` e `idx_lineage_ancestor` su `(team_lineage.carried_from_team_id)`, entrambi **nudi**, senza `WHERE`

---

- [ ] **Passo 1: le definizioni Drizzle in `src/main/db/schema.ts`**

Tre inserimenti e una colonna. La `leagueSeries` va **prima** di `export const league` (riga 242), perché `league.seriesId` la referenzia e la freccia di `references()` non basta a togliere l'ordine di dichiarazione per una tabella non circolare — `fantaTeam` usa `AnySQLiteColumn` proprio perché il suo caso *è* circolare, questo no.

Inserisci sopra `export const league = sqliteTable(`:

```ts
/**
 * The multi-year container: "Fanta fotta" is a series, and the `league` rows
 * under it are its years. Document 1 §3, added by the Fase 9 spec.
 *
 * The names diverge on purpose and this comment is the only place that says so:
 * on screen the container is called *la lega* and each `league` row *un'annata*,
 * because "stagione" is already taken by the listone (`season`) and "serie"
 * collides with Serie A, which this app names constantly. Renaming 224 lines of
 * `leagueId` for a synonym would cost as much as the split this spec rejected.
 */
export const leagueSeries = sqliteTable('league_series', {
  id: integer('id').primaryKey(),
  uuid: text('uuid').notNull().unique(),
  name: text('name').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
})
```

Dentro `league`, subito dopo `updatedAt: integer('updated_at').notNull(),` (riga 273):

```ts
    // Nullable by design, not by laziness: a league that lives a single year is
    // legitimate, and the leagues that already exist do not migrate — 0004 adds
    // the column and runs no UPDATE on the user's data.
    seriesId: integer('series_id').references(() => leagueSeries.id, {
      onDelete: 'set null',
    }),
```

Sempre in `league`, in fondo alla lista `(t) => [ … ]`, dopo il `check('league_status', …)` che chiude alla riga 282:

```ts
    // Invariant 18: a series holds at most one year per season. Bare, with no
    // `WHERE series_id IS NOT NULL`: SQLite already treats NULLs as distinct
    // inside a unique index, so the clause would be inert — and worse, a partial
    // index does not satisfy an ON CONFLICT clause, which this repo uses.
    uniqueIndex('idx_series_season').on(t.seriesId, t.seasonId),
```

E fra `fantaTeam` e `purchase`, cioè sopra `export const purchase = sqliteTable(` (riga 326):

```ts
/**
 * The thread between one year's team and the same team the year before, and it
 * is a table rather than a column on `fanta_team` for one reason: invariant 13
 * forbids any write to `purchase`, `fanta_team` and `league_slot` once a league
 * is `closed`, and pairing has to stay possible after the auction is over. The
 * invariant names three tables and document 1 says it implies no others.
 *
 * `team_id` is the primary key — a team has at most one ancestor — and
 * `idx_lineage_ancestor` says the opposite direction: a team is the ancestor of
 * at most one team (invariant 20). `carried_from_team_id` may point at any
 * earlier year, not only the one immediately before: a team that withdraws and
 * comes back later hooks straight onto its last season.
 *
 * What the database cannot say, and therefore lives in the service (invariant
 * 19): that the ancestor belongs to an *earlier year of the same league*.
 * SQLite allows no subquery inside a CHECK.
 */
export const teamLineage = sqliteTable(
  'team_lineage',
  {
    teamId: integer('team_id')
      .primaryKey()
      .references(() => fantaTeam.id, { onDelete: 'cascade' }),
    carriedFromTeamId: integer('carried_from_team_id')
      .notNull()
      .references(() => fantaTeam.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [uniqueIndex('idx_lineage_ancestor').on(t.carriedFromTeamId)],
)
```

`uniqueIndex` e `integer` sono già importati in cima al file (righe 3-12): non aggiungere import. Niente `check()` qui, e non è una dimenticanza della regola «l'enum di Drizzle emette zero SQL»: nessuna delle colonne nuove ha un dominio chiuso da difendere.

- [ ] **Passo 2: generare `.sql`, snapshot e voce di journal con `drizzle-kit`**

Non si scrive il journal a mano. `drizzle-kit` legge `drizzle.config.ts` (schema `./src/main/db/schema.ts`, out `./drizzle`), emette il `.sql`, **emette `meta/0004_snapshot.json`** — che è la ragione principale per passare di qui, perché la trappola 4 della spec §10 dice che senza snapshot della 0004 la prima migrazione generata dopo di lei ripartirebbe dallo schema del 0002 e riemetterebbe queste tabelle — e scrive la voce di journal con `when: Date.now()`, che è **maggiore di 1788540919607 per costruzione**.

```bash
node_modules/.bin/drizzle-kit generate --name league_series
```

Mai `npx drizzle-kit`: senza la dipendenza installata `npx` scarica un pacchetto qualsiasi da internet e lo esegue. Il binario locale c'è (`drizzle-kit` è fra le devDependencies).

Verificato che i tre file compaiono, e che lo snapshot generato registra l'`onDelete: "set null"` di `series_id` — cioè lo **snapshot è giusto**, ed è solo il `.sql` emesso a essere sbagliato. Da cui il passo che segue.

- [ ] **Passo 3: riscrivere `drizzle/0004_league_series.sql` a mano**

`drizzle-kit` perde la clausola: emette `ALTER TABLE \`league\` ADD \`series_id\` integer REFERENCES league_series(id);`, **senza `ON DELETE set null`**. Non è un dettaglio di stile. Misurato costruendo le due varianti a mano e cancellando una serie con un'annata attaccata:

```
generato da drizzle-kit: FOREIGN KEY constraint failed
scritto a mano (§4):     delete ok, league.series_id = null
```

Cioè con l'SQL generato `series.delete` del Task successivo morirebbe su un vincolo invece di staccare le annate, e il rifiuto arriverebbe al renderer come `UNKNOWN`.

Sostituisci **l'intero contenuto** del file con questo, che è il §4 della spec nel suo ordine (l'indentazione con tabulazioni è quella dello stile generato, e all'SQL non importa):

```sql
CREATE TABLE `league_series` (
	`id` integer PRIMARY KEY NOT NULL,
	`uuid` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `league_series_uuid_unique` ON `league_series` (`uuid`);
--> statement-breakpoint
ALTER TABLE `league` ADD `series_id` integer REFERENCES `league_series`(`id`) ON DELETE set null;
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_series_season` ON `league` (`series_id`,`season_id`);
--> statement-breakpoint
CREATE TABLE `team_lineage` (
	`team_id` integer PRIMARY KEY NOT NULL,
	`carried_from_team_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`team_id`) REFERENCES `fanta_team`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`carried_from_team_id`) REFERENCES `fanta_team`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_lineage_ancestor` ON `team_lineage` (`carried_from_team_id`);
```

I cinque `--> statement-breakpoint` sono la ragione d'essere di questo task. `migrate()` spezza il file su quel marcatore e passa ogni pezzo a `prepare().run()`, che rifiuta una stringa con più di uno statement: il Passo 7 lo misura. Le 0001, 0002 e 0003 hanno zero separatori perché sono statement **singoli** — non sono un precedente, e questa è la prima migrazione della repo con più di uno.

L'`ALTER TABLE … ADD` con `REFERENCES` è lecito solo perché la colonna nasce con default `NULL`, che è il caso: con un default diverso e `foreign_keys = ON`, SQLite lo rifiuterebbe.

- [ ] **Passo 4: controllare il `when` del journal**

L'ultimo `when` prima di questa fase è `1788540919607` (la 0003), e combacia esatto con l'ultimo `created_at` di `__drizzle_migrations` sul database di sviluppo. Il migratore confronta **solo** il timestamp dell'ultima riga: un `when` minore o uguale fa saltare la 0004 in silenzio su ogni database esistente, mentre su uno nuovo passerebbe comunque.

```bash
python3 -c "
import json
e = json.load(open('drizzle/meta/_journal.json'))['entries'][-1]
print(e)
assert e['tag'] == '0004_league_series', e
assert e['idx'] == 4, e
assert e['when'] > 1788540919607, 'when non maggiore di quello della 0003'
print('when ok')
"
```

Un file di configurazione si verifica **caricandolo**, non cercandone il testo: una chiave duplicata in JSON vincerebbe l'ultima e un `grep` troverebbe la prima.

- [ ] **Passo 5: typecheck e test**

```bash
npm run typecheck && npm test
```

Attesi verdi e **372 test in 17 file**: il numero conta quanto il colore, perché un file che non compila mostra *meno* test, non test rossi. Nessun test tocca le tabelle nuove — non può, e non è il posto.

- [ ] **Passo 6: scrivere l'harness di verifica**

Va nella cartella temporanea della sessione, non in repo: è uno strumento per guardare, non una suite. Sostituisci `<scratchpad>` col percorso della cartella di sessione.

```bash
cat > <scratchpad>/m0004.ts <<'TS'
/**
 * Throwaway: proves migration 0004 through the door that actually rejects it.
 * Run with `bash .claude/skills/prova-servizio/run.sh <this file>` — the trap it
 * guards is only visible under the Electron ABI, through prepare().
 */
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'

const WORK = mkdtempSync(join(tmpdir(), 'fh-0004-'))
const SRC = join(process.env.HOME!, '.config', 'Fanta Help (dev)', 'fanta-help.db')

// The live content can sit in the WAL: copying the .db alone answers
// `database disk image is malformed`, which looks like corruption and is not.
function copyDb(dest: string): string {
  for (const suffix of ['', '-wal', '-shm']) {
    if (existsSync(SRC + suffix)) copyFileSync(SRC + suffix, dest + suffix)
  }
  return dest
}

const TABLES = [
  'season', 'player', 'league', 'league_slot', 'fanta_team', 'purchase',
  'auction_log', 'league_snapshot', 'target', 'plan', 'plan_item',
]
const counts = (db: Database.Database) =>
  JSON.stringify(
    Object.fromEntries(
      TABLES.map((t) => [t, (db.prepare(`select count(*) c from ${t}`).get() as { c: number }).c]),
    ),
  )
const say = (label: string, fn: () => void) => {
  try { fn(); process.stdout.write(`${label}: accettato\n`) }
  catch (e) { process.stdout.write(`${label}: RIFIUTATO — ${(e as Error).message}\n`) }
}

/* -- A. the separators: the whole file through prepare(), which is what migrate() uses */
const whole = new Database(':memory:')
try {
  whole.prepare(readFileSync('drizzle/0004_league_series.sql', 'utf8')).run()
  process.stdout.write('A. prepare() sul file intero: ACCETTATO (i separatori non stanno reggendo niente)\n')
} catch (e) {
  process.stdout.write(`A. prepare() sul file intero: ${(e as Error).message}\n`)
}

/* -- B. the real database, before and after */
const db = new Database(copyDb(join(WORK, 'verify.db')))
db.pragma('foreign_keys = ON')
const before = counts(db)
migrate(drizzle(db), { migrationsFolder: 'drizzle' })
const after = counts(db)
process.stdout.write(`B. prima ${before}\n`)
process.stdout.write(`B. dopo  ${after}\n`)
process.stdout.write(`B. uguali: ${before === after}\n`)
process.stdout.write(`B. foreign_key_check: ${JSON.stringify(db.pragma('foreign_key_check'))}\n`)
process.stdout.write(`B. integrity_check: ${JSON.stringify(db.pragma('integrity_check'))}\n`)
process.stdout.write(
  `B. __drizzle_migrations: ${JSON.stringify(
    (db.prepare('select created_at from __drizzle_migrations order by created_at').all() as { created_at: number }[])
      .map((r) => r.created_at),
  )}\n`,
)
process.stdout.write(
  `B. ON DELETE di series_id: ${JSON.stringify(
    (db.pragma('foreign_key_list(league)') as { table: string; on_delete: string }[])
      .filter((f) => f.table === 'league_series')
      .map((f) => f.on_delete),
  )}\n`,
)

/* -- C. invariants 18 and 20, both ways */
db.prepare('update league set series_id = null').run()
process.stdout.write(
  `C. leghe fuori serie sulla stessa stagione: ${
    (db.prepare("select count(*) c from league where season_id = '2026-27'").get() as { c: number }).c
  } accettate\n`,
)
db.prepare("insert into league_series (id, uuid, name, created_at, updated_at) values (1, 'u1', 'Fanta fotta', 0, 0)").run()
const [a, b, c] = db.prepare('select id from league order by id limit 3').all() as { id: number }[]
say('C. due annate della stessa lega su stagioni diverse', () => {
  db.prepare('update league set series_id = 1 where id = ?').run(a.id)
  db.prepare("update league set season_id = '2025-26', series_id = 1 where id = ?").run(b.id)
})
say('C. due annate della stessa lega sulla stessa stagione', () => {
  db.prepare('update league set series_id = 1 where id = ?').run(c.id)
})
const teams = db.prepare('select id from fanta_team order by id limit 4').all() as { id: number }[]
const thread = (t: number, from: number) =>
  db.prepare('insert into team_lineage (team_id, carried_from_team_id, created_at) values (?, ?, 0)').run(t, from)
say('C. un filo', () => thread(teams[0].id, teams[2].id))
say('C. la stessa squadra con due antenate', () => thread(teams[0].id, teams[3].id))
say('C. la stessa antenata per due squadre', () => thread(teams[1].id, teams[2].id))

/* -- D. the `when`, in the direction that fails: equal to the 0003 one, the
      migration is skipped in silence on a database that already has the other three */
const BAD = join(WORK, 'badjournal')
mkdirSync(join(BAD, 'meta'), { recursive: true })
for (const f of ['0000_initial_schema', '0001_player_birth_year', '0002_player_full_name', '0003_team_colours', '0004_league_series']) {
  copyFileSync(join('drizzle', `${f}.sql`), join(BAD, `${f}.sql`))
}
const journal = JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8')) as {
  entries: { idx: number; when: number }[]
}
journal.entries[4].when = 1788540919607 // the 0003 one, i.e. not greater
writeFileSync(join(BAD, 'meta', '_journal.json'), JSON.stringify(journal, null, 2))
const stale = new Database(copyDb(join(WORK, 'stale.db')))
stale.pragma('foreign_keys = ON')
migrate(drizzle(stale), { migrationsFolder: BAD })
process.stdout.write(
  `D. con when = 1788540919607 · league_series esiste: ${
    (stale.prepare("select count(*) c from sqlite_master where name = 'league_series'").get() as { c: number }).c > 0
  }, righe in __drizzle_migrations: ${
    (stale.prepare('select count(*) c from __drizzle_migrations').get() as { c: number }).c
  }\n`,
)
TS
```

Quattro cose che questo file fa apposta e che non vanno tolte credendole rumore:

1. **La copia porta anche `-wal` e `-shm`.** Copiando il solo `.db`, il contenuto vivo resta nel WAL e l'apertura risponde `database disk image is malformed`, che sembra corruzione e non lo è.
2. **La parte A passa da `prepare()`, non da `exec()`.** `exec()` accetta il multi-statement, quindi una verifica scritta con lui sarebbe cieca esattamente al difetto che questo task esiste per evitare: sarebbe «il doppione più gentile della cosa che imita».
3. **`process.stdout.write` e non `console.log`.** In questa repo `console.log` sparisce dagli harness e il blocco sembra non essere stato eseguito.
4. **La parte D prova il verso rotto.** Un harness eseguito in un verso solo stampa i numeri giusti anche col codice sbagliato: il numero che vale è quello del verso che deve fallire.

- [ ] **Passo 7: eseguirlo e confrontare con l'atteso**

```bash
bash .claude/skills/prova-servizio/run.sh <scratchpad>/m0004.ts
```

Lo script trova da sé il binario di Electron da `node_modules/electron/path.txt` — non scrivere il percorso a mano, differisce fra Fedora e macOS. Uscita misurata, riga per riga (l'ultimo timestamp è quello che ha scritto `drizzle-kit`, quindi il tuo differirà):

```
A. prepare() sul file intero: The supplied SQL string contains more than one statement
B. prima {"season":4,"player":2186,"league":4,"league_slot":16,"fanta_team":19,"purchase":35,"auction_log":47,"league_snapshot":1,"target":4,"plan":1,"plan_item":1}
B. dopo  {"season":4,"player":2186,"league":4,"league_slot":16,"fanta_team":19,"purchase":35,"auction_log":47,"league_snapshot":1,"target":4,"plan":1,"plan_item":1}
B. uguali: true
B. foreign_key_check: []
B. integrity_check: [{"integrity_check":"ok"}]
B. __drizzle_migrations: [1788181069637,1788248644108,1788454519607,1788540919607,1788840145669]
B. ON DELETE di series_id: ["SET NULL"]
C. leghe fuori serie sulla stessa stagione: 4 accettate
C. due annate della stessa lega su stagioni diverse: accettato
C. due annate della stessa lega sulla stessa stagione: RIFIUTATO — UNIQUE constraint failed: league.series_id, league.season_id
C. un filo: accettato
C. la stessa squadra con due antenate: RIFIUTATO — UNIQUE constraint failed: team_lineage.team_id
C. la stessa antenata per due squadre: RIFIUTATO — UNIQUE constraint failed: team_lineage.carried_from_team_id
D. con when = 1788540919607 · league_series esiste: false, righe in __drizzle_migrations: 4
```

Cosa leggere in ognuna:

- **A** è la trappola dei separatori vista dal verso in cui si manifesta. Se dicesse «ACCETTATO», il file avrebbe uno statement solo e non è questo.
- **B** è il §4 della spec riprodotto: undici tabelle identiche prima e dopo, `foreign_key_check` vuoto, `integrity_check: ok`, **cinque** righe in `__drizzle_migrations` dove ce n'erano quattro, e la cascata `SET NULL` sopravvissuta al Passo 3.
- **C** sono le invarianti 18 e 20 nei due versi. Le **quattro** leghe di sviluppo stanno tutte su 2026-27 e fuori serie: passano tutte, cioè l'indice nudo si comporta come il §4 prevede e il `WHERE … IS NOT NULL` sarebbe stato inerte. I tre rifiuti sono `UNIQUE constraint failed` grezzi, e va bene qui: convertirli nel rifiuto di casa è compito dei servizi del Task successivo, e un `UNIQUE constraint failed` che sfugge da lì arriva al renderer come `UNKNOWN`.
- **D** è il `when` nel verso rotto: `league_series` non esiste e le righe di migrazione restano quattro, senza un errore. È il silenzio che questo passo esiste per far vedere.

L'harness è usa e getta: finito il confronto, cancellalo. Vive fuori dalla repo, quindi `untracked-guard` non ha niente da dire.

- [ ] **Passo 8: commit, in due comandi separati**

```bash
git add drizzle/0004_league_series.sql drizzle/meta/0004_snapshot.json drizzle/meta/_journal.json src/main/db/schema.ts
```

```bash
git commit -m "$(cat <<'EOF'
Le annate di una lega hanno dove stare, e la migrazione ha i suoi separatori

league_series è il contenitore, team_lineage il filo fra le squadre di due
annate, league.series_id il legame — nullable, perché una lega di un anno solo
resta legittima e nessuna delle quattro esistenti migra.

La 0004 è la prima migrazione della repo con più di uno statement: migrate()
passa ogni pezzo a prepare(), che rifiuta il multi-statement con «The supplied
SQL string contains more than one statement». Le 0001-0003 non sono un
precedente, sono statement singoli.

Il .sql è scritto a mano perché drizzle-kit perde la clausola: emette REFERENCES
league_series(id) senza ON DELETE set null, e cancellare una serie con un'annata
attaccata risponde FOREIGN KEY constraint failed invece di staccarla. Lo
snapshot generato invece è giusto e serve, o la prossima migrazione generata
riemetterebbe queste tabelle.

Verificato su una copia del database vero, attraverso migrate(): undici tabelle
identiche prima e dopo, foreign_key_check vuoto, integrity_check ok. E nel verso
rotto: con when uguale a quello della 0003 la migrazione viene saltata in
silenzio, quattro righe in __drizzle_migrations e nessuna tabella nuova.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Il trailer `Release:` sta **accanto** a `Co-Authored-By:`, senza riga vuota in mezzo: git considera trailer solo l'ultimo blocco contiguo, e staccandolo `npm run release:bump -- --spiega` direbbe che nessun commit dichiara un salto mentre il salto verrebbe applicato lo stesso. E se `git add` viene negato dal sistema dei permessi non è stato eseguito niente: guarda `git status` prima di rilanciare il commit.

---

### Task 3: L'aggancio lecito, come funzione pura

**File:**
- Modifica: `src/shared/domain.ts:1779` (in fondo al file, dopo `callRound`)
- Modifica: `src/shared/domain.test.ts:2-57` (il blocco di import) e in fondo al file, dopo `describe('il frammento delle chiamate', …)`
- Test: `src/shared/domain.test.ts`
- Temporaneo, non committato: il TSV delle mutazioni sotto `$(mktemp -d)`

**Interfacce:**
- Consuma: niente dai task precedenti. `domain.ts` è puro — nessun import da `main`, da `renderer`, da Node o dal DOM — e questo task non ne aggiunge nessuno. Conosce lo schema del Task 1 (`league.series_id`, `team_lineage`) soltanto come forma dei suoi argomenti, mai come tabella.
- Produce, e i task successivi importano da `@shared/domain`:
  - `export type CarryCheck = { ok: true } | { ok: false; reason: 'same-league' | 'no-series' | 'other-series' | 'not-earlier' }`
  - `export function canCarryFrom(team: { leagueId: number; seriesId: number | null; seasonId: string }, ancestor: { leagueId: number; seriesId: number | null; seasonId: string }): CarryCheck` — la metà pura dell'invariante 19. La userà `pairTeam` in `src/main/services/lineage.ts`, dentro la transazione, mappando i quattro `reason` sui quattro codici `CARRY_SAME_LEAGUE`, `CARRY_NO_SERIES`, `CARRY_OTHER_SERIES`, `CARRY_NOT_EARLIER`; e la rivalideranno `detachFromSeries` e `deleteSeries`, che possono rendere falsa a posteriori la 19 su righe già scritte.
  - `export function nextSeasonFor(installed: readonly string[], taken: readonly string[]): string | null` — la stagione da preimpostare nel gesto «Continua l'anno prossimo». `null` diventa il rifiuto `NO_NEXT_SEASON`.

---

- [ ] **Passo 1: i test, prima del codice**

Aggiungi i tre nomi al blocco di import in testa a `src/shared/domain.test.ts`, in ordine alfabetico dove i vicini lo sono: `canCarryFrom` accanto a `canStartAuction` e `canTransition`, `nextSeasonFor` fra `move` e `permutationOf`, e il tipo `CarryCheck` accanto agli altri `type` in fondo alla lista.

```ts
import {
  backupsToPrune,
  bonusIndex,
  callRound,
  canCarryFrom,
  canStartAuction,
  canTransition,
  // … il resto invariato …
  move,
  nextSeasonFor,
  permutationOf,
  // … il resto invariato …
  type ClassicRole,
  type CarryCheck,
  type PricedPlayer,
  // … il resto invariato …
} from './domain'
```

Poi, **in fondo al file**, dopo l'ultimo `describe`:

```ts
describe('l’aggancio fra due annate, invariante 19', () => {
  /**
   * `canCarryFrom` is the pure half of invariant 19: "the ancestor of a team
   * belongs to an earlier annata of the same league". The rows it judges are
   * read by the service inside the transaction; nothing here touches a
   * database.
   *
   * Every case asserts the `reason`, not just `ok === false`. Four guards that
   * all answer "no" are indistinguishable from one guard that answers "no", and
   * the four reasons are four different sentences on the screen.
   */

  // 2026-27 e 2027-28 della stessa lega: due righe `league`, una serie sola.
  const corrente = { leagueId: 12, seriesId: 3, seasonId: '2027-28' }
  const passata = { leagueId: 7, seriesId: 3, seasonId: '2026-27' }

  it('accetta un’antenata dell’annata precedente della stessa lega', () => {
    expect(canCarryFrom(corrente, passata)).toEqual({ ok: true })
  })

  it('accetta un salto d’anno: 2025-26 → 2027-28', () => {
    // Il caso che l'utente ha nominato per primo: una squadra si ritira e più
    // tardi rientra, e si aggancia al suo ultimo anno, non a quello prima.
    // La spec §4 lo dice per esteso: `carried_from_team_id` può puntare a
    // qualsiasi annata precedente.
    const rientrata = { leagueId: 12, seriesId: 3, seasonId: '2027-28' }
    const ultimoAnnoGiocato = { leagueId: 5, seriesId: 3, seasonId: '2025-26' }
    expect(canCarryFrom(rientrata, ultimoAnnoGiocato)).toEqual({ ok: true })
  })

  it('rifiuta una squadra della stessa annata', () => {
    const sorella = { leagueId: 12, seriesId: 3, seasonId: '2027-28' }
    expect(canCarryFrom(corrente, sorella)).toEqual({ ok: false, reason: 'same-league' })
  })

  it('la stessa annata è «same-league» anche quando la lega non ha una serie', () => {
    // L'ordine delle guardie è parte del contratto: una squadra appaiata a una
    // sorella dice "sono la stessa annata", che è la frase utile, e non "non
    // sei in nessuna lega", che manda a creare una serie senza motivo.
    const sola = { leagueId: 4, seriesId: null, seasonId: '2026-27' }
    const sorella = { leagueId: 4, seriesId: null, seasonId: '2026-27' }
    expect(canCarryFrom(sola, sorella)).toEqual({ ok: false, reason: 'same-league' })
  })

  it('rifiuta quando l’annata corrente non è in nessuna lega', () => {
    const orfana = { leagueId: 12, seriesId: null, seasonId: '2027-28' }
    expect(canCarryFrom(orfana, passata)).toEqual({ ok: false, reason: 'no-series' })
  })

  it('rifiuta quando l’antenata non è in nessuna lega', () => {
    const orfana = { leagueId: 7, seriesId: null, seasonId: '2026-27' }
    expect(canCarryFrom(corrente, orfana)).toEqual({ ok: false, reason: 'no-series' })
  })

  it('rifiuta due annate che non sono in nessuna lega, e non le crede parenti', () => {
    // Il caso pericoloso: `null !== null` è falso, quindi senza la guardia
    // esplicita due leghe fuori serie passerebbero il confronto delle serie e
    // l'aggancio sarebbe lecito. Due leghe che non c'entrano niente
    // diventerebbero la stessa lega.
    const una = { leagueId: 1, seriesId: null, seasonId: '2027-28' }
    const altra = { leagueId: 2, seriesId: null, seasonId: '2026-27' }
    expect(canCarryFrom(una, altra)).toEqual({ ok: false, reason: 'no-series' })
  })

  it('rifiuta un’antenata di un’altra lega', () => {
    const estranea = { leagueId: 9, seriesId: 4, seasonId: '2026-27' }
    expect(canCarryFrom(corrente, estranea)).toEqual({ ok: false, reason: 'other-series' })
  })

  it('rifiuta un’antenata più recente', () => {
    expect(canCarryFrom(passata, corrente)).toEqual({ ok: false, reason: 'not-earlier' })
  })

  it('rifiuta due annate della stessa stagione', () => {
    // Lo stato che l'invariante 18 vieta con `idx_series_season`. L'indice può
    // essere caduto — o la serie può essere stata ricomposta a mano — e la
    // funzione deve dire di no lo stesso: è il confronto sul filo fra `>` e
    // `>=`.
    const gemella = { leagueId: 8, seriesId: 3, seasonId: '2027-28' }
    expect(canCarryFrom(corrente, gemella)).toEqual({ ok: false, reason: 'not-earlier' })
  })

  it('il ramo lecito si restringe a `ok: true` per il chiamante', () => {
    // Il servizio distingue i quattro rifiuti leggendo `reason`, che esiste
    // solo sul ramo negativo: se l'unione smettesse di essere discriminata,
    // `lineage.ts` non compilerebbe più e nessun test se ne accorgerebbe.
    const esito: CarryCheck = canCarryFrom(corrente, passata)
    expect(esito.ok ? 'lecito' : esito.reason).toBe('lecito')
  })
})

describe('la stagione da proporre all’annata nuova, spec §6', () => {
  /**
   * The mistake this function exists to prevent: preselecting "the most recent
   * installed listone", which in September is the very season the league is
   * finishing, and which invariant 18 forbids as a second annata of the same
   * league. An index violation would become a stack trace; here it becomes a
   * sentence.
   */

  it('propone il listone nuovo quando c’è', () => {
    const installed = ['2023-24', '2024-25', '2025-26', '2026-27', '2027-28']
    expect(nextSeasonFor(installed, ['2026-27'])).toBe('2027-28')
  })

  it('non propone la stagione che la lega sta già giocando', () => {
    // Il caso normale di settembre: il 2027-28 non è ancora uscito. La più
    // recente installata è la stessa che stai continuando, quindi la funzione
    // scende. Il 2025-26 non è un ripiego arbitrario: `series.attach` permette
    // di mettere in una lega un'annata passata, e riempire un buco all'indietro
    // è un gesto legittimo. La sola cosa vietata è ripetere una stagione.
    const installed = ['2023-24', '2024-25', '2025-26', '2026-27']
    expect(nextSeasonFor(installed, ['2026-27'])).toBe('2025-26')
  })

  it('salta le stagioni che la lega ha già, anche in mezzo', () => {
    const installed = ['2023-24', '2024-25', '2025-26', '2026-27']
    expect(nextSeasonFor(installed, ['2026-27', '2025-26'])).toBe('2024-25')
  })

  it('salta l’anno che manca al listone: 2025-26 → 2027-28', () => {
    // Tre listoni installati con un buco: il 2026-27 non è mai stato importato.
    // La lega ha giocato il 2025-26 e prosegue sul 2027-28.
    const installed = ['2023-24', '2025-26', '2027-28']
    expect(nextSeasonFor(installed, ['2025-26'])).toBe('2027-28')
  })

  it('con nessuna stagione presa propone la più recente installata', () => {
    expect(nextSeasonFor(['2023-24', '2024-25', '2025-26'], [])).toBe('2025-26')
  })

  it('senza listoni installati non propone niente', () => {
    expect(nextSeasonFor([], [])).toBeNull()
    expect(nextSeasonFor([], ['2026-27'])).toBeNull()
  })

  it('quando la lega ha già tutte le stagioni installate non propone niente', () => {
    const installed = ['2023-24', '2024-25', '2025-26', '2026-27']
    expect(nextSeasonFor(installed, [...installed])).toBeNull()
  })

  it('una stagione presa che non è installata non conta come installata', () => {
    // Una lega importata da un'altra macchina può portarsi dietro un'annata su
    // una stagione che qui non c'è. Non è una stagione da proporre né una da
    // scartare due volte.
    expect(nextSeasonFor(['2023-24', '2024-25'], ['2027-28'])).toBe('2024-25')
  })
})
```

Esegui adesso, e guarda che falliscano per il motivo giusto — `canCarryFrom is not a function`, non un `expect` sbagliato:

```bash
npm test -- src/shared/domain.test.ts
```

- [ ] **Passo 2: le due funzioni in `src/shared/domain.ts`**

In fondo al file, dopo `callRound`:

```ts
/* --------------------------------------- the multi-annata league, spec §5 */

/**
 * Whether a team may declare itself the continuation of another, and if not,
 * which of the four reasons applies.
 *
 * A discriminated union rather than a boolean because the four refusals are four
 * different sentences: `errors.ts` maps them onto `CARRY_SAME_LEAGUE`,
 * `CARRY_NO_SERIES`, `CARRY_OTHER_SERIES` and `CARRY_NOT_EARLIER`, and a caller
 * that could only say "no" would have to guess which.
 */
export type CarryCheck =
  | { ok: true }
  | { ok: false; reason: 'same-league' | 'no-series' | 'other-series' | 'not-earlier' }

/**
 * Invariant 19, the pure half: the ancestor of a team belongs to an **earlier
 * annata of the same league**.
 *
 * SQLite cannot express this — a `CHECK` admits no subquery — so it lives in
 * code, which means it can go silent. What the caller supplies is two rows'
 * worth of facts, read from `fanta_team` joined to `league`; the reading stays in
 * `services/lineage.ts` and happens **inside** the transaction, because a guard
 * separated from its write by an `await` protects the past.
 *
 * The order of the guards is part of the contract, not an accident:
 *
 * - `same-league` first, so two teams of the same annata are told they are the
 *   same annata rather than sent off to create a series they do not need.
 * - `no-series` before the comparison, because `null !== null` is **false**: two
 *   leagues that belong to no series at all would otherwise pass the series
 *   check and be treated as relatives. That is the one wrong answer here that
 *   would be a wrong answer in the permissive direction.
 * - `>=` and not `>` on the seasons: two annate of one league can never share a
 *   season (invariant 18, `idx_series_season`), and if one day they did — a
 *   series recomposed by hand — an ancestor from the same season is still not an
 *   ancestor.
 *
 * Season ids are compared as strings on purpose: `season_id` is fixed-width
 * `YYYY-YY` (document 4 §3), so lexicographic order **is** chronological order,
 * and `seasonWindow` above already relies on the same property.
 */
export function canCarryFrom(
  team: { leagueId: number; seriesId: number | null; seasonId: string },
  ancestor: { leagueId: number; seriesId: number | null; seasonId: string },
): CarryCheck {
  if (team.leagueId === ancestor.leagueId) return { ok: false, reason: 'same-league' }
  if (team.seriesId === null || ancestor.seriesId === null) return { ok: false, reason: 'no-series' }
  if (team.seriesId !== ancestor.seriesId) return { ok: false, reason: 'other-series' }
  if (ancestor.seasonId >= team.seasonId) return { ok: false, reason: 'not-earlier' }
  return { ok: true }
}

/**
 * The season "Continua l'anno prossimo" preselects: the most recent installed
 * listone this league does **not** already have, or `null` when there is none.
 *
 * Not "the most recent installed", which is the natural mistake and produces, in
 * the normal case, exactly the state invariant 18 forbids: when a 2026-27
 * auction ends the 2027-28 listone is not out yet, so the most recent installed
 * season is the very one being continued. A unique-index violation would reach
 * the renderer as `UNKNOWN`; `null` reaches it as `NO_NEXT_SEASON`, which says
 * what to do — import the listone first.
 *
 * It can hand back a season **earlier** than the one being continued, and that is
 * deliberate: `series.attach` puts an existing annata into a league, so filling a
 * hole backwards is a legitimate gesture. The only thing forbidden is repeating a
 * season the league already has.
 *
 * `installed` is expected ascending and is not sorted here. That is the contract
 * `dataset.list` already keeps — its own comment says "callers take the last one
 * as the most recent", and four call sites do — and a defensive `sort()` no test
 * could ever see fail would be a line that means nothing.
 */
export function nextSeasonFor(installed: readonly string[], taken: readonly string[]): string | null {
  for (let i = installed.length - 1; i >= 0; i -= 1) {
    const season = installed[i]
    if (!taken.includes(season)) return season
  }
  return null
}
```

Nessuna guardia sulla lista vuota: il ciclo non gira e la funzione cade sul `return null`. Una `if (installed.length === 0) return null` sarebbe irraggiungibile per costruzione, cioè una mutazione destinata a sopravvivere e una riga che il `CLAUDE.md` chiede di togliere invece di coprire.

- [ ] **Passo 3: verde e tipi**

```bash
npm test -- src/shared/domain.test.ts && npm run typecheck
```

- [ ] **Passo 4: contare le occorrenze prima di mutare**

Le mutazioni vanno ancorate alla riga del dato, e il `perl -0pi -e 's///'` senza `/g` colpisce la **prima** occorrenza — che in questa repo è quasi sempre dentro un commento, perché i docblock citano i valori che spiegano. Qui i docblock nominano `null !== null`, `>=`, `>` e `NO_NEXT_SEASON`, quindi il rischio è reale. Conta prima:

```bash
grep -c "if (team.leagueId === ancestor.leagueId) return { ok: false, reason: 'same-league' }" src/shared/domain.ts
grep -c "if (team.seriesId === null || ancestor.seriesId === null) return { ok: false, reason: 'no-series' }" src/shared/domain.ts
grep -c "if (team.seriesId !== ancestor.seriesId) return { ok: false, reason: 'other-series' }" src/shared/domain.ts
grep -c "if (ancestor.seasonId >= team.seasonId) return { ok: false, reason: 'not-earlier' }" src/shared/domain.ts
grep -c 'if (!taken.includes(season)) return season' src/shared/domain.ts
grep -c 'for (let i = installed.length - 1; i >= 0; i -= 1)' src/shared/domain.ts
```

Devono rispondere **1** tutte e sei. Se una risponde 2, l'espressione della mutazione va allungata fino a essere unica, o la mutazione colpirà la prosa e la skill risponderà `SOPRAVVISSUTA` per la ragione sbagliata.

- [ ] **Passo 5: il giro delle mutazioni**

Sette mutazioni, una per invariante, ognuna una modifica che un lettore distratto potrebbe fare davvero. Il TSV vuole una tabulazione vera fra descrizione ed espressione, quindi si scrive con `printf` e non a mano; le due espressioni che contengono `!` stanno fra apici semplici, le altre fra doppi apici perché contengono apici semplici loro.

```bash
TSV="$(mktemp -d)/mutazioni-lineage.tsv"
printf '%s\t%s\n' \
  "guardia same-league tolta" "s/  if \(team\.leagueId === ancestor\.leagueId\) return \{ ok: false, reason: 'same-league' \}\n//" \
  "guardia no-series tolta: due leghe fuori serie diventano parenti" "s/  if \(team\.seriesId === null \|\| ancestor\.seriesId === null\) return \{ ok: false, reason: 'no-series' \}\n//" \
  "confronto delle serie invertito" "s/if \(team\.seriesId !== ancestor\.seriesId\)/if (team.seriesId === ancestor.seriesId)/" \
  "stessa stagione accettata come antenata" "s/if \(ancestor\.seasonId >= team\.seasonId\)/if (ancestor.seasonId > team.seasonId)/" \
  "verso del tempo invertito" "s/if \(ancestor\.seasonId >= team\.seasonId\)/if (ancestor.seasonId <= team.seasonId)/" \
  'la lega si riprende la stagione che ha gia (il difetto del §6)' 's/if \(!taken\.includes\(season\)\) return season/return season/' \
  'scandisce le stagioni dalla piu vecchia' 's/for \(let i = installed\.length - 1; i >= 0; i -= 1\)/for (let i = 0; i < installed.length; i += 1)/' \
  > "$TSV"
cat -A "$TSV" | head -3   # deve mostrare un ^I fra le due colonne
bash .claude/skills/muta/muta.sh src/shared/domain.ts "$TSV" src/shared/domain.test.ts
```

Il totale dei test del file va letto a ogni giro: `FILE SCARTATO` — la mutazione ha rotto la sintassi e Vitest ha buttato il file — si riconosce solo dal totale che cala, e non è una guardia inerte ma una prova non eseguita. Allo stesso modo `ESPRESSIONE NON APPLICATA` vuol dire che il `perl` non ha combaciato: si torna al passo 4.

Atteso: sette `uccisa`. La sesta e la settima sono le due che contano di più — la sesta *è* il difetto che la spec §6 descrive, cioè la funzione che ripropone la stagione già presa; la settima è la stessa funzione che sceglie dal verso sbagliato della lista.

- [ ] **Passo 6: riportare i sopravvissuti, invece di archiviarli**

Scrivi l'esito nel messaggio finale del task, mutazione per mutazione. Una `SOPRAVVISSUTA` non è automaticamente un test da aggiungere: le tre letture possibili, in ordine di frequenza in questa repo, sono

1. **manca un caso al limite** — quasi sempre il confronto sul filo, il valore esatto in cui `>` e `>=` si distinguono: qui sarebbero le due mutazioni sulle stagioni, e il rimedio è il test «rifiuta due annate della stessa stagione»;
2. **la guardia è irraggiungibile per costruzione** — una riga che nessun dato può raggiungere perché una precedente la copre già: il rimedio è togliere la riga, non scrivere un test più contorto;
3. **il caso non esiste nei dati** — la mutazione muore come deve e la guardia non scatta su nessuna riga vera. Vale per `no-series` finché nessuna lega ha una serie, cioè finché il fissato del Task 4 non esiste: va scritto qui, perché la prova che lo esercita per davvero è `/prova-servizio` sul servizio del Task successivo, non Vitest.

Se una sopravvive e la si copre, si rilancia il giro intero: il TSV è già lì.

- [ ] **Passo 7: il commit, in due comandi separati**

```bash
git add src/shared/domain.ts src/shared/domain.test.ts
```

```bash
git commit -m "$(cat <<'EOF'
L'aggancio fra due annate decide da solo se è lecito, e la stagione nuova non è la più recente

`canCarryFrom` è la metà pura dell'invariante 19: quattro rifiuti distinti, uno
per frase dell'interfaccia, e la guardia su `null` prima del confronto fra le
serie perché `null !== null` è falso e due leghe estranee passerebbero per
parenti.

`nextSeasonFor` propone la stagione installata più recente che la lega non ha
ancora, non la più recente e basta: a settembre sono la stessa, e sarebbe lo
stato che l'invariante 18 vieta.

Sette mutazioni con /muta, tutte uccise, comprese le due che rifanno il difetto
della spec §6.

Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Nessun trailer `Release:`: questo passo non aggiunge niente che l'utente possa vedere, quindi pesa `patch`, che è il pavimento. Il `minor` della fase arriverà col commit dei gesti.

---

### Task 4: Il fissato pluriennale, che oggi non esiste

**File:**
- Crea: `tools/fixtures/multi-annata.ts`
- Crea: `tools/fixtures/node-sqlite.d.ts`
- Modifica: `package.json:27` (dentro `"scripts"`, accanto a `dataset:build`)
- Test: nessun file Vitest. La prova è l'esecuzione **nei due versi** del passo 6 — il fissato scrive su un database, e i test di questa casa girano su Node e non toccano database.

**Interfacce:**
- Consuma: la migrazione `drizzle/0004_league_series.sql` e la sua voce in `drizzle/meta/_journal.json` (Task 2) — lette a runtime, non importate; le tabelle `league_series { id, uuid, name, created_at, updated_at }`, `team_lineage { team_id, carried_from_team_id, created_at }` e la colonna `league.series_id`.
- Produce: una copia di `userData` in `"<dest> (dev)"` con una `league_series` chiamata `Lega pluriennale` e due `league` figlie (2025-26 e 2026-27, entrambe `closed`, 6 squadre e 30 acquisti ciascuna), **5** righe in `team_lineage`, **1** squadra ritirata, **1** entrata, **24** identità comprate in tutte e due le annate. È il fissato su cui si provano `series.*`, `team.pair`/`team.unpair` e i confronti 2 e 3; nessun task successivo importa questo file, lo **eseguono**.
- Produce anche, e conta quanto le righe: lo **script npm** `fixture:multi-annata` e la **riga di lancio stampata a fine esecuzione**. I task 8, 10 e 11 aprono l'app su questo fissato, e `run.sh dev` non prende `--user-data-dir`: lanciata così, l'app apre `~/.config/Fanta Help (dev)`, cioè il database di sviluppo intatto, che di leghe pluriennali non ne ha. Le loro misure verrebbero da lì — plausibili e sbagliate. Perciò lo script dice a schermo la riga esatta da eseguire, e la dice **col percorso già dentro**.

---

- [ ] **Passo 1: la dichiarazione di `node:sqlite`, senza la quale il typecheck cade**

`@types/node` qui è la **20.19.43** (`node -p "require('@types/node/package.json').version"`) e non conosce `node:sqlite`, che il runtime ha eccome. Senza questo file `npm run typecheck` fallisce con «Cannot find module 'node:sqlite'» su un modulo che c'è, e l'hook `typecheck` blocca. Alzare `@types/node` lo sentirebbe ogni file della repo; dichiarare la fetta che serve no.

Il file va in `tools/`, e non è un dettaglio di ordine: un `declare module` è **ambiente**, cioè vale per tutti i file del progetto TypeScript che lo include. `tsconfig.node.json` include `tools/**/*` ed è dove serve; `tsconfig.web.json` include `src/renderer/src/**/*`, `src/shared/**/*` e `src/preload/index.d.ts` — e basta. Quindi la dichiarazione **non arriva al renderer**, e `import { DatabaseSync } from 'node:sqlite'` in un componente resta l'errore che deve essere: è la regola 1 del `CLAUDE.md` tenuta dal compilatore invece che dalla buona volontà. Chi sposta questo file lo verifichi, invece di ricordarselo:

```bash
npx --no-install tsc -p tsconfig.web.json --listFiles | grep node-sqlite
```

Deve stampare **niente**. Se stampa il percorso, il file è entrato nel progetto web e la regola 1 non è più controllata da nessuno.

Crea `tools/fixtures/node-sqlite.d.ts`:

```ts
/**
 * The slice of `node:sqlite` this folder uses.
 *
 * Node 22.5 shipped the module; @types/node here is 20.19.43 and does not know
 * it exists, so without this file `npm run typecheck` fails with «Cannot find
 * module 'node:sqlite'» on a module that is very much there. Declaring it is
 * cheaper than bumping @types/node, which every file in the repo would feel.
 *
 * It lives under tools/ on purpose. An ambient `declare module` applies to every
 * file of the TypeScript project that includes it: tsconfig.node.json includes
 * tools/**\/*, tsconfig.web.json does not — it lists only src/renderer/src,
 * src/shared and src/preload/index.d.ts. So the renderer never learns that
 * node:sqlite exists, and rule 1 of the CLAUDE.md stays enforced by the
 * compiler. Moving this file into src/shared would quietly hand the renderer a
 * database module.
 *
 * Why node:sqlite and not better-sqlite3: better-sqlite3 is compiled for
 * Electron's ABI, and anything that runs under `tsx` runs on plain Node — the
 * NODE_MODULE_VERSION trap of the CLAUDE.md. node:sqlite comes with the runtime
 * and has no ABI to mismatch.
 */
declare module 'node:sqlite' {
  type SqlValue = string | number | bigint | null | Uint8Array

  class StatementSync {
    run(...params: SqlValue[]): { changes: number | bigint; lastInsertRowid: number | bigint }
    get<T = Record<string, SqlValue>>(...params: SqlValue[]): T | undefined
    all<T = Record<string, SqlValue>>(...params: SqlValue[]): T[]
  }

  class DatabaseSync {
    constructor(path: string, options?: { readOnly?: boolean })
    prepare(sql: string): StatementSync
    exec(sql: string): void
    close(): void
  }

  export { DatabaseSync, StatementSync }
}
```

- [ ] **Passo 2: lo script**

Crea `tools/fixtures/multi-annata.ts` con esattamente questo contenuto:

```ts
import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

/**
 * The multi-season fixture, which the development database does not have.
 *
 * Measured on 2026-09-08: four leagues, all four on 2026-27, so **zero**
 * purchases in an earlier season of the same league. Comparisons 2 and 3 of the
 * spec have nothing to show, and neither has any test of this phase. This script
 * builds that missing world.
 *
 * What it writes, into a **copy** of userData — never the real one, because
 * league statuses only move forward and opening an auction to look at it burns
 * the league:
 *
 *   Lega pluriennale        (league_series)
 *     ├─ 2025-26, closed, 6 teams, 30 purchases
 *     └─ 2026-27, closed, 6 teams, 30 purchases
 *
 * with 5 threads in `team_lineage`, one team that retires (in 2025-26, gone in
 * 2026-27), one that joins (absent before, present after), one carried team that
 * changed its name — so nobody can be tempted to pair by name — and 24 players
 * bought in **both** seasons, which is comparison 2's whole case.
 *
 * Where the copy goes, and why the name looks wrong: `src/main/index.ts:28` does
 * `app.setPath('userData', app.getPath('userData') + ' (dev)')`. So an app
 * launched with `--user-data-dir=<dir>` reads `<dir> (dev)`, and a copy put in
 * `<dir>` starts the app on a brand new, empty database — `league.list` answers
 * `[]` and the copy looks like it failed. This script writes into
 * `<dir> (dev)` and prints the launch line that matches.
 *
 * And the launch line is not a courtesy. `run.sh dev` and `npm run dev` take no
 * --user-data-dir: they open `~/.config/Fanta Help (dev)`, the untouched
 * development database. Running this script and then launching the app the usual
 * way shows the four single-season leagues, which answer every question of this
 * phase plausibly and wrongly. Tasks 8, 10 and 11 read the printed line.
 *
 * Two things it deliberately does NOT do:
 *
 * - It does not write `league_snapshot` rows. Comparison 1 reads a snapshot, not
 *   the database, so the fixture is short of exactly that — but a snapshot
 *   forged here would be a gentler double than the thing it imitates
 *   (`crystallise` computes a canonical content and its hash, and a hand-made
 *   one would agree with whatever the reader expects). The real ones are two
 *   clicks away and the script says so at the end.
 * - It does not touch `player`, `season` or any reference data: the purchases
 *   point at the real players of the real listoni, so invariant 7 — «the player
 *   of a purchase belongs to the league's season» — holds by construction.
 *
 * Usage:
 *   npm run fixture:multi-annata
 *   npm run fixture:multi-annata -- --dest ~/prove/pluriennale --from "~/.config/Fanta Help (dev)"
 *
 * It runs on plain Node through `tsx`, so it uses `node:sqlite` and not
 * better-sqlite3, which is compiled for Electron's ABI.
 */

/* ------------------------------------------------------------------ layout */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const MIGRATION_TAG = '0004_league_series'

const PAST_SEASON = '2025-26'
const CURRENT_SEASON = '2026-27'

/** Same name on both rows on purpose: it is what makes the sidebar selector
 *  print two identical entries until it learns to add the season. */
const LEAGUE_NAME = 'Lega pluriennale'
const SERIES_NAME = 'Lega pluriennale'

const SLOTS = { P: 3, D: 8, C: 8, A: 6 } as const
const ROLES = ['P', 'D', 'C', 'A'] as const
type Role = (typeof ROLES)[number]

/**
 * The two rosters, aligned by index: `PAST[i]` is the ancestor of `CURRENT[i]`
 * for i < 5. `Fuori Rosa` retires (no descendant) and `Nuova Leva` joins (no
 * ancestor) — the two cases the user named first — and `Dinamo Divano` comes
 * back as `Divano Dinamo`, so a pairing deduced from the name would miss it.
 */
const PAST_TEAMS = [
  { name: 'Bar dello Sport', manager: 'Ugo', mine: false },
  { name: 'Cavalli Storti', manager: 'Bea', mine: false },
  { name: 'Dinamo Divano', manager: 'Carlo', mine: false },
  { name: 'Eleven Friends', manager: 'Dina', mine: false },
  { name: 'Gambe Grosse', manager: 'Edo', mine: true },
  { name: 'Fuori Rosa', manager: 'Fausto', mine: false },
]
const CURRENT_TEAMS = [
  { name: 'Bar dello Sport', manager: 'Ugo', mine: false, carriedFrom: 'Bar dello Sport' },
  { name: 'Cavalli Storti', manager: 'Bea', mine: false, carriedFrom: 'Cavalli Storti' },
  { name: 'Divano Dinamo', manager: 'Carlo', mine: false, carriedFrom: 'Dinamo Divano' },
  { name: 'Eleven Friends', manager: 'Dina', mine: false, carriedFrom: 'Eleven Friends' },
  { name: 'Gambe Grosse', manager: 'Edo', mine: true, carriedFrom: 'Gambe Grosse' },
  { name: 'Nuova Leva', manager: 'Gino', mine: false, carriedFrom: null },
]

/** Prices, chosen so the same player costs more the second year: comparison 3
 *  shows a number that moved, not a number repeated. */
const BASE_PRICE: Record<Role, number> = { P: 12, D: 24, C: 38, A: 70 }
const CURRENT_MARKUP = 7
const EXTRA_BASE = 8

/**
 * Which team buys, the second year, the player that team `i` bought the first
 * year. 0 means «the same team keeps him», so a lineage-aware reader has a case
 * where the thread and the player agree, and a case where they do not.
 */
const REBUY_SHIFT: Record<Role, number> = { P: 0, D: 1, C: 2, A: 0 }

/* -------------------------------------------------------------- arguments */

type Args = { dest: string; from: string }

function parseArgs(argv: string[]): Args {
  let dest = join(tmpdir(), 'fanta-help-fixture')
  let from = join(homedir(), '.config', 'Fanta Help (dev)')
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dest' && argv[i + 1]) dest = expandHome(argv[(i += 1)])
    else if (argv[i] === '--from' && argv[i + 1]) from = expandHome(argv[(i += 1)])
  }
  return { dest: resolve(dest), from: resolve(from) }
}

function expandHome(p: string): string {
  return p.startsWith('~') ? join(homedir(), p.slice(1)) : p
}

/* ------------------------------------------------------------------- copy */

/**
 * The WAL is not an optimisation to skip. Copying only the `.db` leaves the live
 * content behind and `node:sqlite` answers `database disk image is malformed`,
 * which reads as corruption and is not.
 */
function copyUserData(from: string, to: string): string {
  const source = join(from, 'fanta-help.db')
  if (!existsSync(source)) {
    throw new Error(`Non trovo ${source}. Passa la cartella giusta con --from.`)
  }
  if (resolve(to) === resolve(from)) {
    throw new Error('La destinazione coincide con la sorgente: rifiuto di scrivere sul database vero.')
  }
  rmSync(to, { recursive: true, force: true })
  mkdirSync(to, { recursive: true })
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${source}${suffix}`
    if (existsSync(file)) copyFileSync(file, join(to, `fanta-help.db${suffix}`))
  }
  return join(to, 'fanta-help.db')
}

/* -------------------------------------------------------------- migration */

/**
 * Applies 0004 to the copy when it is not there yet, and writes its row in
 * `__drizzle_migrations` with the `when` of the journal — which is the only
 * field Drizzle's migrator compares, so without it the app would apply the
 * migration a second time and fail on the tables that already exist.
 */
function ensureMigration(db: DatabaseSync): boolean {
  const present = db
    .prepare(`select name from sqlite_master where type='table' and name='league_series'`)
    .get()
  if (present) return false

  const file = join(ROOT, 'drizzle', `${MIGRATION_TAG}.sql`)
  if (!existsSync(file)) {
    throw new Error(`Manca ${file}: la migrazione 0004 è del task 2, e questo fissato le sta dopo.`)
  }
  const sql = readFileSync(file, 'utf8')
  const journal = JSON.parse(readFileSync(join(ROOT, 'drizzle', 'meta', '_journal.json'), 'utf8')) as {
    entries: { when: number; tag: string }[]
  }
  const entry = journal.entries.find((e) => e.tag === MIGRATION_TAG)
  if (!entry) throw new Error(`_journal.json non ha la voce ${MIGRATION_TAG}.`)

  // One statement per prepare(), like the migrator: a multi-statement string is
  // what better-sqlite3 refuses, and applying the file with exec() would hide it.
  for (const statement of sql.split('--> statement-breakpoint')) {
    const trimmed = statement.trim()
    if (trimmed) db.prepare(trimmed).run()
  }
  db.prepare('insert into __drizzle_migrations (hash, created_at) values (?, ?)').run(
    createHash('sha256').update(sql).digest('hex'),
    entry.when,
  )
  return true
}

/* ------------------------------------------------------------------ query */

type PlayerRow = { id: number; identity_key: string; name: string; role_classic: string }

function playersOf(db: DatabaseSync, seasonId: string, role: Role): PlayerRow[] {
  return db
    .prepare(
      `select id, identity_key, name, role_classic
         from player
        where season_id = ? and role_classic = ? and delisted_at is null
        order by coalesce(qt_classic_initial, -1) desc, source_id asc`,
    )
    .all<PlayerRow>(seasonId, role)
}

/* ----------------------------------------------------------------- insert */

type TeamRow = { id: number; name: string }

function insertLeague(
  db: DatabaseSync,
  seriesId: number,
  seasonId: string,
  teams: { name: string; manager: string; mine: boolean }[],
  now: number,
): { leagueId: number; teams: TeamRow[] } {
  const leagueId = Number(
    db
      .prepare(
        `insert into league
           (uuid, name, season_id, mode, auction_format, budget, min_bid, defense_modifier,
            scoring_weights, instance_role, status, current_turn_team_id, series_id,
            created_at, updated_at)
         values (?, ?, ?, 'classic', 'call', 500, 1, 0, null, 'admin', 'closed', null, ?, ?, ?)`,
      )
      .run(randomUUID(), LEAGUE_NAME, seasonId, seriesId, now, now).lastInsertRowid,
  )
  for (const role of ROLES) {
    db.prepare('insert into league_slot (league_id, role_code, slots) values (?, ?, ?)').run(
      leagueId,
      role,
      SLOTS[role],
    )
  }
  const rows = teams.map((t, index) => {
    const id = Number(
      db
        .prepare(
          `insert into fanta_team (uuid, league_id, name, manager, is_mine, order_index, color)
           values (?, ?, ?, ?, ?, ?, null)`,
        )
        .run(randomUUID(), leagueId, t.name, t.manager, t.mine ? 1 : 0, index).lastInsertRowid,
    )
    return { id, name: t.name }
  })
  return { leagueId, teams: rows }
}

function insertPurchase(
  db: DatabaseSync,
  leagueId: number,
  teamId: number,
  playerId: number,
  price: number,
  role: Role,
  sequence: number,
  now: number,
): void {
  db.prepare(
    `insert into purchase
       (uuid, league_id, fanta_team_id, player_id, price, slot_role, sequence, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(randomUUID(), leagueId, teamId, playerId, price, role, sequence, now, now)
}

/* ------------------------------------------------------------------- main */

function main(): void {
  const { dest, from } = parseArgs(process.argv.slice(2))
  // The name is not a typo: the app appends ' (dev)' to whatever
  // --user-data-dir says, so this is the folder it will actually open.
  const userData = `${dest} (dev)`
  const dbPath = copyUserData(from, userData)

  const db = new DatabaseSync(dbPath)
  db.exec('pragma journal_mode = WAL')
  db.exec('pragma foreign_keys = ON')
  db.exec('pragma wal_checkpoint(TRUNCATE)')

  const migrated = ensureMigration(db)

  for (const seasonId of [PAST_SEASON, CURRENT_SEASON]) {
    const found = db.prepare('select id from season where id = ?').get(seasonId)
    if (!found) throw new Error(`Il listone ${seasonId} non è installato in ${from}.`)
  }

  const now = Date.now()
  let pastPurchases = 0
  let currentPurchases = 0

  db.exec('begin')
  try {
    const seriesId = Number(
      db
        .prepare('insert into league_series (uuid, name, created_at, updated_at) values (?, ?, ?, ?)')
        .run(randomUUID(), SERIES_NAME, now, now).lastInsertRowid,
    )

    const past = insertLeague(db, seriesId, PAST_SEASON, PAST_TEAMS, now)
    const current = insertLeague(db, seriesId, CURRENT_SEASON, CURRENT_TEAMS, now)

    // The threads. Deleting this block is the second run of the two-way check:
    // the three counts printed below must change, and the repeated players must not.
    for (const [index, team] of CURRENT_TEAMS.entries()) {
      if (!team.carriedFrom) continue
      const ancestor = past.teams.find((t) => t.name === team.carriedFrom)
      if (!ancestor) throw new Error(`L'antenata ${team.carriedFrom} non esiste nell'annata ${PAST_SEASON}.`)
      db.prepare(
        'insert into team_lineage (team_id, carried_from_team_id, created_at) values (?, ?, ?)',
      ).run(current.teams[index].id, ancestor.id, now)
    }

    // The shared spine: six identities per role that both listoni carry, so the
    // same man can be bought twice. `identity_key` is the same in every season —
    // crossing seasons is the point here, and the only place in the app where it is.
    for (const role of ROLES) {
      const currentPool = playersOf(db, CURRENT_SEASON, role)
      const pastPool = playersOf(db, PAST_SEASON, role)
      const pastByKey = new Map(pastPool.map((p) => [p.identity_key, p]))
      const shared = currentPool.filter((p) => pastByKey.has(p.identity_key)).slice(0, PAST_TEAMS.length)
      if (shared.length < PAST_TEAMS.length) {
        throw new Error(`Solo ${shared.length} ${role} in comune fra le due stagioni: ne servono ${PAST_TEAMS.length}.`)
      }

      shared.forEach((currentPlayer, i) => {
        const pastPlayer = pastByKey.get(currentPlayer.identity_key)
        if (!pastPlayer) return
        insertPurchase(db, past.leagueId, past.teams[i].id, pastPlayer.id, BASE_PRICE[role] + i * 2, role, ++pastPurchases, now)

        const buyer = (i + REBUY_SHIFT[role]) % CURRENT_TEAMS.length
        insertPurchase(db, current.leagueId, current.teams[buyer].id, currentPlayer.id, BASE_PRICE[role] + i * 2 + CURRENT_MARKUP, role, ++currentPurchases, now)
      })
    }

    // One player per team that only one of the two years has, or comparison 2's
    // «only those in ≥2 seasons» would have nothing to drop and would look right
    // while filtering nothing.
    const sharedKeys = new Set(
      db
        .prepare(`select identity_key from player where id in (select player_id from purchase where league_id in (?, ?))`)
        .all<{ identity_key: string }>(past.leagueId, current.leagueId)
        .map((r) => r.identity_key),
    )
    const currentExtras = playersOf(db, CURRENT_SEASON, 'D')
      .filter((p) => !sharedKeys.has(p.identity_key))
      .slice(0, CURRENT_TEAMS.length)
    const takenKeys = new Set([...sharedKeys, ...currentExtras.map((p) => p.identity_key)])
    const pastExtras = playersOf(db, PAST_SEASON, 'D')
      .filter((p) => !takenKeys.has(p.identity_key))
      .slice(0, PAST_TEAMS.length)
    if (currentExtras.length < CURRENT_TEAMS.length || pastExtras.length < PAST_TEAMS.length) {
      throw new Error('Non ci sono abbastanza difensori fuori dalla spina dorsale condivisa.')
    }
    pastExtras.forEach((p, i) =>
      insertPurchase(db, past.leagueId, past.teams[i].id, p.id, EXTRA_BASE + i, 'D', ++pastPurchases, now),
    )
    currentExtras.forEach((p, i) =>
      insertPurchase(db, current.leagueId, current.teams[i].id, p.id, EXTRA_BASE + i, 'D', ++currentPurchases, now),
    )

    db.exec('commit')
  } catch (e) {
    db.exec('rollback')
    db.close()
    throw e
  }

  /* ---- what was written, read back from the database and not from the code */

  const scalar = <T>(sql: string, ...params: (string | number)[]): T =>
    db.prepare(sql).get<{ n: T }>(...params)!.n

  const annate = db
    .prepare(
      `select l.season_id as season_id, l.status as status,
              (select count(*) from fanta_team t where t.league_id = l.id) as teams,
              (select count(*) from purchase p where p.league_id = l.id) as purchases
         from league l
         join league_series s on s.id = l.series_id
        where s.name = ?
        order by l.season_id`,
    )
    .all<{ season_id: string; status: string; teams: number; purchases: number }>(SERIES_NAME)

  const threads = scalar<number>(
    `select count(*) as n from team_lineage tl
       join fanta_team t on t.id = tl.team_id
       join league l on l.id = t.league_id
      where l.season_id = ?`,
    CURRENT_SEASON,
  )
  const retired = scalar<number>(
    `select count(*) as n from fanta_team t
       join league l on l.id = t.league_id
       join league_series s on s.id = l.series_id
      where s.name = ? and l.season_id = ?
        and t.id not in (select carried_from_team_id from team_lineage)`,
    SERIES_NAME,
    PAST_SEASON,
  )
  const joined = scalar<number>(
    `select count(*) as n from fanta_team t
       join league l on l.id = t.league_id
       join league_series s on s.id = l.series_id
      where s.name = ? and l.season_id = ?
        and t.id not in (select team_id from team_lineage)`,
    SERIES_NAME,
    CURRENT_SEASON,
  )
  const bothYears = scalar<number>(
    `select count(*) as n from (
        select pl.identity_key
          from purchase pu
          join player pl on pl.id = pu.player_id
          join league l on l.id = pu.league_id
          join league_series s on s.id = l.series_id
         where s.name = ?
         group by pl.identity_key
        having count(distinct l.season_id) > 1)`,
    SERIES_NAME,
  )
  const integrity = db.prepare('pragma integrity_check').get<{ integrity_check: string }>()
  const orphans = db.prepare('pragma foreign_key_check').all().length
  db.close()

  const plural = (n: number, singular: string, many: string) =>
    `${n} ${n === 1 ? singular : many}`

  console.log(`\nScritto in ${userData}`)
  if (migrated) console.log(`  migrazione ${MIGRATION_TAG} applicata alla copia`)
  console.log(`\nLega «${SERIES_NAME}» — ${plural(annate.length, 'annata', 'annate')}`)
  for (const a of annate) {
    console.log(
      `  ${a.season_id}  ${a.status}  ${plural(a.teams, 'squadra', 'squadre')}, ${plural(a.purchases, 'acquisto', 'acquisti')}`,
    )
  }
  console.log(`\n  appaiamenti      ${threads}`)
  console.log(`  squadre ritirate ${retired}`)
  console.log(`  squadre entrate  ${joined}`)
  console.log(`  comprati in tutte e due le annate ${bothYears}`)
  console.log(`\n  integrity_check ${integrity?.integrity_check}, righe orfane ${orphans}`)

  // The launch line, with the path already in it. `run.sh dev` and `npm run dev`
  // take no --user-data-dir: launched that way the app opens the untouched
  // development database, where this league does not exist — and every measure
  // taken there is plausible and about another world.
  console.log(`\nPer aprirla — «run.sh dev» e «npm run dev» NON la vedono: non prendono`)
  console.log(`--user-data-dir e aprono ~/.config/Fanta Help (dev), che di leghe`)
  console.log(`pluriennali non ne ha. Copia queste due righe:\n`)
  console.log(`  npm run build`)
  console.log(
    `  env -u ELECTRON_RUN_AS_NODE node_modules/electron/dist/$(cat node_modules/electron/path.txt) . \\\n    --user-data-dir="${dest}" --remote-debugging-port=9222`,
  )
  console.log(
    `\n  --user-data-dir vuole «${dest}», senza il « (dev)»: il suffisso lo aggiunge\n` +
      `  il main. Passando «${userData}» l'app apre un database nuovo e vuoto, la Home\n` +
      `  è vuota, e sembra che la copia non sia riuscita.`,
  )
  console.log(
    `\nGli snapshot sono 0, ed è voluto: il confronto 1 li legge, e uno scritto qui\n` +
      `sarebbe più gentile di quelli veri. Per averne, dalla vista Lega di ogni annata:\n` +
      `«Riapri per modifiche», poi «Cristallizza» — che passa da crystallise() e scrive\n` +
      `il contenuto canonico con la sua impronta.\n`,
  )
}

// Confronto di URL risolti, non `endsWith` su una stringa: un file che finisce
// per 'multi-annata.ts' non è per forza questo.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (e) {
    console.error(`\n${e instanceof Error ? e.message : String(e)}\n`)
    process.exitCode = 1
  }
}
```

Le quattro cose da non cambiare senza sapere perché: la copia porta anche `-wal` e `-shm` (senza, `node:sqlite` risponde `database disk image is malformed`, che sembra corruzione); la destinazione è `${dest} (dev)`, perché `src/main/index.ts:28` fa `app.setPath('userData', … + ' (dev)')`; i conteggi finali si **rileggono dal database**, non si contano sugli array — è ciò che rende possibile il passo 6; e la riga di lancio si **stampa**, col percorso già dentro, perché è l'unica cosa che impedisce ai task 8, 10 e 11 di misurare il database sbagliato.

- [ ] **Passo 3: lo script npm, che evita `npx`**

In `package.json:27`, subito sotto `"dataset:build"`:

```json
    "dataset:build": "tsx tools/dataset/build.ts",
    "fixture:multi-annata": "tsx tools/fixtures/multi-annata.ts",
    "release:bump": "tsx tools/release/bump.ts",
```

Passa dal binario locale. `npx tsx …` con la dipendenza mancante non fallisce: **scarica un pacchetto da internet** ed esegue quello. È il comando che devono chiamare anche i task 8, 10 e 11 — `npm run fixture:multi-annata`, mai `npx tsx tools/fixtures/multi-annata.ts`.

Verifica che ci sia e che sia quello giusto, leggendo il JSON invece di cercarne il testo:

```bash
node -p "require('./package.json').scripts['fixture:multi-annata']"
```

- [ ] **Passo 4: typecheck e lint**

```bash
npm run typecheck
npx --no-install eslint tools/fixtures --ext ts
```

Entrambi devono tacere. Il lint qui non è pignoleria: `noUnusedLocals` di tsc **non** vede una variabile solo incrementata (`x += 1`), eslint sì, ed è così che si scopre un contatore rimasto scollegato dopo aver spostato una misura in SQL.

E il controllo del passo 1, che è l'unico a dire se la dichiarazione è rimasta fuori dal renderer:

```bash
npx --no-install tsc -p tsconfig.web.json --listFiles | grep node-sqlite
```

Nessuna riga in uscita.

- [ ] **Passo 5: il verso che funziona**

```bash
npm run fixture:multi-annata
```

Uscita attesa, misurata l'8 settembre 2026 su `~/.config/Fanta Help (dev)` (4 stagioni, 2023-24 → 2026-27):

```
Scritto in /tmp/fanta-help-fixture (dev)
  migrazione 0004_league_series applicata alla copia

Lega «Lega pluriennale» — 2 annate
  2025-26  closed  6 squadre, 30 acquisti
  2026-27  closed  6 squadre, 30 acquisti

  appaiamenti      5
  squadre ritirate 1
  squadre entrate  1
  comprati in tutte e due le annate 24

  integrity_check ok, righe orfane 0

Per aprirla — «run.sh dev» e «npm run dev» NON la vedono: non prendono
--user-data-dir e aprono ~/.config/Fanta Help (dev), che di leghe
pluriennali non ne ha. Copia queste due righe:

  npm run build
  env -u ELECTRON_RUN_AS_NODE node_modules/electron/dist/$(cat node_modules/electron/path.txt) . \
    --user-data-dir="/tmp/fanta-help-fixture" --remote-debugging-port=9222
```

Se **non** dice «migrazione 0004_league_series applicata alla copia» va bene lo stesso: vuol dire che il database di sviluppo l'aveva già, perché l'app è stata aperta dopo il Task 2.

- [ ] **Passo 6: il verso rotto, che è la vera prova**

Un harness eseguito in un verso solo stampa i numeri giusti anche col codice rotto. Apri `tools/fixtures/multi-annata.ts`, **commenta il blocco degli appaiamenti** — dal commento `// The threads.` fino alla graffa che chiude il `for`, incluso — e rilancia su una destinazione diversa:

```bash
npm run fixture:multi-annata -- --dest /tmp/fanta-help-rotto
```

Tre numeri devono cambiare e uno **non** deve:

| | verso buono | verso rotto |
|---|---|---|
| appaiamenti | 5 | **0** |
| squadre ritirate | 1 | **6** |
| squadre entrate | 1 | **6** |
| comprati in tutte e due le annate | 24 | **24** |

Misurato, tutti e quattro. Se «appaiamenti» resta 5 col blocco commentato, i conteggi vengono dagli array e non dal database e il fissato non prova niente. Se cambia anche il 24, la misura dei ricomprati sta guardando i fili invece delle identità — è un'altra domanda, e i confronti 2 e 3 non la fanno.

Poi **rimetti il blocco** (`git diff tools/fixtures/multi-annata.ts` deve tornare vuoto rispetto a quello che hai scritto al passo 2) e cancella la copia rotta:

```bash
rm -rf "/tmp/fanta-help-rotto (dev)"
git diff --stat tools/fixtures/multi-annata.ts
```

Non usare `perl -0pi -e 's///'` per commentare e scommentare: senza `/g` colpisce la prima occorrenza, che qui è dentro un commento, e la mutazione non avviene mai.

- [ ] **Passo 7: aprire l'app sulla copia e guardarla**

È la riga che lo script ha appena stampato, e si esegue quella — non `run.sh dev`, che non prende `--user-data-dir` e aprirebbe il database di sviluppo vero:

```bash
npm run build
env -u ELECTRON_RUN_AS_NODE node_modules/electron/dist/$(cat node_modules/electron/path.txt) . \
  --user-data-dir="/tmp/fanta-help-fixture" --remote-debugging-port=9222
```

Cosa deve comparire, e sono i due difetti che questa fase deve poi chiudere: nella Home **due** righe chiamate entrambe «Lega pluriennale», e nel selettore di lega della barra laterale (`AppShell.tsx:113-117`) **due voci identiche**, indistinguibili — è la riga del §6 della spec, «va reso come *Fanta fotta · 2026-27*». Le due annate si aprono, ciascuna con le sue sei squadre e i suoi trenta acquisti.

Se invece la Home mostra **le quattro leghe di sempre** (`Lega degli amici`, `Lega dell'ufficio`, `Fanta fotta`, `Prova del giro`) e nessuna «Lega pluriennale», l'app è partita sul database di sviluppo: hai lanciato `run.sh dev` o hai dimenticato `--user-data-dir`. Se invece è **vuota**, la copia è finita nella cartella sbagliata: `--user-data-dir` vuole il percorso **senza** ` (dev)`. Guardare quale delle due è, prima di guardare qualunque altra cosa.

Chiudi per PID esplicito, mai con `pkill -f` né con `pgrep -f | while read p; do kill $p; done`: il pattern combacia con la shell che lo esegue.

- [ ] **Passo 8: commit, in due comandi separati**

```bash
git add tools/fixtures/multi-annata.ts tools/fixtures/node-sqlite.d.ts package.json
```

```bash
git commit -m "$(cat <<'EOF'
Nessuna lega aveva due annate, quindi nessun confronto si poteva guardare

Il database di sviluppo ha quattro leghe tutte sul 2026-27: zero acquisti in
un'annata precedente, e i confronti 2 e 3 della spec non hanno niente da
mostrare. Lo script costruisce la copia che manca — due annate chiuse, cinque
appaiamenti, una squadra ritirata, una entrata, ventiquattro giocatori comprati
in tutte e due — e la mette in "<dest> (dev)", che è dove il main la cerca.

Si lancia con "npm run fixture:multi-annata", che passa dal binario locale, e
stampa la riga di lancio col percorso gia' dentro: run.sh dev non prende
--user-data-dir, quindi chi apre l'app come al solito guarda il database di
sviluppo intatto e misura un altro mondo.

I conteggi che stampa li rilegge dal database: commentando il blocco degli
appaiamenti passano da 5/1/1 a 0/6/6 e i ventiquattro restano. Gli snapshot
sono zero apposta: il confronto 1 li legge, e uno scritto qui sarebbe piu'
gentile di quelli che crystallise() produce davvero.

Release: patch
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Il servizio delle leghe pluriennali

**File:**
- Crea: `src/main/services/series.ts`
- Crea: `src/shared/errors.test.ts`
- Modifica: `src/shared/errors.ts:100` (l'aiutante che conta), `src/shared/errors.ts:359` (i codici nuovi, in fondo a `errorMessages`), `src/shared/errors.ts:568` (le due conferme, in fondo a `notices`)
- Modifica: `src/shared/contracts.ts:446` (`seriesSummary`, subito dopo `leagueDetail`), `src/shared/contracts.ts:975` (i sei canali, fra `league.delete` e `team.create`)
- Modifica: `src/shared/types.ts:46`
- Modifica: `src/main/ipc/handlers.ts:39` (import), `src/main/ipc/handlers.ts:197` (registrazione)
- Modifica: `docs/03-architettura.md:275` (il conteggio) e `docs/03-architettura.md:286` (l'elenco)
- Test: `src/shared/errors.test.ts` (Vitest) · `src/main/ipc/coverage.test.ts` (esistente, deve restare verde) · harness usa-e-getta di `/prova-servizio`

**Interfacce:**
- Consuma, dal Task 2: `leagueSeries` (`{ id, uuid, name, createdAt, updatedAt }`), `league.seriesId: integer | null`, `teamLineage` (`{ teamId, carriedFromTeamId, createdAt }`), l'indice `idx_series_season UNIQUE (league.series_id, league.season_id)` e `idx_lineage_ancestor UNIQUE (team_lineage.carried_from_team_id)` — tutti da `src/main/db/schema.ts`. Dal codice di oggi: `raise` da `@shared/errors`, `type Db` da `../db/client`, `league`, `fantaTeam`, `season` da `../db/schema`, e la coppia `Reader`/`Writer` come le scrive `src/main/services/league.ts:36-40`.
- Produce, per i task successivi: `listSeries(db: Db): LeagueSeries[]`, `createSeries(input: Input<'series.create'>, db: Db): LeagueSeries`, `renameSeries(input: Input<'series.rename'>, db: Db): LeagueSeries`, `deleteSeries(input: Input<'series.delete'>, db: Db): void`, `attachToSeries(input: Input<'series.attach'>, db: Db): LeagueSeries`, `detachFromSeries(input: Input<'series.detach'>, db: Db): LeagueSeries | null`; i tipi `LeagueSeries` e `SeriesAnnata` in `@shared/types`; i codici `SERIES_MISSING` e `SEASON_TAKEN_IN_SERIES`; le due conferme `notices.DETACH_ANNATA` e `notices.DELETE_SERIES`, che rende la Home raggruppata del **Task 8**, dal menu della riga di ogni annata — è lo stesso menu che il suo stato vuoto nomina, «Sposta qui un'annata dal menu della sua riga». E il file `src/shared/errors.test.ts`, che **da qui in poi esiste**: il Task 13 ci aggiunge i propri casi, non lo ricrea da zero, o i cinque rami di `DELETE_SERIES` e i tre di `DETACH_ANNATA` sparirebbero senza che niente fallisca.

**Cosa questo task NON aggiunge, e perché.** I codici `CARRY_*` e `NO_NEXT_SEASON` stanno nell'elenco fissato della fase ma nessuna delle sei funzioni qui li solleva: arrivano col Task 6 (`lineage.ts`) e col task dei gesti. Il docblock di `notices` in `errors.ts:461-478` dà la regola per esteso — «aggiungere un codice che niente solleva metterebbe un ramo irraggiungibile nel file che promette che ogni codice è un rifiuto vero». Stessa ragione per `team.pair`/`team.unpair`: qui i canali sono sei, non otto, e il conteggio del documento 3 sale a 58, non a 60.

---

- [ ] **Passo 1: i due codici d'errore e le due conferme che contano**

In `src/shared/errors.ts`, l'aiutante va accanto a `teams` e `versions` — cioè dopo la funzione `versions` che finisce alla riga 100, prima di `anomalies`:

```ts
/**
 * «1 appaiamento» / «N appaiamenti».
 *
 * Qui accanto a `teams` e `versions` perché è la stessa famiglia di frasi: un
 * conteggio che finisce dentro una conferma. Nessun ramo per lo zero, e non per
 * distrazione — «nessun appaiamento da sciogliere» non è lo stesso sostantivo
 * con un numero diverso davanti, è **un'altra frase**, e chi la compone la
 * sceglie prima di arrivare qui. È la stessa scelta che `teamsWithFreeSlots` e
 * `MORE_RESULTS` motivano nei loro docblock.
 */
export function pairings(n: number): string {
  return n === 1 ? '1 appaiamento' : `${n} appaiamenti`
}
```

I due codici vanno in fondo a `errorMessages`, subito **prima** del `} as const` della riga 360:

```ts
  /* la lega pluriennale — Fase 9, invarianti 18 e 19 */
  /**
   * Il contenitore non c'è: una rotta o una schermata rimasta aperta su una lega
   * che nel frattempo è stata cancellata. Come `LEAGUE_MISSING`, constata e basta.
   *
   * «pluriennale» è di troppo nel vocabolario del §8 della spec, dove il
   * contenitore è semplicemente «la lega» e la riga `league` è «l'annata». Sta
   * qui perché oggi `LEAGUE_MISSING` dice ancora «Questa lega non esiste più.»:
   * due codici diversi con la stessa frase identica sono un difetto, e il giro
   * di copy della fase toglierà l'aggettivo nello stesso momento in cui
   * `LEAGUE_MISSING` diventerà «Questa annata non esiste più.».
   */
  SERIES_MISSING: () => 'Questa lega pluriennale non esiste più.',
  /**
   * Invariante 18: una lega ha al più un'annata per stagione.
   *
   * `idx_series_season` la fa rispettare da sé, ed è proprio per questo che il
   * codice esiste: un `UNIQUE constraint failed` da dentro una transazione
   * arriva al renderer come `UNKNOWN`, dopo che l'interfaccia aveva detto di sì.
   * È la regola che il documento 3 §3 scrive per `TEAM_NAME_TAKEN` e
   * `TOO_MANY_MINE` — «un vincolo dello schema senza un codice accanto è un
   * messaggio che sparisce».
   */
  SEASON_TAKEN_IN_SERIES: (p: { seasonId: string; name: string }) =>
    `${p.name} ha già l’annata ${p.seasonId}. Togli quella dalla lega, o scegli un’altra annata.`,
```

Le due conferme vanno in fondo a `notices`, prima del `} as const` della riga 569:

```ts
  /**
   * Cosa si scioglie togliendo un'annata dalla sua lega, spec §6 e §9.
   *
   * Il servizio scioglie i fili invece di rifiutare — è la scelta della spec —
   * quindi la sola difesa che resta è dirlo prima. Tre rami interi e non un
   * frammento condiviso: «1 appaiamento si sciolgono» è il difetto di
   * concordanza che questa casa ha già preso tre volte, e succede quando il
   * ramo singolare copre il sostantivo e il verbo gli sta accanto, fuori.
   */
  DETACH_ANNATA: (p: { season: string; name: string; pairings: number }) =>
    p.pairings === 0
      ? `L’annata ${p.season} esce da ${p.name}. Non c’è niente da sciogliere: le sue squadre non sono appaiate.`
      : p.pairings === 1
        ? `L’annata ${p.season} esce da ${p.name} e si scioglie ${pairings(1)} fra le sue squadre e quelle delle altre annate. Continuare?`
        : `L’annata ${p.season} esce da ${p.name} e si sciolgono ${pairings(p.pairings)} fra le sue squadre e quelle delle altre annate. Continuare?`,
  /**
   * Cancellare la lega non cancella le annate, spec §9.
   *
   * `league.series_id` è `ON DELETE set null`: le annate restano dov'erano, con
   * i loro acquisti e i loro resoconti, e perdono solo il raggruppamento. La
   * frase deve dirlo, o «cancella» si legge come la cancellazione di tutto.
   *
   * Cinque rami perché due conteggi si incrociano — e uno degli incroci non
   * esiste: con una sola annata dentro non ci può essere nessun filo, perché un
   * filo ha due estremità in due annate della **stessa** lega. Per questo il
   * ramo `annate === 1` non nomina nessun appaiamento: non è una scorciatoia,
   * è un caso che i dati non producono.
   */
  DELETE_SERIES: (p: { name: string; annate: number; pairings: number }) =>
    p.annate === 0
      ? `${p.name} non ha nessuna annata dentro: sparisce solo il raggruppamento.`
      : p.annate === 1
        ? `${p.name} sparisce come lega e la sua unica annata resta, da sola.`
        : p.pairings === 0
          ? `${p.name} sparisce come lega e le sue ${p.annate} annate restano, separate.`
          : p.pairings === 1
            ? `${p.name} sparisce come lega, le sue ${p.annate} annate restano separate e si scioglie ${pairings(1)} fra le loro squadre. Continuare?`
            : `${p.name} sparisce come lega, le sue ${p.annate} annate restano separate e si sciolgono ${pairings(p.pairings)} fra le loro squadre. Continuare?`,
```

- [ ] **Passo 2: la forma sul confine — `seriesSummary` e i sei canali**

In `src/shared/contracts.ts`, subito dopo `leagueDetail` (che finisce alla riga 446) e prima del commento `teamDraft`:

```ts
/**
 * Una lega pluriennale: il contenitore, e le annate che ci stanno dentro.
 *
 * `annate` è in italiano dentro un file che vuole gli identificatori in inglese,
 * ed è una deroga voluta: la parola inglese sarebbe `season`, che in
 * quest'applicazione significa già un'altra cosa — il listone, `season.id`,
 * `2026-27`. La spec §8 chiude la questione così: il contenitore è la «lega», il
 * figlio è l'«annata», e la tabella resta `league_series` in inglese perché non
 * compare mai a schermo. Un `seasons` qui accanto a `seasonId` sarebbe la
 * confusione che quel paragrafo esiste per evitare.
 *
 * Le annate arrivano in ordine di stagione crescente, non di `updated_at`: sono
 * una cronologia, e ordinarle per l'ultima volta che sono state toccate le
 * mescolerebbe ogni volta che si apre la vecchia per guardarci dentro.
 */
const seriesSummary = z.object({
  id: z.number().int(),
  uuid: z.string(),
  name: z.string(),
  annate: z.array(
    z.object({
      leagueId: z.number().int(),
      seasonId: z.string(),
      seasonLabel: z.string(),
      status: LEAGUE_STATUS,
      teamCount: z.number().int(),
    }),
  ),
  updatedAt: z.number().int(),
})
```

E i sei canali fra `league.delete` (che finisce alla riga 975) e `'team.create'`:

```ts
  /* ------------------------------------------------ la lega pluriennale */

  /** Le leghe pluriennali, l'ultima toccata per prima, come `league.list`. */
  'series.list': {
    input: z.void(),
    output: z.array(seriesSummary),
  },

  /**
   * Il contenitore, e — con `adopt` — l'annata che ci finisce dentro subito.
   *
   * `adopt` è il gesto «questa lega diventa pluriennale» della spec §6: chi ha
   * una lega sola e vuole continuarla l'anno prossimo non deve prima creare un
   * contenitore vuoto e poi ricordarsi di metterci dentro quello che ha già. Le
   * due scritture stanno in una transazione sola, perché un contenitore vuoto
   * lasciato in giro da un secondo passo che non è avvenuto è una riga della
   * Home che non vuol dire niente.
   */
  'series.create': {
    input: z.object({
      name: z.string().trim().min(1).max(60),
      adopt: z.number().int().optional(),
    }),
    output: seriesSummary,
  },

  'series.rename': {
    input: z.object({ id: z.number().int(), name: z.string().trim().min(1).max(60) }),
    output: seriesSummary,
  },

  /**
   * Toglie il raggruppamento e **non** le annate: `league.series_id` è
   * `ON DELETE set null`. Quello che sparisce davvero sono i fili fra le
   * squadre, che senza una lega comune non possono più esistere — il servizio li
   * scioglie nella stessa transazione, invariante 19.
   */
  'series.delete': {
    input: z.object({ id: z.number().int() }),
    output: z.void(),
  },

  'series.attach': {
    input: z.object({ seriesId: z.number().int(), leagueId: z.number().int() }),
    output: seriesSummary,
  },

  /**
   * Null quando non è rimasta nessuna lega da mostrare: o l'annata non stava in
   * nessuna — e allora il gesto era già avvenuto — o era l'ultima, e il
   * contenitore rimasto vuoto se ne va con lei.
   */
  'series.detach': {
    input: z.object({ leagueId: z.number().int() }),
    output: seriesSummary.nullable(),
  },
```

- [ ] **Passo 3: i due tipi condivisi**

In fondo a `src/shared/types.ts`:

```ts
/**
 * Una lega pluriennale e le sue annate, Fase 9.
 *
 * `LeagueSeries` è il contenitore — quello che a schermo si chiama «lega» — e
 * `SeriesAnnata` una delle righe `league` che ci stanno dentro, cioè quello che
 * a schermo si chiama «annata». La divergenza fra il nome in codice e la parola
 * a schermo è deliberata e la spiega la spec §8: rinominare 224 righe di
 * `leagueId` per un sinonimo costerebbe quanto lo split senza comprarne niente.
 */
export type LeagueSeries = Output<'series.list'>[number]
export type SeriesAnnata = LeagueSeries['annate'][number]
```

- [ ] **Passo 4: il servizio**

Crea `src/main/services/series.ts`:

```ts
import { randomUUID } from 'node:crypto'
import { and, count, eq, inArray, or, sql } from 'drizzle-orm'
import type { Input } from '@shared/contracts'
import { raise } from '@shared/errors'
import type { LeagueSeries, SeriesAnnata } from '@shared/types'
import type { Db } from '../db/client'
import { fantaTeam, league, leagueSeries, season, teamLineage } from '../db/schema'

/**
 * Multi-season leagues, phase 9.
 *
 * A `league` row is one *annata*; `league_series` is the container that holds
 * several of them. Nothing here renames anything: the design deliberately adds
 * rows instead of moving 224 lines of `leagueId` around, and the divergence
 * between the name in code and the word on screen is spelled out in §8 of the
 * spec and in the docblock of `LeagueSeries`.
 *
 * Two invariants live in this file and nowhere else.
 *
 * **18** — a league holds at most one annata per season. `idx_series_season`
 * enforces it, and that is exactly why `attachToSeries` checks it first: a
 * `UNIQUE constraint failed` raised from inside a transaction reaches the
 * renderer as `UNKNOWN`, after the interface has already said yes.
 *
 * **19** — a team's ancestor belongs to an *earlier annata of the same league*.
 * The pairing itself is written by `lineage.ts`, but two gestures here can make
 * that sentence false on rows that were written correctly: detaching an annata,
 * and deleting a container. Both dissolve what they would orphan, in the same
 * transaction, and report how many.
 *
 * **Invariant 13 does not apply.** It names three tables — `purchase`,
 * `fanta_team`, `league_slot` — and document 1 says it "non ne sottintende
 * altre". `league.series_id` is none of them, and the user asked for pairing to
 * work on a finished auction: a guard on `closed` here would forbid the very
 * case the phase exists for. It is the same reasoning §4 of the spec uses to put
 * the thread in a table of its own rather than in a column of `fanta_team`.
 */

/** Anything that can read: the database, or a transaction inside it. */
type Reader = Pick<Db, 'select'>

/** Anything that can read and write, which is what every mutation is handed. */
type Writer = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>

/* -------------------------------------------------------------- reading */

/**
 * The annate of these containers, keyed by container id.
 *
 * One query for all of them rather than one per container, the way
 * `listLeagues` does its counts: the home draws every league at once.
 */
function annateFor(on: Reader, seriesIds: readonly number[]): Map<number, SeriesAnnata[]> {
  const bySeries = new Map<number, SeriesAnnata[]>()
  if (seriesIds.length === 0) return bySeries

  const rows = on
    .select({
      seriesId: league.seriesId,
      leagueId: league.id,
      seasonId: league.seasonId,
      seasonLabel: season.label,
      status: league.status,
    })
    .from(league)
    .innerJoin(season, eq(league.seasonId, season.id))
    .where(inArray(league.seriesId, [...seriesIds]))
    // Chronology, not recency: see the docblock of `seriesSummary`.
    .orderBy(league.seasonId)
    .all()

  const counts = new Map<number, number>()
  if (rows.length > 0) {
    for (const row of on
      .select({ leagueId: fantaTeam.leagueId, n: count() })
      .from(fantaTeam)
      .where(
        inArray(
          fantaTeam.leagueId,
          rows.map((r) => r.leagueId),
        ),
      )
      .groupBy(fantaTeam.leagueId)
      .all()) {
      counts.set(row.leagueId, row.n)
    }
  }

  for (const row of rows) {
    // `series_id` is nullable in the column and never null in this result — the
    // `inArray` saw to that — but the type says otherwise and a cast would hide
    // the day somebody widens the query.
    if (row.seriesId === null) continue
    const list = bySeries.get(row.seriesId) ?? []
    list.push({
      leagueId: row.leagueId,
      seasonId: row.seasonId,
      seasonLabel: row.seasonLabel,
      status: row.status,
      teamCount: counts.get(row.leagueId) ?? 0,
    })
    bySeries.set(row.seriesId, list)
  }

  return bySeries
}

/** The container as every mutation here answers with it. */
function readSeries(on: Reader, id: number): LeagueSeries | null {
  const row = on.select().from(leagueSeries).where(eq(leagueSeries.id, id)).get()
  if (!row) return null

  return {
    id: row.id,
    uuid: row.uuid,
    name: row.name,
    annate: annateFor(on, [row.id]).get(row.id) ?? [],
    updatedAt: row.updatedAt,
  }
}

/** The home of the phase: every container, the one last touched first. */
export function listSeries(db: Db): LeagueSeries[] {
  const rows = db
    .select()
    .from(leagueSeries)
    .orderBy(sql`${leagueSeries.updatedAt} desc`)
    .all()

  const annate = annateFor(
    db,
    rows.map((r) => r.id),
  )

  return rows.map((r) => ({
    id: r.id,
    uuid: r.uuid,
    name: r.name,
    annate: annate.get(r.id) ?? [],
    updatedAt: r.updatedAt,
  }))
}

/* ------------------------------------------------------------ the threads */

/**
 * Every lineage row with one end — either end — among the teams of these annate.
 *
 * Read rather than deleted blindly, for two reasons. The count is what the
 * confirmation of §6 prints, and taking it from the driver's `changes` would
 * tie a sentence to how a driver counts rows. And a service that says *what* it
 * dissolved can be watched doing it in the harness, which is the only place
 * these two gestures can be watched at all.
 *
 * Both directions matter. A league leaving its container keeps no thread of its
 * own — `canCarryFrom` answers `no-series` for a season-less annata — and it may
 * not stay the *ancestor* of somebody else's team either, because that team's
 * check reads the ancestor's league too.
 */
function lineageOf(on: Reader, leagueIds: readonly number[]): number[] {
  if (leagueIds.length === 0) return []

  const teamIds = on
    .select({ id: fantaTeam.id })
    .from(fantaTeam)
    .where(inArray(fantaTeam.leagueId, [...leagueIds]))
    .all()
    .map((r) => r.id)
  if (teamIds.length === 0) return []

  return on
    .select({ teamId: teamLineage.teamId })
    .from(teamLineage)
    .where(
      or(inArray(teamLineage.teamId, teamIds), inArray(teamLineage.carriedFromTeamId, teamIds)),
    )
    .all()
    .map((r) => r.teamId)
}

/**
 * Dissolves those threads and says how many. Invariant 19, defended after the
 * fact rather than before it — this is the one direction from which that
 * sentence can be made false on rows nobody touched.
 *
 * Deleting by `team_id` alone is enough and is not a shortcut: `team_id` is the
 * primary key of `team_lineage`, so the list identifies exactly the rows read.
 */
function dissolveLineage(on: Writer, leagueIds: readonly number[]): number {
  const teamIds = lineageOf(on, leagueIds)
  if (teamIds.length === 0) return 0

  on.delete(teamLineage).where(inArray(teamLineage.teamId, teamIds)).run()
  return teamIds.length
}

/* -------------------------------------------------------------- writing */

/** Ids of the annate inside a container. */
function annataIdsOf(on: Reader, seriesId: number): number[] {
  return on
    .select({ id: league.id })
    .from(league)
    .where(eq(league.seriesId, seriesId))
    .all()
    .map((r) => r.id)
}

/**
 * Puts one annata inside one container, checking 18 and repairing 19.
 *
 * Shared by `createSeries({ adopt })` and `attachToSeries` so the two cannot
 * drift: on a container just created the season check is vacuous — there is
 * nothing in there to clash with — and keeping it makes the two paths one piece
 * of code instead of two that agree today.
 */
function link(on: Writer, series: { id: number; name: string }, leagueId: number, now: number): void {
  const target = on
    .select({ id: league.id, seriesId: league.seriesId, seasonId: league.seasonId })
    .from(league)
    .where(eq(league.id, leagueId))
    .get()
  if (!target) raise('LEAGUE_MISSING')

  // Already in place: not a refusal, and above all not a season clash with
  // itself — the check below would find this very row and refuse to attach an
  // annata to the container it is already in.
  if (target.seriesId === series.id) return

  // Invariant 18, before `idx_series_season` gets to it.
  const taken = on
    .select({ id: league.id })
    .from(league)
    .where(and(eq(league.seriesId, series.id), eq(league.seasonId, target.seasonId)))
    .get()
  if (taken) raise('SEASON_TAKEN_IN_SERIES', { seasonId: target.seasonId, name: series.name })

  const previous = target.seriesId
  if (previous !== null) {
    // Moving an annata from one league to another is a detach plus an attach,
    // and the detach half is the one that is easy to forget: the threads leaving
    // its teams belong to the *old* league, and leaving them would make
    // invariant 19 false on rows nobody edited.
    dissolveLineage(on, [target.id])
  }

  on.update(league).set({ seriesId: series.id, updatedAt: now }).where(eq(league.id, target.id)).run()

  if (previous !== null) dropIfEmpty(on, previous, now)
}

/**
 * Removes a container that has no annate left.
 *
 * A container with nothing inside is not a league, it is a row of the home that
 * says nothing — and the only way to reach one from the interface would be to
 * take the last annata out. `series.create` without `adopt` can still make one
 * on purpose, and that one stays: it was asked for.
 */
function dropIfEmpty(on: Writer, seriesId: number, now: number): boolean {
  const left = on
    .select({ n: count() })
    .from(league)
    .where(eq(league.seriesId, seriesId))
    .get()?.n ?? 0
  if (left > 0) {
    on.update(leagueSeries).set({ updatedAt: now }).where(eq(leagueSeries.id, seriesId)).run()
    return false
  }

  on.delete(leagueSeries).where(eq(leagueSeries.id, seriesId)).run()
  return true
}

/**
 * The container, and — with `adopt` — the annata that goes straight into it.
 *
 * One transaction, because it is one gesture: "this league becomes
 * multi-season". Two calls would leave, on the failure of the second, an empty
 * container on the home that nobody asked for.
 */
export function createSeries(input: Input<'series.create'>, db: Db): LeagueSeries {
  const now = Date.now()

  return db.transaction((tx) => {
    const created = tx
      .insert(leagueSeries)
      .values({ uuid: randomUUID(), name: input.name, createdAt: now, updatedAt: now })
      .returning({ id: leagueSeries.id })
      .get()

    if (input.adopt !== undefined) link(tx, { id: created.id, name: input.name }, input.adopt, now)

    return readSeries(tx, created.id)!
  })
}

export function renameSeries(input: Input<'series.rename'>, db: Db): LeagueSeries {
  return db.transaction((tx) => {
    const row = tx
      .select({ id: leagueSeries.id })
      .from(leagueSeries)
      .where(eq(leagueSeries.id, input.id))
      .get()
    if (!row) raise('SERIES_MISSING')

    tx.update(leagueSeries)
      .set({ name: input.name, updatedAt: Date.now() })
      .where(eq(leagueSeries.id, row.id))
      .run()

    return readSeries(tx, row.id)!
  })
}

/**
 * Removes the container and leaves the annate where they are.
 *
 * `league.series_id` is `ON DELETE set null`, so nothing of the user's data goes
 * anywhere — except the threads, which cannot survive: every annata comes out
 * league-less, and a league-less annata may carry nothing. They are read and
 * dissolved *before* the delete, because afterwards `series_id` is null and
 * there is no way left to name the annate that were in here.
 */
export function deleteSeries(input: Input<'series.delete'>, db: Db): void {
  const now = Date.now()

  db.transaction((tx) => {
    const row = tx
      .select({ id: leagueSeries.id })
      .from(leagueSeries)
      .where(eq(leagueSeries.id, input.id))
      .get()
    if (!row) raise('SERIES_MISSING')

    const annate = annataIdsOf(tx, row.id)
    dissolveLineage(tx, annate)

    tx.delete(leagueSeries).where(eq(leagueSeries.id, row.id)).run()

    // The home orders leagues by `updated_at`, and one that was just broken up
    // is the one being worked on.
    if (annate.length > 0) {
      tx.update(league).set({ updatedAt: now }).where(inArray(league.id, annate)).run()
    }
  })
}

export function attachToSeries(input: Input<'series.attach'>, db: Db): LeagueSeries {
  const now = Date.now()

  return db.transaction((tx) => {
    const series = tx
      .select({ id: leagueSeries.id, name: leagueSeries.name })
      .from(leagueSeries)
      .where(eq(leagueSeries.id, input.seriesId))
      .get()
    if (!series) raise('SERIES_MISSING')

    link(tx, series, input.leagueId, now)
    tx.update(leagueSeries).set({ updatedAt: now }).where(eq(leagueSeries.id, series.id)).run()

    return readSeries(tx, series.id)!
  })
}

/**
 * Takes one annata out of its league, dissolving the threads that touched it.
 *
 * No refusal when it was in none: the gesture has already happened, and the
 * answer is the same one the caller would get anyway — there is no league left
 * to show. That is the other half of the nullable output; the first half is the
 * container that was left empty and went with it.
 */
export function detachFromSeries(input: Input<'series.detach'>, db: Db): LeagueSeries | null {
  const now = Date.now()

  return db.transaction((tx) => {
    const current = tx
      .select({ id: league.id, seriesId: league.seriesId })
      .from(league)
      .where(eq(league.id, input.leagueId))
      .get()
    if (!current) raise('LEAGUE_MISSING')
    if (current.seriesId === null) return null

    const seriesId = current.seriesId
    dissolveLineage(tx, [current.id])
    tx.update(league).set({ seriesId: null, updatedAt: now }).where(eq(league.id, current.id)).run()

    return dropIfEmpty(tx, seriesId, now) ? null : readSeries(tx, seriesId)!
  })
}
```

- [ ] **Passo 5: gli handler — o `coverage.test.ts` cade**

In `src/main/ipc/handlers.ts`, accanto agli altri import di servizi (dopo il blocco `../services/league` che finisce alla riga 39):

```ts
import {
  attachToSeries,
  createSeries,
  deleteSeries,
  detachFromSeries,
  listSeries,
  renameSeries,
} from '../services/series'
```

E le sei registrazioni subito dopo `'league.delete'` (riga 197), prima di `'team.create'`:

```ts
  /* ------------------------------------------------ la lega pluriennale */
  // Nessuna logica qui: le sei funzioni ricevono `db` e basta, e le invarianti
  // 18 e 19 stanno dentro di loro — regola 2. Il servizio non importa
  // `electron`, che è la condizione perché questo file resti caricabile da
  // `coverage.test.ts` sotto Node puro.
  'series.list': (_input, ctx) => listSeries(ctx.db),
  'series.create': (input, ctx) => createSeries(input, ctx.db),
  'series.rename': (input, ctx) => renameSeries(input, ctx.db),
  'series.delete': (input, ctx) => deleteSeries(input, ctx.db),
  'series.attach': (input, ctx) => attachToSeries(input, ctx.db),
  'series.detach': (input, ctx) => detachFromSeries(input, ctx.db),
```

- [ ] **Passo 6: il test delle due conferme, a uno e a zero**

Crea `src/shared/errors.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { notices, pairings } from './errors'

/**
 * Le due conferme della Fase 9, provate su tutti i rami.
 *
 * Non è copertura per la copertura: è la famiglia di frasi che il CLAUDE.md dice
 * già uscita sbagliata tre volte, e i suoi difetti — «1 appaiamento si
 * sciolgono», «nessuna annata restano» — compilano benissimo e non fanno
 * fallire niente. Qui i rami sono cinque e due incrociano due conteggi: l'unico
 * modo di sapere che esistono tutti è scriverli.
 */
describe('pairings', () => {
  it('conta fino a uno', () => {
    expect(pairings(1)).toBe('1 appaiamento')
  })

  it('e oltre', () => {
    expect(pairings(3)).toBe('3 appaiamenti')
  })
})

describe('DETACH_ANNATA', () => {
  const p = { season: '2025-26', name: 'Fanta fotta' }

  it('a zero non promette nessuno scioglimento', () => {
    expect(notices.DETACH_ANNATA({ ...p, pairings: 0 })).toBe(
      'L’annata 2025-26 esce da Fanta fotta. Non c’è niente da sciogliere: le sue squadre non sono appaiate.',
    )
  })

  it('a uno concorda il verbo', () => {
    expect(notices.DETACH_ANNATA({ ...p, pairings: 1 })).toContain('si scioglie 1 appaiamento')
  })

  it('sopra a uno anche', () => {
    expect(notices.DETACH_ANNATA({ ...p, pairings: 4 })).toContain('si sciolgono 4 appaiamenti')
  })
})

describe('DELETE_SERIES', () => {
  const name = 'Fanta fotta'

  it('dice che le annate restano', () => {
    expect(notices.DELETE_SERIES({ name, annate: 3, pairings: 0 })).toBe(
      'Fanta fotta sparisce come lega e le sue 3 annate restano, separate.',
    )
  })

  it('a una annata sola non nomina appaiamenti, che non possono esistere', () => {
    expect(notices.DELETE_SERIES({ name, annate: 1, pairings: 0 })).toBe(
      'Fanta fotta sparisce come lega e la sua unica annata resta, da sola.',
    )
  })

  it('a zero annate non parla di annate', () => {
    expect(notices.DELETE_SERIES({ name, annate: 0, pairings: 0 })).toBe(
      'Fanta fotta non ha nessuna annata dentro: sparisce solo il raggruppamento.',
    )
  })

  it('conta gli appaiamenti a uno', () => {
    expect(notices.DELETE_SERIES({ name, annate: 2, pairings: 1 })).toContain(
      'si scioglie 1 appaiamento',
    )
  })

  it('e sopra a uno', () => {
    expect(notices.DELETE_SERIES({ name, annate: 2, pairings: 7 })).toContain(
      'si sciolgono 7 appaiamenti',
    )
  })
})
```

Poi:

```bash
npm run typecheck && npm test
```

Il totale dei test deve **salire** rispetto a prima, non solo restare verde: un file che non compila mostra meno test, non test che falliscono. Annota il numero prima e dopo.

- [ ] **Passo 7: `/prova-servizio`, nei due versi**

I test girano su Node e non possono toccare il database: le invarianti 18 e 19 vivono su indici veri e su righe vere, e si guardano solo qui.

```bash
cp .claude/skills/prova-servizio/harness.ts "$SCRATCH/series.ts"
```

Sostituisci il blocco `/* le prove */` in fondo con questo (i percorsi degli import sono assoluti di proposito: il file vive fuori dal progetto):

```ts
import { createLeague } from '/home/edoardocicognani/Code/fanta-help/src/main/services/league'
import {
  attachToSeries,
  createSeries,
  deleteSeries,
  detachFromSeries,
  listSeries,
  renameSeries,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/series'

const SLOTS = { P: 1, D: 1, C: 1, A: 1 }
const squadre = [
  { name: 'Gambe Grosse', manager: null, color: null, isMine: true },
  { name: 'Notte Fonda', manager: null, color: null, isMine: false },
]

function lega(nome: string, stagione: string): number {
  return createLeague(
    {
      name: nome,
      seasonId: stagione,
      mode: 'classic',
      auctionFormat: 'call',
      budget: 500,
      minBid: 1,
      slots: SLOTS,
      teams: squadre,
    },
    db,
  ).id
}

const nuova = lega('Fanta fotta 2026', '2026-27')
const vecchia = lega('Fanta fotta 2025', '2025-26')
const intrusa = lega('Un’altra lega', '2026-27')

let serieId = 0
prova('createSeries adotta l’annata in corso', () => {
  const s = createSeries({ name: 'Fanta fotta', adopt: nuova }, db)
  serieId = s.id
  return `${s.name}: ${s.annate.map((a) => a.seasonId).join(', ')}`
})

prova('attach mette dentro l’annata vecchia', () =>
  attachToSeries({ seriesId: serieId, leagueId: vecchia }, db)
    .annate.map((a) => `${a.seasonId} (${a.status}, ${a.teamCount} squadre)`)
    .join(' · '),
)

// Il verso che deve fallire. Legge il codice, non solo che rifiuti: un
// «UNIQUE constraint failed» che sfugge arriverebbe qui come UNKNOWN.
prova('attach di una seconda annata sulla stessa stagione — invariante 18', () =>
  attachToSeries({ seriesId: serieId, leagueId: intrusa }, db),
)

prova('attach della stessa annata due volte non è un rifiuto', () =>
  attachToSeries({ seriesId: serieId, leagueId: nuova }, db).annate.length,
)

// Un filo vero: una squadra del 2026-27 che continua una del 2025-26.
const [mia2026] = conn.prepare('select id from fanta_team where league_id = ?').all(nuova) as any[]
const [mia2025] = conn.prepare('select id from fanta_team where league_id = ?').all(vecchia) as any[]
conn
  .prepare('insert into team_lineage (team_id, carried_from_team_id, created_at) values (?,?,?)')
  .run(mia2026.id, mia2025.id, Date.now())

const fili = (): number =>
  (conn.prepare('select count(*) as n from team_lineage').get() as any).n

console.log(`fili prima del distacco: ${fili()}`)
prova('detach dell’annata vecchia — invariante 19', () =>
  detachFromSeries({ leagueId: vecchia }, db)?.annate.map((a) => a.seasonId).join(', '),
)
console.log(`fili dopo il distacco: ${fili()}   <- deve essere 0`)
console.log(
  `l’annata vecchia è ancora qui: ${JSON.stringify(
    conn.prepare('select id, name, season_id, series_id from league where id = ?').get(vecchia),
  )}`,
)

prova('detach ripetuto non rifiuta, dice solo che non c’è niente', () =>
  String(detachFromSeries({ leagueId: vecchia }, db)),
)

prova('rename', () => renameSeries({ id: serieId, name: 'Fanta fotta storica' }, db).name)
prova('rename di una lega che non esiste', () => renameSeries({ id: 9999, name: 'x' }, db))

prova('delete lascia in piedi le annate', () => {
  deleteSeries({ id: serieId }, db)
  return JSON.stringify(
    conn.prepare('select id, season_id, series_id from league order by id').all(),
  )
})
prova('listSeries dopo il delete', () => JSON.stringify(listSeries(db)))
```

Lancia:

```bash
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/series.ts"
```

**Poi il verso rotto, che è quello che vale.** Un harness eseguito in un verso solo stampa i numeri giusti anche col codice rotto. Commenta la riga `dissolveLineage(tx, [current.id])` dentro `detachFromSeries` e rilancia: «fili dopo il distacco» deve passare da `0` a `1`. Se resta `0` in tutti e due i casi, la prova non sta provando l'invariante 19 — sta guardando altrove. Rimetti la riga e rilancia una terza volta. Stesso giro sulla `dissolveLineage(tx, annate)` di `deleteSeries`, spostando il `console.log` dei fili dopo la cancellazione.

- [ ] **Passo 8: il documento 3, in due punti**

Prima il conteggio nuovo, **contando l'insieme** — non sommando 52 + 6, che è il modo in cui due errori opposti si annullano:

```bash
grep -cE "^\s{2}'[a-zA-Z]+\.[a-zA-Z]+': \{" src/shared/contracts.ts
```

Poi la riga 275 di `docs/03-architettura.md`: sostituisci `52, raggruppati per prefisso` con il numero che il comando ha stampato (`58` se il Task 5 ha aggiunto esattamente i sei canali `series.*`). E nell'elenco, subito dopo la riga 286 che dice `league.delete`, aggiungi:

```
series.list             series.create           series.rename           series.delete
series.attach           series.detach
```

Poi confronta i due insiemi nei **due** versi, che è quello che il conteggio da solo non fa:

```bash
python3 - <<'PY'
import re
src = open('src/shared/contracts.ts').read()
doc = open('docs/03-architettura.md').read()
chans = set(re.findall(r"^  '([a-zA-Z]+\.[a-zA-Z]+)': \{", src, re.M))
block = re.search(r"### I canali.*?```\n(.*?)```", doc, re.S).group(1)
listed = set(block.split())
print('nel documento e non nei contratti:', sorted(listed - chans))
print('nei contratti e non nel documento:', sorted(chans - listed))
print('contratti:', len(chans), ' documento:', len(listed))
PY
```

Le due liste devono essere vuote e i due totali uguali. **Prova la sonda piantandoci una voce falsa**: aggiungi `series.pippo` all'elenco del documento, rilancia, verifica che compaia fra le differenze, e togli la riga. Una sonda che non parla su un elenco rotto è indistinguibile da un elenco giusto.

- [ ] **Passo 9: il commit, in due comandi**

```bash
git add src/main/services/series.ts src/shared/errors.test.ts src/shared/errors.ts src/shared/contracts.ts src/shared/types.ts src/main/ipc/handlers.ts docs/03-architettura.md
```

```bash
git commit -m "$(cat <<'EOF'
Una lega può contenere più annate, e toglierne una scioglie i fili che restavano appesi

I sei canali series.* con il servizio dietro. createSeries con adopt è il gesto
«questa lega diventa pluriennale» e sta in una transazione sola: un contenitore
vuoto lasciato da un secondo passo che non avviene è una riga della Home che non
vuol dire niente.

attachToSeries controlla l'invariante 18 prima che ci pensi idx_series_season —
un UNIQUE constraint failed da dentro una transazione arriva al renderer come
UNKNOWN, dopo che l'interfaccia aveva detto di sì. E detach e delete sciolgono i
fili di team_lineage che resterebbero fra annate non più della stessa lega:
senza, l'invariante 19 diventerebbe falsa su righe già scritte e in silenzio.

Le due conferme contano fino a uno e a zero con rami interi, verbo compreso.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: L'appaiamento delle squadre

**File:**
- Crea: `src/main/services/lineage.ts`
- Modifica: `src/shared/errors.ts:205` (i cinque codici `CARRY_*`, subito dopo `TEAM_MISSING` e sotto il blocco delle serie del Task 5)
- Modifica: `src/shared/contracts.ts:382-392` (il campo `carriedFromTeamId` su `teamRow`), `src/shared/contracts.ts:1017` (i due canali, dopo `'team.reorder'`)
- Modifica: `src/main/services/league.ts:16` (import di `teamLineage`), `src/main/services/league.ts:54-69` (`teamsOf`, che diventa un left join)
- Modifica: `src/main/ipc/handlers.ts:28-38` (import), `src/main/ipc/handlers.ts:202` (i due handler)
- Test: nessun file nuovo. `src/main/ipc/coverage.test.ts` copre i due canali da sé; la parte pura (`canCarryFrom`) ha già i suoi test dal Task 3. La prova vera è l'harness del passo 7, **nei due versi**.

*(I numeri di riga sono quelli di `HEAD` prima dei Task 1-5: dopo il Task 5 `contracts.ts` e `errors.ts` si sono allungati. Gli ancoraggi che contano sono i frammenti citati, non i numeri.)*

**Interfacce:**
- Consuma: `canCarryFrom(team: { leagueId: number; seriesId: number | null; seasonId: string }, ancestor: {…}): CarryCheck` e `type CarryCheck = { ok: true } | { ok: false; reason: 'same-league' | 'no-series' | 'other-series' | 'not-earlier' }` (Task 3, `src/shared/domain.ts`) · `teamLineage: { teamId, carriedFromTeamId, createdAt }` e `league.seriesId` (Task 2, `src/main/db/schema.ts`) · `readLeague(on: Reader, id: number): LeagueDetail | null` (`src/main/services/league.ts:79`) · `raise<C extends ErrorCode>(code: C, ...args: ErrorParams<C>): never` (`src/shared/errors.ts:630`) · `createSeries`, `attachToSeries` (Task 5, `src/main/services/series.ts`) per l'harness.
- Produce: `pairTeam(input: Input<'team.pair'>, db: Db): LeagueDetail` e `unpairTeam(input: Input<'team.unpair'>, db: Db): LeagueDetail` in `src/main/services/lineage.ts` · i canali `'team.pair'` e `'team.unpair'` · il campo `carriedFromTeamId: number | null` su ogni riga di `LeagueDetail['teams']` (cioè su `FantaTeam` di `src/shared/types.ts`), che è **l'unico modo** che le viste del Task 7 hanno di sapere chi è appaiato con chi · i codici `CARRY_SAME_LEAGUE`, `CARRY_NO_SERIES`, `CARRY_OTHER_SERIES`, `CARRY_NOT_EARLIER`, `CARRY_ANCESTOR_TAKEN`.

---

- [ ] **Passo 1: I cinque codici di rifiuto in `src/shared/errors.ts`**

Vanno dentro `errorMessages`, subito dopo `TEAM_MISSING: () => 'Questa squadra non esiste più.',` e prima del commento `/* obiettivi e piani — T12 */`.

```ts
  /* l'appaiamento fra annate — invarianti 19 e 20 */
  // Quattro codici per le quattro `reason` di `canCarryFrom`, uno a uno: un
  // rifiuto solo, «non puoi appaiare queste due», direbbe alla stessa persona
  // quattro cose diverse — che ha scelto due squadre della stessa annata, che
  // l'annata non sta in nessuna lega, che sta in un'altra, o che ha preso
  // l'antenata dal futuro. Sono quattro gesti da correggere in quattro modi.
  CARRY_SAME_LEAGUE: () =>
    'Le due squadre sono della stessa annata: l’antenata sta in un’annata precedente.',
  CARRY_NO_SERIES: () =>
    'Quest’annata non fa parte di nessuna lega: mettila in una lega prima di appaiare le squadre.',
  CARRY_OTHER_SERIES: () => 'Le due annate non sono della stessa lega.',
  CARRY_NOT_EARLIER: () => 'L’antenata dev’essere di un’annata precedente.',
  // Copre `idx_lineage_ancestor`, che dice che una squadra è antenata di al più
  // una squadra. Senza questo codice il vincolo scatterebbe da dentro la
  // transazione e arriverebbe al renderer come UNKNOWN, cioè «Qualcosa non ha
  // funzionato» al posto del nome che risolve il dubbio in un colpo.
  CARRY_ANCESTOR_TAKEN: (p: { name: string }) =>
    `${p.name} discende già da questa squadra: disfa quell’appaiamento prima.`,
```

- [ ] **Passo 2: `teamRow` impara a dire da chi discende**

In `src/shared/contracts.ts`, dentro `const teamRow = z.object({ … })`, dopo `orderIndex`:

```ts
  /**
   * The team this one carries on from, in an earlier season of the same league —
   * `team_lineage`, invariants 19 and 20. Null when nobody has paired it yet.
   *
   * Here rather than on a channel of its own because `team.pair` answers with a
   * `leagueDetail` like every other mutation of T11: without this field the
   * answer would be byte-identical before and after the pairing, and the screen
   * that just made one would have nothing to redraw.
   *
   * Not on `teamDraft`: the wizard writes teams that do not exist yet, and an
   * ancestor is chosen later — document 2, "un passo in più, dopo".
   */
  carriedFromTeamId: z.number().int().nullable(),
```

- [ ] **Passo 3: `teamsOf` legge il filo**

In `src/main/services/league.ts`, riga 16, aggiungi `teamLineage` all'import dello schema:

```ts
import { fantaTeam, league, leagueSlot, purchase, season, teamLineage } from '../db/schema'
```

e sostituisci `teamsOf` (righe 54-69) per intero:

```ts
/**
 * The league's teams in turn order, each with its ancestor if it has one.
 *
 * A left join and not a second query: `team_lineage` has at most one row per
 * team — `team_id` is its primary key — so the join cannot multiply rows, and a
 * team with no ancestor is exactly the case the left join answers with null.
 */
function teamsOf(on: Reader, leagueId: number): LeagueDetail['teams'] {
  return on
    .select({ team: fantaTeam, carriedFromTeamId: teamLineage.carriedFromTeamId })
    .from(fantaTeam)
    .leftJoin(teamLineage, eq(teamLineage.teamId, fantaTeam.id))
    .where(eq(fantaTeam.leagueId, leagueId))
    .orderBy(fantaTeam.orderIndex)
    .all()
    .map((r) => ({
      id: r.team.id,
      uuid: r.team.uuid,
      name: r.team.name,
      manager: r.team.manager,
      color: r.team.color,
      isMine: r.team.isMine === 1,
      orderIndex: r.team.orderIndex,
      carriedFromTeamId: r.carriedFromTeamId,
    }))
}
```

- [ ] **Passo 4: I due canali in `src/shared/contracts.ts`**

Subito dopo il blocco `'team.reorder'` (riga 1017) e prima di `'target.list'`:

```ts
  /**
   * Says that this team carries on from that one, in an earlier season of the
   * same league — invariant 19. Repeatable: pairing a team that already has an
   * ancestor moves the thread, it does not refuse, because document 2 promises
   * the pairing screen is "rifattibile".
   *
   * Answers with the whole league like every other mutation here, and works on a
   * `closed` one: invariant 13 names `purchase`, `fanta_team` and `league_slot`,
   * and this writes none of the three. That is the entire reason `team_lineage`
   * is a table of its own instead of a column on `fanta_team`.
   */
  'team.pair': {
    input: z.object({ teamId: z.number().int(), carriedFromTeamId: z.number().int() }),
    output: leagueDetail,
  },

  /** The inverse. On a team that has no ancestor it is a no-op, not a refusal. */
  'team.unpair': {
    input: z.object({ teamId: z.number().int() }),
    output: leagueDetail,
  },
```

- [ ] **Passo 5: Il servizio, `src/main/services/lineage.ts`**

```ts
import { eq } from 'drizzle-orm'
import type { Input } from '@shared/contracts'
import { canCarryFrom, type CarryCheck } from '@shared/domain'
import { raise } from '@shared/errors'
import type { LeagueDetail } from '@shared/types'
import type { Db } from '../db/client'
import { fantaTeam, league, teamLineage } from '../db/schema'
import { readLeague } from './league'

/**
 * The thread between a team and the team it carries on from, one season back —
 * `team_lineage`, invariants 19 and 20.
 *
 * **This is the file that has to work on a `closed` league.** Invariant 13 says
 * that in `closed` nothing writes `purchase`, `fanta_team` or `league_slot`, and
 * the user asked to be able to pair teams *after* the auction is over. Nothing
 * here touches any of the three — not even `league.updated_at`, which would only
 * reshuffle the home for a gesture that changed no league of its own.
 *
 * Invariant 19 — the ancestor belongs to an earlier season of the same league —
 * is the one thing the schema cannot express: SQLite takes no subquery in a
 * CHECK. So it is split in two. The judgement is `canCarryFrom` in domain.ts,
 * pure and covered by Vitest; the two reads that feed it are here, inside the
 * transaction, and are covered by `/prova-servizio`. This file decides *when* to
 * ask, never what the answer is.
 */

/** Anything that can read: the database, or a transaction inside it. */
type Reader = Pick<Db, 'select'>

/** One season of one league, which is what `canCarryFrom` compares. */
type Annata = { leagueId: number; seriesId: number | null; seasonId: string }

type CarryRefusal = Extract<CarryCheck, { ok: false }>['reason']

/**
 * One code per reason, spelled out.
 *
 * A switch rather than a lookup table so the compiler proves it exhaustive: a
 * fifth reason added to domain.ts stops compiling here instead of falling
 * through to a generic refusal nobody would notice.
 */
function refuseCarry(reason: CarryRefusal): never {
  switch (reason) {
    case 'same-league':
      raise('CARRY_SAME_LEAGUE')
    case 'no-series':
      raise('CARRY_NO_SERIES')
    case 'other-series':
      raise('CARRY_OTHER_SERIES')
    case 'not-earlier':
      raise('CARRY_NOT_EARLIER')
  }
}

/**
 * A team with the season it plays in and the league that season belongs to.
 *
 * Read inside the transaction, never before it: `ipcMain.handle` does not
 * serialise invokes, and a `series_id` read outside the transaction that
 * protects it describes the past — another window detaching the season between
 * the read and the write would leave a thread that invariant 19 forbids.
 */
function annataOfTeam(
  on: Reader,
  teamId: number,
): { id: number; name: string; annata: Annata } | null {
  const row = on
    .select({
      id: fantaTeam.id,
      name: fantaTeam.name,
      leagueId: league.id,
      seriesId: league.seriesId,
      seasonId: league.seasonId,
    })
    .from(fantaTeam)
    .innerJoin(league, eq(fantaTeam.leagueId, league.id))
    .where(eq(fantaTeam.id, teamId))
    .get()
  if (!row) return null

  return {
    id: row.id,
    name: row.name,
    annata: { leagueId: row.leagueId, seriesId: row.seriesId, seasonId: row.seasonId },
  }
}

/**
 * Pairs a team with the one it carries on from.
 *
 * Repeating it on a team that already has an ancestor rewrites the thread rather
 * than refusing — `team_id` is the primary key of `team_lineage`, and document 2
 * calls the pairing screen "rifattibile". Repeating it with the *same* ancestor
 * is the same write twice and stays a success, which is what a double click is.
 */
export function pairTeam(input: Input<'team.pair'>, db: Db): LeagueDetail {
  return db.transaction((tx) => {
    const team = annataOfTeam(tx, input.teamId)
    if (!team) raise('TEAM_MISSING')
    const ancestor = annataOfTeam(tx, input.carriedFromTeamId)
    if (!ancestor) raise('TEAM_MISSING')

    // A team pointed at itself is caught here too, as `same-league`: the two
    // sides then share a league row, which is exactly what that reason means.
    const check = canCarryFrom(team.annata, ancestor.annata)
    if (!check.ok) refuseCarry(check.reason)

    // Invariant 20 from the other side — `idx_lineage_ancestor` — refused by
    // name and not left to the index. A UNIQUE constraint raised from inside a
    // transaction reaches the renderer as UNKNOWN, and "Qualcosa non ha
    // funzionato" is the one answer that does not say which team took it.
    const taken = tx
      .select({ teamId: teamLineage.teamId, name: fantaTeam.name })
      .from(teamLineage)
      .innerJoin(fantaTeam, eq(fantaTeam.id, teamLineage.teamId))
      .where(eq(teamLineage.carriedFromTeamId, input.carriedFromTeamId))
      .get()
    if (taken && taken.teamId !== input.teamId) raise('CARRY_ANCESTOR_TAKEN', { name: taken.name })

    const now = Date.now()
    tx.insert(teamLineage)
      .values({ teamId: input.teamId, carriedFromTeamId: input.carriedFromTeamId, createdAt: now })
      // The target is the primary key, which is a full unique index: a partial
      // one would not satisfy ON CONFLICT at all — measured, and the reason the
      // indexes of this phase are bare (spec §4).
      .onConflictDoUpdate({
        target: teamLineage.teamId,
        set: { carriedFromTeamId: input.carriedFromTeamId, createdAt: now },
      })
      .run()

    return readLeague(tx, team.annata.leagueId)!
  })
}

/**
 * Undoes a pairing.
 *
 * A team with no ancestor is not a refusal: the gesture asks for a state, and
 * that state is already the one it is in. Refusing would make the button on an
 * unpaired row an error message instead of a no-op.
 */
export function unpairTeam(input: Input<'team.unpair'>, db: Db): LeagueDetail {
  return db.transaction((tx) => {
    const team = tx
      .select({ id: fantaTeam.id, leagueId: fantaTeam.leagueId })
      .from(fantaTeam)
      .where(eq(fantaTeam.id, input.teamId))
      .get()
    if (!team) raise('TEAM_MISSING')

    tx.delete(teamLineage).where(eq(teamLineage.teamId, input.teamId)).run()

    return readLeague(tx, team.leagueId)!
  })
}
```

- [ ] **Passo 6: I due handler in `src/main/ipc/handlers.ts`**

Aggiungi l'import accanto agli altri servizi (dopo il blocco `from '../services/league'`, riga 38):

```ts
import { pairTeam, unpairTeam } from '../services/lineage'
```

e le due righe subito dopo `'team.reorder'` (riga 202):

```ts
  'team.pair': (input, ctx) => pairTeam(input, ctx.db),
  'team.unpair': (input, ctx) => unpairTeam(input, ctx.db),
```

Poi verifica che i due elenchi combacino e che niente abbia tirato dentro `electron`:

```bash
npm run typecheck && npm test
```

- [ ] **Passo 7: L'harness, nei due versi, su un'annata `closed`**

```bash
mkdir -p /tmp/fanta-lineage
cp .claude/skills/prova-servizio/harness.ts /tmp/fanta-lineage/lineage.ts
```

Sostituisci nel file copiato tutto ciò che segue la riga `/* ------------------------------------------------------------- le prove */` con:

```ts
import { createLeague } from '/home/edoardocicognani/Code/fanta-help/src/main/services/league'
import {
  attachToSeries,
  createSeries,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/series'
import {
  pairTeam,
  unpairTeam,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/lineage'

void player
void ME

const RULES = {
  mode: 'classic' as const,
  auctionFormat: 'call' as const,
  budget: 500,
  minBid: 1,
  slots: { P: 3, D: 8, C: 8, A: 6 },
}
const rosa = (names: string[]) =>
  names.map((name, i) => ({ name, manager: null, color: null, isMine: i === 0 }))

const idOf = (detail: any, name: string): number =>
  detail.teams.find((t: any) => t.name === name).id
const carriedOf = (detail: any, name: string): string =>
  `${name} <- ${detail.teams.find((t: any) => t.name === name).carriedFromTeamId}`
const fili = (): number =>
  (conn.prepare('select count(*) as n from team_lineage').get() as any).n
const squadre = (): number => (conn.prepare('select count(*) as n from fanta_team').get() as any).n
const timbro = (id: number): number =>
  (conn.prepare('select updated_at as u from league where id=?').get(id) as any).u

/* le tre annate: due della stessa lega, una di un'altra */
const a = createLeague(
  { name: 'Fanta fotta 2025-26', seasonId: '2025-26', ...RULES, teams: rosa(['Gambe Grosse', 'Notte Fonda']) },
  db,
)
const b = createLeague(
  { name: 'Fanta fotta 2026-27', seasonId: '2026-27', ...RULES, teams: rosa(['Gambe Grosse', 'Notte Fonda']) },
  db,
)
const altra = createLeague(
  { name: 'Lega dell’ufficio', seasonId: '2025-26', ...RULES, teams: rosa(['Ufficio A', 'Ufficio B']) },
  db,
)

const aGG = idOf(a, 'Gambe Grosse')
const aNF = idOf(a, 'Notte Fonda')
const bGG = idOf(b, 'Gambe Grosse')
const bNF = idOf(b, 'Notte Fonda')
const altraUA = idOf(altra, 'Ufficio A')

/* verso rotto, prima di avere una lega: nessuna serie */
prova('senza serie -> CARRY_NO_SERIES', () =>
  carriedOf(pairTeam({ teamId: bGG, carriedFromTeamId: aGG }, db), 'Gambe Grosse'),
)

const serie = createSeries({ name: 'Fanta fotta', adopt: a.id }, db)
attachToSeries({ seriesId: serie.id, leagueId: b.id }, db)
const serieUfficio = createSeries({ name: 'Ufficio', adopt: altra.id }, db)
void serieUfficio

/* IL PUNTO DELLA TABELLA: tutte e tre le annate chiuse */
conn.prepare("update league set status='closed' where id in (?,?,?)").run(a.id, b.id, altra.id)
console.log(
  `stato: ${(conn.prepare('select group_concat(status) as s from league').get() as any).s}`,
)

const squadrePrima = squadre()
const timbroPrima = timbro(b.id)

prova('appaia a lega CHIUSA', () =>
  carriedOf(pairTeam({ teamId: bGG, carriedFromTeamId: aGG }, db), 'Gambe Grosse'),
)
console.log(`fanta_team: ${squadrePrima} -> ${squadre()}   league.updated_at: ${timbroPrima} -> ${timbro(b.id)}`)

prova('ripetuto con la stessa antenata (idempotente)', () =>
  carriedOf(pairTeam({ teamId: bGG, carriedFromTeamId: aGG }, db), 'Gambe Grosse'),
)

/* i cinque versi che devono fallire */
prova('stessa annata -> CARRY_SAME_LEAGUE', () =>
  carriedOf(pairTeam({ teamId: bGG, carriedFromTeamId: bNF }, db), 'Gambe Grosse'),
)
prova('se stessa -> CARRY_SAME_LEAGUE', () =>
  carriedOf(pairTeam({ teamId: bGG, carriedFromTeamId: bGG }, db), 'Gambe Grosse'),
)
prova('antenata gia presa -> CARRY_ANCESTOR_TAKEN (col nome)', () =>
  carriedOf(pairTeam({ teamId: bNF, carriedFromTeamId: aGG }, db), 'Notte Fonda'),
)
prova('antenata dal futuro -> CARRY_NOT_EARLIER', () =>
  carriedOf(pairTeam({ teamId: aGG, carriedFromTeamId: bGG }, db), 'Gambe Grosse'),
)
prova('altra lega -> CARRY_OTHER_SERIES', () =>
  carriedOf(pairTeam({ teamId: bNF, carriedFromTeamId: altraUA }, db), 'Notte Fonda'),
)
prova('squadra inesistente -> TEAM_MISSING', () =>
  carriedOf(pairTeam({ teamId: bNF, carriedFromTeamId: 9999 }, db), 'Notte Fonda'),
)
console.log(`fili dopo i rifiuti: ${fili()} (deve essere 1)`)

/* l'inverso, e che liberi davvero l'antenata */
prova('disfa', () => carriedOf(unpairTeam({ teamId: bGG }, db), 'Gambe Grosse'))
prova('disfa di nuovo (no-op, non un rifiuto)', () =>
  carriedOf(unpairTeam({ teamId: bGG }, db), 'Gambe Grosse'),
)
prova('l’antenata liberata si riappaia', () =>
  carriedOf(pairTeam({ teamId: bNF, carriedFromTeamId: aGG }, db), 'Notte Fonda'),
)
prova('sposta il filo su un’altra antenata', () =>
  carriedOf(pairTeam({ teamId: bNF, carriedFromTeamId: aNF }, db), 'Notte Fonda'),
)
console.log(`fili alla fine: ${fili()}   fanta_team: ${squadre()} (era ${squadrePrima})`)
```

Lancialo:

```bash
bash .claude/skills/prova-servizio/run.sh /tmp/fanta-lineage/lineage.ts
```

Cosa deve leggersi, riga per riga: `stato: closed,closed,closed`; l'appaiamento **OK** con le annate chiuse; `fanta_team` e `league.updated_at` identici prima e dopo; cinque `RIF` con i cinque codici `CARRY_*` (non `UNKNOWN`), e quello di `CARRY_ANCESTOR_TAKEN` che nomina *Gambe Grosse*; `fili dopo i rifiuti: 1`.

- [ ] **Passo 8: Il verso rotto — che la guardia dell'antenata serva davvero**

Un harness eseguito in un verso solo stampa gli stessi numeri anche con il codice rotto. Togli la guardia e rilancia:

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -c "CARRY_ANCESTOR_TAKEN" src/main/services/lineage.ts   # deve dire 1
perl -0pi -e "s/if \(taken && taken\.teamId !== input\.teamId\) raise\('CARRY_ANCESTOR_TAKEN', \{ name: taken\.name \}\)/\/\/ GUARDIA TOLTA APPOSTA/g" src/main/services/lineage.ts
grep -c "CARRY_ANCESTOR_TAKEN" src/main/services/lineage.ts   # deve dire 0: se dice ancora 1 la mutazione non è avvenuta
bash .claude/skills/prova-servizio/run.sh /tmp/fanta-lineage/lineage.ts
```

Adesso la riga «antenata gia presa» deve dire `UNKNOWN :: UNIQUE constraint failed: team_lineage.carried_from_team_id`. È la prova che il codice `CARRY_ANCESTOR_TAKEN` copre `idx_lineage_ancestor` e non è decorativo: senza di lui il vincolo arriva al renderer come «Qualcosa non ha funzionato».

Ora rimetti la guardia. **Non con `git`:** `lineage.ts` a questo punto non è ancora committato — il commit è il passo 9 — e `git checkout -- src/main/services/lineage.ts` su un file che git non conosce esce 1 con «lo specificatore percorso … non corrisponde ad alcun file noto a git» **lasciando il file mutato**. Nel blocco qui sotto le righe non sono incatenate: il ripristino fallito non fermerebbe niente, l'harness girerebbe di nuovo con la guardia ancora tolta, e la riga tornerebbe a dire `UNKNOWN` — che si legge come «la guardia è inerte», cioè esattamente la conclusione opposta a quella vera. Si rimette con la sostituzione inversa, ancorata al marcatore che la mutazione ha lasciato:

```bash
cd /home/edoardocicognani/Code/fanta-help
perl -0pi -e "s|// GUARDIA TOLTA APPOSTA|if (taken && taken.teamId !== input.teamId) raise('CARRY_ANCESTOR_TAKEN', { name: taken.name })|g" src/main/services/lineage.ts
grep -c "GUARDIA TOLTA APPOSTA" src/main/services/lineage.ts   # deve dire 0
grep -c "CARRY_ANCESTOR_TAKEN" src/main/services/lineage.ts    # deve tornare a dire 1
bash .claude/skills/prova-servizio/run.sh /tmp/fanta-lineage/lineage.ts
npm run typecheck && npm test
```

Il delimitatore è `|` e non `/` perché il marcatore comincia con `//`; il `/g` c'è in tutte e due i versi perché senza, `perl -0pi` sostituisce solo la prima occorrenza. E l'ultima riga dell'harness deve dire di nuovo `CARRY_ANCESTOR_TAKEN` col nome *Gambe Grosse*: finché non lo dice, il file è ancora mutato e non va committato.

- [ ] **Passo 9: Commit**

```bash
cd /home/edoardocicognani/Code/fanta-help
git add src/main/services/lineage.ts src/main/services/league.ts src/main/ipc/handlers.ts src/shared/contracts.ts src/shared/errors.ts
```

```bash
cd /home/edoardocicognani/Code/fanta-help
git commit -m "$(cat <<'EOF'
Le squadre si appaiano fra annate, e anche a lega chiusa

team_lineage è una tabella e non una colonna su fanta_team proprio per
questo: l'invariante 13 vieta di scrivere su fanta_team in closed, e
l'appaiamento si vuole fare anche dopo l'asta. Provato su tre annate
chiuse, nei due versi — togliendo la guardia dell'antenata il rifiuto
torna a essere UNKNOWN da UNIQUE constraint.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 7: L'import di una sessione non scioglie più niente in silenzio

**File:**
- Modifica: `src/shared/contracts.ts:682-688` (il blocco `replaces` di `snapshotImportPreview`)
- Modifica: `src/shared/errors.ts:512-525` (accanto a `REPLACING_LEAGUE`, dentro `notices`)
- Modifica: `src/main/services/snapshot-io.ts:1-12` (import), `:274-290` (`existing`), `:292-319` (`previewSnapshot`), `:334-469` (`importSnapshot`)
- Modifica: `src/renderer/src/features/leagues/ImportSession.tsx:116-124`
- Test: `src/shared/snapshot.test.ts` — **non si tocca**, e deve restare verde riga per riga: è il valore d'oro dell'impronta, e questo task non deve muoverlo
- Harness usa-e-getta: `<scratchpad>/h-import.ts`, copiato da `.claude/skills/prova-servizio/harness.ts`

**Interfacce:**
- Consuma: `leagueSeries` e `teamLineage` da `src/main/db/schema.ts` (Task 2); `league.seriesId: integer | null`; `canCarryFrom(team, ancestor): CarryCheck` da `@shared/domain` (Task 3), con `team`/`ancestor` di forma `{ leagueId: number; seriesId: number | null; seasonId: string }`; il codice `SEASON_TAKEN_IN_SERIES: (p: { seasonId: string; name: string })` e `SERIES_MISSING: ()` da `src/shared/errors.ts` (Task 5)
- Produce: due campi nuovi dentro `snapshotImportPreview.replaces` — `pairings: number` e `pairingsBroken: number`, quindi `Output<'snapshot.preview'>['replaces']` cresce di due interi; il notice `notices.PAIRINGS_AT_RISK({ total, broken }): string`; e in `src/main/services/snapshot-io.ts` i simboli interni `Thread`, `Rebuilt`, `threadsTouching`, `threadHolds`, `threadCount`, `seriesConflict`, più `existing` che ora torna anche `seriesId` e `threads`. Nessun canale IPC nuovo: il conteggio dei 52 di `docs/03-architettura.md:275` non si muove per questo task
- **Non** produce: nessuna modifica a `src/shared/snapshot.ts`. `snapshotLeague`, `snapshotTeam`, `snapshotPurchase`, `canonicalize` e `hashOf` restano identici, e l'ultimo passo lo dimostra invece di dichiararlo

---

- [ ] **Passo 1: i due conteggi entrano nel contratto dell'anteprima**

In `src/shared/contracts.ts`, dentro `snapshotImportPreview`, sostituisci il blocco `replaces`:

```ts
  /**
   * La lega che questo file sostituirebbe, quando una con lo stesso uuid è già
   * qui. `versions` sono le cristallizzazioni locali che se ne andrebbero con
   * lei: il file ne porta una sola, ed è l'unica cosa che l'import non può
   * restituire.
   */
  replaces: z
    .object({
      name: z.string(),
      purchases: z.number().int(),
      versions: z.number().int(),
      /**
       * Gli appaiamenti fra squadre che toccano questa annata — quelli che
       * arrivano dalle annate prima e quelli che partono verso le annate dopo —
       * e quanti di quelli la sostituzione non riesce a ricucire.
       *
       * Sono l'unica cosa che l'import toglie **fuori** dalla lega sostituita:
       * l'altra estremità del filo sta in una squadra di un'altra annata, che
       * il file non nomina e che l'import non tocca. `importSnapshot` cancella
       * la riga `league` e la ricrea, e `team_lineage` cascata da tutti e due i
       * lati: senza questi due numeri l'anteprima direbbe cosa se ne va dalla
       * lega sostituita e tacerebbe su cosa se ne va dalle altre.
       *
       * `pairings` è il totale toccato, `pairingsBroken` quanti se ne vanno per
       * sempre. Il caso normale è `pairingsBroken === 0`: le squadre tornano
       * con lo stesso uuid e i fili si ricuciono.
       */
      pairings: z.number().int(),
      pairingsBroken: z.number().int(),
    })
    .nullable(),
```

- [ ] **Passo 2: la frase che li nomina, in `errors.ts` e solo lì**

In `src/shared/errors.ts`, dentro `export const notices`, subito **dopo** `REPLACING_LEAGUE`, aggiungi:

```ts
  /**
   * Gli appaiamenti che la sostituzione tocca, spec della fase 9 §6.
   *
   * Tre rami e non due: «restano tutti» è un'informazione e non un silenzio.
   * Chi sostituisce un'annata dentro una lega pluriennale vuole sapere che i
   * fili verso le altre annate non se ne vanno — e se il ramo non ci fosse,
   * l'assenza di frase sarebbe indistinguibile dall'assenza di appaiamenti.
   *
   * **Nessun articolo davanti a una cifra.** «Gli 3 appaiamenti» è sbagliato e
   * «i 8 appaiamenti» pure: l'articolo concorda con come si *pronuncia* il
   * numero — tre, otto, undici — e nessuna tabella di parole lo risolve. Il
   * rimedio è quello che il CLAUDE.md prescrive per «i attaccanti»: spostare
   * l'articolo dove concorda da sé. Qui la cifra sta dopo il verbo, o dentro
   * «tutti e N gli appaiamenti», dove l'articolo tocca il sostantivo.
   *
   * Il verbo concorda a sua volta: «si scioglie» a uno, «si sciolgono» sopra.
   * È la metà che questa casa dimentica — il ramo singolare esiste per il
   * sostantivo e la concordanza è scritta accanto.
   *
   * Nessun ramo per lo zero: chi la chiama non la stampa quando non c'è nessun
   * filo, e un ramo che nessun dato raggiunge è una riga che finge di esserci.
   */
  PAIRINGS_AT_RISK: (p: { total: number; broken: number }) =>
    p.broken === 0
      ? p.total === 1
        ? 'L’appaiamento con un’altra annata resta.'
        : `Restano tutti e ${p.total} gli appaiamenti con le altre annate.`
      : p.broken === p.total
        ? p.total === 1
          ? 'Si scioglie l’appaiamento con un’altra annata: rifallo dopo l’import.'
          : `Si sciolgono tutti e ${p.total} gli appaiamenti con le altre annate: rifalli dopo l’import.`
        : p.broken === 1
          ? `Si scioglie 1 appaiamento su ${p.total}: rifallo dopo l’import.`
          : `Si sciolgono ${p.broken} appaiamenti su ${p.total}: rifalli dopo l’import.`,
```

Non aggiungere un aiutante `pairings(n)` accanto a `teams`/`versions`: nessuno di questi sei rami lo userebbe, e un token dichiarato e mai usato è indistinguibile da uno rotto.

- [ ] **Passo 3: i fili si sanno leggere, e si sa se reggono**

In `src/main/services/snapshot-io.ts` sostituisci le prime due righe di import e la riga dello schema:

```ts
import { readFile, writeFile } from 'node:fs/promises'
import { and, eq, inArray, ne, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import type { Input, Output } from '@shared/contracts'
import { canCarryFrom, type ClassicRole } from '@shared/domain'
import { appError, DomainError, raise } from '@shared/errors'
```

e la riga 12:

```ts
import {
  fantaTeam,
  league,
  leagueSeries,
  leagueSlot,
  leagueSnapshot,
  player,
  purchase,
  season,
  teamLineage,
} from '../db/schema'
```

Poi, **sopra** `function existing(...)`, inserisci il blocco nuovo:

```ts
/* ------------------------------------------------------- i fili fra annate */

/**
 * Un filo di appaiamento visto dalle due estremità, con l'annata di ciascuna.
 *
 * Per **uuid** e non per id, ed è tutto il punto: `importSnapshot` cancella la
 * riga `league` e la ricrea, quindi le squadre della lega sostituita prendono
 * id nuovi. `fanta_team.uuid` è uno dei quattro campi che lo snapshot porta
 * (`snapshotTeam` in `shared/snapshot.ts`), è stabile fra le due macchine, ed è
 * il solo ponte fra la squadra di prima e quella di dopo.
 *
 * Le due annate viaggiano insieme al filo perché l'invariante 19 le confronta,
 * e rileggerle una per filo sarebbe una query dentro un ciclo per un dato che
 * la join ha già in mano.
 */
type Thread = {
  teamId: number
  teamUuid: string
  teamLeagueId: number
  teamSeriesId: number | null
  teamSeasonId: string
  ancestorId: number
  ancestorUuid: string
  ancestorLeagueId: number
  ancestorSeriesId: number | null
  ancestorSeasonId: string
  createdAt: number
}

// `team_lineage` è una tabella che punta due volte a `fanta_team`, e ognuna
// delle due porta con sé la sua `league`: senza alias la stessa tabella
// comparirebbe quattro volte nella FROM con lo stesso nome.
const heir = alias(fantaTeam, 'heir')
const forebear = alias(fantaTeam, 'forebear')
const heirLeague = alias(league, 'heir_league')
const forebearLeague = alias(league, 'forebear_league')

/**
 * I fili che toccano le squadre di questa annata, da un lato o dall'altro.
 *
 * Tutti e due i lati, e non solo quelli in entrata: `team_lineage` ha
 * `ON DELETE cascade` su `team_id` **e** su `carried_from_team_id`, quindi
 * cancellare questa lega si porta via anche il filo di un'annata successiva che
 * a una sua squadra ci puntava. È la metà che si dimentica, perché la riga che
 * sparisce non appartiene alla lega che stai sostituendo.
 */
function threadsTouching(db: Pick<Db, 'select'>, leagueId: number): Thread[] {
  return db
    .select({
      teamId: heir.id,
      teamUuid: heir.uuid,
      teamLeagueId: heir.leagueId,
      teamSeriesId: heirLeague.seriesId,
      teamSeasonId: heirLeague.seasonId,
      ancestorId: forebear.id,
      ancestorUuid: forebear.uuid,
      ancestorLeagueId: forebear.leagueId,
      ancestorSeriesId: forebearLeague.seriesId,
      ancestorSeasonId: forebearLeague.seasonId,
      createdAt: teamLineage.createdAt,
    })
    .from(teamLineage)
    .innerJoin(heir, eq(heir.id, teamLineage.teamId))
    .innerJoin(forebear, eq(forebear.id, teamLineage.carriedFromTeamId))
    .innerJoin(heirLeague, eq(heirLeague.id, heir.leagueId))
    .innerJoin(forebearLeague, eq(forebearLeague.id, forebear.leagueId))
    .where(or(eq(heir.leagueId, leagueId), eq(forebear.leagueId, leagueId)))
    .all()
}

/**
 * L'annata sostituita **come sarà dopo l'import**: l'unica cosa che i fili
 * guardano.
 *
 * `leagueId` è il vecchio id nell'anteprima e il nuovo nell'import, e la
 * differenza non cambia nessuna risposta: `canCarryFrom` lo usa solo per
 * confrontare le due estremità **fra loro**, e ciascuna delle due letture è
 * coerente con sé stessa. `oldLeagueId` invece resta quello di prima, perché
 * serve a riconoscere quale estremità del filo sta nella lega che sparisce.
 *
 * `seasonId` viene dal **file**, non dalla riga locale: un file con lo stesso
 * uuid può portare un'altra stagione, ed è proprio il caso in cui un filo
 * legittimo smette di esserlo.
 */
type Rebuilt = {
  leagueId: number
  oldLeagueId: number
  seriesId: number | null
  seasonId: string
  /** Gli uuid delle squadre che il file riporta: chi non c'è, non torna. */
  uuids: Set<string>
}

function rebuilt(
  replaced: { id: number; seriesId: number | null },
  file: SnapshotFile,
  newLeagueId: number,
): Rebuilt {
  return {
    leagueId: newLeagueId,
    oldLeagueId: replaced.id,
    seriesId: replaced.seriesId,
    seasonId: file.league.seasonId,
    uuids: new Set(file.teams.map((t) => t.uuid)),
  }
}

/**
 * Il filo regge la sostituzione?
 *
 * Due modi di non reggere, contati insieme perché a schermo sono la stessa
 * frase. Il primo: l'estremità che sta nella lega sostituita non è fra le
 * squadre del file, quindi dopo l'import quella squadra non esiste più — è il
 * caso della squadra sciolta o rinominata via export. Il secondo: la squadra
 * torna, ma il file porta un'altra stagione per l'annata, e allora l'antenata
 * può non essere più precedente. La seconda regola non è scritta qui: la decide
 * `canCarryFrom` in `domain.ts`, che è l'invariante 19 e ha i suoi test.
 */
function threadHolds(thread: Thread, after: Rebuilt): boolean {
  const side = (
    leagueId: number,
    uuid: string,
    seriesId: number | null,
    seasonId: string,
  ): { leagueId: number; seriesId: number | null; seasonId: string } | null => {
    if (leagueId !== after.oldLeagueId) return { leagueId, seriesId, seasonId }
    if (!after.uuids.has(uuid)) return null
    return { leagueId: after.leagueId, seriesId: after.seriesId, seasonId: after.seasonId }
  }

  const team = side(thread.teamLeagueId, thread.teamUuid, thread.teamSeriesId, thread.teamSeasonId)
  const ancestor = side(
    thread.ancestorLeagueId,
    thread.ancestorUuid,
    thread.ancestorSeriesId,
    thread.ancestorSeasonId,
  )
  if (team === null || ancestor === null) return false
  return canCarryFrom(team, ancestor).ok
}

/**
 * I due numeri che l'anteprima stampa, con la stessa funzione che l'import
 * esegue.
 *
 * Come `inspect` per i giocatori: due conti scritti separatamente sono due
 * conti, e la schermata prometterebbe un numero che l'import poi non rispetta.
 */
function threadCount(
  replaced: { id: number; seriesId: number | null; threads: readonly Thread[] },
  file: SnapshotFile,
  newLeagueId: number,
): { pairings: number; pairingsBroken: number } {
  const after = rebuilt(replaced, file, newLeagueId)
  return {
    pairings: replaced.threads.length,
    pairingsBroken: replaced.threads.filter((t) => !threadHolds(t, after)).length,
  }
}

/**
 * L'annata che il file porta entra in una lega che ha già quella stagione?
 *
 * `idx_series_season` è UNIQUE su `(series_id, season_id)`, e il file può
 * portare una stagione diversa da quella della riga che sostituisce: l'uuid è
 * lo stesso, la stagione no. Non è un caso di scuola per il fatto che l'app non
 * produce file simili — un import esiste per leggere file che non ha scritto
 * lui, ed è la stessa ragione che ha fatto nascere `incoherent` qui sopra.
 *
 * Senza questa guardia il vincolo scatterebbe da **dentro** la transazione,
 * come `UNIQUE constraint failed`, e arriverebbe al renderer come `UNKNOWN` —
 * «Qualcosa non ha funzionato» — dopo che l'anteprima aveva dichiarato il file
 * buono. È la convenzione «Errori» del CLAUDE.md parola per parola: se una
 * tabella ha un UNIQUE, lo schema che la alimenta deve averlo.
 *
 * **Torna il rifiuto, non lo lancia**, e vale per tutti e due i suoi rami.
 * La chiama anche `previewSnapshot`, che di mestiere *mostra* perché un file
 * non entrerebbe e non fallisce mai: un `raise` qui ucciderebbe l'anteprima
 * con un'eccezione proprio nel caso per cui il codice esiste. Il ramo
 * `SERIES_MISSING` è quello stretto — la serie cancellata fra la lettura di
 * `existing` e questa, che `ON DELETE set null` rende impossibile da lasciare
 * scritta ma non da vedere a metà — e lanciarlo dall'anteprima sarebbe l'unico
 * modo che quel caso ha di arrivare al renderer come `UNKNOWN`. Chi scrive
 * — `importSnapshot` — lo rilancia lui come `DomainError`, che è già la sua
 * forma per il rifiuto di `inspect`.
 */
function seriesConflict(
  db: Pick<Db, 'select'>,
  replaced: { id: number; seriesId: number | null },
  file: SnapshotFile,
): ReturnType<typeof appError> | null {
  if (replaced.seriesId === null) return null

  const clash = db
    .select({ id: league.id })
    .from(league)
    .where(
      and(
        eq(league.seriesId, replaced.seriesId),
        eq(league.seasonId, file.league.seasonId),
        ne(league.id, replaced.id),
      ),
    )
    .get()
  if (!clash) return null

  const series = db
    .select({ name: leagueSeries.name })
    .from(leagueSeries)
    .where(eq(leagueSeries.id, replaced.seriesId))
    .get()
  if (!series) return appError('SERIES_MISSING')

  return appError('SEASON_TAKEN_IN_SERIES', {
    seasonId: file.league.seasonId,
    name: series.name,
  })
}
```

Poi sostituisci `existing` per intero:

```ts
/** La lega locale che questo file sostituirebbe, se c'è. */
type Replaced = {
  id: number
  name: string
  seriesId: number | null
  purchases: number
  versions: number
  threads: Thread[]
}

function existing(db: Pick<Db, 'select'>, uuid: string): Replaced | null {
  const row = db
    .select({ id: league.id, name: league.name, seriesId: league.seriesId })
    .from(league)
    .where(eq(league.uuid, uuid))
    .get()
  if (!row) return null

  const purchases = db.select().from(purchase).where(eq(purchase.leagueId, row.id)).all().length
  const versions = db
    .select()
    .from(leagueSnapshot)
    .where(eq(leagueSnapshot.leagueId, row.id))
    .all().length
  return {
    id: row.id,
    name: row.name,
    seriesId: row.seriesId,
    purchases,
    versions,
    threads: threadsTouching(db, row.id),
  }
}
```

- [ ] **Passo 4: l'anteprima li dice**

Sostituisci `previewSnapshot` per intero:

```ts
export async function previewSnapshot(
  input: Input<'snapshot.preview'>,
  ctx: SnapshotIoContext,
): Promise<Output<'snapshot.preview'>> {
  const file = await readSnapshotFile(input.filePath)
  const { missing, refusal } = inspect(file, ctx.db)
  const replaced = existing(ctx.db, file.league.uuid)

  // L'id nuovo qui non esiste — non si sta inserendo niente — e il vecchio dà
  // le stesse risposte: `threadHolds` lo usa solo per confrontare le due
  // estremità fra loro.
  const replaces =
    replaced === null
      ? null
      : {
          name: replaced.name,
          purchases: replaced.purchases,
          versions: replaced.versions,
          ...threadCount(replaced, file, replaced.id),
        }

  return {
    file: input.filePath,
    leagueName: file.league.name,
    seasonId: file.league.seasonId,
    version: file.snapshot.version,
    contentHash: file.snapshot.contentHash,
    createdAt: file.snapshot.createdAt,
    producedBy: file.producedBy.label,
    teams: file.teams.length,
    purchases: file.purchases.length,
    missing: missing.slice(0, NAMES_SHOWN),
    missingTotal: missing.length,
    replaces,
    // I rifiuti di `inspect` per primi: parlano del file, e un file illeggibile
    // rende irrilevante dove finirebbe. `seriesConflict` torna un rifiuto e non
    // lo lancia mai, che è ciò che permette a questa riga di esistere: una
    // anteprima risponde, anche quando la risposta è un no.
    refusal: refusal ?? (replaced === null ? null : seriesConflict(ctx.db, replaced, file)),
  }
}
```

- [ ] **Passo 5: l'import li ricuce, dentro la stessa transazione**

Sostituisci il docblock e il corpo di `importSnapshot`:

```ts
/**
 * La sessione entra, intera.
 *
 * La lega atterra **cristallizzata**, con la riga di `league_snapshot` scritta
 * dal file: versione, data e impronta originali. Le due macchine restano
 * d'accordo su cosa sia «la versione 3», che è tutto il motivo per cui
 * l'impronta esiste — e riprendere il lavoro è la riapertura del §4.11, che
 * esiste già. Una lega importata in `review` avrebbe perso proprio quel numero.
 *
 * Il backup viene prima, ed è quello con la rotazione a dieci che usa l'import
 * del listone: sostituire una lega cancella acquisti e versioni locali, e
 * l'unica rete sotto è quella.
 *
 * **La cancellazione tocca più di quello che questo file scrive.** La cascata
 * porta via squadre, acquisti, obiettivi, piani e snapshot — e da quando esiste
 * la lega pluriennale anche il `series_id` dell'annata e ogni riga di
 * `team_lineage` che tocchi una sua squadra, in entrata *o* in uscita, perché
 * `ON DELETE cascade` sta su tutti e due i lati. Quelle due cose il file non le
 * porta: non sono nel formato, e il formato non cambia. Si leggono qui prima
 * della cancellazione, per uuid, e si riscrivono dopo l'inserimento — quelle
 * che ancora reggono. Le altre l'anteprima le ha già contate.
 */
export async function importSnapshot(
  input: Input<'snapshot.import'>,
  ctx: SnapshotIoContext,
): Promise<Output<'snapshot.import'>> {
  const file = await readSnapshotFile(input.filePath)
  const { ids, refusal } = inspect(file, ctx.db)
  if (refusal) throw new DomainError(refusal)

  const backup = await ctx.backup()

  return ctx.db.transaction((tx) => {
    const replaced = existing(tx, file.league.uuid)

    /**
     * Rivalidata qui e non solo nell'anteprima.
     *
     * Fra le due c'è `ctx.backup()`, che è un `await`, e `ipcMain.handle` non
     * serializza le invoke: una guardia separata dalla sua scrittura da
     * un'attesa protegge il passato. È la convenzione «Scrittura» del
     * CLAUDE.md, e qui il passato è una lega che nel frattempo può essere stata
     * attaccata a una serie da un'altra finestra.
     *
     * `seriesConflict` torna il rifiuto perché l'anteprima lo mostra; qui, dove
     * si scrive, va lanciato — è la stessa forma che la riga sopra dà al
     * rifiuto di `inspect`.
     */
    if (replaced) {
      const clash = seriesConflict(tx, replaced, file)
      if (clash) throw new DomainError(clash)
    }

    // Letti **prima** della cancellazione: dopo non esistono più.
    const threads = replaced ? replaced.threads : []
    const seriesId = replaced ? replaced.seriesId : null
    const oldLeagueId = replaced ? replaced.id : 0

    if (replaced) tx.delete(league).where(eq(league.id, replaced.id)).run()

    const now = Date.now()
    const leagueId = tx
      .insert(league)
      .values({
        uuid: file.league.uuid,
        name: file.league.name,
        seasonId: file.league.seasonId,
        /**
         * La serie torna dov'era, e nell'INSERT invece che in un UPDATE dopo.
         *
         * Siamo dentro la transazione, quindi le due strade sono la stessa cosa
         * per chiunque guardi da fuori; una scrittura sola però non lascia una
         * riga che per un istante non appartiene a nessuna lega, e non c'è un
         * secondo statement che un domani qualcuno possa spostare fuori.
         *
         * `idx_series_season` non può scattare qui: la riga omonima è stata
         * cancellata in questa stessa transazione, e l'altra annata della
         * stessa serie sulla stessa stagione l'ha già rifiutata
         * `seriesConflict` col proprio codice.
         */
        seriesId,
        mode: file.league.mode,
        auctionFormat: file.league.auctionFormat,
        budget: file.league.budget,
        minBid: file.league.minBid,
        defenseModifier: file.league.defenseModifier ? 1 : 0,
        /**
         * `admin` e non il ruolo del file. `producedBy.role` dice chi ha
         * prodotto *quello snapshot*, che è un fatto di quel file; il ruolo
         * della lega dice cosa può fare questa installazione, ed è un fatto di
         * questa macchina. Importare una sessione prodotta da un partecipante
         * non degrada chi la importa.
         */
        instanceRole: 'admin',
        status: 'closed',
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: league.id })
      .get().id

    for (const role of ['P', 'D', 'C', 'A'] as ClassicRole[]) {
      tx.insert(leagueSlot).values({ leagueId, roleCode: role, slots: file.league.slots[role] }).run()
    }

    const teamIds = new Map<string, number>()
    for (const team of file.teams) {
      const id = tx
        .insert(fantaTeam)
        .values({
          uuid: team.uuid,
          leagueId,
          name: team.name,
          manager: team.manager,
          isMine: 0,
          orderIndex: team.orderIndex,
        })
        .returning({ id: fantaTeam.id })
        .get().id
      teamIds.set(team.uuid, id)
    }

    /**
     * I fili ricuciti, dopo che le squadre hanno ripreso un id.
     *
     * `createdAt` è quello originale e non `now`: l'appaiamento è stato deciso
     * quel giorno, e un import non è una decisione nuova.
     */
    let rewired = 0
    for (const thread of threads) {
      if (!threadHolds(thread, rebuilt({ id: oldLeagueId, seriesId }, file, leagueId))) continue
      const teamId =
        thread.teamLeagueId === oldLeagueId ? teamIds.get(thread.teamUuid) : thread.teamId
      const carriedFromTeamId =
        thread.ancestorLeagueId === oldLeagueId
          ? teamIds.get(thread.ancestorUuid)
          : thread.ancestorId
      // Nessuno dei due può mancare: `threadHolds` ha già preteso che l'uuid
      // dell'estremità sostituita sia fra le squadre del file, e ogni squadra
      // del file è appena stata inserita qui sopra.
      if (teamId === undefined || carriedFromTeamId === undefined) raise('SNAPSHOT_INVALID')
      tx.insert(teamLineage).values({ teamId, carriedFromTeamId, createdAt: thread.createdAt }).run()
      rewired += 1
    }

    let sequence = 0
    for (const bought of file.purchases) {
      const teamId = teamIds.get(bought.teamUuid)
      const playerId = ids.get(bought.playerIdentityKey)
      // Nessuno dei due può mancare: `inspect` ha già rifiutato per i giocatori,
      // e una squadra che il file nomina senza elencarla renderebbe il file
      // incoerente con sé stesso.
      if (teamId === undefined || playerId === undefined) raise('SNAPSHOT_INVALID')
      sequence += 1
      tx.insert(purchase)
        .values({
          uuid: bought.uuid,
          leagueId,
          fantaTeamId: teamId,
          playerId,
          price: bought.price,
          slotRole: bought.slotRole,
          sequence,
          createdAt: now,
          updatedAt: now,
        })
        .run()
    }

    tx.insert(leagueSnapshot)
      .values({
        // L'uuid dello snapshot viaggia col file, come quelli delle squadre e
        // degli acquisti: è l'identità che le due macchine condividono, ed è
        // ciò che rende «la versione 3» la stessa cosa di qua e di là.
        // `league_snapshot.uuid` è UNIQUE su tutto il database e non collide,
        // perché la lega omonima viene cancellata in questa stessa transazione.
        uuid: file.snapshot.uuid,
        leagueId,
        version: file.snapshot.version,
        content: JSON.stringify(file),
        contentHash: file.snapshot.contentHash,
        producedBy: file.producedBy.label ?? file.producedBy.instanceUuid,
        producedRole: file.producedBy.role,
        note: null,
        createdAt: file.snapshot.createdAt,
      })
      .run()

    log(
      tx,
      leagueId,
      'review',
      'snapshot.import',
      {
        version: file.snapshot.version,
        contentHash: file.snapshot.contentHash,
        purchases: file.purchases.length,
        replaced: replaced !== null,
        // Nel registro e non nel report: il renderer naviga via subito dopo, e
        // «quanti appaiamenti ha sciolto quell'import di settembre» è una
        // domanda che si fa mesi dopo, guardando la cronologia.
        pairings: rewired,
        pairingsBroken: threads.length - rewired,
      },
      // L'istanza che sta importando, non un uuid fabbricato qui: su un progetto
      // che esiste per spostare sessioni fra due macchine, «quale macchina ha
      // importato questa sessione» è la domanda che il registro deve saper
      // ripetere, e un uuid nuovo a ogni import non corrisponde a nessuna riga
      // di `app_instance`.
      ctx.instanceUuid,
    )

    return {
      leagueId,
      leagueName: file.league.name,
      version: file.snapshot.version,
      teams: file.teams.length,
      purchases: file.purchases.length,
      replaced: replaced !== null,
      backup,
    }
  })
}
```

- [ ] **Passo 6: l'anteprima a schermo lo dice**

In `src/renderer/src/features/leagues/ImportSession.tsx`, subito dopo il blocco `{preview.replaces !== null && (…REPLACING_LEAGUE…)}`, aggiungi:

```tsx
          {preview.replaces !== null && preview.replaces.pairings > 0 && (
            /**
             * La seconda cosa che se ne va, e sta **fuori** dalla lega
             * sostituita: il filo parte da una squadra di un'altra annata, che
             * il file non nomina e che l'import non tocca. È l'unica riga di
             * questa anteprima che parli di qualcosa che nel file non c'è.
             *
             * `pt-1` e non `pt-3`: è la continuazione della frase sopra, non un
             * fatto nuovo. E il colore cambia solo quando qualcosa si scioglie
             * davvero — `text-fg` sta un gradino sopra il muted della riga
             * precedente, e non è `text-blocking` perché non blocca niente: il
             * bottone resta acceso, il gesto è legittimo, e la persona deve
             * solo sapere cosa dovrà rifare.
             */
            <p
              className={
                preview.replaces.pairingsBroken > 0
                  ? 'pt-1 text-base text-fg'
                  : 'pt-1 text-base text-fg-muted'
              }
            >
              {notices.PAIRINGS_AT_RISK({
                total: preview.replaces.pairings,
                broken: preview.replaces.pairingsBroken,
              })}
            </p>
          )}
```

- [ ] **Passo 7: l'impronta non si è mossa, e lo si dimostra**

```bash
cd /home/edoardocicognani/Code/fanta-help
npm run typecheck
npm test
git diff --stat -- src/shared/snapshot.ts
npm test -- src/shared/snapshot.test.ts
```

`git diff --stat` su `src/shared/snapshot.ts` deve stampare **niente**: il formato non cambia, quindi `snapshotLeague`, `snapshotTeam`, `canonicalize` e `hashOf` non sono stati toccati. Il valore d'oro — il test «ha esattamente questa forma» — deve passare, e `npm test` deve mostrare lo **stesso totale** di prima del task: un file di test che non compila mostra *meno* test, non test che falliscono. Annota il totale prima di cominciare e confrontalo.

- [ ] **Passo 8: `/prova-servizio`, nei due versi**

Copia il modello e scrivi in fondo le prove. `previewSnapshot` legge da `ctx` solo `db`; `importSnapshot` legge `db`, `backup()` e `instanceUuid` — gli altri tre campi restano `undefined` e non vengono toccati, ma vanno passati lo stesso perché il tipo li richiede. Entrambi leggono il file **da disco**, quindi va scritto davvero.

```bash
cd /home/edoardocicognani/Code/fanta-help
cp .claude/skills/prova-servizio/harness.ts "$SCRATCH/h-import.ts"
```

In fondo a `$SCRATCH/h-import.ts`, dopo il blocco delle prove del modello:

```ts
import { writeFileSync } from 'node:fs'
import {
  previewSnapshot,
  importSnapshot,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/snapshot-io'

const ROOT_TMP = '/tmp'

conn
  .prepare("insert into season (id,label,dataset_version,source,has_fbref,imported_at) values ('2027-28','Serie A 2027/28','1','xlsx',0,1)")
  .run()

conn
  .prepare("insert into league_series (id,uuid,name,created_at,updated_at) values (1,'ser-1','Fanta fotta',1,1)")
  .run()

// Tre annate della stessa lega. Quella di mezzo e' la sostituita.
for (const [id, uuid, season] of [
  [1, 'lega-2025', '2025-26'],
  [2, 'lega-2026', '2026-27'],
  [3, 'lega-2027', '2027-28'],
] as [number, string, string][]) {
  conn
    .prepare(
      'insert into league (id,uuid,name,season_id,mode,auction_format,budget,min_bid,' +
        "defense_modifier,instance_role,status,created_at,updated_at,series_id)" +
        " values (?,?,?,?,'classic','call',500,1,0,'admin','closed',1,1,1)",
    )
    .run(id, uuid, `Fanta fotta ${season}`, season)
}

for (const [id, uuid, leagueId, name, order] of [
  [1, 'sq-25-a', 1, 'Real Fanta', 0],
  [2, 'sq-25-b', 1, 'Bomber Team', 1],
  [3, 'sq-26-a', 2, 'Real Fanta', 0],
  [4, 'sq-26-b', 2, 'Bomber Team', 1],
  [5, 'sq-27-a', 3, 'Real Fanta', 0],
] as [number, string, number, string, number][]) {
  conn
    .prepare('insert into fanta_team (id,uuid,league_id,name,manager,is_mine,order_index) values (?,?,?,?,null,0,?)')
    .run(id, uuid, leagueId, name, order)
}

// Un filo in ENTRATA nell'annata sostituita (25 -> 26) e uno in USCITA (26 -> 27).
// Il secondo e' la meta' che si dimentica: la riga appartiene all'annata 2027-28.
conn.prepare('insert into team_lineage (team_id,carried_from_team_id,created_at) values (3,1,111)').run()
conn.prepare('insert into team_lineage (team_id,carried_from_team_id,created_at) values (5,4,222)').run()

const BASTONI = player('2026-27', 1, 'Bastoni', 'D')

function fileFor(teams: { uuid: string; name: string; orderIndex: number }[], seasonId: string) {
  return {
    format: 'fanta-help/league-snapshot',
    formatVersion: 1,
    producedBy: { instanceUuid: 'altra-macchina', label: 'Portatile', role: 'admin' },
    snapshot: { uuid: 'snap-1', version: 3, createdAt: 1725100000, contentHash: 'sha256:xyz' },
    league: {
      uuid: 'lega-2026',
      name: 'Fanta fotta 2026-27',
      seasonId,
      mode: 'classic',
      auctionFormat: 'call',
      budget: 500,
      minBid: 1,
      defenseModifier: false,
      slots: { P: 3, D: 8, C: 8, A: 6 },
    },
    teams: teams.map((t) => ({ ...t, manager: null })),
    purchases: [
      {
        uuid: 'acq-1',
        teamUuid: 'sq-26-a',
        playerIdentityKey: `fc-${BASTONI}`,
        playerName: 'Bastoni',
        playerTeam: 'Inter',
        price: 31,
        slotRole: 'D',
      },
    ],
  }
}

const TUTTE = [
  { uuid: 'sq-26-a', name: 'Real Fanta', orderIndex: 0 },
  { uuid: 'sq-26-b', name: 'Bomber Team', orderIndex: 1 },
]
const SENZA_B = [{ uuid: 'sq-26-a', name: 'Real Fanta', orderIndex: 0 }]

const intero = `${ROOT_TMP}/snap-intero.json`
const monco = `${ROOT_TMP}/snap-monco.json`
const stagioneOccupata = `${ROOT_TMP}/snap-2025.json`
writeFileSync(intero, JSON.stringify(fileFor(TUTTE, '2026-27')))
writeFileSync(monco, JSON.stringify(fileFor(SENZA_B, '2026-27')))
writeFileSync(stagioneOccupata, JSON.stringify(fileFor(TUTTE, '2025-26')))

const ctx: any = {
  db,
  instanceUuid: ME,
  backup: async () => '/tmp/finto-backup.db',
  chooseSaveTo: async () => null,
  chooseSnapshot: async () => null,
  writeGrid: async () => {},
}

async function provaAsync(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    const out = await fn()
    console.log(`OK   ${label}  ${JSON.stringify(out)}`)
  } catch (e: any) {
    console.log(`RIF  ${label} -> ${e?.appError?.code ?? e?.constructor?.name} :: ${e?.message}`)
  }
}

const stato = () => ({
  seriesId: conn.prepare("select series_id as s from league where uuid='lega-2026'").get(),
  fili: conn.prepare('select team_id, carried_from_team_id, created_at from team_lineage order by team_id').all(),
})

void (async () => {
  // --- il verso che deve reggere ---
  await provaAsync('anteprima, file intero: 2 fili, 0 sciolti', async () => {
    const p = await previewSnapshot({ filePath: intero }, ctx)
    return p.replaces
  })
  await provaAsync("anteprima, file monco: 2 fili, 1 sciolto", async () => {
    const p = await previewSnapshot({ filePath: monco }, ctx)
    return p.replaces
  })
  await provaAsync('anteprima, stagione gia presa nella lega: rifiuto col SUO codice', async () => {
    const p = await previewSnapshot({ filePath: stagioneOccupata }, ctx)
    return p.refusal
  })

  console.log('prima:', JSON.stringify(stato()))
  await provaAsync('import del file intero', () => importSnapshot({ filePath: intero }, ctx))
  console.log('dopo:', JSON.stringify(stato()))

  // --- il verso che deve sciogliere, e contarlo ---
  await provaAsync('import del file monco', () => importSnapshot({ filePath: monco }, ctx))
  console.log('dopo il monco:', JSON.stringify(stato()))

  await provaAsync('import con la stagione gia presa', () =>
    importSnapshot({ filePath: stagioneOccupata }, ctx),
  )
  console.log('dopo il rifiuto:', JSON.stringify(stato()))
})()
```

```bash
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-import.ts"
```

Cosa deve stampare, e cosa dimostra:

1. `anteprima, file intero` → `{"name":"Fanta fotta 2026-27","purchases":0,"versions":0,"pairings":2,"pairingsBroken":0}`. Due, non uno: se stampa `1` la query guarda un lato solo di `team_lineage`.
2. `anteprima, file monco` → `pairings: 2, pairingsBroken: 1`. Il filo sciolto è quello in **uscita** (`sq-27-a` ← `sq-26-b`), cioè una riga che appartiene a un'altra annata.
3. `anteprima, stagione gia presa` → riga `OK`, non `RIF`: l'anteprima **risponde** col rifiuto dentro, `refusal.code === 'SEASON_TAKEN_IN_SERIES'`, e non lancia. Se qui compare `RIF`, `seriesConflict` sta lanciando e l'anteprima muore invece di spiegare. Leggi il messaggio: deve nominare `2025-26` e `Fanta fotta`.
4. Dopo l'import intero: `series_id` torna `1` e `team_lineage` ha ancora **due** righe, con `created_at` `111` e `222` — non la data di oggi — e con `team_id` **nuovi**, perché le squadre sono state ricreate.
5. Dopo l'import monco: **una** riga sola, e `series_id` ancora `1`.
6. L'import con la stagione già presa deve stampare `RIF … SEASON_TAKEN_IN_SERIES` — qui sì, perché è chi scrive a lanciare — e lo stato subito dopo deve essere **identico** a quello di prima: la transazione è tornata indietro.

**Poi eseguilo nel verso rotto**, che è il numero che vale: un harness eseguito in un verso solo stampa i numeri giusti anche col codice che non protegge niente.

```bash
git stash push -- src/main/services/snapshot-io.ts
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-import.ts"
git stash pop
```

Con il file di prima l'harness deve mostrare `series_id` a **null** e `team_lineage` a **zero righe** dopo l'import, e nessun campo `pairings` nell'anteprima. Se le due esecuzioni stampano la stessa cosa, la prova non prova niente: guarda perché.

- [ ] **Passo 9: il commit, in due comandi separati**

```bash
cd /home/edoardocicognani/Code/fanta-help
git add src/shared/contracts.ts src/shared/errors.ts src/main/services/snapshot-io.ts src/renderer/src/features/leagues/ImportSession.tsx
```

```bash
cd /home/edoardocicognani/Code/fanta-help && git commit -m "$(cat <<'EOF'
L'import di una sessione scioglieva la lega e gli appaiamenti in silenzio

importSnapshot cancella la riga league e la ricrea. Con la fase 9 quella
cascata si porta via anche league.series_id e ogni riga di team_lineage che
tocchi una squadra della lega sostituita — da tutti e due i lati, perche' l'ON
DELETE cascade sta sia su team_id sia su carried_from_team_id. Il filo in
uscita e' la meta' che si dimentica: la riga che sparisce appartiene a
un'altra annata, non a quella che stai sostituendo.

Ora dentro la stessa transazione: i fili si leggono prima della cancellazione
per uuid — fanta_team.uuid e' stabile ed e' uno dei quattro campi che lo
snapshot porta — e dopo l'inserimento si riscrive series_id e si ricuciono
quelli le cui due estremita' esistono ancora. Un filo non regge in due modi, e
si contano insieme perche' a schermo sono la stessa frase: la squadra non e'
piu' nel file, oppure il file porta un'altra stagione per l'annata e
canCarryFrom nega. L'anteprima li nomina, e sa contare fino a uno.

Con la stagione diversa si armava anche idx_series_season, che avrebbe
risposto UNIQUE constraint failed da dentro la transazione, cioe' UNKNOWN al
renderer dopo che l'anteprima aveva detto di si'. Rifiutato prima, con
SEASON_TAKEN_IN_SERIES, e rivalidato dentro la transazione perche' fra le due
letture c'e' il backup, che e' un await. La guardia torna il rifiuto e non lo
lancia: la chiama anche l'anteprima, che mostra i no invece di morirci.

Il formato dello snapshot non si muove: src/shared/snapshot.ts non e' toccato
e il valore d'oro di snapshot.test.ts passa identico. Provato con
/prova-servizio nei due versi, su tre annate con un filo in entrata e uno in
uscita: col codice di prima series_id finiva a null e team_lineage a zero
righe.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 8: La Home raggruppata, i gesti che disfano, e il selettore che dice l'annata

**File:**
- Modifica: `src/shared/errors.ts:91-93` (accanto a `teams()`)
- Modifica: `src/shared/domain.ts` (in fondo)
- Modifica: `src/renderer/src/features/leagues/Home.tsx` (intero)
- Crea: `src/renderer/src/features/leagues/SeriesActions.tsx`
- Modifica: `src/renderer/src/components/AppShell.tsx:117-122`
- Modifica: `docs/02-flussi-e-schermate.md:147-151` (§4.2) e `:474-488` (§8)
- Test: `src/shared/domain.test.ts`

**Interfacce:**
- Consuma: `call('series.list')` → `LeagueSeries[]` con `LeagueSeries = { id: number; uuid: string; name: string; annate: SeriesAnnata[]; updatedAt: number }` e `SeriesAnnata = { leagueId: number; seasonId: string; seasonLabel: string; status: LeagueStatus; teamCount: number }` (Task 3/5) · `call('league.list')` → `LeagueSummary[]`, già ordinata per ultimo tocco discendente · `call('league.get', { id })` → `LeagueDetail | null`, le cui righe `teams` portano `carriedFromTeamId: number | null` dal Task 6 · i quattro canali dei gesti `series.detach`, `series.attach`, `series.rename`, `series.delete` e le due conferme `notices.DETACH_ANNATA` / `notices.DELETE_SERIES` (Task 5) · `teams(n)` da `@shared/errors`
- Produce: `groupHome(leagues, series): HomeGroup[]` e `type HomeGroup` in `src/shared/domain.ts`, usati dai confronti dei task successivi per sapere quali annate stanno nella stessa lega senza rifare il raggruppamento nel renderer · `dissolvedPairings(annate, touching): number` in `src/shared/domain.ts`, il conteggio che le due conferme mettono nella frase
- Produce: **`leagueYears(n)` in `src/shared/errors.ts` è l'unico aiutante che conta le annate.** Il Task 12 lo consuma, non ne aggiunge un secondo chiamato `annate(n)`: il corpo sarebbe identico, e un identificatore italiano accanto a `credits`, `teams`, `purchases` e `versions` romperebbe la convenzione della lingua per un sinonimo. Chi apre il Task 12 sostituisce `annate(` con `leagueYears(` e importa da `@shared/errors` come già fa.
- Produce: **`docs/02` §4.2 resta con questo testo esatto**, che il Task 14 riscrive di nuovo e deve quindi trovare così — quattro paragrafi più lo stato vuoto: `Elenco delle leghe come righe, non card. …se l'asta è in corso.` · `**Raggruppato per lega.** …nessuna riga che lo ricordi.` · `**Una riga porta dove c'è qualcosa da leggere.** …ogni annata chiusa si apriva già.` · `Stato vuoto: "Nessuna lega. …" e il bottone.` Il Task 14 sostituisce l'intera sezione `### 4.2 Home` e non un frammento, quindi la sostituzione regge; se ancora la lega a un `assert` su un frammento, l'ancora è la prima riga, che questo task non tocca.
- Produce: **due righe nuove nella tabella del §8**, inserite subito dopo `| Cronologia | "Nessuna operazione ancora." |` — `| Lega senza annate | "Nessuna annata. Dal menu di un'annata, scegli «Metti in una lega»." |` e `| Lega con una sola annata | "Il confronto comincia dalla seconda annata — la apre «Continua l'anno prossimo»." |` — più un paragrafo di nota davanti a `Una sola eccezione, ed è deliberata: lo **storico assente**`. Le tre righe che il Task 14 aggiunge (Appaiamento, Confronto, Confronto senza cristallizzate) usano la **stessa ancora** `Cronologia` e finiscono sopra queste due: nessun conflitto, e l'ordine della tabella non è significativo.

---

- [ ] **Passo 1: il conteggio delle annate, in `errors.ts` accanto agli altri**

Va qui e non nel componente per la ragione che il `CLAUDE.md` dà per `credits`/`teams`/`versions`: è la famiglia di frasi già uscita sbagliata tre volte, e un ramo scritto in linea nel primo lettore è indistinguibile dagli altri finché non lo si legge a schermo.

Lo zero è raggiungibile, ma **non** dal distacco: `detachFromSeries` chiama `dropIfEmpty`, che cancella il contenitore rimasto senza annate — è la metà nulla di `series.detach`, che il Task 5 documenta così. Resta vivo per l'altra strada, `series.create` senza `adopt`, che il contratto tiene apposta («and that one stays: it was asked for»). Il Passo 9 lo raggiunge da lì.

In `src/shared/errors.ts`, subito dopo `teams()` (riga 93):

```ts
/**
 * «nessuna annata» / «1 annata» / «N annate».
 *
 * L'identificatore è in inglese come vuole la convenzione, e non può chiamarsi
 * `seasons`: in quest'app «stagione» è il listone (`season`, `2026-27`), mentre
 * a schermo un anno di lega si chiama **annata** — la divergenza è quella del §8
 * della spec, deliberata.
 *
 * Lo zero non è difensivo, ma non arriva da dove sembra: `series.detach` non
 * lascia mai un contenitore vuoto, perché `dropIfEmpty` se lo porta via. Arriva
 * da `series.create` senza `adopt`, che fa un contenitore vuoto perché
 * qualcuno l'ha chiesto. L'uno è il caso normale il giorno che si comincia —
 * «1 annate» sarebbe la prima cosa che si legge aprendo l'app.
 */
export function leagueYears(n: number): string {
  return n === 0 ? 'nessuna annata' : n === 1 ? '1 annata' : `${n} annate`
}
```

- [ ] **Passo 2: `groupHome` e `dissolvedPairings` in `domain.ts`**

Il raggruppamento è aritmetica su due elenchi: nessun database, nessun DOM. Sta in `domain.ts` perché è la metà che si può provare, e perché i confronti dei task successivi hanno la stessa domanda («quali annate stanno insieme, in che ordine»).

Il conteggio dei fili gli sta accanto per lo stesso motivo e per uno in più: finisce dentro una frase che deve saper contare fino a uno e a zero, e un numero sbagliato lì è una conferma che mente su cosa sta per cancellare.

In fondo a `src/shared/domain.ts`:

```ts
/* ------------------------------------------------------------ home groups */

/**
 * Una riga della Home: o una lega fuori serie, o una lega con le sue annate.
 *
 * `leagueIds` è dentro il gruppo e non un elenco di oggetti perché la Home ha
 * già `league.list` in mano: duplicare qui le colonne di una lega vorrebbe dire
 * due copie della stessa riga che possono divergere fra una query e l'altra.
 */
export type HomeGroup =
  | { kind: 'league'; leagueId: number }
  | { kind: 'series'; seriesId: number; name: string; leagueIds: number[] }

/**
 * L'elenco della Home, raggruppato per lega.
 *
 * Quattro regole, e ognuna è una scelta:
 *
 * 1. **Una lega senza serie resta una riga singola**, alla posizione che
 *    `league.list` le dà — cioè l'ordine per ultimo tocco. È la promessa del §6
 *    della spec: «identica a oggi».
 * 2. **Un gruppo compare alla posizione della sua annata più recentemente
 *    toccata**, cioè il minimo indice delle sue annate. Così la lega su cui si
 *    sta lavorando resta in cima come ci restava la sua unica annata prima di
 *    questa fase.
 * 3. **Un gruppo senza annate compare per primo**, prima di ogni riga. Non è
 *    estetica: è l'unico stato in cui l'utente ha qualcosa da fare e nessuna
 *    riga che glielo ricordi, e in fondo all'elenco lo vedrebbe soltanto
 *    scorrendo. Gli `at` negativi sono distinti fra loro, quindi conservano
 *    l'ordine di `series.list`.
 * 4. **Dentro un gruppo le annate vanno dalla più recente alla più vecchia**,
 *    ordinate sul `seasonId`. Il confronto fra stringhe basta e non è un caso
 *    fortunato: la forma è fissata a `\d{4}-\d{2}` da `league.create`, quindi
 *    '2027-28' > '2026-27' lessicograficamente per ogni coppia che l'app può
 *    scrivere.
 *
 * Un'annata che nomina una lega assente da `leagues` viene **scartata e il
 * gruppo sopravvive**: le due query si aggiornano in due momenti, e per un
 * fotogramma dopo un `league.delete` la serie cita ancora l'annata sparita.
 * Buttare il gruppo intero farebbe lampeggiare via una lega che esiste.
 */
export function groupHome(
  leagues: readonly { id: number }[],
  series: readonly {
    id: number
    name: string
    annate: readonly { leagueId: number; seasonId: string }[]
  }[],
): HomeGroup[] {
  const position = new Map<number, number>()
  leagues.forEach((l, i) => position.set(l.id, i))

  const placed: { at: number; group: HomeGroup }[] = []
  const grouped = new Set<number>()

  series.forEach((s, i) => {
    const annate = s.annate
      .filter((a) => position.has(a.leagueId))
      .slice()
      .sort((a, b) => (a.seasonId < b.seasonId ? 1 : a.seasonId > b.seasonId ? -1 : 0))

    for (const a of annate) grouped.add(a.leagueId)

    placed.push({
      at:
        annate.length === 0
          ? i - series.length // sempre negativo, quindi prima di ogni indice di `leagues`
          : Math.min(...annate.map((a) => position.get(a.leagueId)!)),
      group: {
        kind: 'series',
        seriesId: s.id,
        name: s.name,
        leagueIds: annate.map((a) => a.leagueId),
      },
    })
  })

  for (const l of leagues) {
    if (grouped.has(l.id)) continue
    placed.push({ at: position.get(l.id)!, group: { kind: 'league', leagueId: l.id } })
  }

  return placed.sort((a, b) => a.at - b.at).map((p) => p.group)
}

/**
 * Quanti fili si sciolgono togliendo un'annata dalla sua lega — o cancellando
 * la lega intera, che è lo stesso conto senza restrizione.
 *
 * `touching` è l'annata che se ne va, oppure `null` per «tutta la lega». Un
 * filo è una riga di `team_lineage`, cioè **una squadra con un'antenata**, e la
 * cancellazione avviene per `team_id`, che ne è la chiave primaria: quindi
 * contare le squadre con `carriedFromTeamId` diverso da null conta esattamente
 * le righe che spariranno, senza doppioni da scartare.
 *
 * Un filo tocca un'annata da due lati, e **quello in entrata è la metà che si
 * dimentica**: la squadra del 2026-27 che discende da una del 2025-26 sparisce
 * anche togliendo il 2025-26, dove non è scritta. È la stessa coppia di lati
 * che `lineageOf` interroga con un `or`, e un conteggio che ne guardasse uno
 * solo direbbe «non c'è niente da sciogliere» su una lega piena di fili.
 *
 * L'aritmetica è qui e non nel componente perché finisce dentro
 * `DETACH_ANNATA` e `DELETE_SERIES`, che cambiano frase a zero e a uno: un
 * numero sbagliato lì non è un numero sbagliato, è una conferma che descrive
 * male ciò che sta per cancellare.
 */
export function dissolvedPairings(
  annate: readonly {
    leagueId: number
    teams: readonly { id: number; carriedFromTeamId: number | null }[]
  }[],
  touching: number | null,
): number {
  const inside = new Set<number>()
  if (touching !== null) {
    for (const a of annate) {
      if (a.leagueId !== touching) continue
      for (const t of a.teams) inside.add(t.id)
    }
  }

  let n = 0
  for (const a of annate) {
    for (const t of a.teams) {
      if (t.carriedFromTeamId === null) continue
      // In uscita: la squadra sta nell'annata che se ne va. In entrata: la sua
      // antenata ci sta. `touching === null` è la lega intera, e allora ogni
      // filo se ne va comunque.
      if (touching === null || a.leagueId === touching || inside.has(t.carriedFromTeamId)) n += 1
    }
  }
  return n
}
```

- [ ] **Passo 3: i test, e il fissato preso dal database vero**

`league.series_id` è una colonna sola, quindi una lega sta in al più una serie: i pareggi di `at` fra due gruppi non esistono e non vanno provati. Quello che va provato è ciò che l'utente incontrerà: la lega a due annate, quella a una sola, il contenitore vuoto, e la coppia di query disallineate.

Per `dissolvedPairings` il caso che conta è **il filo in entrata**: contando solo quelli in uscita, togliere l'annata più vecchia direbbe zero, e la conferma prometterebbe che non c'è niente da sciogliere un attimo prima di sciogliere tutto.

I nomi vengono dalle quattro leghe del database di sviluppo (`Fanta fotta`, `Lega degli amici`, `Prova del giro`), non inventati.

In `src/shared/domain.test.ts`, aggiungi `groupHome`, `dissolvedPairings` e `type HomeGroup` all'import da `./domain` e in fondo al file:

```ts
describe('groupHome', () => {
  // `league.list` ordina per ultimo tocco: qui la 3 è la più recente.
  const leagues = [{ id: 3 }, { id: 1 }, { id: 2 }, { id: 4 }]

  it('lascia una lega senza serie dov era, in una riga singola', () => {
    expect(groupHome(leagues, [])).toEqual([
      { kind: 'league', leagueId: 3 },
      { kind: 'league', leagueId: 1 },
      { kind: 'league', leagueId: 2 },
      { kind: 'league', leagueId: 4 },
    ])
  })

  it('mette il gruppo dove sta la sua annata più recentemente toccata', () => {
    const groups = groupHome(leagues, [
      {
        id: 7,
        name: 'Fanta fotta',
        annate: [
          { leagueId: 2, seasonId: '2026-27' },
          { leagueId: 1, seasonId: '2027-28' },
        ],
      },
    ])
    // La 1 è all'indice 1, la 2 all'indice 2: il gruppo prende l'1, quindi
    // scavalca la riga singola della 2 che prima gli stava in mezzo.
    expect(groups).toEqual([
      { kind: 'league', leagueId: 3 },
      { kind: 'series', seriesId: 7, name: 'Fanta fotta', leagueIds: [1, 2] },
      { kind: 'league', leagueId: 4 },
    ])
  })

  it('ordina le annate dalla più recente alla più vecchia, non come arrivano', () => {
    const groups = groupHome([{ id: 1 }, { id: 2 }, { id: 3 }], [
      {
        id: 7,
        name: 'Fanta fotta',
        annate: [
          { leagueId: 1, seasonId: '2025-26' },
          { leagueId: 2, seasonId: '2027-28' },
          { leagueId: 3, seasonId: '2026-27' },
        ],
      },
    ])
    expect(groups).toEqual([
      { kind: 'series', seriesId: 7, name: 'Fanta fotta', leagueIds: [2, 3, 1] },
    ])
  })

  it('mette per primo un contenitore vuoto, e ne conserva l’ordine', () => {
    const groups = groupHome([{ id: 1 }], [
      { id: 7, name: 'Fanta fotta', annate: [] },
      { id: 8, name: 'Lega degli amici', annate: [] },
    ])
    expect(groups).toEqual([
      { kind: 'series', seriesId: 7, name: 'Fanta fotta', leagueIds: [] },
      { kind: 'series', seriesId: 8, name: 'Lega degli amici', leagueIds: [] },
      { kind: 'league', leagueId: 1 },
    ])
  })

  it('scarta l’annata che league.list non ha più e tiene in piedi il gruppo', () => {
    // Il fotogramma dopo un `league.delete`: `series.list` cita ancora la 99.
    const groups = groupHome([{ id: 1 }], [
      {
        id: 7,
        name: 'Prova del giro',
        annate: [
          { leagueId: 99, seasonId: '2027-28' },
          { leagueId: 1, seasonId: '2026-27' },
        ],
      },
    ])
    expect(groups).toEqual([
      { kind: 'series', seriesId: 7, name: 'Prova del giro', leagueIds: [1] },
    ])
  })
})

describe('dissolvedPairings', () => {
  // Due annate: la vecchia (10) con due squadre, la nuova (20) con tre. Due
  // fili la attraversano, la terza squadra del 20 è entrata quest'anno.
  const annate = [
    {
      leagueId: 10,
      teams: [
        { id: 1, carriedFromTeamId: null },
        { id: 2, carriedFromTeamId: null },
      ],
    },
    {
      leagueId: 20,
      teams: [
        { id: 3, carriedFromTeamId: 1 },
        { id: 4, carriedFromTeamId: 2 },
        { id: 5, carriedFromTeamId: null },
      ],
    },
  ]

  it('conta tutti i fili della lega quando la lega intera se ne va', () => {
    expect(dissolvedPairings(annate, null)).toBe(2)
  })

  it('conta i fili in uscita dall’annata che se ne va', () => {
    expect(dissolvedPairings(annate, 20)).toBe(2)
  })

  it('conta anche i fili in entrata, che nell’annata vecchia non sono scritti', () => {
    // La metà che si dimentica: nel 10 nessuna squadra ha un'antenata, e un
    // conteggio dei soli fili in uscita direbbe zero.
    expect(dissolvedPairings(annate, 10)).toBe(2)
  })

  it('conta fino a uno', () => {
    const uno = [annate[0], { leagueId: 20, teams: [{ id: 3, carriedFromTeamId: 1 }] }]
    expect(dissolvedPairings(uno, 10)).toBe(1)
  })

  it('conta fino a zero su una lega dove nessuno ha appaiato niente', () => {
    const nessuno = [annate[0], { leagueId: 20, teams: [{ id: 5, carriedFromTeamId: null }] }]
    expect(dissolvedPairings(nessuno, null)).toBe(0)
    expect(dissolvedPairings(nessuno, 10)).toBe(0)
  })
})

describe('leagueYears', () => {
  it('conta fino a uno e a zero', () => {
    expect(leagueYears(0)).toBe('nessuna annata')
    expect(leagueYears(1)).toBe('1 annata')
    expect(leagueYears(2)).toBe('2 annate')
  })
})
```

Aggiungi `leagueYears` all'import da `./errors` in cima al file (la riga 2 importa già `anomalyMessage, calls`).

```bash
npm test -- src/shared/domain.test.ts
```

Il totale dei test deve **salire**, non i falliti scendere: un file che non compila mostra meno test e sembra verde. Oggi sono 372 in 17 file.

- [ ] **Passo 4: rompere le guardie apposta**

Un verde non dice se il test protegge qualcosa. Il giro lo fa la skill, sulle righe che, sbagliate, danno un elenco o un numero plausibili.

```bash
/muta src/shared/domain.ts
```

Le cinque mutazioni che devono **morire**: invertire il verso del confronto su `seasonId` (l'ordine dentro il gruppo), togliere il `.filter((a) => position.has(a.leagueId))` (l'annata fantasma), cambiare `i - series.length` in `i` (il contenitore vuoto finisce in mezzo), togliere il disgiunto `inside.has(t.carriedFromTeamId)` (i fili in entrata non si contano più), e cambiare `a.leagueId === touching` in `a.leagueId !== touching`.

Se una sopravvive, il test manca — e ancorare l'espressione alla riga del dato, non al simbolo nudo: `position.has` compare una volta sola, `seasonId` no, e `touching` compare cinque volte.

- [ ] **Passo 5: la Home raggruppata**

Sostituisci per intero `src/renderer/src/features/leagues/Home.tsx`:

```tsx
import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { call, IpcError } from '@/lib/ipc'
import { groupHome, type HomeGroup } from '@shared/domain'
import { errorMessages, leagueYears, teams } from '@shared/errors'
import type { LeagueSeries, LeagueSummary } from '@shared/types'
import { FORMAT_LABELS, MODE_LABELS, STATUS_LABELS } from './labels'
import { useImportSession } from './ImportSession'
import { AnnataMenu, SeriesMenu } from './SeriesActions'

/**
 * The home of document 2 §4.2: "elenco delle leghe come righe, non card".
 *
 * Rows because this is the app that replaces a spreadsheet — document 2 §2 —
 * and because six leagues in six cards is a page of decoration around twelve
 * words. The progress bar appears only with an auction under way, which is what
 * §4.2 asks for and also the only moment it means anything: before the first
 * purchase it would be an empty rail on every row.
 *
 * Since the multi-year phase the list is *grouped*: a league that spans years is
 * a header plus one row per year, and a league that does not have a series is
 * still exactly the row it was. The grouping itself is `groupHome` in
 * `domain.ts` — pure, and tested there — so this file only draws what it gets
 * back. Note the vocabulary: on screen the container is the "lega" and the child
 * is the "annata", while in code the child is still a `league` row. That
 * divergence is deliberate, spec §8.
 *
 * The gestures that undo — take an annata out, put one in, rename or delete the
 * league — live in `SeriesActions.tsx`, one file over. They are half of spec §6
 * and they are the reason the empty group has something to say at all.
 *
 * `series.list` failing does not take the page down with it: with no groups the
 * function returns exactly the flat list of before, which is the honest fallback
 * — the leagues are all still there, they are simply not shown as related.
 */

export default function Home(): JSX.Element {
  const leagues = useQuery({ queryKey: ['league.list'], queryFn: () => call('league.list') })
  const series = useQuery({ queryKey: ['series.list'], queryFn: () => call('series.list') })
  const importer = useImportSession()

  const rows = leagues.data ?? []
  const allSeries = series.data ?? []
  const byId = new Map(rows.map((l) => [l.id, l]))
  const seriesById = new Map(allSeries.map((s) => [s.id, s]))
  const groups = groupHome(rows, allSeries)

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-display text-heading font-medium">Leghe</h1>
        <div className="flex items-center gap-3">
          {/* L'import sta qui perché porta una lega: è l'altra metà di «Nuova
              lega», non un'azione dentro una lega che esiste già. Il suo
              pannello no: quello va sotto l'intestazione, fuori dalla riga. */}
          {importer.button}
          <Link
            to="/lega/nuova"
            className="rounded-md bg-surface-raised px-3 py-1.5 text-base text-fg hover:bg-line"
          >
            Nuova lega
          </Link>
        </div>
      </header>

      {importer.panel}

      {leagues.isError && (
        <p className="mt-6 text-base text-blocking">
          {leagues.error instanceof IpcError
            ? leagues.error.message
            : errorMessages.IPC_UNAVAILABLE()}
        </p>
      )}

      {/* Sui gruppi e non su `leagues.data.length`: una lega creata come
          contenitore e ancora senza annate è zero righe di `league.list` e non è
          uno stato vuoto — c'è qualcosa da guardare, ed è proprio la cosa da
          riempire. */}
      {leagues.data && groups.length === 0 && (
        // Document 2 §8, parola per parola.
        <p className="mt-6 text-base text-fg-muted">
          Nessuna lega. Creane una per iniziare a preparare l’asta.
        </p>
      )}

      {groups.length > 0 && (
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {groups.map((group) =>
            group.kind === 'league' ? (
              <Row
                key={`l${group.leagueId}`}
                league={byId.get(group.leagueId)!}
                inSeries={false}
                menu={
                  <AnnataMenu
                    league={byId.get(group.leagueId)!}
                    series={null}
                    others={allSeries}
                  />
                }
              />
            ) : (
              <Series
                key={`s${group.seriesId}`}
                group={group}
                byId={byId}
                series={seriesById.get(group.seriesId)!}
                others={allSeries.filter((s) => s.id !== group.seriesId)}
              />
            ),
          )}
        </ul>
      )}
    </div>
  )
}

/**
 * A league that spans years: its name, how many years, and one row each.
 *
 * A Fragment and not a nested `<ul>`: `divide-y` on the parent draws the rules
 * between direct children, and a nested list would put the years in a box of
 * their own — which is the card §4.2 refuses, drawn with borders instead of
 * shadows.
 *
 * `byId.get(...)!` is safe by construction: `groupHome` only ever returns ids it
 * found in the list it was given. `seriesById.get(...)!` likewise — every group
 * came from a row of `series.list`.
 */
function Series({
  group,
  byId,
  series,
  others,
}: {
  group: Extract<HomeGroup, { kind: 'series' }>
  byId: Map<number, LeagueSummary>
  series: LeagueSeries
  others: readonly LeagueSeries[]
}): JSX.Element {
  const annate = group.leagueIds.map((id) => byId.get(id)!)

  return (
    <>
      <li className="flex flex-wrap items-baseline gap-4 px-2 py-2.5">
        <span className="w-64 truncate font-medium">{group.name}</span>
        {/* `leagueYears()` conta in italiano — «nessuna annata» / «1 annata» —
            quindi il numero non esce mai dalla frase, e la riga sotto non lo
            ripete: dirlo due volte è la balbuzie che si prende leggendola. */}
        <span className="text-base text-fg-muted">{leagueYears(annate.length)}</span>
        {/* Il conteggio passato al menu è quello **reso**, non
            `series.annate.length`: fra le due query può esserci un'annata
            fantasma, e la conferma della cancellazione deve dire il numero che
            l'utente ha davanti. */}
        <SeriesMenu series={series} annate={annate.length} className="ml-auto" />
      </li>

      {annate.map((league) => (
        <Row
          key={league.id}
          league={league}
          inSeries
          menu={<AnnataMenu league={league} series={series} others={others} />}
        />
      ))}

      {/* Document 2 §8. Due stati distinti, non due sfumature dello stesso: a
          zero annate manca il contenuto, a una manca il *secondo termine* del
          confronto, e la frase nomina in tutti e due i casi il gesto che
          rimedia — e li nomina con le parole che quel gesto porta scritte
          sopra, «Metti in una lega» e «Continua l'anno prossimo». */}
      {annate.length === 0 && (
        <li className="px-2 py-2.5 pl-6 text-base text-fg-muted">
          Nessuna annata. Dal menu di un’annata, scegli «Metti in una lega».
        </li>
      )}
      {annate.length === 1 && (
        <li className="px-2 py-2.5 pl-6 text-base text-fg-muted">
          Il confronto comincia dalla seconda annata — la apre «Continua l’anno prossimo».
        </li>
      )}
    </>
  )
}

/**
 * Where a row goes — the fourth comparison of the spec, and the cheapest.
 *
 * "Arrivare alle rose di un'annata passata dalla Home" needs no view of its own,
 * because a crystallised league already opens. But `/lega/:id` opens Squadre,
 * which for a closed league is a list of teams nobody can reorder any more,
 * while the finished rosters with their prices are in the Resoconto — document 2
 * §4.11. So a closed year leads where there is something to read.
 */
function rowHref(league: LeagueSummary): string {
  return league.status === 'closed' ? `/lega/${league.id}/resoconto` : `/lega/${league.id}`
}

/**
 * One row, plus its menu.
 *
 * The menu button is a sibling of the `<Link>` and not inside it: a `<button>`
 * nested in an `<a>` is invalid HTML and the two clicks would fight. `flex-wrap`
 * on the `<li>` is what lets the open panel fall to a line of its own with a
 * `basis-full`, without a portal.
 *
 * `min-w-0` on the link is not decoration: `truncate` only cuts when an ancestor
 * constrains the width, and a flex item keeps `min-width: auto` by default — the
 * trap that put an auction bar 62px past the window in T14.
 */
function Row({
  league,
  inSeries,
  menu,
}: {
  league: LeagueSummary
  inSeries: boolean
  menu: ReactNode
}): JSX.Element {
  return (
    <li className="flex flex-wrap items-center">
      <Link
        to={rowHref(league)}
        className="flex min-w-0 flex-1 items-center gap-4 px-2 py-2.5 hover:bg-surface-panel"
      >
        {/* Dentro un gruppo la riga *è* un'annata, quindi la prima colonna porta
            l'anno invece del nome — che sta già nell'intestazione sopra e
            ripetuto a ogni riga sarebbe rumore. La colonna della stagione resta
            al suo posto, vuota, o le colonne dei gruppi e quelle delle righe
            singole non si allineerebbero più fra loro. */}
        {inSeries ? (
          <>
            <span className="w-64 truncate pl-4 font-medium">{league.seasonLabel}</span>
            <span className="w-20" />
          </>
        ) : (
          <>
            <span className="w-64 truncate font-medium">{league.name}</span>
            {/* No figure class at all: `season.label` renders "Serie A 2026/27" —
                read back from the dev database, not the bare year pair the name
                suggests. Two words and a slash carry no figure, so §4's column
                role would only set the words in Plex 500 beside two neighbouring
                columns at 400. And dropping `figures` drops Archivo at 12px,
                which §15 forbids. */}
            <span className="w-20 text-base text-fg-muted">{league.seasonLabel}</span>
          </>
        )}
        <span className="w-24 text-base text-fg-muted">{MODE_LABELS[league.mode]}</span>
        <span className="w-28 text-base text-fg-muted">{FORMAT_LABELS[league.auctionFormat]}</span>
        {/* `teams()` counts in Italian — "1 squadra" / "12 squadre" — so the
            number never leaves the sentence and only the class changes. */}
        <span className="figure-column w-20 text-base text-fg-muted">{teams(league.teamCount)}</span>
        <span className="ml-auto flex items-center gap-3">
          {league.status === 'auction' && <Progress league={league} />}
          <span className="w-32 text-right text-base text-fg-muted">
            {STATUS_LABELS[league.status]}
          </span>
        </span>
      </Link>
      {menu}
    </li>
  )
}

/**
 * "Una barra di avanzamento degli slot assegnati", plus the two numbers it draws.
 *
 * The count is beside the bar rather than replaced by a percentage: at the start
 * of an auction "18 su 250" is a sentence and "7%" is a shrug. A league with no
 * slots at all — every role set to zero — would divide by zero, so it draws
 * nothing instead.
 */
function Progress({ league }: { league: LeagueSummary }): JSX.Element | null {
  if (league.slotsTotal === 0) return null
  const share = Math.min(1, league.slotsFilled / league.slotsTotal)

  return (
    <span className="flex items-center gap-2">
      {/* A sentence, per the note above, so §4's column role arrives as a class:
          two `Figure` halves around the "su" would be two elements where the
          reader sees one phrase. */}
      <span className="figure-column text-base text-fg-muted">
        {league.slotsFilled} su {league.slotsTotal}
      </span>
      <span className="block h-1 w-24 rounded-sm bg-surface-raised">
        <span className="block h-1 rounded-sm bg-fg-muted" style={{ width: `${share * 100}%` }} />
      </span>
    </span>
  )
}
```

- [ ] **Passo 6: i gesti inversi, che sono metà del §6**

Il §6 della spec chiede che tutto sia rifattibile, e il Task 5 costruisce i quattro canali che lo fanno — `series.detach`, `series.attach`, `series.rename`, `series.delete` — più le due conferme `DETACH_ANNATA` e `DELETE_SERIES`, scritte «che la schermata dei gesti renderà». **Questa è quella schermata.** Senza, i quattro canali sono codice che nessuno chiama, le due conferme sono frasi che nessuno legge, e lo stato vuoto del passo precedente manda a un menu che non esiste.

Un file suo e non dentro `Home.tsx`: il menu porta quattro mutazioni, due conferme e una lettura, e la Home resterebbe illeggibile — è la stessa ragione per cui `ImportSession.tsx` sta già fuori.

Nessun `DropdownMenu`: `components/ui/` ha il solo `tooltip.tsx`, e portare Radix per due voci sarebbe una dipendenza da dichiarare. Il pannello si apre **in linea sotto la riga**, che è la forma dei due click di `DeleteLeague` in `LeagueView.tsx:384` — cioè il modo in cui questa casa chiede già conferma — e non ha bisogno né di un portale né del click fuori.

Crea `src/renderer/src/features/leagues/SeriesActions.tsx`:

```tsx
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { call, IpcError } from '@/lib/ipc'
import { cn } from '@/lib/utils'
import { dissolvedPairings } from '@shared/domain'
import { errorMessages, notices } from '@shared/errors'
import type { LeagueSeries, LeagueSummary } from '@shared/types'

/**
 * The gestures that undo, spec §6: "rifattibile — quindi servono anche i gesti
 * inversi".
 *
 * Four channels and two confirmations, all of them from the series service. The
 * confirmations are the point: `series.detach` and `series.delete` dissolve the
 * threads between teams in the same transaction rather than refusing, so the
 * only defence left is saying so first, and saying it with the right number.
 */

/**
 * How many threads would go, read from the annate of the league.
 *
 * No channel counts them — spec §9 closes the list at eight, and `series.list`
 * carries annate and not teams — so the confirmation counts them itself out of
 * the `league.get` rows, whose `carriedFromTeamId` the Task 6 put there. The key
 * is `['league.get', id]`, the very one `LeagueView` uses, so an annata opened a
 * moment ago costs nothing to read again.
 *
 * `enabled` and not an `if`: the question is only asked while a confirmation is
 * open, and four `league.get` per row of the home would be four queries nobody
 * looks at. Until they land the answer is `null`, which is what keeps the
 * confirm button disabled — a confirmation that counted zero because it had not
 * finished counting would be the worst of the three answers.
 */
function usePairings(series: LeagueSeries, when: boolean, touching: number | null): number | null {
  const details = useQueries({
    queries: series.annate.map((a) => ({
      queryKey: ['league.get', a.leagueId],
      queryFn: () => call('league.get', { id: a.leagueId }),
      enabled: when,
    })),
  })

  if (details.some((d) => d.data === undefined)) return null

  return dissolvedPairings(
    details.flatMap((d) => (d.data ? [{ leagueId: d.data.id, teams: d.data.teams }] : [])),
    touching,
  )
}

/**
 * The trigger and, under the row, its items.
 *
 * `⋯` is a character and not a new icon set: the shell already labels a link
 * with a bare `+` and an `aria-label`, `AppShell.tsx:129`. The label names the
 * row, so two menus in the same list are two different names to a screen
 * reader rather than eleven identical "Azioni".
 *
 * Closing resets whatever half-open confirmation was inside: reopening a menu
 * that still says "sparisce come lega" would be a question nobody asked twice.
 */
function Menu({
  name,
  className,
  onClose,
  children,
}: {
  name: string
  className?: string
  onClose: () => void
  children: ReactNode
}): JSX.Element {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        className={cn(
          'shrink-0 px-2 py-2.5 text-base leading-none text-fg-muted hover:text-fg',
          className,
        )}
        aria-expanded={open}
        aria-label={`Azioni di ${name}`}
        onClick={() => {
          if (open) onClose()
          setOpen(!open)
        }}
      >
        ⋯
      </button>
      {open && <div className="basis-full px-2 pb-3 pl-6 text-base">{children}</div>}
    </>
  )
}

/** The refusal of a service, in the panel that asked for it. */
function refusalOf(error: unknown): string {
  return error instanceof IpcError ? error.message : errorMessages.UNKNOWN()
}

/**
 * The menu of one annata: take it out of its league, or put it into one.
 *
 * `series` is the league it is in right now, or null for a single row. Both
 * items exist for both cases — moving an annata from one league to another is a
 * detach plus an attach, and `link()` does exactly that in one transaction — but
 * the wording changes, because "metti in una lega" said to a row that is already
 * in one would be a lie.
 */
export function AnnataMenu({
  league,
  series,
  others,
}: {
  league: LeagueSummary
  series: LeagueSeries | null
  others: readonly LeagueSeries[]
}): JSX.Element {
  const queryClient = useQueryClient()
  const [asked, setAsked] = useState<'none' | 'detach' | 'attach'>('none')
  const [target, setTarget] = useState('')
  const [refusal, setRefusal] = useState<string | null>(null)

  // Courtesy, not the rule: a league that already has this season would refuse
  // with `SEASON_TAKEN_IN_SERIES` — invariant 18 — and offering it would be
  // offering a refusal. The service checks again inside the transaction.
  const targets = others.filter((s) => !s.annate.some((a) => a.seasonId === league.seasonId))

  const pairings = usePairings(
    series ?? { id: -1, uuid: '', name: '', annate: [], updatedAt: 0 },
    asked === 'detach' && series !== null,
    league.id,
  )

  const done = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['league.list'] })
    void queryClient.invalidateQueries({ queryKey: ['series.list'] })
    // The threads are gone, so every cached detail of this league is stale on
    // `carriedFromTeamId` — including the ones this very confirmation read.
    void queryClient.invalidateQueries({ queryKey: ['league.get'] })
    setAsked('none')
    setRefusal(null)
  }

  const detach = useMutation({
    mutationFn: () => call('series.detach', { leagueId: league.id }),
    onSuccess: done,
    onError: (e) => setRefusal(refusalOf(e)),
  })

  const attach = useMutation({
    mutationFn: (seriesId: number) => call('series.attach', { seriesId, leagueId: league.id }),
    onSuccess: done,
    onError: (e) => setRefusal(refusalOf(e)),
  })

  const cancel = (): void => {
    setAsked('none')
    setRefusal(null)
  }

  return (
    <Menu name={league.name} onClose={cancel}>
      {asked === 'none' && (
        <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {series && (
            <button
              type="button"
              className="underline underline-offset-2"
              onClick={() => setAsked('detach')}
            >
              Togli dalla lega
            </button>
          )}
          {targets.length > 0 && (
            <button
              type="button"
              className="underline underline-offset-2"
              onClick={() => {
                setTarget(String(targets[0].id))
                setAsked('attach')
              }}
            >
              {series ? 'Sposta in un’altra lega' : 'Metti in una lega'}
            </button>
          )}
          {!series && targets.length === 0 && (
            <span className="text-fg-muted">
              Non c’è ancora nessuna lega dove metterla: la prima nasce da «Continua l’anno
              prossimo».
            </span>
          )}
        </span>
      )}

      {asked === 'detach' && series && (
        <span>
          {pairings === null
            ? 'Conto gli appaiamenti…'
            : notices.DETACH_ANNATA({
                season: league.seasonId,
                name: series.name,
                pairings,
              })}{' '}
          <button
            type="button"
            className="text-blocking underline underline-offset-2 disabled:opacity-40"
            disabled={pairings === null || detach.isPending}
            onClick={() => detach.mutate()}
          >
            {detach.isPending ? 'Tolgo…' : 'Togli'}
          </button>{' '}
          <button type="button" className="underline underline-offset-2" onClick={cancel}>
            Annulla
          </button>
        </span>
      )}

      {asked === 'attach' && (
        <span className="flex flex-wrap items-baseline gap-2">
          <label htmlFor={`attach-${league.id}`}>Metti l’annata {league.seasonId} in</label>
          <select
            id={`attach-${league.id}`}
            className="rounded-md border border-line bg-surface px-2 py-1 text-base"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            {targets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="underline underline-offset-2 disabled:opacity-40"
            disabled={attach.isPending || target === ''}
            onClick={() => attach.mutate(Number(target))}
          >
            {attach.isPending ? 'Metto…' : 'Metti'}
          </button>
          <button type="button" className="underline underline-offset-2" onClick={cancel}>
            Annulla
          </button>
        </span>
      )}

      {refusal && <span className="mt-1 block text-blocking">{refusal}</span>}
    </Menu>
  )
}

/**
 * The menu of a league: rename it, or take it apart.
 *
 * `annate` is the count the group *drew*, not `series.annate.length`: between
 * the two queries there can be an annata `league.list` no longer has, and a
 * confirmation must count what the reader has in front of them.
 *
 * The name field hands its value over on every keystroke and not on blur. That
 * is the trap of the CLAUDE.md read from both ends: a blur-delivering field
 * leaves the button disabled at the moment of the click, and on a refusal it
 * keeps showing the very name the message above has just rejected. There is
 * nothing to save here, so there is nothing to defer.
 */
export function SeriesMenu({
  series,
  annate,
  className,
}: {
  series: LeagueSeries
  annate: number
  className?: string
}): JSX.Element {
  const queryClient = useQueryClient()
  const [asked, setAsked] = useState<'none' | 'rename' | 'delete'>('none')
  const [name, setName] = useState(series.name)
  const [refusal, setRefusal] = useState<string | null>(null)

  const pairings = usePairings(series, asked === 'delete', null)

  const cancel = (): void => {
    setAsked('none')
    setName(series.name)
    setRefusal(null)
  }

  const rename = useMutation({
    mutationFn: () => call('series.rename', { id: series.id, name }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['series.list'] })
      setAsked('none')
      setRefusal(null)
    },
    onError: (e) => setRefusal(refusalOf(e)),
  })

  const remove = useMutation({
    mutationFn: () => call('series.delete', { id: series.id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['league.list'] })
      void queryClient.invalidateQueries({ queryKey: ['series.list'] })
      void queryClient.invalidateQueries({ queryKey: ['league.get'] })
      setAsked('none')
      setRefusal(null)
    },
    onError: (e) => setRefusal(refusalOf(e)),
  })

  return (
    <Menu name={series.name} className={className} onClose={cancel}>
      {asked === 'none' && (
        <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => setAsked('rename')}
          >
            Rinomina
          </button>
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => setAsked('delete')}
          >
            Cancella la lega
          </button>
        </span>
      )}

      {asked === 'rename' && (
        <span className="flex flex-wrap items-baseline gap-2">
          <input
            className="rounded-md border border-line bg-surface px-2 py-1 text-base"
            value={name}
            maxLength={60}
            aria-label="nome della lega"
            onChange={(e) => setName(e.target.value)}
          />
          <button
            type="button"
            className="underline underline-offset-2 disabled:opacity-40"
            disabled={rename.isPending || name.trim() === ''}
            onClick={() => rename.mutate()}
          >
            {rename.isPending ? 'Rinomino…' : 'Rinomina'}
          </button>
          <button type="button" className="underline underline-offset-2" onClick={cancel}>
            Annulla
          </button>
        </span>
      )}

      {asked === 'delete' && (
        <span>
          {pairings === null
            ? 'Conto gli appaiamenti…'
            : notices.DELETE_SERIES({ name: series.name, annate, pairings })}{' '}
          <button
            type="button"
            className="text-blocking underline underline-offset-2 disabled:opacity-40"
            disabled={pairings === null || remove.isPending}
            onClick={() => remove.mutate()}
          >
            {remove.isPending ? 'Cancello…' : 'Cancella'}
          </button>{' '}
          <button type="button" className="underline underline-offset-2" onClick={cancel}>
            Annulla
          </button>
        </span>
      )}

      {refusal && <span className="mt-1 block text-blocking">{refusal}</span>}
    </Menu>
  )
}
```

Due righe da guardare due volte, perché sono quelle che una rilettura approva senza vederle:

1. **`usePairings` su una riga singola** riceve una serie finta con `annate: []`, e `useQueries` con zero query risponde `[]`: `details.some(...)` è falso su un array vuoto, quindi tornerebbe `0` invece che `null`. Non fa danno — il ramo `detach` non si rende senza `series` — ma è il caso da non far diventare vero per sbaglio: se un domani il conteggio servisse anche altrove, `0` e «non lo so ancora» sono due risposte diverse.
2. **Gli hook stanno in cima**, non dentro il ramo aperto. `useQueries` con un array di lunghezza variabile è **un** hook, non uno per annata: la regola non si rompe.

- [ ] **Passo 7: il selettore della barra laterale dice l'annata**

È la riga che la spec §6 corregge esplicitamente: senza, due annate della stessa lega sono **due voci identiche** in un `<select>`, e non c'è nessun modo di sapere quale si sta scegliendo. L'anno si mette **sempre**, non solo quando c'è un doppione: un selettore che cambia forma a seconda di cosa c'è nell'elenco si legge diversamente ogni sera, e l'anno è comunque l'unica cosa che quel menu non diceva.

Si usa `seasonId` (`2026-27`) e non `seasonLabel` (`Serie A 2026/27`): la barra è larga `w-52`, il `<select>` ha `truncate`, e la sigla del campionato in ogni voce mangerebbe il nome della lega.

In `src/renderer/src/components/AppShell.tsx`, sostituisci le righe 117-122:

```tsx
        {leagues.length === 0 && <option value="">nessuna lega</option>}
        {/* Nome e annata, sempre. Dalla fase multi-annata due righe di
            `league.list` possono avere lo stesso nome — sono due anni della
            stessa lega — e senza l'anno il menu offrirebbe due voci identiche.
            `seasonId` e non `seasonLabel`: la barra è larga `w-52` e il `select`
            tronca, quindi «Serie A 2026/27» si mangerebbe il nome. */}
        {leagues.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name} · {l.seasonId}
          </option>
        ))}
```

- [ ] **Passo 8: il documento 2, §4.2 e la tabella degli stati vuoti**

Il §8 tiene una riga per vista, quindi i due stati nuovi vanno **elencati lì**, non solo scritti nel componente. E il §4.2 va reso vero: oggi promette un elenco piatto.

Il Task 14 riscriverà di nuovo il §4.2 e aggiungerà tre righe al §8 con la stessa ancora `Cronologia`: le due modifiche convivono — la sua sostituisce l'intera sezione `### 4.2 Home`, la sua tabella si allunga sopra queste due righe — e il testo esatto che questo passo lascia è dichiarato nell'Interfaccia «Produce», così chi apre il 14 sa cosa deve trovare.

Il testo si sostituisce con `python3` e un `assert` sul conteggio — `perl -0pi -e 's///'` senza `/g` colpirebbe la prima occorrenza, che in questi documenti è quasi sempre dentro la prosa che spiega:

```bash
python3 - <<'PY'
from pathlib import Path

p = Path('docs/02-flussi-e-schermate.md')
s = p.read_text()

vecchio_42 = """Elenco delle leghe come righe, non card. Per ognuna: nome, stagione, modalità, numero di squadre, stato, e una barra di avanzamento degli slot assegnati se l'asta è in corso.

Stato vuoto: "Nessuna lega. Creane una per iniziare a preparare l'asta." e il bottone."""

nuovo_42 = """Elenco delle leghe come righe, non card. Per ognuna: nome, stagione, modalità, numero di squadre, stato, e una barra di avanzamento degli slot assegnati se l'asta è in corso.

**Raggruppato per lega.** Una lega che dura più annate è un'intestazione — nome e quante annate — seguita da una riga per annata, dalla più recente alla più vecchia, e in quelle righe la prima colonna porta l'anno invece del nome, che sta già sopra. Un'annata che non appartiene a nessuna lega pluriennale resta una riga singola, identica a prima. Una lega ancora senza annate compare per prima: è l'unico stato in cui c'è qualcosa da fare e nessuna riga che lo ricordi.

**Una riga porta dove c'è qualcosa da leggere.** Un'annata cristallizzata apre il Resoconto e non Squadre: è il quarto confronto — arrivare alle rose di un'annata passata — e non costa niente, perché ogni annata chiusa si apriva già.

**Ogni riga ha un menu, e il menu disfa.** Sull'annata: toglierla dalla sua lega, o metterla in una. Sull'intestazione: rinominare la lega, o cancellarla — che toglie il raggruppamento e lascia le annate dov'erano. Le due che sciolgono dei fili fra le squadre lo dicono prima e li contano.

Stato vuoto: "Nessuna lega. Creane una per iniziare a preparare l'asta." e il bottone."""

assert s.count(vecchio_42) == 1, s.count(vecchio_42)
s = s.replace(vecchio_42, nuovo_42)

vecchio_8 = """| Cronologia | "Nessuna operazione ancora." |"""

nuovo_8 = """| Cronologia | "Nessuna operazione ancora." |
| Lega senza annate | "Nessuna annata. Dal menu di un'annata, scegli «Metti in una lega»." |
| Lega con una sola annata | "Il confronto comincia dalla seconda annata — la apre «Continua l'anno prossimo»." |"""

assert s.count(vecchio_8) == 1, s.count(vecchio_8)
s = s.replace(vecchio_8, nuovo_8)

p.write_text(s)
print('ok')
PY
```

Poi, subito sotto la tabella del §8, aggiungi la nota che spiega perché le due righe nuove non ripetono il numero — o il prossimo lettore le corregge credendo che manchi il conteggio:

```bash
python3 - <<'PY'
from pathlib import Path

p = Path('docs/02-flussi-e-schermate.md')
s = p.read_text()

ancora = """Una sola eccezione, ed è deliberata: lo **storico assente**"""
nota = """Le due righe della lega non portano il numero perché ce l'ha già l'intestazione sopra di loro, che conta fino a uno e a zero: «nessuna annata», «1 annata», «3 annate». Ripeterlo nella riga sotto sarebbe una balbuzie. E la seconda delle due non è uno stato *vuoto* — un'annata c'è: è il secondo termine del confronto che manca, e sono due cose diverse da dire.

Una sola eccezione, ed è deliberata: lo **storico assente**"""

assert s.count(ancora) == 1, s.count(ancora)
p.write_text(s.replace(ancora, nota))
print('ok')
PY
```

- [ ] **Passo 9: typecheck, test, e leggere le schermate nell'app**

```bash
npm run typecheck && npm test
```

Poi l'app, **sul fissato pluriennale del Task 4** e non sul database di sviluppo: quello ha quattro leghe tutte annuali, e su di lui questa schermata è identica a prima — la misura sarebbe plausibile e sbagliata. Il fissato si costruisce con lo script che il Task 4 aggiunge a `package.json`, che scrive una copia in `/tmp/fanta-help-fixture (dev)` e **stampa da sé** le due righe per aprirla:

```bash
npm run fixture:multi-annata
```

```bash
npm run build
env -u ELECTRON_RUN_AS_NODE node_modules/electron/dist/$(cat node_modules/electron/path.txt) . \
  --user-data-dir="/tmp/fanta-help-fixture" --remote-debugging-port=9222
```

`--user-data-dir` vuole il percorso **senza** ` (dev)`: il main fa `app.setPath('userData', … + ' (dev)')` da sé, e sbagliando parte su un database nuovo e vuoto — Home vuota, che si legge come una copia non riuscita. E `env -u ELECTRON_RUN_AS_NODE` non è ornamentale: VS Code lo esporta a `1` nei suoi terminali.

Le quattro cose da leggere, non da dedurre — e dichiarando che stai guidando tu, perché la finestra è una sola. Ogni espressione in una IIFE, che il contesto globale sopravvive alla chiamata:

```js
// 1. i gruppi e il loro ordine: intestazioni e righe, in sequenza
(() => [...document.querySelectorAll('main li')].map((li) => li.innerText.replace(/\n/g, ' | ')))()

// 2. dove porta un'annata cristallizzata
(() => [...document.querySelectorAll('main li a')].map((a) => a.getAttribute('href')))()

// 3. il selettore: due annate della stessa lega devono essere due voci diverse
(() => [...document.querySelectorAll('nav select option')].map((o) => o.textContent.trim()))()

// 4. i menu: uno per riga più uno per intestazione, e i nomi devono distinguerli
(() => [...document.querySelectorAll('main li button[aria-label^="Azioni"]')].map((b) => b.getAttribute('aria-label')))()
```

Attese sul fissato, che il Task 4 misura a **2 annate, 6 squadre, 5 appaiamenti**, entrambe `closed`: il punto 1 dà l'intestazione «Lega pluriennale | 2 annate» e sotto due righe che cominciano con la stagione; il punto 2 dà **due** `#/lega/<n>/resoconto`, perché tutte e due le annate sono cristallizzate; il punto 3 dà due voci **distinte**, `Lega pluriennale · 2026-27` e `Lega pluriennale · 2025-26`. Se le voci risultassero identiche, non è il selettore: è `league.list` che non porta `seasonId`.

Poi le due conferme, **lette prima di premere**. Clicca il `⋯` della riga 2025-26 e poi «Togli dalla lega»:

```js
(() => document.querySelector('main li div[class*="basis-full"]')?.innerText)()
```

Deve dire «si sciolgono **5** appaiamenti», non zero: il 2025-26 è l'annata *vecchia*, nessuna delle sue squadre ha un'antenata, e un conteggio dei soli fili in uscita direbbe zero proprio dove ce ne sono cinque. È il caso che il Passo 3 fissa e che qui si vede coi dati veri. Poi «Annulla», e la stessa lettura sul `⋯` dell'intestazione con «Cancella la lega»: «le sue 2 annate restano separate e si sciolgono 5 appaiamenti».

Adesso premi per davvero «Togli», e rileggi il punto 1: due righe singole, nessuna intestazione. Il fissato si rifà con un comando, quindi non c'è niente da rimettere a posto.

Resta lo stato che il fissato non contiene, la lega senza annate. `series.create` senza `adopt` è l'unico modo di farne una — nessuna schermata di questa fase la chiama, ed è voluto — quindi si passa dal canale, dalla console della finestra:

```js
(async () => JSON.stringify(await window.api.invoke('series.create', { name: 'Lega vuota' })))()
```

Poi `location.reload()` e di nuovo il punto 1: «Lega vuota | nessuna annata» deve comparire **in cima**, prima di ogni riga, con sotto l'invito «Dal menu di un'annata, scegli «Metti in una lega»». Provalo: `⋯` su una riga singola, «Metti in una lega», e la riga deve finire sotto quell'intestazione.

Chiudi per PID esplicito, letto e stampato prima. Mai `pkill -f` né `pgrep -f | while read p; do kill $p; done`: il pattern combacia con la shell che lo esegue.

- [ ] **Passo 10: il commit, in due comandi**

Un `add && commit` negato lascia l'indice intatto e il commit dopo prende quello vecchio: sembra riuscito e gli mancano i file.

```bash
git add src/shared/domain.ts src/shared/domain.test.ts src/shared/errors.ts src/renderer/src/features/leagues/Home.tsx src/renderer/src/features/leagues/SeriesActions.tsx src/renderer/src/components/AppShell.tsx docs/02-flussi-e-schermate.md
```

```bash
git commit -m "$(cat <<'EOF'
La Home raggruppa le annate, e ogni riga ha il menu che disfa

Due annate della stessa lega comparivano come due voci identiche nel
selettore della barra laterale, che è il difetto che la spec corregge
esplicitamente: ora ogni voce porta nome e anno. La Home le raggruppa
sotto la lega, e un'annata cristallizzata apre il Resoconto invece di
Squadre — è il quarto confronto, e costava solo il link.

I quattro canali che disfano avevano un servizio e nessun chiamante:
togliere un'annata, metterla in una lega, rinominare o cancellare la
lega si fanno dal menu della riga, e le due conferme contano i fili
che sciolgono guardando i lati di entrata e di uscita.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 9: Continua l'anno prossimo

**File:**
- Modifica: `src/shared/errors.ts` (una frase in fondo a `notices`, prima del `} as const` che lo chiude)
- Modifica: `src/renderer/src/App.tsx:47-49` (le rotte del wizard)
- Modifica: `src/renderer/src/features/leagues/LeagueView.tsx:1-21`, `:348-364`, e un componente nuovo in fondo al file
- Modifica: `src/renderer/src/features/leagues/Wizard.tsx:1-19`, `:56-128`, `:130-175`, `:316-351`, `:366-375`
- Test: nessun file nuovo — «Niente test sull'interfaccia in v1» (CLAUDE.md). La parte pura di questo gesto è `nextSeasonFor`, già provata con Vitest nel Task 3; qui la verifica è `npm run typecheck`, `npm test` in regressione e il giro nell'app del Passo 9.

**Interfacce:**
- Consuma, dal Task 3: `nextSeasonFor(installed: readonly string[], taken: readonly string[]): string | null` da `@shared/domain` — `installed` **ordinate crescenti**, risposta «la più recente installata non ancora usata, o `null`».
- Consuma, dai task dei canali: `'series.list'` → `LeagueSeries[]` con `annate: { leagueId, seasonId, seasonLabel, status, teamCount }[]`; `'series.create'` con `{ name, adopt?: number }` → `LeagueSeries`; `'series.attach'` con `{ seriesId, leagueId }` → `LeagueSeries`.
- Consuma, da `src/shared/errors.ts`: `errorMessages.SERIES_MISSING()`, che il Task 5 ha già scritto. Il silenzio di un `grep` non prova un'assenza: se non la trovi, apri il punto dove dovrebbe stare prima di concludere che il Task 5 non l'ha fatta.
- Consuma: `SEASON_TAKEN_IN_SERIES` non si chiama da qui, ma è la regola vera. Tutto ciò che questo task disabilita è cortesia; `series.attach` rivalida.
- **Produce** `notices.NO_NEXT_SEASON(p: { name: string })`: nessun task precedente l'ha scritta, ed è questo il posto — il Task 5 lo dice per esteso («arrivano col Task 6 e col task dei gesti»), perché nessun servizio la solleva. Il Task 13 la rilegge parola per parola e il Task 14 la mette nella tabella del §7, quindi qui va scritta già nella sua forma finale.
- Produce, per i task successivi: la rotta `/lega/nuova/:seriesId`, cioè «il wizard con la lega già scelta» — l'unico modo di scrivere un'annata dentro una lega dall'interfaccia. E il componente `ContinueNextYear` in `LeagueView.tsx`, che è il solo chiamante di `series.create` con `adopt`.
- **Non** consuma `seriesOf(list, leagueId)` di `features/leagues/pairing.ts`: quel file lo **crea il Task 10**, che viene dopo, e un task non può importare da un file che nessuno ha ancora scritto. Qui la ricerca è in linea, in un posto solo, con sopra il commento che nomina il suo erede — e il Task 10, che tocca già `LeagueView.tsx`, la sostituisce quando `pairing.ts` esiste.

---

- [ ] **Passo 1: verifica cosa i task precedenti hanno già lasciato**

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -n "SERIES_MISSING" src/shared/errors.ts
grep -n "'series.create'\|'series.attach'\|'series.list'" src/shared/contracts.ts
grep -n "export function nextSeasonFor" src/shared/domain.ts
```

Devono uscire le tre righe di `contracts.ts`, quella di `errors.ts` e quella di `domain.ts`. Il silenzio di un `grep` non prova un'assenza — se una manca, apri il file nel punto dove dovrebbe stare prima di concludere che il task precedente non l'ha fatta.

`NO_NEXT_SEASON` invece **non deve uscire da niente**: nessun task l'ha scritta, ed è il passo qui sotto a scriverla.

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -c "NO_NEXT_SEASON" src/shared/errors.ts   # deve dire 0
```

- [ ] **Passo 2: la frase che manca, in `notices` e non in `errorMessages`**

In `src/shared/errors.ts`, in fondo a `notices`, subito prima del `} as const` che lo chiude. **Non fidarti del numero di riga**: oggi quel `} as const` è alla 569, ma il Task 5 ha già aggiunto lì `DETACH_ANNATA` e `DELETE_SERIES`, quindi si ancora al testo. L'ultima voce prima delle due del Task 5 è `MORE_RESULTS`.

```ts
  /**
   * «Continua l'anno prossimo» quando non c'è più un listone da continuare.
   *
   * Qui e non in `errorMessages`, per la regola che il docblock di `notices`
   * dà venti righe più su: nessun servizio la solleva, quindi metterla fra i
   * codici sarebbe «un ramo irraggiungibile nel file che promette che ogni
   * codice è un rifiuto vero». La regola vera è `SEASON_TAKEN_IN_SERIES`, che
   * `series.attach` lancia quando la stagione è già presa; questa constata un
   * rifiuto dell'interfaccia — non c'è nessuna stagione da offrire — e ha due
   * lettori, il bottone della vista Lega e il wizard raggiunto per URL, che è
   * esattamente la ragione per cui la frase non si scrive nei componenti.
   *
   * Il parametro è il solo nome della lega: la stagione che manca non ha un
   * nome da dire, perché è proprio quella che non c'è. Non conta niente e non
   * ha rami — «per ogni listone installato» resta vero anche quando il listone
   * installato è uno solo, e un numero qui non aggiungerebbe nulla.
   */
  NO_NEXT_SEASON: (p: { name: string }) =>
    `${p.name} ha già un’annata per ogni listone installato: importa il listone nuovo prima di continuare.`,
```

- [ ] **Passo 3: la rotta del wizard preimpostato**

In `src/renderer/src/App.tsx`, sostituisci le tre righe delle rotte del wizard (attualmente 47-49) con queste cinque:

```tsx
              {/* Before the parametric one for a reader; the router ranks it first anyway. */}
              <Route path="/lega/nuova" element={<Wizard />} />
              {/* Lo stesso wizard con la lega già scelta: il parametro è l'id
                  della serie (`league_series`), non quello di un'annata. Tre
                  segmenti contro i due di `/lega/:id`, quindi le due rotte non
                  si contendono niente. */}
              <Route path="/lega/nuova/:seriesId" element={<Wizard />} />
              <Route path="/lega/:id" element={<LeagueView />} />
```

- [ ] **Passo 4: il wizard accetta una lega preimpostata**

In `src/renderer/src/features/leagues/Wizard.tsx`, sostituisci le prime diciannove righe (dagli `import` fino a `import { FORMAT_LABELS, MODE_LABELS } from './labels'`) con:

```tsx
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Figure from '@/components/Figure'
import { call, IpcError } from '@/lib/ipc'
import { useLeagueStore } from '@/stores/league'
import {
  CLASSIC_ROLES,
  coherenceWarnings,
  DEFAULT_SLOTS,
  move,
  nextSeasonFor,
  ROLE_LABELS,
  TEAM_COLORS,
  totalSlots,
} from '@shared/domain'
import { errorMessages, notices, warningMessage } from '@shared/errors'
import type { LeagueDetail, SlotsByRole, TeamDraft } from '@shared/types'
import TeamRows, { type TeamFields } from './TeamRows'
import { FORMAT_LABELS, MODE_LABELS } from './labels'
```

Poi, subito sopra `export default function Wizard`, aggiungi il tipo dell'esito:

```tsx
/**
 * L'esito di «Crea annata»: la lega scritta, e se è finita sotto la sua lega.
 *
 * Sono due chiamate e non una transazione — `league.create` scrive l'annata,
 * `series.attach` la mette dentro il contenitore — quindi la seconda può essere
 * rifiutata da sola. Portarsi dietro la riga già scritta è ciò che impedisce le
 * due cose peggiori: perderla dietro un messaggio d'errore, e scriverne una
 * seconda con un secondo clic.
 */
type Created = { league: LeagueDetail; filed: boolean; refusal: string | null }
```

- [ ] **Passo 5: il corpo del wizard — serie, stagioni offerte, stagione preimpostata**

Sempre in `Wizard.tsx`, sostituisci il blocco che va da `export default function Wizard(): JSX.Element {` fino alla fine della `const create = useMutation({…})` e delle due costanti che seguono (righe 56-115, cioè fino a `const canCreate = …`) con:

```tsx
export default function Wizard(): JSX.Element {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const setActive = useLeagueStore((s) => s.setActiveLeague)
  const params = useParams()

  /**
   * L'annata nuova di una lega che esiste già: il flusso è quello di sempre, con
   * la lega scelta prima di entrare. L'annata nasce **vuota** — l'utente ha
   * chiesto che si erediti «solo il contenitore» — quindi qui non arriva niente
   * dall'annata precedente, né squadre né regolamento.
   */
  const preset = params.seriesId !== undefined
  const seriesId = preset ? window.Number(params.seriesId) : null

  const seasons = useQuery({ queryKey: ['dataset.list'], queryFn: () => call('dataset.list') })
  const seriesList = useQuery({
    queryKey: ['series.list'],
    queryFn: () => call('series.list'),
    enabled: preset,
  })

  const [step, setStep] = useState<Step>(1)
  const [name, setName] = useState('')
  const [seasonId, setSeasonId] = useState<string | null>(null)
  const [mode, setMode] = useState<'classic' | 'mantra'>('classic')
  const [auctionFormat, setAuctionFormat] = useState<'call' | 'draft'>('call')
  const [budget, setBudget] = useState(500)
  const [minBid, setMinBid] = useState(1)
  const [slots, setSlots] = useState<SlotsByRole>({ ...DEFAULT_SLOTS })
  const [teams, setTeams] = useState<DraftRow[]>([blankTeam(0), blankTeam(1)])

  const series = seriesId === null ? null : (seriesList.data?.find((s) => s.id === seriesId) ?? null)

  /**
   * Le stagioni che questa lega ha già, in un elenco solo.
   *
   * Lo stesso `taken` alimenta il filtro del menù e `nextSeasonFor`, quindi il
   * preimpostato è per costruzione una delle voci in lista. Due prove separate
   * di «già presa» divergerebbero, ed è già successo in questa repo.
   */
  const taken = series?.annate.map((a) => a.seasonId) ?? []
  const offered = seasons.data?.filter((s) => !taken.includes(s.id)) ?? []

  /**
   * **Non «la più recente installata».**
   *
   * Sarebbe l'errore più naturale e produrrebbe, nel caso normale, esattamente
   * lo stato che l'invariante 18 vieta: finito il 2026-27 il listone 2027-28 non
   * è ancora uscito, quindi la più recente installata è *la stessa* dell'annata
   * che stai continuando. `dataset.list` risponde in ordine crescente — il suo
   * commento dice «callers take the last one as the most recent» — che è
   * l'ordine che `nextSeasonFor` vuole.
   */
  const nextSeason =
    series === null ? null : nextSeasonFor(seasons.data?.map((s) => s.id) ?? [], taken)

  // Fuori dal preimpostato resta il comportamento di sempre: l'import più
  // recente, scelto e non assunto, perché il campo lo mostra e si cambia.
  const chosen = offered.find((s) => s.id === seasonId) ?? null
  const fallback =
    series === null
      ? (offered.at(-1) ?? null)
      : (offered.find((s) => s.id === nextSeason) ?? null)
  const season = chosen ?? fallback

  // Il nome dell'annata è quello della lega: la Home le raggruppa per nome, e
  // due annate della stessa lega chiamate diversamente non si raggruppano.
  const leagueName = series?.name ?? name

  const create = useMutation({
    mutationFn: async (): Promise<Created> => {
      const league = await call('league.create', {
        name: leagueName.trim(),
        seasonId: season?.id ?? '',
        mode,
        auctionFormat,
        budget,
        minBid,
        slots,
        // Spelled out rather than spread minus `key`: what the channel takes is
        // four fields, and a fifth added to the draft row must be answered for.
        teams: teams.map((team) => ({
          name: team.name.trim(),
          manager: team.manager,
          color: team.color,
          isMine: team.isMine,
        })),
      })
      if (series === null) return { league, filed: true, refusal: null }
      try {
        await call('series.attach', { seriesId: series.id, leagueId: league.id })
        return { league, filed: true, refusal: null }
      } catch (e) {
        return {
          league,
          filed: false,
          refusal: e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE(),
        }
      }
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['league.list'] })
      void queryClient.invalidateQueries({ queryKey: ['series.list'] })
      queryClient.setQueryData(['league.get', result.league.id], result.league)
      setActive(result.league.id)
      // Solo un rifiuto tiene il wizard a schermo, e ce lo tiene senza il
      // bottone: l'annata esiste già, e un secondo clic ne scriverebbe un'altra.
      if (result.filed) navigate(`/lega/${result.league.id}`)
    },
  })

  // Ogni hook è sopra: le tre uscite che seguono non possono saltarne nessuno.
  if (preset && seriesList.isError) {
    return (
      <Frame>
        <p className="text-base text-blocking">
          {seriesList.error instanceof IpcError
            ? seriesList.error.message
            : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </Frame>
    )
  }

  if (preset && series === null) {
    if (seriesList.isPending) return <Frame>{null}</Frame>
    return (
      <Frame>
        <p className="text-base text-fg-muted">{errorMessages.SERIES_MISSING()}</p>
      </Frame>
    )
  }

  // La stessa frase che il bottone di partenza dice prima di aprire: qui è
  // quella che conta, perché a questa rotta ci si arriva anche per URL.
  if (series !== null && nextSeason === null) {
    return (
      <Frame>
        <p className="text-base text-fg-muted">{notices.NO_NEXT_SEASON({ name: series.name })}</p>
      </Frame>
    )
  }

  const warnings = coherenceWarnings({
    teams: teams.length,
    slots,
    budget,
    minBid,
    available: season?.playersByRole ?? null,
  })

  const named = teams.every((t) => t.name.trim() !== '')
  const canCreate =
    leagueName.trim() !== '' && season !== null && teams.length >= 2 && named && !create.isPending
```

- [ ] **Passo 6: il riquadro esterno, il titolo, il campo nome e il menù stagione**

Sempre in `Wizard.tsx`, sostituisci l'apertura del `return` (la `<div className="mx-auto max-w-3xl px-6 py-8">` e l'`<h1>`) con un `Frame`, e con essa il campo nome e il menù stagione. Il `return` comincia così:

```tsx
  return (
    <Frame>
      <h1 className="font-display text-heading font-medium">
        {series === null ? 'Nuova lega' : 'Nuova annata'}
      </h1>
```

e il tag di chiusura del `return`, in fondo alla funzione, passa da `</div>` a `</Frame>`.

Dentro `{step === 1 && (`, sostituisci il `<Field label="nome della lega">…</Field>` e il `<Field label="stagione">…</Field>` con:

```tsx
            {series === null ? (
              <Field label="nome della lega" className="sm:col-span-2">
                <input
                  className="w-full rounded-md border border-line bg-surface px-2 py-1 text-base"
                  value={name}
                  placeholder="Lega degli amici"
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
            ) : (
              <Field label="lega" className="sm:col-span-2">
                {/* Non modificabile, e non per prudenza: il nome è della lega e
                    si cambia da lì. Un campo qui farebbe divergere i nomi delle
                    due annate, che è esattamente ciò su cui la Home raggruppa. */}
                <span className="block px-2 py-1 text-base">{series.name}</span>
              </Field>
            )}

            <Field label="stagione">
              <select
                className="w-full rounded-md border border-line bg-surface px-2 py-1 text-base"
                value={season?.id ?? ''}
                onChange={(e) => setSeasonId(e.target.value)}
              >
                {offered.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              {series !== null && (
                // Senza numero, e di proposito: contare le annate qui non
                // aggiunge niente e l'accordo sì. La via corta è toglierlo.
                <span className="mt-1 block text-micro text-fg-muted">
                  Le stagioni che questa lega ha già non sono in elenco.
                </span>
              )}
            </Field>
```

Nel riepilogo dello step 3, la riga `lega` legge già il nome: sostituisci `{name.trim() || …}` con `{leagueName.trim() || <span className="text-fg-muted">senza nome</span>}`.

- [ ] **Passo 7: il piede del wizard, e il caso dell'annata scritta ma non archiviata**

Sostituisci il blocco che va da `{create.isError && (` fino alla chiusura del `<div className="mt-8 flex items-center gap-2 border-t border-line pt-4">` (righe 316-351) con:

```tsx
      {create.isError && (
        <p className="mt-4 text-base text-blocking">
          {create.error instanceof IpcError ? create.error.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      )}

      {create.data?.filed === false && (
        <p className="mt-4 text-base text-blocking">
          {create.data.refusal}{' '}
          {/* L'annata c'è: quello che manca è il legame con la lega, e si rifà
              da lì. Il bottone sparisce invece di restare spento, perché un
              secondo clic scriverebbe una seconda annata e non riproverebbe
              l'aggancio. */}
          <Link className="underline underline-offset-2" to={`/lega/${create.data.league.id}`}>
            Apri l’annata
          </Link>
        </p>
      )}

      <div className="mt-8 flex items-center gap-2 border-t border-line pt-4">
        <button
          className="rounded-md border border-line px-3 py-1.5 text-base text-fg-muted hover:text-fg disabled:opacity-40"
          disabled={step === 1}
          onClick={() => setStep((s) => (s - 1) as Step)}
        >
          Indietro
        </button>

        {step < 3 ? (
          <button
            className="rounded-md bg-surface-raised px-3 py-1.5 text-base text-fg hover:bg-line"
            onClick={() => setStep((s) => (s + 1) as Step)}
          >
            Avanti
          </button>
        ) : (
          create.data?.filed !== false && (
            <button
              className="rounded-md bg-surface-raised px-3 py-1.5 text-base text-fg hover:bg-line disabled:opacity-40"
              disabled={!canCreate}
              onClick={() => create.mutate()}
            >
              {create.isPending ? 'Creo…' : series === null ? 'Crea lega' : 'Crea annata'}
            </button>
          )
        )}

        {step === 3 && !canCreate && !create.isPending && (
          <span className="text-base text-fg-muted">{whatIsMissing(leagueName, season, teams)}</span>
        )}
      </div>
```

E in fondo al file, accanto a `Field`, aggiungi il riquadro che le tre uscite anticipate condividono con il wizard:

```tsx
function Frame({ children }: { children: React.ReactNode }): JSX.Element {
  return <div className="mx-auto max-w-3xl px-6 py-8">{children}</div>
}
```

- [ ] **Passo 8: il gesto sulla vista Lega**

In `src/renderer/src/features/leagues/LeagueView.tsx`, aggiungi `nextSeasonFor` all'import da `@shared/domain` (in ordine alfabetico, fra `move` e `ROLE_LABELS`). `notices` è già importato da `@shared/errors`, accanto a `errorMessages` e `warningMessage`: non aggiungerlo due volte.

Poi sostituisci l'ultima `<section>` di `Loaded` (righe 348-364) con:

```tsx
      <section className="mt-10 border-t border-line pt-4">
        <p className="text-base text-fg-muted">
          {NEXT_STEP[league.status]}
          <ContinueNextYear league={league} />
          {/* Cortesia, non la regola: il servizio rifiuta comunque una lega con
              acquisti dentro, e in `closed` rifiuta e basta. */}
          {!readOnly && league.slotsFilled === 0 && (
            <>
              {' · '}
              <DeleteLeague
                league={league}
                pending={remove.isPending}
                onConfirm={() => remove.mutate()}
              />
            </>
          )}
        </p>
      </section>
```

E aggiungi il componente subito sopra `DeleteLeague`:

```tsx
/**
 * «Continua l'anno prossimo»: da un'annata si apre quella dopo.
 *
 * Due passi in uno. Se questa lega non ha ancora un contenitore lo crea al volo
 * — `series.create` con `adopt`, che nella stessa transazione ci mette dentro
 * l'annata da cui sei partito — e poi apre il wizard di sempre con la lega già
 * scelta. L'annata nuova nasce **vuota**: l'utente ha chiesto che si erediti
 * «solo il contenitore», quindi squadre e regolamento si ridigitano.
 *
 * Nessuno stato lo nasconde. Le invarianti 13 e 16 congelano l'annata da cui
 * parti; quella che stai per creare è una riga nuova e non le riguarda.
 *
 * Il separatore sta dentro, non fuori: mentre le due letture caricano il
 * componente non rende niente, e un ` · ` scritto dal genitore resterebbe lì
 * appeso a nulla.
 */
function ContinueNextYear({ league }: { league: LeagueDetail }): JSX.Element | null {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [refused, setRefused] = useState<string | null>(null)

  const seasons = useQuery({ queryKey: ['dataset.list'], queryFn: () => call('dataset.list') })
  const series = useQuery({ queryKey: ['series.list'], queryFn: () => call('series.list') })

  // In linea perché `features/leagues/pairing.ts` non esiste ancora: lo crea il
  // Task 10, con `seriesOf(list, leagueId)` che fa esattamente questo. È l'unica
  // occorrenza di questa ricerca nel file, e il Task 10 — che tocca già questo
  // file per il varco all'appaiamento — la sostituisce con la funzione vera.
  const mine = series.data?.find((s) => s.annate.some((a) => a.leagueId === league.id)) ?? null

  const open = useMutation({
    mutationFn: async (): Promise<number> => {
      if (mine !== null) return mine.id
      return (await call('series.create', { name: league.name, adopt: league.id })).id
    },
    onSuccess: (seriesId) => {
      void queryClient.invalidateQueries({ queryKey: ['series.list'] })
      navigate(`/lega/nuova/${seriesId}`)
    },
    onError: (e) => setRefused(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE()),
  })

  if (!seasons.data || !series.data) return null

  /**
   * **Non «la più recente installata».** Sarebbe l'errore più naturale e
   * produrrebbe, nel caso normale, proprio lo stato che l'invariante 18 vieta:
   * finito il 2026-27 il listone 2027-28 non è ancora uscito, quindi la più
   * recente installata è *la stessa* che stai continuando.
   *
   * `dataset.list` risponde in ordine crescente, che è l'ordine che
   * `nextSeasonFor` vuole. Senza contenitore l'unica annata presa è questa.
   */
  const next = nextSeasonFor(
    seasons.data.map((s) => s.id),
    mine !== null ? mine.annate.map((a) => a.seasonId) : [league.seasonId],
  )

  return (
    <>
      {' · '}
      {refused === null ? (
        <button
          className="underline underline-offset-2 hover:text-fg disabled:opacity-40"
          disabled={open.isPending}
          onClick={() =>
            // Quando non c'è una stagione libera il gesto non apre il wizard: lo
            // dice. Cortesia, non la regola — chi arriva alla rotta per URL
            // trova la stessa frase, e `series.attach` rifiuta comunque una
            // stagione che questa lega ha già.
            next === null
              ? setRefused(notices.NO_NEXT_SEASON({ name: mine?.name ?? league.name }))
              : open.mutate()
          }
        >
          {open.isPending ? 'Apro…' : 'Continua l’anno prossimo'}
        </button>
      ) : (
        <span className="text-blocking">{refused}</span>
      )}
    </>
  )
}
```

- [ ] **Passo 9: typecheck e regressione**

```bash
cd /home/edoardocicognani/Code/fanta-help
npm run typecheck
npm test
```

Nessun test nuovo, quindi il totale deve restare quello di prima: un totale che **cala** è un file scartato, non una prova che manca.

- [ ] **Passo 10: il giro nell'app, nei due versi**

Lavora su una copia di `userData` — gli stati della lega vanno solo avanti, e la copia va messa in `<dir> (dev)`, non in `<dir>`, o l'app parte su un database nuovo e vuoto e `league.list` risponde `[]`:

```bash
cd /home/edoardocicognani/Code/fanta-help
rm -rf "/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/364eeb7d-c491-4581-a4ef-0d1fb74eb1ee/scratchpad/ud"
mkdir -p "/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/364eeb7d-c491-4581-a4ef-0d1fb74eb1ee/scratchpad/ud"
cp -R "$HOME/.config/Fanta Help (dev)" "/tmp/claude-1000/-home-edoardocicognani-Code-fanta-help/364eeb7d-c491-4581-a4ef-0d1fb74eb1ee/scratchpad/ud/Fanta Help (dev)"
bash .claude/skills/prova-pacchetto/run.sh dev
```

Il giro, con quattro listoni installati (2023-24 → 2026-27):

1. Crea con il wizard normale una lega **«Prova annate» sul 2023-24**, due squadre. Il titolo dice «Nuova lega», il bottone «Crea lega»: il verso non preimpostato non è cambiato.
2. Sulla vista Lega, «Continua l'anno prossimo». Deve nascere la serie e aprirsi `/lega/nuova/<id>`: titolo «Nuova annata», il campo lega non modificabile con «Prova annate», la stagione preimpostata **2026-27** — la più recente che la lega non ha — e nel menù **tre** voci, senza il 2023-24. Crea l'annata: si atterra su `/lega/<nuovo id>`.
3. Ripeti da lì: preimpostato 2025-26, poi 2024-25. Ogni volta il menù perde una voce. Questo è il verso che passa, e prova anche che l'invariante 18 non viene mai messa alla prova, perché la stagione proposta non è mai una che la lega ha.
4. **Il verso che deve fallire**: dalla quarta annata, con tutti e quattro i listoni presi, «Continua l'anno prossimo» non apre niente e stampa `NO_NEXT_SEASON` al posto del bottone. Aprendo a mano `#/lega/nuova/<id>` dell'URL, il wizard mostra la stessa frase e nessun campo.
5. `#/lega/nuova/99999` deve dire `SERIES_MISSING`.

Guidando dal protocollo DevTools ricorda che scrivere in un input col setter nativo non gli dà il fuoco: `el.focus()` prima di scrivere, e con la finestra non davanti un `focusout` emesso a mano. Chiudi l'app per PID esplicito, mai con `pkill -f`.

- [ ] **Passo 11: la copy**

Fai girare l'agente `revisore-copy` sui tre file toccati. I testi nuovi sono sette: la frase di `notices.NO_NEXT_SEASON` in `errors.ts`, e in interfaccia «Nuova annata», «Crea annata», «lega» come etichetta, «Le stagioni che questa lega ha già non sono in elenco.», «Apri l'annata», «Continua l'anno prossimo». Nessuno conta, ed è voluto — le due righe che conterebbero, quante annate ha già la lega e su quanti listoni, sono state scritte senza numero perché il numero non aggiunge niente e l'accordo sì.

- [ ] **Passo 12: il commit, in due comandi separati**

```bash
cd /home/edoardocicognani/Code/fanta-help
git add src/shared/errors.ts src/renderer/src/App.tsx src/renderer/src/features/leagues/Wizard.tsx src/renderer/src/features/leagues/LeagueView.tsx
```

```bash
cd /home/edoardocicognani/Code/fanta-help
git commit -m "$(cat <<'EOF'
Da un'annata si apre quella dopo, con la stagione che la lega non ha

Il contenitore nasce al volo adottando l'annata di partenza, e il wizard di
sempre si apre con la lega gia' scelta. La stagione preimpostata la sceglie
nextSeasonFor: «la piu' recente installata» avrebbe riproposto la stessa
annata che stai continuando, che e' proprio cio' che l'invariante 18 vieta.

La frase per quando non c'e' piu' un listone da continuare sta in notices e
non fra i codici: nessun servizio la solleva, ed e' la regola che il docblock
di notices scrive per esteso.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

Se il comando viene negato non è stato eseguito niente: guarda `git status` prima di rifare l'`add`.

---

### Task 10: La schermata di appaiamento

**File:**
- Crea: `src/renderer/src/features/leagues/pairing.ts`
- Crea: `src/renderer/src/features/leagues/pairing.test.ts`
- Crea: `src/renderer/src/features/leagues/PairingView.tsx`
- Modifica: `src/shared/errors.ts:568` (in fondo a `notices`, prima di `} as const`)
- Modifica: `src/renderer/src/App.tsx:10` (import) e `:52` (rotta)
- Modifica: `src/renderer/src/features/leagues/LeagueView.tsx:1,20,166-167` (il varco)
- Test: `src/renderer/src/features/leagues/pairing.test.ts`

**Interfacce:**
- Consuma: `canCarryFrom(team, ancestor): CarryCheck` da `@shared/domain` (Task 3) · i canali `team.pair` / `team.unpair`, entrambi `output: leagueDetail`, e `series.list` (Task 5-8) · il campo `carriedFromTeamId: number | null` che il Task 6 ha aggiunto a `teamRow` in `contracts.ts`, quindi presente su `LeagueDetail['teams'][number]` · i tipi `LeagueSeries` e `SeriesAnnata` da `@shared/types` · `call` / `IpcError` da `@/lib/ipc` · `errorMessages`, `notices` da `@shared/errors`.
- Produce, in `src/renderer/src/features/leagues/pairing.ts`, puri e senza import da `@/`:
  - `pairingScreen(current: PairingAnnata, earlier: readonly PairingAnnata[]): PairingScreen`
  - `earlierAnnate<A extends { leagueId: number; seasonId: string }>(series, league): A[]`
  - `seriesOf(list: readonly LeagueSeries[], leagueId: number): LeagueSeries | null` — «la serie a cui un'annata appartiene», cioè il `find((s) => s.annate.some((a) => a.leagueId === id))` che senza un posto suo viene riscritto a mano da ogni schermata che ne ha bisogno. **Il Task 12 lo consuma invece di riscriverlo**: il suo `useSeriesOf` in `features/comparison/frame.tsx` è l'involucro `useQuery` attorno a questa funzione, non una seconda copia della ricerca. Il Task 9 arriva prima e la scrive ancora a mano dentro `ContinueNextYear`, che è l'unico duplicato accettato — da qui in avanti la forma canonica è questa. Il Task 11 non lo tocca: risale alla serie nel main, in SQL.
- Produce: la rotta `/lega/:id/appaiamento`.
- Produce: `Link` nell'import di `react-router-dom` in `LeagueView.tsx:3` — oggi quella riga è `import { useNavigate, useParams } from 'react-router-dom'`, e il Passo 6 ci aggiunge `Link`. **Il Task 12 non deve rifarlo**: quando arriva, `Link` è già importato.
- Produce: le quattro frasi `PAIRING_UNPAIRED`, `PAIRING_RETIRING`, `PAIRING_UNDECIDED` e `PAIRING_FIRST_YEAR` in `notices`.

---

- [ ] **Passo 1: Le quattro frasi in `notices`, che sono le uniche che contano**

In `src/shared/errors.ts`, subito prima della riga `} as const` che chiude `notices` (oggi la 569, dopo `MORE_RESULTS`):

```ts
  /**
   * Quante squadre dell'annata aspettano ancora una decisione, in cima alla
   * schermata di appaiamento.
   *
   * Lo zero non è un ramo di cortesia: è **l'unico** stato in cui le squadre
   * passate rimaste fuori smettono di essere «nessuno ha ancora deciso» e
   * diventano «si ritira», quindi questa frase è anche quella che spiega perché
   * l'elenco più sotto ha cambiato nome. Vedi `pairingScreen`.
   *
   * Il verbo concorda con la cifra e non solo il sostantivo: «1 squadra
   * aspettano» è esattamente il difetto che il CLAUDE.md dice già uscito tre
   * volte, un passo più in là — là era l'aggettivo, qua è il verbo.
   */
  PAIRING_UNPAIRED: (p: { n: number }) =>
    p.n === 0
      ? 'Ogni squadra ha la sua antenata.'
      : p.n === 1
        ? '1 squadra aspetta ancora una decisione.'
        : `${p.n} squadre aspettano ancora una decisione.`,
  /**
   * Il «filo di lunghezza uno»: una squadra di un'annata precedente che nessuno
   * continua, quando non resta più niente da decidere.
   *
   * Nessun ramo per lo zero, come per `ANOMALIES_OPEN`: chi la chiama mostra la
   * sezione solo quando l'elenco ha qualcosa dentro, e un ramo che nessun dato
   * raggiunge è una riga che finge di esserci.
   *
   * Il possessivo concorda con la cifra insieme al verbo — «le sue annate»
   * contro «le loro» — ed è la metà che si dimentica, perché sta due parole
   * dopo il sostantivo che il ramo singolare stava già sistemando.
   */
  PAIRING_RETIRING: (p: { n: number }) =>
    p.n === 1
      ? '1 squadra si ritira: le sue annate passate restano nei confronti.'
      : `${p.n} squadre si ritirano: le loro annate passate restano nei confronti.`,
  /**
   * Le stesse squadre di `PAIRING_RETIRING`, ma finché una squadra di
   * quest'annata è ancora senza antenata: possono ancora essere scelte, quindi
   * dire che si ritirano sarebbe spacciare per una decisione il fatto che
   * nessuno ha ancora deciso. È la differenza che la spec §6 chiede di non far
   * confondere: l'assenza di dati e l'assenza di lavoro.
   *
   * Nessun ramo per lo zero, per la ragione di qui sopra.
   */
  PAIRING_UNDECIDED: (p: { n: number }) =>
    p.n === 1
      ? '1 squadra delle annate precedenti non è ancora stata continuata, e nessuno ha detto che si ritira.'
      : `${p.n} squadre delle annate precedenti non sono ancora state continuate, e nessuno ha detto che si ritirano.`,
  /**
   * Lo stato vuoto della schermata: un invito ad agire, documento 2 §8.
   *
   * Raggiungibile anche se il varco nella scheda della lega compare solo quando
   * un'annata precedente c'è: un segnalibro, o il tasto indietro dopo un
   * `series.detach` che ha appena tolto l'unica annata alle spalle.
   */
  PAIRING_FIRST_YEAR: () =>
    'Questa è la prima annata della lega: continua la lega l’anno prossimo e qui potrai appaiare le squadre.',
```

- [ ] **Passo 2: La derivazione pura**

Crea `src/renderer/src/features/leagues/pairing.ts`:

```ts
import { canCarryFrom } from '@shared/domain'
import type { LeagueSeries } from '@shared/types'

/**
 * Cosa la schermata di appaiamento mostra, calcolato invece che disegnato.
 *
 * Sta qui e non dentro il componente per la ragione di `search.ts` e di
 * `objectives.ts`: è una derivazione su DTO che arrivano dall'IPC, quindi non
 * appartiene a `shared/domain.ts` — nessun servizio del main la chiama — ma è
 * pura, e pura vuol dire che Vitest la esercita senza montare niente. La regola
 * del guardrail è chi la chiama, non quanto è pura.
 *
 * **La distinzione che questo file esiste per fare.** Una squadra di un'annata
 * precedente che nessuno continua è, secondo la spec §6, un «filo di lunghezza
 * uno»: si è ritirata, e le sue annate passate restano nei confronti. Ma finché
 * una squadra di quest'annata è ancora senza antenata, quella stessa squadra
 * passata può ancora essere scelta — chiamarla «ritirata» sarebbe spacciare per
 * una decisione il fatto che nessuno ha deciso. Quindi le due liste sono
 * disgiunte e la stessa riga cade nell'una o nell'altra a seconda di
 * `unpaired`: `retiring` quando non resta niente da decidere, `undecided`
 * finché resta. Nessun campo nuovo nel database, e nessun giudizio inventato.
 */

export type PairingTeam = {
  id: number
  name: string
  color: string | null
  /** L'antenata scelta, o null: nessuno ha ancora deciso. */
  carriedFromTeamId: number | null
}

export type PairingAnnata = {
  leagueId: number
  seasonId: string
  seasonLabel: string
  teams: readonly PairingTeam[]
}

/** Una squadra di un'annata precedente, con l'annata da cui viene. */
export type Ancestor = {
  teamId: number
  name: string
  color: string | null
  seasonLabel: string
}

export type Candidate = Ancestor & {
  /**
   * Il nome della squadra che la porta già, o null se è libera. Invariante 20:
   * una squadra è antenata di al più una squadra, e il conto si fa su **tutte**
   * le annate della lega, non solo su questa.
   */
  takenBy: string | null
}

export type PairingRow = {
  team: PairingTeam
  /** Risolta sull'elenco delle annate precedenti caricate, o null. */
  ancestor: Ancestor | null
}

export type PairingScreen = {
  rows: PairingRow[]
  /** Tutte le squadre delle annate precedenti, dalla più recente. */
  candidates: Candidate[]
  /** Chi nessuno continua, quando non resta niente da decidere. */
  retiring: Ancestor[]
  /** Gli stessi, finché una squadra di quest'annata è senza antenata. */
  undecided: Ancestor[]
  unpaired: number
}

/**
 * `earlier` deve contenere **ogni** annata precedente della lega già caricata,
 * non solo quelle che interessano: `takenBy` e `retiring` si calcolano per
 * differenza, e un'annata mancante farebbe apparire libera un'antenata che non
 * lo è. Il componente chiama questa funzione solo quando tutte le query sono
 * riuscite.
 */
export function pairingScreen(
  current: PairingAnnata,
  earlier: readonly PairingAnnata[],
): PairingScreen {
  // Dalla più recente: nel caso normale l'antenata è quella dell'anno scorso, e
  // un elenco che si apre sul 2023-24 mette la scelta comune in fondo.
  const past = [...earlier].sort((a, b) => b.seasonId.localeCompare(a.seasonId))

  const ancestors = new Map<number, Ancestor>()
  for (const annata of past) {
    for (const team of annata.teams) {
      ancestors.set(team.id, {
        teamId: team.id,
        name: team.name,
        color: team.color,
        seasonLabel: annata.seasonLabel,
      })
    }
  }

  // Chi porta chi, su tutte le annate: una squadra del 2024-25 già continuata
  // nel 2025-26 non è libera nemmeno per il 2026-27.
  const claimedBy = new Map<number, string>()
  for (const annata of [current, ...past]) {
    for (const team of annata.teams) {
      if (team.carriedFromTeamId !== null) claimedBy.set(team.carriedFromTeamId, team.name)
    }
  }

  const rows: PairingRow[] = current.teams.map((team) => ({
    team,
    ancestor:
      team.carriedFromTeamId === null ? null : (ancestors.get(team.carriedFromTeamId) ?? null),
  }))

  // Sul campo, non sulla riga risolta: un id che questa schermata non riesce a
  // risolvere è un caricamento incompleto, non una squadra su cui nessuno ha
  // deciso — e contarlo fra i non appaiati ribalterebbe `retiring`/`undecided`
  // per l'intera schermata.
  const unpaired = current.teams.filter((t) => t.carriedFromTeamId === null).length

  const unclaimed = [...ancestors.values()].filter((a) => !claimedBy.has(a.teamId))

  return {
    rows,
    candidates: [...ancestors.values()].map((a) => ({
      ...a,
      takenBy: claimedBy.get(a.teamId) ?? null,
    })),
    retiring: unpaired === 0 ? unclaimed : [],
    undecided: unpaired === 0 ? [] : unclaimed,
    unpaired,
  }
}

/** La serie a cui un'annata appartiene, o null se quella lega vive un anno solo. */
export function seriesOf(list: readonly LeagueSeries[], leagueId: number): LeagueSeries | null {
  return list.find((s) => s.annate.some((a) => a.leagueId === leagueId)) ?? null
}

/**
 * Le annate da cui questa può ereditare, filtrate con la **stessa** funzione che
 * il servizio userà per rifiutare: `canCarryFrom`. Due prove di «precedente»
 * scritte separatamente sono la premessa del difetto che il CLAUDE.md racconta
 * su `trim` contro `normalizeName` — qui l'interfaccia offrirebbe una scelta che
 * il servizio poi respinge.
 *
 * Generica sulla forma dell'annata perché due chiamanti ne vogliono due pezzi
 * diversi: la scheda della lega conta e basta, la schermata di appaiamento ha
 * bisogno anche di `seasonLabel`.
 */
export function earlierAnnate<A extends { leagueId: number; seasonId: string }>(
  series: { id: number; annate: readonly A[] } | null,
  league: { id: number; seasonId: string },
): A[] {
  if (series === null) return []
  return series.annate.filter(
    (a) =>
      canCarryFrom(
        { leagueId: league.id, seriesId: series.id, seasonId: league.seasonId },
        { leagueId: a.leagueId, seriesId: series.id, seasonId: a.seasonId },
      ).ok,
  )
}
```

- [ ] **Passo 3: I test, e la prova che scattano**

Crea `src/renderer/src/features/leagues/pairing.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { earlierAnnate, pairingScreen, seriesOf, type PairingAnnata } from './pairing'
import type { LeagueSeries } from '@shared/types'

/**
 * Il fissato è la forma che la spec §0 nomina per prima: una lega a tre squadre
 * nel 2025-26 che l'anno dopo ne ha due, perché una si ritira. Non inventato per
 * comodità — è il caso su cui l'utente ha chiesto la flessibilità.
 */
const past: PairingAnnata = {
  leagueId: 3,
  seasonId: '2025-26',
  seasonLabel: 'Serie A 2025/26',
  teams: [
    { id: 30, name: 'Gambe Grosse', color: '#C67DBD', carriedFromTeamId: null },
    { id: 31, name: 'Notte Fonda', color: '#7DA7C6', carriedFromTeamId: null },
    { id: 32, name: 'Anonima Sequestri', color: '#C6A87D', carriedFromTeamId: null },
  ],
}

const current = (pairs: Record<number, number | null>): PairingAnnata => ({
  leagueId: 4,
  seasonId: '2026-27',
  seasonLabel: 'Serie A 2026/27',
  teams: [
    { id: 40, name: 'Gambe Grosse', color: '#C67DBD', carriedFromTeamId: pairs[40] ?? null },
    { id: 41, name: 'Notte Fonda', color: '#7DA7C6', carriedFromTeamId: pairs[41] ?? null },
  ],
})

describe('pairingScreen', () => {
  it('risolve l’antenata scelta con il suo nome e la sua annata', () => {
    const screen = pairingScreen(current({ 40: 30 }), [past])
    expect(screen.rows[0].ancestor).toEqual({
      teamId: 30,
      name: 'Gambe Grosse',
      color: '#C67DBD',
      seasonLabel: 'Serie A 2025/26',
    })
    expect(screen.rows[1].ancestor).toBeNull()
  })

  it('nomina chi porta già un’antenata, e lascia libere le altre', () => {
    const screen = pairingScreen(current({ 40: 30 }), [past])
    expect(screen.candidates.map((c) => [c.teamId, c.takenBy])).toEqual([
      [30, 'Gambe Grosse'],
      [31, null],
      [32, null],
    ])
  })

  // Le due metà della distinzione della spec §6, provate nei due versi: una sola
  // delle due passerebbe anche con la condizione rovesciata.
  it('finché una squadra è senza antenata, chi resta fuori è «non deciso»', () => {
    const screen = pairingScreen(current({ 40: 30 }), [past])
    expect(screen.unpaired).toBe(1)
    expect(screen.undecided.map((a) => a.name)).toEqual(['Notte Fonda', 'Anonima Sequestri'])
    expect(screen.retiring).toEqual([])
  })

  it('quando non resta niente da decidere, chi resta fuori si ritira', () => {
    const screen = pairingScreen(current({ 40: 30, 41: 31 }), [past])
    expect(screen.unpaired).toBe(0)
    expect(screen.retiring.map((a) => a.name)).toEqual(['Anonima Sequestri'])
    expect(screen.undecided).toEqual([])
  })

  it('un’antenata presa da un’altra annata della lega non è libera qui', () => {
    const older: PairingAnnata = {
      leagueId: 2,
      seasonId: '2024-25',
      seasonLabel: 'Serie A 2024/25',
      teams: [{ id: 20, name: 'Gambe Grosse', color: null, carriedFromTeamId: null }],
    }
    const middle: PairingAnnata = { ...past, teams: [{ ...past.teams[0], carriedFromTeamId: 20 }, past.teams[1], past.teams[2]] }
    const screen = pairingScreen(current({}), [middle, older])
    expect(screen.candidates.find((c) => c.teamId === 20)?.takenBy).toBe('Gambe Grosse')
    expect(screen.undecided.map((a) => a.teamId)).toEqual([30, 31, 32])
  })

  it('elenca le candidate dall’annata più recente', () => {
    const older: PairingAnnata = {
      leagueId: 2,
      seasonId: '2024-25',
      seasonLabel: 'Serie A 2024/25',
      teams: [{ id: 20, name: 'Vecchia Guardia', color: null, carriedFromTeamId: null }],
    }
    // Passate nell'ordine sbagliato apposta: è la funzione a ordinarle.
    const screen = pairingScreen(current({}), [older, past])
    expect(screen.candidates.map((c) => c.seasonLabel)).toEqual([
      'Serie A 2025/26',
      'Serie A 2025/26',
      'Serie A 2025/26',
      'Serie A 2024/25',
    ])
  })
})

const SERIES: LeagueSeries[] = [
  {
    id: 1,
    uuid: 'aa',
    name: 'Fanta fotta',
    annate: [
      { leagueId: 2, seasonId: '2024-25', seasonLabel: 'Serie A 2024/25', status: 'closed', teamCount: 1 },
      { leagueId: 3, seasonId: '2025-26', seasonLabel: 'Serie A 2025/26', status: 'closed', teamCount: 3 },
      { leagueId: 4, seasonId: '2026-27', seasonLabel: 'Serie A 2026/27', status: 'auction', teamCount: 2 },
    ],
    updatedAt: 0,
  },
]

describe('earlierAnnate', () => {
  it('tiene le annate precedenti della stessa lega, e non quella corrente', () => {
    const found = earlierAnnate(seriesOf(SERIES, 4), { id: 4, seasonId: '2026-27' })
    expect(found.map((a) => a.leagueId)).toEqual([2, 3])
  })

  it('la prima annata non ne ha nessuna', () => {
    expect(earlierAnnate(seriesOf(SERIES, 2), { id: 2, seasonId: '2024-25' })).toEqual([])
  })

  it('una lega fuori serie non ne ha nessuna', () => {
    expect(earlierAnnate(seriesOf(SERIES, 99), { id: 99, seasonId: '2026-27' })).toEqual([])
  })
})
```

Poi:

```bash
npm test -- pairing
```

E il giro che il CLAUDE.md impone, perché due liste disgiunte calcolate dalla stessa condizione sono esattamente il posto dove una guardia può non scattare — rompi la condizione a mano nei due versi e guarda **quali** prove cadono e quante ne gira Vitest in tutto (un file che non compila mostra *meno* test, non test rossi):

Il file è nato in questo task, quindi a questo punto è **non tracciato**: `git checkout <percorso>` su un file che git non conosce non ripristina niente, risponde `pathspec ... did not match any file(s) known to git` ed esce 1 — provato. Si mette prima nell'indice, e allora `git checkout --` lo rimette da lì. L'indice serve comunque al Passo 8.

```bash
git add src/renderer/src/features/leagues/pairing.ts
grep -c "retiring: unpaired === 0" src/renderer/src/features/leagues/pairing.ts   # deve dire 1
perl -pi -e "s/retiring: unpaired === 0 \? unclaimed : \[\],/retiring: unclaimed,/" src/renderer/src/features/leagues/pairing.ts
git diff --stat src/renderer/src/features/leagues/pairing.ts   # non vuoto: la mutazione è avvenuta
npm test -- pairing   # deve cadere «finché una squadra è senza antenata…»
git checkout -- src/renderer/src/features/leagues/pairing.ts
grep -c "undecided: unpaired === 0" src/renderer/src/features/leagues/pairing.ts   # deve dire 1
perl -pi -e "s/undecided: unpaired === 0 \? \[\] : unclaimed,/undecided: unclaimed,/" src/renderer/src/features/leagues/pairing.ts
git diff --stat src/renderer/src/features/leagues/pairing.ts
npm test -- pairing   # deve cadere «quando non resta niente da decidere…»
git checkout -- src/renderer/src/features/leagues/pairing.ts
```

I due `grep -c` e il `git diff --stat` sono lì per la ragione del CLAUDE.md: una mutazione che non combacia lascia il file intatto, i test verdi, e la guardia sembra provata quando invece non è stato mutato niente.

- [ ] **Passo 4: La schermata**

Crea `src/renderer/src/features/leagues/PairingView.tsx`:

```tsx
import { useEffect, useState } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { call, IpcError } from '@/lib/ipc'
import { useLeagueStore } from '@/stores/league'
import { errorMessages, notices } from '@shared/errors'
import type { LeagueDetail } from '@shared/types'
import {
  earlierAnnate,
  pairingScreen,
  seriesOf,
  type Candidate,
  type PairingAnnata,
  type PairingRow,
} from './pairing'

/**
 * «Appaia le squadre»: la schermata separata e facoltativa della spec §6.
 *
 * **Non riusa `TeamRows`**, ed è una scelta, non una dimenticanza. Quel
 * componente serve già due montaggi — il wizard in memoria e la scheda della
 * lega via IPC — e un componente riusato porta con sé le sue *regole*, non solo
 * il suo aspetto: `locked` e `frozen` derivati da `league.status`, e
 * `team.create` / `team.reorder` che passano `leagueId`. Qui non si modificano
 * squadre e serve che funzioni proprio dove `frozen` è vero, perché l'utente ha
 * chiesto di poter appaiare **anche ad asta finita**: l'invariante 13 nomina tre
 * tabelle e `team_lineage` non è fra loro. Un `TeamRows` con un terzo montaggio
 * avrebbe spento i controlli su una lega `closed` con il typecheck verde.
 *
 * **Non è nella barra laterale.** Le sezioni di `AppShell` sono le stanze che
 * ogni lega ha; questa esiste solo per un'annata che ne ha una alle spalle, e
 * una voce spenta per tutte le altre prometterebbe una stanza che per la
 * maggior parte delle leghe non c'è. Il varco è nella scheda della lega, dove
 * la condizione si può leggere.
 */
export default function PairingView(): JSX.Element {
  const params = useParams()
  const id = window.Number(params.id)
  const setActive = useLeagueStore((s) => s.setActiveLeague)

  const league = useQuery({
    queryKey: ['league.get', id],
    queryFn: () => call('league.get', { id }),
    enabled: Number.isInteger(id),
  })

  useEffect(() => {
    if (Number.isInteger(id)) setActive(id)
  }, [id, setActive])

  if (league.isPending) return <Frame>{null}</Frame>

  if (league.isError) {
    return (
      <Frame>
        <p className="text-base text-blocking">
          {league.error instanceof IpcError ? league.error.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </Frame>
    )
  }

  if (league.data === null) {
    return (
      <Frame>
        <p className="text-base text-fg-muted">{errorMessages.LEAGUE_MISSING()}</p>
      </Frame>
    )
  }

  return <Loaded league={league.data} />
}

function Loaded({ league }: { league: LeagueDetail }): JSX.Element {
  const queryClient = useQueryClient()
  const series = useQuery({ queryKey: ['series.list'], queryFn: () => call('series.list') })

  const earlier = earlierAnnate(seriesOf(series.data ?? [], league.id), league)

  // Una query per annata precedente, sulla **stessa** chiave che la scheda della
  // lega usa: aprire un'annata dopo averla vista qui non ricarica niente.
  const details = useQueries({
    queries: earlier.map((annata) => ({
      queryKey: ['league.get', annata.leagueId],
      queryFn: () => call('league.get', { id: annata.leagueId }),
    })),
  })

  const [refusal, setRefusal] = useState<string | null>(null)

  /**
   * Rimonta l'elenco dopo un rifiuto, come fa `LeagueView` con le righe squadra
   * — e qui c'è una ragione in più, che riguarda i `<select>`. Il valore di ogni
   * campo viene dalla cache, quindi un rifiuto normalmente lo riporta al posto
   * suo alla prima resa. Ma due rifiuti identici di fila non cambiano lo stato,
   * React salta la resa, e il DOM resta a mostrare l'opzione che il servizio ha
   * appena respinto — con l'errore stampato sopra.
   */
  const [resync, setResync] = useState(0)

  async function run(work: () => Promise<LeagueDetail>): Promise<void> {
    setRefusal(null)
    try {
      const next = await work()
      // Le mutazioni rispondono con l'annata intera: si scrive la cache invece
      // di invalidarla, così l'elenco non sfarfalla fra risposta e refetch.
      queryClient.setQueryData(['league.get', next.id], next)
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setResync((n) => n + 1)
    }
  }

  const header = (
    <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h1 className="font-display text-heading font-medium">Appaia le squadre</h1>
      <span className="text-base text-fg-muted">
        {league.name} · {league.seasonLabel}
      </span>
      <Link
        to={`/lega/${league.id}`}
        className="ml-auto text-base text-fg-muted underline underline-offset-2 hover:text-fg"
      >
        Torna alla lega
      </Link>
    </header>
  )

  if (series.isPending || details.some((d) => d.isPending)) return <Frame>{header}</Frame>

  if (series.isError || details.some((d) => d.isError)) {
    return (
      <Frame>
        {header}
        <p className="mt-4 text-base text-blocking">{errorMessages.IPC_UNAVAILABLE()}</p>
      </Frame>
    )
  }

  if (earlier.length === 0) {
    return (
      <Frame>
        {header}
        <p className="mt-6 text-base text-fg-muted">{notices.PAIRING_FIRST_YEAR()}</p>
      </Frame>
    )
  }

  // Un'annata cancellata mentre la schermata era aperta risponde null: si toglie
  // dall'elenco invece di far cadere la resa. Le sue squadre spariscono dalle
  // candidate, che è quello che è successo davvero.
  const loaded = details
    .map((d) => d.data)
    .filter((d): d is LeagueDetail => d !== null && d !== undefined)
    .map(toAnnata)

  const screen = pairingScreen(toAnnata(league), loaded)

  return (
    <Frame>
      {header}

      <p className="mt-2 max-w-prose text-base text-fg-muted">
        Per ogni squadra scegli l’antenata: la stessa squadra in un’annata precedente. Si rifà
        quando vuoi, anche ad asta finita.
      </p>

      {refusal && <p className="mt-4 text-base text-blocking">{refusal}</p>}

      <section className="mt-8">
        <h2 className="text-title font-medium">Squadre di quest’annata</h2>
        <p className="mt-1 text-base text-fg-muted">
          {notices.PAIRING_UNPAIRED({ n: screen.unpaired })}
        </p>

        <ul key={resync} className="mt-3 divide-y divide-line border-y border-line">
          {screen.rows.map((row) => (
            <Row
              key={row.team.id}
              row={row}
              candidates={screen.candidates}
              onPick={(carriedFromTeamId) =>
                void run(() =>
                  carriedFromTeamId === null
                    ? call('team.unpair', { teamId: row.team.id })
                    : call('team.pair', { teamId: row.team.id, carriedFromTeamId }),
                )
              }
            />
          ))}
        </ul>
      </section>

      {/* Le due sezioni sono disgiunte per costruzione — vedi `pairingScreen` —
          e sono la distinzione che la spec §6 chiede: una squadra che si ritira
          è un filo finito, una su cui nessuno ha deciso è lavoro che manca. */}
      {screen.retiring.length > 0 && (
        <section className="mt-10">
          <h2 className="text-title font-medium">Squadre che si ritirano</h2>
          <p className="mt-1 text-base text-fg-muted">
            {notices.PAIRING_RETIRING({ n: screen.retiring.length })}
          </p>
          <PastList teams={screen.retiring} />
        </section>
      )}

      {screen.undecided.length > 0 && (
        <section className="mt-10">
          <h2 className="text-title font-medium">Squadre in attesa di una decisione</h2>
          <p className="mt-1 text-base text-fg-muted">
            {notices.PAIRING_UNDECIDED({ n: screen.undecided.length })}
          </p>
          <PastList teams={screen.undecided} />
        </section>
      )}
    </Frame>
  )
}

/**
 * Una riga: la squadra, il selettore dell'antenata, e lo stato in chiaro.
 *
 * Lo stato è scritto oltre che disegnato. Il pallino pieno contro il pallino
 * vuoto è l'unico segnale visivo, e il documento 7 chiude i significati
 * cromatici a due — l'ambra al denaro, il verde-acqua agli obiettivi — quindi
 * qui non c'è colore da prendere in prestito, e un pallino solo direbbe
 * qualcosa a chi lo vede e niente a tutti gli altri.
 */
function Row({
  row,
  candidates,
  onPick,
}: {
  row: PairingRow
  candidates: readonly Candidate[]
  onPick: (carriedFromTeamId: number | null) => void
}): JSX.Element {
  const chosen = row.team.carriedFromTeamId

  return (
    <li className="flex h-10 items-center gap-3 px-2">
      <span
        className="size-3 shrink-0 rounded-sm border border-line"
        style={{ backgroundColor: row.team.color ?? 'transparent' }}
        aria-hidden="true"
      />
      {/* `min-w-0` sul contenitore flex, o `truncate` non tronca: dentro una
          catena di elementi flex nessuno costringe la larghezza e il nome tiene
          la sua misura intrinseca, spingendo il selettore fuori dalla riga. */}
      <span className="w-44 min-w-0 truncate">{row.team.name}</span>

      <select
        className="min-w-0 flex-1 truncate rounded-md border border-line bg-surface px-2 py-1 text-base"
        value={chosen ?? ''}
        aria-label={`Antenata di ${row.team.name}`}
        onChange={(e) => onPick(e.target.value === '' ? null : window.Number(e.target.value))}
      >
        <option value="">— da decidere —</option>
        {candidates.map((c) => {
          // Cortesia, non la regola: il servizio rifiuta comunque con
          // CARRY_ANCESTOR_TAKEN. La sua è ancora scegliibile, o cambiare idea
          // su un'altra riga passerebbe da un'opzione spenta.
          const taken = c.takenBy !== null && c.teamId !== chosen
          return (
            <option key={c.teamId} value={c.teamId} disabled={taken}>
              {c.name} · {c.seasonLabel}
              {taken ? ` — già continuata da ${c.takenBy}` : ''}
            </option>
          )
        })}
      </select>

      <span className="flex w-32 shrink-0 items-center justify-end gap-1.5 text-base text-fg-muted">
        <span
          className={`size-1.5 rounded-full ${chosen === null ? 'border border-fg-muted' : 'bg-fg-muted'}`}
          aria-hidden="true"
        />
        {chosen === null ? 'da decidere' : 'appaiata'}
      </span>
    </li>
  )
}

function PastList({ teams }: { teams: readonly { teamId: number; name: string; color: string | null; seasonLabel: string }[] }): JSX.Element {
  return (
    <ul className="mt-3 divide-y divide-line border-y border-line">
      {teams.map((team) => (
        <li key={team.teamId} className="flex h-9 items-center gap-3 px-2">
          <span
            className="size-3 shrink-0 rounded-sm border border-line"
            style={{ backgroundColor: team.color ?? 'transparent' }}
            aria-hidden="true"
          />
          <span className="w-44 min-w-0 truncate">{team.name}</span>
          <span className="text-base text-fg-muted">{team.seasonLabel}</span>
        </li>
      ))}
    </ul>
  )
}

/** Da DTO dell'IPC alla forma stretta che la derivazione pura vuole. */
function toAnnata(league: LeagueDetail): PairingAnnata {
  return {
    leagueId: league.id,
    seasonId: league.seasonId,
    seasonLabel: league.seasonLabel,
    teams: league.teams.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      carriedFromTeamId: t.carriedFromTeamId,
    })),
  }
}

function Frame({ children }: { children: React.ReactNode }): JSX.Element {
  return <div className="mx-auto max-w-4xl px-6 py-8">{children}</div>
}
```

- [ ] **Passo 5: La rotta**

In `src/renderer/src/App.tsx`, dopo `import LeagueView …` (riga 10):

```tsx
import PairingView from './features/leagues/PairingView'
```

e fra la rotta `/lega/:id` e `/lega/:id/obiettivi` (riga 52):

```tsx
              {/* Facoltativa e fuori dalla barra laterale: esiste solo per
                  un'annata che ne ha una alle spalle. Vedi PairingView. */}
              <Route path="/lega/:id/appaiamento" element={<PairingView />} />
```

- [ ] **Passo 6: Il varco dalla scheda della lega**

In `src/renderer/src/features/leagues/LeagueView.tsx`, riga 3, aggiungi `Link` all'import di react-router-dom:

```tsx
import { Link, useNavigate, useParams } from 'react-router-dom'
```

Dopo l'import di `TeamRows` (riga 20):

```tsx
import { earlierAnnate, seriesOf } from './pairing'
```

Dentro `Loaded`, accanto alla query delle stagioni:

```tsx
  const series = useQuery({ queryKey: ['series.list'], queryFn: () => call('series.list') })
  // La stessa funzione che la schermata di appaiamento usa per costruire le
  // candidate: il varco compare esattamente quando dietro c'è qualcosa da
  // scegliere. Con due prove di «annata precedente» scritte separatamente, un
  // link acceso su una schermata vuota sarebbe una promessa a vuoto.
  const earlier = earlierAnnate(seriesOf(series.data ?? [], league.id), league)
```

E l'intestazione della sezione Squadre (righe 166-167) diventa:

```tsx
      <section className="mt-8">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 className="text-title font-medium">Squadre</h2>
          {earlier.length > 0 && (
            <Link
              to={`/lega/${league.id}/appaiamento`}
              className="text-base text-fg-muted underline underline-offset-2 hover:text-fg"
            >
              Appaia le squadre
            </Link>
          )}
        </div>
```

- [ ] **Passo 7: Typecheck, test, e la prova nell'app**

```bash
npm run typecheck && npm test
```

Poi l'app, sul fissato pluriennale del Task 4 — il database di sviluppo non lo può mostrare, ha quattro leghe tutte sul 2026-27 e zero annate multiple:

```bash
npx tsx tools/fixtures/multi-annata.ts
bash .claude/skills/prova-pacchetto/run.sh dev
```

Sei cose da guardare, e sono tutte casi che il typecheck non vede:

1. Aprire l'annata **cristallizzata** della lega di prova e cliccare «Appaia le squadre»: i selettori devono funzionare. È il motivo per cui questa schermata non riusa `TeamRows`.
2. Disfare un appaiamento e rifarlo: l'elenco «si ritirano» / «in attesa» deve cambiare intestazione quando l'ultima squadra passa da «da decidere» ad «appaiata».
3. Con una squadra sola non appaiata, la frase in cima deve dire «1 squadra aspetta» — al singolare, verbo compreso — e con zero «Ogni squadra ha la sua antenata.».
4. Scegliere due volte la stessa antenata su due righe: l'opzione dev'essere spenta sulla seconda, e forzandola (`el.disabled = false` da DevTools) il rifiuto che compare dev'essere `CARRY_ANCESTOR_TAKEN` con il nome dentro — non «Errore sconosciuto», che vorrebbe dire che il servizio lascia sfuggire un `UNIQUE constraint failed`.
5. Dopo un rifiuto, il selettore deve tornare da solo sull'opzione salvata. Provarlo **due volte di fila con lo stesso rifiuto**: è il caso in cui la sola resa non basta ed entra in gioco `resync`.
6. Un'annata senza annate precedenti: il varco non deve comparire nella scheda della lega, e arrivandoci per URL la schermata deve dire `PAIRING_FIRST_YEAR`.

Guidando dal protocollo DevTools, ricordarsi che la prima riga del `<ul>` è vera (qui non c'è virtualizzatore) ma che `document.querySelectorAll('select')[0]` è il selettore di lega della barra laterale, non il primo di questa pagina.

- [ ] **Passo 8: Commit, in due comandi separati**

```bash
git add src/renderer/src/features/leagues/pairing.ts src/renderer/src/features/leagues/pairing.test.ts src/renderer/src/features/leagues/PairingView.tsx src/renderer/src/features/leagues/LeagueView.tsx src/renderer/src/App.tsx src/shared/errors.ts
```

```bash
git commit -m "$(cat <<'EOF'
Chi si ritira e chi non ha ancora deciso non sono la stessa squadra

La schermata di appaiamento è sua e non riusa TeamRows: quel componente
porta locked e frozen da league.status, e qui serve che funzioni proprio
a lega chiusa. Le due liste delle annate passate sono disgiunte e la
condizione che le separa è provata nei due versi.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 11: Il prezzo storico, durante l'asta

**File:**
- Crea: `src/main/services/price-history.ts` — **due funzioni esportate**: `readSeriesPurchases` (il giunto, che il Task 12 consuma) e `priceHistory` (il confronto 3, suo primo consumatore)
- Crea: `src/renderer/src/components/PastPrices.tsx`
- Modifica: `src/shared/domain.ts:1779` (in fondo, funzione pura nuova)
- Modifica: `src/shared/domain.test.ts:1-40` (import) e in fondo al file
- Modifica: `src/shared/contracts.ts:127` (forma `pastPrice`) e `src/shared/contracts.ts:1302` (canale)
- Modifica: `src/shared/types.ts:46`
- Modifica: `src/shared/errors.ts:565` (dentro `notices`, prima di `MORE_RESULTS`)
- Modifica: `src/main/ipc/handlers.ts:38` (import) e `src/main/ipc/handlers.ts:375` (handler)
- Modifica: `src/renderer/src/features/auction/AuctionView.tsx:1`, `:178-181`, `:431-446`
- Modifica: `src/renderer/src/features/auction/AssignPanel.tsx:9`, `:49-62`, `:103`, `:463-477`
- Modifica: `src/renderer/src/features/review/ReviewView.tsx:1`, `:17`, `:116-120`, `:442` — **il pannello ha due siti di montaggio**, e una prop obbligatoria aggiunta in un solo posto non compila
- Modifica: `src/renderer/src/features/players/PlayersView.tsx:184`, `:664-680`
- Modifica: `src/renderer/src/features/players/PlayerDetail.tsx:17-24`, `:65-72`, `:211`
- Modifica: `docs/03-architettura.md:275` (il conteggio) e `docs/03-architettura.md:285-300` (l'elenco)
- Test: `src/shared/domain.test.ts` (Vitest) · harness `/prova-servizio` per il servizio · misura di latenza nell'app in esecuzione

**Interfacce:**
- Consuma: `league.seriesId: integer | null` e la tabella `leagueSeries` di `src/main/db/schema.ts` (Task migrazione) · il fissato pluriennale `tools/fixtures/multi-annata.ts` e lo script `npm run fixture:multi-annata` del Task 4 · `Db` da `src/main/db/client.ts` · `ClassicRole` da `src/shared/domain.ts` · `raise` e `notices` da `src/shared/errors.ts` · `Figure` da `src/renderer/src/components/Figure.tsx` · `call` da `src/renderer/src/lib/ipc.ts`
- Produce:
  - `src/shared/domain.ts`: `export function byPlayerNewestFirst<T extends { playerId: number; seasonId: string }>(rows: readonly T[]): Map<number, T[]>`
  - `src/shared/contracts.ts`: `'series.priceHistory': { input: z.object({ leagueId: z.number().int() }), output: z.object({ annate: z.array(z.string()), prices: z.array(pastPrice) }) }`
  - `src/shared/types.ts`: `export type PriceHistory = Output<'series.priceHistory'>` e `export type PastPrice = PriceHistory['prices'][number]`
  - `src/main/services/price-history.ts`, **il giunto e il suo primo consumatore, nello stesso file**:
    ```ts
    export type CarriedPurchase = {
      leagueId: number
      seasonId: string
      seasonLabel: string
      teamId: number
      teamName: string
      identityKey: string
      playerName: string
      playerTeam: string | null
      price: number
      slotRole: ClassicRole
    }
    /** Tutti gli acquisti di tutte le annate della serie, con la chiave
        d'identità del giocatore comprato. `on: Pick<Db, 'select'>`. */
    export function readSeriesPurchases(on: Reader, seriesId: number): CarriedPurchase[]
    export function priceHistory(input: Input<'series.priceHistory'>, on: Reader): PriceHistory
    ```
    **Il Task 12 importa la prima da qui**: `import { readSeriesPurchases } from './price-history'`, non da un `history.ts` che questa fase non crea. Il giunto è uno solo perché la spec §7 lo dice — i confronti 2 e 3 «riusano il giunto», e scriverlo due volte vorrebbe dire due attraversamenti delle stagioni da tenere d'accordo.
  - `src/shared/errors.ts`: `notices.NEVER_BOUGHT_BEFORE(p: { n: number })`
  - `src/renderer/src/components/PastPrices.tsx`: `export default function PastPrices({ rows }: { rows: readonly PastPrice[] }): JSX.Element`

---

- [ ] **Passo 1: la funzione pura, in `src/shared/domain.ts`**

Aggiungi in fondo al file (dopo l'ultima funzione, oggi quella del giro di chiamata):

```ts
/**
 * Righe raggruppate per giocatore, dalla stagione più recente alla più vecchia.
 *
 * Generica sulla riga e non su un tipo nominato: la riga che serve qui è
 * `PastPrice`, che `shared/types.ts` deriva dal contratto, e ridichiararne la
 * forma in questo file sarebbe la seconda definizione che la regola 3 vieta.
 * Il vincolo strutturale chiede solo i due campi su cui questa funzione decide.
 *
 * Gli id di stagione si confrontano come stringhe, ed è corretto perché sono
 * scritti `AAAA-AA` a larghezza fissa: è lo stesso confronto che `player.list`
 * fa già in `handlers.ts` per scegliere l'ultima stagione conclusa
 * (`statsSeasons.filter((id) => id < input.seasonId)`). Non è un caso fortunato,
 * è una dipendenza: il giorno che il formato dell'id cambia, cambia anche questo
 * ordinamento.
 *
 * Copia, mai un `sort` sul posto: chi chiama passa righe che arrivano dalla
 * cache di TanStack Query, e riordinare quelle vorrebbe dire riordinare i dati
 * di qualcun altro sotto un altro componente.
 */
export function byPlayerNewestFirst<T extends { playerId: number; seasonId: string }>(
  rows: readonly T[],
): Map<number, T[]> {
  const out = new Map<number, T[]>()
  for (const row of rows) {
    const forPlayer = out.get(row.playerId)
    if (forPlayer) forPlayer.push(row)
    else out.set(row.playerId, [row])
  }
  for (const list of out.values()) {
    list.sort((a, b) => (a.seasonId < b.seasonId ? 1 : a.seasonId > b.seasonId ? -1 : 0))
  }
  return out
}
```

- [ ] **Passo 2: il test della funzione pura, con valori d'oro**

In `src/shared/domain.test.ts` aggiungi `byPlayerNewestFirst` all'import da `./domain` (la lista alfabetica in cima, fra `bonusIndex` e `callRound`), e in fondo al file:

```ts
describe('byPlayerNewestFirst', () => {
  /**
   * Valori d'oro e non un confronto fra due uscite della stessa funzione: il
   * CLAUDE.md lo elenca fra i cinque modi in cui `/muta` mente — un'uguaglianza
   * prova che la funzione è deterministica, non *quale* forma produce, e la
   * forma qui è il contratto (la copy legge la prima riga come «l'anno scorso»).
   */
  const righe = [
    { playerId: 7, seasonId: '2024-25', price: 88, teamName: 'Notte Fonda' },
    { playerId: 9, seasonId: '2025-26', price: 12, teamName: 'Gambe Grosse' },
    { playerId: 7, seasonId: '2026-27', price: 120, teamName: 'Gambe Grosse' },
    { playerId: 7, seasonId: '2025-26', price: 101, teamName: 'Anonima Sequestri' },
  ]

  it('raggruppa per giocatore e mette davanti la stagione più recente', () => {
    const out = byPlayerNewestFirst(righe)
    expect([...out.keys()]).toEqual([7, 9])
    expect(out.get(7)).toEqual([
      { playerId: 7, seasonId: '2026-27', price: 120, teamName: 'Gambe Grosse' },
      { playerId: 7, seasonId: '2025-26', price: 101, teamName: 'Anonima Sequestri' },
      { playerId: 7, seasonId: '2024-25', price: 88, teamName: 'Notte Fonda' },
    ])
    expect(out.get(9)).toEqual([
      { playerId: 9, seasonId: '2025-26', price: 12, teamName: 'Gambe Grosse' },
    ])
  })

  it('non tocca l’array in ingresso', () => {
    const prima = righe.map((r) => r.seasonId)
    byPlayerNewestFirst(righe)
    expect(righe.map((r) => r.seasonId)).toEqual(prima)
  })

  it('su nessuna riga risponde con una mappa vuota', () => {
    expect(byPlayerNewestFirst([]).size).toBe(0)
  })
})
```

```bash
npm test -- domain.test.ts
```

- [ ] **Passo 3: rompi le guardie e verifica che i test se ne accorgano**

```
/muta src/shared/domain.ts
```

Due mutazioni devono **morire**, e vanno guardate una per una perché colpiscono cose diverse:

1. invertire il comparatore (`a.seasonId < b.seasonId ? -1 : … 1`) → deve far fallire il primo `it`;
2. sostituire `else out.set(row.playerId, [row])` con `else out.set(row.playerId, [])` → deve far fallire il primo `it`.

Guarda il **totale** dei test, non solo i falliti: se cala invece di comparire un rosso, il file non ha compilato e la prova non è stata eseguita.

- [ ] **Passo 4: la forma e il canale in `src/shared/contracts.ts`**

Subito **dopo** `const playerRow = z.object({ … })` (riga ~127) aggiungi:

```ts
/**
 * Un acquisto di un'annata precedente della **stessa lega**, riferito al
 * giocatore com'è oggi.
 *
 * `playerId` è l'id nel listone **della lega chiamante**, non quello dell'annata
 * in cui l'acquisto è avvenuto: l'attraversamento delle stagioni lo fa il main
 * (`services/price-history.ts`), e il renderer riceve un id che sa già
 * confrontare con quelli di `player.list`. Mandare la chiave d'identità invece
 * dell'id vorrebbe dire insegnare al renderer un concetto che oggi non conosce,
 * e la regola 1 dice che il database vive solo nel main.
 *
 * Niente `seasonLabel`: la riga a schermo dice «2025-26 → 120 a Gambe Grosse»,
 * cioè l'id, e un campo che nessuno rende è indistinguibile da un campo rotto.
 */
const pastPrice = z.object({
  playerId: z.number().int(),
  seasonId: z.string(),
  price: z.number().int(),
  teamName: z.string(),
})
```

Subito **dopo** il blocco `'player.list': { … }` (che finisce alla riga ~1302) aggiungi il canale:

```ts
  /**
   * Il confronto 3 della spec: «in questa lega: 2026-27 → 120 a Gambe Grosse».
   *
   * Una chiamata sola per tutta la lega, non una per giocatore, ed è la stessa
   * ragione che `player.list` scrive per sé: questo dato si legge **dentro il
   * pannello d'asta**, dove il documento 2 §1 non lascia rallentare niente, e un
   * viaggio per battuta non può rispondere a quella richiesta. Il tetto della
   * risposta è (annate precedenti × squadre × slot) righe da quattro campi —
   * qualche centinaio per annata, cioè decine di kilobyte.
   *
   * `annate` è l'elenco degli id di stagione delle annate precedenti di questa
   * lega, dalla più recente. Serve **da solo**, e non è ricavabile da `prices`:
   * distingue «questa lega non ha un passato» — e allora il blocco non si
   * disegna — da «il passato c'è e nessuno l'ha mai preso», che è una frase da
   * dire. `prices` vuoto e `annate` vuoto sono due stati diversi.
   *
   * Vuoto e non un rifiuto quando la lega non sta in nessuna lega pluriennale:
   * una lega che vive un anno solo resta legittima (§4 della spec), e chiedere
   * il suo passato è una domanda sensata con una risposta corta.
   */
  'series.priceHistory': {
    input: z.object({ leagueId: z.number().int() }),
    output: z.object({
      annate: z.array(z.string()),
      prices: z.array(pastPrice),
    }),
  },
```

- [ ] **Passo 5: i tipi esposti in `src/shared/types.ts`**

In fondo al file:

```ts
/** Il prezzo storico del confronto 3: le annate precedenti e cosa ci si è speso. */
export type PriceHistory = Output<'series.priceHistory'>
export type PastPrice = PriceHistory['prices'][number]
```

- [ ] **Passo 6: il servizio — il giunto, con il permesso scritto accanto**

Crea `src/main/services/price-history.ts`. **Due funzioni**: `readSeriesPurchases`, che legge gli acquisti di tutte le annate di una lega pluriennale, e `priceHistory`, che è il suo primo consumatore. Il secondo consumatore è `services/comparison.ts` del Task 12 (confronto 2, i giocatori ricomprati), che importa la prima da qui.

```ts
import { and, asc, desc, eq, lt } from 'drizzle-orm'
import type { Input } from '@shared/contracts'
import type { ClassicRole } from '@shared/domain'
import { raise } from '@shared/errors'
import type { PriceHistory } from '@shared/types'
import type { Db } from '../db/client'
import { fantaTeam, league, player, purchase, season, serieATeam } from '../db/schema'

/**
 * Il giunto della spec §7, e il confronto 3 che ne è il primo consumatore.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ATTENZIONE, e non è una svista: qui sta l'unica lettura dell'applicazione che
 * risolve un giocatore per `identity_key` **attraversando le stagioni**.
 *
 * La trappola del CLAUDE.md dice che ogni ricerca che risolve un giocatore da una
 * chiave esterna deve filtrare *anche* per stagione, o con due listoni installati
 * aggancia l'anno sbagliato. Vale ovunque tranne qui, dove l'attraversamento
 * **è** la funzionalità: la domanda è proprio «questo giocatore, negli anni
 * scorsi, quanto è costato». Il filtro per stagione c'è comunque, ma sta
 * dall'altra parte del giunto — le righe di partenza sono limitate alle annate
 * di *questa* lega pluriennale, e l'arrivo è fissato al listone della lega
 * chiamante. Non togliere l'attraversamento credendo di aver trovato un difetto.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Legge e basta: nessuna transazione, perché non c'è niente da scrivere e niente
 * da rivalidare dentro una guardia.
 */

type Reader = Pick<Db, 'select'>

/**
 * Un acquisto di un'annata qualsiasi della lega pluriennale, con la chiave
 * d'identità del giocatore comprato.
 *
 * È la firma che il Task 12 dichiara di consumare, e per questo porta più campi
 * di quanti ne legga il confronto 3: `playerName`, `teamId` e `slotRole` sono la
 * tabella dei ricomprati, `price` e `teamName` sono le celle di tutti e due.
 * Tre — `leagueId`, `seasonLabel`, `playerTeam` — non hanno un lettore nel corpo
 * del Task 12, che l'etichetta d'annata se la prende dalla propria query: se a
 * fine fase restano senza lettore si tolgono **da qui e da lì insieme**, perché
 * un campo che nessuno rende è indistinguibile da un campo rotto.
 *
 * `playerTeam` è dichiarato nullable perché così lo dichiara il consumatore; il
 * join qui sotto non può produrre null (`player.serie_a_team_id` è `NOT NULL`
 * con la sua chiave esterna), e il tipo più stretto è assegnabile a quello più
 * largo.
 */
export type CarriedPurchase = {
  leagueId: number
  seasonId: string
  seasonLabel: string
  teamId: number
  teamName: string
  identityKey: string
  playerName: string
  playerTeam: string | null
  price: number
  slotRole: ClassicRole
}

/**
 * Tutti gli acquisti di tutte le annate di una lega pluriennale.
 *
 * Nessun filtro di stagione, ed è il punto: chi chiama decide quali annate
 * guardare. Il confronto 2 le vuole tutte, il 3 solo quelle precedenti alla
 * propria, e la differenza sta nel chiamante — un `seasonId` in più qui dentro
 * darebbe due funzioni che si chiamano uguale e rispondono a due domande.
 *
 * `player` è la riga del listone **di quell'anno**: `purchase.player_id` punta
 * al giocatore della stagione della sua lega — è l'invariante 7 — quindi un
 * filtro di stagione su questo join sarebbe ridondante, e il vero filtro è il
 * `where` sulla lega pluriennale. Un giocatore ha al più un acquisto per annata
 * (`idx_purchase_player`, UNIQUE su `league_id, player_id`), quindi non esistono
 * due prezzi per la stessa coppia (giocatore, annata).
 *
 * L'ordine è deciso qui e non lasciato a SQLite: annate dalla più recente, e
 * dentro l'annata l'ordine in cui l'asta è andata. Chi raggruppa vuole un
 * risultato stabile, e un ordine implicito cambia il giorno che cambia un indice.
 */
export function readSeriesPurchases(on: Reader, seriesId: number): CarriedPurchase[] {
  return on
    .select({
      leagueId: league.id,
      seasonId: league.seasonId,
      seasonLabel: season.label,
      teamId: fantaTeam.id,
      teamName: fantaTeam.name,
      identityKey: player.identityKey,
      playerName: player.name,
      playerTeam: serieATeam.name,
      price: purchase.price,
      slotRole: purchase.slotRole,
    })
    .from(purchase)
    .innerJoin(league, eq(purchase.leagueId, league.id))
    .innerJoin(season, eq(league.seasonId, season.id))
    .innerJoin(fantaTeam, eq(purchase.fantaTeamId, fantaTeam.id))
    .innerJoin(player, eq(purchase.playerId, player.id))
    .innerJoin(serieATeam, eq(player.serieATeamId, serieATeam.id))
    .where(eq(league.seriesId, seriesId))
    .orderBy(desc(league.seasonId), asc(purchase.sequence))
    .all()
}

export function priceHistory(input: Input<'series.priceHistory'>, on: Reader): PriceHistory {
  const own = on
    .select({ seriesId: league.seriesId, seasonId: league.seasonId })
    .from(league)
    .where(eq(league.id, input.leagueId))
    .get()
  if (!own) raise('LEAGUE_MISSING')

  // Una lega che vive un anno solo: `series_id` è nullable per progetto (§4
  // della spec), e questa non è una condizione d'errore.
  const seriesId = own.seriesId
  if (seriesId === null) return { annate: [], prices: [] }

  /**
   * Le annate precedenti, **strettamente** prima di questa.
   *
   * `lt` sulla stringa dell'id di stagione, come `player.list` in handlers.ts:
   * gli id sono `AAAA-AA` a larghezza fissa e si ordinano da soli. Strettamente
   * prima e non «tutte le altre»: riaprendo il resoconto di un'annata vecchia,
   * quello che è successo dopo non è il suo storico.
   *
   * L'invariante 18 (`idx_series_season`) garantisce un'annata per stagione per
   * lega, quindi questi id identificano le annate senza ambiguità.
   */
  const annate = on
    .select({ seasonId: league.seasonId })
    .from(league)
    .where(and(eq(league.seriesId, seriesId), lt(league.seasonId, own.seasonId)))
    .orderBy(desc(league.seasonId))
    .all()
    .map((r) => r.seasonId)

  if (annate.length === 0) return { annate: [], prices: [] }

  /**
   * Gli acquisti di quelle annate, e **una sola** definizione di «annata
   * precedente».
   *
   * Il filtro è l'appartenenza a `annate`, non un secondo `lt` scritto qui: due
   * prove della stessa cosa scritte in due posti sono la trappola dei due «campo
   * vuoto» che non coincidono, e il giorno che «precedente» cambia significato
   * — le sole cristallizzate, mettiamo — cambia la query sopra e questo filtro
   * la segue da sé.
   *
   * Il taglio avviene qui e non in SQL perché il giunto è condiviso col
   * confronto 2, che le annate le vuole tutte: il costo è qualche centinaio di
   * righe scartate in memoria, ed è misurato al passo 16.
   */
  const previous = new Set(annate)
  const bought = readSeriesPurchases(on, seriesId).filter((p) => previous.has(p.seasonId))

  /**
   * L'altra sponda del giunto: la stessa chiave, nel listone di **questa**
   * annata.
   *
   * `identity_key` è `fc-<sourceId>` ed è la stessa in ogni stagione — è il
   * punto della riconciliazione del documento 4 §5 — e `player` è unica su
   * `(season_id, source_id)`, quindi dentro una stagione la chiave nomina al più
   * una riga e questa mappa non può perdere niente.
   *
   * Chi non ha una riga qui semplicemente non arriva a schermo: è il giocatore
   * uscito dal listone fra un anno e l'altro, e non c'è nessun `player.id` di
   * oggi a cui appendergli il prezzo.
   */
  const wanted = new Set(bought.map((r) => r.identityKey))
  const mine = new Map<string, number>()
  for (const row of on
    .select({ id: player.id, key: player.identityKey })
    .from(player)
    .where(eq(player.seasonId, own.seasonId))
    .all()) {
    if (wanted.has(row.key)) mine.set(row.key, row.id)
  }

  const prices = []
  for (const row of bought) {
    const playerId = mine.get(row.identityKey)
    if (playerId === undefined) continue
    prices.push({
      playerId,
      seasonId: row.seasonId,
      price: row.price,
      teamName: row.teamName,
    })
  }

  return { annate, prices }
}
```

- [ ] **Passo 7: l'handler**

In `src/main/ipc/handlers.ts`, accanto agli altri import di servizi (dopo il blocco `from '../services/prep'`, riga ~50):

```ts
import { priceHistory } from '../services/price-history'
```

e in fondo alla mappa `handlers`, dopo il blocco `'player.list'` (riga ~375):

```ts
  'series.priceHistory': (input, ctx) => priceHistory(input, ctx.db),
```

```bash
npm run typecheck && npm test -- coverage.test.ts
```

`coverage.test.ts` confronta i contratti con gli handler registrati: se questo passo si dimentica, cade lì.

- [ ] **Passo 8: la frase che conta, in `src/shared/errors.ts`**

Dentro `notices`, subito prima di `MORE_RESULTS` (riga ~565):

```ts
  /**
   * Le annate precedenti ci sono, e in nessuna qualcuno l'ha comprato.
   *
   * Qui e non nel componente per la ragione che `ANOMALIES_OPEN` due schermate
   * più su racconta per esteso: è una frase che **conta**, e scritta in linea la
   * concordanza si perde. «Nessuno l'ha preso nelle 1 annate precedenti» è il
   * difetto per esteso; «nell'annata precedente» è il ramo che lo evita, e
   * l'articolo elide da sé perché la parola è la stessa in tutti e due i rami.
   *
   * Nessun ramo per lo zero: senza annate precedenti il blocco non si disegna
   * affatto — non c'è niente di cui dire che è vuoto — e un ramo che nessun dato
   * può raggiungere è una riga che finge di esserci.
   */
  NEVER_BOUGHT_BEFORE: (p: { n: number }) =>
    p.n === 1
      ? 'Nessuno l’ha preso nell’annata precedente.'
      : `Nessuno l’ha preso nelle ${p.n} annate precedenti.`,
```

- [ ] **Passo 9: il componente che disegna le righe, uno solo per due lettori**

Crea `src/renderer/src/components/PastPrices.tsx`:

```tsx
import Figure from '@/components/Figure'
import type { PastPrice } from '@shared/types'

/**
 * «2025-26 → 120 a Gambe Grosse», il confronto 3 della spec.
 *
 * Un componente e non due frammenti in linea, perché i lettori sono due — il
 * pannello d'asta e il dettaglio giocatore — e sono le stesse righe: scritte
 * separatamente prenderebbero due frecce, due ordini e due colori, che è
 * esattamente come questa casa ha già perso «una squadra ha slot liberi».
 *
 * Decide **solo** come si disegna. Non filtra, non ordina, non sceglie se
 * comparire: l'ordine arriva da `byPlayerNewestFirst`, la decisione di mostrarlo
 * da chi lo monta. È la lezione del pannello riusato in revisione — prima di
 * riusare un componente si elenca cosa decide oltre a cosa mostra, e qui la
 * lista è vuota di proposito.
 *
 * `text-base` e non il gradino sotto della scala del §2: è la misura di lavoro
 * di questa applicazione — 294 usi contro 43 — e il documento 7 le assegna
 * «tabelle, form, navigazione», mentre i 12px sono per «secondario, note, età
 * del dato». Queste righe sono un dato, non una nota. E il vincolo è del
 * componente condiviso, non del posto in cui compare: il dettaglio giocatore
 * non usa quella taglia nemmeno una volta in tutto il file, quindi una riga più
 * piccola là sarebbe straniera — e la frase che le sta accanto quando l'elenco
 * è vuoto (`NEVER_BOUGHT_BEFORE`) è `text-base`, così le due facce dello stesso
 * blocco non cambiano corpo a seconda di quale delle due tocca.
 *
 * La taglia di sotto è nominata e non scritta: Tailwind scandisce i sorgenti
 * come testo, commenti compresi, e citarla come classe ne farebbe riemettere la
 * regola nel CSS costruito, falsificando il controllo «zero usi, zero regole».
 *
 * `key={r.seasonId}`: unico perché l'invariante 18 dà un'annata per stagione per
 * lega e `idx_purchase_player` un acquisto per giocatore per annata.
 *
 * `animate={false}` come il `qt.` del pannello d'asta: questa cifra non conta
 * mai: cambia soltanto quando cambia il giocatore sotto di lei, e un conteggio
 * animato dal prezzo del giocatore precedente annuncerebbe un cambiamento che
 * non è avvenuto — un movimento che il documento 2 §2 non elenca.
 */
export default function PastPrices({ rows }: { rows: readonly PastPrice[] }): JSX.Element {
  return (
    <ul>
      {rows.map((r) => (
        <li key={r.seasonId} className="text-base text-fg-muted">
          <span className="figure-column">{r.seasonId}</span> →{' '}
          <Figure value={r.price} kind="money" animate={false} /> a{' '}
          <span className="text-fg">{r.teamName}</span>
        </li>
      ))}
    </ul>
  )
}
```

- [ ] **Passo 10: il pannello d'asta**

In `src/renderer/src/features/auction/AssignPanel.tsx`:

import, accanto agli altri (riga 9):

```ts
import PastPrices from '@/components/PastPrices'
import type { AuctionState, AuctionTeam, PastPrice, PlayerRow } from '@shared/types'
```

la prop, dentro il blocco `}: {` (dopo `playersError`, riga ~53):

```ts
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
```

più il nome nella destrutturazione dei parametri (riga ~44, dopo `playersError,`):

```ts
  pastPrices,
```

subito sotto `chosenSpelled` (riga ~103):

```ts
  // Letta una volta e non tre nel JSX, come `chosenSpelled` qui sopra: la
  // condizione che mostra il blocco e il blocco devono leggere la stessa cosa.
  const past = chosen === null ? [] : pastPrices.get(chosen.id) ?? []
```

e nel JSX, **dopo** il blocco `{chosen.delisted && (…)}` (riga ~465) e prima del commento sull'avviso infortuni:

```tsx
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
```

- [ ] **Passo 11: le due viste che montano il pannello caricano il dato una volta sola**

`AssignPanel` è montato in due posti — `AuctionView` e `ReviewView`, «è quel pannello, non una sua copia» — quindi la prop nuova va data in tutti e due, o il typecheck cade sul secondo. Sono le stesse cinque righe, ed è voluto che siano una query per vista e non una sollevata più in alto: le due viste non hanno un antenato comune che conosca la lega.

In `src/renderer/src/features/auction/AuctionView.tsx`:

riga 1, aggiungi `useMemo`:

```ts
import { useCallback, useEffect, useMemo, useState } from 'react'
```

riga 11, aggiungi la funzione pura:

```ts
import { byPlayerNewestFirst, canStartAuction, canTransition } from '@shared/domain'
```

subito dopo la query `players` (riga ~181), dentro `Live`:

```ts
  /**
   * I prezzi delle annate precedenti, una volta sola per montaggio.
   *
   * `staleTime: Infinity` sta nei default del client (`lib/query.ts`), quindi
   * dopo la prima risposta nessuna battuta della ricerca costa un viaggio: è la
   * stessa ragione per cui il listone intero arriva in una chiamata. E il dato
   * non può cambiare mentre l'asta è aperta — le annate precedenti sono chiuse o
   * in revisione, e nessuna schermata di questa vista le tocca.
   *
   * Chiamata senza condizioni: una lega fuori da una lega pluriennale risponde
   * `{ annate: [], prices: [] }`, che costa una lettura di una riga. Metterci un
   * `enabled` vorrebbe dire far conoscere a questa vista il `series_id`, che
   * `AuctionState` non porta.
   */
  const priceHistory = useQuery({
    queryKey: ['series.priceHistory', state.league.id],
    queryFn: () => call('series.priceHistory', { leagueId: state.league.id }),
  })
  const pastPrices = useMemo(
    () => byPlayerNewestFirst(priceHistory.data?.prices ?? []),
    [priceHistory.data],
  )
```

e passala al pannello (riga ~433, sotto `players=`):

```tsx
              pastPrices={pastPrices}
```

In `src/renderer/src/features/review/ReviewView.tsx`, le stesse righe dentro `Table`, subito dopo la query `players` (riga ~119) — `useMemo` è già importato alla riga 1, e `byPlayerNewestFirst` va aggiunto all'import da `@shared/domain` alla riga 17:

```ts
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
```

e al montaggio del pannello (riga ~442, sotto `playersError=`):

```tsx
              pastPrices={pastPrices}
```

- [ ] **Passo 12: il dettaglio giocatore**

In `src/renderer/src/features/players/PlayerDetail.tsx`:

agli import (riga ~17-24):

```ts
import { notices } from '@shared/errors'
import PastPrices from '@/components/PastPrices'
import type { PastPrice, PlayerRow, SeasonStats, TargetRow } from '@shared/types'
```

la prop, dopo `objective` nella firma (riga ~72, prima di `}): JSX.Element {`), e il nome `past,` nella destrutturazione accanto a `objective,`:

```ts
  /**
   * Il confronto 3 per questo giocatore, o null quando non c'è una lega aperta
   * — oppure quando la vista sta mostrando il listone di un'altra stagione.
   *
   * Null e non un blocco vuoto: è la regola del §4.4 che il blocco obiettivo qui
   * sotto applica già, «le nasconde invece di mostrare quindici trattini». Di chi
   * sarebbero questi prezzi?
   *
   * `annate` serve anche quando `rows` è vuoto, ed è la sola ragione per cui
   * viaggia: distingue «questa lega non ha un passato» da «il passato c'è e
   * nessuno l'ha mai preso».
   */
  past: { annate: readonly string[]; rows: readonly PastPrice[] } | null
```

nel JSX, subito **prima** di `{objective && (` (riga ~212):

```tsx
      {/*
        Accanto al blocco obiettivo e non fra lo storico e gli indicatori: quelli
        parlano del listone e valgono senza nessuna lega aperta, questi due
        parlano della lega e spariscono insieme quando non ce n'è una.
      */}
      {past !== null && past.annate.length > 0 && (
        <Section title="In questa lega">
          {past.rows.length > 0 ? (
            <PastPrices rows={past.rows} />
          ) : (
            <p className="text-base text-fg-muted">
              {notices.NEVER_BOUGHT_BEFORE({ n: past.annate.length })}
            </p>
          )}
        </Section>
      )}
```

- [ ] **Passo 13: la vista Giocatori, con il filtro di stagione che il giunto richiede**

In `src/renderer/src/features/players/PlayersView.tsx`, aggiungi `byPlayerNewestFirst` all'import da `@shared/domain`, e dopo `targetsQuery` (riga ~184):

```ts
  const priceHistoryQuery = useQuery({
    queryKey: ['series.priceHistory', activeLeagueId],
    queryFn: () => call('series.priceHistory', { leagueId: activeLeagueId as number }),
    enabled: activeLeagueId !== null,
  })

  /**
   * Il confronto 3, e il controllo di stagione che lo rende lecito.
   *
   * `series.priceHistory` risponde con `playerId` **del listone della lega**, e
   * questa vista può mostrarne un altro: il §9 mette `chosenSeason` davanti a
   * tutto, quindi con la lega sul 2026-27 e il selettore sul 2024-25 gli id
   * sarebbero due numerazioni diverse. Confrontarli aggancerebbe il prezzo al
   * giocatore sbagliato — la trappola dell'`identity_key` dal lato del
   * `player.id`, e senza fallire niente. Quando le stagioni non coincidono il
   * blocco non c'è.
   */
  const priceHistory = useMemo(() => {
    const data = priceHistoryQuery.data
    const leagueSeason = leagueQuery.data?.seasonId ?? null
    if (!data || leagueSeason === null || leagueSeason !== seasonId) return null
    return { annate: data.annate, byPlayer: byPlayerNewestFirst(data.prices) }
  }, [priceHistoryQuery.data, leagueQuery.data, seasonId])
```

e al montaggio di `PlayerDetail` (riga ~664), accanto a `objective`:

```tsx
          past={
            priceHistory === null
              ? null
              : {
                  annate: priceHistory.annate,
                  rows: priceHistory.byPlayer.get(selected.id) ?? [],
                }
          }
```

```bash
npm run typecheck && npm test
```

- [ ] **Passo 14: prova il servizio nei due versi, con il gemello vero**

Copia il modello e scrivi le prove in fondo:

```bash
cp .claude/skills/prova-servizio/harness.ts "$SCRATCH/h-price-history.ts"
```

In fondo al file (sostituendo il blocco `TODO` del modello):

```ts
import {
  priceHistory,
  readSeriesPurchases,
} from '/home/edoardocicognani/Code/fanta-help/src/main/services/price-history'

/**
 * Lo stesso giocatore in due listoni: **stessa `identity_key`, id diversi**.
 *
 * L'aiutante `player()` del modello dà a ogni riga una chiave sua
 * (`fc-<nextId>`), quindi seminando con lui l'attraversamento non aggancia
 * niente e la prova stamperebbe zero righe — cioè esattamente il difetto che
 * questo harness esiste per trovare, travestito da esito.
 */
let seed = 100
function withKey(seasonId: string, teamRow: number, key: string, name: string, role: string): number {
  seed += 1
  conn
    .prepare(
      'insert into player (id,season_id,serie_a_team_id,identity_key,source_id,name,name_normalized,role_classic,penalty_taker)' +
        ' values (?,?,?,?,?,?,?,?,0)',
    )
    .run(seed, seasonId, teamRow, key, Number(key.slice(3)), name, name.toLowerCase(), role)
  return seed
}

conn.prepare("insert into league_series (id,uuid,name,created_at,updated_at) values (1,'s-1','Fanta fotta',1,1)").run()
conn
  .prepare(
    'insert into league (id,uuid,name,season_id,series_id,mode,auction_format,budget,min_bid,instance_role,status,created_at,updated_at) values ' +
      "(1,'l-25','Fanta fotta','2025-26',1,'classic','call',500,1,'admin','closed',1,1)," +
      "(2,'l-26','Fanta fotta','2026-27',1,'classic','call',500,1,'admin','auction',1,1)," +
      "(3,'l-solo','Lega di un anno','2026-27',null,'classic','call',500,1,'admin','auction',1,1)",
  )
  .run()
conn
  .prepare(
    "insert into fanta_team (id,uuid,league_id,name,is_mine,order_index) values (10,'t-1',1,'Gambe Grosse',1,0),(11,'t-2',1,'Notte Fonda',0,1),(20,'t-3',2,'Gambe Grosse',1,0)",
  )
  .run()

// serie_a_team: 1 è l'Inter del 2026-27, 2 quella del 2025-26 (le semina il modello).
const lauta25 = withKey('2025-26', 2, 'fc-42', 'Martinez L.', 'A')
const lauta26 = withKey('2026-27', 1, 'fc-42', 'Martinez L.', 'A')
const uscito25 = withKey('2025-26', 2, 'fc-43', 'Ritirato', 'C') // niente riga nel 2026-27
withKey('2026-27', 1, 'fc-44', 'Esordiente', 'D')

const ins = conn.prepare(
  'insert into purchase (id,uuid,league_id,fanta_team_id,player_id,price,slot_role,sequence,created_at,updated_at) values (?,?,?,?,?,?,?,?,1,1)',
)
ins.run(1, 'q-1', 1, 10, lauta25, 120, 'A', 1)
ins.run(2, 'q-2', 1, 11, uscito25, 7, 'C', 2)

console.log(`atteso playerId=${lauta26} per Martinez L. nel 2026-27`)

/**
 * Il giunto da solo, che è quello che il Task 12 consuma: dieci chiavi e nessuna
 * mancante. `JSON.stringify` non stampa un campo `undefined`, quindi un campo
 * rimasto fuori dalla `select` si vede come una chiave che non c'è — che è più
 * di quanto direbbe un `toMatchObject`.
 */
prova('il giunto: tutti gli acquisti della serie, dieci campi', () => {
  const all = readSeriesPurchases(db, 1)
  return JSON.stringify({ righe: all.length, riga: all.find((p) => p.identityKey === 'fc-42') })
})

prova('il caso vero: 2025-26 → 120 a Gambe Grosse', () =>
  JSON.stringify(priceHistory({ leagueId: 2 }, db)))
prova('chi è uscito dal listone non arriva a schermo (2 acquisti, 1 riga)', () =>
  String(priceHistory({ leagueId: 2 }, db).prices.length))
prova('dall’annata più vecchia non si vede il futuro', () =>
  JSON.stringify(priceHistory({ leagueId: 1 }, db)))
prova('una lega di un anno solo: vuoto, non un rifiuto', () =>
  JSON.stringify(priceHistory({ leagueId: 3 }, db)))
prova('una lega che non esiste', () => priceHistory({ leagueId: 999 }, db))

/**
 * **Il verso rotto, ed è quello che vale.**
 *
 * Un harness eseguito in un verso solo stampa i numeri giusti anche col codice
 * rotto. Qui si spezza il giunto — la chiave del 2025-26 diventa un'altra — e la
 * riga da 120 deve **sparire**. Se resta, il servizio non sta attraversando le
 * stagioni per chiave e sta agganciando per qualcos'altro.
 *
 * Le due prove insieme dicono anche *quale* metà si è rotta: il giunto continua
 * a leggere due acquisti, è l'aggancio al listone di oggi che non trova più
 * niente.
 */
conn.prepare("update player set identity_key = 'fc-777' where id = ?").run(lauta25)
prova('giunto spezzato: il servizio base legge ancora', () =>
  String(readSeriesPurchases(db, 1).length))
prova('giunto spezzato: nessun prezzo', () =>
  JSON.stringify(priceHistory({ leagueId: 2 }, db)))
```

```bash
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-price-history.ts"
```

Atteso, riga per riga: la prima `{"righe":2,"riga":{"leagueId":1,"seasonId":"2025-26","seasonLabel":…,"teamId":10,"teamName":"Gambe Grosse","identityKey":"fc-42","playerName":"Martinez L.","playerTeam":…,"price":120,"slotRole":"A"}}` — **dieci chiavi**, contale; la seconda `{"annate":["2025-26"],"prices":[{"playerId":<quello annunciato>,"seasonId":"2025-26","price":120,"teamName":"Gambe Grosse"}]}`; la terza `1`; la quarta e la quinta `{"annate":[],"prices":[]}`; la sesta `RIF … LEAGUE_MISSING :: Questa lega non esiste più.` (se esce `UNKNOWN`, il rifiuto non passa da `raise` e il messaggio è sparito); poi `2`; l'ultima `{"annate":["2025-26"],"prices":[]}` — annata ancora lì, prezzo sparito.

- [ ] **Passo 15: guardalo nell'app, sul fissato pluriennale del Task 4**

Il database di sviluppo ha **zero** acquisti in un'annata precedente: lì il blocco non compare affatto, e la sua assenza è indistinguibile da un blocco rotto. Serve il fissato, e serve la sua copia — non `~/.config/Fanta Help (dev)`.

```bash
npm run fixture:multi-annata
```

Scrive in `/tmp/fanta-help-fixture (dev)` (due annate, `2025-26` e `2026-27`, sei squadre e trenta acquisti ciascuna, ventiquattro giocatori comprati in tutte e due) e **stampa in fondo la riga con cui aprirla**. Copiala invece di ricomporla: il `--user-data-dir` che stampa è senza il suffisso ` (dev)`, perché il main fa `app.setPath('userData', … + ' (dev)')`, e chi lo aggiunge a mano parte su un database nuovo e vuoto dove `league.list` torna `[]` — che si legge come una copia non riuscita.

```bash
npm run build
env -u ELECTRON_RUN_AS_NODE nohup node_modules/electron/dist/$(cat node_modules/electron/path.txt) . \
  --user-data-dir="/tmp/fanta-help-fixture" --remote-debugging-port=9222 > /tmp/fixture-app.log 2>&1 &
echo $!    # il PID: si chiude con `kill <PID>`, mai con `pkill -f`
```

Non `run.sh dev`: quello lancia **senza** `--user-data-dir` e finisce sul database di sviluppo intatto. Una variante non è una ripartenza — la riga qui sopra è la sua, con `npm run build` prima, `env -u ELECTRON_RUN_AS_NODE` e la 9222 (che è la porta cablata in `.mcp.json`) già dentro; l'unica differenza è la cartella dei dati, e la chiusura per PID esplicito che lo script fa da sé.

**Le due annate del fissato sono `closed`**, quindi la vista d'asta non è raggiungibile e il pannello si guarda dalla revisione, che monta lo stesso componente: dalla vista Lega del 2026-27, «Riapri per modifiche» — l'unica scrittura che l'invariante 13 lascia a lega chiusa — e poi «Aggiungi un acquisto» in fondo alla revisione. È una copia in `/tmp`, quindi la regola «non provare un passo irreversibile sul database di sviluppo» è già rispettata dal fissato.

Poi, con `mcp__electron-devtools__evaluate_script`, leggi le righe rese:

```js
() => {
  return [...document.querySelectorAll('li')]
    .map((li) => li.textContent)
    .filter((t) => /\d{4}-\d{2} → /.test(t ?? ''))
}
```

Due cose da guardare, e la seconda è quella che le trappole di questa casa fanno sbagliare:

1. per un giocatore comprato nel 2025-26 esce «2025-26 → 120 a Gambe Grosse»;
2. il **dettaglio giocatore** su un giocatore mai comprato stampa `Nessuno l’ha preso nell’annata precedente.` al **singolare**, che sul fissato è il caso vero (una sola annata precedente). Per vedere il plurale apri il dettaglio dal 2026-27 di un fissato a tre annate — `npm run fixture:multi-annata -- --dest /tmp/fanta-help-tre` dopo averne aggiunta una — oppure, più corto, chiama a mano `notices.NEVER_BOUGHT_BEFORE({ n: 2 })` dalla console e leggi `nelle 2 annate precedenti`. Il ramo scritto in un verso solo passerebbe metà delle volte.

Guidando l'interfaccia da DevTools: `el.focus()` **prima** di scrivere in un input, e se la finestra non è a fuoco emetti a mano `new FocusEvent('focusout', { bubbles: true })` — altrimenti il modello non riceve niente e sembra un difetto dell'app.

- [ ] **Passo 16: misura la latenza, perché è durante l'asta**

Due misure, e sono due domande diverse.

**(a) Quanto costa la chiamata.** Nella stessa sessione DevTools, sul fissato:

```js
async () => {
  const id = Number(location.hash.match(/\/lega\/(\d+)/)[1])
  const t = []
  for (let i = 0; i < 20; i++) {
    const a = performance.now()
    await window.api.invoke('series.priceHistory', { leagueId: id })
    t.push(performance.now() - a)
  }
  t.sort((x, y) => x - y)
  const r = await window.api.invoke('series.priceHistory', { leagueId: id })
  return {
    annate: r.data.annate,
    righe: r.data.prices.length,
    min: +t[0].toFixed(2),
    mediana: +t[10].toFixed(2),
    max: +t[19].toFixed(2),
  }
}
```

È il numero completo — IPC, servizio, validazione zod — non il solo SQL, che sarebbe il doppione più gentile della cosa che imita.

**(b) Quanto costa *per battuta*, che deve essere zero.** La chiamata avviene una volta al montaggio: `staleTime: Infinity` sta nei default del client. Non crederci, contalo. Arma il contatore:

```js
() => {
  const orig = window.api.invoke
  window.__calls = []
  window.api.invoke = (ch, arg) => { window.__calls.push(ch); return orig(ch, arg) }
  window.__restore = () => { window.api.invoke = orig }
  return typeof window.api.invoke
}
```

**Prova la sonda prima di crederle**, che è la regola degli hook applicata qui: `window.api` viene dal `contextBridge`, e se l'oggetto esposto è di sola lettura l'assegnazione fallisce **in silenzio**, il conteggio esce `0` per la ragione sbagliata, e uno zero comodo è indistinguibile da uno zero vero.

```js
async () => {
  await window.api.invoke('league.list', {})
  return window.__calls.length     // deve essere 1
}
```

Se risponde `0` la sonda non ha preso: allora si conta dall'altra parte, con un `console.count('call')` temporaneo dentro `call()` in `src/renderer/src/lib/ipc.ts`, si rilegge dalla console e si toglie.

Con la sonda che conta, scrivi cinque lettere nel campo di ricerca del pannello (con `mcp__electron-devtools__type_text`, o `el.focus()` e poi il setter nativo), e leggi:

```js
() => {
  const n = window.__calls.filter((c) => c === 'series.priceHistory').length
  const tot = window.__calls.length
  window.__restore()
  return { seriesPriceHistory: n, totale: tot }
}
```

`seriesPriceHistory` deve essere **0** (a meno di quella di prova, che è `league.list`). Se non lo è, il dato sta venendo richiesto dentro il pannello e va risalito fino alla vista.

Scrivi i numeri misurati nel commento sopra la query in `AuctionView.tsx`, **con da cosa dipendono** — una misura giusta invecchia:

```ts
   * Misurato sul fissato pluriennale del Task 4 (N annate, M acquisti in totale):
   * mediana X ms su 20 chiamate, e 0 chiamate per battuta della ricerca. Il costo
   * cresce con gli acquisti delle annate precedenti, non con la lunghezza del
   * listone: da rimisurare quando una lega arriva a quattro o cinque annate.
```

- [ ] **Passo 17: il documento 3, in due punti**

L'elenco: aggiungi `series.priceHistory` al gruppo `series.` dentro il blocco recintato (`docs/03-architettura.md:285-300`); se il gruppo non c'è ancora, mettilo su una riga sua dopo `player.list`.

Il conteggio della riga 275 — oggi `52`, ed è giusto — si **ricava contando l'insieme**, non sommando a mano: due errori opposti si annullano, ed è già successo in questa repo.

```bash
grep -cE "^\s{2}'[a-zA-Z]+\.[a-zA-Z]+': \{" src/shared/contracts.ts
```

Scrivi in testa alla sezione «I canali» esattamente il numero che stampa. Poi verifica nei due versi che l'elenco e i contratti coincidano come **insiemi**:

```bash
diff <(grep -oE "^\s{2}'[a-zA-Z]+\.[a-zA-Z]+':" src/shared/contracts.ts | tr -d " ':" | sort) \
     <(sed -n '/^```$/,/^```$/p' docs/03-architettura.md | grep -oE '^[a-z]+\.[a-zA-Z]+|[a-z]+\.[a-zA-Z]+' | sort -u)
```

Un `diff` vuoto è la prova; un conteggio uguale non lo è. Prima di crederci, pianta un nome falso nell'elenco e guarda che il `diff` parli: se tace, non è l'elenco a essere giusto.

- [ ] **Passo 18: la copy, riletta da chi non ha scritto il codice**

Lancia l'agente `revisore-copy` sulle stringhe toccate: `notices.NEVER_BOUGHT_BEFORE`, l'etichetta `in questa lega` del pannello e il titolo `In questa lega` della sezione. Le cose da guardare sono tre e sono già costate: il ramo a uno e a zero, l'articolo davanti al sostantivo, e che la cifra ambra non abbia accanto un sostantivo che deve concordarci (qui non ce l'ha — «120 a Gambe Grosse» — e va lasciato così).

- [ ] **Passo 19: verifica finale**

```bash
npm run typecheck && npm test
```

- [ ] **Passo 20: il commit, in due comandi separati**

```bash
git add src/shared/domain.ts src/shared/domain.test.ts src/shared/contracts.ts src/shared/types.ts src/shared/errors.ts src/main/services/price-history.ts src/main/ipc/handlers.ts src/renderer/src/components/PastPrices.tsx src/renderer/src/features/auction/AuctionView.tsx src/renderer/src/features/auction/AssignPanel.tsx src/renderer/src/features/review/ReviewView.tsx src/renderer/src/features/players/PlayersView.tsx src/renderer/src/features/players/PlayerDetail.tsx docs/03-architettura.md
```

```bash
git commit -m "$(cat <<'EOF'
Durante l'asta si sa quanto è costato negli anni scorsi

Il confronto 3: il pannello d'asta e il dettaglio giocatore dicono «in questa
lega: 2025-26 → 120 a Gambe Grosse». Il giunto risolve il giocatore per
identity_key attraversando le stagioni — l'unico posto dell'app in cui è voluto,
e sta scritto accanto al codice perché il prossimo lettore non lo cancelli.

readSeriesPurchases è il giunto nudo, che il confronto dei ricomprati riuserà:
una sola traversata delle stagioni, due domande sopra.

Una chiamata sola per montaggio, zero per battuta: misurato contando le invoke.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 12: Spesa per reparto e giocatori ricomprati

**File:**
- Modifica: `src/shared/domain.ts:1779` (in coda, dopo `callRound`)
- Modifica: `src/shared/domain.test.ts:2222` (in coda)
- Modifica: `src/shared/errors.ts` — dopo `anomalies` e prima di `export const errorMessages`. Il numero di riga non si scrive qui: il Task 8 inserisce `leagueYears` più in alto, subito dopo `teams()`, e lo sposta
- Modifica: `src/shared/contracts.ts:1284` (subito dopo il blocco `'snapshot.import'`, prima di `'player.list'`)
- Modifica: `src/shared/types.ts:46` (in coda)
- Modifica: `src/main/services/price-history.ts` (in coda, dopo `priceHistory`) — il file che crea il Task 11
- Crea: `src/main/services/comparison.ts`
- Modifica: `src/main/ipc/handlers.ts:22` (import) e `:273` (mappa, dopo `'snapshot.import'`)
- Crea: `src/renderer/src/features/comparison/frame.tsx`
- Crea: `src/renderer/src/features/comparison/SpendingView.tsx`
- Crea: `src/renderer/src/features/comparison/RebuysView.tsx`
- Modifica: `src/renderer/src/App.tsx` (import di vista, righe 5-17) e `:56` (rotte)
- Modifica: `src/renderer/src/features/leagues/LeagueView.tsx:17` (l'import da `@shared/errors`) e `:348` (sezione nuova prima dell'ultima)
- Modifica: `docs/03-architettura.md:275` (il conteggio) e `:295` (l'elenco)
- Test: `src/shared/domain.test.ts`

**Interfacce:**

- **Due viste, non una, e va detto qui perché il documento si allinei.** `/lega/:id/spesa` e
  `/lega/:id/ricomprati` sono due rotte e due schermate. Non è una comodità di implementazione: le
  due tabelle **leggono da due posti diversi** — la prima dagli snapshot, la seconda dal database —
  e quindi rispondono a due domande in due momenti diversi dell'anno, con due stati vuoti che non
  si somigliano («nessuna annata cristallizzata» contro «nessuno è stato ricomprato»). Messe nella
  stessa vista, la didascalia dell'una si legge come la spiegazione dell'altra. **Il Task 14 si
  allinea a questo**: nell'albero delle viste ci sono due nodi sotto la lega, non uno, e la tabella
  degli stati vuoti ne ha due righe.
- Consuma dal Task 11 il file `src/main/services/price-history.ts` — è lì che vive **il giunto**,
  con il permesso di attraversare le stagioni scritto accanto — e ci aggiunge in coda il secondo
  lettore, `readSeriesPurchases`. Il Task 11 non lo esporta: esporta `priceHistory`, che è la
  domanda su *un* giocatore. Questa è la domanda su *tutti*.
- Consuma dai task precedenti: `leagueSeries`, `league.seriesId`, `teamLineage` in
  `src/main/db/schema.ts`; il codice d'errore `SERIES_MISSING` in `src/shared/errors.ts`; il canale
  `'series.list'` e il tipo `LeagueSeries = Output<'series.list'>[number]`; **`leagueYears(n)` del
  Task 8**, che è già «nessuna annata / 1 annata / N annate» e non va ridichiarato con un altro
  nome.
- Consuma da quello che esiste già: `snapshotReport(content: SnapshotContent): SnapshotReport` e il
  tipo `TeamReport`, **entrambi esportati** da `src/shared/snapshot.ts` (`:261` e `:220`);
  `listSnapshots(on: Reader, leagueId: number): SnapshotSummary[]` e
  `readSnapshot(on: Reader, leagueId: number, version?: number): SnapshotDetail | null`
  (`src/main/services/snapshot.ts`), `raise` e `errorMessages` (`src/shared/errors.ts`), `Figure`
  (`src/renderer/src/components/Figure.tsx`), `call`/`IpcError` (`src/renderer/src/lib/ipc.ts`).
- Produce, per i task successivi:
  ```ts
  // src/shared/domain.ts
  export type LineageEdge = { teamId: number; carriedFromTeamId: number }
  export function lineageThreads(teamIds: readonly number[], edges: readonly LineageEdge[]): number[][]
  export type SeriesBuy = {
    seasonId: string; identityKey: string; name: string
    teamId: number; teamName: string; price: number; slotRole: ClassicRole
  }
  export type RebuyGroup = {
    identityKey: string; name: string; annateCount: number; cells: (SeriesBuy | null)[]
  }
  export function groupRebuys(buys: readonly SeriesBuy[], seasonIds: readonly string[]): RebuyGroup[]

  // src/shared/errors.ts
  export function unpairedTeams(names: readonly string[]): string
  export function openAnnate(labels: readonly string[]): string

  // src/main/services/price-history.ts — in coda al file del Task 11
  export type CarriedPurchase = {
    seasonId: string
    teamId: number
    teamName: string
    identityKey: string
    playerName: string
    price: number
    slotRole: ClassicRole
  }
  /** Tutti gli acquisti di tutte le annate della serie, risolti per `identity_key`
      **attraverso** le stagioni. `on: Reader`, cioè `Pick<Db, 'select'>`. */
  export function readSeriesPurchases(on: Reader, seriesId: number): CarriedPurchase[]

  // src/shared/contracts.ts — due canali nuovi
  'series.spending': { input: z.object({ seriesId: z.number().int() }), output: … }
  'series.rebuys':   { input: z.object({ seriesId: z.number().int() }), output: … }

  // src/shared/types.ts
  export type SeriesSpending = Output<'series.spending'>
  export type AnnataColumn = SeriesSpending['annate'][number]
  export type SpendingRow = SeriesSpending['rows'][number]
  export type SpendingCell = SpendingRow['cells'][number]
  export type UnpairedTeam = SeriesSpending['unpaired'][number]
  export type SeriesRebuys = Output<'series.rebuys'>
  export type RebuyLine = SeriesRebuys['rows'][number]

  // src/main/services/comparison.ts — nuovo file
  export function seriesSpending(input: Input<'series.spending'>, db: Db): SeriesSpending
  export function seriesRebuys(input: Input<'series.rebuys'>, db: Db): SeriesRebuys
  ```

**Le tre decisioni che questo task prende, e che i revisori chiederanno:**

1. **Il confronto 1 parte da uno snapshot, e lo dice a schermo.** La spec §7 sceglie di elencare solo le annate cristallizzate. Un'annata aperta non produce una colonna di zeri: produce celle `kind: 'open'` e una riga di testo sopra la tabella (`openAnnate`) che nomina le annate escluse e spiega perché. Il confronto 2 invece legge il **database** attraverso il giunto, quindi copre anche l'annata in corso, e la sua intestazione di colonna dice «in corso» invece di «ancora aperta». Le due viste divergono apposta: la prima confronta aste finite, la seconda risponde «chi l'aveva l'anno scorso» **mentre** l'asta è aperta, che è il momento in cui serve.
2. **Le righe sono fili, e un filo lungo uno non è una riga.** Una squadra appaiata almeno una volta compare con le colonne degli anni in cui non c'era lasciate a `kind: 'absent'` — è il caso della squadra ritirata della spec §6. Una squadra che non è estremo di nessun filo finisce in `unpaired` e la vista la **nomina**, invece di mostrarla con una riga di zeri che si legge «non ha speso niente».
3. **Nel confronto 2 le celle nominano sempre la squadra che ha comprato**, appaiata o no, perché tacere l'acquirente sarebbe una bugia peggiore. Il legame col filo viaggia in `threadIndex` (null quando l'acquirente non è appaiato), e la vista lo usa per una cosa sola: marcare le righe in cui lo stesso filo ha ricomprato lo stesso giocatore.

---

- [ ] **Passo 1: le due funzioni pure in `src/shared/domain.ts`**

In coda al file, dopo `callRound`:

```ts
/* ------------------------------------------- la lega pluriennale, spec §7 */

/**
 * Una riga di `team_lineage`, letta come coppia: questa squadra viene da quella.
 */
export type LineageEdge = { teamId: number; carriedFromTeamId: number }

/**
 * I fili di squadra di una lega pluriennale, ognuno dalla più vecchia alla più
 * recente.
 *
 * `teamIds` arriva **già ordinato per annata e poi per turno di chiamata**: è
 * quell'ordine a decidere l'ordine dei fili, e senza di lui due letture dello
 * stesso database darebbero due tabelle diverse.
 *
 * Due cose che questa funzione fa e che non sono difese inutili:
 *
 * - **Scarta un filo che punta fuori da `teamIds`.** Il servizio legge le righe
 *   di `team_lineage` per `team_id`, non per entrambi gli estremi: un'annata
 *   staccata dalla lega lascia in piedi righe la cui antenata non è più della
 *   serie, e cucirla dentro il filo porterebbe in tabella una squadra che a
 *   questa lega non appartiene più.
 * - **Non gira all'infinito su un ciclo.** Lo schema non lo vieta: `team_id` è
 *   chiave primaria e `carried_from_team_id` è unico, e la coppia A→B, B→A
 *   soddisfa tutti e due. È l'invariante 19 a vietarlo, e vive nel servizio —
 *   cioè può tacere. Un ciclo qui diventa un filo che si chiude, non un blocco
 *   dell'applicazione.
 */
export function lineageThreads(
  teamIds: readonly number[],
  edges: readonly LineageEdge[],
): number[][] {
  const known = new Set(teamIds)
  const child = new Map<number, number>()
  const ancestor = new Map<number, number>()
  for (const edge of edges) {
    if (!known.has(edge.teamId) || !known.has(edge.carriedFromTeamId)) continue
    child.set(edge.carriedFromTeamId, edge.teamId)
    ancestor.set(edge.teamId, edge.carriedFromTeamId)
  }

  const seen = new Set<number>()
  const walk = (start: number): number[] => {
    const thread: number[] = []
    let at: number | undefined = start
    while (at !== undefined && !seen.has(at)) {
      seen.add(at)
      thread.push(at)
      at = child.get(at)
    }
    return thread
  }

  const threads: number[][] = []
  // Prima le radici: chi non ha un'antenata è l'inizio di un filo.
  for (const start of teamIds) {
    if (ancestor.has(start) || seen.has(start)) continue
    threads.push(walk(start))
  }
  // Poi ciò che è rimasto, che per costruzione sta in un ciclo: `walk` si ferma
  // sul primo già visto, quindi il ciclo esce come un filo solo.
  for (const rest of teamIds) {
    if (seen.has(rest)) continue
    threads.push(walk(rest))
  }
  return threads
}

/**
 * Un acquisto di un'annata, con dentro tutto ciò che il confronto 2 stampa.
 *
 * `teamName` viaggia accanto a `teamId` e non si risolve dopo: il giunto lo ha
 * già in mano, e cercarlo una seconda volta vorrebbe dire poterlo non trovare.
 */
export type SeriesBuy = {
  seasonId: string
  identityKey: string
  name: string
  teamId: number
  teamName: string
  price: number
  slotRole: ClassicRole
}

export type RebuyGroup = {
  identityKey: string
  /** Il nome dell'annata più recente: il listone lo riscrive di anno in anno. */
  name: string
  annateCount: number
  /** Allineate a `seasonIds`, nello stesso ordine. */
  cells: (SeriesBuy | null)[]
}

/**
 * I giocatori comprati in almeno due annate, spec §7 confronto 2.
 *
 * Una cella per annata, e **al più un acquisto per cella**: `player` è unica su
 * `(season_id, source_id)` e `identity_key` è `fc-<source_id>`, quindi in una
 * stagione una chiave nomina un giocatore solo; `idx_purchase_player` è UNIQUE
 * su `(league_id, player_id)` e un'annata è una lega. Non c'è nessun ramo per il
 * doppione perché non c'è nessun doppione.
 *
 * Un acquisto la cui stagione non è fra le colonne viene scartato, e succede
 * davvero: un'annata staccata dalla lega mentre la vista era aperta.
 *
 * L'ordine è per numero di annate, poi per nome, poi per chiave — l'ultimo è lo
 * spareggio che rende la stessa lega letta due volte la stessa tabella.
 */
export function groupRebuys(
  buys: readonly SeriesBuy[],
  seasonIds: readonly string[],
): RebuyGroup[] {
  const column = new Map(seasonIds.map((id, i) => [id, i]))
  const rows = new Map<string, (SeriesBuy | null)[]>()

  for (const buy of buys) {
    const at = column.get(buy.seasonId)
    if (at === undefined) continue
    let cells = rows.get(buy.identityKey)
    if (!cells) {
      cells = seasonIds.map(() => null)
      rows.set(buy.identityKey, cells)
    }
    cells[at] = buy
  }

  const out: RebuyGroup[] = []
  for (const [identityKey, cells] of rows) {
    const present = cells.filter((c): c is SeriesBuy => c !== null)
    if (present.length < 2) continue
    out.push({
      identityKey,
      name: present[present.length - 1].name,
      annateCount: present.length,
      cells,
    })
  }

  return out.sort(
    (a, b) =>
      b.annateCount - a.annateCount ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
      (a.identityKey < b.identityKey ? -1 : a.identityKey > b.identityKey ? 1 : 0),
  )
}
```

- [ ] **Passo 2: i test delle due funzioni, in `src/shared/domain.test.ts`**

Aggiungi `groupRebuys`, `lineageThreads`, `type SeriesBuy` all'import da `./domain` in testa al file, poi in coda:

```ts
describe('lineageThreads', () => {
  const ids = [10, 11, 20, 21]

  it('cuce due annate in un filo solo, dalla più vecchia alla più recente', () => {
    expect(lineageThreads(ids, [{ teamId: 20, carriedFromTeamId: 10 }])).toEqual([
      [10, 20],
      [11],
      [21],
    ])
  })

  it('cuce tre annate di fila', () => {
    expect(
      lineageThreads([1, 2, 3], [
        { teamId: 2, carriedFromTeamId: 1 },
        { teamId: 3, carriedFromTeamId: 2 },
      ]),
    ).toEqual([[1, 2, 3]])
  })

  it('scarta un filo la cui antenata non è nell’elenco', () => {
    // L'annata dell'antenata è stata staccata dalla lega: la riga di
    // `team_lineage` c'è ancora, e non deve cucire niente.
    expect(lineageThreads([20], [{ teamId: 20, carriedFromTeamId: 99 }])).toEqual([[20]])
  })

  it('non gira all’infinito su un ciclo, e lo rende come un filo solo', () => {
    expect(
      lineageThreads([1, 2], [
        { teamId: 1, carriedFromTeamId: 2 },
        { teamId: 2, carriedFromTeamId: 1 },
      ]),
    ).toEqual([[1, 2]])
  })
})

describe('groupRebuys', () => {
  const seasons = ['2025-26', '2026-27']
  const buy = (
    seasonId: string,
    identityKey: string,
    name: string,
    teamId: number,
    teamName: string,
    price: number,
  ): SeriesBuy => ({
    seasonId,
    identityKey,
    name,
    teamId,
    teamName,
    price,
    slotRole: 'A',
  })

  it('tiene solo chi compare in almeno due annate', () => {
    const rows = groupRebuys(
      [
        buy('2025-26', 'fc-1', 'Martinez L.', 10, 'Gambe Grosse', 120),
        buy('2026-27', 'fc-1', 'Martinez', 20, 'Gambe Grosse', 145),
        buy('2026-27', 'fc-2', 'Kean', 21, 'Notte Fonda', 60),
      ],
      seasons,
    )
    // Valore d'oro: l'oggetto intero, non un `toMatchObject`. Due campi con lo
    // stesso valore si scambiano senza che niente se ne accorga.
    expect(rows).toEqual([
      {
        identityKey: 'fc-1',
        // Il nome dell'annata più recente, non quello del primo listone.
        name: 'Martinez',
        annateCount: 2,
        cells: [
          buy('2025-26', 'fc-1', 'Martinez L.', 10, 'Gambe Grosse', 120),
          buy('2026-27', 'fc-1', 'Martinez', 20, 'Gambe Grosse', 145),
        ],
      },
    ])
  })

  it('scarta un acquisto di un’annata che non è fra le colonne', () => {
    const rows = groupRebuys(
      [
        buy('2024-25', 'fc-1', 'Martinez L.', 1, 'Fuori Serie', 90),
        buy('2025-26', 'fc-1', 'Martinez L.', 10, 'Gambe Grosse', 120),
        buy('2026-27', 'fc-1', 'Martinez', 20, 'Gambe Grosse', 145),
      ],
      seasons,
    )
    expect(rows[0].annateCount).toBe(2)
    expect(rows[0].cells).toHaveLength(2)
  })

  it('ordina per numero di annate, poi per nome', () => {
    const rows = groupRebuys(
      [
        buy('2025-26', 'fc-9', 'Zaccagni', 10, 'Gambe Grosse', 30),
        buy('2026-27', 'fc-9', 'Zaccagni', 20, 'Gambe Grosse', 35),
        buy('2025-26', 'fc-3', 'Bastoni', 11, 'Notte Fonda', 40),
        buy('2026-27', 'fc-3', 'Bastoni', 21, 'Notte Fonda', 44),
      ],
      seasons,
    )
    expect(rows.map((r) => r.name)).toEqual(['Bastoni', 'Zaccagni'])
  })

  it('non tiene chi è stato comprato una volta sola', () => {
    expect(groupRebuys([buy('2026-27', 'fc-2', 'Kean', 21, 'Notte Fonda', 60)], seasons)).toEqual([])
  })
})
```

Poi:

```bash
npm test
```

- [ ] **Passo 3: rompere le guardie apposta**

Il `CLAUDE.md` lo impone: un test verde non dice che protegge qualcosa. Usa la skill `/muta` su `src/shared/domain.ts` mirando alle quattro righe che decidono:

```
/muta src/shared/domain.ts lineageThreads,groupRebuys
```

Le quattro mutazioni che devono **uccidere** un test: `!known.has(edge.carriedFromTeamId)` tolto dalla condizione di scarto; `!seen.has(at)` tolto dal `while` (il test del ciclo deve andare in timeout o fallire, non passare); `present.length < 2` portato a `< 1`; `present[present.length - 1].name` portato a `present[0].name`. Se una sopravvive, il test manca — non la riga.

Guarda il **totale** dei test, non solo i falliti: un file che non compila mostra *meno* test, non test rossi.

- [ ] **Passo 4: le due frasi che contano, in `src/shared/errors.ts`**

Dopo `anomalies` e prima di `export const errorMessages`. **Il conteggio delle annate non si riscrive qui**: `leagueYears(n)` esiste già dal Task 8, subito sotto `teams()`, e dà esattamente «nessuna annata / 1 annata / N annate». Una seconda funzione con lo stesso corpo e un altro nome è la coppia `ROLE_LABELS` / `ROLE_LABELS_ONE` che il `CLAUDE.md` racconta: esistendo in due, prendere quella sbagliata non fa fallire niente.

```ts
/**
 * Chi non compare nei confronti, e perché — spec §6: «l'assenza di dati e
 * l'assenza di lavoro si confondono», quindi la vista lo dice invece di
 * lasciare una riga di zeri a dirlo per lei.
 *
 * Prende i nomi e non il conteggio: al singolare la frase nomina la squadra, che
 * è più utile di «1 squadra», e lo zero è una frase intera perché la riga si
 * stampa sempre — è la didascalia del confronto, non un avviso.
 */
export function unpairedTeams(names: readonly string[]): string {
  if (names.length === 0) return 'Tutte le squadre hanno un filo fra le annate.'
  if (names.length === 1) {
    return `${names[0]} non è appaiata: non compare nel confronto.`
  }
  return `${names.length} squadre non sono appaiate e non compaiono nel confronto: ${names.join(', ')}.`
}

/**
 * Le annate che la spesa per reparto non può mostrare, spec §7.
 *
 * `snapshotReport` parte da uno **snapshot**: un'annata non cristallizzata non
 * ne ha uno, e la sua colonna resta vuota. La spec sceglie di dirlo invece di
 * costruire lo stesso contenuto dal database, e questa è la frase che lo dice.
 */
export function openAnnate(labels: readonly string[]): string {
  if (labels.length === 0) return 'Tutte le annate sono cristallizzate.'
  if (labels.length === 1) {
    return `${labels[0]} è ancora aperta: la sua colonna resta vuota, perché la spesa per reparto si legge dal resoconto cristallizzato.`
  }
  return `${labels.join(', ')} sono ancora aperte: le loro colonne restano vuote, perché la spesa per reparto si legge dal resoconto cristallizzato.`
}
```

- [ ] **Passo 5: i due canali in `src/shared/contracts.ts`**

`contracts` è un oggetto letterale: le forme che i due canali usano stanno **fuori** dalla mappa, accanto alle altre — dopo `leagueSummary` (riga 403), che è dove vivono già le forme della lega. Sono **quattro**, in un blocco solo, e `LEAGUE_STATUS` (riga 372) è dichiarata più in alto, quindi è già in scopo:

```ts
/* le forme dei due confronti fra annate — spec §7 */

/**
 * Una colonna della matrice: un'annata della lega.
 *
 * `version` è la cristallizzazione da cui vengono le cifre, e **null vuol dire
 * annata mai cristallizzata**. Non è ridondante con `status`: una lega riaperta
 * è tornata in `review` e ha comunque uno snapshot da cui leggere, e resta una
 * colonna piena — è `version` a dire da dove viene il numero, che è la domanda a
 * cui la colonna deve rispondere.
 */
const annataColumn = z.object({
  leagueId: z.number().int(),
  seasonId: z.string(),
  seasonLabel: z.string(),
  status: LEAGUE_STATUS,
  version: z.number().int().positive().nullable(),
})

const unpairedTeam = z.object({
  teamId: z.number().int(),
  leagueId: z.number().int(),
  seasonLabel: z.string(),
  teamName: z.string(),
})

/**
 * Una cella della spesa per reparto, e tre casi che non sono lo stesso.
 *
 * `absent` è «il filo non aveva una squadra in quell'annata» — la squadra
 * ritirata della spec §6, le cui annate passate restano in tabella. `open` è
 * «l'annata non è cristallizzata»: la squadra c'è, le cifre no, e **non sono
 * zero**. Un'unione discriminata e non un nullable perché null li
 * confonderebbe, che è precisamente ciò che la spec §6 vieta.
 */
const spendingCell = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('spent'),
    teamId: z.number().int(),
    teamName: z.string(),
    spent: z.number().int(),
    byRole: z.object({
      P: z.number().int(),
      D: z.number().int(),
      C: z.number().int(),
      A: z.number().int(),
    }),
  }),
  z.object({ kind: z.literal('open'), teamId: z.number().int(), teamName: z.string() }),
  z.object({ kind: z.literal('absent') }),
])

const rebuyCell = z.object({
  teamId: z.number().int(),
  teamName: z.string(),
  /**
   * L'indice del filo in `series.spending`, o null se quella squadra non è
   * appaiata. Serve a una cosa sola: dire se a ricomprarlo è stata **la stessa**
   * squadra. L'acquirente viene nominato comunque — tacerlo perché non è
   * appaiato sarebbe una bugia, non una omissione.
   */
  threadIndex: z.number().int().nullable(),
  price: z.number().int(),
  slotRole: z.enum(CLASSIC_ROLES),
})
```

E dentro `contracts`, subito dopo il blocco `'snapshot.import'` e prima di `'player.list'`:

```ts
  /* i confronti fra annate — spec §7 */

  /**
   * Confronto 1: una riga per filo di squadra, una colonna per annata, P/D/C/A
   * e totale.
   *
   * Parte da uno **snapshot** e non dal database, e la spec §7 lo sceglie
   * apposta: «confrontare un'asta a metà con una finita è un paragone che
   * inganna». Le annate mai cristallizzate hanno `version: null` e celle `open`,
   * e la vista lo scrive con `openAnnate`.
   */
  'series.spending': {
    input: z.object({ seriesId: z.number().int() }),
    output: z.object({
      seriesName: z.string(),
      annate: z.array(annataColumn),
      rows: z.array(
        z.object({
          /** Il nome della squadra nell'annata più recente del filo. */
          label: z.string(),
          teamIds: z.array(z.number().int()),
          cells: z.array(spendingCell),
        }),
      ),
      unpaired: z.array(unpairedTeam),
    }),
  },

  /**
   * Confronto 2: i giocatori comprati in almeno due annate della stessa lega.
   *
   * Legge il **database** attraverso il giunto, non gli snapshot: qui l'annata
   * in corso ha senso — «chi ce l'aveva l'anno scorso» è una domanda che si fa
   * mentre l'asta è aperta — e la colonna aperta si nomina «in corso» invece di
   * restare vuota. È la differenza voluta col canale qui sopra.
   */
  'series.rebuys': {
    input: z.object({ seriesId: z.number().int() }),
    output: z.object({
      seriesName: z.string(),
      annate: z.array(annataColumn),
      rows: z.array(
        z.object({
          identityKey: z.string(),
          name: z.string(),
          annateCount: z.number().int(),
          cells: z.array(rebuyCell.nullable()),
        }),
      ),
      unpaired: z.array(unpairedTeam),
    }),
  },
```

- [ ] **Passo 6: i tipi in `src/shared/types.ts`**

In coda:

```ts
/** La matrice della spesa per reparto, spec §7 confronto 1. */
export type SeriesSpending = Output<'series.spending'>
export type AnnataColumn = SeriesSpending['annate'][number]
export type SpendingRow = SeriesSpending['rows'][number]
export type SpendingCell = SpendingRow['cells'][number]
/** Una squadra che non è estremo di nessun filo: la vista la nomina. */
export type UnpairedTeam = SeriesSpending['unpaired'][number]

/** I giocatori ricomprati, spec §7 confronto 2. */
export type SeriesRebuys = Output<'series.rebuys'>
export type RebuyLine = SeriesRebuys['rows'][number]
export type RebuyCell = NonNullable<RebuyLine['cells'][number]>
```

- [ ] **Passo 7: il secondo lettore del giunto, in coda a `src/main/services/price-history.ts`**

Il Task 11 crea questo file e ci scrive dentro il permesso di attraversare le stagioni, nel riquadro `ATTENZIONE`. Il confronto 2 fa la **stessa** lettura per tutti i giocatori invece che per uno, e va accanto a quel permesso: messa in `comparison.ts` sarebbe la seconda traversata dell'applicazione senza il paragrafo che la giustifica, cioè la prossima riga cancellata da chi crede di aver trovato un difetto.

Le tabelle sono le stesse che il Task 11 importa già — `fantaTeam, league, player, purchase` — e non serve aggiungerne: il confronto 2 non stampa il club, quindi niente `serieATeam`, e la label dell'annata la porta la colonna. L'unico import nuovo è il tipo del ruolo:

```ts
import type { ClassicRole } from '@shared/domain'
```

E in coda al file:

```ts
/**
 * Un acquisto di un'annata qualunque della serie.
 *
 * I campi sono **esattamente** quelli che il confronto 2 stampa, e non uno di
 * più: `seasonLabel` e il club del giocatore sarebbero due colonne che nessuno
 * legge, e un campo che nessuno consuma è indistinguibile da un campo rotto.
 * La label dell'annata la porta già la colonna, che viene da `season`.
 */
export type CarriedPurchase = {
  seasonId: string
  teamId: number
  teamName: string
  identityKey: string
  playerName: string
  price: number
  slotRole: ClassicRole
}

/**
 * Tutti gli acquisti di tutte le annate della serie.
 *
 * Vale il riquadro qui sopra: `identity_key` è la stessa in ogni stagione, e qui
 * l'attraversamento **è** la funzionalità. La differenza con `priceHistory` è
 * solo la domanda — là un giocatore e le annate *precedenti*, qua tutti e tutte,
 * annata in corso compresa, perché il confronto 2 serve mentre l'asta è aperta.
 *
 * Il nome del giocatore esce dal listone **di quell'anno**: `purchase.player_id`
 * punta al giocatore della stagione della sua lega (invariante 7), quindi la
 * riga di `player` che si aggancia qui è già quella giusta senza filtrare per
 * stagione. `groupRebuys` sceglie poi quale nome mostrare, e sceglie il più
 * recente.
 */
export function readSeriesPurchases(on: Reader, seriesId: number): CarriedPurchase[] {
  return on
    .select({
      seasonId: league.seasonId,
      teamId: fantaTeam.id,
      teamName: fantaTeam.name,
      identityKey: player.identityKey,
      playerName: player.name,
      price: purchase.price,
      slotRole: purchase.slotRole,
    })
    .from(purchase)
    .innerJoin(league, eq(purchase.leagueId, league.id))
    .innerJoin(fantaTeam, eq(purchase.fantaTeamId, fantaTeam.id))
    .innerJoin(player, eq(purchase.playerId, player.id))
    .where(eq(league.seriesId, seriesId))
    .all()
}
```

- [ ] **Passo 8: il servizio `src/main/services/comparison.ts`**

```ts
import { asc, eq, inArray } from 'drizzle-orm'
import type { Input } from '@shared/contracts'
import { groupRebuys, lineageThreads, type LineageEdge, type SeriesBuy } from '@shared/domain'
import { raise } from '@shared/errors'
import { snapshotReport, type TeamReport } from '@shared/snapshot'
import type { AnnataColumn, SeriesRebuys, SeriesSpending, UnpairedTeam } from '@shared/types'
import type { Db } from '../db/client'
import { fantaTeam, league, leagueSeries, season, teamLineage } from '../db/schema'
import { readSeriesPurchases } from './price-history'
import { listSnapshots, readSnapshot } from './snapshot'

/**
 * I due confronti fra annate della spec §7.
 *
 * Sola lettura: qui dentro non c'è nessuna scrittura, quindi nessuna
 * transazione. Le due funzioni pure che fanno il lavoro stanno in `domain.ts` e
 * si provano con Vitest; questo file legge le righe che le alimentano.
 *
 * **Il confronto 1 parte da uno snapshot, il 2 dal database**, e la differenza è
 * una scelta della spec, non una svista: la spesa per reparto di un'asta a metà
 * confrontata con una finita è un paragone che inganna, mentre «chi ce l'aveva
 * l'anno scorso» serve proprio durante l'asta.
 */

type Reader = Pick<Db, 'select'>

type SeriesTeam = {
  id: number
  uuid: string
  leagueId: number
  name: string
  orderIndex: number
}

type Frame = {
  seriesName: string
  annate: AnnataColumn[]
  /** leagueId → indice della colonna. */
  column: Record<number, number>
  byId: Record<number, SeriesTeam>
  /** I fili lunghi almeno due: le righe delle due viste. */
  rows: number[][]
  unpaired: UnpairedTeam[]
}

/**
 * Tutto ciò che le due viste hanno in comune: le colonne, i fili, chi resta
 * fuori.
 *
 * L'elenco piatto delle squadre resta **dentro** questa funzione e non esce nel
 * `Frame`: nessuno dei due canali lo consuma, e un campo che nessuno legge è
 * indistinguibile da un campo che nessuno ha finito di collegare. Quel che serve
 * fuori è l'indice `byId`, che i fili attraversano.
 *
 * Gli indici sono oggetti semplici e non `Map` di proposito: senza
 * `noUncheckedIndexedAccess` un accesso per chiave a un `Record` è tipizzato
 * pieno, e questo file resta senza un solo `!` e senza ripieghi che nascondono
 * un caso vero. Dove l'assenza è un caso vero il tipo la dichiara — `| undefined`
 * — e allora il ramo si vede.
 */
function frameOf(on: Reader, seriesId: number): Frame {
  const row = on
    .select({ name: leagueSeries.name })
    .from(leagueSeries)
    .where(eq(leagueSeries.id, seriesId))
    .get()
  if (!row) raise('SERIES_MISSING')

  const annate: AnnataColumn[] = on
    .select({
      leagueId: league.id,
      seasonId: league.seasonId,
      seasonLabel: season.label,
      status: league.status,
    })
    .from(league)
    .innerJoin(season, eq(league.seasonId, season.id))
    .where(eq(league.seriesId, seriesId))
    // Dalla più vecchia alla più recente: si legge da sinistra a destra come
    // passa il tempo, e `groupRebuys` prende il nome dall'ultima colonna piena.
    .orderBy(asc(league.seasonId))
    .all()
    .map((a) => ({ ...a, version: listSnapshots(on, a.leagueId)[0]?.version ?? null }))

  const column: Record<number, number> = {}
  annate.forEach((a, i) => {
    column[a.leagueId] = i
  })
  const leagueIds = annate.map((a) => a.leagueId)

  // Una serie senza annate esiste: `series.detach` toglie l'ultima. `inArray`
  // con una lista vuota non è una query valida, quindi la domanda non si fa.
  const teams: SeriesTeam[] =
    leagueIds.length === 0
      ? []
      : on
          .select({
            id: fantaTeam.id,
            uuid: fantaTeam.uuid,
            leagueId: fantaTeam.leagueId,
            name: fantaTeam.name,
            orderIndex: fantaTeam.orderIndex,
          })
          .from(fantaTeam)
          .where(inArray(fantaTeam.leagueId, leagueIds))
          .all()
          .sort(
            (a, b) =>
              column[a.leagueId] - column[b.leagueId] || a.orderIndex - b.orderIndex,
          )

  const byId: Record<number, SeriesTeam> = {}
  for (const team of teams) byId[team.id] = team

  /*
    Per `team_id` e non per entrambi gli estremi.

    Le righe di `team_lineage` che partono dalle squadre di questa lega sono
    tutte quelle che la riguardano; se un'antenata sta in un'annata che nel
    frattempo è stata staccata, la riga c'è ancora e `lineageThreads` la scarta.
    Filtrare qui anche l'antenata renderebbe quella guardia irraggiungibile —
    cioè una riga che nessun test può provare.
  */
  const edges: LineageEdge[] =
    teams.length === 0
      ? []
      : on
          .select({
            teamId: teamLineage.teamId,
            carriedFromTeamId: teamLineage.carriedFromTeamId,
          })
          .from(teamLineage)
          .where(
            inArray(
              teamLineage.teamId,
              teams.map((t) => t.id),
            ),
          )
          .all()

  const threads = lineageThreads(
    teams.map((t) => t.id),
    edges,
  )

  /*
    Le righe: i fili lunghi almeno due.

    L'ordine è l'annata più recente in cui il filo compare — così i fili vivi
    stanno in cima e quelli che si sono fermati scendono — e a parità il turno di
    chiamata di quell'annata, che è l'ordine che la lega usa dappertutto. Il
    terzo spareggio sull'id non serve a niente se non a rendere la stessa lega
    letta due volte la stessa tabella, che è esattamente a cosa serve.
  */
  const rows = threads
    .filter((thread) => thread.length >= 2)
    .map((thread) => {
      const newest = byId[thread[thread.length - 1]]
      return { thread, at: column[newest.leagueId], order: newest.orderIndex, id: newest.id }
    })
    .sort((a, b) => b.at - a.at || a.order - b.order || a.id - b.id)
    .map((r) => r.thread)

  const paired = new Set(rows.flat())
  const unpaired: UnpairedTeam[] = teams
    .filter((t) => !paired.has(t.id))
    .map((t) => ({
      teamId: t.id,
      leagueId: t.leagueId,
      seasonLabel: annate[column[t.leagueId]].seasonLabel,
      teamName: t.name,
    }))

  return { seriesName: row.name, annate, column, byId, rows, unpaired }
}

/**
 * Confronto 1, spec §7: «una riga per filo di squadra, una colonna per annata,
 * P/D/C/A e totale. La matrice è una chiamata per annata».
 */
export function seriesSpending(input: Input<'series.spending'>, db: Db): SeriesSpending {
  const frame = frameOf(db, input.seriesId)

  // Una chiamata a `snapshotReport` per annata cristallizzata, e null per le
  // altre. `readSnapshot` senza versione risponde l'ultima, che è quella che il
  // resoconto mostra di suo.
  const reports: (Record<string, TeamReport | undefined> | null)[] = frame.annate.map((a) => {
    if (a.version === null) return null
    const detail = readSnapshot(db, a.leagueId)
    if (!detail) return null
    const byUuid: Record<string, TeamReport | undefined> = {}
    for (const team of snapshotReport(detail.file).teams) byUuid[team.uuid] = team
    return byUuid
  })

  const rows = frame.rows.map((thread) => {
    const inColumn: Record<number, SeriesTeam | undefined> = {}
    for (const id of thread) {
      const team = frame.byId[id]
      inColumn[frame.column[team.leagueId]] = team
    }

    const cells = frame.annate.map((_, i): SeriesSpending['rows'][number]['cells'][number] => {
      const team = inColumn[i]
      // Il filo non aveva una squadra in quell'annata: si era ritirata, o non
      // era ancora nata. Spec §6: «le colonne degli anni in cui non c'era
      // lasciate vuote».
      if (!team) return { kind: 'absent' }

      const report = reports[i]
      // L'annata non è mai stata cristallizzata. La squadra c'è e ha un nome; le
      // cifre no, e zero sarebbe una risposta finta a una domanda senza
      // risposta.
      if (!report) return { kind: 'open', teamId: team.id, teamName: team.name }

      const found = report[team.uuid]
      // Lo snapshot è la fotografia di quel momento: una squadra che dentro
      // quella fotografia non c'è vale «non c'era», perché è ciò che la
      // fotografia dice. Dire zero sarebbe inventare una rosa vuota.
      if (!found) return { kind: 'absent' }

      return {
        kind: 'spent',
        teamId: team.id,
        teamName: team.name,
        spent: found.spent,
        byRole: {
          P: found.byRole.P.spent,
          D: found.byRole.D.spent,
          C: found.byRole.C.spent,
          A: found.byRole.A.spent,
        },
      }
    })

    return {
      label: frame.byId[thread[thread.length - 1]].name,
      teamIds: [...thread],
      cells,
    }
  })

  return {
    seriesName: frame.seriesName,
    annate: frame.annate,
    rows,
    unpaired: frame.unpaired,
  }
}

/**
 * Confronto 2, spec §7: «giocatore, e per ogni annata chi l'ha preso e a
 * quanto. Solo chi compare in ≥2 annate».
 *
 * Il giunto risolve il giocatore per `identity_key` **attraverso** le stagioni,
 * ed è il permesso scritto in testa a `price-history.ts`: la trappola del
 * `CLAUDE.md` resta vera dove vale — una ricerca che deve agganciare *un*
 * giocatore di *una* stagione filtra anche per stagione — e qui la domanda è
 * un'altra.
 */
export function seriesRebuys(input: Input<'series.rebuys'>, db: Db): SeriesRebuys {
  const frame = frameOf(db, input.seriesId)

  const threadOf: Record<number, number | undefined> = {}
  frame.rows.forEach((thread, i) => {
    for (const id of thread) threadOf[id] = i
  })

  const buys: SeriesBuy[] = readSeriesPurchases(db, input.seriesId).map((p) => ({
    seasonId: p.seasonId,
    identityKey: p.identityKey,
    name: p.playerName,
    teamId: p.teamId,
    teamName: p.teamName,
    price: p.price,
    slotRole: p.slotRole,
  }))

  const rows = groupRebuys(
    buys,
    frame.annate.map((a) => a.seasonId),
  ).map((group) => ({
    identityKey: group.identityKey,
    name: group.name,
    annateCount: group.annateCount,
    cells: group.cells.map((cell) =>
      cell === null
        ? null
        : {
            teamId: cell.teamId,
            teamName: cell.teamName,
            threadIndex: threadOf[cell.teamId] ?? null,
            price: cell.price,
            slotRole: cell.slotRole,
          },
    ),
  }))

  return {
    seriesName: frame.seriesName,
    annate: frame.annate,
    rows,
    unpaired: frame.unpaired,
  }
}
```

- [ ] **Passo 9: gli handler in `src/main/ipc/handlers.ts`**

Import, accanto agli altri servizi (riga 22 circa, vicino a `import { crystallise, … } from '../services/snapshot'`):

```ts
import { seriesRebuys, seriesSpending } from '../services/comparison'
```

E nella mappa, subito dopo `'snapshot.import'`:

```ts
  'series.spending': (input, ctx) => seriesSpending(input, ctx.db),
  'series.rebuys': (input, ctx) => seriesRebuys(input, ctx.db),
```

`coverage.test.ts` confronta i due insiemi: senza queste due righe cade, e cade dicendo la cosa giusta. Verifica anche che la catena non abbia tirato dentro `electron` — `comparison.ts` importa solo drizzle, `@shared` e due servizi che già ci sono:

```bash
npm test -- coverage
```

- [ ] **Passo 10: il telaio del renderer, `src/renderer/src/features/comparison/frame.tsx`**

```tsx
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { call } from '@/lib/ipc'
import { leagueYears, unpairedTeams } from '@shared/errors'
import type { AnnataColumn, LeagueSeries, UnpairedTeam } from '@shared/types'

/**
 * Le parti che i due confronti della spec §7 hanno in comune.
 *
 * La rotta porta l'id di un'**annata**, non della lega: è l'annata che si sta
 * guardando, e le due viste risalgono da lì alla lega pluriennale. `series.list`
 * è già in cache — la Home e il selettore la chiedono — quindi non è una
 * chiamata in più, è la stessa.
 */
export function useSeriesOf(leagueId: number): {
  isPending: boolean
  isError: boolean
  series: LeagueSeries | null
} {
  const q = useQuery({
    queryKey: ['series.list'],
    queryFn: () => call('series.list'),
    enabled: Number.isInteger(leagueId),
  })
  const series = useMemo(
    () => q.data?.find((s) => s.annate.some((a) => a.leagueId === leagueId)) ?? null,
    [q.data, leagueId],
  )
  return { isPending: q.isPending, isError: q.isError, series }
}

export function ComparisonFrame({
  name,
  subtitle,
  count,
  children,
}: {
  name: string
  subtitle: string
  count: number
  children: React.ReactNode
}): JSX.Element {
  return (
    <div className="flex h-full flex-col p-4">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="font-display text-heading font-medium">{name}</h1>
        <span className="text-base text-fg-muted">{subtitle}</span>
        <span className="text-base text-fg-muted">{leagueYears(count)}</span>
      </header>
      {/* La tabella scorre dentro il suo riquadro: con dieci squadre e quattro
          annate sfora in larghezza, e il corpo della pagina non deve scorrere
          di lato per lei. */}
      <div className="mt-4 min-h-0 flex-1 overflow-auto">{children}</div>
    </div>
  )
}

/**
 * L'intestazione di una colonna: la stagione, e da dove vengono le sue cifre.
 *
 * `openLabel` cambia fra le due viste apposta. Nella spesa per reparto
 * un'annata aperta **non ha cifre** — «ancora aperta» — mentre nei giocatori
 * ricomprati le ha, perché quella vista legge il database: «in corso», che dice
 * che la colonna è ancora incompleta senza promettere che sia vuota.
 */
export function AnnataHead({
  annata,
  openLabel,
}: {
  annata: AnnataColumn
  openLabel: string
}): JSX.Element {
  return (
    <th scope="col" className="px-3 py-1 text-left align-bottom font-normal">
      <span className="block text-base">{annata.seasonLabel}</span>
      <span className="block text-micro text-fg-muted">
        {annata.version === null ? openLabel : `versione ${annata.version}`}
      </span>
    </th>
  )
}

/**
 * Chi non compare, e perché — spec §6.
 *
 * Si stampa **sempre**, anche quando non manca nessuno: è la didascalia del
 * confronto e non un avviso, e un lettore che non la vede non sa se la tabella
 * è completa o se qualcuno è stato lasciato fuori in silenzio.
 */
export function Unpaired({ teams }: { teams: readonly UnpairedTeam[] }): JSX.Element {
  return (
    <p className="mt-4 border-t border-line pt-2 text-base text-fg-muted">
      {unpairedTeams(teams.map((t) => `${t.teamName} (${t.seasonLabel})`))}
    </p>
  )
}

/** Le due viste dicono la stessa cosa quando la lega non ne ha abbastanza. */
export function TooFew({ count }: { count: number }): JSX.Element {
  return (
    <p className="text-base text-fg-muted">
      Questa lega ha {leagueYears(count)}: il confronto comincia dalla seconda.
    </p>
  )
}
```

- [ ] **Passo 11: `src/renderer/src/features/comparison/SpendingView.tsx`**

```tsx
import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import Figure from '@/components/Figure'
import { call, IpcError } from '@/lib/ipc'
import { useLeagueStore } from '@/stores/league'
import { CLASSIC_ROLES, ROLE_LABELS } from '@shared/domain'
import { errorMessages, openAnnate } from '@shared/errors'
import type { SpendingCell } from '@shared/types'
import { AnnataHead, ComparisonFrame, TooFew, Unpaired, useSeriesOf } from './frame'

/**
 * Confronto 1 della spec §7: la spesa per reparto, un filo di squadra per riga
 * e un'annata per colonna.
 *
 * Le cifre vengono dagli **snapshot**, e la riga sotto l'intestazione lo dice
 * per nome: la spec §7 sceglie di elencare solo le annate cristallizzate, e una
 * scelta che non si legge a schermo è indistinguibile da un difetto.
 */
export default function SpendingView(): JSX.Element {
  const params = useParams()
  const id = window.Number(params.id)
  const setActive = useLeagueStore((s) => s.setActiveLeague)

  useEffect(() => {
    if (Number.isInteger(id)) setActive(id)
  }, [id, setActive])

  const { isPending: seriesPending, series } = useSeriesOf(id)
  // `enabled` tiene ferma la query finché la serie non c'è; il -1 non arriva mai
  // al canale, ed evita di dover rendere l'id nullable fin qui.
  const seriesId = series?.id ?? -1

  const data = useQuery({
    queryKey: ['series.spending', seriesId],
    queryFn: () => call('series.spending', { seriesId }),
    enabled: series !== null,
  })

  if (seriesPending) return <div className="p-4" />

  if (series === null) {
    return (
      <div className="p-4">
        <p className="text-base text-fg-muted">
          Questa annata non fa parte di nessuna lega pluriennale.
        </p>
      </div>
    )
  }

  if (data.isPending) {
    return (
      <ComparisonFrame name={series.name} subtitle="spesa per reparto" count={series.annate.length}>
        {null}
      </ComparisonFrame>
    )
  }

  if (data.isError) {
    return (
      <ComparisonFrame name={series.name} subtitle="spesa per reparto" count={series.annate.length}>
        <p className="text-base text-blocking">
          {data.error instanceof IpcError ? data.error.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </ComparisonFrame>
    )
  }

  const report = data.data
  const open = report.annate.filter((a) => a.version === null)

  return (
    <ComparisonFrame
      name={report.seriesName}
      subtitle="spesa per reparto"
      count={report.annate.length}
    >
      {report.annate.length < 2 ? (
        <TooFew count={report.annate.length} />
      ) : (
        <>
          <p className="mb-3 text-base text-fg-muted">{openAnnate(open.map((a) => a.seasonLabel))}</p>

          {report.rows.length === 0 ? (
            // Uno stato vuoto è un invito ad agire, non una constatazione.
            <p className="text-base text-fg-muted">
              Nessuna squadra è appaiata. Appaia le squadre per vedere chi ha
              speso cosa da un anno all’altro.
            </p>
          ) : (
            <table className="w-full border-collapse text-base">
              <thead>
                <tr className="border-b border-line">
                  <th scope="col" className="px-3 py-1 text-left align-bottom font-normal">
                    squadra
                  </th>
                  {report.annate.map((a) => (
                    <AnnataHead key={a.leagueId} annata={a} openLabel="ancora aperta" />
                  ))}
                </tr>
              </thead>

              {report.rows.map((row) => (
                <tbody key={row.teamIds.join('-')} className="border-b border-line">
                  <tr className="bg-surface-raised">
                    <th scope="row" className="px-3 py-1 text-left font-medium">
                      {row.label}
                    </th>
                    {row.cells.map((cell, i) => (
                      <td key={report.annate[i].leagueId} className="px-3 py-1 text-fg-muted">
                        <Name cell={cell} />
                      </td>
                    ))}
                  </tr>

                  {CLASSIC_ROLES.map((role) => (
                    <tr key={role}>
                      <th scope="row" className="px-3 py-0.5 text-left font-normal text-fg-muted">
                        {ROLE_LABELS[role]}
                      </th>
                      {row.cells.map((cell, i) => (
                        <td key={report.annate[i].leagueId} className="px-3 py-0.5">
                          {cell.kind === 'spent' ? (
                            <Figure value={cell.byRole[role]} kind="money" />
                          ) : (
                            <Empty kind={cell.kind} />
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}

                  <tr>
                    <th scope="row" className="px-3 py-1 text-left font-normal">
                      totale
                    </th>
                    {row.cells.map((cell, i) => (
                      <td key={report.annate[i].leagueId} className="px-3 py-1">
                        {cell.kind === 'spent' ? (
                          <Figure value={cell.spent} kind="money" />
                        ) : (
                          <Empty kind={cell.kind} />
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              ))}
            </table>
          )}

          <Unpaired teams={report.unpaired} />
        </>
      )}
    </ComparisonFrame>
  )
}

/** Il nome che il filo aveva in quell'annata: cambia di anno in anno, ed è metà
    del motivo per cui questa tabella si guarda. */
function Name({ cell }: { cell: SpendingCell }): JSX.Element {
  if (cell.kind === 'absent') return <Empty kind="absent" />
  return <span>{cell.teamName}</span>
}

/**
 * Le due assenze, che non sono la stessa cosa e non si disegnano uguali.
 *
 * `absent` porta un trattino, perché in quell'annata quella squadra non c'era.
 * `open` non porta niente: la squadra c'è, e un trattino direbbe il contrario —
 * a spiegare la colonna vuota è la sua intestazione, «ancora aperta». Per chi
 * non vede la colonna, `sr-only` dice quale delle due è.
 */
function Empty({ kind }: { kind: 'open' | 'absent' }): JSX.Element {
  return kind === 'absent' ? (
    <span className="text-fg-muted">
      —<span className="sr-only">non c’era</span>
    </span>
  ) : (
    <span className="sr-only">annata ancora aperta</span>
  )
}
```

- [ ] **Passo 12: `src/renderer/src/features/comparison/RebuysView.tsx`**

```tsx
import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import Figure from '@/components/Figure'
import { call, IpcError } from '@/lib/ipc'
import { useLeagueStore } from '@/stores/league'
import { errorMessages, leagueYears } from '@shared/errors'
import type { RebuyLine } from '@shared/types'
import { AnnataHead, ComparisonFrame, TooFew, Unpaired, useSeriesOf } from './frame'

/**
 * Confronto 2 della spec §7: i giocatori comprati in almeno due annate della
 * stessa lega, e chi li ha presi.
 *
 * A differenza della spesa per reparto, questa vista legge il **database** e non
 * gli snapshot, quindi l'annata in corso c'è. La sua colonna dice «in corso»,
 * perché una colonna che si riempie mentre la guardi non è una colonna finita.
 */
export default function RebuysView(): JSX.Element {
  const params = useParams()
  const id = window.Number(params.id)
  const setActive = useLeagueStore((s) => s.setActiveLeague)

  useEffect(() => {
    if (Number.isInteger(id)) setActive(id)
  }, [id, setActive])

  const { isPending: seriesPending, series } = useSeriesOf(id)
  const seriesId = series?.id ?? -1

  const data = useQuery({
    queryKey: ['series.rebuys', seriesId],
    queryFn: () => call('series.rebuys', { seriesId }),
    enabled: series !== null,
  })

  if (seriesPending) return <div className="p-4" />

  if (series === null) {
    return (
      <div className="p-4">
        <p className="text-base text-fg-muted">
          Questa annata non fa parte di nessuna lega pluriennale.
        </p>
      </div>
    )
  }

  if (data.isPending) {
    return (
      <ComparisonFrame
        name={series.name}
        subtitle="giocatori ricomprati"
        count={series.annate.length}
      >
        {null}
      </ComparisonFrame>
    )
  }

  if (data.isError) {
    return (
      <ComparisonFrame
        name={series.name}
        subtitle="giocatori ricomprati"
        count={series.annate.length}
      >
        <p className="text-base text-blocking">
          {data.error instanceof IpcError ? data.error.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </ComparisonFrame>
    )
  }

  const report = data.data

  return (
    <ComparisonFrame
      name={report.seriesName}
      subtitle="giocatori ricomprati"
      count={report.annate.length}
    >
      {report.annate.length < 2 ? (
        <TooFew count={report.annate.length} />
      ) : (
        <>
          {report.rows.length === 0 ? (
            <p className="text-base text-fg-muted">
              Nessun giocatore è stato comprato in più di un’annata. Il confronto
              si riempie da sé man mano che le aste si ripetono.
            </p>
          ) : (
            <table className="w-full border-collapse text-base">
              <thead>
                <tr className="border-b border-line">
                  <th scope="col" className="px-3 py-1 text-left align-bottom font-normal">
                    giocatore
                  </th>
                  {report.annate.map((a) => (
                    <AnnataHead key={a.leagueId} annata={a} openLabel="in corso" />
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <Row key={row.identityKey} row={row} columns={report.annate} />
                ))}
              </tbody>
            </table>
          )}

          <Unpaired teams={report.unpaired} />
        </>
      )}
    </ComparisonFrame>
  )
}

function Row({
  row,
  columns,
}: {
  row: RebuyLine
  columns: readonly { leagueId: number }[]
}): JSX.Element {
  /*
    «Stessa squadra» vuol dire lo stesso **filo**, non lo stesso nome: una
    squadra che cambia nome fra un anno e l'altro resta la stessa, ed è
    precisamente il caso per cui l'appaiamento esiste. Un filo nullo — una
    squadra non appaiata — non fa mai «stessa squadra», perché nessuno ha ancora
    detto che lo sia.
  */
  const threads = new Set(row.cells.flatMap((c) => (c === null ? [] : [c.threadIndex])))
  const sameTeam = threads.size === 1 && !threads.has(null)

  return (
    <tr className="border-b border-line">
      <th scope="row" className="px-3 py-1 text-left font-normal">
        <span className="block">{row.name}</span>
        <span className="block text-micro text-fg-muted">
          in {leagueYears(row.annateCount)}
          {sameTeam && ' · stessa squadra'}
        </span>
      </th>
      {row.cells.map((cell, i) => (
        <td key={columns[i].leagueId} className="px-3 py-1">
          {cell === null ? (
            <span className="text-fg-muted">
              —<span className="sr-only">non l’ha preso nessuno</span>
            </span>
          ) : (
            <span className="flex items-baseline gap-2">
              <span className="w-4 shrink-0 text-fg-muted">{cell.slotRole}</span>
              <span className="min-w-0 flex-1 truncate">{cell.teamName}</span>
              <Figure value={cell.price} kind="money" className="w-10 shrink-0 text-right" />
            </span>
          )}
        </td>
      ))}
    </tr>
  )
}
```

- [ ] **Passo 13: le rotte e i due ingressi**

In `src/renderer/src/App.tsx`, accanto agli altri import di vista (righe 5-17):

```tsx
import RebuysView from './features/comparison/RebuysView'
import SpendingView from './features/comparison/SpendingView'
```

E fra `/lega/:id/revisione` e `/lega/:id/resoconto`:

```tsx
              <Route path="/lega/:id/spesa" element={<SpendingView />} />
              <Route path="/lega/:id/ricomprati" element={<RebuysView />} />
```

In `src/renderer/src/features/leagues/LeagueView.tsx`, `Link` è **già** nell'import di
`react-router-dom`: ce lo mette il Task 10 per il varco «Appaia le squadre». Non riaggiungerlo.

Quello che manca è `leagueYears`, e va **dentro la riga 17**, che importa già dallo stesso modulo:

```tsx
import { errorMessages, leagueYears, notices, warningMessage } from '@shared/errors'
```

Poi, accanto agli altri import di feature:

```tsx
import { useSeriesOf } from '../comparison/frame'
```

Dentro `Loaded` — non dentro `LeagueView` — accanto alle altre query. **`id` lì non esiste**: sta
nel componente di sopra, e la lega arriva come prop:

```tsx
  const { series } = useSeriesOf(league.id)
```

e inserisci questa sezione **subito prima** di `<section className="mt-10 border-t border-line pt-4">` (riga 348):

```tsx
      {/* I due confronti della spec §7. Compaiono solo da due annate in su:
          con una sola non c'è niente da confrontare, e un ingresso che porta a
          una frase di scuse è peggio di nessun ingresso. */}
      {series !== null && series.annate.length > 1 && (
        <section className="mt-10">
          <h2 className="text-title font-medium">Confronto fra annate</h2>
          <p className="mt-2 text-base text-fg-muted">
            {series.name} · {leagueYears(series.annate.length)}
          </p>
          <nav className="mt-3 flex flex-wrap gap-3">
            <Link
              className="rounded-md border border-line bg-surface-raised px-3 py-1 text-base"
              to={`/lega/${league.id}/spesa`}
            >
              Spesa per reparto
            </Link>
            <Link
              className="rounded-md border border-line bg-surface-raised px-3 py-1 text-base"
              to={`/lega/${league.id}/ricomprati`}
            >
              Giocatori ricomprati
            </Link>
          </nav>
        </section>
      )}
```

Poi:

```bash
npm run typecheck && npm test
```

- [ ] **Passo 14: il documento 3, elenco e conteggio**

Il conteggio si **ricava contando l'insieme**, non sommando due a mano — due errori opposti si annullano, e questa repo ci è già passata:

```bash
grep -cE "^\s{2}'[a-zA-Z]+\.[a-zA-Z]+': \{" src/shared/contracts.ts
npx tsx -e "import { contracts } from './src/shared/contracts'; process.stdout.write(String(Object.keys(contracts).length) + '\n')"
```

I due numeri devono coincidere; se non coincidono, è il `grep` del documento a essere sbagliato, non `contracts.ts`. Scrivi **quel** numero in `docs/03-architettura.md:275` al posto di quello che c'è, e aggiungi al blocco dell'elenco, sulla riga del gruppo `series.` che i task precedenti hanno lasciato:

```
series.spending         series.rebuys
```

Aggiungi subito sotto il blocco una riga di prosa:

```
**I due canali dei confronti leggono da due posti diversi, ed è voluto.** `series.spending`
parte dagli snapshot — la spec sceglie di confrontare solo le annate cristallizzate — mentre
`series.rebuys` legge il database, perché «chi ce l'aveva l'anno scorso» è una domanda che si fa
mentre l'asta è aperta. Le due intestazioni di colonna lo dicono con due parole diverse,
«ancora aperta» e «in corso».
```

- [ ] **Passo 15: provare i due servizi contro un database vero, nei due versi**

I test girano su Node e non toccano il database: i join, i tre generi di cella e i `threadIndex` si
vedono solo eseguendo. Il database dell'harness è **in memoria** — non è quello di sviluppo, che ha
zero acquisti in un'annata precedente e quindi non distingue una lega pluriennale da una annuale —
e le tre annate se le semina da sé.

```bash
cp .claude/skills/prova-servizio/harness.ts "$SCRATCH/h-comparison.ts"
```

In fondo al file, sostituendo il blocco `TODO` del modello:

```ts
import { seriesRebuys, seriesSpending } from '/home/edoardocicognani/Code/fanta-help/src/main/services/comparison'
import { crystallise, readSnapshot, reopen } from '/home/edoardocicognani/Code/fanta-help/src/main/services/snapshot'
import { snapshotReport } from '/home/edoardocicognani/Code/fanta-help/src/shared/snapshot'

/**
 * Tre annate, non due: con due sole colonne «assente» e «aperta» si toccano, e
 * un `absent` reso al posto di un `open` sembrerebbe giusto.
 */
conn
  .prepare(
    "insert into season (id,label,dataset_version,source,has_fbref,imported_at)" +
      " values ('2024-25','Serie A 2024/25','1','xlsx',0,1)",
  )
  .run()
conn.prepare("insert into serie_a_team (id,season_id,name,code) values (3,'2024-25','Inter','INT')").run()

/**
 * Lo stesso giocatore in tre listoni: **stessa `identity_key`, id diversi**.
 *
 * L'aiutante `player()` del modello dà a ogni riga una chiave sua
 * (`fc-<nextId>`), quindi seminando con lui l'attraversamento non aggancia
 * niente e il confronto 2 stamperebbe zero righe — cioè esattamente il difetto
 * che questo harness esiste per trovare, travestito da esito.
 */
let seed = 100
function withKey(seasonId: string, teamRow: number, key: string, name: string, role: string): number {
  seed += 1
  conn
    .prepare(
      'insert into player (id,season_id,serie_a_team_id,identity_key,source_id,name,name_normalized,role_classic,penalty_taker)' +
        ' values (?,?,?,?,?,?,?,?,0)',
    )
    .run(seed, seasonId, teamRow, key, Number(key.slice(3)), name, name.toLowerCase(), role)
  return seed
}

conn
  .prepare("insert into league_series (id,uuid,name,created_at,updated_at) values (1,'s-1','Fanta fotta',1,1)")
  .run()
// Le prime due in `review`, perché `crystallise` è l'unica transizione verso
// `closed`: seminare uno snapshot a mano vorrebbe dire seminare un contenuto che
// non è quello che l'app scrive. La terza resta in `auction`: è la colonna
// aperta, ed è aperta perché non è **mai** stata cristallizzata.
conn
  .prepare(
    'insert into league (id,uuid,name,season_id,series_id,mode,auction_format,budget,min_bid,instance_role,status,created_at,updated_at) values ' +
      "(1,'l-24','Fanta fotta','2024-25',1,'classic','call',500,1,'admin','review',1,1)," +
      "(2,'l-25','Fanta fotta','2025-26',1,'classic','call',500,1,'admin','review',1,1)," +
      "(3,'l-26','Fanta fotta','2026-27',1,'classic','call',500,1,'admin','auction',1,1)",
  )
  .run()
conn
  .prepare(
    'insert into fanta_team (id,uuid,league_id,name,is_mine,order_index) values ' +
      "(10,'t-24a',1,'Gambe Grosse',1,0),(11,'t-24b',1,'Notte Fonda',0,1)," +
      "(20,'t-25a',2,'Gambe Grossissime',1,0),(21,'t-25b',2,'Notte Fonda',0,1)," +
      "(30,'t-26a',3,'Gambe Grossissime',1,0),(31,'t-26b',3,'Prima Volta',0,1)",
  )
  .run()

/*
  I fili: 10→20→30, che per giunta cambia nome fra la prima e la seconda annata;
  e 11→21, che si ferma — è la squadra ritirata della spec §6, e la sua cella del
  2026-27 deve dire «non c'era» e non «zero». `Prima Volta` (31) non è appaiata:
  è l'altro caso, quello su cui nessuno si è ancora espresso.
*/
const lineage = conn.prepare('insert into team_lineage (team_id,carried_from_team_id,created_at) values (?,?,1)')
lineage.run(20, 10)
lineage.run(21, 11)
lineage.run(30, 20)

const lauta24 = withKey('2024-25', 3, 'fc-42', 'Martinez L.', 'A')
const lauta25 = withKey('2025-26', 2, 'fc-42', 'Martinez L.', 'A')
const lauta26 = withKey('2026-27', 1, 'fc-42', 'Martinez', 'A') // il listone lo riscrive
const basto24 = withKey('2024-25', 3, 'fc-43', 'Bastoni', 'D')
const basto25 = withKey('2025-26', 2, 'fc-43', 'Bastoni', 'D')
const kean25 = withKey('2025-26', 2, 'fc-44', 'Kean', 'A') // comprato una volta sola
const sommer24 = withKey('2024-25', 3, 'fc-45', 'Sommer', 'P')
const sommer26 = withKey('2026-27', 1, 'fc-45', 'Sommer', 'P')

const ins = conn.prepare(
  'insert into purchase (id,uuid,league_id,fanta_team_id,player_id,price,slot_role,sequence,created_at,updated_at) values (?,?,?,?,?,?,?,?,1,1)',
)
ins.run(1, 'q-1', 1, 10, lauta24, 120, 'A', 1)
ins.run(2, 'q-2', 1, 11, basto24, 40, 'D', 2)
ins.run(3, 'q-3', 1, 10, sommer24, 12, 'P', 3)
ins.run(4, 'q-4', 2, 20, lauta25, 145, 'A', 1)
ins.run(5, 'q-5', 2, 20, basto25, 44, 'D', 2)
ins.run(6, 'q-6', 2, 21, kean25, 60, 'A', 3)
ins.run(7, 'q-7', 3, 30, lauta26, 160, 'A', 1)
ins.run(8, 'q-8', 3, 31, sommer26, 15, 'P', 2) // l'acquirente non appaiato

crystallise({ leagueId: 1 }, db, ME)
crystallise({ leagueId: 2 }, db, ME)

const sp = () => seriesSpending({ seriesId: 1 }, db)
const rb = () => seriesRebuys({ seriesId: 1 }, db)

// `process.stdout.write` e non `console.log`: il modello stampa con `console.log`
// dentro `prova()` e sotto Electron si vede, ma è la riga che sparisce appena
// una prova si sposta dentro Vitest. Quella che non sparisce mai è questa.
process.stdout.write('fili attesi: 10→20→30 e 11→21 · non appaiata: 31 (Prima Volta)\n')

prova('le colonne, e da dove vengono le cifre', () =>
  sp().annate.map((a) => `${a.seasonId}:${a.version ?? 'aperta'}`).join(' '))
prova('le righe sono fili, e portano il nome più recente', () =>
  sp().rows.map((r) => `${r.label}(${r.teamIds.join('→')})`).join(' '))
prova('i tre generi di cella, in fila', () =>
  sp().rows.map((r) => r.cells.map((c) => c.kind).join(',')).join(' | '))
prova('la spesa per reparto della prima annata', () => JSON.stringify(sp().rows[0].cells[0]))
prova('la cella aperta porta il nome della squadra, non uno zero', () =>
  JSON.stringify(sp().rows[0].cells[2]))
prova('chi non è appaiato è nominato, non messo a zero', () =>
  sp().unpaired.map((u) => `${u.teamName} (${u.seasonLabel})`).join(', '))

/*
  Gli stessi numeri del resoconto, non una seconda aritmetica.

  La spec §7 sceglie `snapshotReport` proprio per non riscrivere questa somma: se
  le due divergono, la vista dice una cifra che il resoconto della stessa annata
  contraddice, e nessun test se ne accorge perché nessuno dei due è sbagliato da
  solo.
*/
prova('coincide con il resoconto di quell’annata', () => {
  const detail = readSnapshot(db, 1)
  const mine = detail === null ? undefined : snapshotReport(detail.file).teams.find((t) => t.uuid === 't-24a')
  const cell = sp().rows[0].cells[0]
  if (mine === undefined || cell.kind !== 'spent') return 'NON MISURATO'
  return mine.spent === cell.spent && mine.byRole.A.spent === cell.byRole.A
    ? `coincidono (${cell.spent}, A ${cell.byRole.A})`
    : `DIVERGONO: resoconto ${mine.spent}, confronto ${cell.spent}`
})

prova('solo chi compare in ≥2 annate, col nome dell’ultimo listone', () =>
  rb().rows.map((r) => `${r.name}×${r.annateCount}`).join(' '))
prova('lo stesso filo che ricompra: un solo threadIndex', () =>
  JSON.stringify(rb().rows[0].cells.map((c) => (c === null ? null : c.threadIndex))))
prova('due fili diversi sullo stesso giocatore', () => {
  const row = rb().rows.find((r) => r.name === 'Bastoni')
  return JSON.stringify(row?.cells.map((c) => (c === null ? null : [c.teamName, c.threadIndex])))
})
prova('l’acquirente non appaiato viene nominato lo stesso, con threadIndex null', () => {
  const row = rb().rows.find((r) => r.name === 'Sommer')
  return JSON.stringify(row?.cells[2])
})

prova('una serie che non esiste', () => seriesSpending({ seriesId: 999999 }, db))

/*
  ────────────────────────────── i versi rotti ──────────────────────────────

  Un harness eseguito in un verso solo stampa i numeri giusti anche col codice
  rotto: sopra sono tutte righe che uscirebbero identiche da una funzione che
  ignora i fili. Quel che segue rompe una cosa per volta e guarda **cosa
  sparisce**.
*/

/*
  1. Riaprire NON svuota la colonna, ed è il contratto a dirlo: una lega riaperta
  torna in `review` e il suo snapshot resta lì. Se questa riga cambiasse, allora
  `version` starebbe leggendo lo stato invece della cristallizzazione, e la spesa
  di un'annata finita sparirebbe appena qualcuno la riapre per una correzione.
*/
reopen({ leagueId: 2 }, db, ME)
prova('riaperta, e la sua colonna resta piena', () =>
  sp().annate.map((a) => `${a.seasonId}:${a.version ?? 'aperta'}`).join(' '))

/*
  2. Sfilare un appaiamento: il filo si accorcia, e la squadra sfilata passa da
  «riga della tabella» a «nominata sotto». È il verso che prova che `unpaired` e
  `absent` non sono la stessa cosa scritta due volte.
*/
conn.prepare('delete from team_lineage where team_id = 30').run()
prova('sfilata: il filo si accorcia', () =>
  sp().rows.map((r) => `${r.label}(${r.teamIds.join('→')})`).join(' '))
prova('sfilata: compare fra le non appaiate', () =>
  sp().unpaired.map((u) => u.teamName).join(', '))
prova('sfilata: nel confronto 2 il suo threadIndex diventa null', () =>
  JSON.stringify(rb().rows[0].cells.map((c) => (c === null ? null : c.threadIndex))))
lineage.run(30, 20) // rimesso: la prova che segue vuole il filo intero

/*
  3. Staccare un'annata dalla serie. La riga di `team_lineage` che punta a una
  squadra di quell'annata **resta**: è la guardia di `lineageThreads` che la
  scarta, e senza di lei in tabella comparirebbe una squadra che a questa lega non
  appartiene più. Gli acquisti di quell'annata devono sparire dalle colonne, non
  spostarsi in una colonna sbagliata.
*/
conn.prepare('update league set series_id = null where id = 1').run()
prova('staccata: due colonne, non tre', () =>
  sp().annate.map((a) => a.seasonId).join(' '))
prova('staccata: il filo comincia dalla seconda annata', () =>
  sp().rows.map((r) => `${r.label}(${r.teamIds.join('→')})`).join(' '))
prova('staccata: gli acquisti del 2024-25 spariscono', () =>
  rb().rows.map((r) => `${r.name}×${r.annateCount}`).join(' '))
```

```bash
bash .claude/skills/prova-servizio/run.sh "$SCRATCH/h-comparison.ts"
```

Atteso, riga per riga:

1. `2024-25:1 2025-26:1 2026-27:aperta` — la terza non è mai stata cristallizzata.
2. `Gambe Grossissime(10→20→30) Notte Fonda(11→21)` — il nome è quello dell'ultima annata del filo, non quello del 2024-25.
3. `spent,spent,open | spent,spent,absent` — i tre generi, e i due «vuoti» che non sono lo stesso vuoto.
4. `{"kind":"spent","teamId":10,"teamName":"Gambe Grosse","spent":132,"byRole":{"P":12,"D":0,"C":0,"A":120}}`.
5. `{"kind":"open","teamId":30,"teamName":"Gambe Grossissime"}` — **con** il nome: una cella `open` senza `teamName` renderebbe una riga anonima.
6. `Prima Volta (Serie A 2026/27)`.
7. `coincidono (132, A 120)`. Se stampa `DIVERGONO`, la somma è stata riscritta invece che riusata.
8. `Martinez×3 Bastoni×2 Sommer×2` — Kean, comprato una volta sola, non c'è.
9. `[0,0,0]` — un solo filo, quindi la riga porta «stessa squadra».
10. `[["Notte Fonda",1],["Gambe Grossissime",0],null]` — due fili diversi sullo stesso giocatore.
11. `{"teamId":31,"teamName":"Prima Volta","threadIndex":null,"price":15,"slotRole":"P"}`.
12. `RIF … SERIES_MISSING :: Questa lega pluriennale non esiste più.` Se esce `UNKNOWN`, il rifiuto non passa da `raise` e il messaggio è sparito.
13. Identica alla 1: riaprire non cambia niente.
14. `Gambe Grossissime(10→20) Notte Fonda(11→21)`, poi `Gambe Grossissime` fra le non appaiate — sì, lo stesso nome in due posti: sono due squadre di due annate diverse, ed è il caso che rende la distinzione difficile da leggere e facile da sbagliare.
15. `[0,0,null]`.
16. `2025-26 2026-27`, poi `Gambe Grossissime(20→30)` — il filo comincia dopo lo strappo, e la riga di `team_lineage` verso il 10 è stata scartata, non seguita fuori dalla lega.
17. `Martinez×2` e basta: Bastoni e Sommer avevano una gamba sola nel 2024-25 e scendono sotto le due annate.

Poi le due viste vogliono degli occhi, e il fissato del Task 4 è l'unico database che le riempie:

```bash
npm run fixture:multi-annata
bash .claude/skills/prova-pacchetto/run.sh dev
```

- [ ] **Passo 16: il commit, in due comandi separati**

```bash
git add src/shared/domain.ts src/shared/domain.test.ts src/shared/errors.ts src/shared/contracts.ts src/shared/types.ts src/main/services/price-history.ts src/main/services/comparison.ts src/main/ipc/handlers.ts src/renderer/src/features/comparison/frame.tsx src/renderer/src/features/comparison/SpendingView.tsx src/renderer/src/features/comparison/RebuysView.tsx src/renderer/src/App.tsx src/renderer/src/features/leagues/LeagueView.tsx docs/03-architettura.md
```

```bash
git commit -m "$(cat <<'EOF'
La spesa per reparto e i giocatori ricomprati, per filo di squadra

Il confronto 1 riusa snapshotReport una volta per annata, quindi parte da uno
snapshot: le annate mai cristallizzate hanno celle proprie e la vista le nomina
invece di mostrarne i totali a zero. Il confronto 2 legge il database attraverso
il giunto, accanto a quello del prezzo storico, così l'annata in corso c'e' e la
sua colonna dice di esserlo.

Le righe sono fili, non squadre: chi non e' appaiato non compare, e le due viste
lo scrivono per nome invece di lasciare una riga vuota a dirlo.

Release: minor
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 13: Le parole: la lega e l'annata

**File:**
- Modifica: `src/shared/errors.ts:118-125,193-203,210-212,219-228,252`
- Modifica: `src/renderer/src/components/AppShell.tsx:72,98,115,117`
- Modifica: `src/renderer/src/features/report/ReportView.tsx:410`
- Modifica: `src/renderer/src/features/leagues/LeagueView.tsx:406`
- Modifica: `src/renderer/src/features/leagues/ImportSession.tsx:138`
- Modifica: `src/renderer/src/features/plans/PlansView.tsx:430`
- Modifica: `src/renderer/src/features/leagues/Home.tsx:24-28` (solo un commento: le tre stringhe restano)
- Modifica: `src/renderer/src/features/leagues/Wizard.tsx:20-33` (solo il docblock: le cinque stringhe restano)
- Modifica: `src/shared/glossary.ts:79,119`
- Modifica: `src/main/services/snapshot-io.ts:52`
- Modifica: `docs/02-flussi-e-schermate.md:459,465,466`
- Modifica: `docs/03-architettura.md:259,260,261`
- Test: `src/shared/errors.test.ts` — **esiste già**, l'ha creato il Task 5 con le prove di `pairings`, `DETACH_ANNATA` e `DELETE_SERIES`. Qui si estende la riga d'import e si aggiungono due `describe` **in coda**.

**Interfacce:**
- Consuma: `errorMessages` e `notices` da `src/shared/errors.ts`; i nove codici nuovi che i task precedenti hanno aggiunto — `SERIES_MISSING: () => string`, `SEASON_TAKEN_IN_SERIES: (p: { seasonId: string; name: string }) => string`, `NO_NEXT_SEASON: (p: { name: string }) => string`, `CARRY_SAME_LEAGUE`, `CARRY_NO_SERIES`, `CARRY_OTHER_SERIES`, `CARRY_NOT_EARLIER: () => string`, `CARRY_ANCESTOR_TAKEN: (p: { name: string }) => string`; `CLASSIC_ROLES`, `ROLE_LABELS`, `ROLE_LABELS_ONE` da `src/shared/domain.ts`.
- Produce: il vocabolario chiuso di tutta la fase — a schermo **«lega»** è il contenitore (`league_series`) e **«annata»** è la riga `league`. In particolare `errorMessages.LEAGUE_MISSING()` vale `'Questa annata non esiste più.'` e `errorMessages.SERIES_MISSING()` vale `'Questa lega non esiste più.'`. Nessuna firma cambia: i task successivi non ricompilano niente.

---

- [ ] **Passo 1: rifare l'inventario aprendo i file, non con un `grep` sugli apici**

Il §8 della spec dà **28 stringhe su 10 file**, ma la sua ripartizione per file è sbagliata in due punti che si annullano — la trappola «verificare un elenco col conteggio». Contate aprendo: `errors.ts` ne ha **8** (la spec dice 7, perché conta `LEAGUE_HAS_PURCHASES` come un messaggio invece che come due rami) e `ReportView.tsx` ne ha **1** (la spec dice 2, perché `ReportView.tsx:311` — «della stessa lega.» — sta dentro un `{/* … */}`, cioè è un commento e non arriva a schermo). Il totale resta 28.

Il comando qui sotto elenca i **candidati**, e serve solo a non perderne uno: la decisione si prende aprendo, perché nove di questi siti sono testo JSX e altri quattro sono `aria-label`.

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -rn --include=*.ts --include=*.tsx -iE "\blegh?[ae]\b" src/ \
  | grep -vE "^\S+: *(\*|//|/\*)" \
  | grep -vE "legge|legale|legato|/lega/|\.test\.ts"
```

Questa è la tabella verificata l'8 settembre 2026. Le colonne dicono **cosa** e **perché**, e le dieci righe «resta» sono il motivo per cui questo task non è una sostituzione in massa.

| Sito | Oggi | Dopo | Perché |
|---|---|---|---|
| `errors.ts:123` `ROLE_SLOTS_FULL` n=0 | La lega non ha slot per i {many}. | L'annata non ha slot da {one}. | Gli slot sono `league_slot`, cioè dell'annata. E vedi il passo 2: l'articolo è rotto |
| `errors.ts:196` `LEAGUE_HAS_PURCHASES` n=1 | Questa lega ha un acquisto… | Questa annata ha un acquisto… | Si cancella un'annata |
| `errors.ts:197` idem, plurale | Questa lega ha {n} acquisti… | Questa annata ha {n} acquisti… | idem |
| `errors.ts:201` `LEAGUE_SEASON_MISSING` | …prima di creare la lega. | …prima di creare l'annata. | Il listone serve all'annata |
| `errors.ts:203` `LEAGUE_MISSING` | Questa lega non esiste più. | Questa annata non esiste più. | La rotta `/lega/:id` è un'annata |
| `errors.ts:212` `PLAYER_WRONG_SEASON` | …{season} della lega | …{season} dell'annata | Invariante 7: `league.season_id` |
| `errors.ts:224` `PLAN_ROLE_FULL` n=0 | La lega non ha slot per i {many}. | L'annata non ha slot da {one}. | Come la 123 |
| `errors.ts:252` `NOT_CRYSTALLISED` | Questa lega non è cristallizzata… | Questa annata non è cristallizzata… | Si cristallizza un'annata |
| `AppShell.tsx:72` | torna alla lega | torna all'annata | Porta a `/lega/:id` |
| `AppShell.tsx:115` | lega attiva | annata attiva | Il selettore elenca annate |
| `AppShell.tsx:117` | nessuna lega | nessuna annata | Il segnaposto descrive la lista, e la lista tiene annate |
| `AppShell.tsx:128` | Nuova lega | **resta** | È il gesto di creazione, gemello di quello della Home |
| `AppShell.tsx:142` | Crea una lega per preparare l'asta. | **resta** | Idem: invito a creare il contenitore |
| `Home.tsx:26` | Leghe | **resta** | Il §6 dice «la Home raggruppa per lega» |
| `Home.tsx:36` | Nuova lega | **resta** | Creazione del contenitore |
| `Home.tsx:54` | Nessuna lega. Creane una… | **resta** | Documento 2 §8, parola per parola |
| `Wizard.tsx:132` | Nuova lega | **resta** | Vedi passo 8 |
| `Wizard.tsx:153` | nome della lega | **resta** | idem |
| `Wizard.tsx:264` | lega | **resta** | idem |
| `Wizard.tsx:344` | Crea lega | **resta** | idem |
| `Wizard.tsx:371` | Manca il nome della lega. | **resta** | idem |
| `ReportView.tsx:410` | La lega è aperta in revisione… | L'annata è aperta in revisione… | Lo stato è di `league.status` |
| `LeagueView.tsx:406` | Cancella la lega | Cancella l'annata | `league.delete` cancella una riga `league` |
| `ImportSession.tsx:138` | Sostituisci la lega | Sostituisci l'annata | `importSnapshot` sostituisce un'annata |
| `PlansView.tsx:430` | gli slot della lega sono stati | gli slot dell'annata sono stati | Come la 123 |
| `glossary.ts:79` | …puntata minima della lega. | …puntata minima dell'annata. | `league.min_bid` |
| `glossary.ts:119` | …i crediti della lega… | …i crediti dell'annata… | `league.budget` |
| `snapshot-io.ts:52` | `\|\| 'lega'` | `\|\| 'annata'` | Nome di file di ripiego di un export di un'annata |

**18 cambiano, 10 restano.** Da non toccare comunque: i sette `/lega/:id` di `App.tsx`, i commenti in inglese, `Wizard.tsx:157` (`placeholder="Lega degli amici"`, un nome d'esempio), e i fissati `'Lega degli Amici'` di `snapshot.test.ts` e `workbook.test.ts`.

- [ ] **Passo 2: l'articolo che non elide, misurato prima di correggerlo**

Il ramo a zero di `ROLE_SLOTS_FULL` e `PLAN_ROLE_FULL` scrive un articolo davanti a `ROLE_LABELS`, ed è la trappola che il `CLAUDE.md` racconta per un altro paio di righe. Misurala prima, con `tsx` locale — mai `npx`, e `errors.ts` importa `./domain` senza estensione, quindi il caricatore ESM di Node da solo non ce la fa.

La sonda vive nello **scratchpad**, non nella radice del repo: un file di prova sotto la radice sta fuori dall'`include` di `tsconfig.node.json`, quindi `npm run typecheck` non lo guarda, e ogni file che nasce nell'albero è un file che qualcuno dovrà ricordarsi di togliere. `tsx` risolve `@shared` dalla `cwd`, quindi il percorso del file non cambia niente — misurato, la sonda dallo scratchpad stampa le otto righe qui sotto.

```bash
cd /home/edoardocicognani/Code/fanta-help
SCRATCH="${CLAUDE_SCRATCHPAD:-/tmp}"
cat > "$SCRATCH/probe.tmp.ts" <<'EOF'
import { errorMessages } from '@shared/errors'
import { CLASSIC_ROLES, ROLE_LABELS, ROLE_LABELS_ONE } from '@shared/domain'
for (const r of CLASSIC_ROLES) {
  process.stdout.write(
    errorMessages.ROLE_SLOTS_FULL({ team: 'X', n: 0, one: ROLE_LABELS_ONE[r], many: ROLE_LABELS[r] }) + '\n',
  )
  process.stdout.write(
    errorMessages.PLAN_ROLE_FULL({ n: 0, one: ROLE_LABELS_ONE[r], many: ROLE_LABELS[r] }) + '\n',
  )
}
EOF
node_modules/.bin/tsx "$SCRATCH/probe.tmp.ts"; rm -f "$SCRATCH/probe.tmp.ts"
```

Le otto righe attese, oggi, sono:

```
La lega non ha slot per i portieri.
La lega non ha slot per i portieri.
La lega non ha slot per i difensori.
La lega non ha slot per i difensori.
La lega non ha slot per i centrocampisti.
La lega non ha slot per i centrocampisti.
La lega non ha slot per i attaccanti.      ← rotta
La lega non ha slot per i attaccanti.      ← rotta
```

Il rimedio di casa non è una quinta tabella di parole: è **spostare l'articolo dove concorda da sé**, e qui la via corta è toglierlo. `p.one` è già nei parametri di tutti e due i codici, e «da portiere / da difensore / da centrocampista / da attaccante» non vuole nessun articolo.

- [ ] **Passo 3: `src/shared/errors.ts` — le otto stringhe e i due commenti**

Ogni sostituzione è ancorata alla riga del dato e conta le occorrenze prima: `perl -0pi -e 's///'` senza `/g` colpirebbe la prima occorrenza, che in questo file è quasi sempre dentro un docblock.

```bash
cd /home/edoardocicognani/Code/fanta-help
python3 - <<'PY'
from pathlib import Path

p = Path('src/shared/errors.ts')
s = p.read_text(encoding='utf-8')

edits = [
    # Il ramo a zero, in ROLE_SLOTS_FULL e in PLAN_ROLE_FULL: due occorrenze
    # identiche, e diventano identiche anche dopo.
    ("      ? `La lega non ha slot per i ${p.many}.`",
     "      ? `L’annata non ha slot da ${p.one}.`", 2),

    ("'Questa lega ha un acquisto registrato: toglilo dalla revisione prima di cancellarla.'",
     "'Questa annata ha un acquisto registrato: toglilo dalla revisione prima di cancellarla.'", 1),
    ("`Questa lega ha ${p.n} acquisti: toglili dalla revisione prima di cancellarla.`",
     "`Questa annata ha ${p.n} acquisti: toglili dalla revisione prima di cancellarla.`", 1),
    ("Importa il listone prima di creare la lega.`",
     "Importa il listone prima di creare l’annata.`", 1),
    ("LEAGUE_MISSING: () => 'Questa lega non esiste più.',",
     "LEAGUE_MISSING: () => 'Questa annata non esiste più.',", 1),
    ("`Questo giocatore non è nel listone ${p.season} della lega`",
     "`Questo giocatore non è nel listone ${p.season} dell’annata`", 1),
    ("NOT_CRYSTALLISED: () => 'Questa lega non è cristallizzata: non c’è niente da riaprire.',",
     "NOT_CRYSTALLISED: () => 'Questa annata non è cristallizzata: non c’è niente da riaprire.',", 1),

    # I due commenti che spiegano perche' il ramo a zero prende `one`.
    ("  ROLE_SLOTS_FULL: (p: { team: string; n: number; one: string; many: string }) =>",
     "  // The zero branch takes `one`, not `many`, and drops the article with it:\n"
     "  // `ROLE_LABELS.A` is `attaccanti`, so «per i {many}» printed «per i attaccanti»\n"
     "  // — measured on all four roles. Italian does not elide `i`, and this house\n"
     "  // fixes that by moving the article somewhere it agrees on its own; here the\n"
     "  // short way is to have none. `da portiere` / `da attaccante` both read.\n"
     "  ROLE_SLOTS_FULL: (p: { team: string; n: number; one: string; many: string }) =>", 1),
    ("  PLAN_ROLE_FULL: (p: { n: number; one: string; many: string }) =>",
     "  // Same zero branch, same reason as ROLE_SLOTS_FULL above: `one`, no article.\n"
     "  PLAN_ROLE_FULL: (p: { n: number; one: string; many: string }) =>", 1),
]

for old, new, expected in edits:
    found = s.count(old)
    assert found == expected, f'{expected} attese, {found} trovate per: {old[:60]!r}'
    s = s.replace(old, new)

p.write_text(s, encoding='utf-8')
print('errors.ts: 8 stringhe e 2 commenti')
PY
```

- [ ] **Passo 4: allineare i nove codici nuovi della fase**

I task precedenti li hanno scritti; questo passo li rilegge e corregge solo quelli la cui parola è sbagliata. `SERIES_MISSING` è l'unico dei nove che parla del **contenitore**, e prende la frase che `LEAGUE_MISSING` ha appena lasciato.

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -n -A3 -E "^\s+(SERIES_MISSING|SEASON_TAKEN_IN_SERIES|NO_NEXT_SEASON|CARRY_SAME_LEAGUE|CARRY_NO_SERIES|CARRY_OTHER_SERIES|CARRY_NOT_EARLIER|CARRY_ANCESTOR_TAKEN):" src/shared/errors.ts
```

Il testo che devono avere, parola per parola:

```ts
  SERIES_MISSING: () => 'Questa lega non esiste più.',
  SEASON_TAKEN_IN_SERIES: (p: { seasonId: string; name: string }) =>
    `${p.name} ha già un’annata sul listone ${p.seasonId}.`,
  // Il §6: «una violazione d'indice diventa una frase». Il parametro è il solo
  // nome della lega — la stagione che manca non ha un nome da dire, perché è
  // proprio quella che non c'è.
  NO_NEXT_SEASON: (p: { name: string }) =>
    `${p.name} ha già un’annata per ogni listone installato: importa il listone nuovo prima di continuare.`,
  CARRY_SAME_LEAGUE: () => 'L’antenata dev’essere di un’altra annata.',
  CARRY_NO_SERIES: () =>
    'Questa annata non sta in nessuna lega: mettila in una lega prima di appaiare le squadre.',
  CARRY_OTHER_SERIES: () => 'Quella squadra è di un’altra lega.',
  CARRY_NOT_EARLIER: () => 'L’antenata dev’essere di un’annata precedente.',
  CARRY_ANCESTOR_TAKEN: (p: { name: string }) => `${p.name} è già l’antenata di un’altra squadra.`,
```

- [ ] **Passo 5: il renderer — le sei stringhe che cambiano**

`AppShell.tsx` cambia tre stringhe su cinque, e le due che restano vanno spiegate sul posto, o il prossimo lettore le prende per una svista.

```bash
cd /home/edoardocicognani/Code/fanta-help
python3 - <<'PY'
from pathlib import Path

edits = {
    'src/renderer/src/components/AppShell.tsx': [
        ('aria-label="torna alla lega"', 'aria-label="torna all’annata"', 1),
        ('aria-label="lega attiva"', 'aria-label="annata attiva"', 1),
        ('<option value="">nessuna lega</option>',
         '<option value="">nessuna annata</option>', 1),
        # Le due che restano, e il perche' accanto.
        ('function LeaguePicker({ leagues }: { leagues: LeagueSummary[] }): JSX.Element {',
         '/**\n'
         ' * Two words on purpose, and the split is the vocabulary of the phase.\n'
         ' *\n'
         ' * The list holds *annate* — one row per `league`, drawn as\n'
         ' * «Fanta fotta · 2026-27» — so the picker and its placeholder say\n'
         ' * «annata». The `+` beside it and the invitation below open the wizard,\n'
         ' * which creates a *lega*: that gesture keeps the container word.\n'
         ' */\n'
         'function LeaguePicker({ leagues }: { leagues: LeagueSummary[] }): JSX.Element {', 1),
    ],
    'src/renderer/src/features/report/ReportView.tsx': [
        ('La lega è aperta in revisione: questo è il resoconto di com’era.',
         'L’annata è aperta in revisione: questo è il resoconto di com’era.', 1),
    ],
    'src/renderer/src/features/leagues/LeagueView.tsx': [
        ('        Cancella la lega\n', '        Cancella l’annata\n', 1),
    ],
    'src/renderer/src/features/leagues/ImportSession.tsx': [
        ("'Sostituisci la lega'", "'Sostituisci l’annata'", 1),
    ],
    'src/renderer/src/features/plans/PlansView.tsx': [
        ('gli slot della lega sono stati', 'gli slot dell’annata sono stati', 1),
    ],
}

for path, items in edits.items():
    p = Path(path)
    s = p.read_text(encoding='utf-8')
    for old, new, expected in items:
        found = s.count(old)
        assert found == expected, f'{path}: {expected} attese, {found} trovate per {old[:50]!r}'
        s = s.replace(old, new)
    p.write_text(s, encoding='utf-8')
    print(f'{path}: {len(items)} modifiche')
PY
```

- [ ] **Passo 6: `shared` e `main` — glossario e nome di file**

```bash
cd /home/edoardocicognani/Code/fanta-help
python3 - <<'PY'
from pathlib import Path

edits = {
    'src/shared/glossary.ts': [
        ('quello è la puntata minima della lega.',
         'quello è la puntata minima dell’annata.', 1),
        ('dividendo i crediti della lega fra i giocatori',
         'dividendo i crediti dell’annata fra i giocatori', 1),
    ],
    'src/main/services/snapshot-io.ts': [
        (".slice(0, 40) || 'lega'", ".slice(0, 40) || 'annata'", 1),
    ],
}

for path, items in edits.items():
    p = Path(path)
    s = p.read_text(encoding='utf-8')
    for old, new, expected in items:
        found = s.count(old)
        assert found == expected, f'{path}: {expected} attese, {found} trovate per {old[:50]!r}'
        s = s.replace(old, new)
    p.write_text(s, encoding='utf-8')
    print(f'{path}: {len(items)} modifiche')
PY
```

`fileNameFor` è quello che il dialogo di salvataggio propone: dopo questo passo un'annata senza nome scaricabile esce come `annata-v1.json`, non `lega-v1.json`.

- [ ] **Passo 7: `Home.tsx` — niente cambia, e il commento dice perché**

Le tre stringhe della Home parlano davvero del contenitore: il §6 dice che la Home raggruppa per lega, e «Nessuna lega. Creane una per iniziare a preparare l'asta.» è il documento 2 §8 parola per parola.

```bash
cd /home/edoardocicognani/Code/fanta-help
python3 - <<'PY'
from pathlib import Path

p = Path('src/renderer/src/features/leagues/Home.tsx')
s = p.read_text(encoding='utf-8')
old = ' * The home of document 2 §4.2: "elenco delle leghe come righe, non card".'
new = (' * The home of document 2 §4.2: "elenco delle leghe come righe, non card".\n'
       ' *\n'
       ' * Every word on this screen is «lega», and it stays that way after the\n'
       ' * multi-year phase: this list groups by container, and the button creates one.\n'
       ' * The word for a `league` row is «annata», and it starts one screen further in.')
assert s.count(old) == 1, 'ancora non trovata in Home.tsx'
p.write_text(s.replace(old, new), encoding='utf-8')
print('Home.tsx: commento')
PY
```

- [ ] **Passo 8: `Wizard.tsx` — niente cambia, e il commento dice dove finisce la regola**

Il wizard si raggiunge da `/lega/nuova` e il suo prodotto, la prima volta, è una lega. Le sue cinque stringhe restano. Ma il §6 apre **questo stesso wizard** anche per «Continua l'anno prossimo», e lì il titolo direbbe una cosa falsa: quel ramo è del task che ha costruito il gesto, e il commento lo dice a chi legge dopo, invece di lasciarlo scoprire.

```bash
cd /home/edoardocicognani/Code/fanta-help
python3 - <<'PY'
from pathlib import Path

p = Path('src/renderer/src/features/leagues/Wizard.tsx')
s = p.read_text(encoding='utf-8')
old = " * The coherence checks of step 3 warn and never block:"
new = (" * All five user-facing strings here say «lega» and stay that way: reached from\n"
       " * `/lega/nuova` this screen really does create the container, and the `league`\n"
       " * row it writes is that container's first annata.\n"
       " *\n"
       " * The one place that is not true is «Continua l'anno prossimo» (spec §6), which\n"
       " * opens this same wizard with the lega already picked. Whatever heading that\n"
       " * flow shows belongs to the flow, not to this default: a second annata is not a\n"
       " * «Nuova lega».\n"
       " *\n"
       " * The coherence checks of step 3 warn and never block:")
assert s.count(old) == 1, 'ancora non trovata in Wizard.tsx'
p.write_text(s.replace(old, new), encoding='utf-8')
print('Wizard.tsx: commento')
PY
```

- [ ] **Passo 9: il test — valori d'oro, e i rami a uno e a zero**

`src/shared/errors.test.ts` **c'è già**: l'ha creato il Task 5, e oggi contiene `describe('pairings')`, `describe('DETACH_ANNATA')` e `describe('DELETE_SERIES')` con in testa

```ts
import { describe, expect, it } from 'vitest'
import { notices, pairings } from './errors'
```

Qui si aggiunge, e non si riscrive: due `describe` **in coda** al file, più i due nomi che servono sulla riga d'import già presente. Servono perché queste frasi ora si contraddicono da sole se qualcuno le sposta: `LEAGUE_MISSING` e `SERIES_MISSING` differiscono per una parola sola. Vitest ce la fa — `errors.ts` importa `./domain` senza estensione, cosa che ferma `node` e non ferma Vite.

Prima gli import, ancorati alla riga del Task 5 e contati:

```bash
cd /home/edoardocicognani/Code/fanta-help
python3 - <<'PY'
from pathlib import Path

p = Path('src/shared/errors.test.ts')
s = p.read_text(encoding='utf-8')
old = "import { notices, pairings } from './errors'\n"
new = ("import { CLASSIC_ROLES, ROLE_LABELS, ROLE_LABELS_ONE } from './domain'\n"
       "import { errorMessages, notices, pairings } from './errors'\n")
assert s.count(old) == 1, f"riga d'import non trovata (o gia' estesa): {s.count(old)}"
p.write_text(s.replace(old, new), encoding='utf-8')
print('errors.test.ts: import estesi')
PY
```

Poi appendi in fondo al file, dopo l'ultimo `})` del Task 5:

```ts

/**
 * The vocabulary of the multi-year phase, pinned to the exact sentence.
 *
 * Golden strings, not `toContain('annata')`: these two messages differ by one
 * word and by nothing else, so a check that only looks for a substring passes
 * with the two of them swapped — which is the single most likely way this file
 * ever goes wrong.
 */
describe('le parole: la lega è il contenitore, l’annata è la riga `league`', () => {
  it('nomina l’annata dove la rotta porta a una riga `league`', () => {
    expect(errorMessages.LEAGUE_MISSING()).toBe('Questa annata non esiste più.')
    expect(errorMessages.NOT_CRYSTALLISED()).toBe(
      'Questa annata non è cristallizzata: non c’è niente da riaprire.',
    )
    expect(errorMessages.LEAGUE_SEASON_MISSING({ seasonId: '2026-27' })).toBe(
      'La stagione 2026-27 non è installata. Importa il listone prima di creare l’annata.',
    )
    expect(errorMessages.PLAYER_WRONG_SEASON({ season: 'Serie A 2026/27' })).toBe(
      'Questo giocatore non è nel listone Serie A 2026/27 dell’annata',
    )
  })

  it('nomina la lega dove parla del contenitore', () => {
    expect(errorMessages.SERIES_MISSING()).toBe('Questa lega non esiste più.')
    expect(errorMessages.CARRY_OTHER_SERIES()).toBe('Quella squadra è di un’altra lega.')
  })
})

/**
 * The counting branches of the two messages this task rewrote.
 *
 * `LEAGUE_HAS_PURCHASES` has no zero branch on purpose: the service raises it
 * only when it counted something, and a branch no data can reach is a line that
 * pretends to be there.
 */
describe('i rami che contano, a uno e a zero', () => {
  it('conta gli acquisti fino a uno', () => {
    expect(errorMessages.LEAGUE_HAS_PURCHASES({ n: 1 })).toBe(
      'Questa annata ha un acquisto registrato: toglilo dalla revisione prima di cancellarla.',
    )
    expect(errorMessages.LEAGUE_HAS_PURCHASES({ n: 12 })).toBe(
      'Questa annata ha 12 acquisti: toglili dalla revisione prima di cancellarla.',
    )
  })

  it('conta gli slot fino a zero, senza articolo davanti al ruolo', () => {
    const zero = errorMessages.ROLE_SLOTS_FULL({
      team: 'Gambe Grosse',
      n: 0,
      one: ROLE_LABELS_ONE.A,
      many: ROLE_LABELS.A,
    })
    expect(zero).toBe('L’annata non ha slot da attaccante.')
    expect(
      errorMessages.ROLE_SLOTS_FULL({
        team: 'Gambe Grosse',
        n: 1,
        one: ROLE_LABELS_ONE.A,
        many: ROLE_LABELS.A,
      }),
    ).toBe('Gambe Grosse ha già un attaccante')
    expect(
      errorMessages.PLAN_ROLE_FULL({ n: 0, one: ROLE_LABELS_ONE.P, many: ROLE_LABELS.P }),
    ).toBe('L’annata non ha slot da portiere.')
    expect(
      errorMessages.PLAN_ROLE_FULL({ n: 1, one: ROLE_LABELS_ONE.P, many: ROLE_LABELS.P }),
    ).toBe('Il piano ha già un portiere: libera la casella o alza gli slot.')
  })

  /**
   * The guard that would have caught «per i attaccanti», on all four roles.
   *
   * Written as a shape and not as four more golden strings because what it
   * defends is a rule, not a sentence: no elided-article word may sit in front
   * of a vowel. `un` is deliberately out of the list — `un attaccante` is right.
   */
  it('nessun articolo che non elide, in nessuno dei quattro ruoli', () => {
    const badArticle = /\b(i|il|lo|la|gli|le|dei|degli|delle)\s+[aeiouAEIOU]/
    for (const role of CLASSIC_ROLES) {
      const args = { n: 0, one: ROLE_LABELS_ONE[role], many: ROLE_LABELS[role] }
      expect(errorMessages.PLAN_ROLE_FULL(args)).not.toMatch(badArticle)
      expect(errorMessages.ROLE_SLOTS_FULL({ team: 'X', ...args })).not.toMatch(badArticle)
    }
  })
})
```

Poi provala **nel verso rotto**, che è l'unico verso che dimostra qualcosa: rimetti `${p.many}` al posto di `${p.one}` in uno dei due rami a zero, rilancia, e guarda cadere sia il valore d'oro sia la guardia dell'articolo. Guarda il **totale**, non solo i falliti: un file che non compila mostra *meno* test, non test che falliscono — e qui il totale del file deve **salire** di quattro `it` rispetto a quello che il Task 5 ci ha lasciato, non partire da zero.

```bash
cd /home/edoardocicognani/Code/fanta-help
npm test -- src/shared/errors.test.ts
```

- [ ] **Passo 10: i documenti che citano le stringhe cambiate**

`docs/02` e `docs/03` riportano quattro di queste frasi fra virgolette. Lasciate com'erano, `deriva-documenti` le segnala e ha ragione.

```bash
cd /home/edoardocicognani/Code/fanta-help
python3 - <<'PY'
from pathlib import Path

edits = {
    'docs/02-flussi-e-schermate.md': [
        ('"Questo giocatore non è nel listone Serie A 2026/27 della lega"',
         '"Questo giocatore non è nel listone Serie A 2026/27 dell’annata"', 1),
        ('| Lega creata su una stagione non installata | Bloccata | "La stagione 2026-27 non è installata. Importa il listone prima di creare la lega." |',
         '| Lega creata su una stagione non installata | Bloccata | "La stagione 2026-27 non è installata. Importa il listone prima di creare l’annata." |', 1),
        ('| Cancellazione di una lega con acquisti registrati | Bloccata | "Questa lega ha 12 acquisti: toglili dalla revisione prima di cancellarla." |',
         '| Cancellazione di un’annata con acquisti registrati | Bloccata | "Questa annata ha 12 acquisti: toglili dalla revisione prima di cancellarla." |', 1),
    ],
    'docs/03-architettura.md': [
        ('| `LEAGUE_SEASON_MISSING` | La stagione {seasonId} non è installata. Importa il listone prima di creare la lega. |',
         '| `LEAGUE_SEASON_MISSING` | La stagione {seasonId} non è installata. Importa il listone prima di creare l’annata. |', 1),
        ('| `LEAGUE_HAS_PURCHASES` | Questa lega ha {n} acquisti: toglili dalla revisione prima di cancellarla. |',
         '| `LEAGUE_HAS_PURCHASES` | Questa annata ha {n} acquisti: toglili dalla revisione prima di cancellarla. |', 1),
        ('| `LEAGUE_MISSING` / `TEAM_MISSING` | Questa lega / questa squadra non esiste più. |',
         '| `LEAGUE_MISSING` / `TEAM_MISSING` | Questa annata / questa squadra non esiste più. |', 1),
    ],
}

for path, items in edits.items():
    p = Path(path)
    s = p.read_text(encoding='utf-8')
    for old, new, expected in items:
        found = s.count(old)
        assert found == expected, f'{path}: {expected} attese, {found} trovate per {old[:60]!r}'
        s = s.replace(old, new)
    p.write_text(s, encoding='utf-8')
    print(f'{path}: {len(items)} righe')
PY
```

- [ ] **Passo 11: typecheck, test, e il conteggio finale rifatto aprendo**

```bash
cd /home/edoardocicognani/Code/fanta-help
npm run typecheck
npm test
```

Poi il verso opposto dell'inventario del passo 1: nessuna «lega» dev'essere rimasta fuori dalle dieci righe che restano, e nessuna «annata» dev'essere finita dove parla il contenitore.

```bash
cd /home/edoardocicognani/Code/fanta-help
grep -rn --include=*.ts --include=*.tsx -iE "\blegh?[ae]\b" src/ \
  | grep -vE "^\S+: *(\*|//|/\*)" \
  | grep -vE "legge|legale|legato|/lega/|\.test\.ts"
grep -rn --include=*.ts --include=*.tsx -i "annat" src/ | grep -vE "^\S+: *(\*|//|/\*)"
```

Le uniche righe attese dal primo comando sono le dieci della colonna «resta»: `AppShell.tsx:128,142`, `Home.tsx:26,36,54`, `Wizard.tsx:132,153,264,344,371` — più i quattro `to=`/`navigate(` che portano un percorso di rotta e il `placeholder="Lega degli amici"`.

- [ ] **Passo 12: la revisione della copy**

Lancia l'agente `revisore-copy` sui soli testi italiani toccati, dandogli l'elenco dei file e la regola della fase:

> Rivedi la copy italiana di questo diff. Il vocabolario della fase: a schermo **«lega»** è il contenitore pluriennale, **«annata»** è la singola stagione di quella lega. Controlla in particolare: la concordanza dei rami che contano a uno e a zero (`LEAGUE_HAS_PURCHASES`, `ROLE_SLOTS_FULL`, `PLAN_ROLE_FULL`), gli articoli davanti a `ROLE_LABELS` e `ROLE_LABELS_ONE`, e le dieci stringhe che ho **lasciato** dire «lega» — dimmi se una di quelle dieci parla in realtà dell'annata. File: `src/shared/errors.ts`, `src/shared/glossary.ts`, `src/main/services/snapshot-io.ts`, `src/renderer/src/components/AppShell.tsx`, `src/renderer/src/features/leagues/{Home,Wizard,LeagueView,ImportSession}.tsx`, `src/renderer/src/features/report/ReportView.tsx`, `src/renderer/src/features/plans/PlansView.tsx`.

Ogni rilievo va verificato contro il codice prima di applicarlo, e ogni correzione va **eseguita** — un rilievo chiuso sulla carta lascia il difetto intatto.

- [ ] **Passo 13: il commit, in due comandi separati**

```bash
cd /home/edoardocicognani/Code/fanta-help
git add src/shared/errors.ts src/shared/errors.test.ts src/shared/glossary.ts \
        src/main/services/snapshot-io.ts \
        src/renderer/src/components/AppShell.tsx \
        src/renderer/src/features/leagues/Home.tsx \
        src/renderer/src/features/leagues/Wizard.tsx \
        src/renderer/src/features/leagues/LeagueView.tsx \
        src/renderer/src/features/leagues/ImportSession.tsx \
        src/renderer/src/features/report/ReportView.tsx \
        src/renderer/src/features/plans/PlansView.tsx \
        docs/02-flussi-e-schermate.md docs/03-architettura.md
git status
```

```bash
cd /home/edoardocicognani/Code/fanta-help
git commit -m "$(cat <<'EOF'
La lega e' il contenitore, l'annata la stagione, e diciotto frasi lo dicevano al contrario

Dieci delle ventotto parlavano davvero del contenitore e restano: la Home
raggruppa per lega e il wizard una lega la crea. Le altre diciotto nominano
la riga che la rotta apre, che e' un'annata.

Nel giro e' uscito un difetto vivo: il ramo a zero di ROLE_SLOTS_FULL e
PLAN_ROLE_FULL scriveva «non ha slot per i attaccanti», misurato su tutti e
quattro i ruoli. L'articolo non elide e la via corta e' toglierlo, quindi il
ramo prende `one` e dice «non ha slot da attaccante». Il test nuovo lo prova
con i valori d'oro e con una guardia sulla forma, in tutti e quattro i ruoli.

Release: patch
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```

---

### Task 14: I documenti, e la roadmap che diceva un'altra cosa

**File:**
- Modifica: `docs/01-scope-e-modello-dati.md:89-107` (albero), `:139-157` (entità), `:349-393` (DDL dati utente), `:474-512` (invarianti)
- Modifica: `docs/02-flussi-e-schermate.md:95-121` (mappa delle viste), il §4.2 **che il Task 8 ha già riscritto** (due aggiunte, non una sostituzione), la fine del §4 (due sezioni nuove), la tabella dei casi limite del §7 (righe in coda), e la tabella degli stati vuoti del §8 **dopo le due righe che il Task 8 ha lasciato**
- Modifica: `docs/03-architettura.md:275` (il conteggio) e il blocco recintato dell'elenco dei canali — **solo `team.pair` e `team.unpair`**, che sono gli unici due canali della fase che nessun altro task scrive nel documento
- Modifica: `docs/05-roadmap-claude-code.md:373-388` (Fase 9, riscritta), `:448` e `:454` (i numeri che citano la Fase 9 e le invarianti)
- Modifica: `CLAUDE.md` — due righe nuove nella tabella delle trappole, **agganciate alla riga dell'`identity_key` che il Task 1 ha già corretta**
- Modifica (solo se sopravvissuta al Task 1): `src/main/services/snapshot-io.ts:216-217`
- Test: nessun file di test. Le verifiche di questo task sono harness eseguiti, non `*.test.ts`: il confronto degli insiemi dei canali, l'hook `tabella`, e l'agente `deriva-documenti`.

**Interfacce:**
- Consuma: lo schema del Task 2 (`leagueSeries`, `league.seriesId`, `teamLineage`, `idx_series_season`, `idx_lineage_ancestor`) · le funzioni pure del Task 3 (`canCarryFrom(team, ancestor): CarryCheck`, `nextSeasonFor(installed, taken): string | null`) · i codici d'errore `SERIES_MISSING`, `SEASON_TAKEN_IN_SERIES`, `NO_NEXT_SEASON`, `CARRY_SAME_LEAGUE`, `CARRY_NO_SERIES`, `CARRY_OTHER_SERIES`, `CARRY_NOT_EARLIER`, `CARRY_ANCESTOR_TAKEN` da `errorMessages` di `src/shared/errors.ts` · gli **undici** canali nuovi di `src/shared/contracts.ts` — i sei `series.*` del Task 5, `team.pair`/`team.unpair` del Task 6, `series.priceHistory` del Task 11, `series.spending`/`series.rebuys` del Task 12 · le rotte `/lega/:id/appaiamento`, `/lega/:id/spesa`, `/lega/:id/ricomprati` aggiunte in `src/renderer/src/App.tsx`, e i **varchi** che le aprono dalla scheda della lega in `LeagueView.tsx` — non voci di `AppShell.tsx`.
- Produce: nessun simbolo. Produce i documenti su cui ripartirà la sessione dopo questa — e in particolare il numero dei canali alla riga 275 del documento 3, che è la specifica che `coverage.test.ts` **non** controlla.

---

- [ ] **Passo 1: `docs/01` §3 — l'albero e le due entità nuove**

L'albero di `docs/01-scope-e-modello-dati.md:89-107` non conosce il contenitore. Sostituiscilo per intero, con `python3` e un `assert` sul conteggio — un `perl -pi` con un pattern che finisce per `\n` cancellerebbe la riga intera (trappola nota).

```bash
python3 - <<'PY'
import io
p = 'docs/01-scope-e-modello-dati.md'
s = io.open(p, encoding='utf-8').read()
vecchio = """league
 ├── league_slot
 ├── fanta_team ──── purchase ────► player
 ├── target ────────────────────► player
 ├── plan ──── plan_item ────────► player
 ├── auction_log
 └── league_snapshot
"""
nuovo = """league_series                       (la lega: «Fanta fotta», che dura più anni)
 └── league                          (un'annata: una stagione, un budget, uno stato)
      ├── league_slot
      ├── fanta_team ──── purchase ────► player
      │     └─(team_lineage)───► fanta_team di un'annata precedente
      ├── target ────────────────────► player
      ├── plan ──── plan_item ────────► player
      ├── auction_log
      └── league_snapshot
"""
assert s.count(vecchio) == 1, s.count(vecchio)
io.open(p, 'w', encoding='utf-8').write(s.replace(vecchio, nuovo))
PY
```

Poi, nell'elenco delle entità, **prima** di `**League**` (riga 139) inserisci la voce del contenitore, e **dopo** `**FantaTeam**` (riga 145) quella del filo:

```markdown
**LeagueSeries** — la lega che dura più anni: nome e UUID, nient'altro. Non ha budget, non ha stato, non ha una stagione: tutto quello cambia ogni anno e resta sull'annata. Esiste per una ragione sola, tenere insieme le annate di «Fanta fotta».
```

```markdown
**TeamLineage** — il filo fra una squadra e la stessa squadra dell'anno prima. È una tabella e non una colonna su `fanta_team`, perché l'invariante 13 vieta le scritture su `fanta_team` a lega cristallizzata e l'appaiamento si deve poter fare **anche ad asta finita**: con una tabella sua le due cose convivono e la 13 resta vera parola per parola. `carried_from_team_id` può puntare a una qualsiasi annata precedente della stessa lega, non solo a quella immediatamente prima — una squadra che si ritira e più tardi rientra si aggancia al suo ultimo anno.
```

E alla voce `**League**` (riga 139) aggiungi in coda la colonna nuova e la divergenza di parola, che è la cosa che il prossimo lettore prenderebbe per una svista:

```markdown
**League** — budget, puntata minima, modalità, formato asta, modificatore di difesa, pesi del punteggio, stato. `series_id` è la lega a cui questa annata appartiene, ed è **nullable**: una lega che vive un anno solo resta legittima e non migra. **A schermo questa riga si chiama «annata», non «lega»**: la parola «lega» sullo schermo è il contenitore, `league_series`. Il nome in codice non è stato cambiato perché `leagueId` compare su 224 righe in 10 file, e rinominarle per un sinonimo sarebbe il costo dello split senza il suo guadagno.
```

- [ ] **Passo 2: `docs/01` §4 — il DDL, dove il livello dati vive davvero**

Il §3 descrive, il §4 è lo schema: lasciarlo indietro renderebbe falsa la sezione che si legge per scrivere una migrazione. In `### Dati utente`, aggiungi `series_id` a `league` e le due tabelle nuove, nell'ordine in cui le crea `drizzle/0004_league_series.sql`.

```bash
python3 - <<'PY'
import io
p = 'docs/01-scope-e-modello-dati.md'
s = io.open(p, encoding='utf-8').read()

# 1. league_series prima di CREATE TABLE league
anc = "CREATE TABLE league (\n"
assert s.count(anc) == 1
s = s.replace(anc, """CREATE TABLE league_series (
  id         INTEGER PRIMARY KEY,
  uuid       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

""" + anc)

# 2. series_id su league
anc = "  season_id        TEXT NOT NULL REFERENCES season(id),\n"
assert s.count(anc) == 1
s = s.replace(anc, anc + "  series_id        INTEGER REFERENCES league_series(id) ON DELETE SET NULL,\n")

# 3. l'indice unico dopo la chiusura di CREATE TABLE league
anc = """  updated_at       INTEGER NOT NULL
);

CREATE TABLE league_slot ("""
assert s.count(anc) == 1
s = s.replace(anc, """  updated_at       INTEGER NOT NULL
);

-- una lega ha al più un'annata per stagione. L'indice è nudo, senza
-- WHERE series_id IS NOT NULL: in SQLite i NULL sono già distinti dentro un
-- indice unico, quindi il WHERE sarebbe inerte — e un indice parziale non
-- soddisfa una clausola ON CONFLICT, che questa repo usa.
CREATE UNIQUE INDEX idx_series_season ON league (series_id, season_id);

CREATE TABLE league_slot (""")

# 4. team_lineage dopo idx_one_mine
anc = """CREATE UNIQUE INDEX idx_one_mine
  ON fanta_team (league_id) WHERE is_mine = 1;
"""
assert s.count(anc) == 1
s = s.replace(anc, anc + """
CREATE TABLE team_lineage (
  team_id             INTEGER PRIMARY KEY REFERENCES fanta_team(id) ON DELETE CASCADE,
  carried_from_team_id INTEGER NOT NULL   REFERENCES fanta_team(id) ON DELETE CASCADE,
  created_at          INTEGER NOT NULL
);

-- una squadra ha al più un'antenata (la chiave primaria) ed è antenata di al
-- più una squadra (questo indice)
CREATE UNIQUE INDEX idx_lineage_ancestor ON team_lineage (carried_from_team_id);
""")

io.open(p, 'w', encoding='utf-8').write(s)
PY
```

Sotto il blocco, accanto alla riga su `PRAGMA foreign_keys = ON`, aggiungi la frase che il database non può dire:

```markdown
**Quello che questo schema non può dire.** Che l'antenata di una squadra appartenga a un'annata *precedente della stessa lega*: sarebbe una sottoquery dentro un `CHECK`, e SQLite non le ammette. Lo impone il servizio, dentro la transazione — è l'invariante 19.
```

- [ ] **Passo 3: `docs/01` §5 — le invarianti 18, 19 e 20**

Dopo la 17 (riga 512), prima del paragrafo che comincia con «La 13 nomina tre tabelle»:

```markdown
18. Una lega ha **al più un'annata per stagione**. *(indice unico `idx_series_season`)*
19. **L'antenata di una squadra appartiene a un'annata precedente, della stessa lega.** Nulla nello schema può esprimerlo, quindi lo impone il servizio dentro la transazione — e va **rivalidata anche da `series.detach` e `series.delete`**, che possono renderla falsa a posteriori su righe già scritte, staccando dalla lega l'annata a cui i fili puntavano. I due gesti sciolgono i fili rimasti orfani nella stessa transazione, e li contano nella conferma.
20. Una squadra ha al più **una** antenata *(chiave primaria di `team_lineage`)* ed è antenata di al più **una** squadra *(indice `idx_lineage_ancestor`)*.
```

E in coda alla sezione, dopo il paragrafo sulla 17 ristretta, la nota su dove vive la 19 — è l'unica delle tre che può tacere:

```markdown
**La 19 è l'unica delle tre che vive nel codice, ed è quindi l'unica che può tacere.** Il guardrail di casa la manderebbe tutta in `domain.ts`, ma il suo termine di paragone è una riga del database — a quale annata appartiene questa squadra. È spezzata in due: la parte pura, «date due annate con la loro lega e la loro stagione, questo aggancio è lecito?», è `canCarryFrom` in `src/shared/domain.ts` e si prova con Vitest; la lettura che la alimenta resta nel servizio e si prova con `/prova-servizio`, nei due versi. La 18 e la 20 sono indici, e un indice non è provabile da Vitest: si provano allo stesso modo, verificando che il servizio converta il `UNIQUE constraint failed` nel **proprio** rifiuto — uno che sfugge arriva al renderer come `UNKNOWN`.
```

- [ ] **Passo 4: `docs/02` §3 e §4.2 — la mappa delle viste, e le due aggiunte alla Home che il Task 8 ha già riscritto**

Due cose diverse, e la seconda **non è una sostituzione**: il §4.2 l'ha già riscritto il Task 8 (raggruppamento, riga che porta al Resoconto, stato vuoto). Qui si aggiunge soltanto quello che il Task 8 non poteva sapere, cioè il gesto del Task 9.

Prima la mappa delle viste (riga 95). L'albero `Home` e l'albero `Lega` diventano:

```
Home (elenco delle leghe, raggruppate)
 ├─ Nuova lega ──────► Wizard (3 passi) ──► Annata
 ├─ Apri un'annata ──────────────────────► Annata
 └─ Continua l'anno prossimo ──► Wizard (lega già scelta) ──► Annata

Lega (le sezioni della barra laterale)
 ├─ Squadre           (partecipanti, ordine, colori)
 ├─ Obiettivi         (target per fascia)
 ├─ Piani             (rose simulate)
 ├─ Asta              (schermo intero)
 ├─ Revisione         (a asta finita: correzione libera, poi cristallizzazione)
 └─ Resoconto         (a lega cristallizzata: sola lettura, export)

Dalla scheda della lega, non dalla barra laterale — e solo da due annate in su:
 ├─ Appaiamento          /lega/:id/appaiamento
 ├─ Spesa per reparto    /lega/:id/spesa
 └─ Giocatori ricomprati /lega/:id/ricomprati
```

Sotto l'albero, due righe di prosa. La prima dice perché quelle tre non sono voci di barra laterale — ed è la stessa ragione che il docblock di `PairingView` scrive per esteso:

```markdown
Le tre viste della lega multi-annata non stanno nella barra laterale. Le sezioni di `AppShell` sono le stanze che **ogni** lega ha; queste esistono solo per un'annata che ne ha un'altra alle spalle, e una voce spenta per tutte le altre prometterebbe una stanza che per la maggior parte delle leghe non c'è. Il varco è nella scheda della lega, dove la condizione si può leggere: compare quando dietro c'è qualcosa da aprire, e altrimenti non c'è.
```

La seconda è il selettore:

```markdown
Il selettore di lega in alto nomina **l'annata**, non la lega: `Fanta fotta · 2026-27`. Elencare i soli nomi metterebbe due voci identiche appena una lega ha due annate, ed è il cambiamento minimo che rende usabile tutto il resto.
```

Poi le due aggiunte al §4.2, **in coda a quello che il Task 8 ha lasciato** e prima della riga dello stato vuoto:

```bash
python3 - <<'PY'
import io
p = 'docs/02-flussi-e-schermate.md'
s = io.open(p, encoding='utf-8').read()

# L'ancora è la coda del §4.2 come il Task 8 lo lascia. Se l'assert fallisce,
# apri il §4.2 e riancora sull'ultimo paragrafo che ci trovi: il testo qui non
# si riscrive, si prolunga.
anc = ("**Una riga porta dove c'è qualcosa da leggere.** Un'annata cristallizzata apre il "
       "Resoconto e non Squadre: è il quarto confronto — arrivare alle rose di un'annata "
       "passata — e non costa niente, perché ogni annata chiusa si apriva già.\n\n")
assert s.count(anc) == 1, s.count(anc)

aggiunta = """Da un'annata parte **«Continua l'anno prossimo»**. Se la lega non ha ancora un contenitore lo crea al volo adottando l'annata corrente come prima, poi apre il wizard con la lega già scelta.

> **La stagione preimpostata non è «la più recente installata».** Sarebbe l'errore più naturale e produrrebbe, nel caso normale, esattamente lo stato che l'invariante 18 vieta: finito il 2026-27 il listone 2027-28 non è ancora uscito, quindi la più recente installata è **la stessa** dell'annata che stai continuando. La regola è: la stagione installata più recente **che questa lega non ha ancora**. Se non ce n'è nessuna il gesto non apre il wizard e lo dice. Una violazione d'indice diventa una frase.

"""
io.open(p, 'w', encoding='utf-8').write(s.replace(anc, anc + aggiunta))
PY
```

- [ ] **Passo 5: `docs/02` §4 — le due schermate nuove**

In coda al §4, dopo `### 4.12 Aggiornamenti` e prima della riga `---` che apre il §5:

```markdown
### 4.13 Appaiamento delle squadre

Facoltativa, rifattibile, e raggiungibile **anche a lega cristallizzata**: è il passo in più che il modello chiede, perché l'annata nuova nasce vuota e nessuno può dedurre dal nome chi è chi. Ci si arriva dalla scheda della lega — il varco compare solo se l'annata ne ha almeno un'altra alle spalle — e non dalla barra laterale, per la ragione scritta al §3.

Una riga per squadra dell'annata corrente. Accanto, un selettore con le squadre delle annate precedenti della stessa lega, quelle non ancora prese. Scelta e disfatta stanno sulla stessa riga.

Tre cose che questa schermata deve tenere distinte, e che si confonderebbero da sole:

- **Appaiata** — ha un'antenata, e il confronto la mostra su una riga sola con la sua storia.
- **Non appaiata** — nessuno ha ancora espresso un giudizio. È lavoro da fare, e si disegna come tale.
- **Nuova, o ritirata** — un giudizio già espresso. Una squadra che entra quest'anno non ha antenata perché non ce l'ha; una che si ritira è **un filo che finisce**, non una squadra non appaiata, e nei confronti resta con le colonne degli anni in cui non c'era lasciate vuote. È il caso che l'utente ha nominato per primo.

L'assenza di dati e l'assenza di lavoro non si disegnano allo stesso modo, o la schermata non si può finire di compilare.

Non riusa `TeamRows`: quel componente serve già due montaggi (wizard in memoria, vista Lega via IPC) e porta con sé le sue regole — `locked`/`frozen` da `league.status`, e i canali `team.create` / `team.reorder`. L'appaiamento non è modifica di squadre, e deve funzionare proprio dove `frozen` è vero.

### 4.14 Confronto fra annate

Due viste distinte, raggiunte dalla scheda della lega, e nessuna delle due esiste per un'annata sola.

**Spesa per reparto.** Una riga per filo di squadra, una colonna per annata, P/D/C/A e totale. Le colonne degli anni in cui quella squadra non c'era restano vuote.

**Giocatori ricomprati.** Un giocatore per riga, e per ogni annata chi l'ha preso e a quanto. Solo chi compare in almeno due annate.

> **Le due viste leggono da due posti diversi, e lo dicono a schermo.** La spesa per reparto si costruisce dagli **snapshot**, quindi copre solo le annate cristallizzate: le altre hanno la colonna vuota e una riga sopra la tabella che le nomina e spiega perché. I giocatori ricomprati leggono invece il database, quindi coprono anche l'annata in corso, e la sua intestazione dice «in corso» invece di «ancora aperta» — perché «chi ce l'aveva l'anno scorso» è una domanda che si fa **mentre** l'asta è aperta, che è il momento in cui serve. La divergenza è voluta: non si allinea, si legge.

Il terzo confronto non è una vista. **Il prezzo storico** — «in questa lega: 2026-27 → 120 a Gambe Grosse» — compare nel pannello d'asta e nel dettaglio giocatore, ed è il più utile dei tre perché è l'unico che parla *mentre* si sta facendo l'asta. Il quarto — rileggere le rose di un'annata passata — è già gratis: ogni annata chiusa si apre, e il §4.2 ci porta dalla riga della Home.

**I confronti 2 e 3 risolvono un giocatore per `identity_key` attraversando le stagioni**, ed è la funzionalità, non un difetto: è il primo posto dell'app in cui l'attraversamento è voluto. Ovunque altrove una ricerca per chiave esterna deve filtrare anche per stagione.
```

Poi verifica che i nomi e le rotte scritti qui siano quelli che l'app usa davvero — **vince il codice, si corregge il documento**:

```bash
grep -n "path=\"/lega/:id" src/renderer/src/App.tsx
grep -n "to={\`/lega/" src/renderer/src/features/leagues/LeagueView.tsx
grep -n "label:" src/renderer/src/components/AppShell.tsx
```

L'ultimo comando deve mostrare le **sei** sezioni di sempre: se ci fosse finita una voce «Appaiamento» o «Confronto», è la barra laterale a essere sbagliata, non questa sezione.

- [ ] **Passo 6: `docs/02` §7 — i casi limite, con i messaggi presi da `errors.ts` e non riscritti**

Prima leggi i testi veri. Non copiarli a memoria: `errors.ts` è la fonte, e un messaggio riscritto a mano nel documento è una seconda verità che invecchia dal giorno dopo. L'export si chiama `errorMessages` — non esiste nessun `MESSAGES`, e importarlo darebbe `undefined` con `tsx` che non si lamenta finché non lo indicizzi.

```bash
npx tsx -e "
import { errorMessages } from './src/shared/errors'
const p = { seasonId: '2027-28', name: 'Gambe Grosse', team: 'Gambe Grosse' }
const m = errorMessages as unknown as Record<string, ((p: unknown) => string) | undefined>
for (const k of ['SERIES_MISSING','SEASON_TAKEN_IN_SERIES','NO_NEXT_SEASON','CARRY_SAME_LEAGUE','CARRY_NO_SERIES','CARRY_OTHER_SERIES','CARRY_NOT_EARLIER','CARRY_ANCESTOR_TAKEN']) {
  const f = m[k]
  process.stdout.write(k + ' → ' + (f ? f(p) : 'MANCA') + '\n')
}
"
```

Nessuna riga deve dire `MANCA`: se una lo dice, manca il task che introduce quel codice — non riscriverlo qui.

Aggiungi in fondo alla tabella del §7 le righe qui sotto, con la colonna «Messaggio» **incollata dall'uscita del comando**:

| Situazione | Comportamento | Messaggio |
|---|---|---|
| «Continua l'anno prossimo» senza un listone che la lega non abbia già | Bloccato, il wizard non si apre | `NO_NEXT_SEASON` |
| Annata creata su una stagione che la lega ha già | Bloccata | `SEASON_TAKEN_IN_SERIES` |
| Appaiamento a una squadra della stessa annata | Bloccato | `CARRY_SAME_LEAGUE` |
| Appaiamento da un'annata che non sta in nessuna lega | Bloccato | `CARRY_NO_SERIES` |
| Appaiamento a una squadra di un'altra lega | Bloccato | `CARRY_OTHER_SERIES` |
| Appaiamento a una squadra di un'annata successiva | Bloccato | `CARRY_NOT_EARLIER` |
| Appaiamento a una squadra già antenata di un'altra | Bloccato | `CARRY_ANCESTOR_TAKEN` |
| Togliere un'annata dalla lega, o cancellare la lega, con dei fili appesi | Permesso, con conferma che li conta | "Si sciolgono 3 appaiamenti di squadra. Continuare?" · al singolare "Si scioglie 1 appaiamento di squadra. Continuare?" · a zero la frase non contiene nessun numero |

L'ultima riga è quella su cui questa casa ha già sbagliato tre volte di fila: il ramo singolare deve coprire anche il verbo e l'articolo, non solo il sostantivo. Si prova a **uno** e a **zero**, e i due testi si leggono da `notices.DETACH_ANNATA` e `notices.DELETE_SERIES` invece che dalla memoria.

- [ ] **Passo 7: `docs/02` §8 — le righe nuove degli stati vuoti, coi testi che il codice rende**

Il Task 8 ha già messo qui due righe, `Lega senza annate` e `Lega con una sola annata`. Le due che mancano sono le **schermate** della fase, e il loro testo non si inventa: lo rendono `PairingView` e `frame.tsx`. Leggilo prima.

```bash
npx tsx -e "import { notices } from './src/shared/errors'; process.stdout.write(notices.PAIRING_FIRST_YEAR() + '\n')"
grep -n "il confronto comincia dalla seconda" src/renderer/src/features/comparison/frame.tsx
```

Poi, **dopo** la riga `Lega con una sola annata` che il Task 8 ha lasciato:

```bash
python3 - <<'PY'
import io
p = 'docs/02-flussi-e-schermate.md'
s = io.open(p, encoding='utf-8').read()

anc = ('| Lega con una sola annata | "Il confronto comincia dalla seconda annata — la apre '
       '«Continua l\'anno prossimo»." |\n')
assert s.count(anc) == 1, s.count(anc)

righe = ('| Appaiamento, prima annata della lega | "Questa è la prima annata della lega: '
         'continua la lega l’anno prossimo e qui potrai appaiare le squadre." |\n'
         '| Confronto, lega con una sola annata | "Questa lega ha 1 annata: il confronto '
         'comincia dalla seconda." |\n')
io.open(p, 'w', encoding='utf-8').write(s.replace(anc, anc + righe))
PY
```

Se una delle due frasi stampate dai comandi qui sopra non coincide con quella scritta — apostrofo tipografico compreso, e il conteggio delle annate compreso — **vince il codice**: si corregge il blocco `righe`, non il componente.

Poi la nota che tiene distinte le due assenze, subito sotto la tabella, accanto a quella che il Task 8 ha già scritto:

```markdown
Manca di proposito una riga per «la lega ha più annate ma nessuna è cristallizzata». Non è uno stato vuoto: la tabella della spesa per reparto **c'è**, con le sue colonne, e le annate ancora aperte hanno celle proprie e una riga di testo sopra che le nomina. Darle uno stato vuoto manderebbe a cercare il guasto dalla parte sbagliata — sembrerebbe che manchino le annate, e invece manca solo la cristallizzazione.
```

- [ ] **Passo 8: le scorciatoie da tastiera — questa fase non ne aggiunge nessuna, e va verificato invece che deciso**

Le scorciatoie vivono in **due** posti — la tabella di `docs/02` §6 e `SHORTCUTS` in `src/renderer/src/components/Reference.tsx` — e una aggiunta in un posto solo lascia il pannello `?` a non conoscere un tasto che funziona. Questa fase non aggiunge nessuna scorciatoia: i suoi gesti — continuare l'anno prossimo, appaiare, confrontare — si fanno una volta l'anno con calma, non a mano alzata durante l'asta, e l'unica cosa che nasce dentro l'asta è il prezzo storico, che si legge e non si comanda.

Verificalo nei due versi invece di crederci, che il silenzio di un `grep` non è una prova:

```bash
# nessun listener nuovo nei file della fase
git diff --name-only main...HEAD -- 'src/renderer/**' | xargs grep -n "addEventListener('keydown'"
# i due posti: Reference.tsx toccato solo dal Task 1, docs/02 solo dai passi 4-7
git diff --stat main...HEAD -- src/renderer/src/components/Reference.tsx docs/02-flussi-e-schermate.md
```

Il primo comando deve stampare **zero righe**; se ne stampa una, quella scorciatoia va aggiunta a tutti e due i posti prima di chiudere il task. Il secondo mostra `Reference.tsx` toccato dal Task 1 — che ci ha cambiato il selettore di stagione, non `SHORTCUTS`: verificalo con `git diff main...HEAD -- src/renderer/src/components/Reference.tsx | grep -c SHORTCUTS`, atteso **0**.

- [ ] **Passo 9: `docs/03` — i due canali che nessun altro task scrive, e il conteggio sull'insieme**

Attenzione a non rifare il lavoro di altri: `series.list`, `series.create`, `series.rename`, `series.delete`, `series.attach` e `series.detach` li ha già scritti nell'elenco il **Task 5**; `series.priceHistory` il **Task 11**; `series.spending` e `series.rebuys` il **Task 12**. L'unico task che aggiunge canali a `contracts.ts` **senza** toccare `docs/03` è il Task 6: restano quindi da scrivere qui `team.pair` e `team.unpair`, e nient'altro.

Due punti distinti: l'elenco dentro il blocco recintato e il conteggio in testa alla riga 275. Il numero nuovo si ottiene **contando l'insieme dopo l'aggiunta**, mai sommando a mano: due errori opposti si annullano, e un conteggio riconciliato su un elenco rotto è già successo in questa repo.

L'harness — e il `comm -3` parla in tutti e due i versi, che è il punto:

```bash
cat > /tmp/canali.sh <<'SH'
set -e
grep -oE "^\s{2}'[a-zA-Z]+\.[a-zA-Z]+': \{" src/shared/contracts.ts \
  | sed -E "s/[^a-zA-Z.]//g" | sort > /tmp/canali-codice.txt
awk '/^### I canali$/{f=1} f&&/^```$/{n++; next} f&&n==1{for(i=1;i<=NF;i++) print $i}' "$1" \
  | sort > /tmp/canali-doc.txt
echo "codice: $(wc -l < /tmp/canali-codice.txt)   documento: $(wc -l < /tmp/canali-doc.txt)"
echo "--- differenze (colonna 1 = solo nel codice, colonna 2 = solo nel documento) ---"
comm -3 /tmp/canali-codice.txt /tmp/canali-doc.txt
SH
bash /tmp/canali.sh docs/03-architettura.md
```

**Prima di credergli, piantagli una voce falsa**, o un harness muto è indistinguibile da un elenco giusto:

```bash
sed 's/^player\.list$/player.lista/' docs/03-architettura.md > /tmp/doc-rotto.md
bash /tmp/canali.sh /tmp/doc-rotto.md   # deve stampare due righe di differenza
```

Poi aggiungi all'elenco, sulla riga di `team.create … team.reorder` o subito sotto:

```
team.pair               team.unpair
```

Rilancia l'harness finché **non stampa nessuna differenza**, poi scrivi alla riga 275 il numero della colonna `codice:`. L'atteso è **63** — i 52 di prima, più sei del Task 5, due del Task 6, uno del Task 11 e due del Task 12 — ma quella somma serve solo a riconoscere una sorpresa: il numero che vale è quello che il comando stampa, ed è per questo che si conta l'insieme. La frase resta com'è, con il suo `grep` e con la riga che avverte che nessuna guardia tiene aggiornato il numero.

Aggiungi infine, sotto il paragrafo «Le transizioni di stato hanno canali propri»:

```markdown
**Gli otto canali dei gesti della lega multi-annata vengono in coppie**, perché ogni gesto è rifattibile: `series.create`/`series.delete`, `series.attach`/`series.detach`, `team.pair`/`team.unpair`, più `series.rename` e `series.list` che non hanno inverso. I tre di lettura — `series.priceHistory`, `series.spending`, `series.rebuys` — non ne hanno perché non scrivono. `series.delete` e `series.detach` non sono innocui: entrambi possono lasciare in piedi fili fra annate che non appartengono più alla stessa lega, cioè rendere **falsa a posteriori** l'invariante 19. Li sciolgono nella stessa transazione, e li contano nella conferma.
```

- [ ] **Passo 10: `docs/05` Fase 9 — riscritta, con la ragione e non solo il risultato**

La sezione descrive lo split di `league`, che non è quello che è stato fatto. Sostituiscila per intero: il piano cambiato senza la ragione fa ripartire la prossima sessione dalla versione vecchia.

```bash
python3 - <<'PY'
import io
p = 'docs/05-roadmap-claude-code.md'
s = io.open(p, encoding='utf-8').read()
i = s.index('## Fase 9 — Lega multi-stagione')
j = s.index('## Fase 10 — Asta di riparazione')
nuovo = """## Fase 9 — Lega multi-annata — *lavoro C*

**Fatta**, e non come questa sezione la descriveva. La spec sta in
`docs/superpowers/specs/2026-09-08-lega-multi-annata-design.md`.

Il 5 settembre 2026 l'utente ha chiesto due cose insieme: rifare l'import dei
dataset XLSX e aggiungere l'asta di riparazione di gennaio. Misurata contro il
codice, quella richiesta conteneva **tre lavori** con rischi e scadenze diverse,
e l'ordine deciso è **A → C → B**.

**Il lavoro A è fatto**: la sezione Dati e l'import di una cartella di listoni,
rilasciati in **v0.2.0**. L'import non era rotto, era *irraggiungibile*.

**Cosa ha chiesto C.** L'8 settembre l'utente ha precisato, e la precisazione è
il progetto: «voglio anche il confronto fra annate, ma da un'annata all'altra le
squadre potrebbero cambiare. esempio: magari una squadra si ritira e se ne
aggiunge un'altra, oppure l'anno prima la lega era a 12 squadre e l'anno dopo se
ne ritirano 2 e si gioca a 10. insomma c'è bisogno di flessibilità».

**Questa sezione diceva lo split di `league`**: la lega perde `season_id` e
diventa un contenitore, nasce una stagione-di-lega che tiene budget, slot, stato
e formato, `fanta_team` scende sotto la stagione. È stato **scartato**, e la
ragione non è il gusto — è misurata, in tre punti:

1. **La migrazione cancella dati in silenzio, ed è stato riprodotto.** Il
   migratore di Drizzle avvolge tutto in `BEGIN … COMMIT`, e dentro una
   transazione `PRAGMA foreign_keys = OFF` è **inerte**. Togliere una colonna con
   un `CHECK` obbliga SQLite a ricreare la tabella, cioè `DROP TABLE league`, che
   cascata su **sette** tabelle figlie. Provato: tre righe figlie diventano zero,
   il `COMMIT` riesce, uscita 0, nessuna eccezione.
2. **L'argomento «C prima di B» che questa sezione portava non regge alla
   misura.** Diceva che la riparazione appenderebbe le sue tabelle alla lega di
   oggi. Ma la finestra di riparazione appartiene a **un'annata**, e nella strada
   scelta la riga `league` di oggi *è* l'annata.
3. **Lo split non risolve il primo ostacolo della Fase 10.**
   `idx_purchase_player` è `UNIQUE (league_id, player_id)`; nello split
   diventerebbe `UNIQUE (league_season_id, player_id)`, e svincolo più riacquisto
   avvengono **dentro la stessa annata**: violano l'uno come l'altro.

**Cosa è stato fatto invece: la strada additiva.** Due tabelle nuove, una colonna
nuova, tre indici unici, e **nessun `UPDATE` sui dati dell'utente**. `league`
resta l'annata, con la sua stagione, il suo budget, le sue squadre, il suo stato;
nasce `league_series`, il contenitore che a schermo si chiama «lega»; nasce
`team_lineage`, il filo esplicito fra una squadra e la stessa squadra dell'anno
prima — una tabella e non una colonna, perché l'appaiamento si fa **anche a lega
cristallizzata**, dove l'invariante 13 vieta di scrivere su `fanta_team`. Ne
escono le invarianti **18, 19 e 20** del documento 1, undici canali IPC, la Home
raggruppata, la schermata di appaiamento e i confronti fra annate.

**Dove questa strada si romperebbe davvero:** il giorno in cui servisse una
regola che **attraversa** gli anni — un budget che dipende dall'annata
precedente, una classifica pluriennale, un premio di fedeltà. Niente di questo è
nella richiesta né nella Fase 10. Il giorno che servisse, lo split resta
possibile: questa strada aggiunge righe, non ne toglie.

**Perché comunque prima di B.** L'utente ha visto anche l'alternativa —
rimandare e fare prima la riparazione — e ha scelto di fare prima la Fase 9
intera. Oggi è settembre 2026; la scadenza della Fase 10 è gennaio 2027.

---

"""
io.open(p, 'w', encoding='utf-8').write(s[:i] + nuovo + s[j:])
PY
```

- [ ] **Passo 11: `docs/05` §4 — i due numeri che citavano la Fase 9 e le invarianti**

Chi cambia una cosa condivisa cerca le sue **citazioni**, non i suoi usi. Due righe del §4 «Lo stato del progetto» ora dicono il falso, e nessuna delle due fallisce:

```bash
python3 - <<'PY'
import io
p = 'docs/05-roadmap-claude-code.md'
s = io.open(p, encoding='utf-8').read()

a = "| 1 | Scope, modello di dominio, schema SQLite, 17 invarianti, formato snapshot |"
assert s.count(a) == 1
s = s.replace(a, "| 1 | Scope, modello di dominio, schema SQLite, 20 invarianti, formato snapshot |")

b = "Restano **due fasi previste e non ancora iniziate**, la 9 e la 10 qui sopra, decise il 5 settembre 2026"
assert s.count(b) == 1
s = s.replace(b, "La **Fase 9 è fatta** — la lega multi-annata, per la strada additiva e non per lo split che questo documento descriveva. Resta **una fase prevista e non ancora iniziata**, la 10 qui sopra, decisa il 5 settembre 2026")
io.open(p, 'w', encoding='utf-8').write(s)
PY
```

Poi rileggi la frase intera che ne esce, perché la seconda sostituzione entra in mezzo a un periodo che continua con «e nate dalla stessa richiesta: … Non sono punti aperti delle specifiche»:

```bash
grep -n "Fase 9 è fatta" -A 1 docs/05-roadmap-claude-code.md
```

Se la concordanza è saltata — plurale rimasto dove ora c'è un singolare, «sono» dove va «è» — sistemala a mano: è esattamente la classe di difetto che questa casa ha già preso tre volte, e non lo prende né il typecheck né un test.

- [ ] **Passo 12: `CLAUDE.md` — le due trappole che mancano**

La riga scaduta dell'`identity_key` — quella che diceva «una stagione sola» — **l'ha già corretta il Task 1**, insieme al commento gemello di `snapshot-io.ts`. Non rifarlo: una seconda sostituzione sullo stesso testo muore con `AssertionError` sul conteggio, e l'assert è lì apposta per dirlo. Qui si aggiungono soltanto le due righe che mancano, agganciate alla coda di quella che il Task 1 lascia.

```bash
# Prima leggi come il Task 1 l'ha lasciata: l'ancora sotto è la sua ultima cella.
grep -n "quattro stagioni" CLAUDE.md

python3 - <<'PY'
import io
p = 'CLAUDE.md'
s = io.open(p, encoding='utf-8').read()

# Coda della riga `identity_key` come il Task 1 la lascia. Se l'assert fallisce,
# apri la tabella e riancora sull'ultima cella che ci trovi — la riga non si
# riscrive, ci si appende sotto.
anc = "o il file si dichiara `malformed` |\n"
assert s.count(anc) == 1, s.count(anc)

riga_attraversa = ("| Attraversare le stagioni di proposito | Il rovescio esatto della riga "
  "qui sopra, e da lì in poi la regola non è più «filtra sempre per stagione». I confronti "
  "«giocatori ricomprati» e «prezzo storico» della lega multi-annata risolvono un giocatore "
  "per `identity_key` **senza** filtrare, ed è la funzionalità: sono i primi due posti "
  "dell'app in cui l'attraversamento è voluto. Quindi una lettura per `identity_key` senza "
  "`season_id` è un difetto **salvo** dove il codice dichiara di attraversare, e la "
  "dichiarazione è un commento accanto: senza, il prossimo lettore la corregge credendo di "
  "aver trovato un bug, e il confronto smette di trovare qualunque cosa senza fallire |\n")
riga_multi = ("| Più di uno statement in una migrazione scritta a mano | `migrate()` spezza "
  "il file sui separatori e passa ogni pezzo a `prepare().run()`, che su better-sqlite3 "
  "rifiuta una stringa con più di uno statement — «The supplied SQL string contains more "
  "than one statement», misurato sotto l'ABI di Electron. Ogni statement vuole il suo "
  "`--> statement-breakpoint`. Le 0001, 0002 e 0003 non sono un precedente: sono statement "
  "singoli e per questo non hanno separatori. E non si scopre applicando il DDL con "
  "`exec()`, che il multi-statement lo accetta — è il doppione più gentile della cosa che "
  "imita, e va provato dalla porta vera |\n")

io.open(p, 'w', encoding='utf-8').write(s.replace(anc, anc + riga_attraversa + riga_multi))
PY
```

Poi passa l'hook della tabella, che è l'unica guardia che sa che quelle righe vogliono **tre** pipe e non di più — una pipe nuda apre una terza colonna e tronca lì il *perché*. E ricorda che gli hook leggono le **righe aggiunte** dal payload, non il file: passare il solo `file_path` li fa tacere per una ragione che non è quella che stai cercando.

```bash
jq -n --arg f CLAUDE.md --arg c "$(cat CLAUDE.md)" '{tool_input:{file_path:$f, content:$c}}' \
  | bash .claude/hooks/tabella.sh; echo "uscita $?"
```

Deve tacere. Se parla, la riga che nomina ha una pipe non protetta: sfuggila con `\|`.

- [ ] **Passo 13: il commento gemello di `snapshot-io.ts`, se è sopravvissuto al Task 1**

Lo stesso fatto scaduto viveva in un secondo posto. Il Task 1 lo corregge insieme al `CLAUDE.md`, quindi qui l'atteso è **zero righe** — questo passo esiste solo perché è l'ultimo del piano che lo può chiudere se qualcosa fosse andato storto:

```bash
grep -n "una stagione sola" src/main/services/snapshot-io.ts
```

Zero righe: fatto dal Task 1, vai avanti e **togli `snapshot-io.ts` dal `git add` del passo 15**, che altrimenti aggiunge un file che questo task non ha toccato. Se invece stampa la riga 216, correggila qui — il commento resta in inglese solo se lo era; questo è in italiano e tale resta:

```bash
python3 - <<'PY'
import io
p = 'src/main/services/snapshot-io.ts'
s = io.open(p, encoding='utf-8').read()
vecchio = ("   * Non si vedeva provandolo: il database di sviluppo ha una stagione sola, e\n"
           "   * con una sola la query sbagliata dà la risposta giusta.\n")
nuovo = ("   * Non si vedeva provandolo finché il database di sviluppo aveva una stagione\n"
         "   * sola. Oggi ne ha quattro, con 595 `identity_key` presenti in più di una:\n"
         "   * il filtro qui sotto è la differenza fra agganciare il giocatore giusto e\n"
         "   * agganciarne uno di un altro anno.\n")
assert s.count(vecchio) == 1
io.open(p, 'w', encoding='utf-8').write(s.replace(vecchio, nuovo))
PY
npm run typecheck
```

- [ ] **Passo 14: rileggere i documenti con `deriva-documenti`**

Lancia l'agente `deriva-documenti` sull'albero fermo — mentre gira non toccare i file, o riverifica da capo ogni citazione. Chiedigli in particolare i cinque punti in cui questo task poteva sbagliare:

- il conteggio dei canali del documento 3 §3 contro `contracts.ts`, **come insiemi nei due versi**;
- le invarianti 18, 19 e 20 del documento 1 §5 contro quello che i servizi rifiutano davvero;
- i nomi e le rotte delle viste nuove del documento 2 §3 e §4.13-4.14 contro `App.tsx` e `LeagueView.tsx`, e che nessuna delle tre sia finita in `AppShell.tsx`;
- i messaggi del documento 2 §7 contro `errorMessages` e `notices` di `src/shared/errors.ts`, testo per testo;
- le due righe nuove del §8 contro `PairingView.tsx` e `comparison/frame.tsx`, apostrofo tipografico compreso.

Ogni rilievo va verificato aprendo il file prima di correggerlo: su questa repo la maggioranza dei rilievi plausibili è falsa, e un `grep` che trova **altro** si legge come conferma.

- [ ] **Passo 15: il commit — due comandi, mai `add && commit`**

Un `git add … && git commit …` negato lascia l'indice intatto e il commit dopo prende quello vecchio: sembra riuscito e gli mancano i file. Due chiamate separate, e `git status` dopo ogni rifiuto.

Prima chiamata (`snapshot-io.ts` **solo se** il passo 13 l'ha davvero cambiato):

```bash
git add docs/01-scope-e-modello-dati.md docs/02-flussi-e-schermate.md docs/03-architettura.md docs/05-roadmap-claude-code.md CLAUDE.md
```

Seconda chiamata (il trailer `Release:` va **accanto** a `Co-Authored-By:`, senza riga vuota in mezzo, o `--spiega` non lo vede pur applicandolo):

```bash
git commit -m "$(cat <<'EOF'
I documenti dicevano lo split, e la strada è stata un'altra

La Fase 9 della roadmap descriveva `league` che perde `season_id`. È stata
scartata per tre misure — la migrazione che cancella in silenzio e che è stata
riprodotta, l'argomento «C prima di B» che non regge, e l'indice degli acquisti
che lo split non risolve — e la sezione ora porta la strada additiva con la
ragione, non solo il risultato.

Con lei: le due tabelle e la colonna nel documento 1, le invarianti 18, 19 e 20,
la mappa delle viste e le due schermate nuove nel documento 2, con le righe che
mancavano alla Home e agli stati vuoti, e i canali contati sull'insieme e non
sommati a mano nel documento 3. E nel CLAUDE.md le due trappole che mancavano:
l'attraversamento voluto delle stagioni e il multi-statement in una migrazione
scritta a mano.

Nessuna scorciatoia da tastiera nuova: verificato nei due posti che le tengono.

Release: patch
Co-Authored-By: Claude Opus 5 (1M context) <noreply@anthropic.com>
EOF
)"
```
