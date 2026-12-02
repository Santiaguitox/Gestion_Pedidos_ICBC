// Reordenar bloques por código. Cuando el pedido trae los mismos bloques que la
// referencia (por ejemplo una lista de bullets con su ícono) pero en otro orden, se
// reordenan los bloques de la referencia: cada ícono viaja con su texto. Así la IA y
// el resto del proceso trabajan sobre una pieza que ya tiene el orden del pedido.

import { construirFichas } from './fichas.js'
import { lineasDelPedido, palabrasDe } from './aplicar.js'
import { textoPlano } from './secciones.js'

const MIN_PARECIDO = 0.8
const esSeparador = b => /espaciador/i.test(b?.slug ?? b?.nombre ?? '')

// Tandas de 3+ bloques con el mismo slug, contiguos (solo separadores entre medio),
// con un único texto y sin links.
function tandas(canvas, fichas) {
  const aptos = new Map()
  canvas.forEach((b, i) => {
    const del = fichas.filter(f => f._b === i)
    const textos = del.filter(f => f.tipo === 'texto')
    if (!esSeparador(b) && textos.length === 1 && !del.some(f => f.tipo === 'link')) aptos.set(i, textos[0])
  })
  const salida = []
  let actual = []
  canvas.forEach((b, i) => {
    if (esSeparador(b)) return
    const apto = aptos.get(i)
    const ult = actual[actual.length - 1]
    if (apto && (!ult || canvas[ult.i].slug === b.slug)) { actual.push({ i, ficha: apto }); return }
    if (actual.length >= 3) salida.push(actual)
    actual = apto ? [{ i, ficha: apto }] : []
  })
  if (actual.length >= 3) salida.push(actual)
  return salida
}

const parecido = (a, b) => {
  const A = new Set(palabrasDe(a))
  const B = new Set(palabrasDe(b))
  if (A.size < 3 || B.size < 3) return 0
  const comunes = [...A].filter(w => B.has(w)).length
  return comunes / Math.max(A.size, B.size)
}

const corto = t => (t.length > 40 ? `${t.slice(0, 40)}…` : t)

// Devuelve null si no hay nada que reordenar; si no, { resultado, cambio }.
export function reordenarBloques(pedido, resultado) {
  const canvas = resultado.canvas ?? []
  const fichas = construirFichas(resultado)
  const lineas = lineasDelPedido(pedido).map(l => l.linea)
  let nuevo = canvas
  const antes = []
  const despues = []
  for (const tanda of tandas(canvas, fichas)) {
    // Cada bloque con la línea del pedido que más se le parece (sin repetir líneas).
    const secuencia = []
    const usadas = new Set()
    let ok = true
    const puntajes = tanda.map(t => lineas.map(l => parecido(textoPlano(t.ficha.contenido), l)))
    for (let k = 0; k < tanda.length && ok; k++) {
      const mejores = puntajes[k].map((p, j) => ({ p, j })).filter(x => x.p >= MIN_PARECIDO).sort((a, b) => b.p - a.p)
      if (!mejores.length || (mejores[1] && mejores[1].p === mejores[0].p) || usadas.has(mejores[0].j)) { ok = false; break }
      usadas.add(mejores[0].j)
      secuencia.push({ k, linea: mejores[0].j })
    }
    if (!ok) continue
    secuencia.sort((a, b) => a.linea - b.linea)
    if (secuencia.every((s, pos) => s.k === pos)) continue
    if (nuevo === canvas) nuevo = canvas.map(b => ({ ...b }))
    secuencia.forEach((s, pos) => { nuevo[tanda[pos].i] = canvas[tanda[s.k].i] })
    antes.push(...tanda.map(t => corto(textoPlano(t.ficha.contenido))))
    despues.push(...secuencia.map(s => corto(textoPlano(tanda[s.k].ficha.contenido))))
  }
  if (nuevo === canvas) return null
  return {
    resultado: { ...resultado, canvas: nuevo },
    cambio: { id: 'orden', tipo: 'orden', bloque: 'Orden de los bloques', antes: antes.join(' · '), despues: despues.join(' · ') },
  }
}
