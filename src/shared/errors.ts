/**
 * The uniform wrapper crossing the IPC boundary. Exceptions never cross it.
 *
 * The messages are the direct translation of the edge-case table of document 2,
 * as listed in document 3 §3. They live here and never in a component.
 *
 * Each code is a function, not a string, because some of them take parameters.
 * That makes `fail('EXCEEDS_MAX_BID', { team, max, n })` a compile error when a
 * parameter is missing or misspelled — the alternative, `{placeholder}` strings
 * with a substitution helper, fails silently and puts a literal `{team}` on
 * screen in front of ten people.
 */

import {
  ROLE_LABELS,
  ROLE_LABELS_ONE,
  type ClassicRole,
  type CoherenceWarning,
  type RepairPhase,
  type RosterAnomaly,
  type Violation,
} from './domain'

/**
 * «un credito» / «N crediti», in un posto solo.
 *
 * Il CLAUDE.md lo dice in una riga che è già costata tre task: «Un messaggio che
 * conta sa contare fino a uno e a zero». La puntata minima legale è 1
 * (`contracts.ts`), quindi nella seconda metà di ogni asta gran parte degli
 * acquisti si chiude proprio lì, e il toast — la frase più letta della serata —
 * direbbe «Svilar → Real Fanta, 1 crediti» decine di volte.
 *
 * Una funzione e non un ramo in linea perché i punti che contano crediti sono
 * sei, sparsi fra due processi: due messaggi di rifiuto qui sotto, il toast, due
 * righe di cronologia. Scritti a mano, il primo che si dimentica il ramo è
 * indistinguibile dagli altri finché non lo si legge a schermo.
 */
export function credits(n: number): string {
  return n === 1 ? '1 credito' : `${n} crediti`
}

/**
 * «1 chiamata» / «N chiamate».
 *
 * Qui accanto a `credits` per la stessa ragione: conta, e questa è la famiglia
 * di frasi che il CLAUDE.md dice già uscita sbagliata tre volte. Lo zero c'è
 * perché il pannello del giro lo incontra davvero — un reparto appena chiuso ha
 * zero chiamate da fare — mentre «fra 0 chiamate» non si scrive mai: quello lo
 * decide chi compone la frase, e diventa «chiama ora».
 */
export function calls(n: number): string {
  return n === 1 ? '1 chiamata' : `${n} chiamate`
}

/**
 * «una squadra ha slot liberi» / «N squadre hanno slot liberi».
 *
 * Un frammento e non due frasi intere, perché i due lettori la incastonano
 * diversamente: la conferma di chiusura chiede «… Chiudere lo stesso?», la
 * cronologia scrive «asta chiusa, …». In T14 le due frasi erano state scritte
 * separatamente e avevano già preso strade diverse.
 */
export function teamsWithFreeSlots(n: number): string {
  return n === 1 ? 'una squadra ha slot liberi' : `${n} squadre hanno slot liberi`
}

/**
 * I due conteggi dell'intestazione della revisione, documento 2 §4.10:
 * «198 acquisti · 4 anomalie».
 *
 * Qui accanto a `credits` e non nel componente perché contano, ed è la famiglia
 * di frasi che il CLAUDE.md dice essere già uscita sbagliata tre volte. Con una
 * lega di prova a due squadre e un acquisto solo — cioè la sera che si prova
 * l'app — l'intestazione direbbe «1 acquisti».
 *
 * Lo zero c'è in tutte e due. L'intestazione si stampa **prima** del ramo che
 * decide di mostrare la tabella vuota, e `auction.close` non pretende nessun
 * acquisto per passare in revisione: una lega chiusa a vuoto leggeva «0
 * acquisti» accanto a un vicino di riga che lo zero lo sa dire a parole.
 */
export function purchases(n: number): string {
  return n === 0 ? 'nessun acquisto' : n === 1 ? '1 acquisto' : `${n} acquisti`
}

/**
 * Le altre due cose che l'anteprima di un import conta, accanto agli acquisti.
 *
 * Una lega a due squadre e una sola cristallizzazione è il caso normale, non
 * l'eccezione: l'anteprima le nomina tutte e tre nella stessa frase, e due su
 * tre che sapessero contare sarebbero peggio di nessuna.
 */
export function teams(n: number): string {
  return n === 1 ? '1 squadra' : `${n} squadre`
}

/**
 * Quante squadre la cancellazione di un'annata porta via, in una frase intera.
 *
 * Non un frammento accanto a un ternario sul solo sostantivo — `{n}
 * {n === 1 ? 'squadra' : 'squadre'}` davanti a un verbo fisso «Vanno via» —
 * che è esattamente il difetto già preso per l'aggettivo e per il verbo: qui
 * il verbo precede il numero, quindi il ramo singolare deve concordare anche
 * lui («Va via», non «Vanno via»), non solo il sostantivo che gli sta accanto.
 *
 * Lo zero è raggiungibile e non un caso di cortesia: `deleteTeam`
 * (`main/services/league.ts`) non impone nessun minimo di squadre —
 * `TOO_FEW_TEAMS` vive solo in `league.create` e in `auction.start` — quindi
 * un'annata in `setup`/`pre_auction` può arrivare a zero squadre prima di
 * essere cancellata, ed è esattamente lo stato in cui `LeagueView` mostra
 * questo riquadro (`slotsFilled === 0`).
 */
export function teamsLeaving(n: number): string {
  return n === 0
    ? 'Non c’è nessuna squadra da portare via.'
    : n === 1
      ? 'Va via 1 squadra.'
      : `Vanno via ${n} squadre.`
}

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

export function versions(n: number): string {
  // Lo zero è raggiungibile, contro il primo sospetto: una lega con lo stesso
  // uuid può non essere mai stata cristallizzata *qui* — un backup ripristinato,
  // o una copia del database fatta prima della chiusura — e allora la frase
  // della sostituzione elenca «0 versioni», che è vero e non è italiano.
  return n === 0 ? 'nessuna versione' : n === 1 ? '1 versione' : `${n} versioni`
}

export function anomalies(n: number): string {
  return n === 0 ? 'nessuna anomalia' : n === 1 ? '1 anomalia' : `${n} anomalie`
}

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

/**
 * «1 svincolo» / «21 svincoli», e lo zero a parole.
 *
 * Qui accanto a `credits`, `purchases`, `teams` e `pairings` per la ragione che
 * il CLAUDE.md ripete: un messaggio che conta sa contare fino a uno **e a zero**.
 * Gli svincoli sono contati in quattro posti — l'intestazione della schermata
 * degli svincoli, la conferma di «Chiudi gli svincoli», e i due rifiuti
 * `REPAIR_HAS_RELEASES` e `REPAIR_RULES_LOCKED` qui sotto — e il primo che si
 * dimentica un ramo è indistinguibile dagli altri finché non lo si legge a
 * schermo.
 *
 * Il ramo dello zero serve a **uno** solo dei quattro, l'intestazione, che il
 * primo giorno legge «nessuno svincolo · 0 crediti recuperati». Gli altri tre non
 * lo incontrano, e per due ragioni diverse: la conferma del gesto 7 a zero
 * svincoli cambia frase intera («Nessuno svincolo. Apro lo stesso l'asta di
 * riparazione?»), perché lì cambia anche la domanda; i due rifiuti a zero non
 * esistono, perché zero è precisamente lo stato in cui non rifiutano. Il ramo
 * c'è lo stesso, ed è la differenza fra «0 svincoli» e una frase italiana.
 */
export function releases(n: number): string {
  return n === 0 ? 'nessuno svincolo' : n === 1 ? '1 svincolo' : `${n} svincoli`
}

/**
 * «1 credito recuperato» / «512 crediti recuperati».
 *
 * Non `credits(n)` con la parola accanto: «1 credito recuperati» è lo stesso
 * difetto che il CLAUDE.md racconta per «1 versione cristallizzate» — il ramo
 * singolare c'era per il sostantivo e la concordanza stava scritta fuori. Qui il
 * participio sta dentro il ramo, quindi concorda per costruzione.
 *
 * Nessun ramo per lo zero, e non è una dimenticanza: zero cade nel ramo plurale
 * e «0 crediti recuperati» è italiano corretto. Lo zero è raggiungibile, ed è la
 * prima cosa che si legge: l'intestazione della schermata dice «nessuno svincolo
 * · 0 crediti recuperati» prima del primo svincolo. E dopo, lo svincolo di un
 * acquisto da 0 — ammesso in revisione — recupera 0. Quindi la frase deve
 * reggerlo, non evitarlo. È la differenza con `releases`, che il ramo dello zero
 * ce l'ha perché lì «nessuno svincolo» è **un'altra frase** e non questo
 * sostantivo con un numero diverso davanti.
 *
 * **Una stringa e non una `Figure`**, e questo è il posto dove dirlo: la cifra
 * ambra dei recuperati non può portare un sostantivo animato accanto, perché
 * `Figure kind="money"` arrotonda ogni fotogramma su 200ms mentre singolare e
 * plurale si scelgono sul valore d'arrivo — un recupero che passa da 0 a 1
 * leggerebbe «0 credito» per metà dell'animazione. Dove serve l'ambra si mette
 * l'etichetta prima della cifra e si toglie il sostantivo («recuperati 24»);
 * dove serve la frase si usa questa, che non anima niente.
 */
export function creditsBack(n: number): string {
  return n === 1 ? '1 credito recuperato' : `${n} crediti recuperati`
}

/**
 * Quanti giocatori l'asta di riparazione ha davanti, nella banda del §6 gesto 8.
 *
 * Qui accanto agli altri frammenti che contano, e non in linea nel pannello: è
 * la sola definizione della popolazione comprabile che l'utente vede, e «1
 * giocatori liberi» sotto un titolo che dice «riparazione» è la prima cosa che
 * legge chi apre quella schermata.
 *
 * Nessun ramo per lo zero, e non per distrazione. Il conteggio parte da
 * `player.list`, cioè da tutte le righe della stagione, delistati compresi —
 * 555 per la 2026-27 nel database di sviluppo, 24 delistate, misurato il 13
 * settembre 2026 — e toglie i posseduti e gli esclusi dell'invariante 29: sul
 * fissato della riparazione, prima di ogni svincolo, ne restano 288. Uno zero
 * vorrebbe dire rose ed esclusi che coprono la stagione intera; e se arrivasse,
 * «0 giocatori liberi» è italiano corretto, mentre «1 giocatori liberi» non lo
 * è — che è il ramo che questa funzione esiste per avere.
 */
export function freePlayers(n: number): string {
  return n === 1 ? '1 giocatore libero' : `${n} giocatori liberi`
}

export const errorMessages = {
  /* infrastructure — never carry parameters, always carry `details` */
  BAD_INPUT: () => 'Richiesta non valida',
  DB_UNAVAILABLE: () => 'Il database non risponde. Riavvia l’applicazione.',
  IPC_UNAVAILABLE: () => 'Il canale non risponde. Riavvia l’applicazione.',
  UNKNOWN: () => 'Qualcosa non ha funzionato',

  /* domain — document 3 §3 */
  PLAYER_ALREADY_OWNED: (p: { team: string; price: number }) =>
    `Già a ${p.team} per ${p.price}`,
  // Tre rami come PLAN_ROLE_FULL, e per lo stesso motivo: un ruolo con zero slot
  // esiste (il regolamento resta modificabile fino all'apertura), e «ha già 0
  // portieri» non è una frase. Il ramo plurale è quello del documento 2 §7,
  // parola per parola: «Real Fanta ha già 8 difensori».
  // The zero branch takes `one`, not `many`, and drops the article with it:
  // `ROLE_LABELS.A` is `attaccanti`, so «per i {many}» printed «per i attaccanti»
  // — measured on all four roles. Italian does not elide `i`, and this house
  // fixes that by moving the article somewhere it agrees on its own; here the
  // short way is to have none. `da portiere` / `da attaccante` both read.
  ROLE_SLOTS_FULL: (p: { team: string; n: number; one: string; many: string }) =>
    p.n === 0
      ? `L’annata non ha slot da ${p.one}.`
      : p.n === 1
        ? `${p.team} ha già un ${p.one}`
        : `${p.team} ha già ${p.n} ${p.many}`,
  // Le due frasi del documento 2 §7 con il ramo a uno che il documento non
  // scrive perché i suoi esempi hanno numeri grandi. T14 ne cambia il peso: da
  // rifiuti che tornavano dopo l'Invio sono diventate testo stampato sotto il
  // campo prezzo a ogni cifra digitata, e nel finale d'asta `keep` vale 1 su
  // quasi tutte le squadre.
  INSUFFICIENT_CREDITS: (p: { team: string; n: number }) => `${p.team} ha ${credits(p.n)}`,
  EXCEEDS_MAX_BID: (p: { team: string; max: number; n: number }) =>
    `${p.team} può arrivare a ${p.max}: deve tenere ${credits(p.n)} per gli slot rimasti`,
  BELOW_MIN_BID: (p: { n: number }) => `La puntata minima è ${p.n}`,
  // Il pavimento dell'altra metà, e una frase intera invece di un numero: chi
  // legge sta puntando su un giocatore che **ha svincolato lui**, e «La puntata
  // minima è 47» sarebbe falso — la puntata minima della finestra è un'altra, e
  // quel 47 vale solo per questa coppia. È la ragione per cui la spec §14 esclude
  // di riusare `BELOW_MIN_BID`.
  //
  // `credits()` come tutti gli altri, anche se il ramo a uno qui non si raggiunge:
  // il minimo è almeno 1 — il `min(1)` di `minBid`, in `repairWindow` e
  // nell'input di `repair.open`, in `contracts.ts` — e il CHECK
  // `repair_window_min_bid` per la finestra — e il pavimento del riacquisto
  // nasce solo **sopra** il minimo, quindi `n` è almeno 2. Non è un ramo in
  // più: è la funzione di casa chiamata dove si contano crediti.
  BELOW_REPURCHASE_FLOOR: (p: { team: string; n: number }) =>
    `${p.team} lo aveva pagato ${credits(p.n)}: per riprenderlo serve la stessa cifra`,
  LEAGUE_FROZEN: () => 'Il resoconto è cristallizzato. Riaprilo per modificarlo.',
  RULES_LOCKED: () => 'Il regolamento si blocca quando parte l’asta.',
  /**
   * Invariant 17, restricted to what its own motivation actually says.
   *
   * Document 4 §6 justifies it with "cambiare le quotazioni mentre si
   * riconciliano i prezzi pagati": reconciling belongs to the review, bidding
   * to the auction. In `closed` nothing is reconciled any more, and the report
   * is frozen into a file carrying its own fingerprint, which an import never
   * touches.
   *
   * Names the league, like `TEAM_NAME_TAKEN` and `INSUFFICIENT_CREDITS`: with
   * more than one league on the same season, "c'è un'asta in corso" sends you
   * looking for which one. And it distinguishes the two phases, because the
   * old text said "durante un'asta" even in review, where no auction is
   * running.
   */
  DATASET_LOCKED: (p: { league: string; phase: 'auction' | 'review' }) =>
    p.phase === 'auction'
      ? `${p.league} ha un’asta in corso su questa stagione. Aggiorna il listone quando l’asta è finita.`
      : `${p.league} è in revisione su questa stagione. Aggiorna il listone quando il resoconto è cristallizzato.`,
  /**
   * L'aggiornamento non è riuscito, in italiano.
   *
   * `electron-updater` dà i suoi errori in inglese e tecnici — «Cannot check
   * for updates», `net::ERR_INTERNET_DISCONNECTED`, un `HttpError: 404` con
   * dentro un URL e degli a capo — e per un giro quel testo è finito grezzo
   * sullo schermo, unico testo dell'app in un'altra lingua. Non si era visto
   * perché l'updater finito con cui si esercitano gli stati parla italiano: il
   * fissato era più educato del dato vero, che è la trappola del caso che non
   * esiste nei dati applicata al copy.
   *
   * Due frasi e non una perché l'evento `error` è lo stesso per tutt'e due le
   * operazioni, ma dire «non riesco a controllare» a chi ha appena premuto
   * Scarica nomina la cosa sbagliata — e per giunta una che era riuscita, dato
   * che si scarica solo da `available`. Il servizio sceglie guardando cosa
   * stava facendo.
   *
   * Il testo tecnico non sparisce: va nel log del main, che è quello che
   * `AppError.details` dichiara di essere — «Diagnostics, never shown».
   */
  UPDATE_CHECK_FAILED: () => 'Non riesco a controllare se c’è una versione nuova. Riprova.',
  UPDATE_DOWNLOAD_FAILED: () => 'Il download non è riuscito. Riprova.',
  UPDATE_DURING_AUCTION: (p: { name: string }) =>
    `${p.name} ha un’asta in corso e installare riavvia l’app. Riprova quando l’asta è finita.`,

  /* la lega e le squadre — T11, invarianti 8, 9 e 13 */
  // Invariante 9. Il documento 3 §3 non la elenca perché la sua tabella traduce
  // i casi limite del documento 2 §7, che parlano dell'asta: prima dell'asta il
  // documento non prevedeva che si potesse sbagliare. Si può, e la cascata di
  // fanta_team porterebbe via gli acquisti in silenzio.
  TEAMS_LOCKED: () => 'Le squadre si aggiungono, si tolgono e si riordinano prima dell’asta.',
  // Il vincolo UNIQUE (league_id, name) esiste nello schema: senza questo codice
  // arriverebbe al renderer come UNKNOWN da dentro la transazione.
  TEAM_NAME_TAKEN: (p: { name: string }) => `C’è già una squadra che si chiama ${p.name}`,
  TOO_FEW_TEAMS: () => 'Servono almeno due squadre.',
  // L'invariante 9 letta un piano sopra: quello che protegge non è lo stato, sono
  // gli acquisti che la cascata porterebbe via.
  LEAGUE_HAS_PURCHASES: (p: { n: number }) =>
    p.n === 1
      ? 'Questa annata ha un acquisto registrato: toglilo dalla revisione prima di cancellarla.'
      : `Questa annata ha ${p.n} acquisti: toglili dalla revisione prima di cancellarla.`,
  // Come sopra, per l'indice parziale idx_one_mine.
  TOO_MANY_MINE: () => 'Una sola squadra può essere la tua.',
  LEAGUE_SEASON_MISSING: (p: { seasonId: string }) =>
    `La stagione ${p.seasonId} non è installata. Importa il listone prima di creare l’annata.`,
  // Una rotta rimasta aperta su qualcosa che nel frattempo è stato cancellato.
  LEAGUE_MISSING: () => 'Questa annata non esiste più.',
  TEAM_MISSING: () => 'Questa squadra non esiste più.',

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

  /* obiettivi e piani — T12 */
  // L'invariante 7 fuori dagli acquisti: né un obiettivo né una casella di un
  // piano possono puntare a un giocatore di un'altra stagione. Nello schema
  // niente lo impedisce — `target.player_id` e `plan_item.player_id` guardano
  // `player`, non la stagione della lega — quindi lo impone il servizio.
  PLAYER_WRONG_SEASON: (p: { season: string }) =>
    `Questo giocatore non è nel listone ${p.season} dell’annata`,
  // Chiave primaria (plan_id, player_id): senza questo codice il secondo
  // inserimento arriverebbe come UNKNOWN.
  PLAN_ITEM_EXISTS: (p: { name: string }) => `${p.name} è già in questo piano`,
  // Le caselle della griglia sono `league_slot.slots`, e il piano non ne inventa
  // una in più. Un piano può *trovarsi* con giocatori oltre gli slot — succede
  // abbassando gli slot dopo averlo costruito, che l'invariante 16 permette in
  // `pre_auction` — ma non può crearli.
  // Same zero branch, same reason as ROLE_SLOTS_FULL above: `one`, no article.
  PLAN_ROLE_FULL: (p: { n: number; one: string; many: string }) =>
    // Tre rami perché il ruolo a zero slot esiste davvero: la lega può decidere
    // di non averne, e «il piano ha già 0 portieri» non è una frase.
    p.n === 0
      ? `L’annata non ha slot da ${p.one}.`
      : p.n === 1
        ? `Il piano ha già un ${p.one}: libera la casella o alza gli slot.`
        : `Il piano ha già ${p.n} ${p.many}: liberane una casella o alza gli slot.`,
  PLAN_MISSING: () => 'Questo piano non esiste più.',
  PLAN_ITEM_MISSING: () => 'Questa casella non è più nel piano.',

  /* l'asta — T13, invarianti 8 e 13 */
  // Passare il turno è l'unico gesto che presuppone ancora un'asta aperta,
  // dalla Fase 10: assegnare accetta review da T16, annullare accetta review
  // con la finestra in bidding dall'invariante 35. Ci si arriva solo con
  // un'interfaccia rimasta indietro rispetto al database.
  AUCTION_NOT_OPEN: () => 'L’asta non è aperta.',
  AUCTION_ALREADY_OPEN: () => 'L’asta è già stata aperta.',
  // L'altra metà dell'invariante 8. Il wizard non può produrre una rosa di soli
  // zeri, ma il regolamento resta modificabile fino a questo momento.
  LEAGUE_SLOTS_EMPTY: () =>
    'La rosa non ha nessuno slot: configurala prima di aprire l’asta.',
  NOTHING_TO_UNDO: () => 'Non c’è niente da annullare.',
  /**
   * L'altra metà, dall'invariante 35: dentro la finestra `Ctrl/Cmd+Z` esiste, e
   * arriva **solo** fino al confine della riparazione.
   *
   * Due codici e non uno con due rami, perché non sono lo stesso fatto. Il primo
   * dice che il registro è vuoto; questo dice che il registro ha delle righe e
   * che nessuna è tua da annullare — e la seconda metà della frase è la sola
   * cosa utile da dire a chi ha appena premuto il tasto, perché è quella che
   * gli dice dove sono finiti gli acquisti che vede a schermo.
   */
  NOTHING_TO_UNDO_IN_REPAIR: () =>
    'Non c’è nessun acquisto della riparazione da annullare: quelli di prima si correggono a riparazione chiusa.',

  /* la revisione — T16, invarianti 11 e 12 */
  // Come LEAGUE_MISSING e TEAM_MISSING: una tabella rimasta aperta su una riga
  // che nel frattempo qualcuno ha eliminato. In revisione capita davvero, perché
  // la stessa schermata elimina righe.
  PURCHASE_MISSING: () => 'Questo acquisto non esiste più.',

  /* la cristallizzazione — T17, invarianti 13 e 14 */
  // Ci si arriva da un'interfaccia rimasta indietro: il bottone vive solo nella
  // revisione. La frase dice dov'è, non che la richiesta era invalida.
  NOT_IN_REVIEW: () => 'Il resoconto si cristallizza dalla revisione.',
  NOT_CRYSTALLISED: () => 'Questa annata non è cristallizzata: non c’è niente da riaprire.',

  /* export e import di una sessione — T18 */
  // Una rotta rimasta aperta su una lega che non è mai stata cristallizzata, o
  // su una versione che non c'è: come LEAGUE_MISSING, constata e basta.
  SNAPSHOT_MISSING: () => 'Questo resoconto non esiste.',
  SNAPSHOT_UNREADABLE: () => 'Il file non si apre. Deve essere un export JSON di Fanta Help.',
  SNAPSHOT_INVALID: () => 'Questo file non ha la forma di un resoconto di Fanta Help.',
  // Il formato è additivo e il lettore tratta i campi nuovi come facoltativi, ma
  // un numero **più alto** di quello che conosciamo dice che qualcosa di
  // obbligatorio è cambiato: l'unica risposta onesta è che serve l'app nuova.
  SNAPSHOT_FORMAT_TOO_NEW: (p: { found: number; known: number }) =>
    `Questo file è nella versione ${p.found} del formato e questa app arriva alla ${p.known}. Aggiorna Fanta Help.`,
  SNAPSHOT_SEASON_MISSING: (p: { seasonId: string }) =>
    `Il listone ${p.seasonId} non è installato: importalo prima di riprendere questa sessione.`,
  // Conta, e conta fino a uno: un solo nome mancante è il caso probabile quando
  // i due listoni differiscono di poco, che a settembre succede tre volte.
  // «Il listone non ha 3 giocatori che il file nomina» si legge anche come «gliene
  // mancano tre in tutto». Il soggetto è il file, non il listone. E la via
  // d'uscita c'è, come in SNAPSHOT_SEASON_MISSING qui sopra: serve la versione
  // del listone che quei giocatori li contiene.
  SNAPSHOT_PLAYERS_MISSING: (p: { n: number; seasonId: string; names: string }) =>
    p.n === 1
      ? `Un giocatore del file non è nel listone ${p.seasonId}: ${p.names}. Importa la versione del listone che lo contiene.`
      : `${p.n} giocatori del file non sono nel listone ${p.seasonId}: ${p.names}. Importa la versione del listone che li contiene.`,
  // Il listone ha cambiato ruolo a qualcuno fra l'export e adesso. Tenere il
  // ruolo del file romperebbe l'invariante 6, tenere quello del listone darebbe
  // una lega che non corrisponde più all'impronta del file: nessuna delle due si
  // può fare in silenzio.
  SNAPSHOT_ROLE_CHANGED: (p: { n: number; seasonId: string; names: string }) =>
    p.n === 1
      ? `Nel listone ${p.seasonId} un giocatore ha un ruolo diverso da quello del file: ${p.names}. Importa la versione del listone da cui viene il file.`
      : `Nel listone ${p.seasonId} ${p.n} giocatori hanno un ruolo diverso da quello del file: ${p.names}. Importa la versione del listone da cui viene il file.`,
  // I vincoli UNIQUE che lo schema zod non sa esprimere e SQLite sì. Senza
  // questi codici arriverebbero da dentro la transazione come UNKNOWN, dopo che
  // l'anteprima aveva dichiarato il file buono — la convenzione «Errori» del
  // CLAUDE.md descrive esattamente questa sequenza.
  SNAPSHOT_DUPLICATE_TEAM: (p: { name: string }) =>
    `Il file elenca due volte la squadra ${p.name}, o due squadre nella stessa posizione.`,
  SNAPSHOT_DUPLICATE_PLAYER: (p: { name: string }) =>
    `Nel file ${p.name} è acquistato due volte.`,
  // Due rami e non due codici: la domanda è la stessa — il file nomina una
  // squadra che non elenca — e cambia solo quale riga la nomina. Il precedente
  // della firma a due rami è DATASET_LOCKED. Senza il parametro la frase
  // direbbe «un acquisto» davanti a uno svincolo, che è la faccia più
  // economica del testo che mente.
  SNAPSHOT_UNKNOWN_TEAM: (p: { what: 'purchase' | 'release' }) =>
    p.what === 'purchase'
      ? 'Il file assegna un acquisto a una squadra che non elenca.'
      : 'Il file assegna uno svincolo a una squadra che non elenca.',
  // Il gemello di `idx_release_player`, UNIQUE su (window_id, player_id): in un
  // file c'è al più una finestra, quindi nessun giocatore svincolato due volte.
  // Un giocatore che sta sia fra gli svincoli sia fra gli acquisti invece è una
  // fotografia che l'app produce, e questo codice non lo guarda: il riacquisto
  // nella finestra (spec §0 regola 4 e §2 risposta 5, da qualunque squadra), e
  // l'assegnazione in revisione a finestra chiusa, dove `requireBuyableInWindow`
  // tace apposta — anche per uno svincolato «non è più in Serie A».
  SNAPSHOT_DUPLICATE_RELEASE: (p: { name: string }) =>
    `Nel file ${p.name} è svincolato due volte.`,

  /* import of a dataset — document 4 §6 */
  // Names what was being looked for and what to do instead, not just the
  // fact of the failure: this is the folder a user reaches holding the eight
  // .xlsx files downloaded from Fantacalcio.it, which is exactly what
  // dataset.import does not want. It used to send them to «Importa un listone
  // XLSX» with "prende un file, non una cartella", which was the best answer
  // there was and is now the wrong one: that folder has its own route, and the
  // sentence that told someone their folder was unimportable is the sentence
  // this whole work exists to retire. Names the heading, not where it sits:
  // this string is shared and dataset.import is still callable from DevTools,
  // where "qui sopra" would point at nothing. What it names is the section
  // HEADING and not its button: the button there reads «Scegli una cartella»,
  // which is exactly what the person has just done and would send them round in
  // a circle. FOLDER_NO_LISTONE below names a button instead, because the
  // heading of the section it points at — «Dataset compilato» — is not an
  // action. Each names the thing you can actually look for over there.
  DATASET_MANIFEST_UNREADABLE: () =>
    'In questa cartella non c’è nessun manifest.json. Se hai in mano gli .xlsx scaricati da Fantacalcio.it, usa «Importa una cartella di listoni».',
  DATASET_SEASON_MISSING: (p: { seasonId: string }) =>
    `Il manifest non contiene la stagione ${p.seasonId}`,
  // Distinct from the one above on purpose: a manifest whose `latest` names a
  // version its own `versions` list does not have is a broken manifest, and
  // saying the season is missing sends whoever reads it to look at the wrong end.
  DATASET_VERSION_MISSING: (p: { seasonId: string; version: string }) =>
    `Il manifest indica ${p.version} per ${p.seasonId} ma non la elenca`,
  DATASET_FILE_MISSING: (p: { file: string }) =>
    `Manca il file ${p.file} che il manifest indica`,
  // Step 3 of document 4 §6: "verifica lo sha256. Se non corrisponde, si ferma."
  DATASET_CHECKSUM_MISMATCH: (p: { file: string }) =>
    `${p.file} non corrisponde al manifest. Riscaricalo o rigeneralo.`,
  DATASET_INVALID: () => 'Il dataset non ha il formato atteso. Rigeneralo con la pipeline.',

  /* import of a listone .xlsx — document 4 §6, "Dal file XLSX" */
  XLSX_UNREADABLE: () => 'Il file non si apre. Deve essere un .xlsx scaricato da Fantacalcio.it.',
  XLSX_NO_HEADER: (p: { columns: string }) =>
    `Nessuna riga del foglio contiene le colonne ${p.columns}. Non sembra un listone.`,
  XLSX_DUPLICATE_COLUMN: (p: { column: string }) =>
    `La riga di intestazione ripete la colonna ${p.column}: non si può leggere per nome.`,
  // Names the likeliest cause and not just the fact: the file that trips this is
  // almost always Statistiche_*.xlsx, which sits in the same download folder as
  // the one that works, one letter apart in the file picker.
  XLSX_MISSING_COLUMNS: (p: { columns: string }) =>
    `Colonne mancanti: ${p.columns}. Se hai scaricato le statistiche, serve invece il file delle quotazioni.`,
  XLSX_NO_ROWS: () =>
    'Il file ha le colonne giuste e nessun giocatore. Controlla di aver scaricato il listone completo.',
  XLSX_SEASON_INVALID: (p: { seasonId: string }) =>
    `"${p.seasonId}" non è una stagione. Il formato è 2026-27.`,
  // Document 4 §6: "un import parziale silenzioso è peggio di un import fallito".
  XLSX_TOO_MANY_BAD_ROWS: (p: { n: number; total: number }) =>
    `${p.n} righe su ${p.total} non si leggono. Il file è di un formato diverso: controlla di aver scaricato le quotazioni.`,
  XLSX_DUPLICATE_IDS: (p: { ids: string }) =>
    `Il file ripete gli Id ${p.ids}: non è un listone intero, riscaricalo.`,

  /* import of a folder — document 4 §6 */
  // The twin of XLSX_UNREADABLE, for the thing this route is handed instead of a
  // file. `listDir` is `readdirSync`, and a directory that is not there throws a
  // bare ENOENT: without a code of its own that reaches the renderer as UNKNOWN,
  // and «Qualcosa non ha funzionato» is the one sentence that cannot be acted
  // on. Reachable twice over — the folder can go between «Scegli una cartella»
  // and «Importa», and the import reads the directory again after the backup.
  FOLDER_UNREADABLE: () =>
    'Questa cartella non si apre: forse è stata spostata o rinominata da quando l’hai scelta. Riscegli la cartella.',
  FOLDER_NO_LISTONE: () =>
    'In questa cartella non c’è nessun file di quotazioni: le statistiche da sole non fanno un listone, serve almeno un Quotazioni_*.xlsx. Se hai in mano l’output della pipeline, cioè una cartella con manifest.json, quella si importa con «Importa il dataset».',

  /* la lega pluriennale — Fase 9, invarianti 18 e 19 */
  /**
   * Il contenitore non c'è: una rotta o una schermata rimasta aperta su una lega
   * che nel frattempo è stata cancellata. Come `LEAGUE_MISSING`, constata e basta.
   *
   * Senza «pluriennale»: nel vocabolario del §8 della spec il contenitore è
   * semplicemente «la lega», e l'aggettivo sarebbe un doppione. `LEAGUE_MISSING`
   * dice «Questa annata non esiste più.»: le due frasi si distinguono per la
   * sola parola che conta.
   */
  SERIES_MISSING: () => 'Questa lega non esiste più.',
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

  /* l'asta di riparazione — Fase 10, invarianti 21, 22, 23, 24, 27 e 32 */
  /**
   * La finestra non c'è: una schermata rimasta aperta su una riparazione che nel
   * frattempo è stata annullata. Come `PURCHASE_MISSING` e `PLAN_MISSING`,
   * constata e basta.
   *
   * Non è fra i tredici codici che la tabella del §5 della spec elenca, e il
   * motivo è che quelli sono i rifiuti di merito. Questo è l'altro genere, ed è
   * obbligatorio lo stesso: senza, un `windowId` che non nomina niente uscirebbe
   * da qui o come un codice di fase che dice il falso, o come `UNKNOWN` dopo un
   * accesso a `undefined`.
   */
  REPAIR_MISSING: () => 'Questa riparazione non esiste più.',
  /**
   * Invariante 21: un'annata ha al più una finestra di riparazione.
   *
   * `idx_repair_league` la fa rispettare da sé, ed è proprio per questo che il
   * codice esiste — la stessa ragione di `SEASON_TAKEN_IN_SERIES`: un
   * `UNIQUE constraint failed` da dentro una transazione arriva al renderer come
   * `UNKNOWN`, dopo che l'interfaccia aveva detto di sì.
   *
   * Al passato e non al presente: la risposta 2 della spec §2 dice «una sola, a
   * gennaio», quindi una finestra chiusa non si riapre e non se ne fa una
   * seconda. «Ne ha già una aperta» sarebbe falso proprio nel caso più comune,
   * che è quello di una riparazione finita.
   */
  REPAIR_ALREADY_EXISTS: () => 'Questa annata ha già avuto la sua riparazione.',
  /**
   * Invariante 22: si ripara solo quello che è stato fotografato almeno una volta.
   *
   * Non `frozen(status)`, che è una domanda diversa — la riparazione si apre
   * anche da `review`, dove la lega non è congelata affatto. La domanda è se
   * esiste una versione su cui appoggiarsi, e `base_version` è `NOT NULL`.
   *
   * La stessa frase copre l'annata che non è mai arrivata alla revisione: senza
   * nessuna versione, «cristallizza prima» è il consiglio giusto anche a chi ha
   * l'asta ancora aperta.
   */
  REPAIR_NEEDS_SNAPSHOT: () => 'Cristallizza il resoconto prima di aprire la riparazione.',
  /**
   * Invariante 23: le fasi vanno solo avanti, `release → bidding → done`.
   *
   * Un solo messaggio per cinque chiamanti — chiudere gli svincoli due volte,
   * chiudere la riparazione prima di averli chiusi, cambiare le regole o
   * annullare quando l'asta è già partita — e non è pigrizia: la cosa successa è
   * la stessa in tutti e cinque, e la finestra non torna indietro da nessuna
   * fase. Il CHECK `repair_window_phase_times` copre la coerenza fra fase e
   * timbri, non l'ordine: un CHECK non vede la riga di prima.
   */
  REPAIR_PHASE_CLOSED: () => 'La riparazione è già andata avanti: questo passo non si rifà.',
  /**
   * Invariante 24: la riparazione si annulla finché non ha prodotto niente.
   *
   * Due rami interi e non un frammento condiviso, perché cambia anche il verbo:
   * «C’è già 1 svincolo» contro «Ci sono già 3 svincoli». È il difetto di
   * concordanza che questa casa ha già preso tre volte, e succede sempre così —
   * il ramo copre il sostantivo e il verbo gli sta accanto, fuori.
   *
   * Lo zero non ha ramo perché a zero questo codice non esiste: è il caso in cui
   * l'annullamento riesce. `releases(0)` esiste comunque, e il suo lettore è
   * l'intestazione della schermata.
   */
  REPAIR_HAS_RELEASES: (p: { n: number }) =>
    p.n === 1
      ? `C’è già ${releases(1)}: la riparazione non si annulla più.`
      : `Ci sono già ${releases(p.n)}: la riparazione non si annulla più.`,
  /**
   * Invariante 27: le due politiche e il minimo si cambiano finché non c'è
   * nessuno svincolo.
   *
   * Il rimborso lo calcola il servizio al momento dello svincolo e non si
   * ricalcola mai: cambiare la politica dopo il primo lascerebbe nella stessa
   * finestra due righe fatte con due regole diverse, e nessuna delle due
   * saprebbe di esserlo.
   */
  REPAIR_RULES_LOCKED: (p: { n: number }) =>
    p.n === 1
      ? `C’è già ${releases(1)}: le regole non si cambiano più.`
      : `Ci sono già ${releases(p.n)}: le regole non si cambiano più.`,
  /**
   * Invariante 32: non si cristallizza con la riparazione aperta.
   *
   * Una fotografia scattata a metà riparazione mostrerebbe le rose senza i
   * giocatori appena svincolati e senza quelli non ancora ricomprati, e sarebbe
   * l'unica cosa che questa applicazione produce e non può più correggere.
   *
   * Non nomina «la versione 2», che la spec §6 gesto 10 scrive: il numero è
   * giusto solo per un'annata che ne ha esattamente una, e un'annata riaperta e
   * ricristallizzata prima di gennaio ne ha due. Il codice non porta parametri,
   * quindi la frase dice il fatto e non il conto.
   */
  REPAIR_NOT_CLOSED: () => 'La riparazione è ancora aperta: chiudila prima di cristallizzare.',

  /* gli svincoli della riparazione — Fase 10, invarianti 25 e 26 */
  /**
   * Invariante 26, metà applicativa: un giocatore si svincola al più una volta
   * per finestra.
   *
   * `idx_release_player` è UNIQUE su (window_id, player_id) e lo farebbe
   * rispettare da sé, ed è proprio per questo che il codice esiste: da dentro una
   * transazione un `UNIQUE constraint failed` arriva al renderer come `UNKNOWN`,
   * cioè «Qualcosa non ha funzionato», dopo che l'interfaccia aveva detto di sì.
   * È la regola del documento 3 §3 — «un vincolo dello schema senza un codice
   * accanto è un messaggio che sparisce».
   *
   * Porta il nome della squadra, e la spec §6 gesto 5 scrive la frase più corta,
   * «È già svincolato.». È la stessa frase senza il soggetto, e il soggetto è
   * quello che chiude la questione: la lavagna mostra **tutte** le rose insieme,
   * quindi «chi» l'ha lasciato andare è l'unica cosa che chi legge non ha già
   * sotto gli occhi. Il precedente è `PLAYER_ALREADY_OWNED`, che per la stessa
   * ragione nomina la squadra e il prezzo invece di dire «è già di qualcuno».
   */
  PLAYER_ALREADY_RELEASED: (p: { team: string }) => `${p.team} l’ha già svincolato.`,
  /**
   * Invariante 25 dal lato degli svincoli: in fase `bidding` non si svincola più.
   *
   * Due frasi e non una per le due fasi che rifiutano, perché mandano in due
   * posti diversi. Questa dice che il gesto giusto adesso è un altro — si compra
   * — e quella di `REPAIR_PHASE_CLOSED` dice che non c'è più niente da fare.
   * Parola per parola dalla spec §6 gesto 5.
   */
  REPAIR_RELEASES_CLOSED: () => 'Gli svincoli sono chiusi: adesso si compra.',
  /**
   * Lo svincolo non c'è più: una lavagna rimasta aperta su una riga che nel
   * frattempo qualcun altro ha annullato, o due «Annulla» sulla stessa riga.
   *
   * Come `PURCHASE_MISSING` e `REPAIR_MISSING`, constata e basta, e usa lo
   * stesso verbo di tutta la famiglia: «non esiste più». `repair.undoRelease`
   * cancella la riga per davvero — non lascia nessun segnaposto — quindi senza
   * questo codice il `.get()` tornerebbe `undefined` e la riga dopo leggerebbe
   * una proprietà di `undefined`: un TypeError che attraversa il confine come
   * `UNKNOWN`.
   */
  RELEASE_MISSING: () => 'Questo svincolo non esiste più.',

  /* l’asta di riparazione, le guardie dell’asta — Fase 10, invarianti 25 e 29 */
  /**
   * Invariante 29: a gennaio si compra chi è in Serie A a gennaio.
   *
   * Il codice nasce perché il divieto **non esisteva**: `assign` non ha mai
   * guardato `delisted_at`, e sul database di sviluppo un giocatore marcato il 5
   * settembre è stato comprato il 6. Fuori da una finestra di riparazione resta
   * così, ed è voluto — l’invariante 10 tiene il delistato in tabella proprio
   * perché il suo acquisto di agosto debba sopravvivergli, e in revisione
   * normale spostarlo da una squadra all’altra è esattamente quello che il
   * documento 2 §4.10 esiste per fare.
   *
   * Constata e basta, come `PLAYER_ALREADY_OWNED`: non c’è niente da fare, e
   * l’unica azione possibile — reimportare il listone — è di due schermate e di
   * un mese fa.
   */
  PLAYER_GONE_FROM_SERIE_A: () => 'Non è più in Serie A: durante la riparazione non si compra.',
  /**
   * Invariante 25: dentro la finestra gli acquisti non si cancellano.
   *
   * Due rami e non tre, come `DATASET_LOCKED` qui sopra, e per la stessa
   * ragione: dicono due cose diverse a chi ha in mano due gesti diversi. In
   * `release` la strada c’è ed è un’altra — si svincola, e il rimborso segue la
   * politica che la lega ha deciso; in `bidding` questo codice rifiuta solo la
   * cancellazione — non si cancella mai un acquisto dentro la finestra —
   * mentre correggerlo si può: subito per un acquisto nato nella finestra, a
   * riparazione chiusa per uno di agosto (`PURCHASE_FROM_BEFORE_REPAIR`).
   *
   * Il terzo valore di `RepairPhase` non ha un ramo perché non arriva mai qui:
   * `editablePhase` solleva questo codice solo mentre la finestra è aperta, e
   * per quel file una finestra `done` è come una finestra che non c’è. Una
   * frase in più sarebbe un ramo irraggiungibile in un file che promette che
   * ogni codice è un rifiuto vero.
   */
  PURCHASE_LOCKED_BY_REPAIR: (p: { phase: RepairPhase }) =>
    p.phase === 'release'
      ? 'Mentre gli svincoli sono aperti un acquisto si toglie svincolando, non cancellando.'
      : 'Durante la riparazione un acquisto non si cancella. Se è stato fatto nella riparazione si può correggere; gli altri, a riparazione chiusa.',
  /**
   * L’altra metà dell’invariante 25, e sono due codici e non uno perché parlano
   * di due cose diverse: quello sopra del **gesto**, questo dell’**acquisto**.
   *
   * In `bidding` correggere si può, sugli acquisti nati dentro la finestra. Su
   * quelli di agosto no: cambiarne il prezzo mentre la riparazione è in corso
   * sposterebbe i crediti che l’asta di gennaio sta spendendo, e quella
   * correzione aspetta.
   */
  PURCHASE_FROM_BEFORE_REPAIR: () =>
    'Questo acquisto è di prima della riparazione: si corregge quando la riparazione è chiusa.',
  /**
   * Il gemello di `REPAIR_RELEASES_CLOSED`, dal lato opposto dello stesso
   * confine.
   *
   * Quello dice «gli svincoli sono chiusi: adesso si compra» a chi svincola
   * troppo tardi; questo dice a chi compra troppo presto che manca un passo, e
   * lo nomina. Senza, un `assign` in fase `release` cadrebbe su
   * `AUCTION_NOT_OPEN` — che in revisione è falso: l’asta non è «non aperta», è
   * un’altra.
   */
  REPAIR_BIDDING_NOT_OPEN: () =>
    'Gli svincoli sono ancora aperti: chiudili prima di comprare.',
} as const

export type ErrorCode = keyof typeof errorMessages

/** The parameters the message for this code demands: `[]` or `[{...}]`. */
export type ErrorParams<C extends ErrorCode> = Parameters<(typeof errorMessages)[C]>

/**
 * The sentences for the coherence warnings of document 2 §4.3, step 3.
 *
 * Not errors: they are computed by a pure function, they travel inside a
 * successful answer and they never stop anything — "se qualcosa non torna lo dice
 * subito, senza bloccare". They live here anyway, beside the refusals, for the
 * reason CLAUDE.md gives for those: text that the interface writes is text that
 * two screens end up wording differently.
 *
 * A `switch` over the union rather than a map keyed by code, so a warning added
 * to `CoherenceWarning` without a sentence is a compile error here instead of an
 * `undefined` on screen.
 */
export function warningMessage(warning: CoherenceWarning): string {
  switch (warning.code) {
    case 'NOT_ENOUGH_PLAYERS':
      return `Servono ${warning.needed} ${ROLE_LABELS[warning.role]} e il listone ne ha ${warning.available}`
    case 'BUDGET_BELOW_SLOTS':
      return `Il budget di ${warning.budget} non basta: servono ${warning.needed} crediti per riempire la rosa alla puntata minima`
  }
}

/**
 * The sentence for one violation of `checkPurchase`, with the numbers in place.
 *
 * Here and not in the auction service, because it has two readers now. The
 * service raises it as a refusal; the assignment panel of document 2 §4.8 shows
 * it *before* the Enter, to grey out the button "per cortesia" as rule 2 of
 * CLAUDE.md puts it. Written twice, the two would word the same rule differently
 * — and this is the exact family of sentences the revision has already caught
 * three times for not knowing how to count to one.
 *
 * `role` and `team` are arguments rather than fields of the violation: the pure
 * function that produces it works on a `RosterState`, which knows neither whose
 * roster it is nor which role was asked for. The caller has both.
 *
 * A `switch` over the discriminated union, for the reason `warningMessage` gives
 * above it: a code added to `Violation` without a branch is a compile error here
 * instead of an `undefined` on screen.
 */
export function violationMessage(v: Violation, team: string, role: ClassicRole): string {
  switch (v.code) {
    case 'BELOW_MIN_BID':
      return errorMessages.BELOW_MIN_BID({ n: v.detail.n })
    case 'BELOW_REPURCHASE_FLOOR':
      return errorMessages.BELOW_REPURCHASE_FLOOR({ team, n: v.detail.n })
    case 'ROLE_SLOTS_FULL':
      return errorMessages.ROLE_SLOTS_FULL({
        team,
        n: v.detail.n,
        one: ROLE_LABELS_ONE[role],
        many: ROLE_LABELS[role],
      })
    case 'INSUFFICIENT_CREDITS':
      return errorMessages.INSUFFICIENT_CREDITS({ team, n: v.detail.n })
    case 'EXCEEDS_MAX_BID':
      return errorMessages.EXCEEDS_MAX_BID({ team, max: v.detail.max, n: v.detail.keep })
  }
}

/**
 * La frase di una singola anomalia del pannello controlli, documento 2 §4.10.
 *
 * Accanto a `violationMessage` e per la stessa ragione, che qui vale doppio: il
 * pannello raggruppa per squadra e **mostra tutte** le anomalie, quindi in una
 * revisione vera queste righe sono decine sullo stesso schermo. Una che non sa
 * contare fino a uno — «1 portieri mancante» — non passa inosservata come
 * passerebbe in un rifiuto che compare per un secondo.
 *
 * Il ruolo viaggia dentro l'anomalia, al contrario che in una violazione: una
 * violazione riguarda l'acquisto che sta arrivando e il ruolo lo sa chi chiama,
 * una rosa ne nomina quattro in fila e nessun chiamante saprebbe quale.
 *
 * Nessuna di queste frasi comincia per maiuscola: il pannello le scrive sotto il
 * nome della squadra, che è già il soggetto. «Real Fanta → 9 difensori su 8».
 */
export function anomalyMessage(a: RosterAnomaly): string {
  switch (a.code) {
    case 'OVER_BUDGET':
      return `sforato di ${credits(a.detail.n)}`
    /**
     * Invariante 4 vista da ferma. Dice i due numeri invece del verdetto perché
     * il verdetto da solo — «non può completare la rosa» — non fa capire di
     * quanto, e in revisione la domanda successiva è sempre quella.
     */
    case 'NOT_COMPLETABLE':
      return `${credits(a.detail.credits)} per ${a.detail.slots} slot da riempire`
    case 'ROLE_OVER':
      return a.detail.have === 1
        ? `1 ${ROLE_LABELS_ONE[a.role]} su ${a.detail.slots}`
        : `${a.detail.have} ${ROLE_LABELS[a.role]} su ${a.detail.slots}`
    case 'ROLE_MISSING':
      return a.detail.n === 1
        ? `1 ${ROLE_LABELS_ONE[a.role]} mancante`
        : `${a.detail.n} ${ROLE_LABELS[a.role]} mancanti`
  }
}

/**
 * Le frasi della tabella del documento 2 §7 che **nessun servizio lancia**.
 *
 * Il CLAUDE.md è netto — «I messaggi d'errore stanno in `src/shared/errors.ts`
 * accanto al codice, mai sparsi nei componenti» — e queste sono righe di quella
 * tabella come le altre: constatano un rifiuto dell'interfaccia, non un rifiuto
 * del main. Una rosa completa arriva al processo principale come
 * `ROLE_SLOTS_FULL`, e aggiungere un codice che niente solleva metterebbe un
 * ramo irraggiungibile nel file che promette che ogni codice è un rifiuto vero.
 * Quindi vivono qui accanto, non dentro `errorMessages`.
 *
 * Il precedente è `warningMessage` più sotto, che sta in questo file per la
 * stessa ragione: non è un rifiuto e non attraversa l'IPC. Il costo di non
 * averle qui si è già visto in T14, dove «una squadra ha slot liberi» era stata
 * scritta due volte da due autori con due esiti diversi.
 */
export const notices = {
  /** Documento 2 §7, parola per parola. */
  NO_SEARCH_RESULTS: () => 'Nessun giocatore. Prova con meno lettere.',
  /** L'altra metà di «rosa completa → la squadra sparisce dal selettore». */
  ROSTER_COMPLETE: (p: { team: string }) => `${p.team} ha completato la rosa`,
  /**
   * Invariante 10: è uscito dal listone, i suoi acquisti no.
   *
   * §7 scrive «Non è più nel listone del 5 settembre», cioè la **data** della
   * versione installata — che `AuctionState` non porta e che il pannello non ha
   * modo di sapere. Nominare la stagione al posto della data direbbe una cosa
   * falsa: «non è più nel listone 2026-27» sotto un giocatore che stai
   * comprando proprio da lì. Questa è la frase che PlayerDetail usa già.
   */
  DELISTED: () => 'Non è più nel listone importato.',
  /** §7: «permesso, con avviso». La domanda, non un rifiuto. */
  CLOSE_WITH_FREE_SLOTS: (p: { n: number }) =>
    `${capitalize(teamsWithFreeSlots(p.n))}. Chiudere lo stesso?`,
  /**
   * La conferma della cristallizzazione, §4.10: «se ci sono anomalie il bottone
   * chiede conferma elencandole, ma non le impone».
   *
   * Qui accanto e non in linea nel componente, che è il precedente di
   * `CLOSE_WITH_FREE_SLOTS` due righe più giù: scritta nel componente, la
   * concordanza a uno era stata dimenticata — «1 anomalia **aperte**» — perché
   * il ramo singolare c'era per il sostantivo e non per l'aggettivo.
   *
   * Nessun ramo per lo zero: chi la chiama mostra la conferma solo quando c'è
   * qualcosa da elencare, e un ramo che nessun dato può raggiungere è una riga
   * che finge di esserci.
   */
  ANOMALIES_OPEN: (p: { n: number }) =>
    p.n === 1 ? '1 anomalia aperta:' : `${p.n} anomalie aperte:`,
  /**
   * Cosa si perde sostituendo una lega con un file, documento 1 §2.
   *
   * Senza verbo davanti ai conteggi, e non per stile: «se ne vanno 1 versione»
   * e «se ne va nessun acquisto» sono i due modi in cui questa frase è già
   * uscita sbagliata, perché il ramo singolare stava nei frammenti e la
   * concordanza fuori. Un'etichetta e una lista non hanno niente da accordare, e
   * i due frammenti contano da soli. Nemmeno un aggettivo: «1 versione
   * cristallizzate» è lo stesso difetto un passo più in là, ed è già ricomparso
   * scrivendo questa riga. «Versione» in quest'app vuol già dire cristallizzata
   * — il resoconto le numera così — quindi la parola non serve.
   */
  REPLACING_LEAGUE: (p: { name: string; purchases: number; versions: number }) =>
    `${p.name} è già qui e viene sostituita. Cosa se ne va: ${purchases(p.purchases)}, ${versions(p.versions)} di questa macchina. Prima viene fatto un backup del database.`,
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
  /**
   * La provenienza di una riga dei risultati, durante l'asta di riparazione.
   *
   * La cifra è **informazione, non il pavimento**: il pavimento dipende dalla
   * coppia (giocatore × squadra) — solo chi l'aveva paga la cifra intera, §2
   * risposta 5 — e la squadra si sceglie dopo. Il pavimento compare da un'altra
   * parte, come segnaposto del campo prezzo, quando la squadra c'è.
   *
   * Il numero è nudo come in `errorMessages.PLAYER_ALREADY_OWNED`, che `Results`
   * stampa sotto la riga di un posseduto («Già a Bomber Team per 34»): con
   * `credits()` le due righe dello stesso elenco direbbero la stessa cosa in due
   * modi.
   *
   * Minuscola, perché è una didascalia sotto un nome e non una frase: la stessa
   * scelta di `anomalyMessage`, che il pannello controlli scrive sotto il nome
   * della squadra.
   */
  RELEASED_FROM: (p: { team: string; price: number }) =>
    `svincolato da ${p.team} per ${p.price}`,
  /**
   * L'altra provenienza: la popolazione (c) del §0 della spec, chi è arrivato
   * con un listone successivo a quello che ha fondato la stagione.
   *
   * Non «ad agosto» e non «nel listone di agosto»: il mese non è un dato che
   * l'app abbia. La frase gemella è quella dell'anteprima d'import
   * (`Comparison.tsx`, «Non c’era/c’erano nel listone precedente: …»), che
   * concorda col totale degli arrivi; questa riguarda una riga sola, quella
   * sotto cui è scritta, quindi non ha nessun numero con cui concordare.
   *
   * «Precedente» è vero finché la stagione ha due listoni, che è il caso
   * normale della lega: con un terzo import in mezzo, chi è entrato con quello
   * resta marcato anche dopo (`arrived` in `playerRow`). Il limite è scritto e
   * non corretto, per decisione dell'utente del 13 settembre 2026.
   *
   * Chi era rimasto invenduto non porta niente, ed è il terzo caso.
   */
  ARRIVED_AFTER: () => 'non c’era nel listone precedente',
  /**
   * La conferma del gesto 9, «Chiudi la riparazione».
   *
   * Un fatto e una domanda, come `CLOSE_WITH_FREE_SLOTS`, e il fatto dice quello
   * che si **guadagna** e non solo quello che si perde: da lì in poi si
   * correggono anche gli acquisti di prima della riparazione, che la risposta 9
   * aveva rimandato. È l'unica cosa che rende quel passo desiderabile, ed è la
   * ragione per cui la frase non si limita a dire che non si torna indietro.
   *
   * Nessun numero: gli svincoli li ha già contati la conferma del gesto 7, e
   * quanti acquisti abbia fatto la riparazione non cambia niente di questa
   * decisione.
   */
  CLOSING_REPAIR: () =>
    'La riparazione non si riapre, e da qui in poi si correggono anche gli acquisti di prima. Chiudere?',
  /** Il campo squadra prima che ci sia scritto qualcosa. */
  PICK_A_TEAM: () => 'Scegli la squadra: le prime lettere, o il suo numero.',
  /**
   * Lo stato di una lega cristallizzata, *descritto*.
   *
   * Non `LEAGUE_FROZEN`, che è il rifiuto di una scrittura tentata e finisce con
   * «Riaprilo per modificarlo»: un invito giusto in cima a un tentativo, e a
   * vuoto su una schermata che sta solo dicendo dove sei — il comando di
   * riapertura vive nel resoconto, sotto un bottone suo. Due lettori, la scheda
   * della lega e la revisione, e quindi una frase sola.
   */
  CRYSTALLISED: () => 'Il resoconto è cristallizzato. Riaprirlo riporta in revisione.',
  /**
   * Quante corrispondenze il taglio ha lasciato fuori, e cosa fare per vederle.
   *
   * Qui e non in linea nei componenti, che è la regola già scritta sopra per
   * `ANOMALIES_OPEN` e `CLOSE_WITH_FREE_SLOTS`: questa frase ha due lettori — il
   * pannello d'asta del §4.8 e il selettore dei piani del §4.7 — e scritta due
   * volte è la premessa esatta dei difetti di concordanza che quei due docblock
   * raccontano. Il ramo a uno perde il numero e prende il sostantivo: «altri 1»
   * non si può leggere, e «1 altro giocatore» accosta la cifra a un aggettivo
   * che dovrebbe concordarci. Nessun ramo per lo zero: chi la chiama la mostra
   * solo quando qualcosa è rimasto fuori, e un ramo che nessun dato raggiunge è
   * una riga che finge di esserci.
   */
  /**
   * Il ruolo è finito: il piano ha già preso tutti quelli che il listone porta.
   *
   * Serve una lega assurda — `SLOT_COUNT` è `z.number().int().min(0)` e non ha
   * un massimo, quindi 64 slot da portiere sono legali e `coherenceWarnings`
   * avvisa senza vietare — ma «assurdo» non è «impossibile», ed è la differenza
   * che separa una riga in più da un riquadro bianco. Il selettore non può
   * scrivere qui la riga del §7, che dice «Prova con meno lettere» a chi non ne
   * ha scritta nessuna.
   *
   * Nomina il ruolo al singolare perché lo stato lo è: `ROLE_LABELS_ONE`, mai
   * `ROLE_LABELS`, che direbbe «nessun portieri».
   */
  ROLE_EXHAUSTED: (p: { role: string }) => `Nessun ${p.role} libero: li hai presi tutti.`,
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
  MORE_RESULTS: (p: { n: number }) =>
    p.n === 1
      ? 'un altro giocatore: scrivi qualche lettera in più'
      : `altri ${p.n}: scrivi qualche lettera in più`,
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
   *
   * Raggiungibile anche — ed è il caso comune, non un angolo raro — quando
   * l'annata non sta in nessuna lega: `App.tsx` non guarda `series_id` prima di
   * rendere questa rotta, e `earlierAnnate` risponde `[]` a `series === null`
   * tanto quanto a zero annate compatibili (misurato: `seriesOf` di un'annata
   * orfana torna `null`, ed `earlierAnnate(null, …)` torna `[]`). Per questo la
   * frase non nomina «la lega», che in quel caso non esiste ancora: cita il
   * gesto verbatim, com'è scritto sul suo bottone (`LeagueView.tsx`), come fa
   * il resto della fase con «Metti in una lega» e con questo stesso bottone
   * altrove (`Home.tsx`, `SeriesActions.tsx`).
   */
  PAIRING_FIRST_YEAR: () =>
    'Questa è la prima annata: apri «Continua l’anno prossimo» e qui potrai appaiare le squadre.',
  /**
   * La riga sotto le tre domande del dialogo che apre la riparazione, spec §6
   * gesto 3: «Il bottone dice cosa succede».
   *
   * **Corregge la prima stesura della spec, che ora dice questa.** Quella
   * scriveva «Il resoconto attuale resta la versione 1. A gennaio ne farai
   * una seconda.», che è vero sull'annata che la spec aveva in mente — una sola
   * versione cristallizzata — e falso su qualunque annata già riaperta e
   * ricristallizzata, che di versioni ne ha almeno due. Il caso non è di scuola:
   * «Riapri per modifiche» e «Cristallizza» sono due bottoni che si premono in
   * fila — «Riapri per modifiche» nel resoconto, «Cristallizza il resoconto» in
   * fondo alla revisione — e farlo è il modo normale di correggere una svista.
   * Una frase che nomina una versione sbagliata proprio mentre promette quale
   * numero avrà la prossima è peggio di una frase generica, quindi il numero lo
   * porta chi lo sa.
   *
   * **E non nomina il mese.** «A gennaio ne farai…» è un'affermazione di tempo, e
   * l'app non conosce il mese: è la decisione dell'utente che ha già tolto «a
   * gennaio» da `PLAYER_GONE_FROM_SERIE_A`. Il mese resta solo nel nome del
   * gesto, «Apri la riparazione di gennaio».
   *
   * Nessun ramo di concordanza: «la versione N» ha la stessa forma per ogni N ≥ 1,
   * e N ≥ 1 è garantito perché il bottone che apre questo dialogo esiste solo
   * dove una versione cristallizzata c'è (invariante **22**, `REPAIR_NEEDS_SNAPSHOT`
   * — la 31 è la severità, un'altra cosa).
   */
  REPAIR_OPENING: (p: { version: number }) =>
    `Il resoconto attuale resta la versione ${p.version}. Dopo la riparazione ne cristallizzerai un’altra, la ${p.version + 1}.`,
  /**
   * Lo stato vuoto della schermata degli svincoli, spec §6 gesto 5.
   *
   * **Due varianti, e la condizione che le sceglie non è quella che sembra.** La
   * frase parla della *proposta del listone* — nessun giocatore in rosa è fuori
   * dal listone — mentre il ramo si sceglie sul *numero di svincoli già fatti*,
   * che è un'altra cosa e varia per conto suo: si può avere zero proposte e tre
   * svincoli a mano, o tre proposte e zero svincoli. Le due condizioni sono
   * indipendenti, e la seconda decide solo se il consiglio in coda si può ancora
   * seguire.
   *
   * **Il consiglio sta solo dove è eseguibile, cioè a zero svincoli.** Dal primo
   * svincolo la finestra non si annulla più (invariante 24) e «Annulla la
   * riparazione» è già sparito dalla schermata, quindi resta la constatazione e
   * basta. Ed è vera nei due modi in cui ci si arriva: sulla strada normale,
   * quando si sono svincolati tutti i giocatori che il listone proponeva, e con
   * svincoli fatti a mano su un listone che non ne proponeva nessuno. Un
   * avvertimento su un import mancato, lì, parlerebbe proprio quando il listone
   * c'era.
   *
   * **La variante a zero svincoli vale per intero solo aperta da `closed`**, e
   * solo se nessun'altra annata della stessa stagione è in asta o in revisione:
   * `frozenBy` filtra per stagione, e una riparazione aperta altrove tiene la sua
   * annata in `review`. Aperta da `review`, annullare rimette l'annata in `review`
   * e l'import resta rifiutato (spec §6 gesto 3). In tutti e due i casi il
   * consiglio è corto di un passo, e il passo lo dice il rifiuto successivo:
   * `DATASET_LOCKED` nomina la lega che blocca, e nel ramo `review` chiede di
   * cristallizzare prima.
   *
   * Non è un ramo di concordanza e non va «semplificato» in uno: non c'è nessuna
   * parola che concordi con `released`, e la cifra non compare nella frase.
   */
  NO_LISTONE_PROPOSALS: (p: { released: number }) =>
    p.released === 0
      ? 'Nessun giocatore in rosa è fuori dal listone. Se il listone nuovo non è ancora importato, annulla la riparazione, importalo e riaprila.'
      : 'Nessun giocatore in rosa è fuori dal listone.',
  /**
   * La conferma del gesto 7, «Chiudi gli svincoli».
   *
   * Composta da **due frammenti che contano da soli**, come `REPLACING_LEAGUE`,
   * perché i due numeri variano indipendentemente: ventun svincoli possono
   * recuperare un credito solo, e un solo svincolo cinquecento. Un ramo singolare
   * scritto sulla coppia direbbe la cosa giusta per metà della frase.
   *
   * Il ramo a zero è una frase intera e non un frammento a zero, perché cambia
   * anche la domanda: senza nessuno svincolo non c'è niente da riassumere, e la
   * cosa da chiedere è se aprire lo stesso — che è legittimo, perché in asta ci
   * sono anche chi era rimasto invenduto e chi è nuovo nel listone di gennaio.
   */
  CLOSING_RELEASES: (p: { n: number; refunded: number }) =>
    p.n === 0
      ? 'Nessuno svincolo. Apro lo stesso l’asta di riparazione?'
      : `${releases(p.n)}, ${creditsBack(p.refunded)}. Dopo si compra e basta.`,
} as const

function capitalize(sentence: string): string {
  return sentence.charAt(0).toUpperCase() + sentence.slice(1)
}

export type AppError = {
  code: ErrorCode
  message: string
  /** Diagnostics, never shown: a zod report or a thrown value. */
  details?: unknown
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError }

export function ok<T>(data: T): Result<T> {
  return { ok: true, data }
}

function buildError<C extends ErrorCode>(code: C, ...args: ErrorParams<C>): AppError {
  // The union of message signatures cannot be called generically without this.
  const build = errorMessages[code] as (...a: ErrorParams<C>) => string
  return { code, message: build(...args) }
}

export function fail<C extends ErrorCode>(code: C, ...args: ErrorParams<C>): Result<never> {
  return { ok: false, error: buildError(code, ...args) }
}

/**
 * The AppError for a code, without failing anything.
 *
 * For the one case that is neither a success nor a refusal: the XLSX preview of
 * document 2 §4.1 has to *show* why a file cannot be imported while the call
 * itself succeeds. Carrying the same AppError the import would later raise keeps
 * the two from ever wording it differently.
 */
export function appError<C extends ErrorCode>(code: C, ...args: ErrorParams<C>): AppError {
  return buildError(code, ...args)
}

/**
 * A domain refusal on its way out of a service.
 *
 * Services return their output and throw when they refuse, which is what lets
 * register.ts stay the shape document 3 §3 gives it. Without this class every
 * refusal would reach the renderer as UNKNOWN, and the eight domain codes above
 * would be unreachable — a bid rejected at the auction would read "Qualcosa non
 * ha funzionato" instead of naming the team and the price.
 */
export class DomainError extends Error {
  readonly appError: AppError

  constructor(error: AppError) {
    super(error.message)
    this.name = 'DomainError'
    this.appError = error
  }
}

/** Throw a domain code out of a service: `raise('BELOW_MIN_BID', { n: 1 })`. */
export function raise<C extends ErrorCode>(code: C, ...args: ErrorParams<C>): never {
  throw new DomainError(buildError(code, ...args))
}

/** Input that failed its contract schema. Carries the zod report for the log. */
export function badInput(details: unknown): Result<never> {
  return { ok: false, error: { code: 'BAD_INPUT', message: errorMessages.BAD_INPUT(), details } }
}

/** Last line of defence: turns a thrown value into a Result instead of letting it cross IPC. */
export function toResult(e: unknown): Result<never> {
  // A deliberate refusal keeps its own code and message; only genuine surprises
  // become UNKNOWN. Lose this branch and every domain error goes mute.
  if (e instanceof DomainError) return { ok: false, error: e.appError }

  return {
    ok: false,
    error: {
      code: 'UNKNOWN',
      message: errorMessages.UNKNOWN(),
      details: e instanceof Error ? e.message : String(e),
    },
  }
}
