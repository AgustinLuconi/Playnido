# Playnido

Tu música y tus videos en un solo lugar, sin anuncios. Cada persona sube lo suyo, lo escucha desde donde quiera y publica en su canal lo que quiera compartir.

Solo usa contenido propio, de licencia libre o subido por sus usuarios.

## Probarla en tu compu

Hace falta Docker. No se necesita cuenta en ningún servicio.

```bash
docker compose up --build -d
docker compose exec api media crear-admin --email vos@ejemplo.com --nombre "Tu nombre"
```

Abrí http://localhost:8080 y entrá con esa cuenta. Tocá tu pájaro (**Tu cuenta**) y desde **Invitar** sacás enlaces para que otras personas creen la suya.

## Publicar

Todo lo que se sube es privado. Para compartirlo hay que crear un canal, elegir quién lo ve (**Con enlace** o **Público**), decir de quién es y confirmar que se puede publicar. Lo público se ve en **Explorar** sin cuenta.

- **Denuncias y reclamos:** cualquiera con cuenta denuncia, y un reclamo de derechos no pide cuenta. Llegan a **Moderación**, donde decide una persona. A quien lo subió le llega el motivo y puede contestar un reclamo una vez.
- **Cuentas:** desde Moderación también se cambia el espacio de cada una o se bloquea.
- **Registro:** hace falta una invitación. Se abre a todos con `APP_OPEN_REGISTRATION=true`.

Los términos y la política de privacidad son un borrador que describe lo que hace la app. Antes de abrir el registro los tiene que revisar un abogado.

Para arrancar con contenido libre de Wikimedia Commons:

```bash
docker compose exec api media importar-catalogo
```

La lista está en `apps/api/src/app/catalogo.json`. Al importar se lee la licencia y el autor de cada archivo en Commons: entra solo lo que es CC0, CC BY o CC BY-SA, con su crédito, y lo demás se saltea y se avisa.

## Descubrir y letras

- **Para vos:** ordena lo público según los artistas y canales que escuchaste, los que seguís, qué más escuchan quienes escuchan lo mismo y qué es nuevo. Son señales sumadas en una consulta de PostgreSQL (`apps/api/src/app/recommend.py`), sin servicios externos. De las demás personas se usa cuántas son, nunca quiénes.
- **Seguir con parecidos:** al terminar la cola se agregan cosas del mismo artista, disco o canal. Se apaga desde la cola.
- **Letras:** salen del archivo si ya las trae, o las carga quien lo subió como texto o `.lrc`. Con tiempos, acompañan a la música. No se buscan en otros sitios, porque las letras también tienen derechos.

## Lo propio

- **Imagen:** la de cada tema o video sale del archivo. Se puede cambiar por otra, o sacarla, desde su menú en la web y en la app. El servidor la guarda en JPEG de hasta 640 píxeles.
- **Datos:** título, artista y álbum se corrigen desde el mismo menú.
- **Sin silencios:** cerca del final de un tema se va cargando el que sigue, así arranca enseguida.
- **Temporizador:** en "sonando", para que la música se apague sola en un rato o al terminar el tema.

## La app Android

El instalador (APK) sale de cada corrida de GitHub Actions, en los archivos adjuntos de **App Android**. Sirve para casi cualquier teléfono desde Android 7, y Android pide permiso para instalarlo porque no viene de una tienda.

Para usarla con el servidor de tu compu, las dos cosas en la misma red wifi:

```bash
ESCUCHAR_EN=0.0.0.0 docker compose up --build -d
```

En la app escribí la IP de tu compu y el puerto, por ejemplo `192.168.0.10:8080`. Dentro de tu casa acepta http; por internet exige https.

Con la app se escucha con la pantalla apagada, se maneja desde la pantalla bloqueada, se descarga para usar sin internet y el video queda flotando al salir. Para subir archivos se usa la web.

## Cómo funciona

1. La web pide permiso para subir y manda el archivo directo al almacenamiento, con un enlace firmado que vence.
2. La API lo anota en una cola dentro de PostgreSQL.
3. El proceso `media worker` lo convierte con FFmpeg. La música en MP3 o AAC queda con su calidad original y lo demás pasa a AAC de 256 kbps. Los videos quedan en 720p y 480p, con el sonido aparte, en HLS. También busca los golpes de la música, para que el reproductor se mueva con ella. Después borra el original.
4. Al reproducir, la API revisa que puedas verlo y devuelve otro enlace firmado. En los videos el navegador elige la calidad según la conexión, y en solo audio baja nada más que el sonido.

| Carpeta | Qué hay |
| --- | --- |
| `apps/api` | FastAPI, SQLAlchemy, Alembic y el proceso de conversión |
| `apps/web` | React, TypeScript, Vite y Tailwind |
| `apps/mobile` | La app Android, en Flutter |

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
cd apps/mobile && flutter test
```

`apps/mobile/integration_test/correr.sh` prueba la app en un emulador contra un servidor real: pantalla apagada, ventana flotante, descargas y sin internet.

## Ponerla en internet

[docs/internet.md](docs/internet.md) tiene los pasos para tenerla en internet con servicios gratuitos y sin tarjeta. Los archivos pueden ir a Backblaze B2, Cloudflare R2 o cualquier servicio compatible con S3.

El nombre de la app está en `apps/web/src/brand.ts`, `apps/mobile/lib/brand.dart` y `apps/mobile/android/app/src/main/res/values/strings.xml`.

## Etapas

- [x] 1. Cuentas con invitación, subir música y escucharla
- [x] 2. Video, calidades y pasar a solo audio
- [x] 3. Listas, cola, favoritos, historial y búsqueda
- [x] 4. App Android: pantalla bloqueada, descargas y video flotante
- [x] 5. Publicar, canales, reclamos, moderación y catálogo libre
- [x] 6. Recomendaciones y letras
