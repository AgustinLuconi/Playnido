import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'

const shots = process.env.E2E_SHOTS

function clip(name: string, title: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'e2e-')), name)
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25:duration=40'],
    ...['-f', 'lavfi', '-i', 'sine=frequency=330:duration=40', '-preset', 'ultrafast'],
    ...['-pix_fmt', 'yuv420p', '-metadata', `title=${title}`, path],
  ])
  return path
}

test('subir un video, cambiar la calidad, pasar a solo audio y seguir después', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('Email').fill(process.env.E2E_EMAIL ?? '')
  await page.getByLabel('Contraseña').fill(process.env.E2E_PASSWORD ?? '')
  await page.getByRole('button', { name: 'Entrar' }).click()

  const title = `Paseo ${Date.now()}`
  await page.getByTestId('archivos').setInputFiles(clip('paseo.mp4', title))
  await expect(page.getByText(/Preparando|En espera/)).toBeVisible()
  await page.getByRole('button', { name: `Reproducir ${title}` }).click({ timeout: 45_000 })

  const video = page.locator('video')
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  const width = () => video.evaluate((v: HTMLVideoElement) => v.videoWidth)
  await expect.poll(time).toBeGreaterThan(1)
  expect(await width()).toBeGreaterThan(0)
  if (shots) await page.screenshot({ path: `${shots}/5-video.png` })

  await page.getByLabel('Calidad').selectOption('720p')
  await expect.poll(width).toBe(1280)
  await page.getByLabel('Calidad').selectOption('480p')
  await expect.poll(width).toBe(854)

  // Solo audio: sigue desde el mismo punto y ya no baja la imagen.
  await page.getByRole('slider', { name: 'Posición' }).fill('20')
  await expect.poll(time).toBeGreaterThan(20)
  await page.getByRole('button', { name: 'Solo audio' }).click()
  await expect.poll(time).toBeGreaterThan(21)
  expect(await time()).toBeLessThan(30)
  expect(await width()).toBe(0)
  await expect(page.getByRole('region', { name: 'Video' })).toBeHidden()
  if (shots) await page.screenshot({ path: `${shots}/6-solo-audio.png` })

  await page.getByRole('button', { name: 'Ver video' }).click()
  await expect.poll(width).toBeGreaterThan(0)
  await expect.poll(time).toBeGreaterThan(21)
  // El botón atrás del celular achica el video y no sale de la página.
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Achicar video' })).toBeHidden()
  await expect(page).toHaveURL(/\/videos$/)
  if (shots) await page.screenshot({ path: `${shots}/7-chico.png` })
  await page.getByRole('button', { name: 'Pausar', exact: true }).click()
  const stopped = await time()

  // Al volver a entrar sigue donde quedó.
  await page.reload()
  await expect(page).toHaveURL(/\/videos$/)
  await page.getByRole('button', { name: `Reproducir ${title}` }).click()
  await expect.poll(time).toBeGreaterThan(stopped - 1)
  expect(await time()).toBeLessThan(stopped + 6)
})
