// Botones CTA del pedido. Biblioteca de imágenes de botón (src/data/botones.json),
// lectura del "CTA:" / "Link:" del pedido y armado del bloque de botón del editor.
// Todo por código: la IA no interviene.

import BIBLIOTECA from '../../../data/botones.json'
import BTN_HTML from '../../../data/Templates/ICBC/Botones/Btn.html?raw'
import { leerSecciones } from './secciones.js'

export const RUTA_BOTONES = BIBLIOTECA.rutaBase
export const BOTONES = BIBLIOTECA.botones

// Botón base del editor (el que trae el bloque Btn): un botón básico de la biblioteca. Se usa
// cuando el pedido pide un botón que no está en la biblioteca.
const _base = BOTONES.find(b => b.archivo === 'Btn_Bull_Compra_Ahora.png')
export const BOTON_BASE = { archivo: _base.archivo, ancho: _base.ancho, alto: _base.alto, src: RUTA_BOTONES + _base.archivo }
export const BTN_BLOQUE = {
  id: '/src/data/Templates/ICBC/Botones/Btn.html', categoria: 'Botones', nombre: 'Btn', slug: 'Btn', html: BTN_HTML, instanceId: 'Btn-base',
}

// Para comparar textos de botón: sin tildes, mayúsculas ni signos.
export const normBoton = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export const urlDeBoton = b => RUTA_BOTONES + b.archivo
const nombreDeArchivo = src => String(src ?? '').split(/[?#]/)[0].split('/').pop()

// Botón de la biblioteca al que corresponde una imagen (por nombre de archivo).
export function botonDeSrc(src) {
  const n = nombreDeArchivo(src).toLowerCase()
  return BOTONES.find(b => b.archivo.toLowerCase() === n) ?? null
}

// ¿Esta imagen es un botón? Por la carpeta, por el nombre o porque es de la biblioteca.
export const esImagenDeBoton = src => /\/botones?\//i.test(String(src ?? '')) || /^btn_/i.test(nombreDeArchivo(src)) || !!botonDeSrc(src)

// Fondo y color de texto de una imagen de botón (para mantener la variante de la referencia).
export function variantePorSrc(src) {
  const b = botonDeSrc(src)
  if (b) return { fondo: b.fondo, colorTexto: b.colorTexto }
  const n = nombreDeArchivo(src)
  return {
    fondo: /_Pleno_R/i.test(n) ? 'rojo' : 'transparente',
    colorTexto: /_Texto_M/i.test(n) ? 'marron' : /_Texto_N/i.test(n) ? 'negro' : 'base',
  }
}

// ---- Lectura del pedido ---------------------------------------------------------
const RE_URL = /https?:\/\/[^\s"'<>)\]]+/gi
const RE_IGUAL = /^(?:[ií]d[eé]m|igual\b|mantener|mantenemos|sin\s+cambios|dejar\s+igual|el\s+mismo|la\s+misma|como\s+(?:en\s+)?(?:la\s+)?refe)/i
const RE_SIN_ICONO = /\bsin\s+(?:el\s+)?(?:bullet|bull|[ií]cono|icono|flecha)s?\b/i
const RE_OTRO_ICONO = /[ií]cono\s+de\s+\S+/i
const normUrl = u => String(u ?? '').trim().replace(/[.,;]+$/, '')

// { texto, igual, link, imagen, sinIcono, otroIcono } o null si el pedido no habla de botón.
//  - texto: lo que dice el botón ("INSCRIBITE AHORA"), sin indicaciones ni links.
//  - igual: el CTA dice "ídem refe" (se deja el botón de la referencia).
//  - link: URL del botón, del "Link:" o de la misma línea del "CTA:".
//  - imagen: URL de la imagen del botón, si el pedido la trae en el "CTA:".
export function leerBotonPedido(pedido) {
  const secs = leerSecciones(pedido)
  const cta = secs.cta ?? ''
  const esImagen = u => /\.(?:png|jpe?g|gif|webp)(?:[?#]|$)/i.test(u)
  const urlsCta = (cta.match(RE_URL) ?? []).map(normUrl)
  const urlsLink = ((secs.link ?? '').match(RE_URL) ?? []).map(normUrl)
  // La imagen del botón, si el pedido la trae, es la que manda; el link es la URL que no es imagen.
  const imagen = urlsCta.find(esImagen) ?? null
  const link = urlsLink.find(u => !esImagen(u)) ?? urlsCta.find(u => !esImagen(u)) ?? null
  if (!cta.trim() && !link) return null

  const sinIcono = RE_SIN_ICONO.test(cta)
  const otroIcono = !sinIcono && RE_OTRO_ICONO.test(cta)
  let texto = cta
    // Link de Gmail "[texto](url)": si el texto es una dirección web no es parte del botón.
    .replace(/\[([^\]]+)\]\(https?:[^)\s]*\)/g, (_, t) => (/^(?:https?:\/\/|www\.)|\.(?:com|ar|net|org)\b/i.test(t.trim()) ? ' ' : t))
    .replace(RE_URL, ' ')
    .replace(/\([^)]*\)/g, m => (RE_SIN_ICONO.test(m) || RE_OTRO_ICONO.test(m) || /fondo|color|texto/i.test(m) ? ' ' : m))
    .replace(RE_SIN_ICONO, ' ')
    .replace(/(?:con\s+)?[ií]cono\s+de\s+\S+/gi, ' ')
  // Primera línea con contenido, sin el pedido en palabras ("Sumemos botón X" → "X").
  const RE_PEDIDO_DE_BOTON = /^(?:(?:sum|agreg|pon|incl|arm|us|met)\w*\s+)?(?:un\s+|el\s+)?(?:bot[oó]n|cta)(?:\s+(?:que\s+dice|con\s+(?:el\s+)?texto|de|dice))?\s*[:\-–]?\s+/i
  texto = texto.split('\n').map(l => l.replace(/\blink\s*:?\s*$/i, '').replace(/^[\s\-–—:|,"'“”«»]+|[\s\-–—:|,"'“”«».]+$/g, '').trim()).find(Boolean) ?? ''
  texto = texto.replace(RE_PEDIDO_DE_BOTON, '').replace(/^[\s"'“”«»]+|[\s"'“”«».]+$/g, '').trim()
  const igual = !texto || RE_IGUAL.test(texto)
  return { texto: igual ? '' : texto, igual, link, imagen, sinIcono, otroIcono }
}

// ---- Elección del botón ---------------------------------------------------------
// Devuelve { boton, aviso } o null si no hay ningún botón con ese texto.
//  - Ícono: el oficial (con bullet) salvo que el pedido pida otro o ninguno.
//  - Fondo y color de texto: los de la imagen actual de la referencia (si la hay); si no,
//    transparente y color base.
export function elegirBoton(texto, { sinIcono = false, otroIcono = false } = {}, variante = null) {
  const candidatos = BOTONES.filter(b => normBoton(b.texto) === normBoton(texto))
  if (!candidatos.length) return null
  const deseado = sinIcono ? null : otroIcono ? 'ico' : 'bull'
  let grupo = candidatos.filter(b => b.icono === deseado)
  let aviso = null
  if (!grupo.length) {
    grupo = candidatos
    const quiero = deseado === null ? 'sin ícono' : deseado === 'ico' ? 'con otro ícono' : 'con bullet'
    aviso = `Se esperaba el botón "${candidatos[0].texto}" ${quiero}, pero en la biblioteca solo está ${candidatos.some(b => b.icono === 'bull') ? 'con bullet' : candidatos.some(b => b.icono === 'ico') ? 'con otro ícono' : 'sin ícono'}.`
  }
  const v = variante ?? { fondo: 'transparente', colorTexto: 'base' }
  const boton = grupo.find(b => b.fondo === v.fondo && b.colorTexto === v.colorTexto)
    ?? grupo.find(b => b.fondo === 'transparente' && b.colorTexto === 'base')
    ?? grupo[0]
  return { boton, aviso }
}

// ---- HTML -----------------------------------------------------------------------
const escAttr = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Ajusta la altura de la fila de un botón (el td exterior con height / line-height).
export function ajustarAlturaFila(html, alto) {
  return String(html).replace(/<td\b([^>]*)>/i, (m, attrs) => {
    if (!/height=["']\d+["']/i.test(attrs)) return m
    const nuevo = attrs
      .replace(/height=["']\d+["']/i, `height="${alto}"`)
      .replace(/(style="[^"]*?)\bheight:\s*\d+px/i, `$1height: ${alto}px`)
      .replace(/line-height:\s*\d+px/i, `line-height: ${alto}px`)
    return `<td${nuevo}>`
  })
}

// Botones largos: los de más de 350px de ancho (a 1x) llevan la clase img-max-90 en la imagen,
// que en mobile (definida en exportar.js) la achica al 90% de la celda.
export const ANCHO_BOTON_LARGO = 350
export const CLASE_BOTON_LARGO = 'img-max-90'

// Suma o saca la clase de botón largo en la primera imagen del HTML, sin tocar otras clases.
export function conClaseDeBoton(html, ancho) {
  return String(html).replace(/<img\b[^>]*>/i, tag => {
    const m = tag.match(/\sclass=(["'])(.*?)\1/i)
    const clases = (m ? m[2] : '').split(/\s+/).filter(c => c && c !== CLASE_BOTON_LARGO)
    if (ancho > ANCHO_BOTON_LARGO) clases.push(CLASE_BOTON_LARGO)
    const attr = clases.length ? ` class="${clases.join(' ')}"` : ''
    if (m) return tag.replace(m[0], attr)
    return attr ? tag.replace(/<img\b/i, `<img${attr}`) : tag
  })
}

// Cambia la imagen de un bloque de botón: src, alt, tamaño, ancho de la celda y altura de la fila.
export function conImagenDeBoton(html, { src, alt, ancho, alto }) {
  const h = String(html)
    .replace(/(<img\b[^>]*?)\bsrc=(["']).*?\2/i, `$1src="${escAttr(src)}"`)
    .replace(/(<img\b[^>]*?)\balt=(["']).*?\2/i, `$1alt="${escAttr(alt)}"`)
    .replace(/(<img\b[^>]*?)width:\s*\d+px/i, `$1width: ${ancho}px`)
    .replace(/(<img\b[^>]*?)height:\s*\d+px/i, `$1height: ${alto}px`)
    .replace(/(<img\b[^>]*?)\swidth="\d+"/i, `$1 width="${ancho}"`)
    .replace(/(<img\b[^>]*?)\sheight="\d+"/i, `$1 height="${alto}"`)
    .replace(/(<td\b[^>]*style="[^"]*?)width:\s*\d+px/i, `$1width: ${ancho}px`)
  return ajustarAlturaFila(conClaseDeBoton(h, ancho), alto)
}

// Bloque de botón del editor con los datos del pedido.
export function armarBotonHtml({ href, src, alt, ancho, alto }) {
  return conImagenDeBoton(BTN_HTML.replace(/href="[^"]*"/i, `href="${escAttr(href)}"`), { src, alt, ancho, alto })
}

// Cambia el botón de un bloque por uno de la biblioteca (selector del editor).
export const cambiarBotonEnHtml = (html, b) => conImagenDeBoton(html, { src: urlDeBoton(b), alt: b.texto, ancho: b.ancho, alto: b.alto })

// Descripción de la variante para el selector: "con bullet", "sin ícono · fondo rojo · texto marrón".
export function etiquetaVariante(b) {
  return [
    b.icono === 'bull' ? 'con bullet' : b.icono === 'ico' ? 'con ícono' : 'sin ícono',
    b.fondo === 'rojo' ? 'fondo rojo' : null,
    b.colorTexto === 'marron' ? 'texto marrón' : b.colorTexto === 'negro' ? 'texto negro' : null,
  ].filter(Boolean).join(' · ') + ` · ${b.ancho}×${b.alto}`
}

// Búsqueda del selector: cada palabra tiene que estar en el texto o en la variante del botón
// ("conoce rojo", "sin icono", "marron"), sin importar tildes ni mayúsculas.
export function buscarBotones(consulta, lista = BOTONES) {
  const palabras = normBoton(consulta).split(' ').filter(Boolean)
  if (!palabras.length) return lista
  return lista.filter(b => {
    const t = normBoton(`${b.texto} ${etiquetaVariante(b)}`)
    return palabras.every(p => t.includes(p))
  })
}

// Botones agrupados por texto, para el selector: [{ texto, botones: [...] }] en orden alfabético.
export function botonesPorTexto(lista = BOTONES) {
  const grupos = new Map()
  for (const b of lista) {
    if (!grupos.has(b.texto)) grupos.set(b.texto, [])
    grupos.get(b.texto).push(b)
  }
  return [...grupos.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([texto, botones]) => ({ texto, botones }))
}
