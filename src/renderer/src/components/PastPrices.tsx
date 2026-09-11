import Figure from '@/components/Figure'
import type { PastPrice } from '@shared/types'

/**
 * «2025-26 → 120 a Gambe Grosse», il confronto 3 della spec.
 *
 * Un componente e non due frammenti in linea, perché i lettori sono due — il
 * pannello d'asta e il dettaglio giocatore — e sono le stesse righe: scritte
 * separatamente prenderebbero due frecce, due ordini e due colori, che è
 * esattamente come questa casa ha già perso «una squadra ha slot liberi».
 *
 * Decide **solo** come si disegna. Non filtra, non ordina, non sceglie se
 * comparire: l'ordine arriva da `byPlayerNewestFirst`, la decisione di mostrarlo
 * da chi lo monta. È la lezione del pannello riusato in revisione — prima di
 * riusare un componente si elenca cosa decide oltre a cosa mostra, e qui la
 * lista è vuota di proposito.
 *
 * `text-base` e non il gradino sotto della scala del §2: è la misura di lavoro
 * di questa applicazione — 345 usi contro 41 del gradino sotto, misurato col
 * guard anti-prefisso (`find src/renderer -name "*.tsx" | xargs grep -oP
 * "text-base(?![-\w])" | wc -l`, e lo stesso pattern sul gradino sotto — la
 * cifra include anche le citazioni scritte in questo stesso docblock, che sono
 * testo e non classi) — e il documento 7 le assegna «tabelle, form,
 * navigazione», mentre i 12px sono per «secondario, note, età del dato».
 * Queste righe sono un dato, non una nota. E il vincolo è del componente
 * condiviso, non del posto in cui compare: il dettaglio giocatore non usa
 * quella taglia nemmeno una volta in tutto il file, quindi una riga più
 * piccola là sarebbe straniera — e la frase che le sta accanto quando l'elenco
 * è vuoto (`NEVER_BOUGHT_BEFORE`) è `text-base`, così le due facce dello stesso
 * blocco non cambiano corpo a seconda di quale delle due tocca.
 *
 * La taglia di sotto è nominata e non scritta: Tailwind scandisce i sorgenti
 * come testo, commenti compresi, e citarla come classe ne farebbe riemettere la
 * regola nel CSS costruito, falsificando il controllo «zero usi, zero regole».
 *
 * `key`: la stagione non basta più. Un giocatore ha al più un acquisto **vivo**
 * per annata, ma un'annata con una riparazione ne porta due righe — quella di
 * agosto congelata nello svincolo, quella di gennaio di chi se l'è ripreso — e
 * le due possono coincidere in tutto: il pavimento di chi ricompra un giocatore
 * che aveva già è esattamente la cifra che aveva pagato, quindi stessa
 * stagione, stessa squadra, stesso prezzo, e nemmeno i tre campi insieme
 * sarebbero unici. La posizione lo è, e non perché questa lista non venga mai
 * riordinata sul posto — `byPlayerNewestFirst` ordina proprio con
 * `list.sort(...)`, in place. È che quell'array nasce nuovo a ogni chiamata,
 * dentro una `Map` costruita da zero per giocatore, ed è già ordinato quando
 * arriva qui: nessun riordino successivo tocca gli elementi che React ha già
 * montato. Le due righe escono nell'ordine in cui i fatti sono successi,
 * agosto prima.
 *
 * `animate={false}` come il `qt.` del pannello d'asta: questa cifra non conta
 * mai: cambia soltanto quando cambia il giocatore sotto di lei, e un conteggio
 * animato dal prezzo del giocatore precedente annuncerebbe un cambiamento che
 * non è avvenuto — un movimento che il documento 2 §2 non elenca.
 */
export default function PastPrices({ rows }: { rows: readonly PastPrice[] }): JSX.Element {
  return (
    <ul>
      {rows.map((r, i) => (
        <li key={`${r.seasonId}·${i}`} className="text-base text-fg-muted">
          <span className="figure-column">{r.seasonId}</span> →{' '}
          <Figure value={r.price} kind="money" animate={false} /> a{' '}
          <span className="text-fg">{r.teamName}</span>
        </li>
      ))}
    </ul>
  )
}
