import { callRound, ROLE_LABELS, type CallRoundRole } from '@shared/domain'
import { calls } from '@shared/errors'
import type { AuctionState } from '@shared/types'

/**
 * `Ctrl/Cmd+G`, «il giro»: fra quante chiamate tocca alla tua squadra.
 *
 * Sovrapposto a destra come la Cronologia e per la stessa ragione scritta lì:
 * al minimo della finestra, 1100, il binario più il pannello di assegnazione
 * più questo lascerebbero alle rose 356px. Sovrapporlo non costa niente e non
 * rallenta l'assegnazione, che è l'unica cosa che il §1 rifiuta di rallentare.
 *
 * Non calcola: chiama `callRound` e dispone. Tutta l'aritmetica sta in
 * `domain.ts`, dove i test la raggiungono.
 */
export default function CallOrder({
  state,
  onClose,
}: {
  state: AuctionState
  onClose: () => void
}): JSX.Element {
  const round = callRound({
    teams: state.teams.map((t) => ({
      id: t.id,
      orderIndex: t.orderIndex,
      isMine: t.isMine,
    })),
    slots: state.slots,
    purchases: state.teams.flatMap((t) =>
      t.roster.map((r) => ({ teamId: t.id, role: r.slotRole, sequence: r.sequence })),
    ),
  })

  const name = (id: number): string =>
    state.teams.find((t) => t.id === id)?.name ?? 'squadra sconosciuta'

  // Legato a una variabile locale e non letto come `round.current` più sotto:
  // il narrowing di un accesso a proprietà non attraversa la chiusura di
  // `.map`, mentre quello di una `const` semplice sì. Senza questo passaggio
  // `RoleRow` riceverebbe `CallRound['current']` ancora nullable.
  const { current } = round

  /**
   * La squadra segnata a mano con la freccia ▸ della barra. Quando è un'altra
   * da quella che il giro deduce, il pannello lo dice — una riga, e solo
   * allora. Nasconderlo lascerebbe due turni diversi sullo stesso schermo
   * senza che nessuno lo dichiari.
   */
  const marked =
    state.currentTurnTeamId !== null && current !== null &&
    state.currentTurnTeamId !== current.caller
      ? state.teams.find((t) => t.id === state.currentTurnTeamId) ?? null
      : null

  return (
    <aside className="flex w-96 max-w-full shrink-0 flex-col border-l border-line bg-surface-panel">
      <header className="flex items-center justify-between border-b border-line px-3 py-2">
        <h2 className="label text-micro text-fg-muted">Il giro</h2>
        <button className="label text-micro text-fg-muted hover:text-fg" onClick={onClose}>
          Chiudi ⎋
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-auto">
        {/*
         * Spec di questo task, §8, «Nessuna squadra isMine»: l'indice
         * `idx_one_mine` ammette anche zero, e il pannello deve dirlo — non
         * lasciarlo dedurre da un elenco senza nessuna riga in grassetto.
         * Sta fuori dal ramo qui sotto perché vale anche a reparti tutti
         * chiusi.
         */}
        {round.mineId === null && (
          <p className="border-b border-line px-3 py-2 text-sm text-fg-muted">
            Nessuna squadra è segnata come la tua.
          </p>
        )}

        {current === null ? (
          <p className="p-3 text-base text-fg-muted">
            Tutti i reparti sono chiusi: non resta nessuna chiamata.
          </p>
        ) : (
          <>
            {marked !== null && (
              <p className="border-b border-line px-3 py-2 text-sm text-fg-muted">
                La freccia segna {marked.name}. Secondo il giro chiama{' '}
                {name(current.caller)}.
              </p>
            )}

            {round.roles.map((r) => (
              <RoleRow
                key={r.role}
                row={r}
                current={current}
                mineId={round.mineId}
                name={name}
              />
            ))}
          </>
        )}
      </div>

      <footer className="border-t border-line px-3 py-2 text-sm text-fg-muted">
        Le stime dei reparti futuri cambiano quando cambia chi chiude quello prima.
      </footer>
    </aside>
  )
}

function RoleRow({
  row,
  current,
  mineId,
  name,
}: {
  row: CallRoundRole
  current: NonNullable<ReturnType<typeof callRound>['current']>
  mineId: number | null
  name: (id: number) => string
}): JSX.Element {
  const label = ROLE_LABELS[row.role]

  if (row.state === 'closed') {
    return (
      <section className="flex items-baseline justify-between border-b border-line px-3 py-2 text-base text-fg-muted">
        <span>{label}</span>
        <span className="text-sm">chiuso</span>
      </section>
    )
  }

  if (row.state === 'future') {
    /*
     * Un reparto senza nessuna chiamata non comincia mai, e le due righe qui
     * sotto direbbero il falso tutte e due: «comincia fra 35 chiamate» per un
     * reparto che non comincerà, e «i tuoi slot sono già pieni» per degli slot
     * che non hai. È il primo caso limite del §8 — `slots[R] == 0` è legale,
     * `league_slot` ha solo `CHECK(slots >= 0)` — ma non è l'unico che porta a
     * zero: anche un reparto futuro in cui tutti hanno già comprato tutto
     * fuori dall'ordine, che il §8 elenca due righe più sotto. Per questo la
     * frase parla di slot liberi e non del regolamento della lega: è vera in
     * tutti e due i casi.
     */
    if (row.callsLeft === 0) {
      return (
        <section className="border-b border-line px-3 py-2 text-base">
          <p>{label}</p>
          <p className="text-sm text-fg-muted">nessuno slot libero: il reparto non comincerà</p>
        </section>
      )
    }

    return (
      <section className="border-b border-line px-3 py-2 text-base">
        <p>{label}</p>
        <p className="text-sm text-fg-muted">comincia fra {calls(row.startsIn)}</p>
        {/*
         * `mineFromStart === null` da solo non basta: `domain.ts` lo
         * restituisce così sia quando i tuoi slot sono già pieni sia quando
         * nessuna squadra è la tua, e sono due fatti diversi. La seconda
         * lettura la dà già l'avviso in cima al pannello — qui si tace
         * invece di ripetere una frase che parlerebbe di uno slot che non
         * esiste.
         */}
        {mineId !== null && (
          <p className="text-sm text-fg-muted">
            {/*
             * `=== 0` e non un test di verità: `0` e `null` sono due risposte
             * diverse — «il reparto lo apri tu» contro «in questo reparto non
             * chiami» — ed è la ragione per cui `domain.ts` conta da zero
             * invece di restituire già l'ordinale. La conversione dello zero
             * la chiede il §4.3 appaiata a quella del reparto in corso, dove
             * `fra 0 chiamate` diventa «chiama ora».
             */}
            {row.mineFromStart === null
              ? 'i tuoi slot sono già pieni'
              : row.mineFromStart === 0
                ? 'apri tu il reparto'
                : `tocca a te circa alla ${row.mineFromStart + 1}ª`}
          </p>
        )}
      </section>
    )
  }

  return (
    <section className="border-b border-line px-3 py-2">
      <p className="flex items-baseline justify-between text-base">
        <span>{label}</span>
        <span className="text-sm text-fg-muted">{calls(row.callsLeft)}</span>
      </p>

      <ul className="mt-2">
        {current.queue.map((id, i) => (
          <li
            key={id}
            className={`flex items-baseline justify-between py-0.5 text-base ${
              id === mineId ? 'font-semibold' : ''
            }`}
          >
            <span className="min-w-0 truncate">
              {/*
               * Il marcatore in un riquadro di larghezza fissa, e non due
               * spazi in testa alla riga: in un contesto inline il browser li
               * comprime, quindi rientrerebbe solo la riga di chi chiama e le
               * altre resterebbero a filo, che è il contrario del bozzetto del
               * §6. Così l'allineamento non dipende dagli spazi bianchi.
               */}
              <span aria-hidden="true" className="inline-block w-4">
                {i === 0 ? '▸' : ''}
              </span>
              {name(id)}
            </span>
            <span className="shrink-0 pl-2 text-sm text-fg-muted">
              {/*
               * `row.mineIn` e non l'indice nella coda: sono lo stesso numero
               * — misurati identici su 3986 stati — ma uno è quello che i test
               * raggiungono. L'indice resta a dire chi chiama e in che ordine.
               */}
              {i === 0
                ? 'chiama ora'
                : id === mineId && row.mineIn !== null
                  ? `fra ${calls(row.mineIn)}`
                  : ''}
            </span>
          </li>
        ))}
      </ul>

      {/* Il ramo che si scopre solo contando: 0,3% dei reparti di portieri
          nella simulazione del §5. Riempi i tuoi slot vincendo le chiamate
          altrui e il tuo turno non arriva mai — che non è «hai già chiuso»,
          perché la parola non l'hai mai avuta.

          «Hai già i tuoi» e non «hai chiuso i»: l'articolo determinativo non
          elide davanti a vocale, e `ROLE_LABELS.A` è «attaccanti» — «hai
          chiuso i attaccanti». Concordando con «tuoi» l'articolo non tocca mai
          il nome del reparto, e la frase regge tutti e quattro i ruoli senza
          una quinta tabella di parole in `domain.ts`. */}
      {mineId !== null && !current.queue.includes(mineId) && (
        <p className="mt-2 text-sm text-fg-muted">
          {current.mineCalled
            ? `Hai già i tuoi ${label}.`
            : `Hai già i tuoi ${label}, senza mai chiamare.`}
        </p>
      )}

      {current.out.length > 0 && (
        <>
          <p className="mt-3 text-sm text-fg-muted">fuori dal giro</p>
          <ul>
            {current.out.map((id) => (
              <li key={id} className="flex items-baseline justify-between py-0.5 text-base text-fg-muted">
                <span className="min-w-0 truncate">{name(id)}</span>
                <span className="shrink-0 pl-2 text-sm">reparto pieno</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
