import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
import { el, docDe } from './fakeDom.js'
import { buscarRojoAnterior, contarRojoAnterior, usaRojoAnterior } from '@/lib/revision/rojoAnterior.js'
import { localizarElemento } from '@/lib/revision/localizarEnPreview.js'
import { textoParaBuscar } from '@/lib/revision/textoParaBuscar.js'
import { resumirResultados } from '@/lib/revision/ejecutarRevision.js'

describe('rojo anterior', () => {
  it('cuenta hex (cualquier caso) y rgb, sin confundir #c4161c0', () => {
    const html = '<td bgcolor="#C4161C"></td><p style="color:#c4161c">x</p><b style="color: rgb(196, 22, 28)">y</b><i style="color:#c4161c0">z</i><u style="color:#c7000b">ok</u>'
    expect(contarRojoAnterior(html)).toBe(3)
  })

  it('sin coincidencias no devuelve advertencias', () => {
    expect(buscarRojoAnterior('<p style="color:#c7000b">ok</p>').advertencias).toEqual([])
  })

  it('un solo hallazgo con la cantidad y el rojo actual', () => {
    const { advertencias } = buscarRojoAnterior('<td bgcolor="#c4161c"></td><td bgcolor="#c4161c"></td>')
    expect(advertencias).toHaveLength(1)
    expect(advertencias[0].detalle).toBe('Rojo del diseño anterior (#c4161c) en 2 lugares. El rojo actual es #c7000b')
    expect(advertencias[0].ref).toEqual({ tipo: 'color', valor: '#c4161c' })
    expect(buscarRojoAnterior('<td bgcolor="#c4161c"></td>').advertencias[0].detalle).toContain('en 1 lugar.')
  })

  it('usaRojoAnterior mira style y bgcolor', () => {
    expect(usaRojoAnterior(el('TD', { bgcolor: '#c4161c' }))).toBe(true)
    expect(usaRojoAnterior(el('P', { style: 'color: rgb(196,22,28)' }))).toBe(true)
    expect(usaRojoAnterior(el('P', { style: 'color:#c7000b' }))).toBe(false)
  })

  it('localiza el primer elemento que lo usa', () => {
    const objetivo = el('TD', { bgcolor: '#c4161c' }, 'x')
    const doc = docDe(el('P', {}, 'a'), objetivo)
    expect(localizarElemento(doc, { tipo: 'color', valor: '#c4161c' })).toBe(objetivo)
  })

  it('textoParaBuscar da el valor tal como está en el html', () => {
    const ref = { tipo: 'color', valor: '#c4161c' }
    expect(textoParaBuscar(ref, '<td bgcolor="#c4161c">')).toBe('#c4161c')
    expect(textoParaBuscar(ref, '<b style="color: rgb(196, 22, 28)">')).toBe('rgb(196, 22, 28)')
  })

  it('no mueve el resumen ni la severidad', () => {
    const base = { estructuraHTML: { ok: true }, resumenTemplates: [] }
    const a = resumirResultados(base)
    const b = resumirResultados({ ...base, rojoAnterior: buscarRojoAnterior('<td bgcolor="#c4161c">') })
    expect(b).toEqual(a)
  })
})
