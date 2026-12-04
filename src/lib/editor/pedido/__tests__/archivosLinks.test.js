import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { interpretarPedido } from '../index.js'
import { leerArchivosLinks, urlConArchivo, hrefCorresponde } from '../archivosLinks.js'

const dir = path.dirname(fileURLToPath(import.meta.url))
const ref = fs.readFileSync(path.join(dir, 'minera.ref.html'), 'utf8')
const pedido = fs.readFileSync(path.join(dir, 'minera.pedido.txt'), 'utf8')
const hoy = new Date(2026, 11, 2)
const ia = async () => ({ operaciones: [], dudas: [] })
const correr = (llamarIa = ia) => interpretarPedido({ pedido, referenciaHtml: ref, llamarIa, hoy })
const CARPETA = 'https://d343t93odde9ul.cloudfront.net/minisites/ICBC/comunicaciones/documentos/'

describe('archivosLinks', () => {
  it('lee las líneas "Nombre archivo del link de X"', () => {
    const l = leerArchivosLinks(pedido)
    expect(l.map(x => x.archivo)).toEqual(['ON_Minera_Exar_Aviso_De_Suscripcion_Clase_3_TCA.pdf', 'ON_Minera_Exar_Suplemento_Clase 3_TCA.pdf'])
    expect(hrefCorresponde(`${CARPETA}vmos-ons-clase-1-adicionales-aviso-de-suscripcion.pdf`, l[0].clave)).toBe(true)
    expect(hrefCorresponde(`${CARPETA}vmos-ons-clase-1-adicionales-aviso-de-suscripcion.pdf`, l[1].clave)).toBe(false)
  })
  it('mantiene la carpeta y codifica el espacio', () => {
    expect(urlConArchivo(`${CARPETA}viejo.pdf?x=1`, 'ON_X Clase 3.pdf')).toBe(`${CARPETA}ON_X%20Clase%203.pdf`)
    expect(urlConArchivo('#', 'a.pdf')).toBeNull()
  })
})

describe('pedido con nombres de archivo', () => {
  it('cambia los dos links con la carpeta de la referencia y avisa en naranja', async () => {
    const r = await correr()
    const html = r.resultado.canvas.map(b => b.htmlEditado ?? b.html ?? '').join('\n')
    expect(html).toContain(`${CARPETA}ON_Minera_Exar_Aviso_De_Suscripcion_Clase_3_TCA.pdf`)
    expect(html).toContain(`${CARPETA}ON_Minera_Exar_Suplemento_Clase%203_TCA.pdf`)
    expect(html).not.toContain('vmos-ons-clase-1')
    const d = r.dudas
    expect(d.filter(x => x.origen === 'link-archivo')).toHaveLength(1)
    expect(d.filter(x => x.origen === 'sin-lugar' && /Nombre archivo/.test(x.texto))).toHaveLength(0)
  })
  it('la liquidación posterior al legal no genera duda de vigencia', async () => {
    const r = await correr()
    expect(r.dudas.filter(x => x.origen === 'fecha-legal')).toHaveLength(0)
  })
})

describe('tema de la pieza con header negro', () => {
  it('contenido blanco con banda de header negra es ICBC, no Mall', async () => {
    const r = await correr()
    expect(r.resultado.tema).toBe('icbc')
  })
})

describe('duda de la IA por links sin URL', () => {
  it('se saca aunque no nombre los archivos, porque el código ya los armó', async () => {
    const iaDuda = async () => ({ operaciones: [], dudas: [{ titulo: 'Faltan los links del Aviso de Suscripción y Suplemento', texto: 'El pedido solo trae los nombres de archivo de los PDF, no las URL.', seccion: 'link', bloqueante: true }] })
    const r = await correr(iaDuda)
    expect(r.dudas.filter(x => x.origen === 'ia' && x.seccion === 'link')).toHaveLength(0)
    expect(r.dudas.filter(x => x.origen === 'link-archivo')).toHaveLength(1)
  })
})
