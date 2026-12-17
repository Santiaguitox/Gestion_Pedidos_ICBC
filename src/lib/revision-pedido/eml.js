// Lectura de una cadena de mails guardada como .eml (Thunderbird), 100% en el
// navegador y sin IA:
//  - parseo MIME (multipart, base64, quoted-printable, charsets);
//  - el HTML pasa a texto plano conservando lo que importa para revisar un
//    pedido: tachados, resaltados, links y en qué lugar va cada imagen;
//  - detección de las piezas de icomm linkeadas en la cadena.
//
// Sin DOMParser a propósito: así se prueba con vitest en entorno node.

import { idPieza, marcarFinales } from '@/lib/revision-pedido/versiones'

const MIN_BYTES_IMAGEN = 4 * 1024
export const MAX_IMAGENES = 12

function bytesATextoLatin1(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  }
  return s
}

function latin1ABytes(s) {
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff
  return out
}

function decodificarCharset(bytes, charset) {
  try {
    return new TextDecoder(charset || 'utf-8').decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

function decodificarQP(s) {
  return s
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
}

// "=?UTF-8?B?...?=" y "=?ISO-8859-1?Q?...?=" en Subject, From y nombres.
export function decodificarCabecera(valor) {
  return (valor || '')
    .replace(/(=\?[^?]+\?[bqBQ]\?[^?]*\?=)\s+(?==\?)/g, '$1')
    .replace(/=\?([^?]+)\?([bqBQ])\?([^?]*)\?=/g, (_, charset, tipo, dato) => {
      try {
        const crudo = tipo.toLowerCase() === 'b' ? atob(dato) : decodificarQP(dato.replace(/_/g, ' '))
        return decodificarCharset(latin1ABytes(crudo), charset)
      } catch {
        return dato
      }
    })
}

function partirCabeceras(crudo) {
  const m = /\r?\n\r?\n/.exec(crudo)
  const cabecera = m ? crudo.slice(0, m.index) : crudo
  const cuerpo = m ? crudo.slice(m.index + m[0].length) : ''
  const headers = {}
  for (const linea of cabecera.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = linea.indexOf(':')
    if (i <= 0) continue
    const k = linea.slice(0, i).trim().toLowerCase()
    if (!(k in headers)) headers[k] = linea.slice(i + 1).trim()
  }
  return { headers, cuerpo }
}

function parametro(valor, nombre) {
  const m = new RegExp(`${nombre}\\*?\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(valor || '')
  return m ? (m[1] ?? m[2]) : ''
}

function partes(crudo, salida, profundidad = 0) {
  const { headers, cuerpo } = partirCabeceras(crudo)
  const ct = headers['content-type'] || 'text/plain'
  const tipo = ct.split(';')[0].trim().toLowerCase()
  if (tipo.startsWith('multipart/') && profundidad < 12) {
    const borde = parametro(ct, 'boundary')
    if (!borde) return salida
    const trozos = (`\n${cuerpo}`).split(`\n--${borde}`)
    for (const t of trozos.slice(1)) {
      if (t.startsWith('--')) break
      partes(t.replace(/^[ \t]*\r?\n/, '').replace(/\r$/, ''), salida, profundidad + 1)
    }
    return salida
  }
  if (tipo === 'message/rfc822' && profundidad < 12) return partes(cuerpo, salida, profundidad + 1)
  salida.push({
    tipo,
    ct,
    codificacion: (headers['content-transfer-encoding'] || '').toLowerCase(),
    disposicion: headers['content-disposition'] || '',
    cid: (headers['content-id'] || '').replace(/[<>]/g, '').trim(),
    nombre: decodificarCabecera(parametro(headers['content-disposition'], 'filename') || parametro(ct, 'name')),
    cuerpo,
  })
  return salida
}

function textoDeParte(p) {
  let crudo = p.cuerpo
  if (p.codificacion === 'base64') crudo = atob(crudo.replace(/[^A-Za-z0-9+/=]/g, ''))
  else if (p.codificacion === 'quoted-printable') crudo = decodificarQP(crudo)
  return decodificarCharset(latin1ABytes(crudo), parametro(p.ct, 'charset'))
}

const ENTIDADES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü',
  iexcl: '¡', iquest: '¿', ordm: 'º', ordf: 'ª', deg: '°',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…', ndash: '–', mdash: '—',
  laquo: '«', raquo: '»', middot: '·', bull: '•', zwnj: '', zwj: '',
}

function decodificarEntidades(s) {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (todo, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      try { return String.fromCodePoint(n) } catch { return todo }
    }
    return ENTIDADES[e] ?? todo
  })
}

function atributo(attrs, nombre) {
  const m = new RegExp(`(?:^|\\s)${nombre}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs)
  return m ? decodificarEntidades(m[1] ?? m[2] ?? m[3]) : ''
}

const NEUTROS = new Set(['transparent', 'inherit', 'initial', 'white', '#fff', '#ffffff', 'rgb(255,255,255)', 'none', 'unset'])
const NOMBRES_COLOR = {
  'rgb(255,255,0)': 'amarillo', '#ffff00': 'amarillo', '#ff0': 'amarillo', yellow: 'amarillo',
  'rgb(0,255,0)': 'verde', '#00ff00': 'verde', 'rgb(0,255,255)': 'celeste', '#00ffff': 'celeste',
  'rgb(255,0,0)': 'rojo', '#ff0000': 'rojo', red: 'rojo',
}

function resaltadoDe(estilo) {
  const m = /background(?:-color)?\s*:\s*(rgba?\([^)]*\)|#[0-9a-f]{3,8}|[a-z]+)/i.exec(estilo)
  if (!m) return null
  const color = m[1].toLowerCase().replace(/\s+/g, '')
  if (NEUTROS.has(color) || /^rgba\(.*,0\)$/.test(color)) return null
  if (NOMBRES_COLOR[color]) return NOMBRES_COLOR[color]
  // Grises y casi blancos: son fondos de maquetación del mail, no resaltados.
  let rgb = /^rgba?\((\d+),(\d+),(\d+)/.exec(color)?.slice(1).map(Number)
  if (!rgb && /^#[0-9a-f]{6}/.test(color)) rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))
  if (rgb && Math.max(...rgb) - Math.min(...rgb) < 40) return null
  return color
}

const VACIAS = new Set(['br', 'img', 'hr', 'meta', 'link', 'input', 'wbr', 'col', 'area', 'base'])
const BLOQUES = new Set(['p', 'div', 'tr', 'table', 'li', 'ul', 'ol', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'center'])

// HTML → texto con marcas. `imagenPorCid(cid)` devuelve la marca a poner en el
// lugar de una imagen adjunta (o '' si esa imagen se descarta).
export function htmlAMarcado(html, imagenPorCid = () => '') {
  const limpio = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, '')
  const pila = []
  let out = ''
  let tachado = false
  let color = null

  function ajustar() {
    const t = pila.some(n => n.tachado)
    let c = null
    for (const n of pila) if (n.color) c = n.color
    if (t === tachado && c === color) return
    if (tachado) out += '[/TACHADO]'
    if (color) out += '[/RESALTADO]'
    if (c) out += `[RESALTADO ${c}]`
    if (t) out += '[TACHADO]'
    tachado = t
    color = c
  }

  const re = /<\/?([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+|<)/g
  let m
  while ((m = re.exec(limpio))) {
    if (m[3] !== undefined) {
      const texto = decodificarEntidades(m[3].replace(/[\r\n\t ]+/g, ' '))
      if (texto.trim()) ajustar()
      out += texto
      continue
    }
    const tag = m[1].toLowerCase()
    const attrs = m[2]
    if (m[0][1] === '/') {
      let i = pila.length - 1
      while (i >= 0 && pila[i].tag !== tag) i--
      if (i >= 0) {
        const [nodo] = pila.splice(i)
        if (nodo.href) {
          const visible = out.slice(nodo.desde).replace(/\[\/?(TACHADO|RESALTADO[^\]]*)\]/g, '').trim()
          if (visible !== nodo.href) out += ` (${nodo.href})`
        }
      }
      if (BLOQUES.has(tag) || tag === 'td') out += tag === 'td' ? ' ' : '\n'
      continue
    }
    if (tag === 'br' || tag === 'hr') { out += '\n'; continue }
    if (tag === 'img') {
      const src = atributo(attrs, 'src')
      if (/^cid:/i.test(src)) out += imagenPorCid(src.slice(4))
      continue
    }
    if (VACIAS.has(tag) || attrs.trimEnd().endsWith('/')) continue
    if (BLOQUES.has(tag)) out += '\n'
    const estilo = atributo(attrs, 'style')
    const href = tag === 'a' ? atributo(attrs, 'href') : ''
    pila.push({
      tag,
      tachado: ['s', 'strike', 'del'].includes(tag) || /line-through/i.test(estilo),
      color: resaltadoDe(estilo),
      href: /^https?:/i.test(href) ? href : '',
      desde: out.length,
    })
  }
  pila.length = 0
  ajustar()
  return out
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const RE_AUTOR = /^El (?:[^,\n]+, )?(\d{1,2} [a-zñ.]+)[^\n]*?, ([^,\n(]+?) \(([^()\s]+@[^()\s]+)\) escribió:/gim
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic']

function direcciones(valor) {
  const out = []
  const re = /(?:"([^"]*)"|([^,<>"]*))\s*<([^<>\s]+@[^<>\s]+)>|([^,<>"\s]+@[^,<>"\s]+)/g
  let m
  while ((m = re.exec(decodificarCabecera(valor || '')))) {
    out.push({ nombre: (m[1] ?? m[2] ?? '').trim(), email: (m[3] ?? m[4]).toLowerCase() })
  }
  return out
}

// Quiénes participan, cuántos mensajes tiene la cadena y entre qué fechas.
export function infoCadena(headers, texto) {
  const porNombre = new Map()
  const sumar = ({ nombre, email }) => {
    const visible = nombre || email
    // La misma persona puede figurar con dos dominios: se agrupa por nombre.
    const clave = visible.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    if (!porNombre.has(clave)) porNombre.set(clave, { nombre: visible, email })
  }
  for (const k of ['from', 'to', 'cc']) direcciones(headers[k]).forEach(sumar)
  const citados = [...texto.matchAll(RE_AUTOR)]
  for (const m of citados) sumar({ nombre: m[2].trim(), email: m[3].toLowerCase() })

  const f = /(\d{1,2}) ([A-Za-z]{3}) \d{4}/.exec(headers.date || '')
  const en = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
  const mes = f ? en.indexOf(f[2].toLowerCase()) : -1
  const hasta = mes >= 0 ? `${Number(f[1])} ${MESES[mes]}` : ''
  return {
    participantes: [...porNombre.values()],
    mensajes: citados.length + 1,
    desde: citados.length ? citados[citados.length - 1][1] : hasta,
    hasta,
  }
}

const ES_FIRMA = /firma|signature|logo[-_ ]?icomm|linkedin|instagram|facebook/i

export function parsearEml(buffer) {
  const crudo = bytesATextoLatin1(new Uint8Array(buffer))
  const { headers } = partirCabeceras(crudo)
  const todas = partes(crudo, [])
  const cuerpoHtml = todas.find(p => p.tipo === 'text/html' && !/attachment/i.test(p.disposicion))
  const cuerpoPlano = todas.find(p => p.tipo === 'text/plain' && !/attachment/i.test(p.disposicion))
  if (!cuerpoHtml && !cuerpoPlano) throw new Error('No encontré el texto del mail. ¿Seguro que es un .eml?')

  const imagenes = []
  const porCid = new Map()
  for (const p of todas) {
    if (!/^image\/(png|jpe?g|gif|webp)$/.test(p.tipo) || p.codificacion !== 'base64') continue
    const data = p.cuerpo.replace(/[^A-Za-z0-9+/=]/g, '')
    if ((data.length * 3) / 4 < MIN_BYTES_IMAGEN || ES_FIRMA.test(p.nombre)) continue
    const img = { n: 0, nombre: p.nombre || 'imagen', mediaType: p.tipo === 'image/jpg' ? 'image/jpeg' : p.tipo, data, cid: p.cid }
    imagenes.push(img)
    if (p.cid) porCid.set(p.cid, img)
  }

  // Se numeran por orden de aparición en el texto (lo más nuevo está arriba),
  // así si hay que recortar por cantidad quedan afuera las más viejas.
  const usadas = []
  const marcar = img => {
    if (!img.n) {
      if (usadas.length >= MAX_IMAGENES) return ''
      usadas.push(img)
      img.n = usadas.length
    }
    return `\n[IMAGEN ${img.n}]\n`
  }
  let texto = cuerpoHtml
    ? htmlAMarcado(textoDeParte(cuerpoHtml), cid => (porCid.has(cid) ? marcar(porCid.get(cid)) : ''))
    : textoDeParte(cuerpoPlano)
  const sueltas = imagenes.filter(i => !i.n).map(marcar).join('')
  if (sueltas) texto += `\n\nAdjuntos sin ubicación en el texto:${sueltas}`

  const asunto = decodificarCabecera(headers.subject || '').trim()
  const encabezado = `Mensaje más reciente. De: ${decodificarCabecera(headers.from || '')}. Fecha: ${headers.date || ''}. Asunto: ${asunto}`
  return {
    asunto,
    info: infoCadena(headers, texto),
    texto: `${encabezado}\n\n${texto}`,
    imagenes: usadas.map(({ n, nombre, mediaType, data }) => ({ n, nombre, mediaType, data })),
    imagenesOmitidas: imagenes.length - usadas.length,
  }
}

const RE_PIEZA = /https?:\/\/[a-z0-9.-]*icommarketing\.com\/cliente_piezas_ver\.aspx\?[^\s()<>"'\]]+/gi
const RE_INICIO_MENSAJE = /escribi[oó]:|wrote:/i

// Piezas linkeadas en la cadena, sin repetidas (la misma pieza con otro dominio
// cuenta una vez). De cada familia de versiones la más alta es la final y solo
// viene tildada si su familia aparece en el mensaje más reciente con links; el
// resto se lista aparte como versiones que se presumen viejas.
export function detectarPiezas(texto) {
  const lineas = texto.split('\n')
  const porId = new Map()
  let mensaje = 0
  let previa = ''
  for (const linea of lineas) {
    if (RE_INICIO_MENSAJE.test(linea)) { mensaje++; previa = ''; continue }
    const urls = linea.match(RE_PIEZA)
    if (urls) {
      const antes = linea.slice(0, linea.search(RE_PIEZA))
      const candidato = limpiarNombre(antes) || limpiarNombre(previa)
      for (const url of urls) {
        const id = idPieza(url)
        const existente = porId.get(id)
        if (!existente) porId.set(id, { url, nombre: candidato, mensaje })
        else if (!existente.nombre && candidato) existente.nombre = candidato
      }
      previa = ''
    } else if (linea.trim()) {
      previa = linea
    }
  }
  const lista = [...porId.values()].map((p, i) => ({ url: p.url, nombre: p.nombre || `Pieza ${i + 1}`, sinNombre: !p.nombre, mensaje: p.mensaje }))
  const masReciente = lista.length ? Math.min(...lista.map(p => p.mensaje)) : 0
  const marcadas = marcarFinales(lista)
  const recientes = new Set(marcadas.filter(p => p.mensaje === masReciente).map(p => p.familia))
  // delPedido: la versión final de algo que se pidió en el último mensaje.
  return marcadas.map(p => {
    const delPedido = p.esFinal && recientes.has(p.familia)
    return { ...p, delPedido, seleccionada: delPedido }
  })
}

// Los nombres de pieza son de una sola palabra (eb-gral-feriados-2026-v1): una
// frase del mail que quedó antes del link no es un nombre.
const NOMBRE_PIEZA = /^[a-z0-9][a-z0-9_.-]{4,80}$/i

function limpiarNombre(s) {
  const t = (s || '').replace(/\[\/?(TACHADO|RESALTADO[^\]]*)\]/g, '').replace(/[(:|\-–\s]+$/, '').replace(/^[\s>*•-]+/, '').trim()
  return NOMBRE_PIEZA.test(t) ? t : ''
}
