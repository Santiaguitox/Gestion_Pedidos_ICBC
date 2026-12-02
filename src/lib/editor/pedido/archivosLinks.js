// "Nombre archivo del link de suscripcion: ON_X.pdf" en el pedido: el pedido
// trae solo el nombre del archivo, no la URL. Se mantiene la carpeta del link
// que ya tiene la pieza (la referencia) y solo se cambia el nombre del archivo.
// Módulo puro.

const sinTildes = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

const RE_LINEA = /^[ \t]*(?:[-•*][ \t]*)?\**[ \t]*nombre[ \t]+(?:del?[ \t]+)?archivo[ \t]+(?:del?[ \t]+)?link[ \t]+(?:del?[ \t]+)?([^:\n]+?)[ \t]*:[ \t]*\**[ \t]*([^\n]*?\.[a-z0-9]{2,5})[ \t]*\**[ \t]*$/i

// → [{ linea, clave, archivo }]; `clave` es la raíz de la palabra que identifica al link.
export function leerArchivosLinks(pedido) {
  const salida = []
  for (const linea of String(pedido ?? '').split(/\r?\n/)) {
    const m = linea.match(RE_LINEA)
    if (!m) continue
    const palabra = sinTildes(m[1]).split(/[^a-z0-9]+/).filter(p => p.length >= 5).sort((a, b) => b.length - a.length)[0]
    if (!palabra) continue
    salida.push({ linea: linea.trim(), clave: palabra.slice(0, 8), archivo: m[2].trim() })
  }
  return salida
}

// href de la referencia + nombre de archivo del pedido → URL nueva (misma carpeta).
export function urlConArchivo(hrefViejo, archivo) {
  const limpio = String(hrefViejo ?? '').split(/[?#]/)[0]
  const i = limpio.lastIndexOf('/')
  if (i < 0 || !/^https?:\/\//i.test(limpio)) return null
  return `${limpio.slice(0, i + 1)}${encodeURIComponent(archivo)}`
}

// ¿El href de la referencia corresponde a ese archivo del pedido?
export const hrefCorresponde = (href, clave) => sinTildes(href).includes(clave)
