import { describe, it, expect, vi } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { interpretarPedido } from '../index.js'

vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } } }))
const { altDeLectura, leerAltsDeImagenes } = await import('../leerImagenesClient.js')

// Charla: el pedido cambia la imagen del header y la referencia tiene un alt con otro texto.
const dir = path.dirname(fileURLToPath(import.meta.url))
const URL_VIEJA = 'https://d343t93odde9ul.cloudfront.net/minisites/ICBC/newsletters/noviembre2025/img/ICBC_HeaderBase_CharlaCaranta-LopezChiesa.png'
const pedido = fs.readFileSync(path.join(dir, 'charla.pedido.txt'), 'utf8')
const hoy = new Date(2026, 10, 30)
const URL_NUEVA = 'https://d343t93odde9ul.cloudfront.net/minisites/ICBC/newsletters/noviembre2026/img/ICBC_HeaderBase2026_CharlaLitvin-v2.png'
// La referencia tiene el header de la charla anterior; el pedido trae el nuevo.
const ref = fs.readFileSync(path.join(dir, 'charla.ref.html'), 'utf8').replace(URL_NUEVA, URL_VIEJA)
const iaHeader = async () => ({ operaciones: [{ id: 'hdr', op: 'imagen', src: URL_NUEVA }], dudas: [] })
const correr = leerAlts => interpretarPedido({ pedido, referenciaHtml: ref, llamarIa: iaHeader, leerAlts, hoy })
const origenes = r => r.dudas.map(d => d.origen)

describe('alt leído de la imagen nueva', () => {
  it('sin lectura queda el aviso de siempre', async () => {
    const r = await correr(undefined)
    expect(origenes(r)).toContain('alt-viejo')
    expect(r.cambios.some(c => c.tipo === 'alt')).toBe(false)
  })
  it('con texto leído se aplica como cambio de alt y el aviso pasa a informativo', async () => {
    const leerAlts = vi.fn(async urls => ({ [urls[0]]: 'CHARLA LITVIN. INVITACIÓN EXCLUSIVA' }))
    const r = await correr(leerAlts)
    expect(leerAlts).toHaveBeenCalledTimes(1)
    expect(leerAlts.mock.calls[0][0]).toEqual([URL_NUEVA])
    const alt = r.cambios.find(c => c.tipo === 'alt')
    expect(alt.despues).toBe('CHARLA LITVIN. INVITACIÓN EXCLUSIVA')
    expect(alt.antes).not.toBe('')
    expect(origenes(r)).not.toContain('alt-viejo')
    const d = r.dudas.find(x => x.origen === 'alt-leido')
    expect(d.bloqueante).toBe(false)
    expect(d.texto).toContain('CHARLA LITVIN')
    expect(r.resultado.imgPrincipal.alt).toBe('CHARLA LITVIN. INVITACIÓN EXCLUSIVA')
    // el resto del resultado no cambia por la segunda pasada
    const base = await correr(undefined)
    expect(r.cambios.filter(c => c.tipo !== 'alt')).toEqual(base.cambios)
  })
  it('si la imagen no tiene texto o la lectura falla, queda el aviso y no se inventa nada', async () => {
    for (const leerAlts of [async () => ({}), async () => { throw new Error('sin red') }]) {
      const r = await correr(leerAlts)
      expect(origenes(r)).toContain('alt-viejo')
      expect(r.cambios.some(c => c.tipo === 'alt')).toBe(false)
    }
  })
  it('si el pedido ya trae el alt no se lee la imagen', async () => {
    const leerAlts = vi.fn(async () => ({}))
    const ia = async () => ({ operaciones: [{ id: 'hdr', op: 'imagen', src: URL_NUEVA }, { id: 'hdr', op: 'alt', alt: 'Charla de inversiones' }], dudas: [] })
    const r = await interpretarPedido({ pedido: pedido + '\nAlt: Charla de inversiones', referenciaHtml: ref, llamarIa: ia, leerAlts, hoy })
    expect(leerAlts).not.toHaveBeenCalled()
    expect(r.cambios.find(c => c.tipo === 'alt')?.despues).toBe('Charla de inversiones')
  })
  it('una operación alt_leido que viniera de la IA del servidor no tiene efecto sin lectura', async () => {
    // el servidor solo deja pasar las operaciones conocidas; acá se comprueba la otra mitad:
    // sin leerAlts el orquestador nunca agrega alt_leido.
    const r = await correr(undefined)
    expect(r.cambios.some(c => c.leido)).toBe(false)
  })
})

describe('altDeLectura', () => {
  const ok = texto => ({ estado: 'ok', hay_texto: true, texto })
  it('deja una sola línea con espacios normales', () => {
    expect(altDeLectura(ok('Potenciá la liquidez\n   de tu empresa  en ICBC.'))).toBe('Potenciá la liquidez de tu empresa en ICBC.')
  })
  it('no propone alt si no hay texto, si hay partes ilegibles o si la lectura falló', () => {
    expect(altDeLectura({ estado: 'ok', hay_texto: false, texto: '' })).toBe('')
    expect(altDeLectura(ok('Tasa [ilegible] anual'))).toBe('')
    expect(altDeLectura({ estado: 'no_verificable', razon: 'tope_diario' })).toBe('')
    expect(altDeLectura(null)).toBe('')
  })
  it('un texto muy largo se corta en una palabra entera', () => {
    const largo = Array.from({ length: 80 }, (_, i) => `palabra${i}`).join(' ')
    const alt = altDeLectura(ok(largo))
    expect(alt.length).toBeLessThanOrEqual(301)
    expect(alt.endsWith('…')).toBe(true)
    expect(largo.startsWith(alt.slice(0, -1))).toBe(true)
    expect(largo.charAt(alt.length - 1)).toBe(' ')
  })
})

describe('leerAltsDeImagenes (caché por URL)', () => {
  const U1 = 'https://d343t93odde9ul.cloudfront.net/a.png'
  const U2 = 'https://d343t93odde9ul.cloudfront.net/b.png'
  const respuesta = lecturas => ({ ok: true, json: async () => ({ lecturas }) })
  const ok = (url, texto) => ({ url, nombre: 'x', estado: 'ok', hay_texto: true, texto, aviso: '' })

  it('no vuelve a leer una imagen ya leída y lee solo las que faltan', async () => {
    const fetchMock = vi.fn(async () => respuesta([ok(U1, 'Texto  uno')]))
    vi.stubGlobal('fetch', fetchMock)
    const cache = new Map()
    expect(await leerAltsDeImagenes({ urls: [U1], sesionId: null, cache })).toEqual({ [U1]: 'Texto uno' })
    expect(await leerAltsDeImagenes({ urls: [U1], sesionId: null, cache })).toEqual({ [U1]: 'Texto uno' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fetchMock.mockImplementationOnce(async () => respuesta([ok(U2, 'Texto dos')]))
    await leerAltsDeImagenes({ urls: [U1, U2], sesionId: null, cache })
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).urls).toEqual([U2])
    vi.unstubAllGlobals()
  })
  it('un tope diario o un error puntual no se guardan en la caché', async () => {
    const fetchMock = vi.fn(async () => respuesta([{ url: U1, nombre: 'x', estado: 'no_verificable', razon: 'tope_diario', texto: '', hay_texto: false, aviso: '' }]))
    vi.stubGlobal('fetch', fetchMock)
    const cache = new Map()
    expect(await leerAltsDeImagenes({ urls: [U1], sesionId: null, cache })).toEqual({})
    expect(cache.has(U1)).toBe(false)
    vi.unstubAllGlobals()
  })
})
