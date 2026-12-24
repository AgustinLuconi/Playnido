import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { api, type Account, type Claim, type Decision, type MediaItem } from '../lib/api.ts'
import { formatSize } from '../lib/format.ts'
import { Link } from '../lib/Link.tsx'
import { Alert } from '../library/Alert.tsx'
import { Cover } from '../library/Cover.tsx'
import { Dialog } from '../library/Dialog.tsx'
import { REASONS } from '../publish/licenses.ts'

const date = (value: string) => new Date(value).toLocaleDateString('es-AR')

/** Denuncias, reclamos y cuentas. Solo la ve quien administra. */
export function AdminPage() {
  const queue = useQuery({ queryKey: ['queue'], queryFn: api.queue })
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: api.accounts })
  // Varias denuncias de lo mismo se deciden juntas.
  const reported = Object.values(Object.groupBy(queue.data?.reports ?? [], (r) => r.item.id))
  const claims = queue.data?.claims ?? []

  return (
    <div className="mt-8 space-y-12">
      <h1 className="text-3xl font-bold tracking-tight">Moderación</h1>
      <Alert error={queue.error} />
      <Section title="Reclamos de derechos" empty={queue.isSuccess && !claims.length}>
        {claims.map((claim) => (
          <ClaimRow key={claim.id} claim={claim} />
        ))}
      </Section>
      <Section title="Denuncias" empty={queue.isSuccess && !reported.length}>
        {reported.map((reports) => {
          const item = reports?.[0]?.item
          if (!item || !reports) return null
          return (
            <Case
              key={item.id}
              item={item}
              title={item.title}
              keepLabel="Dejar"
              decide={(decision) => api.decideReports(item.id, decision)}
            >
              <ul className="mt-2 list-disc pl-5">
                {reports.map((report) => (
                  <li key={report.id} className="wrap-anywhere">
                    {REASONS[report.reason]}, {date(report.created_at)}
                    {report.details && `: ${report.details}`}
                  </li>
                ))}
              </ul>
            </Case>
          )
        })}
      </Section>
      <Section title="Cuentas" empty={false}>
        <Alert error={accounts.error} />
        {accounts.data?.map((account) => (
          <AccountRow key={account.id} account={account} />
        ))}
      </Section>
    </div>
  )
}

function Section({
  title,
  empty,
  children,
}: {
  title: string
  empty: boolean
  children: ReactNode
}) {
  return (
    <section aria-label={title}>
      <h2 className="text-xl font-semibold">{title}</h2>
      {empty ? <p className="mt-2 text-soft">No hay nada para revisar.</p> : <ul>{children}</ul>}
    </section>
  )
}

function ClaimRow({ claim }: { claim: Claim }) {
  const answered = claim.status === 'answered'
  return (
    <Case
      item={claim.item}
      title={claim.item_title}
      keepLabel={answered ? 'Volver a publicar' : 'Rechazar reclamo'}
      decide={(decision) => api.decideClaim(claim.id, decision)}
    >
      <p className="mt-2 wrap-anywhere">
        {claim.claimant_name} ({claim.claimant_email}), {date(claim.created_at)}
      </p>
      <p className="mt-1 whitespace-pre-line wrap-anywhere">{claim.work}</p>
      {/* No es un enlace a propósito: lo escribió alguien de afuera. */}
      {claim.work_url && <p className="mt-1 text-sm text-soft wrap-anywhere">{claim.work_url}</p>}
      {claim.answer && (
        <p className="mt-2 border-l-4 border-yolk pl-3 whitespace-pre-line wrap-anywhere">
          Quien lo subió contestó: {claim.answer}
        </p>
      )}
      <p className="mt-2 text-sm text-soft">
        Bajas por reclamos de esta cuenta: {claim.strikes}
      </p>
    </Case>
  )
}

function Case({
  item,
  title,
  keepLabel,
  decide,
  children,
}: {
  item: MediaItem | null
  title: string
  keepLabel: string
  decide: (decision: Decision) => Promise<void>
  children: ReactNode
}) {
  const queryClient = useQueryClient()
  const [removing, setRemoving] = useState(false)
  const act = useMutation({
    mutationFn: decide,
    onSuccess: () =>
      Promise.all(
        ['queue', 'accounts', 'explore', 'channel', 'item', 'library'].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      ),
  })
  return (
    <li className="flex gap-4 border-b border-line py-5">
      {item && <Cover item={item} className="size-14 shrink-0" />}
      <div className="min-w-0 flex-1">
        {item ? (
          <Link to={`/ver/${item.id}`} className="font-semibold underline wrap-anywhere">
            {title}
          </Link>
        ) : (
          <p className="font-semibold wrap-anywhere">{title} (ya no está)</p>
        )}
        {children}
        <Alert error={act.error} />
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn bg-line"
            disabled={act.isPending}
            onClick={() => act.mutate({ action: 'keep' })}
          >
            {keepLabel}
          </button>
          <button
            type="button"
            className="btn bg-alert text-lift"
            disabled={act.isPending}
            onClick={() => setRemoving(true)}
          >
            Dar de baja
          </button>
        </div>
      </div>
      {removing && (
        <Dialog title={`Dar de baja “${title}”`} onClose={() => setRemoving(false)}>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              const reason = String(new FormData(event.currentTarget).get('reason')).trim()
              setRemoving(false)
              act.mutate({ action: 'remove', reason: reason || undefined })
            }}
          >
            <label className="mt-4 block font-medium">
              Motivo para quien lo subió (opcional)
              <textarea name="reason" rows={3} maxLength={500} className="field py-2" />
            </label>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className="btn-quiet" onClick={() => setRemoving(false)}>
                Cancelar
              </button>
              <button className="btn bg-alert text-lift">Dar de baja</button>
            </div>
          </form>
        </Dialog>
      )}
    </li>
  )
}

function AccountRow({ account }: { account: Account }) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const change = useMutation({
    mutationFn: (data: { is_active?: boolean; quota_mb?: number }) =>
      api.changeAccount(account.id, data),
    onSuccess: async () => {
      setEditing(false)
      await queryClient.invalidateQueries({ queryKey: ['accounts'] })
    },
  })
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-3">
      <div className="min-w-0 flex-1 basis-56">
        <p className="truncate font-semibold">
          {account.name}
          {!account.is_active && <span className="text-alert"> (bloqueada)</span>}
        </p>
        <p className="text-sm text-soft wrap-anywhere">{account.email}</p>
        <p className="text-sm text-soft">
          {formatSize(account.used_bytes)} de {formatSize(account.quota_mb * 1024 * 1024)}
          {account.strikes > 0 && `, ${account.strikes} bajas por reclamos`}
        </p>
      </div>
      <button type="button" className="btn-quiet px-4" onClick={() => setEditing(true)}>
        Cambiar espacio
      </button>
      {account.role !== 'admin' && (
        <button
          type="button"
          className="btn-quiet px-4"
          disabled={change.isPending}
          onClick={() => change.mutate({ is_active: !account.is_active })}
        >
          {account.is_active ? 'Bloquear' : 'Desbloquear'}
        </button>
      )}
      <Alert error={change.error} />
      {editing && (
        <Dialog title={`Espacio de ${account.name}`} onClose={() => setEditing(false)}>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              change.mutate({ quota_mb: Number(new FormData(event.currentTarget).get('mb')) })
            }}
          >
            <label className="mt-4 block font-medium">
              Megas
              <input
                name="mb"
                type="number"
                required
                min={0}
                max={1_000_000}
                defaultValue={account.quota_mb}
                className="field"
              />
            </label>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className="btn-quiet" onClick={() => setEditing(false)}>
                Cancelar
              </button>
              <button className="btn-main" disabled={change.isPending}>
                Guardar
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </li>
  )
}
