import { and, desc, eq, lt } from 'drizzle-orm'
import type { Input } from '@shared/contracts'
import { orderSeriesRows, type ClassicRole } from '@shared/domain'
import { raise } from '@shared/errors'
import type { PriceHistory } from '@shared/types'
import type { Db } from '../db/client'
import { fantaTeam, league, player, playerRelease, purchase, repairWindow } from '../db/schema'

/**
 * Il giunto della spec §7, e il confronto 3 che ne è il primo consumatore.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ATTENZIONE, e non è una svista: qui sta l'unica lettura dell'applicazione che
 * risolve un giocatore per `identity_key` **attraversando le stagioni**.
 *
 * La trappola del CLAUDE.md dice che ogni ricerca che risolve un giocatore da una
 * chiave esterna deve filtrare *anche* per stagione, o con due listoni installati
 * aggancia l'anno sbagliato. Vale ovunque tranne qui, dove l'attraversamento
 * **è** la funzionalità: la domanda è proprio «questo giocatore, negli anni
 * scorsi, quanto è costato». Il filtro per stagione c'è comunque, ma sta
 * dall'altra parte del giunto — le righe di partenza sono limitate alle annate
 * di *questa* lega pluriennale, e l'arrivo è fissato al listone della lega
 * chiamante. Non togliere l'attraversamento credendo di aver trovato un difetto.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Legge e basta: nessuna transazione, perché non c'è niente da scrivere e niente
 * da rivalidare dentro una guardia.
 */

type Reader = Pick<Db, 'select'>

/**
 * Un acquisto di un'annata qualsiasi della lega pluriennale, con la chiave
 * d'identità del giocatore comprato.
 *
 * È la firma che i due consumatori — il confronto 2 (`seriesRebuys`) e il
 * confronto 3 (`priceHistory`) — condividono: `playerName`, `teamId` e
 * `slotRole` sono la tabella dei ricomprati, `price` e `teamName` sono le
 * celle di tutti e due.
 */
export type CarriedPurchase = {
  seasonId: string
  teamId: number
  teamName: string
  identityKey: string
  playerName: string
  price: number
  slotRole: ClassicRole
}

/**
 * Tutti gli acquisti di tutte le annate di una lega pluriennale, **più gli
 * svincoli**.
 *
 * Nessun filtro di stagione, ed è il punto: chi chiama decide quali annate
 * guardare. Il confronto 2 le vuole tutte, il 3 solo quelle precedenti alla
 * propria, e la differenza sta nel chiamante — un `seasonId` in più qui dentro
 * darebbe due funzioni che si chiamano uguale e rispondono a due domande.
 *
 * `player` è la riga del listone **di quell'anno**: `purchase.player_id` punta
 * al giocatore della stagione della sua lega — è l'invariante 7 — quindi un
 * filtro di stagione su questo join sarebbe ridondante, e il vero filtro è il
 * `where` sulla lega pluriennale.
 *
 * **L'unione è l'invariante 34, e senza di lei questa lettura mente.** Uno
 * svincolo cancella la riga `purchase` per davvero — è la stessa ragione per cui
 * `idx_purchase_player` può restare UNIQUE — quindi la sola tabella viva
 * risponde «non l'ha mai comprato nessuno» per un giocatore che è costato 47
 * crediti. Numeri plausibili, niente che fallisce, e la cifra sbagliata compare
 * proprio dove serve giusta: durante l'asta dell'anno dopo, accanto al nome che
 * si sta chiamando. Lo svincolo congela `price_paid` apposta.
 *
 * Quindi la frase che stava qui — «un giocatore ha al più un acquisto per
 * annata», da `idx_purchase_player` — va letta per intero: ne ha al più uno
 * **vivo**. Dentro una stessa annata possono esistere una riga di svincolo e un
 * acquisto nuovo, quando qualcuno lo riprende nell'asta di riparazione, e sono
 * due fatti veri e diversi: 47 a chi l'aveva, 90 a chi se l'è ripreso.
 *
 * L'ordine è deciso qui e non lasciato a SQLite, e lo decide `orderSeriesRows`:
 * annate dalla più recente, e dentro l'annata una ripresa di gennaio **dopo** il
 * suo svincolo, invece che a caso. Non per sola sequenza: lo svincolo tiene
 * congelata quella dell'acquisto che ha cancellato, ma un import di snapshot
 * rinumera gli acquisti da 1 e lascia gli svincoli dov'erano, quindi le due metà
 * smettono di condividere una numerazione. Si ordina in memoria e non con due
 * `orderBy`: un `ORDER BY` per query non ordina l'unione, e due liste ordinate
 * concatenate non sono una lista ordinata. `sequence` e `released` ordinano e
 * basta: fuori da qui non servono a nessuno dei due consumatori, e aggiungerle a
 * `CarriedPurchase` le farebbe passare per dati.
 */
export function readSeriesPurchases(on: Reader, seriesId: number): CarriedPurchase[] {
  const bought = on
    .select({
      seasonId: league.seasonId,
      teamId: fantaTeam.id,
      teamName: fantaTeam.name,
      identityKey: player.identityKey,
      playerName: player.name,
      price: purchase.price,
      slotRole: purchase.slotRole,
      sequence: purchase.sequence,
    })
    .from(purchase)
    .innerJoin(league, eq(purchase.leagueId, league.id))
    .innerJoin(fantaTeam, eq(purchase.fantaTeamId, fantaTeam.id))
    .innerJoin(player, eq(purchase.playerId, player.id))
    .where(eq(league.seriesId, seriesId))
    .all()

  /**
   * La seconda metà, e il join in più che le serve: `player_release` conosce la
   * finestra, e l'annata sta sulla finestra.
   *
   * `price_paid` e non un prezzo riletto da qualche parte: è la cifra pagata
   * all'asta, congelata al momento dello svincolo perché il listone di gennaio
   * riscrive tutto il resto. Il rimborso non c'entra con questa colonna — la
   * domanda è «quanto è costato», non «quanto ne è rimasto».
   */
  const released = on
    .select({
      seasonId: league.seasonId,
      teamId: fantaTeam.id,
      teamName: fantaTeam.name,
      identityKey: player.identityKey,
      playerName: player.name,
      price: playerRelease.pricePaid,
      slotRole: playerRelease.slotRole,
      sequence: playerRelease.sequence,
    })
    .from(playerRelease)
    .innerJoin(repairWindow, eq(playerRelease.windowId, repairWindow.id))
    .innerJoin(league, eq(repairWindow.leagueId, league.id))
    .innerJoin(fantaTeam, eq(playerRelease.fantaTeamId, fantaTeam.id))
    .innerJoin(player, eq(playerRelease.playerId, player.id))
    .where(eq(league.seriesId, seriesId))
    .all()

  return orderSeriesRows([
    ...bought.map((r) => ({ ...r, released: false })),
    ...released.map((r) => ({ ...r, released: true })),
  ]).map(
    (r): CarriedPurchase => ({
      seasonId: r.seasonId,
      teamId: r.teamId,
      teamName: r.teamName,
      identityKey: r.identityKey,
      playerName: r.playerName,
      price: r.price,
      slotRole: r.slotRole,
    }),
  )
}

export function priceHistory(input: Input<'series.priceHistory'>, on: Reader): PriceHistory {
  const own = on
    .select({ seriesId: league.seriesId, seasonId: league.seasonId })
    .from(league)
    .where(eq(league.id, input.leagueId))
    .get()
  if (!own) raise('LEAGUE_MISSING')

  // Una lega che vive un anno solo: `series_id` è nullable per progetto (§4
  // della spec), e questa non è una condizione d'errore.
  const seriesId = own.seriesId
  if (seriesId === null) return { annate: [], prices: [] }

  /**
   * Le annate precedenti, **strettamente** prima di questa.
   *
   * `lt` sulla stringa dell'id di stagione, come `player.list` in handlers.ts:
   * gli id sono `AAAA-AA` a larghezza fissa e si ordinano da soli. Strettamente
   * prima e non «tutte le altre»: riaprendo il resoconto di un'annata vecchia,
   * quello che è successo dopo non è il suo storico.
   *
   * L'invariante 18 (`idx_series_season`) garantisce un'annata per stagione per
   * lega, quindi questi id identificano le annate senza ambiguità.
   */
  const annate = on
    .select({ seasonId: league.seasonId })
    .from(league)
    .where(and(eq(league.seriesId, seriesId), lt(league.seasonId, own.seasonId)))
    .orderBy(desc(league.seasonId))
    .all()
    .map((r) => r.seasonId)

  if (annate.length === 0) return { annate: [], prices: [] }

  /**
   * Gli acquisti di quelle annate, e **una sola** definizione di «annata
   * precedente».
   *
   * Il filtro è l'appartenenza a `annate`, non un secondo `lt` scritto qui: due
   * prove della stessa cosa scritte in due posti sono la trappola dei due «campo
   * vuoto» che non coincidono, e il giorno che «precedente» cambia significato
   * — le sole cristallizzate, mettiamo — cambia la query sopra e questo filtro
   * la segue da sé.
   *
   * Il taglio avviene qui e non in SQL perché il giunto è condiviso col
   * confronto 2, che le annate le vuole tutte: il costo è qualche centinaio di
   * righe scartate in memoria, ed è misurato al passo 16.
   */
  const previous = new Set(annate)
  const bought = readSeriesPurchases(on, seriesId).filter((p) => previous.has(p.seasonId))

  /**
   * L'altra sponda del giunto: la stessa chiave, nel listone di **questa**
   * annata.
   *
   * `identity_key` è `fc-<sourceId>` ed è la stessa in ogni stagione — è il
   * punto della riconciliazione del documento 4 §5 — e `player` è unica su
   * `(season_id, source_id)`, quindi dentro una stagione la chiave nomina al più
   * una riga e questa mappa non può perdere niente.
   *
   * Chi non ha una riga qui semplicemente non arriva a schermo: è il giocatore
   * uscito dal listone fra un anno e l'altro, e non c'è nessun `player.id` di
   * oggi a cui appendergli il prezzo.
   */
  const wanted = new Set(bought.map((r) => r.identityKey))
  const mine = new Map<string, number>()
  for (const row of on
    .select({ id: player.id, key: player.identityKey })
    .from(player)
    .where(eq(player.seasonId, own.seasonId))
    .all()) {
    if (wanted.has(row.key)) mine.set(row.key, row.id)
  }

  const prices = []
  for (const row of bought) {
    const playerId = mine.get(row.identityKey)
    if (playerId === undefined) continue
    prices.push({
      playerId,
      seasonId: row.seasonId,
      price: row.price,
      teamName: row.teamName,
    })
  }

  return { annate, prices }
}
