// Titular con fondo rojo del editor (bloque Titular_Fondo_Rojo). Se usa cuando el pedido trae
// un renglón corto de título ("Inversión Fácil:") que no está en la pieza. Por código, sin IA.

import TITULAR_HTML from '../../../data/Templates/ICBC/Contenido/Titular_Fondo_Rojo.html?raw'

export const TITULAR_BLOQUE = {
  id: '/src/data/Templates/ICBC/Contenido/Titular_Fondo_Rojo.html', categoria: 'Contenido', nombre: 'Titular Fondo Rojo', slug: 'Titular_Fondo_Rojo', html: TITULAR_HTML, instanceId: 'Titular_Fondo_Rojo-base',
}

const TEXTO_BASE = 'Inversi&oacute;n F&aacute;cil'
const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Un renglón es titular si es corto, termina en ":" y no trae nada después.
export const MAX_PALABRAS_TITULAR = 8
export const textoDeTitular = linea => String(linea ?? '').replace(/\s*:\s*$/, '').trim()

export function armarTitularHtml(texto) {
  return TITULAR_HTML.replace(`>${TEXTO_BASE}<`, `>${esc(texto)}<`)
}
