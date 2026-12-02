import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { interpretarPedido } from '../index.js'

// Caso real (ON VMOS): a la IA le llega el título con su <span> de negrita y devuelve el
// texto nuevo con etiquetas. No se tienen que ver como texto y la negrita se conserva.
const dir = path.dirname(fileURLToPath(import.meta.url))
const ref = fs.readFileSync(path.join(dir, 'capex.ref.html'), 'utf8')
const pedido = 'Contenido:\nVMOS SA CLASE 1 ADICIONALES\n'
const hoy = new Date(2026, 10, 26)
const correr = op => interpretarPedido({ pedido, referenciaHtml: ref, hoy, llamarIa: async () => ({ operaciones: [{ id: 'b4.t0', ...op }], dudas: [] }) })
const titulo = r => (r.resultado.canvas[4].htmlEditado ?? '')

describe('texto de la IA con etiquetas HTML', () => {
  it('reemplazar_bloque con <span>: no se escapa y conserva la negrita del título', async () => {
    const r = await correr({ op: 'reemplazar_bloque', texto: '<span style="font-weight: bold;">VMOS SA CLASE 1 ADICIONALES</span>' })
    const h = titulo(r)
    expect(h).not.toMatch(/&lt;span/)
    expect(h).toMatch(/<span style="font-weight: bold;">VMOS SA CLASE 1 ADICIONALES<\/span>/)
    expect(h.match(/<span/g)).toHaveLength(1)
  })
  it('reemplazar_bloque sin etiquetas: también conserva la negrita', async () => {
    const r = await correr({ op: 'reemplazar_bloque', texto: 'VMOS SA CLASE 1 ADICIONALES' })
    expect(titulo(r)).toMatch(/<span style="font-weight: bold;">VMOS SA CLASE 1 ADICIONALES<\/span>/)
  })
  it('reemplazar con etiquetas en "por" cuando "buscar" no las tiene: se sacan', async () => {
    const r = await correr({ op: 'reemplazar', buscar: 'CAPEX S.A. CLASE XIII', por: '<b>VMOS SA CLASE 1 ADICIONALES</b>' })
    expect(titulo(r)).not.toMatch(/&lt;b|<b>/)
    expect(titulo(r)).toMatch(/VMOS SA CLASE 1 ADICIONALES/)
  })
})
