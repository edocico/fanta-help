# Fase 10 — L'asta di riparazione di gennaio

*Progettata l'8 settembre 2026. Lavoro **B** dei tre in cui fu scomposta la
richiesta del 5 settembre. È l'unica parte del progetto con una scadenza vera:
**gennaio 2027**.*

---

## 0. La richiesta

Le quattro regole, come l'utente le ha specificate il 5 settembre 2026 e come la
roadmap le riporta al §Fase 10:

1. Prima di ogni riparazione ogni squadra può **svincolare** giocatori.
2. Lo svincolo rimborsa **tutti o metà** dei crediti pagati all'asta iniziale —
   è una regola di lega, decisa **prima** della riparazione.
3. La percentuale dev'essere **impostabile diversa** per chi è svincolato ma
   ancora in Serie A rispetto a chi non c'è più (venduto all'estero).
4. I giocatori svincolati ancora in campionato possono essere **ricomprati da
   altre squadre**, con un prezzo minimo a scelta fra tre: almeno 1 credito come
   tutti, almeno metà della cifra pagata inizialmente, oppure la cifra intera.

**Il quinto requisito è emerso l'8 settembre**, rispondendo alla prima domanda di
questa progettazione, e non era scritto da nessuna parte: nell'asta di
riparazione sono in gioco **tre** popolazioni, non una.

- (a) i giocatori appena svincolati dalle squadre;
- (b) quelli rimasti liberi dopo l'asta di agosto e ancora in Serie A a gennaio;
- (c) **i nuovi arrivi in Serie A**, cioè chi nel listone di gennaio c'è e in
  quello di agosto non c'era.

Il punto (c) è quello che obbliga a reimportare il listone dentro la stessa
stagione, ed è il perno dell'ordine dei gesti del §6.

---

## 1. Cosa esiste oggi, misurato

Tutti i numeri di questa sezione sono misurati **sul ramo `fase9-lega-multi-annata`**,
non su `main`, perché è il terreno su cui questa fase si costruirà. Dove i due
rami rispondono diverso, lo dico.

**I soldi non esistono come dato.** Non c'è nessuna colonna di crediti:
`rosterState` (`src/main/services/auction.ts:66-100`) calcola
`credits = budget - spent` alla riga 99, dove `budget` è **una sola colonna
sulla lega** (`schema.ts:271`, default 500) e `fanta_team` non ha nessuna
colonna di denaro. Le sole colonne monetarie del database sono `league.budget`,
`league.min_bid`, `purchase.price`, `plan_item.est_price` e `target.max_price` — piu'
le quotazioni `player.qt_*` e `player.fvm_*`, che sono il prezzo del listone e non
i crediti di nessuno. Elenco verificato nel verso dell'insieme:
`grep -nEi 'price|budget|credit|quot|fvm|bid' src/main/db/schema.ts` sul ramo.

**E il conto dei crediti è toccato in sei punti indipendenti**, non in uno — ma
sono di natura mista, e dirli tutti «sottrazioni» sarebbe un numero giusto per la
domanda sbagliata. **Tre scrivono la sottrazione** (`auction.ts:99`,
`auction.ts:153`, `domain.ts:1275`), **uno la scrive a rate** (`snapshot.ts:271`
parte da `budget` e `:285` scala un acquisto per volta), e **due ne consumano il
risultato senza sottrarre** (`comparison.ts:231`, che è un'addizione, e
`readSeriesPurchases` in `price-history.ts:81-104`, che è una `select`). Il
conteggio è cresciuto tre volte durante la progettazione: il §7 della spec di A
ne dichiarava uno, la prima ricognizione tre, i giudici sei. Sono elencati uno
per uno al §7.

**Un giocatore appartiene a una squadra sola, per sempre.**
`uniqueIndex('idx_purchase_player').on(t.leagueId, t.playerId)` (in `schema.ts`,
DDL `drizzle/0000_initial_schema.sql:216`), con sopra la ragione scritta: *«Undo
deletes the row for real. A soft delete would break this index and the cancelled
player could never be bought again.»* La stessa invariante è difesa **una seconda
volta nel servizio** (`auction.ts:427-441`, `PLAYER_ALREADY_OWNED`), perché da
dentro una transazione l'errore dell'indice arriverebbe al renderer come
`UNKNOWN`.

**La porta era già aperta, e nessuno lo sapeva.** Si era dato per certo che una
seconda asta avesse bisogno di uno stato nuovo, perché «gli stati vanno solo
avanti». È falso: `snapshot.reopen` (`snapshot.ts:306-330`) porta
`closed → review`, il bottone «Riapri per modifiche» è già a schermo a `ReportView.tsx:406`, e la
chiamata è a `:207`, e in
`review` le scritture su `purchase` sono **già ammesse** — `assign`,
`purchase.update` e `purchase.delete` passano da `editablePhase`
(`auction.ts:310-314`), che accetta `auction` e `review`. Solo `undo` e `setTurn`
passano da `requireOpenAuction`. Il ciclo `closed → riapri → scrivi →
ricristallizza → closed` funziona **oggi**, senza migrazioni.

**Ma le invarianti strutturali restano bloccanti anche in `review`** — la 1, la
6 e la 7, per docblock a `auction.ts:639-643`. Quindi lo svincolo **deve
precedere** il riacquisto in ogni caso: il problema non è la severità, è
l'ordine delle due scritture.

**Un commento del confine dice il falso.** `handlers.ts:168` e
`contracts.ts:58-59` affermano entrambi che un giocatore uscito dal listone
«nobody can buy one». Misurato sul database di sviluppo: Paleari è stato marcato
`delisted_at` il 2026-09-05 alle 21:18Z e **comprato il giorno dopo alle
12:59Z**. `assign` non filtra `delistedAt` da nessuna parte (`auction.ts:419-425`),
e `selectable` in `AssignPanel.tsx:144` guarda solo `owners`. Il divieto che
la regola 3 presuppone **non esiste** e va scritto da zero — e chi progettasse
leggendo `contracts.ts`, che è il documento del confine, concluderebbe il
contrario.

**`delisted_at` non regge come memoria.** È un `integer` nullable senza default,
check, indice né campo «perché» (`schema.ts:117`, commento `// gone from a later
listone`), e torna a `null` **da solo** quando il giocatore ricompare in un listone
importato dopo: `delistedAt: null` sta dentro l'oggetto `columns` che è **insieme i
valori da inserire e il `set` dell'`onConflictDoUpdate`**, in **due** file —
`columns` in `importListone` e in `writeSeason`. Un reimport che non lo contiene lo
lascia marcato con la data di prima, perché il ciclo che marca chi esce salta chi è
già marcato. E non è un precedente da riusare in un punto solo:
decide in cinque punti su tre strati (`handlers.ts:174`, `delisted.ts:26/45`,
`dataset-import.ts:694`, `domain.ts:1486/1491`) più `PlansView.tsx:551` nel
renderer.

**Il caso della popolazione (c) esiste gia' nel database di sviluppo, e nessuno
lo sapeva.** Misurato l'8 settembre 2026 su una copia dei tre file
(`.db`, `-wal`, `-shm`) di `~/.config/Fanta Help (dev)`: la stagione `2026-27` ha
**555 righe `player`, di cui 24 con `delisted_at`**, cioe' 531 vive. Non e' un
listone: sono **due listoni della stessa stagione importati uno sopra l'altro**,
com'e' successo il 5 settembre quando l'utente ha scelto la propria cartella
invece dell'uscita della pipeline. I due conti tornano esatti con la misura di
allora (`docs/04` §6): 524 e 531 giocatori con **500 Id in comune**, quindi
`524 + 531 - 500 = 555` righe e `524 - 500 = 24` delistati. Sono due misure
indipendenti che concordano.

Conseguenza pratica, e va detta con precisione perché la prima stesura la diceva
nel verso comodo: **è seminata la metà delle partenze, non quella degli arrivi.**
I 24 delistati sopravvivono perché hanno una colonna che li ricorda. I 31 arrivi
no — `player` non ha nessuna data d'ingresso (letta per intero: nessun
`created_at`, nessun `imported_at`), e la `0005` riempie `arrived_at` a `0` su
tutte e 2186 le righe del database, quindi **subito dopo la migrazione «nuovo a
gennaio» è l'insieme vuoto**. Il fissato del §13 li ricrea reimportando il
secondo listone 2026-27 **dopo** la `0005`, che è lo stesso gesto con cui quella
colonna si prova.

**L'invariante 17 non blocca una lega chiusa, ma filtra per stagione e non per
lega.** Le due metà di questo fatto tirano in direzioni opposte, e la prima
stesura di questa spec aveva scritto solo quella comoda.

La metà buona: `frozenBy` (`dataset-import.ts:146-159`) filtra
`inArray(league.status, ['auction','review'])`, e il commento sopra lo scrive per
esteso — *«Per season, and without `closed`»*. Una lega chiusa a settembre
**importa** il listone di gennaio, e l'invariante non va allargata.

La metà scomoda: la `where` è `and(eq(league.seasonId, seasonId),
inArray(league.status, …))` — **nessun `league.id`, nessun parametro di lega**.
Basta **un'altra annata della stessa stagione** in `auction` o in `review` per
rifiutare l'import a tutte, nominando per giunta una lega che non c'entra. Sul
database di sviluppo succede **già**: le quattro leghe stanno tutte sulla
2026-27, e «Prova del giro» è in `auction`, quindi il gesto 1 di questa fase
risponde oggi `DATASET_LOCKED`. Le tre strade d'import la usano tutte
(`dataset-import.ts:164/576/635`, `folder-import.ts:323/397/449`,
`listone-import.ts:183/244/271`).

Ne segue l'ordine che il §6 impone, e la ragione per cui è un ordine e non una
preferenza: **il listone di gennaio si importa una volta sola, prima di aprire
qualunque finestra**, perché `repair.open` porta la prima annata in `review` e da
lì l'import è chiuso per tutte le altre della stessa stagione.

**Il ruolo di slot è già congelato.** `purchase.slot_role` è una colonna
sull'acquisto, copiata dal giocatore al momento dell'assegnazione — «invariant 6
made impossible to break», `auction.ts:402` — e `rosterState` conta da lì. Quindi
reimportare a gennaio, che riscrive `player.role_classic`, **non corrompe i conti
per reparto**. È anche il precedente di casa da citare per il modello del §4: un
fatto che il futuro può cambiare va *copiato* nella riga che lo usa, non riletto
dalla sorgente.

**Lo snapshot congela venti campi** (`src/shared/snapshot.ts:39-85`),
`SNAPSHOT_FORMAT_VERSION = 1` (`:122`). `canonicalize` (`:182-190`)
**ricostruisce a mano tre chiavi**, quindi un campo aggiunto all'oggetto e non
all'elenco è invisibile all'impronta. `contentHash` (`main/services/snapshot.ts:135`)
ha **una sola chiamata in produzione**, a `:239` dentro `crystallise`: l'import
copia l'impronta dal file, l'export riscrive il blob, il renderer la stampa, e
nessuno la ricontrolla mai. E `snapshotFile` è un `.extend()` **senza
`.strict()`** (`shared/snapshot.ts:88`), quindi un'app vecchia che leggesse un
file nuovo ne butterebbe via le chiavi che non conosce **in silenzio**.

**Un rifiuto di merito non passa da `raise`.** `EXCEEDS_MAX_BID` non è mai
sollevato in produzione: nasce come `Violation` (`shared/domain.ts`, unione
discriminata a quattro varianti) e diventa frase in `errors.ts:407`. Il docblock
sopra l'unione spiega perché è discriminata e non un `Record<string, number>`, e
`ViolationCode` — che è `Violation['code']` — oggi ha **zero consumatori**.

---

## 2. Le undici risposte che hanno deciso la forma

Tutte dell'utente, l'8 settembre 2026, in tre giri di domande.

| # | Domanda | Risposta |
|---|---|---|
| 1 | Quanto è «asta» la riparazione? | **Prima svincoli in blocco, poi asta vera** — e in asta ci sono le tre popolazioni del §0 |
| 2 | Quante riparazioni per annata? | **Una sola, a gennaio** |
| 3 | Chi dichiara «non c’è più in Serie A»? | **Il listone propone, l'utente conferma**, e la ragione confermata si congela |
| 4 | Come si arrotonda «metà»? | **Al più vicino**: metà di 47 è 24, di 45 è 23 |
| 5 | Chi svincola può ricomprarsi lo stesso giocatore? | **Sì, ma paga la cifra intera**; chiunque altro paga il minimo della finestra |
| 6 | Quali valori prendono le due percentuali? | **Solo tutto o metà**, due impostazioni indipendenti |
| 7 | Gli svincoli si chiudono prima dell'asta? | **Sì, con un passo esplicito** |
| 8 | Che ne è del resoconto ufficiale? | **Due versioni cristallizzate**, e quella di gennaio **distingue i crediti recuperati** |
| 9 | Si correggono gli acquisti di settembre durante la finestra? | **No**: la correzione aspetta la fine della riparazione |
| 10 | Su quali file sale `formatVersion`? | **Su tutti quelli prodotti da qui in avanti** |
| 11 | `Ctrl/Cmd+Z` durante l'asta di riparazione? | **Sì, ma solo sugli acquisti nati nella finestra** |

**La 9 e la 5 sono legate, ed è il perno del modello.** Se `purchase.delete`
restasse aperto dentro la finestra, restituirebbe il 100% dei crediti senza
lasciare traccia: due clic per aggirare la politica «metà» che la 6 stabilisce,
e `bidBounds` non troverebbe nessuno svincolo, quindi il pavimento della 5
tornerebbe a 1. La 9 chiude quella porta **dentro** la finestra. Fuori resta
aperta, e il §14 dice perché non provo a fingere il contrario.

---

## 3. La strada scelta, e le due scartate

### Scelta — «La finestra vive dentro la revisione»

Nasce una riga figlia `repair_window` legata all'annata, con **tre fasi sue** —
`release` → `bidding` → `done` — e una tabella `player_release` che congela ogni
svincolo. `league.status` conserva i suoi cinque valori e il suo CHECK: la
finestra vive dentro `review`, che è già scrivibile. La migrazione `0005` è
**additiva**: zero `ALTER` distruttivi, zero ricostruzioni di tabella.

Ha vinto un confronto fra tre proposte indipendenti, ognuna pesata da tre giudici
avversari — correttezza delle invarianti, costo della migrazione, aderenza alle
convenzioni. Punteggi: **5,7/10 con 3 difetti fatali**, contro 4,7 con 5 e 4,0
con 11.

### Scartata — un sesto stato di `league`

Non per gusto: **misurato**. La migrazione che `drizzle-kit` genera per allargare
il CHECK di `league_status` fa `DROP TABLE league` dentro una transazione dove
`PRAGMA foreign_keys = OFF` è un no-op, svuota sette tabelle in cascata e stampa
`migrate: ok`, uscita 0. È la stessa trappola che aveva già fatto scartare lo
split della Fase 9, ritrovata su un'altra colonna. E un sesto stato nascerebbe
**non congelato**, perché `frozen(status)` è solo `status === 'closed'`: rinominare
squadre e cancellare la lega tornerebbero legali senza che nessuno l'abbia deciso.

### Scartata — il libro mastro `credit_entry`

Una tabella di movimenti append-only, con i crediti come somma di righe invece
che come sottrazione. È la proposta con la diagnosi più giusta e il maggior
numero di difetti fatali: undici. Due bastano. La riconciliazione che avrebbe
dovuto proteggerla è **falsa al primo svincolo** — misurata, `ledger −47` contro
`purchases 0`, quindi nessuno svincolo sarebbe scrivibile — e un
`UNIQUE (league_id, sequence)` sopra una `purchase.sequence` che questa repo
lascia **deliberatamente non unica** collide al primo `Ctrl+Z`.

**Ma la sua diagnosi resta vera e va scritta nel documento 1**: `purchase.update`
muta in luogo e `purchase.delete` cancella, quindi la somma sui prezzi non è mai
stata una storia. La cura è rendere `purchase` immutabile, non affiancargli un
secondo libro — e non è lavoro di questa fase.

---

## 4. Il modello dati

`drizzle/0005_repair_window.sql`, **otto** statement. Stile della `0004` della
Fase 9: tabulazioni,
`--> statement-breakpoint` fra gli statement.

**Attenzione a una cosa che la `0004` fa e che qui non si ripete.**
`team_lineage` usa `team_id integer PRIMARY KEY NOT NULL`, e in SQLite un
`INTEGER PRIMARY KEY` è un alias del rowid: il `NOT NULL` non si applica, la
colonna omessa viene auto-assegnata, e la chiave esterna non salva perché il
rowid inventato è quasi sempre un id che esiste. Qui la finestra usa un `id`
autoincrementale **più** un `league_id NOT NULL` con indice unico.

```sql
CREATE TABLE `repair_window` (
	`id` integer PRIMARY KEY NOT NULL,
	`uuid` text NOT NULL,
	`league_id` integer NOT NULL,
	`phase` text DEFAULT 'release' NOT NULL,
	`opened_from` text NOT NULL,
	`base_version` integer NOT NULL,
	`base_sequence` integer NOT NULL,
	`min_bid` integer NOT NULL,
	`refund_still_in_serie_a` text NOT NULL,
	`refund_gone_from_serie_a` text NOT NULL,
	`opened_at` integer NOT NULL,
	`releases_closed_at` integer,
	`closed_at` integer,
	FOREIGN KEY (`league_id`) REFERENCES `league`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "repair_window_phase" CHECK("repair_window"."phase" in ('release','bidding','done')),
	CONSTRAINT "repair_window_opened_from" CHECK("repair_window"."opened_from" in ('closed','review')),
	CONSTRAINT "repair_window_min_bid" CHECK("repair_window"."min_bid" >= 1),
	CONSTRAINT "repair_window_refund_still" CHECK("repair_window"."refund_still_in_serie_a" in ('all','half')),
	CONSTRAINT "repair_window_refund_gone" CHECK("repair_window"."refund_gone_from_serie_a" in ('all','half')),
	CONSTRAINT "repair_window_phase_times" CHECK(
		("repair_window"."phase" = 'release' and "repair_window"."releases_closed_at" is null and "repair_window"."closed_at" is null)
		or ("repair_window"."phase" = 'bidding' and "repair_window"."releases_closed_at" is not null and "repair_window"."closed_at" is null)
		or ("repair_window"."phase" = 'done' and "repair_window"."releases_closed_at" is not null and "repair_window"."closed_at" is not null)
	)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `repair_window_uuid_unique` ON `repair_window` (`uuid`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_repair_league` ON `repair_window` (`league_id`);
--> statement-breakpoint
CREATE TABLE `player_release` (
	`id` integer PRIMARY KEY NOT NULL,
	`uuid` text NOT NULL,
	`window_id` integer NOT NULL,
	`fanta_team_id` integer NOT NULL,
	`player_id` integer NOT NULL,
	`purchase_uuid` text NOT NULL,
	`price_paid` integer NOT NULL,
	`refund` integer NOT NULL,
	`slot_role` text NOT NULL,
	`reason` text NOT NULL,
	`sequence` integer NOT NULL,
	`bought_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`window_id`) REFERENCES `repair_window`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`fanta_team_id`) REFERENCES `fanta_team`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`player_id`) REFERENCES `player`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "player_release_reason" CHECK("player_release"."reason" in ('still_in_serie_a','gone_from_serie_a')),
	CONSTRAINT "player_release_slot_role" CHECK("player_release"."slot_role" in ('P','D','C','A')),
	CONSTRAINT "player_release_price_paid" CHECK("player_release"."price_paid" >= 0),
	CONSTRAINT "player_release_refund" CHECK("player_release"."refund" >= 0 and "player_release"."refund" <= "player_release"."price_paid")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `player_release_uuid_unique` ON `player_release` (`uuid`);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_release_player` ON `player_release` (`window_id`,`player_id`);
--> statement-breakpoint
CREATE INDEX `idx_release_team` ON `player_release` (`fanta_team_id`);
--> statement-breakpoint
ALTER TABLE `player` ADD `arrived_at` integer DEFAULT 0 NOT NULL;
```

### Perché `repair_window` è fatta così

**`phase`** è il confine della risposta 7 come colonna della finestra, non come
sesto valore di `league.status`. `repair_window_phase_times` è il pezzo di
macchina a stati che SQLite sa fare da solo: è l'unico CHECK **di questa tabella**
che lega più colonne della stessa riga, e con `player_release_refund` sono i primi
due dello schema — prima della `0005` ogni CHECK esistente ne guardava una sola.
Il divieto di tornare indietro sta nel servizio, perché un CHECK non vede la riga
di prima — ed è **immediato, non differibile**, quindi fase e timbro devono
viaggiare nello stesso `UPDATE` e non in due.

**`opened_from`** esiste per l'annullamento. La finestra si apre da `closed` o da
`review`, e annullarla mentre non ha prodotto niente deve rimettere **esattamente**
il `league.status` da cui era stata aperta, e non uno stato plausibile. Sugli acquisti il ritorno è esatto e non approssimato: in fase
`release` li scrivono solo gli svincoli e il loro annulla (le altre scritture le
rifiuta l'invariante 25, e l'import di una sessione non scrive dentro l'annata: la
sostituisce, finestra compresa), quindi con zero svincoli rimasti le rose sono identiche
all'istante dell'apertura in tutto ciò che la fotografia legge. Il resto
dell'annata no: nome, allenatore, colore e «questa è la mia» delle squadre, nome
e `instance_role` della lega si rifiutano solo a lega `closed`, e l'annullamento
non li rimette.

**`min_bid` non è `league.min_bid`.** L'invariante 16 congela quello da `auction`
in poi, e cambiarlo renderebbe illegali gli acquisti di agosto; e viaggia dentro
lo snapshot, quindi due fotografie della stessa annata con minimi diversi non
sarebbero nemmeno rappresentabili.

**`base_version`** dice su quale versione cristallizzata la riparazione si
appoggia. Serve al resoconto per dire «la 2 nasce dalla 1» e all'import — e
proprio per l'import **dev'essere anche nello snapshot** (§9): la colonna è
`NOT NULL`, e senza il campo nel file `importSnapshot` non ha da dove prenderla.
Provato eseguendo su un database di scorta: l'insert senza `base_version`
risponde `NOT NULL constraint failed: repair_window.base_version`. È contenuto e
non metadato — non è un orario e non dipende dalla macchina — quindi non tocca la
ragione per cui `closedAt` è tagliato.

**`base_sequence`**, gemella della precedente, tiene la `sequence` massima
dell'annata al momento dell'apertura. Serve all'invariante 35: `auction.undo` in
riparazione deve poter distinguere un acquisto di gennaio da uno di settembre, e
lo fa sulla sequenza e non sul tempo.

### Perché `player_release` è fatta così

**`purchase_uuid`, `sequence` e `bought_at` sono congelati** perché
l'annullamento di uno svincolo dev'essere l'**inverso esatto** dell'acquisto che
ha cancellato. Senza l'uuid, l'acquisto rimesso avrebbe un'identità nuova e non
combacerebbe più con la versione 1 dello snapshot.

**`slot_role` congelato e non dedotto**: l'upsert del listone riscrive
`player.role_classic`, quindi uno svincolo riletto a marzo direbbe che si è
liberato uno slot diverso da quello che si è liberato.

**`reason` è la risposta 3.** `player.delisted_at` si azzera appena il giocatore
torna in un listone — misurato coi servizi sul fissato della riparazione: il
listone di gennaio riporta a `null` i ventiquattro delistati che contiene di nuovo,
mentre un reimport identico non ne rimette nessuno. A cancellare la memoria non è
il reimport in sé, è il ritorno. La ragione confermata dall'utente vive qui e non
si rilegge mai.

**`refund <= price_paid`** è il divieto di inventare crediti. È una rete, non la
regola: la regola è `refundOf`, e un rifiuto che passasse da qui arriverebbe al
renderer come `UNKNOWN`.

### `player.arrived_at`, e la trappola che porta con sé

Serve per la popolazione (c): «nuovo a gennaio» è `arrived_at` maggiore del
minimo della stagione. Le righe esistenti vengono riempite a `0` dalla
migrazione, quindi chi arriva col listone di gennaio ha un valore più alto e si
riconosce.

**`arrivedAt` non può stare nell'oggetto `columns` dei due import, e non può
nemmeno starne fuori del tutto.** Sono due errori opposti, e la prima stesura di
questa spec prescriveva il secondo credendo di aver evitato il primo.

*Il primo errore.* `columns` è **insieme** i valori da inserire e il `set`
dell'`onConflictDoUpdate`, tanto in `listone-import.ts` quanto in `writeSeason`
(`dataset-import.ts`). Metterci dentro `arrivedAt` riscriverebbe la data
d'arrivo di ogni riga che il listone in arrivo porta — 531 o 524 a seconda
della cartella (§1) — e con i due reimport di cartelle diverse del §13
arriverebbe a **tutte e 555** le righe della 2026-27, e «chi è nuovo a
gennaio» diventerebbe «tutti». È lo stesso meccanismo per cui
`delisted_at` si azzera, letto dal lato opposto.

*Il secondo.* Tenerlo nei soli `values` lascia fuori i **rientrati**. In
`listoneDiff` (`domain.ts:1480-1498`) un `restored` è per definizione una riga
che **esiste già** — `if (was === undefined) added += 1; else { …; if
(was.delistedAt !== null) restored += 1 }` — quindi prende il ramo del
`DO UPDATE`, conserva lo `0` della migrazione, e non risulta mai «nuovo». Ma il
§6 gesto 1 li vuole dentro, e ha ragione: chi era uscito e rientra a gennaio è
nuovo per l'asta di gennaio esattamente quanto un `added`. Provato eseguendo
l'upsert su un database di scorta con la forma «solo nei values»: partendo da un
delistato a `arrived_at = 0`, dopo il reimport resta a `0`, e l'insieme «nuovi»
lo esclude mentre l'anteprima lo elenca.

*La forma giusta.* `arrivedAt` sta nei `values`, e i rientrati si toccano in un
**ciclo a parte**, simmetrico a quello che già marca i `leaving`
(`listone-import.ts:383-388`):

```ts
for (const back of diff.restoring) {
  tx.update(player).set({ arrivedAt: now })
    .where(eq(player.id, byId.get(back.sourceId) as number)).run()
}
```

Serve quindi che `listoneDiff` esponga `restoring` come **lista** e non solo
`restored` come contatore — la forma esiste già, `leaving` è una lista. E la
definizione va scritta **in tutti e due i posti**: l'insieme che `arrived_at`
marca **è** quello che l'anteprima elenca, o le due prove tornano a divergere al
primo che ne cambia una sola. E i file sono tre, uno per strada d'import:
`listone-import.ts` per il `DO UPDATE` del proprio `onConflict`,
`dataset-import.ts` e `folder-import.ts` perché `writeSeason` stampa `arrivedAt`
solo sul ramo dell'insert. L'oggetto `columns`, invece, resta in due.

---

## 5. Le invarianti nuove

**La prima libera è la 21, e il perché dipende dal ramo.** Il documento 1 §5
elenca **17** invarianti su `main` e **20** sul ramo della Fase 9, dove le tre
nuove sono già scritte per esteso (contate:
`awk '/^## 5\. Invarianti/,/^## 6\./' | grep -cE '^[0-9]+\. '` risponde 17 e 20).
Dopo la fusione non c'è niente da recuperare e la Fase 10 aggiunge dalla 21. Ma un
piano scritto contro il **checkout**, che è su `main`, numererebbe dalla 18 e
collide con tre invarianti che esistono già: è una delle ragioni del §16.

| # | Invariante | Dove è fatta rispettare | Rifiuto |
|---|---|---|---|
| 21 | Un'annata ha al più una finestra di riparazione, e una finestra appartiene a un'annata sola | `idx_repair_league` UNIQUE, più la guardia gemella in `repair.open` | `REPAIR_ALREADY_EXISTS` |
| 22 | La finestra si apre solo su un'annata con **almeno una versione cristallizzata**, e solo da `closed` o `review`; aprendola da `closed` la riporta in `review` nella stessa transazione | `repair.open`: `MAX(version) IS NULL → raise`. Non `frozen(status)`, che è una domanda diversa | `REPAIR_NEEDS_SNAPSHOT` |
| 23 | Le fasi vanno solo avanti: `release → bidding → done` | `REPAIR_TRANSITIONS` e `canRepairStep` in `domain.ts`, gemelle di `LEAGUE_TRANSITIONS`; la coerenza fase/timbri anche dal CHECK `repair_window_phase_times` | `REPAIR_PHASE_CLOSED` |
| 24 | Una finestra si annulla solo in fase `release` e con zero svincoli, e allora rimette lo stato di `opened_from` | `repair.cancel` | `REPAIR_HAS_RELEASES` |
| 25 | In fase `release` non si compra e non si corregge. In fase `bidding` non si svincola, `purchase.delete` resta rifiutato, e `purchase.update` vale solo su un acquisto nato dentro la finestra | `editablePhase`, che impara a leggere la finestra; `requireReleasePhase` in `repair.ts` | `PURCHASE_LOCKED_BY_REPAIR` per la cancellazione, `PURCHASE_FROM_BEFORE_REPAIR` per la correzione di un acquisto di prima, `REPAIR_RELEASES_CLOSED`, `REPAIR_BIDDING_NOT_OPEN` |
| 26 | Uno svincolo cancella la riga `purchase` e ne congela prezzo, ruolo di slot, sequenza, uuid, data d'acquisto e ragione, in una transazione sola. Un giocatore si svincola al più una volta per finestra | `repair.release`; `idx_release_player` UNIQUE più la guardia gemella | `PLAYER_ALREADY_RELEASED` |
| 27 | Il rimborso lo calcola il servizio con la politica in vigore, non lo porta la richiesta, e non si ricalcola mai. Le due politiche e il minimo si cambiano solo finché non c'è nessuno svincolo **e** la fase è `release` | `refundOf` chiamata da `repair.release`; `repair.update` conta le righe e guarda la fase | `REPAIR_RULES_LOCKED` |
| 28 | I crediti **residui di una rosa** hanno una sola implementazione, `creditsOf`, ed è `budget − spesi − bruciati`. `snapshotReport` scala `left` un acquisto e uno svincolo per volta e `planTotals` risponde a un'altra domanda: entrambi lo dicono nel proprio docblock | `rosterState` (`auction.ts:99`) la chiama; `auction.ts:153`, `snapshot.ts:271/285` e `domain.ts:1275` dichiarano perché no | — |
| 29 | Nella finestra si compra chi è **in Serie A a gennaio** e non è di nessuno. «In Serie A» è la **ragione confermata** dove esiste, e `player.delisted_at IS NULL` altrove | `requireBuyableInWindow` in `repair.ts`, chiamata da `assign` e da `updatePurchase` subito dopo il controllo dell'invariante 7 (`PLAYER_WRONG_SEASON`, `auction.ts:425` e `:667`) e prima di quello dell'invariante 1 | `PLAYER_GONE_FROM_SERIE_A` |
| 30 | Il pavimento del prezzo ha una sola implementazione, `bidBounds`, chiamata dal servizio dentro la transazione e dal pannello per spegnere il bottone | `assign` e `updatePurchase` leggono `price_paid` dalla riga di svincolo di **quella** squadra | `Violation` `BELOW_REPURCHASE_FLOOR` |
| 31 | In fase `bidding` le invarianti di merito tornano bloccanti, e la severità la calcola il main una volta sola e la spedisce | `severityOf(row, window)`; `auction.state` guadagna `severity` e il ternario di `AssignPanel.tsx:284` **sparisce** invece di diventare falso | — |
| 32 | `snapshot.create` è rifiutato finché la finestra non è `done` | `crystallise`, accanto ai due controlli che ci sono già | `REPAIR_NOT_CLOSED` |
| 33 | L'impronta di uno snapshot copre anche gli svincoli, e un'annata senza finestra produce l'impronta di prima **byte per byte** | La quarta chiave dentro `canonicalize`, per spread condizionale | — |
| 34 | Il prezzo pagato per un giocatore in un'annata non si perde quando lo si svincola: la storia dei prezzi legge acquisti **∪** svincoli | `readSeriesPurchases` in `price-history.ts:81-104` | — |
| 35 | In fase `bidding` `auction.undo` è ammesso, e toglie **solo** l'ultimo acquisto nato dentro la finestra. Fuori dalla finestra resta rifiutato com'è oggi | `undo` smette di chiamare `requireOpenAuction` (`auction.ts:536`) e chiama una guardia gemella che accetta `auction`, o `review` con una finestra in `bidding`; l'ultimo acquisto si cerca con `gt(purchase.sequence, window.baseSequence)`, non sul tempo | `NOTHING_TO_UNDO_IN_REPAIR` |

**L'invariante 29 è una correzione, non un'aggiunta.** Tutte e tre le proposte
filtravano la popolazione comprabile su `delisted_at`, e su quello la conferma
dell'utente sposterebbe i **crediti** e non la **disponibilità**: un giocatore
confermato `gone_from_serie_a` resterebbe comprabile se il listone è in ritardo,
e uno confermato `still_in_serie_a` non lo sarebbe se il listone lo ha già tolto.
La conferma vince dove esiste; il listone decide dove non c'è nessuno svincolo.

**`ViolationCode` ha oggi zero consumatori** ed è il posto vuoto dove scrivere la
garanzia «ogni `ViolationCode` è un `ErrorCode`». La quinta variante la scrive.

---

## 6. I gesti

Le frasi virgolettate sono destinate allo schermo e usano l'apostrofo tipografico
’ come `errors.ts`, non quello dritto.

**1 · Impostazioni → Dati, importa il listone di gennaio, con ogni annata della
stagione ancora `closed`.** È il primo gesto e non è un caso: `frozenBy` filtra
per **stagione**, quindi basta un'altra annata in `auction` o `review` per
rifiutarlo a tutte (§1). Il listone si importa **una volta sola, prima di aprire
qualunque finestra**.
L'anteprima dice le due metà: «Non saranno più nel listone: …» e, nuovo, «Non
c’erano nel listone precedente: …» — non «ad agosto», che è un mese che l'app non
conosce (verificato: `git grep -in 'agosto|settembre'` sul ramo dà solo commenti
e test). La lista nuova è troncata come la gemella `leaving` e chiude con la
stessa coda a ramo singolare («…, e un altro» / «…, e altri 12»), e il contratto
porta il totale accanto alla lista troncata, come `delisted` sta accanto a
`leaving`.
Il campo comprende **sia gli `added` sia i `restoring`**, ed è la stessa
popolazione che `arrived_at` marca (§4). **Non chiamarlo `arriving`**: quel nome
è già occupato dal `const arriving` dentro `listoneDiff`, in `domain.ts`, con un
altro significato.
*Rifiuto*: con un'annata della stagione già in `review` l'import risponde
`DATASET_LOCKED` nominando quella lega, che può non essere quella che si sta
riparando.

**2 · Resoconto dell'annata → «Apri la riparazione di gennaio».** Nasce accanto a
«Riapri per modifiche» (`ReportView.tsx:406`, che chiama `reopen()` a `:207`),
visibile con almeno una versione cristallizzata, in `closed` o in `review`.
*Rifiuti*: `REPAIR_NEEDS_SNAPSHOT` → «Cristallizza il resoconto prima di aprire
la riparazione.» · `REPAIR_ALREADY_EXISTS` → «Questa annata ha già avuto la sua
riparazione.»

**3 · Il dialogo, tre domande.** «Chi svincola e resta in Serie A: quanto torna
indietro?» tutto / metà. «Chi non c’è più in Serie A: quanto torna indietro?»
tutto / metà. «Puntata minima della riparazione», precompilata col minimo
dell'annata. Sotto ogni coppia, l'esempio **sul prezzo più alto pagato
nell'annata**, così l'arrotondamento si vede sempre — su un fissato dove tutti i
prezzi valgono 1, «metà di 1 fa 1» non mostra niente. Il bottone dice cosa
succede: «Il resoconto attuale resta la versione 1. Dopo la riparazione ne
cristallizzerai un’altra, la 2.» I due numeri li porta chi li sa, perché
un'annata già riaperta e ricristallizzata di versioni ne ha almeno due; e la
frase non nomina il mese, che l'app non conosce — la stessa decisione che l'ha
tolto da `PLAYER_GONE_FROM_SERIE_A`; qui resta nel nome del gesto 2, «Apri la
riparazione di gennaio».
Conferma → `repair.open`, che nella stessa transazione porta `closed → review`
**riusando la scrittura di `reopen`** e loggando anche `league.reopen` — due
implementazioni della stessa transizione farebbero sparire dal registro la riga
che ha reso di nuovo scrivibili gli acquisti — poi scrive la finestra e logga
`repair.open`.
*Uscita, e vale solo per metà*: «Annulla la riparazione» resta disponibile finché
non c'è nessuno svincolo e rimette l'annata dov'era. Aperta da `closed`, questo
chiude il vicolo cieco dell'import. **Aperta da `review` no**: l'annata torna in
`review` e l'import resta rifiutato dallo stesso `DATASET_LOCKED`. *Rifiuto*:
`REPAIR_HAS_RELEASES` → «Ci sono già 3 svincoli: la riparazione non si annulla
più.» / «C’è già 1 svincolo: la riparazione non si annulla più.»

**4 · La riga di stato cambia in tutte e tre le schermate che la stampano.**
`STATUS_LABELS` ha tre lettori — `Home.tsx:258`, `LeagueView.tsx:174`,
`DataSection.tsx:290` — e il docblock del modulo lo dice per esteso: cambiarne
una sola è la trappola della scorciatoia aggiunta in un posto solo. L'etichetta
di oggi è **«in revisione»**, e la colonna `repairPhase` ha **tre** valori, quindi
servono tre righe: `release` → «riparazione · svincoli», `bidding` →
«riparazione · asta», `done` → «riparazione chiusa». `league.list` guadagna
`repairPhase`, perché lo stato è davvero `review` e `STATUS_LABELS` da solo
direbbe una cosa vera e inutile.

**5 · La schermata degli svincoli.** Ogni rosa, ogni riga col prezzo pagato e
quanto tornerebbe indietro — calcolato dal main con la **stessa** `refundOf` che
poi scriverà, così la cifra letta prima di confermare è quella scritta. Le righe
che il listone propone portano il marchio «non è più in Serie A» e hanno già la
ragione scelta; su ogni riga la ragione è un commutatore a due voci che si
oppongono, con le parole del dialogo: **«resta in Serie A» / «non è più in Serie
A»**. Confermare comprende dire di no.
L'intestazione di squadra mette **l'etichetta prima della cifra**, come fa già
quella del resoconto in `ReportView` per lo stesso motivo: così nessuna parola deve
concordare con un numero. Il nome, e accanto «svincolati 3 · recuperati 24 · in mano 62»,
e i tre
rami mostrano gli **stessi** campi, con lo zero scritto: «svincolati 0 ·
recuperati 0 · in mano 62».
In cima, finché non c'è nessuno svincolo, «Cambia le regole» riapre il dialogo del
gesto 3 e chiama `repair.update`; al primo svincolo il bottone sparisce e il
servizio rifiuta comunque — `REPAIR_RULES_LOCKED` → «C’è già 1 svincolo: le regole
non si cambiano più.» / «Ci sono già 3 svincoli: …».
*Stato vuoto*, in due varianti perché le due condizioni sono indipendenti — la
proposta del listone può essere vuota mentre degli svincoli a mano esistono già.
Con zero svincoli: «Nessun giocatore in rosa è fuori dal listone. Se il listone
nuovo non è ancora importato, annulla la riparazione, importalo e riaprila.»
Con almeno uno, la sola prima frase: «Nessun giocatore in rosa è fuori dal
listone.» Il consiglio sta solo dove si può seguire — dal primo svincolo la
riparazione non si annulla più — e questa variante compare sulla strada normale,
appena si svincolano tutti i giocatori che il listone proponeva: lì un
avvertimento su un import mancato parlerebbe proprio quando il listone c'era.
*Rifiuti*: `PLAYER_ALREADY_RELEASED` → «Gambe Grosse l’ha già svincolato.», col
soggetto perché la lavagna mostra tutte le rose insieme ·
`REPAIR_RELEASES_CLOSED` → «Gli svincoli sono chiusi: adesso si compra.»

**6 · «Annulla» su una riga svincolata** rimette l'acquisto con lo stesso uuid,
prezzo, sequenza e data. Solo in fase `release`.

**7 · «Chiudi gli svincoli».** Il confine della risposta 7. La conferma si compone
da **due frammenti che contano da soli**, come già fanno `credits()`,
`purchases()` e `teams()` in `errors.ts`, perché i due numeri variano
indipendentemente: `${releases(n)}, ${creditsBack(r)}. Dopo si compra e basta.` —
`releases` dà «1 svincolo» / «21 svincoli», `creditsBack` dà «1 credito
recuperato» / «512 crediti recuperati». Il ramo a zero resta una frase intera,
perché cambia anche la domanda: «Nessuno svincolo. Apro lo stesso l’asta di
riparazione?» — legittimo, perché le popolazioni (b) e (c) esistono anche se
nessuno ha liberato nessuno.

**8 · L'asta di riparazione**, lo stesso pannello, con una banda in cima:
«Riparazione di gennaio · minimo 1 · 34 giocatori liberi». Il conteggio è la sola
definizione della popolazione che l'utente vede, quindi la banda deve dire quale
insieme conta: è quello dell'invariante 29, cioè **chiunque sia in Serie A a
gennaio e non sia di nessuno**, non «svincolati più arrivi».
**Scelta una squadra, la banda aggiunge i suoi tre numeri** — «Gambe Grosse:
svincolati 1 · recuperati 16 · bruciati 15» —, anche a zero, letti da
`auction.state` e non ricalcolati. La prima stesura non li chiedeva; il codice li
stampa perché `released`, `refunded` e `sunk` sono obbligatori su ogni
`auctionTeam`, e senza un lettore sarebbero tre campi che nessuno guarda — ed è la
domanda che ci si fa mentre si assegna, con che soldi sta comprando quella squadra.
Mentre gli svincoli sono aperti il pannello non c'è: al suo posto la frase di
`REPAIR_BIDDING_NOT_OPEN`, «Gli svincoli sono ancora aperti: chiudili prima di
comprare.»
Ogni riga **libera** dei risultati porta la sua provenienza — «svincolato da Gambe
Grosse per 47», «non c’era nel listone precedente», niente per chi era rimasto
invenduto —; una riga posseduta porta invece «Già a …». La
cifra sulla riga è **informazione**, non il pavimento: il pavimento dipende dalla
coppia (giocatore × squadra) e la squadra si sceglie dopo, quindi compare come
segnaposto del campo prezzo appena la squadra è scelta.
Chi non è in Serie A a gennaio **non compare affatto**, nemmeno se è ancora in una
rosa.
**Due limiti restano scritti e non corretti**, per decisione dell'utente del 13
settembre 2026. Il segnaposto lo vede solo chi compila fuori ordine: nel flusso del
documento 2 §5 — prezzo, poi squadra — il campo è già pieno quando la squadra
arriva, e chi scrive sotto il pavimento legge comunque `BELOW_REPURCHASE_FLOOR`,
nel momento in cui conta. E «precedente» vuol dire «dopo il listone che ha fondato
la stagione» (`arrived_at` sopra il minimo della stagione, §4): coincide finché la
stagione ha due listoni, che è il caso normale, e con un terzo import in mezzo chi è
entrato con quello resta marcato.
*I rifiuti del gesto*: `BELOW_REPURCHASE_FLOOR` → «Gambe Grosse lo aveva pagato
47 crediti: per riprenderlo serve la stessa cifra» · `BELOW_MIN_BID` ·
`EXCEEDS_MAX_BID` · `INSUFFICIENT_CREDITS` · `ROLE_SLOTS_FULL` ·
`PLAYER_ALREADY_OWNED` · `PLAYER_GONE_FROM_SERIE_A` → «Non è più in Serie A:
durante la riparazione non si compra.» E i due che coprono il divieto della
risposta 9, che sono **due codici e non uno**, perché dicono due cose diverse:
`PURCHASE_LOCKED_BY_REPAIR`, che prende la fase e sceglie — in `release`:
«Mentre gli svincoli sono aperti un acquisto si toglie svincolando, non
cancellando.», in `bidding`: «Durante la riparazione un acquisto non si
cancella. Se è stato fatto nella riparazione si può correggere; gli altri, a
riparazione chiusa.» (il precedente della firma a due rami è `DATASET_LOCKED`,
in `errors.ts`) — e `PURCHASE_FROM_BEFORE_REPAIR` per
la correzione di un acquisto di prima: «Questo acquisto è di prima della
riparazione: si corregge quando la riparazione è chiusa.»
Nella tabella della revisione queste frasi le porta il menu `⋯` della riga, al posto
di «Togli l’acquisto», e giocatore, prezzo e squadra delle righe di prima sono spenti: in
`release` tutte e due le frasi, in `bidding` solo quella della cancellazione, che
dice già che gli acquisti di prima si correggono a riparazione chiusa — due frasi
con la stessa promessa una sotto l'altra le ha tolte l'utente, il 13 settembre 2026.
`Ctrl/Cmd+Z` funziona sugli acquisti nati nella finestra, ed è l'invariante 35 —
che non è un dettaglio: oggi `undo` passa da `requireOpenAuction`, il gestore di
tastiera vive in `AuctionView.tsx:375` che in `review` **non è montato**, e
`Row.tsx:281` porta un commento che dichiara il contrario («eliminare una riga in
revisione non ha un annulla»). Tutti e tre vanno toccati, e il commento riscritto
con la finestra come eccezione.
**«Il giro» non c'entra, e la ragione che la prima stesura dava era rovesciata.**
Non è che `callRound` tacerebbe: è che **parlerebbe**. Misurato eseguendo il
`callRound` vero su dieci squadre a rose piene — `current: null` ovunque — e poi
con un solo buco in attacco, che è quello che uno svincolo apre: `current: { role:
'A', caller: 1, queue: [1] }`, cioè un giro di chiamata in un'asta che non ha
turni. Ma non c'è niente da spegnere, perché `CallOrder` è montato solo in
`AuctionView.tsx:517`, rotta `/lega/:id/asta`, mentre la finestra vive in
`review`, dove `ReviewView.tsx:465` monta già `AssignPanel`. Se un domani ci
fosse, andrebbe spento **visibilmente**, e allora andrebbe allineato anche
`Ctrl/Cmd+G` nel formato `draft` (`AuctionView.tsx:403`), che oggi tace e basta.

**9 · «Chiudi la riparazione».** Fase `done`, l'annata torna una revisione
normale: adesso si correggono i prezzi di prima e si sistemano le sviste, che la
risposta 9 aveva rimandato.
Sta nel piede della revisione, solo in fase `bidding`, ed è l'unico gesto che chiama
`repair.close`: senza, la finestra non arriva mai a `done` e il gesto 10 resta
rifiutato per sempre. Chiede conferma in due clic, come «Chiudi gli svincoli» e per
la stessa ragione — le fasi vanno solo avanti —, con una frase che dice quello che
si guadagna e non solo quello che si perde: «La riparazione non si riapre, e da qui
in poi si correggono anche gli acquisti di prima. Chiudere?»

**10 · «Cristallizza».** Nasce una versione nuova — la 2, su un'annata cristallizzata una volta sola.
*Rifiuto prima del gesto 9*: `REPAIR_NOT_CLOSED` → «La riparazione è ancora
aperta: chiudila prima di cristallizzare.» Senza «la versione 2», che è giusta solo
per un'annata che ne ha esattamente una — riaperta e ricristallizzata prima di
gennaio ne ha due —: il codice non porta parametri, quindi la frase dice il fatto e
non il conto. Nella revisione «Cristallizza il resoconto» resta spento, con questa
frase accanto, finché la riparazione è aperta. Il selettore di versione mostra almeno
due righe, con due date e due impronte: sul fissato della riparazione il ramo
`versions.length > 1` si vede per la prima volta.

**11 · Il resoconto di gennaio.** Per ogni squadra tre numeri che sommano al
budget — «spesi 415 · bruciati 23 · in mano 62», con «bruciati» anche a zero —, e
accanto alla spesa di un reparto i suoi bruciati, dove ce ne sono. Sotto la rosa un
blocco «svincolati nella riparazione» — non «a gennaio»: il mese non è un dato che
l'app abbia, e l'intestazione non lo nomina per decisione dell'utente del 13
settembre 2026 — con ruolo, nome, «pagato … · recuperati …» e il marchio «non è più
in Serie A» solo per chi non lo è: l'altra ragione non ne porta nessuno. In cima,
una quarta statistica che compare solo qui, «più crediti recuperati», e che manca
anche qui se nessuno ha svincolato. Un resoconto senza riparazione resta identico,
anche quando è la versione 1 di un'annata riparata dopo.


## 7. L'aritmetica dei crediti

Tre funzioni pure in `src/shared/domain.ts`:

```ts
export const REFUND_POLICIES = ['all', 'half'] as const
export const RELEASE_REASONS = ['still_in_serie_a', 'gone_from_serie_a'] as const

/** Risposta 4: «metà» è al più vicino. Metà di 47 è 24, di 45 è 23, di 1 è 1, di 0 è 0. */
export function refundOf(pricePaid: number, policy: RefundPolicy): number {
  return policy === 'all' ? pricePaid : Math.round(pricePaid / 2)
}

/** Quello che lo svincolo si è mangiato. Zero con la politica «tutto». */
export function sunkOf(pricePaid: number, refund: number): number {
  return pricePaid - refund
}

/** L'unica sottrazione dei crediti dell'app. `sunk` è 0 per un'annata senza finestra. */
export function creditsOf(budget: number, spent: number, sunk: number): number {
  return budget - spent - sunk
}
```

**L'identità che regge tutto: `budget = spesi + bruciati + in mano`.** Il rimborso
**non è un addendo** — è la parte della spesa che si annulla — e i «recuperati» si
stampano come dettaglio degli svincoli, mai in fila con gli altri tre. La prima
stesura li metteva in fila e dava due somme diverse, nessuna delle quali era il
budget.

**I sei punti che il bruciato attraversa.** Non sono sei sottrazioni: tre lo sono,
una scala a rate, e due consumano il risultato (§1). Chiamarli tutti «sottrazioni»
farebbe cercare al quinto e al sesto una riga che non c'è.

1. **`rosterState`** (`auction.ts:66-100`). Una `select` in più su
   `player_release`, somma di `price_paid − refund`, e chiude con
   `creditsOf(budget, spent, sunk)`. **Il parametro `except` resta**: al momento
   del controllo la spesa vecchia c'è ancora, quindi toglierlo rifiuterebbe ogni
   correzione di prezzo. Da qui il numero netto arriva a `maxBid`,
   `checkPurchase` e `rosterAnomalies` senza che nessuno dei tre cambi una riga.
2. **`auctionState`** (`auction.ts:153`), il punto che nessuno aveva elencato.
   Oggi fa `spent: row.budget - state.credits`, cioè la stessa sottrazione
   girata: appena `credits` perde `sunk`, quel campo del contratto vale
   «spesi + bruciati» e **nessun componente se ne accorge**. Smette di essere un
   derivato: `spent` diventa la somma vera dei prezzi, e accanto nascono
   `released`, `refunded`, `sunk`, tutti a zero senza finestra.
3. **`snapshotReport`** (`shared/snapshot.ts:271/285`). `left` parte da `budget`,
   ogni acquisto lo scala di `price`, ogni svincolo di `sunkOf(…)`. `TeamReport`
   guadagna `released`, `refunded`, `sunk`; `byRole[r]` guadagna `sunk`, così
   **P+D+C+A di `spent` continua a sommare `spent`** e la scomposizione non
   litiga col totale.
4. **`planTotals`** (`domain.ts:1275`) — **non si tocca, e nemmeno il suo
   chiamante.** `plan` non ha nessun `fanta_team_id` (`PlansView.tsx:246` passa
   `league.budget`), e `planTotals` tiene `slotsTotal = totalSlots(slots)`, cioè
   la griglia intera da 25 caselle: passargli i crediti residui confronterebbe i
   soldi di tre slot col costo di venticinque, e `byRole.C.budgetShare`
   uscirebbe al 290%. Il docblock deve dirlo, o il prossimo lettore «aggiusta»
   la quinta sottrazione che non è la stessa domanda.
5. **`seriesSpending`** (`comparison.ts:231`, Fase 9). `spent: found.spent` su
   una fotografia di gennaio è la sola rosa sopravvissuta, e la matrice
   pluriennale sotto-conterebbe tutto il bruciato. Diventa
   `found.spent + found.sunk`, corretto anche su una fotografia v1 dove `sunk`
   vale zero. E la matrice **dichiara in intestazione quale versione sta
   guardando per ogni annata**, perché `readSnapshot(db, a.leagueId)` senza
   versione risponde sempre l'ultima.
6. **`readSeriesPurchases`** (`price-history.ts:81-104`, Fase 9), il difetto più
   grave trovato contro questa forma. Legge la tabella `purchase` **viva**, e
   alimenta `series.priceHistory` — il «quanto è costato l'anno scorso» che
   compare *durante* l'asta di agosto — e `series.rebuys`. Cancellando la riga,
   il prezzo di agosto di ogni svincolato sparisce dallo storico pluriennale che
   la Fase 9 ha appena costruito: numeri plausibili, niente che fallisca, e un
   errore di fattore quindici sulla cifra che guida le puntate del tavolo. La
   query diventa **acquisti ∪ svincoli**, e il docblock di quel file — che oggi
   dichiara «un giocatore ha al più un acquisto per annata» — va riscritto: dopo
   la Fase 10 ne ha al più uno **vivo**. E il docblock non è uno: la stessa
   assunzione è scritta anche in `PastPrices.tsx:32`, che vi si appoggia per
   rendere. Aggiustarne uno solo lascia l'altro a promettere il contrario.

---

## 8. Il pavimento del prezzo

Oggi il quarto parametro di `checkPurchase` fa **due mestieri**: pavimento
(`domain.ts:661`) e riserva dentro `maxBid` e `keep` (`:688`, `:693`).

**È misurato, e la rosa conta.** Le due chiamate `checkPurchase(rosa,'A',24,1,…)`
e `checkPurchase(rosa,'A',24,24,…)` coincidono **solo** quando la rosa ha
esattamente uno slot libero, perché lì `maxBid` è `credits − 0 × minBid` e il
minimo esce dal conto. Su ogni altra rosa il quarto parametro decide anche il
tetto: a rosa vuota con 500 crediti, 24 passa con minimo 1 e diventa
`EXCEEDS_MAX_BID {max: 0, keep: 576}` con minimo 24; a 30 crediti e due slot
liberi, `{max: 6, keep: 24}`. Eseguito su cinque rose col `checkPurchase` vero del
ramo. **È anche la ragione per cui il pavimento non può viaggiare al posto di quel
parametro** (§14): sposterebbe in silenzio `maxBid` e il `keep` di ogni squadra
con più di uno slot libero.

Si sdoppia **cambiando la firma**, non aggiungendo un opzionale, così il
compilatore li nomina tutti — **tre chiamanti di produzione**, `auction.ts:447`
(`assign`), `auction.ts:695` (`updatePurchase`) e `AssignPanel.tsx:279`, più
**tredici siti in `domain.test.ts`**:

```ts
export type BidBounds = { floor: number; reserve: number; floorFrom: 'league' | 'repurchase' }

export function bidBounds(minBid: number, paidByThisTeam: number | null): BidBounds {
  // Sotto il minimo non si scende: la revisione permette un acquisto a 0
  // (`purchase_price >= 0`), quindi un pavimento preso alla lettera potrebbe
  // nascere sotto il minimo legale.
  if (paidByThisTeam === null || paidByThisTeam <= minBid) {
    return { floor: minBid, reserve: minBid, floorFrom: 'league' }
  }
  return { floor: paidByThisTeam, reserve: minBid, floorFrom: 'repurchase' }
}
```

`checkPurchase(r, role, price, bid: BidBounds, severity)`: `price < bid.floor`
produce `BELOW_MIN_BID` o la quinta variante `BELOW_REPURCHASE_FLOOR` secondo
`floorFrom` — **una sola prova, mai due minimi in gara sullo stesso rifiuto**.
`maxBid(r, bid.reserve)` resta identico, `Math.max(0, …)` compreso. Il controllo
del pavimento resta il primo dei tre, così la frase specifica vince su quella
generica.

**E il minimo deve viaggiare.** `auction.state` guadagna `bidMinimum: number` —
quello della finestra se aperta, altrimenti quello dell'annata — e ogni lettore
del renderer usa quello al posto di `state.league.minBid`: `AssignPanel.tsx:283`
e `:526`, `Controls.tsx:36`, `ReviewView.tsx:222` e `:225`. Senza questa riga la
board stamperebbe `30 · max 27` mentre il servizio rifiuta a 15 — il difetto che
tutti e tre i giudici hanno trovato su tutte e tre le proposte.

---

## 9. Lo snapshot

Entra **una** quarta chiave di primo livello, `repair`, facoltativa nello zod e
**omessa** — non a `null` — per ogni annata **senza finestra**. La distinzione
conta: una finestra con zero svincoli è un caso benedetto dal gesto 7, e senza la
chiave si perderebbero `minBid` e le due politiche, che non stanno da nessun'altra
parte nel file — `snapshotLeague.minBid` è quello dell'annata, che il §4 dichiara
essere un'altra cosa.

```ts
const snapshotRelease = z.object({
  uuid: z.string(), teamUuid: z.string(),
  playerIdentityKey: z.string(), playerName: z.string(), playerTeam: z.string().nullable(),
  purchaseUuid: z.string(), sequence: z.number().int(),
  pricePaid: z.number().int(), refund: z.number().int(),
  slotRole: z.enum(CLASSIC_ROLES), reason: z.enum(RELEASE_REASONS),
})

const snapshotRepair = z.object({
  baseVersion: z.number().int(),
  minBid: z.number().int(),
  refundStillInSerieA: z.enum(REFUND_POLICIES),
  refundGoneFromSerieA: z.enum(REFUND_POLICIES),
  releases: z.array(snapshotRelease),
})
// in snapshotContent:  repair: snapshotRepair.optional()
```

I venti campi congelati diventano **trentacinque**: quattro sulla finestra e
undici su ogni svincolo. Niente entra dentro `league` e niente dentro `purchase`, così
un file di settembre resta identico a sé stesso.

**Nessun timestamp entra nell'impronta.** `closedAt` è tagliato apposta: nessuno
dei venti campi di oggi è un orario, e non è un caso — con `closedAt` dentro, due
macchine che registrano la stessa riparazione produrrebbero due `contentHash`
diversi e cadrebbe l'unica proprietà per cui `contentHash` esiste.
`purchaseUuid` e `sequence` invece sono contenuto vero: dicono quale acquisto è
stato annullato.

**`canonicalize` va esteso a mano**, perché ricostruisce le tre chiavi una per
una e un campo aggiunto al solo oggetto è invisibile all'impronta:

```ts
return canonicalJson({
  league: content.league as unknown as Json,
  teams: byUuid(content.teams) as unknown as Json,
  purchases: byUuid(content.purchases) as unknown as Json,
  // Chiave OMESSA e non chiave a `null`: un'annata senza riparazione deve dare
  // la stringa di prima, carattere per carattere.
  ...(content.repair === undefined
    ? {}
    : { repair: { ...content.repair, releases: byUuid(content.repair.releases) } as unknown as Json }),
})
```

Gli svincoli si riordinano per `uuid` come squadre e acquisti: un array lasciato
nell'ordine del `select` reintroduce nella quarta chiave la fragilità che le
altre tre hanno risolto. E la regola per `buildContent`, scritta sulla **finestra**
e non sugli svincoli: `repair` si omette quando non c'è nessuna riga in
`repair_window` per questa annata; **con una finestra a zero svincoli si scrive
`releases: []`**. Sono tre impronte diverse — nessuna finestra, finestra vuota,
finestra con svincoli — e il §13 le prova tutte e tre.

**`formatVersion` sale a 2, su tutti i file prodotti da qui in avanti**
(risposta 10). La ragione la dà la premessa meglio della decisione: `snapshotFile`
è uno `z.object` **non `.strict()`**, quindi senza il salto un'app vecchia
*accetterebbe* un file di gennaio, butterebbe via `repair` in silenzio,
scriverebbe nel database la fotografia potata e ci appiccicherebbe accanto la
`contentHash` originale copiata da `snapshot-io.ts:765` — un'impronta che non
descrive più il suo contenuto, in un sistema che non la ricontrolla mai. Con la
2 quel file muore su `SNAPSHOT_FORMAT_TOO_NEW`, che è l'unico messaggio dell'app
che dice «Aggiorna Fanta Help».

**Le impronte già calcolate non si muovono, e non per gentilezza.** `formatVersion`
sta nella busta (`snapshotFile`, un `.extend()` di `snapshotContent`) e non nel
contenuto che si hascia; e `contentHash()` ha **una sola chiamata in produzione**,
dentro `crystallise` (`main/services/snapshot.ts`). Le fotografie in archivio
restano versione 1 con la loro impronta. Il test d'oro esistente in
`snapshot.test.ts`, `it('ha esattamente questa forma')`, **non si tocca** —
riscriverlo è precisamente il modo in cui la proprietà si perde — e gliene si
affianca un secondo, letterale, con dentro un `repair`. Due stringhe, due versi.

**Import ed export.** `repair` viaggia, e servono quattro cose: `inspect` risolve
le `playerIdentityKey` **anche degli svincoli** (per costruzione non stanno fra
gli acquisti, quindi oggi l'anteprima direbbe «nessuno mancante» e la chiave
esterna fallirebbe dentro la transazione come `UNKNOWN`); `incoherent` guadagna
il gemello di `idx_release_player`; `importSnapshot` scrive `repair_window`
**dopo** `fantaTeam` e `purchase` con `phase: 'done'`, `opened_from: 'closed'`,
`base_version` e `base_sequence` dal file — la seconda si ricava come `max(sequence)`
degli acquisti importati, che è la sola risposta coerente per una finestra già
chiusa — e `opened_at = releases_closed_at = closed_at = snapshot.createdAt` (che sta nella busta, fuori dall'impronta, e soddisfa
`repair_window_phase_times`); e le sequenze degli svincoli **non si
rinumerano**, con la ragione scritta accanto — `sequence` è uno degli undici
campi di `snapshotRelease`, e rinumerarla darebbe all'annata, ricristallizzata, un
`contentHash` diverso da quello del file. E ogni
`player_release` nasce con `created_at = now` come gli acquisti importati e
`bought_at = snapshot.createdAt`, per la stessa ragione dei timbri della finestra:
l'orario vero non sta nel file perché non sta nell'impronta. E
`workbookSheets` guadagna un foglio «Svincoli», o l'XLSX per gli amici dice meno
dello schermo che l'ha prodotto.

---

## 10. Le parole

Il vocabolario della Fase 9 vale e non si tocca: **il contenitore è la «lega», il
figlio l'«annata»**, «stagione» è il listone, e «serie» **nel senso del contenitore
pluriennale** non compare mai a schermo — perché confligge con «Serie A», che
l'app nomina di continuo e che questa fase nomina più di ogni altra. La
riparazione si nomina dentro quel vincolo.

E una regola di scrittura che il piano perde facilmente: **l'apostrofo a schermo è
’ (U+2019), come in `errors.ts`**, non quello dritto.

| In codice | A schermo |
|---|---|
| `repair_window` | la **riparazione** (di gennaio) |
| `player_release` | lo **svincolo** |
| `refund` | i crediti **recuperati** |
| `sunk` | i crediti **bruciati** |
| `phase: 'release'` | gli **svincoli** |
| `phase: 'bidding'` | l'**asta di riparazione** |
| `phase: 'done'` | la riparazione **chiusa** |
| `reason: 'gone_from_serie_a'` | **non è più in Serie A** |
| `reason: 'still_in_serie_a'` | **svincolato** (nessun marchio) |

«Rimborso» resta nella prosa del dialogo delle regole («quanto torna indietro?»),
non come etichetta di una cifra.

**E la cifra è «recuperata», non «rientrata», per evitare una collisione dentro lo
stesso flusso.** «rientrati» è già stampato — è un'etichetta di
`Comparison.tsx`, sopra `<Figure value={diff.restored} />` — e nomina i
**giocatori** tornati nel listone, cioè esattamente la popolazione del gesto 1,
due schermate prima che il gesto 5 stampi dei crediti. La parola più economica
da cambiare è quella nuova.

---

## 11. I canali IPC

Nuovi, tutti sotto `repair.*`:

| Canale | In | Out |
|---|---|---|
| `repair.open` | `{ leagueId, minBid, refundStillInSerieA, refundGoneFromSerieA }` | `RepairWindow` |
| `repair.get` | `{ leagueId }` | `RepairWindow \| null` |
| `repair.update` | `{ windowId, minBid?, refundStillInSerieA?, refundGoneFromSerieA? }` | `RepairWindow` |
| `repair.cancel` | `{ windowId }` | `void` |
| `repair.board` | `{ windowId }` | `ReleaseBoard` — ogni rosa con prezzo pagato, rimborso previsto e ragione proposta |
| `repair.release` | `{ windowId, purchaseId, reason }` | `ReleaseBoard` |
| `repair.undoRelease` | `{ releaseId }` | `ReleaseBoard` |
| `repair.closeReleases` | `{ windowId }` | `RepairWindow` |
| `repair.close` | `{ windowId }` | `RepairWindow` |

Modificato oltre a quelli sotto: **`auction.undo`**, che è l'invariante 35 e non
un dettaglio — oggi passa da `requireOpenAuction` e in `review` risponde
`AUCTION_NOT_OPEN`.

Modificati: `auction.state` guadagna `bidMinimum`, `severity` e `repair` — la
finestra **aperta** con i suoi svincoli, per `bidBounds` nel pannello, e `null` a
finestra `done` — e ogni sua squadra `released`, `refunded` e `sunk`;
`league.list` guadagna `repairPhase`; le anteprime di `listone.preview` e
`folder.preview` guadagnano chi entra; `snapshot.get` e `snapshot.create` la
chiave facoltativa `repair`; e `player.list` guadagna `arrived`, che fino al
Task 14 non arrivava al renderer. **`snapshot.report` non è un canale**, e la
prima stesura lo contava fra i modificati: `released`, `refunded`, `sunk` per
squadra e `sunk` per reparto del resoconto li calcola `snapshotReport`, funzione
pura in `src/shared/snapshot.ts`, dallo snapshot che `snapshot.get` porta già.

Il **conteggio** dei canali in `docs/03` sta in due posti, l'elenco e il numero di
riepilogo, e si ricalcola sul ramo fuso. **Contato l'8 settembre 2026 su `main`
dopo la fusione della Fase 9 (`3ec049d`, 0.4.0): 63 canali**, con i nove di questa
fase diventano **72**. Il numero autorevole è `Object.keys(contracts).length`,
cioè la stessa espressione di `coverage.test.ts` — un `grep` che assomiglia alla
forma di un canale ne conta 65, e due di quelli canali non sono. I codici
d'errore sono **68**, e nessun canale `repair.*` esiste.

---

## 12. Le trappole di questa fase

Quattordici righe della tabella del `CLAUDE.md`, più due regole che di quella
tabella non fanno parte: «Copy dell'interfaccia» sta nelle Convenzioni, e «un
guardrail che non copre chi scrive» è **nuova**, e questa fase propone di
aggiungerla (§15).

| Trappola | Come colpisce qui |
|---|---|
| **Un fissato in cui ogni valore è zero** / **una lega troppo piccola** | Armata due volte, **e non dove sembra**. I 34 acquisti da 1 credito stanno in «Prova del giro», che è in `auction` e senza versione cristallizzata: l'invariante 22 non ci lascia aprire nessuna finestra, quindi quel fissato non è nemmeno il candidato. L'unica annata su cui la fase gira oggi è «Fanta fotta» — **tre squadre, un acquisto da 100** — dove ogni conteggio per reparto è degenere. Il primo lavoro della fase è un fissato, non un gesto in più |
| **Un doppione di prova più gentile della cosa che imita** | Il fissato pluriennale della Fase 9 esclude apposta i `delisted` e i 24 marcati hanno **tutti lo stesso timestamp**: qualunque ordinamento sulla data di svincolo sarebbe indistinguibile da un pareggio |
| **Affermazione di completezza dentro un commento** | Già colpito prima di cominciare: `handlers.ts:157` e `contracts.ts:58-59` dicono «nobody can buy one» ed è **falso, misurato**. E `shared/snapshot.ts:76` cita il documento 1 §7 alla lettera — «`contentHash` copre solo `league`, `teams` e `purchases`» — che la quarta chiave rende falso in un documento e in un commento insieme |
| **Componente riusato da un'altra fase** | `AssignPanel` prende **quattro** decisioni su `status === 'review'` più una quinta implicita (`selectable = !owners.has(p.id)`: un posseduto non è attenuato, è **non selezionabile**). Riusato in riparazione erediterebbe le regole d'asta |
| **Guardia agganciata a un nome che tace** | Asimmetria esatta: nel main `editablePhase`/`severityOf` sono un'unione chiusa e **il typecheck parla**; nel renderer è un ternario `=== 'review' ? 'advisory' : 'blocking'` (`AssignPanel.tsx:284`) che **tace**, cadendo su `blocking`. L'invariante 31 lo fa sparire invece di renderlo falso |
| **Migrazioni già applicate** | `drizzle/meta/0003_snapshot.json` **non esiste su nessuno dei due rami**: `drizzle-kit generate` da `main` diffa da `0002` e riemetterebbe i colori squadra già applicati. Da fase9 la `0005` nasce sana |
| **Il silenzio di un `grep`** | Cercare «svincol», «rimbors», «riacquist» sotto `src/` dà zero **perché il codice è in inglese**. Le tre righe che nominano il confine sono `DataSection.tsx:44`, `:249` e `contracts.ts:975` (sul ramo; su `main` è `:826`) |
| **Un numero misurato scritto senza il posto da cui viene** | `main` e `fase9` danno risposte diverse alla stessa domanda: canali, codici d'errore, numero di migrazione, **e il numero di invarianti del documento 1** (17 contro 20). Ogni numero qui dice su quale ramo è contato — e una citazione si riapre con `git show <ramo>:<file>`, **non** con l'editor sul checkout, che è su `main`. La prima stesura di questa spec ci è cascata su sette citazioni |
| **Un harness eseguito in un verso solo** | L'invariante 34 va provata **togliendo** la union e guardando il 47 sparire dalla colonna 2026-27. Col verso giusto i numeri sono corretti anche col codice rotto |
| **Copy che sa contare fino a uno** | «1 credito recuperato» / «0 crediti», «1 svincolato», «C’è già 1 svincolo». E la cifra ambra dei recuperati non porta un sostantivo animato accanto: `Figure kind="money"` arrotonda ogni fotogramma su 200ms mentre singolare e plurale si scelgono sul valore d'arrivo |
| **Una scorciatoia aggiunta in un posto solo** | Se la riparazione ne vuole una: tabella `docs/02 §6` **e** `SHORTCUTS` in `Reference.tsx`. Il conto è 14 contro 13, e la differenza è **voluta e commentata** (`Reference.tsx:263-278`): non è un debito da chiudere. Vale invece per `STATUS_LABELS`, che di lettori ne ha tre (§6 gesto 4) |
| **Stato con un lettore solo** | Il rovescio di quello che sembra: `callRound` in riparazione non tacerebbe, **parlerebbe** — misurato, un solo svincolo apre un buco e il giro riparte. Ma `CallOrder` non è montato in `review`, quindi oggi non c'è niente da spegnere (§6 gesto 8) |
| **Un CHECK che lega due colonne** | `repair_window_phase_times` è immediato e non differibile: fase e timbro devono viaggiare nello stesso `UPDATE`, o la transazione muore a metà |
| **Provare un passo irreversibile** | Portare «Prova del giro» a `closed` per provare la brucia. Si lavora su una copia di `userData` messa in `<dir> (dev)`, con **tutti e tre** i file (`.db`, `-wal`, `-shm`) |
| **Un guardrail che non copre chi scrive** | `boundaries.sh` non ha nessun ramo per `src/main/services/*`: un `repair.ts` che importasse `electron` non verrebbe bloccato mentre lo scrivi. Lo prende `coverage.test.ts` solo sull'installazione del workflow di Release (`npm ci --ignore-scripts`), con «Electron failed to install correctly»; a installazione piena l'import passa, 11 su 11, e cade solo un uso al primo livello del modulo. In nessuno dei due casi col `NODE_MODULE_VERSION mismatch`, che è l'errore di better-sqlite3 al primo `new Database()` a installazione piena, e il messaggio parla comunque d'altro |

---

## 13. Come si verifica

**Il fissato viene prima di tutto.** Non esiste oggi un'annata su cui questa fase
si possa guardare: serve una lega seminata su una copia di `userData` con **dieci
squadre**, rose piene, **prezzi a due e tre cifre tutti diversi fra loro** (o la
larghezza delle colonne e l'arrotondamento non sono osservabili), almeno un
giocatore già `delisted_at` in rosa — ce n'è uno vero, Paleari nella lega 4 — e
**una versione cristallizzata**, senza la quale l'invariante 22 non lascia aprire
niente.

E gli **arrivi** vanno seminati con un gesto, non con una `INSERT`: si reimporta
il secondo listone 2026-27 **dopo** la `0005`, che è l'unico modo di dare a
`arrived_at` dei valori diversi da zero. È lo stesso reimport con cui quella
colonna si prova, ed è quello che semina la popolazione (c).

**Le funzioni pure, con `/muta`.** `refundOf`, `sunkOf`, `creditsOf`,
`bidBounds`, `canRepairStep`. Valore d'oro sui numeri della risposta 4:
47→24, 45→23, 1→1, 0→0. E l'avvertenza del `CLAUDE.md` sui fissati in cui due
campi hanno lo stesso valore: `refundOf(x,'all')` e `refundOf(x,'half')` devono
differire nel fissato, o uno scambio fra le due politiche è invisibile.

**I servizi, con `/prova-servizio`.** `repair.open` su un'annata senza snapshot,
`repair.release` due volte sullo stesso giocatore, `repair.cancel` con uno
svincolo dentro, `assign` sotto il pavimento della coppia, `assign` su chi non è
più in Serie A. Ogni rifiuto va letto con la sua **frase**, non col suo codice.
E `repair.ts` dichiara quello che legge da `ctx`, prima di provarlo.

**Lo snapshot, nei tre versi.** Una stringa d'oro **senza finestra**, che deve
essere identica a quella di oggi carattere per carattere; una con **finestra e
zero svincoli**, che deve dare un'impronta **diversa** dalla prima; e una con
svincoli. Due sole prove non distinguerebbero il caso che il gesto 7 dichiara
legittimo.

**L'invariante 34, nel verso rotto.** Togliere la union da
`readSeriesPurchases` e guardare che il prezzo del 2026-27 sparisca. Un harness
che stampa i numeri giusti li stamperebbe identici col codice rotto.

**`arrived_at`, a mano, su due reimport di fila.** Nessun test può guardarla: il
guardrail tiene il database fuori da Vitest. Si controlla che il conteggio degli
arrivi non passi da N a 555 al secondo import — e, nell'altro verso, che un
giocatore **rientrato** ci finisca dentro, che è il caso che il ciclo del §4
esiste per prendere.

---

## 14. Cosa non entra

- **Il libro mastro `credit_entry`**, §3. La sua diagnosi va nel documento 1, la
  sua tabella no.
- **Un sesto stato di `league`.** Migrazione distruttiva misurata.
- **Una tabella `repair_arrival`.** La popolazione (c) è già comprabile senza:
  nessuno la possiede. E la fonte che le si sarebbe data — il «prima»
  dell'import — è **già persa** quando servirebbe, perché l'import del gesto 1 lo
  sovrascrive. Restano l'etichetta (`arrived_at`) e l'elenco nell'anteprima
  (`entering` in `ListoneDiff`), che sono due cose diverse e nessuna è una
  tabella.
- **Il terzo chiamante di `creditsOf` in `PlansView`**, §7 punto 4.
- **`closedAt` dentro `snapshotRepair`.** Ucciderebbe la riproducibilità
  dell'impronta fra due macchine.
- **`repair.update` in fase `bidding`.** Cambiare il minimo con l'asta in corso è
  l'invariante 16 riaperta su una regola nuova: gli acquisti già scritti
  finirebbero sotto il pavimento della finestra che li contiene.
- **Allargare il CHECK di `auction_log.phase`.** Sarebbe un secondo rebuild di
  tabella per distinguere in un registro append-only ciò che le stringhe di
  `action` già distinguono.
- **Allargare l'invariante 17.** Il listone di gennaio si importa a lega `closed`
  — ma `frozenBy` filtra per **stagione** e non per lega (§1), quindi non è una
  scelta d'ordine soltanto: è un vincolo che vale per tutte le annate della stessa
  stagione insieme. Allargarla resta escluso, e il §6 gesto 1 dice come si convive
  con quello che ne resta.
- **Il pavimento scritto sopra `minBid`, cioè al posto del quarto argomento di
  oggi.** Cambierebbe in silenzio anche `maxBid` e il `keep` di
  `EXCEEDS_MAX_BID` — misurato al §8. Per questo il §8 sostituisce quel parametro
  con `BidBounds`, che porta pavimento e riserva **separati**: il pavimento resta
  il quarto argomento, ma non è più anche la riserva.
- **Riusare `NOT_CRYSTALLISED` o `BELOW_MIN_BID`.** Il primo dice che non c’è
  niente da riaprire a chi non stava riaprendo; il secondo ha un numero solo e lo
  chiama «la puntata minima», che qui è falso.
- **Il buco fuori dalla finestra.** «Riapri per modifiche» → cancella tre righe →
  aggiungi tre acquisti → cristallizza **è** una riparazione a rimborso pieno
  senza averla aperta. Non è difendibile senza rendere `purchase` immutabile, e
  non fingo il contrario: la finestra è la strada sanzionata, il §4.10 esiste per
  correggere, e la differenza la fa il resoconto — solo la finestra produce le
  righe di svincolo che la fotografia di gennaio mostra.

---

## 15. Documenti da aggiornare

| Documento | Cosa |
|---|---|
| `docs/01` §3 | `repair_window`, `player_release`, `player.arrived_at` |
| `docs/01` §5 | Le 21-35, sul documento **già fuso** — le 18, 19 e 20 della Fase 9 ci sono già sul suo ramo, e riscriverle le duplicherebbe |
| `docs/01` §7 | La frase «`contentHash` copre solo `league`, `teams` e `purchases`»: diventa quattro chiavi. **E lo stesso commento a `shared/snapshot.ts:76`** |
| `docs/02` | La schermata degli svincoli, la banda dell'asta di riparazione, il resoconto a tre numeri, gli stati vuoti, e la riga della home |
| `docs/03` | I nove canali nuovi, l'elenco **e** il numero di riepilogo, ricontati sul ramo fuso |
| `docs/05` Fase 10 | Riscritta: i cinque ostacoli come sono risultati davvero, cioè due smontati e tre veri più tre che non erano nell'elenco |
| `docs/06` | Come si prova un servizio che ha una finestra e tre fasi |
| `CLAUDE.md` | **Quattro** righe nuove, non tre: l'upsert `set: columns` letto dai due lati (azzera `delisted_at`, azzererebbe `arrived_at`, **e lascia indietro i rientrati** se lo si tiene fuori); che `INTEGER PRIMARY KEY` in SQLite non fa rispettare il `NOT NULL`; che `boundaries.sh` non copre `src/main/services/*`; e una che questa spec non prevedeva, perché il difetto l'ha trovato l'ultimo task — un canale dichiarato, registrato e implementato che nessuno chiama, com'era `repair.close`. Più `repair.openWindow` → `repair.open` nella riga «Provare un passo irreversibile», e la frase della sezione Test che la riga su `boundaries.sh` smentisce |
| `shared/snapshot.ts:112-121` | Il docblock di `SNAPSHOT_FORMAT_VERSION` dice che il numero si alza solo per un cambiamento che invalida i file vecchi. Qui si alza per un'**aggiunta**, e il motivo va scritto: lo schema non è `.strict()`, quindi il lettore vecchio butterebbe `repair` in silenzio |
| `PastPrices.tsx:32` | Il secondo docblock che dichiara «al più un acquisto per annata» (§7 punto 6) |

---

## 16. Il prossimo passo

`superpowers:writing-plans`.

**La Fase 9 è stata fusa in `main` l'8 settembre 2026 alle 19.28** — commit di
merge `3ec049d`, versione **0.4.0**, 464 test verdi — quindi le condizioni qui
sotto sono tutte sciolte. Verificato che la fusione non abbia spostato niente: i
diciassette file che questa spec cita sono **byte-identici** fra il ramo e `main`,
quindi ogni numero di riga qui dentro regge senza correzioni.

Restano scritte perché sono la ragione per cui il piano non è stato scritto prima,
e perché la prossima volta si ripresenteranno uguali:

1. **Il numero della migrazione.** Su `main` il prossimo è `0004`, sul ramo della
   Fase 9 è `0005`. E `drizzle/meta/0003_snapshot.json` manca su entrambi, quindi
   generare da `main` riemetterebbe una migrazione già applicata.
2. **Il numero delle invarianti.** Il documento 1 arriva a **17 su `main` e a 20
   sul ramo della Fase 9**. Un piano scritto contro il checkout — che è su `main` —
   numererebbe dalla 18 e collide con tre invarianti che esistono già.
3. **Il vocabolario. — CADUTA l'8 settembre 2026.** Il task 13 della Fase 9 è
   atterrato (`f57e715`, «ventuno frasi lo dicevano al contrario»): l'annata si
   chiama annata, e questa spec è già scritta in quel vocabolario. Restava vera
   quando la spec è stata cominciata, e si tiene qui per non riscoprirla.
4. **I file di scontro.** `contracts.ts`, `errors.ts`, `handlers.ts`,
   `schema.ts`, `types.ts`, `AssignPanel.tsx`, `ReviewView.tsx`, `LeagueView.tsx`
   e `snapshot-io.ts` sono toccati da entrambe le fasi.

**Può partire subito, indipendentemente:** il fissato del §13, che è lavoro
obbligatorio e neutro rispetto alla fusione.
