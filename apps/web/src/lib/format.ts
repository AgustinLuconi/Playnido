export function formatTime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '0:00'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = String(total % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

export function formatSize(bytes: number): string {
  const mb = bytes / 1024 / 1024
  const format = (value: number, digits: number) =>
    value.toLocaleString('es-AR', { maximumFractionDigits: digits })
  return mb >= 1024 ? `${format(mb / 1024, 1)} GB` : `${format(mb, 0)} MB`
}
