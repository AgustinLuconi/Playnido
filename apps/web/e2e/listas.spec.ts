import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const shots = process.env.E2E_SHOTS

function tone(title: string, artist: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'e2e-')), `${title}.mp3`)
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=30'],
    ...['-metadata', `title=${title}`, '-metadata', `artist=${artist}`, path],
  ])
  return path
}

async function options(page: Page, title: string, action: string) {
  await page.getByRole('button', { name: `Opciones de ${title}` }).click()
  await page.getByRole('button', { name: action }).click()
}

test('buscar, favoritos, listas, cola e historial', async ({ page, request, baseURL }) => {
  // Una cuenta propia para no depender de lo que subieron las otras pruebas.
  const admin = { email: process.env.E2E_EMAIL ?? '', password: process.env.E2E_PASSWORD ?? '' }
  await request.post('/api/auth/login', { data: admin })
  const { url } = (await (await request.post('/api/invites')).json()) as { url: string }
  await page.goto(new URL(`/registro${new URL(url).search}`, baseURL).href)
  await page.getByLabel('Nombre').fill('Beto')
  await page.getByLabel('Email').fill(`beto-${Date.now()}@test.com`)
  await page.getByLabel('Contraseña').fill('una-clave-larga')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await page
    .getByTestId('archivos')
    .setInputFiles([tone('Tercera', 'Ana'), tone('Segunda', 'Ana'), tone('Canción', 'Dúo Ñandú')])
  await expect(page.getByText('0:30')).toHaveCount(3)

  await page.getByRole('searchbox').fill('nandu cancion')
  const found = page.getByRole('list', { name: 'Música encontrada' }).getByRole('listitem')
  await expect(found).toHaveCount(1)
  await page.getByRole('searchbox').fill('')

  await page.getByRole('button', { name: 'Favorito: Segunda' }).click()
  await options(page, 'Tercera', 'Agregar a una lista')
  await page.getByLabel('Lista nueva').fill('Asado')
  await page.getByRole('button', { name: 'Crear y agregar' }).click()
  await options(page, 'Canción', 'Agregar a una lista')
  await page.getByRole('button', { name: 'Asado' }).click()

  await page.getByRole('link', { name: 'Listas' }).click()
  await expect(page.getByRole('link', { name: 'Favoritos' })).toContainText('1 elemento')
  if (shots) await page.screenshot({ path: `${shots}/listas-1.png` })
  await page.getByRole('link', { name: 'Asado' }).click()
  const titles = page.getByRole('list', { name: 'Asado' }).locator('.font-semibold')
  await expect(titles).toHaveText(['Tercera', 'Canción'])
  await options(page, 'Canción', 'Subir en la lista')
  await expect(titles).toHaveText(['Canción', 'Tercera'])

  // Suena la lista y se le agrega algo de otro lado para que siga.
  await page.getByRole('button', { name: 'Reproducir', exact: true }).first().click()
  const player = page.getByRole('region', { name: 'Reproductor' })
  await expect(player.getByText('Canción')).toBeVisible()
  if (shots) await page.screenshot({ path: `${shots}/listas-2.png` })
  await page.goBack()
  await page.getByRole('link', { name: 'Favoritos' }).click()
  await options(page, 'Segunda', 'Reproducir a continuación')
  await player.getByRole('button', { name: 'Cola' }).click()
  const upcoming = page.getByRole('list', { name: 'Sigue' }).locator('.font-medium')
  await expect(upcoming).toHaveText(['Segunda', 'Tercera'])
  if (shots) await page.screenshot({ path: `${shots}/listas-3.png` })
  await page.getByRole('button', { name: 'Adelantar Tercera' }).click()
  await expect(upcoming).toHaveText(['Tercera', 'Segunda'])
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click()

  // Pasados diez segundos, queda en el historial.
  await page.getByRole('link', { name: 'Listas' }).click()
  await page.getByRole('link', { name: 'Historial' }).click()
  await expect(page.getByRole('list', { name: 'Historial' })).toContainText('Canción')
  await player.getByRole('button', { name: 'Siguiente' }).click()
  await expect(player.getByText('Tercera')).toBeVisible()
  await page.getByRole('button', { name: 'Borrar historial' }).click()
  await expect(page.getByText('Lo que escuches y veas')).toBeVisible()
})
