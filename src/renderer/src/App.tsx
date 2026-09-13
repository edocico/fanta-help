import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { queryClient } from './lib/query'
import AppShell from './components/AppShell'
import AuctionView from './features/auction/AuctionView'
import ReviewView from './features/review/ReviewView'
import RepairView from './features/repair/RepairView'
import ReportView from './features/report/ReportView'
import RebuysView from './features/comparison/RebuysView'
import SpendingView from './features/comparison/SpendingView'
import Onboarding from './features/data/Onboarding'
import Home from './features/leagues/Home'
import LeagueView from './features/leagues/LeagueView'
import PairingView from './features/leagues/PairingView'
import Wizard from './features/leagues/Wizard'
import PlansView from './features/plans/PlansView'
import PlayersView from './features/players/PlayersView'
import DataSection from './features/settings/DataSection'
import SettingsView from './features/settings/SettingsView'
import UpdatesSection from './features/settings/UpdatesSection'
import TargetsView from './features/targets/TargetsView'
import { call } from './lib/ipc'
import { TooltipProvider } from './components/ui/tooltip'

/**
 * HashRouter, never BrowserRouter: the packaged app is loaded from a file://
 * URL, where there is no server to resolve path-based routes against.
 *
 * The routes are the map of document 2 §3: the home lists the leagues, the
 * wizard makes one, the league opens on its teams, and the players view is
 * reachable from anywhere because it does not belong to a league. Everything
 * hangs off one layout route, so the sidebar is mounted once and does not
 * remount — and its league selector does not flicker — when the view changes.
 */
export default function App(): JSX.Element {
  return (
    <QueryClientProvider client={queryClient}>
      {/* One provider for the whole application, and it has to be one: the 300ms
          grace of document 7 §10 — "dopo il primo popover i successivi si aprono
          senza attesa, così scorrere le intestazioni per impararle funziona" —
          is by definition the window *between tooltips of the same provider*.
          With a provider per tooltip, which is what the shadcn CLI generates, it
          would have nothing to count against and the line would be false while
          looking implemented. Above the router because the onboarding replaces
          the shell rather than nesting inside it, and §6 says "ovunque". */}
      <TooltipProvider>
        <HashRouter>
          <Routes>
            <Route element={<Start />}>
              <Route path="/" element={<Home />} />
              {/* Before the parametric one for a reader; the router ranks it first anyway. */}
              <Route path="/lega/nuova" element={<Wizard />} />
              {/* Lo stesso wizard con la lega già scelta: il parametro è l'id
                  della serie (`league_series`), non quello di un'annata. Tre
                  segmenti contro i due di `/lega/:id`, quindi le due rotte non
                  si contendono niente. */}
              <Route path="/lega/nuova/:seriesId" element={<Wizard />} />
              <Route path="/lega/:id" element={<LeagueView />} />
              {/* Facoltativa e fuori dalla barra laterale: esiste solo per
                  un'annata che ne ha una alle spalle. Vedi PairingView. */}
              <Route path="/lega/:id/appaiamento" element={<PairingView />} />
              <Route path="/lega/:id/obiettivi" element={<TargetsView />} />
              <Route path="/lega/:id/piani" element={<PlansView />} />
              <Route path="/lega/:id/asta" element={<AuctionView />} />
              <Route path="/lega/:id/revisione" element={<ReviewView />} />
              {/* La riparazione di gennaio, spec §6 gesto 5. Sta accanto alla
                  revisione e non alla vista d'asta perché la finestra vive
                  dentro `review`: aprirla su un'annata `closed` la riporta in
                  `review` (`openWindow` riusa `reopenInto`), e non aggiunge un
                  sesto stato. Rotta a tre segmenti come le altre, quindi non
                  contende niente a `/lega/nuova/:seriesId`. */}
              <Route path="/lega/:id/riparazione" element={<RepairView />} />
              <Route path="/lega/:id/spesa" element={<SpendingView />} />
              <Route path="/lega/:id/ricomprati" element={<RebuysView />} />
              <Route path="/lega/:id/resoconto" element={<ReportView />} />
              <Route path="/giocatori" element={<PlayersView />} />
              <Route path="/impostazioni" element={<SettingsView />}>
                {/* The index route goes to Updates and not Data, even though
                    §3 lists Data first: the sidebar entry carries a dot when
                    an update is ready, and landing anywhere else would
                    promise one thing and show another. */}
                <Route index element={<Navigate to="aggiornamenti" replace />} />
                <Route path="dati" element={<DataSection />} />
                <Route path="aggiornamenti" element={<UpdatesSection />} />
              </Route>
            </Route>
          </Routes>
        </HashRouter>
      </TooltipProvider>
    </QueryClientProvider>
  )
}

/**
 * Document 2 §4.1: onboarding "compare solo al primo avvio, o quando il database
 * non ha nessuna stagione". So the question is asked of the database, not
 * remembered as a flag — a flag would keep an app whose data was cleared out
 * sitting on an empty players view with no way back to the import.
 *
 * It replaces the whole frame rather than appearing inside it: a sidebar of
 * league sections around a screen that exists because there is no data yet would
 * be offering rooms that lead nowhere.
 */
function Start(): JSX.Element | null {
  // The same query the players view and the wizard run, on the same key: one
  // call, one cache entry, one answer. Read twice through `useState` and
  // `useEffect` the two would drift apart the day something reimports.
  const seasons = useQuery({ queryKey: ['dataset.list'], queryFn: () => call('dataset.list') })

  if (seasons.isPending) return null
  // A failing channel is not "no seasons": showing the onboarding here would
  // invite an import that cannot work either. The views inside report it.
  if (!seasons.isError && seasons.data.length === 0) {
    return <Onboarding onDone={() => void seasons.refetch()} />
  }
  return <AppShell />
}
