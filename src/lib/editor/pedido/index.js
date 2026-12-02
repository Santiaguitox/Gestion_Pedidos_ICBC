// Orquestador: referencia → fichas → IA → operaciones validadas.
// La llamada a la IA se inyecta (`llamarIa`) para poder testear sin red.

import { importarReferencia } from './referencia.js'
import { construirFichas, fichasParaIa } from './fichas.js'
import { aplicarOperaciones, idsDeTablaCargada } from './aplicar.js'
import { pedidoSinLegal, legalEsInstruccion, extraerLegal } from './secciones.js'
import { quitarMarcas } from './formato.js'
import { reordenarBloques } from './orden.js'

export async function interpretarPedido({ pedido: pedidoMarcado, referenciaHtml, llamarIa, leerAlts, hoy }) {
  // El resto trabaja con el texto sin **negrita**; las marcas se usan al cargar textos.
  const pedido = quitarMarcas(pedidoMarcado)
  if (!String(pedido ?? '').trim()) return { error: 'Pegá el texto del pedido.' }
  const importado = importarReferencia(referenciaHtml)
  if (!importado.resultado) return { error: 'No pude importar la pieza de referencia. Probá importándola en la pestaña HTML para ver el detalle.' }

  // Mismos bloques que la referencia en otro orden: se reordenan por código.
  const orden = reordenarBloques(pedido, importado.resultado)
  const resultadoBase = orden?.resultado ?? importado.resultado
  const fichas = construirFichas(resultadoBase)
  // La tabla del pedido se carga por código: sus filas no viajan como fichas.
  const idsTabla = idsDeTablaCargada(pedido, fichas, resultadoBase.canvas)
  let respuesta
  try {
    // Si el pedido no trae su propio legal, la IA ve el legal de la referencia para
    // ajustar fechas o montos que el pedido cambia (y una indicación corta, si la hay,
    // viaja al final). Un legal completo del pedido no viaja: lo carga el código.
    const instruccionLegal = legalEsInstruccion(pedido)
    respuesta = await llamarIa({
      pedido: instruccionLegal ? `${pedidoSinLegal(pedido)}\n\nIndicación para el legal: ${instruccionLegal}` : pedidoSinLegal(pedido),
      fichas: fichasParaIa(fichas.filter(f => !idsTabla.has(f.id)), { conLegal: !extraerLegal(pedido) }),
    })
  } catch (e) {
    return { error: e?.message || 'La IA no está disponible.', resultadoReferencia: importado.resultado }
  }
  if (respuesta?.no_verificable) return { error: respuesta.mensaje || 'La IA no pudo interpretar el pedido.', razon: respuesta.razon, resultadoReferencia: importado.resultado }

  const aplicar = operaciones => aplicarOperaciones({
    resultado: resultadoBase,
    fichas,
    operaciones,
    dudasIa: respuesta?.dudas ?? [],
    pedido,
    pedidoMarcado,
    ...(hoy ? { hoy } : {}),
  })
  const operacionesIa = respuesta?.operaciones ?? []
  let aplicado = aplicar(operacionesIa)

  // Imágenes nuevas que conservarían el alt de la referencia: se lee el texto de la imagen y se
  // vuelve a aplicar con ese alt. Si la lectura falla o la imagen no tiene texto, queda el aviso.
  if (leerAlts) {
    const pendientes = aplicado.dudas.filter(d => d.origen === 'alt-viejo' && d.imagenId)
    const urls = pendientes
      .map(d => ({ id: d.imagenId, url: aplicado.cambios.find(c => c.tipo === 'imagen' && c.id === d.imagenId)?.despues }))
      .filter(x => /^https:\/\//i.test(String(x.url ?? '')))
    if (urls.length) {
      let leidos = {}
      try { leidos = (await leerAlts(urls.map(x => x.url))) ?? {} } catch { leidos = {} }
      const altOps = urls.filter(x => leidos[x.url]).map(x => ({ id: x.id, op: 'alt_leido', alt: leidos[x.url] }))
      if (altOps.length) aplicado = aplicar([...operacionesIa, ...altOps])
    }
  }
  if (orden) aplicado.cambios = [orden.cambio, ...aplicado.cambios]
  return { ...aplicado, avisosImportacion: importado.avisos ?? [], confianzaImportacion: importado.confianza }
}
