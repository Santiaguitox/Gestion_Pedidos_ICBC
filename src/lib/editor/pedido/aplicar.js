// Aplica las operaciones que devuelve la IA sobre el resultado del importador,
// con validación por código. La IA propone; acá se decide qué entra.
//
// Operaciones (todas citan el id de una ficha):
//   { id, op:'reemplazar', buscar, por }   texto: sustituye un fragmento
//   { id, op:'link', valor }               link: nueva URL
//   { id, op:'imagen', src }               imagen / header: nueva URL
// dudas de la IA: [{ texto, bloqueante? }]
//
// Reglas de validación:
//  - el id tiene que existir y ser del tipo correcto
//  - "buscar" aparece 1 a 3 veces en el texto actual
//  - números y URLs nuevos tienen que estar en el pedido (o ya estar en el
//    original): si no, se rechaza y pasa a duda (la IA no inventa datos)

import { leerArchivosLinks, urlConArchivo, hrefCorresponde } from './archivosLinks.js'
import { actualizarCampoEnHtml } from '../campos.js'
import { formatoHtml } from './formato.js'
import { TITULAR_BLOQUE, MAX_PALABRAS_TITULAR, textoDeTitular, armarTitularHtml } from './titulares.js'
import { planFechaHora, operacionPisaFecha } from './fechaHora.js'
import { leerFechas, adaptarFechas, fechaAnterior, claveDeFecha, fechaMasTardia, compararFechas } from './fechas.js'
import { colapsar, textoPlano, extraerLegal, compararConLegalFijo, linkPendiente, normalizarSeccion, diasInconsistentes, diasInconsistentesEnTexto, leerSecciones, legalEsInstruccion, legalEsIgual, lineasPorSeccion } from './secciones.js'
import { leerBotonPedido, elegirBoton, botonDeSrc, esImagenDeBoton, variantePorSrc, normBoton, urlDeBoton, armarBotonHtml, ajustarAlturaFila, conClaseDeBoton, BOTON_BASE, BTN_BLOQUE } from './botones.js'

const RE_URL = /https?:\/\/[^\s"'<>)]+/gi
const RE_NUM = /\d+(?:[.,]\d+)*/g

const normUrl = u => String(u ?? '').trim().replace(/[.,;]+$/, '')

function urlsDe(texto) { return (String(texto ?? '').match(RE_URL) ?? []).map(normUrl) }
function numerosDe(texto) { return String(texto ?? '').match(RE_NUM) ?? [] }

function ocurrencias(texto, fragmento) {
  if (!fragmento) return 0
  let n = 0, i = 0
  while ((i = texto.indexOf(fragmento, i)) !== -1) { n++; i += fragmento.length }
  return n
}

function sinGrounding(nuevo, original, pedido) {
  const base = `${pedido}\n${original}`
  const urls = urlsDe(nuevo).filter(u => !urlsDe(base).includes(u))
  // "07" y "7" son el mismo número.
  const sinCeros = n => n.replace(/(^|[.,])0+(?=\d)/g, '$1')
  // Un mes escrito en letras en el pedido ("7 y 8 de diciembre") habilita su número
  // (12) para escribir las fechas en formato numérico (7/12/2026).
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
  const baseMin = base.toLowerCase()
  const delMes = meses.flatMap((m, i) => (baseMin.includes(m) ? [String(i + 1)] : []))
  const conocidos = [...numerosDe(base).map(sinCeros), ...delMes]
  const nums = numerosDe(nuevo).filter(n => !conocidos.includes(sinCeros(n)))
  return [...urls, ...nums]
}

const htmlDe = b => b.htmlEditado ?? b.html ?? ''

// Datos viejos: textos que el pedido reemplazó y que siguen en otra parte de la
// pieza. Se toman los fragmentos que salieron (diferencia entre el texto de antes
// y el de después) y de ahí las palabras en mayúsculas (3+ letras) y los números
// de 3+ dígitos. Si alguna sigue en otro texto, link o imagen, la pieza quedó con
// un dato de la referencia. Las que figuran en un texto nuevo se ignoran. No depende de qué trate la pieza.
const RE_TOKEN = /(?<![\p{L}\d])\p{Lu}{3,}(?![\p{L}\d])|(?<![\p{L}\d])\d[\d.,]{2,}(?![\p{L}\d])/gu

function fragmentoQueSalio(antes, despues) {
  const a = textoPlano(antes)
  const d = textoPlano(despues)
  let i = 0
  while (i < a.length && i < d.length && a[i] === d[i]) i++
  let fa = a.length
  let fd = d.length
  while (fa > i && fd > i && a[fa - 1] === d[fd - 1]) { fa--; fd-- }
  return a.slice(i, fa)
}

function buscarDatosViejos({ fichas, finales, textoActual }) {
  // Solo cuenta lo que el pedido puso en la pieza: una mención en el texto del
  // pedido (por ejemplo "armar igual a la pieza de X") no es un dato nuevo.
  const textosNuevos = finales.filter(c => c.tipo !== 'legal').map(c => String(c.despues ?? '')).join('\n')
  const permitido = textosNuevos.toLowerCase()
  const tokens = new Set()
  for (const c of finales) {
    if (c.tipo !== 'texto' && c.tipo !== 'quitar') continue
    for (const t of fragmentoQueSalio(c.antes, c.despues).match(RE_TOKEN) ?? []) {
      if (!permitido.includes(t.toLowerCase())) tokens.add(t)
    }
  }
  const restantes = []
  for (const f of fichas) {
    if (f.tipo === 'legal') continue
    const cambio = finales.find(c => c.id === f.id)
    const actual = cambio ? cambio.despues : (textoActual.get(f.id) ?? f.contenido ?? f.valor ?? f.src ?? '')
    // En los textos se mira también el HTML (los links están en el href), sin los estilos.
    const plano = String(actual).replace(/\sstyle="[^"]*"/gi, '')
    const halladas = [...tokens].filter(t => new RegExp(`(?<![\\p{L}\\d])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\d])`, 'iu').test(plano))
    const enLink = f.tipo === 'link' || halladas.some(t => new RegExp(`href="[^"]*${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(plano))
    if (halladas.length) restantes.push({ bloque: f.bloque, tipo: enLink ? 'link' : f.tipo, tokens: halladas })
  }
  return restantes
}

// ---- Contenido del pedido vs. pieza -------------------------------------------
// Las notas al pie "(1)", "(2)" no cuentan al comparar: el pedido suele perderlas al
// pegarse desde el mail y la pieza las conserva (el legal las explica).
const sinNotas = t => String(t).replace(/\s*\(\d{1,2}\)/g, '')
export const norm = t => sinNotas(textoPlano(t)).toLowerCase().replace(/\s+/g, ' ').trim()

// Líneas del contenido del pedido (sección Contenido/Copy), con etiqueta y valor
// cuando tienen la forma "Etiqueta: valor".
export function lineasDelPedido(pedido) {
  const copy = leerSecciones(pedido).copy ?? ''
  return copy.split('\n').map(l => l.trim()).filter(Boolean).map(bruta => {
    const linea = bruta.replace(/^[>\-•*]\s*/, '')
    // Una línea que arranca con ">" o "•" es un bullet (con ícono de flecha en la pieza).
    const bullet = /^[>•]/.test(bruta)
    const i = linea.indexOf(':')
    // "Etiqueta: valor": etiqueta corta y que no termine en número (no es una hora).
    const esEtiqueta = i > 0 && i <= 40 && !/\d$/.test(linea.slice(0, i).trim())
    return esEtiqueta ? { linea, bullet, etiqueta: linea.slice(0, i).trim(), valor: linea.slice(i + 1).trim() } : { linea, bullet, etiqueta: '', valor: '' }
  })
}

function textoFinalDe(f, textoActual) { return f.tipo === 'texto' ? (textoActual.get(f.id) ?? f.contenido ?? '') : '' }

// Operaciones de cambio de etiqueta para los renglones que ya tienen el valor del
// pedido pero con la etiqueta de la referencia.
function etiquetasACorregir(pedido, fichas, textoActual) {
  const ops = []
  const usadas = new Set()
  for (const l of lineasDelPedido(pedido)) {
    if (!l.etiqueta || !l.valor) continue
    const objetivo = norm(l.valor)
    const cand = fichas.filter(f => f.tipo === 'texto' && !usadas.has(f.id)).filter(f => {
      const t = norm(textoFinalDe(f, textoActual))
      const i = t.indexOf(':')
      return i > 0 && t.slice(i + 1).trim() === objetivo
    })
    if (cand.length !== 1) continue
    const f = cand[0]
    const plano = textoPlano(textoFinalDe(f, textoActual))
    const etiquetaActual = plano.slice(0, plano.indexOf(':')).trim()
    if (!etiquetaActual || etiquetaActual === l.etiqueta || sinNotas(etiquetaActual).trim() === l.etiqueta) continue
    usadas.add(f.id)
    ops.push({ id: f.id, op: 'reemplazar', buscar: etiquetaActual, por: l.etiqueta })
  }
  return ops
}

// Renglón nuevo: un renglón "Etiqueta: valor" del pedido que no está en la pieza se
// agrega entre sus dos vecinos del pedido, copiando la estructura del renglón
// anterior (bloque de texto + separador). Solo si ambos vecinos están en la pieza,
// uno a continuación del otro, con ese mismo formato. Si no, queda como duda.
const RE_RENGLON = /^\s*<tr>\s*<td[^>]*>\s*<span[^>]*>[^<]*:\s*<\/span>[^<]*<\/td>\s*<\/tr>\s*$/i
const escHtml = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function renglonesNuevos(pedido, fichas, textoActual, canvas, extraNorm = '') {
  const lineas = lineasDelPedido(pedido)
  const ubicada = l => {
    const objetivo = norm(l.linea)
    return fichas.find(f => {
      if (f.tipo !== 'texto') return false
      const t = norm(textoFinalDe(f, textoActual))
      if (t === objetivo) return true
      const i = t.indexOf(':')
      return !!l.valor && i > 0 && t.slice(i + 1).trim() === norm(l.valor)
    })
  }
  const lugar = lineas.map(ubicada)
  const nuevos = []
  lineas.forEach((l, k) => {
    if (lugar[k] || !l.etiqueta || !l.valor) return
    if (extraNorm && extraNorm.includes(norm(l.linea))) return
    const ant = lugar[k - 1]
    const sig = lugar[k + 1]
    if (!ant || !sig || sig._b !== ant._b + 2) return
    const bloque = canvas[ant._b]
    const separador = canvas[ant._b + 1]
    const html = bloque?.htmlEditado ?? bloque?.html ?? ''
    if (!RE_RENGLON.test(html) || !/espaciador/i.test(separador?.slug ?? separador?.nombre ?? '')) return
    const nuevoHtml = html.replace(/(<span[^>]*>)[^<]*(<\/span>)[^<]*(<\/td>)/i, `$1${escHtml(l.etiqueta)}:$2 ${escHtml(l.valor)}$3`)
    nuevos.push({ indice: ant._b + 2, linea: l.linea, bloque, separador, html: nuevoHtml })
  })
  return nuevos
}

// Renglones cortos del pedido que terminan en ":" (títulos como "Fondo Alpha de Lecaps:") y no
// están en la pieza. Entran como bloque Titular_Fondo_Rojo entre el texto de arriba y el de abajo,
// siempre que los dos estén ubicados en la pieza, uno al lado del otro con un espaciador.
function titularesNuevos(pedido, fichas, textoActual, canvas, extraNorm = '') {
  const lineas = lineasDelPedido(pedido)
  const textos = fichas.filter(f => f.tipo === 'texto').map(f => ({ f, t: norm(textoFinalDe(f, textoActual)) }))
  const ubicada = l => {
    const o = norm(l.linea)
    return o.length >= 8 ? textos.find(x => x.t === o || x.t.includes(o))?.f : undefined
  }
  const nuevos = []
  lineas.forEach((l, k) => {
    if (!l.etiqueta || l.valor || l.bullet || !/:\s*$/.test(l.linea)) return
    const texto = textoDeTitular(l.linea)
    if (!texto || texto.split(/\s+/).length > MAX_PALABRAS_TITULAR) return
    if (textos.some(x => x.t === norm(texto) || x.t === norm(l.linea))) return
    if (extraNorm && extraNorm.includes(norm(l.linea))) return
    const ant = lineas[k - 1] && ubicada(lineas[k - 1])
    const sig = lineas[k + 1] && ubicada(lineas[k + 1])
    if (!ant || !sig || sig._b !== ant._b + 2 || !esSeparador(canvas[ant._b + 1])) return
    nuevos.push({ indice: sig._b, linea: l.linea, texto, bloque: TITULAR_BLOQUE, separador: canvas[ant._b + 1], html: armarTitularHtml(texto), antes: textoPlano(htmlDe(canvas[ant._b])), despues: textoPlano(htmlDe(canvas[sig._b])) })
  })
  return nuevos
}

// ---- Operaciones de estructura ------------------------------------------------
// reemplazar_bloque / agregar_despues / quitar / indicador / alt. El contenido
// nuevo tiene que figurar literal en el pedido: la IA elige qué usar y dónde, pero
// no escribe contenido.
const MAX_QUITAR = 3
const MAX_AGREGAR = 3
const sinEspacios = t => norm(t).replace(/\s+/g, '')
const escAttr = t => escHtml(t).replace(/"/g, '&quot;')

// El texto está en el pedido (ignorando espacios, mayúsculas y marcadores de lista).
function literalEnPedido(texto, pedido) {
  const t = norm(String(texto ?? '').replace(/^[>\-•*]\s*/, ''))
  return t.length >= 2 && norm(pedido).includes(t)
}

// La IA ve el HTML de la referencia y a veces devuelve el texto nuevo con etiquetas: el
// formato lo pone la app, así que el texto que viene de la IA se usa sin etiquetas.
const sinTags = t => String(t ?? '').replace(/<[^>]+>/g, '')

// Si el texto actual está entero dentro de una negrita (<span>…</span>, como un título), el
// texto nuevo conserva ese envoltorio.
// Si el texto nuevo ya viene entero en una negrita (porque el pedido lo marca con **),
// no se envuelve otra vez. Si el bloque actual empieza con una etiqueta en negrita
// ("Fecha de licitación:") y el texto nuevo empieza con la misma etiqueta, se conserva.
function conEnvoltorio(actual, htmlNuevo) {
  const act = String(actual ?? '').trim()
  const m = act.match(/^(<span\b[^>]*>)[^<]*(<\/span>)$/i)
  if (m) return /^<span\b[^>]*>[^<]*<\/span>$/i.test(htmlNuevo) ? htmlNuevo : `${m[1]}${htmlNuevo}${m[2]}`
  const e = act.match(/^(<span\b[^>]*>)([^<]*:)(<\/span>)(?=\s*[^<\s])/i)
  if (e && !htmlNuevo.startsWith('<')) {
    const etiqueta = e[2].trim().toLowerCase()
    if (htmlNuevo.toLowerCase().startsWith(etiqueta)) {
      return `${e[1]}${htmlNuevo.slice(0, etiqueta.length)}${e[3]}${htmlNuevo.slice(etiqueta.length)}`
    }
  }
  return htmlNuevo
}

// Conserva los íconos (<img>) del comienzo del bloque, que no son texto.
function conPrefijoImagenes(actual, textoNuevo) {
  const m = String(actual ?? '').match(/^\s*(?:<img\b[^>]*>\s*)+/i)
  return (m ? m[0] : '') + textoNuevo
}

const esSeparador = b => /espaciador/i.test(b?.slug ?? b?.nombre ?? '')

// Arma el canvas final: quita bloques (con su separador) e inserta los nuevos.
// Todos los índices son los del canvas original.
function reconstruirCanvas(canvas, quitados, inserciones) {
  const fuera = new Set()
  for (const q of quitados) {
    fuera.add(q)
    if (esSeparador(canvas[q + 1])) fuera.add(q + 1)
    else if (esSeparador(canvas[q - 1])) fuera.add(q - 1)
  }
  const salida = []
  for (let i = 0; i <= canvas.length; i++) {
    for (const ins of inserciones) if (ins.indice === i) salida.push(...ins.bloques)
    if (i < canvas.length && !fuera.has(i)) salida.push(canvas[i])
  }
  return salida
}

// Plegado para comparar: sin espacios (el negrita <span> separa palabras en el texto
// plano), sin mayúsculas y sin tildes.
const plegar = t => sinEspacios(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '')

// Líneas del Copy que no son contenido sino una indicación al armador.
//  - "Todo igual…", "Igual…", "Idem…", "Mantener…", "Sin cambios…": la IA las
//    interpreta; si algo no se pudo hacer ya hay otra duda. No se avisan.
//  - "Cambiemos sistema visual…", "Usar…", "Armar…": piden algo que la app no hace
//    desde acá; se avisan para que se revisen a mano.
const RE_INSTR_SILENCIOSA = /^(todo\s+igual|igual\b|[ií]d[eé]m\b|mantener|mantenemos|sin\s+cambios|dejar\s+igual)/i
const RE_INSTR_ACCION = /^(cambiemos|cambiar|cambi[aá]\b|dejar|dejemos|usar|usemos|armar|armemos|agregar|agreguemos|sacar|saquemos|quitar|quitemos|actualizar|actualicemos|reemplazar|reemplacemos|poner|pongamos|modificar|modifiquemos|eliminar|eliminemos|sumar|sumemos)\b/i

function renglonesSinLugar(pedido, fichas, textoActual, excluir, extra) {
  const pieza = plegar(`${fichas.map(f => textoFinalDe(f, textoActual)).join(' ')} ${extra}`)
  return lineasDelPedido(pedido).filter(l => {
    if (excluir.has(l.linea)) return false
    // Palabras sueltas (por ejemplo el nombre de un ícono) no son contenido a cargar.
    if (!l.etiqueta && l.linea.split(/\s+/).length < 4) return false
    if (pieza.includes(plegar(l.linea))) return false
    return !(l.valor && pieza.includes(plegar(l.valor)))
  }).map(l => l.linea)
}

// Renglones del pedido que no están en la pieza (ni la línea ni su valor), sin las
// indicaciones al armador. `extra` es el texto completo de la pieza (tablas y bloques
// sin fichas incluidos).
function lineasSinLugar(pedido, fichas, textoActual, excluir = new Set(), extra = '') {
  return renglonesSinLugar(pedido, fichas, textoActual, excluir, extra)
    .filter(l => !RE_INSTR_SILENCIOSA.test(l) && !RE_INSTR_ACCION.test(l))
}

// Indicaciones al armador del Copy que piden algo y no están en la pieza.
function lineasInstruccion(pedido, fichas, textoActual, excluir, extra) {
  return renglonesSinLugar(pedido, fichas, textoActual, excluir, extra)
    .filter(l => !RE_INSTR_SILENCIOSA.test(l) && RE_INSTR_ACCION.test(l))
}

// ---- Tabla ----------------------------------------------------------------------
// La sección "Tabla:" del pedido carga sus filas en la tabla de la referencia (una
// sola columna: encabezado + filas con color alterno), conservando su formato.
const RE_FILA_TABLA = /<tr>\s*<td\b([^>]*)>\s*<span\b([^>]*)>([^<]*)<\/span>\s*<\/td>\s*<\/tr>/gi
const cuenta = (html, re) => (String(html).match(re) ?? []).length

// Bloques que parecen una tabla (4+ <tr>: el contenedor, el encabezado y 2+ filas).
function tablasDelCanvas(canvas) {
  const salida = []
  canvas.forEach((b, i) => {
    const html = htmlDe(b)
    const tr = cuenta(html, /<tr\b/gi)
    if (!/<table\b/i.test(html) || tr < 4) return
    const filas = [...html.matchAll(RE_FILA_TABLA)]
    const simple = filas.length === tr - 1 && cuenta(html, /<td\b/gi) === tr
    salida.push({ indice: i, bloque: b, html, filas, simple })
  })
  return salida
}

const sinTildes = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const ACRONIMO = /^\p{Lu}{2,4}$/u
// Inicial mayúscula en cada palabra (siglas de hasta 4 letras se respetan).
const tituloCase = t => t.split(/\s+/).filter(Boolean).map(w => (ACRONIMO.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join(' ')
const decodificar = t => t.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

// Devuelve { error } o { html, antes, despues } (html null si no hay cambios).
function armarTabla(tabla, textosPedido) {
  const { html, filas } = tabla
  const encabezado = filas[0]
  const cuerpo = filas.slice(1)
  const existentes = cuerpo.map(f => decodificar(f[3]).trim())
  const porClave = new Map(existentes.map(t => [sinTildes(t), t]))
  let nuevos = textosPedido
  if (nuevos.length && sinTildes(nuevos[0]) === sinTildes(decodificar(encabezado[3]))) nuevos = nuevos.slice(1)
  nuevos = nuevos.map(t => porClave.get(sinTildes(t)) ?? tituloCase(t))
  if (!nuevos.length) return { error: 'vacia' }
  if (nuevos.length === existentes.length && nuevos.every((t, i) => t === existentes[i])) return { html: null }
  const colorDe = f => /bgcolor="([^"]*)"/i.exec(f?.[1] ?? '')?.[1]
  const c0 = colorDe(cuerpo[0]) ?? '#edeee8'
  const c1 = colorDe(cuerpo[1]) ?? (c0.toLowerCase() === '#fbfcf6' ? '#edeee8' : '#fbfcf6')
  const colores = [c0, c1]
  const filasHtml = nuevos.map((texto, i) => {
    const base = (cuerpo[i] ?? cuerpo[i % 2] ?? cuerpo[0])[0]
    return base
      .replace(/bgcolor="[^"]*"/i, `bgcolor="${colores[i % 2]}"`)
      .replace(/(<span\b[^>]*>)[^<]*(<\/span>)/i, `$1${escHtml(texto)}$2`)
  })
  const primero = filas[1] ?? filas[0]
  const ultimo = filas[filas.length - 1]
  const ini = primero.index
  const fin = ultimo.index + ultimo[0].length
  return { html: html.slice(0, ini) + filasHtml.join('\n') + html.slice(fin), antes: existentes.join(' · '), despues: nuevos.join(' · ') }
}

// ---- Coherencia de lo que se cambió -------------------------------------------
const RE_VARIABLE = /(?:<|&lt;)\*([^*<>&]+?)\*(?:>|&gt;)/g
const variablesDe = t => new Set([...String(t ?? '').matchAll(RE_VARIABLE)].map(m => m[1]))

// Fechas que el pedido sacó de un texto y que siguen en otro lugar de la pieza
// (mismo día y mes, en cualquier formato).
function buscarFechasViejas({ fichas, finales, textoActual }) {
  const nuevas = new Set(finales.flatMap(c => leerFechas(textoPlano(c.despues)).map(claveDeFecha)))
  const salidas = new Map()
  for (const c of finales) {
    if (!['texto', 'quitar', 'legal'].includes(c.tipo)) continue
    const quedan = new Set(leerFechas(textoPlano(c.despues)).map(claveDeFecha))
    for (const f of leerFechas(textoPlano(c.antes))) {
      const k = claveDeFecha(f)
      if (!nuevas.has(k) && !quedan.has(k)) salidas.set(k, f.texto)
    }
  }
  const restantes = []
  for (const f of fichas) {
    if (f.tipo !== 'texto' && f.tipo !== 'legal') continue
    const cambio = finales.find(c => c.id === f.id && (c.tipo === 'texto' || c.tipo === 'legal'))
    const texto = textoPlano(cambio ? cambio.despues : (textoActual.get(f.id) ?? (f.tipo === 'legal' ? f._html : f.contenido) ?? ''))
    for (const x of leerFechas(texto)) {
      if (salidas.has(claveDeFecha(x))) restantes.push({ fecha: salidas.get(claveDeFecha(x)), en: x.texto, bloque: f.bloque })
    }
  }
  return restantes
}

// Párrafos del pedido que no están en la pieza y que cubren uno o varios bloques
// de texto seguidos de la referencia (la referencia los tenía partidos). Se arma
// por código, sin depender de la IA: el primer bloque toma el párrafo y los demás
// se quitan. Solo bloques sin links y con un único texto.
export const palabrasDe = t => (norm(t).match(/[\p{L}\p{N}]{3,}/gu) ?? [])
function parrafosFusionables(pedido, fichas, textoActual, canvas, noApto) {
  const salida = []
  const usados = new Set()
  const textos = fichas.filter(f => f.tipo === 'texto' && !noApto(f))
  for (const linea of lineasSinLugar(pedido, fichas, textoActual)) {
    const palabrasLinea = new Set(palabrasDe(linea))
    if (palabrasLinea.size < 6) continue
    if (lineasDelPedido(pedido).find(l => l.linea === linea)?.etiqueta) continue
    const candidatos = textos.filter(f => {
      if (usados.has(f._b)) return false
      // Un bloque con <br> cuyos renglones el pedido trae por separado no es un párrafo
      // partido: fusionarlo perdería el otro renglón.
      const segs = textoFinalDe(f, textoActual).split(/<br\s*\/?>/i).map(textoPlano).filter(x => x.split(/\s+/).length >= 4)
      if (segs.length >= 2 && segs.some(x => plegar(pedido).includes(plegar(x)))) return false
      const pal = palabrasDe(textoFinalDe(f, textoActual))
      return pal.length >= 4 && pal.filter(w => palabrasLinea.has(w)).length / pal.length >= 0.6
    }).sort((a, b) => a._b - b._b)
    // Tandas de bloques contiguos (solo separadores entre medio): se elige la que más cubre.
    const tandas = []
    for (const f of candidatos) {
      const t = tandas[tandas.length - 1]
      const ult = t?.[t.length - 1]
      const contiguo = ult && canvas.slice(ult._b + 1, f._b).every(esSeparador)
      if (contiguo) t.push(f); else tandas.push([f])
    }
    const mejor = tandas.sort((a, b) => b.length - a.length)[0]
    if (!mejor || mejor.length - 1 > MAX_QUITAR) continue
    mejor.forEach(f => usados.add(f._b))
    // Un párrafo que el pedido trae como bullet queda en el bloque que ya tenía el ícono.
    const conIcono = f => /^\s*<img\b/i.test(f.contenido ?? '')
    if (lineasDelPedido(pedido).find(l => l.linea === linea)?.bullet) mejor.sort((a, b) => Number(conIcono(b)) - Number(conIcono(a)))
    salida.push({ linea, ids: mejor.map(f => f.id) })
  }
  return salida
}

// Recuadro del pedido ("CTA recuadro:"): es el texto entero de ese bloque, así que reemplaza
// al de la referencia (el pedido manda). Se busca la ficha de texto más parecida; no se toca
// si tiene variables de la plataforma, si el pedido trae varios renglones o si hay dudas
// sobre cuál es.
function recuadroDelPedido(pedido, fichas, textoActual, excluir) {
  const texto = (leerSecciones(pedido).cta_recuadro ?? '').trim()
  if (!texto || texto.includes('\n')) return null
  const palabras = new Set(palabrasDe(texto))
  if (palabras.size < 4) return null
  const puntajes = fichas.filter(f => f.tipo === 'texto' && !excluir.has(f.id)).map(f => {
    const actual = textoActual.get(f.id) ?? f.contenido
    if (/(?:<|&lt;)\*/.test(actual)) return { f, p: 0 }
    const pal = new Set(palabrasDe(actual))
    const comunes = [...palabras].filter(w => pal.has(w)).length
    return { f, p: pal.size > palabras.size * 3 ? 0 : comunes / palabras.size }
  }).filter(x => x.p >= 0.6).sort((a, b) => b.p - a.p)
  if (!puntajes.length || (puntajes[1] && puntajes[0].p - puntajes[1].p < 0.05)) return null
  return { id: puntajes[0].f.id, texto }
}

// Fichas de la tabla que carga el código (cuando el pedido trae "Tabla:" y la
// referencia tiene una única tabla editable): ni la IA ni el resto de los controles
// las usan, porque la tabla se arma entera.
export function idsDeTablaCargada(pedido, fichas, canvas) {
  if (!(leerSecciones(pedido).tabla ?? '').trim()) return new Set()
  const simples = tablasDelCanvas(canvas).filter(t => t.simple)
  if (simples.length !== 1) return new Set()
  return new Set(fichas.filter(f => f._b === simples[0].indice).map(f => f.id))
}

// `pedido` es el texto sin marcas; `pedidoMarcado` trae el **negrita** del mail.
// ---- Botón del pedido ----------------------------------------------------------
// Dónde va un botón nuevo: entre el contenido del pedido que viene antes de la línea
// "CTA:" y el que viene después (el pedido va de arriba hacia abajo). Si no se puede
// ubicar ninguno de los dos lados, se usa el que haya; si no, al final del contenido.
// Devuelve { indice, donde } con el índice del canvas original donde entra el bloque.
function lugarDelBoton(pedido, fichasVivas, textoActual, canvas, idsFecha) {
  const textos = fichasVivas.filter(f => f.tipo === 'texto')
  const similitud = (f, linea) => {
    const t = norm(textoFinalDe(f, textoActual))
    const l = norm(String(linea).replace(/^[>\-•*]\s*/, ''))
    if (!t || !l) return 0
    if (t === l) return 1
    if (t.includes(l) || (t.length >= 12 && l.includes(t))) return 0.9
    const A = new Set(palabrasDe(t))
    const B = new Set(palabrasDe(l))
    if (A.size < 2 || B.size < 2) return 0
    return [...B].filter(w => A.has(w)).length / Math.max(A.size, B.size)
  }
  const ubicar = l => {
    if (l.clave === 'fecha' || l.clave === 'hora') return textos.filter(f => idsFecha.has(f.id))
    if (!['copy', 'cta_recuadro'].includes(l.clave)) return []
    const mejor = textos.map(f => ({ f, p: similitud(f, l.texto) })).filter(x => x.p >= 0.6).sort((a, b) => b.p - a.p)[0]
    return mejor ? [mejor.f] : []
  }
  const lineas = lineasPorSeccion(pedido).filter(l => l.texto)
  const iCta = lineas.findIndex(l => l.clave === 'cta')
  const antes = iCta === -1 ? [] : lineas.slice(0, iCta).flatMap(ubicar)
  const despues = iCta === -1 ? [] : lineas.slice(iCta + 1).flatMap(ubicar)
  const previo = antes.reduce((a, f) => (!a || f._b > a._b ? f : a), null)
  const siguiente = despues.reduce((a, f) => (!a || f._b < a._b ? f : a), null)
  const tras = f => (esSeparador(canvas[f._b + 1]) ? f._b + 2 : f._b + 1)
  const corto = f => { const t = textoPlano(textoFinalDe(f, textoActual)); return t.length > 40 ? `${t.slice(0, 40)}…` : t }
  if (previo && siguiente && previo._b < siguiente._b) {
    return { indice: Math.min(tras(previo), siguiente._b), donde: `entre "${corto(previo)}" y "${corto(siguiente)}"` }
  }
  if (previo && !(siguiente && siguiente._b < previo._b)) return { indice: tras(previo), donde: `después de "${corto(previo)}"` }
  if (siguiente) return { indice: siguiente._b, donde: `antes de "${corto(siguiente)}"` }
  const ultimo = textos.reduce((a, f) => (!a || f._b > a._b ? f : a), null)
  if (ultimo) return { indice: tras(ultimo), donde: `al final del contenido, después de "${corto(ultimo)}"` }
  return null
}

export function aplicarOperaciones({ resultado, fichas: fichasEntrada, operaciones = [], dudasIa = [], pedido, pedidoMarcado = pedido, hoy = new Date() }) {
  let canvas = resultado.canvas.map(b => ({ ...b }))
  const idsTabla = idsDeTablaCargada(pedido, fichasEntrada, canvas)
  const fichas = fichasEntrada.filter(f => !idsTabla.has(f.id))
  // Fecha y hora del pedido en los textos de la referencia (por código).
  const planFecha = planFechaHora(pedido, fichas)
  let indicadores = (resultado.indicadores ?? []).map(i => ({ ...i }))
  let imgPrincipal = resultado.imgPrincipal ? { ...resultado.imgPrincipal } : resultado.imgPrincipal
  let legalesAdicionales = (resultado.legalesAdicionales ?? []).map(l => ({ ...l }))

  const cambios = []
  // La IA a veces describe en una duda un cambio como si ya estuviera hecho
  // ("Se cambió X por Y"). Eso no es una duda y puede ser falso (la app lo
  // pudo rechazar), así que se descarta.
  const RE_CAMBIO_HECHO = /^\s*se (cambi|actualiz|reemplaz|modific|corrigi)/i
  const dudas = dudasIa
    .filter(d => d && String(d.texto ?? '').trim() && !RE_CAMBIO_HECHO.test(String(d.titulo || d.texto)))
    // El legal lo carga el código: la IA no opina sobre él.
    .filter(d => normalizarSeccion(d.seccion) !== 'legal')
    // La tabla también la carga el código.
    .filter(d => normalizarSeccion(d.seccion) !== 'tabla')
    .map(d => ({
      titulo: String(d.titulo ?? '').trim(),
      texto: String(d.texto).trim(),
      seccion: normalizarSeccion(d.seccion),
      bloqueante: !!d.bloqueante,
      motivo: d.motivo ?? null,
      origen: 'ia',
    }))
  // Cambios que la IA propuso y la app no aplicó (sin respaldo en el pedido).
  const rechazadas = []
  const porId = new Map(fichas.map(f => [f.id, f]))
  const rechazar = (op, motivo) => {
    const f = porId.get(op?.id)
    const intento = op?.op === 'reemplazar'
      ? `Se intentó cambiar "${String(op.buscar ?? '').slice(0, 80)}" por "${String(op.por ?? '').slice(0, 80)}".`
      : op?.op === 'link' ? `Se intentó poner el link ${String(op.valor ?? '').slice(0, 120)}.`
      : op?.op === 'imagen' ? `Se intentó poner la imagen ${String(op.src ?? '').slice(0, 120)}.`
      : op?.op === 'reemplazar_bloque' ? `Se intentó reemplazar todo el texto por "${String(op.texto ?? '').slice(0, 100)}".`
      : op?.op === 'agregar_despues' ? `Se intentó agregar un bloque con "${String(op.texto ?? '').slice(0, 100)}".`
      : op?.op === 'quitar' ? 'Se intentó quitar un bloque de la pieza.'
      : op?.op === 'indicador' ? `Se intentó poner el indicador ${String(op.sigla ?? '')} ${String(op.valor ?? '')}.`.replace('  ', ' ')
      : op?.op === 'alt' ? `Se intentó poner el texto alternativo "${String(op.alt ?? '').slice(0, 100)}".`
      : 'Se intentó un cambio que no se reconoce.'
    rechazadas.push({ op, motivo, bloque: f?.bloque ?? '', intento })
  }
  const textoActual = new Map()
  const quitados = new Set()
  const agregados = []

  // Un bloque se puede quitar o copiar si no tiene links ni botones y tiene un solo texto.
  const bloqueNoApto = f => {
    const del = fichas.filter(x => x._b === f._b)
    if (del.some(x => x.tipo === 'link')) return 'el bloque tiene un link o un botón'
    if (del.filter(x => x.tipo === 'texto').length > 1) return 'el bloque tiene más de un texto'
    return null
  }

  const procesar = op => {
    if (idsTabla.has(op?.id) || operacionPisaFecha(planFecha, op)) return
    const f = porId.get(op?.id)
    if (!f) { rechazar(op, 'apuntaba a un elemento que no existe en la pieza'); return }

    if (op.op === 'reemplazar') {
      const esLegal = f.tipo === 'legal'
      if (f.tipo !== 'texto' && !esLegal) { rechazar(op, 'no es un texto'); return }
      // Si el pedido trae su propio legal completo lo carga el código; si no, la IA puede
      // ajustar fragmentos del legal de la referencia (fechas, montos) según el pedido.
      if (esLegal && extraerLegal(pedido)) { rechazar(op, 'el pedido trae su propio legal completo'); return }
      const actual = textoActual.get(f.id) ?? (esLegal ? f._html : f.contenido)
      const buscar = String(op.buscar ?? '')
      // Reemplazar un texto por el mismo no propone nada.
      if (buscar === String(op.por ?? '')) return
      const n = ocurrencias(actual, buscar)
      if (n < 1 || n > 3) { rechazar(op, n === 0 ? 'ese texto no está en la pieza' : `ese texto aparece ${n} veces en la pieza y no se sabe cuál cambiar`); return }
      // Con etiquetas solo si lo que reemplaza también las tiene.
      const porOriginal = /<[^>]+>/.test(buscar) ? String(op.por ?? '') : sinTags(op.por)
      const faltan = sinGrounding(porOriginal, actual, pedido)
      if (faltan.length) { rechazar(op, `${faltan.join(', ')} no figura en el pedido (no se inventan datos)`); return }
      // Una fecha nueva toma el formato (y el año) de la que reemplaza.
      const i0 = actual.indexOf(buscar)
      const por = adaptarFechas(porOriginal, buscar, fechaAnterior(textoPlano(actual.slice(0, Math.max(0, i0)))))
      // Con negrita en el pedido el texto entra con formato; si no, tal cual.
      const porHtml = formatoHtml(por, pedidoMarcado)
      const nuevo = actual.split(buscar).join(porHtml === escHtml(por) ? por : porHtml)
      // Cambio que no cambia nada visible (mismo texto, o solo markup): se ignora.
      if (textoPlano(nuevo) === textoPlano(actual)) return
      textoActual.set(f.id, nuevo)
      cambios.push({ id: f.id, tipo: esLegal ? 'legal' : 'texto', bloque: f.bloque, bloqueIdx: f._b, antes: esLegal ? f._html : f.contenido, despues: nuevo })
    } else if (op.op === 'link') {
      if (f.tipo !== 'link') { rechazar(op, 'no es un link'); return }
      const valor = normUrl(op.valor)
      if (!urlsDe(pedido).includes(valor)) { rechazar(op, 'el link no figura en el pedido'); return }
      cambios.push({ id: f.id, tipo: 'link', bloque: f.bloque, bloqueIdx: f._b, antes: f.valor, despues: valor })
    } else if (op.op === 'imagen') {
      if (f.tipo !== 'imagen') { rechazar(op, 'no es una imagen'); return }
      const src = normUrl(op.src)
      if (!urlsDe(pedido).includes(src)) { rechazar(op, 'la imagen no figura en el pedido'); return }
      cambios.push({ id: f.id, tipo: 'imagen', bloque: f.bloque, bloqueIdx: f._b, antes: f.src, despues: src })
    } else if (op.op === 'reemplazar_bloque') {
      if (f.tipo !== 'texto') { rechazar(op, 'no es un texto'); return }
      const texto = sinTags(op.texto).trim()
      const actual = textoActual.get(f.id) ?? f.contenido
      // Si la IA devuelve el mismo texto que ya tiene el bloque, no propone nada.
      if (norm(texto) === norm(actual)) return
      if (!literalEnPedido(texto, pedido)) { rechazar(op, 'ese texto no figura tal cual en el pedido (no se inventa contenido)'); return }
      const nuevo = conPrefijoImagenes(actual, conEnvoltorio(actual, formatoHtml(texto.replace(/^[>\-•*]\s*/, ''), pedidoMarcado)))
      if (textoPlano(nuevo) === textoPlano(actual)) return
      textoActual.set(f.id, nuevo)
      cambios.push({ id: f.id, tipo: 'texto', bloque: f.bloque, bloqueIdx: f._b, antes: f.contenido, despues: nuevo })
    } else if (op.op === 'quitar') {
      if (f.tipo !== 'texto') { rechazar(op, 'no es un texto'); return }
      const noApto = bloqueNoApto(f)
      if (noApto) { rechazar(op, noApto); return }
      if (quitados.has(f._b)) return
      if (quitados.size >= MAX_QUITAR) { rechazar(op, `ya se quitaron ${MAX_QUITAR} bloques: no se quitan más`); return }
      quitados.add(f._b)
      cambios.push({ id: f.id, tipo: 'quitar', bloque: f.bloque, bloqueIdx: f._b, antes: textoActual.get(f.id) ?? f.contenido, despues: '' })
    } else if (op.op === 'agregar_despues') {
      if (f.tipo !== 'texto') { rechazar(op, 'no es un texto'); return }
      const texto = sinTags(op.texto).trim().replace(/^[>\-•*]\s*/, '')
      if (!literalEnPedido(texto, pedido)) { rechazar(op, 'ese texto no figura tal cual en el pedido (no se inventa contenido)'); return }
      const noApto = bloqueNoApto(f)
      if (noApto) { rechazar(op, noApto); return }
      if (!esSeparador(canvas[f._b + 1])) { rechazar(op, 'el bloque no tiene un separador a continuación para copiar'); return }
      if (agregados.length >= MAX_AGREGAR) { rechazar(op, `ya se agregaron ${MAX_AGREGAR} bloques: no se agregan más`); return }
      agregados.push({ ficha: f, texto })
    } else if (op.op === 'indicador') {
      if (f.tipo !== 'indicador') { rechazar(op, 'no es un indicador'); return }
      const valor = String(op.valor ?? '').trim()
      const sigla = String(op.sigla ?? f.sigla ?? '').trim()
      if (!valor || !sinEspacios(pedido).includes(sinEspacios(valor))) { rechazar(op, 'el valor no figura en el pedido'); return }
      if (op.sigla && !sinEspacios(pedido).includes(sinEspacios(sigla))) { rechazar(op, 'la sigla no figura en el pedido'); return }
      if (valor === f.valor && sigla === f.sigla) return
      cambios.push({ id: f.id, tipo: 'indicador', bloque: 'Indicador', antes: `${f.sigla} ${f.valor}`, despues: `${sigla} ${valor}`, sigla, valor })
    } else if (op.op === 'alt') {
      if (f.tipo !== 'imagen') { rechazar(op, 'no es una imagen'); return }
      const alt = sinTags(op.alt).trim()
      if (!literalEnPedido(alt, pedido)) { rechazar(op, 'ese texto no figura tal cual en el pedido (no se inventa contenido)'); return }
      if (alt === (f.alt ?? '')) return
      cambios.push({ id: f.id, tipo: 'alt', bloque: f.bloque, bloqueIdx: f._b, antes: f.alt ?? '', despues: alt })
    } else if (op.op === 'alt_leido') {
      // Texto leído de la imagen por la lectura de imágenes (no de la IA que interpreta): no tiene que
      // figurar en el pedido. Solo lo agrega el orquestador (index.js); el servidor no deja pasar esta op.
      if (f.tipo !== 'imagen') { rechazar(op, 'no es una imagen'); return }
      const alt = sinTags(op.alt).trim()
      if (!alt || alt === (f.alt ?? '')) return
      cambios.push({ id: f.id, tipo: 'alt', bloque: f.bloque, bloqueIdx: f._b, antes: f.alt ?? '', despues: alt, leido: true })
    } else {
      rechazar(op, 'operación desconocida')
    }
  }
  // Si la IA pone un párrafo-bullet del pedido en un bloque sin ícono y quita el que
  // tenía el bullet, se intercambian: el párrafo queda en el bloque con el ícono.
  const lineasBullet = new Set(lineasDelPedido(pedido).filter(l => l.bullet).map(l => norm(l.linea)))
  const conIcono = f => /^\s*<img\b/i.test(f?.contenido ?? '')
  const contiguos = (x, y) => canvas.slice(Math.min(x._b, y._b) + 1, Math.max(x._b, y._b)).every(esSeparador)
  const ops = operaciones.map(o => ({ ...o }))
  for (const a of ops.filter(o => o.op === 'reemplazar_bloque')) {
    const fa = porId.get(a.id)
    if (!fa || conIcono(fa) || !lineasBullet.has(norm(String(a.texto ?? '').replace(/^[>\-•*]\s*/, '')))) continue
    const q = ops.find(o => o.op === 'quitar' && conIcono(porId.get(o.id)) && contiguos(porId.get(o.id), fa))
    if (q) { const id = q.id; q.id = a.id; a.id = id }
  }
  for (const op of ops) procesar(op)
  for (const op of planFecha.ops) procesar(op)
  const recuadro = recuadroDelPedido(pedido, fichas, textoActual, planFecha.ids)
  if (recuadro) procesar({ op: 'reemplazar_bloque', id: recuadro.id, texto: recuadro.texto })

  // Etiquetas: si una línea del pedido ("Etiqueta: valor") ya está en la pieza con
  // otra etiqueta (mismo valor), se cambia la etiqueta. No depende de la IA.
  for (const x of etiquetasACorregir(pedido, fichas, textoActual)) procesar(x)

  // Párrafos del pedido que la referencia tenía partidos en varios bloques.
  for (const p of parrafosFusionables(pedido, fichas, textoActual, canvas, bloqueNoApto)) {
    procesar({ op: 'reemplazar_bloque', id: p.ids[0], texto: p.linea })
    p.ids.slice(1).forEach(id => procesar({ op: 'quitar', id }))
  }


  // Indicación para el legal con una sola fecha ("cambiemos por 21/12"): si la IA no
  // la aplicó, se cambia la fecha final del rango "del X al Y" (o la única fecha del
  // legal). Se avisa siempre, porque es una interpretación.
  const instruccionLegal = legalEsInstruccion(pedido)
  let legalSupuesto = null
  if (instruccionLegal && !cambios.some(c => c.tipo === 'legal')) {
    const fechasInstr = leerFechas(instruccionLegal)
    const fichaLegal = fichas.find(f => f.tipo === 'legal' && leerFechas(textoPlano(f._html)).length)
    if (fechasInstr.length === 1 && fichaLegal) {
      const plano = textoPlano(fichaLegal._html)
      const fl = leerFechas(plano)
      let objetivo = null
      for (let i = 0; i < fl.length - 1; i++) {
        if (/^\s*(?:al|hasta(?:\s+el)?|-|–)\s*$/i.test(plano.slice(fl[i].fin, fl[i + 1].inicio))) { objetivo = fl[i + 1]; break }
      }
      if (!objetivo && fl.length === 1) objetivo = fl[0]
      if (objetivo && ocurrencias(fichaLegal._html, objetivo.texto) === 1) {
        const antes = cambios.length
        procesar({ op: 'reemplazar', id: fichaLegal.id, buscar: objetivo.texto, por: fechasInstr[0].texto })
        if (cambios.length > antes) legalSupuesto = { de: objetivo.texto, a: adaptarFechas(fechasInstr[0].texto, objetivo.texto, fechaAnterior(plano.slice(0, objetivo.inicio))) }
      }
    }
  }

  // El legal sigue al texto: si el pedido cambió un rango de fechas ("del 6 al 10 de
  // noviembre") y el legal trae ese mismo rango ("del 06/11/2026 al 10/11/2026"), el legal
  // pasa a la fecha nueva. Solo si el pedido no trae su propio legal ni dice "ídem".
  let legalSigueTexto = null
  const fichaLegal2 = fichas.find(f => f.tipo === 'legal')
  if (fichaLegal2 && !extraerLegal(pedido) && !legalEsIgual(pedido) && !cambios.some(c => c.tipo === 'legal')) {
    const RE_RANGO_TEXTO = /(\d{1,2})\s*(?:al|a|-|–)\s*(\d{1,2})\s+de\s+([a-záéíóúñ]+)/i
    const RE_RANGO_LEGAL = /(?:del?\s+)?(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s+al\s+(\d{1,2})\/(\d{1,2})\/(\d{2,4})/gi
    const dd = n => String(n).padStart(2, '0')
    const htmlLegal = fichaLegal2._html
    const tramos = [...textoPlano(htmlLegal).matchAll(RE_RANGO_LEGAL)]
    for (const c of cambios.filter(x => x.tipo === 'texto')) {
      const viejo = textoPlano(c.antes).match(RE_RANGO_TEXTO)
      if (!viejo) continue
      const mes = leerFechas(`1 de ${viejo[3]}`)[0]?.m
      if (!mes) continue
      const t = tramos.filter(m => +m[1] === +viejo[1] && +m[4] === +viejo[2] && +m[2] === mes && +m[5] === mes)
      if (t.length !== 1 || ocurrencias(htmlLegal, t[0][0]) !== 1) continue
      const planoNuevo = textoPlano(c.despues)
      const nuevoRango = planoNuevo.match(RE_RANGO_TEXTO)
      const fechas = leerFechas(planoNuevo)
      const anio = t[0][6].length === 2 ? `20${t[0][6]}` : t[0][6]
      const conAnio = f => `${dd(f.d)}/${dd(f.m)}/${f.a ?? anio}`
      let por = null
      if (nuevoRango) {
        const m2 = leerFechas(`1 de ${nuevoRango[3]}`)[0]?.m
        if (m2) por = `del ${dd(nuevoRango[1])}/${dd(m2)}/${anio} al ${dd(nuevoRango[2])}/${dd(m2)}/${anio}`
      } else if (fechas.length === 1) {
        por = `el ${conAnio(fechas[0])}`
      }
      if (!por) continue
      const nuevo = htmlLegal.replace(t[0][0], por)
      cambios.push({ id: fichaLegal2.id, tipo: 'legal', bloque: fichaLegal2.bloque, bloqueIdx: fichaLegal2._b, antes: htmlLegal, despues: nuevo })
      legalSigueTexto = { de: t[0][0], a: por, texto: viejo[0] }
      break
    }
  }

  // Botón del pedido ("CTA:" / "Link:"). Si la referencia tiene un botón, se le cambia la imagen
  // por la de la biblioteca que dice lo mismo que el pedido; si no lo tiene, se agrega uno.
  // Sin botón en la biblioteca, queda el que había (o el botón base) y un aviso en rojo.
  const pedidoBoton = leerBotonPedido(pedido)
  let botonNuevo = null
  if (pedidoBoton) {
    const vivas = fichas.filter(f => !quitados.has(f._b))
    const botonesRef = vivas.filter(f => f.tipo === 'imagen' && f._b != null && (canvas[f._b]?.slug === 'Btn' || esImagenDeBoton(f.src)) && vivas.some(x => x.tipo === 'link' && x._b === f._b))
    const prefs = { sinIcono: pedidoBoton.sinIcono, otroIcono: pedidoBoton.otroIcono }
    const avisoVariante = (aviso, texto) => aviso && dudas.push({
      titulo: 'El botón pedido no está en la variante esperada',
      texto: `${aviso} Revisá que el botón "${texto}" sea el correcto.`,
      seccion: 'cta', bloqueante: false, origen: 'boton-variante',
    })
    const sinImagen = (texto, quedo) => dudas.push({
      titulo: 'El botón del pedido no está en la biblioteca',
      texto: `El pedido pide el botón "${texto}" y no hay una imagen con ese texto en la biblioteca. ${quedo} Cargá la imagen del botón a mano.`,
      seccion: 'cta', bloqueante: true, origen: 'boton-sin-imagen',
    })
    if (botonesRef.length === 1) {
      const f = botonesRef[0]
      const linkF = vivas.find(x => x.tipo === 'link' && x._b === f._b)
      if (pedidoBoton.imagen) {
        // El pedido trae la imagen del botón: es la que manda.
        if (normUrl(f.src) !== pedidoBoton.imagen) {
          cambios.push({ id: f.id, tipo: 'imagen', bloque: f.bloque, bloqueIdx: f._b, antes: f.src, despues: pedidoBoton.imagen, ...(pedidoBoton.texto ? { alt: pedidoBoton.texto } : {}) })
        }
      } else if (pedidoBoton.texto) {
        const delRef = botonDeSrc(f.src)
        if (normBoton(pedidoBoton.texto) !== normBoton(delRef?.texto ?? f.alt)) {
          const sel = elegirBoton(pedidoBoton.texto, prefs, variantePorSrc(f.src))
          if (sel) {
            const b = sel.boton
            cambios.push({ id: f.id, tipo: 'imagen', bloque: f.bloque, bloqueIdx: f._b, antes: f.src, despues: urlDeBoton(b), alt: b.texto, width: b.ancho, height: b.alto })
            avisoVariante(sel.aviso, pedidoBoton.texto)
          } else {
            sinImagen(pedidoBoton.texto, 'Quedó el botón de la referencia.')
          }
        }
      }
      const link = pedidoBoton.link
      if (link && linkF && normUrl(linkF.valor) !== link && !cambios.some(c => c.id === linkF.id && c.tipo === 'link')) {
        cambios.push({ id: linkF.id, tipo: 'link', bloque: linkF.bloque, bloqueIdx: linkF._b, antes: linkF.valor, despues: link })
      }
    } else if (botonesRef.length > 1) {
      if (pedidoBoton.texto) {
        dudas.push({
          titulo: 'La referencia tiene varios botones',
          texto: `El pedido pide el botón "${pedidoBoton.texto}", pero la referencia tiene ${botonesRef.length} botones y no se sabe cuál cambiar. Cambialo a mano en el editor.`,
          seccion: 'cta', bloqueante: false, origen: 'boton-varios',
        })
      }
    } else if (pedidoBoton.texto || pedidoBoton.imagen) {
      const separador = canvas.find(esSeparador)
      const lugar = lugarDelBoton(pedido, vivas, textoActual, canvas, planFecha.ids)
      if (!separador || !lugar) {
        dudas.push({
          titulo: 'No se pudo agregar el botón del pedido',
          texto: `El pedido pide el botón "${pedidoBoton.texto}" y no se encontró dónde ponerlo en la pieza. Agregalo a mano.`,
          seccion: 'cta', bloqueante: true, origen: 'boton-sin-lugar',
        })
      } else {
        const sel = pedidoBoton.imagen || !pedidoBoton.texto ? null : elegirBoton(pedidoBoton.texto, prefs, null)
        const b = sel?.boton ?? (pedidoBoton.imagen ? botonDeSrc(pedidoBoton.imagen) : null)
        const html = armarBotonHtml({
          href: pedidoBoton.link ?? '#',
          src: pedidoBoton.imagen ?? (b ? urlDeBoton(b) : BOTON_BASE.src),
          alt: pedidoBoton.imagen ? (pedidoBoton.texto || b?.texto || '') : (b ? b.texto : pedidoBoton.texto),
          ancho: b ? b.ancho : BOTON_BASE.ancho,
          alto: b ? b.alto : BOTON_BASE.alto,
        })
        botonNuevo = {
          indice: lugar.indice, bloque: BTN_BLOQUE, separador, html, etiqueta: 'Botón agregado',
          resumen: `Botón "${pedidoBoton.texto || b?.texto || 'imagen del pedido'}" (${pedidoBoton.imagen ? 'imagen del pedido' : b ? b.archivo : BOTON_BASE.archivo}) con link ${pedidoBoton.link ?? '(sin link)'}`,
        }
        dudas.push({
          titulo: 'Se agregó un botón que la referencia no tenía',
          texto: `El pedido pide el botón "${pedidoBoton.texto || pedidoBoton.imagen}" y la referencia no tenía botón: se agregó ${lugar.donde}. Revisá que esté bien ubicado${pedidoBoton.imagen && !b ? ' y que el tamaño de la imagen sea el correcto' : ''}.`,
          seccion: 'cta', bloqueante: false, origen: 'boton-agregado',
        })
        if (pedidoBoton.imagen) { /* la imagen la trae el pedido */ }
        else if (!b) sinImagen(pedidoBoton.texto, 'Entró el botón base del editor con el texto del pedido en el alt.')
        else avisoVariante(sel.aviso, pedidoBoton.texto)
        if (!pedidoBoton.link) {
          dudas.push({
            titulo: 'Falta el link del botón',
            texto: `El pedido pide el botón "${pedidoBoton.texto}" pero ${linkPendiente(pedido) ? 'dice que el link está pendiente' : 'no trae el link'}. El botón entró con "#": cargá el link a mano.`,
            seccion: 'link', bloqueante: true, origen: 'boton-sin-link',
          })
        }
      }
    }
  }

  // Un solo cambio por ficha: si hubo varios reemplazos sobre el mismo texto
  // ya quedaron encadenados en textoActual; se deja el último con el "antes" original.
  const ultimos = new Map()
  for (const c of cambios) ultimos.set(`${c.id}|${c.tipo}`, c)
  const finales = [...ultimos.values()]

  // Aplicar al canvas / header / indicadores
  for (const c of finales) {
    if (c.tipo === 'legal') {
      const n = porId.get(c.id)?._n
      if (n != null) legalesAdicionales[n] = { ...legalesAdicionales[n], texto: c.despues }
      continue
    }
    if (c.tipo === 'quitar' || c.tipo === 'agregar') continue
    if (c.tipo === 'indicador') {
      const n = porId.get(c.id)._n
      indicadores[n] = { ...indicadores[n], sigla: c.sigla, valor: c.valor }
      continue
    }
    if (c.id === 'hdr') {
      imgPrincipal = c.tipo === 'alt' ? { ...imgPrincipal, alt: c.despues } : { ...imgPrincipal, src: c.despues }
      continue
    }
    const f = porId.get(c.id)
    if (quitados.has(f._b)) continue
    const b = canvas[f._b]
    const campo = f._campo
    let html = htmlDe(b)
    if (c.tipo === 'texto') html = actualizarCampoEnHtml(html, 'texto', campo.posicionOrden, { contenido: c.despues }, campo.posicionReal)
    else if (c.tipo === 'link') html = actualizarCampoEnHtml(html, 'link', campo.idx, { valor: c.despues })
    else if (c.tipo === 'alt') html = actualizarCampoEnHtml(html, 'imagen', campo.posicionReal, { alt: escAttr(c.despues) })
    else {
      html = actualizarCampoEnHtml(html, 'imagen', campo.posicionReal, {
        src: c.despues,
        ...(c.alt !== undefined ? { alt: escAttr(c.alt) } : {}),
        ...(c.width ? { width: c.width, height: c.height } : {}),
      })
      if (c.height) html = ajustarAlturaFila(html, c.height)
      // Botón largo: clase para mobile (solo si el bloque tiene una sola imagen, la del botón).
      if (c.width && (html.match(/<img\b/gi) ?? []).length === 1) html = conClaseDeBoton(html, c.width)
    }
    canvas[f._b] = { ...b, htmlEditado: html }
  }

  // Links por nombre de archivo ("Nombre archivo del link de X: ...pdf"): carpeta del link de la
  // referencia + archivo del pedido. Los <a> viven dentro de los bloques de texto, por eso se
  // cambian sobre el HTML ya armado. Se avisa para verificar que el archivo esté subido.
  const archivosAplicados = []
  for (const a of leerArchivosLinks(pedido)) {
    for (let bi = 0; bi < canvas.length; bi++) {
      if (quitados.has(bi)) continue
      const html = htmlDe(canvas[bi])
      const m = [...html.matchAll(/<a\b[^>]*?href=(["'])(.*?)\1/gi)].find(x => hrefCorresponde(x[2], a.clave))
      const url = m ? urlConArchivo(m[2], a.archivo) : null
      if (!m || !url || url === m[2]) continue
      canvas[bi] = { ...canvas[bi], htmlEditado: html.split(m[0]).join(m[0].replace(m[2], url)) }
      finales.push({ id: `archivo.${archivosAplicados.length}`, tipo: 'link', bloque: canvas[bi].nombre, bloqueIdx: bi, antes: m[2], despues: url })
      archivosAplicados.push({ ...a, url })
      break
    }
  }

  // Links que estaban en un texto (<a href>) y el texto nuevo ya no tiene.
  const hrefsDe = h => [...String(h ?? '').matchAll(/href=["']([^"']+)["']/gi)].map(m => m[1])
  const linksSacados = []
  for (const c of finales.filter(x => x.tipo === 'texto')) {
    for (const url of hrefsDe(c.antes)) {
      if (!hrefsDe(c.despues).includes(url) && !linksSacados.some(l => l.url === url)) linksSacados.push({ url, bloque: c.bloque })
    }
  }

  // Tabla del pedido → tabla de la referencia (por código).
  const dudasTabla = []
  const filasPedido = (leerSecciones(pedido).tabla ?? '').split('\n').map(l => l.replace(/^[•\-*]\s+/, '').trim()).filter(Boolean)
  if (filasPedido.length) {
    const tablas = tablasDelCanvas(canvas)
    const simples = tablas.filter(t => t.simple)
    if (filasPedido.some(l => l.includes('\t'))) {
      dudasTabla.push({ titulo: 'La tabla del pedido tiene varias columnas', texto: 'La app solo carga tablas de una columna. Hay que armar la tabla a mano en el editor.', origen: 'tabla-columnas' })
    } else if (!simples.length) {
      dudasTabla.push({ titulo: 'No se pudo cargar la tabla del pedido', texto: tablas.length ? 'La tabla de la referencia tiene varias columnas o una estructura que la app no edita. Hay que cargarla a mano.' : 'El pedido trae una tabla y no encontré una tabla en la referencia para cargarla. Hay que agregarla a mano.', origen: 'tabla-no-editable' })
    } else if (simples.length > 1) {
      dudasTabla.push({ titulo: 'La referencia tiene más de una tabla', texto: 'No se sabe en cuál cargar la tabla del pedido. Hay que cargarla a mano.', origen: 'tabla-no-editable' })
    } else {
      const t = simples[0]
      const r = armarTabla(t, filasPedido)
      if (r.error) dudasTabla.push({ titulo: 'No se pudo cargar la tabla del pedido', texto: 'La tabla del pedido no trae filas.', origen: 'tabla-no-editable' })
      else if (r.html) {
        canvas[t.indice] = { ...canvas[t.indice], htmlEditado: r.html }
        finales.push({ id: 'tabla', tipo: 'tabla', bloque: t.bloque.nombre ?? 'Tabla', bloqueIdx: t.indice, antes: r.antes, despues: r.despues })
      }
    }
  }
  for (const d of dudasTabla) dudas.push({ ...d, seccion: 'tabla', bloqueante: true })

  // Estructura: bloques que agregó la IA, renglones "Etiqueta: valor" del pedido
  // sin lugar (con vecinos claros) y bloques que se quitan. Se arma de una vez.
  const fichasVivas = fichas.filter(f => !quitados.has(f._b))
  const insertadas = new Set()
  const extraNorm = agregados.map(a => norm(a.texto)).join(' ')
  const inserciones = []
  agregados.forEach(a => {
    const f = a.ficha
    const bloque = canvas[f._b]
    const html = actualizarCampoEnHtml(htmlDe(bloque), 'texto', f._campo.posicionOrden,
      { contenido: conPrefijoImagenes(f.contenido, conEnvoltorio(f.contenido, formatoHtml(a.texto, pedidoMarcado))) }, f._campo.posicionReal)
    inserciones.push({ indice: f._b + 2, bloque, separador: canvas[f._b + 1], html })
  })
  renglonesNuevos(pedido, fichasVivas, textoActual, canvas, extraNorm).forEach(n => {
    insertadas.add(n.linea)
    inserciones.push({ indice: n.indice, bloque: n.bloque, separador: n.separador, html: n.html })
  })
  titularesNuevos(pedido, fichasVivas, textoActual, canvas, extraNorm).forEach(n => {
    insertadas.add(n.linea)
    inserciones.push({ indice: n.indice, bloque: n.bloque, separador: n.separador, html: n.html, etiqueta: 'Titular agregado', resumen: `Titular "${n.texto}"` })
    dudas.push({
      titulo: 'Se agregó un titular que la referencia no tenía',
      texto: `El pedido trae "${n.linea}" y la referencia no tenía ese título: se agregó "${n.texto}" con fondo rojo entre "${n.antes.slice(0, 40)}…" y "${n.despues.slice(0, 40)}…". Revisá que corresponda y esté bien ubicado.`,
      seccion: 'copy', bloqueante: false, origen: 'titular-agregado',
    })
  })
  if (botonNuevo) {
    inserciones.push(botonNuevo)
    // Si el código agregó el botón, el aviso de la IA de que el CTA no tiene lugar sobra.
    for (let i = dudas.length - 1; i >= 0; i--) if (dudas[i].origen === 'ia' && dudas[i].seccion === 'cta' && dudas[i].motivo === 'sin_lugar') dudas.splice(i, 1)
  }
  const sello = Date.now().toString(36)
  const conBloques = inserciones.map((ins, k) => {
    finales.push({ id: `nuevo.${k}`, tipo: 'agregar', bloque: ins.etiqueta ?? 'Bloque agregado', antes: '', despues: ins.html, ...(ins.resumen ? { resumen: ins.resumen } : {}) })
    return { indice: ins.indice, bloques: [
      { ...ins.bloque, instanceId: `${ins.bloque.instanceId}-pedido-${sello}-${k}`, htmlEditado: ins.html },
      { ...ins.separador, instanceId: `${ins.separador.instanceId}-pedido-${sello}-${k}` },
    ] }
  })
  canvas = reconstruirCanvas(canvas, quitados, conBloques)

  // Indicación sobre el legal ("cambiemos por 26/11"): no se carga como texto.
  if (legalSupuesto) {
    dudas.push({
      titulo: 'Se cambió una fecha del legal según la indicación del pedido',
      texto: `El pedido dice "${instruccionLegal.slice(0, 160)}" sobre el legal. Se cambió ${legalSupuesto.de} por ${legalSupuesto.a} (se tomó como la fecha final de vigencia). Si se refería a otra fecha o a otro dato, corregilo a mano.`,
      seccion: 'legal', bloqueante: false, origen: 'legal-fecha-supuesta',
    })
  }
  let dudaLegalInstr = null
  if (legalSigueTexto) {
    dudas.push({
      titulo: 'Se actualizó la fecha del legal según el texto del pedido',
      texto: `El pedido cambió "${legalSigueTexto.texto}" y el legal tenía ese mismo rango, así que se cambió "${legalSigueTexto.de}" por "${legalSigueTexto.a}". Revisá que la redacción del legal quede bien.`,
      seccion: 'legal', bloqueante: false, origen: 'legal-sigue-texto',
    })
  }
  if (instruccionLegal && !finales.some(c => c.tipo === 'legal')) {
    dudas.push(dudaLegalInstr = {
      titulo: 'El pedido tiene una indicación para el legal',
      texto: `El pedido dice "${instruccionLegal.slice(0, 160)}" sobre el legal y no se pudo aplicar sola (no quedó claro qué cambiar). Revisá que el legal tenga lo que pide el pedido.`,
      seccion: 'legal', bloqueante: false, origen: 'legal-instruccion',
    })
  }

  // Legal: lo carga el código, literal.
  const legal = extraerLegal(pedido)
  if (legal?.especifico) {
    const antes = legalesAdicionales.map(l => l.texto).join('\n')
    if (colapsar(antes) !== legal.especifico) {
      const id = legalesAdicionales[0]?.id ?? 'legal-pedido'
      legalesAdicionales = [{ id, texto: legal.especifico }, ...legalesAdicionales.slice(1)]
      finales.push({ id: 'legal.0', tipo: 'legal', bloque: 'Legal', antes, despues: legal.especifico })
    }
    const dif = compararConLegalFijo(legal.tramoFijo)
    if (dif) {
      const detalle = dif.pares.map(p => p.fijo
        ? `el pedido dice "${p.pedido.slice(0, 200)}" y el legal fijo dice "${p.fijo.slice(0, 200)}"`
        : `el pedido tiene "${p.pedido.slice(0, 200)}", que el legal fijo no incluye`).join('; ')
      dudas.push({
        titulo: 'El legal del pedido difiere del legal fijo del editor',
        texto: `El editor agrega siempre su legal fijo y no se puede editar desde acá: ${detalle}. Si corresponde la frase del pedido, hay que ajustarla aparte.`,
        seccion: 'legal', bloqueante: false, origen: 'legal',
      })
    }
  }

  // Día de la semana que no coincide con la fecha del pedido (cálculo de calendario).
  // Con año en la fecha se calcula directo; sin año se toma el de las fechas con año del
  // legal y del pedido o, si no hay ninguna, la ocurrencia más cercana a hoy.
  const fechasConAnioPedido = leerFechas(`${legalesAdicionales.map(l => textoPlano(l.texto)).join(' ')} ${pedido}`).filter(f => f.a != null)
  const inconsistentesPedido = [...diasInconsistentes(pedido)]
  for (const x of diasInconsistentesEnTexto(pedido, fechasConAnioPedido, hoy)) {
    if (!inconsistentesPedido.some(y => y.texto.toLowerCase().startsWith(x.texto.toLowerCase()))) inconsistentesPedido.push(x)
  }
  for (const x of inconsistentesPedido) {
    dudas.push({
      titulo: 'El día de la semana no coincide con la fecha',
      texto: `El pedido dice "${x.texto}", pero el ${x.dia} ${x.fecha} cae ${x.real}. Confirmar cuál es la fecha correcta.`,
      seccion: 'fecha', bloqueante: true, origen: 'calendario',
    })
  }

  // Día de la semana de los textos que el pedido cargó en la pieza (el año sale de las
  // fechas con año del legal final y del pedido).
  {
    const conAnio = fechasConAnioPedido
    const yaAvisados = new Set(dudas.filter(d => d.origen === 'calendario').map(d => d.texto.toLowerCase()))
    const vistos = new Set()
    for (const c of finales) {
      if (c.tipo !== 'texto' && c.tipo !== 'agregar') continue
      for (const x of diasInconsistentesEnTexto(textoPlano(c.despues), conAnio, hoy)) {
        if (vistos.has(x.texto) || [...yaAvisados].some(t => t.includes(`"${x.texto.toLowerCase()}"`))) continue
        vistos.add(x.texto)
        dudas.push({
          titulo: 'El día de la semana no coincide con la fecha',
          texto: `La pieza dice "${x.texto}", pero el ${x.dia} ${x.fecha} cae ${x.real}. Confirmar cuál es la fecha correcta.`,
          seccion: 'fecha', bloqueante: true, origen: 'calendario-pieza',
        })
      }
    }
  }

  // Un rechazo sobre un bloque que el código terminó quitando ya no tiene sentido.
  for (let i = rechazadas.length - 1; i >= 0; i--) {
    const f = porId.get(rechazadas[i].op?.id)
    if (f && quitados.has(f._b)) { rechazadas.splice(i, 1); continue }
    // Un reemplazo de bloque rechazado sobre un bloque que el código terminó resolviendo también sobra.
    if (f && rechazadas[i].op?.op === 'reemplazar_bloque' && finales.some(c => c.id === f.id && c.tipo === 'texto')) rechazadas.splice(i, 1)
  }

  // Renglones del pedido que no entraron en la pieza.
  // Se compara contra todo el texto final de la pieza (tablas y bloques sin fichas incluidos).
  const textoPieza = [...canvas.map(b => textoPlano(htmlDe(b))), ...legalesAdicionales.map(l => textoPlano(l.texto))].join(' ')
  const norm_archivos = archivosAplicados.map(a => norm(a.linea)).join(' ')
  const sinLugar = lineasSinLugar(pedido, fichasVivas, textoActual, insertadas, `${extraNorm} ${textoPieza} ${norm_archivos}`)
  for (const linea of lineasInstruccion(pedido, fichasVivas, textoActual, insertadas, `${extraNorm} ${textoPieza}`).slice(0, 5)) {
    dudas.push({
      titulo: 'El pedido pide algo que la app no hace sola',
      texto: `El pedido dice "${linea.slice(0, 160)}" y la app no lo puede hacer desde acá. Revisalo a mano.`,
      seccion: 'copy', bloqueante: false, origen: 'instruccion',
    })
  }
  // Si el código ya detectó renglones sin lugar, esas dudas de la IA sobran.
  if (sinLugar.length) for (let i = dudas.length - 1; i >= 0; i--) if (dudas[i].origen === 'ia' && dudas[i].motivo === 'sin_lugar') dudas.splice(i, 1)
  for (const linea of sinLugar.slice(0, 5)) {
    dudas.push({
      titulo: 'Dato del pedido que no está en la pieza',
      texto: `El pedido trae "${linea.slice(0, 160)}" y no aparece en la pieza. Si corresponde, hay que agregarlo a mano en el editor.`,
      seccion: 'copy', bloqueante: false, origen: 'sin-lugar', motivo: 'sin_lugar',
    })
  }

  // Links armados con el nombre de archivo del pedido: la duda de la IA ("faltan los links") sobra.
  if (archivosAplicados.length) {
    for (let i = dudas.length - 1; i >= 0; i--) {
      const d = dudas[i]
      if (d.origen === 'ia' && d.seccion === 'link' && (archivosAplicados.some(a => String(d.texto ?? '').includes(a.archivo)) || /archivo|pdf|aviso|suplemento/i.test(`${d.titulo ?? ''} ${d.texto ?? ''}`))) dudas.splice(i, 1)
    }
    dudas.push({
      titulo: 'Links armados con el nombre de archivo del pedido',
      texto: `El pedido trae solo el nombre de archivo. Se mantuvo la carpeta de la referencia: ${archivosAplicados.map(a => a.url).join(' · ')}. Verificá que los archivos estén subidos con ese nombre en esa ruta.`,
      seccion: 'link', bloqueante: false, origen: 'link-archivo',
    })
  }

  // Datos de la referencia que el pedido reemplazó en un lugar y quedaron en otro.
  const viejos = buscarDatosViejos({ fichas: fichasVivas, finales, textoActual })
  // Si todo lo viejo está en links y la IA ya avisó de un link bloqueante, no se repite.
  const iaYaAvisoLinks = viejos.every(v => v.tipo === 'link') && dudas.some(d => d.origen === 'ia' && d.seccion === 'link' && d.bloqueante)
  if (viejos.length && !iaYaAvisoLinks) {
    const lista = [...new Set(viejos.flatMap(v => v.tokens))].slice(0, 5).join(', ')
    const donde = [...new Set(viejos.map(v => v.bloque))].slice(0, 4).join(', ')
    dudas.unshift({
      titulo: 'Quedan datos viejos de la referencia',
      texto: `El pedido reemplazó datos de la referencia, pero ${lista} sigue apareciendo en: ${donde}. Hay que corregirlo a mano en el editor.`,
      seccion: viejos.every(v => v.tipo === 'link') ? 'link' : 'copy', bloqueante: true, origen: 'dato-viejo',
    })
  }

  // Fecha que el pedido cambió en un lugar y sigue vieja en otro.
  const fechasViejas = buscarFechasViejas({ fichas: fichasVivas, finales, textoActual })
  let fechaViejaEnLegal = false
  if (fechasViejas.length) {
    const v = fechasViejas[0]
    const mismas = fechasViejas.filter(x => x.fecha === v.fecha)
    fechaViejaEnLegal = mismas.some(x => x.bloque === 'Legal')
    const donde = [...new Set(mismas.map(x => x.bloque))].slice(0, 3).join(', ')
    dudas.push({
      titulo: 'Una fecha cambiada sigue en otro lugar de la pieza',
      texto: `El pedido sacó la fecha ${v.fecha} de un texto, pero sigue en: ${donde} ("${v.en}"). Confirmá si también tiene que cambiar.`,
      seccion: 'fecha', bloqueante: false, origen: 'fecha-vieja',
    })
  }

  // Día de la semana + número sin mes ("Viernes 6", "Del sábado 7 al martes 10") que el
  // pedido no trae, cuando el pedido cambió una fecha de la pieza: pueden haber quedado viejos.
  const cambioFecha = finales.some(c => c.tipo === 'texto' && leerFechas(textoPlano(c.antes)).some(a => !leerFechas(textoPlano(c.despues)).some(b => b.d === a.d && b.m === a.m)))
  if (cambioFecha) {
    const RE_DIA_SIN_MES = /\b(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)s?\s+(\d{1,2})\b(?!\s*(?:de\b|\/|hs?\b)|:\d)/gi
    const enPedido = plegar(pedido)
    const sueltos = [...new Set(canvas.flatMap(b => [...textoPlano(htmlDe(b)).matchAll(RE_DIA_SIN_MES)].map(m => m[0])))]
      .filter(m => !enPedido.includes(plegar(m)))
    if (sueltos.length) {
      dudas.push({
        titulo: 'Quedan días sin mes que pueden estar viejos',
        texto: `El pedido cambió una fecha, pero la pieza todavía menciona ${sueltos.slice(0, 4).map(m => `"${m}"`).join(', ')} (día y número, sin mes) y el pedido no los trae. Confirmá si también tienen que cambiar.`,
        seccion: 'fecha', bloqueante: false, origen: 'dia-sin-mes',
      })
    }
  }

  // Imagen nueva con el texto alternativo de la referencia.
  for (const c of finales) {
    if (c.tipo !== 'imagen' || normUrl(c.antes) === normUrl(c.despues)) continue
    if (finales.some(x => x.tipo === 'alt' && x.id === c.id)) continue
    const alt = c.id === 'hdr' ? resultado.imgPrincipal?.alt : porId.get(c.id)?.alt
    if (!String(alt ?? '').trim()) continue
    dudas.push({
      titulo: 'La imagen nueva conserva el texto alternativo de la referencia',
      texto: `Se cambió la imagen de ${c.bloque}, pero su texto alternativo (alt) sigue siendo "${String(alt).slice(0, 100)}". Revisalo.`,
      seccion: c.id === 'hdr' ? 'header' : 'copy', bloqueante: false, origen: 'alt-viejo', imagenId: c.id,
    })
  }
  // Alt que se leyó de la imagen nueva: se aplicó, pero conviene mirarlo.
  for (const c of finales) {
    if (c.tipo !== 'alt' || !c.leido) continue
    dudas.push({
      titulo: 'El texto alternativo se leyó de la imagen nueva',
      texto: `Se cambió la imagen de ${c.bloque} y su texto alternativo (alt) se leyó de la imagen: "${String(c.despues).slice(0, 100)}". Revisá que esté bien.`,
      seccion: c.id === 'hdr' ? 'header' : 'copy', bloqueante: false, origen: 'alt-leido',
    })
  }

  // Variables de la plataforma (<*Nombre*>) que el cambio dejó afuera.
  const textoFinalPieza = fichasVivas.filter(f => f.tipo === 'texto').map(f => finales.find(c => c.id === f.id && c.tipo === 'texto')?.despues ?? textoActual.get(f.id) ?? f.contenido).join('\n')
  const variablesFinales = variablesDe(textoFinalPieza)
  const perdidas = new Set()
  for (const c of finales) {
    if (c.tipo !== 'texto' && c.tipo !== 'quitar') continue
    for (const v of variablesDe(c.antes)) if (!variablesFinales.has(v)) perdidas.add(v)
  }
  if (perdidas.size) {
    dudas.push({
      titulo: 'Se perdió una variable de la plataforma',
      texto: `La referencia usaba ${[...perdidas].slice(0, 3).map(v => `<*${v}*>`).join(', ')} y la pieza ya no la tiene. Confirmá que no hace falta.`,
      seccion: 'copy', bloqueante: false, origen: 'variable-perdida',
    })
  }

  // Fecha del pedido posterior al fin de vigencia del legal.
  const secs = leerSecciones(pedido)
  const finLegal = fechaMasTardia(legalesAdicionales.map(l => textoPlano(l.texto)).join(' '))
  if (finLegal && !fechaViejaEnLegal) {
    const sinFechasPosteriores = t => String(t ?? '').split(/\r?\n/).filter(l => !/^[ \t]*(?:[-•*][ \t]*)?\**[ \t]*(?:fecha[ \t]+de[ \t]+)?(?:liquidaci|emisi|pago|vencimiento|amortizaci)/i.test(l)).join('\n')
    for (const [seccion, texto] of [['fecha', secs.fecha], ['copy', sinFechasPosteriores(secs.copy)]]) {
      const pasada = leerFechas(texto ?? '').find(f => compararFechas({ d: f.d, m: f.m, a: f.a ?? finLegal.a }, finLegal) > 0)
      if (!pasada) continue
      // "Actualicemos fecha" sin fecha nueva: una sola duda, en rojo, que dice qué falta.
      if (dudaLegalInstr && /fecha|vigencia/i.test(instruccionLegal)) {
        const textoLegal = legalesAdicionales.map(l => textoPlano(l.texto)).join(' ')
        const rango = textoLegal.match(/del?\s+\d{1,2}\/\d{1,2}\/\d{2,4}\s+al\s+\d{1,2}\/\d{1,2}\/\d{2,4}/i)?.[0]
          ?? `vence el ${String(finLegal.d).padStart(2, '0')}/${String(finLegal.m).padStart(2, '0')}/${finLegal.a}`
        dudas.splice(dudas.indexOf(dudaLegalInstr), 1)
        dudas.push({
          titulo: 'El legal tiene que actualizar la fecha y falta el dato',
          texto: `El pedido dice "${instruccionLegal.slice(0, 120)}" sobre el legal, pero no trae la fecha nueva. El legal dice "${rango}" y el pedido menciona "${pasada.texto}". No se inventa el rango: completalo a mano o pedíselo a quien hizo el pedido.`,
          seccion: 'legal', bloqueante: true, origen: 'legal-instruccion',
        })
        break
      }
      dudas.push({
        titulo: 'Una fecha del pedido es posterior al fin de vigencia del legal',
        texto: `El pedido menciona "${pasada.texto}" (sección ${seccion === 'fecha' ? 'Fecha' : 'Copy'}), pero el legal vence el ${String(finLegal.d).padStart(2, '0')}/${String(finLegal.m).padStart(2, '0')}/${finLegal.a}. Confirmá si hay que actualizar el legal.`,
        seccion: 'legal', bloqueante: false, origen: 'fecha-legal',
      })
      break
    }
  }

  // Un texto nuevo sacó un link de la referencia.
  // Si el botón nuevo lleva el link del pedido, el link que salió del texto ya está cubierto.
  const botonCubreLink = !!(botonNuevo && pedidoBoton?.link)
  for (const l of botonCubreLink ? [] : linksSacados.slice(0, 3)) {
    dudas.push({
      titulo: 'Se sacó un link de la referencia',
      texto: `Al cargar el texto del pedido en ${l.bloque} se sacó el link ${String(l.url).slice(0, 120)}. Si tiene que seguir en la pieza, agregalo a mano en el editor.`,
      seccion: 'cta', bloqueante: false, origen: 'link-quitado',
    })
  }

  // Link pendiente: si el pedido lo declara pendiente, ningún link heredado de
  // la referencia es confiable.
  const hayCambioDeLink = finales.some(c => c.tipo === 'link')
  const heredados = fichas.filter(f => f.tipo === 'link' && /^https?:/i.test(f.valor ?? '') && !linksSacados.some(l => l.url === f.valor))
  if (linkPendiente(pedido) && !hayCambioDeLink && heredados.length) {
    dudas.unshift({
      titulo: 'Link viejo todavía en la pieza',
      texto: `El pedido dice que el link está pendiente, pero la pieza conserva links de la referencia (${heredados.map(f => f.valor).slice(0, 3).join(', ')}). Puede quedar apuntando a un evento viejo.`,
      seccion: 'link', bloqueante: true, origen: 'link-pendiente',
    })
  }

  return {
    resultado: { ...resultado, canvas, imgPrincipal, legalesAdicionales, indicadores },
    cambios: finales,
    dudas: dudas.map(d => ({ ...d, tipo: d.bloqueante ? 'corregir' : 'confirmar' })),
    rechazadas,
  }
}
