import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api, type License, type MediaItem, type User, type Visibility } from '../lib/api.ts'
import { Link } from '../lib/Link.tsx'
import { Alert } from '../library/Alert.tsx'
import { Dialog } from '../library/Dialog.tsx'
import { LICENSES } from './licenses.ts'

const LEVELS: { value: Visibility; label: string; help: string }[] = [
  { value: 'private', label: 'Privado', help: 'Solo lo ves vos.' },
  { value: 'unlisted', label: 'Con enlace', help: 'Lo ve quien tenga el enlace.' },
  { value: 'public', label: 'Público', help: 'Aparece en Explorar y en tu canal.' },
]

export function PublishDialog({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const queryClient = useQueryClient()
  const user = queryClient.getQueryData<User | null>(['me'])
  const [visibility, setVisibility] = useState(item.visibility)
  const [license, setLicense] = useState<License>(item.license ?? 'own')
  const save = useMutation({
    mutationFn: (form: FormData) => {
      const get = (name: string) => String(form.get(name) ?? '').trim()
      if (visibility === 'private') return api.publish(item.id, { visibility })
      return api.publish(item.id, {
        visibility,
        license,
        description: get('description'),
        license_author: get('author') || undefined,
        license_source_url: get('source') || undefined,
        has_rights: form.has('rights'),
      })
    },
    onSuccess: async () => {
      await Promise.all(
        ['library', 'item', 'explore', 'channel'].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      )
      onClose()
    },
  })

  if (!user?.handle) {
    return (
      <Dialog title="Primero creá tu canal" onClose={onClose}>
        <p className="mt-3 text-soft">
          Es la página donde va a aparecer lo que publiques. Se arma con un nombre y una dirección.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn-quiet" onClick={onClose}>
            Ahora no
          </button>
          <Link to="/cuenta" className="btn-main" onNavigate={onClose}>
            Crear mi canal
          </Link>
        </div>
      </Dialog>
    )
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    save.mutate(new FormData(event.currentTarget))
  }
  const shared = visibility !== 'private'

  return (
    <Dialog title="Quién lo puede ver" onClose={onClose}>
      <form onSubmit={submit}>
        <p className="mt-1 truncate text-soft">{item.title}</p>
        <fieldset className="mt-3">
          <legend className="sr-only">Visibilidad</legend>
          {LEVELS.map(({ value, label, help }) => (
            <label key={value} className="flex min-h-12 items-start gap-3 py-2">
              <input
                type="radio"
                name="visibility"
                checked={visibility === value}
                onChange={() => setVisibility(value)}
                className="mt-1 size-5 accent-teal"
              />
              <span>
                <span className="block leading-tight font-semibold">{label}</span>
                <span className="text-sm text-soft">{help}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {shared && (
          <>
            <label className="mt-3 block font-medium">
              Descripción
              <textarea
                name="description"
                rows={3}
                maxLength={2000}
                defaultValue={item.description ?? ''}
                className="field py-2"
              />
            </label>
            <label className="mt-3 block font-medium">
              De quién es
              <select
                value={license}
                onChange={(event) => setLicense(event.target.value as License)}
                className="field"
              >
                {LICENSES.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {license !== 'own' && (
              <>
                <label className="mt-3 block font-medium">
                  Autor original
                  <input
                    name="author"
                    required
                    maxLength={200}
                    defaultValue={item.license_author ?? ''}
                    className="field"
                  />
                </label>
                <label className="mt-3 block font-medium">
                  Página de donde salió
                  <input
                    name="source"
                    type="url"
                    required
                    maxLength={500}
                    placeholder="https://"
                    defaultValue={item.license_source_url ?? ''}
                    className="field"
                  />
                </label>
              </>
            )}
            <label className="mt-4 flex items-start gap-3">
              <input type="checkbox" name="rights" required className="mt-1 size-5 accent-teal" />
              <span>
                Tengo derecho a publicarlo: la música, la letra, la imagen y todo lo que
                aparece.
              </span>
            </label>
          </>
        )}
        <Alert error={save.error} />
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn-quiet" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-main" disabled={save.isPending}>
            {shared && item.visibility === 'private' ? 'Publicar' : 'Guardar'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
