import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { interpretarPedido } from '../index.js'

// Caso real (charla): el pedido trae el texto del "CTA recuadro" sin la oración
// "Para registrarte hacé click acá." (con el link de Zoom de la referencia).
const dir = path.dirname(fileURLToPath(import.meta.url))
const ref = fs.readFileSync(path.join(dir, 'charla.ref.html'), 'utf8')
const pedido = fs.readFileSync(path.join(dir, 'charla.pedido.txt'), 'utf8')
const sinIa = async () => ({ operaciones: [], dudas: [] })
const hoy = new Date(2026, 10, 26)
const bloqueRecuadro = r => r.resultado.canvas.find(b => /Destacado_Icono_Texto/.test(b.slug))
const html = b => b.htmlEditado ?? b.html ?? ''

describe('CTA recuadro del pedido', () => {
  it('reemplaza el texto entero del recuadro y saca el link viejo', async () => {
    const r = await interpretarPedido({ pedido, referenciaHtml: ref, llamarIa: sinIa, hoy })
    const h = html(bloqueRecuadro(r))
    expect(h).toMatch(/Una vez inscripto, te llegará un e-mail de confirmación con el acceso a Zoom/)
    expect(h).toMatch(/'haga click aquí para unirse'/)
    expect(h).not.toMatch(/Para registrarte/)
    expect(h).not.toMatch(/icbc-ar\.zoom\.us/)
    const d = r.dudas.find(x => x.origen === 'link-quitado')
    expect(d.bloqueante).toBe(false)
    expect(d.texto).toMatch(/icbc-ar\.zoom\.us/)
    // el link pendiente ya no incluye el que se sacó
    const pend = r.dudas.find(x => x.origen === 'link-pendiente')
    expect(pend.texto).not.toMatch(/icbc-ar\.zoom\.us/)
    expect(pend.texto).toMatch(/deahorristaainversor/)
  })
  it('sin "CTA recuadro" en el pedido no se toca el recuadro ni hay aviso de link sacado', async () => {
    const sin = pedido.replace(/\*\*CTA recuadro:\*\*\n.*\n/, '')
    expect(sin).not.toBe(pedido)
    const r = await interpretarPedido({ pedido: sin, referenciaHtml: ref, llamarIa: sinIa, hoy })
    expect(html(bloqueRecuadro(r))).toMatch(/Para registrarte/)
    expect(r.dudas.some(x => x.origen === 'link-quitado')).toBe(false)
  })
  it('un bloque con variables de la plataforma no se reemplaza', async () => {
    const conVariable = ref.replace('Para registrarte hacé', '&lt;*Nombre*&gt; Para registrarte hacé')
    const r = await interpretarPedido({ pedido, referenciaHtml: conVariable, llamarIa: sinIa, hoy })
    expect(html(bloqueRecuadro(r))).toMatch(/Para registrarte/)
  })
  it('el día de la semana que no coincide es una duda para corregir', async () => {
    const r = await interpretarPedido({ pedido: pedido.replace('miércoles 2', 'jueves 2'), referenciaHtml: ref, llamarIa: sinIa, hoy })
    const d = r.dudas.find(x => x.origen === 'calendario')
    expect(d.tipo).toBe('corregir')
  })
})
