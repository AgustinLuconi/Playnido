# Playnido

Tu música y tus videos en un solo lugar, sin anuncios. Cada persona sube lo suyo, lo escucha desde cualquier navegador y, más adelante, publica lo que quiera.

Solo usa contenido propio, de licencia libre o subido por sus usuarios.

## Probarla en tu compu

Hace falta Docker. No se necesita cuenta en ningún servicio.

```bash
docker compose up --build -d
docker compose exec api media crear-admin --email vos@ejemplo.com --nombre "Tu nombre"
```

Abrí http://localhost:8080 y entrá con esa cuenta. Desde **Invitar** sacás enlaces para que otras personas creen la suya.

Para escuchar desde el celular en la misma red, cambiá `127.0.0.1:8080:80` por `8080:80` en `docker-compose.yml`, poné `APP_WEB_URL` con la IP de tu compu y abrí esa dirección en el teléfono.

## Cómo funciona

1. La web pide permiso para subir y manda el archivo directo al almacenamiento, con un enlace firmado que vence.
2. La API lo anota en una cola dentro de PostgreSQL.
3. El proceso `media worker` lo convierte con FFmpeg. La música en MP3 o AAC queda con su calidad original y lo demás pasa a AAC de 256 kbps. Los videos quedan en 720p y 480p, con el sonido aparte, en HLS. Después borra el original.
4. Al reproducir, la API revisa que sea tuyo y devuelve otro enlace firmado. En los videos el navegador elige la calidad según la conexión, y en solo audio baja nada más que el sonido.

| Carpeta | Qué hay |
| --- | --- |
| `apps/api` | FastAPI, SQLAlchemy, Alembic y el proceso de conversión |
| `apps/web` | React, TypeScript, Vite y Tailwind |

## Desarrollo sin Docker

Con PostgreSQL, FFmpeg, [uv](https://docs.astral.sh/uv/) y Node 22:

```bash
docker compose up -d db

cd apps/api
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload    # una terminal
uv run media worker                     # otra terminal

cd apps/web
npm install
npm run dev                             # http://localhost:5173
```

Pruebas:

```bash
cd apps/api && uv run pytest            # necesita una base "media_test"; la crea sola
cd apps/web && npm test
```

## Usar Cloudflare R2

Las variables están en `.env.example`. El bucket queda privado, y en su configuración de CORS hay que permitir la dirección de la web, porque el navegador sube y lee directo:

```json
[
  {
    "AllowedOrigins": ["https://tu-web"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["content-type", "range"],
    "ExposeHeaders": ["content-range", "content-length"],
    "MaxAgeSeconds": 3600
  }
]
```

El nombre de la app está en `apps/web/src/brand.ts`.

## Etapas

- [x] 1. Cuentas con invitación, subir música y escucharla
- [x] 2. Video, calidades y pasar a solo audio
- [ ] 3. Listas, cola, favoritos, historial y búsqueda
- [ ] 4. App Android: pantalla bloqueada, descargas y video flotante
- [ ] 5. Publicar, canales, reclamos, moderación y catálogo libre
- [ ] 6. Recomendaciones y letras
