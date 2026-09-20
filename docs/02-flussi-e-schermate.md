# Fanta-Help — Documento 2: Flussi e schermate

> Input: documento 1 (scope e modello dati).
> Output: base per il documento 3 (architettura e contratti IPC).

---

## 1. Principi di interfaccia

Cinque regole che decidono ogni dubbio successivo.

**L'asta è il vincolo, tutto il resto è comodità.** Durante l'asta hai pochi secondi per registrare un acquisto mentre gli altri già chiamano il giocatore dopo. Ogni scelta di interfaccia che rallenta l'inserimento è sbagliata, anche se rende l'app più bella altrove.

**Niente modali durante l'asta.** Un dialog che ruba il focus costa due secondi e un errore. Conferme inline, avvisi come toast, correzione con undo.

**Annullare invece di confermare.** Le azioni si eseguono subito e restano annullabili per dieci secondi. Chiedere "sei sicuro?" venti volte a sera è peggio che sbagliare due volte.

**I numeri sono il contenuto.** Crediti residui, puntata massima, slot mancanti. Vanno letti da un metro di distanza, di sera, mentre qualcuno urla un rilancio.

**L'app non arbitra.** Non decide chi ha vinto il rilancio e non gestisce il timer. Registra quello che è successo nella stanza. Questo taglia via metà della complessità e tutta la sincronizzazione.

---

## 2. Direzione visiva

### Il soggetto

Un'asta di fantacalcio è una sera di fine agosto in un salotto o in un bar, dieci persone, un listone stampato pieno di segni a penna, e un tabellone che tutti guardano per sapere quanto gli è rimasto. L'app sostituisce il foglio Excel condiviso e il quaderno del banditore.

Da qui la direzione: **un pannello di regia, non un'applicazione gestionale**. Superficie scura perché si usa la sera per tre ore di fila, tipografia da tabellone, densità da foglio di calcolo.

### Palette

Base verde-nera, il campo di notte. I colori delle squadre partecipanti sono l'unica altra fonte di colore, e sono informazione: la stessa squadra ha lo stesso colore nella griglia rose, nel registro acquisti e nei filtri.

```css
--pitch-900:  #0E1512;   /* sfondo applicazione */
--pitch-800:  #161F1A;   /* pannelli */
--pitch-700:  #1F2C25;   /* superfici elevate, righe alternate */
--line:       #2B3A32;   /* bordi hairline */
--chalk:      #E9EFE9;   /* testo primario */
--chalk-dim:  #8B9C92;   /* testo secondario, etichette */
--credit:     #E8B33D;   /* crediti, prezzi, puntata massima */
--taken:      #A8483E;   /* giocatore non più disponibile */
--target:     #4FB8A8;   /* è nella tua lista obiettivi */
```

Il tema chiaro esiste ed è la stessa struttura con i valori invertiti, ma il default è scuro.

L'ambra è riservata al denaro. Se un numero è ambra è un credito. Nient'altro usa quel colore, mai per decorazione.

### Tipografia

Una sola famiglia, **Archivo** (variabile, asse di larghezza), su tre ruoli distinti:

| Ruolo | Trattamento | Dove |
|---|---|---|
| Cifre | Archivo Expanded 600, cifre tabulari | crediti, prezzi, puntata massima |
| Interfaccia | Archivo 400/500 | tabelle, form, navigazione |
| Etichette | Archivo 500, `letter-spacing: 0` | intestazioni colonna, campi |

**Intestazioni di colonna e valori in minuscolo, titoli di vista e di sezione in sentence case.** Gli acronimi tengono le maiuscole: `FVM`, `MV`, `FM`. Mai maiuscolo spaziato: su ogni intestazione è il tic più riconoscibile delle interfacce generate, e su una tabella con quindici colonne rende anche più lenta la lettura.

Gli schemi ASCII più avanti in questo documento sono bozzetti di impaginazione, non copy letterale: dove scrivono `Giocatore` in un'intestazione di colonna vale la regola qui sopra.

Le cifre tabulari sono obbligatorie ovunque compaia un numero in colonna: `font-variant-numeric: tabular-nums`. Senza, le colonne dei crediti ballano a ogni aggiornamento.

### Densità e struttura

Questa app sostituisce un foglio di calcolo, quindi assomiglia a un foglio di calcolo curato, non a una dashboard di card.

- Righe tabella a 36px, comode da colpire col mouse ma dense abbastanza da vederne trenta insieme.
- Separatori a un pixel di `--line`, niente ombre.
- Raggio 4px sui controlli, 0 sulle righe di tabella.
- Nessuna card contenitore attorno a contenuto che è già una tabella.

### Movimento

Solo in risposta a un'azione, e solo per mostrare cosa è cambiato:

- La riga di un acquisto appena registrato lampeggia una volta nel colore della squadra, 400ms.
- Il numero dei crediti conta da vecchio a nuovo valore in 200ms, così l'occhio vede che si è mosso.
- Il pannello di dettaglio giocatore entra da destra in 150ms.

Nient'altro si anima. `prefers-reduced-motion` disattiva tutto tranne il cambio di colore.

### L'elemento firma

La **puntata massima** della squadra di turno. Ambra, Archivo Expanded, la cifra più grande sullo schermo dopo il nome del giocatore in asta. È il numero che serve davvero mentre si rilancia e che nessun foglio Excel calcola da solo.

Tutto il resto attorno resta silenzioso.

---

## 3. Mappa delle viste

```
Avvio
 └─ Onboarding dati ──► Home

Home (elenco delle leghe, raggruppate)
 ├─ Nuova lega ──────► Wizard (3 passi) ──► Annata
 ├─ Apri un'annata ──────────────────────► Annata
 └─ Continua l'anno prossimo ──► Wizard (lega già scelta) ──► Annata

Giocatori                     ← accessibile sempre, indipendente dalla lega
 └─ Dettaglio giocatore (pannello laterale)

Lega (le sezioni della barra laterale)
 ├─ Squadre           (partecipanti, ordine, colori)
 ├─ Obiettivi         (target per fascia)
 ├─ Piani             (rose simulate)
 ├─ Asta              (schermo intero)
 ├─ Revisione         (a asta finita: correzione libera, poi cristallizzazione)
 ├─ Resoconto         (a lega cristallizzata: sola lettura, export)
 └─ Riparazione       (solo per un'annata che ne ha una, in ogni fase: svincoli, asta di riparazione, chiusa)

Dalla scheda della lega, non dalla barra laterale — e solo da due annate in su:
 ├─ Appaiamento          /lega/:id/appaiamento
 ├─ Spesa per reparto    /lega/:id/spesa
 └─ Giocatori ricomprati /lega/:id/ricomprati

Impostazioni
 ├─ Dati              (versione listone, aggiorna, tre import: cartella, XLSX, dataset)
 ├─ Aggiornamenti     (versione app, controlla, scarica, installa)
 ├─ Aspetto           (tema)
 └─ Backup            (esporta/importa tutto)
```

Le tre viste della lega multi-annata non stanno nella barra laterale. Le sezioni di `AppShell` sono le stanze che **ogni** lega ha; queste esistono solo per un'annata che ne ha un'altra alle spalle, e una voce spenta per tutte le altre prometterebbe una stanza che per la maggior parte delle leghe non c'è. Il varco è nella scheda della lega, dove la condizione si può leggere: compare quando dietro c'è qualcosa da aprire, e altrimenti non c'è.

Il selettore di lega in alto nomina **l'annata**, non la lega: `Fanta fotta · 2026-27`. Elencare i soli nomi metterebbe due voci identiche appena una lega ha due annate, ed è il cambiamento minimo che rende usabile tutto il resto.

Navigazione: barra laterale stretta a sinistra con le sezioni della lega attiva, selettore lega in alto. Durante l'asta la barra si ritrae e la vista occupa tutto.

---

## 4. Le schermate

### 4.1 Onboarding dati

Compare solo al primo avvio, o quando il database non ha nessuna stagione.

Una schermata, tre strade, **e stavolta una preferenza**. Questa sezione diceva "nessuna preferenza suggerita", ed era giusto finché le strade davano la stessa cosa. Non la danno: chi parte da zero vuole quella che porta anche lo storico, e trovarla solo dentro Impostazioni vorrebbe dire un primo avvio che importa un file, ottiene una stagione senza rendimento, e solo dopo scopre la strada costruita per lui. Quindi l'ordine è una risposta, non un elenco.

- **Importa una cartella di listoni** — per prima. Quotazioni e statistiche insieme, quante stagioni la cartella porta: installa il listone più recente e aggancia lo storico di tutte le altre. Fra le due strade che oggi funzionano è la sola che riempie le colonne di rendimento.
- **Importa un listone XLSX** — un file solo di quotazioni. Si comincia senza storico, e la schermata lo dice invece di lasciarlo scoprire: le colonne di rendimento restano vuote finché non si importa una cartella.
- **Scarica il listone** — in fondo, presente e disattivato, con scritto perché: arriva insieme al collegamento con la repo del listone. Mostrarlo spento invece di nasconderlo segue il documento 4 §9, che tratta l'XLSX come strada alternativa completa e non come ripiego — una schermata che offrisse solo ciò che oggi funziona descriverebbe l'app in modo sbagliato, non in anticipo.

La terza qui è il **download**, non il dataset compilato: le tre del §3 e del §4.12 sono cartella, XLSX e dataset, queste sono cartella, XLSX e download. Il dataset compilato chiede il terminale per essere prodotto e non ha posto in una schermata di primo avvio; si importa da Impostazioni → Dati, §4.12.

Le due strade attive hanno **l'anteprima prima di scrivere** descritta al §4.12: prima di toccare il database si vede cosa cambierebbe.

Quando un import riesce, il titolo e le altre strade spariscono e resta solo il resoconto di quella che ha vinto. "Servono i giocatori" sopra un resoconto che dice che i giocatori ci sono è falso, e un secondo invito a importare accanto a un import riuscito è un invito a rifarlo.

*Tolto il 6 settembre 2026.* Questa sezione portava la copy del **download fallito** — «Non riesco a raggiungere la repo del listone. Controlla la connessione oppure importa il file XLSX scaricato da Fantacalcio.it» — ed è stata **tolta, non spostata**: nominava l'XLSX come unica alternativa, che con la cartella non è più vero, e il messaggio giusto si scriverà quando si scriverà il download. Chi farà T7b deve riscriverla, non ritrovarla. La riga del §7 sul token non valido è un caso diverso, con un testo diverso.

### 4.2 Home

Elenco delle leghe come righe, non card. Per ognuna: nome, stagione, modalità, numero di squadre, stato, e una barra di avanzamento degli slot assegnati se l'asta è in corso. Con una riparazione, finché l'annata è in revisione, lo stato dice la fase — «riparazione · svincoli», «riparazione · asta», «riparazione chiusa» — e non «in revisione», che sarebbe vero e inutile; cristallizzata, torna a dire «cristallizzata» anche se la riparazione c'è stata. Le stesse parole le stampa la scheda della lega, e l'intestazione della revisione dice la fase anche lei.

**Raggruppato per lega.** Una lega che dura più annate è un'intestazione — nome e quante annate — seguita da una riga per annata, dalla più recente alla più vecchia, e in quelle righe la prima colonna porta l'anno invece del nome, che sta già sopra. Un'annata che non appartiene a nessuna lega pluriennale resta una riga singola, identica a prima. Una lega ancora senza annate compare per prima: è l'unico stato in cui c'è qualcosa da fare e nessuna riga che lo ricordi.

**Una riga porta dove c'è qualcosa da leggere.** Un'annata cristallizzata apre il Resoconto e non Squadre: è il quarto confronto — arrivare alle rose di un'annata passata — e non costa niente, perché ogni annata chiusa si apriva già.

Da un'annata parte **«Continua l'anno prossimo»**. Se la lega non ha ancora un contenitore lo crea al volo adottando l'annata corrente come prima, poi apre il wizard con la lega già scelta.

> **La stagione preimpostata non è «la più recente installata».** Sarebbe l'errore più naturale e produrrebbe, nel caso normale, esattamente lo stato che l'invariante 18 vieta: finito il 2026-27 il listone 2027-28 non è ancora uscito, quindi la più recente installata è **la stessa** dell'annata che stai continuando. La regola è: la stagione installata più recente **che questa lega non ha ancora**. Se non ce n'è nessuna il gesto non apre il wizard e lo dice. Una violazione d'indice diventa una frase.

**Ogni riga ha un menu, e il menu disfa.** Sull'annata: toglierla dalla sua lega, o metterla in una. Sull'intestazione: rinominare la lega, o cancellarla — che toglie il raggruppamento e lascia le annate dov'erano. Le due che sciolgono dei fili fra le squadre lo dicono prima e li contano.

Stato vuoto: "Nessuna lega. Creane una per iniziare a preparare l'asta." e il bottone.

### 4.3 Wizard di creazione lega

Tre passi, con possibilità di tornare indietro e un riepilogo finale.

**Passo 1 — Regolamento.** Nome, stagione, modalità (Classic/Mantra), formato asta (a chiamata / draft a turni), budget, puntata minima.

**Passo 2 — Squadre.** Righe aggiungibili: nome squadra, allenatore, colore (da una palette predefinita di dieci tinte distinguibili), checkbox "questa è la mia". Ordine trascinabile, definisce il turno. Minimo due squadre.

**Passo 3 — Rosa.** Slot per ruolo, precompilati a 3/8/8/6. Sotto, un controllo di coerenza in tempo reale: `squadre × slot totali` contro i giocatori disponibili per ruolo, e `budget` contro `slot × puntata minima`. Se qualcosa non torna lo dice subito, senza bloccare.

Al termine la lega entra in stato `pre_auction`.

### 4.4 Giocatori

La vista di consultazione, il cuore della fase pre-asta.

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ 🔍 Cerca un giocatore                                     643 giocatori        │
│ [P][D][C][A]  [Squadra ▾] [Ruolo Mantra ▾] [Qt. ▾] [FM ▾]  ○ rigoristi ○ preso│
├────┬──────────────────┬─────┬───────┬─────┬─────┬──────┬─────┬─────┬─────┬────┤
│    │ Giocatore        │ Ruo │ Squa  │ Qt. │ FVM │  FM  │ MV  │ Pr. │ Bon │ ★  │
├────┼──────────────────┼─────┼───────┼─────┼─────┼──────┼─────┼─────┼─────┼────┤
│    │ Martinez L.      │ A   │ INT   │  32 │ 145 │ 9,12 │6,41 │  34 │+2,7 │ ★  │
│    │ Dimarco          │ D   │ INT   │  18 │  72 │ 7,84 │6,18 │  31 │+1,7 │ ☆  │
│ ▓  │ Thuram           │ A   │ INT   │  29 │ 130 │ 8,90 │6,35 │  29 │+2,6 │ ★  │
└────┴──────────────────┴─────┴───────┴─────┴─────┴──────┴─────┴─────┴─────┴────┘
```

**Quale stagione mostra.** Quando c'è una lega aperta, la sua. Altrimenti la più recente importata. Un selettore di stagione compare solo se nel database ce n'è più di una, perché un menu con una voce sola è rumore.

**Colonne condizionate alla fonte.** Titolarità, minuti e clean sheet esistono solo se lo stadio FBref è stato eseguito. La tabella le nasconde leggendo `season.has_fbref`, invece di mostrare quindici trattini. Stessa regola per la colonna infortuni, che dipende dallo strato dei dati vivi.

**Il filtro dei titolari è un numero, non un interruttore.** "Solo titolari" nasconde una soglia arbitraria decisa da qualcun altro. Meglio un filtro **Pv minime** con un valore digitabile, e un chip preimpostato a 25 su 38 giornate per chi non vuole pensarci. La soglia resta visibile e modificabile.

- La colonna a sinistra è la fascia di colore della squadra che lo ha comprato, se una lega è aperta e il giocatore è già stato preso. Riga attenuata.
- Un giocatore infortunato o squalificato porta un contrassegno accanto al nome, con il rientro previsto nel tooltip.
- Ruoli Mantra come badge secondari sotto il nome, non in colonna propria: occuperebbero troppo spazio orizzontale.
- Ogni colonna è ordinabile. L'ordinamento predefinito è per quotazione decrescente dentro il ruolo filtrato.
- Filtri come chip attivabili, non menu annidati. Restano visibili quelli attivi, con una x per toglierli.
- Click sulla riga apre il pannello di dettaglio a destra, senza lasciare la lista.
- La stella aggiunge agli obiettivi della lega attiva, con rating impostabile al passaggio del mouse.

La tabella è virtualizzata. La ricerca filtra mentre digiti, senza pulsante e senza attesa.

**Su cosa cerca, e cosa mostra, sono due domande diverse.** Cerca su **entrambi i nomi**: quello del listone e, dove c'è, il nome per esteso che arriva da FBref (documento 4 §3), ciascuno anche con gli spazi chiusi — `lauta`, `lautaro martinez` e `lautaromartinez` trovano tutti e tre `Martinez L.`.

La colonna Giocatore invece **resta quella del listone**, e la prima stesura di questo mock scriveva `Lautaro Martinez` perché fu disegnato prima che si scoprisse che il listone quel nome non ce l'ha. Mostrare il nome per esteso dove c'è e il cognome altrove darebbe una colonna che si ordina sotto due lettere diverse per lo stesso giocatore, e la si legge scorrendola in ordine alfabetico con un listone stampato in mano.

Il nome per esteso compare invece **dove si sceglie un giocatore cercandolo**, che è la regola: nel pannello di dettaglio sotto il titolo, nei risultati della ricerca d'asta e sulla riga del giocatore scelto sopra il campo prezzo (§4.8), nel selettore dei giocatori di un piano (§4.7) e nella sostituzione di un acquisto in revisione (§4.10) — quest'ultima perché il pannello d'asta è lo stesso componente. Ovunque serve alla stessa cosa: capire perché quella riga ha risposto a quello che hai digitato.

### 4.5 Dettaglio giocatore

Pannello laterale, 420px, si chiude con Esc.

Anagrafica e quotazioni in alto. Sotto, lo storico stagione per stagione in tabella compatta, e un grafico a linee di FM e MV sulle stagioni disponibili. Poi gli indicatori derivati del documento 1, ognuno con una riga di spiegazione in linguaggio piano, perché "bonus index +2,7" non dice niente da solo.

> **Precisato in T23, dove questa riga si è scontrata con un'altra.** Il §10 del documento 7 dice l'opposto — «una sigla si spiega dove è definita, mai dove è usata» — e nessuna delle due si dichiarava superata. Qui vincono tutte e due: **la riga resta**, perché questo è l'unico posto dell'app con lo spazio per scriverla e la regola del §10 punta alle tabelle da seicento celle, che nomina per esteso; ma il testo **viene dal glossario**, non da una copia locale. Erano davvero due: `bon` aveva «quanto la fantamedia supera la media voto» nel pannello di riferimento e «quanto aggiunge al voto in gol e assist» qui, e nessuna delle due sapeva dell'altra. Gli indicatori che non sono sigle — affidabilità, malus, gol subiti — la loro riga se la portano, perché non hanno niente da condividere con nessuno.

In fondo, il blocco obiettivo: fascia, prezzo massimo, rating, note. Si compila da qui senza aprire altro.

### 4.6 Obiettivi

Colonne per ruolo, righe per fascia. Ogni giocatore è una tessera compatta con nome, squadra, prezzo massimo e rating. Trascinabile tra fasce.

In alto, per ogni ruolo: quanti obiettivi hai, la somma dei prezzi massimi e quanto pesa sul budget. Se la somma dei prezzi massimi dei tuoi obiettivi di fascia 1 supera il budget, l'app lo dice, perché è esattamente l'errore che si fa preparando l'asta.

### 4.7 Piani

Griglia degli slot della rosa, uno per casella, divisi per ruolo. Le caselle vuote sono cliccabili e aprono la ricerca filtrata sul ruolo giusto.

Barra in alto: speso, residuo, e **media disponibile per slot rimanente**, che è il numero che dice se il piano regge.

Accanto all'etichetta di ogni reparto, quanto costa e **quanto pesa sul budget**: `portieri 20 · 4% del budget`. Che siano crediti lo dice l'ambra, come già nella spesa per reparto del §4.11. La parola non c'è perché, accanto a una cifra che conta al nuovo valore, concorderebbe col numero d'arrivo mentre se ne legge ancora un altro. Sono le stesse due cifre che il §4.6 mette in cima a ogni colonna della board, accanto a un conteggio che qui non serve — le caselle si contano da sole — e mantengono la promessa che lo stato vuoto della schermata fa già: «per capire quanto ti serve per reparto». I crediti di chi è rimasto oltre gli slot del suo ruolo contano anche qui, come già contano nello speso: i quattro reparti sommano sempre allo speso della barra.

Due piani si possono affiancare per confronto.

### 4.8 Asta live

Schermo intero, tre zone.

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ Lega degli Amici · Classic · a chiamata      Turno: Real Fanta   142/200       │
├──────────────────────────────┬────────────────────────────────────────────────┤
│ ASSEGNA                      │ ROSE                                           │
│                              │                                                │
│  🔍 martinez                 │  ▌Real Fanta            218 cr   max 205       │
│  ─────────────────────────   │   P ●●○   D ●●●●●●○○   C ●●●○○○○○   A ●●○○○○  │
│  Martinez L. · Lautaro  A 32 │                                                │
│  Martinez Jo. · Josep   P  8 │  ▌Bomber Team            96 cr   max  84       │
│                              │   P ●●●   D ●●●●○○○○   C ●●●●●●○○   A ●●●○○○  │
│  Prezzo    [   47 ]          │                                                │
│  Squadra   [ Real Fanta  ▾]  │  ▌Zona Cesarini          31 cr   max  19       │
│                              │   P ●●○   D ●●●●●●●○   C ●●●●●●●●   A ●●●●○○  │
│  ┌────────────────────────┐  │                                                │
│  │      Assegna    ⏎      │  │  ▌…                                            │
│  └────────────────────────┘  │                                                │
├──────────────────────────────┤                                                │
│ OBIETTIVI ANCORA LIBERI      │                                                │
│ ★★★★★ Thuram    A   max 60   │                                                │
│ ★★★★☆ Dimarco   D   max 38   │                                                │
│ ★★★☆☆ Frattesi  C   max 22   │                                                │
└──────────────────────────────┴────────────────────────────────────────────────┘
```

Nel bozzetto i due nomi per esteso sono **abbreviati** per stare nella cornice, che è più stretta del pannello vero: a schermo escono interi, `Martinez L. · Lautaro Martínez`, e la riga porta anche la squadra. Vale la licenza del §1 — sono bozzetti di impaginazione, non copy letterale — ma qui conviene dirlo, perché `· Lautaro` sembra una scelta e non lo è.

**Zona di assegnazione (sinistra).** Il campo di ricerca è sempre a fuoco quando la vista si apre e dopo ogni assegnazione. Sotto, i risultati con ruolo, squadra e quotazione. Sotto ancora, prezzo e squadra acquirente.

Ogni risultato porta il nome del listone e, attenuato di seguito, il nome per esteso quando dice qualcosa in più — è quello che risponde a `lauta`, ed è ciò che spiega perché quella riga ha risposto.

**Quasi tutti ne avranno uno**, e conviene aspettarselo invece di scoprirlo: FBref scrive nome e cognome per chiunque, mentre il listone scrive il solo cognome, quindi anche i 407 nomi di una parola sola su 524 guadagnano qualcosa — `Zortea` diventa `Zortea · Nadir Zortea`. Dove le due fonti scrivono davvero la stessa cosa non compare niente, ma è il caso raro: il mononimo, chi è conosciuto con un nome solo.

Per questo è **sulla stessa riga** e non sotto. Una seconda riga per riga varrebbe per quasi tutta la lista e dimezzerebbe quanti risultati ci stanno, che è l'opposto di ciò che serve a un pannello guidato in pochi secondi. Misurato nell'app: la riga resta di 28px e ne restano visibili sei; la cella del nome è 199px, che `Martinez L. · Lautaro Martínez` riempie esatti, e le combinazioni più lunghe — `Esposito F.P. · Francesco Pio Esposito`, 242px — si troncano da destra, cioè perdono la coda del secondo nome e mai il nome del listone. Il tooltip porta entrambi.

Se il giocatore selezionato risulta indisponibile, **il pannello lo dice lì**, prima del campo prezzo: `Infortunato · rientro previsto a novembre · dato di 2 giorni fa`. È l'unico momento in cui quell'informazione conta davvero, e nessun foglio Excel te la mette davanti mentre stai per pagare.

L'avviso **non blocca**. Ci sono ragioni legittime per comprare un infortunato a prezzo scontato, e l'app non è lì per discutere le tue scelte.

**Griglia rose (destra).** Una riga per squadra. Il colore della squadra è la barra verticale a sinistra. Pallini pieni per slot occupati, vuoti per liberi. Crediti residui e puntata massima in ambra. La squadra di turno ha lo sfondo leggermente più chiaro. La tua ha il nome in grassetto.

Cliccare una squadra espande la sua rosa completa sotto la riga, con i nomi e i prezzi pagati.

**Obiettivi liberi (in basso a sinistra).** I tuoi target ancora non assegnati, ordinati per fascia e rating. Quando qualcuno te ne compra uno sparisce dall'elenco con un lampeggio rosso. Serve a sapere in tempo reale quanto del tuo piano è ancora in piedi.

**Il giro (`Ctrl/Cmd+G`).** Un pannello sovrapposto a destra, come la
cronologia e mutuamente esclusivo con lei. Dice fra quante chiamate tocca alla
tua squadra: nel reparto in corso con un numero, nei reparti successivi con
«circa», perché lì è una stima. Solo nel formato a chiamata, e non in
proiezione.

Il giro non è scritto da nessuna parte: si **deduce**. Il chiamante scorre
l'ordine fissato prima dell'asta e salta chi ha già riempito quel reparto; gli
acquisti servono solo a sapere quante chiamate sono avvenute e chi va saltato.
Chi chiama e chi compra possono essere due squadre diverse, ed è per questo che
il puntatore non segue il compratore.

Le chiamate che restano in un reparto sono la somma dei suoi slot liberi, quindi
un numero esatto che non cambierà: il regolamento si blocca all'avvio dell'asta.
La tua chiamata nei reparti successivi invece dipende da chi chiuderà quello
prima, che non è noto — misurato, il punto previsto è giusto circa una volta su
dodici con dodici squadre. Il pannello lo dichiara con «circa» e con una riga
sempre visibile in fondo.

### 4.9 Modo proiezione

Variante opzionale della schermata d'asta, per quando c'è un secondo schermo o un televisore. Nasconde la zona di assegnazione e i tuoi obiettivi, ingrandisce la griglia rose e mostra in grande il giocatore attualmente chiamato. Serve al tavolo, non a te.

Attivabile da un pulsante nella barra superiore o con `Ctrl/Cmd+P`. Non `F11`, che su tutti e tre i sistemi è già lo schermo intero.

### 4.10 Revisione

Si arriva qui premendo "Chiudi l'asta". È la fase in cui si aggiusta tutto quello che è andato storto nelle tre ore precedenti, e va progettata con la logica opposta a quella dell'asta: lì contava la velocità, qui conta poter mettere le mani ovunque.

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ Lega degli Amici · revisione                    198 acquisti  ·  4 anomalie   │
├───────────────────────────────────────────────────┬───────────────────────────┤
│ [Tutte le squadre ▾]  [Tutti i ruoli ▾]  🔍       │ CONTROLLI                 │
├───┬────────────────────┬─────┬──────────────┬─────┤                           │
│ # │ Giocatore          │ Ruo │ Squadra      │ Pr. │ ▾ Real Fanta          2   │
├───┼────────────────────┼─────┼──────────────┼─────┤   9 difensori su 8        │
│ 1 │ Lautaro Martinez   │ A   │ Real Fanta ▾ │ 47  │   1 portiere mancante     │
│ 2 │ Dimarco            │ D   │ Bomber Team ▾│ 31  │                           │
│ 3 │ Thuram             │ A   │ Real Fanta ▾ │ 52  │ ▾ Bomber Team         1   │
│ … │                    │     │              │     │   sforato di 4 crediti    │
├───┴────────────────────┴─────┴──────────────┴─────┤                           │
│ + Aggiungi un acquisto                            │ ▾ Zona Cesarini       1   │
├───────────────────────────────────────────────────┤   1 attaccante mancante   │
│              [ Cristallizza il resoconto ]        │                           │
└───────────────────────────────────────────────────┴───────────────────────────┘
```

**Tabella unica di tutti gli acquisti.** Prezzo e squadra modificabili in linea: click sulla cella, digiti, Tab. Il giocatore si sostituisce aprendo la ricerca dalla cella. Ogni riga ha un menu per eliminarla.

**Aggiungi un acquisto** in fondo, per le righe dimenticate durante l'asta. Stesso flusso di inserimento della schermata d'asta, senza fretta.

**Pannello controlli a destra.** Le anomalie sono raggruppate per squadra, con il conteggio accanto al nome. **Tutte vengono mostrate**: niente "e altre 12", niente troncamento, niente riassunto. Un gruppo si può richiudere quando l'hai sistemato, ma nessuna riga sparisce d'ufficio. Ogni anomalia è cliccabile e porta alla riga interessata, filtrando la tabella su quella squadra.

Le anomalie **non bloccano**: mentre sposti un giocatore da una squadra all'altra la seconda è per forza sforata per un istante.

**Cristallizza il resoconto.** Se ci sono anomalie il bottone chiede conferma elencandole, ma non le impone. Chi gioca sa se una rosa da 24 è un errore o un accordo tra amici.

Cristallizzare produce lo snapshot, porta la lega in `closed` e apre il resoconto.

**Durante la riparazione la tabella si irrigidisce, e in due modi diversi.** Nessuna riga si **toglie**, in nessuna delle due fasi: dentro la finestra un acquisto si toglie svincolando, non cancellando — se `purchase.delete` restasse aperto restituirebbe il 100% dei crediti senza lasciare traccia, cioè due clic per aggirare la politica «metà». E si **corregge** solo quello che è nato dentro la finestra: gli acquisti di agosto aspettano la fine della riparazione, perché correggerne uno mentre l'asta di gennaio è in corso sposterebbe i crediti che quella squadra sta spendendo. Giocatore, prezzo e squadra delle righe di prima sono spenti, e il menu `⋯` della riga dice perché, al posto di «Togli l’acquisto»: mentre gli svincoli sono aperti con due frasi, perché i campi sono spenti e perché la riga non si toglie; mentre si compra con una sola, che dice già che gli acquisti di prima si correggono a riparazione chiusa. **Il piede intanto porta un bottone in più**, «Chiudi la riparazione», e «Cristallizza il resoconto» resta spento finché non è stato premuto.

### 4.11 Resoconto

La lega cristallizzata, in sola lettura.

In cima, una barra che dice quale versione stai guardando: `Versione 1 · 5 settembre, 23:41 · a91f4c2 · firmato da PC di Edoardo`. Se ci sono più versioni si passa dall'una all'altra da un selettore.

Il confronto tra due versioni non entra nella v1. Con un solo autore le versioni si susseguono, non si contraddicono, e l'elenco con data e impronta basta a capire quale sia l'ultima. Il confronto diventa utile quando arriveranno le versioni degli altri partecipanti, ed è per quel momento che il formato dello snapshot è già predisposto.

Sotto: rose finali complete di prezzi, spesa per reparto per squadra, e i numeri che alla fine si guardano sempre. Giocatore più pagato, chi ha speso di più per l'attacco, chi ha chiuso con più crediti in mano.

**Il resoconto di gennaio dice una cosa in più, e la dice in quattro posti.** Ogni squadra ha **tre** numeri invece di due — «spesi 415 · bruciati 23 · in mano 62» — e i tre sommano al budget: il bruciato è quello che lo svincolo si è mangiato, cioè la differenza fra quanto era stato pagato e quanto è tornato indietro. Accanto alla spesa di un reparto, dove uno svincolo ha bruciato qualcosa, compaiono i bruciati di quel reparto. I crediti **recuperati** non sono un quarto numero in fila: non sono un addendo del budget, sono la parte della spesa che si annulla, e stanno nel blocco «svincolati nella riparazione» sotto la rosa, accanto al nome, alla cifra pagata e al marchio di chi non è più in Serie A. In cima compare una quarta statistica che negli altri resoconti non esiste, «più crediti recuperati» — e non esiste nemmeno qui se nessuno ha svincolato nessuno, che il §4.15 dichiara legittimo. Un resoconto senza riparazione resta identico, anche quando è la versione 1 di un'annata riparata dopo.

Due bottoni di export, **Scarica XLSX** e **Scarica JSON**, e uno secondario, **Riapri per modifiche**, che riporta in revisione avvisando che la prossima cristallizzazione creerà la versione successiva.

Il XLSX è per gli amici, il JSON è per l'app. Il primo è un foglio leggibile con una scheda per squadra e una riepilogativa; il secondo è il formato della sezione 7 del documento 1, quello che un domani servirà a confrontare versioni diverse.

### 4.12 Aggiornamenti

Due cose si aggiornano e vanno tenute distinte nell'interfaccia, perché rispondono a bisogni diversi: **il listone** cambia tre volte a settembre, **l'applicazione** cambia quando ci lavori sopra.

**Impostazioni → Dati.** Versione del listone installata, data, numero di giocatori. Se ce n'è una più recente compare la nota del manifest, che dice a cosa serve: "Aggiornamento dopo la chiusura del mercato" è un'informazione, "v4 disponibile" non lo è. Sotto, l'import, con **tre vie che non si comportano allo stesso modo**, nell'ordine in cui la schermata le mette. **La cartella di listoni** è la prima: il gesto del primo avvio e di ogni settembre, e la sola che porta lo storico senza passare dal terminale. **Il listone XLSX singolo** è la seconda: è gennaio, quando a mercato aperto cambiano prezzi, ruoli e squadre e lo storico c'è già. **Il dataset compilato** è la terza, staccata e in fondo, detta per quello che è: chiede il terminale, e oggi in più della cartella dà le sigle delle squadre e i rigoristi designati — il giorno che la pipeline aggancerà FBref darà anche il nome per esteso, la titolarità, i minuti e i clean sheet.

Due delle tre chiedono una cartella, e sono cartelle diverse: quella dei listoni è dove stanno gli `.xlsx` scaricati da Fantacalcio.it, quella del dataset è dove sta il `manifest.json` prodotto dalla pipeline. A distinguerle sono il titolo della sezione e quello del dialogo di sistema, che non è generico — "Scegli la cartella dei listoni" e "Scegli la cartella del dataset" — perché un dialogo che dicesse "dataset" davanti a una cartella di `.xlsx` mentirebbe. E i due rifiuti si rimandano a vicenda, ognuno nominando la cosa che di là si può davvero cercare — che non è sempre un bottone. Chi apre una cartella di `.xlsx` sul dataset si sente nominare il titolo «Importa una cartella di listoni», perché lì il bottone dice «Scegli una cartella», cioè quello che ha appena fatto, e lo manderebbe in tondo; chi apre la cartella del dataset sui listoni si sente nominare il bottone «Importa il dataset», perché lì il titolo — «Dataset compilato» — non è un'azione.

**Due delle tre hanno l'anteprima**, e sono le due che leggono un `.xlsx`: confrontano col listone installato prima di scrivere — quanti nuovi, quanti aggiornati, chi esce e chi entra, con i nomi — perché è la sola forma in cui un listone rinumerato si vede finché è ancora reversibile. Quella della cartella dice in più cosa ha trovato e cosa ha ignorato, quante righe di storico e per quali stagioni, quanti giocatori l'avranno e quanti no. **Il dataset compilato scrive subito, senza anteprima**: la sua rete è un backup del database che precede ogni import, e un resoconto dopo con gli stessi numeri — nuovi, aggiornati, in uscita, rientrati. Chi esce e si trova in una rosa viene nominato per squadra in tutti e tre i casi: è il resoconto dell'import, non una vista permanente. La nota del manifest su una versione più recente arriva con T7b, insieme al download; la chiave API con la quota è T19.

**Impostazioni → Aggiornamenti.** Versione dell'app, e lo stato del controllo:

| Stato | Cosa si vede |
|---|---|
| Nessun aggiornamento | "Fanta Help 1.2.0 è l'ultima versione." e un bottone per ricontrollare |
| Disponibile | Numero di versione, note della release, **Scarica** |
| In scaricamento | Barra di avanzamento con la percentuale |
| Pronto | "La versione 1.3.0 è pronta." e **Riavvia e installa** |
| Solo macOS non firmato | "La versione 1.3.0 è disponibile." e **Apri la pagina di download** |
| Errore | Cosa è andato storto e il bottone per riprovare |

Il controllo parte da solo all'avvio, con qualche secondo di ritardo per non rallentare l'apertura. **Il download non parte mai da solo.** Scaricare centoventi megabyte senza chiedere, magari mentre qualcuno prepara l'asta col telefono in tethering, non si fa.

Quando c'è un aggiornamento pronto, nella barra laterale compare un pallino accanto a Impostazioni. Nient'altro: niente banner in cima, niente finestra che si apre da sola, niente puntino rosso lampeggiante. Un'app che ti interrompe per dirti che esiste una versione nuova è un'app che ti interrompe.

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

### 4.15 Riparazione di gennaio

Una sola per annata, e **in due tempi**: prima tutti svincolano, poi si compra. Il confine fra i due è un gesto esplicito, «Chiudi gli svincoli», e non un momento che l'app deduce.

Si apre dal resoconto, con «Apri la riparazione di gennaio», solo su un'annata che ha almeno una versione cristallizzata: la riparazione nasce **da** un resoconto, e alla fine ne produce un altro. Il bottone sta nel piede accanto a «Riapri per modifiche» — o, su un'annata già riaperta, accanto alla frase che lo dice — e quando la finestra esiste già al suo posto c'è «Vai alla riparazione». Il pannello fa tre domande — quanto torna indietro a chi resta in Serie A, quanto a chi non c'è più, e la puntata minima della riparazione — e sotto ogni coppia mostra l'esempio sul prezzo più alto della versione che si sta guardando («esempio · pagato 145 · recupera 73»), perché su un'asta dove tutti hanno pagato 1 «metà di 1 fa 1» non mostra niente.

**Prima il listone.** Il listone di gennaio si importa **prima** di aprire qualunque finestra, e non è una preferenza d'ordine: l'invariante 17 blocca l'import quando una lega **di quella stagione** è in `auction` o in `review`, e aprire una finestra porta l'annata in `review`. Aperta la prima, l'import è chiuso per tutte le annate della stessa stagione.

**Gli svincoli.** Ogni rosa, ogni riga col prezzo pagato e quanto tornerebbe indietro. Per la ragione proposta la cifra la calcola il main con la stessa `refundOf` che poi scriverà; per l'altra voce del commutatore la ricalcola lo schermo con la stessa funzione condivisa: in tutti e due i casi la cifra letta prima di confermare è quella che verrà scritta. Chi il listone di gennaio non ce l'ha più porta il marchio «non è più in Serie A» e nasce con quella ragione già scelta; su ogni riga la ragione è un commutatore a due voci che si oppongono, «resta in Serie A» e «non è più in Serie A», perché **confermare comprende dire di no**. L'intestazione di squadra mette l'etichetta prima della cifra, come il resoconto — il nome, e accanto «svincolati 3 · recuperati 24 · in mano 62» — e con zero svincoli mostra gli stessi campi con lo zero scritto. Una riga svincolata dice «pagato … · recuperati …», e il marchio lo porta solo chi non è più in Serie A. «Annulla» su una riga rimette l'acquisto com'era — stesso uuid, stesso prezzo, stessa sequenza — e vale solo finché gli svincoli sono aperti. E «Chiudi gli svincoli» si preme anche senza nessuno svincolo: la conferma allora chiede «Nessuno svincolo. Apro lo stesso l’asta di riparazione?», perché una riparazione in cui nessuno svincola è legittima — si comprano lo stesso chi era rimasto invenduto e chi è arrivato con un listone successivo.

Finché nessuno ha svincolato niente, «Cambia le regole» riapre il pannello — e lì l'esempio usa il prezzo più alto ancora in rosa — e «Annulla la riparazione» rimette l'annata dov'era. Al primo svincolo spariscono tutti e due, e il servizio rifiuta comunque.

Chiusi gli svincoli la schermata resta, senza più gesti: mentre si compra dice «Gli svincoli sono chiusi: adesso si compra.» con «Vai all’asta di riparazione»; a riparazione chiusa dice dove sta l'annata — da cristallizzare o già cristallizzata — e manda alla revisione o al resoconto. La voce «Riparazione» della barra laterale resta anche a riparazione finita.

**L'asta.** Non è una schermata nuova: è la revisione, con lo stesso pannello d'assegnazione e una banda in cima — `Riparazione di gennaio · minimo 1 · 34 giocatori liberi`. Quel conteggio è la sola definizione della popolazione comprabile che si veda, quindi la banda deve dire **quale** insieme conta: chiunque sia in Serie A a gennaio e non sia di nessuno — gli svincolati di stasera, chi era rimasto invenduto ad agosto, e chi è arrivato con un listone successivo. Non «svincolati più arrivi», che è un insieme più piccolo. Scelta una squadra, la banda aggiunge i suoi tre numeri — «Gambe Grosse: svincolati 1 · recuperati 16 · bruciati 15» — anche a zero, letti dallo stato d'asta e non ricalcolati: è la domanda che ci si fa mentre si assegna, con che soldi sta comprando quella squadra. Mentre gli svincoli sono aperti il pannello non c'è, e al suo posto c'è la frase «Gli svincoli sono ancora aperti: chiudili prima di comprare.».

Ogni riga libera dei risultati porta la sua provenienza: «svincolato da Gambe Grosse per 47», «non c’era nel listone precedente», e niente per chi era rimasto invenduto; una riga posseduta porta invece «Già a …». «Precedente» vuol dire dopo il primo listone della stagione, e coincide finché la stagione ne ha due, che è il caso normale; con un terzo import in mezzo, chi è entrato con quello resta marcato. La cifra sulla riga è **informazione, non il pavimento**: il pavimento dipende dalla coppia — solo la squadra che l'aveva paga la cifra intera per riprenderselo — e compare come segnaposto del campo prezzo appena la squadra è scelta. Nel flusso del §5 — prezzo, poi squadra — il campo è già pieno quando la squadra arriva, e il segnaposto lo vede chi compila fuori ordine; chi scrive sotto il pavimento legge comunque il rifiuto. Chi non è in Serie A a gennaio non compare affatto, nemmeno se è ancora in una rosa.

`Ctrl/Cmd+Z` funziona come dice il §5, e solo sugli acquisti nati nella finestra.

**La chiusura.** «Chiudi la riparazione», nel piede della revisione e solo mentre si compra, riporta l'annata a essere una revisione normale — adesso si sistemano le sviste di agosto — e sblocca «Cristallizza il resoconto», che fino a quel momento è spento con accanto «La riparazione è ancora aperta: chiudila prima di cristallizzare.». Chiede conferma in due clic e non con una finestra in mezzo allo schermo, come «Chiudi gli svincoli»: le fasi vanno solo avanti. Da lì l'intestazione della revisione dice «riparazione chiusa».

---

## 5. Il flusso di assegnazione

È l'unica interazione che va progettata al tasto. Tutto il resto può essere approssimativo, questa no.

### Sequenza

1. Il fuoco è già nel campo di ricerca.
2. Digiti due o tre lettere. I risultati appaiono sotto, il primo è preselezionato.
3. `↓` `↑` per cambiare selezione, `Invio` per scegliere. Il fuoco passa al prezzo.
4. Digiti il prezzo. `Invio`.
5. Il fuoco passa alla squadra, già precompilata con quella di turno. Se va bene, `Invio`. Altrimenti digiti le prime lettere o premi il numero della squadra.
6. `Invio` conferma. L'acquisto è registrato, il fuoco torna alla ricerca, il campo è vuoto.

Tre `Invio` e il nome del giocatore. Nel caso migliore, quando la squadra di turno è quella giusta e il prezzo è corto, sono circa dieci tasti.

### Dopo la conferma

- La riga della squadra nella griglia lampeggia una volta.
- I crediti contano al nuovo valore.
- Compare un toast in basso: "Lautaro Martinez → Real Fanta, 47 crediti" con **Annulla**, che resta dieci secondi.
- Se il formato è draft a turni, il turno avanza da solo.

### Correzione

`Ctrl/Cmd+Z` annulla l'ultimo acquisto in qualsiasi momento, anche a toast scaduto. Per correggere un acquisto più vecchio si apre la cronologia (`Ctrl/Cmd+H`), si trova la riga e si modifica o si elimina. Modificare un acquisto vecchio chiede conferma, perché lì l'errore è meno probabile dell'errore nel correggerlo. Dentro l'asta di riparazione il tasto funziona lo stesso e toglie solo gli acquisti nati nella finestra: quelli dell'asta di agosto si correggono a riparazione chiusa.

---

## 6. Scorciatoie da tastiera

| Tasto | Azione | Dove |
|---|---|---|
| `Ctrl/Cmd+K` | Vai alla ricerca | ovunque |
| `/` | Vai alla ricerca | fuori dai campi di testo |
| `↑` `↓` | Naviga i risultati | ricerca |
| `Invio` | Conferma il passo corrente, o il risultato evidenziato | assegnazione, ricerca |
| `Esc` | Svuota e ricomincia l'inserimento | asta |
| `Tab` `Shift+Tab` | Campo successivo o precedente | assegnazione |
| `1`–`9` | Scegli la squadra n-esima | campo squadra |
| `Ctrl/Cmd+Z` | Annulla l'ultimo acquisto | asta, asta di riparazione |
| `Ctrl/Cmd+H` | Cronologia operazioni | asta |
| `Ctrl/Cmd+G` | Il giro di chiamata | asta |
| `Ctrl/Cmd+F` | Apri i filtri | giocatori |
| `Spazio` | Espandi la rosa della squadra selezionata | griglia rose |
| `Ctrl/Cmd+P` | Modo proiezione | asta |
| `?` | Riferimento: scorciatoie e sigle | ovunque |

`?` apre un pannello a più sezioni: le scorciatoie, tutte le sigle dell'interfaccia con il significato per esteso, i ruoli Classic e Mantra, e i codici delle squadre quando i dati li portano. Le scorciatoie servono una volta sola, la prima sera, ma quella sera servono. Le sigle servono a chiunque non conosca a memoria la differenza tra `Pv` e `MV`, che è quasi tutti.

---

## 7. Casi limite

Ogni riga è un comportamento da implementare, non un suggerimento.

| Situazione | Comportamento | Messaggio |
|---|---|---|
| Giocatore già acquistato | Appare nei risultati ma non selezionabile, riga attenuata | "Già a Bomber Team per 34" |
| Slot del ruolo pieno | Assegnazione bloccata | "Real Fanta ha già 8 difensori" |
| Prezzo oltre i crediti residui | Bloccata | "Real Fanta ha 218 crediti" |
| Prezzo oltre la puntata massima | Bloccata | "Real Fanta può arrivare a 205: deve tenere 13 crediti per gli slot rimasti" |
| Prezzo sotto la puntata minima | Bloccata | "La puntata minima è 1" |
| Rosa completa | La squadra sparisce dal selettore | "Zona Cesarini ha completato la rosa" |
| Chiudi asta con rose incomplete | Permesso, con avviso | "3 squadre hanno slot liberi. Chiudere lo stesso?" |
| Import listone con una lega della stessa stagione in asta | Bloccato | "Real Fanta ha un'asta in corso su questa stagione. Aggiorna il listone quando l'asta è finita." |
| Import listone con una lega della stessa stagione in revisione | Bloccato | "Real Fanta è in revisione su questa stagione. Aggiorna il listone quando il resoconto è cristallizzato." |
| Giocatore infortunato in asta | Segnalato, mai bloccante | "Infortunato · rientro previsto a novembre · dato di 2 giorni fa" |
| Dati infortuni non disponibili | Colonna e avviso assenti, nessun errore | nessuno |
| Chiave API assente o rifiutata | Detto una volta nelle impostazioni | "La chiave non è valida. Gli infortuni restano nascosti." |
| Token del dataset non valido | Detto una volta, poi silenzio | "Non riesco a raggiungere la repo del listone. Puoi importare il file XLSX." |
| Giocatore sparito dal nuovo listone ma già acquistato | Resta in rosa, marcato | "Non è più nel listone del 5 settembre" |
| App chiusa a metà asta | Riapre allo stato esatto | nessuno |
| Ricerca senza risultati | Riga singola | "Nessun giocatore. Prova con meno lettere." |
| Ricerca su un nome che il listone non usa | Trovato lo stesso: si cerca anche sul nome per esteso | nessuno |
| Anomalia in revisione | Segnalata, mai bloccante | "Bomber Team ha sforato di 4 crediti" |
| Cristallizzazione con anomalie | Permessa, con conferma che le elenca | "3 anomalie non risolte. Cristallizzare comunque?" |
| Modifica su lega cristallizzata | Bloccata, con la via d'uscita | "Il resoconto è cristallizzato. Riaprilo per modificarlo." |
| Riapertura di un resoconto | Permessa, con avviso | "La prossima cristallizzazione creerà la versione 2. La versione 1 resta consultabile." |
| Modifica del regolamento a asta avviata | Bloccata | "Il regolamento si blocca quando parte l'asta." |
| Obiettivo o casella di un piano su un giocatore di un'altra stagione | Bloccato | "Questo giocatore non è nel listone Serie A 2026/27 dell’annata" |
| Stesso giocatore due volte nello stesso piano | Bloccato | "Svilar è già in questo piano" |
| Casella di un piano in un ruolo con gli slot pieni | Bloccata | "Il piano ha già 8 difensori: liberane una casella o alza gli slot." |
| Squadra con un nome già usato nella lega | Bloccata, il campo torna com'era | "C'è già una squadra che si chiama Bomber FC" |
| Squadra aggiunta, tolta o riordinata a asta avviata | Bloccata | "Le squadre si aggiungono, si tolgono e si riordinano prima dell'asta." |
| Lega creata con meno di due squadre | Bloccata | "Servono almeno due squadre." |
| Lega creata su una stagione non installata | Bloccata | "La stagione 2026-27 non è installata. Importa il listone prima di creare l’annata." |
| Cancellazione di un’annata con acquisti registrati | Bloccata | "Questa annata ha 12 acquisti: toglili dalla revisione prima di cancellarla." |
| Installazione aggiornamento con asta in corso | Bloccata | "Installare richiede il riavvio. Chiudi l'asta prima di aggiornare." |
| Controllo aggiornamenti senza rete | Silenzioso all'avvio, esplicito se richiesto a mano | "Non riesco a controllare gli aggiornamenti." |
| «Continua l'anno prossimo» senza un listone che la lega non abbia già | Il gesto non apre il wizard, lo dice | "Fanta fotta ha già un’annata per ogni listone installato: importa il listone nuovo prima di continuare." |
| Annata creata su una stagione che la lega ha già | Bloccata | "Fanta fotta ha già l’annata 2027-28. Togli quella dalla lega, o scegli un’altra annata." |
| Appaiamento a una squadra della stessa annata | Bloccato | "Le due squadre sono della stessa annata: l’antenata sta in un’annata precedente." |
| Appaiamento da un'annata che non sta in nessuna lega | Bloccato | "Quest’annata non fa parte di nessuna lega: mettila in una lega prima di appaiare le squadre." |
| Appaiamento a una squadra di un'altra lega | Bloccato | "Le due annate non sono della stessa lega." |
| Appaiamento a una squadra di un'annata successiva | Bloccato | "L’antenata dev’essere di un’annata precedente." |
| Appaiamento a una squadra già antenata di un'altra | Bloccato | "Gambe Grosse discende già da questa squadra: disfa quell’appaiamento prima." |
| Togliere un'annata dalla lega, con dei fili appesi | Permesso, con conferma che li conta | "L’annata 2026-27 esce da Fanta fotta e si sciolgono 3 appaiamenti fra le sue squadre e quelle delle altre annate. Continuare?" · al singolare "…e si scioglie 1 appaiamento fra le sue squadre e quelle delle altre annate. Continuare?" · a zero "L’annata 2026-27 esce da Fanta fotta. Non c’è niente da sciogliere: le sue squadre non sono appaiate.", senza conferma |
| Cancellare una lega con più annate e dei fili appesi | Permesso, con conferma che li conta | "Fanta fotta sparisce come lega, le sue 2 annate restano separate e si sciolgono 3 appaiamenti fra le loro squadre. Continuare?" · al singolare "…e si scioglie 1 appaiamento fra le loro squadre. Continuare?" · a zero fili "…le sue 2 annate restano, separate.", senza conferma · a una sola annata dentro la frase non nomina appaiamenti, perché un filo ha due estremità in due annate della stessa lega e con una sola non ne può esistere |
| Riparazione aperta su un'annata senza resoconto | Bloccata | "Cristallizza il resoconto prima di aprire la riparazione." |
| Seconda riparazione sulla stessa annata | Bloccata | "Questa annata ha già avuto la sua riparazione." |
| Annullare la riparazione con degli svincoli fatti | Bloccata | "Ci sono già 3 svincoli: la riparazione non si annulla più." · al singolare "C’è già 1 svincolo: …" |
| Cambiare le regole dopo il primo svincolo | Bloccata | "C’è già 1 svincolo: le regole non si cambiano più." · al plurale "Ci sono già 3 svincoli: …" |
| Un passo della riparazione ripetuto, o fatto nella fase sbagliata | Bloccato | "La riparazione è già andata avanti: questo passo non si rifà." |
| Stesso giocatore svincolato due volte | Bloccata | "Gambe Grosse l’ha già svincolato." |
| Svincolare a svincoli chiusi | Bloccata | "Gli svincoli sono chiusi: adesso si compra." |
| Comprare mentre gli svincoli sono aperti | Bloccato, e il pannello non c'è affatto | "Gli svincoli sono ancora aperti: chiudili prima di comprare." |
| Riprendersi il proprio svincolato sotto la cifra pagata | Bloccata | "Gambe Grosse lo aveva pagato 47 crediti: per riprenderlo serve la stessa cifra" |
| Comprare chi non è più in Serie A | Bloccato, e non compare nemmeno nei risultati | "Non è più in Serie A: durante la riparazione non si compra." |
| Togliere un acquisto durante la riparazione | Bloccato, con la via che esiste | in `release`: "Mentre gli svincoli sono aperti un acquisto si toglie svincolando, non cancellando." · in `bidding`: "Durante la riparazione un acquisto non si cancella. Se è stato fatto nella riparazione si può correggere; gli altri, a riparazione chiusa." |
| Correggere un acquisto di agosto durante la riparazione | Bloccata, e prezzo e squadra sono spenti | "Questo acquisto è di prima della riparazione: si corregge quando la riparazione è chiusa." |
| `Ctrl/Cmd+Z` nell'asta di riparazione senza acquisti nati lì | Bloccato | "Non c’è nessun acquisto della riparazione da annullare: quelli di prima si correggono a riparazione chiusa." |
| Cristallizzare a riparazione aperta | Bloccata, e il bottone è spento con la ragione accanto | "La riparazione è ancora aperta: chiudila prima di cristallizzare." |
| Import del listone con un'altra annata della stessa stagione in riparazione | Bloccato, e nomina una lega che può non essere quella | "Fanta fotta è in revisione su questa stagione. Aggiorna il listone quando il resoconto è cristallizzato." |

Sulla riga «App chiusa a metà asta» vale la pena essere espliciti: ogni acquisto è una transazione singola committata subito. Non esiste uno stato "in corso" da perdere, quindi non serve nessun salvataggio automatico e nessun recupero sessione.

---

## 8. Stati vuoti

Un'app usata una sera all'anno passa molto tempo vuota. Ogni schermata vuota dice cosa fare, in una riga, con l'azione accanto.

| Vista | Testo |
|---|---|
| Home | "Nessuna lega. Creane una per iniziare a preparare l'asta." |
| Obiettivi | "Nessun obiettivo. Aggiungi giocatori dalla scheda Giocatori con la stella." |
| Piani | "Nessun piano. Costruisci una rosa ipotetica per capire quanto ti serve per reparto." |
| Squadre | "Aggiungi le squadre che partecipano all'asta." |
| Cronologia | "Nessuna operazione ancora." |
| Lega senza annate | "Nessuna annata. Dal menu di un'annata, scegli «Metti in una lega»." |
| Lega con una sola annata | "Il confronto comincia dalla seconda annata — la apre «Continua l'anno prossimo»." |
| Appaiamento, prima annata della lega | "Questa è la prima annata: apri «Continua l’anno prossimo» e qui potrai appaiare le squadre." |
| Confronto, lega con una sola annata | "Questa lega ha 1 annata: il confronto comincia dalla seconda." |
| Confronto, spesa per reparto senza appaiamenti | "Nessuna squadra è appaiata. Appaia le squadre per vedere chi ha speso cosa da un anno all’altro." |
| Confronto, nessun giocatore ricomprato | "Nessun giocatore è stato comprato in più di un’annata. Il confronto si riempie da sé man mano che le aste si ripetono." |
| Confronto, annata fuori da una lega | "Questa annata non fa parte di nessuna lega." con un link «Apri l’annata» che torna alla sua scheda |
| Svincoli, nessuno fuori dal listone e nessuno svincolo fatto | "Nessun giocatore in rosa è fuori dal listone. Se il listone nuovo non è ancora importato, annulla la riparazione, importalo e riaprila." |
| Svincoli, nessuno fuori dal listone e almeno uno svincolo fatto | "Nessun giocatore in rosa è fuori dal listone." |

Le due righe della lega non portano il numero perché ce l'ha già l'intestazione sopra di loro, che conta fino a uno e a zero: «nessuna annata», «1 annata», «3 annate». Ripeterlo nella riga sotto sarebbe una balbuzie. E la seconda delle due non è uno stato *vuoto* — un'annata c'è: è il secondo termine del confronto che manca, e sono due cose diverse da dire.

Manca di proposito una riga per «la lega ha più annate ma nessuna è cristallizzata». Non è uno stato vuoto: la tabella della spesa per reparto **c'è**, con le sue colonne, e le annate ancora aperte hanno celle proprie e una riga di testo sopra che le nomina. Darle uno stato vuoto manderebbe a cercare il guasto dalla parte sbagliata — sembrerebbe che manchino le annate, e invece manca solo la cristallizzazione.

Una sola eccezione, ed è deliberata: lo **storico assente** di un giocatore. Lì non c'è nessuna azione da proporre, perché non ha giocato, e un invito inventato sarebbe peggio del silenzio. Quella riga constata: *"Nessuna presenza nelle stagioni disponibili (2023-24 → 2025-26)."* La finestra si nomina, e le stagioni si leggono da quelle presenti in `player_season_stat` invece di essere scritte a mano. Non si dice "esordiente": sarebbe spesso falso, perché molti di quei giocatori arrivano dall'estero o dalla Serie B.

---

## 9. Decisioni prese

- **Il modo proiezione entra nella v1.**
- **Il turno nell'asta a chiamata si mostra ma non avanza da solo.** C'è una freccia per farlo avanzare a mano. Nel draft a turni avanza automaticamente dopo ogni assegnazione.
- **Il grafico nello storico giocatore entra nella v1.**
- **Il confronto tra versioni del resoconto non entra nella v1.** Solo l'elenco con data e impronta.
- **Il regolamento si blocca all'avvio dell'asta.** Budget, slot, puntata minima e formato si modificano in `setup` e `pre_auction`, poi diventano di sola lettura fino alla fine. Le regole si concordano prima di iniziare, quindi non serve poterle cambiare a metà, e togliere quella possibilità elimina una categoria intera di stati incoerenti.
- **Le anomalie in revisione si raggruppano per squadra e si mostrano tutte.**
- **Il filtro dei titolari è un valore numerico di Pv minime**, con un chip preimpostato a 25, non un interruttore con una soglia nascosta.
- **La vista Giocatori mostra la stagione della lega aperta**, o la più recente importata. Il selettore compare solo con più di una stagione presente.
- **Le colonne che dipendono da FBref e dai dati vivi si nascondono quando la fonte manca**, invece di mostrarsi vuote.
- **Lo storico si nasconde solo quando non c'è, mai perché è poco.** Un giocatore senza nessuna riga nelle stagioni disponibili mostra una constatazione al posto della tabella. Chi ha giocato poco mostra quello che ha, con `Pv` accanto a qualificarlo: `6,80 su 4 Pv` nessuno lo confonde con `6,80 su 34 Pv`. Una soglia di "precedenti sufficienti" sarebbe la stessa soglia nascosta che il filtro dei titolari ha già rifiutato, e quattro partite a 7,5 sono il ragazzo esploso a maggio — un'informazione, non rumore. È diverso dal caso qui sopra: lì manca la **fonte** e la colonna è vuota per tutti, qui il valore esiste e riposa su poco. Sul listone 2026-27 il caso davvero vuoto riguarda 108 giocatori su 524.
- **Il modo proiezione passa da `F11` a `Ctrl/Cmd+P`**, perché `F11` è già lo schermo intero di sistema.
- **L'infortunio compare nel pannello di assegnazione**, non solo nella tabella, e non blocca mai l'acquisto.
- **Il giro di chiamata si deduce, non si impone.** L'app calcola e mostra: non
  rifiuta un acquisto fuori reparto, non muove il turno, e la freccia `▸` resta
  esattamente com'è. Quando il turno segnato a mano e quello dedotto discordano,
  il pannello lo dice in una riga invece di lasciare due verità sullo schermo.

---

## Prossimo passo

Documento 3: architettura. Struttura delle cartelle, contratti IPC tipizzati tra main e renderer, dove vive lo stato, configurazione di build e packaging.
