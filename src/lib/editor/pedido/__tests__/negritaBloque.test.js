import { describe, it, expect } from 'vitest'
import fs from 'fs'
import { interpretarPedido } from '../index.js'

const ref = fs.readFileSync(new URL('./oldelval.ref.html', import.meta.url), 'utf8')
const pedido = fs.readFileSync(new URL('./oldelval.pedido.txt', import.meta.url), 'utf8')

async function correr(ops) {
  const r = await interpretarPedido({ pedido, referenciaHtml: ref, llamarIa: async () => ({ operaciones: ops, dudas: [] }), hoy: new Date(2026, 11, 4) })
  return r.resultado.canvas.map(b => b.htmlEditado ?? b.html ?? '').join('\n')
}

describe('reemplazar_bloque conserva la negrita', () => {
  it('etiqueta en negrita y sin negrita doble en el título', async () => {
    const html = await correr([
      { id: 'b4.t0', op: 'reemplazar_bloque', texto: 'OLDELVAL CLASE 8' },
      { id: 'b6.t0', op: 'reemplazar_bloque', texto: 'Fecha de licitación: Jueves 10 de diciembre de 2026 (hasta las 16:15hs.)' },
      { id: 'b8.t0', op: 'reemplazar_bloque', texto: 'Fecha de liquidación: Lunes 14 de diciembre de 2026' },
    ])
    expect(html).not.toMatch(/<span[^>]*bold[^>]*>\s*<span[^>]*bold/)
    expect(html).toMatch(/<span[^>]*bold[^>]*>Fecha de licitación:<\/span>/)
    expect(html).toMatch(/<span[^>]*bold[^>]*>Fecha de liquidación:<\/span>/)
  })
})
