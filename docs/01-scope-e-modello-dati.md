# Fanta-Help — Documento 1: Scope MVP e modello dati

> Revisione 2. Incorpora i rilievi della revisione, il rientro di FBref come stadio facoltativo e lo strato dei dati vivi.

---

## 1. Decisioni fissate

| Ambito | Decisione |
|---|---|
| Modalità di gioco | **Classic + Mantra** entrambe dalla v1 |
| Fonti dati | **Fantacalcio.it** (obbligatoria) + **FBref** (arricchimento facoltativo) + **API-Football** (dati vivi, facoltativo) |
| Distribuzione dataset | Download da repo GitHub privata + import dai file di Fantacalcio.it — una cartella di listoni o un singolo XLSX — come alternativa completa |
| Formato asta | **A chiamata con rilanci** e **draft a turni**, selezionabile per lega |
| Persistenza | SQLite locale (better-sqlite3 + Drizzle) nel processo main |
| Aggiornamento app | **Incluso nella v1**, via GitHub Releases |
| Rete | Nessuna sync tra istanze in v1. Export/import JSON |
| Chiusura | Fase di **revisione** modificabile, poi **cristallizzazione versionata** |

---

## 2. Scope della v1

### Dentro

**Setup dati**
- **Tre strade d'import, che non danno la stessa cosa.** Una **cartella di listoni** scaricati da Fantacalcio.it — quotazioni e statistiche di più annate insieme — che installa il listone più recente e aggancia lo storico di tutte le stagioni che porta; un **singolo XLSX** di quotazioni, per aggiornare prezzi, ruoli e squadre a mercato aperto senza toccare lo storico; il **dataset compilato** dalla pipeline, scaricato dalla repo privata, che in più delle altre due porta le sigle delle squadre, i rigoristi designati e — il giorno che lo stadio facoltativo girerà — i campi FBref. Il documento 4 §6 le descrive una per una.
- Al primo avvio si sceglie fra le prime due, e la schermata mette per prima la cartella: fra quelle due è la sola che riempie le colonne di rendimento. Il download arriva con T7b: finché non c'è, la schermata lo mostra spento invece di nasconderlo.
- Il dataset è versionato per stagione. Più stagioni coesistono nel database.

**Gestione lega**
- Creazione: nome, stagione, modalità, formato asta, budget, puntata minima, modificatore di difesa.
- Squadre partecipanti: nome, allenatore, ordine, colore, flag "questa è la mia".
- Slot per ruolo, predefiniti 3/8/8/6.
- Più leghe coesistono.

**Consultazione giocatori**
- Tabella di tutti i giocatori con quotazioni Classic e Mantra, FVM, ruoli, squadra.
- Statistiche storiche: partite a voto, MV, FM, gol fatti e subiti, assist, rigori, cartellini.
- Se lo stadio FBref è stato eseguito: presenze totali, partite da titolare, minuti, clean sheet.
- Se lo strato dati vivi è configurato: stato di infortunio o squalifica, con la data dell'ultimo aggiornamento.
- Filtri combinabili, ricerca istantanea con tolleranza ai refusi, scheda di dettaglio con lo storico.

**Preparazione all'asta**
- Liste di obiettivi per lega: fascia, prezzo massimo, rating, note.
- Simulazione rosa entro budget e slot, con più piani alternativi confrontabili.

**Asta live**
- Registrazione acquisto con pochi tasti, command palette, undo, cronologia.
- Dashboard di tutte le rose: slot per ruolo, crediti residui, puntata massima, spesa per reparto.
- Avvisi bloccanti sui vincoli e **avviso non bloccante se il giocatore selezionato è infortunato**.
- Modo proiezione per un secondo schermo.

**Revisione e chiusura**
- Stato di revisione con tutti gli acquisti liberamente modificabili in una tabella unica.
- Pannello controlli con le anomalie raggruppate per squadra, tutte mostrate, mai bloccanti.
- Cristallizzazione: snapshot numerato con data e impronta. Riapribile, le versioni precedenti restano.
- Export in XLSX e JSON, import JSON per riprendere o spostare una sessione.

**Aggiornamento dell'applicazione**
- Controllo automatico all'avvio, download e installazione su richiesta esplicita.

### Fuori dalla v1

| Rimandato | Perché |
|---|---|
| Sincronizzazione LAN | Complessità sproporzionata. Le fondamenta (identità stabili, snapshot versionati) si posano adesso. |
| Riconciliazione tra versioni di partecipanti diversi | Serve la LAN. In v1 c'è solo la versione dell'admin. |
| Gestione del campionato (formazioni, punteggi, calendario) | È un'altra app. Qui ci si ferma alla chiusura dell'asta. |
| Probabili formazioni | A inizio settembre non esistono ancora in forma utile. |
| xG e xA | La fonte non esiste più: FBref ha perso l'accesso ai dati avanzati a gennaio 2026. Understat resta una strada per il futuro. |
| Previsioni con modelli statistici | Prima serve che l'app funzioni. |
| Verifica di copertura dei moduli Mantra | Candidato numero uno per la v1.1. |

---

## 3. Modello di dominio

Il database si divide in tre strati, e la separazione è la scelta architetturale più importante del documento.

**Dati di riferimento** — stagioni, squadre di Serie A, giocatori, quotazioni, statistiche. Di sola lettura per l'utente, rigenerati a ogni import, mai modificati a mano.

**Dati utente** — leghe, squadre partecipanti, acquisti, obiettivi, piani. L'unica cosa che l'utente crea e l'unica che va protetta nei backup.

**Dati vivi** — disponibilità dei giocatori. Provengono dalla rete, hanno una data di scadenza implicita e sono una cache: se spariscono, l'app funziona lo stesso con qualche colonna in meno.

Conseguenza pratica: un reimport del listone a mercato aperto non deve mai toccare gli acquisti registrati. L'import fa un upsert, non un `DELETE`+`INSERT`.

```
app_instance                        (riga unica: identità di questa installazione)

season
 ├── serie_a_team
 └── player ──┬── player_mantra_role
              ├── player_external_id       (fbref, apiFootball)
              ├── player_availability      (cache dei dati vivi)
              │
              └─(identity_key)─── player_season_stat

league_series                       (la lega: «Fanta fotta», che dura più anni)
 └── league                          (un'annata: una stagione, un budget, uno stato)
      ├── league_slot
      ├── fanta_team ──── purchase ────► player
      │     └─(team_lineage)───► fanta_team di un'annata precedente
      ├── target ────────────────────► player
      ├── plan ──── plan_item ────────► player
      ├── auction_log
      └── league_snapshot
```

### Identità stabili

Gli id autoincrement funzionano dentro un database, non tra database diversi. Siccome in futuro due istanze dovranno confrontare le loro versioni dello stesso resoconto, **lega, squadre partecipanti e acquisti portano un UUID** oltre all'id locale. L'id resta la chiave interna, l'UUID è l'identità che viaggia negli export.

Per i giocatori l'identità che viaggia è `identity_key`, nella forma `fc-<sourceId>` costruita sull'`Id` del listone di Fantacalcio.it.

La scelta di quella forma non è estetica. Il file quotazioni **non contiene le date di nascita**, quindi una chiave costruita su nome più data non sarebbe generabile durante un import XLSX, che è la strada di riserva su cui l'app deve poter contare sempre. La chiave basata sull'`Id` si genera da entrambe le fonti.

### Identità tra fonti diverse

FBref e API-Football hanno ciascuno i propri identificativi. Farli corrispondere ai nostri **a runtime** sarebbe fragile e avverrebbe nel momento peggiore, durante l'asta.

La corrispondenza si risolve **offline**, nello script che genera il dataset, e viaggia dentro di esso in `player_external_id`. A runtime le ricerche sono sempre per identificativo e sempre deterministiche. La stessa struttura accoglie qualsiasi fonte futura senza toccare l'architettura.

### Entità

**Season** — la stagione del listone. Porta versione del dataset e data di import, così l'app può dire "stai usando il listone del 28 agosto" e proporre un aggiornamento.

**SerieATeam** — le 20 squadre. Entità separata perché serve filtrare per squadra.

**Player** — il calciatore in una stagione: ruolo Classic, quotazioni, FVM, rigorista designato. Non contiene statistiche, che sono storiche e coprono più stagioni. `arrived_at` è la data in cui la riga è entrata nel listone della stagione: `0` per le righe che c'erano prima della `0005`, il momento dell'import per chi entra dopo — compreso chi rientra dopo essere uscito, che un ciclo a parte ristampa in ognuno dei tre servizi d'import. «Nuovo» è chi ha una data **più alta del minimo della stagione**, non chi ha una data diversa da zero: una stagione nata dopo la migrazione parte tutta dall'istante del suo primo import. Vuol dire «entrato dopo il listone fondatore», che coincide con «non c'era nel listone precedente» finché la stagione ne ha due; con un terzo import in mezzo, chi è entrato con quello resta marcato. E **non sta nell'oggetto `columns`** di `listone-import.ts` e `dataset-import.ts`, che è insieme i valori da inserire e il `set` dell'upsert: messa lì si riscriverebbe a ogni reimport e «nuovo» diventerebbe «tutti».

**PlayerMantraRole** — separata perché nel Mantra un giocatore ha da uno a tre ruoli (`Dc;Ds`, `E;W`, `T;A`). In una stringa non si potrebbe filtrare con un indice. `position` conserva l'ordine del listone, che indica la preferenza.

**PlayerExternalId** — la corrispondenza con FBref e API-Football, risolta offline.

**PlayerSeasonStat** — le statistiche di una stagione, agganciate a `identity_key`. Le colonne provenienti da Fantacalcio.it sono sempre presenti, quelle da FBref solo se lo stadio facoltativo è stato eseguito.

**PlayerAvailability** — cache dello stato di infortunio o squalifica, con la data del recupero. Non è un dato di riferimento e non è un dato utente: è una fotografia con una scadenza.

**LeagueSeries** — la lega che dura più anni: nome e UUID, nient'altro. Non ha budget, non ha stato, non ha una stagione: tutto quello cambia ogni anno e resta sull'annata. Esiste per una ragione sola, tenere insieme le annate di «Fanta fotta».

**League** — budget, puntata minima, modalità, formato asta, modificatore di difesa, pesi del punteggio, stato. `series_id` è la lega a cui questa annata appartiene, ed è **nullable**: una lega che vive un anno solo resta legittima e non migra. **A schermo questa riga si chiama «annata», non «lega»**: la parola «lega» sullo schermo è il contenitore, `league_series`. Il nome in codice non è stato cambiato perché `leagueId` compare su 414 righe in 37 file di `src` (`grep -rE "\bleagueId\b" src --include='*.ts' --include='*.tsx'`, misurato l'8 settembre 2026), e rinominarle per un sinonimo sarebbe il costo dello split senza il suo guadagno.

**LeagueSlot** — quanti giocatori per ruolo.

Nota su Mantra: la composizione della rosa resta governata dai ruoli Classic, che il listone fornisce sempre. I ruoli Mantra servono per valutazione e filtri, non per contare gli slot. Questo evita di dover decidere a mano se un `E` conti come difensore o centrocampista: lo decide già la colonna Classic.

**FantaTeam** — una squadra partecipante. `is_mine` marca la tua, `order_index` definisce il turno.

**TeamLineage** — il filo fra una squadra e la stessa squadra dell'anno prima. È una tabella e non una colonna su `fanta_team`, perché l'invariante 13 vieta le scritture su `fanta_team` a lega cristallizzata e l'appaiamento si deve poter fare **anche ad asta finita**: con una tabella sua le due cose convivono e la 13 resta vera parola per parola. `carried_from_team_id` può puntare a una qualsiasi annata precedente della stessa lega, non solo a quella immediatamente prima — una squadra che si ritira e più tardi rientra si aggancia al suo ultimo anno.

**Purchase** — chi ha comprato chi, a quanto, in che slot. `sequence` dà l'ordine per l'undo.

**RepairWindow** — l'asta di riparazione di gennaio, come riga figlia dell'annata: la fase in cui si trova, da quale stato è stata aperta, la puntata minima della riparazione e le due politiche di rimborso. Ce n'è **al più una per annata** (invariante 21), e la sua riga **non sparisce** quando la riparazione finisce: la fase diventa `done` e resta lì, che è ciò che rende il resoconto di gennaio rileggibile. Non è un sesto valore di `league.status`: la finestra vive dentro `review`, che è già scrivibile, e allargare il CHECK di quella colonna avrebbe voluto dire un rebuild di tabella — misurato, `DROP TABLE league` con sette tabelle svuotate in cascata e `migrate: ok` in uscita.

**PlayerRelease** — uno svincolo, con **congelato dentro** tutto quello che serve a disfarlo: uuid, sequenza, prezzo, data d'acquisto, ruolo di slot e la ragione confermata. Non è una `purchase` con una data di fine: la riga `purchase` viene cancellata per davvero, perché l'indice unico su `(league_id, player_id)` è quello che rende il riacquisto possibile. È anche il motivo per cui i sei campi sono copiati e non riletti: `player.role_classic` lo riscrive il listone di gennaio, `player.delisted_at` torna a `null` quando il giocatore ricompare in un listone importato dopo — un reimport che non lo contiene lo lascia marcato con la data di prima —, e uno svincolo riletto a marzo direbbe che si è liberato uno slot diverso da quello che si è liberato.

**AuctionLog** — registro append-only. Serve alla cronologia. Non è la sorgente di verità: quella resta `purchase`.

**Target** — un giocatore che ti interessa, con fascia, prezzo massimo, rating e note. Legato alla lega perché il prezzo massimo dipende da quel budget.

**Plan / PlanItem** — una rosa simulata.

**AppInstance** — riga unica creata al primo avvio, con UUID ed etichetta leggibile. Firma gli snapshot.

**LeagueSnapshot** — un resoconto cristallizzato: il JSON completo, un numero di versione, l'impronta e l'istanza che l'ha prodotto. Non è un backup, è la fotografia ufficiale di com'è finita l'asta secondo chi l'ha firmata.

### Ciclo di vita di una lega

```
setup ──► pre_auction ──► auction ──► review ──► closed
                                        ▲            │
                                        └────────────┘
                                          riapri
```

**`review`** serve perché durante l'asta si sbaglia. Cadono i vincoli di velocità e valgono quelli di correttezza: ogni acquisto è modificabile in ogni campo. Le anomalie si mostrano ma non bloccano, perché mentre sistemi una rosa il database attraversa per forza stati incoerenti.

**`closed`** significa cristallizzato. Sola lettura, con almeno uno snapshot. Riaprire riporta a `review`; la cristallizzazione successiva crea la versione 2 e la 1 resta.

### Admin e partecipanti

Ogni lega registra se questa installazione è quella dell'admin o quella di un partecipante. In v1 cambia solo come viene marcato l'export. Il valore sta nel futuro: quando ci sarà la LAN, la riconciliazione sarà un confronto tra JSON che condividono gli stessi UUID.

### Stato non persistito

Il rilancio in corso e l'offerta più alta del momento **non vanno in database**. Vivono nel renderer e diventano una riga in `purchase` solo quando il rilancio si chiude. Questo tiene il database pulito, rende l'undo banale ed elimina il recupero sessione: ogni acquisto è una transazione singola, non esiste nulla da perdere.

---

## 4. Schema SQLite

### Dati di riferimento

```sql
CREATE TABLE season (
  id              TEXT PRIMARY KEY,        -- '2026-27'
  label           TEXT NOT NULL,
  dataset_version TEXT NOT NULL,           -- 'v4' allineato al manifest quando l'import viene da
                                           -- GitHub; senza manifest ripete la sorgente: 'xlsx' o
                                           -- 'xlsx-folder'
  source          TEXT NOT NULL,           -- origine dell'ULTIMO import: 'github' è il dataset
                                           -- compilato, 'xlsx' un file di quotazioni da solo,
                                           -- 'xlsx-folder' una cartella di listoni. Nessun CHECK
                                           -- qui: lo fa rispettare il servizio d'import, ed è per
                                           -- questo che il terzo valore non ha chiesto una migrazione
  has_fbref       INTEGER NOT NULL DEFAULT 0,  -- lo stadio facoltativo è stato eseguito?
  imported_at     INTEGER NOT NULL
);

CREATE TABLE serie_a_team (
  id        INTEGER PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES season(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  code      TEXT,
  UNIQUE (season_id, name)
);

CREATE TABLE player (
  id                   INTEGER PRIMARY KEY,
  season_id            TEXT NOT NULL REFERENCES season(id) ON DELETE CASCADE,
  source_id            INTEGER NOT NULL,     -- colonna 'Id' del listone
  identity_key         TEXT NOT NULL,        -- 'fc-<source_id>'
  name                 TEXT NOT NULL,        -- come lo scrive il listone: un cognome, più
                                             -- un'abbreviazione dove due lo condividono
  name_normalized      TEXT NOT NULL,        -- i quattro passi del documento 4: minuscolo,
                                             -- NFD senza diacritici, via apostrofi e
                                             -- punteggiatura, spazi collassati
  full_name            TEXT,                 -- il nome per cui è conosciuto, da FBref. Nullo per
                                             -- chi lo stadio 2 non aggancia, e per tutti finché
                                             -- non gira. Non ha una gemella normalizzata:
                                             -- name_normalized esiste per un indice e non la
                                             -- rilegge nessuna query, e la ricerca che usa questo
                                             -- campo vive nel renderer (documento 3 §5).
                                             -- Aggiunta in T6/T14b con 0002_player_full_name.sql
  serie_a_team_id      INTEGER NOT NULL REFERENCES serie_a_team(id),
  role_classic         TEXT NOT NULL CHECK (role_classic IN ('P','D','C','A')),
  qt_classic_initial   REAL,
  qt_classic_current   REAL,
  qt_mantra_initial    REAL,
  qt_mantra_current    REAL,
  fvm_classic          REAL,
  fvm_mantra           REAL,
  birth_date           TEXT,                 -- scritta a mano in overrides.json. Vedi documento 4 §1
  birth_year           INTEGER,              -- da FBref, che dà l'anno e non la data. Due colonne e
                                             -- non una: '1997' e '1997-08-22' non si confrontano,
                                             -- e una colonna che a volte è l'uno e a volte l'altro
                                             -- costringe a misurare una stringa prima di fidarsene.
                                             -- Aggiunta in T7 con 0001_player_birth_year.sql
  penalty_taker        INTEGER NOT NULL DEFAULT 0,
  penalty_taker_source TEXT CHECK (penalty_taker_source IN ('derived','manual')),
  delisted_at          INTEGER,              -- sparito da un listone successivo
  arrived_at           INTEGER NOT NULL DEFAULT 0,   -- data d'ingresso nel listone; 0 prima della 0005
  UNIQUE (season_id, source_id)
);

CREATE INDEX idx_player_season_role ON player (season_id, role_classic);
CREATE INDEX idx_player_team        ON player (serie_a_team_id);
CREATE INDEX idx_player_identity    ON player (identity_key);
CREATE INDEX idx_player_name_norm   ON player (name_normalized);

CREATE TABLE player_mantra_role (
  player_id INTEGER NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  role_code TEXT NOT NULL,                 -- Por Dc Dd Ds E M C W T A Pc
  position  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (player_id, role_code)
);

CREATE INDEX idx_mantra_role ON player_mantra_role (role_code);

CREATE TABLE player_external_id (
  player_id   INTEGER NOT NULL REFERENCES player(id) ON DELETE CASCADE,
  source      TEXT NOT NULL CHECK (source IN ('fbref','apiFootball')),
  external_id TEXT NOT NULL,
  PRIMARY KEY (player_id, source)
);

-- l'indice che rende deterministica la ricerca partendo da una risposta API
CREATE INDEX idx_ext_lookup ON player_external_id (source, external_id);

CREATE TABLE player_season_stat (
  id                INTEGER PRIMARY KEY,
  identity_key      TEXT NOT NULL,
  -- NESSUNA chiave esterna, e non va aggiunta: le statistiche coprono stagioni
  -- che non hanno una riga in `season`, perché lì stanno solo quelle con un listone.
  season_id         TEXT NOT NULL,
  team_name         TEXT,
  role_classic      TEXT,

  -- da Fantacalcio.it, sempre presenti
  matches_rated     INTEGER,               -- 'Pv', partite A VOTO, non presenze
  avg_vote          REAL,                  -- 'Mv'
  fanta_avg         REAL,                  -- 'Fm'
  goals             INTEGER,               -- 'Gf'
  goals_conceded    INTEGER,               -- 'Gs', portieri
  assists           INTEGER,               -- 'Ass'
  penalties_taken   INTEGER,               -- 'Rc'
  penalties_scored  INTEGER,               -- 'R+'
  penalties_missed  INTEGER,               -- 'R-'
  penalties_saved   INTEGER,               -- 'Rp'
  yellow_cards      INTEGER,               -- 'Amm'
  red_cards         INTEGER,               -- 'Esp'
  own_goals         INTEGER,               -- 'Au'

  -- da FBref, nulle se lo stadio facoltativo non è stato eseguito
  matches_played    INTEGER,               -- 'MP', presenze totali
  starts            INTEGER,               -- 'Starts'
  minutes           INTEGER,               -- 'Min'
  clean_sheets      INTEGER,               -- 'CS', portieri

  UNIQUE (identity_key, season_id)
);

CREATE INDEX idx_stat_identity ON player_season_stat (identity_key);
```

Nota su `matches_rated`. È `Pv`, le partite in cui il giocatore ha **preso un voto**, non le presenze. La distinzione conta: al fantacalcio quello che rende è la giornata a voto, non quella in cui è entrato per dieci minuti senza pagella. Con `matches_played` da FBref, la differenza tra i due valori approssima gli ingressi da subentrato. Nell'interfaccia la colonna si chiama `Pv`, che nel gergo del fantacalcio si legge senza spiegazioni.

### Dati vivi

```sql
CREATE TABLE player_availability (
  player_id       INTEGER PRIMARY KEY REFERENCES player(id) ON DELETE CASCADE,
  status          TEXT NOT NULL CHECK (status IN ('available','injured','suspended','doubtful')),
  reason          TEXT,                    -- 'Lesione muscolare'
  expected_return TEXT,                    -- data o descrizione libera
  source          TEXT NOT NULL,           -- 'api-football'
  fetched_at      INTEGER NOT NULL
);
```

È una cache, non una fonte di verità. L'interfaccia legge sempre da qui, mai dalla rete, e mostra sempre l'età del dato.

### Ricerca full-text

```sql
CREATE VIRTUAL TABLE player_fts USING fts5 (
  name,
  team_name,
  content = '',
  tokenize = "unicode61 remove_diacritics 2"
);
```

Tabella contentless, popolata all'import con `rowid = player.id`. Nessun trigger: i dati di riferimento cambiano solo durante un import, quindi l'indice si ricostruisce lì.

**`full_name` non è indicizzato qui, ed è una scelta.** La ricerca dell'asta e quella della vista Giocatori vivono nel renderer, in memoria, con uFuzzy: il documento 3 §5 dice che questo indice serve alle query fatte dal main, e oggi nessuna lo interroga. Aggiungere una colonna a una tabella FTS5 non è nemmeno un `ALTER TABLE` — le tabelle virtuali lo rifiutano, «virtual tables may not be altered» — quindi costerebbe una migrazione che la ricrea e due punti di ricostruzione da tenere allineati, per un indice che nessuno legge. Il giorno in cui una ricerca nascesse nel main, questa riga è il posto dove cambiare idea.

### Dati utente

```sql
CREATE TABLE app_instance (
  id         INTEGER PRIMARY KEY CHECK (id = 1),   -- riga unica
  uuid       TEXT NOT NULL,
  label      TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE league_series (
  id         INTEGER PRIMARY KEY,
  uuid       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE league (
  id               INTEGER PRIMARY KEY,
  uuid             TEXT NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  season_id        TEXT NOT NULL REFERENCES season(id),
  series_id        INTEGER REFERENCES league_series(id) ON DELETE SET NULL,
  mode             TEXT NOT NULL CHECK (mode IN ('classic','mantra')),
  auction_format   TEXT NOT NULL CHECK (auction_format IN ('call','draft')),
  budget           INTEGER NOT NULL DEFAULT 500,
  min_bid          INTEGER NOT NULL DEFAULT 1,
  defense_modifier INTEGER NOT NULL DEFAULT 0,
  scoring_weights  TEXT,                  -- JSON, pesi del punteggio sintetico
  instance_role    TEXT NOT NULL DEFAULT 'admin'
                   CHECK (instance_role IN ('admin','participant')),
  status           TEXT NOT NULL DEFAULT 'setup'
                   CHECK (status IN ('setup','pre_auction','auction','review','closed')),
  current_turn_team_id INTEGER REFERENCES fanta_team(id) ON DELETE SET NULL,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);

-- una lega ha al più un'annata per stagione. L'indice è nudo, senza
-- WHERE series_id IS NOT NULL: in SQLite i NULL sono già distinti dentro un
-- indice unico, quindi il WHERE sarebbe inerte — e un indice parziale non
-- soddisfa una clausola ON CONFLICT, che questa repo usa.
CREATE UNIQUE INDEX idx_series_season ON league (series_id, season_id);

CREATE TABLE league_slot (
  league_id INTEGER NOT NULL REFERENCES league(id) ON DELETE CASCADE,
  role_code TEXT NOT NULL CHECK (role_code IN ('P','D','C','A')),
  slots     INTEGER NOT NULL CHECK (slots >= 0),
  PRIMARY KEY (league_id, role_code)
);

CREATE TABLE fanta_team (
  id          INTEGER PRIMARY KEY,
  uuid        TEXT NOT NULL UNIQUE,
  league_id   INTEGER NOT NULL REFERENCES league(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  manager     TEXT,
  is_mine     INTEGER NOT NULL DEFAULT 0,
  order_index INTEGER NOT NULL,
  color       TEXT,
  UNIQUE (league_id, name),
  UNIQUE (league_id, order_index)
);

-- una sola squadra può essere la tua, per lega
CREATE UNIQUE INDEX idx_one_mine
  ON fanta_team (league_id) WHERE is_mine = 1;

CREATE TABLE team_lineage (
  team_id             INTEGER PRIMARY KEY REFERENCES fanta_team(id) ON DELETE CASCADE,
  carried_from_team_id INTEGER NOT NULL   REFERENCES fanta_team(id) ON DELETE CASCADE,
  created_at          INTEGER NOT NULL
);

-- una squadra ha al più un'antenata (la chiave primaria) ed è antenata di al
-- più una squadra (questo indice)
CREATE UNIQUE INDEX idx_lineage_ancestor ON team_lineage (carried_from_team_id);

CREATE TABLE purchase (
  id            INTEGER PRIMARY KEY,
  uuid          TEXT NOT NULL UNIQUE,
  league_id     INTEGER NOT NULL REFERENCES league(id) ON DELETE CASCADE,
  fanta_team_id INTEGER NOT NULL REFERENCES fanta_team(id) ON DELETE CASCADE,
  player_id     INTEGER NOT NULL REFERENCES player(id),
  price         INTEGER NOT NULL CHECK (price >= 0),
  slot_role     TEXT NOT NULL CHECK (slot_role IN ('P','D','C','A')),
  sequence      INTEGER NOT NULL,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE UNIQUE INDEX idx_purchase_player ON purchase (league_id, player_id);
CREATE INDEX idx_purchase_team          ON purchase (fanta_team_id);
CREATE INDEX idx_purchase_sequence      ON purchase (league_id, sequence);

CREATE TABLE repair_window (
  id                       INTEGER PRIMARY KEY,
  uuid                     TEXT NOT NULL UNIQUE,
  league_id                INTEGER NOT NULL REFERENCES league(id) ON DELETE CASCADE,
  phase                    TEXT NOT NULL DEFAULT 'release'
                             CHECK (phase IN ('release','bidding','done')),
  opened_from              TEXT NOT NULL CHECK (opened_from IN ('closed','review')),
  base_version             INTEGER NOT NULL,
  base_sequence            INTEGER NOT NULL,
  min_bid                  INTEGER NOT NULL CHECK (min_bid >= 1),
  refund_still_in_serie_a  TEXT NOT NULL CHECK (refund_still_in_serie_a IN ('all','half')),
  refund_gone_from_serie_a TEXT NOT NULL CHECK (refund_gone_from_serie_a IN ('all','half')),
  opened_at                INTEGER NOT NULL,
  releases_closed_at       INTEGER,
  closed_at                INTEGER,
  CHECK (
       (phase = 'release' AND releases_closed_at IS NULL     AND closed_at IS NULL)
    OR (phase = 'bidding' AND releases_closed_at IS NOT NULL AND closed_at IS NULL)
    OR (phase = 'done'    AND releases_closed_at IS NOT NULL AND closed_at IS NOT NULL)
  )
);

-- un'annata ha al più una finestra: invariante 21
CREATE UNIQUE INDEX idx_repair_league ON repair_window (league_id);

CREATE TABLE player_release (
  id            INTEGER PRIMARY KEY,
  uuid          TEXT NOT NULL UNIQUE,
  window_id     INTEGER NOT NULL REFERENCES repair_window(id) ON DELETE CASCADE,
  fanta_team_id INTEGER NOT NULL REFERENCES fanta_team(id) ON DELETE CASCADE,
  player_id     INTEGER NOT NULL REFERENCES player(id),
  purchase_uuid TEXT NOT NULL,
  price_paid    INTEGER NOT NULL CHECK (price_paid >= 0),
  refund        INTEGER NOT NULL CHECK (refund >= 0 AND refund <= price_paid),
  slot_role     TEXT NOT NULL CHECK (slot_role IN ('P','D','C','A')),
  reason        TEXT NOT NULL CHECK (reason IN ('still_in_serie_a','gone_from_serie_a')),
  sequence      INTEGER NOT NULL,
  bought_at     INTEGER NOT NULL,
  created_at    INTEGER NOT NULL
);

-- un giocatore si svincola al più una volta per finestra: invariante 26
CREATE UNIQUE INDEX idx_release_player ON player_release (window_id, player_id);
CREATE INDEX idx_release_team ON player_release (fanta_team_id);

CREATE TABLE auction_log (
  id         INTEGER PRIMARY KEY,
  league_id  INTEGER NOT NULL REFERENCES league(id) ON DELETE CASCADE,
  phase      TEXT NOT NULL CHECK (phase IN ('auction','review')),
  action     TEXT NOT NULL,
  payload    TEXT NOT NULL,   -- JSON
  actor_uuid TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_log_league ON auction_log (league_id, created_at);

CREATE TABLE league_snapshot (
  id            INTEGER PRIMARY KEY,
  uuid          TEXT NOT NULL UNIQUE,
  league_id     INTEGER NOT NULL REFERENCES league(id) ON DELETE CASCADE,
  version       INTEGER NOT NULL,
  content       TEXT NOT NULL,
  content_hash  TEXT NOT NULL,
  produced_by   TEXT NOT NULL,
  produced_role TEXT NOT NULL CHECK (produced_role IN ('admin','participant')),
  note          TEXT,
  created_at    INTEGER NOT NULL,
  UNIQUE (league_id, version)
);

CREATE TABLE target (
  id        INTEGER PRIMARY KEY,
  league_id INTEGER NOT NULL REFERENCES league(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES player(id),
  tier      INTEGER CHECK (tier BETWEEN 1 AND 5),
  max_price INTEGER CHECK (max_price >= 0),
  rating    INTEGER CHECK (rating BETWEEN 1 AND 5),
  note      TEXT,
  priority  INTEGER NOT NULL DEFAULT 0,
  UNIQUE (league_id, player_id)
);

CREATE TABLE plan (
  id         INTEGER PRIMARY KEY,
  league_id  INTEGER NOT NULL REFERENCES league(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE plan_item (
  plan_id   INTEGER NOT NULL REFERENCES plan(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES player(id),
  est_price INTEGER NOT NULL CHECK (est_price >= 0),
  slot_role TEXT NOT NULL CHECK (slot_role IN ('P','D','C','A')),
  PRIMARY KEY (plan_id, player_id)
);
```

`PRAGMA foreign_keys = ON` va impostato a ogni apertura: SQLite lo tiene disattivato di default e senza, metà dei vincoli qui sopra non esiste.

**Quello che questo schema non può dire.** Che l'antenata di una squadra appartenga a un'annata *precedente della stessa lega*: sarebbe una sottoquery dentro un `CHECK`, e SQLite non le ammette. Lo impone il servizio, dentro la transazione — è l'invariante 19.

**I primi due CHECK che legano due colonne della stessa riga.** Prima della `0005` ogni CHECK dello schema ne guardava una sola. L'ultimo di `repair_window` lega fase e timbri, e `player_release.refund <= price_paid` vieta di inventare crediti. Sono immediati e non differibili: fase e timbro devono viaggiare nello **stesso** `UPDATE`, o la transazione muore a metà. E il secondo è una rete, non la regola — la regola è `refundOf`, e un rifiuto che passasse dal CHECK arriverebbe al renderer come `UNKNOWN`.

### Due trappole nello schema

**Il riordino delle squadre.** `UNIQUE (league_id, order_index)` è immediato in SQLite, non differibile. Scambiare due squadre con due `UPDATE` successivi fallisce sul primo. Il servizio deve riscrivere tutti gli indici in una transazione passando per valori temporanei negativi. Va scritto, altrimenti si "risolve" togliendo il vincolo.

**Undo con cancellazione vera.** L'undo fa un `DELETE` su `purchase` e scrive nel log. Un soft delete romperebbe l'indice unico su `(league_id, player_id)` e il giocatore annullato non sarebbe più riacquistabile.

---

## 5. Invarianti

Regole che il livello dati deve garantire, non l'interfaccia. Implementate nei servizi del main, dentro una transazione.

1. Un giocatore non può comparire in due `purchase` della stessa lega. *(indice unico)*
2. `price` non può superare i crediti residui della squadra acquirente.
3. Gli acquisti di una squadra per un ruolo non possono superare `league_slot.slots`.
4. **Completabilità**: dopo un acquisto i crediti residui devono restare almeno pari agli slot liberi per `min_bid`. Chi ha 20 crediti e 15 slot vuoti non può spenderne 19.
5. **Puntata massima** = `crediti_residui − (slot_liberi − 1) × min_bid`, con guardia: a `slot_liberi = 0` vale zero e la squadra sparisce dal selettore. Senza la guardia la formula restituirebbe `crediti + min_bid`.
6. `slot_role` di un acquisto deve coincidere con il `role_classic` del giocatore.
7. **Il giocatore di un acquisto deve appartenere alla stagione della lega.** `purchase.player_id → player.season_id` deve uguagliare `league.season_id`. Nulla nello schema lo impedisce, quindi lo impone il servizio.
8. Una lega passa a `auction` solo con almeno due squadre e gli slot configurati.
9. Una squadra si può cancellare solo negli stati `setup` e `pre_auction`. Dopo, la cascata cancellerebbe i suoi acquisti in silenzio.
10. Un import non può cancellare giocatori referenziati da acquisti, obiettivi o piani. Chi sparisce dal nuovo listone si marca con `delisted_at`, non si rimuove.
11. In `review` le invarianti 2, 3 e 4 **non bloccano**: vengono calcolate e segnalate. Le invarianti 1, 6 e 7 restano attive, perché sono errori strutturali e non di merito.
12. **Cambiare il giocatore di un acquisto in revisione ricalcola `slot_role`** dal nuovo `role_classic`, nella stessa transazione. Non è compito dell'interfaccia.
13. In `closed` nessuna scrittura su `purchase`, `fanta_team`, `league_slot`. L'unica transizione è la riapertura, registrata nel log.
14. Cristallizzare assegna `version = MAX(version) + 1`. Gli snapshot non si cancellano e non si sovrascrivono mai.
15. `content_hash` si calcola su una serializzazione canonica: chiavi ordinate, acquisti ordinati per `uuid`, numeri senza zeri decimali superflui. Due snapshot con lo stesso contenuto devono produrre lo stesso hash su macchine diverse.
16. `budget`, `min_bid`, `auction_format`, `mode`, `defense_modifier` e `league_slot` sono modificabili solo in `setup` e `pre_auction`. Da `auction` in poi sono di sola lettura, revisione compresa.
17. L'import di un dataset è bloccato se **una lega di quella stagione** è in `auction` o `review`.
18. Una lega ha **al più un'annata per stagione**. *(indice unico `idx_series_season`)*
19. **L'antenata di una squadra appartiene a un'annata precedente, della stessa lega.** Nulla nello schema può esprimerlo, quindi lo impone il servizio dentro la transazione — e va **rivalidata anche da `series.detach` e `series.delete`**, che possono renderla falsa a posteriori su righe già scritte, staccando dalla lega l'annata a cui i fili puntavano. I due gesti sciolgono i fili rimasti orfani nella stessa transazione, e li contano nella conferma.
20. Una squadra ha al più **una** antenata *(chiave primaria di `team_lineage`)* ed è antenata di al più **una** squadra *(indice `idx_lineage_ancestor`)*.
21. Un'annata ha **al più una finestra di riparazione**, e una finestra appartiene a un'annata sola. *(indice unico `idx_repair_league`, più la guardia gemella in `repair.open`)*
22. La finestra si apre solo su un'annata con **almeno una versione cristallizzata**, e solo da `closed` o `review`; aprendola da `closed` la riporta in `review` nella stessa transazione, riusando la scrittura di `snapshot.reopen`.
23. Le fasi vanno **solo avanti**: `release → bidding → done`. Lo dicono `REPAIR_TRANSITIONS` e `canRepairStep` in `domain.ts`, gemelle di `LEAGUE_TRANSITIONS`; la coerenza fra fase e timbri la ridice il CHECK, che però non vede la riga di prima.
24. Una finestra **si annulla solo in fase `release` e con zero svincoli**, e allora rimette lo stato da cui era stata aperta. Sugli acquisti il ritorno è esatto: in `release` li scrivono solo gli svincoli e il loro annulla, perché le altre scritture il servizio le rifiuta (invariante 25) — l'import di una sessione non scrive dentro l'annata, la sostituisce, e la finestra se ne va con lei —, quindi con zero svincoli rimasti le rose sono identiche all'istante dell'apertura in tutto ciò che la fotografia legge. Il resto dell'annata no: nome, allenatore, colore e flag "questa è la mia" di una squadra, nome e `instance_role` della lega si rifiutano solo a lega `closed`, e l'annullamento non li rimette — aperta da `closed`, un'annata rinominata durante gli svincoli ci torna senza una versione nuova.
25. **In fase `release` non si compra e non si corregge. In fase `bidding` non si svincola**, `purchase.delete` resta rifiutato, e `purchase.update` vale solo su un acquisto nato dentro la finestra. Una finestra `done` non vieta niente.
26. Uno svincolo cancella la riga `purchase` e ne **congela** prezzo, ruolo di slot, sequenza, uuid, data d'acquisto e ragione, in una transazione sola. Un giocatore si svincola al più una volta per finestra.
27. **Il rimborso lo calcola il servizio** con la politica in vigore, non lo porta la richiesta, e non si ricalcola mai. Le due politiche e il minimo si cambiano solo finché non c'è nessuno svincolo **e** la fase è `release`.
28. I crediti residui di una rosa hanno **una sola implementazione**, `creditsOf`, ed è `budget − spesi − bruciati`. `snapshotReport` scala il residuo un acquisto e uno svincolo per volta, e `planTotals` risponde a un'altra domanda: entrambi lo dicono in un commento accanto al conto.
29. **Nella finestra si compra chi è in Serie A a gennaio e non è di nessuno.** «In Serie A» è la **ragione confermata** dove esiste, e `player.delisted_at IS NULL` altrove: la conferma vince in tutti e due i versi. La parte pura è `inSerieAInRepair` in `domain.ts`.
30. Il pavimento del prezzo ha **una sola implementazione**, `bidBounds`, e dipende dalla **coppia** (giocatore × squadra): chi svincola paga la cifra intera per riprendersi il suo, chiunque altro il minimo della finestra.
31. In fase `bidding` le invarianti di merito **tornano bloccanti**, e la severità la calcola il main una volta sola e la spedisce dentro `auction.state`.
32. `snapshot.create` è **rifiutato finché la finestra non è `done`**.
33. L'impronta di uno snapshot copre **anche gli svincoli**, e un'annata senza finestra produce l'impronta di prima **carattere per carattere**: la quarta chiave è omessa, non messa a `null`.
34. Il prezzo pagato per un giocatore in un'annata **non si perde quando lo si svincola**: la storia dei prezzi legge acquisti **∪** svincoli.
35. In fase `bidding` `auction.undo` è ammesso, e toglie **solo** l'ultimo acquisto nato dentro la finestra — cercato sulla `sequence` maggiore di `base_sequence`, non sul tempo. Fuori dalla finestra resta rifiutato com'è oggi.

La 13 nomina tre tabelle e non ne sottintende altre: `target` e `plan` restano scrivibili anche a lega cristallizzata. Non è una svista — obiettivi e piani sono gli appunti di chi si preparava, non il risultato, e lo snapshot del §7 contiene soltanto `league`, `teams`, `purchases` e, dopo una riparazione, `repair`, quindi modificarli non può contraddire nessun resoconto firmato.

**La 17 diceva di più di quello che intendeva, e per questo non funzionava.**
Comprendeva `closed` e non filtrava per stagione, quindi dalla prima asta chiusa
in poi nessun import era più possibile — per nessuna stagione, per sempre — e
un'asta del 2026-27 bloccava anche il listone del 2025-26. La ragione che il
documento 4 §6 le dà nomina la riconciliazione dei prezzi pagati, che è la
revisione, e il battere, che è l'asta. In `closed` non si riconcilia più niente:
il resoconto è cristallizzato in un file con la propria impronta, che un import
non tocca. Restringerla non l'ha indebolita, l'ha riportata a ciò che dichiara.

**L'import di una sessione è l'eccezione dichiarata alla 13 e alla 14.** Riprendere una sessione da un file sostituisce la lega con lo stesso `uuid`: la cancella intera — acquisti, squadre e snapshot locali — e ne riscrive una identica al file, già `closed`, con la versione e l'impronta che il file porta. Non è una scrittura *dentro* una lega cristallizzata, è quella lega che smette di esserci. Le due invarianti proteggono un resoconto firmato dal cambiare sotto gli occhi di chi lo sta leggendo; un import è un gesto che nomina per esteso cosa toglie e fa un backup del database prima di toglierlo.

La 10 è quella che si dimentica sempre e che rompe il database a metà mercato. La 11 è quella che rende usabile la revisione: un'app che rifiuta la scrittura mentre stai correggendo un errore ti costringe a correggerlo altrove.

**La 19 è l'unica delle tre che vive nel codice, ed è quindi l'unica che può tacere.** Il guardrail di casa la manderebbe tutta in `domain.ts`, ma il suo termine di paragone è una riga del database — a quale annata appartiene questa squadra. È spezzata in due: la parte pura, «date due annate con la loro lega e la loro stagione, questo aggancio è lecito?», è `canCarryFrom` in `src/shared/domain.ts` e si prova con Vitest; la lettura che la alimenta resta nel servizio e si prova con `/prova-servizio`, nei due versi. La 18 e la 20 sono indici, e un indice non è provabile da Vitest: si provano allo stesso modo, verificando che il servizio converta il `UNIQUE constraint failed` nel **proprio** rifiuto — uno che sfugge arriva al renderer come `UNKNOWN`.

**La 29 è una correzione, non un'aggiunta.** Prima di lei l'unica cosa che decideva chi si può comprare era `delisted_at`, e su quello la conferma dell'utente avrebbe spostato i **crediti** e non la **disponibilità**. Il divieto che presupponeva non esisteva affatto: misurato il 5 settembre 2026 sul database di sviluppo, un giocatore marcato `delisted_at` è stato comprato il giorno dopo, perché `assign` non filtrava quella colonna da nessuna parte — mentre due commenti del confine dichiaravano il contrario.

**La 28 e la 30 sono la stessa forma di regola, e per lo stesso motivo.** Sono aritmetica su crediti e slot, quindi funzioni pure in `domain.ts` provate con Vitest e chiamate dal servizio dentro la transazione. `bidBounds` la chiama anche il pannello, per spegnere il bottone; `creditsOf` no, perché il pannello legge i crediti che `auction.state` ha già calcolato. Il §8 della spec lo dice al negativo: senza il minimo della finestra spedito dentro `auction.state`, la board stamperebbe una puntata massima che il servizio rifiuta.

---

## 6. Valutazione dei giocatori

Le statistiche grezze stanno nel database. Il punteggio sintetico **si calcola nell'app**, perché i pesi devono essere modificabili: chi gioca col modificatore di difesa valuta i difensori in modo diverso da chi non lo usa.

Le giornate di campionato sono **38**, costante nominata, non un numero sparso nel codice.

| Campo | Formula | Fonte | A cosa serve |
|---|---|---|---|
| `bonus_index` | `FM − MV` | Fantacalcio | quanto porta bonus oltre al voto |
| `reliability` | `Pv / 38` | Fantacalcio | in quante giornate ti ha davvero reso |
| `malus_rate` | `(gialli + rossi×2 + autogol) / Pv` | Fantacalcio | rischio malus |
| `conceded_per_match` | `Gs / Pv` | Fantacalcio | portieri, utile col modificatore |
| `start_share` | `Starts / MP` | FBref | titolare o subentrante |
| `minutes_per_match` | `Min / MP` | FBref | quanto sta in campo quando gioca |
| `clean_sheet_rate` | `CS / Starts` | FBref | portieri |
| `convenience` | `score / quotazione` | derivato | rapporto qualità-prezzo, con guardia sullo zero |

Le ultime tre esistono solo se lo stadio FBref è stato eseguito. L'interfaccia le nasconde invece di mostrare colonne vuote, leggendo `season.has_fbref`.

`reliability` penalizza chi è arrivato a gennaio. È un limite noto e va annotato nella scheda giocatore, non nascosto.

Punteggio sintetico configurabile per lega:

```
score = w1·FM_attesa + w2·reliability + w3·bonus_index
      + w4·start_share − w5·malus_rate
```

I pesi stanno in `league.scoring_weights` come JSON. I predefiniti sono differenziati per ruolo: per i portieri conta la MV pura e, col modificatore attivo, `conceded_per_match`; per gli attaccanti il `bonus_index`.

Il **prezzo atteso** normalizza lo `score` sulla distribuzione dei crediti disponibili per ruolo. Non è una previsione, è un riferimento per costruire le fasce.

---

## 7. Formato dello snapshot

Il contratto che dovrà reggere la riconciliazione futura.

```json
{
  "format": "fanta-help/league-snapshot",
  "formatVersion": 2,
  "producedBy": {
    "instanceUuid": "9f2c…",
    "label": "PC di Edoardo",
    "role": "admin"
  },
  "snapshot": {
    "uuid": "4b81…",
    "version": 1,
    "createdAt": 1725100000000,
    "contentHash": "sha256:a91f…"
  },
  "league": {
    "uuid": "1d47…",
    "name": "Lega degli Amici",
    "seasonId": "2026-27",
    "mode": "classic",
    "auctionFormat": "call",
    "budget": 500,
    "minBid": 1,
    "defenseModifier": false,
    "slots": { "P": 3, "D": 8, "C": 8, "A": 6 }
  },
  "teams": [
    { "uuid": "aa01…", "name": "Real Fanta", "manager": "Edoardo", "orderIndex": 0 }
  ],
  "purchases": [
    {
      "uuid": "cc19…",
      "teamUuid": "aa01…",
      "playerIdentityKey": "fc-2170",
      "playerName": "Lautaro Martinez",
      "playerTeam": "Inter",
      "price": 47,
      "slotRole": "A"
    }
  ]
}
```

**Il nome del giocatore è denormalizzato apposta.** `playerIdentityKey` basterebbe per un'app con lo stesso dataset, ma il file deve restare leggibile da chi lo apre senza avere il listone, e reggere se il listone nel frattempo è cambiato.

**`createdAt` è in millisecondi**, come ogni `created_at` e `updated_at` dello schema. L'unità va detta perché il file la congela: `formatVersion` non cambia per un'aggiunta — con l'eccezione di `repair`, detta sotto — ma un lettore che la sbaglia di mille legge il 1970 e non se ne accorge, perché una data assurda in un campo che nessuno guarda non rompe niente. Un secondo formato di tempo solo qui sarebbe la conversione che si ricorda scrivendo e si dimentica leggendo.

**Niente id numerici, solo UUID.** Un id locale in un file di scambio sembra funzionare finché non si importa su una macchina dove quel numero è già occupato.

**`contentHash` copre `league`, `teams`, `purchases` e — dopo una riparazione — `repair`**, non i metadati di produzione. La quarta chiave è **omessa** e non messa a `null` per un'annata senza riparazione, così un file senza riparazione produce l'impronta di prima carattere per carattere; una finestra con zero svincoli scrive invece `releases: []`, che è un'impronta diversa e un caso legittimo. `formatVersion` sale a **2** per questa aggiunta, contro la regola generale, e il motivo è che `snapshotFile` non è `.strict()`: senza il salto un'app vecchia accetterebbe un file con la riparazione, ne butterebbe via `repair` in silenzio e gli riappiccicherebbe accanto l'impronta originale, che a quel punto non descrive più il suo contenuto. Così due istanze che hanno registrato la stessa asta producono lo stesso hash anche se firmato da persone diverse, e il confronto si riduce a un uguale o diverso.

Nessuna firma crittografica in v1. Un hash dice se il contenuto è cambiato, non chi l'ha prodotto, e per un gruppo di amici basta.

---

## 8. Decisioni chiuse

Tutti i punti aperti dei documenti precedenti hanno una risposta.

| Questione | Decisione |
|---|---|
| Formato della chiave di identità | `fc-<sourceId>`, generabile anche da un import XLSX |
| Formato del dataset | JSON compresso, non SQLite già pronto |
| Stagioni di storico | tre |
| Repo del dataset | `edocico/fanta-help-dataset`, privata |
| Date di nascita | pubblicate nel dataset |
| Rigoristi designati | nel dataset, derivati e sovrascrivibili a mano |
| Firma crittografica degli snapshot | no in v1, basta l'hash |
| Nome delle presenze | `matches_rated` internamente, `Pv` nell'interfaccia |
| Modificatore di difesa | flag configurabile sulla lega, predefinito spento |
| Pesi del punteggio | colonna JSON su `league` |
| ORM | Drizzle, per le migrazioni |
| xG e xA | fuori dalla v1, la fonte non esiste più |

---

## Riferimenti

- Documento 2: flussi e schermate
- Documento 3: architettura
- Documento 4: pipeline dati
