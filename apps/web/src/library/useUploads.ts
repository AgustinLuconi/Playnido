import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef, useState } from 'react'
import { uploadFile } from '../lib/api.ts'

export interface Upload {
  id: number
  name: string
  progress: number
  error: string | null
}

/** Sube de a un archivo por vez: en el celular varias subidas juntas se cortan más. */
export function useUploads() {
  const queryClient = useQueryClient()
  const [uploads, setUploads] = useState<Upload[]>([])
  const nextId = useRef(0)
  const queue = useRef(Promise.resolve())

  const add = useCallback(
    (files: Iterable<File>) => {
      for (const file of files) {
        const id = nextId.current++
        const change = (data: Partial<Upload>) =>
          setUploads((all) => all.map((u) => (u.id === id ? { ...u, ...data } : u)))
        setUploads((all) => [...all, { id, name: file.name, progress: 0, error: null }])
        queue.current = queue.current.then(async () => {
          try {
            await uploadFile(file, (progress) => change({ progress }))
            await queryClient.invalidateQueries({ queryKey: ['library'] })
            setUploads((all) => all.filter((u) => u.id !== id))
          } catch (error) {
            change({ error: error instanceof Error ? error.message : 'No se pudo subir.' })
          }
        })
      }
    },
    [queryClient],
  )

  const dismiss = useCallback((id: number) => {
    setUploads((all) => all.filter((u) => u.id !== id))
  }, [])

  return { uploads, add, dismiss }
}
