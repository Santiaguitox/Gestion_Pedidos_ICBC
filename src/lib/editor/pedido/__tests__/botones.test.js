import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { interpretarPedido } from '../index.js'
import { construirCanvasStyles } from '../../exportar.js'
import { leerBotonPedido, elegirBoton, normBoton, BOTONES, urlDeBoton, armarBotonHtml, cambiarBotonEnHtml, buscarBotones, botonesPorTexto, etiquetaVariante, botonDeSrc } from '../botones.js'

const dir = path.dirname(fileURLToPath(import.meta.url))
const refCharla = fs.readFileSync(path.join(dir, 'charla.ref.html'), 'utf8')
const pedidoCharla = fs.readFileSync(path.join(dir, 'charla.pedido.txt'), 'utf8')
const BTN = fs.readFileSync(path.join(dir, '../../../../data/Templates/ICBC/Botones/Btn.html'), 'utf8')
const sinIa = async () => ({ operaciones: [], dudas: [] })
const hoy = new Date(2026, 10, 26)
const html = b => b.htmlEditado ?? b.html ?? ''

// La referencia de la charla con un botón (el de base del editor) antes del recuadro.
function refConBoton() {
  const sep = refCharla.match(/<!--BLOQUE slug="Espaciador" idx="\d+"-->[\s\S]*?<!--\/BLOQUE-->/)[0]
  const marca = '<!--BLOQUE slug="Destacado_Icono_Texto" idx="12"-->'
  expect(refCharla).toContain(marca)
  const bloque = `<!--BLOQUE slug="Btn" idx="90"-->${BTN}<!--/BLOQUE-->`
  return refCharla.replace(marca, `${bloque}${sep.replace(/idx="\d+"/, 'idx="91"')}${marca}`)
}
const conCta = (cta, extra = '') => pedidoCharla.replace(/\*\*CTA:\*\*\nSumemos botón INSCRIBITE AHORA\./, `**CTA:**\n${cta}`).replace(/\*\*Link:\*\*\nPendiente\./, `**Link:**\n${extra || 'Pendiente.'}`)
const correr = (pedido, ref = refCharla) => interpretarPedido({ pedido, referenciaHtml: ref, llamarIa: sinIa, hoy })
const imgsBoton = r => r.resultado.canvas.filter(b => /botones\//.test(html(b))).map(html)

describe('biblioteca de botones', () => {
  it('tiene 64 botones con archivo, texto y tamaño', () => {
    expect(BOTONES).toHaveLength(64)
    for (const b of BOTONES) {
      expect(b.archivo).toMatch(/^Btn_.*\.png$/)
      expect(b.ancho % 1).toBe(0)
      expect([47, 58]).toContain(b.alto)
    }
    expect(new Set(BOTONES.map(b => b.archivo)).size).toBe(64)
  })
  it('elige el botón con bullet y fondo transparente por defecto, sin importar tildes ni mayúsculas', () => {
    const r = elegirBoton('INSCRIBITE   ahora!')
    expect(r.boton.archivo).toBe('Btn_Bull_Inscribite_Ahora.png')
    expect(r.aviso).toBeNull()
    expect(normBoton('Comprá ahora')).toBe(normBoton('COMPRA AHORA'))
  })
  it('sin bullet, con otro ícono, y avisa si esa variante no existe', () => {
    expect(elegirBoton('Comprá ahora', { sinIcono: true }).boton.archivo).toBe('Btn_Compra_Ahora.png')
    expect(elegirBoton('Pedilo ahora', { otroIcono: true }).boton.archivo).toBe('Btn_Ico_Pedilo_Ahora.png')
    const r = elegirBoton('Pedilo ahora')
    expect(r.boton.archivo).toBe('Btn_Ico_Pedilo_Ahora.png')
    expect(r.aviso).toMatch(/solo está con otro ícono/)
    expect(elegirBoton('Botón que no existe')).toBeNull()
  })
  it('mantiene el fondo y el color de texto de la variante que se pasa', () => {
    expect(elegirBoton('Cobrá tu sueldo en ICBC', { sinIcono: true }, { fondo: 'rojo', colorTexto: 'marron' }).boton.archivo).toBe('Btn_Cobra_Tu_Sueldo_En_ICBC_Pleno_R_Texto_M.png')
    expect(elegirBoton('Comprá ahora', {}, { fondo: 'rojo', colorTexto: 'base' }).boton.archivo).toBe('Btn_Bull_Compra_Ahora_Pleno_R.png')
  })
})

describe('lectura del CTA del pedido', () => {
  it('saca el texto de "Sumemos botón X."', () => {
    expect(leerBotonPedido('CTA:\nSumemos botón INSCRIBITE AHORA.\nLink:\nPendiente.')).toMatchObject({ texto: 'INSCRIBITE AHORA', igual: false, link: null })
  })
  it('"ídem refe - link: URL" deja el botón y toma el link', () => {
    expect(leerBotonPedido('- CTA: ídem refe - link: https://forms.gle/abc')).toMatchObject({ texto: '', igual: true, link: 'https://forms.gle/abc' })
  })
  it('lee sin bullet, otro ícono y la imagen del botón si el pedido la trae', () => {
    expect(leerBotonPedido('CTA: Comprá ahora (sin bullet)\nLink: https://x.com/a')).toMatchObject({ texto: 'Comprá ahora', sinIcono: true, link: 'https://x.com/a' })
    expect(leerBotonPedido('CTA: Pedilo ahora con ícono de auricular')).toMatchObject({ texto: 'Pedilo ahora', otroIcono: true })
    expect(leerBotonPedido('CTA: Ver más https://cdn.x.com/boton.png\nLink: https://x.com/a')).toMatchObject({ texto: 'Ver más', imagen: 'https://cdn.x.com/boton.png', link: 'https://x.com/a' })
  })
  it('sin CTA ni link devuelve null', () => {
    expect(leerBotonPedido('Copy:\nHola')).toBeNull()
  })
})

describe('el bloque de botón armado', () => {
  it('lleva el link, la imagen, el alt y el tamaño de la biblioteca', () => {
    const b = BOTONES.find(x => x.archivo === 'Btn_Bull_Inscribite_Ahora.png')
    const h = armarBotonHtml({ href: 'https://x.com/a', src: urlDeBoton(b), alt: b.texto, ancho: b.ancho, alto: b.alto })
    expect(h).toContain('href="https://x.com/a"')
    expect(h).toContain('botones/2026/Btn_Bull_Inscribite_Ahora.png')
    expect(h).toContain('alt="Inscribite ahora"')
    expect(h).toMatch(/width="250"[^>]*height="58"|height="58"[^>]*width="250"/)
    expect(h).toMatch(/style="width: 250px; height: 58px;/)
    expect(h).toMatch(/<td style="height: 58px; font-size: 12px; line-height: 58px;" height="58"/)
    expect(h).not.toMatch(/205|47/)
  })
})

describe('selector del editor', () => {
  it('cambia imagen, alt, tamaño, ancho de celda y altura de fila; el link queda', () => {
    const base = armarBotonHtml({ href: 'https://x.com/a', src: 'https://d343t93odde9ul.cloudfront.net/minisites/ICBC/botones/BOTON-HABLACONCIBI.png', alt: 'Hablá con CIBI', ancho: 205, alto: 47 })
    const b = BOTONES.find(x => x.archivo === 'Btn_Ico_Agenda_A_Tu_Oficial.png')
    const h = cambiarBotonEnHtml(base, b)
    expect(h).toContain('href="https://x.com/a"')
    expect(h).toContain('botones/2026/Btn_Ico_Agenda_A_Tu_Oficial.png')
    expect(h).toContain('alt="Agendá a tu oficial"')
    expect(h).toMatch(/style="width: 310px; height: 58px;/)
    expect(h).toMatch(/<td style="width: 310px;"/)
    expect(h).toMatch(/<td style="height: 58px; font-size: 12px; line-height: 58px;" height="58"/)
    expect(h).not.toMatch(/205|47/)
    expect(botonDeSrc(/src="([^"]+)"/.exec(h)[1]).archivo).toBe(b.archivo)
  })
  it('agrupa por texto, ordenado, con todas las variantes', () => {
    const g = botonesPorTexto()
    expect(g.flatMap(x => x.botones)).toHaveLength(64)
    expect(g.map(x => x.texto)).toEqual([...g.map(x => x.texto)].sort((a, b) => a.localeCompare(b, 'es')))
    expect(g.find(x => x.texto === 'Conocé más').botones.length).toBeGreaterThanOrEqual(4)
    expect(etiquetaVariante(BOTONES.find(x => x.archivo === 'Btn_Cobra_Tu_Sueldo_En_ICBC_Pleno_R_Texto_M.png'))).toBe('sin ícono · fondo rojo · texto marrón · 332×58')
  })
})

describe('botones largos (clase para mobile)', () => {
  const por = n => BOTONES.find(x => x.archivo === n)
  const armar = b => armarBotonHtml({ href: 'https://x.com/a', src: urlDeBoton(b), alt: b.texto, ancho: b.ancho, alto: b.alto })
  it('el CSS de la pieza define img-max-90', () => {
    expect(construirCanvasStyles()).toMatch(/\.img-max-90 \{ width: 90% !important; max-width: 90% !important; height: auto !important; \}/)
  })
  it('los de más de 350px llevan la clase; los de 350 o menos no', () => {
    expect(armar(por('Btn_Bull_Acredita_Tu_Jubilacion_En_ICBC.png'))).toMatch(/<img [^>]*class="img-max-90"/)
    expect(armar(por('Btn_Ver_Todas_Las_Comisiones.png'))).toMatch(/class="img-max-90"/)
    expect(armar(por('Btn_Ico_Cobra_Tu_Sueldo_En_ICBC.png'))).not.toMatch(/class=/)
    expect(armar(por('Btn_Bull_Compra_Ahora.png'))).not.toMatch(/class=/)
    expect(BOTONES.filter(b => b.ancho > 350)).toHaveLength(12)
  })
  it('al cambiar de un botón largo a uno corto (o al revés) la clase se saca o se pone, sin duplicarse', () => {
    const largo = armar(por('Btn_Bull_Acredita_Tu_Jubilacion_En_ICBC.png'))
    const corto = cambiarBotonEnHtml(largo, por('Btn_Bull_Compra_Ahora.png'))
    expect(corto).not.toMatch(/class=/)
    const otraVez = cambiarBotonEnHtml(cambiarBotonEnHtml(corto, por('Btn_Hacete_Cliente_ICBC_EB.png')), por('Btn_Bull_Conoce_Los_Mix_De_Inversiones.png'))
    expect(otraVez.match(/img-max-90/g)).toHaveLength(1)
  })
  it('respeta otras clases que tenga la imagen', () => {
    const conOtra = armar(por('Btn_Bull_Compra_Ahora.png')).replace('<img ', '<img class="mi-clase" ')
    expect(cambiarBotonEnHtml(conOtra, por('Btn_Bull_Acredita_Tu_Jubilacion_En_ICBC.png'))).toMatch(/class="mi-clase img-max-90"/)
    expect(cambiarBotonEnHtml(cambiarBotonEnHtml(conOtra, por('Btn_Bull_Acredita_Tu_Jubilacion_En_ICBC.png')), por('Btn_Bull_Compra_Ahora.png'))).toMatch(/class="mi-clase"/)
  })
  it('un botón largo agregado desde el pedido sale con la clase', async () => {
    const r = await correr(conCta('Sumemos botón Acreditá tu jubilación en ICBC', 'https://x.com/a'))
    expect(imgsBoton(r)[0]).toMatch(/class="img-max-90"/)
  })
})

describe('buscador del selector', () => {
  it('sin consulta devuelve todos', () => { expect(buscarBotones('  ')).toHaveLength(64) })
  it('busca por texto sin tildes ni mayúsculas', () => {
    expect(buscarBotones('CONOCE').every(b => /conoc/i.test(b.texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '')))).toBe(true)
    expect(buscarBotones('inscribite').map(b => b.archivo)).toEqual(['Btn_Bull_Inscribite_Ahora.png', 'Btn_Inscribite_Ahora.png'])
  })
  it('busca por variante, y todas las palabras tienen que coincidir', () => {
    expect(buscarBotones('marron').map(b => b.archivo).sort()).toEqual(BOTONES.filter(b => b.colorTexto === 'marron').map(b => b.archivo).sort())
    expect(buscarBotones('conoce rojo').map(b => b.archivo).sort()).toEqual(['Btn_Bull_Conoce_Mas_Pleno_R.png', 'Btn_Conoce_Mas_Pleno_R.png', 'Btn_Conoce_Mas_Pleno_R_Texto_M.png', ].sort())
    expect(buscarBotones('sin icono compra').map(b => b.archivo).sort()).toEqual(['Btn_Compra_Ahora.png', 'Btn_Compra_Ahora_Pleno_R.png'])
    expect(buscarBotones('zzz')).toEqual([])
  })
})

describe('el botón base', () => {
  it('es Btn_Bull_Compra_Ahora (228×58) y el bloque Btn del editor ya viene con él', () => {
    const b = armarBotonHtml({ href: '#', src: urlDeBoton(BOTONES.find(x => x.archivo === 'Btn_Bull_Compra_Ahora.png')), alt: 'Comprá ahora', ancho: 228, alto: 58 })
    expect(fs.readFileSync(path.join(dir, '../../../../data/Templates/ICBC/Botones/Btn.html'), 'utf8').replace(/\s+/g, ' ')).toBe(b.replace(/\s+/g, ' '))
  })
})

describe('botón del pedido en la pieza (charla, la referencia no tiene botón)', () => {
  it('agrega el botón de la biblioteca entre el contenido de arriba y el recuadro', async () => {
    const r = await correr(pedidoCharla)
    const hs = imgsBoton(r)
    expect(hs).toHaveLength(1)
    expect(hs[0]).toContain('Btn_Bull_Inscribite_Ahora.png')
    expect(hs[0]).toContain('alt="Inscribite ahora"')
    // va antes del recuadro y después de la fecha
    const idx = r.resultado.canvas.findIndex(b => /botones\//.test(html(b)))
    const iRecuadro = r.resultado.canvas.findIndex(b => /Destacado_Icono_Texto/.test(b.slug))
    expect(idx).toBeGreaterThan(0)
    expect(idx).toBeLessThan(iRecuadro)
    const nombres = r.resultado.canvas.map(b => b.nombre)
    expect(nombres.some((n, i) => /Espaciador/.test(n) && /Espaciador/.test(nombres[i + 1] ?? ''))).toBe(false)
    expect(/Espaciador/.test(nombres[idx - 1]) && /Espaciador/.test(nombres[idx + 1])).toBe(true)
    expect(r.cambios.some(c => c.tipo === 'agregar' && c.bloque === 'Botón agregado')).toBe(true)
  })
  it('sin link en el pedido: el botón entra con # y un aviso en rojo', async () => {
    const r = await correr(pedidoCharla)
    expect(imgsBoton(r)[0]).toContain('href="#"')
    const d = r.dudas.find(x => x.origen === 'boton-sin-link')
    expect(d.bloqueante).toBe(true)
    expect(d.texto).toMatch(/pendiente/)
    const a = r.dudas.find(x => x.origen === 'boton-agregado')
    expect(a.bloqueante).toBe(false)
    expect(a.texto).toMatch(/INSCRIBITE AHORA|Inscribite ahora/i)
  })
  it('con link en el pedido: el botón lo lleva y no hay aviso de link ni de link sacado del recuadro', async () => {
    const r = await correr(conCta('Sumemos botón INSCRIBITE AHORA.', 'https://icbc-ar.zoom.us/webinar/register/WN_X'))
    expect(imgsBoton(r)[0]).toContain('href="https://icbc-ar.zoom.us/webinar/register/WN_X"')
    expect(r.dudas.some(x => x.origen === 'boton-sin-link')).toBe(false)
    expect(r.dudas.some(x => x.origen === 'link-quitado')).toBe(false)
    const c = r.cambios.find(x => x.tipo === 'agregar' && x.bloque === 'Botón agregado')
    expect(c.resumen).toBe('Botón "INSCRIBITE AHORA" (Btn_Bull_Inscribite_Ahora.png) con link https://icbc-ar.zoom.us/webinar/register/WN_X')
  })
  it('sin link en el pedido el aviso del link sacado del recuadro se mantiene', async () => {
    const r = await correr(pedidoCharla)
    expect(r.dudas.some(x => x.origen === 'link-quitado')).toBe(true)
  })
  it('texto que no está en la biblioteca: botón base con el texto en el alt y aviso rojo', async () => {
    const r = await correr(conCta('Sumemos botón QUIERO UN BOTON RARO', 'https://x.com/a'))
    const h = imgsBoton(r)[0]
    expect(h).toContain('Btn_Bull_Compra_Ahora.png')
    expect(h).toContain('alt="QUIERO UN BOTON RARO"')
    expect(h).toMatch(/width="228"/)
    const d = r.dudas.find(x => x.origen === 'boton-sin-imagen')
    expect(d.bloqueante).toBe(true)
    expect(d.texto).toMatch(/QUIERO UN BOTON RARO/)
  })
  it('"sin bullet" en el pedido usa la versión sin ícono', async () => {
    const r = await correr(conCta('Sumemos botón Comprá ahora (sin bullet)', 'https://x.com/a'))
    expect(imgsBoton(r)[0]).toContain('Btn_Compra_Ahora.png')
  })
  it('si la imagen del botón viene en el pedido, es la que se usa', async () => {
    const r = await correr(conCta('Sumemos botón Ver más https://cdn.example.com/mi-boton.png', 'https://x.com/a'))
    const h = imgsBoton(r)[0] ?? html(r.resultado.canvas.find(b => /mi-boton\.png/.test(html(b))))
    expect(h).toContain('https://cdn.example.com/mi-boton.png')
    expect(h).toContain('href="https://x.com/a"')
    expect(r.dudas.some(x => x.origen === 'boton-sin-imagen')).toBe(false)
  })
  it('la duda de la IA "CTA sin lugar" se descarta cuando el código agrega el botón', async () => {
    const conDuda = async () => ({ operaciones: [], dudas: [{ titulo: 'CTA del pedido sin lugar en la pieza', texto: 'El pedido trae el CTA, pero la referencia no tiene un botón.', seccion: 'cta', motivo: 'sin_lugar', bloqueante: true }, { titulo: 'Otra', texto: 'Algo de la IA sobre el copy.', seccion: 'copy', motivo: 'falta', bloqueante: false }] })
    const r = await interpretarPedido({ pedido: pedidoCharla, referenciaHtml: refCharla, llamarIa: conDuda, hoy })
    expect(imgsBoton(r)).toHaveLength(1)
    expect(r.dudas.some(x => x.origen === 'ia' && x.seccion === 'cta')).toBe(false)
    expect(r.dudas.some(x => x.origen === 'ia' && x.seccion === 'copy')).toBe(true)
    // "ídem refe": no se agrega botón, así que la duda de la IA se conserva
    const r2 = await interpretarPedido({ pedido: conCta('ídem refe'), referenciaHtml: refCharla, llamarIa: conDuda, hoy })
    expect(r2.dudas.some(x => x.origen === 'ia' && x.seccion === 'cta')).toBe(true)
  })
  it('"ídem refe" sin botón en la referencia no agrega nada', async () => {
    const r = await correr(conCta('ídem refe'))
    expect(r.resultado.canvas.some(b => /botones\//.test(html(b)))).toBe(false)
    expect(r.dudas.some(x => /^boton-/.test(x.origen))).toBe(false)
  })
})

describe('botón del pedido en la pieza (la referencia ya tiene botón)', () => {
  const ref = refConBoton()
  it('cambia la imagen, el alt, el tamaño y la altura de la fila por el de la biblioteca', async () => {
    const r = await correr(conCta('Conocé más', 'https://nuevo.example.com/x'), ref)
    const hs = imgsBoton(r)
    expect(hs).toHaveLength(1)
    expect(hs[0]).toContain('Btn_Bull_Conoce_Mas.png')
    expect(hs[0]).toContain('alt="Conocé más"')
    expect(hs[0]).toContain('href="https://nuevo.example.com/x"')
    expect(hs[0]).toMatch(/style="width: 194px; height: 58px;/)
    expect(hs[0]).toMatch(/<td style="height: 58px; font-size: 12px; line-height: 58px;" height="58"/)
    expect(r.resultado.canvas.filter(b => b.slug === 'Btn')).toHaveLength(1)
    expect(r.cambios.some(c => c.tipo === 'imagen' && /Conoce_Mas/.test(c.despues))).toBe(true)
    expect(r.dudas.some(x => /^boton-(sin|agregado)/.test(x.origen))).toBe(false)
  })
  it('si el botón nuevo es largo, la imagen lleva la clase de mobile; si es corto, no', async () => {
    const largo = await correr(conCta('Acreditá tu jubilación en ICBC', 'https://nuevo.example.com/x'), ref)
    expect(imgsBoton(largo)[0]).toContain('Btn_Bull_Acredita_Tu_Jubilacion_En_ICBC.png')
    expect(imgsBoton(largo)[0]).toMatch(/<img [^>]*class="img-max-90"/)
    expect(imgsBoton(largo)[0]).toMatch(/style="width: 400px; height: 58px;/)
    const corto = await correr(conCta('Conocé más', 'https://nuevo.example.com/x'), ref)
    expect(imgsBoton(corto)[0]).not.toMatch(/class=/)
  })
  it('mismo texto que el botón de la referencia: no cambia la imagen', async () => {
    const r = await correr(conCta('Comprá ahora', 'https://nuevo.example.com/x'), ref)
    expect(imgsBoton(r)[0]).toContain('Btn_Bull_Compra_Ahora.png')
    expect(imgsBoton(r)[0]).toContain('href="https://nuevo.example.com/x"')
    expect(r.cambios.some(c => c.tipo === 'imagen' && /botones/.test(c.despues ?? ''))).toBe(false)
  })
  it('"ídem refe - link: URL" cambia solo el link', async () => {
    const r = await correr(conCta('ídem refe - link: https://nuevo.example.com/y'), ref)
    expect(imgsBoton(r)[0]).toContain('Btn_Bull_Compra_Ahora.png')
    expect(imgsBoton(r)[0]).toContain('href="https://nuevo.example.com/y"')
  })
  it('texto que no está en la biblioteca: queda el botón de la referencia y aviso rojo', async () => {
    const r = await correr(conCta('Sumemos botón QUIERO UN BOTON RARO', 'https://x.com/a'), ref)
    expect(imgsBoton(r)[0]).toContain('Btn_Bull_Compra_Ahora.png')
    const d = r.dudas.find(x => x.origen === 'boton-sin-imagen')
    expect(d.bloqueante).toBe(true)
    expect(d.texto).toMatch(/Quedó el botón de la referencia/)
  })
})
