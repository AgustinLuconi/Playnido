import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'

const shots = process.env.E2E_SHOTS

function tone(title: string, artist: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'e2e-')), 'tema.mp3')
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=40'],
    ...['-metadata', `title=${title}`, '-metadata', `artist=${artist}`, path],
  ])
  return path
}

const LYRICS = `[ti:Tonada]
[00:00.50]Baja el agua por la acequia
[00:20.00]y la tarde se demora
[00:30.00]en el patio de la casa`

test('letra que acompaña, para vos y seguir con parecidos', async ({ page, browser }) => {
  const stamp = Date.now()
  const first = `Tonada de la acequia ${stamp}`
  const second = `Tonada del patio ${stamp}`
  await page.goto('/')
  await page.getByLabel('Email').fill(process.env.E2E_EMAIL ?? '')
  await page.getByLabel('Contraseña').fill(process.env.E2E_PASSWORD ?? '')
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.getByRole('button', { name: 'Tu cuenta' }).click()
  await page.getByRole('button', { name: 'Invitar' }).click()
  const link = page.getByLabel('Enlace de invitación')
  await expect(link).toHaveValue(/invitacion=/)
  const invite = new URL(await link.inputValue())
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click()

  const context = await browser.newContext()
  const fede = await context.newPage()
  await fede.goto(invite.pathname + invite.search)
  await fede.getByLabel('Nombre').fill('Fede')
  await fede.getByLabel('Email').fill(`fede-${stamp}@test.com`)
  await fede.getByLabel('Contraseña').fill('una-clave-larga')
  await fede.getByRole('checkbox').check()
  await fede.getByRole('button', { name: 'Crear cuenta' }).click()
  const artist = `Los ${stamp}`
  await fede.getByTestId('archivos').setInputFiles([tone(first, artist), tone(second, artist)])
  await expect(fede.getByText('0:40')).toHaveCount(2)

  // Agrega la letra y, al reproducir, la línea que va queda marcada.
  await fede.getByRole('button', { name: `Opciones de ${first}` }).click()
  await fede.getByRole('button', { name: 'Agregar la letra' }).click()
  await fede.locator('dialog input[type=file]').setInputFiles({
    name: 'tonada.lrc',
    mimeType: 'text/plain',
    buffer: Buffer.from(LYRICS),
  })
  await expect(fede.getByText('Tiene tiempos')).toBeVisible()
  await fede.getByRole('button', { name: 'Guardar' }).click()
  await expect(fede.getByRole('dialog')).toHaveCount(0)
  await fede.getByRole('button', { name: `Reproducir ${first}` }).click()
  await fede.getByRole('button', { name: 'Agrandar reproductor' }).click()
  await fede.getByRole('button', { name: 'Letra', exact: true }).click()
  const lyrics = fede.getByRole('region', { name: 'Letra' })
  const now = lyrics.locator('[aria-current]')
  await expect(now).toHaveText('Baja el agua por la acequia')
  await lyrics.getByRole('button', { name: 'y la tarde se demora' }).click()
  await expect(now).toHaveText('y la tarde se demora')
  if (shots) await fede.screenshot({ path: `${shots}/16-letra.png` })
  await lyrics.getByRole('button', { name: 'Cerrar letra' }).click()

  // Publica los dos.
  const api = context.request
  const channel = { handle: `fede_${stamp}`, name: 'Fede del valle', bio: '' }
  expect((await api.put('/api/channel', { data: channel })).ok()).toBe(true)
  const { items } = (await (await api.get('/api/media')).json()) as { items: { id: string }[] }
  for (const { id } of items) {
    const data = { visibility: 'public', license: 'own', has_rights: true }
    expect((await api.put(`/api/media/${id}/publication`, { data })).ok()).toBe(true)
  }

  // A otra persona se lo recomienda, y al terminar sigue con el otro.
  await page.getByRole('link', { name: 'Explorar' }).click()
  await expect(page.getByRole('button', { name: 'Para vos' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByText(second)).toBeVisible()
  if (shots) await page.screenshot({ path: `${shots}/17-para-vos.png` })
  await page.getByRole('searchbox').fill(first)
  await expect(page.getByRole('list', { name: 'Publicado' }).getByRole('listitem')).toHaveCount(1)
  await page.getByRole('button', { name: `Reproducir ${first}` }).click()
  await page.getByRole('button', { name: 'Cola' }).click()
  await expect(
    page.getByRole('list', { name: 'Sigue' }).getByRole('listitem').first(),
  ).toContainText(second)
  await context.close()
})
