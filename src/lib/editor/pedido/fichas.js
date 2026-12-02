// Fichas: lista compacta de lo editable de la pieza importada. Es lo único
// que ve la IA (nunca el HTML). Cada ficha tiene un id estable que la IA cita
// en sus operaciones y que aplicar.js resuelve de vuelta a un campo real.
//
// ids: "hdr" (imagen principal), "b3.t1" (texto n°1 del bloque 3),
//      "b3.l0" (link), "b3.i0" (imagen), "legal.0" (legal adicional),
//      "ind.0" (indicador del pie: sigla y valor).

import { detectarCampos } from '../campos.js'
import { textoPlano } from './secciones.js'

const MAX_CONTENIDO_IA = 2900
const htmlDe = bloque => bloque.htmlEditado ?? bloque.html ?? ''

export function construirFichas(resultado) {
  const fichas = []
  const img = resultado.imgPrincipal
  if (img?.activo && img.src) {
    fichas.push({ id: 'hdr', tipo: 'imagen', bloque: 'Header', src: img.src, alt: img.alt ?? '' })
  }
  ;(resultado.canvas ?? []).forEach((bloque, b) => {
    const campos = detectarCampos(htmlDe(bloque))
    let t = 0, l = 0, i = 0
    for (const c of campos) {
      if (c.tipo === 'texto') {
        const contenido = String(c.contenido ?? '').trim()
        if (!contenido) { t++; continue }
        fichas.push({ id: `b${b}.t${t++}`, tipo: 'texto', bloque: bloque.nombre, contenido, _campo: c, _b: b })
      } else if (c.tipo === 'link') {
        fichas.push({ id: `b${b}.l${l++}`, tipo: 'link', bloque: bloque.nombre, valor: c.valor, _campo: c, _b: b })
      } else if (c.tipo === 'imagen') {
        fichas.push({ id: `b${b}.i${i++}`, tipo: 'imagen', bloque: bloque.nombre, src: c.src, alt: c.alt ?? '', _campo: c, _b: b })
      }
    }
  })
  ;(resultado.legalesAdicionales ?? []).forEach((leg, n) => {
    fichas.push({ id: `legal.${n}`, tipo: 'legal', bloque: 'Legal', largo: String(leg.texto ?? '').length, _html: String(leg.texto ?? ''), _n: n })
  })
  ;(resultado.indicadores ?? []).forEach((ind, n) => {
    fichas.push({ id: `ind.${n}`, tipo: 'indicador', bloque: 'Indicador', sigla: ind.sigla ?? '', valor: ind.valor ?? '', _n: n })
  })
  return fichas
}

// Versión que viaja a la IA: sin referencias internas. Con `conLegal` (el pedido
// no trae su propio legal) las fichas de legal llevan su texto; el legal
// fijo del editor nunca viaja, así que la IA no lo puede tocar.
export function fichasParaIa(fichas, { conLegal = false } = {}) {
  return fichas.map(f => {
    const base = Object.fromEntries(Object.entries(f).filter(([k]) => !k.startsWith('_')))
    // La función rechaza campos de más de 3000 caracteres: un legal largo viaja recortado.
    if (conLegal && f.tipo === 'legal') return { ...base, contenido: textoPlano(f._html).slice(0, MAX_CONTENIDO_IA) }
    return base
  })
}
