import { z } from 'zod'
import { CLASSIC_ROLES, REFUND_POLICIES, RELEASE_REASONS, sunkOf, type ClassicRole } from './domain'

/**
 * Lo snapshot del documento 1 §7, e la sua forma canonica.
 *
 * Qui vive **solo** la serializzazione, non l'impronta. La regola 3 del
 * `CLAUDE.md` dice che `shared` non dipende né da Node né dal DOM, e sha256 non
 * esiste senza uno dei due: `node:crypto` sta nel main, `crypto.subtle` nel
 * renderer ed è pure asincrono. Quindi la divisione è questa — questo file
 * produce la stringa, il servizio del main ci calcola sopra `sha256:` — e non è
 * una perdita: tutto ciò che può rompersi in silenzio sta da questa parte, dove
 * i test arrivano. Un hash è una funzione totale della stringa che gli dài.
 *
 * L'invariante 15: «`content_hash` si calcola su una serializzazione canonica:
 * chiavi ordinate, acquisti ordinati per `uuid`, numeri senza zeri decimali
 * superflui. Due snapshot con lo stesso contenuto devono produrre lo stesso hash
 * su macchine diverse.»
 */

/**
 * Le forme del file, come schemi e non come tipi scritti a mano.
 *
 * `contracts.ts` le importa da qui invece di riscriverle: sono la stessa cosa
 * che attraversa l'IPC e che finisce su disco, e la regola 3 del `CLAUDE.md`
 * vuole una definizione sola. La direzione è questa e non l'opposta perché il
 * formato del file esiste anche senza un'interfaccia — `formatVersion` lo
 * versiona per conto suo — mentre il canale che lo trasporta no.
 *
 * Gli slot sono riscritti qui e non presi da `contracts.ts`: importarli da lì
 * farebbe un ciclo, e soprattutto sono due cose diverse che oggi hanno la stessa
 * forma. Quelli del contratto descrivono una lega viva e cambiano quando cambia
 * l'app; questi descrivono un file già pubblicato, e cambiarli senza alzare
 * `formatVersion` renderebbe illeggibile ciò che è stato scritto ieri.
 */
const count = z.number().int().min(0)
const snapshotSlots = z.object({ P: count, D: count, C: count, A: count })

export const snapshotLeague = z.object({
  uuid: z.string(),
  name: z.string(),
  seasonId: z.string(),
  mode: z.enum(['classic', 'mantra']),
  auctionFormat: z.enum(['call', 'draft']),
  budget: z.number().int(),
  minBid: z.number().int(),
  defenseModifier: z.boolean(),
  slots: snapshotSlots,
})

export const snapshotTeam = z.object({
  uuid: z.string(),
  name: z.string(),
  manager: z.string().nullable(),
  orderIndex: z.number().int(),
})

/**
 * Il nome del giocatore è denormalizzato apposta, §7: «il file deve restare
 * leggibile da chi lo apre senza avere il listone, e reggere se il listone nel
 * frattempo è cambiato».
 */
export const snapshotPurchase = z.object({
  uuid: z.string(),
  teamUuid: z.string(),
  playerIdentityKey: z.string(),
  playerName: z.string(),
  playerTeam: z.string().nullable(),
  price: z.number().int(),
  slotRole: z.enum(CLASSIC_ROLES),
})

/**
 * Uno svincolo, come il file lo congela.
 *
 * Undici campi, e nessuno è deducibile a posteriori. `pricePaid` e `slotRole`
 * perché il listone di gennaio riscrive `player.role_classic` e le quotazioni, e
 * uno svincolo riletto a marzo direbbe che si è liberato uno slot diverso da
 * quello che si è liberato. `purchaseUuid` e `sequence` perché dicono **quale**
 * acquisto è stato annullato — sono contenuto, non un timbro: nominano una riga
 * che dal database è sparita, e senza di loro l'annullamento di uno svincolo non
 * potrebbe più essere l'inverso esatto dell'acquisto che ha cancellato.
 * `reason` perché è la conferma dell'utente, e `player.delisted_at` si muove coi
 * listoni successivi — si accende quando il giocatore esce, torna a `null` solo
 * se rientra — quindi non è la memoria di niente.
 *
 * Il nome del giocatore è denormalizzato come negli acquisti, e per lo stesso
 * motivo del §7: il file deve restare leggibile da chi lo apre senza avere il
 * listone.
 */
export const snapshotRelease = z.object({
  uuid: z.string(),
  teamUuid: z.string(),
  playerIdentityKey: z.string(),
  playerName: z.string(),
  playerTeam: z.string().nullable(),
  purchaseUuid: z.string(),
  sequence: z.number().int(),
  pricePaid: z.number().int(),
  refund: z.number().int(),
  slotRole: z.enum(CLASSIC_ROLES),
  reason: z.enum(RELEASE_REASONS),
})

/**
 * La finestra di riparazione: quattro campi più i suoi svincoli.
 *
 * **Nessun orario.** Nessuno dei venti campi che il file congelava prima è un
 * orario, e non è un caso: con `closedAt` qui dentro, due macchine che
 * registrano la stessa riparazione produrrebbero due `contentHash` diversi, e
 * cadrebbe l'unica proprietà per cui `contentHash` esiste. I timbri della
 * finestra vivono nella busta, dove `createdAt` vive già.
 *
 * **`baseVersion` invece sì**, e non è un'eccezione alla riga qui sopra: dice su
 * quale versione cristallizzata la riparazione si appoggia, non quando è
 * successa, ed è uguale su ogni macchina. C'è anche una ragione pratica, ed è
 * dirimente: `repair_window.base_version` è `NOT NULL`, quindi senza il campo
 * nel file chi importa non ha da dove prenderla.
 *
 * **`minBid` non è quello della lega.** `snapshotLeague.minBid` è il minimo
 * dell'asta di agosto, che l'invariante 16 congela; questo è il pavimento della
 * riparazione, che la lega sceglie a gennaio. Sono due numeri diversi con lo
 * stesso nome, e il file deve saperli dire tutti e due o due fotografie della
 * stessa annata con minimi diversi non sarebbero nemmeno rappresentabili.
 *
 * **La regola per chi scrive questa chiave**, e riguarda la finestra e non gli
 * svincoli: `repair` si omette quando non c'è **nessuna riga** in
 * `repair_window` per l'annata; con una finestra aperta e zero svincoli si
 * scrive `releases: []`. Sono tre contenuti diversi e tre impronte diverse —
 * nessuna finestra, finestra vuota, finestra con svincoli — e una finestra a
 * zero svincoli è uno stato legittimo che porta comunque `minBid` e le due
 * politiche. Chi la scrive è `buildContent` in `src/main/services/snapshot.ts`,
 * ed è l'unico posto dell'applicazione che la scriva.
 */
export const snapshotRepair = z.object({
  baseVersion: z.number().int(),
  minBid: z.number().int(),
  refundStillInSerieA: z.enum(REFUND_POLICIES),
  refundGoneFromSerieA: z.enum(REFUND_POLICIES),
  releases: z.array(snapshotRelease),
})

/**
 * Le quattro parti che l'impronta copre, e nient'altro.
 *
 * Il §7 ne elencava tre — «`contentHash` copre `league`, `teams` e `purchases`,
 * non i metadati di produzione. Così due istanze che hanno registrato la stessa
 * asta producono lo stesso hash anche se firmato da persone diverse» — e la
 * quarta, `repair`, non cambia la regola ma la estende: la riparazione di
 * gennaio è contenuto, perché chi ha svincolato chi e per quanto è *cosa è
 * successo*, non *chi lo ha scritto*. Il tipo rende vero il resto per
 * costruzione: chi calcola l'impronta non ha in mano i metadati e non può
 * infilarceli per sbaglio.
 *
 * `repair` è **facoltativa e non nullable**, e la differenza si vede solo
 * nell'impronta: una chiave assente sparisce dalla forma canonica, una chiave a
 * `null` ci entra e sposterebbe l'impronta di ogni annata senza riparazione,
 * cioè di tutte quelle già cristallizzate.
 */
export const snapshotContent = z.object({
  league: snapshotLeague,
  teams: z.array(snapshotTeam),
  purchases: z.array(snapshotPurchase),
  repair: snapshotRepair.optional(),
})

export const snapshotFile = snapshotContent.extend({
  format: z.literal('fanta-help/league-snapshot'),
  formatVersion: z.number().int().positive(),
  producedBy: z.object({
    instanceUuid: z.string(),
    label: z.string().nullable(),
    role: z.enum(['admin', 'participant']),
  }),
  snapshot: z.object({
    uuid: z.string(),
    version: z.number().int().positive(),
    createdAt: z.number().int(),
    contentHash: z.string(),
  }),
})

export type SnapshotLeague = z.infer<typeof snapshotLeague>
export type SnapshotTeam = z.infer<typeof snapshotTeam>
export type SnapshotPurchase = z.infer<typeof snapshotPurchase>
export type SnapshotRelease = z.infer<typeof snapshotRelease>
export type SnapshotRepair = z.infer<typeof snapshotRepair>
export type SnapshotContent = z.infer<typeof snapshotContent>
export type SnapshotFile = z.infer<typeof snapshotFile>

export const SNAPSHOT_FORMAT = 'fanta-help/league-snapshot'

/**
 * `formatVersion` **2**, e il salto è per un'**aggiunta**, che di regola non lo
 * meriterebbe.
 *
 * La regola di casa è quella del dataset, e il `CLAUDE.md` la scrive per esteso:
 * un campo aggiunto è additivo, il lettore lo tratta come opzionale e il numero
 * non si muove. La 1 diceva questo, ed era giusta.
 *
 * Qui si alza lo stesso perché la premessa non regge: `snapshotFile` è uno
 * `z.object` **non `.strict()`**, quindi un'applicazione della versione 1 che
 * aprisse un file di gennaio non fallirebbe. Butterebbe via `repair` in
 * silenzio, scriverebbe nel database la fotografia potata, e ci appiccicherebbe
 * accanto la `contentHash` copiata dal file — un'impronta che non descrive più
 * il suo contenuto, in un sistema che non la ricontrolla mai. Con la 2 quel file
 * muore su `SNAPSHOT_FORMAT_TOO_NEW`, che è l'unico messaggio dell'app che dice
 * «Aggiorna Fanta Help».
 *
 * Sale sui file prodotti **da qui in avanti**, e non tocca niente di ciò che è
 * già in archivio: il numero sta nella busta e non nel contenuto che si hascia,
 * quindi le fotografie di settembre restano versione 1 con la loro impronta. E i
 * file della 1 continuano a entrare: il controllo in `snapshot-io.ts` rifiuta
 * solo ciò che dichiara **più** di quanto questa app conosca.
 */
export const SNAPSHOT_FORMAT_VERSION = 2

type Json = string | number | boolean | null | readonly Json[] | { readonly [k: string]: Json }

/**
 * JSON deterministico: chiavi in ordine, nessuno spazio, niente `undefined`.
 *
 * Non `JSON.stringify` e basta. `stringify` conserva l'ordine di inserimento
 * delle chiavi, quindi lo stesso contenuto costruito da due funzioni diverse —
 * o dalla stessa funzione dopo un refactoring che sposta due righe — produce due
 * stringhe diverse e due impronte diverse. È esattamente il difetto che il
 * documento 6 §4 descrive come «si rompe in silenzio e te ne accorgi fra un
 * anno».
 *
 * I numeri passano da `JSON.stringify`, che in JavaScript è già la
 * rappresentazione più corta che rilegge allo stesso valore: `47.0` esce `47`,
 * cioè i «numeri senza zeri decimali superflui» dell'invariante 15. Quello che
 * `stringify` fa e qui non va bene è tacere: `NaN` e `Infinity` diventerebbero
 * `null`, e un prezzo diventato NaN da qualche parte a monte entrerebbe
 * nell'impronta come «nessun prezzo», identico a un prezzo mancante davvero.
 */
export function canonicalJson(value: Json): string {
  if (value === null) return 'null'
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`snapshot: numero non rappresentabile (${String(value)})`)
    }
    // Niente normalizzazione dello zero negativo: `JSON.stringify(-0)` è già
    // `0`. La versione con il ramo `value === 0 ? 0 : value` è passata dal giro
    // delle mutazioni senza che un test se ne accorgesse, perché non c'era
    // nessun numero che la potesse raggiungere.
    return JSON.stringify(value)
  }
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`

  const object = value as { readonly [k: string]: Json }
  const parts = Object.keys(object)
    .filter((key) => object[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`)
  return `{${parts.join(',')}}`
}

/**
 * La forma canonica del contenuto di uno snapshot.
 *
 * Oltre alle chiavi, **tre array vengono riordinati**. Gli acquisti per `uuid`,
 * come dice l'invariante 15: l'ordine in cui sono stati registrati è l'ordine di
 * una serata, e due persone che hanno registrato la stessa asta lo hanno
 * diverso. Le squadre per `uuid`, che l'invariante non nomina perché dà per
 * scontato ciò che vale per gli acquisti: senza, la stessa lega letta con un
 * `ORDER BY` diverso darebbe due impronte, e lo scopo dichiarato del §7 — «due
 * istanze che hanno registrato la stessa asta producono lo stesso hash» —
 * cadrebbe sul primo confronto. L'ordine vero delle squadre non si perde: sta
 * dentro ogni squadra, in `orderIndex`. E gli svincoli, per la stessa ragione
 * degli acquisti: un array lasciato nell'ordine del `select` reintroduce nella
 * quarta chiave la fragilità che le altre tre hanno risolto.
 *
 * Riordinare copie, non gli array che arrivano: `sort` muta, e il chiamante ci
 * scrive dentro il file che poi pubblica.
 *
 * **Le chiavi si ricostruiscono a mano, una per una**, e questa è la riga da
 * ricordare: un campo aggiunto al solo `snapshotContent` sarebbe invisibile
 * all'impronta, perché qui non ci arriva. Vale per la quarta chiave come per la
 * quinta che verrà.
 */
export function canonicalize(content: SnapshotContent): string {
  const byUuid = <T extends { uuid: string }>(items: readonly T[]): T[] =>
    [...items].sort((a, b) => (a.uuid < b.uuid ? -1 : a.uuid > b.uuid ? 1 : 0))

  return canonicalJson({
    league: content.league as unknown as Json,
    teams: byUuid(content.teams) as unknown as Json,
    purchases: byUuid(content.purchases) as unknown as Json,
    // Chiave **omessa** e non chiave a `null`: un'annata senza riparazione deve
    // dare la stringa di prima, carattere per carattere. La prova che lo regge è
    // la stringa d'oro che sta nel file di test da prima di questo campo.
    ...(content.repair === undefined
      ? {}
      : {
          repair: {
            ...content.repair,
            releases: byUuid(content.repair.releases),
          } as unknown as Json,
        }),
  })
}

/**
 * L'impronta, meno l'unica riga che `shared` non può scrivere.
 *
 * `digest` arriva da fuori perché sha256 vuole Node o il DOM e la regola 3 non
 * li ammette qui. Ma il *legame* fra impronta e forma canonica sì, e senza
 * questa funzione quel legame viveva in una riga sola del main che nessun test
 * attraversava: sostituendo `canonicalize` con `JSON.stringify` la suite restava
 * tutta verde e l'invariante 15 si rompeva in silenzio — cioè esattamente il
 * modo di fallire che il documento 6 §4 attribuisce a questo file.
 *
 * Con la cucitura, un test passa `(s) => s` come digest e legge cosa è stato
 * dato in pasto all'algoritmo.
 */
export function hashOf(content: SnapshotContent, digest: (canonical: string) => string): string {
  return `sha256:${digest(canonicalize(content))}`
}

/* ------------------------------------------------------------- resoconto */

/**
 * Quanto ha speso una squadra, per ruolo e in tutto.
 *
 * `left` sono i crediti rimasti in mano, e dalla riparazione sono
 * `budget − spent − sunk`: l'identità è `budget = spesi + bruciati + in mano`.
 * Il rimborso non compare in quella somma perché non è un addendo — è la parte
 * della spesa che si annulla — e `refunded` sta qui come dettaglio degli
 * svincoli, mai in fila con gli altri tre.
 *
 * Può essere negativo, perché la revisione lo permette — l'invariante 11 declassa
 * il tetto a avviso — e uno snapshot registra quello che è successo, non quello
 * che sarebbe dovuto succedere.
 *
 * `spent` e `players` contano i soli acquisti **vivi**: la riga di chi è stato
 * svincolato è stata cancellata dall'asta e nella fotografia non c'è. Il suo
 * prezzo non è perso — sta in `sunk` e, per intero, nella riga di svincolo.
 */
export type TeamReport = {
  uuid: string
  name: string
  /** Chi la gioca. Il resoconto la nomina accanto al nome della squadra. */
  manager: string | null
  orderIndex: number
  players: number
  spent: number
  /** Quanti ne ha svincolati nella riparazione. Zero per un'annata che non ne ha avuta una. */
  released: number
  /** I crediti tornati indietro. */
  refunded: number
  /** I crediti bruciati: `price_paid − refund`, sommato. */
  sunk: number
  left: number
  /**
   * `sunk` è separato da `spent` di proposito: così P+D+C+A di `spent` continua a
   * sommare `spent`, e la scomposizione per reparto non litiga col totale. Chi
   * vuole «quanti crediti sono usciti da questo reparto» somma le due colonne.
   */
  byRole: Readonly<Record<ClassicRole, { spent: number; players: number; sunk: number }>>
}

/**
 * «Sotto: rose finali complete di prezzi, spesa per reparto per squadra, e i
 * numeri che alla fine si guardano sempre. Giocatore più pagato, chi ha speso di
 * più per l'attacco, chi ha chiuso con più crediti in mano.» Documento 2 §4.11.
 */
export type SnapshotReport = {
  teams: readonly TeamReport[]
  topPurchase: SnapshotPurchase | null
  topAttack: TeamReport | null
  richest: TeamReport | null
  /**
   * Chi ha recuperato più crediti svincolando, e `null` senza una riparazione.
   *
   * La quarta statistica del §4.11, e l'unica delle quattro che non esiste su
   * ogni resoconto: un'annata senza finestra non ha svincoli, quindi la domanda
   * non ha una risposta e «Real Fanta 0» ne sarebbe una finta — lo stesso
   * argomento con cui `topAttack` tace quando nessuno ha comprato un attaccante.
   */
  topRefunded: TeamReport | null
}

const ROLES: readonly ClassicRole[] = ['P', 'D', 'C', 'A']

/**
 * I numeri del resoconto, da uno snapshot e da niente altro.
 *
 * Puro, quindi si esercita sotto Vitest: il resoconto è la schermata che nessuno
 * guarderà mai due volte con gli stessi occhi — la si legge la sera della
 * chiusura, e un totale sbagliato lì dentro non ha nessun altro modo di venire
 * fuori.
 *
 * I pareggi si sciolgono in modo deterministico e non «il primo che capita»:
 * due squadre con gli stessi crediti in mano, o due acquisti allo stesso prezzo,
 * esistono davvero — anzi, a fine asta i crediti rimasti sono quasi sempre zero
 * per tutti. Senza una regola, la stessa lega letta due volte nominerebbe due
 * vincitori diversi. Fra le squadre la regola è l'ordine della lega, fra gli
 * acquisti l'`uuid`, che è l'unica cosa stabile che un acquisto abbia.
 */
export function snapshotReport(content: SnapshotContent): SnapshotReport {
  const byUuid = new Map<string, TeamReport>()
  for (const team of content.teams) {
    byUuid.set(team.uuid, {
      uuid: team.uuid,
      name: team.name,
      manager: team.manager,
      orderIndex: team.orderIndex,
      players: 0,
      spent: 0,
      released: 0,
      refunded: 0,
      sunk: 0,
      left: content.league.budget,
      byRole: Object.fromEntries(
        ROLES.map((r) => [r, { spent: 0, players: 0, sunk: 0 }]),
      ) as TeamReport['byRole'],
    })
  }

  for (const bought of content.purchases) {
    const team = byUuid.get(bought.teamUuid)
    // Un acquisto che nomina una squadra che non c'è non esiste: la chiave
    // esterna lo impedisce nel database, e uno snapshot letto da un file di
    // domani potrebbe non avere quella garanzia. Si scarta invece di sommarlo
    // a nessuno, che è come `undefined` entrerebbe in un totale.
    if (!team) continue
    team.players += 1
    team.spent += bought.price
    team.left -= bought.price
    const role = team.byRole[bought.slotRole]
    role.spent += bought.price
    role.players += 1
  }

  /**
   * La seconda rata, e l'unica sottrazione scritta a mano di questo file resta
   * quella: `left` parte dal budget e si scala un pezzo per volta, un acquisto o
   * uno svincolo. `creditsOf` non compare qui e non è una dimenticanza — quella
   * funzione vuole i due totali già fatti, e qui i totali si stanno costruendo.
   * `sunkOf` invece sì, perché è la stessa riga che il servizio ha scritto nel
   * database, e due sottrazioni scritte a mano avrebbero due modi di invertirsi.
   *
   * La chiave `repair` è omessa per un'annata senza finestra e presente con
   * `releases: []` per una finestra che non ha prodotto svincoli: sono due casi
   * diversi per l'impronta — l'invariante 33 — e lo stesso caso per questo conto.
   */
  for (const gone of content.repair?.releases ?? []) {
    const team = byUuid.get(gone.teamUuid)
    // Come per l'acquisto orfano: si scarta invece di sommarlo a nessuno.
    if (!team) continue
    const sunk = sunkOf(gone.pricePaid, gone.refund)
    team.released += 1
    team.refunded += gone.refund
    team.sunk += sunk
    team.left -= sunk
    team.byRole[gone.slotRole].sunk += sunk
  }

  const teams = [...byUuid.values()].sort((a, b) => a.orderIndex - b.orderIndex)

  /** A parità, il più vecchio: l'ordine di registrazione è l'ordine dell'asta. */
  const topPurchase =
    [...content.purchases].sort(
      (a, b) => b.price - a.price || (a.uuid < b.uuid ? -1 : a.uuid > b.uuid ? 1 : 0),
    )[0] ?? null

  /**
   * A parità, quella che viene prima nell'ordine della lega — e senza doverlo
   * dire: `teams` è già in quell'ordine, e `sort` in JavaScript è stabile per
   * specifica, quindi due squadre pari restano come stavano. Lo spareggio
   * esplicito `|| a.orderIndex - b.orderIndex` c'era, ed è passato dal giro
   * delle mutazioni senza che un test se ne accorgesse: era una riga che non
   * poteva cambiare nessun risultato.
   */
  const best = (pick: (t: TeamReport) => number): TeamReport | null =>
    [...teams].sort((a, b) => pick(b) - pick(a))[0] ?? null

  const topAttack = best((t) => t.byRole.A.spent)
  const topRefunded = best((t) => t.refunded)
  return {
    teams,
    topPurchase,
    // Nessuno ha comprato un attaccante: la domanda non ha una risposta, e
    // «Real Fanta, 0 crediti» ne sarebbe una finta.
    topAttack: topAttack && topAttack.byRole.A.spent > 0 ? topAttack : null,
    richest: best((t) => t.left),
    // A zero è null, e i due modi di arrivarci si equivalgono: nessuna finestra,
    // oppure una finestra in cui nessuno ha svincolato — che il §6 gesto 7
    // dichiara legittima. In tutti e due i casi non c'è nessuno da nominare, e
    // sono i due casi che le due prove qui accanto tengono distinti.
    topRefunded: topRefunded && topRefunded.refunded > 0 ? topRefunded : null,
  }
}
