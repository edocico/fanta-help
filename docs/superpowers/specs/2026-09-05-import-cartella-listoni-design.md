# Import di una cartella di listoni

Design approvato il 2026-09-05. Nasce da una domanda dell'utente durante la
prova della sezione Dati, non da un task della roadmap.

---

## 0. La domanda, e perché merita una risposta e non una spiegazione

L'utente ha scaricato da Fantacalcio.it otto file — `Quotazioni_*.xlsx` e
`Statistiche_*.xlsx` per quattro stagioni, dal 2023-24 al 2026-27 — li ha messi
in una cartella, e ha premuto «Importa un dataset completo». L'app ha risposto
che il manifest non si legge, il che era vero e inutile.

Poi ha chiesto la cosa giusta:

> «perché non si può fare in modo di importare tutta la cartella con tutti i
> listoni anno corrente e precedenti e le statistiche? immagina un utente che
> avvia per la prima volta»

E ha aggiunto il seguito, che è la metà che conta:

> «poi l'anno prossimo basterà importare quotazioni 2027/2028 e statistiche
> 2027/2028»

Il primo avvio e l'anno prossimo sono lo stesso gesto ripetuto. Oggi il primo
non esiste e il secondo passerebbe dal terminale.

---

## 1. Perché sembrava vietato, e perché non lo è

Il `CLAUDE.md` ha due regole che sembrano ostare:

> **Non fare corrispondenze di nomi a runtime.** L'identità tra fonti si risolve
> offline e viaggia in `player_external_id`.

> **Non scrivere scraper.** Le fonti si scaricano a mano e lo script legge file
> locali.

La seconda non è in gioco: i file li scarica l'utente a mano, che è
letteralmente il caso previsto.

La prima non copre questo caso, e la prova sta nel codice.

**L'aggancio fra Quotazioni e Statistiche è un confronto fra interi.** In
`tools/dataset/build.ts:278` è `keyBySourceId.get(row.sourceId)`, con la mappa
costruita a `build.ts:233` come `fc-<sourceId>` e nient'altro. Sono lo **stesso
file** di Fantacalcio.it, con la **stessa colonna `Id`**.

**Le funzioni che fanno corrispondenze di nomi vivono tutte in
`tools/dataset/matching.ts`**, che esporta `mapClubs` e `matchWithinClub`. Hanno
quattro chiamanti in tutto — `build.ts:392`, `:422`, `:516`, `:536` — e
verificando cosa li circonda, non il numero di riga:

- la 392 sta dentro `for (const season of fbref.seasons)`;
- la 516 sta subito dopo `readApiFootball(join(INPUT, 'api-football'))`;
- la 422 e la 536 sono dentro quegli stessi due blocchi.

**Zero chiamate nella parte che legge Fantacalcio.it.** E il documento 1 lo dice
nel titolo della sezione che quella regola motiva: «Identità tra fonti
**diverse**» (`docs/01-scope-e-modello-dati.md:117`). Qui la fonte è una sola.

---

## 2. Cosa si ottiene, misurato sui file veri

Rifatto a mano sugli otto file dell'utente, senza toccare un solo nome. La
cartella è `fanta-help-dati`, e dirlo non è pedanteria: `tools/dataset/input`
ha gli **stessi otto nomi** e due file diversi, e dà un'altra terna — 524, 1417,
1151. Vedi il §7.

| | |
|---|---|
| giocatori nel listone 2026-27 | 531 |
| righe di statistica agganciate | **1413** |
| giocatori con almeno una stagione passata | **407** |
| senza storico | 124 |
| tempo di lettura | 345 ms |

Oggi la strada XLSX ne consegna **zero**: `listone-import.ts:450` dice per
esteso «Zero means the performance columns stay empty».

In più, due cose che l'import di un file solo non può dare e questo sì, perché
sono funzioni pure del listone intero: le **sigle delle squadre**, che oggi
restano `null` (`listone-import.ts:312`) non perché non si sappiano ma perché si
legge un file solo — `teamCodes` a `build.ts:128` le ricava; e i **rigoristi
designati**, dedotti da `penaltiesTaken >= 3` sull'ultima stagione passata
(`build.ts:577-582`), nove giocatori sul dataset attuale.

**Questo capoverso è stato corretto**: vedi il riquadro in fondo al §2. Quelle due
cose la cartella le rende *derivabili*, e la rotta costruita non le deriva.

### La scoperta che rende la domanda più forte di come è stata posta

**Sui dati che l'utente ha in mano, questa strada porta esattamente lo stesso
contenuto del dataset compilato.** Non «quasi»: `tools/dataset/output/2026-27/v1.json.gz`
dichiara `hasFbref: false`, e contiene zero `fullName`, zero `birthYear`, zero
`externalIds`, zero `minutes`. Gli stadi FBref e API-Football non sono mai stati
eseguiti, e nel database di sviluppo `player_external_id` ha **zero righe**.

Quindi oggi la differenza informativa fra la strada che richiede il terminale e
quella che stiamo per costruire è **nulla**. La differenza è che una l'utente la
può fare e l'altra no.

> **Correzione misurata a lavoro finito — 6 settembre 2026, task 8.**
> Le due frasi qui sopra sono **false**, e lo sono per un motivo che questo
> paragrafo aveva già in mano due capoversi prima. Il ragionamento — «FBref non
> è mai girato, quindi il dataset compilato non porta niente che la cartella non
> porti» — è giusto **per FBref** e basta, e generalizzarlo a tutto il dataset è
> stato l'errore. Il dataset compilato porta **due** cose in più, e nessuna delle
> due viene da FBref:
>
> - le **sigle delle squadre**. `tools/dataset/build.ts:128-129` fa
>   `code: name.slice(0, 3).toUpperCase()`, senza nessuno stadio facoltativo di
>   mezzo. La rotta cartella scrive `code: null`
>   (`src/main/services/folder-import.ts`, `teams: […].map(name => ({ name, code: null }))`),
>   e undici punti del codice scrivono `teamCode ?? teamName` — nove in sei viste
>   del renderer, due in `auction.ts`, che serve le altre due — quindi con la sola
>   cartella si legge il nome per esteso ovunque l'app stampi la squadra di un
>   giocatore, e la sezione «Squadre» del
>   riquadro `?`, che si costruisce da chi ha una sigla, sparisce;
> - i **rigoristi designati**. `build.ts:577-582` riempie `derivedTakers` da
>   `penaltiesTaken >= 3` delle Statistiche di Fantacalcio.it — la colonna `Rc`,
>   che la cartella legge e scrive in `player_season_stat` come tutte le altre —
>   e `build.ts:606` scrive `penaltyTaker`. La rotta cartella non deriva niente:
>   `player.penalty_taker` resta a zero, e il filtro «rigoristi» della vista
>   Giocatori, il glifo `◉` e la riga «Tira i rigori.» del dettaglio non trovano
>   nessuno.
>
> Cade con esse anche la frase in cima a questo §2 che dava quelle due cose per
> acquisite alla strada nuova («due cose che l'import di un file solo non può
> dare e questo sì»): erano *derivabili* da una cartella, non *derivate*. Non
> sono mai diventate una decisione del §4 né un task, e l'implementazione le
> lascia fuori di proposito — `writeSeason` chiamata con `detail: 'listone'`
> scrive le undici colonne che un foglio porta e non tocca le altre, che è la
> cosa giusta perché è anche ciò che protegge i campi del dataset da un reimport
> XLSX. Derivarle resta possibile e non è stato fatto.
>
> **La decisione però regge, e regge sulla seconda metà della frase**: l'altra
> strada l'utente non la può fare comunque. Una cartella che dà lo storico e non
> dà le sigle è incomparabilmente meglio di un dataset che l'utente non sa
> generare. Quello che cambia non è la scelta, è cosa l'interfaccia deve dire: la
> schermata Dati e il documento 4 §6 elencano oggi le due mancanze per nome
> invece di dichiarare un'equivalenza.

---

## 3. La mina, che il seguito della domanda ha fatto emergere

`src/main/services/dataset-import.ts:422-425` cancella le statistiche prima di
riscriverle, e le cancella **per sola `identityKey`**:

```ts
const statKeys = [...new Set(data.stats.map((s) => s.identityKey))]
for (const batch of chunked(statKeys)) {
  tx.delete(playerSeasonStat).where(inArray(playerSeasonStat.identityKey, batch)).run()
}
```

Nessun filtro sulla stagione. **Oggi è corretto**, perché il dataset compilato
porta tutta la storia di ogni giocatore in un file solo: si cancella tutto di
quel giocatore e si reinserisce tutto. Il commento sopra lo dichiara: «the table
only ever grows».

Nel gesto che l'utente descrive — a settembre 2027 dare solo
`Quotazioni_2027_28` e `Statistiche_2027_28` — quel `delete` toglierebbe **ogni
riga di ogni stagione** dei giocatori presenti nel file e ne rimetterebbe una
sola. Quattro anni di storico spariti, in una transazione, senza errori, con un
resoconto che dichiara successo perché ha scritto esattamente le righe che il
file conteneva.

**Non si vede provandolo con la pipeline**, perché la pipeline non produce mai un
file parziale. Si vede solo pensando al caso che l'utente ha descritto.

Il rimedio è cancellare per **`(identityKey, seasonId)`**. Sul dataset completo i
due insiemi coincidono, quindi per la strada di oggi non cambia niente; su un
import parziale è la differenza fra funzionare e cancellare. **Va fatto per
primo**, perché è la fondazione su cui poggia l'additività di tutto il resto — e
il commento «the table only ever grows» va riscritto, perché diventa vero per
una ragione diversa da quella che dice.

---

## 4. Le decisioni prese

**Una stagione installata, quattro di storico.** In `season` entra solo il
listone più recente trovato nella cartella. Le statistiche di ogni annata si
appendono ai giocatori. È già la forma che il database ha: `player_season_stat`
non ha chiave esterna su `season_id`, e lo schema dice perché
(`src/main/db/schema.ts:161-163`): «the statistics cover seasons that have no row
in `season`». Lo storico si legge per `identityKey` senza consultare `season`
(`src/main/ipc/handlers.ts:292-313`).

L'alternativa — quattro stagioni installate — sveglia la trappola registrata nel
`CLAUDE.md`: `identity_key` è la stessa in ogni stagione, quindi ogni ricerca che
risolve un giocatore da una chiave dovrebbe filtrare anche per stagione, e con
una stagione sola nel database di sviluppo la query sbagliata dà comunque la
risposta giusta. Dei listoni vecchi servirebbero solo i nomi, che le Statistiche
portano già.

**Una rotta nuova, non un'estensione.** Le due esistenti hanno ciascuna una
promessa scritta nel proprio docblock e nessuna delle due è questa:
`listone-import.ts:30-42` dichiara di non toccare le statistiche, e
`dataset.import` pretende un manifest. Riusa invece `readGrid`, che è già
iniettato via `ctx`.

**Il selettore di cartella si riusa a metà, e la metà che non si riusa è il
titolo.** `chooseDir` esiste (`src/main/index.ts`), ma il dialogo che apre si
intitola «Scegli la cartella del dataset» — falso per una cartella di listoni, ed
è testo che l'utente legge. Il rimedio è dare a `chooseDir` il titolo come
argomento e lasciare che i due canali passino ciascuno il proprio: la funzione
resta una, le due stringhe restano nel main, e il renderer continua a non
nominare né percorsi né testi di sistema.

**«Il listone più recente» vuol dire il massimo di `seasonFromFilename`**
(`src/shared/listone.ts`), che torna la forma `2026-27` e ordina correttamente
come stringa perché il primo campo è l'anno a quattro cifre. Quella funzione ha
già le due guardie che servono: rifiuta una cifra dentro una sequenza più lunga —
o un nome con dentro un timestamp d'export si leggerebbe come una stagione — e
rifiuta una coppia che non è consecutiva. Se **nessun** file dà una stagione, la
cartella non è una cartella di listoni e l'import si rifiuta prima di leggere
altro.

**Un terzo valore di `season.source`.** Così la schermata Dati può dire «hai
importato una cartella di XLSX, ecco cosa non contiene» invece di lasciarlo
scoprire. `season.source` è un enum di Drizzle senza `check()` e nel contratto è
`z.string()`: costa una riga.

**Le Quotazioni sono obbligatorie, le Statistiche no.** Un file di quotazioni
illeggibile ferma tutto; una statistica illeggibile si salta, e l'anteprima dice
quale e cosa si perde. La pipeline può permettersi «o è pulito o non esce» perché
la guarda una persona al terminale; l'app ha l'anteprima. Gli otto codici `XLSX_*`
di `errors.ts` sono scritti per «il file» e dovranno dire **quale**.

**Il giorno che un `Id` cambia**, l'anteprima lo **conta e lo dice** — «N senza
storico, di cui M col nome già visto in una stagione passata» — importa lo
stesso, e non aggancia niente per nome. È l'unico punto in cui un nome verrebbe
sfiorato, e serve a *dire*, non a decidere: la regola resta intatta. Misurato sui
file dell'utente i casi sono zero e `overrides.json` è vuoto, ma una strada senza
uscita è indistinguibile da una rotta il giorno che scatta.

---

## 5. Cosa vede l'utente

Nella schermata Dati, due strade in evidenza e una in fondo:

- **Importa una cartella** — quotazioni più storico. Il primo avvio e ogni
  settembre.
- **Importa un listone XLSX** — solo quotazioni. Gennaio, quando lo storico non
  serve e si aggiornano le quotazioni a mercato aperto: è il caso che il
  documento 4 §6 già descrive per quella strada.
- *Dataset compilato*, più in basso, detto per quello che è: la strada che un
  giorno porterà i dati FBref, e che oggi chiede il terminale senza dare nulla in
  più. **«Senza dare nulla in più» è falso**, ed è la stessa affermazione
  corretta in fondo al §2: oggi dà anche le sigle delle squadre e i rigoristi
  designati, che non vengono da FBref. Il testo che l'app stampa qui è stato
  riscritto di conseguenza; l'ordine — dataset in fondo — non cambia.

**L'anteprima prima di scrivere**, con la stessa forma di quella del file
singolo: quali file ha trovato e quali ha ignorato, quante stagioni di storico,
quanti giocatori l'avranno e quanti no, e il confronto col listone installato —
lo stesso `listoneDiff` che già alimenta l'altra strada.

---

## 6. Dove va il codice

| Dove | Cosa | Perché lì |
|---|---|---|
| `src/shared/` | Lo schema zod del foglio Statistiche, accanto a quello delle Quotazioni | È puro, quindi Vitest lo esercita e `/muta` può romperlo apposta |
| `src/main/services/` | Il servizio della cartella | Il database vive solo nel main |
| `src/shared/contracts.ts` | Un canale nuovo per l'import, uno per il selettore | Il renderer non nomina mai un percorso suo |
| `src/main/index.ts` | `chooseDir` prende il titolo come argomento | Un dialogo intitolato «cartella del dataset» su una cartella di listoni mentirebbe |

L'unica cosa che manca davvero in `src/` è lo schema delle Statistiche —
circa cinquanta righe di zod puro su un `Sheet`, che oggi vivono in
`tools/dataset/fantacalcio.ts:35-85`. `src/shared/listone.ts:40` esporta `cell`
proprio per accoglierle.

---

## 7. Come si verifica

**I numeri misurati sono il test.** Su quegli otto file l'import deve produrre
1413 righe di statistica, 407 giocatori con storico e 124 senza. Se non tornano è
sbagliato anche se compila — è la regola del `CLAUDE.md`: «i numeri nei documenti
sono specifiche eseguibili».

**Ma su *quali* otto file.** Ce ne sono due cartelle con gli stessi otto nomi, e
sei file su otto identici: differiscono solo le due del 2026-27, che sono proprio
quelle che decidono chi entra e chi no. Misurate con `previewFolder`, il servizio
vero:

| | `fanta-help-dati` | `tools/dataset/input` |
|---|---|---|
| giocatori nel listone 2026-27 | 531 | 524 |
| righe di statistica lette | 2599 | 2568 |
| righe tenute | **1413** | **1417** |
| righe scartate | 1186 | 1151 |
| con storico / senza | 407 / 124 | 416 / 108 |

Nessuna delle due terne è sbagliata: sono due popolazioni. Un numero preso
dall'una e verificato sull'altra fallisce senza che nulla sia rotto, ed è successo
in questo piano.

- **Lo schema delle Statistiche con Vitest**, perché è puro, poi `/muta`.
- **Il servizio con `/prova-servizio`**, e la prova che conta è **l'additività**:
  importare due stagioni separatamente e verificare che la seconda non cancelli
  la prima. È la mina del §3 vista dal lato in cui si manifesta.
- **Il caso di una `Statistiche` illeggibile**, che deve degradare invece di
  fermare tutto.

---

## 8. Cosa non farà, mai

- **Nessuna corrispondenza di nomi.** I nomi si contano e si riportano.
- **Niente sha256 e niente manifest**: non c'è nulla contro cui verificarli, e il
  manifest della pipeline non è una difesa contro un file ostile — sta nella
  stessa cartella che l'utente ha scelto.
- **Niente FBref e niente API-Football.** Restano nella pipeline, che è il posto
  giusto: sono le fonti *diverse*, e la loro identità si risolve guardandola.
- **Niente `fullName`, `birthYear`, minuti, titolarità e clean sheet.** Vengono
  solo da FBref. Già nullable, già nascosti dall'interfaccia quando `has_fbref` è
  falso — e già assenti dal dataset installato oggi.
