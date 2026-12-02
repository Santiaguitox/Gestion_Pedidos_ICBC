import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { interpretarPedido } from '../index.js'
import { formatoHtml } from '../formato.js'

// Caso real (campaña pymes inversiones): la referencia trae dos párrafos en un bloque
// separados por <br>; el pedido los trae como dos párrafos y la IA los carga juntos con "\n\n".
const dir = path.dirname(fileURLToPath(import.meta.url))
const ref = fs.readFileSync(path.join(dir, 'inversiones.ref.html'), 'utf8')
const pedido = fs.readFileSync(path.join(dir, 'inversiones.pedido.txt'), 'utf8')
const hoy = new Date(2026, 10, 30)
const html = b => b.htmlEditado ?? b.html ?? ''
const P1 = '¿Sabías que durante los últimos 12 meses obtuvo un rendimiento de hasta un 10% superior al del Money Market sobre la liquidez invertida de una empresa? (*)'
const P2 = 'En ICBC contamos con un equipo de especialistas, un amplio portfolio de productos, y plataformas simples y seguras para acompañar a tu organización en cada etapa.'

describe('saltos de línea del texto cargado', () => {
  it('formatoHtml convierte cada salto en <br> y la línea en blanco en <br><br>', () => {
    expect(formatoHtml('uno\ndos')).toBe('uno<br>dos')
    expect(formatoHtml('uno\n\ndos')).toBe('uno<br><br>dos')
    expect(formatoHtml('uno \r\n\r\ndos')).toBe('uno<br><br>dos')
    expect(formatoHtml('uno\n\n**dos**'.replace(/\*\*/g, ''), 'uno\n\n**dos**')).toBe('uno<br><br><span style="font-weight: bold;">dos</span>')
  })
  it('dos párrafos que la IA carga en un bloque quedan separados por <br><br>', async () => {
    const ia = async () => ({ operaciones: [{ op: 'reemplazar_bloque', id: 'b2.t0', texto: `${P1}\n\n${P2}` }], dudas: [] })
    const r = await interpretarPedido({ pedido, referenciaHtml: ref, llamarIa: ia, hoy })
    const b = r.resultado.canvas.find(x => /¿Sabías/.test(html(x)))
    expect(html(b)).toContain('(*)<br><br>En ICBC contamos')
    expect(html(b)).not.toMatch(/\n\s*\n/)
  })
})

describe('titular con fondo rojo para un renglón corto del pedido', () => {
  const iaJunta = async () => ({ operaciones: [{ op: 'reemplazar_bloque', id: 'b2.t0', texto: `${P1}\n\n${P2}` }], dudas: [] })
  const correr = (ped = pedido, ia = iaJunta, r = ref) => interpretarPedido({ pedido: ped, referenciaHtml: r, llamarIa: ia, hoy })

  it('"Fondo Alpha de Lecaps:" entra como Titular_Fondo_Rojo, sin los ":", entre los dos textos', async () => {
    const r = await correr()
    const c = r.resultado.canvas
    const i = c.findIndex(b => b.slug === 'Titular_Fondo_Rojo')
    expect(i).toBeGreaterThan(0)
    expect(html(c[i])).toContain('>Fondo Alpha de Lecaps<')
    expect(html(c[i])).toContain('#c7000b')
    expect(html(c[i])).not.toMatch(/c4161c/i)
    expect(c[i - 1].slug).toBe('Espaciador')
    expect(c[i + 1].slug).toBe('Espaciador')
    expect(html(c[i - 2])).toMatch(/Contá con asesoramiento/)
    expect(html(c[i + 2])).toMatch(/¿Sabías/)
    expect(c.filter(b => b.slug === 'Titular_Fondo_Rojo')).toHaveLength(1)
  })
  it('avisa con una duda naranja y deja el renglón como cambio legible; no queda la duda de "sin lugar"', async () => {
    const r = await correr()
    const d = r.dudas.find(x => x.origen === 'titular-agregado')
    expect(d.bloqueante).toBe(false)
    expect(d.texto).toMatch(/Fondo Alpha de Lecaps/)
    expect(r.dudas.some(x => x.origen === 'sin-lugar' && /Fondo Alpha/.test(x.texto))).toBe(false)
    const c = r.cambios.find(x => x.tipo === 'agregar' && x.bloque === 'Titular agregado')
    expect(c.resumen).toBe('Titular "Fondo Alpha de Lecaps"')
  })
  it('si el título ya está en la pieza no se agrega otro', async () => {
    const conTitulo = ref.replace('Conocé más sobre nuestras soluciones para empresas.', 'Fondo Alpha de Lecaps')
    const r = await correr(pedido.replace('Conocé más sobre nuestras soluciones para empresas.', 'Fondo Alpha de Lecaps'), iaJunta, conTitulo)
    expect(r.resultado.canvas.some(b => b.slug === 'Titular_Fondo_Rojo')).toBe(false)
  })
  it('un renglón con valor ("Fecha: 2 de diciembre") o largo no es un titular', async () => {
    const largo = pedido.replace('Fondo Alpha de Lecaps:', 'Esto es un renglón demasiado largo para ser un titular de la pieza:')
    const r = await correr(largo)
    expect(r.resultado.canvas.some(b => b.slug === 'Titular_Fondo_Rojo')).toBe(false)
    expect(r.dudas.some(x => x.origen === 'sin-lugar')).toBe(true)
  })
  it('sin el texto de abajo ubicado en la pieza queda la duda de siempre', async () => {
    const r = await correr(pedido, async () => ({ operaciones: [], dudas: [] }))
    expect(r.resultado.canvas.some(b => b.slug === 'Titular_Fondo_Rojo')).toBe(false)
    expect(r.dudas.some(x => x.origen === 'sin-lugar' && /Fondo Alpha/.test(x.texto))).toBe(true)
  })
})
