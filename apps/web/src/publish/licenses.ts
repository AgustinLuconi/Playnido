import type { License, ReportReason } from '../lib/api.ts'

export const LICENSES: { value: License; label: string; url?: string }[] = [
  { value: 'own', label: 'Lo hice yo, o tengo permiso' },
  { value: 'cc_by', label: 'Creative Commons BY', url: 'https://creativecommons.org/licenses/by/4.0/deed.es' },
  { value: 'cc_by_sa', label: 'Creative Commons BY-SA', url: 'https://creativecommons.org/licenses/by-sa/4.0/deed.es' },
  { value: 'cc0', label: 'Dominio público (CC0)', url: 'https://creativecommons.org/publicdomain/zero/1.0/deed.es' },
]

export const REASONS: Record<ReportReason, string> = {
  minors: 'Pone en riesgo a menores',
  sexual: 'Contenido sexual',
  violence: 'Violencia',
  hate: 'Odio o acoso',
  spam: 'Engaño o spam',
  other: 'Otra cosa',
}
