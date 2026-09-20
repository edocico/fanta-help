# Sezione Dati: import rigenerabile

Design approvato il 2026-09-05. Primo dei tre lavori in cui è stato scomposto
«rifare l'import dei dataset e aggiungere l'asta di riparazione».

---

## 0. Il contesto, e perché sono tre lavori

La richiesta iniziale era una: l'import degli XLSX non funziona, va messo in una
sezione dedicata perché a gennaio, dopo il mercato invernale, servirà rigenerarlo
e aprire un'asta di riparazione con svincoli, rimborsi e prezzi minimi.

Misurata contro il codice, quella richiesta contiene tre lavori indipendenti che
hanno rischi, scadenze e perimetri diversi:

| | Cosa | Perimetro misurato | Scadenza |
|---|---|---|---|
| **A** | Sezione Dati, import rigenerabile | I servizi esistono e sono idempotenti: manca la porta | nessuna, ma sblocca tutto |
| **B** | Asta di riparazione: svincoli, rimborsi, prezzi minimi | `purchase`, i crediti, le invarianti d'asta | gennaio 2027 |
| **C** | Lega multi-stagione con squadre variabili | 268 occorrenze di `leagueId` su 218 righe fra `main` e `shared`, 10 file del renderer | nessuna |

**Ordine deciso: A, poi C, poi B.** L'asta vera del gruppo è a un mese o più di
distanza e l'app non è ancora mai stata usata su dati veri, quindi C — che è
l'unico dei tre a poter rompere una lega già giocata — si fa mentre i dati non
valgono ancora niente, su un ramo che rientra solo verde. A viene prima perché è
piccolo, perché sblocca il caso di gennaio, e perché **è ritagliabile in modo che
C non lo tocchi**: import, anteprima e diff del listone sono tutti stagione-scoped
— `season.id` vale `'2026-27'` e non conosce nessuna lega.

Questo documento specifica **solo A**. B e C avranno il loro.

---

## 1. Il difetto è triplo, e uno solo si vede

L'utente ne ha visto uno: «non lo trovo nell'interfaccia». È vero, ed è il primo.
Gli altri due sarebbero scattati subito dopo aver messo un bottone.

### 1.1 Irraggiungibilità

`Onboarding` è l'unico chiamante dei tre canali `listone.*` — `Onboarding.tsx:40`,
`:43`, `:62` — e `App.tsx:82` lo rende soltanto quando `dataset.list` risponde con
zero stagioni. È un cancello a senso unico: importata la prima stagione, la
schermata non ricompare mai e l'import XLSX diventa irraggiungibile.

`dataset.import` sta peggio: l'handler esiste (`handlers.ts:194`) e **non ha mai
avuto nessun chiamante nel renderer**. Si invoca solo da DevTools, come documenta
`docs/dimostrazione.md:157`.

Il parser non c'entra. Eseguito sui file veri legge 524 righe su 524 dal listone
2026-27 e 532 su 532 dal 2025-26, zero scarti e zero duplicati; e rifiuta
correttamente un file di statistiche nominando le sei colonne che gli mancano.

### 1.2 La guardia globale — invariante 17

`refuseIfFrozen` (`dataset-import.ts:129-136`) esegue

```sql
select id from league where status in ('auction','review','closed')
```

su **tutto il database**: non filtra per lega e non filtra per stagione. Basta una
lega qualsiasi in uno di quei tre stati e ogni import di ogni stagione è rifiutato.

`closed` è lo stato normale di ogni asta finita. Quindi, come scritto oggi,
l'invariante 17 rende l'import **impossibile per sempre a partire dalla prima asta
chiusa** — e sul database di sviluppo scatta già, perché la lega 3 è in `auction`.

Il messaggio che l'utente legge è `'Non puoi aggiornare il listone durante un'asta.'`
(`errors.ts:125`), che a lega `closed` è anche falso: nessuna asta è in corso.

**La motivazione dell'invariante non copre `closed`.** Il documento 4 §6 la
giustifica così: «Cambiare le quotazioni mentre si riconciliano i prezzi pagati è
sbagliato quanto farlo durante l'asta» (`04-pipeline-dati.md:376`). Riconciliare i
prezzi *è* la revisione. In `closed` non si riconcilia più niente: il resoconto è
cristallizzato in un file con la propria impronta, che un import non può toccare.

Lo stesso §6 dice che l'XLSX «serve ad aggiornare le quotazioni a mercato aperto
senza rigenerare il dataset» e che «un giocatore ceduto all'estero a fine agosto
sparisce dal listone di settembre». Il reimport era progettato fin dall'inizio.
L'invariante lo bloccava e l'interfaccia non lo esponeva.

### 1.3 Il no-op silenzioso fra le due strade

`listone-import.ts:247` scrive `datasetVersion: 'xlsx'` in inserimento, con il
commento che spiega perché: «No manifest was involved, and saying 'v1' would claim
otherwise». Il ramo `onConflictDoUpdate` accanto imposta soltanto
`{ source: 'xlsx', importedAt: now }` e **lascia `dataset_version` com'era**.

La ragione è scritta e vale in tutti e due i rami; è applicata in uno solo.

Conseguenza: su una stagione già installata da dataset, dopo un import XLSX la
colonna resta `'v1'`. `dataset-import.ts:172-190` confronta
`installed?.version === entry.version`, trova `'v1' === 'v1'`, risponde
`upToDate: true` con `backup: null` e zero scritture. Non esiste nessuna forzatura:
l'input del canale è `{ dir, seasonId? }` e basta.

Una sezione «rigenera» che chiamasse quel canale non farebbe niente, **e lo direbbe
come se avesse funzionato**.

---

## 2. La decisione centrale: l'anteprima è la rete di sicurezza

C'è un rischio in questo lavoro che non si può misurare prima di gennaio.

L'upsert dei giocatori poggia su `UNIQUE (season_id, source_id)`, cioè
sull'ipotesi che Fantacalcio.it non rinumeri i giocatori. La prova che sostiene
quell'ipotesi — «0 Id cambiati su 589», `05-roadmap-claude-code.md:399` — è stata
fatta **fra stagioni diverse**, e `tools/dataset/verify-ids.ts` prende i listoni
«in chronological order». **Dentro una stagione non esiste nessuna misura, e non
esiste nemmeno un secondo file su cui farla**: `tools/dataset/input/` contiene otto
file, uno di quotazioni e uno di statistiche per ciascuna delle quattro annate.

Se a gennaio il listone arrivasse rinumerato, l'import inserirebbe 524 righe nuove
e marcherebbe `delisted_at` sull'intero campionato, in una transazione sola e senza
fallire. Ogni acquisto continuerebbe a puntare a righe ormai delistate.

**Il rimedio è spostare il confronto prima della scrittura.** I contatori
`added / updated / delisted / restored` esistono già: `listone-import.ts:220-223`
li dichiara dentro `importListone`, li riempie durante la transazione e li
restituisce nel rapporto — cioè *dopo* aver scritto. `previewListone`
(`listone-import.ts:171-193`) non li calcola: torna colonne, righe valide, scarti e
duplicati, e legge già il database per `installedSeasons(ctx.db)`.

Il diff va nell'anteprima. Un listone normale mostrerà `+9 / −12`; uno rinumerato
mostrerà `+524 / −524`. Un disastro invisibile diventa un numero che salta
all'occhio, e costa una query che l'anteprima fa già.

Non elimina il rischio — nessuno può, prima di gennaio. Lo rende visibile
nell'unico momento in cui è ancora reversibile.

---

## 3. Cosa si costruisce

### 3.1 Dove

`/impostazioni/dati`, sottorotta di Impostazioni.

Non è una scelta nuova: il documento 2 §3 assegna a Impostazioni quattro
sottosezioni — Dati, Aggiornamenti, Aspetto, Backup (`02-flussi-e-schermate.md:117-122`)
— e il §4.12 scrive «**Impostazioni → Dati.** Versione del listone installata,
data, numero di giocatori. […] Sotto, il bottone per importare un XLSX»
(`02-flussi-e-schermate.md:331`). Era progettata e non costruita.

`SettingsView.tsx` è 228 righe con **una** sola `<section>` e un solo `<h2>`
(`Aggiornamenti`), dentro un `max-w-4xl` scritto a mano: non ha nessuna struttura
per più sezioni, nessuna navigazione interna, nessun sotto-instradamento. La
sotto-navigazione va aggiunta.

**Fuori ambito, dichiarato:** il commento di `SettingsView.tsx:15-19` dice che la
sezione Dati «chiede la chiave API con la quota residua, che è T19 e non esiste».
Quella metà resta fuori: non esiste né un canale `app.settings.*` né una tabella
di impostazioni — la ricerca su `settings` in `contracts.ts` dà zero. A costruisce
la metà dell'import, non quella della chiave.

### 3.2 Le tre schermate del flusso

**A riposo.** Stagione installata, versione, data, numero di giocatori, quanti
marcati `delisted_at`. Due bottoni: *Importa un listone XLSX* e *Importa un dataset
completo*.

**In anteprima.** Le colonne riconosciute e quelle ignorate — `Diff.` e `Diff.M`,
che il file ha e l'app non usa: 13 intestazioni nel file contro 11 in
`QUOTAZIONI_COLUMNS` — le righe valide, gli scarti, i duplicati, **e il confronto
col listone installato**: quanti nuovi, quanti aggiornati, chi sparisce, con i nomi.

**Nel resoconto.** Cos'è cambiato davvero, e **quali squadre avevano in rosa i
giocatori spariti**: una join fra `purchase` e `player.delisted_at`, raggruppata per
`fanta_team`.

Quest'ultimo punto è il confine con B, e va detto esplicitamente. Il rapporto
per squadra vive **dentro il resoconto di un import**, che è il momento in cui la
notizia nasce. La vista permanente «lo stato delle rose rispetto al listone
corrente», e ogni conseguenza — svincolo, rimborso, riacquisto — è B.

### 3.3 L'estrazione da Onboarding

`Onboarding` non è riusabile: rende il proprio `Frame` a tutto schermo
(`Onboarding.tsx:233-239`, `min-h-screen`) e chiude con un `onDone` che serve solo
a rifare la query. Il flusso `pick → preview → conferma → report` va estratto in un
componente condiviso che entrambi montano.

Oggi quel flusso esiste in due copie quasi identiche — `Onboarding` per il listone
e `useImportSession` per lo snapshot. A ne toglie una, non ne aggiunge una terza.

### 3.4 La guardia riscritta

`refuseIfFrozen` prende la stagione e guarda due stati invece di tre:

```
select id from league where season_id = ? and status in ('auction','review')
```

Restano i due casi che la motivazione del documento 4 §6 nomina davvero. Il
messaggio va riscritto: quello attuale parla di un'asta anche quando non ce n'è una.

**`previewListone` deve chiamarla.** Oggi non lo fa: l'anteprima riesce, il bottone
resta acceso — `canImport` a `Onboarding.tsx:71` non conosce lo stato delle leghe —
e la conferma fallisce. Nell'onboarding è irraggiungibile, perché zero stagioni
implica zero leghe (`league.season_id` ha una FK su `season`); **in una sezione
permanente diventa raggiungibile al primo tentativo**. Il bottone si spegne con la
ragione scritta accanto, e il servizio ricontrolla comunque: è la regola 2 del
CLAUDE.md, l'interfaccia disabilita per cortesia e il servizio rivalida sempre.

Le due chiamate dentro `importListone` e `importDataset` restano due, prima e dentro
la transazione, per la ragione che il docblock già spiega: fra le due c'è un `await`
sul backup, `ipcMain.handle` non serializza le invoke, e una guardia separata dalla
sua scrittura da un'attesa protegge il passato.

**Ma la prima delle due deve spostarsi.** `importDataset` chiama `refuseIfFrozen(db)`
a `dataset-import.ts:145`, cioè **prima** di `readManifest` alla 147 — e la stagione
non si conosce finché il manifest non è letto: `importDataset` ne importa una sola,
quella nominata da `seasonId` oppure l'ultima del manifest
(`dataset-import.ts:151-154`). Per filtrare per stagione, la prima chiamata va dopo
la risoluzione della stagione. L'intenzione del docblock è salva: si rifiuta ancora
prima del backup, che arriva molto dopo. Cambia solo che un manifest illeggibile ora
si annuncia prima di un blocco, il che è giusto — sono due errori diversi e il primo
è più vicino alla causa. In `importListone` non cambia niente: `seasonId` è un
argomento del canale e si conosce subito.

**E l'anteprima controlla una stagione che potresti non scegliere.** `previewListone`
conosce solo `seasonGuess`, ricavato dal nome del file, mentre la stagione vera la
scegli tu al momento della conferma. Quindi il controllo dell'anteprima è una
cortesia sulla stagione indovinata, e quello del servizio è l'unico autorevole. È la
regola 2 del CLAUDE.md nella sua forma più letterale: se sono d'accordo il bottone è
spento con la ragione scritta, se dissentono vince il servizio e l'errore si vede.

### 3.5 Il no-op riparato

Due modifiche, che rispondono a due bisogni diversi:

1. `onConflictDoUpdate` di `season` imposta anche `datasetVersion: 'xlsx'`. È la
   correzione: la ragione scritta a `listone-import.ts:246-247` vale in entrambi i rami.
2. `dataset.import` accetta una forzatura esplicita, perché una sezione che si
   chiama «rigenera» deve poter riscrivere anche una versione identica — dopo un
   ripristino, dopo un dubbio. Senza, l'unica risposta possibile a «rifallo» è
   «è già aggiornato».

### 3.6 Il selettore di cartella

`dataset.import` prende `dir`, la cartella di un `manifest.json`. Non esiste un
`dataset.pick`: `listone.pick` apre un dialogo filtrato su `extensions: ['xlsx']`
(`main/index.ts:216`). Serve un canale nuovo che apra un selettore di cartella, e
la funzione va iniettata in `HandlerContext` accanto a `chooseXlsx` — `dialog` lo
importa solo `index.ts`, che costruisce le porte e che `coverage.test.ts` non importa.

---

## 4. Cosa NON si costruisce

- **Il download del listone.** Il bottone «Scarica il listone» è
  `disabled` per costruzione (`Onboarding.tsx:108-110`) e resta tale: è T7b, e non
  esiste né URL, né token, né `fetch` nel main.
- **La chiave API con la quota.** T19, vedi §3.2.
- **Aspetto e Backup.** Le altre due sottosezioni del documento 2 §3. La
  sotto-navigazione le prevede come voci inerti — `AppShell.tsx:157-169` ha già il
  ramo che disegna una sezione annunciata e non attiva, oggi codice morto perché
  tutte e sei le `SECTIONS` hanno `ready: true`.
- **Qualunque conseguenza di uno svincolo.** È B.

---

## 5. File toccati

| File | Modifica |
|---|---|
| `src/shared/domain.ts` | Il diff fra due listoni come funzione pura |
| `src/shared/domain.test.ts` | Le sue prove, incluso il caso rinumerato |
| `src/shared/contracts.ts` | Diff in `listonePreview`; `dataset.pick`; forzatura su `dataset.import` |
| `src/shared/errors.ts` | Il messaggio di `DATASET_LOCKED` |
| `src/main/services/listone-import.ts` | Anteprima che confronta e che chiama la guardia; `datasetVersion` in conflitto |
| `src/main/services/dataset-import.ts` | `refuseIfFrozen(db, seasonId)`, due stati; forzatura |
| `src/main/ipc/handlers.ts` | Gli handler nuovi |
| `src/main/index.ts` | L'iniezione del selettore di cartella |
| `src/renderer/src/features/settings/SettingsView.tsx` | Sotto-navigazione |
| `src/renderer/src/features/settings/DataSection.tsx` | Nuovo |
| `src/renderer/src/features/data/ImportFlow.tsx` | Nuovo, estratto da `Onboarding` |
| `src/renderer/src/features/data/Onboarding.tsx` | Monta `ImportFlow` |
| `src/renderer/src/App.tsx` | La sottorotta |
| `docs/01-scope-e-modello-dati.md` | Invariante 17 |
| `docs/02-flussi-e-schermate.md` | §4.12, da progettato a fatto |
| `docs/04-pipeline-dati.md` | §6, la regola del blocco |

`src/main/ipc/coverage.test.ts` non si modifica ma **fallirà** finché ogni canale
nuovo non sta in tutte e due le liste: confronta `Object.keys(contracts)` con
`Object.keys(handlers)` nei due versi. È l'unico test che questo lavoro tocca di
sicuro, ed è il comportamento voluto.

---

## 6. Come si verifica

**Il guardrail.** I test girano su Node e non possono importare `better-sqlite3`.
Quindi:

- **Il diff con Vitest**, perché è una funzione pura di `domain.ts`. Poi `/muta`:
  una guardia che non scatta mai è indistinguibile da un dato sempre pulito.
  Il fissato va preso dal dataset vero — `domain.ts` è puro e si esegue su
  `tools/dataset/output/2026-27/v1.json.gz` con `node --experimental-strip-types`.
- **I due servizi con `/prova-servizio`**, contro un database di scorta sotto l'ABI
  di Electron. Le prove che contano: un secondo import identico, un import con
  giocatori mancanti, **un import con gli id rinumerati** — che è il caso che
  nessuno ha mai esercitato — e la guardia nei due versi, cioè che rifiuti con una
  lega della stessa stagione in `auction` e che **accetti** con una lega `closed`.
  Il verso che accetta è quello che oggi non esiste, ed è quello che si dimentica.
- **`ctx` prima di chiamare.** `previewListone` legge `readGrid` e `importListone`
  legge anche `backup`: un harness che passa `ctx as any` li lascia `undefined`,
  `read()` converte l'eccezione in `XLSX_UNREADABLE`, e un listone valido viene
  dichiarato illeggibile. Elencare cosa il servizio legge da `ctx` prima di
  eseguirlo.
- **L'interfaccia si guarda, non si testa.** Niente test sull'interfaccia in v1. Si
  esegue `bash .claude/skills/prova-pacchetto/run.sh dev` e si legge il DOM. I
  dialoghi nativi bloccano il thread e da DevTools non si chiudono: si prova il
  servizio dietro il dialogo, che riceve il percorso come argomento.

**Su una copia del database.** `cp -R` di `userData` in `<dir> (dev)` e
`--user-data-dir`: ogni import fa un backup e `BACKUPS_KEPT` vale 10
(`backup.ts:23`), quindi dieci prove sul database vero porterebbero via ogni backup
precedente.

---

## 7. Cosa resta aperto per B e C

Registrato qui perché non vada perso, non perché appartenga ad A.

- **`purchase` ha `UNIQUE (league_id, player_id)`** (`idx_purchase_player`). Un
  giocatore svincolato e ricomprato nella stessa lega non può avere due righe.
  È la decisione di modello dati centrale di B.
- **`delisted_at` è un timestamp e basta**: dice «non è in questo listone» e non
  distingue chi è ancora in Serie A da chi è uscito dal campionato. B chiede
  percentuali di rimborso diverse per i due casi, quindi la ragione va conservata
  al momento dello svincolo — non ricalcolata dopo, perché `delisted_at` si azzera
  da solo se il giocatore rientra in un listone successivo.
- **Gli stati della lega sono cinque con un solo arco all'indietro**
  (`domain.ts:342-348`, `closed → review`). Non esiste nessuno stato in cui una
  seconda asta possa vivere.
- **I crediti non sono una colonna**: `rosterState` li ricalcola come
  `budget − Σ price`. Un rimborso parziale non è esprimibile come somma di prezzi.
- **L'invariante 16 congela le regole da `auction` in poi.** Le regole nuove di B
  servono a gennaio, cioè a lega `closed`: o nascono congelate ad agosto, o vivono
  sull'entità della finestra di riparazione invece che su `league` — e allora
  l'invariante 16 resta vera parola per parola, perché parla di sei colonne di
  `league` che non sono quelle.
- **`PlansView.tsx:551` è l'unico punto dell'app in cui `delisted` cambia un
  comportamento** invece di essere solo disegnato: i suggerimenti di casella lo
  filtrano. È il precedente da guardare per B.
