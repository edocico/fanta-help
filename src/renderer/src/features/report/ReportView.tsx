import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Figure from '@/components/Figure'
import { call, IpcError } from '@/lib/ipc'
import { useLeagueStore } from '@/stores/league'
import { shortHash, when } from '@/lib/format'
import RulesPanel, { type RepairRules } from '@/features/repair/RulesPanel'
import { REASON_LABELS } from '@/features/repair/labels'
import { CLASSIC_ROLES, ROLE_LABELS } from '@shared/domain'
import { errorMessages } from '@shared/errors'
import { snapshotReport, type SnapshotFile } from '@shared/snapshot'
import type { SnapshotDetail, SnapshotSummary } from '@shared/types'

/**
 * Resoconto, documento 2 §4.11: «la lega cristallizzata, in sola lettura».
 *
 * Legge lo snapshot e **non il database**: è la differenza fra un resoconto e
 * una vista. Le rose qui dentro sono quelle di quel momento, con i prezzi di
 * quel momento, anche se nel frattempo la lega è stata riaperta e cambiata —
 * ed è il motivo per cui la barra in cima dice quale versione stai guardando.
 */
export default function ReportView(): JSX.Element {
  const params = useParams()
  const id = window.Number(params.id)
  const setActive = useLeagueStore((s) => s.setActiveLeague)
  const [chosen, setChosen] = useState<number | null>(null)

  useEffect(() => {
    if (Number.isInteger(id)) setActive(id)
  }, [id, setActive])

  const versions = useQuery({
    queryKey: ['snapshot.list', id],
    queryFn: () => call('snapshot.list', { leagueId: id }),
    enabled: Number.isInteger(id),
  })

  const detail = useQuery({
    queryKey: ['snapshot.get', id, chosen],
    queryFn: () => call('snapshot.get', { leagueId: id, ...(chosen ? { version: chosen } : {}) }),
    enabled: Number.isInteger(id),
  })

  /**
   * Lo stato della lega, che lo snapshot non porta e non deve portare: il file
   * dice com'era la lega, non com'è adesso.
   *
   * Serve a una cosa sola, ed è «Riapri per modifiche»: una lega già riaperta
   * non si riapre, e il bottone lo direbbe solo dopo, con un rifiuto. La stessa
   * chiave della vista d'asta e della revisione, quindi la risposta è già in
   * cache.
   */
  const league = useQuery({
    queryKey: ['auction.state', id],
    queryFn: () => call('auction.state', { leagueId: id }),
    enabled: Number.isInteger(id),
  })

  /**
   * C'è già una riparazione su questa annata?
   *
   * Serve a una cosa sola: nel piede, al posto di «Apri la riparazione di
   * gennaio», il link «Vai alla riparazione» quando la risposta è non-null. Il
   * servizio rifiuterebbe comunque con `REPAIR_ALREADY_EXISTS`, ma un bottone che
   * offre un gesto già fatto è un bottone che mente, e qui la risposta si sa
   * prima di premerlo.
   *
   * Stessa chiave della schermata della riparazione, `['repair.get', id]`: le
   * due leggono la stessa voce di cache, quindi aprire la finestra da qui la
   * lascia già scritta di là.
   */
  const repair = useQuery({
    queryKey: ['repair.get', id],
    queryFn: () => call('repair.get', { leagueId: id }),
    enabled: Number.isInteger(id),
  })

  /**
   * `league` è nella guardia con le altre tre, e non è pignoleria: il piede
   * afferma «la lega è aperta in revisione» quando `crystallised` è falso, e
   * finché quella query non risponde `falso` vuol dire «non lo so ancora». Le
   * quattro partono insieme e non hanno un ordine garantito — a cache fredda,
   * entrando dalla barra laterale, il piede diceva il contrario del vero e il
   * bottone «Riapri per modifiche» non compariva.
   *
   * Da questa fase anche `repair.get` sta nella guardia d'attesa, per la stessa
   * ragione di `league` — il piede offre o non offre l'apertura della
   * riparazione, e «non lo so ancora» non è nessuna delle due — e in quella
   * d'errore con `versions` e `detail`.
   */
  if (versions.isPending || detail.isPending || league.isPending || repair.isPending)
    return <Frame>{null}</Frame>

  if (versions.isError || detail.isError || repair.isError) {
    const e = versions.error ?? detail.error ?? repair.error
    return (
      <Frame>
        <p className="text-base text-blocking">
          {e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE()}
        </p>
      </Frame>
    )
  }

  /**
   * `snapshot.get` risponde `null` per due domande diverse — «questa lega non ha
   * ancora un resoconto» e «questa lega non esiste più» — e la seconda la
   * distingue solo `league`, che a sua volta risponde `null` esattamente lì.
   *
   * `!league.data` e non `=== null`: la query è disabilitata quando la rotta non
   * porta un numero, e allora il dato non è nullo, è assente. Le due cose qui
   * dicono la stessa cosa a chi guarda — questa lega non c'è.
   */
  if (!league.data) {
    return (
      <Frame>
        <p className="text-base text-fg-muted">{errorMessages.LEAGUE_MISSING()}</p>
      </Frame>
    )
  }

  /**
   * L'invito va a chi può agire da qui, e nomina il gesto con la parola che sta
   * sul bottone.
   *
   * La voce «Resoconto» è nella barra di ogni lega, quindi questa schermata la
   * vede anche chi non ha ancora aperto l'asta: «si chiude dalla revisione»
   * mandava a cercare un comando che non c'è, e per giunta con il verbo che in
   * quest'app nomina un altro passo irreversibile — «Chiudi l'asta».
   */
  if (detail.data === null) {
    const status = league.data.league.status
    return (
      <Frame>
        <h1 className="pb-1 font-display text-heading font-medium">
          {league.data.league.name}
        </h1>
        <p className="text-base text-fg-muted">resoconto</p>
        <p className="max-w-xl pt-2 text-base text-fg-muted">
          {status === 'review'
            ? 'Non c’è ancora un resoconto: lo crea «Cristallizza il resoconto», in fondo alla revisione.'
            : status === 'auction'
              ? 'L’asta è in corso. Il resoconto arriva dopo, dalla revisione.'
              : 'Il resoconto arriva alla fine: prima l’asta, poi la revisione.'}
        </p>
      </Frame>
    )
  }

  return (
    <Report
      leagueId={id}
      detail={detail.data}
      versions={versions.data}
      crystallised={league.data?.league.status === 'closed'}
      annataMinBid={league.data.league.minBid}
      hasRepair={repair.data !== null}
      chosen={chosen}
      onChoose={setChosen}
    />
  )
}

function Frame({ children }: { children: React.ReactNode }): JSX.Element {
  return <div className="flex h-full flex-col p-4">{children}</div>
}

function Report({
  leagueId,
  detail,
  versions,
  crystallised,
  annataMinBid,
  hasRepair,
  chosen,
  onChoose,
}: {
  leagueId: number
  detail: SnapshotDetail
  versions: readonly SnapshotSummary[]
  /** Falso su una lega riaperta: il resoconto resta, la riapertura no. */
  crystallised: boolean
  /**
   * Il minimo dell'annata, che precompila la puntata minima della riparazione
   * (spec §6 gesto 3). **Non è lo stesso numero**: l'invariante 16 congela
   * quello dell'annata da `auction` in poi, e la riparazione ne ha uno suo che
   * vive sulla finestra. Questo è solo il valore da cui il campo parte.
   */
  annataMinBid: number
  /** Vero se una riparazione su questa annata esiste già, in qualunque fase. */
  hasRepair: boolean
  chosen: number | null
  onChoose: (version: number | null) => void
}): JSX.Element {
  const queryClient = useQueryClient()
  const [refusal, setRefusal] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const [opening, setOpening] = useState(false)

  /**
   * Il gesto 3, spec §6: le tre domande, e poi la finestra.
   *
   * Naviga sulla schermata degli svincoli invece di restare qui: da questo
   * momento il posto dove si lavora è quello, e il resoconto che si sta
   * guardando è diventato «com'era prima» — che è precisamente la frase che il
   * pannello ha appena promesso.
   *
   * Niente `finally { setBusy(false) }`: la strada che riesce naviga via e il
   * componente si smonta. La strada che fallisce lo rimette a mano, come fa
   * `cancelWindow` nella schermata degli svincoli.
   */
  async function openRepair(rules: RepairRules): Promise<void> {
    setBusy(true)
    setRefusal(null)
    try {
      await call('repair.open', { leagueId, ...rules })
      await queryClient.invalidateQueries()
      navigate(`/lega/${leagueId}/riparazione`)
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
      setBusy(false)
    }
  }

  const file: SnapshotFile = detail.file
  const report = useMemo(() => snapshotReport(file), [file])
  const byTeam = useMemo(() => {
    const map = new Map<string, SnapshotFile['purchases']>()
    for (const bought of file.purchases) {
      map.set(bought.teamUuid, [...(map.get(bought.teamUuid) ?? []), bought])
    }
    return map
  }, [file])

  /**
   * Gli svincoli della riparazione, per squadra.
   *
   * Come `byTeam` qui sopra e per la stessa ragione: il file li porta in una
   * lista sola, e la schermata li mostra sotto la rosa di chi li ha fatti.
   */
  const releasedByTeam = useMemo(() => {
    const map = new Map<string, NonNullable<SnapshotFile['repair']>['releases']>()
    for (const r of file.repair?.releases ?? []) {
      map.set(r.teamUuid, [...(map.get(r.teamUuid) ?? []), r])
    }
    return map
  }, [file])

  const [saved, setSaved] = useState<string | null>(null)

  /**
   * Scarica la versione che si sta guardando.
   *
   * `detail.version` e non l'ultima: chi ha aperto la versione 1 dal selettore
   * si aspetta quella, e scaricare silenziosamente la 3 produrrebbe un file che
   * non corrisponde a quello che ha sullo schermo — con un'impronta diversa, che
   * è precisamente ciò che qualcuno confronterà.
   */
  async function download(kind: 'json' | 'xlsx'): Promise<void> {
    setBusy(true)
    setRefusal(null)
    setSaved(null)
    try {
      const done = await call(kind === 'json' ? 'snapshot.exportJson' : 'snapshot.exportXlsx', {
        leagueId,
        version: detail.version,
      })
      // Null è il dialogo annullato, che non è un errore e non merita una riga.
      if (done) setSaved(done.path)
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    } finally {
      setBusy(false)
    }
  }

  /** Riaprire è l'unica scrittura che l'invariante 13 lascia a lega chiusa. */
  async function reopen(): Promise<void> {
    setBusy(true)
    setRefusal(null)
    try {
      await call('snapshot.reopen', { leagueId })
      await queryClient.invalidateQueries()
    } catch (e) {
      setRefusal(e instanceof IpcError ? e.message : errorMessages.IPC_UNAVAILABLE())
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-screen min-h-0 flex-col">
      {/* «In cima, una barra che dice quale versione stai guardando.» §4.11 */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2 text-base">
        <h1 className="min-w-0 truncate font-display text-heading font-medium">
          {file.league.name}
        </h1>
        <span className="shrink-0 text-fg-muted">resoconto</span>
        {/*
          «firmato da PC di Edoardo» solo quando l'istanza ha un nome. Senza, la
          colonna ripiega sull'uuid — che è l'identità giusta nel file e una
          firma illeggibile in una barra: «firmato da 2ea2427e-a117-4962-…» non
          dice a nessuno chi ha chiuso l'asta. Il nome dell'installazione arriva
          con le impostazioni, T21; fino ad allora la riga si accorcia.
        */}
        <p className="min-w-0 text-fg-muted">
          Versione {detail.version} · {when(detail.createdAt)} ·{' '}
          {/* Un'impronta e non una cifra, quindi `figure-column` e non
              `Figure`: qui serve solo l'allineamento tabulare, perché due
              impronte si confrontano una sotto l'altra — questa e quella
              scritta nelle opzioni del selettore qui accanto. */}
          <span className="figure-column">{shortHash(detail.contentHash)}</span>
          {/* Senza `·`: i tre fatti uniti dal separatore sono versione, data e
              impronta, e il §4 li ferma a tre. La firma è il quarto, quindi si
              stacca con uno spazio invece di allungare la catena. */}
          {file.producedBy.label !== null && ` firmato da ${file.producedBy.label}`}
        </p>
        {versions.length > 1 && (
          <select
            className="ml-auto rounded-md border border-line bg-surface-panel px-2 py-0.5 text-base"
            value={chosen ?? versions[0].version}
            onChange={(e) => {
              // La riga «Salvato in …» parla del file appena scaricato, che è
              // quello di *quella* versione: lasciata sotto un'altra direbbe una
              // cosa falsa, e `Report` non si rimonta quando la versione scelta
              // è già in cache.
              setSaved(null)
              onChoose(window.Number(e.target.value))
            }}
          >
            {/*
              Data e impronta anche nelle opzioni. Il §4.11 esclude il confronto
              fra versioni proprio perché «l'elenco con data e impronta basta a
              capire quale sia l'ultima», e il §9 lo ripete come decisione presa:
              con la sola parola «Versione 2» per sapere quando è stata fatta la
              1 bisognava selezionarla, cioè cambiare quello che si sta guardando.
            */}
            {versions.map((v) => (
              <option key={v.uuid} value={v.version}>
                Versione {v.version} · {when(v.createdAt)} · {shortHash(v.contentHash)}
              </option>
            ))}
          </select>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
        {/* «I numeri che alla fine si guardano sempre.» */}
        <ul className="flex flex-wrap gap-x-8 gap-y-2 pb-4">
          <Stat
            label="giocatore più pagato"
            name={report.topPurchase?.playerName ?? null}
            figure={report.topPurchase?.price ?? null}
          />
          <Stat
            label="più speso in attacco"
            name={report.topAttack?.name ?? null}
            figure={report.topAttack?.byRole.A.spent ?? null}
          />
          <Stat
            label="più crediti in mano"
            name={report.richest?.name ?? null}
            figure={report.richest?.left ?? null}
          />
          {/* Solo quando c'è, e i due modi di non esserci sono entrambi
              legittimi: nessuna riparazione, o una in cui nessuno ha svincolato
              (§6 gesto 7). Un'etichetta con «nessuno» sotto direbbe che la
              statistica c'è ed è vuota, mentre qui la domanda non è stata
              nemmeno posta. */}
          {report.topRefunded !== null && (
            <Stat
              label="più crediti recuperati"
              name={report.topRefunded.name}
              figure={report.topRefunded.refunded}
            />
          )}
        </ul>

        <ul className="flex flex-col gap-3">
          {report.teams.map((team) => (
            <li key={team.uuid} className="border-b border-line pb-2">
              <header className="flex flex-wrap items-baseline gap-x-3 border-b border-line px-3 py-1.5">
                <h2 className="min-w-0 truncate text-base">{team.name}</h2>
                {team.manager !== null && (
                  <span className="text-sm text-fg-muted">{team.manager}</span>
                )}
                {/*
                  L'etichetta prima della cifra. «{n} spesi» concorda con
                  «crediti», che nella frase non c'è: una squadra con un solo
                  acquisto da un credito — la fine di ogni asta — leggeva «1
                  spesi». È l'ordine che usa già la board delle rose.

                  Con una riparazione i numeri sono tre — «spesi 415 · bruciati
                  23 · in mano 62» — e sommano al budget (la prova su
                  `conSvincoli` in `snapshot.test.ts`): il **rimborso non è un
                  addendo**, è la parte della spesa che si annulla, e sta sotto,
                  nel blocco degli svincoli. «bruciati» compare in ogni squadra
                  di un resoconto con `repair`, anche a zero; un resoconto senza
                  riparazione tiene i suoi due numeri esattamente com'erano,
                  perché la condizione è `file.repair` e non `hasRepair`.
                */}
                {/*
                  `money` conta al nuovo valore in 200ms, e in un resoconto in
                  sola lettura l'unico modo di cambiare valore è il selettore di
                  versione: si muovono le cifre cambiate e restano ferme le
                  altre, che è la domanda di chi guarda due cristallizzazioni
                  della stessa lega.

                  Il conteggio si vede però solo **tornando** su una versione
                  già in cache. Alla prima apertura di una versione la guardia
                  `isPending` in cima smonta `Report` mentre la query è in volo,
                  e `useCountUp` comincia dal valore corrente: al montaggio non
                  parte niente. Non è un difetto — contare ha senso solo dove
                  sullo schermo c'era un «prima», e lì non c'era.
                */}
                <span className="ml-auto text-base text-fg-muted">
                  spesi <Figure value={team.spent} kind="money" />
                  {file.repair !== undefined && (
                    <>
                      {' · bruciati '}
                      <Figure value={team.sunk} kind="money" />
                    </>
                  )}
                  {' · in mano '}
                  <Figure value={team.left} kind="money" />
                </span>
              </header>

              {/* «Spesa per reparto per squadra.» */}
              <ul className="flex flex-wrap gap-x-5 border-b border-line px-3 py-1 text-sm text-fg-muted">
                {/*
                  La spesa, e non anche il numero di giocatori. Il §4.11 chiede
                  «spesa per reparto per squadra» e i giocatori sono elencati due
                  righe sotto; scritti come «portieri 32 / 3» chiedevano per
                  giunta di indovinare, in un'app dove due numeri di fila
                  significano già altro — «9 difensori su 8».

                  Il tono più tenue del secondo numero passava per
                  `text-chalk-faint`, che **non esisteva**: fuori dai token di
                  Tailwind v4 non generava niente e non dava errore. Verificato
                  sul CSS costruito, zero occorrenze. Con i primitivi tolti dal
                  namespace in T25, un nome inventato così si comporta ancora
                  allo stesso modo — e adesso lo fanno anche `text-chalk-dim` e
                  compagni, che è il punto di averli tolti.
                */}
                {CLASSIC_ROLES.map((role) => (
                  <li key={role}>
                    {ROLE_LABELS[role]} <Figure value={team.byRole[role].spent} kind="money" />
                    {/* Solo dove uno svincolo ha bruciato qualcosa: con la
                        politica «tutto», o su un prezzo di 1 a «metà», il reparto
                        resta com'era, e il totale della squadra, sopra, lo scrive
                        comunque. `byRole[r].sunk` esiste perché P+D+C+A di
                        `spent` continui a sommare `spent` (§7 punto 3 della
                        spec): senza un lettore sarebbe un campo dichiarato e mai
                        usato. */}
                    {team.byRole[role].sunk > 0 && (
                      <>
                        {' · bruciati '}
                        <Figure value={team.byRole[role].sunk} kind="money" />
                      </>
                    )}
                  </li>
                ))}
              </ul>

              <ul className="px-3 py-1">
                {(byTeam.get(team.uuid) ?? []).map((bought) => (
                  <li key={bought.uuid} className="flex items-baseline gap-2 py-0.5 text-base">
                    <span className="w-4 shrink-0 text-fg-muted">{bought.slotRole}</span>
                    <span className="min-w-0 flex-1 truncate">{bought.playerName}</span>
                    {bought.playerTeam !== null && (
                      <span className="label shrink-0 text-micro text-fg-muted">
                        {bought.playerTeam}
                      </span>
                    )}
                    <Figure
                      value={bought.price}
                      kind="money"
                      className="w-10 shrink-0 text-right"
                    />
                  </li>
                ))}
                {(byTeam.get(team.uuid) ?? []).length === 0 && (
                  <li className="py-0.5 text-base text-fg-muted">Nessun acquisto.</li>
                )}
              </ul>

              {(releasedByTeam.get(team.uuid) ?? []).length > 0 && (
                <div className="border-t border-line px-3 py-1">
                  <h3 className="label pb-0.5 text-micro text-fg-muted">
                    svincolati nella riparazione
                  </h3>
                  <ul>
                    {(releasedByTeam.get(team.uuid) ?? []).map((r) => (
                      <li key={r.uuid} className="flex items-baseline gap-2 py-0.5 text-base">
                        <span className="w-4 shrink-0 text-fg-muted">{r.slotRole}</span>
                        <span className="min-w-0 flex-1 truncate">{r.playerName}</span>
                        {/* Il marchio è `REASON_LABELS.gone_from_serie_a`, e
                            l'altra ragione non ne porta nessuno: §10 della spec,
                            dove `still_in_serie_a` si legge «svincolato» e basta
                            — che è già quello che dice l'intestazione del
                            blocco. */}
                        {r.reason === 'gone_from_serie_a' && (
                          <span className="label shrink-0 text-micro text-fg-muted">
                            {REASON_LABELS.gone_from_serie_a}
                          </span>
                        )}
                        <span className="shrink-0 text-fg-muted">
                          pagato <Figure value={r.pricePaid} kind="money" /> · recuperati{' '}
                          <Figure value={r.refund} kind="money" />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      <footer className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-2">
        {/*
          «Due bottoni di export, Scarica XLSX e Scarica JSON, e uno secondario,
          Riapri per modifiche», §4.11. I due primari scaricano **la versione che
          stai guardando**, non l'ultima: il selettore accanto serve a questo.
        */}
        <button
          className="rounded-md border border-line bg-surface-raised px-3 py-1 text-base disabled:opacity-40"
          disabled={busy}
          onClick={() => void download('xlsx')}
        >
          Scarica XLSX
        </button>
        <button
          className="rounded-md border border-line bg-surface-raised px-3 py-1 text-base disabled:opacity-40"
          disabled={busy}
          onClick={() => void download('json')}
        >
          Scarica JSON
        </button>
        {saved !== null && <p className="text-sm text-fg-muted">Salvato in {saved}</p>}
        <p className="text-sm text-fg-muted">
          La prossima cristallizzazione creerà la versione {versions[0].version + 1}.
        </p>
        <div className="ml-auto flex items-center gap-3">
          {crystallised ? (
            <button
              className="rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg disabled:opacity-40"
              disabled={busy}
              onClick={() => void reopen()}
            >
              Riapri per modifiche
            </button>
          ) : (
            <p className="text-sm text-fg-muted">
              L’annata è aperta in revisione: questo è il resoconto di com’era.
            </p>
          )}
          {/*
            Il gesto 2 della spec §6: «Apri la riparazione di gennaio», accanto a
            «Riapri per modifiche».

            **Non sta dentro il ternario di `crystallised`, ed è voluto.** Il §6
            gesto 2 dice «visibile con almeno una versione cristallizzata, in
            `closed` o in `review`», e `crystallised` qui vuol dire soltanto
            `status === 'closed'`: legandolo a quello, il gesto sparirebbe su
            un'annata riaperta, che è uno dei due punti da cui la finestra si apre
            — `repair_window.opened_from` ha due valori proprio per questo, e serve
            all'annullamento, che deve rimettere lo stato esatto di prima.
            La condizione «almeno una versione cristallizzata» questa schermata la
            garantisce già da sé: `Report` si rende solo quando `snapshot.get` ha
            risposto non-null. Il rifiuto `REPAIR_NEEDS_SNAPSHOT` resta la guardia
            vera, nel servizio.

            Ternario e bottone stanno in un contenitore solo con `ml-auto`, e non
            `ml-auto` sui due rami: il piede va a capo, e due elementi fratelli
            possono andarci uno per volta.
          */}
          {hasRepair ? (
            <Link
              to={`/lega/${leagueId}/riparazione`}
              className="text-sm underline underline-offset-2 text-fg-muted hover:text-fg"
            >
              Vai alla riparazione
            </Link>
          ) : (
            <button
              className="rounded-md border border-line px-3 py-1 text-base text-fg-muted hover:text-fg disabled:opacity-40"
              disabled={busy}
              onClick={() => setOpening((open) => !open)}
            >
              Apri la riparazione di gennaio
            </button>
          )}
        </div>
        {refusal !== null && <p className="w-full text-base text-blocking">{refusal}</p>}
      </footer>

      {opening && (
        <RulesPanel
          purpose={{ kind: 'open', reportVersion: versions[0].version }}
          initial={{
            // Le tre risposte di partenza: il minimo dell'annata, e «metà» per
            // tutte e due le politiche. Non è un default nascosto — il contratto
            // di `repair.open` le pretende tutte e tre — è la posizione da cui il
            // dialogo parte, e la spec §6 gesto 3 precompila solo il minimo.
            minBid: annataMinBid,
            refundStillInSerieA: 'half',
            refundGoneFromSerieA: 'half',
          }}
          // Il prezzo più alto della versione che si sta guardando — l'ultima, a
          // meno che il selettore dica altro — che è la cifra che la spec chiede
          // per l'esempio: `snapshotReport` lo calcola già, ed è la stessa cifra
          // che la statistica «giocatore più pagato» stampa qui sopra.
          topPricePaid={report.topPurchase?.price ?? null}
          busy={busy}
          onSubmit={(rules) => void openRepair(rules)}
          onCancel={() => setOpening(false)}
        />
      )}
    </div>
  )
}

/**
 * Una statistica del resoconto: un'etichetta, chi la porta, e quanto — «più
 * speso in attacco: Real Fanta 218». La cifra dentro è un `Figure`, che è il
 * componente del §10; questo è il blocchetto che la incornicia.
 *
 * `null` non è un caso di scuola: una lega chiusa senza che nessuno abbia
 * comprato un attaccante non ha un «più speso in attacco», e scrivere «Real
 * Fanta · 0 crediti» sarebbe una risposta finta a una domanda senza risposta.
 * Il ternario resta anche adesso che `Figure` sa disegnare il vuoto da sé: qui a
 * mancare non è il numero ma la statistica intera, e un trattino lungo accanto a
 * un nome che non c'è sarebbe una riga rotta, non una risposta.
 */
function Stat({
  label,
  name,
  figure,
}: {
  label: string
  name: string | null
  figure: number | null
}): JSX.Element {
  return (
    <li>
      <div className="label text-micro text-fg-muted">{label}</div>
      <div className="text-base">
        {name === null || figure === null ? (
          <span className="text-fg-muted">nessuno</span>
        ) : (
          <>
            {/* Tutte le statistiche sono crediti — un prezzo, una spesa, un
                residuo e, dopo una riparazione, un rimborso — quindi `money`, e
                l'ambra la mette il componente. */}
            {name} <Figure value={figure} kind="money" />
          </>
        )}
      </div>
    </li>
  )
}
