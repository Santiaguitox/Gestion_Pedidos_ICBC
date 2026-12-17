// Verificación de los cambios del pedido contra una pieza.
//
// Regla central: ante la duda, nunca "aplicado".
//  - Lo literal (un texto que tiene que estar, uno que no, un link) lo decide
//    el código. Solo se confía en un fragmento si aparece en la cadena de
//    mails: uno que la IA haya inventado se descarta.
//  - Si el código dice que algo no está, la IA puede explicar qué ve, pero no
//    puede pasarlo a "aplicado".
//  - Si no hay chequeo literal y decide la IA, su "aplicado" solo vale si cita
//    un fragmento que realmente está en la pieza.
//  - Los cambios visuales se le muestran a la IA con las imágenes de la pieza
//    (el header, banners). Su respuesta solo vale si dice en qué imagen lo
//    leyó; si no, queda para revisar a mano.

const MARCAS = /\[\/?(?:TACHADO|RESALTADO[^\]]*)\]|\[IMAGEN \d+\]/g
const NOTAS = /\(\s*(?:\d+|\*)\s*\)/g

export function normalizar(s) {
  return (s || '')
    .replace(MARCAS, '')
    .replace(NOTAS, ' ')
    .replace(/[“”«»"]/g, '"')
    .replace(/[‘’´`]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/[\u200b-\u200f\u2060\ufeff]|\u034f/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?)])/g, '$1')
    .trim()
    .toLowerCase()
}

function normalizarLink(u) {
  return (u || '').trim().replace(/&amp;/g, '&').replace(/\/+$/, '')
}

// Deja en cada cambio solo los chequeos literales que se pueden sostener con
// el texto de la cadena.
export function anclarCambios(cambios, cadena) {
  const base = normalizar(cadena)
  return cambios.map(c => ({
    ...c,
    contiene: (c.contiene || []).filter(f => normalizar(f).length >= 3 && base.includes(normalizar(f))),
    no_contiene: (c.no_contiene || []).filter(f => normalizar(f).length >= 8 && base.includes(normalizar(f))),
    links: (c.links || []).filter(u => cadena.includes(u)),
  }))
}

export function aplicaA(cambio, indicePieza) {
  return !cambio.piezas?.length || cambio.piezas.includes(indicePieza)
}

export function comoSeVerifica(c) {
  if (c.manual) return 'Mirando imágenes'
  if (c.contiene?.length || c.no_contiene?.length || c.links?.length) return 'Por código'
  return 'Con IA'
}

const corto = s => (s.length > 140 ? `${s.slice(0, 137)}...` : s)

// Primera pasada, sin IA. Devuelve { resultados, paraIa }.
export function verificarPorCodigo(cambios, pieza) {
  const texto = normalizar(pieza.texto)
  const links = new Set(pieza.links.map(normalizarLink))
  const resultados = []
  const paraIa = []

  for (const c of cambios) {
    if (c.manual) {
      if (pieza.imagenes?.length) paraIa.push({ id: c.id, texto: c.texto, fallas: [], ref: null, visual: true })
      else resultados.push({ id: c.id, estado: 'manual', detalle: 'Es algo visual, miralo vos.' })
      continue
    }
    const fallas = []
    let ref = null
    for (const f of c.contiene || []) {
      if (texto.includes(normalizar(f))) ref ??= { tipo: 'texto', fragmento: f }
      else fallas.push(`No encontré en la pieza: "${corto(f)}"`)
    }
    for (const f of c.no_contiene || []) {
      if (texto.includes(normalizar(f))) {
        fallas.push(`Todavía aparece: "${corto(f)}"`)
        ref = { tipo: 'texto', fragmento: f }
      }
    }
    for (const u of c.links || []) {
      if (links.has(normalizarLink(u))) ref ??= { tipo: 'link', href: u }
      else fallas.push(`No hay ningún link a ${corto(u)}`)
    }

    const hayChequeos = comoSeVerifica(c) === 'Por código'
    if (hayChequeos && !fallas.length) {
      resultados.push({ id: c.id, estado: 'aplicado', detalle: 'Coincide con el pedido.', ref })
    } else {
      paraIa.push({ id: c.id, texto: c.texto, fallas, ref })
    }
  }
  return { resultados, paraIa }
}

// Segunda pasada: combina lo que respondió la IA con lo que ya sabe el código.
export function combinarConIa(paraIa, respuestaIa, pieza) {
  const texto = normalizar(pieza.texto)
  const porId = new Map((respuestaIa || []).map(r => [String(r.id), r]))
  return paraIa.map(p => {
    const r = porId.get(String(p.id))
    if (p.visual) return combinarVisual(p, r, pieza)
    const cita = typeof r?.cita === 'string' ? r.cita : ''
    const citaValida = normalizar(cita).length >= 3 && texto.includes(normalizar(cita))
    const ref = p.ref || (citaValida ? { tipo: 'texto', fragmento: cita } : null)

    if (p.fallas.length) {
      const detalle = [...p.fallas, r?.detalle].filter(Boolean).join(' · ')
      return { id: p.id, estado: r?.estado === 'manual' || r?.estado === 'aplicado' ? 'manual' : 'falta', detalle, ref }
    }
    if (!r) return { id: p.id, estado: 'manual', detalle: 'No se pudo verificar automáticamente.', ref }
    if (r.estado === 'aplicado') {
      return citaValida
        ? { id: p.id, estado: 'aplicado', detalle: r.detalle || 'Coincide con el pedido.', ref }
        : { id: p.id, estado: 'manual', detalle: `Parece aplicado, pero no lo pude confirmar con el texto de la pieza. ${r.detalle || ''}`.trim(), ref }
    }
    if (r.estado === 'falta') return { id: p.id, estado: 'falta', detalle: r.detalle || 'No lo encontré en la pieza.', ref }
    return { id: p.id, estado: 'manual', detalle: r.detalle || 'Miralo vos.', ref }
  })
}

function combinarVisual(p, r, pieza) {
  const src = Number.isInteger(r?.imagen) ? pieza.imagenes?.[r.imagen - 1] : null
  const ref = src ? { tipo: 'img', src } : null
  if (src && (r.estado === 'aplicado' || r.estado === 'falta') && r.detalle) {
    return { id: p.id, estado: r.estado, detalle: `Leído en la imagen: ${r.detalle}`, ref }
  }
  return { id: p.id, estado: 'manual', detalle: r?.detalle || 'Es algo visual, miralo vos.', ref }
}

const ORDEN = { falta: 0, manual: 1, aplicado: 2 }
export function ordenar(resultados) {
  return [...resultados].sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado])
}

export function resumen(resultados) {
  const n = e => resultados.filter(r => r.estado === e).length
  const falta = n('falta'), manual = n('manual'), ok = n('aplicado')
  const partes = []
  if (falta) partes.push(`${falta} ${falta === 1 ? 'falta' : 'faltan'}`)
  if (manual) partes.push(`${manual} a mano`)
  if (ok) partes.push(`${ok} ${ok === 1 ? 'aplicado' : 'aplicados'}`)
  return { falta, manual, ok, texto: partes.join(' · ') || 'Sin cambios para esta pieza' }
}
