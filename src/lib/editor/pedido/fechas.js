// Fechas del texto: "26/11/2026", "26/11", "26 de noviembre", "26 de noviembre de 2026".
// Sirven para que un reemplazo respete el formato de lo que reemplaza, para
// detectar fechas viejas que quedaron en otro lugar y para comparar fechas.

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const sinTilde = t => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const NOMBRES_MES = MESES.join('|')

const RE_NUM = /(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![\d/])/g
const RE_LARGO = new RegExp(`(?<!\\d)(\\d{1,2})\\s+de\\s+(${NOMBRES_MES})(?:\\s+(?:de|del)\\s+(\\d{4}))?(?!\\p{L})`, 'giu')

const anio = a => (a == null ? null : (a.length === 2 ? 2000 + Number(a) : Number(a)))
const valida = (d, m) => d >= 1 && d <= 31 && m >= 1 && m <= 12

// [{ texto, d, m, a (o null), formato: 'num' | 'largo', inicio, fin }] en orden de aparición.
export function leerFechas(texto) {
  const t = String(texto ?? '')
  const salida = []
  for (const m of t.matchAll(RE_NUM)) {
    const d = Number(m[1]); const mes = Number(m[2])
    if (valida(d, mes)) salida.push({ texto: m[0], d, m: mes, a: anio(m[3]), formato: 'num', inicio: m.index, fin: m.index + m[0].length })
  }
  for (const m of t.matchAll(RE_LARGO)) {
    const d = Number(m[1])
    const mes = MESES.findIndex(x => sinTilde(x) === sinTilde(m[2])) + 1
    if (valida(d, mes)) salida.push({ texto: m[0], d, m: mes, a: anio(m[3]), formato: 'largo', inicio: m.index, fin: m.index + m[0].length })
  }
  return salida.sort((x, y) => x.inicio - y.inicio)
}

const cmp = (x, y) => (x.a - y.a) || (x.m - y.m) || (x.d - y.d)
const dosDigitos = n => String(n).padStart(2, '0')

function escribir(f, formato, conAnio) {
  if (formato === 'largo') return `${f.d} de ${MESES[f.m - 1]}${conAnio && f.a ? ` de ${f.a}` : ''}`
  return `${dosDigitos(f.d)}/${dosDigitos(f.m)}${conAnio && f.a ? `/${f.a}` : ''}`
}

// Última fecha con año que aparece al final de `textoAntes` (para detectar rangos "del X al Y").
export function fechaAnterior(textoAntes) {
  const cerca = String(textoAntes ?? '').slice(-80)
  const f = leerFechas(cerca).filter(x => x.a != null).pop()
  return f ? { d: f.d, m: f.m, a: f.a } : null
}

// `por` reemplaza a `buscar`. Si ambos tienen la misma cantidad de fechas, cada fecha
// nueva toma el formato de la que reemplaza (con o sin año, numérica o con el mes en
// letras) y el año de la original si el pedido no lo trae. Si la fecha final de un
// rango queda anterior a la inicial, pasa al año siguiente. Si no se puede, devuelve `por`.
export function adaptarFechas(por, buscar, anterior = null) {
  const fb = leerFechas(buscar)
  const fp = leerFechas(por)
  if (!fb.length || fb.length !== fp.length) return por
  const resueltas = []
  let previa = anterior
  fp.forEach((n, i) => {
    const o = fb[i]
    const inferido = n.a == null && o.a != null
    let a = n.a ?? o.a
    if (inferido && previa && a != null && cmp({ d: n.d, m: n.m, a }, previa) < 0) a += 1
    const necesita = inferido || n.formato !== o.formato
    const conAnio = o.a != null || n.a != null
    resueltas.push({ n, texto: necesita ? escribir({ d: n.d, m: n.m, a }, o.formato, conAnio) : n.texto })
    previa = { d: n.d, m: n.m, a: a ?? previa?.a }
  })
  let salida = por
  for (let i = resueltas.length - 1; i >= 0; i--) {
    const { n, texto } = resueltas[i]
    salida = salida.slice(0, n.inicio) + texto + salida.slice(n.fin)
  }
  return salida
}

// Clave de día y mes, sin importar el formato ni el año.
export const claveDeFecha = f => `${f.d}/${f.m}`

// Fecha de fin más tardía de un texto (solo fechas con año).
export function fechaMasTardia(texto) {
  const fs = leerFechas(texto).filter(f => f.a != null)
  return fs.length ? fs.reduce((x, y) => (cmp(x, y) >= 0 ? x : y)) : null
}

export { cmp as compararFechas }
