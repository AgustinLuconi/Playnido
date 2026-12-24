import { useQuery } from '@tanstack/react-query'
import { Flag, Link2, Pause, Pencil, Play } from 'lucide-react'
import { useState } from 'react'
import { api, type MediaItem, type User } from '../lib/api.ts'
import { Link } from '../lib/Link.tsx'
import { Alert } from '../library/Alert.tsx'
import { Cover } from '../library/Cover.tsx'
import { FavoriteButton } from '../library/FavoriteButton.tsx'
import { usePlayer } from '../player/PlayerContext.tsx'
import { LICENSES } from '../publish/licenses.ts'
import { PublishDialog } from '../publish/PublishDialog.tsx'
import { ReportDialog } from '../publish/ReportDialog.tsx'

const VISIBILITY = {
  private: 'Privado: solo lo ves vos.',
  unlisted: 'Lo ve quien tenga el enlace.',
  public: 'Público.',
}

export function ItemPage({ id, user }: { id: string; user: User | null }) {
  const player = usePlayer()
  const found = useQuery({ queryKey: ['item', id], queryFn: () => api.item(id) })
  const [dialog, setDialog] = useState<'publish' | 'report' | null>(null)
  const [copied, setCopied] = useState(false)

  if (found.isPending) return <p className="mt-8 text-soft">Cargando…</p>
  if (found.isError) {
    return (
      <div className="mt-8">
        <Alert error={found.error} />
      </div>
    )
  }
  const item = found.data
  const isCurrent = player.current?.id === id
  const onPlay = () => {
    if (!isCurrent) player.play([item], item)
    else if (item.kind === 'video' && !player.audioOnly) player.setExpanded(true)
    else player.toggle()
  }
  const share = async () => {
    await navigator.clipboard.writeText(new URL(`/ver/${id}`, location.href).href)
    setCopied(true)
  }

  return (
    <article className="mt-6 grid gap-6 md:grid-cols-[3fr_2fr] md:gap-10">
      <button
        type="button"
        disabled={item.status !== 'ready'}
        aria-label={`${isCurrent && player.playing && item.kind === 'audio' ? 'Pausar' : 'Reproducir'} ${item.title}`}
        onClick={onPlay}
        className={`group relative block w-full overflow-hidden rounded-xl bg-line ${item.kind === 'video' ? 'aspect-video' : 'aspect-square max-w-md'}`}
      >
        <Cover
          item={item}
          className={
            item.cover_url
              ? 'absolute inset-0 h-full w-full bg-black object-contain!'
              : 'absolute inset-0 m-auto h-3/5'
          }
        />
        <span className="absolute right-4 bottom-4 grid size-14 place-items-center rounded-full bg-teal text-on-teal">
          {isCurrent && player.playing ? (
            <Pause className="size-7 fill-current" />
          ) : (
            <Play className="size-7 translate-x-px fill-current" />
          )}
        </span>
      </button>

      <div className="min-w-0">
        <h1 className="text-3xl leading-tight font-bold tracking-tight wrap-anywhere">
          {item.title}
        </h1>
        {item.artist && <p className="mt-1 text-lg text-soft">{item.artist}</p>}
        {item.channel && item.published_at && (
          <p className="mt-2 text-soft">
            <Link
              to={`/c/${item.channel.handle}`}
              className="font-semibold text-ink underline decoration-yolk decoration-2 underline-offset-4"
            >
              {item.channel.name}
            </Link>
            {', '}
            {new Date(item.published_at).toLocaleDateString('es-AR', { dateStyle: 'long' })}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-1">
          {user && <FavoriteButton item={item} />}
          {item.visibility !== 'private' && (
            <button type="button" className="btn-quiet px-3" onClick={() => void share()}>
              <Link2 className="size-5" aria-hidden="true" />
              {copied ? 'Copiado' : 'Copiar enlace'}
            </button>
          )}
          {!item.mine && user && (
            <button type="button" className="btn-quiet px-3" onClick={() => setDialog('report')}>
              <Flag className="size-5" aria-hidden="true" />
              Denunciar
            </button>
          )}
        </div>
        {item.mine && (
          <p className="mt-3 flex flex-wrap items-center gap-x-3 text-soft">
            {VISIBILITY[item.visibility]}
            {item.status === 'ready' && (
              <button type="button" className="btn-quiet px-3" onClick={() => setDialog('publish')}>
                <Pencil className="size-4" aria-hidden="true" />
                Cambiar
              </button>
            )}
          </p>
        )}
        {item.description && (
          <p className="mt-4 max-w-[65ch] whitespace-pre-line wrap-anywhere">{item.description}</p>
        )}
        {item.visibility !== 'private' && <Credit item={item} />}
        {!item.mine && (
          <p className="mt-4 text-sm text-soft">
            ¿Usa algo tuyo sin permiso?{' '}
            <Link to={`/reclamo/${id}`} className="underline">
              Hacé un reclamo de derechos
            </Link>
          </p>
        )}
      </div>
      {dialog === 'publish' && <PublishDialog item={item} onClose={() => setDialog(null)} />}
      {dialog === 'report' && <ReportDialog item={item} onClose={() => setDialog(null)} />}
    </article>
  )
}

/** El crédito que piden las licencias Creative Commons: autor, licencia y de dónde salió. */
function Credit({ item }: { item: MediaItem }) {
  const license = LICENSES.find(({ value }) => value === item.license)
  if (!license?.url) return null
  return (
    <p className="mt-4 text-sm text-soft">
      De {item.license_author}, con licencia{' '}
      <a href={license.url} target="_blank" rel="noreferrer" className="underline">
        {license.label}
      </a>
      {item.license_source_url && (
        <>
          {'. '}
          <a href={item.license_source_url} target="_blank" rel="noreferrer nofollow" className="underline">
            Ver el original
          </a>
        </>
      )}
      . Lo convertimos para poder reproducirlo acá.
    </p>
  )
}
