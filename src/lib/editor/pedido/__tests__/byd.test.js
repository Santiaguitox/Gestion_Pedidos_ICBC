import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { interpretarPedido } from '../index.js'
import { leerSecciones, extraerLegal } from '../secciones.js'
import { importarReferencia } from '../referencia.js'
import { construirFichas } from '../fichas.js'

// Caso real: pedido con cabeceras con guion ("- Header:") y un Legal que es una
// indicación, no un texto. La IA simulada no propone ningún cambio.
const dir = path.dirname(fileURLToPath(import.meta.url))
const ref = fs.readFileSync(path.join(dir, 'byd.ref.html'), 'utf8')
const pedido = fs.readFileSync(path.join(dir, 'byd.pedido.txt'), 'utf8')

describe('pedido real (test drive)', () => {
  it('reconoce las cabeceras con guion y el titular como copy', () => {
    const s = leerSecciones(pedido)
    expect(s.header).toMatch(/^https:\/\/d343t93odde9ul/)
    expect(s.copy).toMatch(/te invitamos un test drive/)
    expect(s.cta).toMatch(/forms\.gle/)
    expect(s.legal).toBe('cambiemos por 26/11')
  })
  it('una indicación corta de legal no se carga como legal', () => {
    expect(extraerLegal(pedido)).toBeNull()
  })
  it('avisa de la indicación del legal y arma solo el párrafo partido en dos bloques', async () => {
    const r = await interpretarPedido({ pedido, referenciaHtml: ref, llamarIa: async () => ({ operaciones: [], dudas: [] }) })
    const textos = l => (l ?? []).map(x => x.texto)
    expect(textos(r.resultado.legalesAdicionales)).toEqual(textos(importarReferencia(ref).resultado.legalesAdicionales))
    expect(r.cambios.some(c => c.tipo === 'legal')).toBe(false)
    expect(r.dudas.some(d => d.origen === 'legal-instruccion')).toBe(true)
    // El párrafo del pedido ya no queda sin lugar: el código une los dos bloques.
    expect(r.dudas.filter(d => d.origen === 'sin-lugar')).toHaveLength(0)
    const plano = b => (b.htmlEditado ?? b.html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    const textosCanvas = r.resultado.canvas.map(plano)
    expect(textosCanvas.some(t => t.includes('Podrás conocer toda la potencia') && t.includes('Vehículo Nuevo Más Innovador'))).toBe(true)
    expect(textosCanvas.some(t => t.includes('Presentaremos, además'))).toBe(false)
  })
  it('caso real: la IA devuelve el HTML del segundo bloque sin cambios; el código igual lo une', async () => {
    const f = construirFichas(importarReferencia(ref).resultado)
    const b2 = f.find(x => x.tipo === 'texto' && /Presentaremos, además/.test(x.contenido))
    const r = await interpretarPedido({ pedido, referenciaHtml: ref, llamarIa: async () => ({
      operaciones: [
        { id: b2.id, op: 'reemplazar_bloque', texto: b2.contenido + ' extra' },
      ], dudas: [] }) })
    expect(r.rechazadas).toEqual([])
    const plano = b => (b.htmlEditado ?? b.html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    expect(r.resultado.canvas.map(plano).filter(t => t.includes('Podrás conocer'))).toHaveLength(1)
  })
})

describe('operaciones de estructura (test drive)', () => {
  const PARRAFO = 'Podrás conocer toda la potencia de los modelos BYD Dolphin Mini, BYD Yuan Pro, BYD Song Pro, BYD ATTO2, BYD Seal U, BYD Seal 5, BYD Shark, y como novedad la BYD Ti7, un SUV premium súper híbrido urbano y aventurero recién lanzado al mercado que ya ha sido galardonado internacionalmente como Vehículo Nuevo Más Innovador.'
  const fichasDe = () => construirFichas(importarReferencia(ref).resultado)
  const idDe = re => fichasDe().find(f => f.tipo === 'texto' && re.test(f.contenido)).id
  const sinParrafo = pedido.replace(/^> Podrás.*$/m, '')
  const correr = (operaciones, ped = pedido) => interpretarPedido({ pedido: ped, referenciaHtml: ref, llamarIa: async () => ({ operaciones, dudas: [] }) })
  const plano = b => (b.htmlEditado ?? b.html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

  it('une dos bloques en uno: reemplaza el primero y quita el segundo', async () => {
    const antes = importarReferencia(ref).resultado.canvas.length
    const r = await correr([
      { id: idDe(/Descubrí toda la potencia/), op: 'reemplazar_bloque', texto: PARRAFO },
      { id: idDe(/Presentaremos, además/), op: 'quitar' },
    ])
    expect(r.rechazadas).toEqual([])
    const textos = r.resultado.canvas.map(plano)
    expect(textos.some(t => t.includes('Podrás conocer toda la potencia'))).toBe(true)
    expect(textos.some(t => t.includes('Presentaremos, además'))).toBe(false)
    expect(r.resultado.canvas.length).toBe(antes - 2)
    // el ícono del bullet se conserva y no queda un separador doble
    const bloque = r.resultado.canvas.find(b => plano(b).includes('Podrás conocer'))
    expect(bloque.htmlEditado).toMatch(/<img[^>]+icono-flecha/)
    const nombres = r.resultado.canvas.map(b => b.nombre)
    expect(nombres.some((n, i) => /Espaciador/.test(n) && /Espaciador/.test(nombres[i + 1] ?? ''))).toBe(false)
    expect(r.cambios.map(c => c.tipo)).toEqual(expect.arrayContaining(['texto', 'quitar']))
  })

  it('agrega un bloque nuevo copiando el formato del anterior', async () => {
    const antes = importarReferencia(ref).resultado.canvas.length
    const r = await correr([{ id: idDe(/Presentaremos, además/), op: 'agregar_despues', texto: 'Horario a elección entre las 11 y las 20:30 hs.' }], sinParrafo)
    expect(r.rechazadas).toEqual([])
    expect(r.resultado.canvas.length).toBe(antes + 2)
    const i = r.resultado.canvas.findIndex(b => plano(b) === 'Horario a elección entre las 11 y las 20:30 hs.')
    expect(i).toBeGreaterThan(0)
    expect(plano(r.resultado.canvas[i - 2])).toMatch(/Presentaremos/)
    expect(r.resultado.canvas[i + 1].nombre).toBe('Espaciador')
  })

  it('rechaza texto que no figura en el pedido', async () => {
    const r = await correr([
      { id: idDe(/Descubrí toda la potencia/), op: 'reemplazar_bloque', texto: 'Texto inventado por la IA' },
      { id: idDe(/Presentaremos, además/), op: 'agregar_despues', texto: 'Otro texto inventado' },
    ], sinParrafo)
    expect(r.rechazadas.map(x => x.motivo).join('|')).toMatch(/no figura tal cual en el pedido/)
    expect(r.cambios).toEqual([])
  })

  it('cambia el indicador del pie y el texto alternativo del header', async () => {
    const r = await correr([
      { id: 'ind.0', op: 'indicador', valor: '20:30' },
      { id: 'hdr', op: 'alt', alt: 'Podrás conocer toda la potencia' },
    ])
    expect(r.rechazadas).toEqual([])
    expect(r.resultado.indicadores[0]).toMatchObject({ sigla: 'CFTNA', valor: '20:30' })
    expect(r.resultado.imgPrincipal.alt).toBe('Podrás conocer toda la potencia')
    expect(r.cambios.map(c => c.tipo)).toEqual(expect.arrayContaining(['indicador', 'alt']))
  })

  it('rechaza un indicador cuyo valor no figura en el pedido', async () => {
    const r = await correr([{ id: 'ind.0', op: 'indicador', valor: '99,99%' }])
    expect(r.rechazadas[0].motivo).toMatch(/no figura en el pedido/)
    expect(r.resultado.indicadores[0].valor).toBe('12,75%')
  })
})

describe('indicación para el legal (test drive)', () => {
  const pedido12 = pedido.replace('cambiemos por 26/11', 'cambiemos por 12/12')
  const legalDe = r => r.resultado.legalesAdicionales.map(l => l.texto).join(' ')
  const f = () => construirFichas(importarReferencia(ref).resultado).find(x => x.tipo === 'legal').id
  const correr = (operaciones, capturar) => interpretarPedido({ pedido: pedido12, referenciaHtml: ref, llamarIa: async a => { capturar?.(a); return { operaciones, dudas: [] } } })

  it('la IA recibe la indicación y el legal específico, sin el legal fijo', async () => {
    let recibido
    await correr([], a => { recibido = a })
    expect(recibido.pedido).toMatch(/Indicación para el legal: cambiemos por 12\/12/)
    const legal = recibido.fichas.find(x => x.tipo === 'legal')
    expect(legal.contenido).toMatch(/Propuesta válida para cartera consumo/)
    expect(legal.contenido).not.toMatch(/El titular de los datos personales/)
    expect(legal.contenido).not.toMatch(/<span/)
  })
  it('aplica el cambio de fecha y conserva el resto del legal (links incluidos)', async () => {
    const r = await correr([{ id: f(), op: 'reemplazar', buscar: '26/11/2026', por: '12/12/2026' }])
    expect(r.rechazadas).toEqual([])
    const nuevo = legalDe(r)
    expect(nuevo).toMatch(/del 18\/11\/2026 al 12\/12\/2026/)
    expect(nuevo).not.toMatch(/26\/11\/2026/)
    expect(nuevo).toMatch(/href="https:\/\/www\.byd\.grupodietrich\.com\/"/)
    expect(r.cambios.some(c => c.tipo === 'legal')).toBe(true)
    expect(r.dudas.some(d => d.origen === 'legal-instruccion')).toBe(false)
  })
  it('rechaza un dato que no figura en el pedido; el código aplica la fecha del pedido', async () => {
    const r = await correr([{ id: f(), op: 'reemplazar', buscar: '26/11/2026', por: '12/12/2031' }])
    expect(r.rechazadas.map(x => x.motivo).join('|')).toMatch(/no figura en el pedido/)
    expect(legalDe(r)).toMatch(/al 12\/12\/2026 o hasta/)
    expect(legalDe(r)).not.toMatch(/2031/)
  })
  it('sin propuesta de la IA, el código cambia la fecha final del rango y lo avisa', async () => {
    const r = await correr([])
    expect(legalDe(r)).toMatch(/del 18\/11\/2026 al 12\/12\/2026 o hasta/)
    expect(legalDe(r)).toMatch(/href="https:\/\/www\.byd\.grupodietrich\.com\/"/)
    expect(r.cambios.some(c => c.tipo === 'legal')).toBe(true)
    const aviso = r.dudas.find(d => d.origen === 'legal-fecha-supuesta')
    expect(aviso).toBeTruthy()
    expect(aviso.bloqueante).toBe(false)
    expect(aviso.texto).toMatch(/26\/11\/2026 por 12\/12\/2026/)
    expect(r.dudas.some(d => d.origen === 'legal-instruccion')).toBe(false)
  })
  it('si la indicación no trae una sola fecha queda la duda y no se cambia nada', async () => {
    for (const instr of ['cambiemos las fechas', 'cambiemos por 12/12 y 15/12']) {
      const r = await interpretarPedido({ pedido: pedido.replace('cambiemos por 26/11', instr), referenciaHtml: ref, llamarIa: async () => ({ operaciones: [], dudas: [] }) })
      expect(r.dudas.some(d => d.origen === 'legal-instruccion')).toBe(true)
      expect(r.dudas.some(d => d.origen === 'legal-fecha-supuesta')).toBe(false)
      expect(r.cambios.some(c => c.tipo === 'legal')).toBe(false)
    }
  })
  it('si la IA ya cambió el legal, el código no lo toca otra vez', async () => {
    const r = await correr([{ id: f(), op: 'reemplazar', buscar: '18/11/2026', por: '12/12' }])
    expect(legalDe(r)).toMatch(/del 12\/12\/2026 al 26\/11\/2026/)
    expect(r.dudas.some(d => d.origen === 'legal-fecha-supuesta')).toBe(false)
  })
  it('si el pedido trae su propio legal completo, la IA no puede editarlo', async () => {
    const legalPropio = `Propuesta válida para cartera consumo ${'texto legal propio del pedido '.repeat(12)}del 18/11/2026 al 26/11/2026.`
    let recibido
    const r = await interpretarPedido({ pedido: pedido.replace(/- Legal:.*$/m, `- Legal: ${legalPropio}`), referenciaHtml: ref,
      llamarIa: async a => { recibido = a; return { operaciones: [{ id: f(), op: 'reemplazar', buscar: '26/11/2026', por: '12/12/2026' }], dudas: [] } } })
    expect(recibido.fichas.find(x => x.tipo === 'legal').contenido).toBeUndefined()
    expect(r.rechazadas.map(x => x.motivo).join('|')).toMatch(/propio legal completo/)
  })
  it('sin sección Legal, la IA ve el legal de la referencia y puede ajustarlo con datos del pedido', async () => {
    let recibido
    const conFecha = pedido.replace(/- Legal:.*$/m, '') + '\n- Fecha: 12/12/2026'
    const r = await interpretarPedido({ pedido: conFecha, referenciaHtml: ref,
      llamarIa: async a => { recibido = a; return { operaciones: [{ id: f(), op: 'reemplazar', buscar: '26/11/2026', por: '12/12/2026' }], dudas: [] } } })
    expect(recibido.fichas.find(x => x.tipo === 'legal').contenido).toMatch(/Propuesta válida/)
    expect(r.rechazadas).toEqual([])
    expect(legalDe(r)).toMatch(/al 12\/12\/2026/)
  })
})

describe('bullet y ruido de la IA (test drive)', () => {
  const PARRAFO = 'Podrás conocer toda la potencia de los modelos BYD Dolphin Mini, BYD Yuan Pro, BYD Song Pro, BYD ATTO2, BYD Seal U, BYD Seal 5, BYD Shark, y como novedad la BYD Ti7, un SUV premium súper híbrido urbano y aventurero recién lanzado al mercado que ya ha sido galardonado internacionalmente como Vehículo Nuevo Más Innovador.'
  const fichasDe = () => construirFichas(importarReferencia(ref).resultado)
  const idDe = re => fichasDe().find(f => f.tipo === 'texto' && re.test(f.contenido)).id
  const correr = (operaciones, ped = pedido) => interpretarPedido({ pedido: ped, referenciaHtml: ref, llamarIa: async () => ({ operaciones, dudas: [] }) })
  const html = b => b.htmlEditado ?? b.html ?? ''

  it('si la IA pone el párrafo-bullet en el bloque sin ícono, queda en el que tenía el bullet', async () => {
    const r = await correr([
      { id: idDe(/Descubrí toda la potencia/), op: 'quitar' },
      { id: idDe(/Presentaremos, además/), op: 'reemplazar_bloque', texto: PARRAFO },
    ])
    expect(r.rechazadas).toEqual([])
    const con = r.resultado.canvas.filter(b => html(b).includes('Podrás conocer'))
    expect(con).toHaveLength(1)
    expect(html(con[0])).toMatch(/<img[^>]+icono-flecha/)
    expect(r.resultado.canvas.some(b => html(b).includes('Presentaremos, además'))).toBe(false)
  })
  it('un reemplazo igual al texto actual no se muestra como rechazado', async () => {
    const r = await correr([{ id: idDe(/Presentaremos, además/), op: 'reemplazar', buscar: 'BYD Ti7', por: 'BYD Ti7' }])
    expect(r.rechazadas).toEqual([])
  })
})
