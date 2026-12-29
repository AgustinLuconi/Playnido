import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const shots = process.env.E2E_SHOTS

function tone(title: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'e2e-')), 'tema.mp3')
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=30', '-metadata', `title=${title}`],
    path,
  ])
  return path
}

const time = (page: Page) =>
  page.locator('video').evaluate((media: HTMLVideoElement) => media.currentTime)

test('publicar, descubrir, seguir, reclamar y moderar', async ({ page, browser }) => {
  const stamp = Date.now()
  const title = `Vals del nido ${stamp}`
  const handle = `eva_${stamp}`

  // Quien administra invita a Eva.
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

  const evaContext = await browser.newContext()
  const eva = await evaContext.newPage()
  await eva.goto(invite.pathname + invite.search)
  await eva.getByLabel('Nombre').fill('Eva')
  await eva.getByLabel('Email').fill(`eva-${stamp}@test.com`)
  await eva.getByLabel('Contraseña').fill('una-clave-larga')
  await eva.getByRole('checkbox').check()
  await eva.getByRole('button', { name: 'Crear cuenta' }).click()
  await eva.getByTestId('archivos').setInputFiles(tone(title))
  await expect(eva.getByText('0:30')).toBeVisible()

  // Para publicar primero hace falta un canal.
  await eva.getByRole('button', { name: `Opciones de ${title}` }).click()
  await eva.getByRole('button', { name: 'Publicar' }).click()
  await eva.getByRole('link', { name: 'Crear mi canal' }).click()
  await eva.getByLabel('Nombre').fill('Eva de Uco')
  await eva.getByLabel('Dirección').fill(handle)
  await eva.getByLabel('Sobre vos').fill('Valses hechos en casa.')
  await eva.getByRole('button', { name: 'Crear canal' }).click()
  await expect(eva.getByText('Guardado')).toBeVisible()
  await eva.getByRole('link', { name: 'Música' }).click()
  await eva.getByRole('button', { name: `Opciones de ${title}` }).click()
  await eva.getByRole('button', { name: 'Publicar' }).click()
  await eva.getByRole('radio', { name: /Público/ }).check()
  await eva.getByLabel('Descripción').fill('Grabado un domingo.')
  await eva.getByRole('checkbox', { name: /Tengo derecho/ }).check()
  if (shots) await eva.screenshot({ path: `${shots}/10-publicar.png` })
  await eva.getByRole('button', { name: 'Publicar' }).click()
  await expect(eva.getByRole('dialog')).toHaveCount(0)

  // Quien administra lo encuentra, lo escucha, lo guarda y sigue el canal.
  await page.getByRole('link', { name: 'Explorar' }).click()
  await page.getByRole('searchbox').fill(`VALS ${stamp}`)
  await expect(page.getByRole('listitem')).toHaveCount(1)
  if (shots) await page.screenshot({ path: `${shots}/11-explorar.png` })
  await page.getByRole('button', { name: `Reproducir ${title}` }).click()
  await expect.poll(() => time(page)).toBeGreaterThan(1)
  await page.getByRole('button', { name: `Favorito: ${title}` }).click()
  await page.getByRole('link', { name: 'Eva de Uco' }).click()
  await page.getByRole('button', { name: 'Seguir' }).click()
  await expect(page.getByText('1 seguidor')).toBeVisible()
  if (shots) await page.screenshot({ path: `${shots}/12-canal.png` })
  expect(await time(page)).toBeGreaterThan(1) // Cambiar de página no corta lo que suena.
  await page.getByRole('link', { name: 'Listas' }).click()
  await page.getByRole('link', { name: /Favoritos/ }).click()
  await expect(page.getByRole('list', { name: 'Favoritos' }).getByText(title)).toBeVisible()

  // Alguien sin cuenta lo escucha con el enlace y hace un reclamo.
  const guestContext = await browser.newContext()
  const guest = await guestContext.newPage()
  await guest.goto(`/c/${handle}`)
  await guest.getByRole('button', { name: `Opciones de ${title}` }).click()
  await guest.getByRole('button', { name: 'Ver detalles' }).click()
  await expect(guest.getByText('Grabado un domingo.')).toBeVisible()
  await guest.getByRole('button', { name: `Reproducir ${title}` }).click()
  await expect.poll(() => time(guest)).toBeGreaterThan(1)
  if (shots) await guest.screenshot({ path: `${shots}/13-detalle.png` })
  const address = guest.url()
  await guest.getByRole('link', { name: 'Hacé un reclamo de derechos' }).click()
  await guest.getByLabel('Nombre y apellido').fill('Rita Paredes')
  await guest.getByLabel('Email').fill('reclamo@test.com')
  await guest.getByLabel('Qué obra es').fill('El vals completo, que grabé en 1990.')
  await guest.getByRole('checkbox').check()
  await guest.getByRole('button', { name: 'Enviar reclamo' }).click()
  await expect(guest.getByText('Recibimos tu reclamo')).toBeVisible()

  // Se da de baja: ya no se ve, y a Eva le llega el aviso y contesta.
  await page.getByRole('button', { name: 'Tu cuenta' }).click()
  await page.getByRole('link', { name: 'Moderación' }).click()
  const claim = page
    .getByRole('region', { name: 'Reclamos de derechos' })
    .getByRole('listitem')
    .filter({ hasText: title })
  await expect(claim).toContainText('Rita Paredes')
  if (shots) await page.screenshot({ path: `${shots}/14-moderacion.png` })
  await claim.getByRole('button', { name: 'Dar de baja' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Dar de baja' }).click()
  await expect(claim).toHaveCount(0)
  await guest.goto(address)
  await expect(guest.getByRole('alert')).toBeVisible()

  await eva.reload()
  await expect(eva.getByText('Dado de baja')).toBeVisible()
  await eva.getByRole('button', { name: `Opciones de ${title}` }).click()
  await eva.getByRole('button', { name: 'Ver el reclamo y contestar' }).click()
  await expect(eva.getByText('El vals completo, que grabé en 1990.')).toBeVisible()
  await expect(eva.getByText('Rita Paredes')).toHaveCount(0)
  if (shots) await eva.screenshot({ path: `${shots}/15-reclamo.png` })
  await eva.getByLabel('Por qué tenés derecho').fill('Lo compuse y lo grabé yo.')
  await eva.getByRole('button', { name: 'Enviar' }).click()
  await expect(eva.getByText('Ya contestaste el reclamo.')).toBeVisible()

  // Le dan la razón y vuelve a estar publicado.
  await page.reload()
  await expect(claim).toContainText('Lo compuse y lo grabé yo.')
  await claim.getByRole('button', { name: 'Volver a publicar' }).click()
  await expect(claim).toHaveCount(0)
  await guest.reload()
  await expect(guest.getByRole('heading', { name: title })).toBeVisible()

  await evaContext.close()
  await guestContext.close()
})
