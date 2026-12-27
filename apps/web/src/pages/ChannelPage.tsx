import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type User } from '../lib/api.ts'
import { Link } from '../lib/Link.tsx'
import { Alert } from '../library/Alert.tsx'
import { Bird } from '../library/Bird.tsx'
import { birdTint } from '../library/Cover.tsx'
import { PublicList } from '../publish/PublicList.tsx'

export function ChannelPage({ handle, user }: { handle: string; user: User | null }) {
  const queryClient = useQueryClient()
  const channel = useQuery({
    queryKey: ['channel', handle],
    queryFn: () => api.channel(handle),
  })
  const media = useInfiniteQuery({
    queryKey: ['channel', handle, 'media'],
    queryFn: ({ pageParam }) => api.channelMedia(handle, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
    enabled: channel.isSuccess,
  })
  const follow = useMutation({
    mutationFn: (value: boolean) => api.setFollow(handle, value),
    onSuccess: () =>
      Promise.all(
        [['channel', handle], ['following'], ['explore', 'following']].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  })

  if (channel.isPending) return <p className="mt-8 text-soft">Cargando…</p>
  if (channel.isError) {
    return (
      <div className="mt-8">
        <Alert error={channel.error} />
      </div>
    )
  }
  const { name, bio, followers, following, mine } = channel.data
  return (
    <div>
      <div
        className="bird-tint flex items-start gap-4 rounded-3xl p-5 md:gap-6 md:p-8"
        style={birdTint(handle)}
      >
        <Bird id={handle} className="size-20 shrink-0 rounded-full bg-lift/60 md:size-28" />
        <div className="min-w-0 pt-1">
          <h1 className="text-3xl leading-tight font-bold tracking-tight wrap-anywhere">{name}</h1>
          <p>
            @{channel.data.handle}, {followers === 1 ? '1 seguidor' : `${followers} seguidores`}
          </p>
          {bio && <p className="mt-2 max-w-[60ch] whitespace-pre-line wrap-anywhere">{bio}</p>}
          <div className="mt-4">
            {mine ? (
              <Link to="/cuenta" className="btn bg-lift">
                Editar canal
              </Link>
            ) : user ? (
              <button
                type="button"
                aria-pressed={following}
                className={following ? 'btn bg-lift' : 'btn-main'}
                disabled={follow.isPending}
                onClick={() => follow.mutate(!following)}
              >
                {following ? 'Siguiendo' : 'Seguir'}
              </button>
            ) : (
              <Link to="/" className="btn-main">
                Entrar para seguir
              </Link>
            )}
          </div>
          <Alert error={follow.error} />
        </div>
      </div>
      <PublicList query={media} label={`Publicado por ${name}`} empty="Todavía no publicó nada." />
    </div>
  )
}
