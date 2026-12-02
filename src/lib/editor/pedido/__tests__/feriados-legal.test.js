import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { interpretarPedido } from '../index.js'

// Caso real (feriados noviembre): "Legal: actualicemos fecha" sin fecha nueva; el bloque
// CIBI queda con días sin mes viejos; el renglón después del <br> no se puede perder.
const dir = path.dirname(fileURLToPath(import.meta.url))
const ref = fs.readFileSync(path.join(dir, 'feriados-legal.ref.html'), 'utf8')
const pedido = fs.readFileSync(path.join(dir, 'feriados-legal.pedido.txt'), 'utf8')
// La IA cambia solo la fecha del cuerpo (lo que haría con este pedido).
const iaFecha = async ({ fichas }) => {
  const f = fichas.find(x => /Del 6 al 10 de noviembre/.test(x.contenido ?? ''))
  return { operaciones: f ? [{ op: 'reemplazar', id: f.id, buscar: 'Del 6 al 10 de noviembre', por: 'Este lunes 23 de noviembre' }] : [], dudas: [] }
}
const hoy = new Date(2026, 10, 26)

describe('feriados: legal "actualicemos fecha"', () => {
  it('no pierde el renglón que sigue al <br> ni lo marca como faltante', async () => {
    const r = await interpretarPedido({ pedido, referenciaHtml: ref, llamarIa: iaFecha, hoy })
    const t = r.cambios.find(c => c.tipo === 'texto')
    expect(t.despues).toMatch(/23 de noviembre/)
    expect(t.despues).toMatch(/Podés operar y hacer consultas a través de:/)
    expect(r.dudas.some(d => d.origen === 'sin-lugar')).toBe(false)
  })
  it('el legal sigue al texto: el rango 6 al 10 pasa a la fecha nueva', async () => {
    const r = await interpretarPedido({ pedido, referenciaHtml: ref, llamarIa: iaFecha, hoy })
    const l = r.cambios.find(c => c.tipo === 'legal')
    expect(l.despues).toMatch(/República Argentina el 23\/11\/2026\./)
    expect(l.despues).not.toMatch(/06\/11\/2026|10\/11\/2026/)
    const d = r.dudas.filter(x => x.seccion === 'legal')
    expect(d.map(x => x.origen)).toEqual(['legal-sigue-texto'])
    expect(d[0].bloqueante).toBe(false)
    expect(r.dudas.some(x => x.origen === 'fecha-vieja' || x.origen === 'fecha-legal')).toBe(false)
  })
  it('rango por rango: el legal toma el rango nuevo', async () => {
    const ia = async ({ fichas }) => ({ operaciones: [{ op: 'reemplazar', id: fichas.find(x => /Del 6 al 10 de noviembre/.test(x.contenido ?? '')).id, buscar: 'Del 6 al 10 de noviembre', por: 'Del 20 al 24 de noviembre' }], dudas: [] })
    const r = await interpretarPedido({ pedido: pedido.replace('Este lunes 23 de noviembre', 'Del 20 al 24 de noviembre'), referenciaHtml: ref, llamarIa: ia, hoy })
    expect(r.cambios.find(c => c.tipo === 'legal').despues).toMatch(/del 20\/11\/2026 al 24\/11\/2026\./)
  })
  it('si el legal no tiene ese rango, queda una sola duda roja y no se inventa', async () => {
    const refOtro = ref.replace('10/11/2026', '12/11/2026')
    const r = await interpretarPedido({ pedido, referenciaHtml: refOtro, llamarIa: iaFecha, hoy })
    const l = r.dudas.filter(d => d.seccion === 'legal')
    expect(l).toHaveLength(1)
    expect(l[0].bloqueante).toBe(true)
    expect(l[0].texto).toMatch(/06\/11\/2026 al 12\/11\/2026/)
    expect(r.cambios.some(c => c.tipo === 'legal')).toBe(false)
  })
  it('con "Legal: ídem refe" no toca el legal', async () => {
    const r = await interpretarPedido({ pedido: pedido.replace(/Legal\*{0,2}:.*/i, 'Legal: ídem refe'), referenciaHtml: ref, llamarIa: iaFecha, hoy })
    expect(r.cambios.some(c => c.tipo === 'legal')).toBe(false)
  })
  it('avisa los días sin mes que quedaron viejos en el bloque CIBI', async () => {
    const r = await interpretarPedido({ pedido, referenciaHtml: ref, llamarIa: iaFecha, hoy })
    const d = r.dudas.find(x => x.origen === 'dia-sin-mes')
    expect(d).toBeTruthy()
    expect(d.bloqueante).toBe(false)
    expect(d.texto).toMatch(/Viernes 6/)
    expect(d.texto).toMatch(/martes 10/)
  })
  it('sin cambio de fecha no avisa días sin mes', async () => {
    const sinFecha = pedido.replace(/\*\*Este lunes 23 de noviembre\*\*/, '**Del 6 al 10 de noviembre**').replace(/Este lunes 23 de noviembre/, 'Del 6 al 10 de noviembre')
    const r = await interpretarPedido({ pedido: sinFecha, referenciaHtml: ref, llamarIa: iaFecha, hoy })
    expect(r.dudas.some(d => d.origen === 'dia-sin-mes')).toBe(false)
  })
})
