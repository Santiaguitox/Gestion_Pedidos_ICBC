// Fecha y hora del pedido (sección "Fecha:" / "Hora:") → textos de la referencia, por
// código. La referencia suele tener un renglón en prosa ("Miércoles 3 de diciembre a las
// 10 hs."); el pedido trae los datos con etiqueta. Se cambian solo la fecha, el día de la
// semana y la hora, conservando la redacción, la mayúscula y el formato de la hora de la
// referencia. La fecha vieja se cambia en todos los textos donde aparece.
//
// Solo se actúa cuando el pedido trae UNA fecha (y, si trae hora, una sola). Con varias
// fechas ("7 y 8 de diciembre") o un formato que no se entiende, no se toca nada y sigue
// el camino de siempre (IA).

import { leerFechas, adaptarFechas, claveDeFecha } from './fechas.js'
import { leerSecciones } from './secciones.js'

const DIA = /^(?:domingo|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado)$/i
const RE_HORA = /(?<![\d:/])(\d{1,2})(?::(\d{2}))?(\s*)(hs\.?|hrs\.?|horas|h)(?!\p{L})/giu
const TILDES = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú' }
const decodificar = t => t.replace(/&([aeiou])acute;/g, (_, v) => TILDES[v])
// Los tags se tapan con espacios del mismo largo: los índices siguen siendo los del HTML.
const tapar = html => String(html).replace(/<[^>]*>/g, m => ' '.repeat(m.length))

function horaDe(texto) {
  const hs = [...texto.matchAll(RE_HORA)]
  if (hs.length !== 1) return null
  const m = hs[0]
  // "de 10 a 12 hs": es un rango, no una hora.
  if (/\d\s*(?:a|y|e|-|–)\s*$/i.test(texto.slice(0, m.index))) return null
  return { h: m[1], m: m[2] ?? null }
}

function datosDelPedido(pedido) {
  const s = leerSecciones(pedido)
  const texto = [s.fecha, s.hora].filter(Boolean).join(' ')
  const fechas = leerFechas(texto)
  if (fechas.length !== 1) return null
  // "lunes 7 y martes 8 de diciembre": el 7 no trae mes pero también es una fecha.
  if (/\d\s*(?:y|e|al|a|-|–|,)\s*(?:(?:domingo|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado)\s+)?$/i.test(texto.slice(0, fechas[0].inicio))) return null
  const previa = texto.slice(0, fechas[0].inicio).match(/(\S+)\s*$/)?.[1] ?? ''
  const dia = DIA.test(decodificar(previa)) ? previa : null
  return { fecha: fechas[0], dia, hora: horaDe(texto) }
}

const igualCapitalizacion = (modelo, palabra) => {
  const w = palabra.toLowerCase()
  return modelo[0] === modelo[0].toUpperCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w
}

// { ids: Set de fichas que resuelve el código, ops: [...], fragmentos: Map id → [texto] }
export function planFechaHora(pedido, fichas) {
  const vacio = { ids: new Set(), ops: [], fragmentos: new Map() }
  const dato = datosDelPedido(pedido)
  if (!dato) return vacio
  const candidatas = fichas.filter(f => f.tipo === 'texto').map(f => {
    const html = String(f.contenido ?? '')
    const plano = tapar(html)
    const fechas = leerFechas(plano)
    const palabra = f2 => plano.slice(0, f2.inicio).match(/(\S+)\s*$/)
    const detalle = fechas.map(x => {
      const m = palabra(x)
      const esDia = m && DIA.test(decodificar(m[1]))
      return { ...x, diaRef: esDia ? m[1] : null, inicioDia: esDia ? m.index : x.inicio }
    })
    return { f, html, plano, fechas: detalle, claves: new Set(detalle.map(claveDeFecha)) }
  }).filter(x => x.claves.size === 1)
  if (!candidatas.length) return vacio
  const fuerte = candidatas.find(x => x.fechas.some(d => d.diaRef) || [...x.plano.matchAll(RE_HORA)].length)
  const clave = [...(fuerte ?? candidatas[0]).claves][0]

  for (const x of candidatas.filter(c => c.claves.has(clave))) {
    // Si la referencia dice el día de la semana y el pedido no, el día viejo quedaría mal.
    if (x.fechas.some(d => d.diaRef) && !dato.dia) continue
    const reemplazos = []
    for (const d of x.fechas) {
      const nueva = adaptarFechas(dato.fecha.texto, d.texto, null)
      const entre = x.html.slice(d.diaRef ? d.inicioDia + d.diaRef.length : d.inicio, d.inicio)
      reemplazos.push({
        buscar: x.html.slice(d.inicioDia, d.fin),
        por: (d.diaRef ? igualCapitalizacion(d.diaRef, decodificar(dato.dia)) + entre : '') + nueva,
      })
    }
    const horas = [...x.plano.matchAll(RE_HORA)]
    if (dato.hora && horas.length === 1) {
      const h = horas[0]
      const minutos = h[2] != null ? `:${dato.hora.m ?? '00'}` : (dato.hora.m ? `:${dato.hora.m}` : '')
      reemplazos.push({ buscar: h[0], por: `${dato.hora.h}${minutos}${h[3]}${h[4]}` })
    }
    const utiles = reemplazos.filter(r => r.buscar !== r.por)
    if (!utiles.length) continue
    // El fragmento a buscar tiene que ser único en el texto.
    if (utiles.some(r => x.html.split(r.buscar).length - 1 !== 1)) continue
    vacio.ids.add(x.f.id)
    vacio.fragmentos.set(x.f.id, utiles.map(r => r.buscar))
    for (const r of utiles) vacio.ops.push({ id: x.f.id, op: 'reemplazar', buscar: r.buscar, por: r.por, _codigo: true })
  }
  return vacio
}

// ¿Una operación de la IA pisa lo que el código ya resolvió en esa ficha?
export function operacionPisaFecha(plan, op) {
  if (!plan.ids.has(op?.id) || op._codigo) return false
  if (op.op === 'reemplazar_bloque') return true
  if (op.op !== 'reemplazar') return false
  const buscar = String(op.buscar ?? '')
  return (plan.fragmentos.get(op.id) ?? []).some(fr => fr.includes(buscar) || buscar.includes(fr))
}
