import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { interpretarPedido } from '../index.js'
import { extraerLegal, leerSecciones, linkPendiente, pedidoSinLegal, posicionesSecciones, normalizarSeccion, compararConLegalFijo, diasInconsistentes } from '../secciones.js'
import { contarResueltos, gravedadPorSeccion } from '../comparar.js'
import { importarReferencia } from '../referencia.js'
import { construirFichas } from '../fichas.js'

const dir = path.dirname(fileURLToPath(import.meta.url))
const ref = fs.readFileSync(path.join(dir, 'ref.fixture.html'), 'utf8')
const pedido = fs.readFileSync(path.join(dir, 'pedido.fixture.txt'), 'utf8')

describe('secciones', () => {
  it('lee cabeceras y detecta link pendiente', () => {
    const s = leerSecciones(pedido)
    expect(s.header).toContain('https://')
    expect(linkPendiente(pedido)).toBe(true)
  })
  it('corta el legal y no lo manda a la IA', () => {
    const l = extraerLegal(pedido)
    expect(l.especifico.length).toBeGreaterThan(100)
    expect(pedidoSinLegal(pedido).length).toBeLessThan(pedido.length)
  })
})

describe('interpretarPedido', () => {
  it('importa, aplica operaciones válidas y rechaza inventadas', async () => {
    const importado = importarReferencia(ref)
    expect(importado.resultado).toBeTruthy()
    const fichas = construirFichas(importado.resultado)
    const fFecha = fichas.find(f => f.tipo === 'texto' && /3 de diciembre/.test(f.contenido))
    const fAnio = fichas.find(f => f.tipo === 'texto' && /2025/.test(f.contenido))
    expect(fFecha && fAnio).toBeTruthy()
    const r = await interpretarPedido({
      pedido, referenciaHtml: ref,
      llamarIa: async () => ({
        operaciones: [
          { id: fFecha.id, op: 'reemplazar', buscar: '3 de diciembre', por: '2 de diciembre' },
          { id: fAnio.id, op: 'reemplazar', buscar: '2025', por: '2026' },
          { id: fAnio.id, op: 'reemplazar', buscar: 'año', por: '15 años' },
          { id: 'b99.t0', op: 'reemplazar', buscar: 'x', por: 'y' },
        ],
        dudas: [
          { titulo: 'Falta el link del CTA', texto: 'El pedido no trae el link del botón.', seccion: 'link', bloqueante: true },
          { titulo: 'Se cambió la fecha', texto: 'Se cambió a 2 de diciembre.', seccion: 'fecha' },
        ],
      }),
    })
    expect(r.error).toBeUndefined()
    expect(r.cambios.some(c => c.id === fFecha.id)).toBe(true)
    expect(r.rechazadas.length).toBe(2)
    expect(r.rechazadas[0].intento).toMatch(/Se intentó/)
    // Una duda que describe un cambio como hecho se descarta
    expect(r.dudas.some(d => /Se cambió/.test(d.titulo))).toBe(false)
    const dCta = r.dudas.find(d => d.titulo === 'Falta el link del CTA')
    expect(dCta).toMatchObject({ seccion: 'link', tipo: 'corregir' })
    // Los rechazos ya no se mezclan con las dudas
    expect(r.dudas.some(d => d.origen === 'validacion')).toBe(false)
    expect(r.dudas.some(d => d.origen === 'link-pendiente' && d.bloqueante)).toBe(true)
    expect(r.cambios.some(c => c.tipo === 'legal')).toBe(true)
    const html = r.resultado.canvas.map(b => b.htmlEditado ?? b.html).join('')
    expect(html).toContain('2 de diciembre')
    expect(r.resultado.legalesAdicionales[0].texto.length).toBeGreaterThan(100)
  })
  it('si la IA falla devuelve la referencia importada para cargarla sin cambios', async () => {
    const r = await interpretarPedido({ pedido, referenciaHtml: ref, llamarIa: async () => { throw new Error('caída') } })
    expect(r.error).toBe('caída')
    expect(r.resultadoReferencia?.canvas?.length).toBeGreaterThan(5)
  })
  it('devuelve error si la IA no es verificable', async () => {
    const r = await interpretarPedido({ pedido, referenciaHtml: ref, llamarIa: async () => ({ no_verificable: true, mensaje: 'tope', razon: 'tope_diario' }) })
    expect(r.error).toBe('tope')
  })
})

describe('legal fijo', () => {
  it('solo marca como distinta la frase que realmente cambió', () => {
    const dif = compararConLegalFijo(extraerLegal(pedido).tramoFijo)
    expect(dif.frases.length).toBe(1)
    expect(dif.frases[0]).toMatch(/Los links adjuntos/)
  })
})

describe('secciones para la UI', () => {
  it('normaliza claves y ubica cada sección en el texto', () => {
    expect(normalizarSeccion('Refe')).toBe('referencia')
    expect(normalizarSeccion('cta_recuadro')).toBe('cta')
    expect(normalizarSeccion('otra cosa')).toBeNull()
    const texto = 'Header: a\nCopy: b\nc\nLink: x'
    const pos = posicionesSecciones(texto)
    expect(texto.slice(pos.copy.inicio, pos.copy.fin)).toBe('Copy: b\nc\n')
    expect(pos.link.fin).toBe(texto.length)
  })
})

describe('comparar interpretaciones', () => {
  const d = (seccion, tipo) => ({ seccion, tipo })
  it('cuenta los puntos que ya no están, por sección y tipo', () => {
    const antes = [d('link', 'corregir'), d('cta', 'corregir'), d('legal', 'confirmar')]
    const despues = [d('link', 'corregir'), d('legal', 'confirmar')]
    expect(contarResueltos(antes, despues)).toBe(1)
    expect(contarResueltos(antes, [])).toBe(3)
  })
  it('la gravedad de una sección es la más alta', () => {
    expect(gravedadPorSeccion([d('legal', 'confirmar'), d('legal', 'corregir'), d('copy', 'confirmar')]))
      .toEqual({ legal: 'corregir', copy: 'confirmar' })
  })
})

describe('pedido real con cabeceras alternativas y links de Gmail', () => {
  const frase = 'Los links adjuntos en esta pieza remiten únicamente a documentos de la emisión.'
  const real = [
    'Refes: https://ejemplo.com/pieza.html',
    'Contenido:',
    'Título: Clase X',
    'Fecha: miércoles 2 de diciembre',
    'LEGALES:',
    'Roca 710 es una sociedad.[ICBC](https://www.icbc.com.ar/legales) El titular de los datos personales tiene la facultad de ejercer el derecho de acceso. ' + frase,
  ].join('\n')

  it('reconoce los alias de cabecera', () => {
    const sec = leerSecciones(real)
    expect(sec.referencia ?? '').toContain('https://ejemplo.com/pieza.html')
    expect(sec.copy ?? '').toContain('Clase X')
    expect(sec.legal ?? '').toContain('Roca 710')
    expect(pedidoSinLegal(real)).not.toMatch(/Roca 710/)
  })
  it('limpia los links markdown del legal', () => {
    const l = extraerLegal(real)
    const texto = JSON.stringify(l)
    expect(texto).not.toMatch(/\]\(https?:/)
    expect(texto).toMatch(/ICBC/)
  })
  it('empareja la frase distinta con la del legal fijo', () => {
    const dif = compararConLegalFijo(extraerLegal(real).tramoFijo)
    expect(dif).toBeTruthy()
    expect(dif.pares.length).toBe(dif.frases.length)
    expect(dif.pares.some(p => /Los links adjuntos/.test(p.pedido))).toBe(true)
  })
})

describe('cambios sin efecto', () => {
  it('descarta un reemplazo que no cambia el texto visible', async () => {
    const importado = importarReferencia(ref)
    const fichas = construirFichas(importado.resultado)
    const f = fichas.find(x => x.tipo === 'texto' && /2025/.test(x.contenido))
    const r = await interpretarPedido({
      pedido, referenciaHtml: ref,
      llamarIa: async () => ({ operaciones: [{ id: f.id, op: 'reemplazar', buscar: '2025', por: '2025' }], dudas: [] }),
    })
    expect(r.cambios.some(c => c.id === f.id)).toBe(false)
  })
})

describe('datos viejos de la referencia', () => {
  const base = ref.replace('MARTÍN CARANTA', 'ZETACORP SA')
  const op = f => ({ operaciones: [{ id: f.id, op: 'reemplazar', buscar: 'ZETACORP SA', por: 'ANA PEREZ' }], dudas: [] })
  const correr = async html => {
    const fichas = construirFichas(importarReferencia(html).resultado)
    const f = fichas.find(x => x.tipo === 'texto' && /ZETACORP SA/.test(x.contenido))
    expect(f).toBeTruthy()
    return interpretarPedido({ pedido, referenciaHtml: html, llamarIa: async () => op(f) })
  }
  it('avisa si un dato reemplazado sigue en otra parte de la pieza', async () => {
    const r = await correr(base.replace('Seguinos en:', 'Seguinos en: ZETACORP'))
    const d = r.dudas.find(x => x.origen === 'dato-viejo')
    expect(d).toMatchObject({ bloqueante: true, tipo: 'corregir' })
    expect(d.texto).toMatch(/ZETACORP/)
  })
  it('no avisa si el dato reemplazado ya no queda en ningún lado', async () => {
    const r = await correr(base)
    expect(r.dudas.some(x => x.origen === 'dato-viejo')).toBe(false)
  })
})

describe('día de la semana', () => {
  it('no marca fechas que coinciden con su día', () => {
    expect(diasInconsistentes('Fecha: jueves 26 de noviembre de 2026 y viernes 27 de noviembre de 2026')).toEqual([])
  })
  it('marca la que no coincide e informa el día real', () => {
    const r = diasInconsistentes('Fecha: lunes 2 de diciembre de 2026')
    expect(r).toHaveLength(1)
    expect(r[0].real).toBe('miércoles')
  })
  it('ignora fechas sin año o imposibles', () => {
    expect(diasInconsistentes('lunes 2 de diciembre. martes 31 de febrero de 2026')).toEqual([])
  })
})
