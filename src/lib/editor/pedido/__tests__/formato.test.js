import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { htmlAMarcado, formatoHtml, quitarMarcas } from '../formato.js'
import { interpretarPedido } from '../index.js'
import { importarReferencia } from '../referencia.js'

const dir = path.dirname(fileURLToPath(import.meta.url))
const ref = fs.readFileSync(path.join(dir, 'byd.ref.html'), 'utf8')
const pedidoBase = fs.readFileSync(path.join(dir, 'byd.pedido.txt'), 'utf8')

describe('htmlAMarcado', () => {
  it('marca el negrita de Gmail (b, strong, font-weight)', () => {
    const html = '<div>Hola <b>mundo</b> y <strong>todos</strong> y <span style="font-weight:700">vos</span>.</div>'
    expect(htmlAMarcado(html)).toBe('Hola **mundo** y **todos** y **vos**.')
  })
  it('separa renglones y saca los espacios del borde del negrita', () => {
    const html = '<p>Uno <b>dos </b>tres</p><p>Cuatro</p><div>Cinco<br>Seis</div>'
    expect(htmlAMarcado(html)).toBe('Uno **dos** tres\n\nCuatro\nCinco\nSeis'.replace('\n\nCuatro', '\nCuatro'))
  })
  it('el envoltorio <b font-weight:normal> de Google Docs no cuenta como negrita', () => {
    const html = '<b style="font-weight:normal" id="docs-internal-guid-1"><span>Texto </span><span style="font-weight:700">fuerte</span></b>'
    expect(htmlAMarcado(html)).toBe('Texto **fuerte**')
  })
  it('sin negrita devuelve null (pegado normal)', () => {
    expect(htmlAMarcado('<div>Solo texto</div>')).toBeNull()
    expect(htmlAMarcado('')).toBeNull()
    expect(htmlAMarcado(undefined)).toBeNull()
  })
  it('respeta las variables <*Nombre*>, las entidades y no lee estilos', () => {
    const html = '<style>b{color:red}</style><div>&lt;*Nombre*&gt;, <b>te invitamos&nbsp;hoy</b> &amp; ya</div>'
    expect(htmlAMarcado(html)).toBe('<*Nombre*>, **te invitamos hoy** & ya')
  })
})

describe('formatoHtml', () => {
  const marcado = 'Antes <*Nombre*>, **te invitamos** a un test.\nOtra línea normal.'
  it('pone span en negrita solo en lo que estaba en negrita', () => {
    expect(formatoHtml('<*Nombre*>, te invitamos a un test.', marcado))
      .toBe('&lt;*Nombre*&gt;, <span style="font-weight: bold;">te invitamos</span> a un test.')
  })
  it('sin marcas o texto ausente devuelve el texto escapado', () => {
    expect(formatoHtml('a < b', 'a < b')).toBe('a &lt; b')
    expect(formatoHtml('no está', marcado)).toBe('no está')
  })
  it('quitarMarcas solo saca ** dobles', () => {
    expect(quitarMarcas('**a** <*N*>')).toBe('a <*N*>')
  })
})

describe('pedido con negrita (test drive)', () => {
  const PARRAFO = 'Podrás conocer toda la potencia de los modelos BYD Dolphin Mini, BYD Yuan Pro, BYD Song Pro, BYD ATTO2, BYD Seal U, BYD Seal 5, BYD Shark, y como novedad la BYD Ti7'
  const marcado = pedidoBase.replace(PARRAFO, 'Podrás conocer toda la potencia de los modelos **BYD Dolphin Mini, BYD Yuan Pro, BYD Song Pro, BYD ATTO2, BYD Seal U, BYD Seal 5, BYD Shark**, y como novedad la **BYD Ti7**')
  const plano = b => (b.htmlEditado ?? b.html ?? '')

  it('al unir los bloques el párrafo conserva el negrita del pedido', async () => {
    expect(marcado).toContain('**BYD Ti7**')
    const r = await interpretarPedido({ pedido: marcado, referenciaHtml: ref, llamarIa: async () => ({ operaciones: [], dudas: [] }) })
    expect(r.rechazadas).toEqual([])
    const bloque = r.resultado.canvas.find(b => plano(b).includes('Podrás conocer'))
    expect(bloque.htmlEditado).toMatch(/<span style="font-weight: bold;">BYD Ti7<\/span>/)
    expect(bloque.htmlEditado).toMatch(/<span style="font-weight: bold;">BYD Dolphin Mini, .*BYD Shark<\/span>/)
    expect(bloque.htmlEditado).toMatch(/<img[^>]+icono-flecha/)
    expect(bloque.htmlEditado).not.toContain('**')
  })
  it('con negrita o sin él, los cambios son los mismos', async () => {
    const ia = async () => ({ operaciones: [], dudas: [] })
    const a = await interpretarPedido({ pedido: marcado, referenciaHtml: ref, llamarIa: ia })
    const b = await interpretarPedido({ pedido: pedidoBase, referenciaHtml: ref, llamarIa: ia })
    expect(a.cambios.map(c => c.tipo)).toEqual(b.cambios.map(c => c.tipo))
    expect(a.dudas.map(d => d.origen)).toEqual(b.dudas.map(d => d.origen))
    expect(importarReferencia(ref).resultado).toBeTruthy()
  })
  it('la IA recibe el pedido sin marcas', async () => {
    let recibido = ''
    await interpretarPedido({ pedido: marcado, referenciaHtml: ref, llamarIa: async a => { recibido = a.pedido; return { operaciones: [], dudas: [] } } })
    expect(recibido).not.toContain('**')
  })
})
