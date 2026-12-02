import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { importarReferencia } from '../referencia.js'
import { construirFichas } from '../fichas.js'
import { interpretarPedido } from '../index.js'

// Caso real: licitación con referencia de otra emisión. Se simula una IA que solo
// cambia los valores (sin etiquetas, sin "Precio") para comprobar que el código
// completa lo que la IA se saltea.
const dir = path.dirname(fileURLToPath(import.meta.url))
const ref = fs.readFileSync(path.join(dir, 'capex.ref.html'), 'utf8')
const pedido = fs.readFileSync(path.join(dir, 'capex.pedido.txt'), 'utf8')

async function correr(dudasIa = [
  { titulo: 'Falta el texto legal', texto: 'Hay que verificar el legal.', seccion: 'legal', bloqueante: true, motivo: 'falta' },
]) {
  const fichas = construirFichas(importarReferencia(ref).resultado)
  const get = re => fichas.find(f => f.tipo === 'texto' && re.test(f.contenido))
  const mk = (re, buscar, por) => ({ id: get(re).id, op: 'reemplazar', buscar, por })
  const operaciones = [
    mk(/CAPEX S.A/, 'CAPEX S.A. CLASE XIII', 'ICBC ARGENTINA S.A.U. CLASE X'),
    mk(/Fecha de licitación/, 'Lunes 16 de noviembre de 2026 (hasta las 15:45 hs.)', 'jueves 26 de noviembre de 2026 (hasta las 16hs.)'),
    mk(/Fecha de liquidación/, 'Miércoles 18', 'viernes 27'),
    mk(/Moneda/, 'USD MEP', 'Pesos'),
    mk(/Monto de la clase/, 'USD 50.000.000, ampliable hasta el monto máximo disponible bajo el programa.', 'Hasta $50.000.000.000 (Pesos cincuenta mil millones) ampliable hasta el monto máximo del programa.'),
    mk(/Vencimiento/, '48', '12'),
    mk(/Tasa:/, 'Fija', 'TAMAR Privada + margen'),
    mk(/Pago de intereses/, 'Pagaderos semestralmente en forma vencida', 'Trimestral'),
    mk(/Monto Mínimo/, 'USD100 (Dólares cien) y múltiplos de USD 1 (Dólares uno) por encima de dicho monto.', '$1.000.000 y múltiplos enteros de $1 por encima de dicho monto'),
    mk(/Calificación/, 'AA (arg) por Fix Scr S.A', 'ML A-1.ar por Moody’s'),
  ]
  return interpretarPedido({
    pedido, referenciaHtml: ref,
    llamarIa: async () => ({ operaciones, dudas: dudasIa }),
  })
}

describe('pedido real (licitación)', () => {
  it('cambia las etiquetas del pedido aunque la IA no lo haga', async () => {
    const r = await correr()
    const textos = r.cambios.filter(c => c.tipo === 'texto').map(c => c.despues.replace(/<[^>]+>/g, ''))
    expect(textos.some(t => t.startsWith('Monto de la Emisión:'))).toBe(true)
    expect(textos.some(t => t.startsWith('Plazo: 12 meses'))).toBe(true)
    expect(textos.some(t => t.startsWith('Monto de la clase') || t.startsWith('Vencimiento'))).toBe(false)
  })
  it('agrega el renglón sin lugar entre sus vecinos del pedido', async () => {
    const r = await correr()
    const html = r.resultado.canvas.map(b => b.htmlEditado ?? b.html ?? '')
    const textos = html.map(h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    const i = textos.findIndex(t => t.startsWith('Precio: 100%'))
    expect(i).toBeGreaterThan(0)
    expect(textos[i - 2]).toMatch(/^Amortización: Bullet/)
    expect(textos[i + 2]).toMatch(/^Tasa:/)
    expect(r.resultado.canvas[i + 1].nombre).toBe('Espaciador')
    expect(html[i]).toMatch(/<span[^>]*>Precio:<\/span> 100%/)
    expect(r.cambios.some(c => c.id.startsWith('nuevo.'))).toBe(true)
    expect(r.dudas.some(d => d.origen === 'sin-lugar')).toBe(false)
    const ids = r.resultado.canvas.map(b => b.instanceId)
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('marca los links viejos', async () => {
    const r = await correr()
    const viejo = r.dudas.find(d => d.origen === 'dato-viejo')
    expect(viejo).toMatchObject({ bloqueante: true, seccion: 'link' })
    expect(viejo.texto).toMatch(/CAPEX/)
  })
  it('no repite el aviso de links si la IA ya avisó', async () => {
    const r = await correr([{ titulo: 'Faltan los links', texto: 'El pedido no trae los links.', seccion: 'link', bloqueante: true, motivo: 'falta' }])
    expect(r.dudas.some(d => d.origen === 'dato-viejo')).toBe(false)
    expect(r.dudas.filter(d => d.seccion === 'link')).toHaveLength(1)
  })
  it('no inventa avisos: sin calendario, sin dudas de legal de la IA', async () => {
    const r = await correr()
    expect(r.dudas.some(d => d.origen === 'calendario')).toBe(false)
    expect(r.dudas.some(d => d.origen === 'ia' && d.seccion === 'legal')).toBe(false)
    expect(r.rechazadas).toEqual([])
  })
})
