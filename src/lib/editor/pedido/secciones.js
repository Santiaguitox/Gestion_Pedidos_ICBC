// Lectura del TEXTO DEL PEDIDO por código, sin IA: secciones ("Header:",
// "Copy:", "Legal:"...), corte del legal y detección de "link pendiente".
//
// Lo mecánico no se le pide a la IA: el legal es un texto largo que tiene que
// pasar LITERAL (cualquier retoque es un riesgo) y además es el grueso de los
// tokens del pedido. Por eso el legal se corta acá y se carga tal cual; a la IA
// solo le viaja el resto del pedido (ver pedidoSinLegal).

import { LEGAL_FIJO_HTML } from '../constantes.js'

// Frase con la que arranca el legal fijo del editor. Todo lo que viene desde
// acá en el pedido es el legal estándar; lo anterior es el legal específico.
export const ANCLA_LEGAL_FIJO = 'El titular de los datos personales'

// "CTA recuadro" va antes que "CTA" para que la alternancia no lo corte.
const RE_CABECERA = /^[ \t]*(?:[-•*][ \t]*)?(referencias?|refes?|header|copy|contenido|titular|t[ií]tulo|fecha|hora|cta[ \t]+recuadro|cta|link|tabla|legal(?:es)?)(?:[ \t]*\([^)\n]*\))?[ \t]*:[ \t]*(.*)$/i

// Clave canónica de una cabecera: "LEGALES" → legal, "Refes" → referencia,
// "Contenido" → copy (los pedidos reales no siempre usan los nombres exactos).
function claveDeCabecera(texto) {
  const k = String(texto).toLowerCase().replace(/\s+/g, '_')
  if (k === 'legales') return 'legal'
  if (k === 'referencias' || k === 'refes' || k === 'refe' || k === 'ref') return 'referencia'
  if (k === 'contenido' || k === 'titular' || k === 'titulo' || k === 'título') return 'copy'
  return k
}

// Espacios y saltos de línea colapsados a un solo espacio.
export function colapsar(texto) {
  return String(texto ?? '').replace(/\s+/g, ' ').trim()
}

// Texto plano de un HTML (tags fuera, entidades comunes resueltas).
export function textoPlano(html) {
  return colapsar(
    String(html ?? '')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&amp;/gi, '&'),
  )
}

// { referencia, refe, header, copy, fecha, hora, cta, cta_recuadro, link,
//   legal } → texto de cada sección (las repetidas se concatenan). Un pedido
// sin ninguna cabecera conocida devuelve {}.
export function leerSecciones(pedido) {
  const secciones = {}
  let actual = null
  for (const linea of String(pedido ?? '').split(/\r?\n/)) {
    const m = linea.match(RE_CABECERA)
    if (m) {
      actual = claveDeCabecera(m[1])
      secciones[actual] = secciones[actual] ?? ''
      if (m[2].trim()) secciones[actual] += (secciones[actual] ? '\n' : '') + m[2].trim()
      continue
    }
    if (actual && linea.trim()) secciones[actual] += (secciones[actual] ? '\n' : '') + linea.trim()
  }
  for (const k of Object.keys(secciones)) secciones[k] = secciones[k].trim()
  return secciones
}

// Líneas del pedido en su orden, cada una con su sección: [{ clave, texto }]. La cabecera
// con texto en la misma línea ("CTA: Inscribite") cuenta como una línea de esa sección;
// una cabecera sola no genera línea. Sirve para saber qué va antes y qué después de otra
// sección (por ejemplo, dónde va un botón).
export function lineasPorSeccion(pedido) {
  const salida = []
  let actual = null
  for (const linea of String(pedido ?? '').split(/\r?\n/)) {
    const m = linea.match(RE_CABECERA)
    if (m) {
      actual = claveDeCabecera(m[1])
      if (m[2].trim()) salida.push({ clave: actual, texto: m[2].trim(), cabecera: true })
      else salida.push({ clave: actual, texto: '', cabecera: true })
      continue
    }
    if (actual && linea.trim()) salida.push({ clave: actual, texto: linea.trim(), cabecera: false })
  }
  return salida
}

// Legal del pedido, separado en específico (lo que hay que cargar como legal
// adicional) y el tramo que coincide con el legal fijo del editor.
//  - Sin sección "Legal:" → null.
//  - Sin la frase ancla → todo el legal es específico.
// Una sección Legal corta, sin el tramo fijo, no es un texto legal sino una
// indicación ("cambiemos por 26/11"): no se carga como legal.
const MIN_LEGAL_LITERAL = 300
// "Legal: ídem refe", "igual", "mantener": no hay nada que cambiar ni que cargar.
const RE_LEGAL_IGUAL = /^(todo\s+igual|igual\b|[ií]d[eé]m\b|mantener|mantenemos|sin\s+cambios|dejar\s+igual)/i
export function legalEsIgual(pedido) {
  const bruto = colapsar(leerSecciones(pedido).legal ?? '')
  return !!bruto && bruto.length < MIN_LEGAL_LITERAL && !bruto.includes(ANCLA_LEGAL_FIJO) && RE_LEGAL_IGUAL.test(bruto)
}

export function legalEsInstruccion(pedido) {
  const bruto = leerSecciones(pedido).legal
  if (!bruto || legalEsIgual(pedido)) return null
  const limpio = colapsar(bruto.replace(/\[([^\]]+)\]\((?:https?:|mailto:)[^)\s]*\)/g, '$1'))
  return limpio.length < MIN_LEGAL_LITERAL && !limpio.includes(ANCLA_LEGAL_FIJO) ? limpio : null
}

export function extraerLegal(pedido) {
  const bruto = leerSecciones(pedido).legal
  if (!bruto || legalEsInstruccion(pedido) || legalEsIgual(pedido)) return null
  // Al copiar de Gmail los links llegan como [texto](url): se deja el texto.
  const texto = colapsar(bruto.replace(/\[([^\]]+)\]\((?:https?:|mailto:)[^)\s]*\)/g, '$1'))
  if (!texto) return null
  const i = texto.indexOf(ANCLA_LEGAL_FIJO)
  if (i === -1) return { especifico: texto, tramoFijo: null }
  const especifico = texto.slice(0, i).trim()
  return { especifico: especifico || null, tramoFijo: texto.slice(i).trim() }
}

// Oraciones de un texto (corte en punto + mayúscula/paréntesis siguiente).
// Se aplica igual a los dos lados de la comparación, así los cortes en
// abreviaturas ("Av. Pte.") son consistentes.
function oraciones(texto) {
  // Al sacar los tags (ej. un <a> pegado a un punto) queda un espacio antes de
  // la puntuación: se limpia en los dos lados para que no cuente como diferencia.
  return colapsar(texto).replace(/\s+([.,;:])/g, '$1').split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ(])/).map(o => o.trim()).filter(Boolean)
}

// Compara el tramo "fijo" del pedido con el legal fijo del editor (que está
// bloqueado y no se puede editar). Devuelve null si coincide, o las frases del
// pedido que NO están en el legal fijo, cada una con la frase del legal fijo
// que más se le parece (misma apertura) para mostrar cuál es la diferencia.
export function compararConLegalFijo(tramoFijo) {
  if (!tramoFijo) return null
  const fijas = oraciones(textoPlano(LEGAL_FIJO_HTML))
  const conjunto = new Set(fijas)
  const distintas = oraciones(tramoFijo).filter(o => !conjunto.has(o))
  if (distintas.length === 0) return null
  const apertura = o => o.split(' ').slice(0, 3).join(' ').toLowerCase()
  const pares = distintas.map(frase => ({
    pedido: frase,
    fijo: fijas.find(f => apertura(f) === apertura(frase)) ?? null,
  }))
  return { frases: distintas, pares }
}

// ¿El pedido dice que el link está pendiente / no lo da?
export function linkPendiente(pedido) {
  const link = leerSecciones(pedido).link
  if (!link) return false
  return /pendiente|a confirmar|a definir|por definir|tbd|falta|todav[ií]a|sin link|no hay/i.test(link)
}

// Pedido para la IA: igual al original pero sin el texto del legal (se carga
// por código). Si no hay sección Legal, queda tal cual.
export function pedidoSinLegal(pedido) {
  const lineas = String(pedido ?? '').split(/\r?\n/)
  const salida = []
  let enLegal = false
  let quitados = 0
  for (const linea of lineas) {
    const m = linea.match(RE_CABECERA)
    if (m) {
      enLegal = claveDeCabecera(m[1]) === 'legal'
      if (enLegal) {
        quitados += m[2].length
        salida.push('Legal:')
        continue
      }
    } else if (enLegal) {
      quitados += linea.length
      continue
    }
    salida.push(linea)
  }
  if (quitados > 0) {
    const i = salida.lastIndexOf('Legal:')
    salida.splice(i + 1, 0, `(texto legal de ${quitados} caracteres: no se envía, la app lo carga tal cual)`)
  }
  return salida.join('\n').trim()
}

// ── Secciones del pedido para la UI ──────────────────────────────────────

// Secciones que se muestran como chips, en el orden del pedido recomendado.
export const SECCIONES = [
  { clave: 'referencia', etiqueta: 'Referencia' },
  { clave: 'header', etiqueta: 'Header' },
  { clave: 'copy', etiqueta: 'Copy' },
  { clave: 'tabla', etiqueta: 'Tabla' },
  { clave: 'fecha', etiqueta: 'Fecha' },
  { clave: 'cta', etiqueta: 'CTA' },
  { clave: 'link', etiqueta: 'Link' },
  { clave: 'legal', etiqueta: 'Legal' },
]

// Lleva lo que escribe la IA (o la cabecera cruda) a una clave de SECCIONES.
// Devuelve null si no corresponde a ninguna.
export function normalizarSeccion(valor) {
  const v = String(valor ?? '').toLowerCase().trim().replace(/\s+/g, '_')
  if (v === 'refe' || v === 'referencia') return 'referencia'
  if (v === 'hora') return 'fecha'
  if (v === 'cta_recuadro') return 'cta'
  return SECCIONES.some(x => x.clave === v) ? v : null
}

// Posición (en caracteres) de la cabecera de cada sección dentro del texto,
// para poder llevar el cursor ahí. { clave: { inicio, fin } }: "inicio" es el
// comienzo de la línea de la cabecera y "fin" el comienzo de la siguiente
// cabecera (o el final del texto). Si una sección aparece más de una vez
// se usa la primera.
export function posicionesSecciones(pedido) {
  const texto = String(pedido ?? '')
  const marcas = []
  let offset = 0
  for (const linea of texto.split('\n')) {
    const m = linea.match(RE_CABECERA)
    if (m) marcas.push({ clave: normalizarSeccion(claveDeCabecera(m[1])), inicio: offset })
    offset += linea.length + 1
  }
  const salida = {}
  marcas.forEach((marca, i) => {
    if (!marca.clave || salida[marca.clave]) return
    salida[marca.clave] = { inicio: marca.inicio, fin: marcas[i + 1]?.inicio ?? texto.length }
  })
  return salida
}

// Días de la semana que no coinciden con su fecha ("lunes 2 de diciembre de 2026").
// Solo se revisan las fechas que traen año. Es un cálculo de calendario, no de IA.
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const sinTilde = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function diasInconsistentes(pedido) {
  const re = /\b(domingo|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado)\s+(\d{1,2})\s+de\s+([a-záéíóú]+)\s+de\s+(\d{4})\b/gi
  const salida = []
  for (const m of String(pedido ?? '').matchAll(re)) {
    const dia = Number(m[2])
    const mes = MESES.findIndex(x => sinTilde(x) === sinTilde(m[3]))
    const anio = Number(m[4])
    if (mes === -1) continue
    const f = new Date(Date.UTC(anio, mes, dia))
    if (f.getUTCMonth() !== mes || f.getUTCDate() !== dia) continue
    const real = DIAS[f.getUTCDay()]
    if (sinTilde(real) !== sinTilde(m[1])) {
      salida.push({ texto: m[0], dia: m[1].toLowerCase(), fecha: `${dia} de ${m[3].toLowerCase()} de ${anio}`, real })
    }
  }
  return salida
}

// Días de la semana del texto que no coinciden con el calendario, para textos que
// el pedido cargó en la pieza. Reconoce "lunes 7 de diciembre", "lunes 7 y martes 8
// de diciembre" (el mes puede venir después) y con o sin año. Sin año se toma el
// más cercano a las fechas con año que haya en `fechasConAnio` ([{ d, m, a }]).
const RE_DIA = '(domingo|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado)'
const RE_MES = `(${MESES.join('|')})`
// Sin ningún año de referencia se toma la ocurrencia más cercana a `hoy`, con
// preferencia por el futuro: una fecha pasada solo se toma si es de hace menos de ~2 meses.
const DIAS_PASADO_OK = 60
function anioMasCercano(dia, mes, hoy) {
  const ref = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
  const cand = [hoy.getFullYear() - 1, hoy.getFullYear(), hoy.getFullYear() + 1]
    .map(a => ({ a, delta: (Date.UTC(a, mes, dia) - ref) / 86400000 }))
    .filter(x => x.delta >= -DIAS_PASADO_OK)
    .sort((x, y) => x.delta - y.delta)
  return cand[0].a
}

export function diasInconsistentesEnTexto(texto, fechasConAnio = [], hoy = new Date()) {
  const t = String(texto ?? '')
  const salida = []
  const re = new RegExp(`\\b${RE_DIA}\\s+(\\d{1,2})(?:\\s+de\\s+${RE_MES}(?:\\s+de(?:l)?\\s+(\\d{4}))?)?(?!\\p{L})`, 'giu')
  for (const m of t.matchAll(re)) {
    let mesNombre = m[3]
    let anio = m[4] ? Number(m[4]) : null
    let fin = m.index + m[0].length
    if (!mesNombre) {
      const resto = t.slice(fin, fin + 60)
      const sig = resto.match(new RegExp(`^(?:\\s*(?:,|y|e|o|al|a|-|–)\\s*(?:${RE_DIA}\\s+)?\\d{1,2})*\\s+de\\s+${RE_MES}(?:\\s+de(?:l)?\\s+(\\d{4}))?`, 'iu'))
      if (!sig) continue
      mesNombre = sig[sig.length - 2]
      anio = sig[sig.length - 1] ? Number(sig[sig.length - 1]) : null
    }
    const dia = Number(m[2])
    const mes = MESES.findIndex(x => sinTilde(x) === sinTilde(mesNombre))
    if (mes === -1) continue
    if (anio == null) {
      if (!fechasConAnio.length) { anio = anioMasCercano(dia, mes, hoy) } else {
      const dist = a => Math.min(...fechasConAnio.map(f => Math.abs(Date.UTC(a, mes, dia) - Date.UTC(f.a, f.m - 1, f.d))))
      const cand = [...new Set(fechasConAnio.flatMap(f => [f.a - 1, f.a, f.a + 1]))]
      anio = cand.sort((x, y) => dist(x) - dist(y))[0]
      }
    }
    const f = new Date(Date.UTC(anio, mes, dia))
    if (f.getUTCMonth() !== mes || f.getUTCDate() !== dia) continue
    const real = DIAS[f.getUTCDay()]
    if (sinTilde(real) !== sinTilde(m[1])) {
      salida.push({ texto: m[0], dia: m[1].toLowerCase(), fecha: `${dia} de ${MESES[mes]} de ${anio}`, real })
    }
  }
  return salida
}
