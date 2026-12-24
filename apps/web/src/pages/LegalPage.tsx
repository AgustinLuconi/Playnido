import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { BRAND } from '../brand.ts'
import { api } from '../lib/api.ts'

/*
 * BORRADOR. Describe lo que la app hace hoy, pero no lo revisó nadie que sepa de leyes.
 * Antes de abrir el registro (APP_OPEN_REGISTRATION) tiene que verlo un abogado.
 */

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mt-8 max-w-[65ch] [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_li]:mt-1 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      {children}
    </article>
  )
}

function Contact() {
  const config = useQuery({ queryKey: ['config'], queryFn: api.config, staleTime: Infinity })
  const email = config.data?.contact_email
  if (!email) return <>quien administra este sitio</>
  return (
    <a href={`mailto:${email}`} className="underline">
      {email}
    </a>
  )
}

export function TermsPage() {
  return (
    <Page title="Reglas y términos">
      <p>
        {BRAND} sirve para guardar tu música y tus videos, y para publicar lo que quieras compartir.
        Al crear una cuenta aceptás estas reglas.
      </p>
      <h2>Lo que subís es tuyo</h2>
      <p>
        No nos quedamos con ningún derecho. Nos das permiso para guardarlo, convertirlo a otros
        formatos y mostrárselo a quien vos elijas, mientras lo tengas acá. Todo lo que subís es
        privado hasta que lo publiques, y podés borrarlo cuando quieras.
      </p>
      <h2>Lo que podés publicar</h2>
      <p>
        Solo lo que hiciste vos, lo que tengas permiso para publicar o lo que tenga una licencia que
        lo permita. En ese caso hay que nombrar al autor y decir de dónde salió. Haberlo comprado o
        bajado de internet no te da derecho a publicarlo.
      </p>
      <h2>Lo que no va</h2>
      <ul>
        <li>Cualquier contenido sexual que involucre a menores. Además se denuncia.</li>
        <li>Contenido sexual, violencia real, amenazas, acoso o discriminación.</li>
        <li>Datos o imágenes privadas de otra persona sin su permiso.</li>
        <li>Engaños, spam o archivos hechos para dañar.</li>
      </ul>
      <h2>Reclamos de derechos de autor</h2>
      <p>
        Si alguien publicó algo tuyo sin permiso, abrilo y tocá “Hacé un reclamo de derechos”. No
        hace falta tener cuenta. Lo revisa una persona y, si corresponde, lo damos de baja. A quien
        lo publicó le avisamos y puede contestar una vez. Con tres bajas por reclamos, una cuenta no
        puede publicar más.
      </p>
      <h2>Límites</h2>
      <p>
        Cada cuenta tiene un espacio máximo. Podemos dar de baja contenido o bloquear cuentas que no
        respeten estas reglas. El servicio se ofrece como está: guardá siempre una copia de tus
        archivos originales.
      </p>
      <h2>Contacto</h2>
      <p>
        Por cualquier duda, escribile a <Contact />.
      </p>
    </Page>
  )
}

export function PrivacyPage() {
  return (
    <Page title="Privacidad">
      <h2>Qué guardamos</h2>
      <ul>
        <li>Tu nombre, tu email y tu contraseña cifrada, que nadie puede leer.</li>
        <li>Lo que subís, con sus datos: título, artista, tapa.</li>
        <li>Tus listas, favoritos, historial y dónde quedaste en cada cosa.</li>
        <li>
          Tu dirección de internet, por poco tiempo, para frenar abusos como probar contraseñas.
        </li>
        <li>Las denuncias y los reclamos que hagas, con el nombre y el email que dejes.</li>
      </ul>
      <h2>Quién lo ve</h2>
      <p>
        Lo privado lo ves solo vos en la app. Tu nombre, tu canal y lo que publiques los ve
        cualquiera. Tu email no se muestra a otras personas: lo ve quien administra. Tu historial y
        tus listas no los ve nadie más.
      </p>
      <p>No vendemos datos, no hay anuncios y no usamos programas que te sigan por otros sitios.</p>
      <h2>Cookies</h2>
      <p>Usamos una sola, para que no tengas que entrar cada vez.</p>
      <h2>Tus derechos</h2>
      <p>
        Podés borrar lo que subiste y tu historial desde la app. Para ver, corregir o borrar tu
        cuenta y todos tus datos, escribile a <Contact />. La Ley 25.326 de protección de datos
        personales te da ese derecho.
      </p>
    </Page>
  )
}
