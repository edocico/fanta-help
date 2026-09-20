# Fanta-Help — Documento 5: Roadmap per Claude Code

> Ultimo documento della serie. Accompagna il `CLAUDE.md` da mettere nella radice della repo.

---

## 1. Come usare questa roadmap

**Un task per sessione.** Non incollare cinque task insieme sperando che li faccia tutti: il contesto si degrada e le decisioni tacite si moltiplicano.

**Dai solo i documenti che servono.** Ogni task indica quali. Fornire tutti e cinque ogni volta riempie il contesto di roba irrilevante e peggiora il risultato.

**I documenti stanno in `docs/` nella repo**, così Claude Code li può leggere invece di riceverli incollati. Il `CLAUDE.md` li richiama.

**Un pacchetto installabile alla fine di ogni fase.** Non alla fine del progetto.

### L'ordine e perché

L'infrastruttura rischiosa viene prima di tutto, la logica di dominio prima dell'interfaccia, l'asta prima del contorno.

Il modulo nativo è il punto di rottura più probabile dell'intero progetto. Scoprire che better-sqlite3 non si impacchetta su macOS con metà applicazione già scritta costa dieci volte più che scoprirlo il primo giorno, quando la risposta è ancora "cambiamo approccio".

---

## Fase 0 — Fondamenta rischiose

Nessuna funzionalità. Solo la prova che l'impalcatura regge.

### T1 · Spike di packaging
**Documenti:** 3 (§2, §7)

Scaffolding electron-vite + React + TS. Aggiungere better-sqlite3, aprire una connessione nel main, scrivere e leggere una riga, mostrarla nel renderer via IPC. Nient'altro.

Poi produrre gli installer per Windows, macOS e Linux con electron-builder e **installarli ed eseguirli davvero** su tutti e tre.

**Fatto quando:** i tre pacchetti si installano e la riga letta dal database compare a schermo. Su macOS con tasto destro → Apri, perché non è firmata.

**Attenzione:** `asarUnpack` con `bindings` e `file-uri-to-path`, `externalizeDepsPlugin()`, `postinstall: electron-builder install-app-deps`. Se il rebuild nativo si rivela insostenibile su una piattaforma, fermarsi e valutare `node-sqlite3-wasm` prima di andare avanti.

### T2 · Impalcatura visiva
**Documenti:** 2 (§2), 3 (§2)

Tailwind v4 + shadcn/ui, alias di percorso, `HashRouter`. Definire i token di colore e tipografia del documento 2 come variabili CSS. Una schermata sola con una tabella finta e i token applicati.

**Fatto quando:** la schermata ha lo stesso aspetto in sviluppo e nel pacchetto installato. È il punto in cui i percorsi `file://` di solito rompono gli asset.

---

## Fase 1 — Livello dati

### T3 · Schema e connessione
**Documenti:** 1 (§4, §5)

Schema Drizzle dal DDL del documento 1, migrazioni con drizzle-kit, connessione con i pragma, percorso assoluto per le migrazioni, `drizzle/` in `extraResources`.

**Fatto quando:** le migrazioni girano al primo avvio **nel pacchetto installato**, non solo in sviluppo.

### T4 · Contratto IPC
**Documenti:** 3 (§3)

`shared/contracts.ts` con la mappa canale → schema zod, tipi derivati, `register.ts` nel main con validazione, preload con `invoke` e `subscribe`, wrapper tipizzato nel renderer, involucro `Result<T>`, codici errore con i messaggi italiani.

Bastano due o tre canali reali. La struttura conta più della quantità.

**Fatto quando:** c'è il test che confronta la lista dei contratti con quella degli handler registrati e fallisce se divergono.

---

## Fase 2 — Pipeline dati

Questa fase è uno script separato in `tools/dataset/`, indipendente dall'app. Si può fare in parallelo.

### T5 · Stadio Fantacalcio.it
**Documenti:** 4 (§3, §4, §5)

Parser XLSX per quotazioni e statistiche. Ricerca della riga di intestazione, mappatura per nome di colonna, validazione zod, rifiuto del file intero se troppe righe falliscono. Normalizzazione dei nomi, chiavi `fc-<sourceId>`, riconciliazione tra stagioni, rapporto leggibile, `overrides.json`.

**Fatto quando:** produce un `v1.json.gz` valido da file reali, e **fallisce** se restano ambiguità irrisolte. C'è il test della normalizzazione dei nomi che il documento 6 §7 assegna a questo task: quattro casi, e proteggono tutta la riconciliazione a valle.

**Prima di scrivere il codice:** verificare l'ipotesi che gli `Id` del listone siano stabili tra stagioni, confrontando due listoni consecutivi. Se cade, cambia la strategia di riconciliazione.

### T6 · Stadi facoltativi
**Documenti:** 4 (§2, §3, §5)

Stadio FBref da CSV: minuti, titolarità, presenze, clean sheet, date di nascita. Stadio identificativi esterni per API-Football. Corrispondenza **dentro il club**. Nessuno dei due può far fallire lo stadio 1.

**Fatto quando:** il dataset esce con `hasFbref` e `hasExternalIds` corretti, e le corrispondenze mancanti finiscono nel rapporto senza bloccare.

**Nota, emersa in T14 e decisa dopo.** FBref porta anche il **nome per esteso**, che il listone non ha. Era una delle tre strade di T14b, ed è quella scelta: **questo task e T14b sono lo stesso lavoro** e si aprono insieme. Lo stadio resta «facoltativo» nel senso che non può far fallire lo stadio 1, ma non è più rimandabile — il nome per esteso non esiste da nessun'altra parte offline.

### T7 · Import nell'app
**Documenti:** 4 (§6), 1 (§4, invariante 10)

Manifest, download, verifica sha256, validazione, upsert su `(season_id, source_id)`, marcatura dei delisted, sostituzione delle statistiche, ricostruzione dell'indice FTS5, backup prima dell'import con rotazione a dieci.

**Fatto quando:** un secondo import con un listone diverso non tocca gli acquisti già registrati. Va testato esplicitamente: è l'invariante che si rompe in silenzio.

### T7b · Download del dataset — *rimandato da T7*
**Documenti:** 4 (§6, §8, §9), 3 (§5)

T7 ha fatto tutto l'import tranne la rete: legge il manifest da una **cartella** invece che dall'URL fisso. Quello che manca, e che va fatto tutto insieme perché è un pezzo solo:

- Manifest letto dall'URL fisso di `edocico/fanta-help-dataset`, che è privata.
- Token fine-grained di sola lettura, **iniettato in fase di build** da una variabile d'ambiente e mai nel sorgente: nella repo pubblica dell'app GitHub lo revoca da solo in pochi minuti.
- Download del `.json.gz` con la `fetch` nativa del main. Niente axios.
- **Il percorso del fallimento**, che è metà del task: token che non funziona → l'app lo dice **una volta sola**, passa all'import XLSX e non riprova a ogni avvio.
- Controllo all'avvio senza scaricare (§8): avviso discreto col bottone, e fallimento in silenzio quando manca la rete.
- Togliere l'ingresso `dir` da `dataset.import`. Quel canale prende un percorso del filesystem **solo** per questo buco: è l'unica cosa che oggi permette di indicare un dataset all'app.

Già fatto in T7, da non rifare: verifica `sha256`, confronto fra `latest` e la versione installata, validazione zod, la transazione unica, il backup con rotazione, le invarianti 10 e 17.

**Fatto quando:** un import parte dalla repo privata senza che nessun percorso locale compaia nel codice, e staccando la rete l'app lo dice una volta e resta usabile.

### T8 · Import XLSX in-app
**Documenti:** 4 (§6), 2 (§4.1)

Selettore di file, anteprima delle colonne riconosciute, **conferma della stagione**, creazione della riga `season` se manca, avviso esplicito che le statistiche non vengono aggiornate.

La schermata è l'onboarding dati del documento 2 §4.1, non una vista nuova: due possibilità affiancate senza preferenza suggerita, e l'altra è il download di T7b.

*Cambiato dopo.* L'onboarding oggi offre **tre** strade e una preferenza: davanti c'è l'import di una cartella di listoni, che porta anche lo storico, poi questo, e il download di T7b in fondo, presente e spento. Il §4.1 aggiornato è quello che vale.

**Fatto quando:** un import XLSX sopra una stagione che ha già lo storico aggiorna prezzi e ruoli e **non tocca** né le statistiche né gli acquisti.

---

## Fase 3 — Consultazione

### T9 · Vista Giocatori
**Documenti:** 2 (§4.4), 1 (§6)

Tabella virtualizzata con TanStack Table + Virtual, filtri come chip, ricerca fuzzy in memoria con uFuzzy, colonne condizionate a `season.has_fbref`, metriche derivate, selettore di stagione solo se ce n'è più di una.

**Fatto quando:** la ricerca risponde mentre digiti senza attesa percepibile su seicento righe.

Quello che il documento 2 §4.4 elenca e T9 **non** ha, perché ha bisogno di una lega: la fascia di colore della squadra che ha comprato e la riga attenuata (T13), la stella degli obiettivi (T12), il prezzo atteso e il punteggio sintetico (T11 per i pesi, T12 per le fasce), il pannello di dettaglio al click (T10). Non sono mostrati vuoti: vale la regola che il §4.4 si dà per le colonne FBref, «le nasconde invece di mostrare quindici trattini».

**Nota:** le etichette di colonna vengono da `src/shared/glossary.ts`, non scritte a mano nella tabella. La mappa è dati puri e può atterrare già qui; il componente `Abbr` che ne mostra l'espansione arriva più avanti, a T23. Farlo in quest'ordine evita di riscrivere le intestazioni due volte.

### T10 · Dettaglio giocatore
**Documenti:** 2 (§4.5)

Pannello laterale con anagrafica, storico in tabella, grafico FM/MV, indicatori derivati ognuno con una riga di spiegazione, blocco obiettivo.

Il blocco obiettivo **non** si costruisce qui: ha bisogno della lega (T11) e degli obiettivi (T12), e vale la regola del §4.4 che T9 applica già a fascia, stella e prezzo atteso — si nasconde invece di mostrarsi vuoto. Arriva a T12.

**Fatto quando:** il pannello si apre col click e si chiude con `Esc`, mostra lo storico completo di chi ce l'ha, e per chi non ha nessuna stagione passata mostra la constatazione del §8 al posto della tabella. Il confine è il numero che il §9 dà: **108 giocatori su 524** sul listone 2026-27, e va verificato contro il dataset, non a occhio — la stagione in corso ha una riga per tutti e 524, quindi una guardia che guardi «una riga qualsiasi» è vera sempre e lo stato vuoto non compare mai.

---

## Fase 4 — Lega

### T11 · Lega e squadre
**Documenti:** 1 (§3, §5), 2 (§4.2, §4.3)

Wizard a tre passi, squadre con colori e ordine, slot per ruolo, controlli di coerenza, transizioni di stato con canali espliciti.

**Attenzione:** il riordino delle squadre va fatto in transazione con indici temporanei negativi. Il vincolo di unicità non si tocca.

### T12 · Obiettivi e piani
**Documenti:** 2 (§4.6, §4.7)

Obiettivi per fascia e ruolo, avviso se la somma dei prezzi massimi di fascia 1 supera il budget. Piani con griglia degli slot e media disponibile per slot rimanente.

**Fatto quando:** dalla stella nasce un obiettivo nella lega attiva, la board lo mostra nella colonna del suo ruolo e lo si trascina fra le fasce; l'avviso sulla fascia 1 compare quando la somma dei prezzi massimi supera il budget; un piano mostra la media disponibile per slot rimanente e la ricalcola a ogni casella riempita.

**Attenzione:** `target.tier` è nullable di proposito — la stella aggiunge in un gesto solo e un gesto solo non può anche chiedere la fascia. La board ha una riga «senza fascia» che è quella, non un cestino.

### T12b · Punteggio sintetico e prezzo atteso — *emerso in T12*
**Documenti:** 1 (§6), 2 (§4.4)

Il documento 1 §6 descrive un punteggio configurabile per lega e un **prezzo atteso** che normalizza quel punteggio sulla distribuzione dei crediti per ruolo. La riga di T9 li attribuisce a «T11 per i pesi, T12 per le fasce», ma nessuna delle due righe li nominava e nessuno dei due task li ha costruiti: `league.scoring_weights` esiste nello schema, è nullo, e non ha ancora nessun lettore.

Serve: i pesi predefiniti differenziati per ruolo, la formula come funzione pura in `shared/domain.ts`, la normalizzazione del prezzo atteso, e le due colonne che il §4.4 elenca e che la vista Giocatori oggi nasconde applicando la propria regola sulle colonne che sarebbero vuote.

Non è un prerequisito dell'asta: T13 non lo legge. Resta da decidere se prima o dopo l'MVP.

---

## Fase 5 — Asta

Il cuore. I servizi prima dell'interfaccia, sempre.

### T13 · Servizi d'asta
**Documenti:** 1 (§5), 3 (§5)

Tutte le invarianti, in transazione, con la severità come parametro per la revisione. Puntata massima con la guardia a zero slot. Undo con cancellazione vera e scrittura nel log. Avanzamento turno solo nel formato draft.

**Fatto quando:** i test coprono le invarianti, e in particolare la puntata massima a rosa quasi completa e la regola di completabilità. **Nessuna interfaccia in questo task.**

### T14 · Interfaccia d'asta
**Documenti:** 2 (§4.8, §5, §6, §7)

Pannello di assegnazione col flusso a tre `Invio`, griglia rose, obiettivi liberi, scorciatoie, toast con annulla, cronologia, avviso infortunio non bloccante.

**Fatto quando:** un acquisto si registra senza toccare il mouse, e il fuoco torna alla ricerca vuota subito dopo.

### T14b · Il nome che si grida non è il nome del listone — *emerso in T14*
**Documenti:** 4 (§3, §4, §5), 2 (§4.8, §7)

**Il fatto.** Il listone nomina **per cognome**, e aggiunge un'abbreviazione del nome solo quando il cognome è ambiguo: nel 2026-27 succede a **89 nomi su 524**, perché ci sono due Martinez, due Thuram, due Pellegrini, due Stankovic. Non sempre è una lettera: dove una non basta il listone ne mette due — `Martinez Jo.`, `Pellegrini Lo.`, `Pessina Mas.` — o due puntate, `Esposito F.P.`, `Ederson D.S.`. Lautaro Martinez è `Martinez L.`. Chi digita «lauta» in asta non trova niente e riceve «Nessun giocatore. Prova con meno lettere.», che è la riga giusta del §7 detta al momento sbagliato: il problema non è che ha scritto troppo, è che ha scritto un nome che il listone non usa.

**Perché conta.** Il §1 mette l'asta al centro — «hai pochi secondi per registrare un acquisto mentre gli altri già chiamano il giocatore dopo» — e questo è l'unico punto in cui la ricerca sbaglia proprio nel momento in cui non c'è tempo. Chi bandisce grida il nome con cui il giocatore è conosciuto, non quello con cui Fantacalcio.it lo elenca.

**Perché non è stato risolto in T14.** Il nome per esteso **non esiste da nessuna parte offline**: `has_fbref` è `0` perché lo stadio facoltativo di T6 non è mai stato eseguito, e `player_external_id` ha una sola riga. Risolverlo dentro il renderer vorrebbe dire indovinare a runtime, che è il divieto del `CLAUDE.md` letto nel suo spirito: l'identità dei nomi si risolve offline e viaggia nel dataset.

**Le tre strade, per non riderivarle.**

1. **Stadio FBref (T6).** Porta il nome per esteso. Il campo va aggiunto in modo **additivo** e il lettore lo tratta come opzionale, quindi `formatVersion` non si alza — §4 del documento 4. La ricerca guarderebbe entrambi i nomi. Risolve anche il caso simmetrico di chi conosce solo il nome di battesimo, e accende le colonne `tit.`, `min` e `CS`.
2. **Sinonimi scritti a mano in `overrides.json`.** Poche voci, costruite offline come gli alias di identità. Poco codice, ma una lista che va tenuta viva ogni stagione e che si scopre vecchia solo fallendo in asta.
3. **Niente.** Il cognome funziona, si impara la prima sera, e 89 nomi su 524 hanno comunque bisogno del cognome per essere distinti.

**Deciso: la prima.** Lo stadio FBref, che il §2 del documento 4 chiamava facoltativo e che qui smette di esserlo. Le altre due sono state scartate per quello che sono: la seconda è una lista che invecchia in silenzio e si scopre vecchia solo fallendo in asta, cioè nel momento che il §1 dice essere l'unico senza tempo; la terza è vera ma risolve il problema dichiarandolo non un problema.

Ne seguono due cose. **T6 e T14b sono un lavoro solo** e vanno aperti insieme. E T6 cambia natura: non è più uno stadio che «non può far fallire lo stadio 1» e basta, è la sola fonte offline del nome per esteso. I CSV di FBref si scaricano a mano, come tutte le fonti: il `CLAUDE.md` non ammette scraper.

Le colonne `tit.`, `min` e `CS` si accendono con lo stesso lavoro: oggi la vista Giocatori le nasconde applicando la propria regola sulle colonne che sarebbero vuote.

**Fatto quando:** digitare il nome con cui il giocatore viene chiamato al tavolo lo trova. Il fissato si prende dal dataset costruito e non a memoria — `lauta` deve trovare `Martinez L.`, che è esattamente il caso da cui questo task è nato.

**Stato: la strada è costruita, il criterio non è ancora soddisfatto.** Il campo `fullName` attraversa pipeline, dataset, database, IPC e ricerca, ed è provato in ogni passaggio — ma i CSV di FBref non sono ancora stati scaricati, quindi nel dataset vero è nullo per tutti e 524 e `lauta` continua a non trovare. Le prove sono state fatte con un export FBref scritto a mano. Chi riapre questo task fa due cose: scarica i dodici file elencati in `tools/dataset/README.md`, rilancia `npm run dataset:build`, e rifà la verifica coi nomi che escono dal rapporto invece che con quelli inventati.

### T15 · Modo proiezione
**Documenti:** 2 (§4.9)

`Ctrl/Cmd+P`. Nasconde assegnazione e obiettivi, ingrandisce la griglia.

---

## Fase 6 — Chiusura

### T16 · Revisione
**Documenti:** 2 (§4.10), 1 (§5, invarianti 11 e 12)

Tabella unica con modifica in linea, aggiunta e cancellazione righe, pannello controlli raggruppato per squadra con **tutte** le anomalie visibili e mai bloccanti.

**Attenzione:** cambiare il giocatore di un acquisto ricalcola `slot_role` nella stessa transazione.

### T17 · Cristallizzazione
**Documenti:** 1 (§7), 2 (§4.11)

Serializzazione canonica, hash, snapshot versionati e non sovrascrivibili, riapertura.

**Fatto quando:** esiste il test che verifica che lo stesso contenuto con chiavi in ordine diverso produca lo stesso hash.

### T18 · Export e import
**Documenti:** 1 (§7), 2 (§4.11)

XLSX leggibile con una scheda per squadra, JSON nel formato dello snapshot, import JSON per riprendere o spostare una sessione.

---

## Fase 7 — Contorno

### T19 · Dati vivi
**Documenti:** 4 (§7), 3 (§5)

Servizio `availability`, client su `fetch` nativo con timeout e retry, aggancio per `player_external_id`, cache in `player_availability`, chiave in `safeStorage`, degradazione completa se manca qualcosa.

**Fatto quando:** togliendo la rete l'app mostra i dati in cache con la loro età e nessun errore.

### T20 · Aggiornamento applicazione
**Documenti:** 3 (§8), 2 (§4.12)

electron-updater su GitHub Releases, i sette stati, download mai automatico, installazione bloccata con asta in corso, stato `manual` su macOS che apre la pagina di download.

**Fatto quando:** tutti gli stati si guardano nell'app **senza pubblicare una Release**, e il rifiuto dell'installazione con una lega in `auction` si vede davvero. In sviluppo l'updater vero è inerte per due guardie sue, quindi la porta `UpdaterPort` riceve un doppione (`FANTA_FAKE_UPDATER`, solo fuori dal pacchetto) che percorre la scaletta. La prova da Release a Release resta aperta ed è la precondizione della prima pubblicazione.

**Attenzione:** T20 tira dentro il minimo di T21 — la vista Impostazioni esiste con la sola sezione Aggiornamenti, più la voce e il pallino nella barra laterale. Dati, Aspetto e Backup restano a T21, che dipende da T19 per la chiave API e la quota residua.

### T21 · Impostazioni
**Documenti:** 2 (§4.12), 4 (§7, §9)

Dati, Aggiornamenti, Aspetto, Backup. Chiave API con lo stato della quota residua.

---

## Fase 8 — Refactoring visivo

Dopo l'MVP, non durante. Le viste vanno prima costruite e usate: un design system applicato a schermate che non hanno ancora affrontato dati veri fissa decisioni prese al buio.

### T22 · Token e mappatura
**Documenti:** 7 (§3, §4, §9)

Primitivi e semantici in `:root`, blocco `@theme` con la mappatura shadcn **e con il namespace `--color-*` che genera le utility dell'app**, IBM Plex Sans per interfaccia e colonne, Archivo per titoli e cifre grandi.

**Fatto quando:** l'applicazione ha l'aspetto nuovo ovunque **senza che un solo componente sia stato modificato**. È il passo col miglior rapporto tra risultato e rischio, e va verificato da solo prima di andare avanti. Il criterio regge solo se le utility già in uso (`text-chalk-dim`, `border-line`, `bg-pitch-800`: 71 occorrenze) continuano a risolvere, quindi il §9 va applicato per intero e non solo nella parte shadcn.

### T23 · Primitivi dell'app
**Documenti:** 7 (§10)

`Figure`, `DataTable`, `FilterChip`, `RoleBadge`, `Abbr` — in inglese, come chiede il `CLAUDE.md`, e il §10 del documento 7 è stato allineato.

Con `Abbr` arriva anche il glossario condiviso, e con lui il pannello di riferimento.

**Debito recuperato, da T9 e T10.** Il glossario non esisteva, e i cinque `Intl.NumberFormat` con la funzione `show()` stavano ricopiati in due file — 667 byte per parte, identici byte per byte, coi commenti da una parte sola. Ora stanno in `src/shared/glossary.ts` e in `src/renderer/src/lib/format.ts`.

**Chiuso in T23, e per tre volte la premessa era sbagliata.**

- *«Le sigle sono scritte a mano in due file.»* Sono **otto** file del renderer per le sole sigle di metrica, **dodici** contando le lettere di ruolo e i codici squadra, più `src/shared/domain.ts` e `src/shared/workbook.ts`. Quello che la riga non nominava e conta più di tutti è `Reference.tsx`, che portava già un glossario di quindici voci.
- *«`?` passa da elenco delle scorciatoie a due sezioni.»* Le due sezioni c'erano dal T14. Il lavoro era far leggere la seconda dal glossario condiviso, e aggiungere le sezioni dei ruoli.
- *«La decisione aperta fra chiave-etichetta e chiave-colonna.»* Sciolta a favore dell'**etichetta**, con le prove nel §10 del documento 7: `Qt` non è il nome di nessuna colonna dei quattro listoni, sei voci su diciotto non hanno nessuna colonna su cui chiavare, e il documento 1 §8 aveva già chiuso la domanda gemella con «`matches_rated` internamente, `Pv` nell'interfaccia».

**Fatto quando:** nessun numero dell'applicazione è più scritto a mano dentro un `<span>`, e nessuna sigla compare fuori dal componente. Il tipo `Abbr = keyof typeof glossary` deve impedire che una sigla senza voce nel glossario compili.

### T24 · La board delle rose
**Documenti:** 7 (§3, §10, §11)

**Debito da T22.** I dieci colori squadra. `TEAM_COLORS` in `src/shared/domain.ts` porta ancora le tinte del documento 2 §4.3 — una passeggiata sulla ruota, dal corallo al magenta — mentre il §3 del documento 7 ne dà **dieci diverse**: le prime sei derivate da Okabe-Ito, con un pavimento misurato di ΔE 14,7 sotto protanopia e deuteranopia, e un ordine di assegnazione che fa parte del sistema. Sono due insiemi disgiunti, non due grafie della stessa cosa.

T22 non li ha toccati di proposito: sono un **dato**, salvato in `fanta_team.color` di leghe già giocate, non un token: cambiare la lista lascerebbe le squadre esistenti con colori fuori tavolozza, che il selettore non mostra più come scelte e la cui etichetta cade sull'esadecimale grezzo. Va deciso qui, dove la board esiste e si può guardare — ed è anche dove il §3 manda il proprio debito su `--team-10`, a ΔE 3,8 dal grigio-verde delle etichette.

Due cose da verificare insieme: la guardia di `domain.test.ts` che tiene i colori squadra lontani dai tre esagoni riservati va estesa, perché T22 ha aggiunto `--crimson #D06058` e `--moss #6FB584` ai semantici e nella lista attuale ci sono `#F2564D` corallo e `#5FC46B` prato, che nessun test separa da quelli.

Sostituisce il pannello a righe con una board a colonne: squadre in colonna, slot in riga raggruppati per ruolo. È l'unico cambiamento **strutturale** del refactoring, non solo di aspetto, quindi va isolato dagli altri.

**Debito da T14b.** La proiezione è l'unico schermo dell'asta che **legge chi non ha digitato**, e il nome per esteso non ci arriva: `Ctrl/Cmd+P` smonta il pannello d'asta, che è l'unico posto dove quel nome vive durante l'asta, e in grande resta `Martinez L.` mentre chi bandisce sta gridando «Lautaro». Non è stato fatto in T14b perché il §4.9 non è fra i suoi documenti, e non è stato fatto subito dopo perché questo task riscrive la proiezione da capo: fissare adesso una taglia fra le `--proj-*` vorrebbe dire misurarla due volte. Va deciso qui, e la taglia va misurata nell'app come tutte le altre.

**Fatto quando:** funziona con dieci squadre a rose piene, e la proiezione è la stessa board a scala doppia senza la striscia di assegnazione — non un secondo layout.

**Chiuso in T24, e tre premesse hanno ceduto alla misura.**

- *«Sotto i 1100px la board diventa una lista.»* I 1100 erano una larghezza di **finestra**, e la finestra non è la misura che decide: in asta il pannello di assegnazione ne prende 320 fissi. La soglia vera sta sulla board, è 1000px, ed è misurata sulla curva del troncamento dei 250 cognomi veri. La finestra è passata da 900×620 a 1440×900 con un minimo di 1100, perché a 900 la board non si sarebbe vista mai.
- *«Celle a 44px in proiezione.»* Non stanno su un proiettore 1080p: 25 slot da 44 fanno 1100px di sole celle contro 929,5 disponibili. La cella sale per gradini di altezza e i 44 arrivano dai 1440 in su. Nello stesso paragrafo, «cifre a `--num-xl`» non può valere per dieci intestazioni — dieci cifre da 56px fanno un'intestazione alta 242px — e vale per la sola puntata della squadra di turno, che è la cifra che il documento 2 §2 nomina.
- *«Reparto completo: la lettera del ruolo passa a `--confirmed`.»* Non applicabile: la lettera è condivisa da tutte le colonne e un reparto pieno è di una squadra sola. Il segnale è dentro la colonna.

**I dieci colori.** Sostituiti, e `0003_team_colours.sql` rimappa le leghe esistenti posizione per posizione — il colore non entra nello snapshot né nell'export, quindi nessuna impronta si muove. Il debito su `--team-10` è pagato: `#9AA69F` è diventato `#C67DBD`, cercato su tutto il gamut e non scelto a occhio. La guardia di `domain.test.ts` non è l'uguaglianza che la riga sopra chiedeva di estendere — estenderla non avrebbe protetto da niente, perché nessuna delle due tavolozze contiene un semantico alla lettera — ma due misure: il pavimento ΔE del §3 sulle prime sei sotto deficienza cromatica, e la distanza di ogni tinta dal grigio delle etichette.

**Il nome per esteso in proiezione** è innestato in `CalledPlayer`, e **non è mai stato visto**: `full_name` viene solo da FBref, lo stadio facoltativo di T6 non è mai stato eseguito, e il campo è nullo per tutti e 524. Con `spelledOut` che risponde `null` la fascia rende come prima. Da verificare il giorno che quello stadio gira.

### T25 · Viste e passata finale
**Documenti:** 7 (§4, §10, §14, §15)

**Debito da T22**, due voci che vanno insieme e che nessuna delle due si può fare da sola.

**I titoli di vista.** La riga di T22 chiede «Archivo per titoli» e il §4 li vuole a 24px. T22 ha dichiarato `--font-display` e `--text-heading` ma non li ha applicati: i dieci `<h1>` portano `text-lg`, cioè 18px, e il §15 vieta Archivo sotto i 20. Le due cose sono un cambiamento solo — famiglia **e** taglia — e per farlo da `base.css` servirebbe una regola globale che vince sul `text-lg` dichiarato nel componente, cioè esattamente la regola discendente che il blocco della proiezione argomenta di non scrivere. Si fa qui, vista per vista, che è già il modo di lavorare di questo task.

**La misura base.** Non c'è nessuna `font-size` su `html` né su `body`, quindi tutto ciò che non porta una classe `text-*` rende a **16px** — non ai 14 di shadcn che la lista dei tic del §14 va a cercare, e non ai 13 che il §15 fissa come tetto. La riga da aggiungere a quella lista è «la misura base a 16px», e questo è il task che la esaurisce.

Vista per vista, l'asta per prima. Poi la lista dei tic della sezione 14.

**Debito da T10:** il pannello di dettaglio non ha l'ingresso da destra in 150ms che il documento 2 §2 gli assegna e che il §7 del documento 7 tiene in tabella. È una delle quattro animazioni ammesse, quindi entra qui e non si aggiunge senza toglierne un'altra.

**Chiuso in T25, e quattro premesse hanno ceduto al conteggio.**

- *«I dieci `<h1>` portano `text-lg`.»* Sono **dodici** i titoli di vista, e portavano tre cose diverse: otto `text-lg`, uno `text-sm`, uno nessuna taglia — quello del resoconto, che ereditava dalla barra e sarebbe sceso a 12px con la mappatura della scala. E **due viste non avevano nessun `<h1>`**: Giocatori, che è lo schermo su cui si passa tutta la preparazione, e il ramo «resoconto non ancora cristallizzato», che disegnava il proprio titolo con un `<p>`.
- *«La riga da aggiungere alla lista dei tic è "la misura base a 16px".»* Vera, ed è stata aggiunta. Ma la lista aveva altre due voci che sembravano a zero e non lo erano: **due ombre** che non sono quella dell'app — `shadow-lg`, il default di Tailwind tarato su fondo chiaro — e **la transizione sull'hover di riga**, viva dentro `components/ui/table.tsx`, un file di 136 righe che nessuno importava. Sette voci su dieci erano davvero a zero, e verificarlo è costato meno che scoprire le tre.
- *«Il debito da T10: manca l'ingresso da destra.»* Delle quattro animazioni del §7 **ne mancavano due**: anche il toast, che nessuno aveva nominato. E la curva che il §7 chiama «unica» non compariva nel sorgente. Una lista chiusa si sbaglia in tutti e due i versi, e il passo 5 del §14 ne guarda uno solo — cerca le animazioni di troppo.
- *«Vista per vista, l'asta per prima.»* Il lavoro grosso non era nelle viste: era in `base.css`, e il task non lo nominava. Il ponte dei nomi vecchi che T22 aveva lasciato — 594 utility, con dentro `--taken` citato da un `@keyframes` che sarebbe diventato trasparente in silenzio togliendo il ponte per primo — e la scala, che senza i suoi due nomi non si poteva chiudere.

**Quello che il task non nominava e che pesava più di tutto.** `text-taken` non diceva quale delle due cose intendesse. Risolveva in `--unavailable`, che il §12 del documento 7 misura a **3,09:1** sul fondo dell'app e riserva per nome a «riempimento e icona, mai da testo». Delle sue 50 occorrenze, **42 erano testo colorato di ruggine**, sotto il pavimento di 4,5:1 — 35 rifiuti veri e sette affordance di un'azione distruttiva, che il §9 manda allo stesso cremisi per un'altra strada. Il colore che il §10 prescrive per una violazione bloccante, `--blocking` a 4,64:1, non era scritto **da nessuna parte**: `text-blocking` aveva zero occorrenze in tutto il renderer. Non è un rilievo di nomenclatura: è l'argomento del §3 per i nomi semantici, misurato una volta.

**E una guardia che non guardava.** `palette.sh` è l'hook che tiene l'ambra sul denaro. Discriminava sulla classe `figures`, cancellata in T23, e cercava `text-credit`, rinominato qui: la prima rottura lo faceva parlare a sproposito, la seconda lo avrebbe fatto tacere per sempre. Un hook che cerca una stringa del codice appartiene a chi quella stringa la rinomina.

**Cosa hanno trovato le due revisioni**, oltre a quello che era già scritto. Sette rilievi di copy e nove di fase, tutti verificati contro il codice e tutti veri — per questa repo è inconsueto, e la ragione è che il lavoro era quasi tutto meccanico e i rilievi cadevano sulle poche decisioni.

- **Una giustificazione falsa, non una svista.** Avevo alzato il gradino base di `--proj-credits` scrivendo che «l'app non lo raggiunge più, perché la finestra si apre a 1440×900»: avevo letto la taglia predefinita e non il minimo, che è `minHeight: 700`. È la trappola del breakpoint che la finestra non raggiunge mai, presa dal lato dell'altezza — e la riga del `CLAUDE.md` nominava solo `minWidth`.
- **Il cremisi era sotto il pavimento del §12 dove i rifiuti si leggono.** 4,28:1 su `--surface-panel` contro un pavimento di 4,5. È lo stesso difetto che questo task ha corretto in grande, in scala minore e dentro la correzione stessa: il §12 misurava il gesso su tre superfici e il cremisi su una.
- **Tre `text-micro` erano inerti**, in conflitto con un `${band.small}` interpolato: due `font-size` sullo stesso elemento, e a decidere è l'ordine di emissione. Undici dichiarati, dodici sullo schermo.
- **Il sostantivo accanto a una cifra che conta, ancora tre volte** — la categoria che il `CLAUDE.md` registra come sfuggita a tre task di fila, e che è sfuggita anche a questo.
- **Tre numeri erano sbagliati**: l'aritmetica del docblock di `Glyph` (12+7+2+4 faceva 25 solo perché il resto era vuoto), «42 violazioni bloccanti» che sono 35, e una frase che descriveva il passo meccanico come se fosse tutto il task.

**Misurato nell'app, con `/misura-layout`.** A 1440×871, che è la finestra come si apre: `body` a **13px** con interlinea **18,2**, `.label` a **11px peso 500**, i titoli di vista in **Archivo 24px peso 500** con interlinea 26,4, le intestazioni di pannello a **18px**. La riga della tabella dati sta a **40,00px** esatti, quindi il numero che T23 aveva fissato e che il virtualizzatore dichiara non è invecchiato. La cella della board misura **22px** in modo normale e **24** in proiezione, dove la board passa da 1080 a 1400px di larghezza perché il pannello di assegnazione si smonta, e l'insieme sta in **701px su 871 senza scorrere**. Il pannello di dettaglio entra con `panel-in` in **0,15s** sulla curva del §7. Le due scorciatoie nuove rendono in `rgb(143,160,150)`, cioè `--chalk-400`, che è il colore che il §10 nomina.

A 1100×672, la finestra più piccola che l'app permette: nella vista Giocatori il titolo occupa **100,1px** e la ricerca **618,6**, senza che nessuno dei due si schiacci — il rischio che questo task correva sulla riga più densa non c'è.

**Quello che non si è potuto misurare, e perché.** La scaletta `--proj-*` veste `RosterGrid`, la lista di ripiego, che `RosterPane` monta solo quando la colonna della board scenderebbe sotto i 98px — una soglia **per squadra**, non il 1000 piatto che il §10 scrive. La lega del database di sviluppo ha **3 squadre**, quindi la sua colonna misura 236px a finestra minima e la board non cede mai: la lista proiettata non è mai comparsa. Serve una lega da dieci squadre o più, e la lista *in proiezione* comincia a esistere da quattordici — perché senza il pannello di assegnazione la board guadagna 320px. È il caso che non esiste nei dati, applicato a un layout.

**Restava da misurare, e in parte resta.** Il `CLAUDE.md` vieta di calcolare a mente le taglie di un layout, e `/misura-layout` si invoca a mano. Le tre cose che questo task ha spostato e che vanno misurate in esecuzione: l'altezza delle due barre compatte di revisione e resoconto, ora che l'`<h1>` è a 24px invece che a 13; la riga della vista Giocatori, dove il titolo divide la larghezza col campo di ricerca; e — la sola delle tre che regge un vincolo dichiarato — la scaletta `--proj-*`, dove T25 ha mosso tutti e due i lati: `--proj-credits` da 18 a 20 in proiezione, e la riga normale da 14 a 13. Il vincolo è «in proiezione entrano almeno tante squadre quante nella schermata normale», il margine misurato in T15 era 9 contro 8, e il gradino base **si raggiunge**.

---

## Fase 9 — Lega multi-annata — *lavoro C*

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

## Fase 10 — Asta di riparazione — *lavoro B*

E' da qui che la conversazione del 5 settembre era partita, ed e' l'unica parte di tutto il progetto con una **scadenza vera: gennaio 2027**.

**Le quattro regole, come le ha specificate l'utente.**

1. Prima di ogni riparazione ogni squadra puo' **svincolare** giocatori.
2. Lo svincolo rimborsa **tutti o meta'** dei crediti pagati all'asta iniziale — e' una regola di lega, decisa **prima** della riparazione.
3. La percentuale dev'essere **impostabile diversa** per chi e' svincolato ma ancora in Serie A rispetto a chi non c'e' piu' (venduto all'estero).
4. I giocatori svincolati ancora in campionato possono essere **ricomprati da altre squadre**, con un prezzo minimo a scelta fra tre: almeno 1 credito come tutti, almeno meta' della cifra pagata inizialmente, oppure la cifra intera.

---

### I cinque ostacoli, come sono risultati

Erano cinque punti del codice, scritti il 5 settembre 2026 con le loro citazioni — nel §7 di `docs/superpowers/specs/2026-09-05-sezione-dati-import-rigenerabile-design.md`, fra le sei cose lasciate aperte per le due fasi — e riverificati il 6 e poi l'8 settembre, dopo la Fase 9. La progettazione dell'8 settembre ne ha **smontati due**, ne ha trovati **tre veri e più grandi di come erano scritti**, e ne sono usciti **tre che nell'elenco non c'erano** e che sono costati di più.

| Ostacolo | Come è andata |
|---|---|
| Un giocatore non può essere comprato due volte | **Vero, e va bene così.** `idx_purchase_player` resta, e lo svincolo cancella la riga `purchase` per davvero — che è la ragione che il documento 1 scrive fin dal primo giorno: «Un soft delete romperebbe l'indice unico su `(league_id, player_id)` e il giocatore annullato non sarebbe più riacquistabile.» Il problema non era il vincolo, era l'**ordine** delle due scritture |
| `delisted_at` non distingue i due casi | **Vero, e peggio.** Non è solo che non distingue: **torna a `null` da solo** quando il giocatore ricompare in un listone importato dopo, perché sta nell'oggetto `columns` che è insieme i valori e il `set` dell'upsert, in due file; un reimport che non lo contiene lo lascia marcato con la data di prima. La memoria della ragione vive in `player_release.reason`, congelata e mai riletta |
| I crediti residui non sono una colonna | **Vero, e il conto era toccato in sei punti, non in uno** — tre scrivono la sottrazione, uno la scala a rate, e due ne consumano il risultato senza sottrarre. **Chiuso** dai Task 1 e 8: la sottrazione ha una sola implementazione, `creditsOf`, e in `src/main/` non compare più. |
| L'invariante 16 congela le regole | **Smontato**, ed era già scritta la via d'uscita: le regole della riparazione stanno sulla **finestra** e non su `league`, quindi l'invariante resta vera parola per parola. `min_bid` della finestra non è `league.min_bid`, che viaggia dentro lo snapshot e non può cambiare senza rendere illegali gli acquisti di agosto |
| Il precedente di `delisted` che decide | **Smontato, e non era il punto.** Il divieto che quel precedente sembrava anticipare — «nessuno può comprare un delistato» — **non esisteva affatto**: misurato, un giocatore marcato è stato comprato il giorno dopo, e due commenti del confine dichiaravano il contrario. Va scritto da zero, ed è l'invariante 29 |

### I tre che nessuno aveva previsto

| Ostacolo | Dove |
|---|---|
| L'invariante 17 filtra per **stagione** e non per lega | Basta un'altra annata della stessa stagione in `auction` o `review` per rifiutare l'import a tutte, nominando una lega che non c'entra. Da qui l'ordine dei gesti: **il listone di gennaio si importa una volta sola, prima di aprire qualunque finestra** |
| La storia dei prezzi legge la tabella `purchase` **viva** | Cancellando la riga, il prezzo di agosto di ogni svincolato sparisce dallo storico pluriennale che la Fase 9 aveva appena costruito: numeri plausibili, niente che fallisca, e un errore di fattore quindici sulla cifra che guida le puntate. La query diventa acquisti ∪ svincoli — invariante 34 |
| Un sesto stato di `league` sarebbe stato una migrazione distruttiva | La migrazione che allarga il CHECK di `league_status` fa `DROP TABLE league` dentro una transazione dove `PRAGMA foreign_keys = OFF` è un no-op, svuota sette tabelle in cascata e stampa `migrate: ok`, uscita 0. È la stessa trappola che aveva fatto scartare lo split della Fase 9, ritrovata su un'altra colonna |

Il ragionamento completo sta in `docs/superpowers/specs/2026-09-08-asta-di-riparazione-design.md`; il piano che l'ha eseguito, in `docs/superpowers/plans/`.

---

## 2. Prompt di apertura

Da usare alla prima sessione, dopo aver messo i documenti in `docs/` e il `CLAUDE.md` nella radice.

> Progetto nuovo: app desktop Electron per l'asta del fantacalcio. Le specifiche complete sono in `docs/`, le convenzioni in `CLAUDE.md`. Leggi il `CLAUDE.md` e il documento 3 sezioni 2 e 7, poi facciamo solo il task T1 della roadmap: lo spike di packaging.
>
> Voglio la prova che better-sqlite3 si impacchetta e funziona su tutti e tre i sistemi prima di scrivere qualsiasi logica. Niente funzionalità, niente interfaccia oltre al minimo.
>
> Se qualcosa nelle specifiche ti sembra ambiguo o sbagliato, fermati e chiedimelo invece di decidere da solo.

L'ultima riga vale la pena ripeterla a ogni task.

---

## 3. Cosa fare quando qualcosa non torna

**Se una specifica sembra sbagliata**, probabilmente lo è: quattro documenti scritti a tavolino non sopravvivono intatti al contatto col codice. Correggila nel documento, non solo nel codice, altrimenti la prossima sessione ripartirà dalla versione vecchia.

**Se una trappola del `CLAUDE.md` si presenta lo stesso**, aggiungi cosa hai scoperto. Quel file è l'unica memoria che attraversa le sessioni.

**Se una fase si allunga troppo**, taglia. Il modo proiezione, i piani multipli e il grafico dello storico sono i primi tre candidati: nessuno dei tre serve per fare un'asta.

---

## 4. Lo stato del progetto

Le decisioni delle dieci fasi sono chiuse, e nessun punto resta aperto nei quattro documenti.

La **Fase 9 è fatta** — la lega multi-annata, per la strada additiva e non per lo split che questo documento descriveva. La **Fase 10 ha finito i suoi quattordici task**, quella qui sopra — l'asta di riparazione — decisa il 5 settembre 2026 insieme alla 9 e nata dalla stessa richiesta. Sul ramo `fase10-asta-di-riparazione` la finestra di riparazione ha il suo schema, i suoi servizi e i suoi canali, attraversa l'export e l'import di una sessione, ha la schermata degli svincoli, l'asta di gennaio dentro la revisione, la chiusura e il resoconto con i crediti recuperati e bruciati. Restano la revisione di fine fase, il pacchetto installabile da provare e la fusione in `main` di un ramo mai spinto, con una scadenza vera a gennaio 2027.

L'unica ipotesi che restava da verificare sul campo — la stabilità degli `Id` del listone tra stagioni — è caduta dalla parte buona in T5: su quattro listoni, 0 Id cambiati su 589 nomi confrontabili e 0 riciclati — 589 e' la misura su `tools/dataset/input`, che e' l'ingresso predefinito di quello script; sulla cartella dell'utente `fanta-help-dati` gli stessi quattro listoni ne danno **582**, perche' i due 2026-27 sono scaricamenti diversi. Lo storico si aggancia per `sourceId`. Si rilancia con `npm run dataset:verify-ids`, e il ragionamento sulla soglia sta in `tools/dataset/README.md`.

| Documento | Contenuto |
|---|---|
| 1 | Scope, modello di dominio, schema SQLite, 35 invarianti, formato snapshot |
| 2 | Direzione visiva, mappa delle viste, flusso d'asta, scorciatoie, casi limite |
| 3 | Struttura repo, contratti IPC, livello dati, sicurezza, build, aggiornamento |
| 4 | Tre fonti, pipeline offline, riconciliazione, import, dati vivi, le due repo |
| 5 | Questo: roadmap dei task |
| 6 | Suite di test. Aggiunto dopo l'avvio dell'implementazione, si innesta da T4 |
| 7 | Design system. Token, componenti, regole. Si applica in refactoring **dopo l'MVP** |
| `CLAUDE.md` | Regole e trappole, nella radice della repo |
| 0 | Revisione, chiusa. Registro di cosa era stato trovato |
