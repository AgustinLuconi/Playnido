const SIDE = 1280

/** La foto elegida, achicada y derecha: así sube rápido aunque venga de la cámara. */
export async function shrinkImage(file: Blob): Promise<Blob> {
  const unreadable = new Error('No pudimos leer esa imagen. Probá con una JPG, PNG o WEBP.')
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw unreadable
  })
  const scale = Math.min(1, SIDE / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(picture.width * scale))
  canvas.height = Math.max(1, Math.round(picture.height * scale))
  const pen = canvas.getContext('2d')
  if (!pen) throw unreadable
  // JPEG no tiene transparencia: sin esto quedaría negra.
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((image) => (image ? resolve(image) : reject(unreadable)), 'image/jpeg', 0.9),
  )
}
