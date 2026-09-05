import { NavLink, Outlet } from 'react-router-dom'
import { useUpdateStatus } from './useUpdateStatus'

/**
 * Settings, the shell.
 *
 * Document 2 §3 assigns four sections — Data, Updates, Appearance, Backup —
 * and only two exist. Appearance and Backup stay announced and inactive, the
 * way the sidebar already does with league sections that are not ready:
 * calling them absent would be false, drawing them half-built would say they
 * are done.
 *
 * Of the Data section in §4.12, only the import half exists. The other
 * half — the API key with its remaining quota — is T19: there is no
 * `app.settings.*` channel and no settings table to hold a key in.
 *
 * It has no league: like Players, it sits outside the group of views a
 * league owns.
 */
export default function SettingsView(): JSX.Element {
  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <h1 className="font-display text-heading font-medium">Impostazioni</h1>

      <nav className="mt-4 flex gap-1 border-b border-line">
        <Tab to="dati" label="Dati" />
        <Tab to="aggiornamenti" label="Aggiornamenti" />
        <InactiveTab label="Aspetto" />
        <InactiveTab label="Backup" />
      </nav>

      <div className="mt-6">
        <Outlet />
      </div>
    </div>
  )
}

function Tab({ to, label }: { to: string; label: string }): JSX.Element {
  const status = useUpdateStatus()
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `-mb-px flex items-center gap-1.5 border-b-2 px-3 py-1.5 text-base ${
          isActive
            ? 'border-fg text-fg'
            : 'border-transparent text-fg-muted hover:text-fg'
        }`
      }
    >
      {label}
      {/* The same dot as the sidebar, and for the same reason: whoever lands
          here from the dot needs to see where to continue. */}
      {label === 'Aggiornamenti' && status.state === 'ready' && (
        <>
          <span className="inline-block size-1.5 shrink-0 rounded-full bg-fg" />
          <span className="sr-only"> — un aggiornamento è pronto</span>
        </>
      )}
    </NavLink>
  )
}

/**
 * Announced and inactive, like the not-yet-ready league sections in the
 * sidebar.
 *
 * `aria-disabled` and not color alone: on a `<span>` color is the entire
 * signal, and whoever can't see it gets nothing. `cursor-default` is not
 * needed — on a `<span>` it is already the default value, and the
 * hand-cursor rule lives once in `base.css` for whatever can be clicked.
 */
function InactiveTab({ label }: { label: string }): JSX.Element {
  return (
    <span
      aria-disabled="true"
      className="-mb-px border-b-2 border-transparent px-3 py-1.5 text-base text-fg-disabled"
    >
      {label}
      <span className="sr-only"> — non ancora disponibile</span>
    </span>
  )
}
