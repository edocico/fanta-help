# La lega multi-annata

*Progettato l'8 settembre 2026. È la Fase 9 della roadmap — il «lavoro C» —
riprogettata dopo aver misurato il codice, dopo cinque risposte dell'utente che
ne hanno cambiato la forma, e dopo un giro di verifica avversariale che ha
trovato sei fatti sbagliati e due difetti di modello in una prima stesura di
questa stessa spec. I §4, §6, §7 e §8 portano le correzioni.*

**Il documento 5 descriveva questa fase come lo split di `league` in
contenitore più stagione-di-lega.** Questa spec la sostituisce con una strada
additiva. La ragione non è il gusto: lo split, misurato, non compra niente di
ciò che l'utente ha chiesto e porta una migrazione che cancella dati in
silenzio. Il §3 riporta le due strade scartate e perché.

---

## 0. La richiesta

Il 5 settembre 2026 l'utente ha chiesto che «Fanta fotta» duri più annate. L'8
settembre ha precisato, e la precisazione è il progetto:

> «voglio anche il confronto fra annate, ma da un'annata all'altra le squadre
> potrebbero cambiare. esempio: magari una squadra si ritira e se ne aggiunge
> un'altra, oppure l'anno prima la lega era a 12 squadre e l'anno dopo se ne
> ritirano 2 e si gioca a 10. insomma c'è bisogno di flessibilità»

---

## 1. Cosa esiste oggi, misurato

Ogni numero viene da un comando eseguito l'8 settembre 2026.

| Fatto | Misura |
|---|---|
| `leagueId` in `src/main` + `src/shared` | **224 righe in 10 file** — e **182 su 224, l'81%, in cinque file**: `auction.ts` (63), `league.ts` (47), `prep.ts` (27), `contracts.ts` (25), `snapshot.ts` (20) |
| `leagueId` nel renderer | 11 file, il massimo è 8 righe |
| `src/shared/domain.ts` | **0 `seasonId`, 0 `leagueId`.** Nessuna funzione pura conosce la lega o la stagione |
| Canali IPC | **52** in `contracts`, più **2 topic** in `events` (`dataset.progress`, `update.status`) che non sono canali, non hanno handler e che `coverage.test.ts` non guarda. `docs/03-architettura.md:275` dice già 52 ed è giusto |
| Test | **372 in 17 file** |
| Migrazioni | `drizzle/` arriva a `0003_team_colours.sql`; la prossima è la **0004**. L'ultimo `when` del `_journal.json` è **1788540919607**, e combacia esatto con l'ultimo `created_at` di `__drizzle_migrations` sul database di sviluppo |
| Database di sviluppo | **4 stagioni** (2023-24 → 2026-27), 2186 righe `player`, **595 `identity_key` in più di una stagione**, 4 leghe **tutte su 2026-27** |

**Due note del repo sono scadute e vanno corrette prima di cominciare**, perché
dicono il falso nella direzione comoda: la trappola dell'`identity_key` nel
`CLAUDE.md` e il commento gemello a `snapshot-io.ts:216` affermano entrambi che
«il database di sviluppo ha una stagione sola». Ne ha quattro. Chi le legge
crede di non poter riprodurre il difetto, e invece oggi lo riproduce.

---

## 2. Le cinque risposte che hanno deciso la forma

| Domanda | Risposta |
|---|---|
| Cosa deve fare l'app con l'annata precedente? | Confronto fra annate, **con squadre che cambiano** |
| Cosa rende «la stessa squadra» due squadre di due annate? | **Lo decidi tu ogni anno** — legame esplicito, non dedotto dal nome |
| Cosa eredita l'annata nuova? | **Solo il contenitore.** Nasce vuota, si compila col wizard di oggi |
| Dove si fa il legame, se l'annata nasce vuota? | **Un passo in più, dopo** — schermata separata, facoltativa, rifattibile |
| Cosa mostra il confronto? | **Tutte e quattro** le cose: spesa per reparto, giocatori ricomprati, prezzo storico, rose passate |

**Nessuna delle cinque chiede che `league` perda `season_id`.** Chiedono due
cose che oggi non esistono: un **filo** fra le annate, e un **filo più sottile**
fra le squadre. Tutto il resto — squadre che cambiano, annata vuota, rose
passate consultabili — funziona già, perché due annate sono due righe `league`.

---

## 3. La strada scelta, e le due scartate

### Scelta — «Serie di annate»: additiva

Due tabelle nuove, una colonna nuova, tre indici unici. `league` resta l'annata, con
la sua stagione, il suo budget, le sue squadre, il suo stato.

### Scartata — lo split completo (la Fase 9 della roadmap)

`league` perde `season_id` e diventa contenitore; nasce `league_season`;
`fanta_team` scende sotto la stagione. Scartata per tre ragioni misurate:

1. **La migrazione cancella dati in silenzio, ed è stato riprodotto.**
   Il migratore di Drizzle avvolge tutto in `BEGIN … COMMIT`, e dentro una
   transazione `PRAGMA foreign_keys = OFF` **è inerte**. Togliere una colonna
   con un `CHECK` obbliga SQLite a ricreare la tabella, cioè `DROP TABLE
   league` — che cascata su **sette** tabelle figlie. Provato: tre righe figlie
   diventano zero, il `COMMIT` riesce, uscita 0, nessuna eccezione.
2. **L'argomento «C prima di B» della roadmap non regge alla misura.** Diceva
   che la riparazione appenderebbe le sue tabelle alla lega di oggi. Ma la
   finestra di riparazione appartiene a **un'annata**, e nella strada scelta la
   riga `league` di oggi *è* l'annata.
3. **Lo split non risolve il primo ostacolo della Fase 10.**
   `idx_purchase_player` è `UNIQUE (league_id, player_id)`; nello split
   diventerebbe `UNIQUE (league_season_id, player_id)`, e svincolo più
   riacquisto avvengono **dentro la stessa annata**: violano l'uno come
   l'altro. `schema.ts:347-349` lo dice già — «*a soft delete would break this
   index*».

**Dove la strada scelta si romperebbe davvero:** il giorno in cui servisse una
regola che **attraversa** gli anni — un budget che dipende dall'annata
precedente, una classifica pluriennale, un premio di fedeltà. Niente di questo
è nella richiesta né nella Fase 10. Il giorno che servisse, lo split resta
possibile: questa strada aggiunge righe, non ne toglie.

### Scartata — rimandare e fare prima la Fase 10

Legittima, e l'utente l'ha vista. Ha scelto di fare prima la Fase 9 completa.
Oggi è l'8 settembre; la scadenza della Fase 10 è gennaio 2027.

---

## 4. Il modello dati

```sql
-- drizzle/0004_league_series.sql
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
ALTER TABLE `league` ADD `series_id` integer
  REFERENCES `league_series`(`id`) ON DELETE set null;
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_series_season` ON `league` (`series_id`,`season_id`);
--> statement-breakpoint
CREATE TABLE `team_lineage` (
  `team_id` integer PRIMARY KEY NOT NULL
    REFERENCES `fanta_team`(`id`) ON DELETE cascade,
  `carried_from_team_id` integer NOT NULL
    REFERENCES `fanta_team`(`id`) ON DELETE cascade,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_lineage_ancestor` ON `team_lineage` (`carried_from_team_id`);
```

Le definizioni Drizzle corrispondenti vanno in **`src/main/db/schema.ts`**: il
livello dati di questa casa è Drizzle, e senza di quelle nessun servizio legge
le tabelle nuove. Il `.sql` da solo non basta.

**Le cinque scelte dentro, e perché.**

- **`series_id` è nullable.** Non è pigrizia: è il modello. Una lega che vive un
  anno solo resta legittima, e le quattro esistenti non migrano — nessun
  `UPDATE` sui dati dell'utente.
- **Gli indici unici sono nudi, senza `WHERE … IS NOT NULL`.** In SQLite i
  `NULL` sono già distinti dentro un indice unico, quindi il `WHERE` sarebbe
  **inerte**: misurato, con l'indice nudo tre leghe fuori serie sulla stessa
  stagione passano e due annate della stessa lega no — che è esattamente il
  comportamento voluto. E non è solo inerte, è **dannoso**: un indice parziale
  non soddisfa una clausola `ON CONFLICT`, che questa repo usa. Misurato:
  `ON CONFLICT clause does not match any PRIMARY KEY or UNIQUE constraint`
  con il `WHERE`, accettato senza.
- **Il filo fra le squadre è una tabella, non una colonna su `fanta_team`.**
  È la correzione più importante di questa stesura. L'invariante 13 dice «in
  `closed` nessuna scrittura su `purchase`, `fanta_team`, `league_slot`», e
  l'utente ha chiesto che l'appaiamento si possa fare **anche ad asta finita**:
  una colonna su `fanta_team` avrebbe reso le due cose incompatibili, e
  l'avremmo scoperto scrivendo il servizio. Con una tabella sua, l'invariante
  resta vera **parola per parola** — la 13 nomina tre tabelle e il documento 1
  dice per esteso che «non ne sottintende altre», che è già il caso di `target`
  e `plan`. È lo stesso ragionamento che il §3 fa per la finestra di
  riparazione.
- **`team_id` è la chiave primaria di `team_lineage`**: una squadra ha al più
  **una** antenata. `idx_lineage_ancestor` dice il verso opposto: una squadra è
  antenata di al più **una** squadra.
- **`carried_from_team_id` può puntare a qualsiasi annata precedente**, non
  solo a quella immediatamente prima: il caso citato dall'utente — *una squadra
  si ritira e più tardi rientra* — si aggancia direttamente al suo ultimo anno.

**I separatori non sono estetica.** `migrate()` passa ogni pezzo a
`prepare().run()`, che su better-sqlite3 rifiuta una stringa con più di uno
statement: **misurato sotto l'ABI di Electron**, `The supplied SQL string
contains more than one statement`. Le migrazioni 0001, 0002 e 0003 hanno zero
separatori perché sono statement **singoli** — non sono un precedente. La 0004
è la prima scritta a mano con più di uno.

**E la voce di `_journal.json` va aggiunta con un `when` maggiore di
1788540919607**, o su ogni database esistente la 0004 viene saltata in
silenzio: è la trappola «Migrazioni già applicate» del `CLAUDE.md`, e il
confronto dei due elenchi al §1 mostra che qui combacia esatto.

**Cosa il database non può dire**, e che quindi sta nel servizio: che
l'antenata appartenga a un'annata *precedente della stessa lega*. SQLite non
ammette sottoquery in un `CHECK`.

**Verificato applicandola al database vero**: copiato
`~/.config/Fanta Help (dev)/fanta-help.db`, aperto con `foreign_keys = ON`,
contate 11 tabelle prima e dopo. **Zero righe perse, `foreign_key_check` vuoto,
`integrity_check: ok`.**

**Cosa non cambia:** nessuna delle 224 righe con `leagueId`. Nessuno dei
**sette** vincoli ancorati a `league_id`. `domain.ts`. L'invariante 7 — «il
giocatore di un acquisto appartiene alla stagione della lega» — resta vera
parola per parola, perché `league.season_id` resta dov'è.

**Cosa cambia e la prima stesura diceva di no:** `snapshot-io.ts`. Vedi §6.

---

## 5. Le invarianti nuove

Il documento 1 §5 ne conta 17. Queste sono la 18, la 19 e la 20.

18. Una lega ha **al più un'annata per stagione**. *(indice unico
    `idx_series_season`)*
19. L'antenata di una squadra appartiene a un'annata **precedente, della stessa
    lega**. Nulla nello schema può esprimerlo, quindi lo impone il servizio,
    dentro la transazione — **e va rivalidata anche da `series.detach` e
    `series.delete`**, che possono renderla falsa su righe già scritte
    staccando un'annata dalla lega a cui i fili puntavano.
20. Una squadra ha al più **una** antenata *(chiave primaria di
    `team_lineage`)* ed è antenata di al più **una** squadra *(indice
    `idx_lineage_ancestor`)*.

La 19 è l'unica delle tre che vive nel codice, ed è quindi l'unica che può
tacere. Il guardrail di casa la manderebbe in `domain.ts`, ma il suo termine di
paragone è una **riga del database** (a quale annata appartiene questa
squadra): la parte pura — «date due annate con la loro lega e la loro stagione,
questo aggancio è lecito?» — va in `domain.ts` e si prova con Vitest; la
lettura che la alimenta resta nel servizio e si prova con `/prova-servizio`,
**nei due versi**.

---

## 6. I gesti

**La Home raggruppa per lega.** Un'annata senza serie resta una riga singola,
identica a oggi.

**Ma non è vero che «nessuna schermata cambia».** Il selettore di lega della
barra laterale (`AppShell.tsx:113-117`) elenca le leghe per nome: due annate
della stessa lega comparirebbero come **due voci identiche**. Va reso come
«Fanta fotta · 2026-27», e questa riga è nel mandato della fase, non un
seguito.

**«Continua l'anno prossimo»**, da un'annata. Se la lega non ha ancora una
serie la crea al volo adottando l'annata corrente come prima; poi apre **il
wizard di oggi** con la lega già scelta.

> **La stagione preimpostata non è «la più recente installata».** Sarebbe
> l'errore più naturale e produrrebbe, nel caso normale, esattamente lo stato
> che l'invariante 18 vieta: finito il 2026-27 il listone 2027-28 non è ancora
> uscito, quindi la più recente installata è **la stessa** dell'annata che
> stai continuando. La regola è: **la stagione installata più recente che
> questa lega non ha ancora**; se non ce n'è nessuna, il gesto non apre il
> wizard e lo dice — «Il listone 2027-28 non è ancora installato: importalo
> prima». Una violazione d'indice diventa una frase.

**«Appaia le squadre»**, schermata separata e facoltativa. Le squadre
dell'annata corrente, e per ognuna un elenco delle squadre delle annate
precedenti fra cui scegliere l'antenata. Rifattibile — quindi servono anche i
gesti **inversi**: disfare un appaiamento, e togliere un'annata dalla lega.

**Una squadra che si ritira è un filo di lunghezza uno, non una squadra «non
appaiata».** È il caso che l'utente ha nominato per primo, e la differenza si
vede nei confronti: le sue annate passate restano nella tabella, con le colonne
degli anni in cui non c'era lasciate vuote. «Non appaiata» è un'altra cosa —
una squadra su cui nessuno ha ancora espresso un giudizio — e va disegnata
diversamente, o l'assenza di dati e l'assenza di lavoro si confondono.

**Cancellare conta, e deve contare bene.** Cancellando un'annata i fili che ne
partono e che vi arrivano spariscono (`ON DELETE cascade` sui due lati di
`team_lineage`): la conferma deve dirlo, e deve saper contare fino a uno e a
zero. È il caso in cui questa casa ha già sbagliato tre volte di fila.

### L'import di una sessione, che la prima stesura non vedeva

`importSnapshot` (`snapshot-io.ts:345`) **cancella la riga `league` e la
ricrea**, con un commento che lo dichiara: «La cascata porta via squadre,
acquisti, obiettivi, piani e snapshot». Con questa fase quella cascata si
porterebbe via anche il `series_id` dell'annata e **tutti i fili che puntano
alle sue squadre** — in silenzio, e l'export/import JSON è l'unico modo che
questo progetto ha di spostare una lega fra le due macchine.

Il rimedio, dentro la stessa transazione:

1. Prima della cancellazione, leggere il `series_id` della lega sostituita e i
   fili che toccano le sue squadre, **per `uuid`** — `fanta_team.uuid` è
   stabile ed è uno dei quattro campi che lo snapshot porta.
2. Dopo l'inserimento, riscrivere `series_id` e ripristinare i fili le cui due
   estremità esistono ancora.
3. Nominare per esteso, nell'anteprima dell'import, quanti fili l'operazione
   scioglie — perché l'import di questa casa «nomina per esteso cosa toglie».

**Il formato dello snapshot non cambia** e la sua impronta non si muove:
`snapshotLeague` e `snapshotTeam` restano quelli, e `contentHash` con loro.
Ricostruire una lega pluriennale **su un'altra macchina** resta fuori portata —
i fili puntano a squadre di annate che su quella macchina non ci sono — ed è
dichiarato al §12.

---

## 7. I quattro confronti

> **Il giunto.** Due confronti su quattro — il 2 e il 3 — risolvono un giocatore
> per `identity_key` **attraversando le stagioni**. La trappola del `CLAUDE.md`
> dice che ogni ricerca per chiave esterna deve filtrare *anche* per stagione:
> qui l'attraversamento **è** la funzionalità, ed è il primo posto dell'app in
> cui lo sia. Va scritto accanto al codice e nella trappola, o il prossimo
> lettore lo cancella credendo di aver trovato un difetto.
>
> **Il tetto, misurato:** del listone 2026-27, **414 giocatori su 555 (74,6%)**
> hanno lo stesso `identity_key` in una stagione precedente. È il massimo che i
> confronti 2 e 3 possono mostrare, non la loro copertura.
>
> **La copertura oggi è zero, ed è il fatto che conta.** I confronti 2 e 3
> vogliono un **acquisto** in un'annata precedente *della stessa lega*, e nel
> database di sviluppo non ne esiste nessuno: le quattro leghe stanno tutte su
> 2026-27. Una prima stesura di questa spec scriveva «29 acquisti su 34 hanno
> storico, quindi lo stato vuoto è il 15%»: quel 29 misurava la presenza in un
> **listone** precedente, cioè una domanda diversa. È la trappola di casa «un
> fatto misurato esteso di un passo». Il fissato per provare questi due
> confronti **non esiste e va costruito**.

| # | Confronto | Dove vive | Cosa riusa |
|---|---|---|---|
| 1 | **Spesa per reparto** — una riga per filo di squadra, una colonna per annata, P/D/C/A e totale | Vista nuova sulla lega | `snapshotReport` (`src/shared/snapshot.ts:261`): puro, in `shared`, due consumatori (`ReportView.tsx:165`, `workbook.ts:65`) e dodici asserzioni nei test. La matrice è una chiamata per annata |
| 2 | **Giocatori ricomprati** — giocatore, e per ogni annata chi l'ha preso e a quanto. Solo chi compare in ≥2 annate | Vista nuova sulla lega | Il giunto |
| 3 | **Prezzo storico** — «in questa lega: 2026-27 → 120 a Gambe Grosse» | Pannello d'asta **e** dettaglio giocatore | Il giunto, per un giocatore solo |
| 4 | **Rose di un'annata** | Già gratis: ogni annata chiusa si apre già | Solo il modo di arrivarci dalla Home |

**Il confronto 1 ha un limite che va deciso, non scoperto.** `snapshotReport`
parte da uno **snapshot**, non dal database: un'annata non ancora cristallizzata
non ne ha uno. O il confronto mostra solo le annate chiuse — e allora lo dice —
oppure serve una seconda strada che costruisca lo stesso contenuto dal database
per l'annata in corso (`buildContent` in `snapshot.ts:50`, oggi senza `export` e
con un chiamante solo). **La spec sceglie la prima**: il confronto elenca le
annate cristallizzate e nomina quella in corso come «ancora aperta». È il
significato più onesto — confrontare un'asta a metà con una finita è un
paragone che inganna — e costa meno.

Il 3 è il più piccolo dei quattro e il più utile, perché è l'unico che parla
**mentre** si sta facendo l'asta. Il 4 è elencato per non farlo costruire due
volte.

---

## 8. Le parole

**Il contenitore è la «lega», il figlio è l'«annata».** «Fanta fotta» è una
lega; dentro ci sono le annate 2026-27 e 2027-28.

Due vincoli che hanno deciso la scelta:

- **«stagione» è già presa.** In quest'app significa il listone (`season`,
  `2026-27`).
- **«serie» confligge con «Serie A»**, che quest'app nomina di continuo. Resta
  come nome di tabella (`league_series`, in inglese come vuole la convenzione)
  e non compare mai a schermo.

**L'inventario, contato aprendo i file e non con un `grep`: 28 stringhe rese
all'utente, su 10 file.** `errors.ts` (7) · `AppShell.tsx` (5) · `Wizard.tsx`
(5) · `Home.tsx` (3) · `ReportView.tsx` (2) · `glossary.ts` (2) ·
`LeagueView.tsx` (1, «Cancella la lega», che è proprio il gesto del §6) ·
`ImportSession.tsx` (1) · `PlansView.tsx` (1) · `snapshot-io.ts` (1, il nome di
file di ripiego, che si vede nel dialogo di salvataggio).

**Nove di queste ventotto sono testo JSX**, cioè non stanno fra virgolette:
`<h1>Leghe</h1>`, «Crea una lega per preparare l'asta.», «Cancella la lega».
Nessun `grep` che cerchi apici le trova, ed è il motivo per cui i primi tre
conteggi tentati su questo punto — 26, 28, 15 — erano tutti e tre sbagliati in
modi diversi. **Chi rifà l'inventario lo rifà aprendo.** Da escludere: i
percorsi di rotta `/lega/:id` (sette in `App.tsx`, che l'utente non legge), i
commenti in inglese, e il segnaposto «Lega degli amici» di `Wizard.tsx:157`,
che è un nome d'esempio e non la parola.

Il nome della tabella resta `league` e in codice l'annata continua a chiamarsi
così: rinominare 224 righe per un sinonimo sarebbe il costo dello split senza il
suo guadagno. **La divergenza fra il nome in codice e la parola a schermo va
scritta in un commento sopra la tabella**, o il prossimo lettore la prende per
una svista.

---

## 9. I canali IPC

Otto nuovi sui **52** di oggi, e vengono in coppie, perché il §6 promette che
tutto è rifattibile:

| Canale | Inverso |
|---|---|
| `series.create` | `series.delete` |
| `series.attach` (mette un'annata in una lega) | `series.detach` |
| `series.rename` | — |
| `series.list` | — |
| `team.pair` | `team.unpair` |

Più i canali di lettura dei confronti, che il piano dimensionerà.
`series.delete` e `series.detach` non sono gesti innocui: entrambi possono
lasciare in piedi fili fra annate che non appartengono più alla stessa lega,
cioè rendere **falsa a posteriori** l'invariante 19. O li sciolgono nella stessa
transazione, o rifiutano; la spec sceglie **scioglierli, contandoli nella
conferma**.

Vanno aggiunti in `contracts.ts`, in `handlers.ts`, e nel documento 3 in **due
punti distinti**: l'elenco (`docs/03-architettura.md:285-287`) e **il conteggio
di testa alla riga 275**, che oggi dice «52» ed è corretto. Il conteggio nuovo
si ottiene **contando l'insieme dopo l'aggiunta**, non sommando a mano — due
errori opposti si annullano, e un conteggio riconciliato su un elenco rotto è
già successo in questa repo.

`coverage.test.ts` confronta i contratti con gli handler registrati: gli otto
canali vanno registrati o la prova cade. La sua fragilità vera però è la
**catena di import** — un servizio nuovo che importasse `electron` la
ucciderebbe con un errore che parla d'altro. I servizi nuovi non importano
`electron`.

---

## 10. Le trappole di questa fase

1. **La mina della migrazione**, §3. Non si arma su questa strada perché
   `ALTER TABLE ADD COLUMN` e `CREATE TABLE` non ricreano niente — ma il primo
   che aggiungesse un `CHECK` a `league` la riarmerebbe.
2. **`prepare()` rifiuta il multi-statement**, §4. È il difetto che una prima
   stesura di questa spec conteneva e che nessuna delle sue verifiche avrebbe
   preso, perché tutte applicavano il DDL con `exec()`, che il multi-statement
   lo accetta. Vedi §11.
3. **Il `when` del `_journal.json`**, §4. Trappola «Migrazioni già applicate».
4. **`drizzle/meta/` non ha `0003_snapshot.json`**, perché la 0003 è scritta a
   mano — ma la 0003 è **un solo `UPDATE` e non tocca lo schema**, quindi oggi
   `generate` non ha niente da riemettere e a runtime il buco è irrilevante
   (`migrate.ts` legge `_journal.json`, non gli snapshot). Il rischio si arma
   **dopo** la 0004: se anche lei resta senza snapshot, la prima migrazione
   generata dopo di lei ripartirà dallo schema del 0002 e riemetterà le tabelle
   di questa fase.
5. **Gli indici unici non sono provabili da Vitest.** I test girano su Node e
   non toccano il database. Si provano con `/prova-servizio`, **nei due versi**.
6. **Il fissato di sviluppo è cieco esattamente dove serve**, e il §7 lo
   quantifica: **zero** acquisti in un'annata precedente. Nessun dato attuale
   distingue una lega pluriennale da una annuale. Ogni prova va costruita
   apposta, su una **copia** di `userData` messa in `<dir> (dev)` — gli stati
   vanno solo avanti, e aprire un'asta per guardarla brucia la lega.
7. **`TeamRows.tsx` serve già due montaggi** (wizard in memoria, vista Lega via
   IPC). L'appaiamento sarebbe il terzo, e un componente riusato porta con sé le
   sue **regole**: `locked`/`frozen` da `league.status`, e `team.create` /
   `team.reorder` che passano `leagueId`. L'appaiamento non è modifica di
   squadre e vuole un componente suo — tanto più che deve funzionare **a lega
   chiusa**, dove `frozen` è vero.
8. **Quattro posti scelgono una stagione predefinita, e uno sceglie il
   contrario degli altri tre**: `Wizard.tsx:76`, `PlayersView.tsx:237` e
   `ImportFlow.tsx:76` prendono `at(-1)`; `Reference.tsx:168` prende `[0]`,
   cioè la **più vecchia**. `dataset.list` ordina crescente e il suo commento
   dice «*callers take the last one as the most recent*». Con quattro stagioni
   installate e le sigle di club presenti **solo** sul 2026-27 (20 su 20, zero
   nelle altre tre), la sezione «Squadre» del pannello `?` **oggi è vuota** — e
   sopra c'è un docblock che dichiara di usare «*the same fallback the players
   view applies*», che è falso. È un difetto vivo, va chiuso prima, e la Fase 9
   non deve aggiungere una quinta fonte. *(Il `seasons[0]` di
   `PlayerDetail.tsx:417` non è un selettore: è la didascalia di un grafico.)*
9. **La copy che dice «lega» dove intenderà «annata»**, §8.

---

## 11. Come si verifica

- **La migrazione, dalla porta giusta.** Non basta applicare il DDL con
  `exec()`: è il «doppione più gentile della cosa che imita». Va eseguita
  attraverso `runMigrations()` — o almeno passando ogni statement a
  `prepare().run()` sotto l'ABI di Electron — perché è l'unico verso in cui il
  difetto dei separatori si manifesta. Poi: righe di 11 tabelle prima e dopo,
  `foreign_key_check`, `integrity_check`.
- **Il `when`**: applicare la 0004 a una copia di un database **che ha già le
  altre tre**, e verificare che la riga nuova compaia in `__drizzle_migrations`.
  Su un database vuoto passerebbe comunque.
- **L'invariante 19**: la metà pura con Vitest, la metà che legge con
  `/prova-servizio`, nei due versi — e **anche dopo** `series.detach` e
  `series.delete`.
- **Gli indici 18 e 20**: `/prova-servizio`, provando l'inserimento che deve
  fallire e leggendo che il servizio lo converta nel **proprio** rifiuto; un
  `UNIQUE constraint failed` che sfugge arriva al renderer come `UNKNOWN`.
- **L'import di una sessione**: il giro completo su una lega dentro una lega
  pluriennale, con fili in entrata e in uscita, verificando che `series_id` e i
  fili sopravvivano — e che quelli che non possono sopravvivere siano contati
  nell'anteprima.
- **I confronti**: su un fissato costruito apposta, perché quello di sviluppo
  ha zero annate multiple.
- **La copy**: `revisore-copy`, e il ramo singolare provato a uno e a zero.
- **I canali**: insiemi confrontati nei due versi, non conteggi.
- **A fine fase**: pacchetto e prova.

---

## 12. Cosa non entra

- Lo split di `league` in contenitore più stagione. Resta possibile.
- Regole che attraversano gli anni (budget ereditato, classifica pluriennale).
- L'ereditarietà delle squadre all'apertura dell'annata: l'utente ha scelto
  «solo il contenitore».
- L'appaiamento automatico per nome: l'utente ha scelto il legame esplicito.
- **Ricostruire una lega pluriennale su un'altra macchina** via export/import:
  i fili puntano a squadre di annate che là non esistono. Si sposta un'annata
  per volta, e la lega si ricompone a mano.
- Il confronto sulle annate **non ancora cristallizzate**, §7.
- La Fase 10. Comincia dopo, e si appende all'annata.

---

## 13. Documenti da aggiornare

| Documento | Cosa |
|---|---|
| `docs/01` §3 | `league_series`, `team_lineage`, `league.series_id` |
| `docs/01` §5 | Le invarianti 18, 19, 20 |
| `docs/02` | La Home raggruppata, il selettore con l'annata, l'appaiamento, le due viste di confronto, e la tabella degli stati vuoti |
| `docs/03` | I canali: l'elenco a 285-287 **e** il conteggio alla 275 |
| `docs/05` Fase 9 | **Riscritta**: era lo split, ora è questa strada, con la ragione |
| `CLAUDE.md` | La trappola dell'`identity_key`: **quattro** stagioni, non una. La riga nuova sull'attraversamento voluto. E il multi-statement in una migrazione scritta a mano |
| `snapshot-io.ts:216` | Stesso commento scaduto |

---

## 14. Il prossimo passo

Il piano d'implementazione, con la skill `writing-plans`. L'ordine che la spec
suggerisce: prima la pulizia che rende affidabile il resto — le due note
scadute e il difetto di `Reference.tsx` — poi la migrazione e il servizio, poi
`snapshot-io`, poi i gesti, poi i quattro confronti, poi la copy.
