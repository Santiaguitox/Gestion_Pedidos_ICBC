// Versiones de las piezas. El nombre termina en -v1, _v2, etc.: de cada
// familia (nombre sin la versión) la final es la de número más alto.

export function idPieza(url) {
  try { return new URL(url).search || (url || '').trim() } catch { return (url || '').trim() }
}

export function parsearNombre(nombre) {
  const n = (nombre || '').trim()
  const m = /^(.*?)[-_ ]?v(\d+)$/i.exec(n)
  return m && m[1] ? { familia: m[1].toLowerCase(), version: Number(m[2]) } : { familia: n.toLowerCase(), version: 0 }
}

// Agrega familia, version, esFinal y cuántas versiones hay de cada una.
// Ante igual versión gana la del mensaje más reciente (número menor).
export function marcarFinales(piezas) {
  const lista = piezas.map(p => ({ ...p, ...parsearNombre(p.nombre) }))
  const mejor = new Map()
  const cuantas = new Map()
  for (const p of lista) {
    cuantas.set(p.familia, (cuantas.get(p.familia) || 0) + 1)
    const c = mejor.get(p.familia)
    if (!c || p.version > c.version || (p.version === c.version && (p.mensaje ?? 0) < (c.mensaje ?? 0))) mejor.set(p.familia, p)
  }
  return lista.map(p => ({
    ...p,
    esFinal: mejor.get(p.familia) === p,
    versiones: cuantas.get(p.familia),
    masNueva: mejor.get(p.familia).nombre,
  }))
}
