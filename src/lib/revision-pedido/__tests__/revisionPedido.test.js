import { describe, it, expect } from 'vitest'
import { htmlAMarcado, parsearEml, detectarPiezas, decodificarCabecera } from '../eml'
import { normalizar, anclarCambios, verificarPorCodigo, combinarConIa, resumen, aplicaA } from '../verificar'
import { marcarFinales } from '../versiones'

const bytes = s => new TextEncoder().encode(s).buffer

describe('htmlAMarcado', () => {
  it('marca tachados', () => {
    expect(htmlAMarcado('<p>Hola <strike>mundo</strike> chau</p>')).toBe('Hola [TACHADO]mundo[/TACHADO] chau')
  })
  it('detecta line-through por estilo', () => {
    expect(htmlAMarcado('<span style="text-decoration:line-through">viejo</span>')).toBe('[TACHADO]viejo[/TACHADO]')
  })
  it('distingue amarillo solo de amarillo tachado', () => {
    const t = htmlAMarcado('<span style="background-color: rgb(255, 255, 0);">todas</span> y <span style="background:#ffff00"><s>esto</s></span>')
    expect(t).toContain('[RESALTADO amarillo]todas[/RESALTADO]')
    expect(t).toMatch(/\[RESALTADO amarillo\]\[TACHADO\]esto/)
  })
  it('ignora fondos blancos y grises', () => {
    expect(htmlAMarcado('<div style="background:#f5f5f5">a</div><div style="background:#ffffff">b</div>')).not.toContain('RESALTADO')
  })
  it('conserva el destino de los links', () => {
    expect(htmlAMarcado('<a href="https://icbc.com.ar/x">Conocé más</a>')).toBe('Conocé más (https://icbc.com.ar/x)')
  })
  it('decodifica entidades', () => {
    expect(htmlAMarcado('Invert&iacute; &amp; ahorr&#225;')).toBe('Invertí & ahorrá')
  })
})

describe('parsearEml', () => {
  const png = btoa('x'.repeat(6000))
  const eml = [
    'From: =?UTF-8?B?TmljbMOhcw==?= <nico@example.com>',
    'Subject: =?UTF-8?Q?Campa=C3=B1a_de_prueba?=',
    'Content-Type: multipart/related; boundary="B1"',
    '',
    '--B1',
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    '<p>Saquemos esto:</p><img src=3D"cid:img1"><p>Invert=C3=AD</p>',
    '--B1',
    'Content-Type: image/png; name="captura.png"',
    'Content-Transfer-Encoding: base64',
    'Content-ID: <img1>',
    '',
    png,
    '--B1',
    'Content-Type: image/png; name="firma.png"',
    'Content-Transfer-Encoding: base64',
    'Content-ID: <img2>',
    '',
    png,
    '--B1--',
  ].join('\r\n')

  it('lee asunto, cuerpo e imágenes en su lugar, sin firmas', () => {
    const r = parsearEml(bytes(eml))
    expect(r.asunto).toBe('Campaña de prueba')
    expect(r.texto).toMatch(/Saquemos esto:\s+\[IMAGEN 1\]\s+Invertí/)
    expect(r.imagenes).toHaveLength(1)
    expect(r.imagenes[0].nombre).toBe('captura.png')
  })
  it('falla claro si no es un mail', () => {
    expect(() => parsearEml(bytes('Content-Type: application/pdf\n\nabc'))).toThrow(/eml/)
  })
  it('decodifica cabeceras latin1', () => {
    expect(decodificarCabecera('=?ISO-8859-1?Q?Navega=E7=E3o?=')).toBe('Navegação')
  })
})

describe('detectarPiezas', () => {
  const u = n => `https://icbc-info.icommarketing.com/cliente_piezas_ver.aspx?${n}`
  it('preselecciona solo las del mensaje más reciente con links', () => {
    const t = ['Actualizadas', 'cg-pieza-v2', u('nueva'), 'El mar, 15 dic escribió:', 'referencia', u('vieja')].join('\n')
    expect(detectarPiezas(t)).toMatchObject([
      { url: u('nueva'), nombre: 'cg-pieza-v2', seleccionada: true },
      { url: u('vieja'), nombre: 'referencia', seleccionada: false },
    ])
  })
  it('no duplica la misma URL e ignora otros links', () => {
    const t = [u('a'), u('a'), 'https://www.icbc.com.ar/x'].join('\n')
    expect(detectarPiezas(t)).toHaveLength(1)
  })
})

describe('anclarCambios', () => {
  it('descarta fragmentos y links que no están en la cadena', () => {
    const [c] = anclarCambios(
      [{ contiene: ['ahorrá en shoppings', 'texto inventado'], no_contiene: ['frase que no existe'], links: ['https://a.com', 'https://inventado.com'] }],
      'Este sábado ahorrá en shoppings. https://a.com',
    )
    expect(c.contiene).toEqual(['ahorrá en shoppings'])
    expect(c.no_contiene).toEqual([])
    expect(c.links).toEqual(['https://a.com'])
  })
  it('encuentra fragmentos aunque estén marcados como tachados', () => {
    const [c] = anclarCambios([{ no_contiene: ['Te escuchamos, te acompañamos.'] }], '[TACHADO]Te escuchamos, te acompañamos.[/TACHADO]')
    expect(c.no_contiene).toHaveLength(1)
  })
})

describe('verificación', () => {
  const pieza = { texto: 'Vos elegís cómo operar.\nLiquidación: 17 de diciembre. MODO(2)', links: ['https://icbc.com.ar/a/'] }
  const correr = c => verificarPorCodigo([{ id: 1, texto: 'x', ...c }], pieza)

  it('aplicado si el texto está', () => {
    expect(correr({ contiene: ['vos elegís  cómo operar'] }).resultados[0].estado).toBe('aplicado')
  })
  it('aplicado si lo tachado ya no está', () => {
    expect(correr({ no_contiene: ['Te escuchamos, te acompañamos'] }).resultados[0].estado).toBe('aplicado')
  })
  it('va a la IA con la falla si lo tachado sigue', () => {
    expect(correr({ no_contiene: ['elegís cómo operar'] }).paraIa[0].fallas[0]).toMatch(/Todavía aparece/)
  })
  it('compara links ignorando la barra final', () => {
    expect(correr({ links: ['https://icbc.com.ar/a'] }).resultados[0].estado).toBe('aplicado')
  })
  it('lo manual no se toca', () => {
    expect(correr({ manual: true, contiene: ['operar'] }).resultados[0].estado).toBe('manual')
  })
  it('sin chequeos literales decide la IA', () => {
    expect(correr({}).paraIa).toHaveLength(1)
  })
  it('la IA no puede pasar a aplicado algo que el código vio mal', () => {
    const { paraIa } = correr({ contiene: ['18 de diciembre'] })
    expect(combinarConIa(paraIa, [{ id: 1, estado: 'aplicado', cita: 'operar' }], pieza)[0].estado).toBe('manual')
    expect(combinarConIa(paraIa, [{ id: 1, estado: 'falta', detalle: 'Dice 17' }], pieza)[0].estado).toBe('falta')
  })
  it('un aplicado de la IA necesita una cita que exista', () => {
    const { paraIa } = correr({})
    expect(combinarConIa(paraIa, [{ id: 1, estado: 'aplicado', cita: 'esto no está' }], pieza)[0].estado).toBe('manual')
    expect(combinarConIa(paraIa, [{ id: 1, estado: 'aplicado', cita: 'Vos elegís cómo operar' }], pieza)[0].estado).toBe('aplicado')
  })
  it('sin respuesta de la IA queda a mano', () => {
    expect(combinarConIa(correr({}).paraIa, [], pieza)[0].estado).toBe('manual')
  })
  it('ignora las notas al pie al comparar', () => {
    expect(normalizar('MODO. (2)')).toBe(normalizar('MODO.'))
  })
  it('aplicaA: sin piezas es para todas', () => {
    expect(aplicaA({ piezas: [] }, 3)).toBe(true)
    expect(aplicaA({ piezas: [0] }, 3)).toBe(false)
  })
  it('resume por estado', () => {
    expect(resumen([{ estado: 'falta' }, { estado: 'aplicado' }, { estado: 'aplicado' }]).texto).toBe('1 falta · 2 aplicados')
  })
})

describe('cambios visuales', () => {
  const pieza = { texto: 'hola', links: [], imagenes: ['https://cdn/logo.png', 'https://cdn/header.png'] }
  const cambios = [{ id: '1', texto: 'Header de dólares', manual: true }]
  const { paraIa } = verificarPorCodigo(cambios, pieza)

  it('van a la IA si la pieza tiene imágenes, y quedan a mano si no', () => {
    expect(paraIa).toMatchObject([{ id: '1', visual: true }])
    expect(verificarPorCodigo(cambios, { ...pieza, imagenes: [] }).resultados[0].estado).toBe('manual')
  })

  it('acepta aplicado o falta cuando la IA dice en qué imagen lo leyó', () => {
    for (const estado of ['aplicado', 'falta']) {
      const [r] = combinarConIa(paraIa, [{ id: '1', estado, imagen: 2, detalle: 'El header habla de dólares' }], pieza)
      expect(r).toMatchObject({ estado, ref: { tipo: 'img', src: 'https://cdn/header.png' } })
      expect(r.detalle).toContain('Leído en la imagen')
    }
  })

  it('queda a mano si no señala una imagen real o no respondió', () => {
    expect(combinarConIa(paraIa, [{ id: '1', estado: 'aplicado', imagen: 9, detalle: 'ok' }], pieza)[0].estado).toBe('manual')
    expect(combinarConIa(paraIa, [{ id: '1', estado: 'aplicado', imagen: 0, detalle: 'ok' }], pieza)[0].estado).toBe('manual')
    expect(combinarConIa(paraIa, [], pieza)[0].estado).toBe('manual')
  })
})

describe('versiones y piezas repetidas', () => {
  const U = (id, dom = 'icbc-info') => `https://${dom}.icommarketing.com/cliente_piezas_ver.aspx?${id}`
  const texto = [
    'Mensaje más reciente.',
    'Dejo piezas:',
    `eb-gral-navidad-2026-v3 ${U('AAAAAAAAAAAA3')}`,
    `eb-gral-navidad-2026-v3 ${U('AAAAAAAAAAAA3', 'icbc-info-ai')}`,
    `cg-gral-navidad-2026-v1 ${U('BBBBBBBBBBBB1')}`,
    'El mar, 15 dic 2026 a la(s) 5:59 p.m., Alguien (a@b.com) escribió:',
    'Vengo con feedback',
    U('CCCCCCCCCCCC0'),
    `eb-gral-navidad-2026-v2 ${U('AAAAAAAAAAAA2')}`,
  ].join('\n')
  const piezas = detectarPiezas(texto)

  it('junta la misma pieza aunque cambie el dominio', () => {
    expect(piezas.filter(p => p.nombre === 'eb-gral-navidad-2026-v3')).toHaveLength(1)
    expect(piezas).toHaveLength(4)
  })

  it('tilda solo la versión más alta de cada pieza del mensaje reciente', () => {
    const v = n => piezas.find(p => p.nombre === n)
    expect(v('eb-gral-navidad-2026-v3')).toMatchObject({ esFinal: true, delPedido: true, seleccionada: true, versiones: 2 })
    expect(v('eb-gral-navidad-2026-v2')).toMatchObject({ esFinal: false, seleccionada: false, masNueva: 'eb-gral-navidad-2026-v3' })
    expect(v('cg-gral-navidad-2026-v1').seleccionada).toBe(true)
  })

  it('una frase suelta no pasa por nombre de pieza', () => {
    const sinNombre = piezas.find(p => p.url.endsWith('CCCCCCCCCCCC0'))
    expect(sinNombre).toMatchObject({ sinNombre: true, seleccionada: false })
  })

  it('al renombrar a una versión más alta cambia cuál es la final', () => {
    const nuevas = marcarFinales(piezas.map(p => (p.nombre.endsWith('v2') ? { ...p, nombre: 'eb-gral-navidad-2026-v4' } : p)))
    expect(nuevas.find(p => p.nombre.endsWith('v4')).esFinal).toBe(true)
    expect(nuevas.find(p => p.nombre.endsWith('v3')).esFinal).toBe(false)
  })
})
