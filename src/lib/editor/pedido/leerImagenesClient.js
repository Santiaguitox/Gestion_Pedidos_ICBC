import { supabase } from '@/lib/supabase'

// Lectura de imágenes del pedido (Edge Function leer-imagen-pedido): el PM adjunta
// capturas o creatividades con texto y la IA devuelve el texto literal, que entra al
// pedido como texto editable. Las imágenes no se guardan.

export const MAX_IMAGENES = 3
export const MAX_BYTES_IMAGEN = 4 * 1024 * 1024
export const TIPOS_IMAGEN = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

const MENSAJES = {
  tope_diario: 'Se alcanzó el tope diario de lectura de imágenes.',
  ia_no_disponible: 'La IA no está disponible en este momento.',
  sin_configurar: 'La lectura de imágenes no está configurada. Avisá al administrador.',
  sin_credito: 'La cuenta de la IA no tiene saldo. Avisá al administrador.',
  imagen_no_legible: 'No se pudo leer la imagen.',
  respuesta_invalida: 'La IA devolvió una respuesta que no se pudo interpretar.',
}

const mb = n => `${Math.round(n / 1024 / 1024)} MB`

// Mensaje si la selección no se puede enviar; null si está bien.
export function validarSeleccion(archivos) {
  if (!archivos.length) return null
  if (archivos.length > MAX_IMAGENES) return `Se pueden adjuntar hasta ${MAX_IMAGENES} imágenes por vez.`
  for (const f of archivos) {
    if (!TIPOS_IMAGEN.includes(f.type)) return `"${f.name}" no es una imagen PNG, JPG, GIF o WebP.`
    if (f.size > MAX_BYTES_IMAGEN) return `"${f.name}" pesa más de ${mb(MAX_BYTES_IMAGEN)}.`
  }
  return null
}

// Lecturas de la función → { texto, avisos }. El texto junta las imágenes leídas, separadas
// por una línea en blanco; los avisos dicen qué imagen no se pudo leer o qué quedó dudoso.
export function armarTextoDeLecturas(lecturas) {
  const textos = []
  const avisos = []
  for (const l of lecturas ?? []) {
    if (l.estado !== 'ok') {
      avisos.push(`${l.nombre}: ${MENSAJES[l.razon] ?? MENSAJES.ia_no_disponible}`)
    } else if (!l.hay_texto || !String(l.texto).trim()) {
      avisos.push(`${l.nombre}: no se encontró texto en la imagen.`)
    } else {
      textos.push(String(l.texto).trim())
      if (l.aviso) avisos.push(`${l.nombre}: ${l.aviso}`)
      if (/\[ilegible\]/i.test(l.texto)) avisos.push(`${l.nombre}: hay partes marcadas [ilegible]; completalas a mano.`)
    }
  }
  return { texto: textos.join('\n\n'), avisos }
}

function aBase64(archivo) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(new Error('No se pudo leer el archivo.'))
    r.readAsDataURL(archivo)
  })
}

// Llama a la función con la sesión del usuario. Devuelve las lecturas (una por imagen).
// Lanza solo ante errores de red / HTTP.
export async function leerImagenesPedido({ archivos, sesionId }) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Sin sesión')

  const imagenes = await Promise.all(archivos.map(async f => ({ nombre: f.name || 'imagen', media_type: f.type, base64: await aBase64(f) })))
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/leer-imagen-pedido`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ imagenes, sesion_id: sesionId }),
    signal: AbortSignal.timeout(120_000),
  })
  if (!res.ok) {
    let detalle = ''
    try { detalle = (await res.json())?.error ?? '' } catch { /* cuerpo no JSON */ }
    throw new Error(detalle || `No se pudo leer la imagen (HTTP ${res.status}).`)
  }
  return (await res.json()).lecturas ?? []
}

// Texto leído de una imagen → alt: una sola línea y espacios normales. Sin texto, o con partes
// ilegibles, no se propone alt ('' = dejar el aviso de siempre).
export const MAX_ALT = 300
export function altDeLectura(l) {
  if (!l || l.estado !== 'ok' || !l.hay_texto) return ''
  const t = String(l.texto ?? '').replace(/\s+/g, ' ').trim()
  if (!t || /\[ilegible\]/i.test(t)) return ''
  return t.length > MAX_ALT ? `${t.slice(0, MAX_ALT).replace(/\s+\S*$/, '')}…` : t
}

// Lee el texto de imágenes ya publicadas en el CDN (las del pedido) para usarlo como alt.
// Devuelve { [url]: alt } solo con las que se pudieron leer. `cache` (Map url → alt o '') evita
// volver a leer la misma imagen cuando el PM reinterpreta el pedido.
export async function leerAltsDeImagenes({ urls, sesionId, cache = new Map() }) {
  const unicas = [...new Set(urls)]
  const faltan = unicas.filter(u => !cache.has(u))
  if (faltan.length) {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) throw new Error('Sin sesión')
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/leer-imagen-pedido`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ urls: faltan, sesion_id: sesionId }),
      signal: AbortSignal.timeout(90_000),
    })
    if (!res.ok) throw new Error(`No se pudo leer la imagen (HTTP ${res.status}).`)
    for (const l of (await res.json()).lecturas ?? []) {
      // Un tope diario o un error puntual no se guardan: se reintenta en la próxima interpretación.
      if (l.estado === 'ok') cache.set(l.url, altDeLectura(l))
    }
  }
  const alts = {}
  for (const u of unicas) if (cache.get(u)) alts[u] = cache.get(u)
  return alts
}
