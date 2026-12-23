import type { MediaItem } from './api.ts'

/** Sin mayúsculas ni tildes: "cancion" encuentra "Canción". */
export function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Cada palabra tiene que aparecer en el título, el artista o el álbum, en cualquier orden. */
export function search(items: MediaItem[], query: string): MediaItem[] {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return items.filter((item) => {
    const text = normalize([item.title, item.artist, item.album].filter(Boolean).join(' '))
    return words.every((word) => text.includes(word))
  })
}
