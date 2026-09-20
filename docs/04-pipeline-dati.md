# Fanta-Help — Documento 4: Pipeline dati

> Revisione 2. Reintroduce FBref come stadio facoltativo e aggiunge lo strato dei dati vivi.

---

## 1. Tre fonti, tre velocità

Il criterio che governa tutto il documento non è la fonte, è **la velocità con cui il dato cambia**.

| Velocità | Dati | Come arrivano |
|---|---|---|
| Una volta a stagione, con qualche ritocco a settembre | anagrafica, ruoli, quotazioni, FVM | file XLSX di Fantacalcio.it, pipeline offline |
| Ferme per sempre una volta chiusa la stagione | statistiche storiche | XLSX di Fantacalcio.it + CSV di FBref, pipeline offline |
| Ogni giorno | infortuni e squalifiche | API-Football, chiamata a runtime, in cache |

Andare online a runtime per i primi due non aggiunge niente e aggiunge fragilità. Congelare il terzo in un dataset generato tre settimane prima lo rende inutile.

### Cosa dà ciascuna fonte

**Fantacalcio.it — obbligatoria.** È l'unica che ha i dati fantacalcistici veri: ruoli Classic e Mantra, quotazioni, FVM, e soprattutto **media voto e fantamedia**. Quelle sono i voti delle pagelle, giudizi di redattori, non eventi oggettivi. Nessun'altra fonte al mondo le ha e nessuna le avrà mai.

Due file XLSX scaricabili: le **quotazioni** della stagione corrente e le **statistiche** di ogni stagione passata. Condividono la colonna `Id`, quindi si uniscono con una join banale.

**FBref — facoltativa.** Riempie i buchi che Fantacalcio.it lascia: minuti giocati, partite da titolare, presenze totali, clean sheet dei portieri, e l'**anno di nascita**, che al listone manca e che serve a distinguere gli omonimi.

L'anno e non la data: le tabelle di lega espongono `Born`, quattro cifre, mentre la data per esteso sta sulla pagina del singolo giocatore, che questa pipeline non scarica. Per gli omonimi l'anno basta quasi sempre — i due Thuram sono del 1997 e del 2001 — e le poche date vere si scrivono a mano in `overrides.json`. Nel dataset sono due campi distinti, `birthYear` e `birthDate`, perché un campo solo che a volte contiene `1997` e a volte `1997-08-22` obbliga chiunque lo legga a misurarlo prima di fidarsene.

Con un avvertimento importante. **A gennaio 2026 FBref ha perso l'accesso ai dati Opta**: il fornitore ha revocato i feed e imposto la cancellazione immediata dei dati dal sito, e Sports Reference si è adeguata. I dati avanzati sono stati cancellati e non possono essere forniti.

Sopravvivono i dati storici di base per oltre cento competizioni, che sono esattamente quelli che ci servono. Le pagine Serie A oggi espongono Standard Stats, Goalkeeping, Shooting, Playing Time e Miscellaneous Stats: sono rimaste le tabelle da box score, mentre Passing, Possession e Goal and Shot Creation sono sparite.

Conseguenza: **xG e xA non esistono più**, non sono fermi. Understat resta una strada per il futuro, ma è una terza corrispondenza di nomi da gestire per un dato che in asta si guarda poco.

**API-Football — facoltativa, a runtime.** Solo infortuni e squalifiche. Il piano gratuito dà 100 richieste al giorno con accesso a tutti gli endpoint senza eccezioni, la quota si azzera a mezzanotte UTC e le richieste non usate si perdono. Include gli endpoint Injuries e Sidelined. Gli infortuni si chiedono per lega e stagione con una sola richiesta: anche aggiornando ogni ora saremmo a 24 su 100.

Il resto degli endpoint non serve. I trasferimenti li copre l'aggiornamento del listone, le probabili formazioni a inizio settembre non esistono, le statistiche live sono inutili prima che il campionato cominci.

---

## 2. Architettura della pipeline

```
   [tu, una volta a stagione]                  [l'app]
            │                                     │
   scarichi 5 XLSX ─────────┐                     │
   esporti 12 CSV da FBref ─┤                     │
            │               │                     │
            ▼               ▼                     ▼
   ┌──────────────────────────────┐      ┌──────────────────────┐
   │  script offline              │      │  scarica il dataset  │
   │  tools/dataset/              │──►   │  verifica l'impronta │
   │  stadio 1: Fantacalcio.it    │      │  importa in SQLite   │
   │  stadio 2: FBref (opz.)      │      └──────────────────────┘
   │  stadio 3: id esterni (opz.) │                 │
   │  normalizza, riconcilia      │                 ▼
   └──────────────────────────────┘      ┌──────────────────────┐
              │                          │  API-Football        │
       repo GitHub privata               │  infortuni, in cache │
                                         └──────────────────────┘
```

### Lo script non va su internet

Vale ancora, e ora vale per due fonti invece di una. **Lo script prende in ingresso file già presenti sul disco**, che scarichi tu a mano.

Per Fantacalcio.it sono i due tipi di XLSX. Per FBref è l'export CSV che il sito offre per ogni tabella: tre tabelle per stagione, una volta a stagione.

Quante stagioni dipende da quante ne copre il file statistiche, non da un numero fisso: la pipeline scarta ogni stagione FBref che le statistiche non hanno («FBref copre la stagione, le statistiche no. Ignorata.»). Col §3 di questo documento — tre stagioni passate **più quella in corso** — fanno dodici file. La prima stesura ne diceva nove perché contava tre stagioni, prima che la stagione in corso entrasse nel dataset.

E per API-Football, la stessa disciplina: la rosa di ogni club si salva a mano da `/players/squads?team=<id>`, un file per club. La regola non ha un'eccezione qui — la rete a runtime resta concessa ai soli infortuni. Le rose cambiano una volta a stagione come tutto il resto di questa sezione, e chiedere gli id a ogni build sposterebbe online una cosa che è ferma.

In cambio: nessuno scraper da manutenere, nessun captcha, nessuna dipendenza dalla struttura HTML, e nessun problema di accesso automatizzato, visto che Sports Reference lo limita ma non limita certo lo scarico manuale.

Il costo onesto: diciassette file da procurarsi una volta a stagione invece di cinque, più le rose se si vuole lo stadio 3. Nessuno dei tre gruppi è obbligatorio oltre al primo.

```
tools/dataset/
├── input/                              non versionato
│   ├── quotazioni-2026-27.xlsx
│   ├── statistiche-2026-27.xlsx        la stagione in corso, vedi §3
│   ├── statistiche-2025-26.xlsx
│   ├── statistiche-2024-25.xlsx
│   ├── statistiche-2023-24.xlsx
│   ├── fbref/
│   │   ├── 2025-26-standard.csv
│   │   ├── 2025-26-playing-time.csv
│   │   ├── 2025-26-goalkeeping.csv
│   │   └── …
│   └── api-football/                   una risposta salvata a mano per club
│       ├── inter.json
│       └── …
├── overrides.json                      versionato, decisioni manuali
├── build.ts
└── output/
    └── 2026-27/v4.json.gz
```

### Gli stadi

**Stadio 1 — Fantacalcio.it.** Obbligatorio. Produce un dataset completo e utilizzabile. Se gli altri due non girano, l'app funziona con qualche colonna in meno.

**Stadio 2 — FBref.** Facoltativo. Aggiunge minuti, titolarità, presenze totali, clean sheet, date di nascita e **il nome per esteso**. Se salta, il dataset esce con `hasFbref: false` e l'app nasconde le colonne corrispondenti invece di mostrarle vuote.

Il nome per esteso è l'ultimo arrivato e cambia il peso dello stadio. Il listone nomina **per cognome** — `Martinez L.`, `Pellegrini Lu.`, `Esposito F.P.` — e chi grida un nome al tavolo grida quello per cui il giocatore è conosciuto: senza questo stadio, digitare `lauta` in asta non trova niente. Nessun'altra fonte offline ha quel nome. «Facoltativo» resta vero nel senso stretto — non può far fallire lo stadio 1 — ma non vuol più dire rimandabile.

Va tenuto distinto dagli altri quattro campi, perché si spegne in modo diverso. Minuti e clean sheet sono colonne che si accendono **per stagione**, con `season.has_fbref`; il nome per esteso è un dato **per riga**, e resta nullo per chi lo stadio non ha agganciato anche quando la bandiera è accesa. Nasconderlo a tutti perché manca ad alcuni sarebbe la lettura sbagliata.

**Stadio 3 — Identificativi esterni.** Facoltativo. Risolve la corrispondenza con API-Football e la scrive nel dataset. Senza, lo strato dei dati vivi non ha modo di agganciare un infortunio a un giocatore, e resta spento.

Nessuno stadio può far fallire quelli precedenti. Se lo stadio 2 non trova un file, lo dice e prosegue.

---

## 3. Le fonti in dettaglio

### Fantacalcio.it

| File | Colonne rilevanti |
|---|---|
| Quotazioni (stagione corrente) | `Id`, `R`, `RM`, `Nome`, `Squadra`, `Qt.A`, `Qt.I`, `Qt.A M`, `Qt.I M`, `FVM`, `FVM M` |
| Statistiche (stagioni passate e in corso) | `Id`, `R`, `Nome`, `Squadra`, `Pv`, `Mv`, `Fm`, `Gf`, `Gs`, `Rp`, `Rc`, `R+`, `R-`, `Ass`, `Amm`, `Esp`, `Au` |

**Tre stagioni di storico.** Coprono la carriera recente di chiunque conti, includono i giovani esplosi da poco e restano leggere. Nessuno compra un giocatore nel 2026 guardando come andò nel 2022.

**Più la stagione in corso.** Il file statistiche della stagione appena iniziata entra nel dataset come le altre: a un'asta di inizio settembre la forma attuale pesa quanto lo storico. È però la riga più fragile che il dataset contiene, e va trattata come tale. Alla seconda giornata del 2026-27, su 524 giocatori del listone **196 hanno `Pv 0`** e i restanti una o due partite: una media voto costruita su una partita non è la stessa cosa di una costruita su trentotto, e mostrarle uguali è fuorviante quanto sbagliare il numero.

`Pv` sono le partite **a voto**, non le presenze. La distinzione conta e va conservata fino all'interfaccia.

### FBref

| Tabella | Colonne prese |
|---|---|
| Standard Stats | `Player` (nome per esteso), `Born` (anno di nascita, quattro cifre), `MP`, `Starts`, `Min` |
| Playing Time | `Player`, `MP`, `Starts`, `Min` (più completa della Standard) |
| Goalkeeping | `Player`, `CS` (clean sheet), `Starts` |

Tre tabelle per stagione, esportate in CSV dal sito.

`Player` è in tutte e tre perché è la colonna con cui si fa la corrispondenza — ma è anche un **dato che si tiene**, non solo una chiave di aggancio: è il nome per esteso che il listone non ha. Fra le stagioni vince la grafia più recente.

### API-Football

Endpoint `injuries`, interrogato per lega e stagione. Una richiesta restituisce tutti gli indisponibili della Serie A.

Gli identificativi con cui agganciarli arrivano invece da `players/squads`, una richiesta per club, salvata su disco e letta dalla pipeline. Ventuno richieste su cento, una volta a stagione, contando quella che elenca i club.

---

## 4. Formato del dataset

### JSON compresso, non SQLite già pronto

Un JSON si apre e si legge; un `.db` binario no. Un diff fra due versioni dice cosa è cambiato tra il listone del 28 agosto e quello del 5 settembre; un diff fra due file SQLite è rumore.

E soprattutto: **il dataset è un formato di scambio, non un dettaglio interno del database.** Pubblicarlo come SQLite lo legherebbe allo schema dell'app, e ogni migrazione futura costringerebbe a rigenerare anche le stagioni passate.

Il costo è un import di meno di un secondo su seicento giocatori.

### Manifest

```json
{
  "format": "fanta-help/manifest",
  "formatVersion": 1,
  "seasons": [
    {
      "seasonId": "2026-27",
      "label": "Serie A 2026/27",
      "latest": "v4",
      "versions": [
        {
          "version": "v4",
          "publishedAt": "2026-09-05",
          "playerCount": 643,
          "hasFbref": true,
          "hasExternalIds": true,
          "url": "2026-27/v4.json.gz",
          "sha256": "a91f4c2…",
          "note": "Aggiornamento dopo la chiusura del mercato"
        }
      ]
    }
  ]
}
```

Il campo `note` compare nell'interfaccia quando l'app propone l'aggiornamento. "Aggiornamento dopo la chiusura del mercato" dice se conviene; "v4 disponibile" non dice niente.

### Dataset

```json
{
  "format": "fanta-help/dataset",
  "formatVersion": 1,
  "seasonId": "2026-27",
  "version": "v4",
  "generatedAt": "2026-09-05T18:22:00Z",
  "hasFbref": true,
  "hasExternalIds": true,
  "sources": [
    { "kind": "quotazioni",  "file": "quotazioni-2026-27.xlsx",  "sha256": "…" },
    { "kind": "statistiche", "season": "2025-26", "file": "…",   "sha256": "…" },
    { "kind": "fbref",       "season": "2025-26", "file": "…",   "sha256": "…" }
  ],
  "serieATeams": [ { "name": "Inter", "code": "INT" } ],
  "players": [
    {
      "sourceId": 2764,
      "identityKey": "fc-2764",
      "name": "Martinez L.",
      "fullName": "Lautaro Martínez",
      "team": "Inter",
      "roleClassic": "A",
      "rolesMantra": ["A", "Pc"],
      "qtClassicInitial": 32, "qtClassicCurrent": 32,
      "qtMantraInitial": 34,  "qtMantraCurrent": 34,
      "fvmClassic": 145, "fvmMantra": 152,
      "birthDate": "1997-08-22",
      "birthYear": 1997,
      "penaltyTaker": true,
      "penaltyTakerSource": "manual",
      "externalIds": { "fbref": "d609edc0", "apiFootball": 30435 }
    }
  ],
  "stats": [
    {
      "identityKey": "fc-2170",
      "seasonId": "2025-26",
      "team": "Inter",
      "roleClassic": "A",
      "matchesRated": 34, "avgVote": 6.41, "fantaAvg": 9.12,
      "goals": 24, "goalsConceded": 0, "assists": 6,
      "penaltiesTaken": 8, "penaltiesScored": 7,
      "penaltiesMissed": 1, "penaltiesSaved": 0,
      "yellowCards": 5, "redCards": 0, "ownGoals": 0,
      "matchesPlayed": 36, "starts": 33, "minutes": 2874, "cleanSheets": null
    }
  ]
}
```

I due campi del nome non sono un doppione. `name` è **come il listone lo scrive**, ed è quello che l'app stampa dappertutto: nelle rose, nel resoconto, nello snapshot. `fullName` è come lo chiama chi lo bandisce, arriva da FBref, e serve a **trovarlo**, non a rinominarlo. Le prime stesure di questo documento scrivevano `"name": "Lautaro Martinez"`, che è il nome vero di una persona vera e non è mai stato il contenuto di quel campo: il listone 2026-27 lo elenca come `Martinez L.`, ed è da lì che è nato il T14b della roadmap.

`fullName` è nullo per chi lo stadio 2 non ha agganciato, e per tutti finché non gira. Chi lo legge non deve mai contarci.

`sources` con le impronte dei file di partenza serve a una cosa: fra sei mesi, davanti a un dato strano, poter dire con certezza da quale file veniva.

### Aggiungere un campo

**Un campo nuovo è additivo, e il numero di versione non si muove.** `formatVersion` dice se un file vecchio è ancora leggibile, non se il formato è cresciuto: chi legge tratta ogni campo aggiunto come opzionale, e solo un cambiamento che rende illeggibile ciò che è già stato pubblicato alza il numero.

La regola è scritta qui perché è già stata violata una volta, e nel modo più silenzioso possibile. T6 aggiunse `birthYear` **obbligatorio** lasciando `formatVersion` a 1: ogni dataset pubblicato prima smetteva di validare pur continuando a dichiararsi della stessa versione, e nessuno se ne accorse perché fino a T7 nessuno rileggeva un dataset. Il rimedio è una riga dello schema, non un numero: il campo si dichiara nullable con valore predefinito nullo, così la chiave può mancare in ingresso ed è sempre presente in uscita, e nessun lettore deve ricordarsi che potrebbe non esserci.

`fullName` è entrato così.

**Il dataset non filtra per significatività.** Ogni giocatore del listone porta tutte le righe di statistica che le fonti gli danno, comprese quelle a `Pv 0` della stagione appena iniziata. Stabilire che una riga è troppo magra per essere mostrata è una decisione di presentazione, e sta nell'app, dove si può cambiare idea. Congelarla qui significherebbe dover rigenerare il dataset per ripensarci.

### I rigoristi designati

Non stanno in nessun file, e spostano molto il valore in asta. Due strade che convivono.

**Derivazione automatica.** Chi ha calciato almeno tre rigori nella stagione precedente si marca come rigorista, con fonte `derived`. Sbaglia sistematicamente su chi ha cambiato squadra: un rigorista designato altrove non è detto che lo sia nella squadra nuova.

**Designazione manuale**, in `overrides.json`, una voce per squadra:

```json
"penaltyTakers": { "Inter": ["fc-2170"], "Juventus": ["fc-4412", "fc-3305"] }
```

Le manuali vincono sempre. Compilarle richiede dieci minuti a inizio stagione e le informazioni sono ovunque nelle guide all'asta.

La distinzione tra `derived` e `manual` arriva fino all'interfaccia: un rigorista designato a mano è un'informazione certa, uno dedotto è un indizio, e mostrarli uguali sarebbe fuorviante.

---

## 5. Riconciliazione

Due problemi diversi che la stessa macchina risolve.

### Tra stagioni

`identityKey` deve restare la stessa attraverso gli anni, altrimenti le statistiche del 2023-24 non si agganciano al giocatore del listone 2026-27.

1. **`fc-<sourceId>`**, se Fantacalcio.it mantiene lo stesso `Id` tra le stagioni. Va verificato confrontando due listoni consecutivi.
2. **Nome normalizzato più anno di nascita**, dove l'`Id` è cambiato. L'anno arriva da FBref; la data per esteso, nei pochi casi in cui l'anno non basta, si scrive a mano in `overrides.json`.
3. **Nome normalizzato più squadra**, ultima risorsa, con revisione manuale.

### Tra fonti

FBref e API-Football hanno i propri identificativi. La corrispondenza si fa **dentro il club**: entrambe le fonti hanno la squadra, quindi i candidati scendono da seicento a una trentina, e il cognome li separa quasi sempre.

Il caso che rende evidente perché serve: in Serie A giocano **due Thuram**, Marcus e Khéphren. Una corrispondenza sul solo cognome li fonde in una persona con statistiche assurde, e non te ne accorgi finché non guardi quella riga. Ma giocano in squadre diverse, quindi cognome più club li separa da solo. Con l'anno di nascita in aggiunta, la corrispondenza è deterministica: 1997 contro 2001 li tiene separati anche se un giorno finissero nello stesso club.

### Normalizzazione dei nomi

```
minuscolo
  → decomposizione NFD e rimozione dei diacritici
  → rimozione di apostrofi e punteggiatura
  → collasso degli spazi multipli
```

`Vlahović`, `N'Dicka` e `Sánchez` diventano `vlahovic`, `ndicka`, `sanchez`. Serve anche alla ricerca nell'app, dove si digita senza accenti.

### Gli override

Le decisioni manuali si scrivono una volta e sopravvivono a ogni rigenerazione.

```json
{
  "aliases": [
    { "identityKey": "fc-2170", "alsoKnownAs": ["fc-8891"], "note": "Id cambiato nel listone 2025-26" }
  ],
  "birthDates": { "fc-4412": "2003-01-14" },
  "externalIds": {
    "fc-2201": { "fbref": "a1b2c3d4", "apiFootball": 1100 }
  },
  "penaltyTakers": { "Inter": ["fc-2170"] }
}
```

### Il rapporto

Ogni esecuzione produce un rapporto leggibile accanto al dataset:

```
Riconciliazione 2026-27 v4
──────────────────────────
643 giocatori nel listone
612 collegati a statistiche storiche via sourceId
 19 collegati via nome + data di nascita
  9 senza storico (esordienti o nuovi arrivi)
  3 AMBIGUI → richiedono una decisione

FBref            631/643 collegati, 12 senza corrispondenza
                 1974 righe arricchite da 12 file
                 628 nomi per esteso, 611 diversi dal nome del listone
API-Football     628/643 collegati, 15 senza corrispondenza

AMBIGUI
  "Pereira" corrisponde a 3 identità storiche
  "Sanchez" corrisponde a 2 identità storiche
```

Lo script **fallisce** se restano ambigui non risolti negli override: o il dataset è pulito o non esce. Tre minuti di revisione l'anno valgono la certezza che nessuna riga sia sbagliata in silenzio.

Le corrispondenze mancanti con FBref e API-Football invece **non** fanno fallire: quei giocatori avranno qualche colonna in meno, non un dato sbagliato.

Le due cifre dei nomi per esteso sono separate di proposito. La prima dice quanti giocatori hanno un secondo nome; la seconda quanti ce l'hanno **diverso** dal nome del listone, cioè per quanti la ricerca ha guadagnato qualcosa. Su un cognome di una parola sola le due fonti scrivono la stessa cosa, e contarlo come un nome in più direbbe che T14b ha funzionato molto più di quanto abbia fatto.

---

## 6. Import nell'app

### Dal dataset scaricato

1. Legge il manifest dall'URL configurato, che è fisso.
2. Confronta `latest` con la versione installata per quella stagione.
3. Scarica il `.json.gz` e verifica lo `sha256`. Se non corrisponde, si ferma.
4. Valida tutto con zod prima di toccare il database.
5. Importa in una transazione unica.

### Le regole

**Upsert su `(season_id, source_id)`.** Un reimport aggiorna quotazioni, ruoli e squadra senza toccare gli id locali, quindi gli acquisti continuano a puntare alle stesse righe.

Questa regola poggia su un'ipotesi che per molto tempo non è stata verificata dove conta: che Fantacalcio.it non rinumeri i giocatori **dentro** una stagione. La prova del §5 — «va verificato confrontando due listoni consecutivi» — riguarda annate diverse, e `verify-ids.ts` prende i listoni in ordine cronologico. Dentro una stagione non c'era misura, e per averla serviva una cosa che non avevamo: un secondo listone della stessa annata.

**Misurato il 5 settembre 2026, sul primo che è arrivato.** Due `Quotazioni_Fantacalcio_Stagione_2026_27.xlsx` scaricati in momenti diversi: 524 giocatori il primo, 531 il secondo, **500 `Id` in comune**, 31 solo nel nuovo e 24 solo nel vecchio. Nessun `Id` riassegnato a un giocatore diverso. L'ipotesi regge, e il reimport fa quello che la regola promette.

È **una** misura su **una** coppia, non una garanzia: la cosa che protegge da una rinumerazione futura non è questo numero, è il confronto che l'anteprima mostra prima di scrivere (documento 2 §4.12). Se un giorno l'anteprima dicesse «531 nuovi, 524 in uscita» invece di «31 e 24», quello è il giorno in cui l'ipotesi è caduta — e si vede prima di aver toccato il database, che è l'unico momento in cui serve saperlo.

**Chi sparisce si marca, non si cancella.** Invariante 10 del documento 1. Un giocatore ceduto all'estero a fine agosto sparisce dal listone di settembre, ma se qualcuno l'ha comprato deve restare in rosa, visibile e marcato.

**Chi entra prende una data.** È `player.arrived_at`, e la timbrano tutt'e tre le strade d'import, ognuna in due punti — la cartella prende il primo dei due dalla scrittura che condivide col dataset. In un punto solo se ne coprirebbe metà.

Il primo sono i `values` dell'upsert, e **mai** il suo `set`. La stessa mappa di colonne fa da valori all'inserimento e da ramo `DO UPDATE` al conflitto: una data messa lì verrebbe riscritta su ogni riga a ogni reimport, e «chi è nuovo a gennaio» diventerebbe «tutti». È lo stesso meccanismo che azzera `delisted_at`, letto dall'altro verso: chi era già qui si tiene la data con cui è arrivato.

Il secondo è un ciclo a parte per i rientrati, ed è la metà che si dimentica. Chi era marcato e torna è una riga che **esiste già**, quindi l'upsert lo manda sul ramo `DO UPDATE` e gli lascia la data che aveva: senza quel ciclo resterebbe fuori proprio il gruppo che all'asta di gennaio è nuovo quanto un aggiunto. Per la stessa ragione l'anteprima non mostra i soli inseriti: `entering` è l'unione dei due, chi non c'era e chi era uscito.

**Le statistiche si sostituiscono per intero — per stagione, non per giocatore.** Non hanno riferimenti da nessuna parte, quindi cancellare e reinserire è più semplice e più sicuro. Ma *cosa* si cancella è cambiato di scopo quando le strade d'import sono diventate tre: si cancellano le righe delle identità che il file nomina, **limitatamente alle stagioni che quel file porta**, e non tutte le righe di quelle identità.

La ragione è che un file che porta una stagione sola non deve cancellare quelle di cui non parla. Col dataset compilato le due letture coincidono — porta tutta la storia di ogni giocatore che nomina, quindi svuotare il giocatore o svuotare le sue stagioni è lo stesso gesto — e per questo la differenza è rimasta invisibile finché è esistita una strada sola. Con una cartella che porta il solo 2027-28, cancellare per sola identità toglierebbe le quattro annate precedenti nella stessa transazione, e il resoconto direbbe che è andato tutto bene perché ha scritto ogni riga che aveva.

Il filtro è un **prodotto**, non l'insieme delle coppie riscritte: ogni stagione che il file copre, per ogni identità che nomina. La differenza è raggiungibile — un'identità nominata ma di cui il file non dice niente per una delle stagioni che copre perde la riga che aveva lì — ed è voluta, perché è così che un reimport toglie una riga che non deve più esserci. Misurato sulle due cartelle di listoni: importare `fanta-help-dati` scrive 227 righe per il 2023-24, e importarci sopra `tools/dataset/input` ne cancella 219 e ne riscrive 219, senza perdite; le altre 8 appartengono a identità che il secondo listone non nomina affatto, e restano intoccate.

Una stagione che il file non copre non viene mai toccata, ed è questo che lascia a un giocatore comprato il suo storico dopo che è uscito dal listone.

**L'indice FTS5 si ricostruisce a ogni import.**

**Un backup del database precede ogni import.**

**Bloccato negli stati `auction` e `review`, e solo per le leghe di quella stagione.** Cambiare le quotazioni mentre si riconciliano i prezzi pagati è sbagliato quanto farlo durante l'asta. In `closed` non si riconcilia più niente e il resoconto è già cristallizzato: un import non lo tocca, e bloccarlo lì rendeva l'aggiornamento del listone impossibile per sempre dalla prima asta finita — che è esattamente il caso di gennaio, dopo il mercato invernale.

### Dal file XLSX

Serve ad aggiornare le quotazioni a mercato aperto senza rigenerare il dataset, e a far funzionare l'app se la repo non è raggiungibile.

**A quale stagione appartiene?** Il file non lo dice in modo affidabile, e se non c'è mai stato un download non esiste nessuna riga in `season`. Quindi **l'import chiede sempre di confermare la stagione**, proponendo quella più recente presente o quella dedotta dal nome del file, e crea la riga `season` se manca.

**Cosa aggiorna e cosa no.** Il file quotazioni non contiene statistiche. Un import XLSX aggiorna ruoli e prezzi; lo storico resta quello che c'era. Se non c'era niente, l'app funziona ma le colonne di rendimento sono vuote, e va detto invece di lasciarlo scoprire.

### Dalla cartella dei listoni

La terza strada, e quella del primo avvio: una cartella di `.xlsx` scaricati da Fantacalcio.it — quotazioni e statistiche di più annate insieme — letta in un gesto solo. Esiste perché la fonte obbligatoria del §1 sono due file, e finora l'app ne sapeva prendere uno alla volta.

**Cosa legge.** I file si riconoscono dal nome, `Quotazioni_…_<annata>.xlsx` e `Statistiche_…_<annata>.xlsx`, e da lì si ricava la stagione. Quello che nella cartella non è un listone finisce in un elenco a parte, detto e non scartato in silenzio. Il nome però propone soltanto: a decidere che foglio sia è la riga d'intestazione, con le stesse regole della sezione qui sotto. Due file scambiati di posto — che stanno nella stessa cartella di download, ed è l'errore più facile che ci sia — vengono rifiutati per le colonne che mancano, non importati alla rovescia.

**Cosa installa.** La stagione più recente che ha un file quotazioni, e accanto lo storico di ogni stagione che la cartella porta, quella installata compresa.

**L'aggancio è per `Id`, mai per nome.** La chiave è la `identity_key` del §5, `fc-<Id>`, la stessa in ogni stagione: è precisamente il caso per cui la riconciliazione fra annate esiste, e qui non serve nessuna corrispondenza di nomi. Le righe di statistica il cui `Id` non è nel listone che arriva si scartano: sono lo storico di chi oggi nessuno può comprare. I nomi che una stagione passata usava per un `Id` diverso si **contano** e si riportano nell'anteprima — zero finora — senza che nessuno ci agganci niente.

**Misurato**, sugli otto file della cartella `fanta-help-dati`, quattro annate dal 2023-24 al 2026-27: 531 giocatori nel listone 2026-27, 2599 righe di statistica lette, **1413 tenute** e 1186 scartate, 407 giocatori con almeno una stagione passata e 124 senza.

I numeri dicono di quale cartella parlano perché ce n'è più d'una. `tools/dataset/input`, la copia che alimenta la pipeline, ha gli **stessi otto nomi** e due file diversi — le due 2026-27 — e sulla stessa funzione dà 524 giocatori, 1417 righe tenute, 1151 scartate, 416 con storico e 108 senza. Le due terne non si contraddicono: sono due popolazioni.

**Cosa non porta.** Due gruppi, e il secondo è quello che si dimentica.

Dalla pipeline, e quindi presenti nel dataset compilato **oggi**:

- le **sigle delle squadre**: `serie_a_team.code` resta nullo, mentre `build.ts` le ricava troncando il nome a tre lettere, senza che nessuno stadio facoltativo c'entri. Sono undici i punti che scrivono `teamCode ?? teamName` — nove in sei viste del renderer, due in `auction.ts`, che serve le altre due — quindi da un database nato di sole cartelle si legge il nome per esteso ovunque l'app stampi la squadra di un giocatore. E la sezione «Squadre» del riquadro `?`, che elenca sigla e nome, sparisce: la costruisce da chi ha una sigla, e non ne ha nessuno;
- i **rigoristi designati**: `player.penalty_taker` resta a zero, mentre `build.ts` li deduce da `penalties_taken >= 3` dell'ultima stagione passata. Il dato grezzo arriva — la colonna `Rc` viene scritta in `player_season_stat` come sempre — è la derivazione a non esserci. Il filtro «rigoristi» della vista Giocatori, il glifo `◉` accanto al nome e la riga «Tira i rigori.» del dettaglio non trovano nessuno.

Da FBref, e quindi assenti anche dal dataset compilato finché quello stadio non gira: il **nome per esteso**, l'**anno di nascita**, le **presenze totali**, le **partite da titolare**, i **minuti**, i **clean sheet**, e gli **id esterni** di `player_external_id`, che sono ciò a cui il §7 aggancia gli infortuni.

Fuori da tutt'e due i gruppi c'è la **data di nascita** per esteso, che non viene da nessuna fonte: si scrive a mano in `overrides.json` (§4 qui sopra), e nessuna delle tre strade la può derivare. Oggi `birthDates` è vuoto e `player.birth_date` è nullo su tutti e 524 i giocatori del dataset compilato — misurato aprendo `v1.json.gz` — quindi non è una differenza fra le strade, è una colonna che aspetta qualcuno.

**E toglie una cosa.** Riscrivendo lo storico delle stagioni che porta scrive `has_fbref` falso, quindi le quattro colonne FBref tornano nulle sulle righe che riscrive: un foglio di Fantacalcio.it non ha una colonna da rimetterci. Oggi il conto è zero, misurato e non supposto — lo stadio facoltativo non è mai stato eseguito, e nessuna riga di questo database ne porta — e l'anteprima lo dirà il giorno che non sarà più zero. L'import di un file singolo la domanda non se la pone: non tocca le statistiche.

**Prima di scrivere.** Un'anteprima con la stessa forma di quella del file singolo — quali file ha trovato e quali ha ignorato, quante righe e quante stagioni, quanti giocatori avranno storico e quanti no, e il confronto con il listone già installato — poi un backup del database, e poi la scrittura. Valgono le stesse regole di qui sopra: l'upsert, la marcatura di chi esce, il timbro di chi entra, l'indice FTS5 ricostruito, e il blocco dell'invariante 17.

### Robustezza del parser

Il file cambia impaginazione tra un anno e l'altro.

- Trova la riga di intestazione cercando quella che contiene sia `Nome` che `Squadra`, invece di assumere che sia la prima.
- Mappa le colonne **per nome dell'intestazione**, mai per posizione.
- Valida ogni riga con zod.
- Se più di una manciata di righe fallisce, **rifiuta il file intero** e mostra quali colonne non ha riconosciuto. Un import parziale silenzioso è peggio di un import fallito.

---

## 7. Lo strato dei dati vivi

L'unica parte dell'app che parla con la rete durante l'uso normale.

### Regole

**Il client HTTP sta nel main, mai nel renderer.** Tiene la chiave fuori dal processo che esegue interfaccia, lascia stretta la policy di sicurezza dei contenuti e scrive la cache direttamente in SQLite.

**Niente axios.** Il main gira su Node 22, che ha `fetch` nativo. Per un endpoint bastano trenta righe di wrapper con timeout via `AbortSignal`, un retry e la mappatura degli errori. Axios porta interceptor e pipeline di trasformazione che qui non servono.

**L'interfaccia legge sempre dalla cache, mai dalla rete.** Il refresh è esplicito o su intervallo lungo. Senza rete si vede il dato con la sua età, "infortuni aggiornati 2 giorni fa", invece di un errore o di una rotella. **Nessuna chiamata di rete blocca mai niente.**

**L'aggancio è per identificativo.** La risposta dell'API si collega ai nostri giocatori tramite `player_external_id`, risolto offline. Nessuna corrispondenza di nomi a runtime.

**Quota.** Una richiesta per lega e stagione copre tutti gli indisponibili. Refresh non più di una volta l'ora, mai automatico in ciclo. L'endpoint di stato non consuma quota e restituisce le richieste rimanenti, che arrivano comunque come header su ogni risposta: entrambi vanno mostrati nelle impostazioni.

### La chiave

Stesso problema di estraibilità del token del dataset, ma qui c'è una risposta migliore: **la chiave la mette l'utente nelle impostazioni**. Siccome è arricchimento facoltativo, "registrati gratis e incolla la chiave" è un attrito accettabile, e una chiave rubata del piano gratuito costa a qualcuno cento richieste al giorno.

Un valore predefinito iniettato in fase di build resta, per comodità del gruppo. La chiave si conserva con `safeStorage` di Electron, cifrata a riposo, non in chiaro nella configurazione.

### Degradazione

Senza chiave, senza rete, o senza identificativi esterni nel dataset, lo strato è semplicemente assente: nessuna colonna infortuni, nessun avviso in asta, tutto il resto identico.

---

## 8. Aggiornamenti del listone

L'app controlla il manifest all'avvio ma **non scarica da sola**. Mostra un avviso discreto con la nota del manifest e il bottone per aggiornare.

Il controllo fallisce in silenzio: senza rete non compare né avviso né errore. È una comodità, non una funzione critica.

---

## 9. Le due repo

Il dataset sta in una repo separata da quella dell'app, con visibilità opposta. Non è organizzazione, è conseguenza di chi possiede i dati.

| | Contenuto | Visibilità | Perché |
|---|---|---|---|
| `edocico/fanta-help` | codice, Release installabili | **pubblica** | l'aggiornamento automatico via GitHub Releases funziona senza autenticazione |
| `edocico/fanta-help-dataset` | manifest e dataset | **privata** | i dati sono di Fantacalcio.it, non vanno ridistribuiti |

Su GitHub un nome come `fanta-help/dataset` non esiste: le repo sono `proprietario/nome`. Una cartella `dataset/` dentro la repo dell'app la renderebbe pubblica insieme al codice, che è esattamente ciò da evitare.

### Il token

Una repo privata non si legge senza autenticazione, quindi l'app si porta dietro un token.

Va detto senza girarci intorno: **un token dentro un'applicazione distribuita è estraibile.** Non è un segreto, è una serratura sulla porta di casa di amici. Quello che si può fare è ridurre il danno a zero:

- Token **fine-grained**, sola lettura, valido **solo** su `fanta-help-dataset`.
- **Iniettato in fase di build** da una variabile d'ambiente, mai nel sorgente. Altrimenti finisce nella repo pubblica dell'app e GitHub lo revoca da solo in pochi minuti.
- Revocabile e sostituibile con una nuova build.

**Se il token non funziona**, l'app lo dice **una volta sola**, passa all'import XLSX e non riprova a ogni avvio. Un errore che si ripresenta a ogni apertura per una funzione facoltativa è rumore. Il ricontrollo resta disponibile a mano nelle impostazioni.

E soprattutto: l'import dai file di Fantacalcio.it è una strada alternativa completa. L'app è pienamente usabile senza mai toccare la repo del dataset — e da quando esiste l'import di una cartella lo è **anche con lo storico**, che il file singolo non porta. Restano fuori le sigle delle squadre, i rigoristi designati e i campi FBref: il §6 li elenca.

---

## 10. Rischi

**Il formato dei file cambia.** Succederà. Il parser fallisce nominando la colonna mancante, non produce un dataset silenziosamente sbagliato.

**Gli `Id` del listone non sono stabili tra stagioni.** Ipotesi da verificare confrontando due listoni consecutivi prima di scrivere il codice. Se cade, la cascata della sezione 5 la gestisce, al prezzo di più override.

**FBref cambia ancora.** Ha già perso i dati avanzati una volta. Per questo lo stadio è facoltativo e il dataset resta valido senza: se un giorno sparisce anche il resto, si perdono quattro colonne, non l'applicazione.

**API-Football cambia piano o limiti.** Stesso ragionamento: strato facoltativo, degradazione pulita.

**Licenza.** I dati di Fantacalcio.it sono proprietari e la repo del dataset è privata, condivisa solo col gruppo. FBref si consulta con l'export manuale, non con uno scraper. L'import XLSX permette a chiunque di usare l'app col proprio file scaricato per conto suo, e vale la pena tenere le due strade separate proprio per questo.

---

## 11. Punti aperti

Nessuno che blocchi la scrittura del codice.

Da rivalutare in futuro: se il gruppo si allarga, il token condiviso smette di essere ragionevole, e la strada sarà pubblicare solo un dataset ridotto ai dati non proprietari lasciando il resto all'import XLSX.

---

## Riferimenti

- Documento 1: scope e modello dati
- Documento 2: flussi e schermate
- Documento 3: architettura
