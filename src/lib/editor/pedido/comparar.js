// Compara dos interpretaciones del mismo pedido para decir cuántos puntos se
// resolvieron. Los textos de la IA cambian entre corridas, así que se compara
// por (sección, tipo) y no por el texto: un punto "se resolvió" cuando ya no
// queda ninguno de ese tipo en esa sección.

const clave = d => `${d.seccion ?? 'otro'}|${d.tipo}`

export function contarResueltos(anteriores = [], nuevas = []) {
  const quedan = new Set(nuevas.map(clave))
  const vistos = new Set()
  let resueltos = 0
  for (const d of anteriores) {
    const k = clave(d)
    if (vistos.has(k)) continue
    vistos.add(k)
    if (!quedan.has(k)) resueltos++
  }
  return resueltos
}

// { seccion: 'corregir' | 'confirmar' } con la mayor gravedad por sección.
export function gravedadPorSeccion(dudas = []) {
  const salida = {}
  for (const d of dudas) {
    if (!d.seccion) continue
    if (d.tipo === 'corregir' || !salida[d.seccion]) salida[d.seccion] = d.tipo
  }
  return salida
}
