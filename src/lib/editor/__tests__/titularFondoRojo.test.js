import { describe, it, expect } from 'vitest'
import { generarExport } from '@/lib/editor/exportar.js'
import { importarDesdeHtml } from '@/lib/editor/importar.js'
import { detectarCampos, actualizarCampoEnHtml } from '@/lib/editor/campos.js'
import { BLOQUES_HEADER, BLOQUES_CONTENIDO } from '@/lib/editor/bloques.js'

const titular = BLOQUES_CONTENIDO.find(b => b.slug === 'Titular_Fondo_Rojo')
const texto = BLOQUES_CONTENIDO.find(b => b.slug === 'Bloque_Texto_Base')

describe('bloque Titular_Fondo_Rojo', () => {
  it('está en el catálogo, con el rojo nuevo y no el viejo', () => {
    expect(titular.nombre).toBe('Titular Fondo Rojo')
    expect(titular.html).toContain('#c7000b')
    expect(titular.html).not.toMatch(/c4161c/i)
  })
  it('el texto del titular es un campo editable', () => {
    const campos = detectarCampos(titular.html).filter(c => c.tipo === 'texto')
    expect(campos).toHaveLength(1)
    const nuevo = actualizarCampoEnHtml(titular.html, 'texto', campos[0].posicionOrden, { contenido: 'Otro titular' }, campos[0].posicionReal)
    expect(nuevo).toContain('Otro titular')
    expect(nuevo).toContain('#c7000b')
  })
  it('sobrevive a exportar e importar la pieza, con el texto editado', () => {
    const campo = detectarCampos(titular.html).find(c => c.tipo === 'texto')
    const htmlEditado = actualizarCampoEnHtml(titular.html, 'texto', campo.posicionOrden, { contenido: 'Inversión Simple' }, campo.posicionReal)
    const estado = {
      bandaHeader: BLOQUES_HEADER.find(b => b.slug === 'EB_Base'), tema: 'base',
      canvas: [{ ...texto, instanceId: 'a' }, { ...titular, instanceId: 'b', htmlEditado }, { ...texto, instanceId: 'c' }],
      imgPrincipal: { activo: false }, imgFooter: { activo: false }, legalesAdicionales: [], legalesSeparados: false,
      firmaInstitucional: { activo: false }, indicadores: [],
    }
    const { resultado } = importarDesdeHtml(generarExport(estado))
    expect(resultado.canvas.map(b => b.slug)).toEqual(['Bloque_Texto_Base', 'Titular_Fondo_Rojo', 'Bloque_Texto_Base'])
    expect(resultado.canvas[1].htmlEditado).toContain('Inversión Simple')
  })
})
