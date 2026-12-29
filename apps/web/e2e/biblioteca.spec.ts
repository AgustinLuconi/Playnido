import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'

const email = process.env.E2E_EMAIL ?? ''
const password = process.env.E2E_PASSWORD ?? ''
const shots = process.env.E2E_SHOTS

function tone(name: string, frequency: number, title: string, artist: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'e2e-')), name)
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=${frequency}:duration=20`],
    ...['-metadata', `title=${title}`, '-metadata', `artist=${artist}`, path],
  ])
  return path
}

function picture(name: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'e2e-')), name)
  const source = ['-f', 'lavfi', '-i', 'mandelbrot=s=1600x1200', '-frames:v', '1']
  execFileSync('ffmpeg', ['-v', 'error', ...source, path])
  return path
}

test('invitar, crear la cuenta, subir y escuchar', async ({ page, browser }) => {
  await page.goto('/')
  if (shots) await page.screenshot({ path: `${shots}/1-entrar.png` })
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Contraseña').fill(password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.getByRole('button', { name: 'Tu cuenta' }).click()
  await page.getByRole('button', { name: 'Invitar' }).click()
  const link = page.getByLabel('Enlace de invitación')
  await expect(link).toHaveValue(/invitacion=/)
  const invite = new URL(await link.inputValue())

  // La persona invitada, en otro navegador.
  const context = await browser.newContext()
  const guest = await context.newPage()
  await guest.goto(invite.pathname + invite.search)
  await guest.getByLabel('Nombre').fill('Ana')
  await guest.getByLabel('Email').fill(`ana-${Date.now()}@test.com`)
  await guest.getByLabel('Contraseña').fill('una-clave-larga')
  await guest.getByRole('checkbox').check()
  await guest.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(guest.getByText('Todavía no subiste música.')).toBeVisible()
  if (shots) await guest.screenshot({ path: `${shots}/2-vacia.png` })

  await guest
    .getByTestId('archivos')
    .setInputFiles([
      tone('uno.mp3', 330, 'Zamba del nido', 'Los de Uco'),
      tone('dos.flac', 440, 'Cueca larga', 'Dúo La Consulta'),
      tone('tres.ogg', 550, 'Tonada de abril', 'Ana'),
    ])
  await expect(guest.getByText('0:20')).toHaveCount(3)

  await guest.getByRole('button', { name: 'Reproducir Cueca larga' }).click()
  const audio = guest.locator('video')
  await expect.poll(() => audio.evaluate((a: HTMLVideoElement) => a.currentTime)).toBeGreaterThan(1)
  const player = guest.getByRole('region', { name: 'Reproductor' })
  await expect(player.getByText('Cueca larga')).toBeVisible()
  if (shots) await guest.screenshot({ path: `${shots}/3-sonando.png` })

  // Adelantar pide solo una parte del archivo y sigue sonando desde ahí.
  await player.getByLabel('Posición').fill('15')
  await expect
    .poll(() => audio.evaluate((a: HTMLVideoElement) => a.currentTime))
    .toBeGreaterThan(15.5)

  // Al terminar pasa solo al siguiente (la lista va de lo más nuevo a lo más viejo).
  await expect(player.getByText('Zamba del nido')).toBeVisible()
  await player.getByRole('button', { name: 'Pausar' }).click()
  expect(await audio.evaluate((a: HTMLVideoElement) => a.paused)).toBe(true)

  await guest.getByRole('button', { name: 'Opciones de Zamba del nido' }).click()
  await guest.getByRole('button', { name: 'Editar o borrar' }).click()
  await guest.getByLabel('Título').fill('Zamba nueva')
  if (shots) await guest.screenshot({ path: `${shots}/4-editar.png` })
  await guest.getByRole('button', { name: 'Guardar' }).click()
  await expect(player.getByText('Zamba nueva')).toBeVisible()

  // Una imagen propia, y después sin ninguna: vuelve su pájaro.
  const options = guest.getByRole('button', { name: 'Opciones de Zamba nueva' })
  const covers = player.locator('img[src*="/cover-"]')
  await options.click()
  await guest.getByRole('button', { name: 'Cambiar imagen' }).click()
  await guest.getByLabel('Elegir imagen').setInputFiles(picture('tapa.png'))
  await expect(guest.getByAltText('La imagen elegida')).toBeVisible()
  if (shots) await guest.screenshot({ path: `${shots}/5-imagen.png` })
  await guest.getByRole('button', { name: 'Guardar' }).click()
  await expect(covers).toHaveCount(1)
  await expect
    .poll(() => covers.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0)
  await options.click()
  await guest.getByRole('button', { name: 'Cambiar imagen' }).click()
  await guest.getByRole('button', { name: 'Quitar imagen' }).click()
  await expect(covers).toHaveCount(0)

  await options.click()
  await guest.getByRole('button', { name: 'Editar o borrar' }).click()
  await guest.getByRole('button', { name: 'Borrar' }).click()
  await guest.getByRole('button', { name: 'Borrar' }).click()
  await expect(guest.getByText('Zamba nueva')).toHaveCount(0)
  await expect(player).toHaveCount(0)

  // Lo de Ana no aparece en la otra cuenta.
  await page.reload()
  await expect(page.getByRole('link', { name: 'Música' })).toBeVisible()
  await expect(page.getByText('Cueca larga')).toHaveCount(0)

  await guest.getByRole('button', { name: 'Tu cuenta' }).click()
  await guest.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(guest.getByRole('heading', { name: 'Entrá a tu cuenta' })).toBeVisible()
  await context.close()
})
