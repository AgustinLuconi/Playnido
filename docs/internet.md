# Poner Playnido en internet, gratis

Tres servicios con plan gratuito y sin tarjeta. Los límites son los publicados al 24 de diciembre de 2026.

| Qué | Dónde | Límite gratis |
| --- | --- | --- |
| La web, la API y la conversión de música | [Render](https://render.com) | 512 MB de memoria y 5 GB de tráfico por mes. Se duerme a los 15 minutos sin uso y tarda cerca de un minuto en despertar |
| La base de datos | [Neon](https://neon.com) | 1 GB y 100 horas de cómputo por mes |
| La música y los videos | [Backblaze B2](https://www.backblaze.com/cloud-storage) | 10 GB. La descarga gratis por mes es el triple de lo guardado |

Los videos se convierten en tu compu, porque el servicio gratuito de Render no tiene fuerza para eso.

Render dice que su plan gratuito es para pruebas y proyectos personales, no para producción. Sirve para vos, para mostrarla y para unas pocas personas. Si se abre a todos, hay que pasar a un plan pago o a un servidor propio.

## 1. La base de datos

1. Creá una cuenta en Neon y un proyecto en la región **AWS US East 1 (N. Virginia)**.
2. En **Connect**, apagá **Connection pooling** y copiá la dirección que empieza con `postgresql://`.

## 2. Los archivos

1. Creá una cuenta en Backblaze y elegí la región **US East**.
2. En **Application Keys**, creá una clave con acceso a **All** los buckets, de lectura y escritura. Esta es solo para tu compu.
3. Anotá el `keyID` y la `applicationKey`, que se muestra una sola vez.

## 3. Preparar todo desde tu compu

Hace falta Docker. Copiá `nube.env.example` como `nube.env` y completalo:

- `APP_DATABASE_URL`: la dirección de Neon.
- `APP_WEB_URL`: la dirección que va a tener la app, por ejemplo `https://playnido.onrender.com`.
- `APP_S3_BUCKET`: un nombre que no use nadie más, por ejemplo `playnido-` y unas letras.
- `APP_S3_REGION`: `us-east-005`. Si Backblaze te muestra otro número en el **Endpoint**, va ese.
- `APP_S3_ENDPOINT_URL`: `https://s3.us-east-005.backblazeb2.com`, con la misma región.
- `APP_S3_ACCESS_KEY_ID` y `APP_S3_SECRET_ACCESS_KEY`: el `keyID` y la `applicationKey`.

Este comando crea el bucket privado, le permite a la web usarlo y prueba subir y bajar:

```bash
docker compose -f compose.nube.yml run --rm media preparar-almacenamiento
```

Tienen que salir cuatro tildes. Después creá en Backblaze una segunda clave limitada a ese bucket, con **Allow List All Bucket Names** marcado. Esa es la que va en Render: si se filtra, no puede tocar nada más.

## 4. El servicio

1. Creá una cuenta en Render y conectala con GitHub, dándole acceso solo a este repositorio.
2. Elegí **New > Blueprint** y el repositorio. Render lee `render.yaml` y pide los datos que faltan: los mismos de `nube.env`, pero con la segunda clave.
3. Cuando termine, fijate qué dirección le tocó. Si no es la que pusiste, corregí `APP_WEB_URL` en Render y en `nube.env`, y repetí el comando del paso 3.

## 5. Tu cuenta y el primer contenido

```bash
docker compose -f compose.nube.yml run --rm media crear-admin --email vos@ejemplo.com --nombre "Tu nombre"
docker compose -f compose.nube.yml run --rm media importar-catalogo
docker compose -f compose.nube.yml run --rm media worker --hasta-terminar
```

El segundo es opcional: trae música y videos libres. El tercero convierte lo que esté esperando y termina. Corrélo cada vez que subas videos.

La música que ya estaba subida recibe su ritmo sola, de a un tema, cuando arranca el servicio. A los videos se lo busca el tercer comando.

En la app Android, la dirección del servidor es la misma que la de la web.

## Si algo no anda

- **La primera visita tarda:** estaba dormida. Es normal.
- **Un video queda "En espera":** falta correr el tercer comando del paso 5.
- **No sube ni reproduce:** `APP_WEB_URL` no es la dirección real. Corregila y repetí el paso 3.
- **Render la suspendió:** llegó al tope de tráfico o de horas. Vuelve el mes siguiente.

## Con Cloudflare R2

Es la mejor opción si la usa más gente, porque no cobra la descarga. Da los mismos 10 GB, pero hay que activar una suscripción en su sitio y lo que se pase de los 10 GB se cobra. Solo cambian los datos `APP_S3_*`, con `auto` como región.
