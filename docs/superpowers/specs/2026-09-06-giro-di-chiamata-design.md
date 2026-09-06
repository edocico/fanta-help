# Il giro di chiamata

Design approvato il 2026-09-06. Nasce da una richiesta dell'utente, non da un
task della roadmap. Sviluppato sul ramo `t28-giro-di-chiamata`, che parte da
`main` e corre in parallelo a `t27-import-cartella`.

---

## 0. La richiesta

> «una volta definito l'ordine di chiamata il giro si svolge reparto per reparto
> (ovvero prima tutte le squadre devono riempire gli slot dei portieri, poi tutti
> gli slot difensori e cosi via) quando una squadra riempie tutti gli slot di un
> certo reparto essa viene tirata fuori dal giro di chiamata fino al termine del
> asta per quel reparto e il giro di chiamta prosegue con le successive squadre
> ancora rimaste con slot liberi.
>
> la funzionalità che mi serve è una vista che durante la fase di asta il mio
> turno tra quanto si svolgerà (anche per i reparti successivi) in tempo reale
> adattandosi costantemente ai cambbiamenti che avvengo nell'asta»

E la precisazione che ha fissato l'unità di misura e la forma dei due numeri:

> «se stiamo chiamando i difensori voglio sapere, a condizioni attuali di quel
> momento preciso, tra quanti turni avrò la prossima chiamata dei difensori
> (salvo che io non abbia già completato quel reparto), sapere una volta che
> inizierà la chiamata dei centrocampisti dopo quanti turni avrò la chiamata del
> centrocampista, e così via anche per gli attaccanti.»

E la correzione che ha evitato l'errore di progetto peggiore possibile:

> «ma l'ordine di chiamata non lo deduci da chi ha acquistato in un determinato
> turno, perché in un'asta uno può chiamare ma poi l'acquisto andare a qualcun
> altro, lo deduci da un ordine di partenza e di chiamata che viene dato prima
> della fase di asta»

Non è una sfumatura. Chi chiama e chi compra **possono** essere due squadre
diverse, e lo sono ogni volta che una chiamata viene rilanciata. Quanto spesso
succeda non lo dice nessun numero, e non per pigrizia: l'app registra chi
compra, non chi chiama, quindi la frequenza non sta da nessuna parte.
Un'implementazione che avesse fatto avanzare il puntatore sul compratore avrebbe
dato numeri plausibili, deterministici e sbagliati, e nessun test scritto senza
questa frase se ne sarebbe accorto.

---

## 1. Cosa esiste oggi

**Il turno esiste, ed è persistito.** `league.current_turn_team_id`
(`src/main/db/schema.ts:259`) tiene la squadra di turno e viaggia al renderer in
`auctionState` (`src/shared/contracts.ts:430`).

**L'ordine di chiamata esiste, ed è dichiarato tale.** `fanta_team.order_index`
(`src/main/db/schema.ts:304`), che il documento 1 §3 descrive senza mezzi
termini — «`is_mine` marca la tua, `order_index` definisce il turno»
(`docs/01-scope-e-modello-dati.md:145`).

**Il turno non sa cosa sia un reparto.** `stepTurn`
(`src/main/services/auction.ts:504`) avanza di un posto lungo `order_index` e si
avvolge, senza guardare se una squadra ha già chiuso un reparto. La freccia del
renderer fa lo stesso, e il commento sopra `nextTurn` in
`src/renderer/src/features/auction/AuctionView.tsx` dichiara che il non-saltare è
voluto: due risposte diverse a «chi è il prossimo» farebbero comportare la stessa
lega in due modi a seconda di chi ha mosso il turno.

**I due formati si comportano in modo opposto.** Nel `draft` il servizio avanza
il turno da solo dopo ogni assegnazione (`src/main/services/auction.ts:487`) e lo
riporta indietro con l'annullamento (`:561`). Nel formato `call` — quello di
questa richiesta — non avanza affatto: lo sposta l'utente con la freccia, che
chiama `setTurn` (`:583`). È la decisione del documento 2 §9
(`docs/02-flussi-e-schermate.md:462`):

> **Il turno nell'asta a chiamata si mostra ma non avanza da solo.** C'è una
> freccia per farlo avanzare a mano. Nel draft a turni avanza automaticamente
> dopo ogni assegnazione.

**Il giro per reparto non esiste da nessuna parte.** Non c'è colonna, non c'è
campo di contratto, non c'è funzione pura. L'unica cosa che in codice si avvicina
è `boardGrid` (`src/shared/domain.ts:1392`), che calcola
`columns[i].complete[role]` (`:1425`) — «questa squadra ha chiuso questo reparto»
— ma lo legge solo l'ombra grigia sulla board, e nessuno lo tratta come stato
dell'asta.

---

## 2. La regola, come l'ha dettata l'utente

1. L'ordine dei reparti è **fisso**: portieri, difensori, centrocampisti,
   attaccanti. Non è configurabile.
2. Un reparto finisce quando **tutte** le squadre hanno riempito i propri slot di
   quel reparto. Solo allora comincia il successivo.
3. Dentro un reparto le squadre chiamano seguendo `order_index`, ciclicamente.
4. Una squadra che ha riempito i propri slot di quel reparto **esce dal giro**
   fino alla fine del reparto, e viene saltata.
5. Il reparto nuovo comincia dalla squadra **successiva all'ultima che ha
   chiamato** nel reparto precedente. Il giro non si azzera.
6. Il primo reparto comincia dalla prima squadra dell'ordine, che è già quello
   che fa `startAuction` (`src/main/services/auction.ts:384`).
7. Ogni chiamata finisce con un acquisto. Chi ha chiamato e chi ha comprato
   possono essere squadre diverse.

L'utente ha scelto esplicitamente che **l'app calcoli e mostri, e nient'altro**:
non impedisce acquisti fuori reparto, non muove il turno, non arbitra. Registrare
resta il lavoro dell'app; le regole le fa rispettare il tavolo.

---

## 3. Perché non serve toccare né il database né il servizio

`auctionState` porta già tutto quello che il calcolo richiede
(`src/shared/contracts.ts:381` e `:417`): per ogni squadra `id`, `orderIndex`,
`isMine`, e il `roster` completo con `slotRole` e `sequence` di ogni acquisto;
più gli `slots` della lega e `currentTurnTeamId`.

Quindi: **nessun canale IPC nuovo, nessuna colonna nuova, nessuna riga toccata in
`auction.ts`.** Il lavoro è una funzione pura in `src/shared/domain.ts` più un
pannello nel renderer.

Tre conseguenze che vale la pena scrivere.

**Il calcolo si autocorregge.** Non c'è stato da mantenere e nessuna inversa da
scrivere: `undo` cancella la riga per davvero (`src/main/services/auction.ts:533`,
un delete e non un flag, per via dell'indice unico `(league_id, player_id)`),
quindi al rendering successivo il giro si ricalcola dal nulla e torna indietro da
sé. Uno stato persistito avrebbe avuto bisogno di un'inversa scritta a mano, che
è esattamente il difetto che `stepTurn` documenta di avere evitato tenendo `+1` e
`−1` nella stessa funzione.

**«In tempo reale» non richiede niente di nuovo.** La vista d'asta non si iscrive
a nessun canale di push: ogni scrittura risponde con lo stato intero e `absorb`
lo riscrive nella cache di TanStack Query. Il pannello si ridisegna a ogni
acquisto perché legge quello stesso stato.

**Il guardrail del progetto è rispettato per costruzione.** La funzione non tocca
SQLite, non importa `electron`, gira su Node sotto Vitest, e i suoi conteggi
possono finire nei documenti come specifiche eseguibili.

---

## 4. L'algoritmo

Ingressi, tutti ricavati da `auctionState`:

- `order`: le squadre ordinate per `orderIndex` crescente; `n` è quante sono.
- `slots[R]`: gli slot della lega per il ruolo `R`.
- `purchases`: tutte le righe di `roster` di tutte le squadre, appiattite in
  `{ teamId, role, sequence }` e ordinate per `sequence`.

**Gli slot riempiti si derivano dagli acquisti e non si ricevono.** `auctionTeam`
porta anche `filled` per ruolo, ma passare tutt'e due alla funzione creerebbe due
sorgenti della stessa verità che possono discordare. Dentro la funzione ce n'è
una sola.

### 4.1 La deduzione del reparto e del chiamante

```
startAt    = 0         // da dove apre il reparto in esame
lastCaller = null

per R in [P, D, C, A]:
    se slots[R] == 0: continua            // reparto senza slot: nessuna chiamata
    filled[t] = 0 per ogni t
    nelGiro(t) = filled[t] < slots[R]
    chiamate = purchases dove role == R   // gia' in ordine di sequence

    pointer = primo t da startAt in avanti (ciclico) con nelGiro(t)
    se pointer == null: continua          // nessuno ha slot in questo reparto

    per ogni p in chiamate:
        lastCaller = pointer
        filled[p.teamId] += 1             // il compratore, che puo' non essere il chiamante
        pointer = primo t dopo pointer (ciclico) con nelGiro(t)
        se pointer == null: esci dal ciclo // reparto chiuso

    se pointer == null:
        startAt = posizione dopo lastCaller (ciclica)
        continua                          // reparto chiuso: passa al successivo

    → REPARTO IN CORSO = R, CHIAMANTE = pointer

se nessun reparto e' in corso: l'asta e' finita
```

Il punto 7 della regola è tutto in due righe di questo ciclo: il puntatore
avanza su `order`, sempre; l'acquisto incrementa `filled` del **compratore**, che
può essere chiunque. Le due cose non si toccano mai.

### 4.2 I tre numeri

**Chiamate che restano nel reparto** — `Σ_t (slots[R] − filled[t])`.

**La tua prossima chiamata nel reparto in corso** — se sei ancora nel giro, il
numero di squadre nel giro incontrate partendo dal chiamante (incluso) fino a te
(escluso). Se il chiamante sei tu, è zero. Se hai già chiuso il reparto, non c'è
numero: c'è una constatazione.

**I reparti successivi** — servono due simulazioni in cascata, e la seconda ha
bisogno di sapere da chi comincerà il reparto, cioè chi farà l'ultima chiamata di
quello prima. Si simula il resto del reparto in corso a partire dal chiamante,
poi ogni reparto successivo a partire dalla squadra dopo l'ultima che ha
chiamato. Per ciascuno escono `startsIn` (fra quante chiamate comincia) e
`mineFromStart` (a che chiamata di quel reparto tocca a te, contata dall'inizio).

Il costo è la somma degli slot liberi di tutta la lega — al massimo qualche
centinaio di passi — quindi si ricalcola da zero a ogni rendering.

Il pannello mostra esattamente questi due numeri per ogni reparto futuro, e non
un terzo cumulativo: «comincia fra `startsIn`» e «tocca a te alla
`mineFromStart`-esima». Il cumulativo si ricava sommandoli, e stamparlo
accanto agli altri due darebbe tre numeri di cui uno ridondante su una riga che
ne regge due.

### 4.3 Lo zero, l'uno e l'ordinale

Il pannello scrive «fra 3» nel reparto in corso e «alla 4ª» in quelli futuri.
Sono **lo stesso numero** in due vesti, e senza dirlo qui l'implementazione lo
sbaglia di uno.

La funzione restituisce sempre **un conteggio di chiamate che precedono la tua**,
partendo da zero:

- `mineIn` per il reparto in corso — quante chiamate avvengono prima della tua.
  `0` vuol dire che il chiamante sei tu.
- `mineFromStart` per un reparto futuro — quante chiamate di *quel* reparto
  avvengono prima della tua, contate dalla sua prima. `0` vuol dire che quel
  reparto lo apri tu.

Il pannello li rende in due modi, e la conversione sta **nel componente, non
nella funzione**:

- reparto in corso → `fra N chiamate`, con `N == 0` che diventa `chiama ora` e
  `N == 1` che diventa `fra 1 chiamata`;
- reparto futuro → `tocca a te alla (N+1)ª chiamata`, con `N == 0` che diventa
  `apri tu il reparto`.

Una funzione pura che restituisse già l'ordinale renderebbe impossibile
distinguere «tocca a te per prima» da «non tocca a te», perché il primo caso
varrebbe `1` e il secondo `null` — due valori che un `if` distratto tratta
uguale. Contando da zero, `0` è un valore vero e `null` è l'assenza.

---

## 5. Cosa è esatto, cosa è un massimo, cosa è una proiezione

| Numero | Esattezza |
|---|---|
| Chiamate che restano in un reparto | **Esatto, e non cambierà mai.** È la somma degli slot liberi di quel reparto, e ogni chiamata ne consuma esattamente uno. Gli slot sono bloccati dall'apertura dell'asta (documento 2 §9, «il regolamento si blocca all'avvio dell'asta»), quindi il numero è fissato |
| Quando comincia un reparto successivo | **Esatto**, per lo stesso motivo: è la somma delle chiamate che restano nei reparti che lo precedono |
| Fra quante chiamate tocca a te nel reparto in corso | **Un massimo.** Chi si riempie prima di te esce dal giro e viene saltato, e questo può solo far arrivare il tuo turno **prima**, mai dopo |
| La tua chiamata in un reparto successivo | **Una proiezione.** L'unica cosa incerta è *da chi* comincerà quel reparto |

### Il fatto strutturale che regge la seconda riga

Una squadra che ha chiuso un reparto **non può vincere** una chiamata di quel
reparto: `checkPurchase` la ferma con `ROLE_SLOTS_FULL`
(`src/shared/domain.ts:666`). Quindi il vincitore di una chiamata è sempre una
delle squadre ancora nel giro, e quando ne resta una sola quella chiama e vince
tutto ciò che le manca.

Ne discende che il numero del reparto in corso **non può arrivare in ritardo**.
Chi si riempie esce dal giro e viene saltato; l'insieme delle squadre che ti
precedono può solo restringersi. È un limite superiore per costruzione, non per
fortuna.

### L'ipotesi, dichiarata

Per il quarto numero serve un'ipotesi, e ne basta una:

> **Ogni squadra farà tante chiamate quanti slot le restano nel reparto.**

È l'ipotesi neutra. Non favorisce nessuno, e come totale torna esatta, perché la
somma delle chiamate resta la somma degli slot liberi. Applicata anche al reparto
in corso dà lo stesso numero del conteggio diretto, quindi tutti i numeri del
pannello escono da **un modello solo** invece che da tre che possono
contraddirsi.

### Quanto costa l'ipotesi, misurato

Non è stata argomentata: è stata simulata. Lega di 12 squadre, slot `3/8/8/6`, la
mia squadra alla settima posizione, **20.000 aste per politica**, con tre modelli
diversi su chi vince una chiamata — vincitore uniforme fra chi è nel giro,
vincitore pesato sugli slot che gli mancano, e «metà delle volte compra chi ha
chiamato». Gli script sono usa e getta e non entrano nel repo; i numeri sì,
perché sono la specifica.

**Il numero del reparto in corso regge.** Reparto difensori, circa 1,9 milioni di
osservazioni:

| | difensori (8 slot) | portieri (3 slot) |
|---|---|---|
| esatto | **95,7%** | 86,8% |
| arriva **prima** del previsto | 4,3% | 13,2% |
| arriva **dopo** del previsto | **0,0%** | **0,0%** |
| errore mediano / massimo | 0 / 4 | 0 / 4 |

Lo zero della terza riga è il fatto strutturale di sopra, misurato.

**Il numero dei reparti successivi no.** L'ipotesi prevede che l'ultimo a
chiamare in un reparto sia sempre la dodicesima squadra e che la mia prima
chiamata sia sempre la 7ª. Misurato, sotto tutte e tre le politiche:

- l'ultimo a chiamare è distribuito su **tutte e 12 le squadre, ciascuna
  all'8–9%**, cioè quasi uniforme;
- la mia prima chiamata nei reparti successivi spazia **dalla 1ª alla 12ª**, con
  mediana 6–7.

Il punto esatto è dunque giusto **circa una volta su dodici**.

L'incertezza è limitata da un vincolo — il reparto dopo comincia dalla squadra
successiva a **una di quelle ancora nel giro adesso** — ma quella finestra è
stretta per poco tempo:

| squadre ancora nel giro | frazione del reparto difensori |
|---|---|
| ≤ 1, cioè previsione esatta | 1,9% |
| ≤ 3 | 6,6% |
| ≤ 6 | 15,4% |

### La decisione

Il numero puntuale **resta**, dichiarato esplicitamente come stima. È la scelta
dell'utente, presa dopo aver visto i numeri qui sopra:

> «è evidente che più si cerca di prevedere cosa succederà in futuro più il
> rischio di errore è alto, ma questo è accettabile in quanto la situazione può
> mutare costantemente»

Il che vincola il copy invece di lasciarlo libero. Un numero preciso viene creduto
più di uno vago, quindi la dichiarazione non può essere una nota a piè di pagina
che si legge una volta:

- i reparti futuri portano il numero **marcato come stima** (`~`), il reparto in
  corso no, perché lì non lo è;
- il pannello porta **una riga sempre visibile** che nomina l'ipotesi, non un
  tooltip: `Abbr` va muto durante l'asta per via di `useDense()`, quindi una
  spiegazione affidata al passaggio del mouse non esisterebbe proprio nella
  schermata dove serve.

---

## 6. Il pannello

Sovrapposto a destra, come la Cronologia: stesso schema — `absolute inset-y-0
right-0 z-20` in `AuctionView.tsx`, larghezza `w-96` come in `History.tsx:36` — e
**mutuamente esclusivo con lei**, perché sono lo stesso spazio.

```
┌────────────────────────────────────────┐
│ Il giro                            ✕   │
├────────────────────────────────────────┤
│ portieri                      chiuso   │
├────────────────────────────────────────┤
│ difensori              27 chiamate     │
│                                        │
│  ▸ Bomber Team            chiama ora   │
│    Zona Cesarini                       │
│    Quarta Squadra                      │
│  ▌La mia squadra            fra 3      │
│    Quinta Squadra                      │
│    Sesta Squadra                       │
│    Ottava Squadra                      │
│    Nona Squadra                        │
│                                        │
│  fuori dal giro                        │
│    Real Fanta               8 su 8     │
│    Settima Squadra          8 su 8     │
├────────────────────────────────────────┤
│ centrocampisti                         │
│ comincia fra 27 chiamate               │
│ tocca a te circa alla 4ª               │
├────────────────────────────────────────┤
│ attaccanti                             │
│ comincia fra 107 chiamate              │
│ tocca a te circa alla 2ª               │
├────────────────────────────────────────┤
│ Le stime dei reparti futuri cambiano   │
│ quando cambia chi chiude quello prima. │
└────────────────────────────────────────┘
```

Il bozzetto è un'illustrazione costruita, non una misura: dieci squadre — otto
ancora nel giro dei difensori e due già fuori — e slot `3/8/8/6`. L'aritmetica però è coerente, ed è quella che il codice deve produrre —
ottanta chiamate di difensori in tutto, ventisette ancora da fare, quindi i
centrocampisti cominciano fra 27; ottanta chiamate di centrocampisti, quindi gli
attaccanti fra 107.

- **Reparto chiuso**: una riga attenuata, nessun numero.
- **Reparto in corso**: la coda a partire da chi chiama, la tua evidenziata come
  già fa la board con `isMine`, e sotto chi è uscito dal giro con il perché. Il
  suo numero è **senza «circa»**, perché lì non è una stima.
- **Reparti futuri**: quando cominciano — esatto — e a che chiamata di quel
  reparto tocca a te, con **«circa»**, che è la seconda cosa chiesta e l'unica
  che il §5 misura come incerta.
- **La riga in fondo** dichiara la stima e ne dà il motivo in una frase. È
  sempre visibile e non è un tooltip: `Abbr` va muto durante l'asta via
  `useDense()`, quindi una spiegazione appesa al passaggio del mouse non
  esisterebbe proprio nella schermata dove serve.

**Scorciatoia `Ctrl/Cmd+G`**, per «giro». È libera: le tredici assegnate stanno
in `docs/02-flussi-e-schermate.md:378` e la `G` non compare.

**Non compare in modo proiezione.** Il documento 2 §4.9 dice che la proiezione
«serve al tavolo, non a te», e «tocca a te» è per definizione tuo.

**Non compare nelle leghe in formato `draft`.** Lì il turno avanza da solo dopo
ogni assegnazione e il campo scritto è già affidabile: dedurlo non aggiungerebbe
niente e introdurrebbe una seconda risposta alla stessa domanda.

### La riga della discordanza

La barra in alto scrive «Turno: …» leggendo `currentTurnTeamId`, che nel formato
`call` si sposta a mano. Il pannello invece deduce. Se non premi la freccia, i due
valori divergono e lo schermo mostrerebbe due turni diversi senza dirlo.

Quando — e solo quando — discordano, il pannello aggiunge **una riga** che lo
dice: quale squadra segna la freccia e quale dice il giro. Nessuna delle due
verità viene nascosta, la freccia continua a fare quello che fa oggi, e non si
tocca né il servizio né la barra.

Se `currentTurnTeamId` è `null` non c'è discordanza: il turno non è di nessuno.

---

## 7. Il copy

Tre regole del `CLAUDE.md` battono tutte su questo pannello.

**Deve saper contare fino a uno e a zero.** `fra 1 chiamata`, non `fra 1
chiamate`. E `fra 0` non si scrive mai: quando il chiamante sei tu diventa
`chiama ora`. Vale anche per il totale del reparto: `1 chiamata`.

**Niente ambra.** L'ambra è il denaro, e qui i numeri sono chiamate. Colorarle di
ambra farebbe scattare `palette.sh` per la ragione giusta.

**Minuscolo per i nomi dei reparti**, che è già la forma di `ROLE_LABELS`
(`src/shared/domain.ts:30`) — `portieri`, `difensori`, `centrocampisti`,
`attaccanti`. Sentence case solo per il titolo del pannello. E dove serve il
singolare esiste `ROLE_LABELS_ONE` (`:44`): prendere quello sbagliato non fa
fallire niente, ed è già successo una volta in T23.

**Il «circa» sta solo dove c'è la stima.** Il reparto in corso non lo porta, i
futuri sì. Metterlo ovunque per prudenza sarebbe la stessa bugia al contrario:
farebbe sembrare incerto un numero che il §5 misura esatto nel 95,7% dei casi e
mai in ritardo, e chi legge smetterebbe di fidarsi anche di quello.

**E c'è un ramo che si scopre solo contando.** Puoi **non chiamare affatto** in
un reparto: riempi i tuoi slot vincendo le chiamate altrui e il tuo turno non
arriva mai. Misurato: mai su 20.000 reparti di difensori, ma **0,3%** su 20.000
reparti di portieri, dove gli slot sono tre. Raro non vuol dire assente, e la
riga che quel caso produce non può essere «tocca a te fra 0 chiamate»: è una
constatazione diversa, «hai chiuso i portieri senza chiamare».

---

## 8. I casi limite

| Caso | Cosa fa |
|---|---|
| `slots[R] == 0` | Il reparto non ha chiamate: si salta interamente, e `startAt` non si muove. Senza la guardia il puntatore girerebbe all'infinito cercando qualcuno da far chiamare. **È un caso legale**: `league_slot` ha solo `CHECK(slots >= 0)` (`src/main/db/schema.ts:289`), nessun tetto e nessun pavimento oltre lo zero |
| Acquisto fuori dall'ordine dei reparti | Riduce gli slot liberi di quella squadra in *quel* reparto e non conta come chiamata di quello in corso. **Esiste già nei dati veri**: l'unico acquisto del database di sviluppo è un attaccante, e nessun portiere è stato preso |
| Nessuna squadra `isMine` | L'indice `idx_one_mine` (`src/main/db/schema.ts:313`) ne ammette al massimo una, ma anche zero. Il pannello mostra il giro e dice che nessuna squadra è segnata come la tua |
| Tutti i reparti chiusi | Il pannello lo dice invece di mostrare una coda vuota |
| Zero acquisti | Reparto in corso: portieri; chiamante: la prima squadra dell'ordine |
| Hai già chiuso il reparto in corso | Nessun numero per quel reparto: una constatazione, e i numeri partono dal successivo. È il caso che l'utente ha nominato per primo |
| Chiudi un reparto **senza mai chiamare** | Riempi i tuoi slot vincendo le chiamate altrui e il tuo turno non arriva mai. Misurato: **0,3%** dei reparti di portieri su 20.000, zero su altrettanti reparti di difensori. La frase è diversa da «hai già chiuso», perché qui non hai mai avuto la parola |
| Una squadra sola nella lega | Il giro è lei sola; il puntatore non deve avvolgersi su un insieme vuoto |

---

## 9. Cosa non entra

- **Nessuna regola imposta.** L'app non rifiuta un acquisto fuori reparto e non
  segnala che il tavolo ha fatto una deroga. Scelta esplicita dell'utente.
- **Il turno non si muove da solo**, e la freccia resta com'è. La decisione del
  documento 2 §9 non viene ribaltata.
- **Nessuna stima in minuti.** L'unità è la chiamata, come l'utente ha chiesto.
  Un tempo medio per chiamata sarebbe misurabile dai `created_at` degli acquisti,
  e non serve a nessuno finché non lo si chiede.
- **Nessuna modifica allo schema.** Il documento 1 non cambia.
- **Niente in modo proiezione e niente nel formato `draft`.**

---

## 10. Come si verifica

**`domain.test.ts`.** Fissati costruiti a mano — **dodici** squadre e `3/8/8/6`,
gli stessi della lega seminata e delle simulazioni del §5, così i numeri di tre
posti diversi si possono confrontare — che esercitano: il reparto che si chiude e
passa al successivo dalla squadra giusta, la squadra che esce a metà giro,
`slots[R] == 0`, l'acquisto fuori ordine, nessuna `isMine`, una squadra sola, e
il reparto chiuso **senza mai chiamare**. Più il caso che separa questo modello
da quello sbagliato: **una chiamata vinta da una squadra diversa dal chiamante**,
che è l'unico test capace di distinguere l'implementazione corretta da quella che
fa avanzare il puntatore sul compratore.

**Le proprietà del §5 come test.** Due sono asserzioni forti e vanno provate come
tali, non a campione:

- la somma delle chiamate che restano in un reparto è **uguale** alla somma degli
  slot liberi di quel reparto, per costruzione;
- il numero del reparto in corso **non arriva mai in ritardo**: simulando in
  avanti da uno stato qualunque, l'attesa vera è sempre `<=` di quella mostrata.
  Misurato su ~1,9 milioni di osservazioni senza una sola eccezione, e discende
  dal fatto strutturale che chi esce dal giro può solo accorciare la coda.

**`/muta` subito dopo.** È la regola del progetto: una guardia che non scatta è
indistinguibile da un dato sempre pulito. Attenzione al modo in cui quella prova
mente qui: la guardia su `slots[R] == 0` potrebbe essere irraggiungibile per
costruzione, e in quel caso il rimedio non è un test più contorto ma togliere la
riga.

**Nell'app.** C'era un ostacolo misurato — **non esisteva una lega su cui questo
pannello si potesse vedere.** Nel database di sviluppo *Fanta fotta* è passata a
`closed` il 2026-09-05 alle 21:18, le altre due leghe hanno due squadre
ciascuna, e in tutto il database c'era **un solo acquisto**: un attaccante, con
zero portieri, difensori e centrocampisti. Nessuno dei sette backup contiene una
lega in stato `auction`.

**L'ostacolo è rimosso.** Il 2026-09-06 è stata seminata nel database di
sviluppo la lega **`Prova del giro`, id 4**: dodici squadre, formato `call`, 500
crediti, slot `3/8/8/6` — 300 slot in tutta la lega — stato `pre_auction`, una
squadra con `is_mine`. Rispecchia esattamente ciò che scrive `createLeague`
(`src/main/services/league.ts:277`) e non fabbrica a mano nessuno stato d'asta:
l'asta si apre dall'app, che è la strada provata. Copia di sicurezza del
database presa prima, `pragma integrity_check` a posto dopo.

Le iniziali dei nomi vanno **dalla A alla N nell'ordine di chiamata** — `Anonima
Sequestri` è la prima, `Notte Fonda` la dodicesima — così durante la prova la
posizione nel giro si legge senza contare le righe. La mia è `Gambe Grosse`, la
settima, che è anche la posizione usata nelle simulazioni del §5.

Il listone 2026-27 nel database ha 555 giocatori — 66 P, 196 D, 198 C, 95 A —
contro i 36/96/96/72 che dodici squadre richiedono: `canStartAuction` passa con
margine su tutti e quattro i ruoli. **Attenzione a non confondere questo 555 con
i 524 o i 531 che compaiono altrove**: quelli sono conteggi del dataset
costruito da due cartelle diverse, questo è quello che c'è nel database.

Resta da fare, quando si vorrà guardare il pannello a reparto iniziato: aprire
l'asta dall'app e registrare qualche acquisto di portieri. Dodici squadre
bastano per la lista di ripiego della board; per vederla **in proiezione** ne
servirebbero quattordici.

**Una nota d'ambiente da correggere.** `.claude.local.md` dice che *Fanta fotta*
ha «l'asta già aperta» e che «si guarda senza bruciarla». Non è più vero da ieri
sera. La nota va aggiornata, con il modo di verificarla accanto.

---

## 11. Documenti da aggiornare

| Documento | Cosa |
|---|---|
| `docs/02-flussi-e-schermate.md` §4.8 | Il pannello: cosa mostra, dove sta, che è mutuamente esclusivo con la Cronologia |
| `docs/02-flussi-e-schermate.md` §6 | La riga `Ctrl/Cmd+G` nella tabella delle scorciatoie |
| `docs/02-flussi-e-schermate.md` §9 | Una decisione presa: il giro si deduce e non si impone, e la freccia resta |
| `docs/01-scope-e-modello-dati.md` | **Non cambia**, e dirlo è parte della spec: nessuna colonna, nessuna invariante nuova |
| `.claude.local.md` | Due correzioni: *Fanta fotta* non ha più «l'asta già aperta» ed è `closed` dal 2026-09-05; e c'è una lega nuova, `Prova del giro` (id 4), dodici squadre in `pre_auction`, che è quella su cui si prova il giro. La nota va scritta con **come si verifica** accanto, non solo con cosa c'è |

---

## 12. Il prossimo passo

Piano di implementazione con la skill `writing-plans`, in
`docs/superpowers/plans/2026-09-06-giro-di-chiamata.md`.
