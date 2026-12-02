import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }))

const { validarSeleccion, armarTextoDeLecturas, MAX_IMAGENES, MAX_BYTES_IMAGEN } = await import('../leerImagenesClient.js')

const archivo = (name, type = 'image/png', size = 1000) => ({ name, type, size })

describe('selección de imágenes del pedido', () => {
  it('acepta PNG, JPG, GIF y WebP chicos', () => {
    expect(validarSeleccion([archivo('a.png'), archivo('b.jpg', 'image/jpeg'), archivo('c.gif', 'image/gif'), archivo('d.webp', 'image/webp')].slice(0, MAX_IMAGENES))).toBeNull()
    expect(validarSeleccion([])).toBeNull()
  })
  it('rechaza más de 3 imágenes, otros tipos y archivos pesados, diciendo cuál', () => {
    expect(validarSeleccion([archivo('1.png'), archivo('2.png'), archivo('3.png'), archivo('4.png')])).toMatch(/hasta 3/)
    expect(validarSeleccion([archivo('doc.pdf', 'application/pdf')])).toMatch(/"doc.pdf" no es una imagen/)
    expect(validarSeleccion([archivo('grande.png', 'image/png', MAX_BYTES_IMAGEN + 1)])).toMatch(/"grande.png" pesa más de 4 MB/)
  })
})

describe('texto leído de las imágenes', () => {
  const ok = (nombre, texto, extra = {}) => ({ nombre, estado: 'ok', texto, hay_texto: true, aviso: '', ...extra })

  it('junta los textos de las imágenes leídas, separados por una línea en blanco', () => {
    const r = armarTextoDeLecturas([ok('a.png', 'Inversión Fácil\n\nCon ICBC.'), ok('b.png', 'Otro texto')])
    expect(r.texto).toBe('Inversión Fácil\n\nCon ICBC.\n\nOtro texto')
    expect(r.avisos).toEqual([])
  })
  it('avisa qué imagen no se pudo leer sin perder las demás', () => {
    const r = armarTextoDeLecturas([
      ok('a.png', 'Texto A'),
      { nombre: 'b.png', estado: 'no_verificable', razon: 'tope_diario', texto: '', hay_texto: false, aviso: '' },
      { nombre: 'c.png', estado: 'no_verificable', razon: 'imagen_no_legible', texto: '', hay_texto: false, aviso: '' },
    ])
    expect(r.texto).toBe('Texto A')
    expect(r.avisos).toEqual(['b.png: Se alcanzó el tope diario de lectura de imágenes.', 'c.png: No se pudo leer la imagen.'])
  })
  it('una imagen sin texto no suma nada y se avisa', () => {
    const r = armarTextoDeLecturas([{ nombre: 'foto.png', estado: 'ok', texto: '', hay_texto: false, aviso: '' }])
    expect(r.texto).toBe('')
    expect(r.avisos).toEqual(['foto.png: no se encontró texto en la imagen.'])
  })
  it('avisa lo ilegible y lo que la IA marcó como dudoso', () => {
    const r = armarTextoDeLecturas([ok('a.png', 'Tasa [ilegible] anual', { aviso: 'letra chica abajo' })])
    expect(r.texto).toBe('Tasa [ilegible] anual')
    expect(r.avisos).toEqual(['a.png: letra chica abajo', 'a.png: hay partes marcadas [ilegible]; completalas a mano.'])
  })
})
