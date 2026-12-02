import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { leerFechas, adaptarFechas, fechaAnterior } from '../fechas.js'
import { interpretarPedido } from '../index.js'
import { importarReferencia } from '../referencia.js'
import { construirFichas } from '../fichas.js'

const dir = path.dirname(fileURLToPath(import.meta.url))
const ref = fs.readFileSync(path.join(dir, 'byd.ref.html'), 'utf8')
const pedidoBase = fs.readFileSync(path.join(dir, 'byd.pedido.txt'), 'utf8')

describe('leerFechas', () => {
  it('lee fechas numéricas y con el mes en letras', () => {
    const f = leerFechas('del 18/11/2026 al 26/11, el jueves 3 de diciembre de 2026 y 31/02')
    expect(f.map(x => [x.d, x.m, x.a, x.formato])).toEqual([
      [18, 11, 2026, 'num'], [26, 11, null, 'num'], [3, 12, 2026, 'largo'], [31, 2, null, 'num'],
    ])
  })
  it('no confunde horas, montos ni links', () => {
    expect(leerFechas('de 11 a 20:30 hs, $20.000.000 y https://x.com/12/12/2026/a')).toEqual([])
  })
})

describe('adaptarFechas', () => {
  it('completa el año de la fecha que reemplaza', () => {
    expect(adaptarFechas('28/12', '26/11/2026')).toBe('28/12/2026')
  })
  it('respeta el año si el pedido lo trae', () => {
    expect(adaptarFechas('28/12/2027', '26/11/2026')).toBe('28/12/2027')
  })
  it('pasa de un formato al otro', () => {
    expect(adaptarFechas('28 de diciembre', '26/11/2026')).toBe('28/12/2026')
    expect(adaptarFechas('28/12/2026', '26 de noviembre')).toBe('28 de diciembre de 2026')
    expect(adaptarFechas('28/12', '26 de noviembre de 2026')).toBe('28 de diciembre de 2026')
  })
  it('si el rango queda al revés pasa al año siguiente', () => {
    const anterior = fechaAnterior('vigente del 18/11/2026 al ')
    expect(adaptarFechas('05/01', '26/11/2026', anterior)).toBe('05/01/2027')
    expect(adaptarFechas('28/12', '26/11/2026', anterior)).toBe('28/12/2026')
  })
  it('no toca lo que no son fechas o no se corresponde', () => {
    expect(adaptarFechas('el 28/12 y el 30/12', '26/11/2026')).toBe('el 28/12 y el 30/12')
    expect(adaptarFechas('12%', '10%')).toBe('12%')
  })
  it('varias fechas: cada una toma el formato de la suya', () => {
    expect(adaptarFechas('del 01/12 al 15/12', 'del 18/11/2026 al 26/11/2026')).toBe('del 01/12/2026 al 15/12/2026')
  })
})

describe('coherencia en la pieza (test drive)', () => {
  const fichas = () => construirFichas(importarReferencia(ref).resultado)
  const legalId = () => fichas().find(f => f.tipo === 'legal').id
  const textoId = re => fichas().find(f => f.tipo === 'texto' && re.test(f.contenido)).id
  const pedido12 = pedidoBase.replace('cambiemos por 26/11', 'cambiemos por 28/12')
  const correr = (operaciones, ped = pedido12) => interpretarPedido({ pedido: ped, referenciaHtml: ref, llamarIa: async () => ({ operaciones, dudas: [] }) })
  const origenes = r => r.dudas.map(d => d.origen)

  it('el legal cambiado por una fecha sin año queda con el año', async () => {
    const r = await correr([{ id: legalId(), op: 'reemplazar', buscar: '26/11/2026', por: '28/12' }])
    expect(r.rechazadas).toEqual([])
    const legal = r.resultado.legalesAdicionales.map(l => l.texto).join(' ')
    expect(legal).toMatch(/del 18\/11\/2026 al 28\/12\/2026 o hasta/)
  })
  it('avisa que la fecha vieja sigue en el copy', async () => {
    const r = await correr([{ id: legalId(), op: 'reemplazar', buscar: '26/11/2026', por: '28/12' }])
    const d = r.dudas.find(x => x.origen === 'fecha-vieja')
    expect(d).toBeTruthy()
    expect(d.bloqueante).toBe(false)
    expect(d.texto).toMatch(/26\/11\/2026/)
    expect(d.texto).toMatch(/26 de noviembre/)
  })
  it('sin cambios de fecha no hay duda de fecha vieja ni de fecha posterior', async () => {
    const r = await correr([], pedidoBase)
    expect(origenes(r)).not.toContain('fecha-vieja')
    expect(origenes(r)).not.toContain('fecha-legal')
  })
  it('avisa si el pedido trae una fecha posterior al fin de vigencia del legal', async () => {
    const ped = pedidoBase.replace('Jueves 26 de noviembre', 'Jueves 3 de diciembre').replace(/- Legal:.*$/m, '')
    const r = await correr([], ped)
    const d = r.dudas.find(x => x.origen === 'fecha-legal')
    expect(d).toBeTruthy()
    expect(d.texto).toMatch(/3 de diciembre/)
    expect(d.texto).toMatch(/26\/11\/2026/)
  })
  it('avisa si la imagen cambia y el alt queda el de la referencia', async () => {
    const nueva = 'https://d343t93odde9ul.cloudfront.net/minisites/ICBC/newsletters/diciembre2026/img/Otro.png'
    const ped = pedidoBase.replace(/ICBC_HeaderBase2026_TestDriveBYD-v2\.png/, 'Otro.png').replace('noviembre2026/img/Otro', 'diciembre2026/img/Otro')
    const r = await correr([{ id: 'hdr', op: 'imagen', src: nueva }], ped)
    expect(r.rechazadas).toEqual([])
    expect(origenes(r)).toContain('alt-viejo')
  })
  it('avisa si el pedido reemplaza un bloque sin la variable <*Nombre*>', async () => {
    const ped = pedido12.replace('<*Nombre*>, te invitamos', 'Te invitamos')
    const r = await correr([{ id: textoId(/Nombre/), op: 'reemplazar_bloque', texto: 'Te invitamos un test drive exclusivo para que vivas la tecnología híbrida y eléctrica en primera persona.' }], ped)
    expect(r.rechazadas).toEqual([])
    expect(origenes(r)).toContain('variable-perdida')
  })
  it('con la variable presente no avisa', async () => {
    const r = await correr([])
    expect(origenes(r)).not.toContain('variable-perdida')
  })
})
