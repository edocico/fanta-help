import { describe, expect, it } from 'vitest'
import {
  canonicalize,
  canonicalJson,
  hashOf,
  snapshotFile,
  snapshotReport,
  SNAPSHOT_FORMAT,
  SNAPSHOT_FORMAT_VERSION,
  type SnapshotContent,
  type SnapshotFile,
  type SnapshotRelease,
  type SnapshotRepair,
} from './snapshot'

/**
 * I quattro casi del documento 6 §4, che li assegna a questo file per nome.
 *
 * «La serializzazione canonica, che se si rompe si rompe in silenzio e te ne
 * accorgi fra un anno»: è l'unica cosa qui dentro che non ha un modo di
 * fallire rumorosamente, perché due impronte diverse per lo stesso contenuto
 * non rompono niente finché qualcuno non prova a confrontarle — cioè l'anno
 * prossimo, quando arriveranno le versioni degli altri partecipanti.
 *
 * I test guardano la **stringa canonica** e non l'impronta. L'impronta si
 * calcola nel main, perché sha256 vuole `node:crypto` e `shared` non dipende da
 * Node — regola 3 — ed è `sha256(canonicalize(x))`, una funzione totale della
 * stringa: due stringhe uguali non hanno nessun modo di dare due impronte
 * diverse. Il caso opposto, due stringhe diverse con la stessa impronta, è una
 * collisione di sha256 e non un difetto di questo file.
 */

const league: SnapshotContent['league'] = {
  uuid: '1d47',
  name: 'Lega degli Amici',
  seasonId: '2026-27',
  mode: 'classic',
  auctionFormat: 'call',
  budget: 500,
  minBid: 1,
  defenseModifier: false,
  slots: { P: 3, D: 8, C: 8, A: 6 },
}

const teams: SnapshotContent['teams'] = [
  { uuid: 'aa01', name: 'Real Fanta', manager: 'Edoardo', orderIndex: 0 },
  { uuid: 'bb02', name: 'Bomber Team', manager: null, orderIndex: 1 },
]

const purchases: SnapshotContent['purchases'] = [
  {
    uuid: 'cc19',
    teamUuid: 'aa01',
    playerIdentityKey: 'fc-2170',
    playerName: 'Martinez L.',
    playerTeam: 'Inter',
    price: 47,
    slotRole: 'A',
  },
  {
    uuid: 'dd20',
    teamUuid: 'bb02',
    playerIdentityKey: 'fc-2431',
    playerName: 'Dimarco',
    playerTeam: 'Inter',
    price: 31,
    slotRole: 'D',
  },
]

const content: SnapshotContent = { league, teams, purchases }

/* ----------------------------------------- la finestra di riparazione, §9 */

/**
 * Una finestra e i suoi due svincoli, con i numeri scelti perché uno scambio si
 * veda.
 *
 * Il `CLAUDE.md` lo chiede per nome — «due campi di un fissato con lo stesso
 * valore»: uno scambio fra due campi che valgono uguale è invisibile per
 * costruzione, e qui i campi scambiabili sono parecchi. Quindi `baseVersion` è 4
 * e non 1, `minBid` è 12 e non 1 come quello della lega — sono due minimi
 * diversi apposta, e confonderli è precisamente l'errore che questa fase vieta —
 * le sequenze sono 9 e 17, e i prezzi 28 e 45 non compaiono altrove nel file.
 *
 * Le due politiche valgono **diverso** per la stessa ragione: con `half` e `half`
 * uno scambio fra `refundStillInSerieA` e `refundGoneFromSerieA` non cambierebbe
 * una virgola della stringa.
 *
 * Resta una sola uguaglianza, ed è voluta: sulla riga di Politano `refund` e
 * `pricePaid` valgono tutti e due 28, perché la politica `all` rimborsa per
 * definizione l'intero. Uno scambio fra quei due campi **su quella riga** questa
 * prova non lo vede; lo vede sulla riga di Zaccagni, dove 45 e 23 sono la metà
 * arrotondata al più vicino.
 *
 * Gli svincoli sono scritti **al rovescio** rispetto all'ordine di `uuid`:
 * `f2a8` prima di `e9c4`. Con l'array già ordinato, riordinarlo sul posto non lo
 * cambia e la mutazione che toglie la copia sopravvive — è lo stesso motivo per
 * cui il fissato degli acquisti, più in alto, viene rovesciato a mano.
 */
const releases: SnapshotRelease[] = [
  {
    uuid: 'f2a8',
    teamUuid: 'bb02',
    playerIdentityKey: 'fc-4176',
    playerName: 'Politano',
    playerTeam: 'Napoli',
    purchaseUuid: 'dd55',
    sequence: 9,
    pricePaid: 28,
    refund: 28,
    slotRole: 'A',
    reason: 'gone_from_serie_a',
  },
  {
    uuid: 'e9c4',
    teamUuid: 'aa01',
    playerIdentityKey: 'fc-2792',
    playerName: 'Zaccagni',
    playerTeam: 'Lazio',
    purchaseUuid: 'cc44',
    sequence: 17,
    pricePaid: 45,
    refund: 23,
    slotRole: 'C',
    reason: 'still_in_serie_a',
  },
]

const finestraVuota: SnapshotRepair = {
  baseVersion: 4,
  minBid: 12,
  refundStillInSerieA: 'half',
  refundGoneFromSerieA: 'all',
  releases: [],
}

const conFinestraVuota: SnapshotContent = { ...content, repair: finestraVuota }
const conSvincoli: SnapshotContent = { ...content, repair: { ...finestraVuota, releases } }

describe('la serializzazione canonica dello snapshot, documento 1 §7', () => {
  it('mette le chiavi in ordine, a ogni livello', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}')
  })

  /** La prima riga del documento 6 §4. */
  it('stesso contenuto con le chiavi in ordine diverso, stessa stringa', () => {
    const altro: SnapshotContent = {
      purchases: content.purchases,
      league: {
        slots: { A: 6, C: 8, D: 8, P: 3 },
        minBid: 1,
        budget: 500,
        defenseModifier: false,
        auctionFormat: 'call',
        mode: 'classic',
        seasonId: '2026-27',
        name: 'Lega degli Amici',
        uuid: '1d47',
      },
      teams: content.teams,
    }
    expect(canonicalize(altro)).toBe(canonicalize(content))
  })

  /** La seconda: l'ordine di una serata non è un contenuto. */
  it('stessi acquisti in ordine diverso nell’array, stessa stringa', () => {
    expect(canonicalize({ ...content, purchases: [...purchases].reverse() })).toBe(
      canonicalize(content),
    )
  })

  /**
   * E le squadre, che l'invariante 15 non nomina.
   *
   * Senza il riordino, la stessa lega letta con un `ORDER BY` diverso darebbe
   * due impronte. `orderIndex` resta dentro ogni squadra, quindi l'ordine vero
   * non si perde: cambia solo l'ordine dell'array, che non è un dato.
   */
  it('e le squadre in ordine diverso, pure', () => {
    expect(canonicalize({ ...content, teams: [...teams].reverse() })).toBe(canonicalize(content))
  })

  /** La terza. Un credito, che è il passo più piccolo che esista qui. */
  it('un prezzo cambiato di un credito, stringa diversa', () => {
    const caro = purchases.map((p) => (p.uuid === 'cc19' ? { ...p, price: 48 } : p))
    expect(canonicalize({ ...content, purchases: caro })).not.toBe(canonicalize(content))
  })

  /**
   * La quarta: «metadati di produzione diversi, contenuto identico → stesso
   * hash». Il tipo lo rende vero per costruzione — `canonicalize` prende un
   * `SnapshotContent`, che i metadati non li ha — e il test lo esercita
   * comunque, partendo dal file intero come lo si scrive su disco.
   */
  it('firmato da due persone diverse, stessa stringa', () => {
    const file = (instanceUuid: string, label: string): SnapshotFile => ({
      format: SNAPSHOT_FORMAT,
      formatVersion: SNAPSHOT_FORMAT_VERSION,
      producedBy: { instanceUuid, label, role: 'admin' },
      snapshot: { uuid: '4b81', version: 1, createdAt: 1725100000, contentHash: 'sha256:non-letto' },
      ...content,
    })
    const mio = file('9f2c', 'PC di Edoardo')
    const suo = file('7a10', 'Portatile di Marco')
    expect(canonicalize(suo)).toBe(canonicalize(mio))
  })

  /**
   * Due versioni della stessa lega hanno lo stesso contenuto solo se il
   * contenuto è lo stesso: `version` e `createdAt` stanno nei metadati, non qui.
   * Cristallizzare due volte senza toccare niente deve dare la stessa impronta,
   * ed è il modo in cui il resoconto può dire «non è cambiato niente».
   */
  it('la stessa lega cristallizzata due volte dà la stessa stringa', () => {
    expect(canonicalize({ ...content })).toBe(canonicalize(content))
  })

  /**
   * `JSON.stringify` trasforma `NaN` e `Infinity` in `null` senza dire niente, e
   * un prezzo diventato NaN a monte entrerebbe nell'impronta come «prezzo
   * assente» — indistinguibile da un prezzo che manca davvero, e per sempre,
   * perché uno snapshot non si riscrive.
   */
  it('si rifiuta di serializzare un numero che non è un numero', () => {
    expect(() => canonicalJson({ price: Number.NaN })).toThrow()
    expect(() => canonicalJson({ price: Number.POSITIVE_INFINITY })).toThrow()
  })

  it('lo zero negativo è zero', () => {
    expect(canonicalJson({ n: -0 })).toBe(canonicalJson({ n: 0 }))
  })

  /** `undefined` non è JSON: una chiave che non c'è e una vuota sono la stessa. */
  it('una chiave indefinita non entra nella stringa', () => {
    expect(canonicalJson({ a: 1, b: undefined as never })).toBe('{"a":1}')
  })

  /**
   * La forma esatta, scritta per intero.
   *
   * Tutti i test qui sopra confrontano due stringhe fra loro, e a un confronto
   * del genere va bene **qualunque** ordine purché sia sempre lo stesso:
   * invertire il verso dell'ordinamento per `uuid` li lascia tutti verdi, e la
   * mutazione che lo fa è sopravvissuta. Non è una riga inutile — è che nessun
   * test diceva quale sia la forma, e la forma è il contratto: il §7 la
   * descrive perché un domani un'altra implementazione dovrà produrre la stessa
   * impronta sugli stessi dati, e a quel punto «deterministico» non basta più.
   *
   * Se questa riga cambia, o è un errore o è un `formatVersion` nuovo.
   */
  it('ha esattamente questa forma', () => {
    expect(canonicalize(content)).toBe(
      '{"league":{"auctionFormat":"call","budget":500,"defenseModifier":false,"minBid":1,' +
        '"mode":"classic","name":"Lega degli Amici","seasonId":"2026-27",' +
        '"slots":{"A":6,"C":8,"D":8,"P":3},"uuid":"1d47"},' +
        '"purchases":[{"playerIdentityKey":"fc-2170","playerName":"Martinez L.",' +
        '"playerTeam":"Inter","price":47,"slotRole":"A","teamUuid":"aa01","uuid":"cc19"},' +
        '{"playerIdentityKey":"fc-2431","playerName":"Dimarco","playerTeam":"Inter",' +
        '"price":31,"slotRole":"D","teamUuid":"bb02","uuid":"dd20"}],' +
        '"teams":[{"manager":"Edoardo","name":"Real Fanta","orderIndex":0,"uuid":"aa01"},' +
        '{"manager":null,"name":"Bomber Team","orderIndex":1,"uuid":"bb02"}]}',
    )
  })

  /**
   * `sort` muta, e il chiamante ci scrive dentro il file che poi pubblica.
   *
   * Il fissato è **all'incontrario apposta**. Con gli acquisti già in ordine di
   * `uuid` — come sono scritti in cima a questo file — riordinarli sul posto non
   * li cambia, il test passa comunque, e la mutazione che toglie la copia
   * sopravvive: la guardia non è mai stata messa alla prova. È il quarto modo in
   * cui il `CLAUDE.md` dice che questa prova mente, «il caso che dài alla
   * guardia può non esistere nei dati».
   */
  it('non riordina gli array che gli passi', () => {
    const alrovescio = [...purchases].reverse()
    const comeErano = [...alrovescio]
    canonicalize({ ...content, purchases: alrovescio })
    expect(alrovescio).toEqual(comeErano)
  })
})


describe('la quarta chiave, la riparazione di gennaio', () => {
  /**
   * La proprietà in due metà, e la seconda è quella che si dimentica.
   *
   * «L'impronta di uno snapshot copre anche gli svincoli, e un'annata senza
   * finestra produce l'impronta di prima **byte per byte**.» La prima metà la
   * provano le due stringhe d'oro qui sotto; la seconda la prova la stringa
   * d'oro che sta **già** nel file, dentro il test `ha esattamente questa
   * forma`, e che questo blocco non riscrive. Un test d'oro riscritto è il modo
   * esatto in cui la proprietà che doveva difendere si perde: la nuova stringa
   * combacia sempre con sé stessa.
   */

  /**
   * Tre contenuti, tre impronte. Il caso di mezzo è quello che una prova a due
   * casi non vede: una finestra aperta con zero svincoli è uno stato legittimo —
   * il gesto che chiude gli svincoli lo benedice — e porta `minBid` e le due
   * politiche, che nel file non stanno da nessun'altra parte. Senza questa
   * prova, «omesso» e «vuoto» potrebbero collassare sulla stessa stringa e
   * nessuno se ne accorgerebbe fino al primo confronto fra due macchine.
   */
  it('nessuna finestra, finestra vuota e finestra con svincoli sono tre stringhe diverse', () => {
    const tre = [canonicalize(content), canonicalize(conFinestraVuota), canonicalize(conSvincoli)]
    expect(new Set(tre).size).toBe(3)
  })

  /**
   * `repair: undefined` e la chiave assente sono la stessa cosa, e devono
   * restare la stessa stringa: un chiamante può benissimo costruire l'oggetto
   * con la chiave a `undefined` invece di ometterla, ed è un dettaglio di
   * scrittura, non un contenuto diverso.
   */
  it('una chiave repair indefinita dà la stringa di un’annata senza riparazione', () => {
    expect(canonicalize({ ...content, repair: undefined })).toBe(canonicalize(content))
  })

  /**
   * La forma esatta di una finestra a zero svincoli, scritta per intero.
   *
   * Stessa ragione della stringa d'oro che c'era già — un'uguaglianza fra due
   * uscite della stessa funzione prova che è deterministica, non *quale* forma
   * produce, e la forma è il contratto. Qui in più fissa due cose che nessun
   * confronto potrebbe fissare: che la quarta chiave si chiama `repair` e sta
   * fra `purchases` e `teams` (le chiavi vanno in ordine alfabetico, quindi la
   * sua posizione è una conseguenza del nome), e che `releases` esiste come
   * array vuoto invece di sparire.
   *
   * Se questa riga cambia, o è un errore o è un `formatVersion` nuovo.
   */
  it('una finestra a zero svincoli ha esattamente questa forma', () => {
    expect(canonicalize(conFinestraVuota)).toBe(
      '{"league":{"auctionFormat":"call","budget":500,"defenseModifier":false,"minBid":1,' +
        '"mode":"classic","name":"Lega degli Amici","seasonId":"2026-27",' +
        '"slots":{"A":6,"C":8,"D":8,"P":3},"uuid":"1d47"},' +
        '"purchases":[{"playerIdentityKey":"fc-2170","playerName":"Martinez L.",' +
        '"playerTeam":"Inter","price":47,"slotRole":"A","teamUuid":"aa01","uuid":"cc19"},' +
        '{"playerIdentityKey":"fc-2431","playerName":"Dimarco","playerTeam":"Inter",' +
        '"price":31,"slotRole":"D","teamUuid":"bb02","uuid":"dd20"}],' +
        '"repair":{"baseVersion":4,"minBid":12,"refundGoneFromSerieA":"all",' +
        '"refundStillInSerieA":"half","releases":[]},' +
        '"teams":[{"manager":"Edoardo","name":"Real Fanta","orderIndex":0,"uuid":"aa01"},' +
        '{"manager":null,"name":"Bomber Team","orderIndex":1,"uuid":"bb02"}]}',
    )
  })

  /**
   * E la forma esatta con gli svincoli dentro, che fissa l'ordine delle undici
   * chiavi di uno svincolo e il fatto che l'array è ordinato per `uuid` — nel
   * fissato è scritto al contrario, quindi `e9c4` che compare prima di `f2a8` è
   * un riordino avvenuto e non un array copiato così com'era.
   */
  it('una finestra con svincoli ha esattamente questa forma', () => {
    expect(canonicalize(conSvincoli)).toBe(
      '{"league":{"auctionFormat":"call","budget":500,"defenseModifier":false,"minBid":1,' +
        '"mode":"classic","name":"Lega degli Amici","seasonId":"2026-27",' +
        '"slots":{"A":6,"C":8,"D":8,"P":3},"uuid":"1d47"},' +
        '"purchases":[{"playerIdentityKey":"fc-2170","playerName":"Martinez L.",' +
        '"playerTeam":"Inter","price":47,"slotRole":"A","teamUuid":"aa01","uuid":"cc19"},' +
        '{"playerIdentityKey":"fc-2431","playerName":"Dimarco","playerTeam":"Inter",' +
        '"price":31,"slotRole":"D","teamUuid":"bb02","uuid":"dd20"}],' +
        '"repair":{"baseVersion":4,"minBid":12,"refundGoneFromSerieA":"all",' +
        '"refundStillInSerieA":"half","releases":[' +
        '{"playerIdentityKey":"fc-2792","playerName":"Zaccagni","playerTeam":"Lazio",' +
        '"pricePaid":45,"purchaseUuid":"cc44","reason":"still_in_serie_a","refund":23,' +
        '"sequence":17,"slotRole":"C","teamUuid":"aa01","uuid":"e9c4"},' +
        '{"playerIdentityKey":"fc-4176","playerName":"Politano","playerTeam":"Napoli",' +
        '"pricePaid":28,"purchaseUuid":"dd55","reason":"gone_from_serie_a","refund":28,' +
        '"sequence":9,"slotRole":"A","teamUuid":"bb02","uuid":"f2a8"}]},' +
        '"teams":[{"manager":"Edoardo","name":"Real Fanta","orderIndex":0,"uuid":"aa01"},' +
        '{"manager":null,"name":"Bomber Team","orderIndex":1,"uuid":"bb02"}]}',
    )
  })

  /**
   * L'ordine in cui il `select` restituisce gli svincoli non è un contenuto,
   * esattamente come non lo è quello degli acquisti: due persone che hanno
   * registrato la stessa riparazione lo hanno diverso.
   */
  it('gli svincoli in ordine diverso nell’array danno la stessa stringa', () => {
    const alrovescio: SnapshotContent = {
      ...content,
      repair: { ...finestraVuota, releases: [...releases].reverse() },
    }
    expect(canonicalize(alrovescio)).toBe(canonicalize(conSvincoli))
  })

  /**
   * `sort` muta, e il chiamante ci scrive dentro il file che poi pubblica.
   *
   * Un array **locale** e mai passato per `canonicalize` prima d'ora — non
   * `[...releases]`. `releases` condivide per riferimento lo stesso array che
   * `conSvincoli` porta in giro, e il primo test di questo blocco
   * («nessuna finestra, finestra vuota e finestra con svincoli sono tre
   * stringhe diverse») lo dà già in pasto a `canonicalize`: sotto la mutazione
   * che toglie la copia in `byUuid`, quella sola chiamata riordina `releases`
   * **in place e per sempre**, prima ancora che questo test parta. Una copia
   * presa a quel punto (`[...releases]`) erediterebbe l'ordine già corretto e
   * il secondo `sort` sarebbe un no-op silenzioso — provato rieseguendo la
   * mutazione 5 con `[...releases]`: sopravvive, perché l'unico test a cadere
   * resta il gemello sugli acquisti qui sopra, che con `purchases` non ha
   * questo problema perché nessun altro test lo passa per `canonicalize` prima
   * di riordinarlo da sé con `.reverse()`.
   *
   * Il rimedio è ricostruire i due svincoli per `uuid`, non copiare l'array: i
   * *valori* dei campi restano giusti qualunque sia l'ordine in cui il resto
   * della suite ha già rimescolato `releases`, e l'array che ne risulta è
   * nuovo di zecca — nessun altro test lo ha mai toccato.
   */
  it('non riordina l’array degli svincoli che gli passi', () => {
    const politano = { ...releases.find((r) => r.uuid === 'f2a8')! }
    const zaccagni = { ...releases.find((r) => r.uuid === 'e9c4')! }
    const suoi = [politano, zaccagni] // al rovescio rispetto all'uuid, come il fissato
    const comeErano = [...suoi]
    canonicalize({ ...content, repair: { ...finestraVuota, releases: suoi } })
    expect(suoi).toEqual(comeErano)
  })

  /**
   * Un credito, che è il passo più piccolo che esista qui, su un campo che vive
   * **solo** dentro la quarta chiave. Senza, un `repair` che entrasse
   * nell'impronta con metà dei campi sembrerebbe a posto: la stringa cambierebbe
   * comunque, perché gli altri campi ci sono.
   */
  it('un rimborso cambiato di un credito cambia la stringa', () => {
    const meno: SnapshotContent = {
      ...content,
      repair: {
        ...finestraVuota,
        releases: releases.map((r) => (r.uuid === 'e9c4' ? { ...r, refund: 22 } : r)),
      },
    }
    expect(canonicalize(meno)).not.toBe(canonicalize(conSvincoli))
  })

  /**
   * Facoltativa vuol dire **assente**, non `null`.
   *
   * Le due cose si somigliano e si comportano all'opposto: una chiave assente
   * sparisce dalla stringa canonica, una chiave a `null` ci entra come
   * `"repair":null` e cambia l'impronta di ogni annata senza riparazione, cioè
   * di tutte quelle già cristallizzate. Lo schema deve dire di no, così il
   * rifiuto arriva come `SNAPSHOT_INVALID` invece che come un'impronta che non
   * combacia con niente.
   */
  it('un file senza repair resta valido, e uno con repair a null no', () => {
    const settembre: unknown = {
      format: SNAPSHOT_FORMAT,
      formatVersion: 1,
      producedBy: { instanceUuid: '9f2c', label: 'PC di Edoardo', role: 'admin' },
      snapshot: { uuid: '4b81', version: 1, createdAt: 1725100000000, contentHash: 'sha256:a91f' },
      ...content,
    }
    expect(snapshotFile.safeParse(settembre).success).toBe(true)
    expect(snapshotFile.safeParse({ ...(settembre as object), repair: null }).success).toBe(false)
  })

  /**
   * E la quarta chiave dev'essere **guardata**, non solo trasportata.
   *
   * Uno `z.enum` scritto male, o un `z.string()` al suo posto, non fallisce
   * niente: le due stringhe d'oro qui sopra non passano dallo schema, e nessuna
   * altra prova di questo file guarda dentro un `repair`. Un file di gennaio con
   * una ragione che non esiste entrerebbe, e la chiave esterna o il `CHECK`
   * `player_release_reason` lo respingerebbero **da dentro la transazione**
   * dell'import, cioè come `UNKNOWN` — dopo che l'anteprima aveva detto di sì.
   *
   * Nei due versi, perché uno schema che rifiuta tutto passerebbe metà di questa
   * prova.
   */
  it('un file con una ragione di svincolo che non esiste viene rifiutato', () => {
    const busta = {
      format: SNAPSHOT_FORMAT,
      formatVersion: SNAPSHOT_FORMAT_VERSION,
      producedBy: { instanceUuid: '9f2c', label: 'PC di Edoardo', role: 'admin' },
      snapshot: { uuid: '4b81', version: 2, createdAt: 1725100000000, contentHash: 'sha256:a91f' },
    }
    expect(snapshotFile.safeParse({ ...busta, ...conSvincoli }).success).toBe(true)
    expect(
      snapshotFile.safeParse({
        ...busta,
        ...conSvincoli,
        repair: {
          ...finestraVuota,
          releases: releases.map((r) => ({ ...r, reason: 'sparito_nel_nulla' })),
        },
      }).success,
    ).toBe(false)
  })

  /**
   * Il salto di versione, e la ragione per cui un'**aggiunta** lo merita.
   *
   * La regola di casa è l'opposta — un campo aggiunto è additivo, il lettore lo
   * tratta come opzionale e il numero non si muove — e qui si alza lo stesso
   * perché `snapshotFile` non è `.strict()`: un'app della versione 1 che leggesse
   * un file di gennaio non fallirebbe, **butterebbe via `repair` in silenzio** e
   * scriverebbe nel database la fotografia potata con accanto la `contentHash`
   * originale copiata dal file. Un'impronta che non descrive più il suo
   * contenuto, in un sistema che non la ricontrolla mai.
   *
   * La seconda metà misura proprio quella potatura, che è il fatto su cui la
   * decisione si regge: uno schema non `.strict()` scarta le chiavi che non
   * conosce e restituisce un oggetto valido.
   */
  it('il formato è alla versione 2, perché un lettore vecchio taglierebbe il file in silenzio', () => {
    expect(SNAPSHOT_FORMAT_VERSION).toBe(2)

    const conIgnota = snapshotFile.parse({
      format: SNAPSHOT_FORMAT,
      formatVersion: SNAPSHOT_FORMAT_VERSION,
      producedBy: { instanceUuid: '9f2c', label: null, role: 'admin' },
      snapshot: { uuid: '4b81', version: 1, createdAt: 1725100000000, contentHash: 'sha256:a91f' },
      ...content,
      unaChiaveCheNonConosco: { e: 'sparisce senza dire niente' },
    })
    expect('unaChiaveCheNonConosco' in conIgnota).toBe(false)
  })
})

describe('l’impronta, invariante 15', () => {
  /**
   * Quello che finisce sotto sha256 è **la forma canonica**, e non il contenuto
   * come capita.
   *
   * Il digest è `(s) => s`, quindi il test legge la stringa che l'algoritmo
   * riceverebbe. Senza questa prova, sostituire `canonicalize` con
   * `JSON.stringify` nel calcolo dell'impronta lasciava la suite intera verde:
   * gli snapshot restavano confrontabili con sé stessi e smettevano di esserlo
   * con quelli di chiunque altro, che è il giorno in cui te ne accorgi.
   */
  it('dà in pasto al digest la forma canonica, non il contenuto così com’è', () => {
    expect(hashOf(content, (s) => s)).toBe(`sha256:${canonicalize(content)}`)
  })

  it('porta davanti il nome dell’algoritmo, come il §7', () => {
    expect(hashOf(content, () => 'a91f')).toBe('sha256:a91f')
  })

  it('due contenuti uguali scritti in ordine diverso arrivano identici al digest', () => {
    const preso: string[] = []
    hashOf(content, (s) => (preso.push(s), s))
    hashOf({ ...content, purchases: [...purchases].reverse() }, (s) => (preso.push(s), s))
    expect(preso[0]).toBe(preso[1])
  })
})

describe('i numeri del resoconto, documento 2 §4.11', () => {
  it('somma la spesa per squadra e per reparto, e i crediti rimasti', () => {
    const r = snapshotReport(content)
    expect(r.teams.map((t) => [t.name, t.players, t.spent, t.left])).toEqual([
      ['Real Fanta', 1, 47, 453],
      ['Bomber Team', 1, 31, 469],
    ])
    expect(r.teams[0].byRole.A).toEqual({ spent: 47, players: 1, sunk: 0 })
    expect(r.teams[0].byRole.D).toEqual({ spent: 0, players: 0, sunk: 0 })
  })

  it('le squadre restano nell’ordine della lega, non in quello dell’array', () => {
    const r = snapshotReport({ ...content, teams: [...teams].reverse() })
    expect(r.teams.map((t) => t.name)).toEqual(['Real Fanta', 'Bomber Team'])
  })

  it('nomina il giocatore più pagato, chi ha speso per l’attacco e chi ha più crediti', () => {
    const r = snapshotReport(content)
    expect(r.topPurchase?.playerName).toBe('Martinez L.')
    expect(r.topAttack?.name).toBe('Real Fanta')
    expect(r.richest?.name).toBe('Bomber Team')
  })

  /**
   * I crediti rimasti pareggiano quasi sempre — a fine asta sono zero per tutti
   * — quindi la regola dei pari non è un caso di scuola: senza, la stessa lega
   * letta due volte nominerebbe due vincitori diversi.
   */
  it('a parità di crediti sceglie sempre la stessa squadra', () => {
    const pari: SnapshotContent = {
      ...content,
      purchases: [purchases[0], { ...purchases[1], price: 47 }],
    }
    expect(snapshotReport(pari).richest?.name).toBe('Real Fanta')
    expect(snapshotReport({ ...pari, teams: [...teams].reverse() }).richest?.name).toBe('Real Fanta')
  })

  it('a parità di prezzo sceglie sempre lo stesso acquisto', () => {
    const pari: SnapshotContent = {
      ...content,
      purchases: [purchases[0], { ...purchases[1], price: 47 }],
    }
    expect(snapshotReport(pari).topPurchase?.uuid).toBe('cc19')
    expect(
      snapshotReport({ ...pari, purchases: [...pari.purchases].reverse() }).topPurchase?.uuid,
    ).toBe('cc19')
  })

  /** Nessun attaccante comprato: la domanda non ha una risposta vera. */
  it('non nomina nessuno per l’attacco se nessuno ha comprato attaccanti', () => {
    const senzaAttacco: SnapshotContent = { ...content, purchases: [purchases[1]] }
    expect(snapshotReport(senzaAttacco).topAttack).toBeNull()
    expect(snapshotReport(senzaAttacco).topPurchase?.playerName).toBe('Dimarco')
  })

  it('una lega senza acquisti non ha un giocatore più pagato', () => {
    const vuota: SnapshotContent = { ...content, purchases: [] }
    const r = snapshotReport(vuota)
    expect(r.topPurchase).toBeNull()
    expect(r.topAttack).toBeNull()
    expect(r.teams.every((t) => t.left === 500 && t.players === 0)).toBe(true)
  })

  /**
   * Una rosa sforata: la revisione lo permette, e il resoconto registra quello
   * che è successo. `left` negativo, non zero e non nascosto.
   */
  it('i crediti rimasti possono essere negativi', () => {
    const sforata: SnapshotContent = {
      ...content,
      purchases: [{ ...purchases[0], price: 600 }],
    }
    expect(snapshotReport(sforata).teams[0].left).toBe(-100)
  })

  /** Un acquisto che nomina una squadra che non c'è non finisce nei totali. */
  it('scarta un acquisto orfano invece di sommarlo a nessuno', () => {
    const orfano: SnapshotContent = {
      ...content,
      purchases: [...purchases, { ...purchases[0], uuid: 'ee21', teamUuid: 'zz99' }],
    }
    expect(snapshotReport(orfano).teams.reduce((n, t) => n + t.players, 0)).toBe(2)
  })

  /**
   * L'identità che regge tutto: `budget = spesi + bruciati + in mano`.
   *
   * Il rimborso **non è un addendo**: è la parte della spesa che si annulla, e
   * infatti l'ultima riga somma tre numeri e non quattro. Real Fanta ha pagato
   * 45 per Zaccagni e ne ha ripresi 23, quindi ne ha bruciati 22; Bomber Team ha
   * ripreso tutto quello che aveva speso per Politano, e i suoi numeri sono la
   * prova che la politica «tutto» non lascia residui — `sunk` a zero con
   * `refunded` a 28.
   */
  it('scala i crediti bruciati, e tiene in piedi budget = spesi + bruciati + in mano', () => {
    const r = snapshotReport(conSvincoli)
    expect(
      r.teams.map((t) => [t.name, t.players, t.spent, t.released, t.refunded, t.sunk, t.left]),
    ).toEqual([
      ['Real Fanta', 1, 47, 1, 23, 22, 431],
      ['Bomber Team', 1, 31, 1, 28, 0, 469],
    ])
    for (const t of r.teams) expect(t.spent + t.sunk + t.left).toBe(500)
  })

  /**
   * La scomposizione per reparto non litiga col totale, ed è il motivo per cui
   * `sunk` è un campo suo dentro `byRole` invece di finire dentro `spent`:
   * P+D+C+A di `spent` continua a sommare `spent`, e chi vuole «i crediti usciti
   * dal reparto» somma le due colonne.
   *
   * Su Real Fanta la spesa viva e il bruciato stanno in **due reparti diversi**
   * — 47 in attacco, 22 a centrocampo — quindi confonderli sposta il totale per
   * reparto da 47 a 69. Con i due nello stesso reparto la somma tornerebbe
   * comunque, e questa prova non proverebbe niente.
   */
  it('tiene il bruciato fuori da `spent`, per reparto e in totale', () => {
    const [reale, bomber] = snapshotReport(conSvincoli).teams
    const perReparto = (t: typeof reale): number =>
      (['P', 'D', 'C', 'A'] as const).reduce((n, role) => n + t.byRole[role].spent, 0)
    expect([perReparto(reale), reale.spent]).toEqual([47, 47])
    expect([perReparto(bomber), bomber.spent]).toEqual([31, 31])
    expect(reale.byRole.A).toEqual({ spent: 47, players: 1, sunk: 0 })
    expect(reale.byRole.C).toEqual({ spent: 0, players: 0, sunk: 22 })
    expect(bomber.byRole.D).toEqual({ spent: 31, players: 1, sunk: 0 })
    expect(bomber.byRole.A).toEqual({ spent: 0, players: 0, sunk: 0 })
  })

  /**
   * «Chi ha chiuso con più crediti in mano» legge `left`, e dopo una
   * riparazione `left` non è più `budget − spent`: senza il bruciato la
   * classifica premierebbe chi ha svincolato di più.
   *
   * `conSvincoli` **non basta** a provarlo, ed è misurato: là Bomber Team vince
   * in tutti e due i modi (469 contro 431 col bruciato, 469 contro 453 senza),
   * quindi un `richest` che ignorasse `sunk` passerebbe lo stesso. Serve un
   * fissato in cui il bruciato **cambia il vincitore**: lo stesso svincolo da 45
   * spostato sulla squadra che aveva speso di meno.
   */
  it('nomina il più ricco al netto del bruciato', () => {
    const capovolta: SnapshotContent = {
      ...content,
      repair: {
        ...finestraVuota,
        releases: [
          {
            uuid: 'ab19',
            teamUuid: 'bb02',
            playerIdentityKey: 'fc-2792',
            playerName: 'Zaccagni',
            playerTeam: 'Lazio',
            purchaseUuid: 'cc44',
            sequence: 17,
            pricePaid: 45,
            refund: 23,
            slotRole: 'C',
            reason: 'still_in_serie_a',
          },
        ],
      },
    }
    // Real Fanta 500 − 47 − 0 = 453, Bomber Team 500 − 31 − 22 = 447.
    // Ignorando il bruciato sarebbero 453 e 469, e vincerebbe l'altra.
    expect(snapshotReport(capovolta).richest?.name).toBe('Real Fanta')
    expect(snapshotReport(conSvincoli).richest?.name).toBe('Bomber Team')
  })

  /**
   * I due casi che per questo conto sono lo stesso, e per l'impronta non lo
   * sono: un'annata senza finestra e una finestra che non ha prodotto svincoli.
   * `undefined` e `[]` devono dare tre zeri, non tre `undefined` — che è come un
   * `NaN` entrerebbe in un totale.
   */
  it('senza finestra, e con una finestra a zero svincoli, i tre campi valgono zero', () => {
    for (const c of [content, conFinestraVuota]) {
      const r = snapshotReport(c)
      expect(r.teams.map((t) => [t.released, t.refunded, t.sunk])).toEqual([
        [0, 0, 0],
        [0, 0, 0],
      ])
      expect(r.teams.map((t) => t.left)).toEqual([453, 469])
      for (const t of r.teams) expect(t.byRole.A.sunk).toBe(0)
    }
  })

  /**
   * Uno svincolo che nomina una squadra che non c'è, come già l'acquisto orfano
   * qui sopra: si scarta invece di sommarlo a nessuno.
   *
   * Quale delle due righe si duplichi non conta — l'orfana viene buttata comunque
   * — e per questo il fissato la copia per indice invece di riscriverla: la prova
   * non deve dipendere dall'ordine in cui il file di sopra ha scritto l'array.
   */
  it('scarta uno svincolo orfano invece di sommarlo a nessuno', () => {
    const orfano: SnapshotContent = {
      ...content,
      repair: {
        ...finestraVuota,
        releases: [...releases, { ...releases[0], uuid: 'cd20', teamUuid: 'zz99' }],
      },
    }
    const r = snapshotReport(orfano)
    expect(r.teams.reduce((n, t) => n + t.sunk, 0)).toBe(22)
    expect(r.teams.reduce((n, t) => n + t.released, 0)).toBe(2)
  })

  it('senza riparazione non nomina nessuno: la domanda non è stata posta', () => {
    expect(snapshotReport(content).topRefunded).toBe(null)
  })

  it('con una finestra e zero svincoli nemmeno, e non è lo stesso stato di prima', () => {
    // Il gesto 7 dichiara legittima una riparazione in cui nessuno ha svincolato
    // nessuno: la finestra c'è, porta il suo minimo e le sue due politiche, e
    // «Real Fanta 0» sarebbe una risposta finta a una domanda senza risposta.
    expect(snapshotReport(conFinestraVuota).topRefunded).toBe(null)
  })

  it('nomina chi ha recuperato di più, con la cifra recuperata', () => {
    // I due svincoli del fissato hanno rimborsi **diversi** — 28 a `bb02`,
    // 23 ad `aa01` — quindi uno scambio fra le due squadre si vede. Con due
    // cifre uguali questa prova sarebbe passata anche col codice che nomina
    // l'altra.
    const top = snapshotReport(conSvincoli).topRefunded
    expect(top?.name).toBe('Bomber Team')
    expect(top?.refunded).toBe(28)
  })
})
