import { supabase } from '@/lib/supabase'
import { extraerTextosPieza } from '@/lib/revision/textoPieza'

async function llamar(body, signal) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Se venció la sesión. Volvé a entrar.')

  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/revisar-pedido`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([AbortSignal.timeout(270_000), signal]) : AbortSignal.timeout(270_000),
  })
  let data = null
  try { data = JSON.parse(await res.text()) } catch { /* cuerpo no JSON */ }
  if (!res.ok) {
    if (res.status === 404) throw new Error('La función revisar-pedido no está desplegada en Supabase.')
    throw new Error(data?.error || `No se pudo consultar a la IA (HTTP ${res.status}).`)
  }
  if (!data) throw new Error('La IA no llegó a responder. Probá de nuevo.')
  if (data.estado !== 'ok') throw new Error(data.mensaje || 'No se pudo consultar a la IA.')
  return { ...data.datos, costo: data.costo_usd ?? 0 }
}

// Las capturas de celular o los mockups pueden pesar más de 1 MB: se achican
// antes de subirlas. Si el navegador no puede, va la original.
async function prepararImagen(img) {
  if (img.data.length < 700_000) return { n: img.n, mediaType: img.mediaType, data: img.data }
  try {
    const bin = atob(img.data)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const bitmap = await createImageBitmap(new Blob([bytes], { type: img.mediaType }))
    const escala = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * escala)
    canvas.height = Math.round(bitmap.height * escala)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return { n: img.n, mediaType: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1] }
  } catch {
    return { n: img.n, mediaType: img.mediaType, data: img.data }
  }
}

export async function armarPedido({ cadena, piezas, imagenes, signal }) {
  return llamar({
    accion: 'armar',
    cadena,
    piezas: piezas.map(p => p.nombre),
    imagenes: await Promise.all(imagenes.map(prepararImagen)),
  }, signal)
}

export async function consultarCambios({ pieza, cambios, signal }) {
  return llamar({
    accion: 'verificar',
    nombre: pieza.nombre,
    texto: pieza.texto,
    links: pieza.links,
    // Las imágenes solo viajan si hay algún cambio visual para mirar.
    imagenes: cambios.some(c => c.visual) ? pieza.imagenes : [],
    cambios: cambios.map(({ id, texto, fallas, visual }) => ({ id: String(id), texto, fallas, visual: !!visual })),
  }, signal)
}

const HOST_IMAGENES = 'd343t93odde9ul.cloudfront.net'
const MAX_IMAGENES_PIEZA = 6

// Imágenes de la pieza que pueden tener un mensaje adentro (header, banners):
// del CDN propio y sin contar íconos ni separadores.
function imagenesConContenido(doc) {
  const srcs = [...doc.querySelectorAll('img')]
    .filter(img => !(Number.parseInt(img.getAttribute('width'), 10) < 150))
    .map(img => (img.getAttribute('src') || '').trim())
    .filter(src => {
      try {
        const u = new URL(src)
        return u.protocol === 'https:' && u.hostname === HOST_IMAGENES && /\.(png|jpe?g|gif|webp)$/i.test(u.pathname)
      } catch { return false }
    })
  return [...new Set(srcs)].slice(0, MAX_IMAGENES_PIEZA)
}

export async function traerPieza(url, signal) {
  const res = await fetch(`/api/proxy?url=${encodeURIComponent(url)}`, { signal })
  if (!res.ok) {
    let detalle = ''
    try { detalle = (await res.json())?.error ?? '' } catch { /* cuerpo no JSON */ }
    throw new Error(detalle || 'No se pudo abrir la pieza.')
  }
  const html = await res.text()
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const texto = extraerTextosPieza(doc).map(i => i.contenido).join('\n')
  if (!texto) throw new Error('La pieza se abrió pero no tiene texto. Revisá el link.')
  const links = [...new Set([...doc.querySelectorAll('a[href]')].map(a => a.getAttribute('href').trim()))]
  return { html, texto, links, imagenes: imagenesConContenido(doc) }
}
