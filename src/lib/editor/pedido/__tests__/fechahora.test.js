import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { interpretarPedido } from '../index.js'
import { importarReferencia } from '../referencia.js'
import { construirFichas } from '../fichas.js'

// La referencia trae la fecha en prosa ("Miércoles 3 de diciembre a las 10 hs."); el
// pedido la trae como datos con etiqueta (Fecha: / Hora:).
const dir = path.dirname(fileURLToPath(import.meta.url))
const base = fs.readFileSync(path.join(dir, 'pymes.ref.html'), 'utf8')
const armarRef = (frase, premio = 'misión comercial personalizada a China.') =>
  base.replace('Tenemos atención personalizada y un modelo adaptado a las necesidades de tu empresa.', frase)
    .replace(/misión comercial personalizada a China\./, premio)
const sinIa = async () => ({ operaciones: [], dudas: [] })
const cab = 'Header: https://x.test/h.png\nContenido: Todo igual\n'
const textos = r => r.resultado.canvas.map(b => (b.htmlEditado ?? b.html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).join(' | ')
const idDe = (ref, parte) => construirFichas(importarReferencia(ref).resultado).find(f => f.tipo === 'texto' && f.contenido.includes(parte)).id

describe('fecha y hora del pedido en la referencia', () => {
  const ref = armarRef('Miércoles 3 de diciembre a las 10 hs.', 'misión comercial personalizada a China. Inscripción hasta el 3 de diciembre.')
  it('cambia solo la fecha, el día y la hora, con la redacción de la referencia', async () => {
    const r = await interpretarPedido({ pedido: `${cab}Fecha: jueves 10 de diciembre\nHora: 11hs\n`, referenciaHtml: ref, llamarIa: sinIa })
    const t = textos(r)
    expect(t).toMatch(/Jueves 10 de diciembre a las 11 hs\./)
    expect(t).not.toMatch(/Fecha:|<br|&lt;/)
    // la misma fecha en otro texto también cambia
    expect(t).toMatch(/Inscripción hasta el 10 de diciembre/)
    expect(t).not.toMatch(/3 de diciembre/)
  })
  it('si la IA propone pisar el renglón con otro formato, se ignora', async () => {
    const id = idDe(ref, 'Miércoles 3')
    const r = await interpretarPedido({ pedido: `${cab}Fecha: jueves 10 de diciembre\nHora: 11hs\n`, referenciaHtml: ref,
      llamarIa: async () => ({ operaciones: [{ id, op: 'reemplazar', buscar: 'Miércoles 3 de diciembre a las 10 hs.', por: 'Fecha: jueves 10 de diciembre<br>Hora: 11hs' }], dudas: [] }) })
    expect(r.rechazadas).toEqual([])
    expect(textos(r)).toMatch(/Jueves 10 de diciembre a las 11 hs\./)
  })
  it('hora con minutos', async () => {
    const r = await interpretarPedido({ pedido: `${cab}Fecha: jueves 10 de diciembre\nHora: 10:30hs\n`, referenciaHtml: ref, llamarIa: sinIa })
    expect(textos(r)).toMatch(/Jueves 10 de diciembre a las 10:30 hs\./)
  })
  it('sin hora en el pedido, la hora de la referencia queda', async () => {
    const r = await interpretarPedido({ pedido: `${cab}Fecha: jueves 10 de diciembre\n`, referenciaHtml: ref, llamarIa: sinIa })
    expect(textos(r)).toMatch(/Jueves 10 de diciembre a las 10 hs\./)
  })
  it('el pedido con dos fechas no se toca por código', async () => {
    const r = await interpretarPedido({ pedido: `${cab}Fecha: lunes 7 y martes 8 de diciembre\n`, referenciaHtml: ref, llamarIa: sinIa })
    expect(textos(r)).toMatch(/Miércoles 3 de diciembre a las 10 hs\./)
  })
  it('el pedido sin día de la semana y la referencia con día: no se toca (quedaría un día viejo)', async () => {
    const r = await interpretarPedido({ pedido: `${cab}Fecha: 10 de diciembre\n`, referenciaHtml: ref, llamarIa: sinIa })
    expect(textos(r)).toMatch(/Miércoles 3 de diciembre/)
  })
  it('referencia sin día de la semana: se conserva su redacción', async () => {
    const r = await interpretarPedido({ pedido: `${cab}Fecha: jueves 10 de diciembre\nHora: 11hs\n`, referenciaHtml: armarRef('Te esperamos el 3 de diciembre a las 10 hs.'), llamarIa: sinIa })
    expect(textos(r)).toMatch(/Te esperamos el 10 de diciembre a las 11 hs\./)
  })
})

describe('día de la semana sin año (ocurrencia más cercana a hoy)', () => {
  const hoy = new Date(2026, 10, 26)
  it('función: futuro, pasado reciente y lejano', async () => {
    const { diasInconsistentesEnTexto: f } = await import('../secciones.js')
    expect(f('miércoles 2 de diciembre', [], hoy)).toHaveLength(0)
    expect(f('martes 2 de diciembre', [], hoy)).toHaveLength(1)
    expect(f('viernes 20 de noviembre', [], hoy)).toHaveLength(0) // pasado reciente: 2026
    expect(f('sábado 15 de mayo', [], hoy)).toHaveLength(0) // lejano: se toma 2027
  })
  const ref = armarRef('Miércoles 3 de diciembre a las 10 hs.')
  it('pedido y pieza con día correcto: sin dudas de calendario', async () => {
    const r = await interpretarPedido({ pedido: `${cab}Fecha: miércoles 2 de diciembre\nHora: 10hs\n`, referenciaHtml: ref, llamarIa: sinIa, hoy })
    expect(r.dudas.filter(d => d.origen.startsWith('calendario'))).toEqual([])
  })
  it('día incorrecto: una sola duda (pedido y pieza no se repiten)', async () => {
    const r = await interpretarPedido({ pedido: `${cab}Fecha: martes 2 de diciembre\nHora: 10hs\n`, referenciaHtml: ref, llamarIa: sinIa, hoy })
    const d = r.dudas.filter(x => x.origen.startsWith('calendario'))
    expect(d).toHaveLength(1)
    expect(d[0].bloqueante).toBe(true)
    expect(d[0].tipo).toBe('corregir')
    expect(d[0].texto).toMatch(/cae miércoles/)
  })
})
