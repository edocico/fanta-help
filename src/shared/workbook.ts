import { CLASSIC_ROLES, ROLE_LABELS, sunkOf, type ReleaseReason } from './domain'
import type { CellValue } from './sheet'
import { snapshotReport, type SnapshotFile } from './snapshot'

/**
 * Il foglio del documento 2 §4.11: «un foglio leggibile con una scheda per
 * squadra e una riepilogativa».
 *
 * Qui c'è tutto ciò che **decide** qualcosa — quali colonne, in che ordine, come
 * si chiamano i fogli — e niente di exceljs. È la stessa divisione che il
 * lettore XLSX dichiara dalla sua parte: «l'adattatore non ha giudizio». Il
 * guadagno è che il contenuto del file che finisce nelle mani degli amici si
 * prova sotto Vitest, senza aprire una cartella di lavoro.
 *
 * «Il XLSX è per gli amici, il JSON è per l'app»: da cui i nomi per esteso, i
 * prezzi come numeri e non come testo, e nessuna colonna che serva soltanto a
 * un programma.
 */

export type WorkbookSheet = { name: string; rows: CellValue[][] }

/** Excel non accetta questi caratteri in un nome di foglio, e non lo spiega. */
const FORBIDDEN = /[:\\/?*[\]]/g

/** Il limite di Excel. Un nome più lungo non viene troncato: il file non si apre. */
const MAX_NAME = 31

/**
 * Il nome di un foglio a partire dal nome di una squadra.
 *
 * Tre cose che una squadra può fare e un foglio no: contenere `/` — «Real/Fanta»
 * è un nome plausibile e rompe il file senza spiegare perché — superare i 31
 * caratteri, e ripetersi. L'ultima non è teorica: i nomi delle squadre sono
 * unici dentro una lega (`UNIQUE (league_id, name)`), ma due nomi lunghi che
 * differiscono dopo il trentunesimo carattere diventano lo stesso foglio, e due
 * fogli omonimi sono un file che Excel rifiuta di aprire.
 *
 * `taken` sono i nomi già usati, confrontati senza distinguere le maiuscole
 * perché è così che Excel li considera uguali.
 */
export function sheetName(raw: string, taken: readonly string[]): string {
  const cleaned = raw.replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '')
  const base = (cleaned === '' ? 'Squadra' : cleaned).slice(0, MAX_NAME)

  const used = new Set(taken.map((t) => t.toLowerCase()))
  if (!used.has(base.toLowerCase())) return base

  // «Nome (2)», e il nome si accorcia quanto basta a far stare il suffisso.
  for (let n = 2; n < 1000; n++) {
    const suffix = ` (${n})`
    const candidate = base.slice(0, MAX_NAME - suffix.length).trimEnd() + suffix
    if (!used.has(candidate.toLowerCase())) return candidate
  }
  return base.slice(0, MAX_NAME - 8) + ` (${taken.length + 1})`
}

/**
 * Le due parole della ragione congelata, spec della fase 10 §10.
 *
 * `still_in_serie_a` è «svincolato» e non «resta in Serie A»: nel foglio la
 * colonna si chiama «motivo» e le due voci devono essere due motivi, non due
 * stati. A schermo il commutatore dice le altre due parole perché lì la domanda
 * è opposta — si sta scegliendo, non leggendo.
 *
 * Sta qui e non in `domain.ts` perché è l'unico posto che le stampa; il giorno
 * che la schermata degli svincoli ne vuole una tabella condivisa, questo mucchio
 * la consuma invece di raddoppiarla.
 */
const REASON_LABEL: Readonly<Record<ReleaseReason, string>> = {
  still_in_serie_a: 'svincolato',
  gone_from_serie_a: 'non è più in Serie A',
}

/**
 * I fogli del file, riepilogo per primo.
 *
 * Il riepilogo prima delle schede perché è quello che si guarda per primo, e
 * perché una cartella di lavoro si apre sul primo foglio: chi riceve il file
 * vede il quadro e poi decide quale rosa aprire.
 */
export function workbookSheets(file: SnapshotFile): WorkbookSheet[] {
  const report = snapshotReport(file)
  const byTeam = new Map<string, SnapshotFile['purchases']>()
  for (const bought of file.purchases) {
    byTeam.set(bought.teamUuid, [...(byTeam.get(bought.teamUuid) ?? []), bought])
  }

  /**
   * La riparazione decide **una** cosa sola, e da lì scendono tutte e tre le
   * differenze: la colonna «bruciati» nel riepilogo, la riga «bruciati» in ogni
   * scheda, e il foglio degli svincoli.
   *
   * Sulla **finestra** e non sugli svincoli, come la quarta chiave
   * dell'impronta: una riparazione in cui nessuno ha svincolato è un caso che il
   * §6 gesto 7 benedice, e un file di settembre e una finestra vuota non devono
   * dare lo stesso foglio. Senza `repair` il file esce **identico a prima**,
   * colonna per colonna.
   */
  const repaired = file.repair !== undefined

  /**
   * `allenatore` e non `giocatore`: è come si chiama quel campo nell'app, e
   * accanto c'è `giocatori`, che sono i calciatori. Le due colonne erano il
   * singolare e il plurale della stessa parola con due significati diversi, e
   * nelle schede delle squadre `giocatore` torna a essere il calciatore — la
   * stessa parola per due cose in due fogli della stessa cartella.
   *
   * `spesa` davanti ai reparti per la stessa ragione: le quattro colonne finali
   * sono crediti, ma chi legge da sinistra ha appena incontrato un conteggio
   * («giocatori») e arriva a «portieri 32» già in modalità «conta». Nel
   * resoconto quel contesto lo dà l'ambra, qui non c'è.
   *
   * `bruciati` fra `spesa` e `in mano` perché quei tre numeri **sommano al
   * budget**: `budget = spesi + bruciati + in mano`. Senza la colonna di mezzo
   * le due che restano non chiudono più, e chi riceve il file cerca l'errore
   * dove non c'è. I crediti recuperati non stanno in fila con loro: non sono un
   * addendo, sono la parte della spesa che si è annullata, e vivono nel foglio
   * degli svincoli.
   */
  const summary: CellValue[][] = [
    [
      'squadra',
      'allenatore',
      'giocatori',
      'spesa',
      ...(repaired ? ['bruciati'] : []),
      'in mano',
      ...CLASSIC_ROLES.map((r) => `spesa ${ROLE_LABELS[r]}`),
    ],
    ...report.teams.map((team) => [
      team.name,
      team.manager,
      team.players,
      team.spent,
      ...(repaired ? [team.sunk] : []),
      team.left,
      ...CLASSIC_ROLES.map((r) => team.byRole[r].spent),
    ]),
  ]

  const sheets: WorkbookSheet[] = [{ name: 'Riepilogo', rows: summary }]

  if (file.repair !== undefined) {
    /**
     * Il foglio che attraversa le squadre, subito dopo il riepilogo.
     *
     * Prima delle schede, e non in coda: è l'unico altro foglio che risponde a
     * una domanda di tutta la lega, e chi apre il file legge dall'alto. Il
     * guadagno secondario è che «Svincoli» finisce fra i nomi già presi prima
     * che le squadre chiedano il loro, quindi una squadra chiamata davvero
     * Svincoli prende «Svincoli (2)» senza nessun ramo in più.
     *
     * Con zero svincoli resta l'intestazione da sola, ed è la risposta giusta:
     * «c'è stata una riparazione e nessuno ha liberato nessuno» è un fatto, e un
     * foglio assente lo confonderebbe con «non c'è stata nessuna riparazione».
     */
    const order = new Map(report.teams.map((t, i) => [t.uuid, i]))
    const nameOf = new Map(report.teams.map((t) => [t.uuid, t.name]))

    /**
     * Per squadra, poi per reparto, poi per prezzo: lo stesso ordine delle
     * schede. L'ordine in cui gli svincoli sono stati registrati è l'ordine di
     * una serata e nel foglio non dice più niente a nessuno.
     */
    const released = [...file.repair.releases].sort(
      (a, b) =>
        (order.get(a.teamUuid) ?? 0) - (order.get(b.teamUuid) ?? 0) ||
        CLASSIC_ROLES.indexOf(a.slotRole) - CLASSIC_ROLES.indexOf(b.slotRole) ||
        b.pricePaid - a.pricePaid ||
        (a.playerName < b.playerName ? -1 : a.playerName > b.playerName ? 1 : 0),
    )

    sheets.push({
      name: 'Svincoli',
      rows: [
        ['squadra', 'ruolo', 'giocatore', 'club', 'prezzo pagato', 'recuperati', 'bruciati', 'motivo'],
        ...released.map((r) => [
          // Il nome, e l'uuid come ripiego: uno svincolo che nomina una squadra
          // che il file non elenca non esiste — `incoherent` lo rifiuta — ma un
          // file di domani potrebbe non avere quella garanzia, e una cella con
          // dentro `undefined` è peggio di una con dentro un uuid.
          nameOf.get(r.teamUuid) ?? r.teamUuid,
          r.slotRole,
          r.playerName,
          r.playerTeam,
          r.pricePaid,
          r.refund,
          // La sottrazione non si riscrive qui: `sunkOf` è la sua unica
          // implementazione, ed è la stessa che il servizio ha usato per
          // scrivere la riga.
          sunkOf(r.pricePaid, r.refund),
          REASON_LABEL[r.reason],
        ]),
      ],
    })
  }

  for (const team of report.teams) {
    const bought = byTeam.get(team.uuid) ?? []
    /**
     * Per ruolo e poi per prezzo, non nell'ordine in cui sono stati comprati.
     *
     * Una rosa si legge per reparto: l'ordine dell'asta è l'ordine della serata
     * e nel foglio non dice più niente a nessuno. `CLASSIC_ROLES` dà l'ordine
     * P, D, C, A, che è quello di ogni altra tabella dell'app.
     */
    const rows = [...bought].sort(
      (a, b) =>
        CLASSIC_ROLES.indexOf(a.slotRole) - CLASSIC_ROLES.indexOf(b.slotRole) ||
        b.price - a.price ||
        (a.playerName < b.playerName ? -1 : a.playerName > b.playerName ? 1 : 0),
    )

    sheets.push({
      name: sheetName(
        team.name,
        sheets.map((s) => s.name),
      ),
      rows: [
        ['ruolo', 'giocatore', 'club', 'prezzo'],
        ...rows.map((p) => [p.slotRole, p.playerName, p.playerTeam, p.price]),
        // La riga dei totali, staccata da una vuota: sommata a mano da chi apre
        // il file sarebbe la prima cosa che qualcuno sbaglia. E con una
        // riparazione sono tre e non due, per la stessa aritmetica del
        // riepilogo: totale, bruciati, in mano.
        [],
        ['totale', null, null, team.spent],
        ...(repaired ? [['bruciati', null, null, team.sunk]] : []),
        ['in mano', null, null, team.left],
      ],
    })
  }

  return sheets
}
