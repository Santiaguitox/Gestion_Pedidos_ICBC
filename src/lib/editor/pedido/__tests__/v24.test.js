import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { interpretarPedido } from '../index.js'
import { htmlAMarcado } from '../formato.js'
import { diasInconsistentesEnTexto } from '../secciones.js'

const dir = path.dirname(fileURLToPath(import.meta.url))
const ref = fs.readFileSync(path.join(dir, 'feriados.ref.html'), 'utf8')
const sinIa = async () => ({ operaciones: [], dudas: [] })
const bloqueTabla = r => r.resultado.canvas.find(b => b.slug === 'codigo')
const filas = r => [...(bloqueTabla(r).htmlEditado ?? bloqueTabla(r).html).matchAll(/bgcolor="([^"]*)"[^>]*>\s*<span[^>]*>([^<]*)<\/span>/g)].map(m => [m[1], m[2]])
const base = 'Header: https://x.test/h.png\nContenido: Todo igual\n'
const original = ['La Plata', 'Mar Del Plata', 'Bahía Blanca', 'Mar Del Plata Puerto', 'Olavarría', 'Tandil', 'Pergamino', 'Junín', 'Campana', 'Mar Del Plata Constitución', 'La Plata Norte', 'San Nicolás']

describe('tabla del pedido', () => {
  it('mismas filas (otra mayúscula o sin tildes): no cambia nada', async () => {
    const r = await interpretarPedido({ pedido: `${base}Tabla:\nSucursal\n${original.map(t => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')).join('\n')}`, referenciaHtml: ref, llamarIa: sinIa })
    expect(r.cambios.some(c => c.tipo === 'tabla')).toBe(false)
    expect(filas(r).map(f => f[1])).toEqual(['Sucursal', ...original])
    expect(r.dudas.filter(d => d.seccion === 'tabla')).toEqual([])
  })
  it('otras filas: reemplaza, agrega y respeta colores alternos y Title Case', async () => {
    const nuevas = ['rosario', 'la plata', 'CABA', 'mar del plata', 'salta', 'tucumán', 'córdoba', 'mendoza', 'neuquén', 'bariloche', 'ushuaia', 'río gallegos', 'posadas', 'corrientes']
    const r = await interpretarPedido({ pedido: `${base}Tabla:\n${nuevas.join('\n')}`, referenciaHtml: ref, llamarIa: sinIa })
    const f = filas(r)
    expect(f[0][1]).toBe('Sucursal')
    expect(f.slice(1).map(x => x[1])).toEqual(['Rosario', 'La Plata', 'CABA', 'Mar Del Plata', 'Salta', 'Tucumán', 'Córdoba', 'Mendoza', 'Neuquén', 'Bariloche', 'Ushuaia', 'Río Gallegos', 'Posadas', 'Corrientes'])
    expect(f[0][0]).toBe('#c4161e')
    f.slice(1).forEach((x, i) => expect(x[0]).toBe(i % 2 === 0 ? '#edeee8' : '#fbfcf6'))
    const c = r.cambios.find(x => x.tipo === 'tabla')
    expect(c).toBeTruthy()
    expect(r.dudas.some(d => d.origen === 'sin-lugar')).toBe(false)
  })
  it('menos filas: quita las que sobran', async () => {
    const r = await interpretarPedido({ pedido: `${base}Tabla:\nSucursal\nRosario\nSalta\nTandil`, referenciaHtml: ref, llamarIa: sinIa })
    expect(filas(r).map(x => x[1])).toEqual(['Sucursal', 'Rosario', 'Salta', 'Tandil'])
  })
  it('la IA no puede tocar las filas de la tabla', async () => {
    let recibido
    const r = await interpretarPedido({ pedido: `${base}Tabla:\nRosario\nSalta`, referenciaHtml: ref,
      llamarIa: async a => { recibido = a; return { operaciones: [{ id: 'b5.t1', op: 'reemplazar', buscar: 'La Plata', por: 'Salta' }], dudas: [] } } })
    expect(recibido.fichas.some(f => f.id.startsWith('b5.'))).toBe(false)
    expect(r.rechazadas).toEqual([])
    expect(filas(r).map(x => x[1])).toEqual(['Sucursal', 'Rosario', 'Salta'])
  })
  it('filas con varias columnas (tabuladas): no edita y deja duda bloqueante', async () => {
    const r = await interpretarPedido({ pedido: `${base}Tabla:\nLa Plata\t8 a 13\nSalta\t9 a 14`, referenciaHtml: ref, llamarIa: sinIa })
    expect(r.cambios.some(c => c.tipo === 'tabla')).toBe(false)
    const d = r.dudas.find(x => x.origen === 'tabla-columnas')
    expect(d.bloqueante).toBe(true)
    expect(d.seccion).toBe('tabla')
  })
  it('referencia sin tabla: duda', async () => {
    const sinTabla = ref.replace(/<!--BLOQUE slug="codigo"[\s\S]*?<!--\/BLOQUE-->/, '')
    const r = await interpretarPedido({ pedido: `${base}Tabla:\nRosario\nSalta`, referenciaHtml: sinTabla, llamarIa: sinIa })
    expect(r.dudas.some(d => d.origen === 'tabla-no-editable' && d.bloqueante)).toBe(true)
  })
  it('sin sección Tabla no se toca la tabla ni hay dudas de tabla', async () => {
    const r = await interpretarPedido({ pedido: base, referenciaHtml: ref, llamarIa: sinIa })
    expect(r.cambios.some(c => c.tipo === 'tabla')).toBe(false)
    expect(r.dudas.some(d => d.seccion === 'tabla')).toBe(false)
  })
})

describe('pegado de tablas desde el mail', () => {
  it('separa las celdas con tab', () => {
    const t = htmlAMarcado('<table><tr><td><b>La Plata</b></td><td>8 a 13</td></tr><tr><td>Salta</td><td>9 a 14</td></tr></table>')
    expect(t).toBe('**La Plata**\t8 a 13\nSalta\t9 a 14')
  })
})

describe('indicaciones en el Copy', () => {
  const pedido = (copy) => `Header: https://x.test/h.png\nContenido: ${copy}\n`
  it('una indicación con verbo de acción avisa y no cuenta como dato sin lugar', async () => {
    const r = await interpretarPedido({ pedido: pedido('Cambiemos sistema visual y formato legal.'), referenciaHtml: ref, llamarIa: sinIa })
    const d = r.dudas.find(x => x.origen === 'instruccion')
    expect(d.bloqueante).toBe(false)
    expect(d.texto).toMatch(/Cambiemos sistema visual y formato legal/)
    expect(r.dudas.some(x => x.origen === 'sin-lugar')).toBe(false)
  })
  it('"Todo igual…", "Idem…", "Mantener…" son silenciosas', async () => {
    for (const l of ['Todo igual, pero con fecha 7 y 8 de diciembre', 'Idem pieza anterior', 'Mantener el resto como está', 'Sin cambios en el cuerpo']) {
      const r = await interpretarPedido({ pedido: pedido(l), referenciaHtml: ref, llamarIa: sinIa })
      expect(r.dudas.some(x => x.origen === 'instruccion' || x.origen === 'sin-lugar')).toBe(false)
    }
  })
})

describe('dato sin lugar contra toda la pieza', () => {
  it('un texto presente en la pieza (con tildes y mayúsculas distintas) no es sin lugar', async () => {
    const r = await interpretarPedido({ pedido: 'Header: https://x.test/h.png\nContenido: Recorda que podes realizar mas de 80 operaciones a traves de nuestros canales digitales\n', referenciaHtml: ref, llamarIa: sinIa })
    expect(r.dudas.some(x => x.origen === 'sin-lugar')).toBe(false)
  })
  it('un dato que no está en ningún lado sigue avisando', async () => {
    const r = await interpretarPedido({ pedido: 'Header: https://x.test/h.png\nContenido: Sorteamos una bicicleta eléctrica entre todos los clientes\n', referenciaHtml: ref, llamarIa: sinIa })
    expect(r.dudas.some(x => x.origen === 'sin-lugar')).toBe(true)
  })
})

describe('día de la semana en los textos nuevos', () => {
  const fechas = [{ d: 30, m: 11, a: 2026 }, { d: 23, m: 3, a: 2027 }]
  it('detecta un día que no coincide (mes después, sin año)', () => {
    const r = diasInconsistentesEnTexto('Los días lunes 7 y martes 8 de diciembre atendemos', fechas)
    expect(r).toHaveLength(0) // 7/12/2026 es lunes, 8 martes
    const mal = diasInconsistentesEnTexto('el martes 7 y miércoles 8 de diciembre', fechas)
    expect(mal.map(x => x.texto)).toEqual(['martes 7', 'miércoles 8 de diciembre'])
    expect(mal[0].real).toBe('lunes')
  })
  it('con año explícito y con mes junto', () => {
    expect(diasInconsistentesEnTexto('lunes 7 de diciembre de 2026')).toHaveLength(0)
    expect(diasInconsistentesEnTexto('martes 7 de diciembre de 2026')).toHaveLength(1)
  })
  it('en la pieza: una duda que hay que corregir', async () => {
    const r = await interpretarPedido({ pedido: 'Header: https://x.test/h.png\nContenido: Todo igual, con el martes 7 y miércoles 8 de diciembre de 2026\n', referenciaHtml: ref,
      llamarIa: async () => ({ operaciones: [{ id: 'b3.t0', op: 'reemplazar_bloque', texto: 'Todo igual, con el martes 7 y miércoles 8 de diciembre de 2026' }], dudas: [] }) })
    const d = r.dudas.find(x => x.origen === 'calendario-pieza' || x.origen === 'calendario')
    expect(d).toBeTruthy()
    expect(d.bloqueante).toBe(true)
  })
})

describe('números con ceros y dedupe de fechas', () => {
  const byd = fs.readFileSync(path.join(dir, 'byd.ref.html'), 'utf8')
  const ped = fs.readFileSync(path.join(dir, 'byd.pedido.txt'), 'utf8').replace(/- Legal:.*$/m, '') + '\n- Fecha: 7/12/2026'
  it('la IA puede escribir 07/12/2026 si el pedido dice 7/12/2026', async () => {
    const { construirFichas } = await import('../fichas.js')
    const { importarReferencia } = await import('../referencia.js')
    const id = construirFichas(importarReferencia(byd).resultado).find(x => x.tipo === 'legal').id
    const r = await interpretarPedido({ pedido: ped, referenciaHtml: byd, llamarIa: async () => ({ operaciones: [{ id, op: 'reemplazar', buscar: '26/11/2026', por: '07/12/2026' }], dudas: [] }) })
    expect(r.rechazadas).toEqual([])
    expect(r.resultado.legalesAdicionales.map(l => l.texto).join(' ')).toMatch(/07\/12\/2026/)
  })
  it('no repite fecha-legal si fecha-vieja ya apunta al Legal', async () => {
    const r = await interpretarPedido({ pedido: ped, referenciaHtml: byd, llamarIa: async () => ({ operaciones: [], dudas: [] }) })
    const o = r.dudas.map(d => d.origen)
    expect(o.includes('fecha-vieja') && o.includes('fecha-legal')).toBe(false)
  })
})

describe('fechas numéricas con el mes en letras en el pedido', () => {
  it('la IA puede escribir 7/12/2026 y 8/12/2026 si el pedido dice 7 y 8 de diciembre', async () => {
    const { construirFichas } = await import('../fichas.js')
    const { importarReferencia } = await import('../referencia.js')
    const byd = fs.readFileSync(path.join(dir, 'byd.ref.html'), 'utf8')
    const id = construirFichas(importarReferencia(byd).resultado).find(x => x.tipo === 'legal').id
    const ped = 'Header: https://x.test/h.png\nContenido: Todo igual, pero con fecha 7 y 8 de diciembre\n'
    const r = await interpretarPedido({ pedido: ped, referenciaHtml: byd, llamarIa: async () => ({ operaciones: [{ id, op: 'reemplazar', buscar: '26/11/2026', por: '7/12/2026 y 8/12/2026' }], dudas: [] }) })
    expect(r.rechazadas).toEqual([])
    expect(r.resultado.legalesAdicionales.map(l => l.texto).join(' ')).toMatch(/7\/12\/2026 y 8\/12\/2026/)
  })
})
