import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { interpretarPedido } from '../index.js'
import { leerSecciones, extraerLegal, legalEsInstruccion } from '../secciones.js'

// Caso real (campaña pymes): los mismos 7 bullets con ícono que la referencia, en otro
// orden; la referencia lleva notas al pie (1)(2) que el pedido no trae; "Legal: ídem refe".
const dir = path.dirname(fileURLToPath(import.meta.url))
const ref = fs.readFileSync(path.join(dir, 'pymes.ref.html'), 'utf8')
const pedido = fs.readFileSync(path.join(dir, 'pymes.pedido.txt'), 'utf8')
const sinIa = async () => ({ operaciones: [], dudas: [] })
const plano = b => (b.htmlEditado ?? b.html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const icono = b => (b.htmlEditado ?? b.html ?? '').match(/alt='([^']+)'|alt="([^"]+)"/)?.slice(1).find(Boolean)

describe('pedido real (pymes)', () => {
  it('reconoce "Contenido (nota):" como cabecera y "ídem refe" como legal igual', () => {
    const s = leerSecciones(pedido)
    expect(s.copy).toMatch(/Asesoramiento personalizado/)
    expect(s.copy).not.toMatch(/misma disposición/)
    expect(extraerLegal(pedido)).toBeNull()
    expect(legalEsInstruccion(pedido)).toBeNull()
  })
  it('reordena los bloques con su ícono y no deja dudas de más', async () => {
    const r = await interpretarPedido({ pedido, referenciaHtml: ref, llamarIa: sinIa })
    const bloques = r.resultado.canvas.filter(b => /Destacado/i.test(b.slug) && !/Banca/.test(plano(b)))
    expect(bloques.map(icono)).toEqual(['Asesoramiento personalizado', 'Red global', 'Comisiones preferenciales', 'Fundacion ICBC', 'Premio Comex', 'ICBC Multipay Comex', 'Comex Box'])
    expect(bloques.map(b => plano(b).slice(0, 12))).toEqual(['Asesoramient', 'Respaldo y c', 'Comisiones p', 'Conectamos t', 'Premio Comex', 'ICBC Multipa', 'Beneficios e'])
    const c = r.cambios.find(x => x.tipo === 'orden')
    expect(c).toBeTruthy()
    // Las notas al pie viajan con su bloque.
    expect(bloques[0].htmlEditado).toMatch(/\(1\)/)
    expect(bloques[6].htmlEditado).toMatch(/\(2\)/)
    // El pedido trae "CTA: HACETE CLIENTE" y la referencia no tiene botón: se agrega el de la biblioteca.
    expect(r.dudas.map(d => d.origen)).toEqual(['boton-agregado'])
    const iBtn = r.resultado.canvas.findIndex(b => b.slug === 'Btn')
    expect(r.resultado.canvas[iBtn].htmlEditado).toMatch(/Btn_Bull_Hacete_Cliente\.png/)
    expect(r.resultado.canvas[iBtn].htmlEditado).toMatch(/href="https:\/\/www\.pymes\.icbc\.com\.ar"/)
    expect(r.cambios.filter(x => x.tipo === 'quitar')).toEqual([])
  })
  it('si un bullet del pedido no coincide con ningún bloque, no reordena', async () => {
    const roto = pedido.replace('Beneficios en comisiones con Comex Box', 'Algo totalmente distinto sobre otra cosa')
    const r = await interpretarPedido({ pedido: roto, referenciaHtml: ref, llamarIa: sinIa })
    expect(r.cambios.some(x => x.tipo === 'orden')).toBe(false)
  })
  it('con el mismo orden de la referencia no hay cambio de orden', async () => {
    // Mismas líneas, en el orden exacto de la referencia.
    const lineas = pedido.split('\n')
    const clave = ['Asesoramiento', 'Respaldo', 'Beneficios', 'Comisiones preferenciales', 'ICBC Multipay', 'Conectamos', 'Premio Comex']
    const primera = lineas.findIndex(l => /Asesoramiento personalizado/.test(l))
    const bullets = clave.map(k => lineas.find(l => l.includes(k)))
    lineas.splice(primera, 7, ...bullets)
    const r = await interpretarPedido({ pedido: lineas.join('\n'), referenciaHtml: ref, llamarIa: sinIa })
    expect(r.cambios.some(x => x.tipo === 'orden')).toBe(false)
  })
})
