// Negrita del pedido. Al pegar desde un mail (Gmail, Outlook, Docs) el negrita se
// guarda en el texto como **así**. El resto de la app trabaja con el texto sin
// marcas (quitarMarcas); las marcas solo se usan al cargar un texto en la pieza.
// Las variables de la plataforma (<*Nombre*>) llevan un solo asterisco: no se tocan.

const ENTIDADES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decodificar = t => t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') {
    const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    return Number.isFinite(n) ? String.fromCodePoint(n) : m
  }
  return ENTIDADES[e.toLowerCase()] ?? m
})

const escHtml = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
// Los saltos de línea del texto no se ven en un mail: cada uno pasa a <br> (una línea en blanco queda <br><br>).
const conSaltos = t => t.replace(/[ \t]*\r?\n/g, '<br>')

export const quitarMarcas = t => String(t ?? '').replace(/\*\*/g, '')

const VACIAS = new Set(['br', 'img', 'hr', 'meta', 'link', 'input', 'wbr'])
const BLOQUE = new Set(['p', 'div', 'li', 'tr', 'ul', 'ol', 'table', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const IGNORAR = new Set(['style', 'script', 'head', 'title'])

// true / false si el tag fija el peso de la letra; null si hereda.
function pesoDelTag(nombre, attrs) {
  const m = /font-weight\s*:\s*([a-z0-9]+)/i.exec(attrs)
  if (m) {
    const v = m[1].toLowerCase()
    if (v === 'bold' || v === 'bolder') return true
    if (/^\d+$/.test(v)) return Number(v) >= 600
    return false // normal, lighter
  }
  return nombre === 'b' || nombre === 'strong' ? true : null
}

// HTML del portapapeles → texto con **negrita**. Devuelve null si no hay negrita
// (en ese caso se deja el pegado normal del navegador).
export function htmlAMarcado(html) {
  const chars = []
  const pila = []
  let ignorar = 0
  const negrita = () => (pila.length ? pila[pila.length - 1].b : false)
  const saltar = () => { if (chars.length && chars[chars.length - 1].c !== '\n') chars.push({ c: '\n', b: false }) }
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|([^<]+)/g
  let m
  while ((m = re.exec(String(html ?? ''))) !== null) {
    if (m[4] !== undefined) {
      if (ignorar) continue
      const t = decodificar(m[4]).replace(/\s+/g, ' ')
      for (const c of t) {
        if (c === ' ' && (!chars.length || chars[chars.length - 1].c === '\n' || chars[chars.length - 1].c === '\t' || chars[chars.length - 1].c === ' ')) continue
        chars.push({ c, b: negrita() })
      }
      continue
    }
    if (!m[2]) continue
    const cierra = m[1] === '/'
    const nombre = m[2].toLowerCase()
    if (cierra) {
      if (IGNORAR.has(nombre)) { ignorar = Math.max(0, ignorar - 1); continue }
      const i = pila.map(p => p.n).lastIndexOf(nombre)
      if (i >= 0) pila.length = i
      if (nombre === 'td' || nombre === 'th') chars.push({ c: '\t', b: false })
      if (BLOQUE.has(nombre)) saltar()
      continue
    }
    if (IGNORAR.has(nombre)) { ignorar++; continue }
    if (ignorar) continue
    if (nombre === 'br') { chars.push({ c: '\n', b: false }); continue }
    if (BLOQUE.has(nombre)) saltar()
    if (VACIAS.has(nombre)) continue
    const propio = pesoDelTag(nombre, m[3])
    pila.push({ n: nombre, b: propio ?? negrita() })
  }
  const lineas = []
  let actual = []
  for (const ch of chars) {
    if (ch.c === '\n') { lineas.push(actual); actual = [] } else actual.push(ch)
  }
  lineas.push(actual)
  let hayNegrita = false
  const salida = lineas.map(l => {
    const segs = []
    for (const ch of l) {
      const ult = segs[segs.length - 1]
      if (ult && ult.b === ch.b) ult.t += ch.c; else segs.push({ t: ch.c, b: ch.b })
    }
    return segs.map(s => {
      if (!s.b) return s.t
      const [, pre, medio, post] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s.t)
      if (!medio) return s.t
      hayNegrita = true
      return `${pre}**${medio}**${post}`
    }).join('').trim()
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim()
  return hayNegrita ? salida : null
}

// Texto del pedido (sin marcas) → HTML escapado. Si el texto está en el pedido
// con partes en **negrita**, esas partes salen como <span> en negrita.
export function formatoHtml(texto, pedidoMarcado) {
  const t = String(texto ?? '')
  const marcado = String(pedidoMarcado ?? '')
  if (!marcado.includes('**') || !t) return conSaltos(escHtml(t))
  const plano = []
  const negra = []
  let b = false
  for (let i = 0; i < marcado.length; i++) {
    if (marcado[i] === '*' && marcado[i + 1] === '*') { b = !b; i++; continue }
    plano.push(marcado[i]); negra.push(b)
  }
  const idx = plano.join('').indexOf(t)
  if (idx < 0) return conSaltos(escHtml(t))
  let html = ''
  let i = 0
  while (i < t.length) {
    const flag = negra[idx + i]
    let j = i
    while (j < t.length && negra[idx + j] === flag) j++
    const tramo = t.slice(i, j)
    if (flag) {
      const [, pre, medio, post] = /^(\s*)([\s\S]*?)(\s*)$/.exec(tramo)
      html += medio ? `${escHtml(pre)}<span style="font-weight: bold;">${escHtml(medio)}</span>${escHtml(post)}` : escHtml(tramo)
    } else html += escHtml(tramo)
    i = j
  }
  return conSaltos(html)
}
