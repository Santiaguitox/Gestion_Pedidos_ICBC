// Rojo del diseño anterior (#c4161c) en la pieza. Detección por código, SIN IA.
//
// Es un "detalle menor" (amarillo) dentro de la tarjeta 10 (Estructuras
// obsoletas): el rojo nuevo es casi igual a la vista, así que NO mueve si la
// prueba pasa o falla, ni el "X de 10", ni la severidad guardada. Por eso vive
// en su propio campo (`resultados.rojoAnterior`) y no dentro de resumenTemplates.
// Solo para la revisión interna de ICBC.
import { ROJO_ACENTO, ROJO_ACENTO_ANTERIOR } from '@/lib/editor/colores'

// Hex (sin dígito hex a continuación, para no confundir #c4161c0) o rgb(196, 22, 28).
export const PATRON_ROJO_ANTERIOR = /#c4161c(?![0-9a-f])|rgb\(\s*196\s*,\s*22\s*,\s*28\s*\)/gi

export function contarRojoAnterior(html) {
  return (String(html ?? '').match(PATRON_ROJO_ANTERIOR) ?? []).length
}

// → { advertencias: [{ref, detalle}] } (vacío si no hay).
export function buscarRojoAnterior(html) {
  const cantidad = contarRojoAnterior(html)
  if (!cantidad) return { advertencias: [] }
  return {
    advertencias: [{
      ref: { tipo: 'color', valor: ROJO_ACENTO_ANTERIOR },
      detalle: `Rojo del diseño anterior (${ROJO_ACENTO_ANTERIOR}) en ${cantidad === 1 ? '1 lugar' : `${cantidad} lugares`}. El rojo actual es ${ROJO_ACENTO}`,
    }],
  }
}

// Para localizarEnPreview: primer elemento que lo usa en un atributo.
const ATRIBUTOS_COLOR = ['style', 'bgcolor', 'color', 'border', 'bordercolor']
export function usaRojoAnterior(el) {
  return ATRIBUTOS_COLOR.some(a => {
    const v = el.getAttribute?.(a)
    PATRON_ROJO_ANTERIOR.lastIndex = 0
    return typeof v === 'string' && PATRON_ROJO_ANTERIOR.test(v)
  })
}
